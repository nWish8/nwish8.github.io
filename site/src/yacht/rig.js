/**
 * The rig: a tall sloop mast with four sets of swept spreaders, a large round
 * in-boom-furling boom, a fully battened square-top mainsail and a jib, both
 * in dark grey membrane cloth as in the reference photo.
 *
 * Mast height is not published; 50 m above deck is an estimate in proportion
 * to the photographs. Everything here is in the hull's axes (hull.js).
 */

import {
  Group,
  Mesh,
  CylinderGeometry,
  SphereGeometry,
  BoxGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  LineSegments,
  LineBasicMaterial,
  MeshStandardMaterial,
  MeshPhysicalMaterial,
  CanvasTexture,
  SRGBColorSpace,
  DoubleSide,
  Vector3,
} from 'three';
import { X_STERN, X_BOW, deckY, halfBeam } from './hull.js';

export const MAST_X = 5.4;
export const MAST_HEIGHT = 50;
const RAKE = 0.026; // ~1.5 deg aft
const BOOM_HEIGHT = 3.7; // gooseneck above deck
const BOOM_LENGTH = 17.6;
export const BOOM_ANGLE = -0.24; // eased ~14 deg to starboard (-Z)
const SPREADERS = [
  [0.22, 3.35],
  [0.42, 2.85],
  [0.61, 2.25],
  [0.79, 1.55],
];
const SWEEP = 0.31; // spreaders swept aft ~18 deg
const FORESTAY_AT = 0.9;

const MAST_BASE = new Vector3(MAST_X, deckY(MAST_X, 0), 0);

/** A point up the mast, h = 0 at the deck, 1 at the masthead. */
export function mastPoint(h) {
  const l = h * MAST_HEIGHT;
  return new Vector3(MAST_BASE.x - Math.sin(RAKE) * l, MAST_BASE.y + Math.cos(RAKE) * l, 0);
}

/* -------------------------------------------------------------- textures */

/**
 * Dark grey membrane: fibre lines, batten pockets, a slightly paler luff tape.
 * The alpha channel is how much light the cloth lets through (see sailMaterial):
 * the membrane passes some, the fibres less, batten pockets and tape little.
 */
function sailTexture(battens) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 1024;
  const g = c.getContext('2d');
  g.fillStyle = '#4a4e55';
  g.fillRect(0, 0, 512, 1024);
  // load-path fibres fanning from the corners
  g.lineWidth = 1;
  for (let i = 0; i < 160; i++) {
    g.strokeStyle = `rgba(20, 22, 26, ${0.08 + Math.random() * 0.1})`;
    g.beginPath();
    const fromHead = Math.random() < 0.5;
    g.moveTo(fromHead ? 0 : 512, fromHead ? 0 : 1024);
    g.quadraticCurveTo(256 + Math.random() * 200 - 100, 512, Math.random() * 512, Math.random() * 1024);
    g.stroke();
  }
  for (let i = 0; i < 300; i++) {
    g.fillStyle = `rgba(255,255,255,${Math.random() * 0.02})`;
    g.fillRect(Math.random() * 512, Math.random() * 1024, 2, 30);
  }
  // batten pockets (v runs up the sail: canvas y = 1024 at the foot)
  g.fillStyle = 'rgba(185, 190, 198, 0.55)';
  for (const v of battens) g.fillRect(0, 1024 - v * 1024 - 5, 512, 10);
  // luff tape
  g.fillStyle = 'rgba(160, 165, 172, 0.5)';
  g.fillRect(0, 0, 10, 1024);
  // light passing through: cut back the alpha where the cloth is denser
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = 'rgba(0, 0, 0, 0.15)';
  g.fillRect(0, 0, 512, 1024);
  g.lineWidth = 2;
  for (let i = 0; i < 160; i++) {
    g.strokeStyle = `rgba(0, 0, 0, ${0.15 + Math.random() * 0.2})`;
    g.beginPath();
    const fromHead = Math.random() < 0.5;
    g.moveTo(fromHead ? 0 : 512, fromHead ? 0 : 1024);
    g.quadraticCurveTo(256 + Math.random() * 200 - 100, 512, Math.random() * 512, Math.random() * 1024);
    g.stroke();
  }
  g.fillStyle = 'rgba(0, 0, 0, 0.8)';
  for (const v of battens) g.fillRect(0, 1024 - v * 1024 - 7, 512, 14);
  g.fillRect(0, 0, 12, 1024);
  g.globalCompositeOperation = 'source-over';
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * Sailcloth lets light through. With the sun on the far side the sail glows,
 * warm through the membrane, with the battens, tape and fibres dark against it.
 * Uses the scene's first directional light (the sun or moon).
 */
