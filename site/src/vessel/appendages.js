/**
 * Foil-section appendages: fin keel, torpedo bulb, twin rudders.
 *
 * The fin and rudders share one NACA 4-digit symmetric section generator, which
 * is what these are in reality -- a keel drawn as a flat plate reads wrong to
 * anyone who has antifouled one.
 */

import { BufferGeometry, BufferAttribute, Vector3 } from 'three';
import { lerp } from '../lib/curves.js';
import { gridIndices, stationAt, hullDepthAt } from './hull.js';
import * as spec from './spec.js';

/**
 * NACA 4-digit symmetric half-thickness at chord fraction c.
 * Final coefficient is -0.1036 rather than the classic -0.1015 so the trailing
 * edge closes exactly, avoiding a sliver of open geometry at the tail.
 */
function nacaHalfThickness(c, thicknessRatio) {
  const x = Math.min(Math.max(c, 0), 1);
  return (
    5 *
    thicknessRatio *
    (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4)
  );
}

/**
 * Loft a symmetric foil.
 *
 * Local frame: chord along +x, thickness along +/-z, span downward along -y
 * with the root at the origin.
 */
export function buildFoilGeometry({
  rootChord,
  tipChord,
  span,
  thickness,
  sweep = 0,
  spanSteps = 18,
  chordSteps = 26,
  tipRound = 0.12,
}) {
  const ring = chordSteps * 2; // upper surface out, lower surface back
  const rows = spanSteps + 1;
  const positions = new Float32Array(rows * ring * 3);

  for (let i = 0; i < rows; i++) {
    const v = i / spanSteps;
    const chord = lerp(rootChord, tipChord, v);
    const leadingEdgeX = sweep * v;
    const y = -span * v;
    // Round the last few percent of span so the tip is not a razor edge.
    const tipScale = v > 1 - tipRound ? Math.sqrt(Math.max(0, 1 - ((v - (1 - tipRound)) / tipRound) ** 2)) : 1;
    const tRatio = (thickness / rootChord) * tipScale;

    for (let j = 0; j < ring; j++) {
      const upper = j < chordSteps;
      const c = upper ? j / (chordSteps - 1) : (ring - 1 - j) / (chordSteps - 1);
      const halfT = nacaHalfThickness(c, tRatio) * chord;
      const vi = (i * ring + j) * 3;
      positions[vi] = leadingEdgeX + c * chord;
      positions[vi + 1] = y;
      positions[vi + 2] = upper ? halfT : -halfT;
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(gridIndices(rows, ring, true));
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Torpedo bulb: body of revolution with an elliptical nose and a long fine
 * tail, which is roughly how lead bulbs are actually shaped for low drag.
 */
export function buildBulbGeometry({ length, radius, lengthSteps = 40, radialSteps = 20 }) {
  const noseFraction = 0.32;
  const rows = lengthSteps + 1;
  const ring = radialSteps + 1;
  const positions = new Float32Array(rows * ring * 3);

  for (let i = 0; i < rows; i++) {
    const s = i / lengthSteps;
    let r;
    if (s < noseFraction) {
      // Elliptical nose.
      const t = (noseFraction - s) / noseFraction;
      r = radius * Math.sqrt(Math.max(0, 1 - t * t));
    } else {
      // Fine run aft.
      const t = (s - noseFraction) / (1 - noseFraction);
      r = radius * Math.pow(Math.max(0, 1 - Math.pow(t, 1.8)), 0.6);
    }

    for (let j = 0; j < ring; j++) {
      const a = (j / radialSteps) * Math.PI * 2;
      const vi = (i * ring + j) * 3;
      positions[vi] = s * length;
      positions[vi + 1] = Math.sin(a) * r;
      positions[vi + 2] = Math.cos(a) * r;
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(gridIndices(rows, ring));
  geometry.computeVertexNormals();
  return geometry;
}

/** Where the fin meets the canoe body, and how deep it runs. */
export function keelPlacement() {
  const st = stationAt(spec.keel.positionU);
  return {
    x: st.x - spec.keel.rootChord * 0.5,
    y: st.keelY + 0.05, // slight overlap so there is no gap at the root
    finSpan: spec.keel.draft - -st.keelY - spec.keel.bulb.radius,
  };
}

/**
 * Placement for the two rudder blades.
 *
 * The root has to sit on the hull surface *at the blade's own offset from the
 * centreline*, not at the keel line. Using the keel line leaves the blades
 * hanging in open water a metre below the canoe body.
 */
export function rudderPlacements() {
  const u = spec.rudders.positionU;
  const st = stationAt(u);
  return [-1, 1].map((side) => {
    const surfaceY = hullDepthAt(u, spec.rudders.offsetZ);
    return {
      side,
      x: st.x - spec.rudders.chord * 0.4,
      // Overlap slightly into the hull so no seam shows at the root.
      y: (surfaceY ?? st.keelY) + 0.12,
      z: side * spec.rudders.offsetZ,
      cant: side * spec.rudders.cant,
    };
  });
}

/** A thin cylinder spanning two points -- rigging wire, spreaders, stanchions. */
export function buildStrutGeometry(a, b, radius, radialSteps = 8) {
  const dir = new Vector3().subVectors(b, a);
  const length = dir.length();
  const rows = 2;
  const ring = radialSteps + 1;
  const positions = new Float32Array(rows * ring * 3);

  // Any vector not parallel to dir works as a seed for the perpendicular basis.
  const axis = dir.clone().normalize();
  const seed = Math.abs(axis.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
  const u = new Vector3().crossVectors(axis, seed).normalize();
  const w = new Vector3().crossVectors(axis, u).normalize();

  for (let i = 0; i < rows; i++) {
    const base = i === 0 ? a : b;
    for (let j = 0; j < ring; j++) {
      const ang = (j / radialSteps) * Math.PI * 2;
      const off = u
        .clone()
        .multiplyScalar(Math.cos(ang) * radius)
        .addScaledVector(w, Math.sin(ang) * radius);
      const vi = (i * ring + j) * 3;
      positions[vi] = base.x + off.x;
      positions[vi + 1] = base.y + off.y;
      positions[vi + 2] = base.z + off.z;
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(gridIndices(rows, ring));
  geometry.computeVertexNormals();
  geometry.userData.length = length;
  return geometry;
}
