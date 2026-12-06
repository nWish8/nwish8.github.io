/**
 * The yacht scene: one canvas inside a window on the page.
 *
 * Two modes:
 *   sail     the boat at sea in one of four kinds of weather (weather.js);
 *            drag to look round her, pinch or Ctrl + wheel to come closer
 *   systems  the camera swings to a side elevation, the world fades into a
 *            blueprint, and one onboard system is lit at a time
 *
 * Each frame: the weather blends toward its target; the boat rides the swell
 * on springs; the short waves are advanced (ocean-fft.js); the boat is drawn
 * once more, mirrored, for her reflection in the water; then the scene is
 * drawn in HDR and finished (post.js).
 */

import {
  WebGLRenderer,
  Scene,
  PerspectiveCamera,
  Group,
  DirectionalLight,
  PMREMGenerator,
  WebGLCubeRenderTarget,
  CubeCamera,
  HalfFloatType,
  LinearMipmapLinearFilter,
  WebGLRenderTarget,
  FogExp2,
  Mesh,
  SphereGeometry,
  MeshBasicMaterial,
  Plane,
  Matrix4,
  Vector3,
  Color,
  MathUtils,
} from 'three';
import { createSky, createSea, seaHeight, WAVE_DIR } from './sea.js';
import { createHull, halfBreadthAt, sheerY, halfBeam, X_STERN } from './hull.js';
import { createRig } from './rig.js';
import { createFittings } from './fittings.js';
import { createBlueprint } from './blueprint.js';
import { SYSTEMS } from './systems.js';
import { createOceanFFT } from './ocean-fft.js';
import { createPost } from './post.js';
import { createControls } from './controls.js';
import { createRain, createLightning } from './rain.js';
import { WEATHER, blendWeather, deriveLight } from './weather.js';

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const ease = (t) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};
const lerp = MathUtils.lerp;
const G = 9.81;
const BOAT_LAYER = 1;

/* ------------------------------------------------------------ seakeeping */

// Where she feels the water: pairs of points either side of her waterline,
// from the quarter to the bow, in the world (+Z starboard).
const FEEL = [-14, -7, 0, 7, 14].flatMap((x) => {
  const hb = 0.85 * (halfBreadthAt(x, 0) || 1);
  return [
    [x, hb],
    [x, -hb],
  ];
});
const FEEL_X = FEEL.reduce((s, [x]) => s + x, 0) / FEEL.length;
const FEEL_SXX = FEEL.reduce((s, [x]) => s + (x - FEEL_X) ** 2, 0);
const FEEL_SZZ = FEEL.reduce((s, [, z]) => s + z * z, 0);

/** The plane of the sea under her, by least squares: heave and slopes. */
function seaUnder(time, travel, swell) {
  let mean = 0;
  let sx = 0;
  let sz = 0;
  for (const [x, z] of FEEL) {
    const y = seaHeight(x, z, time, travel, swell);
    mean += y;
    sx += (x - FEEL_X) * y;
    sz += z * y;
  }
  mean /= FEEL.length;
  const ax = sx / FEEL_SXX;
  return { heave: mean - ax * FEEL_X, pitch: Math.atan(ax), roll: Math.atan(sz / FEEL_SZZ) };
}

// Each motion is a damped spring pulled toward the sea's plane, with her
// natural period (s) and damping ratio. A heavy 45 m hull lags the waves and
// carries on a little past them; roll is slow and well damped by the sails.
// (A 37 m hull averages out the short waves, so she rides the long swell.)
const DOF = {
  heave: { period: 4.2, damping: 0.5, gain: 1 },
  pitch: { period: 4.0, damping: 0.5, gain: 1 },
  roll: { period: 7.0, damping: 0.6, gain: 0.6 },
};

function springStep(m, key, target, dt) {
  const { period, damping } = DOF[key];
  const w = (2 * Math.PI) / period;
  const n = Math.ceil(dt / 0.01);
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    m.v[key] += (w * w * (target - m[key]) - 2 * damping * w * m.v[key]) * h;
    m[key] += m.v[key] * h;
  }
}

/* --------------------------------------------------------------- shots */

