/**
 * After the scene is drawn: the frame is rendered in linear HDR, then
 *
 *   bloom      light bleeding round anything far brighter than white (the
 *              sun, its glitter on the water, lightning, navigation lights),
 *              by the downsample-and-blur chain Jimenez described for Call of
 *              Duty: Advanced Warfare (SIGGRAPH 2014), with Karis's weighted
 *              average on the first step so single glints do not flicker
 *   exposure   per weather, then ACES filmic tone mapping, once, at the end
 *   night      at night, less colour and a cool cast, as eyes see moonlight
 *   vignette   a slight darkening toward the corners
 *
 * Resolution follows the frame time: if frames come too slowly the scene
 * renders at fewer pixels and is scaled up, and climbs back when there is room.
 *
 * Without float render targets the scene is drawn straight to the screen
 * with three.js's own tone mapping, and there is no bloom.
 */

import {
  WebGLRenderTarget,
  HalfFloatType,
  LinearFilter,
  ShaderMaterial,
  Mesh,
  BufferGeometry,
  Float32BufferAttribute,
  Scene,
  Camera,
  Vector2,
  ACESFilmicToneMapping,
  NoBlending,
  AdditiveBlending,
} from 'three';

const LEVELS = 5;

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// First step down: keep only what is brighter than white, averaged with
// weights that tame single very bright texels.
const prefilter = /* glsl */ `
  uniform sampler2D uSrc;
  uniform vec2 uTexel;
  uniform float uThreshold;
  varying vec2 vUv;
  vec3 tap(vec2 o) {
    vec3 c = texture2D(uSrc, vUv + o * uTexel).rgb;
    c = max(c - uThreshold, 0.0);
    return c / (1.0 + max(c.r, max(c.g, c.b)));
  }
  void main() {
    vec3 c = tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0));
    c *= 0.25;
    // undo the weighting on the average
    c = c / max(1.0 - max(c.r, max(c.g, c.b)), 0.02);
    gl_FragColor = vec4(c, 1.0);
  }
`;

const down = /* glsl */ `
  uniform sampler2D uSrc;
  uniform vec2 uTexel;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(uSrc, vUv + vec2(-1.0, -1.0) * uTexel).rgb
           + texture2D(uSrc, vUv + vec2(1.0, -1.0) * uTexel).rgb
           + texture2D(uSrc, vUv + vec2(-1.0, 1.0) * uTexel).rgb
           + texture2D(uSrc, vUv + vec2(1.0, 1.0) * uTexel).rgb;
    gl_FragColor = vec4(c * 0.25, 1.0);
  }
`;

// Back up: a 3x3 tent, added onto the level above.
const up = /* glsl */ `
  uniform sampler2D uSrc;
  uniform vec2 uTexel;
  uniform float uWeight;
  varying vec2 vUv;
  void main() {
    vec3 c = vec3(0.0);
    c += texture2D(uSrc, vUv + vec2(-1.0, -1.0) * uTexel).rgb;
    c += texture2D(uSrc, vUv + vec2(0.0, -1.0) * uTexel).rgb * 2.0;
    c += texture2D(uSrc, vUv + vec2(1.0, -1.0) * uTexel).rgb;
    c += texture2D(uSrc, vUv + vec2(-1.0, 0.0) * uTexel).rgb * 2.0;
    c += texture2D(uSrc, vUv).rgb * 4.0;
    c += texture2D(uSrc, vUv + vec2(1.0, 0.0) * uTexel).rgb * 2.0;
    c += texture2D(uSrc, vUv + vec2(-1.0, 1.0) * uTexel).rgb;
    c += texture2D(uSrc, vUv + vec2(0.0, 1.0) * uTexel).rgb * 2.0;
    c += texture2D(uSrc, vUv + vec2(1.0, 1.0) * uTexel).rgb;
    gl_FragColor = vec4(c / 16.0 * uWeight, 1.0);
  }
`;

