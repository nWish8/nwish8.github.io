/**
 * Hull, deck, transom and coachroof geometry, lofted from the curve tables in
 * spec.js.
 *
 * The whole vessel is generated from ~40 numbers. That is the point: the same
 * station / waterline / buttock curves that define the surface are what the
 * blueprint scene draws, so the lines plan is the actual construction geometry
 * rather than a wireframe of a triangle mesh.
 */

import { BufferGeometry, BufferAttribute } from 'three';
import { monotoneCurve, lerp } from '../lib/curves.js';
import * as spec from './spec.js';

// Sampled curve functions, built once at module load.
const deckBeamAt = monotoneCurve(spec.deckBeamCurve);
const wlBeamAt = monotoneCurve(spec.waterlineBeamCurve);
const sheerAt = monotoneCurve(spec.sheerCurve);
const rockerAt = monotoneCurve(spec.rockerCurve);
const exponentAt = monotoneCurve(spec.sectionExponentCurve);
const flareAt = monotoneCurve(spec.flareCurve);

// A stem of exactly zero beam collapses every forward station to a point,
// producing degenerate triangles and NaN vertex normals. Real carbon stems have
// a small finite radius anyway.
const MIN_HALF_BEAM = 0.055;

/** Everything about one transverse station, in metres. */
export function stationAt(u) {
  return {
    x: u * spec.LOA,
    deckY: sheerAt(u),
    keelY: rockerAt(u),
    deckZ: Math.max(deckBeamAt(u) * spec.HALF_BEAM, MIN_HALF_BEAM),
    wlZ: Math.max(wlBeamAt(u) * spec.HALF_BEAM, MIN_HALF_BEAM * 0.8),
    exponent: exponentAt(u),
    flare: flareAt(u),
  };
}

/**
 * Half-section outline at station u, from the deck edge down to the keel.
 *
 * Two regimes joined at the waterline:
 *   - topsides, deck edge to DWL: mostly straight, easing outboard by `flare`
 *   - underwater, DWL to keel: superellipse |z/b|^n + |y/d|^n = 1, where n
 *     sweeps from ~1.1 forward (fine V entry) to ~3.4 aft (flat U sections)
 *
 * @returns {{y: number, z: number}[]} ordered deck edge -> keel, z >= 0
 */
export function halfSection(u, nTop = spec.RESOLUTION.sectionTop, nBottom = spec.RESOLUTION.sectionBottom) {
  const st = stationAt(u);
  const pts = [];

  // Forward of the forefoot the keel line rises above the DWL, so the split
  // between topside and underwater regimes is the keel line itself, not y = 0.
  // Without this the "underwater" run inverts and the section climbs back up.
  const splitY = Math.max(st.keelY, 0);

  // Topsides. t: 0 at the deck edge, 1 at the split.
  for (let i = 0; i < nTop; i++) {
    const t = i / nTop;
    // Flare pushes the midpoint of the topside outboard of the straight line.
    const bulge = Math.sin(Math.PI * t) * st.flare * (st.deckZ - st.wlZ) * 0.5;
    pts.push({
      y: lerp(st.deckY, splitY, t),
      z: lerp(st.deckZ, st.wlZ, t) + bulge,
    });
  }

  // Underwater body. s: 0 at the split, 1 at the keel line.
  const depth = splitY - st.keelY; // >= 0 by construction
  const n = st.exponent;
  for (let i = 0; i <= nBottom; i++) {
    const s = i / nBottom;
    // z = b * (1 - s^n)^(1/n)
    const z = st.wlZ * Math.pow(Math.max(0, 1 - Math.pow(s, n)), 1 / n);
    pts.push({ y: splitY - s * depth, z });
  }

  return pts;
}

/**
 * Depth of the hull surface at station u and half-breadth z, searched upward
 * from the keel. Topside flare means a given offset can cut the section twice;
 * the lower crossing is the one that matters for mounting appendages and for
 * drawing buttock lines.
 *
 * @returns {number|null} y, or null if the offset is outside the section
 */
export function hullDepthAt(u, z, nTop = 12, nBottom = 30) {
  const pts = halfSection(u, nTop, nBottom);
  for (let i = pts.length - 1; i > 0; i--) {
    const a = pts[i];
    const b = pts[i - 1];
    if (z >= Math.min(a.z, b.z) && z <= Math.max(a.z, b.z)) {
      const span = b.z - a.z;
      const t = Math.abs(span) < 1e-9 ? 0 : (z - a.z) / span;
      return lerp(a.y, b.y, t);
    }
  }
  return null;
}

/**
 * Build the hull shell as one continuous surface: port deck edge, down and
 * around the keel, back up to the starboard deck edge. Sharing the keel-line
 * vertices avoids a visible seam on the centreline.
 */