function sailMaterial(map) {
  const m = new MeshStandardMaterial({ map, roughness: 0.62, side: DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `#if NUM_DIR_LIGHTS > 0
        {
          vec3 Ld = directionalLights[0].direction;
          float through = max(-dot(normal, Ld), 0.0);
          // light passing straight through, plus a little scattered about
          outgoingLight += directionalLights[0].color * vec3(1.0, 0.82, 0.6)
            * diffuseColor.a * (0.55 * through + 0.07);
        }
      #endif
      #include <opaque_fragment>`
    );
  };
  return m;
}

/* ------------------------------------------------------------- surfaces */

/** Grid surface from a point function f(u, v) -> Vector3, with (u, v) as UVs. */
function surface(f, nu, nv) {
  const pos = [];
  const uv = [];
  const index = [];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const p = f(i / nu, j / nv);
      pos.push(p.x, p.y, p.z);
      uv.push(i / nu, j / nv);
    }
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i;
      const b = a + nu + 1;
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

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const MAIN_BATTENS = [0.12, 0.24, 0.36, 0.48, 0.6, 0.71, 0.81, 0.9];

/** Mainsail point for chord fraction u (luff 0 -> leech 1) and height v (0 -> 1). */
export function mainPoint(u, v) {
  const luffBottom = BOOM_HEIGHT + 0.45;
  const luffTop = MAST_HEIGHT - 0.5;
  const luff = mastPoint((luffBottom + (luffTop - luffBottom) * v) / MAST_HEIGHT);
  const foot = BOOM_LENGTH - 0.6;
  const head = 3.8;
  const roach = 2.1 * Math.pow(Math.sin(Math.PI * Math.min(v, 0.97)), 0.7) * (1 - v * 0.4);
  const chord = foot * (1 - v) + head * v + roach;
  const angle = BOOM_ANGLE - 0.2 * Math.pow(v, 1.3); // twists open toward the head
  const dir = new Vector3(-Math.cos(angle), 0, Math.sin(angle));
  const perp = new Vector3(-Math.sin(angle), 0, -Math.cos(angle)); // to leeward
  const depth = chord * 0.1 * Math.sin(Math.PI * Math.pow(u, 0.85)) * smooth(0, 0.1, v) * (1 - 0.3 * v);
  return luff.add(dir.multiplyScalar(u * chord)).add(perp.multiplyScalar(depth));
}

const JIB_TACK = new Vector3(X_BOW - 1.0, deckY(X_BOW - 1.0, 0) + 0.55, 0);
const JIB_HEAD = mastPoint(FORESTAY_AT - 0.025);
const JIB_CLEW = new Vector3(MAST_X - 2.2, deckY(MAST_X - 2.2, -2.9) + 1.05, -2.9);
export const JIB_BATTENS = [0.3, 0.55, 0.78];

export function jibPoint(u, v) {
  const L = JIB_TACK.clone().lerp(JIB_HEAD, v);
  const R = JIB_CLEW.clone().lerp(JIB_HEAD, v);
  const chord = R.clone().sub(L);
  const len = chord.length();
  const luffDir = JIB_HEAD.clone().sub(JIB_TACK).normalize();
  const perp = new Vector3().crossVectors(chord, luffDir).normalize();
  if (perp.z > 0) perp.negate(); // bulge to leeward
  const depth = len * 0.105 * Math.sin(Math.PI * Math.pow(u, 0.8)) * (1 - v * 0.5);
  return L.add(chord.multiplyScalar(u)).add(perp.multiplyScalar(depth));
}

/* ----------------------------------------------------------------- build */

