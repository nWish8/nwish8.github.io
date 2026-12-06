/**
 * The squall: rain and lightning.
 *
 * Rain is a box of streaks that travels with the camera; each streak's
 * position is worked out in the vertex shader from its own random seed and
 * the time, so nothing is updated on the CPU. It falls only near the camera,
 * which is where you could see it.
 *
 * Lightning strikes at random every several seconds, flickers two or three
 * times, lights the cloud from inside and draws a bolt far off over the sea.
 */

import {
  BufferGeometry,
  Float32BufferAttribute,
  LineSegments,
  ShaderMaterial,
  Vector3,
  AdditiveBlending,
} from 'three';

const BOX = new Vector3(70, 36, 70);

export function createRain({ count = 5000 } = {}) {
  const seed = new Float32Array(count * 2 * 3);
  const end = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const s = [Math.random(), Math.random(), Math.random()];
    for (let j = 0; j < 2; j++) {
      seed.set(s, (i * 2 + j) * 3);
      end[i * 2 + j] = j;
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(seed, 3)); // seeds, really
  geometry.setAttribute('aEnd', new Float32BufferAttribute(end, 1));

  const uniforms = {
    uTime: { value: 0 },
    uAmount: { value: 0 },
    uWind: { value: new Vector3(-2, -9, 7) }, // m/s: falling, blown to starboard and aft
    uLight: { value: new Vector3(1, 1, 1) },
    uFlash: { value: 0 },
    uBox: { value: BOX },
  };
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uAmount;
      uniform vec3 uWind;
      uniform vec3 uBox;
      attribute float aEnd;
      varying float vA;
      void main() {
        vec3 s = position;
        // fall through the box, wrapping round; the box follows the camera
        vec3 p = s * uBox + uWind * uTime * (0.85 + 0.3 * s.y);
        p = mod(p - cameraPosition, uBox) - 0.5 * uBox + cameraPosition;
        p -= uWind * 0.03 * aEnd; // a streak, as a camera's shutter sees it
        vA = step(s.z, uAmount) * (1.0 - smoothstep(10.0, 34.0, distance(p, cameraPosition)));
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight;
      uniform float uFlash;
      varying float vA;
      void main() {
        if (vA <= 0.0) discard;
        gl_FragColor = vec4((uLight * 0.35 + vec3(0.6, 0.65, 0.8) * uFlash) * vA * 0.5, 1.0);
      }
    `,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const mesh = new LineSegments(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return { mesh, uniforms };
}

/** A jagged bolt from the cloud base down to the sea, by midpoint displacement. */
function boltPoints(from, to, rough) {
  let pts = [from, to];
  for (let level = 0; level < 7; level++) {
    const next = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const len = a.distanceTo(b);
      const mid = a.clone().lerp(b, 0.5);
      mid.x += (Math.random() - 0.5) * len * rough;
      mid.z += (Math.random() - 0.5) * len * rough;
      next.push(mid, b);
    }
    pts = next;
  }
  const out = [];
  for (let i = 1; i < pts.length; i++) out.push(pts[i - 1].x, pts[i - 1].y, pts[i - 1].z, pts[i].x, pts[i].y, pts[i].z);
  return out;
}

export function createLightning() {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(6 * 128), 3));
  const uniforms = { uBright: { value: 0 } };
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uBright;
      void main() { gl_FragColor = vec4(vec3(0.8, 0.85, 1.0) * uBright, 1.0); }
    `,
    depthWrite: false,
    fog: false,
  });
  const mesh = new LineSegments(geometry, material);
  mesh.frustumCulled = false;
  mesh.visible = false;

  let next = 3;
  let t = -1;
  let flicks = [];
  let flash = 0;

  return {
    mesh,
    /** Advance; returns the flash level (0..1). active: the weather allows it. */
    update(dt, active, cameraPos) {
      flash = 0;
      if (active > 0.5) next -= dt;
      if (next <= 0) {
        next = 5 + Math.random() * 9;
        t = 0;
        flicks = [0, 0.09 + Math.random() * 0.08, 0.3 + Math.random() * 0.2].slice(0, 2 + (Math.random() < 0.6));
        const az = Math.random() * Math.PI * 2;
        const r = 1400 + Math.random() * 1600;
        const base = new Vector3(cameraPos.x + Math.cos(az) * r, 0, cameraPos.z + Math.sin(az) * r);
        const pts = boltPoints(base.clone().setY(700), base, 0.35);
        geometry.attributes.position.array.fill(0);
        geometry.attributes.position.array.set(pts.slice(0, 6 * 128));
        geometry.attributes.position.needsUpdate = true;
      }
      if (t >= 0) {
        t += dt;
        for (const f of flicks) flash = Math.max(flash, Math.exp(-Math.max(0, t - f) * 18) * (t >= f ? 1 : 0));
        if (t > 1) t = -1;
      }
      mesh.visible = flash > 0.02;
      uniforms.uBright.value = flash * 400;
      return flash * active;
    },
  };
}
