/**
 * Distant islands.
 *
 * These give the sea a horizon worth looking at and give the orbit something to
 * parallax against -- on empty ocean a 250-degree camera sweep reads as the
 * boat spinning rather than the camera moving.
 *
 * The quality/cost trade is deliberate. Geometry stays cheap (a few thousand
 * triangles each) because at two to seven kilometres through haze, silhouette
 * is nearly all that survives. Everything that reads as *detail* -- the beach
 * band, the tree line, rock on the steep faces, canopy mottling -- is done in
 * the fragment shader, where it costs a handful of ALU on a few hundred pixels
 * instead of thousands of vertices. Spending the budget the other way round
 * would buy relief nobody can resolve at that range.
 */

import {
  Group,
  Mesh,
  BufferGeometry,
  BufferAttribute,
  ShaderMaterial,
  Color,
  Vector3,
  DoubleSide,
} from 'three';
import { SUN_DIRECTION, CLEAR, GLSL_NOISE } from './atmosphere.js';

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

/** Value noise with a smooth interpolant, matching the shader's. */
function makeNoise(rng) {
  const table = new Float32Array(4096);
  for (let i = 0; i < 4096; i++) table[i] = rng();
  const at = (x, y) => table[(((x * 1619) ^ (y * 31337)) >>> 0) & 4095];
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

/**
 * One island as a radial heightfield.
 *
 * Relief uses *ridged* fBm (1 − |2n − 1|) rather than plain fBm. Plain fBm
 * gives rounded lumps; ridged gives the sharp crests and steep valleys that
 * make a volcanic island silhouette read as one, which is the only thing
 * carrying at this distance.
 *
 * The rim is carried below the waterline so the shoreline is a genuine
 * intersection with the sea surface, not a seam that opens whenever a trough
 * passes.
 */
function islandGeometry({ radius, height, rings, segments, rng }) {
  const noise = makeNoise(rng);
  const warpA = rng() * 40;
  const warpB = rng() * 40;
  const lobes = 2 + Math.floor(rng() * 3);
  const lobePhase = rng() * Math.PI * 2;
  const peakOffset = { x: (rng() - 0.5) * 0.28, z: (rng() - 0.5) * 0.28 };

  const ridged = (x, y) => 1 - Math.abs(2 * noise(x, y) - 1);

  const rows = rings + 1;
  const positions = new Float32Array(rows * segments * 3);
  const elevation = new Float32Array(rows * segments);

  for (let i = 0; i < rows; i++) {
    // Overshoot past 1 so the skirt drops under the sea surface.
    const t = (i / rings) * 1.1;
    for (let j = 0; j < segments; j++) {
      const a = (j / segments) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);

      // Irregular outline: low-frequency lobes plus noise, so the islands do
      // not all read as circles.
      const outline =
        0.76 +
        0.2 * Math.sin(a * lobes + lobePhase) +
        0.13 * Math.sin(a * (lobes * 2 + 1) + lobePhase * 1.7) +
        0.16 * (noise(ca * 2.5 + warpA, sa * 2.5 + warpB) - 0.5);
      const r = t * radius * outline;

      // Sample position for relief, offset so the summit is not dead centre.
      const nx = ca * t * 2.6 + peakOffset.x * 2.6 + warpA;
      const nz = sa * t * 2.6 + peakOffset.z * 2.6 + warpB;

      const rn = Math.min(t, 1);
      const massif = Math.pow(Math.max(0, 1 - rn), 1.55);
      const relief =
        0.5 * ridged(nx * 1.1, nz * 1.1) +
        0.3 * ridged(nx * 2.7, nz * 2.7) +
        0.14 * ridged(nx * 6.1, nz * 6.1) +
        0.06 * ridged(nx * 13.0, nz * 13.0);

      let y = height * massif * (0.42 + 0.78 * relief);
      // Flatten the last stretch into a coastal plain rather than running the
      // slope straight into the sea.
      if (rn > 0.78) y *= Math.pow((1 - rn) / 0.22, 0.75);
      if (t > 1) y = -height * 0.3 * (t - 1) * 9;

      const vi = (i * segments + j) * 3;
      positions[vi] = ca * r;
      positions[vi + 1] = y;
      positions[vi + 2] = sa * r;
      elevation[i * segments + j] = Math.max(0, y) / height;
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
  geometry.setAttribute('aElevation', new BufferAttribute(elevation, 1));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Island surface shader.
 *
 * Banding is driven by elevation and slope: wet sand, dry beach, a noisy tree
 * line, canopy, then rock on anything too steep to hold vegetation. The tree
 * line is perturbed by noise specifically because a clean contour is the thing
 * that makes procedural terrain look procedural.
 */
function createIslandMaterial() {
  return new ShaderMaterial({
    side: DoubleSide,
    transparent: false,
    uniforms: {
      uSun: { value: SUN_DIRECTION.clone() },
      uSunColor: { value: CLEAR.sunColor.clone() },
      uSkyColor: { value: CLEAR.hemiSky.clone() },
      uFogColor: { value: CLEAR.horizon.clone() },
      uFogDensity: { value: CLEAR.fogDensity },
      uWeather: { value: 0 },
      uOpacity: { value: 1 },
    },
    vertexShader: /* glsl */ `
      attribute float aElevation;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying float vElev;
      void main() {
        vElev = aElevation;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun;
      uniform vec3 uSunColor;
      uniform vec3 uSkyColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uWeather;
      uniform float uOpacity;

      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying float vElev;

      ${GLSL_NOISE}

      void main() {
        vec3 n = normalize(vNormalW);
        float slope = 1.0 - clamp(n.y, 0.0, 1.0);

        // Mottling at two scales: canopy clumping and larger vegetation zones.
        vec2 p = vWorld.xz * 0.012;
        float clump = fbm(p * 3.2, 4);
        float zone = fbm(p * 0.7, 3);

        vec3 wetSand = vec3(0.62, 0.55, 0.44);
        vec3 drySand = vec3(0.88, 0.82, 0.66);
        vec3 scrub   = vec3(0.40, 0.47, 0.26);
        vec3 canopy  = vec3(0.13, 0.29, 0.16);
        vec3 deepBush= vec3(0.09, 0.22, 0.13);
        vec3 rock    = vec3(0.40, 0.36, 0.31);

        // Beach, then a tree line broken up by noise so it is not a contour.
        float treeLine = 0.055 + 0.05 * clump + 0.03 * zone;
        vec3 col = mix(wetSand, drySand, smoothstep(0.004, 0.022, vElev));
        col = mix(col, scrub, smoothstep(treeLine * 0.55, treeLine, vElev));
        col = mix(col, mix(canopy, deepBush, clump), smoothstep(treeLine, treeLine + 0.16, vElev));

        // Exposed rock where it is too steep to hold anything, and on the tops.
        float bare = smoothstep(0.42, 0.68, slope) + smoothstep(0.62, 0.92, vElev) * 0.7;
        col = mix(col, rock * (0.8 + 0.4 * clump), clamp(bare, 0.0, 1.0));

        // Lighting: a single key plus sky fill. Distant terrain does not need
        // more, and a full PBR path here would be spent on ~2% of the frame.
        float key = max(dot(n, uSun), 0.0);
        float fill = 0.5 + 0.5 * n.y;
        vec3 lit = col * (uSunColor * key * mix(1.35, 0.35, uWeather) + uSkyColor * fill * 0.55);

        // Low sun rakes the seaward faces.
        lit += uSunColor * pow(key, 3.0) * 0.18 * (1.0 - uWeather);

        float dist = length(cameraPosition - vWorld);
        float fogAmount = 1.0 - exp(-pow(uFogDensity * dist, 2.0));
        lit = mix(lit, uFogColor, clamp(fogAmount, 0.0, 1.0));

        gl_FragColor = vec4(lit, uOpacity);
      }
    `,
  });
}

/**
 * Archipelago layout in bearing/distance, so the spread around the horizon is
 * obvious at a glance.
 *
 * Distances are staggered deliberately: overlapping silhouettes at different
 * haze depths is what sells aerial perspective. A single ring of equidistant
 * islands looks like scenery on a turntable.
 */
const LAYOUT = [
  { bearing: 205, distance: 2300, radius: 620, height: 250 },
  { bearing: 246, distance: 4600, radius: 1050, height: 340 },
  { bearing: 292, distance: 3100, radius: 430, height: 140 },
  { bearing: 22, distance: 5400, radius: 1250, height: 300 },
  { bearing: 74, distance: 2700, radius: 380, height: 110 },
  { bearing: 128, distance: 6600, radius: 1500, height: 380 },
];

export function createIslands({ quality = 'high' } = {}) {
  const group = new Group();
  group.name = 'islands';
  const material = createIslandMaterial();

  const detail =
    quality === 'low'
      ? { rings: 18, segments: 40 }
      : quality === 'medium'
        ? { rings: 26, segments: 56 }
        : { rings: 36, segments: 76 };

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
      landRadius: spec.radius * 0.84,
      // Reef flat well beyond the beach -- the band the water turns turquoise.
      shoalRadius: spec.radius * 2.5,
    });
  });

  return {
    group,
    material,
    shoals,
    setOpacity(value) {
      material.uniforms.uOpacity.value = value;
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
