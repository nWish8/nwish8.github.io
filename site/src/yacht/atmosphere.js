/**
 * The sky: sunlight scattered by air (Rayleigh) and haze (Mie), after the
 * analytic daylight model of Preetham, Shirley and Smits (1999) in the form
 * Hoffman and Preetham made popular for real time. The same formulas run in
 * GLSL for every pixel of sky and in JavaScript below, so the light on the
 * boat and the sea (its colour, its strength, the ambient fill) is the light
 * of the sky you see.
 *
 * At night the "sun" is the moon: the same model, far dimmer, with stars
 * where the sky is dark (post.js gives the whole frame night vision's tint).
 *
 * On top: one layer of cloud (a painted layer, not volumetric), lit from the
 * sun's side with a bright rim when the sun is behind it, and lightning.
 */

import { Vector3 } from 'three';

/* --------------------------------------------------------------- shared */

const LAMBDA = [680e-9, 550e-9, 450e-9];
const TOTAL_RAYLEIGH = [5.804542996261093e-6, 1.3562911419845635e-5, 3.0265902468824876e-5];
const MIE_K = [0.686, 0.678, 0.666];
const RAYLEIGH_ZENITH = 8.4e3;
const MIE_ZENITH = 1.25e3;
const CUTOFF = 1.6110731556870734; // the sun's light fades out just below the horizon
const STEEPNESS = 1.5;
const SUN_E = 1000;

/** Brightness scale: the sky model's numbers, brought to about 1 for a blue noon zenith. */
export const SKY_GAIN = 0.04;

/* ------------------------------------------------------------------ GLSL */

