/**
 * Geometry sanity checks. Run with `npm run check`.
 *
 * There is no browser here -- BufferGeometry construction and computeVertexNormals
 * are pure CPU work, so the hull maths can be verified without a GL context. This
 * catches the failure modes that are invisible in a render: NaN normals from
 * degenerate stem triangles, curve overshoot producing a hull wider than its own
 * maximum beam, and sections that cross the centreline.
 */

import { monotoneCurve } from '../src/lib/curves.js';
import { halfSection, stationAt, buildHullGeometry, buildDeckGeometry, buildTransomGeometry, buildCoachroofGeometry } from '../src/vessel/hull.js';
import * as spec from '../src/vessel/spec.js';

let failures = 0;
let checks = 0;

function check(name, condition, detail = '') {
  checks++;
  if (condition) {
    console.log(`  PASS  ${name}`);
  } else {
    failures++;
    console.log(`  FAIL  ${name}${detail ? '  -- ' + detail : ''}`);
  }
}

console.log('\nmonotone interpolation');
{
  const f = monotoneCurve([[0, 0], [0.5, 1], [1, 1]]);
  let maxV = -Infinity;
  for (let i = 0; i <= 400; i++) maxV = Math.max(maxV, f(i / 400));
  check('no overshoot above the highest control point', maxV <= 1 + 1e-9, `max ${maxV.toFixed(6)}`);

  const g = monotoneCurve([[0, 5]]);
  check('single control point is constant', g(0) === 5 && g(99) === 5);

  const h = monotoneCurve([[0, 0], [1, 10]]);
  check('clamps below domain', h(-3) === 0);
  check('clamps above domain', h(7) === 10);
  check('interpolates linearly between two points', Math.abs(h(0.5) - 5) < 1e-9);

  let threw = false;
  try { monotoneCurve([[0, 0], [0, 1]]); } catch { threw = true; }
  check('rejects duplicate x values', threw);
}

console.log('\nstation sections');
{
  let widest = 0;
  let crossings = 0;
  let nonMonotoneDepth = 0;

  for (let i = 0; i <= 400; i++) {
    const u = i / 400;
    const pts = halfSection(u);
    for (const p of pts) {
      if (!Number.isFinite(p.y) || !Number.isFinite(p.z)) crossings++;
      if (p.z < -1e-9) crossings++;
      widest = Math.max(widest, p.z);
    }
    // The section must descend monotonically from deck edge to keel.
    for (let k = 1; k < pts.length; k++) {
      if (pts[k].y > pts[k - 1].y + 1e-9) nonMonotoneDepth++;
    }
  }

  check('no NaN or negative-z points in any section', crossings === 0, `${crossings} bad points`);
  check('sections descend monotonically deck -> keel', nonMonotoneDepth === 0, `${nonMonotoneDepth} reversals`);
  check(
    'hull never exceeds its specified maximum beam',
    widest <= spec.HALF_BEAM + 1e-6,
    `widest half-beam ${widest.toFixed(4)} vs spec ${spec.HALF_BEAM}`
  );

  const bow = stationAt(0);
  const mid = stationAt(0.55);
  const stern = stationAt(1);
  check('deck is wider than the waterline everywhere it matters', mid.deckZ > mid.wlZ);
  check('bow station is fine but not degenerate', bow.deckZ > 0 && bow.deckZ < 0.4, `${bow.deckZ.toFixed(3)} m`);
  check('transom carries beam aft', stern.deckZ > spec.HALF_BEAM * 0.7, `${stern.deckZ.toFixed(2)} m`);
  check('canoe body is deepest aft of amidships', mid.keelY < bow.keelY && mid.keelY < stern.keelY);
}

