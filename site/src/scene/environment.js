/**
 * Tropical sea and sky.
 *
 * Three decisions carry most of the look:
 *
 *  1. The sea is a *polar* grid centred on the vessel, with ring spacing growing
 *     exponentially outward. A uniform plane cannot do both jobs -- fine enough
 *     for 13 m chop at the hull, and wide enough to reach islands kilometres
 *     away -- without a vertex count no phone will take. This gives ~1.5 m
 *     quads at the boat and reaches 9 km, for fewer vertices than the old
 *     700 m uniform plane used.
 *
 *  2. Reflections sample the real sky function along the reflection vector
 *     rather than a hand-picked blue. See atmosphere.js.
 *
 *  3. Subsurface transmission. When you look toward the sun through the back of
 *     a wave, light scatters through the crest and it glows turquoise. It is
 *     the single most recognisable property of tropical water and it is cheap:
 *     a dot product, a power, and a height term. Without it the sea reads as
 *     cold northern water no matter how blue it is.
 */

import {
  Mesh,
  BufferGeometry,
  BufferAttribute,
  SphereGeometry,
  ShaderMaterial,
  BackSide,
  Color,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import { SUN_DIRECTION, ATMOSPHERE, GLSL_NOISE, GLSL_SKY } from './atmosphere.js';

const WAVE_COUNT = 4;
export const MAX_SHOALS = 6;

/**
 * Polar sea grid, centred on the vessel rather than the camera.
 *
 * Centring on the camera puts the tessellation where the viewer is instead of
 * where the subject is -- at a 120 m standoff that leaves the hull sitting on
 * 4 m quads. It also slides the sampling grid through the wave field as the
 * camera moves, which shimmers. Fixed at the origin, neither happens.
 *
 * Radius is r(t) = R * (e^(a·t) − 1) / (e^a − 1): near-linear close in,
 * exponential far out.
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

  // Indices wrap in the angular direction, so there is no seam vertex whose
  // cos(2*PI) might not be bit-identical to cos(0).
  //
  // Wound counter-clockwise as seen from above (+y). Angle increases from +x
  // toward +z, which reads clockwise on screen when looking down, so the radial
  // pair has to be visited outer-then-inner to come out front-facing. Get this
  // backwards and every triangle is culled -- the sea vanishes and you are left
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

export function createWater({ rings = 240, segments = 160, maxRadius = 9000 } = {}) {
  const geometry = radialSeaGeometry({ rings, segments, maxRadius });

  const material = new ShaderMaterial({
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uSun: { value: SUN_DIRECTION.clone() },
      uCloudAmount: { value: ATMOSPHERE.cloudAmount },
      uDeep: { value: ATMOSPHERE.seaDeep.clone() },
      uShallow: { value: ATMOSPHERE.seaShallow.clone() },
      uScatter: { value: ATMOSPHERE.seaScatter.clone() },
      uFoam: { value: new Color(0xf2fbfd) },
      uFogColor: { value: ATMOSPHERE.skyHorizon.clone() },
      uFogDensity: { value: ATMOSPHERE.fogDensity },
      uOpacity: { value: 1 },
      uWakeStrength: { value: 0 },
      uBoatHalfLength: { value: 22 },
      uBoatHalfBeam: { value: 4.6 },
      // xz = centre, z = shoal radius, w = land radius
      uShoals: { value: Array.from({ length: MAX_SHOALS }, () => new Vector4(0, 0, 0, 0)) },
      uWaveParams: {
        value: [new Vector2(1.7, 78), new Vector2(1.05, 44), new Vector2(0.52, 24), new Vector2(0.26, 13)],
      },
      uWaveDirs: {
        value: [new Vector2(1.0, 0.16), new Vector2(0.84, -0.42), new Vector2(0.6, 0.74), new Vector2(-0.32, 0.92)],
      },
      uSteepness: { value: [0.86, 0.72, 0.56, 0.4] },
      uSpeeds: { value: [0.5, 0.72, 1.1, 1.6] },
    },

    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uWaveParams[${WAVE_COUNT}];
      uniform vec2 uWaveDirs[${WAVE_COUNT}];
      uniform float uSteepness[${WAVE_COUNT}];
      uniform float uSpeeds[${WAVE_COUNT}];

      varying vec3 vNormalW;
      varying vec3 vWorld;
      varying float vCrest;
      varying float vDetail;

      void main() {
        vec3 pos = position;
        vec3 tangent = vec3(1.0, 0.0, 0.0);
        vec3 binormal = vec3(0.0, 0.0, 1.0);
        float height = 0.0;

        vec3 flatWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        float camDist = length(flatWorld.xz - cameraPosition.xz);
        vDetail = 1.0 - smoothstep(60.0, 500.0, camDist);

        for (int i = 0; i < ${WAVE_COUNT}; i++) {
          vec2 d = normalize(uWaveDirs[i]);
          float wavelength = uWaveParams[i].y;
          // Each wave dies once the local grid can no longer resolve it. The
          // grid coarsens with radius, so the cutoff has to scale with it.
          float fade = 1.0 - smoothstep(wavelength * 6.0, wavelength * 42.0, camDist);
          float amplitude = uWaveParams[i].x * fade;
          float w = 6.2831853 / wavelength;
          float q = uSteepness[i] / (w * max(amplitude, 0.001) * float(${WAVE_COUNT}));
          float phase = w * dot(d, position.xz) + uTime * uSpeeds[i] * w * 2.2;
          float s = sin(phase);
          float c = cos(phase);

          pos.x += q * amplitude * d.x * c;
          pos.z += q * amplitude * d.y * c;
          pos.y += amplitude * s;
          height += amplitude * s;

          float wa = w * amplitude;
          tangent.x -= q * d.x * d.x * wa * s;
          tangent.y += d.x * wa * c;
          tangent.z -= q * d.x * d.y * wa * s;
          binormal.x -= q * d.x * d.y * wa * s;
          binormal.y += d.y * wa * c;
          binormal.z -= q * d.y * d.y * wa * s;
        }

        vCrest = height;
        vNormalW = normalize(mat3(modelMatrix) * normalize(cross(binormal, tangent)));

        vec4 world = modelMatrix * vec4(pos, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,

    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSun;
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

      ${GLSL_NOISE}
      ${GLSL_SKY}

      // Kelvin wake: a 19.47 deg V astern plus a bow cushion. Stylised, not a
      // solved free surface.
      float wake(vec2 p) {
        float astern = p.x - uBoatHalfLength * 0.15;
        if (astern < 0.0) {
          float bow = 1.0 - smoothstep(0.0, uBoatHalfBeam * 3.2, abs(abs(p.y) - uBoatHalfBeam * 0.9));
          float along = 1.0 - smoothstep(uBoatHalfLength * 0.15, -uBoatHalfLength * 1.15, astern);
          return bow * along * 0.85;
        }
        float spread = tan(0.3398) * astern;
        float arm = 1.0 - smoothstep(0.0, 2.5 + astern * 0.05, abs(abs(p.y) - spread - uBoatHalfBeam * 0.5));
        float centre = 1.0 - smoothstep(0.0, uBoatHalfBeam * 1.4, abs(p.y));
        float fade = 1.0 - smoothstep(0.0, uBoatHalfLength * 4.0, astern);
        return clamp(max(arm, centre * 0.55) * fade, 0.0, 1.0);
      }

      void main() {
        vec3 V = normalize(cameraPosition - vWorld);
        vec3 n = normalize(vNormalW);

        // Detail normal. The geometry cannot carry ripples at this scale, but
        // the specular response can -- this is what produces sun glitter.
        //
        // RIPPLE_SLOPE matters more than it looks. The raw fBm gradient over a
        // 0.45 unit step runs to about +/-2, which is a 60-70 degree tilt per
        // pixel; that randomises every reflection vector and the sea averages
        // out to flat sky colour. Real capillary ripple is a few degrees.
        const float RIPPLE_SLOPE = 0.11;
        vec2 q = vWorld.xz * 0.20 + vec2(uTime * 0.075, uTime * 0.045);
        float e = 0.45;
        float h0 = fbm(q, 3);
        float hx = fbm(q + vec2(e, 0.0), 3);
        float hz = fbm(q + vec2(0.0, e), 3);
        vec3 ripple = normalize(vec3(
          -(hx - h0) / e * RIPPLE_SLOPE,
          1.0,
          -(hz - h0) / e * RIPPLE_SLOPE
        ));
        n = normalize(mix(n, normalize(n + ripple - vec3(0.0, 1.0, 0.0)), vDetail));

        // Shoaling: how close this point is to land. Drives both the turquoise
        // shallows and the surf line.
        float shallowness = 0.0;
        float shore = 0.0;
        for (int i = 0; i < ${MAX_SHOALS}; i++) {
          vec4 s = uShoals[i];
          if (s.z <= 0.0) continue;
          float d = distance(vWorld.xz, s.xy);
          shallowness = max(shallowness, 1.0 - smoothstep(s.w, s.z, d));
          shore = max(shore, 1.0 - smoothstep(s.w * 1.02, s.w * 1.22, d));
        }

        // Body colour: open ocean blue grading to reef turquoise.
        vec3 body = mix(uDeep, uShallow, shallowness);

        // Sky reflection along the true reflection vector.
        vec3 R = reflect(-V, n);
        vec3 reflection = skyColor(R, uSun, uTime, uCloudAmount, 3);

        float fresnel = mix(0.02, 1.0, pow(1.0 - max(dot(n, V), 0.0), 5.0));
        vec3 col = mix(body, reflection, fresnel * 0.92);

        // Upwelling. Sunlight entering a wave face scatters in the water column
        // and comes back out toward the viewer. This is the everyday tropical
        // green-blue -- distinct from the backlit-crest glow below, and it
        // applies over the whole surface rather than only when facing the sun.
        float upwell = max(dot(n, uSun), 0.0) * (1.0 - fresnel);
        col += uScatter * upwell * 0.75 * mix(1.0, 1.8, shallowness);

        // Subsurface transmission: looking toward the sun through the back of a
        // crest, where the water column is thin enough to light right through.
        float through = pow(max(dot(V, -uSun), 0.0), 3.5);
        float lift = smoothstep(-0.2, 1.8, vCrest) * (1.0 - fresnel);
        col += vec3(0.14, 0.78, 0.62) * through * lift * 1.7 * mix(0.6, 1.0, shallowness);

        // Sun specular. Two lobes: a tight disc reflection and a broader sheen
        // that carries the glitter track across the chop.
        vec3 H = normalize(V + uSun);
        float ndh = max(dot(n, H), 0.0);
        col += vec3(1.0, 0.95, 0.86) * pow(ndh, 700.0) * 5.0 * vDetail;
        col += vec3(1.0, 0.93, 0.82) * pow(ndh, 60.0) * 0.35 * vDetail;

        // Foam: breaking crests, the hull's wake, and surf on the shoals.
        // Crest foam is gated on steepness as well as height -- height alone
        // whitens whole swell tops into blobs, whereas real foam only forms
        // where a face is steep enough to break.
        float facing = clamp(dot(n, vec3(0.0, 1.0, 0.0)), 0.0, 1.0);
        float steep = smoothstep(0.68, 0.92, 1.0 - facing);
        float crestFoam = smoothstep(2.5, 3.3, vCrest) * smoothstep(0.10, 0.30, 1.0 - facing) * 0.8;
        float surf = shore * (0.55 + 0.45 * sin(vWorld.x * 0.05 + vWorld.z * 0.04 + uTime * 0.8));
        float foam = clamp(max(steep, crestFoam) * vDetail + wake(vWorld.xz) * uWakeStrength + surf, 0.0, 1.0);
        col = mix(col, uFoam, foam * 0.7);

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
    /** @param {{position: Vector3, landRadius: number, shoalRadius: number}[]} shoals */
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
    },
  };
}

/**
 * Sky dome.
 *
 * depthTest is off and it renders first, so the dome only has to enclose the
 * camera -- it does not have to sit beyond the farthest island. That keeps the
 * far plane, and therefore depth precision on the hull, sane.
 */
export function createSky({ radius = 3000 } = {}) {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      uTime: { value: 0 },
      uSun: { value: SUN_DIRECTION.clone() },
      uCloudAmount: { value: ATMOSPHERE.cloudAmount },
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
      uniform float uOpacity;
      varying vec3 vDir;
      ${GLSL_NOISE}
      ${GLSL_SKY}
      void main() {
        gl_FragColor = vec4(skyColor(normalize(vDir), uSun, uTime, uCloudAmount, 5), uOpacity);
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

export { SUN_DIRECTION };
