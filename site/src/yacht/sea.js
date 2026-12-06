/**
 * Sky dome and sea.
 *
 * The sea is a set of Gerstner (trochoidal) waves for the long swell,
 * computed identically in the vertex shader and in seaHeight() below so the
 * boat floats on the swell you see; the short waves on top come from the FFT
 * tiles (ocean-fft.js). The boat sits still at the origin heading +X; the
 * water moves past her (uTravel). Around her:
 *   - her own wave system (bow wave, transverse waves along the hull,
 *     divergent arms) displaces a fine patch of water, shaped by her real
 *     waterline and following her heel, pitch and heave
 *   - whitecaps where the waves' crests bunch up, a wake and bow foam
 *
 * Light: the sky (atmosphere.js) in the reflection, the boat's reflection
 * (rendered by scene.js), the sun's glitter, light scattered back out of the
 * water and through thin crests, then haze or fog with distance.
 *
 * uBp = 1 turns the sea into the dark drawing sheet of the blueprint.
 * Everything is procedural: no textures, nothing to download.
 */

import {
  Group,
  Mesh,
  PlaneGeometry,
  SphereGeometry,
  ShaderMaterial,
  BackSide,
  Vector2,
  Vector3,
  Vector4,
  Matrix4,
} from 'three';
import { X_STERN, X_BOW, WL_FWD, WL_AFT, halfBreadthAt } from './hull.js';
import { SKY_GLSL } from './atmosphere.js';

/* ------------------------------------------------------------------ waves */

const G = 9.81;

// World axes (three.js is right-handed): +X ahead, +Y up, +Z to STARBOARD.
// The boat is modelled with +Z to port and mirrored into the world (scene.js).
// Waves run down-wind: the wind is on the port bow, so they travel toward
// starboard and aft. [direction (deg, 0 = +X, 90 = +Z), length m, height m]
//
// At swell = 1, a moderate sea for 18-22 knots of wind: significant height
// 4 * sqrt(sum(a^2) / 2) = 1.55 m, the longest wave 72 m with a 6.8 s period.
// The weather scales the heights (and the sharpness with them).
const WAVES = [
  [118, 72, 0.84],
  [138, 46, 0.56],
  [100, 28, 0.36],
  [150, 16, 0.2],
  [82, 9, 0.1],
];
/** Direction the wind sea runs toward, degrees. */
export const WAVE_DIR = 118;
// How sharp the crests are: sum over the waves of q*k at swell = 1. The
// heights scale with the weather's swell, but the sharpness stops at
// MAX_SHARP times this (0.88), short of 1, where the surface would fold.
const STEEPNESS = 0.55;
const MAX_SHARP = 1.6;
/** Sharpness scale for a swell scale: follows it, capped. */
const sharpness = (swell) => Math.min(swell, MAX_SHARP);

export const waves = WAVES.map(([deg, length, height]) => {
  const a = (deg * Math.PI) / 180;
  const k = (2 * Math.PI) / length;
  return {
    dir: new Vector2(Math.cos(a), Math.sin(a)),
    k,
    amp: height / 2,
    speed: Math.sqrt(G / k), // deep water: long waves run faster
    q: STEEPNESS / (WAVES.length * k), // horizontal travel of a particle, m
  };
});

const phase = (w, x, z, time, travel) => w.k * (w.dir.x * (x + travel) + w.dir.y * z) - w.k * w.speed * time;

/** Where the water particle that rests at (x, z) has moved to: [x, y, z]. */
export function seaPoint(x, z, time, travel, swell = 1) {
  let dx = 0;
  let dy = 0;
  let dz = 0;
  const sharp = sharpness(swell);
  for (const w of waves) {
    const f = phase(w, x, z, time, travel);
    dx += sharp * w.q * w.dir.x * Math.cos(f);
    dz += sharp * w.q * w.dir.y * Math.cos(f);
    dy += swell * w.amp * Math.sin(f);
  }
  return [x + dx, dy, z + dz];
}

