/**
 * The hull, lofted from published figures for the yacht and her builder's
 * photographs.
 *
 *   length overall      44.85 m        beam              8.28 m
 *   waterline length    37.66 m        draft (lifting)   4.10 / 6.66 m
 *   flat sheer, short raked bow, longer stern overhang, broad transom,
 *   white topsides with a dark waterline stripe, flush teak deck.
 *
 * The shape between those numbers (sections, rocker, how the beam carries
 * aft) is drawn by eye from the photographs, not from the designer's lines.
 *
 * Axes, in metres, in the boat's own frame: +X forward, +Y up, +Z to port. (The
 * scene mirrors the boat into three.js's right-handed world, where +Z is
 * starboard.) Origin on the waterline,
 * near the middle of the boat.
 */

import {
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  Group,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  CanvasTexture,
  RepeatWrapping,
  SRGBColorSpace,
  Shape,
  ExtrudeGeometry,
  SphereGeometry,
} from 'three';

export const X_STERN = -22.4;
export const X_BOW = 22.45;
export const WL_AFT = -17.4; // where the waterline leaves the stern
export const WL_FWD = 20.26; // and the bow  (37.66 m apart)
export const BEAM = 8.28;
export const KEEL_X = 2.6; // lifting keel, just forward of amidships
export const DRAFT_DOWN = 6.66;
export const DRAFT_UP = 4.1;
const CANOE_DEPTH = 1.45;
const X_DEEPEST = -1;
const X_MAXBEAM = -3;
const TRANSOM_HALF = 3.35;
const TRANSOM_BOTTOM = 0.78;
const CAMBER = 0.11;

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** Height of the sheer (deck edge) above the waterline. */
export function sheerY(x) {
  return 2.05 + 0.4 * clamp01((x - X_STERN) / (X_BOW - X_STERN));
}

/** Half-breadth at the sheer. */
export function halfBeam(x) {
  const B = BEAM / 2;
  if (x >= X_MAXBEAM) {
    const t = clamp01((x - X_MAXBEAM) / (X_BOW - X_MAXBEAM));
    return B * Math.pow(Math.max(0, 1 - Math.pow(t, 2.1)), 0.6);
  }
  const t = (X_MAXBEAM - x) / (X_MAXBEAM - X_STERN);
  return B - (B - TRANSOM_HALF) * t * t;
}

/** The profile's bottom line: canoe body, then the stem up to the sheer. */
export function bottomY(x) {
  if (x <= X_DEEPEST) {
    const t = clamp01((x - X_STERN) / (X_DEEPEST - X_STERN));
    return TRANSOM_BOTTOM + (-CANOE_DEPTH - TRANSOM_BOTTOM) * (1 - Math.pow(1 - t, 1.44));
  }
  if (x <= WL_FWD) {
    const t = (x - X_DEEPEST) / (WL_FWD - X_DEEPEST);
    return -CANOE_DEPTH * (1 - Math.pow(t, 2.2));
  }
  const t = clamp01((x - WL_FWD) / (X_BOW - WL_FWD));
  return sheerY(X_BOW) * (1 - Math.pow(1 - t, 1.35));
}

/** Fullness of the section: boxy aft and amidships, finer toward the bow. */
function sectionPower(x) {
  const t = clamp01((x - 4) / (X_BOW - 4));
  return 2.7 - 1.0 * t;
}

/**
 * A point on the hull surface. s runs 0 at the sheer to 1 on the centreline
 * at the bottom; side is +1 for port, -1 for starboard.
 */
export function hullPoint(x, s, side = 1) {
  const a = halfBeam(x);
  const top = sheerY(x);
  const bot = bottomY(x);
  const n = sectionPower(x);
  const th = (s * Math.PI) / 2;
  const c = Math.pow(Math.cos(th), 2 / n);
  const v = Math.pow(Math.sin(th), 2 / n);
  return [x, top - (top - bot) * v, side * a * c];
}

