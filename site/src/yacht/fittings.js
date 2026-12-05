/**
 * Deck fittings, placed from the reference photographs: a white arch over
 * the sail-handling cockpit carrying the mainsheet, a companionway with a
 * glazed dodger beneath it, twin wheels with consoles further aft, white
 * cockpit coamings, black winches, a round canister on the aft deck, and
 * guardrails all round. Positions are by eye, not from a deck plan.
 */

import {
  Group,
  Mesh,
  BoxGeometry,
  CylinderGeometry,
  TorusGeometry,
  TubeGeometry,
  CatmullRomCurve3,
  ExtrudeGeometry,
  Shape,
  BufferGeometry,
  Float32BufferAttribute,
  LineSegments,
  LineBasicMaterial,
  MeshStandardMaterial,
  MeshPhysicalMaterial,
  Vector3,
} from 'three';
import { X_STERN, X_BOW, deckY, halfBeam } from './hull.js';

export const ARCH_X = -7.9;

const gel = new MeshPhysicalMaterial({ color: 0xf1f3f4, roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.2 });
const winchMat = new MeshStandardMaterial({ color: 0x15171a, roughness: 0.45, metalness: 0.35 });
const chrome = new MeshStandardMaterial({ color: 0xd4d8dc, roughness: 0.22, metalness: 1 });
const glass = new MeshPhysicalMaterial({ color: 0x1a2129, roughness: 0.06, metalness: 0.1, clearcoat: 1 });
const cushion = new MeshStandardMaterial({ color: 0x24324a, roughness: 0.9 });
const screen = new MeshStandardMaterial({ color: 0x07090b, roughness: 0.2, metalness: 0.2 });

/** A rounded-corner rectangle (in plan) extruded up by height, sat on the deck. */
function pod(x0, x1, z0, z1, height, radius = 0.35, material = gel) {
  const w = x1 - x0;
  const d = z1 - z0;
  const r = Math.min(radius, w / 2, d / 2);
  const s = new Shape();
  s.moveTo(r, 0);
  s.lineTo(w - r, 0);
  s.quadraticCurveTo(w, 0, w, r);
  s.lineTo(w, d - r);
  s.quadraticCurveTo(w, d, w - r, d);
  s.lineTo(r, d);
  s.quadraticCurveTo(0, d, 0, d - r);
  s.lineTo(0, r);
  s.quadraticCurveTo(0, 0, r, 0);
  const g = new ExtrudeGeometry(s, { depth: height, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2 });
  g.rotateX(-Math.PI / 2); // extrude up; shape Y -> -Z
  const m = new Mesh(g, material);
  const base = Math.min(deckY(x0, z0), deckY(x1, z1), deckY(x0, z1), deckY(x1, z0));
  m.position.set(x0, base - 0.05, z1); // shape's +Y runs toward -Z after the turn
  return m;
}

function winch(x, z, scale = 1) {
  const g = new Group();
  const drum = new Mesh(new CylinderGeometry(0.2 * scale, 0.26 * scale, 0.34 * scale, 24), winchMat);
  drum.position.y = 0.17 * scale;
  const top = new Mesh(new CylinderGeometry(0.13 * scale, 0.2 * scale, 0.08 * scale, 24), chrome);
  top.position.y = 0.38 * scale;
  g.add(drum, top);
  g.position.set(x, deckY(x, z), z);
  return g;
}

function wheel(x, z) {
  const g = new Group();
  const rim = new Mesh(new TorusGeometry(0.85, 0.032, 10, 64), chrome);
  g.add(rim);
  for (let i = 0; i < 6; i++) {
    const spoke = new Mesh(new CylinderGeometry(0.016, 0.016, 0.85, 6), chrome);
    spoke.rotation.z = (i * Math.PI) / 3;
    spoke.position.set(-Math.sin(spoke.rotation.z) * 0.425, Math.cos(spoke.rotation.z) * 0.425, 0);
    g.add(spoke);
  }
  const hub = new Mesh(new CylinderGeometry(0.09, 0.09, 0.18, 16), chrome);
  hub.rotation.x = Math.PI / 2;
  g.add(hub);
  g.rotation.y = Math.PI / 2; // wheel plane across the boat, facing aft
  g.position.set(x, deckY(x, z) + 1.0, z);
  return g;
}

