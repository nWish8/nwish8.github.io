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
import { SUN_DIRECTION, ATMOSPHERE } from './atmosphere.js';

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
  // The sky function returns values well above white around the sun, so ACES
  // needs headroom -- but too little and the sea goes muddy. 1.05 keeps the
  // water bright without blowing the specular track.
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = SRGBColorSpace;

  const scene = new Scene();
  scene.background = ATMOSPHERE.skyHorizon.clone();
  // Exponential-squared haze rather than linear: aerial perspective falls off
  // with the square of distance, and it is what separates islands at 2 km from
  // islands at 7 km. The water shader replicates this exact curve.
  scene.fog = new FogExp2(ATMOSPHERE.skyHorizon.getHex(), ATMOSPHERE.fogDensity);

  // Far plane has to clear the 9 km sea disc. Near is lifted off 0.5 m to buy
  // back the depth precision that costs.
  const camera = new PerspectiveCamera(38, window.innerWidth / window.innerHeight, 1, 20000);
  camera.position.set(-70, 14, 46);

  // Key light follows the shared sun direction, so the specular track on the
  // water, the shading on the hull and the lit side of the clouds all agree.
  const key = new DirectionalLight(0xfff0d4, 3.1);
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

  // Bright tropical sky above, turquoise bounce off the water below.
  scene.add(new HemisphereLight(0xbfe0f5, 0x2d7f86, 1.35));
  scene.add(new AmbientLight(0xffffff, 0.18));

  const sky = createSky();
  scene.add(sky.mesh);

  const islands = createIslands({ quality });
  scene.add(islands.group);

  const water = createWater({
    rings: quality === 'low' ? 130 : quality === 'medium' ? 180 : 240,
    segments: quality === 'low' ? 90 : quality === 'medium' ? 128 : 160,
  });
  water.setShoals(islands.shoals);
  scene.add(water.mesh);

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
    const elapsed = clock.getElapsedTime();
    water.update(elapsed);
    sky.update(elapsed);
    // The sea disc stays at the origin -- see environment.js on why it is
    // centred on the vessel rather than the camera. Only the sky follows.
    sky.mesh.position.copy(camera.position);
    if (onFrame) onFrame(elapsed, camera);
    renderer.render(scene, camera);
  }

  return {
    renderer,
    scene,
    camera,
    water,
    sky,
    islands,
    quality,
    target,
    start(callback) {
      onFrame = callback;
      if (!rafId) tick();
    },
    /** Pause rendering when the canvas scrolls out of view. */
    setRunning(value) {
      running = value;
      if (value) clock.getDelta(); // discard the gap so waves do not jump
    },
    dispose() {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      renderer.dispose();
    },
  };
}
