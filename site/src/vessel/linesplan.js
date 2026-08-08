/**
 * Lines plan: stations, waterlines, buttocks and profile outline.
 *
 * This is why the hull is generated rather than imported. Wireframing an
 * imported mesh gives triangle soup; here the blueprint is drawn from the same
 * station / waterline / buttock curves a naval architect would fair the hull
 * with, because those curves *are* the construction geometry.
 *
 * Every line carries an `aReveal` attribute in [0,1]. The blueprint material
 * discards fragments above a progress uniform, so the drawing draws itself in a
 * controlled order rather than all at once.
 */

import { BufferGeometry, BufferAttribute } from 'three';
import { lerp } from '../lib/curves.js';
import { halfSection, stationAt, hullDepthAt } from './hull.js';
import * as spec from './spec.js';

/** Accumulates polylines into a single LineSegments buffer. */
class SegmentBuilder {
  constructor() {
    this.positions = [];
    this.reveals = [];
  }

  /** Append a polyline, mapping its length onto [revealStart, revealEnd]. */
  add(points, revealStart, revealEnd) {
    if (points.length < 2) return;
    const spans = points.length - 1;
    for (let i = 0; i < spans; i++) {
      const a = points[i];
      const b = points[i + 1];
      this.positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
      this.reveals.push(lerp(revealStart, revealEnd, i / spans), lerp(revealStart, revealEnd, (i + 1) / spans));
    }
  }

  build() {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute('aReveal', new BufferAttribute(new Float32Array(this.reveals), 1));
    return geometry;
  }
}

/** Full transverse section ring at u, port deck edge round to starboard. */
function stationRing(u) {
  const half = halfSection(u, 12, 30);
  const st = stationAt(u);
  const ring = [];
  for (let i = half.length - 1; i >= 0; i--) ring.push({ x: st.x, y: half[i].y, z: -half[i].z });
  for (let i = 1; i < half.length; i++) ring.push({ x: st.x, y: half[i].y, z: half[i].z });
  return ring;
}

/**
 * Half-breadth of the hull at station u and height y, or null if that height is
 * outside the section. Sections are ordered top-down, so this is a linear scan
 * for the bracketing pair.
 */
function breadthAt(u, y) {
  const pts = halfSection(u, 12, 30);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (y <= a.y && y >= b.y) {
      const span = a.y - b.y;
      const t = span < 1e-9 ? 0 : (a.y - y) / span;
      return lerp(a.z, b.z, t);
    }
  }
  return null;
}

const STATION_COUNT = 21;
const WATERLINE_HEIGHTS = [-1.6, -1.2, -0.8, -0.4, 0, 0.9, 1.8, 2.7];
const BUTTOCK_OFFSETS = [0.9, 1.9, 2.9, 3.8];

/** Transverse sections -- the body plan. */
export function buildStationLines() {
  const b = new SegmentBuilder();
  for (let i = 0; i <= STATION_COUNT; i++) {
    const u = i / STATION_COUNT;
    const order = i / STATION_COUNT;
    b.add(stationRing(u), 0.08 + order * 0.42, 0.14 + order * 0.42);
  }
  return b.build();
}

/** Horizontal cuts -- the half-breadth plan, mirrored to both sides. */
export function buildWaterlines() {
  const b = new SegmentBuilder();
  const steps = 130;
  WATERLINE_HEIGHTS.forEach((y, index) => {
    const order = index / WATERLINE_HEIGHTS.length;
    for (const side of [-1, 1]) {
      const pts = [];
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const z = breadthAt(u, y);
        if (z === null) {
          // Height leaves the hull: flush what we have and start a new run.
          if (pts.length > 1) b.add([...pts], 0.36 + order * 0.3, 0.52 + order * 0.3);
          pts.length = 0;
          continue;
        }
        pts.push({ x: u * spec.LOA, y, z: side * z });
      }
      if (pts.length > 1) b.add(pts, 0.36 + order * 0.3, 0.52 + order * 0.3);
    }
  });
  return b.build();
}

/** Longitudinal vertical cuts -- buttock lines in profile. */
export function buildButtocks() {
  const b = new SegmentBuilder();
  const steps = 130;
  BUTTOCK_OFFSETS.forEach((z, index) => {
    const order = index / BUTTOCK_OFFSETS.length;
    for (const side of [-1, 1]) {
      const pts = [];
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const y = hullDepthAt(u, z);
        if (y === null) {
          if (pts.length > 1) b.add([...pts], 0.5 + order * 0.32, 0.66 + order * 0.32);
          pts.length = 0;
          continue;
        }
        pts.push({ x: u * spec.LOA, y, z: side * z });
      }
      if (pts.length > 1) b.add(pts, 0.5 + order * 0.32, 0.66 + order * 0.32);
    }
  });
  return b.build();
}

