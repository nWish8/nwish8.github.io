/**
 * Sea and sky.
 *
 * Key decisions:
 *
 *  1. The sea is a *polar* grid centred on the vessel with exponentially
 *     growing ring spacing. A uniform plane cannot be both fine enough for
 *     13 m chop at the hull and wide enough to reach islands kilometres away
 *     without a vertex count no phone will take. This gives ~1.5 m quads at the
 *     boat and reaches 9 km for fewer vertices than a 700 m uniform plane.
 *
 *  2. Reflections sample the real sky function along the reflection vector.
 *     See atmosphere.js.
 *
 *  3. The wake displaces geometry, not just colour. A painted-on foam V reads
 *     as a decal; the hull has to actually push a bow wave up, dig a hollow at
 *     the transom, and leave divergent arms standing in the surface.
 *
 *  4. The wave field slides aft past a stationary hull rather than the hull
 *     translating. The camera orbits the boat, so moving the boat would drag
 *     the whole framing with it; moving the water gives identical apparent
 *     motion and keeps the subject at the origin.
 */

import {
  Mesh,
  BufferGeometry,
  BufferAttribute,
  SphereGeometry,
  ShaderMaterial,
  BackSide,
  Color,
  Vector3,
  Vector4,
} from 'three';
import { SUN_DIRECTION, CLEAR, GLSL_NOISE, GLSL_SKY } from './atmosphere.js';
import { buildSpectrum, packSpectrum, GLSL_WAVES, WAVE_COUNT } from './waves.js';

export const MAX_SHOALS = 6;

/** Metres per second the hull is making good. ~13 knots. */
export const BOAT_SPEED = 6.6;

/**
 * Near-field disturbance from the hull, in vessel space (+x aft, y lateral).
 *
 * Shared verbatim by the vertex shader (which displaces the surface) and the
 * fragment shader (which foams it), so the white water always sits exactly on
 * the geometry that produced it.
 */
const GLSL_WAKE = /* glsl */ `
  float wakeHeight(vec2 p, float halfL, float halfB) {
    float az = abs(p.y);
    float s = p.x + halfL;          // metres aft of the stem
    float h = 0.0;

    if (s > 0.0) {
      // Divergent (Kelvin) arms, opening at ~19 degrees.
      float arm = halfB * 0.85 + s * 0.3443;
      float width = 1.7 + s * 0.045;
      float d = (az - arm) / width;
      h += exp(-d * d) * 1.15 * exp(-s / (halfL * 3.5));

      // Trough inboard of each arm -- the hollow the crest is thrown out of.
      float dt = (az - arm * 0.5) / (width * 1.5);
      h -= exp(-dt * dt) * 0.55 * exp(-s / (halfL * 3.0));

      // Transverse waves standing in the wake.
      h += sin(s * 0.29 - 1.2) * exp(-s / (halfL * 2.4)) * 0.35
           * (1.0 - smoothstep(arm * 0.2, arm * 1.1, az));
    }

    // Water piled against the stem.
    float ahead = max(-s, 0.0);
    h += exp(-pow(ahead / 5.0, 2.0)) * exp(-pow(az / (halfB * 1.7), 2.0)) * 1.2;

    // Squat under the transom.
    float aft = p.x - halfL * 0.9;
    h -= exp(-pow(aft / 10.0, 2.0)) * exp(-pow(az / (halfB * 1.7), 2.0)) * 1.1;

    return h;
  }

  float wakeFoam(vec2 p, float halfL, float halfB, float t) {
    float az = abs(p.y);
    float s = p.x + halfL;

    // Spray thrown off the bow.
    float spray = exp(-pow((s + 1.0) / 4.5, 2.0))
                * exp(-pow((az - halfB * 1.05) / (halfB * 1.1), 2.0)) * 1.1;

    float arms = 0.0;
    float trail = 0.0;
    if (s > 0.0) {
      float arm = halfB * 0.85 + s * 0.3443;
      float width = 1.5 + s * 0.035;
      float d = (az - arm) / width;
      // Broken along their length; a smooth exponential ribbon reads as a decal.
      float tear = 0.62 + 0.38 * vnoise(vec2(s * 0.16, az * 0.3 - t * 0.35));
      arms = exp(-d * d) * exp(-s / (halfL * 4.0)) * tear;

      // Turbulent centreline trail streaming from the transom.
      float aft = s - halfL * 1.9;
      if (aft > -halfL) {
        float w = halfB * 1.15 + max(aft, 0.0) * 0.035;
        float churn = 0.45 + 0.55 * vnoise(vec2(p.x * 0.11 - t * 0.9, p.y * 0.3));
        trail = (1.0 - smoothstep(w * 0.4, w, az))
              * exp(-max(aft, 0.0) / (halfL * 4.5)) * churn;
      }
    }

    return clamp(max(max(arms, trail), spray), 0.0, 1.0);
  }
`;

