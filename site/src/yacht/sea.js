/**
 * Sky and sea.
 *
 * Both shaders share three "moods", mixed by uniforms:
 *   uDay  0 = night: black sky, black sea, and the thin bright horizon line of
 *             the hero's CSS curve, so the scene can take over from it
 *         1 = an overcast Atlantic day, after the reference photo
 *   uBp   1 = blueprint: the photo world fades into a dark drawing sheet
 *             with a faint grid, behind the line drawing of the boat
 *
 * The sea is a set of Gerstner (trochoidal) waves, computed identically in the
 * vertex shader and in waveHeight() below, so the boat can ride the same swell
 * the water shows. The boat sits still at the origin heading +X; the water
 * moves past it (uTravel), and the wake is drawn in the boat's frame.
 */

import { Mesh, PlaneGeometry, SphereGeometry, ShaderMaterial, BackSide, Vector2, Vector3 } from 'three';

/* ------------------------------------------------------------------ waves */

// World axes (three.js is right-handed): +X ahead, +Y up, +Z to STARBOARD.
// The boat is modelled with +Z to port and mirrored into the world (scene.js).
// Waves run down-wind: the wind is on the port bow, so they travel toward
// starboard and aft. [direction (deg, 0 = +X, 90 = +Z), length m, height m]
const WAVES = [
  [118, 62, 0.62],
  [138, 38, 0.38],
  [98, 24, 0.22],
  [150, 15, 0.12],
  [80, 9, 0.06],
];
const STEEPNESS = 0.55;
const G = 9.81;

export const waves = WAVES.map(([deg, length, height]) => {
  const a = (deg * Math.PI) / 180;
  const k = (2 * Math.PI) / length;
  return { dir: new Vector2(Math.cos(a), Math.sin(a)), k, amp: height / 2, speed: Math.sqrt(G / k) };
});

/** Sea surface height at (x, z) in the boat frame, for the boat to ride on. */
export function waveHeight(x, z, time, travel) {
  // Gerstner displaces horizontally too; for a 45 m hull sampling the vertical
  // sum at the undisplaced point is close enough.
  let y = 0;
  for (const w of waves) {
    const f = w.k * (w.dir.x * (x + travel) + w.dir.y * z) - w.k * w.speed * time;
    y += w.amp * Math.sin(f);
  }
  return y;
}

const waveUniforms = () => ({
  uWaveDir: { value: waves.map((w) => w.dir) },
  uWaveK: { value: waves.map((w) => w.k) },
  uWaveAmp: { value: waves.map((w) => w.amp) },
  uWaveSpeed: { value: waves.map((w) => w.speed) },
});

/* --------------------------------------------------------- shared GLSL */

