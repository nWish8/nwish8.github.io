/**
 * The blueprint: the same yacht redrawn as a line drawing.
 *
 *   hull     a lines plan: sheer, profile, stem and transom, stations every
 *            2 m, waterlines (the design waterline brighter)
 *   rig      outlines of mast, boom, fittings; sails as luff, leech, foot
 *            and battens
 *   keel     the lifting keel down, and dashed where it sits when raised
 *   figures  dimension lines for length, waterline and draft
 *   systems  schematic equipment (systems.js) with animated runs, lit one
 *            system at a time
 *
 * Everything fades in with the blueprint mix; labels are HTML, placed by the
 * scene from the 3D points returned here.
 */

import {
  Group,
  BufferGeometry,
  Float32BufferAttribute,
  LineSegments,
  LineBasicMaterial,
  LineDashedMaterial,
  ShaderMaterial,
  EdgesGeometry,
  Mesh,
  BoxGeometry,
  MeshBasicMaterial,
  Color,
  Vector3,
  AdditiveBlending,
} from 'three';
import {
  X_STERN,
  X_BOW,
  WL_AFT,
  WL_FWD,
  KEEL_X,
  DRAFT_DOWN,
  DRAFT_UP,
  hullPoint,
  halfBreadthAt,
  sheerY,
  bottomY,
} from './hull.js';
import { mainPoint, jibPoint, MAIN_BATTENS, JIB_BATTENS } from './rig.js';
import { SYSTEMS } from './systems.js';

const INK = new Color(0x9cc0ff);
const FAINT = new Color(0x5d7fb8);

function lines(points, material) {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(points, 3));
  const l = new LineSegments(g, material);
  l.frustumCulled = false;
  return l;
}

/** Push a polyline as segments into an array. */
function poly(out, pts) {
  for (let i = 0; i < pts.length - 1; i++) out.push(...pts[i], ...pts[i + 1]);
}

const toArr = (v) => [v.x, v.y, v.z];

/* ---------------------------------------------------------------- hull */

function hullLines() {
  const strong = [];
  const fine = [];
  const N = 120;
  const xs = Array.from({ length: N + 1 }, (_, i) => X_STERN + ((X_BOW - X_STERN) * i) / N);

  // sheer, both sides; profile along the centreline
  for (const side of [1, -1]) poly(strong, xs.map((x) => hullPoint(x, 0, side)));
  poly(strong, xs.map((x) => [x, bottomY(x), 0]));
  // transom outline
  const tr = [];
  for (let j = 0; j <= 24; j++) tr.push(hullPoint(X_STERN, j / 24, 1));
  for (let j = 24; j >= 0; j--) tr.push(hullPoint(X_STERN, j / 24, -1));
  poly(strong, tr);

  // stations every 2 m, port side only (the drawing faces port)
  for (let x = -20; x <= 20; x += 2) {
    const pts = [];
    for (let j = 0; j <= 24; j++) pts.push(hullPoint(x, j / 24, 1));
    poly(fine, pts);
  }
  // waterlines
  const dwl = [];
  for (const y of [-1.0, -0.5, 0, 0.6, 1.2]) {
    const target = y === 0 ? dwl : fine;
    for (const side of [1, -1]) {
      let prev = null;
      for (const x of xs) {
        const hb = halfBreadthAt(x, y);
        const p = hb === null ? null : [x, y, side * hb];
        if (p && prev) target.push(...prev, ...p);
        prev = p;
      }
    }
  }
  return { strong, fine, dwl };
}

/* ----------------------------------------------------------------- sails */

function sailLines(fn, battens) {
  const out = [];
  const n = 40;
  const at = (u, v) => toArr(fn(u, v));
  poly(out, Array.from({ length: n + 1 }, (_, i) => at(0, i / n)));
  poly(out, Array.from({ length: n + 1 }, (_, i) => at(1, i / n)));
  poly(out, Array.from({ length: 21 }, (_, i) => at(i / 20, 0)));
  poly(out, Array.from({ length: 21 }, (_, i) => at(i / 20, 1)));
  for (const v of battens) poly(out, Array.from({ length: 21 }, (_, i) => at(i / 20, v)));
  return out;
}