/**
 * Polar sea grid, centred on the vessel rather than the camera.
 *
 * Centring on the camera puts tessellation where the viewer is instead of where
 * the subject is, and slides the sampling grid through the wave field as the
 * camera moves, which shimmers. Radius is r(t) = R(e^(a·t) − 1)/(e^a − 1).
 */
export function radialSeaGeometry({ maxRadius = 9000, rings = 240, segments = 160, falloff = 5.5 } = {}) {
  const rows = rings + 1;
  const positions = new Float32Array(rows * segments * 3);
  const denom = Math.exp(falloff) - 1;

  for (let i = 0; i < rows; i++) {
    const t = i / rings;
    const radius = (maxRadius * (Math.exp(falloff * t) - 1)) / denom;
    for (let j = 0; j < segments; j++) {
      const a = (j / segments) * Math.PI * 2;
      const vi = (i * segments + j) * 3;
      positions[vi] = Math.cos(a) * radius;
      positions[vi + 1] = 0;
      positions[vi + 2] = Math.sin(a) * radius;
    }
  }

  // Wound counter-clockwise seen from above (+y). Angle increases from +x
  // toward +z, which reads clockwise on screen looking down, so the radial pair
  // is visited outer-then-inner to come out front-facing. Get this backwards
  // and every triangle is culled -- the sea vanishes and you find yourself
  // looking straight through it at the sky dome.
  const index = [];
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segments; j++) {
      const jn = (j + 1) % segments;
      const a = i * segments + j;
      const b = i * segments + jn;
      const c = (i + 1) * segments + j;
      const d = (i + 1) * segments + jn;
      index.push(a, d, c, a, b, d);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  return geometry;
}

