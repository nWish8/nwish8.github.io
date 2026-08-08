/**
 * Renderer, camera, lighting and the render loop.
 *
 * Quality is chosen once at startup from device signals and never raised
 * afterwards -- a portfolio that stutters on a phone on marina wifi is worse
 * than one that renders a simpler scene smoothly.
 */

import {
  Scene,
  PerspectiveCamera,
  WebGLRenderer,
  DirectionalLight,
  HemisphereLight,
  AmbientLight,
  FogExp2,
  Color,
  Clock,
  Vector3,
  ACESFilmicToneMapping,
  SRGBColorSpace,
} from 'three';
import { createWater, createSky } from './environment.js';
import { createIslands } from './islands.js';
import { SUN_DIRECTION, CLEAR, mixWeather } from './atmosphere.js';
import { buildSpectrum } from './waves.js';

// Re-exported for convenience; defined in a Three-free module so the capability
// check can run before the renderer is downloaded. See capability.js.
export { detectQuality, prefersReducedMotion, webglAvailable } from './capability.js';

export function createStage(canvas, { quality = 'high' } = {}) {
  const renderer = new WebGLRenderer({
    canvas,
    antialias: quality !== 'low',
    powerPreference: 'high-performance',
    alpha: false,
  });

  const maxDpr = quality === 'low' ? 1 : quality === 'medium' ? 1.5 : 2;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.toneMapping = ACESFilmicToneMapping;
  // The sky returns values well above white around the sun, so ACES needs
  // headroom -- but too little and the sea goes muddy. Driven by weather.
  renderer.toneMappingExposure = CLEAR.exposure;
  renderer.outputColorSpace = SRGBColorSpace;

  const scene = new Scene();
  scene.background = CLEAR.horizon.clone();
  // Exponential-squared haze rather than linear: aerial perspective falls off
  // with the square of distance, and it is what separates islands at 2 km from
  // islands at 7 km. The water shader replicates this exact curve.
  scene.fog = new FogExp2(CLEAR.horizon.getHex(), CLEAR.fogDensity);

  // Far plane has to clear the 9 km sea disc. Near is lifted off 0.5 m to buy
  // back the depth precision that costs.
  const camera = new PerspectiveCamera(38, window.innerWidth / window.innerHeight, 1, 20000);
  camera.position.set(-70, 14, 46);

  // Key light follows the shared sun direction, so the specular track on the
  // water, the shading on the hull and the lit side of the clouds all agree.
  const key = new DirectionalLight(CLEAR.sunColor.getHex(), CLEAR.sunIntensity);
  key.position.copy(SUN_DIRECTION).multiplyScalar(300);
  if (quality === 'high') {
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 120;
    key.shadow.camera.far = 500;
    const extent = 60;
    Object.assign(key.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent });
    key.shadow.bias = -0.0012;
  }
  scene.add(key);

  // Sky above, water bounce below.
  const hemi = new HemisphereLight(CLEAR.hemiSky.getHex(), CLEAR.hemiGround.getHex(), CLEAR.hemiIntensity);
  scene.add(hemi);
  const ambient = new AmbientLight(0xffffff, CLEAR.ambient);
  scene.add(ambient);

  const sky = createSky();
  scene.add(sky.mesh);

  const islands = createIslands({ quality });
  scene.add(islands.group);

  // One spectrum, shared by the shader and the buoyancy sampler that floats the
  // hull. Two independent sea states would have the boat heaving to a swell
  // other than the one being drawn.
  const spectrum = buildSpectrum();

  const water = createWater({
    spectrum,
    rings: quality === 'low' ? 130 : quality === 'medium' ? 180 : 240,
    segments: quality === 'low' ? 90 : quality === 'medium' ? 128 : 160,
  });
  water.setShoals(islands.shoals);
  scene.add(water.mesh);

  // Scratch palette, mutated in place each update rather than reallocated.
  const palette = mixWeather(0);

  /**
   * Blend the whole scene between golden hour (0) and foul murk (1).
   * Everything that carries the mood -- key colour and intensity, fill, fog,
   * exposure, sea colour, wave height -- comes from the one value.
   */
  function applyWeather(weather) {
    mixWeather(weather, palette);

    key.color.copy(palette.sunColor);
    key.intensity = palette.sunIntensity;
    hemi.color.copy(palette.hemiSky);
    hemi.groundColor.copy(palette.hemiGround);
    hemi.intensity = palette.hemiIntensity;
    ambient.intensity = palette.ambient;
    renderer.toneMappingExposure = palette.exposure;

    scene.background.copy(palette.horizon);
    scene.fog.color.copy(palette.horizon);
    scene.fog.density = palette.fogDensity;

    const w = water.material.uniforms;
    w.uWeather.value = weather;
    w.uWaveScale.value = palette.waveScale;
    w.uCloudAmount.value = palette.cloudAmount;
    w.uDeep.value.copy(palette.seaDeep);
    w.uShallow.value.copy(palette.seaShallow);
    w.uScatter.value.copy(palette.seaScatter);
    w.uFoam.value.copy(palette.foam);
    w.uFogColor.value.copy(palette.horizon);
    w.uFogDensity.value = palette.fogDensity;

    sky.material.uniforms.uWeather.value = weather;
    sky.material.uniforms.uCloudAmount.value = palette.cloudAmount;

    const im = islands.material.uniforms;
    im.uWeather.value = weather;
    im.uSunColor.value.copy(palette.sunColor);
    im.uSkyColor.value.copy(palette.hemiSky);
    im.uFogColor.value.copy(palette.horizon);
    im.uFogDensity.value = palette.fogDensity;

    return palette;
  }

  applyWeather(0);

  const clock = new Clock();
  const target = new Vector3();
  let running = true;
  let onFrame = null;
  let rafId = 0;

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }
  window.addEventListener('resize', resize, { passive: true });

  function tick() {
    rafId = requestAnimationFrame(tick);
    if (!running) return;
    const delta = clock.getDelta();
    const elapsed = clock.elapsedTime;
    water.update(elapsed);
    sky.update(elapsed);
    // The sea disc stays at the origin -- see environment.js on why it is
    // centred on the vessel rather than the camera. Only the sky follows.
    sky.mesh.position.copy(camera.position);
    if (onFrame) onFrame(elapsed, delta, camera);
    renderer.render(scene, camera);
  }

  return {
    renderer,
    scene,
    camera,
    water,
    sky,
    islands,
    spectrum,
    palette,
    applyWeather,
    quality,
    target,
    start(callback) {
      onFrame = callback;
      if (!rafId) tick();
    },
    /** Pause rendering when the canvas scrolls out of view. */
    setRunning(value) {
      const wasRunning = running;
      running = value;
      // Discard the elapsed gap on resume, or the wave field jumps forward by
      // however long the section was off screen and the hull snaps to it.
      if (value && !wasRunning) clock.getDelta();
    },
    dispose() {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      renderer.dispose();
    },
  };
}