export function createFittings() {
  const group = new Group();
  const add = (o, name) => {
    if (name) o.name = name;
    group.add(o);
    return o;
  };

  // --- Arch over the sail-handling cockpit (carries the mainsheet traveller)
  const archY = deckY(ARCH_X, 0);
  const span = 2.75;
  const archPath = new CatmullRomCurve3([
    new Vector3(ARCH_X, archY, span + 0.15),
    new Vector3(ARCH_X, archY + 1.4, span + 0.05),
    new Vector3(ARCH_X, archY + 2.05, span - 0.45),
    new Vector3(ARCH_X, archY + 2.2, 0),
    new Vector3(ARCH_X, archY + 2.05, -span + 0.45),
    new Vector3(ARCH_X, archY + 1.4, -span - 0.05),
    new Vector3(ARCH_X, archY, -span - 0.15),
  ]);
  const arch = add(new Mesh(new TubeGeometry(archPath, 80, 0.15, 14), gel), 'arch');
  arch.scale.set(1.6, 1, 1); // broader fore-and-aft than thick, as in the photos
  arch.position.x = -ARCH_X * 0.6; // keep it centred after the scale
  for (const z of [-0.85, 0.85]) {
    const post = add(new Mesh(new CylinderGeometry(0.07, 0.07, 2.1, 12), gel));
    post.position.set(ARCH_X + 0.15, archY + 1.05, z);
  }

  // --- Companionway to the nav station, with its glazed dodger, under the arch
  add(pod(ARCH_X - 0.4, ARCH_X + 1.5, -0.8, 0.8, 0.75, 0.25), 'companionway');
  const dodger = add(new Mesh(new BoxGeometry(1.2, 0.55, 1.5), glass), 'dodger');
  dodger.position.set(ARCH_X + 0.95, archY + 1.05, 0);

  // --- Cockpit coamings: sail-handling cockpit and the aft (helm) cockpit
  for (const side of [1, -1]) {
    const zIn = side * 1.9;
    const zOut = side * 3.15;
    add(pod(ARCH_X - 3.4, ARCH_X + 3.6, Math.min(zIn, zOut), Math.max(zIn, zOut), 0.55, 0.45), 'coaming');
    add(pod(-14.6, -11.4, side > 0 ? 2.2 : -3.0, side > 0 ? 3.0 : -2.2, 0.55, 0.35), 'coaming');
  }
  // guest cockpit forward of the arch: low seats round a table, navy cushions
  add(pod(-2.8, 1.6, -2.6, 2.6, 0.38, 0.8), 'guest cockpit');
  const seat = add(new Mesh(new BoxGeometry(3.8, 0.12, 4.4), cushion));
  seat.position.set(-0.6, deckY(-0.6, 0) + 0.42, 0);

  // --- Helm: twin wheels, a console ahead of each
  for (const z of [1.55, -1.55]) {
    add(wheel(-13.4, z), 'wheel');
    add(pod(-12.75, -12.15, z - 0.45, z + 0.45, 0.95, 0.15), 'helm console');
    const face = add(new Mesh(new BoxGeometry(0.06, 0.38, 0.7), screen));
    face.position.set(-12.78, deckY(-12.5, z) + 0.8, z);
    face.rotation.z = 0.35;
  }

  // --- Winches
  for (const side of [1, -1]) {
    add(winch(ARCH_X + 1.6, side * 2.6, 1.15));
    add(winch(ARCH_X - 1.6, side * 2.65, 1.15));
    add(winch(ARCH_X - 3.6, side * 2.9, 1.25));
    add(winch(-1.0, side * 3.25, 1.0));
    add(winch(4.4, side * 0.75, 0.85));
  }

  // --- Round canister on the aft deck (port quarter, as photographed)
  const can = add(new Mesh(new CylinderGeometry(0.55, 0.55, 0.75, 32), gel), 'canister');
  can.position.set(-18.6, deckY(-18.6, 1.9) + 0.38, 1.9);

  // --- Flush hatches on the foredeck
  for (const x of [9, 12.5, 16]) {
    const h = add(new Mesh(new BoxGeometry(0.85, 0.04, 0.85), glass), 'hatch');
    h.position.set(x, deckY(x, 0) + 0.02, 0);
  }

  // --- Guardrails: stanchions every ~2.2 m, two wires, pulpit and pushpit
  const pts = [];
  const seg = (a, b) => pts.push(a.x, a.y, a.z, b.x, b.y, b.z);
  for (const side of [1, -1]) {
    let prev = null;
    for (let x = X_STERN + 1.2; x <= X_BOW - 2.2; x += 2.2) {
      const z = side * (halfBeam(x) - 0.12);
      const foot = new Vector3(x, deckY(x, z), z);
      const top = foot.clone().add(new Vector3(0, 0.72, 0));
      const stanchion = add(new Mesh(new CylinderGeometry(0.018, 0.022, 0.72, 6), chrome));
      stanchion.position.copy(foot).add(new Vector3(0, 0.36, 0));
      if (prev) {
        seg(prev, top);
        seg(prev.clone().add(new Vector3(0, -0.36, 0)), top.clone().add(new Vector3(0, -0.36, 0)));
      }
      prev = top;
    }
    // to the pulpit at the bow
    const bowTop = new Vector3(X_BOW - 0.6, deckY(X_BOW - 0.6, 0) + 0.72, side * 0.35);
    seg(prev, bowTop);
  }
  add(new LineSegments(
    new BufferGeometry().setAttribute('position', new Float32BufferAttribute(pts, 3)),
    new LineBasicMaterial({ color: 0x8a9096, transparent: true, opacity: 0.8 })
  ), 'lifelines');

  return { group };
}