const common = /* glsl */ `
  uniform float uDay;
  uniform float uBp;
  uniform float uPixel;     // device pixel ratio, for the grid

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
    return s;
  }

  // Overcast sky, after the reference photo: pale grey-white near the
  // horizon, heavier grey-blue overhead, broken cloud.
  vec3 daySky(vec3 d) {
    float up = clamp(d.y, 0.0, 1.0);
    vec3 horizon = vec3(0.78, 0.81, 0.85);
    vec3 zenith = vec3(0.36, 0.42, 0.50);
    vec3 col = mix(horizon, zenith, pow(up, 0.55));
    vec2 uv = d.xz / (up + 0.12) * 1.6;
    float c = fbm(uv + vec2(0.0, 3.0));
    float cloud = smoothstep(0.38, 0.78, c);
    col = mix(col, vec3(0.88, 0.90, 0.92), cloud * 0.55 * smoothstep(0.0, 0.12, up));
    col *= 1.0 - 0.18 * smoothstep(0.55, 0.85, fbm(uv * 0.7 + 9.0)) * up;
    return col;
  }

  // Night: black, with the CSS horizon's rim and glow on the horizon line.
  vec3 nightSky(vec3 d) {
    float a = abs(d.y);
    vec3 rim = vec3(0.55, 0.72, 1.0);
    return rim * (0.5 * exp(-a / 0.0016) + 0.16 * exp(-a / 0.018) + 0.06 * exp(-a / 0.09)) * step(-0.0005, d.y);
  }

  vec3 sky(vec3 d) { return mix(nightSky(d), daySky(d), uDay); }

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

export function createSky() {
  const material = new ShaderMaterial({
    uniforms: { uDay: { value: 0 }, uBp: { value: 0 }, uPixel: { value: 1 } },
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
      varying vec3 vDir;
      void main() {
        vec3 col = sky(normalize(vDir));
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
  return { mesh, uniforms: material.uniforms };
}

/* -------------------------------------------------------------------- sea */

export function createSea({ segments = 220 } = {}) {
  // A disc of water centred under the camera; detail is concentrated near the
  // middle by squaring the radius, so the near swell is smooth and the far
  // field stays cheap.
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
  geometry.computeBoundingSphere();

  const material = new ShaderMaterial({
    uniforms: {
      uDay: { value: 0 },
      uBp: { value: 0 },
      uPixel: { value: 1 },
      uTime: { value: 0 },
      uTravel: { value: 0 },
      uCenter: { value: new Vector2() },
      uHeel: { value: 1 },
      ...waveUniforms(),
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uTravel;
      uniform vec2 uCenter;
      uniform vec2 uWaveDir[5];
      uniform float uWaveK[5];
      uniform float uWaveAmp[5];
      uniform float uWaveSpeed[5];
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vCrest;
      void main() {
        vec3 p = position + vec3(uCenter.x, 0.0, uCenter.y);
        float dist = length(p.xz);
        float fade = 1.0 - smoothstep(600.0, 2600.0, dist); // swell flattens into the distance
        vec3 disp = vec3(0.0);
        vec3 n = vec3(0.0, 1.0, 0.0);
        float crest = 0.0;
        for (int i = 0; i < 5; i++) {
          vec2 d = uWaveDir[i];
          float k = uWaveK[i];
          float a = uWaveAmp[i] * fade;
          float f = k * (dot(d, p.xz + vec2(uTravel, 0.0)) - uWaveSpeed[i] * uTime);
          float q = ${STEEPNESS.toFixed(2)} / (k * uWaveAmp[i] * 5.0);
          disp.xz += q * a * d * cos(f);
          disp.y += a * sin(f);
          n.xz -= d * k * a * cos(f);
          n.y -= q * k * a * sin(f);
          crest += max(sin(f), 0.0) * a;
        }
        vec3 wp = p + disp;
        vWorld = wp;
        vNormal = normalize(n);
        vCrest = crest;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${common}
      uniform float uTime;
      uniform float uTravel;
      uniform float uHeel;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vCrest;

      // Half-beam of the hull at the waterline, roughly, for the bow wave.
      float hullHalf(float x) {
        float t = (x + 1.0) / 21.0;
        return x > -17.4 && x < 20.2 ? 3.7 * sqrt(max(0.0, 1.0 - t * t)) : 0.0;
      }

      void main() {
        vec3 view = normalize(vWorld - cameraPosition);
        float dist = length(vWorld - cameraPosition);
        // Small ripples on top of the swell.
        vec2 rp = vWorld.xz * 0.35 + vec2(uTravel * 0.35, 0.0);
        vec3 n = normalize(vNormal + vec3(noise(rp + uTime * 0.6) - 0.5, 0.0, noise(rp.yx - uTime * 0.5) - 0.5) * 0.22 * (1.0 - smoothstep(80.0, 600.0, dist)));

        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(-view, n), 0.0), 5.0);
        vec3 refl = daySky(reflect(view, n));
        vec3 deep = vec3(0.012, 0.045, 0.085);
        vec3 body = deep + vec3(0.02, 0.07, 0.08) * smoothstep(0.1, 0.9, vCrest); // light through crests
        vec3 col = mix(body, refl * 0.88, fres * 0.72); // a grey, overcast sea

        // Foam: whitecaps, the wake behind the transom, the bow wave.
        vec2 q = vWorld.xz;
        float tex = fbm(vec2(q.x + uTravel, q.y) * 0.18);
        // only the tallest crests break, in patches
        float caps = smoothstep(0.95, 1.25, vCrest * 1.6 + tex * 0.6) * 0.5;

        float s = -17.0 - q.x; // distance astern of the transom
        float wake = 0.0;
        if (s > 0.0) {
          float w = 2.8 + 0.09 * s;
          float centre = exp(-pow(q.y / w, 2.0)) * exp(-s / 160.0);
          float arms = exp(-pow((abs(q.y) - 0.36 * s - 3.0) / (1.6 + 0.02 * s), 2.0)) * exp(-s / 120.0);
          wake = (centre * 0.75 + arms * 0.4) * smoothstep(0.35, 0.8, tex + 0.15);
        }
        float hb = hullHalf(q.x);
        float side = abs(q.y) - hb;
        // Leeward (starboard, +Z in the world) side is pressed down and throws more water.
        float lee = q.y > 0.0 ? 1.0 : 0.55;
        float bow = exp(-pow((side - 0.4) / (0.7 + 0.08 * max(0.0, 20.0 - q.x)), 2.0))
                  * smoothstep(-16.0, 14.0, q.x) * lee * step(0.001, hb);
        float foam = clamp(caps + wake + bow * (0.6 + 0.4 * uHeel) * smoothstep(0.2, 0.7, tex + 0.3), 0.0, 1.0);
        col = mix(col, vec3(0.86, 0.9, 0.93), foam);

        // Haze into the horizon.
        float haze = 1.0 - exp(-dist / 1500.0);
        col = mix(col, daySky(normalize(vec3(view.x, 0.002, view.z))), haze);

        // Night: almost nothing, just the faintest sheen.
        col = mix(vec3(0.0) + col * 0.015, col, uDay);
        col = mix(col, sheet(), uBp);
        // Fades away in the blueprint, showing the keel and rudder beneath.
        gl_FragColor = vec4(col, 1.0 - uBp);
        ${finish}
      }
    `,
  });

  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  return { mesh, uniforms: material.uniforms };
}
