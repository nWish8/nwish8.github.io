/**
 * Shared atmosphere: sun direction, palette, and the GLSL the sky, sea and
 * islands all draw from.
 *
 * The single most important decision here is that `skyColor()` is one function
 * used by both the sky dome and the water's reflection term. Hand-tuning a
 * separate "reflection colour" is what makes web water look like plastic: the
 * horizon reflects a blue that the actual sky above it is not. Sampling the
 * real sky function along the reflection vector costs a few extra ALU per pixel
 * and buys most of the realism.
 *
 * Tropical daylight, tuned toward late afternoon rather than noon -- high sun
 * flattens the sea into a grey mirror, and a lower sun gives the long specular
 * track and the backlit crests that read as Caribbean.
 */

import { Vector3, Color } from 'three';

/** Direction *to* the sun. Light travels along its negation. */
export const SUN_DIRECTION = new Vector3(-0.62, 0.44, -0.65).normalize();

export const ATMOSPHERE = {
  sunColor: new Color(0xfff1d6),
  skyHorizon: new Color(0xbcd3dd),
  skyZenith: new Color(0x2f6fb5),
  // Open-ocean tropical blue rather than true abyssal navy. Physically the deep
  // Caribbean is very dark, but rendered dark it reads as the North Atlantic --
  // the eye takes saturation, not luminance, as the cue for warm water.
  seaDeep: new Color(0x0a4a70),
  seaShallow: new Color(0x35c9bd),
  /** Colour of light scattering back up through a wave face. */
  seaScatter: new Color(0x1fa595),
  // Tuned so the sea disc is essentially fully hazed by the time it reaches its
  // 9 km edge; any less and the rim of the disc shows as a line at the horizon.
  fogDensity: 0.00021,
  cloudAmount: 0.85,
};

/**
 * Hash, value noise and fBm.
 *
 * Value noise rather than gradient noise: it is roughly half the ALU, and for
 * cloud coverage and water detail the difference in quality is invisible once
 * it has been through a domain warp.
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
  // axis-aligned grain that reads as a repeating texture on the water.
  float fbm(vec2 p, int octaves) {
    float amp = 0.5;
    float sum = 0.0;
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    for (int i = 0; i < 6; i++) {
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
 * the same field again a short step toward the sun and difference the two. If
 * the field is denser sunward, this parcel is shadowed.
 */
export const GLSL_SKY = /* glsl */ `
  vec3 skyColor(vec3 dir, vec3 sun, float time, float cloudAmount, int cloudOctaves) {
    float h = dir.y;
    float hc = clamp(h, 0.0, 1.0);

    vec3 zenith  = vec3(0.10, 0.34, 0.72);
    vec3 middle  = vec3(0.40, 0.66, 0.88);
    vec3 horizon = vec3(0.80, 0.88, 0.92);

    vec3 col = mix(horizon, middle, smoothstep(0.0, 0.24, hc));
    col = mix(col, zenith, smoothstep(0.20, 0.80, hc));

    float sd = max(dot(dir, sun), 0.0);

    // Mie forward scattering: the broad warm halo around a low sun.
    col += vec3(1.0, 0.72, 0.42) * pow(sd, 6.0) * 0.34;
    col += vec3(1.0, 0.90, 0.74) * pow(sd, 200.0) * 1.5;

    if (h > 0.002 && cloudAmount > 0.001) {
      float invY = 1.0 / max(h, 0.022);
      vec2 uv = dir.xz * invY * 0.85 + vec2(time * 0.0032, time * 0.0011);
      float warp = fbm(uv * 0.5, cloudOctaves - 1);
      float density = fbm(uv * 0.5 + vec2(warp * 0.95, warp * 0.62), cloudOctaves);

      float cover = smoothstep(0.44, 0.79, density) * cloudAmount;
      cover *= smoothstep(0.0, 0.09, h); // let the haze band swallow them

      if (cover > 0.001) {
        vec3 sunward = normalize(dir + sun * 0.075);
        float invY2 = 1.0 / max(sunward.y, 0.022);
        vec2 uv2 = sunward.xz * invY2 * 0.85 + vec2(time * 0.0032, time * 0.0011);
        float warp2 = fbm(uv2 * 0.5, cloudOctaves - 1);
        float density2 = fbm(uv2 * 0.5 + vec2(warp2 * 0.95, warp2 * 0.62), cloudOctaves);
        float thickness = clamp((density2 - density) * 3.2 + 0.45, 0.0, 1.0);

        vec3 cloud = mix(vec3(1.0, 0.985, 0.95), vec3(0.46, 0.53, 0.63), thickness);
        // Silver lining where a thin edge is between us and the sun.
        cloud += vec3(1.0, 0.86, 0.66) * pow(sd, 14.0) * (1.0 - thickness) * 0.7;
        col = mix(col, cloud, cover);
      }
    }

    // Aerial haze thickening into and below the horizon. Also the fallback for
    // reflection rays that point below it. Kept off full strength so the band
    // just above the horizon retains some blue instead of going to flat white.
    col = mix(col, vec3(0.72, 0.82, 0.88), smoothstep(0.10, -0.05, h) * 0.78);

    // Sun disc, added last so cloud cover does not dim it.
    col += vec3(1.0, 0.94, 0.84) * smoothstep(0.99955, 0.99992, sd) * 7.0;

    return col;
  }
`;
