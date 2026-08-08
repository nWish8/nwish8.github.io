/**
 * Distant islands.
 *
 * These exist to give the sea a horizon worth looking at and to make the orbit
 * read as motion -- an empty ocean gives the eye no parallax, so a camera
 * sweeping 250 degrees around the boat looks like the boat is spinning rather
 * than the camera moving.
 *
 * Deliberately cheap: a few hundred triangles each, vertex-coloured, no
 * textures, no vegetation geometry. At two to seven kilometres through haze,
 * silhouette and colour banding are the only things that survive, so that is
 * all that is modelled. Detail spent here would be invisible.
 */

import {
  Group,
  Mesh,
  BufferGeometry,
  BufferAttribute,
  MeshStandardMaterial,
  Color,
  Vector3,
} from 'three';

/** Deterministic PRNG so the archipelago is identical on every load. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Cheap 2D value noise matching the shader's, for consistent-looking relief. */
function makeNoise(rng) {
  const table = new Float32Array(256);
  for (let i = 0; i < 256; i++) table[i] = rng();
  const at = (x, y) => table[(((x * 73) ^ (y * 179)) & 255)];
  return (x, y) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    return (
      at(ix, iy) * (1 - ux) * (1 - uy) +
      at(ix + 1, iy) * ux * (1 - uy) +
      at(ix, iy + 1) * (1 - ux) * uy +
      at(ix + 1, iy + 1) * ux * uy
    );
  };
}

const SAND = new Color(0xd8c8a0);
const SCRUB = new Color(0x5d7048);
const CANOPY = new Color(0x2c4a30);
const ROCK = new Color(0x5a5347);

/**
 * One island as a radial heightfield.
 *
 * The rim is carried below the waterline so the shoreline is a real
 * intersection with the sea surface rather than a seam that opens up whenever a
 * wave trough passes.
 */
function islandGeometry({ radius, height, rings = 26, segments = 56, rng }) {
  const noise = makeNoise(rng);
  const warpA = rng() * 10;
  const warpB = rng() * 10;
  const lobes = 2 + Math.floor(rng() * 3);
  const lobePhase = rng() * Math.PI * 2;

  const rows = rings + 1;
  const positions = new Float32Array(rows * segments * 3);
  const colors = new Float32Array(rows * segments * 3);
  const colour = new Color();

  for (let i = 0; i < rows; i++) {
    // Overshoot past 1 so the skirt drops under the sea surface.
    const t = (i / rings) * 1.12;
    for (let j = 0; j < segments; j++) {
      const a = (j / segments) * Math.PI * 2;

      // An irregular outline: a few low-frequency lobes plus noise, so the
      // islands do not all read as circles.
      const outline = 0.78 + 0.22 * Math.sin(a * lobes + lobePhase) + 0.16 * (noise(Math.cos(a) * 2 + warpA, Math.sin(a) * 2 + warpB) - 0.5);
      const r = t * radius * outline;

      // Relief: a central massif, ridged, falling to the shore.
      const rn = Math.min(t / 1.0, 1);
      const massif = Math.pow(Math.max(0, 1 - rn), 1.7);
      const ridge =
        0.62 +
        0.38 * noise(Math.cos(a) * t * 3.1 + warpA, Math.sin(a) * t * 3.1 + warpB) +
        0.18 * noise(Math.cos(a) * t * 7.3 + warpB, Math.sin(a) * t * 7.3 + warpA);
      let y = height * massif * ridge;
      // Below the rim the skirt plunges, giving a steep-to shoreline.
      if (t > 1) y = -height * 0.35 * (t - 1) * 8;

      const vi = (i * segments + j) * 3;
      positions[vi] = Math.cos(a) * r;
      positions[vi + 1] = y;
      positions[vi + 2] = Math.sin(a) * r;

      // Elevation banding: beach, scrub, canopy, exposed rock on the tops.
      const hn = Math.max(0, y) / height;
      if (hn < 0.045) colour.copy(SAND);
      else if (hn < 0.14) colour.copy(SAND).lerp(SCRUB, (hn - 0.045) / 0.095);
      else if (hn < 0.55) colour.copy(SCRUB).lerp(CANOPY, (hn - 0.14) / 0.41);
      else colour.copy(CANOPY).lerp(ROCK, Math.min(1, (hn - 0.55) / 0.4));

      colors[vi] = colour.r;
      colors[vi + 1] = colour.g;
      colors[vi + 2] = colour.b;
    }
  }

  const index = [];
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segments; j++) {
      const jn = (j + 1) % segments;
      const a = i * segments + j;
      const b = i * segments + jn;
      const c = (i + 1) * segments + j;
      const d = (i + 1) * segments + jn;
      index.push(a, d, c, a, b, d);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Archipelago layout, in bearing/distance rather than xz so the spread around
 * the horizon is obvious at a glance and easy to retune.
 *
 * Distances are staggered deliberately: overlapping silhouettes at different
 * haze depths is what sells aerial perspective. A single ring of equidistant
 * islands looks like scenery on a turntable.
 */
const LAYOUT = [
  { bearing: 205, distance: 2300, radius: 620, height: 210 },
  { bearing: 246, distance: 4600, radius: 1050, height: 300 },
  { bearing: 292, distance: 3100, radius: 430, height: 120 },
  { bearing: 22, distance: 5400, radius: 1250, height: 260 },
  { bearing: 74, distance: 2700, radius: 380, height: 95 },
  { bearing: 128, distance: 6600, radius: 1500, height: 330 },
];

export function createIslands({ quality = 'high' } = {}) {
  const group = new Group();
  group.name = 'islands';

  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.96,
    metalness: 0,
    fog: true,
    transparent: false,
    opacity: 1,
  });

  const detail =
    quality === 'low' ? { rings: 14, segments: 30 } : quality === 'medium' ? { rings: 20, segments: 42 } : { rings: 26, segments: 58 };

  const shoals = [];

  LAYOUT.forEach((spec, i) => {
    const rng = mulberry32(0x5eed + i * 7919);
    const geometry = islandGeometry({ radius: spec.radius, height: spec.height, rng, ...detail });
    const mesh = new Mesh(geometry, material);
    const a = (spec.bearing * Math.PI) / 180;
    mesh.position.set(Math.cos(a) * spec.distance, 0, Math.sin(a) * spec.distance);
    mesh.rotation.y = rng() * Math.PI * 2;
    group.add(mesh);

    shoals.push({
      position: mesh.position.clone(),
      landRadius: spec.radius * 0.86,
      // Reef flat extending well beyond the beach -- this is the band the water
      // shader turns turquoise.
      shoalRadius: spec.radius * 2.4,
    });
  });

  return {
    group,
    material,
    /** Shoal descriptors for water.setShoals(). */
    shoals,
    setOpacity(value) {
      material.opacity = value;
      material.transparent = value < 0.999;
      material.depthWrite = value > 0.5;
      group.visible = value > 0.004;
    },
    dispose() {
      group.traverse((o) => o.geometry?.dispose());
      material.dispose();
    },
  };
}

export { Vector3 };