export function createRig() {
  const group = new Group();

  const sparWhite = new MeshPhysicalMaterial({ color: 0xe9ecef, roughness: 0.35, clearcoat: 0.6 });
  const mastMat = new MeshStandardMaterial({ color: 0xc9ced4, roughness: 0.4, metalness: 0.1 });
  const wire = new LineBasicMaterial({ color: 0x252a31, transparent: true, opacity: 0.9 });

  // Mast: an oval section, deeper fore-and-aft, tapering toward the top.
  const mastGeo = new CylinderGeometry(0.2, 0.34, MAST_HEIGHT, 20, 1);
  mastGeo.translate(0, MAST_HEIGHT / 2, 0);
  mastGeo.scale(1, 1, 0.62);
  const mast = new Mesh(mastGeo, mastMat);
  mast.position.copy(MAST_BASE);
  mast.rotation.z = RAKE;
  mast.name = 'mast';
  group.add(mast);

  // Spreaders and the wires that run over their tips.
  const lines = [];
  const seg = (a, b) => lines.push(a.x, a.y, a.z, b.x, b.y, b.z);
  const spreaderTips = { 1: [], [-1]: [] };
  for (const [h, half] of SPREADERS) {
    const root = mastPoint(h);
    for (const side of [1, -1]) {
      const tip = root.clone().add(new Vector3(-Math.sin(SWEEP) * half, 0, side * Math.cos(SWEEP) * half));
      spreaderTips[side].push({ h, tip });
      const len = root.distanceTo(tip);
      const bar = new Mesh(new BoxGeometry(len, 0.07, 0.24), mastMat);
      bar.position.copy(root).lerp(tip, 0.5);
      bar.rotation.y = Math.atan2(-(tip.z - root.z), tip.x - root.x);
      group.add(bar);
    }
  }
  for (const side of [1, -1]) {
    const cx = MAST_X - 1.3;
    const plate = new Vector3(cx, deckY(cx, side * (halfBeam(cx) - 0.25)), side * (halfBeam(cx) - 0.25));
    const tips = spreaderTips[side];
    // cap shroud over every tip to the top
    let prev = plate;
    for (const { tip } of tips) {
      seg(prev, tip);
      prev = tip;
    }
    seg(prev, mastPoint(0.93));
    // diagonals: each panel's lower wire to the mast at the next spreader
    seg(plate, mastPoint(SPREADERS[0][0]));
    for (let i = 0; i < tips.length - 1; i++) seg(tips[i].tip, mastPoint(SPREADERS[i + 1][0]));
  }
  const forestayBottom = new Vector3(X_BOW - 0.8, deckY(X_BOW - 0.8, 0) + 0.15, 0);
  seg(forestayBottom, mastPoint(FORESTAY_AT));
  const backstayFoot = new Vector3(X_STERN + 0.4, deckY(X_STERN + 0.4, 0), 0);
  seg(backstayFoot, mastPoint(0.995));

  // Boom: big, round and white; it carries the furled mainsail inside.
  const boom = new Group();
  boom.position.copy(mastPoint(BOOM_HEIGHT / MAST_HEIGHT)).add(new Vector3(-0.45, 0, 0));
  boom.rotation.y = BOOM_ANGLE;
  const tube = new Mesh(new CylinderGeometry(0.44, 0.44, BOOM_LENGTH, 32, 1), sparWhite);
  tube.rotation.z = Math.PI / 2;
  tube.position.x = -BOOM_LENGTH / 2;
  tube.scale.set(1, 1, 0.86);
  boom.add(tube);
  const cap = new Mesh(new SphereGeometry(0.44, 24, 12), sparWhite);
  cap.scale.set(0.55, 1, 0.86);
  cap.position.x = -BOOM_LENGTH;
  boom.add(cap);
  const capInner = cap.clone();
  capInner.position.x = 0;
  boom.add(capInner);
  boom.name = 'boom';
  group.add(boom);

  // Mainsheet: from the boom to the traveller on the arch.
  const sheetTop = new Vector3(-BOOM_LENGTH * 0.745, -0.4, 0).applyAxisAngle(new Vector3(0, 1, 0), BOOM_ANGLE).add(boom.position);
  seg(sheetTop, new Vector3(sheetTop.x, deckY(sheetTop.x, 0) + 2.25, sheetTop.z * 0.6));

  // Sails
  const mainMat = sailMaterial(sailTexture(MAIN_BATTENS));
  const main = new Mesh(surface(mainPoint, 24, 48), mainMat);
  main.name = 'main';
  group.add(main);
  const jibMat = sailMaterial(sailTexture(JIB_BATTENS));
  const jib = new Mesh(surface(jibPoint, 20, 40), jibMat);
  jib.name = 'jib';
  group.add(jib);
  // jib sheet to the leeward track
  seg(JIB_CLEW, new Vector3(JIB_CLEW.x - 0.6, deckY(JIB_CLEW.x - 0.6, -3.2), -3.2));

  const rigging = new LineSegments(new BufferGeometry(), wire);
  rigging.geometry.setAttribute('position', new Float32BufferAttribute(lines, 3));
  rigging.name = 'rigging';
  group.add(rigging);

  return { group, parts: { mast, boom, main, jib, rigging } };
}
