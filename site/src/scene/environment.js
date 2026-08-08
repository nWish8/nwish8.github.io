/**
 * Sea surface and sky dome.
 *
 * The water uses Gerstner (trochoidal) waves rather than a plain sum of sines:
 * vertices are displaced horizontally as well as vertically, which sharpens the
 * crests and flattens the troughs the way real swell behaves. Normals are taken
 * analytically from the wave partial derivatives -- finite differences on a
 * horizontally-displacing surface give normals that swim as the camera moves.
 */

import {
  Mesh,
  PlaneGeometry,
  SphereGeometry,
  ShaderMaterial,
  BackSide,
  Color,
  Vector2,
  DoubleSide,
} from 'three';

export const SEA_COLOR = 0x0a2a3d;
export const SKY_TOP = 0x0b1c2c;
export const SKY_HORIZON = 0x2f5b74;

const WAVE_COUNT = 4;

/**
 * @param {object} opts
 * @param {number} opts.size    - extent of the sea plane, metres
 * @param {number} opts.detail  - grid subdivisions per side
 */
export function createWater({ size = 900, detail = 200 } = {}) {
  const geometry = new PlaneGeometry(size, size, detail, detail);
  geometry.rotateX(-Math.PI / 2);

  const material = new ShaderMaterial({
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uDeep: { value: new Color(0x04141f) },
      uShallow: { value: new Color(SEA_COLOR) },
      uCrest: { value: new Color(0x5f93a8) },
      uSky: { value: new Color(SKY_HORIZON) },
      uFoam: { value: new Color(0xdfeef4) },
      uWakeStrength: { value: 0 },
      uBoatHalfLength: { value: 22 },
      uBoatHalfBeam: { value: 4.6 },
      uFogColor: { value: new Color(SKY_HORIZON) },
      uFogNear: { value: 120 },
      uFogFar: { value: 420 },
      uOpacity: { value: 1 },
      // amplitude, wavelength. The shortest wavelength must stay well above
      // twice the grid spacing or the surface aliases into triangular shards.
      uWaveParams: {
        value: [
          new Vector2(1.5, 62),
          new Vector2(0.95, 38),
          new Vector2(0.5, 22),
          new Vector2(0.26, 13),
        ],
      },
      uWaveDirs: {
        value: [
          new Vector2(1.0, 0.14),
          new Vector2(0.82, -0.45),
          new Vector2(0.62, 0.72),
          new Vector2(-0.35, 0.9),
        ],
      },
      uSteepness: { value: [0.82, 0.7, 0.55, 0.4] },
      uSpeeds: { value: [0.55, 0.78, 1.15, 1.7] },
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

        // Distance from the camera on the flat plane, before displacement.
        vec3 flatWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        float camDist = length(flatWorld.xz - cameraPosition.xz);
        vDetail = 1.0 - smoothstep(40.0, 220.0, camDist);

        for (int i = 0; i < ${WAVE_COUNT}; i++) {
          vec2 d = normalize(uWaveDirs[i]);
          float wavelength = uWaveParams[i].y;
          // Fade each wave out once the grid can no longer resolve it. Short
          // waves die close in, swell carries to the horizon.
          float fade = 1.0 - smoothstep(wavelength * 7.0, wavelength * 30.0, camDist);
          float amplitude = uWaveParams[i].x * fade;
          float w = 6.2831853 / wavelength;
          float q = uSteepness[i] / (w * amplitude * float(${WAVE_COUNT}));
          float phase = w * dot(d, position.xz) + uTime * uSpeeds[i] * w * 2.2;
          float s = sin(phase);
          float c = cos(phase);

          pos.x += q * amplitude * d.x * c;
          pos.z += q * amplitude * d.y * c;
          pos.y += amplitude * s;
          height += amplitude * s;

          // Analytic partials of the Gerstner displacement.
          float wa = w * amplitude;
          tangent.x -= q * d.x * d.x * wa * s;
          tangent.y += d.x * wa * c;
          tangent.z -= q * d.x * d.y * wa * s;

          binormal.x -= q * d.x * d.y * wa * s;
          binormal.y += d.y * wa * c;
          binormal.z -= q * d.y * d.y * wa * s;
        }

        vCrest = height;
        vec3 n = normalize(cross(binormal, tangent));
        vNormalW = normalize(mat3(modelMatrix) * n);

        vec4 world = modelMatrix * vec4(pos, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uDeep;
      uniform vec3 uShallow;
      uniform vec3 uCrest;
      uniform vec3 uSky;
      uniform vec3 uFoam;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform float uWakeStrength;
      uniform float uBoatHalfLength;
      uniform float uBoatHalfBeam;
      uniform float uOpacity;

      varying vec3 vNormalW;
      varying vec3 vWorld;
      varying float vCrest;
      varying float vDetail;

      // Kelvin wake: a V trailing the hull plus a bow cushion, both fading with
      // distance astern. Stylised, not a solved free surface.
      float wake(vec2 p) {
        float astern = p.x - uBoatHalfLength * 0.15;
        if (astern < 0.0) {
          // Bow wave: a tight cushion either side of the stem.
          float bow = 1.0 - smoothstep(0.0, uBoatHalfBeam * 3.2, abs(abs(p.y) - uBoatHalfBeam * 0.9));
          float along = 1.0 - smoothstep(uBoatHalfLength * 0.15, -uBoatHalfLength * 1.15, astern);
          return bow * along * 0.85;
        }
        float spread = tan(0.3398) * astern; // 19.47 deg Kelvin half-angle
        float arm = 1.0 - smoothstep(0.0, 2.5 + astern * 0.05, abs(abs(p.y) - spread - uBoatHalfBeam * 0.5));
        float centre = 1.0 - smoothstep(0.0, uBoatHalfBeam * 1.4, abs(p.y));
        float fade = 1.0 - smoothstep(0.0, uBoatHalfLength * 4.0, astern);
        return clamp(max(arm, centre * 0.55) * fade, 0.0, 1.0);
      }

      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorld);
        vec3 n = normalize(vNormalW);

        float fresnel = pow(1.0 - clamp(dot(n, viewDir), 0.0, 1.0), 3.4);
        float facing = clamp(dot(n, vec3(0.0, 1.0, 0.0)), 0.0, 1.0);

        vec3 body = mix(uDeep, uShallow, facing);
        body = mix(body, uCrest, smoothstep(0.35, 1.9, vCrest));
        vec3 col = mix(body, uSky, fresnel * 0.75);

        // Specular glint. Damped with distance: a tight highlight on an aliased
        // normal field at range turns into a field of flickering fireflies.
        vec3 sun = normalize(vec3(-0.45, 0.62, 0.35));
        float spec = pow(max(dot(reflect(-sun, n), viewDir), 0.0), 45.0);
        col += vec3(1.0, 0.96, 0.88) * spec * 0.4 * vDetail;

        // Foam on steep crests, plus the hull's wake. Both fade with distance
        // for the same reason.
        // Only the steepest faces and the very tops of the largest crests break.
        float steep = smoothstep(0.72, 0.93, 1.0 - facing);
        float crestFoam = smoothstep(2.35, 3.05, vCrest) * 0.5;
        float foam = clamp(max(steep, crestFoam) * vDetail + wake(vWorld.xz) * uWakeStrength, 0.0, 1.0);
        col = mix(col, uFoam, foam * 0.55);

        float depth = length(cameraPosition - vWorld);
        col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar, depth));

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
    update(elapsed) {
      material.uniforms.uTime.value = elapsed;
    },
  };
}

/** Gradient sky dome. Cheap stand-in for an HDR environment, and no download. */
export function createSky({ radius = 1600 } = {}) {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: {
      uTop: { value: new Color(SKY_TOP) },
      uHorizon: { value: new Color(SKY_HORIZON) },
      uGlowDir: { value: new Vector2(-0.45, 0.35) },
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
      uniform vec3 uTop;
      uniform vec3 uHorizon;
      uniform vec2 uGlowDir;
      uniform float uOpacity;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 col = mix(uHorizon, uTop, smoothstep(0.48, 0.92, h));
        // Low sun glow near the horizon in the key light's bearing.
        float bearing = dot(normalize(vec2(vDir.x, vDir.z)), normalize(uGlowDir));
        float glow = pow(max(bearing, 0.0), 6.0) * (1.0 - smoothstep(0.5, 0.72, h));
        col += vec3(0.95, 0.72, 0.45) * glow * 0.5;
        gl_FragColor = vec4(col, uOpacity);
      }
    `,
  });

  const mesh = new Mesh(new SphereGeometry(radius, 32, 20), material);
  mesh.name = 'sky';
  mesh.frustumCulled = false;
  return { mesh, material };
}
