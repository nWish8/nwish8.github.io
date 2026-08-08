/**
 * Shared atmosphere: sun, palettes, and the GLSL the sky, sea and islands draw
 * from.
 *
 * `skyColor()` is one function used by both the sky dome and the water's
 * reflection term. Hand-tuning a separate "reflection colour" is what makes web
 * water look like plastic -- the horizon ends up reflecting a colour the actual
 * sky above it is not.
 *
 * Everything is parameterised by a single `weather` value in [0,1]: 0 is a
 * clear golden hour, 1 is cold overcast murk. The sequence opens at 1 and rolls
 * back to 0 as the camera sweeps, so the two states have to be two ends of one
 * continuous function rather than two separate looks.
 */

import { Vector3, Color } from 'three';

/**
 * Direction *to* the sun; light travels along its negation.
 * ~10 degrees elevation -- low enough for a long specular track and a warm
 * horizon, high enough that the hull still catches a proper key.
 */
export const SUN_DIRECTION = new Vector3(-0.78, 0.175, -0.6).normalize();

/** Clear golden-hour end of the range. */
export const CLEAR = {
  sunColor: new Color(0xffd2a1),
  sunIntensity: 3.4,
  hemiSky: new Color(0x9fc2e8),
  hemiGround: new Color(0x3a6f70),
  hemiIntensity: 1.05,
  ambient: 0.16,
  fogDensity: 0.000185,
  cloudAmount: 0.72,
  seaDeep: new Color(0x0a3555),
  seaShallow: new Color(0x2fb9b0),
  seaScatter: new Color(0x1f9c8c),
  foam: new Color(0xffeedd),
  horizon: new Color(0xe6b489),
  exposure: 1.05,
};

/** Foul, misty end of the range. */
export const FOUL = {
  sunColor: new Color(0xb9c3ca),
  sunIntensity: 1.15,
  hemiSky: new Color(0x8e9ba6),
  hemiGround: new Color(0x3c474c),
  hemiIntensity: 1.5,
  ambient: 0.42,
  // Roughly six times the haze: visibility drops from kilometres to a few
  // hundred metres, which is what makes the opening feel enclosed.
  fogDensity: 0.00115,
  cloudAmount: 1.0,
  seaDeep: new Color(0x1e2b33),
  seaShallow: new Color(0x44585f),
  seaScatter: new Color(0x33484b),
  foam: new Color(0xdfe5e8),
  horizon: new Color(0x9aa6ad),
  exposure: 0.94,
};

/** Wave amplitude multiplier: it blows up in the murk and eases as it clears. */
export const FOUL_WAVE_SCALE = 1.55;

const _mixA = new Color();
const _mixB = new Color();

/** Interpolate the whole palette. `weather` 0 = clear, 1 = foul. */
export function mixWeather(weather, out = {}) {
  const t = Math.min(Math.max(weather, 0), 1);
  const lerpColor = (key, target) => {
    _mixA.copy(CLEAR[key]);
    _mixB.copy(FOUL[key]);
    return (target || new Color()).copy(_mixA).lerp(_mixB, t);
  };
  const num = (key) => CLEAR[key] + (FOUL[key] - CLEAR[key]) * t;

  out.sunColor = lerpColor('sunColor', out.sunColor);
  out.hemiSky = lerpColor('hemiSky', out.hemiSky);
  out.hemiGround = lerpColor('hemiGround', out.hemiGround);
  out.seaDeep = lerpColor('seaDeep', out.seaDeep);
  out.seaShallow = lerpColor('seaShallow', out.seaShallow);
  out.seaScatter = lerpColor('seaScatter', out.seaScatter);
  out.foam = lerpColor('foam', out.foam);
  out.horizon = lerpColor('horizon', out.horizon);
  out.sunIntensity = num('sunIntensity');
  out.hemiIntensity = num('hemiIntensity');
  out.ambient = num('ambient');
  out.fogDensity = num('fogDensity');
  out.cloudAmount = num('cloudAmount');
  out.exposure = num('exposure');
  out.waveScale = 1 + (FOUL_WAVE_SCALE - 1) * t;
  return out;
}

/**
 * Hash, value noise and fBm. Value noise rather than gradient noise: about half
 * the ALU, and after a domain warp the difference is invisible for clouds and
 * water detail.
 */
export const GLSL_NOISE = /* glsl */ `
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
      mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  // Rotating each octave decorrelates them; without it fBm shows an obvious
  // axis-aligned grain that reads as a repeating texture.
  float fbm(vec2 p, int octaves) {
    float amp = 0.5;
    float sum = 0.0;
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    for (int i = 0; i < 7; i++) {
      if (i >= octaves) break;
      sum += amp * vnoise(p);
      p = rot * p * 2.03;
      amp *= 0.5;
    }
    return sum;
  }
`;