export const SKY_GLSL = /* glsl */ `
  #define A_PI 3.141592653589793
  uniform vec3 uSunDir;      // toward the light: the sun, or the moon at night
  uniform float uLight;      // 1 for the sun; the moon is a small fraction
  uniform float uNight;      // 0 day .. 1 night (blue shift, stars)
  uniform float uTurbidity;
  uniform float uRayleigh;
  uniform float uMieCoef;
  uniform float uMieG;
  uniform float uCloudCover; // 0 clear .. 1 overcast
  uniform float uCloudDark;  // 0 white .. 1 storm grey
  uniform float uCloudTime;
  uniform float uFlash;      // lightning, 0 .. 1
  uniform vec3 uSunColor;    // the light arriving at sea level (CPU, same model)
  uniform vec3 uSkyAmb;      // sky light from overhead (CPU)
  uniform float uFogMix;     // how much the horizon turns to fog
  uniform vec3 uFogTint;

  const vec3 A_LAMBDA = vec3(${LAMBDA.join(', ')});
  const vec3 A_RAYLEIGH = vec3(${TOTAL_RAYLEIGH.join(', ')});
  const vec3 A_MIE_K = vec3(${MIE_K.join(', ')});

  float aHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float aNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(aHash(i), aHash(i + vec2(1, 0)), u.x), mix(aHash(i + vec2(0, 1)), aHash(i + vec2(1, 1)), u.x), u.y);
  }
  float aFbm(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { s += a * aNoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
    return s;
  }

  float hg(float c, float g) {
    float g2 = g * g;
    return (1.0 - g2) / (4.0 * A_PI * pow(max(1.0 + g2 - 2.0 * g * c, 1e-4), 1.5));
  }

  vec3 betaMie(float T) {
    float c = (0.2 * T) * 10e-18;
    return 0.434 * c * A_PI * pow((2.0 * A_PI) / A_LAMBDA, vec3(2.0)) * A_MIE_K;
  }

  float sunEnergy(float cosZenith) {
    return ${SUN_E.toFixed(1)} * max(0.0, 1.0 - exp(-((${CUTOFF} - acos(clamp(cosZenith, -1.0, 1.0))) / ${STEEPNESS.toFixed(2)})));
  }

  // Clear sky radiance toward d (y up), without the disc of the sun.
  vec3 clearSky(vec3 d) {
    float E = sunEnergy(uSunDir.y);
    vec3 bR = A_RAYLEIGH * uRayleigh;
    vec3 bM = betaMie(uTurbidity) * uMieCoef;
    float zen = acos(max(d.y, 0.0));
    float inv = 1.0 / (cos(zen) + 0.15 * pow(max(93.885 - degrees(zen), 1e-3), -1.253));
    vec3 Fex = exp(-(bR * ${RAYLEIGH_ZENITH.toFixed(1)} * inv + bM * ${MIE_ZENITH.toFixed(1)} * inv));
    float c = dot(d, uSunDir);
    vec3 bRT = bR * (3.0 / (16.0 * A_PI)) * (1.0 + c * c);
    vec3 bMT = bM * hg(c, uMieG);
    vec3 ratio = (bRT + bMT) / (bR + bM);
    vec3 Lin = pow(E * ratio * (1.0 - Fex), vec3(1.5));
    Lin *= mix(vec3(1.0), pow(E * ratio * Fex, vec3(0.5)), clamp(pow(1.0 - uSunDir.y, 5.0), 0.0, 1.0));
    return ((Lin + 0.1 * Fex) * ${SKY_GAIN} + vec3(0.0, 0.0003, 0.00075)) * uLight;
  }

  // The disc of the sun (or the moon, with a little shading of its seas).
  vec3 lightDisc(vec3 d) {
    float c = dot(d, uSunDir);
    float r = mix(0.99998, 0.99996, uNight); // the moon drawn a touch larger
    float disc = smoothstep(r, r + 0.000012, c);
    float maria = 1.0 - 0.35 * uNight * smoothstep(0.45, 0.7, aFbm(d.xz * 900.0));
    return uSunColor * disc * mix(1600.0, 900.0, uNight) * maria;
  }

  // The layer of cloud: rgb is the light it sends, a how much sky it hides.
  vec4 cloudLayer(vec3 d) {
    if (d.y <= 0.0 || uCloudCover <= 0.0) return vec4(0.0);
    vec2 p = d.xz / (d.y + 0.07) * 0.9 + uCloudTime * vec2(0.012, 0.004);
    float n = aFbm(p);
    float lo = 1.0 - uCloudCover;
    float dens = smoothstep(lo - 0.12, lo + 0.28, n);
    // near full cover the gaps close and the deck runs down to the horizon
    dens = mix(dens, 1.0, smoothstep(0.8, 1.0, uCloudCover));
    dens *= mix(smoothstep(0.0, 0.1, d.y), 1.0, smoothstep(0.75, 0.95, uCloudCover));
    // brighter on the side facing the light, darker where it is thick
    float toward = aFbm(p + uSunDir.xz * 0.09);
    float lit = clamp(0.55 + (n - toward) * 3.0, 0.0, 1.0);
    float thick = smoothstep(lo, lo + 0.5, n);
    float rim = hg(dot(d, uSunDir), 0.7) * (1.0 - thick) * 6.0; // silver lining
    // cloud is grey: keep only a little of the sky's colour
    vec3 amb = mix(vec3(dot(uSkyAmb, vec3(0.2126, 0.7152, 0.0722))), uSkyAmb, 0.45);
    vec3 base = amb * mix(1.15, 0.35, uCloudDark) * (1.0 - 0.45 * thick);
    vec3 col = base + uSunColor * (0.06 * lit + rim * 0.05) * (1.0 - uCloudDark * 0.85);
    col += vec3(0.75, 0.8, 1.0) * uFlash * 3.0 * (0.4 + thick);
    return vec4(col, dens);
  }

  vec3 stars(vec3 d) {
    if (uNight <= 0.0 || d.y <= 0.0) return vec3(0.0);
    vec2 g = vec2(atan(d.z, d.x), asin(d.y)) * 140.0;
    vec2 cell = floor(g);
    float h = aHash(cell);
    float on = step(0.985, h);
    vec2 f = fract(g) - 0.5 - (vec2(aHash(cell + 3.1), aHash(cell + 7.7)) - 0.5) * 0.6;
    float s = on * exp(-dot(f, f) * 90.0) * (0.3 + 3.0 * pow(aHash(cell + 1.3), 8.0));
    return vec3(0.8, 0.85, 1.0) * s * 0.02 * uNight * smoothstep(0.0, 0.15, d.y);
  }

  /** The sky toward d. disc: draw the sun or moon itself. */
  vec3 sky(vec3 d, bool disc) {
    // under heavy cloud the clear sky glimpsed beyond it is dim
    vec3 col = clearSky(d) * (1.0 - 0.6 * uCloudCover * uCloudCover * uCloudDark);
    if (disc) col += lightDisc(d);
    col += stars(d);
    vec4 cl = cloudLayer(d);
    col = mix(col, cl.rgb, cl.a);
    // sea fog and squall murk: the low sky turns to fog
    col = mix(col, uFogTint, uFogMix * exp(-max(d.y, 0.0) * 9.0));
    col += vec3(0.75, 0.8, 1.0) * uFlash * 0.15;
    return col;
  }
`;