/**
 * Height of the sea surface above (x, z), in the boat frame, near the boat.
 * Gerstner waves move water sideways as well as up, so the particle now above
 * (x, z) started somewhere else: find it by fixed-point iteration (each pass
 * shrinks the error by the steepness), then take its height.
 */
export function seaHeight(x, z, time, travel, swell = 1) {
  let px = x;
  let pz = z;
  const sharp = sharpness(swell);
  for (let i = 0; i < 8; i++) {
    let dx = 0;
    let dz = 0;
    for (const w of waves) {
      const c = Math.cos(phase(w, px, pz, time, travel));
      dx += w.q * w.dir.x * c;
      dz += w.q * w.dir.y * c;
    }
    px = x - sharp * dx;
    pz = z - sharp * dz;
  }
  let y = 0;
  for (const w of waves) y += w.amp * Math.sin(phase(w, px, pz, time, travel));
  return swell * y;
}

// A few analytic ripples, used only where float render targets (and so the
// FFT) are missing. [dir x, dir z, k, phase]
const RIPPLES = Array.from({ length: 12 }, (_, i) => {
  const length = 7 * Math.pow(0.4 / 7, i / 11);
  const spread = ((((i * 0.618034) % 1) - 0.5) * 2 * 85 * Math.PI) / 180;
  const a = (WAVE_DIR * Math.PI) / 180 + spread;
  return new Vector4(Math.cos(a), Math.sin(a), (2 * Math.PI) / length, i * 2.399);
});

// The hull's half-breadth at three heights about the waterline, at stations
// along her length, so the shader can find her side wherever the water meets it.
const HB_N = 48;
const HB_Y = [-0.6, 0, 1.0];
const HULL_HB = Array.from({ length: HB_N }, (_, i) => {
  const x = X_STERN + ((X_BOW - X_STERN) * i) / (HB_N - 1);
  return new Vector3(...HB_Y.map((y) => halfBreadthAt(x, y) || 0));
});

// The fine patch of water around the boat, in the world (she never yaws).
const PATCH = { x0: -112, x1: 56, z0: -64, z1: 64, overlap: 8 };

/* --------------------------------------------------------- shared GLSL */

const f1 = (v) => v.toFixed(3);

const common = /* glsl */ `
  uniform float uBp;
  uniform float uPixel;     // render pixels per CSS pixel, for the grid

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm3(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 3; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
    return s / 0.875;
  }

  // The blueprint sheet: near-black blue with a 24 px grid, every fifth line stronger.
  vec3 sheet() {
    vec2 p = gl_FragCoord.xy / uPixel;
    vec2 g = abs(fract(p / 24.0 - 0.5) - 0.5) * 24.0;
    vec2 G = abs(fract(p / 120.0 - 0.5) - 0.5) * 120.0;
    float line = max(1.0 - smoothstep(0.0, 1.0, min(g.x, g.y)), 0.0);
    float major = max(1.0 - smoothstep(0.0, 1.0, min(G.x, G.y)), 0.0);
    return vec3(0.012, 0.024, 0.045) + vec3(0.12, 0.2, 0.34) * (0.05 * line + 0.1 * major);
  }
`;

const finish = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

/* -------------------------------------------------------------------- sky */

/**
 * The sky dome. atmo: the shared atmosphere uniforms (scene.js), so the sky,
 * its baked copy for reflections and the sea all see the same weather.
 */
