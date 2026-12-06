/**
 * The short waves, by FFT, after Tessendorf ("Simulating Ocean Water", 2001).
 *
 * The long swell is analytic (sea.js) so the boat can float on it exactly.
 * Everything shorter than about 12 m comes from here: a wind-sea spectrum
 * (JONSWAP, from the North Sea measurements of Hasselmann et al., 1973) is
 * filled with random phases once, then advanced in time and transformed back
 * to a height field on the GPU every frame, in two tiles of different sizes
 * so their repeats never line up:
 *
 *   cascade 0   48 m tile,  waves from 12 m down to ~0.4 m
 *   cascade 1   5.7 m tile, ripples below that
 *
 * Each tile comes out as one texture: height, slope x, slope z, and the
 * Jacobian of the choppy displacement (below 1 where crests are pinched
 * together and about to break, which is where the foam goes).
 *
 * Needs WebGL2 with float render targets; createOceanFFT returns null
 * without them and the sea falls back to a few analytic ripples.
 */

import {
  DataTexture,
  RGBAFormat,
  FloatType,
  HalfFloatType,
  NearestFilter,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  WebGLRenderTarget,
  RawShaderMaterial,
  GLSL3,
  Mesh,
  BufferGeometry,
  Float32BufferAttribute,
  Scene,
  Camera,
} from 'three';

const G = 9.81;
const KNOT = 0.5144;

/** A small seeded random generator, so the sea is the same on every visit. */
function mulberry32(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** JONSWAP frequency spectrum S(omega), for wind speed U (m/s) over fetch F (m). */
function jonswap(omega, U, F) {
  const alpha = 0.076 * Math.pow((U * U) / (F * G), 0.22);
  const wp = 22 * Math.pow((G * G) / (U * F), 1 / 3);
  const sigma = omega <= wp ? 0.07 : 0.09;
  const r = Math.exp(-((omega - wp) ** 2) / (2 * sigma * sigma * wp * wp));
  return ((alpha * G * G) / omega ** 5) * Math.exp(-1.25 * (wp / omega) ** 4) * Math.pow(3.3, r);
}

/**
 * The starting spectrum of one tile: for each wavenumber k, h0(k) and
 * conj(h0(-k)), as RGBA floats. Only |k| in [kMin, kMax) is filled.
 */
function initialSpectrum(N, L, kMin, kMax, windKnots, windDeg, seed) {
  const rand = mulberry32(seed);
  const gauss = () => {
    const u = Math.max(rand(), 1e-9);
    const v = rand();
    const m = Math.sqrt(-2 * Math.log(u));
    return [m * Math.cos(2 * Math.PI * v), m * Math.sin(2 * Math.PI * v)];
  };
  const U = Math.max(windKnots * KNOT, 1);
  const F = 100e3; // open ocean fetch
  const th = (windDeg * Math.PI) / 180;
  const dk = (2 * Math.PI) / L;
  const h0 = new Float32Array(N * N * 2);
  let variance = 0;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const kx = (x < N / 2 ? x : x - N) * dk;
      const kz = (y < N / 2 ? y : y - N) * dk;
      const k = Math.hypot(kx, kz);
      const [gr, gi] = gauss();
      let amp = 0;
      if (k >= kMin && k < kMax) {
        const w = Math.sqrt(G * k);
        // to wavenumber: S(k) = S(w) dw/dk / k, spread about the wind as cos^2
        const c = Math.cos(Math.atan2(kz, kx) - th);
        const spread = c > 0 ? (2 / Math.PI) * c * c : 0;
        const S = (jonswap(w, U, F) * (G / (2 * w))) / k * spread * Math.exp(-((k * 0.002) ** 2));
        amp = Math.sqrt((S * dk * dk) / 2);
        variance += S * dk * dk;
      }
      const i = (y * N + x) * 2;
      h0[i] = (gr * amp) / Math.SQRT2;
      h0[i + 1] = (gi * amp) / Math.SQRT2;
    }
  }
  const data = new Float32Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 2;
      const j = (((N - y) % N) * N + ((N - x) % N)) * 2; // -k
      const o = (y * N + x) * 4;
      data[o] = h0[i];
      data[o + 1] = h0[i + 1];
      data[o + 2] = h0[j]; // conj(h0(-k))
      data[o + 3] = -h0[j + 1];
    }
  }
  return { data, rms: Math.sqrt(variance) };
}

