/**
 * Masthead sloop rig: tapered spar, boom, swept spreaders, standing rigging,
 * and cambered sails.
 *
 * Sails are the one place a stylised boat can look badly wrong -- a flat
 * triangle reads as cardboard. These are built as parametric surfaces with a
 * chordwise camber profile and leech roach, so they hold a wing shape.
 */

import { BufferGeometry, BufferAttribute, Vector3 } from 'three';
import { monotoneCurve, lerp } from '../lib/curves.js';
import { gridIndices, stationAt } from './hull.js';
import * as spec from './spec.js';

/**
 * Minimum chord at the head of a sail, in metres. A real mainsail terminates in
 * a headboard rather than a point, so this is physically right as well as being
 * what keeps the top row of the mesh non-degenerate.
 */
const HEADBOARD = 0.45;

// Masts taper little over the lower two-thirds and hard above the top spreader.
const mastTaper = monotoneCurve([
  [0.0, 1.0],
  [0.45, 0.93],
  [0.7, 0.82],
  [0.88, 0.62],
  [1.0, 0.44],
]);

/** Mast axis endpoints in vessel space. */
export function mastAxis() {
  const st = stationAt(spec.rig.mastU);
  const foot = new Vector3(st.x, st.deckY, 0);
  const head = new Vector3(st.x + spec.rig.mastRake, st.deckY + spec.rig.mastHeight, 0);
  return { foot, head };
}

/** Point on the mast at height fraction v (0 = foot, 1 = masthead). */
export function mastPoint(v) {
  const { foot, head } = mastAxis();
  return new Vector3().lerpVectors(foot, head, v);
}