/** Half-breadth of the hull at height y (for waterlines in the drawing), or null. */
export function halfBreadthAt(x, y) {
  const a = halfBeam(x);
  const top = sheerY(x);
  const bot = bottomY(x);
  if (y >= top || y <= bot) return null;
  const n = sectionPower(x);
  const v = (top - y) / (top - bot); // = sin^(2/n)
  const sin = Math.pow(v, n / 2);
  const cos = Math.sqrt(Math.max(0, 1 - sin * sin));
  return a * Math.pow(cos, 2 / n);
}

/** Deck height across the beam (cambered). */
export function deckY(x, z) {
  const a = halfBeam(x) || 1;
  return sheerY(x) + CAMBER * (1 - Math.min(1, (z / a) ** 2));
}

/* -------------------------------------------------------------- textures */

function teakTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const g = c.getContext('2d');
  // 1 texture = 2 m along the boat x 1 m across: planks 70 mm wide, laid
  // fore and aft, with black caulking and staggered butt joints.
  const plank = 1024 / 14;
  for (let i = 0; i < 14; i++) {
    const y = i * plank;
    const tone = 150 + Math.random() * 22;
    g.fillStyle = `rgb(${tone + 22}, ${tone}, ${tone - 30})`;
    g.fillRect(0, y, 1024, plank);
    // grain
    for (let k = 0; k < 18; k++) {
      g.strokeStyle = `rgba(90, 70, 45, ${0.05 + Math.random() * 0.08})`;
      g.lineWidth = 1 + Math.random() * 2;
      g.beginPath();
      const yy = y + Math.random() * plank;
      g.moveTo(0, yy);
      g.bezierCurveTo(300, yy + Math.random() * 6 - 3, 700, yy + Math.random() * 6 - 3, 1024, yy);
      g.stroke();
    }
    g.fillStyle = '#1c1a18';
    g.fillRect(0, y, 1024, 5);
    const butt = ((i * 397) % 1024) | 0;
    g.fillRect(butt, y, 4, plank);
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/* ------------------------------------------------------------- geometry */

const STATIONS = 140;
const SECTION = 36; // points per side, sheer to keel

function stationX(i) {
  // Closer together toward the bow, where the shape changes fastest.
  const u = i / STATIONS;
  return X_STERN + (X_BOW - X_STERN) * (1 - Math.pow(1 - u, 1.35));
}

function hullGeometry() {
  const pos = [];
  const index = [];
  const cols = SECTION * 2 + 1;
  for (let i = 0; i <= STATIONS; i++) {
    const x = stationX(i);
    for (let j = 0; j < cols; j++) {
      const side = j <= SECTION ? 1 : -1;
      const s = j <= SECTION ? j / SECTION : (cols - 1 - j) / SECTION;
      pos.push(...hullPoint(x, s, side));
    }
  }
  for (let i = 0; i < STATIONS; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j;
      const b = a + cols;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function transomGeometry() {
  // A fan from the middle of the transom round its outline.
  const x = X_STERN;
  const ring = [];
  for (let j = 0; j <= SECTION; j++) ring.push(hullPoint(x, j / SECTION, 1));
  for (let j = SECTION; j >= 0; j--) ring.push(hullPoint(x, j / SECTION, -1));
  // deck camber across the top
  const a = halfBeam(x);
  for (let k = 1; k < 12; k++) {
    const z = -a + (2 * a * k) / 12;
    ring.push([x, deckY(x, z), z]);
  }
  const cy = (sheerY(x) + TRANSOM_BOTTOM) / 2;
  const pos = [x, cy, 0];
  ring.forEach((p) => pos.push(...p));
  const index = [];
  for (let k = 1; k < ring.length; k++) index.push(0, k + 1, k);
  index.push(0, 1, ring.length);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function deckGeometry() {
  const pos = [];
  const uv = [];
  const index = [];
  const across = 24;
  for (let i = 0; i <= STATIONS; i++) {
    const x = stationX(i);
    const a = halfBeam(x);
    for (let j = 0; j <= across; j++) {
      const z = -a + (2 * a * j) / across;
      pos.push(x, deckY(x, z) + 0.004, z);
      uv.push(x / 2, z / 1);
    }
  }
  for (let i = 0; i < STATIONS; i++) {
    for (let j = 0; j < across; j++) {
      const a = i * (across + 1) + j;
      const b = a + across + 1;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** A symmetric foil section extruded straight, for keel fin and rudder. */
function foil(chord, thickness, span) {
  const s = new Shape();
  const n = 24;
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = t * chord;
    // NACA 4-digit thickness distribution
    const yt =
      5 * thickness * chord *
      (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t ** 3 - 0.1015 * t ** 4);
    pts.push([x, yt]);
  }
  s.moveTo(0, 0);
  pts.forEach(([x, y]) => s.lineTo(x, y));
  [...pts].reverse().forEach(([x, y]) => s.lineTo(x, -y));
  const g = new ExtrudeGeometry(s, { depth: span, bevelEnabled: false, curveSegments: 4 });
  // The shape is drawn in XY (chord +X from the leading edge, thickness Y) and
  // extruded along +Z. Turning it +90 deg about X sends the span down (-Y)
  // and the thickness across the boat (Z).
  g.rotateX(Math.PI / 2);
  return g;
}

/* ----------------------------------------------------------------- build */

export function createHull() {
  const group = new Group();

  // Topsides: white gloss over a dark waterline stripe and antifouling,
  // with a row of hull ports amidships, all painted in the shader.
  const hullMat = new MeshPhysicalMaterial({
    color: 0xf3f5f7,
    roughness: 0.28,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
  });
  hullMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float y = vObj.y;
        vec3 stripe = vec3(0.025, 0.035, 0.05);
        vec3 bottom = vec3(0.02, 0.03, 0.045);
        if (y < 0.32) diffuseColor.rgb = y < -0.06 ? bottom : stripe;
        // hull ports: small dark ovals amidships, both sides
        for (int i = 0; i < 7; i++) {
          float cx = -6.5 + float(i) * 2.7;
          vec2 d = vec2((vObj.x - cx) / 0.34, (y - 1.3) / 0.11);
          if (dot(d, d) < 1.0) diffuseColor.rgb = vec3(0.03, 0.04, 0.05);
        }
        // transom vents: horizontal slots on the aft quarters
        if (vObj.x < -19.6 && vObj.x > -21.6 && y > 1.05 && y < 1.65 && abs(vObj.z) > 2.6) {
          if (fract((y - 1.05) / 0.1) < 0.45) diffuseColor.rgb *= 0.35;
        }`
      );
  };
  const hull = new Mesh(hullGeometry(), hullMat);
  hull.name = 'hull';
  group.add(hull);

  const transom = new Mesh(transomGeometry(), hullMat);
  transom.name = 'transom';
  group.add(transom);

  const deckMat = new MeshStandardMaterial({ map: teakTexture(), roughness: 0.82, metalness: 0 });
  const deck = new Mesh(deckGeometry(), deckMat);
  deck.name = 'deck';
  group.add(deck);

  // Appendages: stainless lifting-keel fin with a lead bulb, and a spade rudder.
  const metal = new MeshStandardMaterial({ color: 0x3b4048, roughness: 0.45, metalness: 0.6 });
  const finSpan = DRAFT_DOWN - CANOE_DEPTH - 0.45;
  const fin = new Mesh(foil(2.3, 0.11, finSpan), metal);
  fin.position.set(KEEL_X + 1.15, bottomY(KEEL_X) + 0.3, 0);
  fin.rotation.y = Math.PI; // leading edge forward
  fin.name = 'keel';
  group.add(fin);
  const bulb = new Mesh(new SphereGeometry(1, 32, 16), metal);
  bulb.scale.set(3.0, 0.5, 0.55);
  bulb.position.set(KEEL_X - 0.4, -DRAFT_DOWN + 0.5, 0);
  bulb.name = 'bulb';
  group.add(bulb);

  const rudder = new Mesh(foil(1.6, 0.12, 2.7), new MeshStandardMaterial({ color: 0x14181f, roughness: 0.6 }));
  rudder.position.set(-13.2, bottomY(-14) + 0.15, 0);
  rudder.rotation.y = Math.PI;
  rudder.rotation.z = -0.09; // slight rake
  rudder.name = 'rudder';
  group.add(rudder);

  return { group, keel: [fin, bulb], parts: { hull, transom, deck, fin, bulb, rudder } };
}