/**
 * Profile outline: sheer, keel line and centreline stem/transom. Drawn first
 * so the silhouette establishes itself before the interior lines fill in.
 */
export function buildProfileLines() {
  const b = new SegmentBuilder();
  const steps = 150;

  const sheer = [];
  const keel = [];
  const deckEdgePort = [];
  const deckEdgeStbd = [];

  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const st = stationAt(u);
    sheer.push({ x: st.x, y: st.deckY, z: 0 });
    keel.push({ x: st.x, y: st.keelY, z: 0 });
    deckEdgePort.push({ x: st.x, y: st.deckY, z: -st.deckZ });
    deckEdgeStbd.push({ x: st.x, y: st.deckY, z: st.deckZ });
  }

  b.add(sheer, 0.0, 0.16);
  b.add(keel, 0.0, 0.16);
  b.add(deckEdgePort, 0.04, 0.2);
  b.add(deckEdgeStbd, 0.04, 0.2);

  // Stem and transom close the profile.
  const bow = stationAt(0);
  const stern = stationAt(1);
  b.add([{ x: bow.x, y: bow.deckY, z: 0 }, { x: bow.x, y: bow.keelY, z: 0 }], 0.0, 0.06);
  b.add([{ x: stern.x, y: stern.deckY, z: 0 }, { x: stern.x, y: stern.keelY, z: 0 }], 0.0, 0.06);

  // Design waterline, run past both perpendiculars as a drawing datum does.
  b.add(
    [
      { x: -2, y: 0, z: 0 },
      { x: spec.LOA + 2, y: 0, z: 0 },
    ],
    0.0,
    0.1
  );

  // Appendage profile. The draft dimension points at the bulb, so the keel has
  // to be part of the drawing rather than vanishing with the solids.
  const keelSt = stationAt(spec.keel.positionU);
  const rootX = keelSt.x - spec.keel.rootChord * 0.5;
  const rootY = keelSt.keelY + 0.05;
  const tipY = -spec.keel.draft + spec.keel.bulb.radius;
  const tipX = rootX + spec.keel.sweep;
  b.add(
    [
      { x: rootX, y: rootY, z: 0 },
      { x: tipX, y: tipY, z: 0 },
      { x: tipX + spec.keel.tipChord, y: tipY, z: 0 },
      { x: rootX + spec.keel.rootChord, y: rootY, z: 0 },
    ],
    0.12,
    0.28
  );

  // Bulb, as a flattened ellipse in profile.
  const bulbX = tipX + spec.keel.tipChord * 0.5 - spec.keel.bulb.length * 0.42;
  const bulb = [];
  for (let i = 0; i <= 40; i++) {
    const t = (i / 40) * Math.PI * 2;
    bulb.push({
      x: bulbX + spec.keel.bulb.length * (0.5 + 0.5 * Math.cos(t)),
      y: tipY + spec.keel.bulb.radius * Math.sin(t),
      z: 0,
    });
  }
  b.add(bulb, 0.14, 0.3);

  const rudSt = stationAt(spec.rudders.positionU);
  const rudX = rudSt.x - spec.rudders.chord * 0.4;
  const rudTop = (hullDepthAt(spec.rudders.positionU, spec.rudders.offsetZ) ?? rudSt.keelY) + 0.12;
  b.add(
    [
      { x: rudX, y: rudTop, z: 0 },
      { x: rudX + 0.4, y: rudTop - spec.rudders.span, z: 0 },
      { x: rudX + 0.4 + spec.rudders.chord * 0.62, y: rudTop - spec.rudders.span, z: 0 },
      { x: rudX + spec.rudders.chord, y: rudTop, z: 0 },
    ],
    0.16,
    0.3
  );

  return b.build();
}

/**
 * Anchors for the DOM dimension labels overlaid on the blueprint.
 *
 * Placed clear of the drawing itself: LOA below the bulb rather than through
 * it, draft outboard of the fin. Air draft is deliberately absent -- the rig is
 * not part of a lines plan, so a callout pointing at empty space would be worse
 * than none.
 */
export function dimensionAnchors() {
  const mid = stationAt(0.62);
  return [
    { id: 'loa', label: 'LOA', value: `${spec.LOA.toFixed(1)} m`, position: [spec.LOA * 0.5, -9.4, 0] },
    { id: 'beam', label: 'BEAM', value: `${spec.BMAX.toFixed(1)} m`, position: [mid.x, mid.deckY + 2.4, 0] },
    {
      id: 'draft',
      label: 'DRAFT',
      value: `${spec.keel.draft.toFixed(1)} m`,
      position: [spec.keel.positionU * spec.LOA - 11.5, -spec.keel.draft * 0.62, 0],
    },
    { id: 'dwl', label: 'DWL', value: '0.00', position: [-3.5, 0, 0] },
  ];
}
