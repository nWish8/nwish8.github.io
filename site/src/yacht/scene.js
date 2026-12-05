/**
 * The yacht scene: one fixed, full-screen canvas behind the page.
 *
 * Scroll drives a camera through a list of shots. The first is matched to
 * the hero: the camera's pitch is solved so the sea's horizon sits exactly on
 * the CSS horizon curve while the curve flattens and fades, and night turns to
 * an overcast day. Then the boat, sailing hard, from her elevated aft port
 * quarter; then the camera swings to a side elevation as the world fades into
 * a blueprint and walks along the hull, one system per step.
 *
 * Shots are keyed to the page: every element with data-shot="name" in the
 * section is a keyframe, reached when that element is centred on screen.
 */

import {
  WebGLRenderer,
  Scene,
  PerspectiveCamera,
  Group,
  HemisphereLight,
  DirectionalLight,
  PMREMGenerator,
  ACESFilmicToneMapping,
  Vector3,
  MathUtils,
} from 'three';
import { createSky, createSea, waveHeight } from './sea.js';
import { createHull } from './hull.js';
import { createRig } from './rig.js';
import { createFittings } from './fittings.js';
import { createBlueprint } from './blueprint.js';
import { SYSTEMS } from './systems.js';

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = MathUtils.lerp;

const HEEL = 17 * MathUtils.DEG2RAD; // sailing hard
const SPEED = 5.9; // m/s, about 11.5 knots

/* --------------------------------------------------------------- shots */

// Orbit shots: the camera sits dist metres from target, at azimuth az (deg,
// 0 = ahead, 90 = abeam to starboard, 180 = astern, -90 = abeam to port) and
// elevation el (deg). World axes: +X ahead, +Y up, +Z to starboard.
// The sailing shots are on her port quarter, looking down on a deck heeled away.
const SAILING = {
  start: { target: [0, 12, 0], az: -172, el: 2.5, dist: 430, fov: 38, heel: 1, bp: 0 },
  intro: { target: [-1, 20, 0], az: -146, el: 14, dist: 140, fov: 30, heel: 1, bp: 0 },
  summary: { target: [0, 19, 0], az: -128, el: 9, dist: 132, fov: 30, heel: 1, bp: 0 },
};

/** Side elevation from starboard (bow to the right), framing a point (poi)
 *  with `width` metres across the view. */
function side(poi, width, aspect, narrow) {
  const dist = 900;
  const w = narrow ? width * 0.92 : width;
  const hgt = w / aspect;
  const target = narrow
    ? [poi[0], poi[1] - 0.17 * hgt, 0] // drawing in the upper part, text below
    : [poi[0] - 0.19 * w, poi[1], 0]; // drawing right of centre, text on the left
  const fov = 2 * Math.atan(hgt / 2 / dist) * MathUtils.RAD2DEG;
  return { target, az: 90, el: 0, dist, fov, heel: 0, bp: 1 };
}

/** Portrait screens: pull back and aim lower, so the whole boat sits in the
 *  upper half, clear of the text panel. */
function portrait(shot, aspect) {
  if (aspect >= 1) return shot;
  const [x, y, z] = shot.target;
  return { ...shot, target: [x, y - 25 * (1 - aspect), z], dist: shot.dist * (1 + 1.5 * (1 - aspect)) };
}

function shotFor(name, aspect, narrow) {
  if (SAILING[name]) return name === 'start' ? SAILING.start : portrait(SAILING[name], aspect);
  if (name === 'blueprint') return { ...side([-0.5, -2.2], narrow ? 58 : 84, aspect, narrow), focus: null };
  const sys = SYSTEMS.find((s) => s.id === name);
  if (sys) return { ...side(sys.focus, sys.width, aspect, narrow), focus: sys.id };
  return SAILING.summary;
}

