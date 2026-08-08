/**
 * Vessel materials.
 *
 * The hull uses one MeshStandardMaterial with an injected chunk that bands the
 * surface by height: antifoul below the waterline, boot stripe through it,
 * pearl topsides above. Doing it in the shader rather than with three separate
 * meshes keeps the geometry a single continuous surface, which matters because
 * the same surface has to dissolve into the blueprint.
 */

import { MeshStandardMaterial, ShaderMaterial, Color, DoubleSide, AdditiveBlending } from 'three';
import { SUN_DIRECTION } from '../scene/atmosphere.js';

export const PALETTE = {
  topside: 0xe8eaec,
  boot: 0x11202e,
  antifoul: 0x6d2b28,
  spar: 0x1d2126,
  sail: 0xdfe3e6,
  blueprintLine: 0x7fd4ff,
  blueprintAccent: 0xffcf6b,
  blueprintBg: 0x061524,
};

/**
 * Hull material. Exposes `uniforms.uBlueprint` (0..1): as it rises the surface
 * desaturates toward the blueprint ground and fades out, handing the silhouette
 * over to the lines plan.
 */
export function createHullMaterial() {
  const material = new MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.34,
    metalness: 0.08,
    transparent: true,
  });

  material.userData.uniforms = {
    uTopside: { value: new Color(PALETTE.topside) },
    uBoot: { value: new Color(PALETTE.boot) },
    uAntifoul: { value: new Color(PALETTE.antifoul) },
    uBlueprintColor: { value: new Color(0x0d2c47) },
    uBlueprint: { value: 0 },
  };

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, material.userData.uniforms);

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vHullY;\nvarying vec2 vHullUv;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvHullY = position.y;\nvHullUv = uv;'
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vHullY;
        varying vec2 vHullUv;
        uniform vec3 uTopside;
        uniform vec3 uBoot;
        uniform vec3 uAntifoul;
        uniform vec3 uBlueprintColor;
        uniform float uBlueprint;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Height banding: antifoul -> boot stripe -> topsides.
        vec3 banded = mix(uAntifoul, uBoot, smoothstep(-0.30, -0.04, vHullY));
        banded = mix(banded, uTopside, smoothstep(0.05, 0.30, vHullY));

        // Hull ports and a sheer stripe, drawn from the hull's own parametric
        // UVs. v runs port deck edge -> keel -> starboard deck edge, so the
        // distance to the nearer deck edge is symmetric across the centreline
        // and one expression covers both sides.
        float toDeck = min(vHullUv.y, 1.0 - vHullUv.y);
        float ports = 0.0;
        for (int i = 0; i < 5; i++) {
          float cu = 0.40 + float(i) * 0.063;
          vec2 d = vec2((vHullUv.x - cu) / 0.021, (toDeck - 0.055) / 0.015);
          ports = max(ports, 1.0 - smoothstep(0.72, 1.0, length(d)));
        }
        banded = mix(banded, vec3(0.015, 0.045, 0.065), ports);

        float sheerStripe = 1.0 - smoothstep(0.004, 0.014, abs(toDeck - 0.011));
        banded = mix(banded, uBoot, sheerStripe * 0.55);

        diffuseColor.rgb = mix(banded, uBlueprintColor, uBlueprint);
        diffuseColor.a *= mix(1.0, 0.10, uBlueprint);`
      );
  };

  return material;
}

/** Carbon spars, rigging and deck hardware. */
export function createSparMaterial() {
  return new MeshStandardMaterial({ color: PALETTE.spar, roughness: 0.42, metalness: 0.35 });
}

/**
 * Laminate sails: thin and double-sided.
 *
 * Opaque by default. Enabling transparency permanently makes the near
 * edge-on slivers at the head alpha-blend against each other with no depth
 * sorting, which renders as a grey plume above the masthead. Transparency is
 * switched on only while the blueprint crossfade actually needs it.
 */
export function createSailMaterial() {
  const material = new MeshStandardMaterial({
    color: PALETTE.sail,
    roughness: 0.78,
    metalness: 0.0,
    side: DoubleSide,
    transparent: false,
    opacity: 1,
  });

  material.userData.uniforms = {
    uSunWorld: { value: SUN_DIRECTION.clone() },
    uTranslucency: { value: 0.85 },
  };

  // Sailcloth is thin enough to transmit. Without this the leeward side goes
  // to black whenever the sun is behind the sail, which at a low golden-hour
  // sun is most of the orbit -- it reads as a hole cut in the rig rather than
  // as a sail. The term is deliberately crude: a wrap-around backlight, not
  // real transmission, because the geometry is single-sided cloth with no
  // thickness to integrate through.
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, material.userData.uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec3 uSunWorld;\nuniform float uTranslucency;'
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        // The shader's normal is in view space, so the world-space sun has to
        // be brought with it rather than compared across two different bases.
        vec3 sunView = normalize((viewMatrix * vec4(uSunWorld, 0.0)).xyz);
        float backlit = max(dot(-normalize(normal), sunView), 0.0);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * pow(backlit, 1.7) * uTranslucency;`
      );
  };

  return material;
}

/** Deck: a shade off the topsides so the sheer edge stays readable. */
export function createDeckMaterial() {
  return new MeshStandardMaterial({ color: 0xb9b3a4, roughness: 0.86, metalness: 0.0 });
}

/** Lead bulb and other submerged metalwork. */
export function createBallastMaterial() {
  return new MeshStandardMaterial({ color: 0x4a4f55, roughness: 0.55, metalness: 0.5 });
}

/**
 * Blueprint line material.
 *
 * Fragments whose `aReveal` exceeds `uProgress` are discarded, so a single draw
 * call renders a drawing that draws itself. A narrow band at the leading edge is
 * brightened, which reads as the pen tip travelling along the line.
 */
export function createBlueprintLineMaterial({ color = PALETTE.blueprintLine, opacity = 0.85 } = {}) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uProgress: { value: 0 },
      uColor: { value: new Color(color) },
      uOpacity: { value: opacity },
      uTipColor: { value: new Color(PALETTE.blueprintAccent) },
    },
    vertexShader: `
      attribute float aReveal;
      varying float vReveal;
      void main() {
        vReveal = aReveal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uProgress;
      uniform float uOpacity;
      uniform vec3 uColor;
      uniform vec3 uTipColor;
      varying float vReveal;
      void main() {
        if (vReveal > uProgress) discard;
        // Brighten the 4% of the line nearest the drawing edge.
        float tip = smoothstep(0.04, 0.0, uProgress - vReveal);
        vec3 c = mix(uColor, uTipColor, tip);
        gl_FragColor = vec4(c, uOpacity * (0.55 + 0.45 * tip));
      }
    `,
  });
}