/* ------------------------------------------------------- JavaScript twin */

const betaMie = (T) => {
  const c = 0.2 * T * 10e-18;
  return LAMBDA.map((l, i) => 0.434 * c * Math.PI * ((2 * Math.PI) / l) ** 2 * MIE_K[i]);
};
const sunEnergy = (cz) => SUN_E * Math.max(0, 1 - Math.exp(-((CUTOFF - Math.acos(Math.min(1, Math.max(-1, cz)))) / STEEPNESS)));
const hg = (c, g) => (1 - g * g) / (4 * Math.PI * Math.pow(Math.max(1 + g * g - 2 * g * c, 1e-4), 1.5));

/** Optical path factor toward a direction of height y (0 = horizon, 1 = zenith). */
function path(y) {
  const zen = Math.acos(Math.max(y, 0));
  return 1 / (Math.cos(zen) + 0.15 * Math.pow(Math.max(93.885 - (zen * 180) / Math.PI, 1e-3), -1.253));
}

/** Clear-sky radiance toward d, as the shader computes it (before night tint). */
export function clearSky(d, w) {
  const E = sunEnergy(w.sunDir.y);
  const bR = TOTAL_RAYLEIGH.map((b) => b * w.rayleigh);
  const bM = betaMie(w.turbidity).map((b) => b * w.mieCoef);
  const inv = path(d.y);
  const c = d.dot(w.sunDir);
  const out = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const Fex = Math.exp(-(bR[i] * RAYLEIGH_ZENITH * inv + bM[i] * MIE_ZENITH * inv));
    const ratio = (bR[i] * (3 / (16 * Math.PI)) * (1 + c * c) + bM[i] * hg(c, w.mieG)) / (bR[i] + bM[i]);
    let Lin = Math.pow(E * ratio * (1 - Fex), 1.5);
    Lin *= 1 + (Math.pow(E * ratio * Fex, 0.5) - 1) * Math.min(1, Math.max(0, Math.pow(1 - w.sunDir.y, 5)));
    out[i] = ((Lin + 0.1 * Fex) * SKY_GAIN + [0, 0.0003, 0.00075][i]) * w.light;
  }
  return out;
}

/** Direct light from the sun (or moon) above the cloud, at sea level's air path. */
function sunAbove(w) {
  const E = sunEnergy(w.sunDir.y);
  const bR = TOTAL_RAYLEIGH.map((b) => b * w.rayleigh);
  const bM = betaMie(w.turbidity).map((b) => b * w.mieCoef);
  const inv = path(w.sunDir.y);
  return bR.map((r, i) => E * Math.exp(-(r * RAYLEIGH_ZENITH * inv + bM[i] * MIE_ZENITH * inv)) * SUN_SCALE * w.light);
}

// Calibrated so a high sun on a clear day gives about 20 times the radiance
// of the blue zenith sky, as daylight measurements do.
const SUN_SCALE = 0.06;

/**
 * The light at sea level, from a set of weather numbers:
 *   sun    direct light from the sun (or moon), after the cloud takes its share
 *   cloud  radiance of the cloud's underside (grey, lit by the light above it)
 *   irr    light from the whole sky onto a level surface
 */
export function lightAt(w) {
  const above = sunAbove(w);
  // cosine-weighted average of the clear sky
  const clear = [0, 0, 0];
  const d = new Vector3();
  let n = 0;
  for (let el = 7.5; el < 90; el += 15) {
    for (let az = 0; az < 360; az += 30) {
      const e = (el * Math.PI) / 180;
      const a = (az * Math.PI) / 180;
      d.set(Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a));
      const c = clearSky(d, w);
      const wgt = Math.sin(e) * Math.cos(e);
      for (let i = 0; i < 3; i++) clear[i] += c[i] * wgt;
      n += wgt;
    }
  }
  for (let i = 0; i < 3; i++) clear[i] /= n;
  // A thick cloud passes on about a third of the light falling on its top,
  // spread evenly; storm cloud far less.
  const pass = 0.34 * (1 - 0.8 * w.cloudDark);
  const cloud = above.map((s, i) => (pass * (s * Math.max(w.sunDir.y, 0.05) + Math.PI * clear[i])) / Math.PI);
  const cover = w.cloudCover;
  const sun = above.map((s) => s * (1 - 0.99 * cover ** 2));
  const irr = clear.map((c, i) => Math.PI * ((1 - cover) * c + cover * cloud[i]));
  return { sun, cloud, irr };
}