function mixShots(a, b, t) {
  // the short way round: from the port quarter to the starboard beam, by the stern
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

/* ---------------------------------------------------------------- scene */

export function createYachtScene({ canvas, labelHost, hero, horizon, section, reduceMotion, onReady }) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new Scene();
  const camera = new PerspectiveCamera(30, 1, 0.5, 20000);
  camera.rotation.order = 'YXZ';

  const narrowScreen = () => window.innerWidth < 820;
  const sky = createSky();
  const sea = createSea({ segments: narrowScreen() ? 150 : 230 });
  sea.mesh.material.transparent = true;
  sea.mesh.renderOrder = 1;
  scene.add(sky.mesh, sea.mesh);

  const hemi = new HemisphereLight(0xdfe7ef, 0x1d2a38, 1.4);
  const sun = new DirectionalLight(0xffffff, 1.5);
  sun.position.set(-40, 120, -70); // high, on the port side, behind cloud
  scene.add(hemi, sun);

  // The boat: built upright in its own frame; the root takes heel and motion.
  const boat = new Group();
  const hull = createHull();
  const rig = createRig();
  const fittings = createFittings();
  boat.add(hull.group, fittings.group, rig.group);
  boat.updateMatrixWorld(true);
  const blueprint = createBlueprint({ hull, rig, fittings });
  boat.add(blueprint.group);
  // The model is built with +Z to port, which in three.js's right-handed world
  // is the starboard side; mirroring the root puts port where it belongs.
  // (three.js flips the face winding for mirrored objects, so shading holds.)
  boat.scale.z = -1;
  scene.add(boat);

  // Solid materials, so the blueprint can fade them out.
  const solids = [];
  for (const g of [hull.group, fittings.group, rig.group]) {
    g.traverse((o) => {
      if (!o.material || o.isLineSegments) return;
      for (const m of [].concat(o.material)) if (!solids.includes(m)) solids.push(m);
    });
  }

  // Reflections: bake the day sky into an environment map once.
  const pmrem = new PMREMGenerator(renderer);
  sky.uniforms.uDay.value = 1;
  const envScene = new Scene();
  envScene.add(sky.mesh.clone());
  scene.environment = pmrem.fromScene(envScene, 0.02).texture;
  sky.uniforms.uDay.value = 0;

  /* ----------------------------------------------------------- labels */

  const labelEls = new Map();
  function label(key, text, cls) {
    let el = labelEls.get(key);
    if (!el) {
      el = document.createElement('span');
      el.className = `yacht-label ${cls || ''}`;
      el.textContent = text;
      labelHost.append(el);
      labelEls.set(key, el);
    }
    return el;
  }
  const allLabels = [
    ...blueprint.figures.map((f, i) => ({ key: `fig${i}`, ...f, cls: 'yacht-label--figure', system: null })),
    ...blueprint.systems.flatMap((s) => s.labels.map((l, i) => ({ key: `${s.id}${i}`, ...l, system: s.id }))),
  ];
  allLabels.forEach((l) => label(l.key, l.text, l.cls));
  const v = new Vector3();

  /* ------------------------------------------------------------ state */

  let w = 1;
  let h = 1;
  let raf = 0;
  let last = 0;
  let time = 0;
  let travel = 0;
  let ready = false;
  const motion = { heave: 0, pitch: 0, roll: 0 };
  let transparentOn = false;

  function resize() {
    w = document.documentElement.clientWidth;
    h = window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, narrowScreen() ? 2 : 1.5));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    sky.uniforms.uPixel.value = sea.uniforms.uPixel.value = renderer.getPixelRatio();
  }

  /** The shot for the current scroll position, plus how far into the hero we are. */
  function currentShot() {
    const sy = window.scrollY;
    const aspect = w / h;
    const narrow = w < 820;
    const keys = [{ y: 0, shot: SAILING.start }];
    const sectionTop = section.getBoundingClientRect().top + sy;
    keys.push({ y: sectionTop - h * 0.15, shot: shotFor('intro', aspect, narrow) });
    // A shot is reached when its panel is centred; on phones, when the panel
    // sits at the foot of the screen, below the boat or the drawing.
    for (const el of section.querySelectorAll('[data-shot]')) {
      const r = el.getBoundingClientRect();
      const y = narrow ? r.bottom + sy - h * 0.94 : r.top + sy + r.height / 2 - h / 2;
      keys.push({ y: Math.max(y, keys[keys.length - 1].y + 1), shot: shotFor(el.dataset.shot, aspect, narrow) });
    }
    let shot = keys[keys.length - 1].shot;
    for (let i = 0; i < keys.length - 1; i++) {
      if (sy < keys[i + 1].y) {
        const t = smooth(0, 1, (sy - keys[i].y) / (keys[i + 1].y - keys[i].y));
        shot = mixShots(keys[i].shot, keys[i + 1].shot, sy <= keys[i].y ? 0 : t);
        break;
      }
    }
    return { shot, t: sy / hero.offsetHeight };
  }

  /* ------------------------------------------------------------ frame */

  function frame(now) {
    const dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
    last = now;
    if (!reduceMotion) {
      time += dt;
      travel += SPEED * dt;
    }

    const { shot, t } = currentShot();

    // Hand-over from the hero: the CSS curve flattens and fades as the scene
    // appears behind it; night turns to day as the hero leaves.
    const appear = smooth(0.02, 0.3, t);
    const day = smooth(0.3, 1.05, t);
    horizon.style.opacity = String(1 - smooth(0.1, 0.34, t));
    horizon.style.transform = `translateX(-50%) scaleX(${1 + 3 * smooth(0, 0.34, t)})`;

    // Leave with the end of the section.
    const rect = section.getBoundingClientRect();
    const lift = Math.min(0, rect.bottom - h);
    canvas.parentElement.style.transform = lift ? `translateY(${lift}px)` : '';
    const visible = appear > 0 && rect.bottom > 0;
    canvas.parentElement.style.opacity = String(appear);
    canvas.parentElement.style.visibility = visible ? 'visible' : 'hidden';

    if (visible) {
      const bp = shot.bp;

      // Boat on the swell: heave and pitch from the waves under bow and stern,
      // roll from the waves either side; all eased like a heavy hull would.
      const k = 1 - Math.exp(-dt * 2.2);
      const bow = waveHeight(14, 0, time, travel);
      const stern = waveHeight(-14, 0, time, travel);
      const stbd = waveHeight(0, 3.5, time, travel);
      const port = waveHeight(0, -3.5, time, travel);
      const live = 1 - bp;
      motion.heave += (((bow + stern) / 2) * 0.8 * live - motion.heave) * k;
      motion.pitch += (Math.atan2(bow - stern, 28) * 0.7 * live - motion.pitch) * k;
      motion.roll += (Math.atan2(stbd - port, 7) * 0.5 * live - motion.roll) * k;
      boat.position.y = motion.heave;
      // heel to starboard (+Z); roll lifts whichever side the swell is under
      boat.rotation.set(HEEL * shot.heel - motion.roll, 0, motion.pitch, 'XZY');

      // Camera from the shot.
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
      const d = T.clone().sub(camera.position);
      const yaw = Math.atan2(-d.x, -d.z);
      let pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
      // While the CSS horizon is still on screen, put the sea's horizon on it.
      const hr = horizon.getBoundingClientRect();
      const match = 1 - smooth(0.22, 0.75, t);
      if (match > 0) {
        const want = Math.atan(((hr.top - h / 2) / (h / 2)) * Math.tan((shot.fov * MathUtils.DEG2RAD) / 2));
        pitch = lerp(pitch, want, match);
      }
      camera.rotation.set(pitch, yaw, 0);
      sky.mesh.position.copy(camera.position);
      const snap = 4;
      sea.uniforms.uCenter.value.set(Math.round(camera.position.x / snap) * snap, Math.round(camera.position.z / snap) * snap);

      // Moods
      for (const u of [sky.uniforms, sea.uniforms]) {
        u.uDay.value = day;
        u.uBp.value = bp;
      }
      sea.uniforms.uTime.value = time;
      sea.uniforms.uTravel.value = travel;
      sea.uniforms.uHeel.value = shot.heel;
      hemi.intensity = 1.4 * day;
      sun.intensity = 1.5 * day;
      scene.environmentIntensity = day;

      // Solid boat fades out under the drawing.
      const solid = 1 - smooth(0.15, 0.75, bp);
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
      blueprint.update(smooth(0.2, 0.9, bp), shot.focus, time, dt || 0.016);

      renderer.render(scene, camera);

      // HTML labels on the drawing
      const show = smooth(0.7, 1, bp);
      for (const l of allLabels) {
        const el = labelEls.get(l.key);
        // a system's labels while it is in focus; the hull's figures on the overview
        const on = l.system ? shot.focus === l.system : !shot.focus;
        const o = on ? show : 0;
        el.style.opacity = String(o);
        if (o <= 0) continue;
        v.set(...l.at).applyMatrix4(boat.matrixWorld).project(camera);
        el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`;
        el.dataset.align = l.align || 'center';
      }
    }

    raf = 0;
    if (visible && !reduceMotion) raf = requestAnimationFrame(frame);
  }

  function request() {
    if (!ready) return;
    if (!raf) raf = requestAnimationFrame(frame);
  }

  window.addEventListener('scroll', request, { passive: true });
  window.addEventListener('resize', () => {
    resize();
    request();
  });
  resize();

  // First frame straight away (no textures to wait for), then hand over.
  ready = true;
  frame(performance.now());
  onReady?.();

  return {
    /** Current state, for checking in the browser console during development. */
    debug() {
      return { ...currentShot(), time, travel };
    },
  };
}