/**
 * Sky radiance along `dir`.
 *
 * Clouds are a flat layer projected by 1/dir.y, which gives correct-looking
 * perspective compression toward the horizon for a fraction of the cost of
 * raymarching a volume. Their lighting is a cheap thickness estimate: sample
 * the field again a short step sunward and difference the two. Denser sunward
 * means this parcel is in shadow.
 *
 * At golden hour the horizon is warm only *near the sun*; the opposite horizon
 * stays cool. Painting the whole horizon band orange is the single most common
 * way a sunset renders as a filter rather than as light.
 */
export const GLSL_SKY = /* glsl */ `
  vec3 skyColor(vec3 dir, vec3 sun, float time, float cloudAmount, int cloudOctaves, float weather) {
    float h = dir.y;
    float hc = clamp(h, 0.0, 1.0);

    float sd = max(dot(dir, sun), 0.0);
    // Azimuthal alignment only, so the warm band follows the sun's bearing all
    // the way round the horizon rather than only where the sun itself is.
    float bearing = max(dot(normalize(vec2(dir.x, dir.z) + 1e-5), normalize(vec2(sun.x, sun.z))), 0.0);

    vec3 zenith = mix(vec3(0.10, 0.22, 0.52), vec3(0.30, 0.34, 0.38), weather);
    vec3 middle = mix(vec3(0.34, 0.46, 0.72), vec3(0.44, 0.48, 0.52), weather);
    vec3 warmHorizon = mix(vec3(1.00, 0.62, 0.32), vec3(0.62, 0.64, 0.66), weather);
    vec3 coolHorizon = mix(vec3(0.52, 0.58, 0.72), vec3(0.56, 0.60, 0.63), weather);

    vec3 horizon = mix(coolHorizon, warmHorizon, pow(bearing, 1.7));

    vec3 col = mix(horizon, middle, smoothstep(0.0, 0.20, hc));
    col = mix(col, zenith, smoothstep(0.16, 0.78, hc));

    // Mie forward scattering: the broad warm halo around a low sun.
    float clarity = 1.0 - weather;
    col += vec3(1.0, 0.55, 0.24) * pow(sd, 5.0) * 0.55 * clarity;
    col += vec3(1.0, 0.80, 0.52) * pow(sd, 180.0) * 1.7 * clarity;

    if (h > 0.002 && cloudAmount > 0.001) {
      float invY = 1.0 / max(h, 0.022);
      vec2 uv = dir.xz * invY * 0.85 + vec2(time * 0.0030, time * 0.0011);
      float warp = fbm(uv * 0.5, cloudOctaves - 1);
      float density = fbm(uv * 0.5 + vec2(warp * 0.95, warp * 0.62), cloudOctaves);

      // Overcast pulls the coverage threshold down until the deck is solid.
      float lo = mix(0.46, 0.20, weather);
      float hi = mix(0.80, 0.52, weather);
      float cover = smoothstep(lo, hi, density) * cloudAmount;
      cover *= smoothstep(0.0, 0.08, h);

      if (cover > 0.001) {
        vec3 sunward = normalize(dir + sun * 0.075);
        float invY2 = 1.0 / max(sunward.y, 0.022);
        vec2 uv2 = sunward.xz * invY2 * 0.85 + vec2(time * 0.0030, time * 0.0011);
        float warp2 = fbm(uv2 * 0.5, cloudOctaves - 1);
        float density2 = fbm(uv2 * 0.5 + vec2(warp2 * 0.95, warp2 * 0.62), cloudOctaves);
        float thickness = clamp((density2 - density) * 3.2 + 0.45, 0.0, 1.0);

        // Low sun lights cloud from underneath: hot tops, bruised undersides.
        vec3 lit = mix(vec3(1.00, 0.78, 0.55), vec3(0.72, 0.75, 0.78), weather);
        vec3 dark = mix(vec3(0.30, 0.26, 0.34), vec3(0.34, 0.37, 0.40), weather);
        vec3 cloud = mix(lit, dark, thickness);
        // Silver lining where a thin edge sits between us and the sun.
        cloud += vec3(1.0, 0.72, 0.42) * pow(sd, 10.0) * (1.0 - thickness) * 0.9 * clarity;
        col = mix(col, cloud, cover);
      }
    }

    // Aerial haze into and below the horizon; also the fallback for reflection
    // rays pointing below it.
    vec3 hazeCol = mix(vec3(0.86, 0.74, 0.62), vec3(0.62, 0.66, 0.69), weather);
    hazeCol = mix(hazeCol * vec3(0.78, 0.84, 0.94), hazeCol, pow(bearing, 1.4));
    float haze = smoothstep(0.12, -0.05, h) * mix(0.82, 0.97, weather);
    col = mix(col, hazeCol, haze);

    // Sun disc last, so cloud cover does not dim it. Gone entirely in the murk.
    col += vec3(1.0, 0.86, 0.66) * smoothstep(0.99950, 0.99990, sd) * 8.0 * pow(clarity, 2.0);

    return col;
  }
`;