/* ------------------------------------------------------------- shaders */

const head = /* glsl */ `
  precision highp float;
  precision highp int;
  precision highp sampler2D;
  vec2 cmul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
`;

const vertexShader = /* glsl */ `
  in vec3 position;
  void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// h(k, t) and the spectra derived from it, two real fields packed per
// complex number (a + i b transforms to a + i b when a and b are real).
const timeShader = /* glsl */ `
  ${head}
  uniform sampler2D uH0;
  uniform float uTime;
  uniform float uN;
  uniform float uL;
  layout(location = 0) out vec4 o0;
  layout(location = 1) out vec4 o1;
  vec2 pk(vec2 a, vec2 b) { return vec2(a.x - b.y, a.y + b.x); }
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy);
    vec4 s = texelFetch(uH0, p, 0);
    float n = float(p.x) < uN * 0.5 ? float(p.x) : float(p.x) - uN;
    float m = float(p.y) < uN * 0.5 ? float(p.y) : float(p.y) - uN;
    vec2 kv = vec2(n, m) * (6.283185307 / uL);
    float k = length(kv);
    float w = sqrt(9.81 * k) * uTime;
    vec2 e = vec2(cos(w), -sin(w)); // waves run along +k
    vec2 h = cmul(s.xy, e) + cmul(s.zw, vec2(e.x, -e.y));
    vec2 ih = vec2(-h.y, h.x);
    float ik = k > 1e-6 ? 1.0 / k : 0.0;
    vec2 hx = ih * kv.x;                 // slope along x
    vec2 hz = ih * kv.y;                 // slope along z
    vec2 dxx = h * (kv.x * kv.x * ik);   // derivatives of the choppy displacement
    vec2 dzz = h * (kv.y * kv.y * ik);
    vec2 dxz = h * (kv.x * kv.y * ik);
    o0 = vec4(pk(h, hx), pk(hz, dxx));
    o1 = vec4(pk(dzz, dxz), 0.0, 0.0);
  }
`;

// One radix-2 Stockham pass of the inverse transform, along rows or columns.
const fftShader = /* glsl */ `
  ${head}
  uniform sampler2D uIn0;
  uniform sampler2D uIn1;
  uniform int uP;
  uniform int uN;
  uniform int uVertical;
  layout(location = 0) out vec4 o0;
  layout(location = 1) out vec4 o1;
  void main() {
    ivec2 px = ivec2(gl_FragCoord.xy);
    int o = uVertical == 1 ? px.y : px.x;
    int k = o % uP;
    int i = (o / (2 * uP)) * uP + k;
    ivec2 a = uVertical == 1 ? ivec2(px.x, i) : ivec2(i, px.y);
    ivec2 b = uVertical == 1 ? ivec2(px.x, i + uN / 2) : ivec2(i + uN / 2, px.y);
    float ang = 3.141592653589793 * float(k) / float(uP);
    vec2 tw = vec2(cos(ang), sin(ang));
    bool sub = (o % (2 * uP)) >= uP;
    vec4 u0 = texelFetch(uIn0, a, 0), u1 = texelFetch(uIn0, b, 0);
    vec4 t = vec4(cmul(u1.xy, tw), cmul(u1.zw, tw));
    o0 = sub ? u0 - t : u0 + t;
    u0 = texelFetch(uIn1, a, 0); u1 = texelFetch(uIn1, b, 0);
    t = vec4(cmul(u1.xy, tw), cmul(u1.zw, tw));
    o1 = sub ? u0 - t : u0 + t;
  }
`;

const assembleShader = /* glsl */ `
  ${head}
  uniform sampler2D uIn0;
  uniform sampler2D uIn1;
  uniform float uChop;
  layout(location = 0) out vec4 o0;
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy);
    vec4 a = texelFetch(uIn0, p, 0);
    vec4 b = texelFetch(uIn1, p, 0);
    // a = (h, slope x, slope z, dDx/dx), b = (dDz/dz, dDx/dz, -, -)
    float j = (1.0 - uChop * a.w) * (1.0 - uChop * b.x) - uChop * uChop * b.y * b.y;
    o0 = vec4(a.x, a.y, a.z, j);
  }
