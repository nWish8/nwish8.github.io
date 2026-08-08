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
  Fog,
  Color,
  Clock,
  Vector3,
  ACESFilmicToneMapping,
  SRGBColorSpace,
} from 'three';
import { createWater, createSky, SKY_HORIZON } from './environment.js';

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
  renderer.toneMappingExposure = 1.08;
  renderer.outputColorSpace = SRGBColorSpace;

  const scene = new Scene();
  scene.background = new Color(SKY_HORIZON);
  // Fog must close out before the 700 m sea plane's edge, or the horizon shows
  // as a hard line against the sky dome.
  scene.fog = new Fog(SKY_HORIZON, 140, 430);

  const camera = new PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.5, 3000);
  camera.position.set(-70, 14, 46);

  // Key light low and forward, so the topsides catch a rim and the sails glow.
  const key = new DirectionalLight(0xfff2e0, 2.5);
  key.position.set(-90, 70, 55);
  if (quality === 'high') {
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 20;
    key.shadow.camera.far = 320;
    const extent = 60;
    Object.assign(key.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent });
    key.shadow.bias = -0.0012;
  }
  scene.add(key);

  // Sky above, sea bounce below.
  scene.add(new HemisphereLight(0x9fc4dd, 0x142b38, 1.15));
  scene.add(new AmbientLight(0xffffff, 0.22));

  const sky = createSky();
  scene.add(sky.mesh);

  // Grid spacing matters more than extent: 700 m over 280 segments is 2.5 m per
  // quad, which resolves the 13 m shortest wave. Anything coarser aliases.
  const water = createWater({
    size: 700,
    detail: quality === 'low' ? 150 : quality === 'medium' ? 210 : 280,
  });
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
    // Keep the sea centred under the camera so its edge is never reachable.
    water.mesh.position.x = camera.position.x;
    water.mesh.position.z = camera.position.z;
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