/** Tapered spar as a swept tube along the mast axis. */
export function buildMastGeometry({ steps = 40, radialSteps = 14 } = {}) {
  const rows = steps + 1;
  const ring = radialSteps + 1;
  const positions = new Float32Array(rows * ring * 3);

  for (let i = 0; i < rows; i++) {
    const v = i / steps;
    const c = mastPoint(v);
    const r = lerp(spec.rig.mastBaseRadius, spec.rig.mastTipRadius, 1 - mastTaper(v));
    for (let j = 0; j < ring; j++) {
      const a = (j / radialSteps) * Math.PI * 2;
      const vi = (i * ring + j) * 3;
      // Slightly oval in plan, as carbon sections are.
      positions[vi] = c.x + Math.cos(a) * r * 1.35;
      positions[vi + 1] = c.y;
      positions[vi + 2] = c.z + Math.sin(a) * r;
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(gridIndices(rows, ring));
  geometry.computeVertexNormals();
  return geometry;
}

/** Gooseneck and clew ends of the boom. */
export function boomAxis() {
  const { foot } = mastAxis();
  const gooseneck = new Vector3(foot.x + 0.4, foot.y + spec.rig.boomHeight, 0);
  const clew = new Vector3(gooseneck.x + spec.rig.boomLength, gooseneck.y + 0.75, 0);
  return { gooseneck, clew };
}

export function buildBoomGeometry({ steps = 12, radialSteps = 12 } = {}) {
  const { gooseneck, clew } = boomAxis();
  const rows = steps + 1;
  const ring = radialSteps + 1;
  const positions = new Float32Array(rows * ring * 3);

  for (let i = 0; i < rows; i++) {
    const v = i / steps;
    const c = new Vector3().lerpVectors(gooseneck, clew, v);
    const r = spec.rig.boomRadius * lerp(1, 0.72, v);
    for (let j = 0; j < ring; j++) {
      const a = (j / radialSteps) * Math.PI * 2;
      const vi = (i * ring + j) * 3;
      positions[vi] = c.x;
      positions[vi + 1] = c.y + Math.sin(a) * r * 1.4;
      positions[vi + 2] = c.z + Math.cos(a) * r;
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(gridIndices(rows, ring));
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Standing rigging and spreaders as [start, end, radius] triples.
 * Cap shrouds pass over each spreader tip on their way to the chainplates.
 */
export function riggingRuns() {
  const runs = [];
  const { head } = mastAxis();
  const wire = 0.035;

  // Forestay to the stemhead, backstay to the transom.
  const stem = stationAt(spec.rig.forestayU);
  const transom = stationAt(0.99);
  runs.push([head.clone(), new Vector3(stem.x, stem.deckY, 0), wire]);
  runs.push([head.clone(), new Vector3(transom.x, transom.deckY, 0), wire]);

  const chainplateSt = stationAt(spec.rig.mastU + 0.02);
  const spreaderTips = [];

  for (const side of [-1, 1]) {
    let previous = null;
    for (const sp of spec.rig.spreaders) {
      const root = mastPoint(sp.height);
      // Spreaders sweep aft as well as outboard.
      const tip = new Vector3(root.x + sp.length * 0.34, root.y, side * sp.length);
      spreaderTips.push([root, tip]);
      // Cap shroud segment: masthead down to the top spreader, then tip to tip.
      if (previous) runs.push([previous.clone(), tip.clone(), wire * 0.85]);
      previous = tip;
    }

    const topTip = new Vector3(
      mastPoint(spec.rig.spreaders[spec.rig.spreaders.length - 1].height).x +
        spec.rig.spreaders[spec.rig.spreaders.length - 1].length * 0.34,
      mastPoint(spec.rig.spreaders[spec.rig.spreaders.length - 1].height).y,
      side * spec.rig.spreaders[spec.rig.spreaders.length - 1].length
    );
    runs.push([head.clone(), topTip, wire * 0.85]);

    // Lowest spreader tip down to the chainplate at the deck edge.
    const lowest = spec.rig.spreaders[0];
    const lowTip = new Vector3(
      mastPoint(lowest.height).x + lowest.length * 0.34,
      mastPoint(lowest.height).y,
      side * lowest.length
    );
    const chainplate = new Vector3(chainplateSt.x, chainplateSt.deckY, side * chainplateSt.deckZ * 0.9);
    runs.push([lowTip, chainplate, wire]);

    // Inner diagonal from the mast just below the first spreader.
    runs.push([mastPoint(lowest.height * 0.98), chainplate.clone(), wire * 0.8]);
  }

  for (const [root, tip] of spreaderTips) runs.push([root, tip, 0.075]);

  return runs;
}

/**
 * Mainsail: luff on the mast, foot on the boom, roached leech, chordwise camber.
 * `side` is the sign of the leeward direction the sail bellies toward.
 */
export function buildMainsailGeometry({ rows = 34, cols = 26, side = -1, roach = 2.4, draft = 0.11 } = {}) {
  const { gooseneck, clew } = boomAxis();
  const headV = 0.985;
  const tackV = spec.rig.boomHeight / spec.rig.mastHeight;

  const positions = new Float32Array((rows + 1) * (cols + 1) * 3);
  const uvs = new Float32Array((rows + 1) * (cols + 1) * 2);

  for (let i = 0; i <= rows; i++) {
    const h = i / rows; // 0 at the foot, 1 at the head
    const luff = mastPoint(lerp(tackV, headV, h));

    // Leech: shrinks toward the head but bulges aft at mid-height (the roach).
    // Floored at the headboard width -- letting the head come to a true point
    // collapses the top row to a single vertex, and the degenerate triangles
    // that follow produce garbage normals and a grey smear at the masthead.
    const footChord = clew.clone().sub(gooseneck);
    const chordLen = Math.max(
      HEADBOARD,
      footChord.length() * Math.pow(1 - h, 0.88) + roach * Math.sin(Math.PI * Math.pow(h, 0.92))
    );
    const aft = footChord.clone().normalize();

    for (let j = 0; j <= cols; j++) {
      const s = j / cols; // 0 at the luff, 1 at the leech
      const along = aft.clone().multiplyScalar(s * chordLen);
      // Camber peaks near 40% chord and flattens toward the head.
      const camber = Math.sin(Math.PI * Math.pow(s, 0.78)) * chordLen * draft * (1 - h * 0.55);
      const vi = (i * (cols + 1) + j) * 3;
      positions[vi] = luff.x + along.x;
      positions[vi + 1] = luff.y + along.y;
      positions[vi + 2] = luff.z + along.z + side * camber;

      const ti = (i * (cols + 1) + j) * 2;
      uvs[ti] = s;
      uvs[ti + 1] = h;
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
  geometry.setIndex(gridIndices(rows + 1, cols + 1));
  geometry.computeVertexNormals();
  return geometry;
}

/** Genoa: tack at the stemhead, head at the masthead, clew sheeted aft. */
export function buildGenoaGeometry({ rows = 32, cols = 24, side = -1, draft = 0.13 } = {}) {
  const { head } = mastAxis();
  const stem = stationAt(spec.rig.forestayU);
  const tack = new Vector3(stem.x, stem.deckY + 0.5, 0);
  const clewSt = stationAt(0.44);
  const clew = new Vector3(clewSt.x, clewSt.deckY + 2.6, side * clewSt.deckZ * 0.72);

  const positions = new Float32Array((rows + 1) * (cols + 1) * 3);
  const uvs = new Float32Array((rows + 1) * (cols + 1) * 2);

  for (let i = 0; i <= rows; i++) {
    const h = i / rows;
    // Luff lies along the forestay.
    const luff = new Vector3().lerpVectors(tack, head, h);
    // Leech runs from the clew up to the head. Stopped just short of the head
    // so the top row keeps a finite width -- see HEADBOARD above.
    const leech = new Vector3().lerpVectors(clew, head, Math.pow(h, 0.82) * 0.985);

    for (let j = 0; j <= cols; j++) {
      const s = j / cols;
      const p = new Vector3().lerpVectors(luff, leech, s);
      const chordLen = Math.max(HEADBOARD, luff.distanceTo(leech));
      const camber = Math.sin(Math.PI * Math.pow(s, 0.72)) * chordLen * draft * (1 - h * 0.45);
      const vi = (i * (cols + 1) + j) * 3;
      positions[vi] = p.x;
      positions[vi + 1] = p.y;
      positions[vi + 2] = p.z + side * camber;

      const ti = (i * (cols + 1) + j) * 2;
      uvs[ti] = s;
      uvs[ti + 1] = h;
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
  geometry.setIndex(gridIndices(rows + 1, cols + 1));
  geometry.computeVertexNormals();
  return geometry;
}