export function buildHullGeometry(res = spec.RESOLUTION) {
  const { stations, sectionTop, sectionBottom } = res;
  const perHalf = sectionTop + sectionBottom + 1; // points in one half-section
  const perRing = perHalf * 2 - 1; // shared keel vertex
  const ringCount = stations + 1;

  const positions = new Float32Array(ringCount * perRing * 3);
  const uvs = new Float32Array(ringCount * perRing * 2);

  for (let i = 0; i < ringCount; i++) {
    const u = i / stations;
    const half = halfSection(u, sectionTop, sectionBottom);
    const x = u * spec.LOA;

    for (let j = 0; j < perRing; j++) {
      // j runs port deck edge (0) -> keel (perHalf-1, shared) -> starboard deck
      // edge (perRing-1). halfSection() is ordered deck -> keel, so the port run
      // indexes it forwards and the starboard run walks back out again.
      const port = j < perHalf;
      const p = port ? half[j] : half[2 * perHalf - 2 - j];
      const z = port ? -p.z : p.z;

      const vi = (i * perRing + j) * 3;
      positions[vi] = x;
      positions[vi + 1] = p.y;
      positions[vi + 2] = z;

      const ti = (i * perRing + j) * 2;
      uvs[ti] = u;
      uvs[ti + 1] = j / (perRing - 1);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
  geometry.setIndex(gridIndices(ringCount, perRing));
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Deck surface: spans port to starboard deck edge at each station, with camber
 * so water runs off. Slightly proud of the sheer line at the centreline.
 */
export function buildDeckGeometry(res = spec.RESOLUTION) {
  const stations = res.stations;
  const across = 24;
  const camber = 0.28;

  const positions = new Float32Array((stations + 1) * (across + 1) * 3);
  const uvs = new Float32Array((stations + 1) * (across + 1) * 2);

  for (let i = 0; i <= stations; i++) {
    const u = i / stations;
    const st = stationAt(u);
    for (let j = 0; j <= across; j++) {
      const t = j / across; // 0 = port, 1 = starboard
      const z = lerp(-st.deckZ, st.deckZ, t);
      const across01 = z / Math.max(st.deckZ, 1e-4);
      const vi = (i * (across + 1) + j) * 3;
      positions[vi] = st.x;
      positions[vi + 1] = st.deckY + camber * (1 - across01 * across01);
      positions[vi + 2] = z;

      const ti = (i * (across + 1) + j) * 2;
      uvs[ti] = u;
      uvs[ti + 1] = t;
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
  geometry.setIndex(gridIndices(stations + 1, across + 1, true));
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Transom: caps the aft end. Fan-triangulated from the centroid of the closing
 * loop (hull section plus deck line), raked aft with height.
 */
export function buildTransomGeometry(res = spec.RESOLUTION) {
  const st = stationAt(1);
  const half = halfSection(1, res.sectionTop, res.sectionBottom);
  const rake = 1.35; // aft offset per metre of height above the keel line

  const loop = [];
  for (let i = half.length - 1; i >= 0; i--) loop.push({ y: half[i].y, z: -half[i].z });
  for (let i = 1; i < half.length; i++) loop.push({ y: half[i].y, z: half[i].z });

  const cy = loop.reduce((a, p) => a + p.y, 0) / loop.length;
  const positions = [];
  const rakeX = (y) => st.x + (y - st.keelY) * rake * 0.12;

  for (let i = 0; i < loop.length - 1; i++) {
    const a = loop[i];
    const b = loop[i + 1];
    // Centroid, then the two rim points: outward-facing winding.
    positions.push(rakeX(cy), cy, 0);
    positions.push(rakeX(b.y), b.y, b.z);
    positions.push(rakeX(a.y), a.y, a.z);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Low, rounded coachroof lofted along the deck. */
export function buildCoachroofGeometry(res = spec.RESOLUTION) {
  const { startU, endU, height, beamFraction } = spec.coachroof;
  const along = 48;
  const around = 20;

  const positions = new Float32Array((along + 1) * (around + 1) * 3);

  for (let i = 0; i <= along; i++) {
    const t = i / along;
    const u = lerp(startU, endU, t);
    const st = stationAt(u);
    // Taper the ends so it blends into the deck rather than stopping square.
    const endTaper = Math.sin(Math.PI * Math.min(1, Math.max(0, t))) ** 0.35;
    const halfWidth = st.deckZ * beamFraction * endTaper;
    const h = height * endTaper;
    const baseY = st.deckY + 0.22;

    for (let j = 0; j <= around; j++) {
      const a = (j / around) * Math.PI; // 0 = starboard base, PI = port base
      // Rounded-rectangle cross-section (superellipse, n = 3.5).
      const c = Math.cos(a);
      const s = Math.sin(a);
      const n = 3.5;
      const k = Math.pow(Math.pow(Math.abs(c), n) + Math.pow(Math.abs(s), n), -1 / n);
      const vi = (i * (around + 1) + j) * 3;
      positions[vi] = st.x;
      positions[vi + 1] = baseY + k * s * h;
      positions[vi + 2] = k * c * halfWidth;
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(gridIndices(along + 1, around + 1));
  geometry.computeVertexNormals();
  return geometry;
}

/** Triangle indices for a rows x cols vertex grid. */
function gridIndices(rows, cols, flip = false) {
  const idx = [];
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      if (flip) {
        idx.push(a, b, d, a, d, c);
      } else {
        idx.push(a, d, b, a, c, d);
      }
    }
  }
  return idx;
}

export { gridIndices };