export function createWater({ rings = 240, segments = 160, maxRadius = 9000, spectrum } = {}) {
  const geometry = radialSeaGeometry({ rings, segments, maxRadius });
  const waves = spectrum ?? buildSpectrum();
  const packed = packSpectrum(waves, Vector4);

  const material = new ShaderMaterial({
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uFlow: { value: 0 },
      uSun: { value: SUN_DIRECTION.clone() },
      uWeather: { value: 0 },
      uWaveScale: { value: 1 },
      uCloudAmount: { value: CLEAR.cloudAmount },
      uDeep: { value: CLEAR.seaDeep.clone() },
      uShallow: { value: CLEAR.seaShallow.clone() },
      uScatter: { value: CLEAR.seaScatter.clone() },
      uFoam: { value: CLEAR.foam.clone() },
      uFogColor: { value: CLEAR.horizon.clone() },
      uFogDensity: { value: CLEAR.fogDensity },
      uOpacity: { value: 1 },
      uWakeStrength: { value: 1 },
      uBoatHalfLength: { value: 22.4 },
      uBoatHalfBeam: { value: 4.55 },
      uShoals: { value: Array.from({ length: MAX_SHOALS }, () => new Vector4(0, 0, 0, 0)) },
      uWaveA: { value: packed.a },
      uWaveB: { value: packed.b },
    },

    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uFlow;
      uniform float uWaveScale;
      uniform float uWakeStrength;
      uniform float uBoatHalfLength;
      uniform float uBoatHalfBeam;

      varying vec3 vNormalW;
      varying vec3 vWorld;
      varying float vCrest;
      varying float vDetail;
      varying float vWake;

      ${GLSL_NOISE}
      ${GLSL_WAVES}
      ${GLSL_WAKE}

      void main() {
        vec3 flatWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        float camDist = length(flatWorld.xz - cameraPosition.xz);
        vDetail = 1.0 - smoothstep(60.0, 520.0, camDist);

        vec3 tangent, binormal;
        float height;
        vec3 offset = gerstner(position.xz, uTime, uWaveScale, camDist, uFlow, tangent, binormal, height);

        vec3 pos = position + offset;
        vCrest = height;

        // Hull disturbance. Confined to the near field: the arms have decayed
        // to nothing long before this mask closes, so it only skips wasted ALU.
        float nearField = 1.0 - smoothstep(uBoatHalfLength * 7.0, uBoatHalfLength * 15.0, length(position.xz));
        float wake = 0.0;
        if (nearField > 0.001) {
          wake = wakeHeight(position.xz, uBoatHalfLength, uBoatHalfBeam) * uWakeStrength * nearField;
          pos.y += wake;

          // Wake slope by finite difference. The Gerstner normal is analytic,
          // but the wake is a piecewise construction with no clean derivative,
          // and one-metre differences are well below its feature size.
          float wx = wakeHeight(position.xz + vec2(1.0, 0.0), uBoatHalfLength, uBoatHalfBeam) * uWakeStrength * nearField;
          float wz = wakeHeight(position.xz + vec2(0.0, 1.0), uBoatHalfLength, uBoatHalfBeam) * uWakeStrength * nearField;
          tangent.y += (wx - wake);
          binormal.y += (wz - wake);
        }
        vWake = wake;

        vNormalW = normalize(mat3(modelMatrix) * normalize(cross(binormal, tangent)));

        vec4 world = modelMatrix * vec4(pos, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,

    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSun;
      uniform float uWeather;
      uniform float uCloudAmount;
      uniform vec3 uDeep;
      uniform vec3 uShallow;
      uniform vec3 uScatter;
      uniform vec3 uFoam;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uOpacity;
      uniform float uWakeStrength;
      uniform float uBoatHalfLength;
      uniform float uBoatHalfBeam;
      uniform vec4 uShoals[${MAX_SHOALS}];

      varying vec3 vNormalW;
      varying vec3 vWorld;
      varying float vCrest;
      varying float vDetail;
      varying float vWake;

      ${GLSL_NOISE}
      ${GLSL_SKY}
      ${GLSL_WAKE}

      void main() {
        vec3 V = normalize(cameraPosition - vWorld);
        vec3 n = normalize(vNormalW);

        // Detail normal. The geometry cannot carry ripples at this scale but
        // the specular response can -- this is what produces sun glitter.
        //
        // RIPPLE_SLOPE matters more than it looks: the raw fBm gradient over a
        // 0.45 unit step runs to about +/-2, a 60-70 degree tilt per pixel. That
        // randomises every reflection vector and the sea averages out to flat
        // sky colour.
        const float RIPPLE_SLOPE = 0.11;
        vec2 q = vWorld.xz * 0.20 + vec2(uTime * 0.075, uTime * 0.045);
        float e = 0.45;
        float h0 = fbm(q, 3);
        float hx = fbm(q + vec2(e, 0.0), 3);
        float hz = fbm(q + vec2(0.0, e), 3);
        vec3 ripple = normalize(vec3(
          -(hx - h0) / e * RIPPLE_SLOPE, 1.0, -(hz - h0) / e * RIPPLE_SLOPE
        ));
        n = normalize(mix(n, normalize(n + ripple - vec3(0.0, 1.0, 0.0)), vDetail));

        // Shoaling: proximity to land drives both the turquoise and the surf.
        float shallowness = 0.0;
        float shore = 0.0;
        for (int i = 0; i < ${MAX_SHOALS}; i++) {
          vec4 s = uShoals[i];
          if (s.z <= 0.0) continue;
          float d = distance(vWorld.xz, s.xy);
          shallowness = max(shallowness, 1.0 - smoothstep(s.w, s.z, d));
          shore = max(shore, 1.0 - smoothstep(s.w * 1.02, s.w * 1.22, d));
        }

        vec3 body = mix(uDeep, uShallow, shallowness);

        vec3 R = reflect(-V, n);
        vec3 reflection = skyColor(R, uSun, uTime, uCloudAmount, 3, uWeather);

        float fresnel = mix(0.02, 1.0, pow(1.0 - max(dot(n, V), 0.0), 5.0));
        vec3 col = mix(body, reflection, fresnel * 0.92);

        float clarity = 1.0 - uWeather;

        // Upwelling: sunlight entering a wave face, scattering in the column,
        // and returning to the viewer. The everyday tropical blue-green.
        float upwell = max(dot(n, uSun), 0.0) * (1.0 - fresnel);
        col += uScatter * upwell * 0.75 * mix(1.0, 1.8, shallowness) * mix(0.35, 1.0, clarity);

        // Subsurface transmission through a backlit crest, where the column is
        // thin enough to light right through.
        float through = pow(max(dot(V, -uSun), 0.0), 3.5);
        float lift = smoothstep(-0.2, 1.8, vCrest) * (1.0 - fresnel);
        col += vec3(0.18, 0.72, 0.55) * through * lift * 1.8 * mix(0.6, 1.0, shallowness) * clarity;

        // Sun specular: a tight disc reflection plus a broader sheen that
        // carries the glitter track across the chop.
        vec3 H = normalize(V + uSun);
        float ndh = max(dot(n, H), 0.0);
        col += vec3(1.0, 0.88, 0.70) * pow(ndh, 700.0) * 5.5 * vDetail * clarity;
        col += vec3(1.0, 0.86, 0.66) * pow(ndh, 60.0) * 0.4 * vDetail * clarity;

        // Foam. Crest foam is gated on steepness as well as height -- height
        // alone whitens whole swell tops into blobs, where real foam only forms
        // on faces steep enough to break. Whitecapping rises with the weather.
        float facing = clamp(dot(n, vec3(0.0, 1.0, 0.0)), 0.0, 1.0);
        float steepFace = 1.0 - facing;
        float steep = smoothstep(mix(0.68, 0.42, uWeather), mix(0.92, 0.68, uWeather), steepFace);
        float crestFoam = smoothstep(mix(2.5, 1.4, uWeather), mix(3.3, 2.3, uWeather), vCrest)
                        * smoothstep(0.10, 0.30, steepFace) * 0.85;
        float surf = shore * (0.55 + 0.45 * sin(vWorld.x * 0.05 + vWorld.z * 0.04 + uTime * 0.8));
        float hull = wakeFoam(vWorld.xz, uBoatHalfLength, uBoatHalfBeam, uTime) * uWakeStrength;

        float foam = clamp(max(steep, crestFoam) * vDetail + surf + hull, 0.0, 1.0);
        col = mix(col, uFoam, foam * 0.8);

        // Exponential-squared haze, matching the scene fog the islands use.
        float dist = length(cameraPosition - vWorld);
        float fogAmount = 1.0 - exp(-pow(uFogDensity * dist, 2.0));
        col = mix(col, uFogColor, clamp(fogAmount, 0.0, 1.0));

        gl_FragColor = vec4(col, uOpacity);
      }
    `,
  });

  const mesh = new Mesh(geometry, material);
  mesh.name = 'water';
  mesh.frustumCulled = false;

  return {
    mesh,
    material,
    waves,
    setShoals(shoals) {
      const slots = material.uniforms.uShoals.value;
      for (let i = 0; i < MAX_SHOALS; i++) {
        const s = shoals[i];
        if (s) slots[i].set(s.position.x, s.position.z, s.shoalRadius, s.landRadius);
        else slots[i].set(0, 0, 0, 0);
      }
    },
    update(elapsed) {
      material.uniforms.uTime.value = elapsed;
      material.uniforms.uFlow.value = elapsed * BOAT_SPEED;
    },
  };
}

/**
 * Sky dome. depthTest is off and it renders first, so it only has to enclose
 * the camera rather than sit beyond the farthest island -- which keeps the far
 * plane, and depth precision on the hull, sane.
 */
export function createSky({ radius = 3000 } = {}) {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      uTime: { value: 0 },
      uSun: { value: SUN_DIRECTION.clone() },
      uCloudAmount: { value: CLEAR.cloudAmount },
      uWeather: { value: 0 },
      uOpacity: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSun;
      uniform float uCloudAmount;
      uniform float uWeather;
      uniform float uOpacity;
      varying vec3 vDir;
      ${GLSL_NOISE}
      ${GLSL_SKY}
      void main() {
        gl_FragColor = vec4(skyColor(normalize(vDir), uSun, uTime, uCloudAmount, 5, uWeather), uOpacity);
      }
    `,
  });

  const mesh = new Mesh(new SphereGeometry(radius, 48, 32), material);
  mesh.name = 'sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;

  return {
    mesh,
    material,
    update(elapsed) {
      material.uniforms.uTime.value = elapsed;
    },
  };
}

export { SUN_DIRECTION, Vector3 };