// A shot: the camera sits dist metres from target, at azimuth az (deg,
// 0 = ahead, 90 = abeam to starboard, -90 = abeam to port) and elevation el.
// World axes: +X ahead, +Y up, +Z to starboard.
const SAIL_TARGET = [-1, 13, 0];

/** Side elevation from starboard (bow to the right), framing a point (poi)
 *  with `width` metres across the view. */
function side(poi, width, aspect, narrow) {
  const dist = 900;
  const w = narrow ? width * 1.05 : width;
  const hgt = w / aspect;
  const target = [poi[0], poi[1], 0];
  const fov = 2 * Math.atan(hgt / 2 / dist) * MathUtils.RAD2DEG;
  return { target, az: 90, el: 0, dist, fov, heel: 0, bp: 1 };
}

function systemShot(id, aspect, narrow) {
  const sys = SYSTEMS.find((s) => s.id === id);
  if (sys) return { ...side(sys.focus, sys.width, aspect, narrow), focus: sys.id };
  return { ...side([-0.5, -2.2], narrow ? 62 : 70, aspect, narrow), focus: null };
}

function mixShots(a, b, t) {
  const dAz = ((((b.az - a.az + 180) % 360) + 360) % 360) - 180;
  return {
    target: a.target.map((v, i) => lerp(v, b.target[i], t)),
    az: a.az + dAz * t,
    el: lerp(a.el, b.el, t),
    // distance and lens change together geometrically, so the move reads as
    // one smooth dolly rather than a lurch
    dist: Math.exp(lerp(Math.log(a.dist), Math.log(b.dist), t)),
    fov: Math.exp(lerp(Math.log(a.fov), Math.log(b.fov), t)),
    heel: lerp(a.heel, b.heel, t),
    bp: lerp(a.bp, b.bp, t),
    focus: t < 0.5 ? a.focus ?? null : b.focus ?? null,
  };
}

/* -------------------------------------------------------- navigation lights */

/** Sidelights and sternlight, lit in poor visibility and at night. */
function navLights() {
  const group = new Group();
  const mats = [];
  const lamp = (color, x, y, z) => {
    const m = new MeshBasicMaterial({ color });
    mats.push([m, new Color(color)]);
    const s = new Mesh(new SphereGeometry(0.13, 12, 8), m);
    s.position.set(x, y, z);
    group.add(s);
  };
  const xs = 17.2;
  // model frame: +Z is port
  lamp(0xff2a1a, xs, sheerY(xs) + 0.5, halfBeam(xs) - 0.2);
  lamp(0x22ff66, xs, sheerY(xs) + 0.5, -(halfBeam(xs) - 0.2));
  lamp(0xfff4e0, X_STERN + 0.25, sheerY(X_STERN) + 0.55, 0);
  return {
    group,
    set(level) {
      group.visible = level > 0.01;
      for (const [m, c] of mats) m.color.copy(c).multiplyScalar(level);
    },
  };
}

/* ---------------------------------------------------------------- scene */

