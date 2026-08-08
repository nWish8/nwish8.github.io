/**
 * The sea state: one definition, used by both the water shader and the CPU-side
 * buoyancy sampler.
 *
 * This module exists because the hull has to sit *in* the water. If the shader
 * and the physics each had their own idea of the surface, the boat would heave
 * and pitch to a swell that was not the one being drawn -- which reads worse
 * than no motion at all. Both sides consume the same spectrum array and the
 * same phase convention.
 *
 * Two things fix the "corduroy" regularity that a naive sum of sines gives:
 *
 *  1. Deep-water dispersion. Phase speed is c = sqrt(gL/2pi), so long swell
 *     outruns short chop and the components continuously de-synchronise. With a
 *     shared speed they beat against each other on a fixed period and the eye
 *     locks onto it immediately.
 *  2. A directional spreading function. Long swell stays near the primary
 *     bearing; short chop fans out widely. That is how real wind seas work, and
 *     it breaks up the parallel ridges.
 */

export const GRAVITY = 9.81;
export const WAVE_COUNT = 8;

/** Deterministic PRNG so the sea is identical every load. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Build the wave spectrum.
 *
 * @returns {{dirX:number,dirZ:number,k:number,amplitude:number,omega:number,phase:number,steepness:number,wavelength:number}[]}
 */
export function buildSpectrum({
  count = WAVE_COUNT,
  primaryBearing = 0.22,
  spread = 1.25,
  baseLength = 118,
  lengthRatio = 0.655,
  /*
    Sets the sea state. Surface variance is sum(A^2)/2, so significant wave
    height Hs = 4*sqrt(that). At 1.0 this is Hs ~ 4.3 m -- a moderate-to-rough
    sea a 45 m sloop drives through hard, without looking like a survival storm.
    The foul-weather multiplier takes it to ~6.7 m.
  */
  baseAmplitude = 1.0,
  amplitudeFalloff = 0.76,
  seed = 0x5f3a,
} = {}) {
  const rng = mulberry32(seed);
  const waves = [];

  for (let i = 0; i < count; i++) {
    const t = count > 1 ? i / (count - 1) : 0; // 0 = longest swell, 1 = shortest chop
    const wavelength = baseLength * Math.pow(lengthRatio, i);
    const amplitude = baseAmplitude * Math.pow(amplitudeFalloff, i);

    // Spreading: alternate sides of the primary bearing, widening with index.
    const side = i % 2 === 0 ? 1 : -1;
    const bearing = primaryBearing + side * spread * Math.pow(t, 0.8) * (0.55 + 0.45 * rng());

    const k = (Math.PI * 2) / wavelength;

    waves.push({
      dirX: Math.cos(bearing),
      dirZ: Math.sin(bearing),
      wavelength,
      k,
      amplitude,
      // Deep-water dispersion relation.
      omega: Math.sqrt(GRAVITY * k),
      phase: rng() * Math.PI * 2,
      // Shorter waves carry more steepness relative to their length.
      steepness: 0.34 + 0.42 * t,
    });
  }

  return waves;
}

/** Pack the spectrum into the two vec4 arrays the shader consumes. */
export function packSpectrum(waves, Vector4) {
  return {
    a: waves.map((w) => new Vector4(w.dirX, w.dirZ, w.k, w.amplitude)),
    b: waves.map((w) => new Vector4(w.omega, w.phase, w.steepness, 0)),
  };
}

/**
 * Vertical displacement of the surface at an undisplaced point.
 *
 * Gerstner waves move particles horizontally as well as vertically, so strictly
 * the height "at x,z" requires inverting the displacement. For floating a hull
 * that refinement is not worth it -- the error is a fraction of a metre on a
 * 45 m boat, well inside the amplitude of the motion it is driving.
 *
 * @param {ReturnType<typeof buildSpectrum>} waves
 * @param {number} flow  metres the field has slid aft (boat's forward motion)
 */
export function surfaceHeight(waves, x, z, time, ampScale = 1, flow = 0) {
  let height = 0;
  const sx = x - flow;
  for (let i = 0; i < waves.length; i++) {
    const w = waves[i];
    const phase = w.k * (w.dirX * sx + w.dirZ * z) - w.omega * time + w.phase;
    height += w.amplitude * ampScale * Math.sin(phase);
  }
  return height;
}

/**
 * GLSL counterpart. Accumulates Gerstner displacement plus the analytic tangent
 * and binormal, so normals come from the derivative rather than from finite
 * differences that swim as the camera moves.
 *
 * `uWaveA[i] = (dirX, dirZ, k, amplitude)`
 * `uWaveB[i] = (omega, phase, steepness, unused)`
 */
export const GLSL_WAVES = /* glsl */ `
  uniform vec4 uWaveA[${WAVE_COUNT}];
  uniform vec4 uWaveB[${WAVE_COUNT}];

  vec3 gerstner(
    vec2 p, float time, float ampScale, float detailFade, float flow,
    out vec3 tangent, out vec3 binormal, out float height
  ) {
    vec3 offset = vec3(0.0);
    tangent = vec3(1.0, 0.0, 0.0);
    binormal = vec3(0.0, 0.0, 1.0);
    height = 0.0;

    vec2 sp = vec2(p.x - flow, p.y);

    for (int i = 0; i < ${WAVE_COUNT}; i++) {
      vec2 d = vec2(uWaveA[i].x, uWaveA[i].y);
      float k = uWaveA[i].z;
      float omega = uWaveB[i].x;

      // Each component dies once the local grid can no longer resolve it.
      // Wavelength is 2*PI/k; the cutoff has to scale with it or short chop
      // aliases into shards at range.
      float wavelength = 6.2831853 / k;
      float resolvable = 1.0 - smoothstep(wavelength * 6.0, wavelength * 45.0, detailFade);
      float amplitude = uWaveA[i].w * ampScale * resolvable;

      float q = uWaveB[i].z / (k * max(amplitude, 0.0015) * float(${WAVE_COUNT}));
      float phase = k * dot(d, sp) - omega * time + uWaveB[i].y;
      float s = sin(phase);
      float c = cos(phase);

      offset.x += q * amplitude * d.x * c;
      offset.z += q * amplitude * d.y * c;
      offset.y += amplitude * s;
      height += amplitude * s;

      float ka = k * amplitude;
      tangent.x -= q * d.x * d.x * ka * s;
      tangent.y += d.x * ka * c;
      tangent.z -= q * d.x * d.y * ka * s;
      binormal.x -= q * d.x * d.y * ka * s;
      binormal.y += d.y * ka * c;
      binormal.z -= q * d.y * d.y * ka * s;
    }

    return offset;
  }
`;