`;

/* ---------------------------------------------------------------- build */

export function createOceanFFT(renderer, { size = 256, fineSize = 128 } = {}) {
  if (!renderer.extensions.has('EXT_color_buffer_float')) return null;

  const quad = new BufferGeometry();
  quad.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mesh = new Mesh(quad);
  mesh.frustumCulled = false;
  const scene = new Scene();
  scene.add(mesh);
  const cam = new Camera();

  const raw = (fragmentShader, uniforms) =>
    new RawShaderMaterial({ glslVersion: GLSL3, vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false });

  const timeMat = raw(timeShader, { uH0: { value: null }, uTime: { value: 0 }, uN: { value: 0 }, uL: { value: 1 } });
  const fftMat = raw(fftShader, {
    uIn0: { value: null },
    uIn1: { value: null },
    uP: { value: 1 },
    uN: { value: 0 },
    uVertical: { value: 0 },
  });
  const asmMat = raw(assembleShader, { uIn0: { value: null }, uIn1: { value: null }, uChop: { value: 1 } });

  const mrt = (N) =>
    new WebGLRenderTarget(N, N, {
      count: 2,
      type: FloatType,
      format: RGBAFormat,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      depthBuffer: false,
      generateMipmaps: false,
    });

  const L1 = 5.7;
  const L0 = 48;
  const specs = [
    { N: size, L: L0, kMin: (2 * Math.PI) / 12, kMax: (Math.PI * size) / L0, seed: 7 },
    { N: fineSize, L: L1, kMin: (Math.PI * size) / L0, kMax: (Math.PI * fineSize) / L1, seed: 11 },
  ];
  const cascades = specs.map((s) => {
    const h0 = new DataTexture(new Float32Array(s.N * s.N * 4), s.N, s.N, RGBAFormat, FloatType);
    h0.minFilter = h0.magFilter = NearestFilter;
    const out = new WebGLRenderTarget(s.N, s.N, {
      type: HalfFloatType,
      format: RGBAFormat,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      wrapS: RepeatWrapping,
      wrapT: RepeatWrapping,
      depthBuffer: false,
      generateMipmaps: true,
    });
    out.texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return { ...s, h0, ping: mrt(s.N), pong: mrt(s.N), out, rms: 0 };
  });

  function pass(material, target) {
    mesh.material = material;
    renderer.setRenderTarget(target);
    renderer.render(scene, cam);
  }

  let windKey = '';

  return {
    /** The two tiles: textures and their sizes in metres. */
    textures: cascades.map((c) => c.out.texture),
    sizes: cascades.map((c) => c.L),

    /** Refill the spectra for a wind (knots, true direction the waves run toward). */
    setWind(knots, deg) {
      const key = `${knots.toFixed(1)}:${deg}`;
      if (key === windKey) return;
      windKey = key;
      for (const c of cascades) {
        const { data, rms } = initialSpectrum(c.N, c.L, c.kMin, c.kMax, knots, deg, c.seed);
        c.h0.image.data.set(data);
        c.h0.needsUpdate = true;
        c.rms = rms;
      }
    },

    /** Height rms of each tile, m (for checking). */
    rms: () => cascades.map((c) => c.rms),

    update(time) {
      const prev = renderer.getRenderTarget();
      for (const c of cascades) {
        timeMat.uniforms.uH0.value = c.h0;
        timeMat.uniforms.uTime.value = time;
        timeMat.uniforms.uN.value = c.N;
        timeMat.uniforms.uL.value = c.L;
        pass(timeMat, c.ping);
        let src = c.ping;
        let dst = c.pong;
        fftMat.uniforms.uN.value = c.N;
        for (const vertical of [0, 1]) {
          fftMat.uniforms.uVertical.value = vertical;
          for (let p = 1; p < c.N; p *= 2) {
            fftMat.uniforms.uIn0.value = src.textures[0];
            fftMat.uniforms.uIn1.value = src.textures[1];
            fftMat.uniforms.uP.value = p;
            pass(fftMat, dst);
            [src, dst] = [dst, src];
          }
        }
        asmMat.uniforms.uIn0.value = src.textures[0];
        asmMat.uniforms.uIn1.value = src.textures[1];
        pass(asmMat, c.out);
      }
      renderer.setRenderTarget(prev);
    },
  };
}