/* ------------------------------------------------------------ dimensions */

function dimension(out, a, b, tick = 0.5) {
  // a line with short ticks across each end
  out.push(...a, ...b);
  const d = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
  const n = new Vector3(-d.y, d.x, 0).multiplyScalar(tick);
  for (const p of [a, b]) out.push(p[0] - n.x, p[1] - n.y, p[2], p[0] + n.x, p[1] + n.y, p[2]);
}

/* -------------------------------------------------------- flowing runs */

const flowMaterial = () =>
  new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: INK.clone() }, uOpacity: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float lineDistance;
      varying float vD;
      void main() {
        vD = lineDistance;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vD;
      void main() {
        float dash = smoothstep(0.35, 0.5, fract(vD / 1.2 - uTime * 0.9));
        gl_FragColor = vec4(uColor, uOpacity * (0.35 + 0.65 * dash));
      }
    `,
    transparent: true,
    depthTest: false,
    blending: AdditiveBlending,
  });

/** A polyline as segments with a running distance, for the flow dashes. */
function runGeometry(pts) {
  const pos = [];
  const dist = [];
  let d = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = new Vector3(...pts[i]);
    const b = new Vector3(...pts[i + 1]);
    pos.push(...pts[i], ...pts[i + 1]);
    dist.push(d);
    d += a.distanceTo(b);
    dist.push(d);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('lineDistance', new Float32BufferAttribute(dist, 1));
  return g;
}

/* ----------------------------------------------------------------- build */

export function createBlueprint({ hull, rig, fittings }) {
  const group = new Group();
  const mats = []; // [material, weight] -- opacity = mix * weight
  const mat = (color, weight, dashed = false) => {
    const m = dashed
      ? new LineDashedMaterial({ color, dashSize: 0.35, gapSize: 0.25, transparent: true, opacity: 0, depthWrite: false })
      : new LineBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false });
    mats.push([m, weight]);
    return m;
  };

  const h = hullLines();
  group.add(lines(h.strong, mat(INK, 1)));
  group.add(lines(h.fine, mat(FAINT, 0.45)));
  group.add(lines(h.dwl, mat(0xffffff, 0.9)));

  // Outlines of everything solid: fittings, spars, appendages.
  const edgeMat = mat(INK, 0.7);
  const keelMat = mat(INK, 0.9);
  const outline = (mesh, material) => {
    mesh.updateWorldMatrix(true, false);
    const e = new LineSegments(new EdgesGeometry(mesh.geometry, 32), material);
    e.matrixAutoUpdate = false;
    e.matrix.copy(mesh.matrixWorld);
    group.add(e);
    return e;
  };
  fittings.group.traverse((o) => o.isMesh && outline(o, edgeMat));
  for (const name of ['mast', 'rudder']) outline(rig.parts[name] || hull.parts[name], edgeMat);
  rig.parts.boom.traverse((o) => o.isMesh && outline(o, edgeMat));
  outline(hull.parts.fin, keelMat);
  outline(hull.parts.bulb, keelMat);

  // The keel raised: same outline, dashed, lifted by the difference in draft.
  const lift = DRAFT_DOWN - DRAFT_UP;
  for (const part of [hull.parts.fin, hull.parts.bulb]) {
    const e = outline(part, mat(INK, 0.55, true));
    e.matrix.elements[13] += lift;
    e.computeLineDistances();
  }

  // Sails and rigging
  group.add(lines(sailLines(mainPoint, MAIN_BATTENS), mat(INK, 0.55)));
  group.add(lines(sailLines(jibPoint, JIB_BATTENS), mat(INK, 0.55)));
  group.add(lines([...rig.parts.rigging.geometry.attributes.position.array], mat(FAINT, 0.5)));

  // Dimension lines (labels are placed by the scene)
  const dims = [];
  const yLoa = -DRAFT_DOWN - 1.6;
  const yDwl = -DRAFT_DOWN - 0.6;
  const xDraft = X_BOW + 2.2;
  dimension(dims, [X_STERN, yLoa, 0], [X_BOW, yLoa, 0]);
  dimension(dims, [WL_AFT, yDwl, 0], [WL_FWD, yDwl, 0]);
  dimension(dims, [xDraft, 0, 0], [xDraft, -DRAFT_DOWN, 0]);
  dims.push(xDraft - 0.5, -DRAFT_UP, 0, xDraft + 0.5, -DRAFT_UP, 0);
  // extension lines
  dims.push(X_STERN, sheerY(X_STERN), 0, X_STERN, yLoa - 0.4, 0);
  dims.push(X_BOW, sheerY(X_BOW), 0, X_BOW, yLoa - 0.4, 0);
  dims.push(WL_AFT, 0, 0, WL_AFT, yDwl - 0.4, 0);
  dims.push(WL_FWD, 0, 0, WL_FWD, yDwl - 0.4, 0);
  dims.push(KEEL_X, -DRAFT_DOWN, 0, xDraft + 0.4, -DRAFT_DOWN, 0);
  dims.push(WL_FWD, 0, 0, xDraft + 0.4, 0, 0);
  group.add(lines(dims, mat(INK, 0.6)));

  const figures = [
    // LOA aft and DWL forward, so the two never stack, whatever the scale
    { at: [X_STERN + 9, yLoa - 0.9, 0], text: 'LOA 44.85 m' },
    { at: [WL_FWD - 14, yDwl - 0.9, 0], text: 'DWL 37.66 m' },
    // to the left of the draft line, in the clear water under the bow
    { at: [xDraft - 0.8, -DRAFT_DOWN, 0], text: 'Draft 6.66 m', align: 'right' },
    { at: [xDraft - 0.8, -DRAFT_UP, 0], text: 'Keel up 4.10 m', align: 'right' },
  ];

  // Systems: translucent boxes with outlines, and runs that flow.
  const systems = SYSTEMS.map((sys) => {
    const g = new Group();
    const fill = new MeshBasicMaterial({ color: INK, transparent: true, opacity: 0, depthWrite: false, depthTest: false });
    const edge = new LineBasicMaterial({ color: INK, transparent: true, opacity: 0, depthTest: false });
    const labels = [];
    for (const [[x0, x1, y0, y1, z0, z1], label] of sys.boxes) {
      const box = new BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
      const m = new Mesh(box, fill);
      m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      g.add(m);
      const e = new LineSegments(new EdgesGeometry(box), edge);
      e.position.copy(m.position);
      g.add(e);
      if (label) labels.push({ at: [(x0 + x1) / 2, y1 + 0.35, (z0 + z1) / 2], text: label });
    }
    const flow = flowMaterial();
    for (const run of sys.runs) {
      const r = new LineSegments(runGeometry(run), flow);
      r.frustumCulled = false;
      g.add(r);
    }
    group.add(g);
    return { ...sys, fill, edge, flow, labels, level: 0 };
  });

  return {
    group,
    figures,
    systems,
    /** mix: 0..1 blueprint visibility; focus: id of the system in focus. */
    update(mix, focus, time, dt) {
      for (const [m, w] of mats) m.opacity = mix * w;
      const all = SYSTEMS.find((s) => s.id === focus)?.all;
      for (const s of systems) {
        const want = focus === s.id || (all && !s.all) ? 1 : focus ? 0.12 : 0.25;
        s.level += (want - s.level) * Math.min(1, dt * 5);
        const k = mix * s.level;
        s.fill.opacity = 0.16 * k;
        s.edge.opacity = 0.9 * k;
        s.flow.uniforms.uOpacity.value = k;
        s.flow.uniforms.uTime.value = time;
      }
    },
  };
}
