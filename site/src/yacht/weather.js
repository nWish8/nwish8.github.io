/**
 * Two kinds of weather. Each is a set of numbers; switching blends from one
 * set to the next over a few seconds, so the sea builds or eases, the light
 * moves and the cloud closes in rather than cutting.
 *
 * Angles in degrees. Azimuth in the world frame: 0 = ahead of the boat,
 * 90 = her starboard beam (three.js +Z). The default camera looks from her
 * port side, so a light on the starboard side is behind her, and her sails
 * glow against it.
 *
 *   wind      knots, true; drives the short waves and the whitecaps
 *   swell     scale on the long swell's heights (1 = 1.55 m significant
 *             height): golden hour 3 m, the squall 3.5 m
 *   heel      degrees; speed m/s through the water
 *   fog       how fast distance fades to fog, per metre
 */

import { Vector3, MathUtils } from 'three';
import { clearSky, lightAt } from './atmosphere.js';

export const WEATHER = {
  golden: {
    label: 'Golden hour',
    sunEl: 4.2, sunAz: 64, light: 1, night: 0,
    turbidity: 3.5, rayleigh: 1.4, mieCoef: 0.006, mieG: 0.84,
    cloudCover: 0.32, cloudDark: 0,
    fog: 0.00022, fogMix: 0, fogTint: [0.5, 0.45, 0.42],
    exposure: 0.62,
    wind: 17, swell: 3 / 1.55, heel: 17, speed: 5.9,
    rain: 0, lightning: 0, navLights: 0,
  },
  squall: {
    label: 'Squall',
    sunEl: 28, sunAz: 50, light: 1, night: 0,
    turbidity: 9, rayleigh: 1, mieCoef: 0.02, mieG: 0.76,
    cloudCover: 0.97, cloudDark: 0.8,
    fog: 0.0011, fogMix: 0.85, fogTint: [0.09, 0.1, 0.115],
    exposure: 1.05,
    wind: 32, swell: 3.5 / 1.55, heel: 24, speed: 7.2,
    rain: 1, lightning: 1, navLights: 1,
  },
};

export const WEATHER_ORDER = ['golden', 'squall'];

const NUMERIC = Object.keys(WEATHER.golden).filter((k) => typeof WEATHER.golden[k] === 'number');

/** A blend of two presets, t from 0 (a) to 1 (b). */
export function blendWeather(a, b, t) {
  const out = {};
  for (const k of NUMERIC) out[k] = MathUtils.lerp(a[k], b[k], t);
  // the light changes over before the sea does: brighten or darken quickly
  out.fogTint = a.fogTint.map((v, i) => MathUtils.lerp(v, b.fogTint[i], t));
  return out;
}

/**
 * Everything the shaders and lights need from a set of weather numbers: the
 * light's direction and colour, the sky's ambient light and the fog colour.
 */
export function deriveLight(w) {
  const el = w.sunEl * MathUtils.DEG2RAD;
  const az = w.sunAz * MathUtils.DEG2RAD;
  const sunDir = new Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
  const p = { ...w, sunDir };
  const { sun, cloud, irr } = lightAt(p);
  const zenith = clearSky(new Vector3(0, 1, 0), p);
  // the fog's own colour: the sky low on the horizon away from the light, or
  // the preset's tint, which is scaled by how much light reaches the sea
  const horizon = clearSky(new Vector3(-Math.cos(az), 0.03, -Math.sin(az)), p);
  const lit = (irr[0] + irr[1] + irr[2]) / 3;
  const fogColor = horizon.map((h, i) => MathUtils.lerp(h, (w.fogTint[i] * lit) / Math.PI, w.fogMix));
  return { sunDir, sun, cloud, irr, zenith, fogColor };
}