export function createYachtScene({ canvas, viewer, labelHost, reduceMotion, onHint, onState }) {
  const coarse = matchMedia('(pointer: coarse)').matches;
  const light = coarse || (navigator.hardwareConcurrency || 8) <= 4;

  const renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  const post = createPost(renderer, { msaa: light ? 0 : 4 });
  const fft = createOceanFFT(renderer, { size: light ? 128 : 256, fineSize: light ? 64 : 128 });
  fft?.setWind(20, WAVE_DIR);

  const scene = new Scene();
  const camera = new PerspectiveCamera(40, 1, 0.5, 20000);
  camera.rotation.order = 'YXZ';

  /* ----------------------------------------------------- atmosphere */

  const skyCube = new WebGLCubeRenderTarget(128, {
    type: HalfFloatType,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
  });
  const atmo = {
    uSunDir: { value: new Vector3(0, 1, 0) },
    uLight: { value: 1 },
    uNight: { value: 0 },
    uTurbidity: { value: 3 },
    uRayleigh: { value: 1 },
    uMieCoef: { value: 0.005 },
    uMieG: { value: 0.8 },
    uCloudCover: { value: 0 },
    uCloudDark: { value: 0 },
    uCloudTime: { value: 0 },
    uFlash: { value: 0 },
    uSunColor: { value: new Vector3() },
    uSkyAmb: { value: new Vector3() },
    uFogMix: { value: 0 },
    uFogTint: { value: new Vector3() },
    // the sea's
    uSkyCube: { value: skyCube.texture },
    uIrr: { value: new Vector3() },
    uFogColor: { value: new Vector3() },
    uFogDensity: { value: 0 },
  };

  const sky = createSky(atmo);
  const sea = createSea({
    segments: light ? 160 : 230,
    patchStep: light ? 1.1 : 0.8,
    atmo,
    fft,
  });
  scene.add(sky.mesh, sea.mesh);

  const sun = new DirectionalLight(0xffffff, 1);
  scene.add(sun, sun.target);
  scene.fog = new FogExp2(0x000000, 0);

  const pmrem = new PMREMGenerator(renderer);
  let envRT = null;
  const envScene = new Scene();
  envScene.add(sky.mesh.clone());
  const cubeCam = new CubeCamera(1, 2000, skyCube);
  function bakeSky() {
    sky.uniforms.uDisc.value = 0;
    const bp = sky.uniforms.uBp.value;
    sky.uniforms.uBp.value = 0;
    const prev = renderer.getRenderTarget();
    cubeCam.update(renderer, envScene);
    envRT = pmrem.fromCubemap(skyCube.texture, envRT);
    scene.environment = envRT.texture;
    renderer.setRenderTarget(prev);
    sky.uniforms.uBp.value = bp;
    sky.uniforms.uDisc.value = 1;
  }

  /* ---------------------------------------------------------- boat */

  // Built upright in its own frame; the root takes heel and motion.
  const boat = new Group();
  const hull = createHull();
  const rig = createRig();
  const fittings = createFittings();
  const lights = navLights();
  boat.add(hull.group, fittings.group, rig.group, lights.group);
  boat.updateMatrixWorld(true);
  const blueprint = createBlueprint({ hull, rig, fittings });
  boat.add(blueprint.group);
  // The model is built with +Z to port, which in three.js's right-handed world
  // is the starboard side; mirroring the root puts port where it belongs.
  // (three.js flips the face winding for mirrored objects, so shading holds.)
  boat.scale.z = -1;
  scene.add(boat);

  // Solid materials, so the blueprint can fade them out; and the boat on its
  // own layer for the reflection pass.
  const solids = [];
  for (const g of [hull.group, fittings.group, rig.group]) {
    g.traverse((o) => {
      o.layers.enable(BOAT_LAYER);
      if (!o.material || o.isLineSegments) return;
      for (const m of [].concat(o.material)) if (!solids.includes(m)) solids.push(m);
    });
  }
  lights.group.traverse((o) => o.layers.enable(BOAT_LAYER));

  /* ------------------------------------------------- the squall's extras */

  const rain = createRain({ count: light ? 2500 : 6000 });
  const lightning = createLightning();
  scene.add(rain.mesh, lightning.mesh);

  /* ---------------------------------------------------- reflection */

  const reflOn = post.enabled;
  const reflRT = reflOn ? new WebGLRenderTarget(1, 1, { type: HalfFloatType }) : null;
  const reflCam = new PerspectiveCamera();
  const waterPlane = [new Plane(new Vector3(0, 1, 0), 0)];
  const bias = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  sea.uniforms.uRefl.value = reflRT?.texture ?? null;

  function renderReflection() {
    reflCam.copy(camera);
    reflCam.position.y = -camera.position.y;
    const look = camera.getWorldDirection(new Vector3());
    look.y = -look.y;
    reflCam.up.set(0, 1, 0);
    reflCam.lookAt(reflCam.position.clone().add(look));
    reflCam.updateMatrixWorld();
    reflCam.layers.set(BOAT_LAYER);
    sea.uniforms.uReflMatrix.value.copy(bias).multiply(reflCam.projectionMatrix).multiply(reflCam.matrixWorldInverse);

    const clear = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    renderer.clippingPlanes = waterPlane;
    renderer.setRenderTarget(reflRT);
    renderer.clear();
    renderer.render(scene, reflCam);
    renderer.clippingPlanes = [];
    renderer.setClearColor(0x000000, clear);
  }

  /* ------------------------------------------------------- labels */

  const labelEls = new Map();
  const allLabels = [
    ...blueprint.figures.map((f, i) => ({ key: `fig${i}`, ...f, cls: 'yacht-label--figure', system: null })),
    ...blueprint.systems.flatMap((s) => s.labels.map((l, i) => ({ key: `${s.id}${i}`, ...l, system: s.id }))),
  ];
  for (const l of allLabels) {
    const el = document.createElement('span');
    el.className = `yacht-label ${l.cls || ''}`;
    el.textContent = l.text;
    labelHost.append(el);
    labelEls.set(l.key, el);
  }
  const v = new Vector3();

  /* ------------------------------------------------------ controls */

  let w = 1;
  let h = 1;
  const narrow = () => w < 640;
  const orbit = createControls(canvas, {
    az: -112,
    el: -3,
    dist: 96,
    onChange: () => request(),
    onHint,
  });

  /* --------------------------------------------------------- state */

  let raf = 0;
  let last = 0;
  let time = 0;
  let travel = 0;
  let visible = true;
  let paused = !!reduceMotion;
  let calm = 0; // seconds with nothing moving, while paused

  // weather
  let weatherName = 'golden';
  let wFrom = { ...WEATHER.golden };
  let wTo = WEATHER.golden;
  let wT = 1;
  let wx = blendWeather(wFrom, wTo, 1);
  let lit = deriveLight(wx);
  let bakeIn = 0;

  // mode and shots
  let mode = 'sail';
  let systemId = null;
  let shotFrom = null;
  let shotT = 1;
  let lastShot = null;

  const motion = { heave: 0, pitch: 0, roll: 0, v: { heave: 0, pitch: 0, roll: 0 } };
  let settled = false;
  let camLift = 0;
  let transparentOn = false;
  let flash = 0;

  function applyWeather() {
    for (const k of ['turbidity', 'rayleigh', 'mieCoef', 'mieG', 'cloudCover', 'cloudDark', 'night', 'light', 'fogMix']) {
      atmo[`u${k[0].toUpperCase()}${k.slice(1)}`].value = wx[k];
    }
    atmo.uSunDir.value.copy(lit.sunDir);
    atmo.uSunColor.value.set(...lit.sun);
    atmo.uSkyAmb.value.set(...lit.cloud);
    atmo.uFogTint.value.set(...lit.fogColor);
    atmo.uIrr.value.set(...lit.irr);
    atmo.uFogColor.value.set(...lit.fogColor);
    atmo.uFogDensity.value = wx.fog;
    sun.color.setRGB(...lit.sun);
    sun.position.copy(lit.sunDir).multiplyScalar(200);
    scene.fog.color.setRGB(...lit.fogColor);
    sea.uniforms.uSwell.value = wx.swell;
    sea.uniforms.uK0.value = G / (wx.speed * wx.speed);
    sea.uniforms.uCaps.value = clamp01((wx.wind - 8) / 26);
    sea.uniforms.uRain.value = wx.rain;
    rain.uniforms.uAmount.value = wx.rain;
    rain.uniforms.uLight.value.set(...lit.irr).multiplyScalar(1 / Math.PI);
  }
  applyWeather();
  bakeSky();
  bakeIn = 4;

  function resize() {
    w = Math.max(1, viewer.clientWidth);
    h = Math.max(1, viewer.clientHeight);
    post.setSize(w, h);
    camera.aspect = w / h;
    if (reflRT) reflRT.setSize(Math.round((w * post.scale) / 2), Math.round((h * post.scale) / 2));
    sky.uniforms.uPixel.value = sea.uniforms.uPixel.value = post.scale;
    lastShot = null;
    request();
  }

  function goalShot() {
    const aspect = w / h;
    if (mode === 'systems') return systemShot(systemId, aspect, narrow());
    // portrait windows: further off, so the whole rig fits
    const far = aspect < 1 ? 1 + 0.9 * (1 - aspect) : 1;
    return { target: SAIL_TARGET, az: orbit.state.az, el: orbit.state.el, dist: orbit.state.dist * far, fov: aspect < 1 ? 48 : 40, heel: 1, bp: 0, focus: null };
  }

  function startShotMove() {
    shotFrom = lastShot;
    shotT = shotFrom ? 0 : 1;
  }

  /* --------------------------------------------------------- frame */

  function frame(now) {
    raf = 0;
    const dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
    last = now;
    if (!visible) return;
    const running = !paused;
    if (running) {
      time += dt;
      travel += wx.speed * dt;
    }

    // Weather: blend toward the target.
    if (wT < 1) {
      wT = Math.min(1, wT + dt / 3.5);
      wx = blendWeather(wFrom, wTo, ease(wT));
      lit = deriveLight(wx);
    }
    flash = lightning.update(running ? dt : 0, wx.lightning, camera.position);
    atmo.uFlash.value = flash;
    atmo.uCloudTime.value = time;
    applyWeather();
    if (flash > 0) atmo.uIrr.value.addScalar(flash * 2);
    // The baked sky (reflections, ambient light): often while the weather
    // changes, now and then otherwise as the clouds drift.
    bakeIn -= running || wT < 1 ? dt : 0;
    if (bakeIn <= 0) {
      bakeSky();
      bakeIn = wT < 1 ? 0.12 : 4;
    }

    // Camera shot
    orbit.update(dt, running && !reduceMotion && mode === 'sail');
    const goal = goalShot();
    let shot = goal;
    if (shotT < 1) {
      shotT = Math.min(1, shotT + dt / 1.8);
      shot = mixShots(shotFrom, goal, ease(shotT));
    }
    lastShot = shot;
    const bp = shot.bp;

    // Boat on the swell: each motion springs toward the plane of the sea
    // under her waterline. In the blueprint she settles level.
    const under = seaUnder(time, travel, wx.swell);
    const live = 1 - bp;
    for (const key of ['heave', 'pitch', 'roll']) {
      const target = under[key] * DOF[key].gain * live;
      if (!settled || reduceMotion) {
        motion[key] = target;
        motion.v[key] = 0;
      } else if (dt && running) springStep(motion, key, target, dt);
    }
    settled = true;
    boat.position.y = motion.heave;
    // heel to starboard (+Z); roll lifts whichever side the swell is under
    const heel = wx.heel * MathUtils.DEG2RAD * shot.heel;
    boat.rotation.set(heel - motion.roll, 0, motion.pitch, 'XZY');
    boat.updateMatrixWorld();
    sea.uniforms.uBoatInv.value.copy(boat.matrixWorld).invert();

    // Camera from the shot; in the sailing view it rides the swell a little,
    // like a camera boat, and never dips below the water.
    const T = new Vector3(...shot.target);
    const az = shot.az * MathUtils.DEG2RAD;
    const el = shot.el * MathUtils.DEG2RAD;
    camera.fov = shot.fov;
    camera.updateProjectionMatrix();
    camera.position.set(
      T.x + shot.dist * Math.cos(el) * Math.cos(az),
      T.y + shot.dist * Math.sin(el),
      T.z + shot.dist * Math.cos(el) * Math.sin(az)
    );
    const water = seaHeight(camera.position.x, camera.position.z, time, travel, wx.swell) * live;
    camLift += (water * 0.7 - camLift) * Math.min(1, dt * 3);
    camera.position.y = Math.max(camera.position.y + camLift, water + 2.2);
    camera.lookAt(T.x, T.y + camLift * 0.5, T.z);
    camera.updateMatrixWorld();
    sky.mesh.position.copy(camera.position);
    const snap = 4;
    sea.uniforms.uCenter.value.set(Math.round(camera.position.x / snap) * snap, Math.round(camera.position.z / snap) * snap);
    sun.target.position.set(0, 0, 0);

    // Moods
    sky.uniforms.uBp.value = sea.uniforms.uBp.value = bp;
    sea.uniforms.uTime.value = time;
    sea.uniforms.uTravel.value = travel;
    sea.uniforms.uHeel.value = shot.heel;
    rain.uniforms.uTime.value = time;
    rain.uniforms.uFlash.value = flash;
    rain.mesh.visible = wx.rain > 0.01 && bp < 0.5;
    scene.fog.density = wx.fog * (1 - bp);
    scene.environmentIntensity = 1 - bp * 0.7;
    sun.intensity = 1 - bp;
    lights.set((wx.navLights * 6) / Math.max(wx.exposure, 0.3) * (1 - bp));

    // Solid boat fades out under the drawing.
    const solid = 1 - ease((bp - 0.15) / 0.6);
    const wantTransparent = solid < 0.999;
    for (const m of solids) {
      if (wantTransparent !== transparentOn) {
        m.transparent = wantTransparent;
        m.needsUpdate = true;
      }
      m.opacity = solid;
    }
    transparentOn = wantTransparent;
    hull.group.visible = fittings.group.visible = rig.group.visible = solid > 0.002;
    sea.mesh.visible = bp < 0.999;
    blueprint.group.visible = bp > 0.002;
    blueprint.update(ease((bp - 0.2) / 0.7), shot.focus, time, dt || 0.016);

    // Short waves, reflection, then the frame.
    if (fft && bp < 0.999) fft.update(time);
    const useRefl = reflOn && bp < 0.5;
    sea.uniforms.uReflOn.value = useRefl ? 1 : 0;
    if (useRefl) renderReflection();
    post.render(() => renderer.render(scene, camera), {
      exposure: lerp(wx.exposure, 1.15, bp),
      night: wx.night * (1 - bp),
      flash,
      bloom: 0.09 * (1 - bp),
      threshold: 1.4,
    });
    if (running && post.adapt(dt)) resize();

    // HTML labels on the drawing
    const show = ease((bp - 0.7) / 0.3);
    for (const l of allLabels) {
      const el = labelEls.get(l.key);
      const on = l.system ? shot.focus === l.system : !shot.focus;
      const o = on ? show : 0;
      el.style.opacity = String(o);
      if (o <= 0) continue;
      v.set(...l.at).applyMatrix4(boat.matrixWorld).project(camera);
      el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`;
      el.dataset.align = l.align || 'center';
    }

    // Keep going while anything moves.
    const moving = running || wT < 1 || shotT < 1 || orbit.dragging || flash > 0;
    calm = moving ? 0 : calm + dt;
    if (moving || calm < 0.6) request();
  }

  function request() {
    if (!raf && visible) raf = requestAnimationFrame(frame);
  }

  /* ------------------------------------------------------- lifecycle */

  new ResizeObserver(() => resize()).observe(viewer);
  new IntersectionObserver(
    ([entry]) => {
      visible = entry.isIntersecting && !document.hidden;
      last = 0;
      if (visible) request();
    },
    { rootMargin: '100px' }
  ).observe(viewer);
  document.addEventListener('visibilitychange', () => {
    visible = !document.hidden;
    last = 0;
    if (visible) request();
  });

  resize();
  const emit = () => onState?.({ weather: weatherName, mode, system: systemId, paused });

  // Dev only: a handle for checking the scene from the console, and settle()
  // to jump any weather or camera move to its end (a hidden tab draws so
  // rarely that a 3.5 s change can take minutes there).
  if (import.meta.env.DEV) {
    window.__yachtScene = {
      sea, renderer, scene, camera, post, fft, atmo,
      get weather() { return wx; },
      settle() {
        wT = 0.9999;
        shotT = Math.max(shotT, 0.9999);
        bakeIn = 0;
        request();
      },
    };
  }

  return {
    setWeather(name) {
      if (!WEATHER[name] || name === weatherName) return;
      weatherName = name;
      wFrom = { ...wx };
      wTo = WEATHER[name];
      wT = 0;
      bakeIn = 0;
      emit();
      request();
    },
    setMode(next) {
      if (next === mode) return;
      mode = next;
      orbit.setEnabled(mode === 'sail');
      startShotMove();
      emit();
      request();
    },
    setSystem(id) {
      systemId = id || null;
      if (mode !== 'systems') {
        mode = 'systems';
        orbit.setEnabled(false);
      }
      startShotMove();
      emit();
      request();
    },
    togglePause(force) {
      paused = typeof force === 'boolean' ? force : !paused;
      last = 0;
      emit();
      request();
      return paused;
    },
    key(e) {
      if (mode === 'sail' && orbit.key(e)) request();
    },
    get state() {
      return { weather: weatherName, mode, system: systemId, paused };
    },
  };
}