export function createSky(atmo) {
  const uniforms = { ...atmo, uBp: { value: 0 }, uPixel: { value: 1 }, uDisc: { value: 1 } };
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww; // always at the far plane
      }
    `,
    fragmentShader: /* glsl */ `
      ${common}
      ${SKY_GLSL}
      uniform float uDisc;
      varying vec3 vDir;
      void main() {
        vec3 col = sky(normalize(vDir), uDisc > 0.5);
        col = mix(col, sheet(), uBp);
        gl_FragColor = vec4(col, 1.0);
        ${finish}
      }
    `,
    side: BackSide,
    depthWrite: false,
  });
  const mesh = new Mesh(new SphereGeometry(1000, 48, 24), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return { mesh, uniforms };
}

/* -------------------------------------------------------------------- sea */

const patchCentre = `vec2(${f1((PATCH.x0 + PATCH.x1) / 2)}, ${f1((PATCH.z0 + PATCH.z1) / 2)})`;
const patchHalf = `vec2(${f1((PATCH.x1 - PATCH.x0) / 2)}, ${f1((PATCH.z1 - PATCH.z0) / 2)})`;

// Shared by both shaders: the swell, the short waves, the hull's waterline
// and her own waves.
const seaCommon = /* glsl */ `
  uniform float uTime;
  uniform float uTravel;
  uniform float uSwell;
  uniform vec2 uWaveDir[5];
  uniform float uWaveK[5];
  uniform float uWaveAmp[5];
  uniform float uWaveSpeed[5];
  uniform float uWaveQ[5];
  uniform mat4 uBoatInv;    // world -> boat frame (+X fwd, +Y up, +Z port)
  uniform vec3 uHullHB[${HB_N}];
  uniform float uK0;        // g / V^2: wavenumber of the boat's transverse wave
  uniform sampler2D uFft0;
  uniform sampler2D uFft1;
  uniform vec2 uFftL;       // tile sizes, m
  uniform float uFftOn;

  float gauss(float x) { return exp(-x * x); } // pow() of a negative is undefined in GLSL

  float swellFade(vec2 p) { return 1.0 - smoothstep(600.0, 2600.0, length(p)); }
  float wavePhase(int i, vec2 p) {
    return uWaveK[i] * (dot(uWaveDir[i], p + vec2(uTravel, 0.0)) - uWaveSpeed[i] * uTime);
  }

  // The short waves at a point: height, slope x, slope z, Jacobian - 1.
  vec4 shortWaves(vec2 xz, float lod) {
    if (uFftOn < 0.5) return vec4(0.0);
    vec2 at = xz + vec2(uTravel, 0.0);
    vec4 a = textureLod(uFft0, at / uFftL.x, lod);
    vec4 b = textureLod(uFft1, at / uFftL.y, lod);
    return vec4(a.xyz + b.xyz, (a.w - 1.0) + 0.5 * (b.w - 1.0));
  }

  // Half-breadth of the hull at (x, y) in her own frame; 0 off the ends.
  float hullHB(float x, float y) {
    float u = (x - ${f1(X_STERN)}) / ${f1(X_BOW - X_STERN)} * ${f1(HB_N - 1)};
    if (u < 0.0 || u > ${f1(HB_N - 1)}) return 0.0;
    int i = int(floor(u));
    int j = min(i + 1, ${HB_N - 1});
    vec3 h = mix(uHullHB[i], uHullHB[j], u - float(i));
    float b = y < ${f1(HB_Y[1])}
      ? mix(h.x, h.y, (y - ${f1(HB_Y[0])}) / ${f1(HB_Y[1] - HB_Y[0])})
      : mix(h.y, h.z, (y - ${f1(HB_Y[1])}) / ${f1(HB_Y[2] - HB_Y[1])});
    return max(b, 0.0);
  }

  // The boat's own waves at a point L in her frame, with hb her half-breadth
  // there. At 11.5 knots on a 37.7 m waterline (Froude number 0.31) she makes
  // a 22 m transverse wave: a crest at the bow, a trough amidships, another
  // crest just behind the transom; and divergent waves fanning out from the
  // bow toward the 19.5 degree Kelvin line. The lee side, pressed down,
  // throws more water. 'ridge': how close the point is to the bow wave's crest.
  float boatWave(vec3 L, float hb, out float ridge) {
    float s = ${f1(WL_FWD - 0.6)} - L.x;            // distance aft of the bow wave
    float e = max(abs(L.z) - hb, 0.0);               // distance out from her side
    float lee = L.z < 0.0 ? 1.0 : 0.65;              // starboard is to leeward
    float on = smoothstep(-2.5, 0.5, s);
    float wedge = 1.0 - smoothstep(0.3 * s + 2.0, 0.42 * s + 6.0, e);
    float T = cos(uK0 * s) * exp(-max(s, 0.0) / 70.0) * exp(-e / (8.0 + 0.3 * max(s, 0.0))) * wedge;
    ridge = gauss((e - 0.42 * s) / (1.0 + 0.06 * max(s, 0.0))) * exp(-max(s, 0.0) / 35.0) * on;
    float stem = exp(-e / 1.5) * gauss((s - 1.0) / 3.0);
    float speed = clamp(0.281 / uK0, 0.3, 1.6);      // relative to 11.5 knots
    return (0.25 * T * on + 0.3 * ridge + 0.2 * stem) * lee * speed * speed;
  }