const composite = /* glsl */ `
  uniform sampler2D uScene;
  uniform sampler2D uBloom;
  uniform float uBloomStrength;
  uniform float uNight;
  uniform float uFlash;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(uScene, vUv).rgb + texture2D(uBloom, vUv).rgb * uBloomStrength;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(c, l * vec3(0.55, 0.72, 1.15), uNight * 0.7);
    c += vec3(0.75, 0.8, 1.0) * uFlash * 0.05;
    vec2 v = vUv - 0.5;
    c *= 1.0 - 0.32 * dot(v, v) * 2.0;
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createPost(renderer, { msaa = 4 } = {}) {
  const floatOK = renderer.extensions.has('EXT_color_buffer_float');
  renderer.toneMapping = ACESFilmicToneMapping;

  const quad = new BufferGeometry();
  quad.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mesh = new Mesh(quad);
  mesh.frustumCulled = false;
  const scene = new Scene();
  scene.add(mesh);
  const cam = new Camera();

  const mat = (fragmentShader, uniforms, extra = {}) =>
    new ShaderMaterial({ vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: NoBlending, toneMapped: false, ...extra });

  const preMat = mat(prefilter, { uSrc: { value: null }, uTexel: { value: new Vector2() }, uThreshold: { value: 1.2 } });
  const downMat = mat(down, { uSrc: { value: null }, uTexel: { value: new Vector2() } });
  const upMat = mat(up, { uSrc: { value: null }, uTexel: { value: new Vector2() }, uWeight: { value: 1 } }, { blending: AdditiveBlending, transparent: true });
  const compMat = mat(
    composite,
    { uScene: { value: null }, uBloom: { value: null }, uBloomStrength: { value: 0.08 }, uNight: { value: 0 }, uFlash: { value: 0 } },
    { toneMapped: true }
  );

  const rt = (w, h, opts = {}) =>
    new WebGLRenderTarget(w, h, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, ...opts });

  let hdr = null;
  let chain = [];
  let w = 1;
  let h = 1;

  function pass(material, target) {
    mesh.material = material;
    renderer.setRenderTarget(target);
    renderer.render(scene, cam);
  }

  // Adaptive resolution
  const maxScale = Math.min(window.devicePixelRatio || 1, 1.75);
  let scale = Math.min(maxScale, 1.25);
  let acc = 0;
  let frames = 0;
  let good = 0;

  function allocate() {
    const pw = Math.max(1, Math.round(w * scale));
    const ph = Math.max(1, Math.round(h * scale));
    renderer.setPixelRatio(scale);
    renderer.setSize(w, h, false);
    if (!floatOK) return;
    hdr?.dispose();
    chain.forEach((c) => c.dispose());
    hdr = rt(pw, ph, { depthBuffer: true, samples: msaa });
    chain = [];
    let cw = pw;
    let ch = ph;
    for (let i = 0; i < LEVELS; i++) {
      cw = Math.max(1, cw >> 1);
      ch = Math.max(1, ch >> 1);
      chain.push(rt(cw, ch));
    }
  }

  return {
    enabled: floatOK,
    get scale() {
      return scale;
    },
    /** The render pixels per CSS pixel right now. */
    pixelRatio: () => scale,

    setSize(width, height) {
      w = width;
      h = height;
      allocate();
    },

    /** Call once a frame with the time since the last (s); may change the resolution. */
    adapt(dt) {
      if (!dt) return false;
      acc += dt;
      frames++;
      if (acc < 1) return false;
      const ms = (acc / frames) * 1000;
      acc = 0;
      frames = 0;
      let next = scale;
      if (ms > 24) {
        next = Math.max(0.55, scale * 0.82);
        good = 0;
      } else if (ms < 15 && ++good >= 3) {
        next = Math.min(maxScale, scale * 1.12);
        good = 0;
      }
      if (Math.abs(next - scale) < 0.02) return false;
      scale = next;
      allocate();
      return true;
    },

    /** Draw the scene through the HDR pipeline (or straight, without floats). */
    render(drawScene, { exposure = 1, bloom = 0.08, threshold = 1.2, night = 0, flash = 0 }) {
      renderer.toneMappingExposure = exposure;
      if (!floatOK) {
        renderer.setRenderTarget(null);
        drawScene();
        return;
      }
      renderer.setRenderTarget(hdr);
      drawScene();

      preMat.uniforms.uSrc.value = hdr.texture;
      preMat.uniforms.uTexel.value.set(0.5 / hdr.width, 0.5 / hdr.height);
      preMat.uniforms.uThreshold.value = threshold / Math.max(exposure, 1e-3);
      pass(preMat, chain[0]);
      for (let i = 1; i < LEVELS; i++) {
        downMat.uniforms.uSrc.value = chain[i - 1].texture;
        downMat.uniforms.uTexel.value.set(0.5 / chain[i - 1].width, 0.5 / chain[i - 1].height);
        pass(downMat, chain[i]);
      }
      for (let i = LEVELS - 1; i > 0; i--) {
        upMat.uniforms.uSrc.value = chain[i].texture;
        upMat.uniforms.uTexel.value.set(1 / chain[i].width, 1 / chain[i].height);
        upMat.uniforms.uWeight.value = 1;
        renderer.autoClear = false;
        pass(upMat, chain[i - 1]);
        renderer.autoClear = true;
      }

      compMat.uniforms.uScene.value = hdr.texture;
      compMat.uniforms.uBloom.value = chain[0].texture;
      compMat.uniforms.uBloomStrength.value = bloom;
      compMat.uniforms.uNight.value = night;
      compMat.uniforms.uFlash.value = flash;
      pass(compMat, null);
    },
  };
}