console.log('\nbuilt geometry');
{
  const parts = {
    hull: buildHullGeometry(),
    deck: buildDeckGeometry(),
    transom: buildTransomGeometry(),
    coachroof: buildCoachroofGeometry(),
  };

  for (const [name, g] of Object.entries(parts)) {
    const pos = g.getAttribute('position').array;
    const nrm = g.getAttribute('normal').array;
    const badPos = [...pos].filter((v) => !Number.isFinite(v)).length;
    const badNrm = [...nrm].filter((v) => !Number.isFinite(v)).length;
    check(`${name}: all positions finite`, badPos === 0, `${badPos} bad`);
    check(`${name}: all normals finite`, badNrm === 0, `${badNrm} bad`);

    g.computeBoundingBox();
    const b = g.boundingBox;
    check(`${name}: bounding box is non-degenerate`, b.max.x - b.min.x > 0.5 && b.max.y - b.min.y > 0.05);
  }

  const hull = parts.hull;
  hull.computeBoundingBox();
  const bb = hull.boundingBox;
  check(
    'hull length matches LOA',
    Math.abs(bb.max.x - bb.min.x - spec.LOA) < 0.05,
    `${(bb.max.x - bb.min.x).toFixed(3)} vs ${spec.LOA}`
  );
  check(
    'hull beam matches BMAX',
    Math.abs(bb.max.z - bb.min.z - spec.BMAX) < 0.25,
    `${(bb.max.z - bb.min.z).toFixed(3)} vs ${spec.BMAX}`
  );
  check('hull is symmetric about the centreline', Math.abs(bb.max.z + bb.min.z) < 1e-6);
  check('hull sits below and above the waterline', bb.min.y < -1 && bb.max.y > 2);

  const tris = hull.index.count / 3;
  check('hull triangle count is sane for the web', tris > 1000 && tris < 60000, `${tris} triangles`);

  // Outward-facing normals. Backwards winding renders as a hull lit from inside,
  // which is easy to miss and hard to diagnose from a screenshot.
  {
    const pos = hull.getAttribute('position');
    const nrm = hull.getAttribute('normal');
    let sampled = 0;
    let outward = 0;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = pos.getY(i);
      // Topsides amidships, well off the centreline: the normal must point away
      // from the centreline on whichever side the vertex sits.
      if (x > spec.LOA * 0.4 && x < spec.LOA * 0.6 && Math.abs(z) > spec.HALF_BEAM * 0.8 && y > 0.5) {
        sampled++;
        if (Math.sign(nrm.getZ(i)) === Math.sign(z)) outward++;
      }
    }
    check('hull normals face outboard', sampled > 0 && outward === sampled, `${outward}/${sampled} outward`);
  }
}

console.log('\nappendages and rig');
{
  const { rudderPlacements, keelPlacement } = await import('../src/vessel/appendages.js');
  const { buildMainsailGeometry, buildGenoaGeometry } = await import('../src/vessel/rig.js');
  const { hullDepthAt } = await import('../src/vessel/hull.js');

  // Rudder roots must sit on the hull at their own offset, not below it.
  for (const r of rudderPlacements()) {
    const surface = hullDepthAt(spec.rudders.positionU, spec.rudders.offsetZ);
    check(
      `rudder (side ${r.side}) root meets the hull surface`,
      surface !== null && r.y >= surface - 0.01,
      `root y ${r.y.toFixed(2)} vs hull ${surface === null ? 'n/a' : surface.toFixed(2)}`
    );
  }

  const keel = keelPlacement();
  check('keel fin has positive span', keel.finSpan > 1, `${keel.finSpan.toFixed(2)} m`);

  // Sails must not collapse to a point at the head: degenerate triangles there
  // produce NaN normals and render as a smear at the masthead.
  for (const [name, build] of [['mainsail', buildMainsailGeometry], ['genoa', buildGenoaGeometry]]) {
    const g = build();
    const nrm = g.getAttribute('normal').array;
    const bad = [...nrm].filter((v) => !Number.isFinite(v)).length;
    check(`${name}: all normals finite`, bad === 0, `${bad} bad`);

    // Head width, measured as the 3D span of the top row. It must be a true
    // distance, not an X extent -- the genoa's head row runs almost vertically,
    // so its X extent is near zero even when the row is perfectly healthy.
    const pos = g.getAttribute('position');
    const cols = 27; // rows+1 grid; the top row is the final `cols` vertices
    const first = pos.count - cols;
    const dx = pos.getX(pos.count - 1) - pos.getX(first);
    const dy = pos.getY(pos.count - 1) - pos.getY(first);
    const dz = pos.getZ(pos.count - 1) - pos.getZ(first);
    const width = Math.hypot(dx, dy, dz);
    check(`${name}: head has a finite headboard`, width > 0.1, `${width.toFixed(3)} m`);
  }
}

console.log(`\n${checks - failures}/${checks} checks passed\n`);
process.exit(failures === 0 ? 0 : 1);