`;

const vertexShader = /* glsl */ `
  ${seaCommon}
  uniform vec2 uCenter;
  varying vec3 vWorld;
  varying vec2 vRest;      // where this water rests, for the swell's normal
  varying float vLift;     // height of the swell here
  varying float vSquash;   // Jacobian of the swell: < 1 where crests bunch up
  varying vec2 vBoatSlope; // slope of the boat's own waves

  float boatWaveAt(vec3 wp) {
    vec3 L = (uBoatInv * vec4(wp, 1.0)).xyz;
    float ridge;
    return boatWave(L, hullHB(L.x, L.y), ridge);
  }

  void main() {
    vec3 p = vec3(position.x, 0.0, position.z);
    #ifndef PATCH
      p.xz += uCenter;
    #endif
    float fade = swellFade(p.xz) * uSwell;
    float sharp = swellFade(p.xz) * min(uSwell, ${f1(MAX_SHARP)});
    vec3 disp = vec3(0.0);
    float squash = 1.0;
    for (int i = 0; i < 5; i++) {
      float f = wavePhase(i, p.xz);
      float q = uWaveQ[i] * sharp;
      disp.xz += q * uWaveDir[i] * cos(f);
      disp.y += uWaveAmp[i] * fade * sin(f);
      squash -= q * uWaveK[i] * sin(f);
    }
    vec3 wp = p + disp;
    // the short waves' height, near the camera only
    float near = 1.0 - smoothstep(60.0, 220.0, distance(wp, cameraPosition));
    if (near > 0.0) wp.y += shortWaves(wp.xz, 0.0).x * near;
    vBoatSlope = vec2(0.0);
    #ifdef PATCH
      // the boat's waves, faded out toward the edge of the patch
      vec2 edge = ${patchHalf} - abs(p.xz - ${patchCentre});
      float win = smoothstep(0.0, 14.0, min(edge.x, edge.y));
      float h = boatWaveAt(wp);
      vBoatSlope = vec2(boatWaveAt(wp + vec3(0.4, 0.0, 0.0)) - h, boatWaveAt(wp + vec3(0.0, 0.0, 0.4)) - h) / 0.4 * win;
      wp.y += h * win + position.y; // position.y: the skirt round the edge
    #endif
    vWorld = wp;
    vRest = p.xz;
    vLift = disp.y;
    vSquash = squash;
    gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  ${common}
  ${SKY_GLSL}
  ${seaCommon}
  uniform samplerCube uSkyCube;  // the sky without the sun's disc, baked
  uniform vec3 uIrr;             // light from the whole sky onto the sea
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uCaps;           // 0 calm .. 1 a gale: how readily crests break
  uniform float uRain;
  uniform float uHeel;
  uniform sampler2D uRefl;       // the boat, mirrored in the water plane
  uniform mat4 uReflMatrix;
  uniform float uReflOn;
  uniform vec4 uRipples[${RIPPLES.length}];
  varying vec3 vWorld;
  varying vec2 vRest;
  varying float vLift;
  varying float vSquash;
  varying vec2 vBoatSlope;

  void main() {
    #ifndef PATCH
      // The patch round the boat takes over here; the two overlap by a band
      // (the patch has a skirt under its edge), except while fading to the
      // blueprint, when the overlap would show through.
      vec2 inside = abs(vWorld.xz - ${patchCentre}) - (${patchHalf} - (uBp > 0.0 ? 0.0 : ${f1(PATCH.overlap)}));
      if (max(inside.x, inside.y) < 0.0) discard;
    #endif

    vec3 toFrag = vWorld - cameraPosition;
    float dist = length(toFrag);
    vec3 view = toFrag / dist;
    float px = length(fwidth(vWorld.xz)) + 1e-4; // metres per pixel here

    // Normal: the swell (analytic), the boat's waves, then the short waves,
    // whose mipmaps fade them as they shrink below a pixel.
    float fade = swellFade(vRest) * uSwell;
    float sharp = swellFade(vRest) * min(uSwell, ${f1(MAX_SHARP)});
    vec3 n = vec3(0.0, 1.0, 0.0);
    for (int i = 0; i < 5; i++) {
      float f = wavePhase(i, vRest);
      n.xz -= uWaveDir[i] * uWaveK[i] * uWaveAmp[i] * fade * cos(f);
      n.y -= uWaveQ[i] * sharp * uWaveK[i] * sin(f);
    }
    n.xz -= vBoatSlope;
    vec4 sw = vec4(0.0);
    if (uFftOn > 0.5) {
      vec2 at = vWorld.xz + vec2(uTravel, 0.0);
      vec2 gx = dFdx(at), gy = dFdy(at);
      vec4 a = textureGrad(uFft0, at / uFftL.x, gx / uFftL.x, gy / uFftL.x);
      vec4 b = textureGrad(uFft1, at / uFftL.y, gx / uFftL.y, gy / uFftL.y);
      sw = vec4(a.xyz + b.xyz, (a.w - 1.0) + 0.5 * (b.w - 1.0));
    }
    n.xz -= sw.yz;
    if (uFftOn < 0.5) {
      vec2 at = vWorld.xz + vec2(uTravel, 0.0);
      for (int i = 0; i < ${RIPPLES.length}; i++) {
        vec4 d = uRipples[i];
        float len = 6.2832 / d.z;
        float f = d.z * dot(d.xy, at) - sqrt(9.81 * d.z) * uTime + d.w;
        n.xz -= d.xy * 0.05 * cos(f) * (1.0 - smoothstep(0.12 * len, 0.45 * len, px));
      }
    }
    // rain stipples the surface
    if (uRain > 0.0) {
      vec2 rp = vWorld.xz * 3.0;
      n.xz += (vec2(noise(rp + uTime * 9.0), noise(rp.yx - uTime * 8.0)) - 0.5) * 0.35 * uRain * (1.0 - smoothstep(10.0, 80.0, dist));
    }
    n = normalize(n);

    // Reflection: the sky, and the boat where she is in it.
    vec3 r = reflect(view, n);
    float cosV = max(dot(-view, n), 0.0);
    float fres = 0.02 + 0.98 * pow(1.0 - cosV, 5.0);
    vec3 skyR = textureCube(uSkyCube, vec3(r.x, abs(r.y), r.z), clamp(log2(px * 8.0), 0.0, 5.0)).rgb;
    vec4 boat = vec4(0.0);
    if (uReflOn > 0.5) {
      vec4 rp = uReflMatrix * vec4(vWorld.x, 0.0, vWorld.z, 1.0);
      // a rough sea breaks the mirror image into streaks: shift the lookup by
      // the surface's tilt, more in the near water than the far
      vec2 uv = rp.xy / rp.w + n.xz * vec2(0.22, 0.5) / (1.0 + dist * 0.008);
      boat = texture2D(uRefl, uv);
      // and some of each facet sees past her to the sky
      boat.a *= 0.75 * smoothstep(0.9, 0.99, n.y);
    }
    vec3 refl = mix(skyR, boat.rgb, boat.a);

    // The sun's glitter: sharp close by, a broad path in the distance.
    vec3 L = uSunDir;
    float shine = mix(3000.0, 120.0, smoothstep(5.0, 900.0, dist)) * (1.0 - 0.7 * uRain);
    float spec = pow(max(dot(r, L), 0.0), shine) * (shine + 2.0) / (2.0 * A_PI);
    vec3 glitter = uSunColor * spec * fres * smoothstep(-0.02, 0.03, L.y) * (1.0 - boat.a);

    // Light scattered back out of the water, and through the thin crests
    // when looking toward the sun.
    float crest = clamp(vLift / (1.2 * max(uSwell, 0.2)), 0.0, 1.0);
    vec3 body = vec3(0.004, 0.014, 0.018) * (uIrr + uSunColor * max(L.y, 0.0));
    float back = pow(max(dot(view, L), 0.0), 4.0);
    body += vec3(0.01, 0.05, 0.045) * uSunColor * back * crest * (0.3 + 0.7 * max(n.y - 0.9, 0.0) * 10.0) * 0.5;
    vec3 col = body * (1.0 - fres) + refl * fres + glitter;

    // Foam
    vec3 Lb = (uBoatInv * vec4(vWorld, 1.0)).xyz; // in the boat's frame
    float hb = hullHB(Lb.x, Lb.y);
    float ridge;
    boatWave(Lb, hb, ridge);
    vec2 drift = vec2(vWorld.x + uTravel, vWorld.z);
    float tex = fbm3(drift * 0.18);
    float fine = noise(drift * vec2(0.9, 2.2));

    // whitecaps: where crests bunch up and break, more readily in more wind
    float J = vSquash + sw.w * 0.9;
    float th = mix(0.25, 0.66, uCaps);
    float caps = smoothstep(th, th - 0.22, J + 0.12 * (tex - 0.5)) * (0.5 + 0.5 * fine) * smoothstep(0.05, 0.3, uCaps);

    float lee = Lb.z < 0.0 ? 1.0 : 0.55;
    float speed = clamp(0.281 / uK0, 0.3, 1.6);
    float s = ${f1(WL_AFT + 0.4)} - Lb.x; // distance astern of the transom
    float wake = 0.0;
    if (s > 0.0) {
      float w = 2.8 + 0.09 * s;
      float centre = gauss(Lb.z / w) * exp(-s / (160.0 * speed));
      float arms = gauss((abs(Lb.z) - 0.354 * s - 3.0) / (1.6 + 0.02 * s)) * exp(-s / (120.0 * speed));
      wake = (centre * 0.75 + arms * 0.4) * smoothstep(0.35, 0.8, tex + 0.15) * min(speed, 1.0);
    }
    // a band of white water hugging her side at the waterline, thickest at the bow
    float side = abs(Lb.z) - hb;
    float hug = gauss((side - 0.4) / (0.7 + 0.08 * max(0.0, 20.0 - Lb.x)))
              * smoothstep(${f1(WL_AFT)}, 14.0, Lb.x) * step(0.001, hb);
    // and the bow wave breaking along its crest
    float sb = ${f1(WL_FWD)} - Lb.x;
    float bowCrest = smoothstep(0.45, 0.9, ridge) * exp(-max(sb, 0.0) / 28.0);
    float foam = caps + wake
               + (hug * (0.6 + 0.4 * uHeel) + bowCrest * 0.8) * lee * speed * smoothstep(0.2, 0.7, tex + 0.3 * fine);
    vec3 foamCol = vec3(0.85) * (uIrr + uSunColor * max(dot(n, L), 0.0)) / A_PI;
    col = mix(col, foamCol, clamp(foam, 0.0, 1.0));

    // Haze or fog with distance, glowing toward the sun.
    float keep = exp(-uFogDensity * dist);
    vec3 fogCol = uFogColor + uSunColor * hg(dot(view, L), 0.75) * 0.25;
    col = mix(fogCol, col, keep);

    col = mix(col, sheet(), uBp);
    // Fades away in the blueprint, showing the keel and rudder beneath.
    gl_FragColor = vec4(col, 1.0 - uBp);
    ${finish}
  }
`;

/** A disc of water centred under the camera, out to the horizon. */
function discGeometry(segments) {
  // Detail is concentrated near the middle, so the near swell is smooth and
  // the far field stays cheap.
  const geometry = new PlaneGeometry(2, 2, segments, segments);
  geometry.rotateX(-Math.PI / 2);
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.max(Math.abs(x), Math.abs(z));
    const k = r > 0 ? (Math.pow(r, 2.6) * 6000) / r : 0;
    pos.setXYZ(i, x * k, 0, z * k);
  }
  return geometry;
}

/** A fine, regular patch round the boat, with its edge turned down as a skirt. */
function patchGeometry(step) {
  const { x0, x1, z0, z1 } = PATCH;
  const nx = Math.round((x1 - x0) / step);
  const nz = Math.round((z1 - z0) / step);
  const geometry = new PlaneGeometry(x1 - x0, z1 - z0, nx, nz);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const onEdge = Math.min(x - x0, x1 - x, z - z0, z1 - z) < 1e-3;
    pos.setY(i, onEdge ? -1.5 : 0);
  }
  return geometry;
}

/**
 * The sea: the far disc and the fine patch round the boat, sharing one set of
 * uniforms. atmo: the shared atmosphere uniforms; fft: createOceanFFT's
 * result, or null.
 */
export function createSea({ segments = 220, patchStep = 0.8, atmo, fft }) {
  const uniforms = {
    ...atmo,
    uBp: { value: 0 },
    uPixel: { value: 1 },
    uTime: { value: 0 },
    uTravel: { value: 0 },
    uSwell: { value: 1 },
    uK0: { value: G / 5.9 ** 2 },
    uCenter: { value: new Vector2() },
    uHeel: { value: 1 },
    uBoatInv: { value: new Matrix4() },
    uHullHB: { value: HULL_HB },
    uFft0: { value: fft?.textures[0] ?? null },
    uFft1: { value: fft?.textures[1] ?? null },
    uFftL: { value: new Vector2(...(fft?.sizes ?? [1, 1])) },
    uFftOn: { value: fft ? 1 : 0 },
    uRipples: { value: RIPPLES },
    uCaps: { value: 0.5 },
    uRain: { value: 0 },
    uRefl: { value: null },
    uReflMatrix: { value: new Matrix4() },
    uReflOn: { value: 0 },
    uWaveDir: { value: waves.map((w) => w.dir) },
    uWaveK: { value: waves.map((w) => w.k) },
    uWaveAmp: { value: waves.map((w) => w.amp) },
    uWaveSpeed: { value: waves.map((w) => w.speed) },
    uWaveQ: { value: waves.map((w) => w.q) },
  };
  const material = (defines) =>
    new ShaderMaterial({ uniforms, defines, vertexShader, fragmentShader, transparent: true });

  const disc = new Mesh(discGeometry(segments), material({}));
  const patch = new Mesh(patchGeometry(patchStep), material({ PATCH: '' }));
  disc.frustumCulled = patch.frustumCulled = false;
  disc.renderOrder = 1;
  patch.renderOrder = 2;

  const mesh = new Group();
  mesh.add(disc, patch);
  return { mesh, uniforms };
}
