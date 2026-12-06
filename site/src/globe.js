/**
 * The Earth.
 *
 * One fixed, full-viewport WebGL canvas behind the page. The globe's place and
 * size on screen follow the scroll, in three stages:
 *
 *   horizon   at the top of the page it sits exactly on the CSS .horizon curve
 *             (same radius, same top edge) with the sun behind it, so it reads
 *             as the same dark limb and the swap is invisible
 *   whole     as the hero scrolls away it shrinks up into full view while the
 *             sun comes round and lights the day side
 *   docked    it shrinks again and moves right, into its slot beside the first
 *             job (#globeSlot), turns to the Atlantic and draws the yacht's
 *             circuit. From then on it is pinned to the slot, so it scrolls out
 *             of view with it and the yacht's window takes its place.
 *
 * The camera is orthographic in pixel units, so "radius r at (cx, cy)" is
 * literally the circle drawn on screen: that is what lets stage one match the
 * CSS curve to the pixel.
 *
 * Texture: NASA Blue Marble Next Generation (August 2004), public domain,
 * credit NASA Earth Observatory. Resized to 2048 x 1024.
 */

import {
  WebGLRenderer,
  Scene,
  OrthographicCamera,
  SphereGeometry,
  Mesh,
  Group,
  ShaderMaterial,
  TextureLoader,
  Vector3,
  BufferGeometry,
  Float32BufferAttribute,
  Line,
  LineBasicMaterial,
  Points,
  PointsMaterial,
  Sprite,
  SpriteMaterial,
  CanvasTexture,
  AdditiveBlending,
  BackSide,
} from 'three';
import { VOYAGE, toUnit } from './voyage.js';

const DEG = Math.PI / 180;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);

/** What faces the camera once docked: the middle of the circuit. */
const ATLANTIC = { lat: 28, lon: -32 };
/** Seconds for the boat to go once round, and to rest at Palma before going again. */
const ROUND = 14;
const REST = 1.5;

/* --------------------------------------------------------------- shaders */

const earthVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vN;
  void main() {
    vUv = uv;
    vN = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// The texture is sampled and written as-is (sRGB in, sRGB out), which keeps the
// photograph's colours as NASA published them.
const earthFragment = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uHasMap;
  uniform vec3 uSun;
  uniform vec3 uRim;
  uniform float uRadius;   // on-screen radius, px
  varying vec2 vUv;
  varying vec3 vN;
  void main() {
    vec3 n = normalize(vN);
    float d = dot(n, uSun);
    vec3 tex = mix(vec3(0.02, 0.05, 0.12), texture2D(uMap, vUv).rgb, uHasMap);
    float lit = smoothstep(-0.12, 0.35, d);
    vec3 day = tex * (0.32 + 0.95 * max(d, 0.0));
    vec3 night = tex * 0.025 + vec3(0.003, 0.006, 0.014);
    vec3 col = mix(night, day, lit);
    // The limb, measured in screen pixels so it looks the same at any size:
    // a crisp 1 px line and two soft inner glows, after the CSS horizon's
    // border and shadows.
    float nz = clamp(n.z, 0.0, 1.0);
    float px = uRadius * (1.0 - sqrt(1.0 - nz * nz));
    float rim = 0.55 * (1.0 - smoothstep(0.5, 1.8, px))
              + 0.22 * exp(-px / 10.0)
              + 0.08 * exp(-px / 70.0);
    col += uRim * rim * (0.7 + 0.6 * lit);
    gl_FragColor = vec4(col, 1.0);
  }
`;

// Back faces of a slightly larger shell, added on top: a halo brightest at the
// planet's edge, fading to nothing at the shell's edge.
const haloVertex = /* glsl */ `
  varying vec3 vN;
  void main() {
    vN = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const haloFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uEdge;     // |n.z| of the shell where it meets the planet's limb
  uniform float uStrength;
  varying vec3 vN;
  void main() {
    float k = clamp(-normalize(vN).z / uEdge, 0.0, 1.0);
    gl_FragColor = vec4(uColor * pow(k, 2.2) * uStrength, 1.0);
  }
`;

/* ------------------------------------------------------------- sprites */

function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.22, 'rgba(255,255,255,1)');
  grd.addColorStop(0.32, 'rgba(170,200,255,0.55)');
  grd.addColorStop(1, 'rgba(120,160,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

/** A small sailing yacht in profile: mainsail, jib and hull. */
function yachtTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  const poly = (pts) => {
    g.beginPath();
    g.moveTo(...pts[0]);
    for (const p of pts.slice(1)) g.lineTo(...p);
    g.closePath();
    g.fill();
  };
  poly([[31, 6], [31, 46], [12, 46]]); // main
  poly([[34, 12], [34, 46], [50, 46]]); // jib
  poly([[8, 50], [56, 50], [48, 58], [14, 58]]); // hull
  return new CanvasTexture(c);
}

/* ---------------------------------------------------------------- globe */

export function createGlobe({ canvas, hero, horizon: horizonEl, slot, reduceMotion, onReady }) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);

  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, 40000);
  camera.position.z = 20000;

  const globe = new Group();
  globe.rotation.order = 'XYZ';
  scene.add(globe);

  // Earth
  const earthUniforms = {
    uMap: { value: null },
    uHasMap: { value: 0 },
    uSun: { value: new Vector3(0, 0, -1) },
    uRim: { value: new Vector3(0.55, 0.72, 1.0) },
    uRadius: { value: 100 },
  };
  const earth = new Mesh(
    new SphereGeometry(1, 128, 96),
    new ShaderMaterial({ uniforms: earthUniforms, vertexShader: earthVertex, fragmentShader: earthFragment })
  );
  globe.add(earth);

  // Atmosphere (not turned with the globe: it is a halo, not a surface)
  const haloUniforms = {
    uColor: { value: new Vector3(0.42, 0.6, 1.0) },
    uEdge: { value: 0.5 },
    uStrength: { value: 0.75 },
  };
  const halo = new Mesh(
    new SphereGeometry(1, 96, 64),
    new ShaderMaterial({
      uniforms: haloUniforms,
      vertexShader: haloVertex,
      fragmentShader: haloFragment,
      side: BackSide,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
    })
  );
  scene.add(halo);

  // The circuit: the whole course dotted, and a solid trail growing behind the boat.
  const course = VOYAGE.points.map((p) => new Vector3(...p));
  const lifted = course.flatMap((p) => p.clone().multiplyScalar(1.004).toArray());
  const routeGeo = new BufferGeometry();
  routeGeo.setAttribute('position', new Float32BufferAttribute(lifted, 3));
  const trackMat = new PointsMaterial({ color: 0x9cc0ff, size: 2.5, sizeAttenuation: false, transparent: true, opacity: 0 });
  const trailMat = new LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0 });
  const track = new Points(routeGeo, trackMat);
  const trail = new Line(routeGeo.clone(), trailMat);
  globe.add(track, trail);

  // Distance along the course at each point, so the boat moves at an even speed.
  const along = VOYAGE.nm;
  const total = VOYAGE.total;

  const yacht = new Sprite(new SpriteMaterial({ map: yachtTexture(), transparent: true, opacity: 0 }));
  yacht.center.set(0.5, 0.15); // sit the hull on the track
  scene.add(yacht);

  // The ports
  const dotTex = dotTexture();
  const ports = VOYAGE.ports.map(({ lat, lon }) => {
    const dot = new Sprite(new SpriteMaterial({ map: dotTex, transparent: true, opacity: 0 }));
    scene.add(dot);
    return { dot, at: new Vector3(...toUnit(lat, lon)).multiplyScalar(1.01) };
  });

  /* ------------------------------------------------------------ state */

  const view = { lat: 12, lon: 10 }; // what faces the camera
  let routeOn = 0; // eased 0..1
  let voyage = 0; // seconds into the boat's loop
  let w = 0;
  let h = 0;
  let raf = 0;
  let last = 0;
  let ready = false;

  function resize() {
    // The canvas is 100% of the viewport less any scrollbar, so size to that.
    w = document.documentElement.clientWidth;
    h = document.documentElement.clientHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    trackMat.size = 2.5 * renderer.getPixelRatio(); // point size is in device pixels
    camera.left = -w / 2;
    camera.right = w / 2;
    camera.top = h / 2;
    camera.bottom = -h / 2;
    camera.updateProjectionMatrix();
  }

  /** Where the globe is on screen (cx, cy, r, px), how lit, how docked. */
  function layout() {
    const s = slot.getBoundingClientRect();
    const dock = { cx: s.left + s.width / 2, cy: s.top + s.height / 2, r: (Math.min(s.width, s.height) / 2) * 0.84 };
    if (reduceMotion) return { ...dock, sun: 1, glow: 1, docked: 1 };

    // Horizon: read straight off the CSS .horizon disc (still laid out when
    // hidden), so the two always coincide whatever its size rules say.
    const hr = horizonEl.getBoundingClientRect();
    const horizon = { cx: hr.left + hr.width / 2, cy: hr.top + hr.width / 2, r: hr.width / 2 };
    const whole = { cx: w / 2, cy: h * 0.5, r: Math.min(w, h) * 0.34 };
    const t = window.scrollY / hero.offsetHeight;
    const k1 = ease(clamp01(t / 0.55));
    const k2 = ease(clamp01((t - 0.5) / 0.45));
    const at = (key) => lerp(lerp(horizon[key], whole[key], k1), dock[key], k2);
    return {
      cx: at('cx'),
      cy: at('cy'),
      r: at('r'),
      sun: ease(clamp01((t - 0.05) / 0.6)),
      glow: k1, // 0: as faint as the CSS curve it replaces; 1: full atmosphere
      docked: k2,
    };
  }

  function place(sprite, local, size) {
    sprite.position.copy(local).applyMatrix4(globe.matrixWorld);
    sprite.scale.set(size, size, 1);
  }

  /* ------------------------------------------------------------ frame */

  function frame(now) {
    raf = 0;
    const dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
    last = now;

    const L = layout();
    const onScreen = L.cy - L.r * 1.3 < h && L.cy + L.r * 1.3 > 0 && L.cx + L.r * 1.3 > 0 && L.cx - L.r * 1.3 < w;
    canvas.style.visibility = onScreen ? 'visible' : 'hidden';
    if (!onScreen) {
      last = 0;
      return; // the next scroll brings it back
    }

    // Turn: drift while rising; once docked, come round to the Atlantic.
    const docked = L.docked > 0.6;
    if (docked) {
      const k = reduceMotion ? 1 : 1 - Math.exp(-dt * 2.2);
      const dLon = ((ATLANTIC.lon - view.lon + 540) % 360) - 180; // the short way round
      view.lon += dLon * k;
      view.lat += (ATLANTIC.lat - view.lat) * k;
    } else {
      view.lon += dt * 6; // degrees per second
      view.lat += (12 - view.lat) * (1 - Math.exp(-dt * 1.5));
    }
    // Face (lat, lon) toward the camera: yaw that longitude round to +Z, then tilt.
    const v = new Vector3(...toUnit(view.lat, view.lon));
    globe.rotation.set(view.lat * DEG, -Math.atan2(v.x, v.z), 0);
    globe.position.set(L.cx - w / 2, h / 2 - L.cy, 0);
    globe.scale.setScalar(L.r);
    globe.updateMatrixWorld();
    earthUniforms.uRadius.value = L.r;

    // Halo thickness in pixels, so it reads the same at every size.
    const thick = Math.min(Math.max(L.r * 0.16, 30), 140);
    halo.position.copy(globe.position);
    halo.scale.setScalar(L.r + thick);
    const inner = L.r / (L.r + thick);
    haloUniforms.uEdge.value = Math.sqrt(1 - inner * inner);
    haloUniforms.uStrength.value = lerp(0.42, 0.75, L.glow);

    // Sun: from behind and a little below (a dark limb with no lit edge) round
    // to the front left (the day side lit).
    const s = L.sun;
    earthUniforms.uSun.value.set(lerp(0, -0.55, s), lerp(-0.25, 0.45, s), lerp(-1, 0.72, s)).normalize();

    // The circuit and the boat going round it
    routeOn = reduceMotion ? +docked : routeOn + (+docked - routeOn) * (1 - Math.exp(-dt * 3));
    trackMat.opacity = 0.7 * routeOn;
    let progress = 1;
    if (!reduceMotion) {
      voyage = docked ? voyage + dt : 0;
      progress = ease(clamp01((voyage % (ROUND + REST)) / ROUND));
    }
    const dist = progress * total;
    let i = 1;
    while (i < along.length - 1 && along[i] < dist) i++;
    const segT = (dist - along[i - 1]) / (along[i] - along[i - 1] || 1);
    const boatAt = course[i - 1].clone().lerp(course[i], segT).normalize().multiplyScalar(1.02);
    trail.geometry.setDrawRange(0, i + 1);
    trailMat.opacity = 0.9 * routeOn;
    yacht.material.opacity = routeOn;
    place(yacht, boatAt, Math.max(14, L.r * 0.1));
    for (const p of ports) {
      place(p.dot, p.at, 8);
      p.dot.material.opacity = 0.85 * routeOn;
    }

    renderer.render(scene, camera);

    // Keep turning while on screen (with reduced motion, draw on demand).
    if (!reduceMotion) request();
  }

  function request() {
    if (!raf) raf = requestAnimationFrame(frame);
  }

  /* ----------------------------------------------------------- wiring */

  new TextureLoader().load(
    new URL('textures/earth-blue-marble-2048.jpg', document.baseURI).href,
    (tex) => {
      tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      earthUniforms.uMap.value = tex;
      earthUniforms.uHasMap.value = 1;
      // Draw a frame before announcing, so the swap from the CSS horizon never
      // shows an empty canvas.
      last = 0;
      frame(performance.now());
      ready = true;
      onReady?.();
      request();
    },
    undefined,
    (err) => console.error('Globe texture failed to load', err)
  );

  window.addEventListener('scroll', request, { passive: true });
  window.addEventListener('resize', () => {
    resize();
    request();
  });
  resize();

  return {
    get ready() {
      return ready;
    },
  };
}
