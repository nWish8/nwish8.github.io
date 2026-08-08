/**
 * Scroll choreography.
 *
 * One normalised progress value (0..1) drives the whole sequence. Camera
 * position is expressed in spherical coordinates about the vessel rather than
 * as keyframed xyz, so the orbit stays a true orbit at any aspect ratio and the
 * framing does not have to be re-tuned per breakpoint.
 */

import { Vector3, MathUtils, Color } from 'three';
import { remapSmooth, remap, clamp } from '../lib/curves.js';
import { ATMOSPHERE } from './atmosphere.js';
import { PALETTE } from '../vessel/materials.js';

/**
 * Act boundaries in scroll progress. Kept as named constants because the
 * caption timings in the DOM have to line up with them.
 */
export const ACTS = {
  approach: [0.0, 0.16],
  orbit: [0.16, 0.46],
  settle: [0.46, 0.58],
  blueprint: [0.58, 0.8],
  systems: [0.8, 1.0],
};

const DEG = Math.PI / 180;

/**
 * Camera keyframes. Azimuth is measured in the xz plane: 180 deg is dead ahead
 * of the bow, 90 deg is abeam to starboard. The orbit deliberately runs the
 * long way round -- port bow, port beam, astern, starboard beam -- so the
 * viewer sees the whole hull rather than a half sweep.
 */
const CAM = {
  approachAzimuth: 200,
  orbitEndAzimuth: 450, // 90 deg + one full turn, i.e. abeam to starboard
};

/**
 * Subject envelopes in metres, including a little margin.
 * `full` is hull + rig + keel; `hull` is what remains once the blueprint has
 * faded the spars out, so it is far shallower and the framing can close in.
 */
const SUBJECT = {
  full: { length: 54, height: 72 },
  hull: { length: 52, height: 16 },
};

/** How much of the frame each act should fill. */
const FILL = { approach: 0.5, orbit: 0.86, settle: 0.8, blueprint: 0.62 };

export function createDirector({ stage, vessel, onState }) {
  const target = new Vector3(0, 4, 0);
  // Base camera position from the last scroll update. idle() offsets from this
  // rather than from the live position -- adding to the live position every
  // frame integrates the drift instead of oscillating around it.
  const base = new Vector3();
  const skyColor = ATMOSPHERE.skyHorizon.clone();
  const blueprintColor = new Color(PALETTE.blueprintBg);
  const scratch = new Color();

  let progress = 0;
  let lastAct = null;

  /**
   * Distance at which `subject` fills `fill` of the frame.
   *
   * Both axes are checked and the larger distance wins. Deriving this rather
   * than hardcoding a radius is what makes the sequence survive a portrait
   * phone: a 45 m hull needs roughly three times the standoff at 0.46 aspect
   * that it needs at 1.6, and a fixed radius crops it at both ends.
   */
  function radiusFor(subject, fill) {
    const t = Math.tan((stage.camera.fov * Math.PI) / 360);
    const aspect = Math.max(stage.camera.aspect, 0.3);
    return Math.max(subject.height / (2 * t * fill), subject.length / (2 * t * aspect * fill));
  }

  function cameraFor(p) {
    // Azimuth: hold through the approach, sweep through the orbit, then hold.
    const azimuth =
      p < ACTS.orbit[0]
        ? CAM.approachAzimuth
        : remapSmooth(p, ACTS.orbit[0], ACTS.settle[1], CAM.approachAzimuth, CAM.orbitEndAzimuth);

    // Elevation: near wave height on approach, lifting a little through the
    // orbit, then down to a true profile view for the blueprint.
    //
    // Kept low deliberately. Past roughly 15 degrees the horizon leaves the top
    // of the frame and the shot becomes a boat on an empty blue field -- the
    // islands and the sky, which are most of the atmosphere, stop being visible
    // at all.
    let elevation;
    if (p < ACTS.orbit[0]) {
      elevation = remapSmooth(p, 0, ACTS.orbit[0], 3.0, 5.0);
    } else if (p < ACTS.orbit[1]) {
      const mid = (p - ACTS.orbit[0]) / (ACTS.orbit[1] - ACTS.orbit[0]);
      elevation = 5 + Math.sin(mid * Math.PI) * 8.5;
    } else {
      elevation = remapSmooth(p, ACTS.settle[0], ACTS.blueprint[1], 5, 0);
    }

    const rApproach = radiusFor(SUBJECT.full, FILL.approach);
    const rOrbit = radiusFor(SUBJECT.full, FILL.orbit);
    const rSettle = radiusFor(SUBJECT.full, FILL.settle);
    const rBlueprint = radiusFor(SUBJECT.hull, FILL.blueprint);

    let radius;
    if (p < ACTS.orbit[0]) {
      radius = remapSmooth(p, 0, ACTS.orbit[0], rApproach, rOrbit * 1.12);
    } else if (p < ACTS.settle[0]) {
      radius = remapSmooth(p, ACTS.orbit[0], ACTS.orbit[1], rOrbit * 1.12, rOrbit);
    } else if (p < ACTS.blueprint[0]) {
      radius = remapSmooth(p, ACTS.settle[0], ACTS.settle[1], rOrbit, rSettle);
    } else {
      radius = remapSmooth(p, ACTS.blueprint[0], ACTS.blueprint[1], rSettle, rBlueprint);
    }

    // Centre on the mid-point of the whole vessel (keel at -6.4, masthead at
    // +61, so roughly +24) while the rig is there to see, then drop to the hull
    // centreline once the blueprint has faded the spars out. Targeting lower
    // than this while the rig is up crops the masthead.
    const targetY = remapSmooth(p, ACTS.settle[0], ACTS.blueprint[1], 24, -1.5);

    return { azimuth, elevation, radius, targetY };
  }

  function actFor(p) {
    for (const [name, [start, end]] of Object.entries(ACTS)) {
      if (p >= start && p < end) return name;
    }
    return 'systems';
  }

  function update(p) {
    progress = clamp(p, 0, 1);

    const { azimuth, elevation, radius, targetY } = cameraFor(progress);
    const a = azimuth * DEG;
    const e = elevation * DEG;

    target.set(0, targetY, 0);
    base.set(
      target.x + radius * Math.cos(e) * Math.cos(a),
      target.y + radius * Math.sin(e),
      target.z + radius * Math.cos(e) * Math.sin(a)
    );
    stage.camera.position.copy(base);
    stage.camera.lookAt(target);

    // Heel: pressed hard through the approach and orbit, coming upright before
    // the drawing. A lines plan is always shown level.
    const heel =
      progress < ACTS.settle[0]
        ? remapSmooth(progress, 0, ACTS.approach[1], 9, 15)
        : remapSmooth(progress, ACTS.settle[0], ACTS.blueprint[0] + 0.06, 15, 0);
    vessel.setHeel(heel);

    // Blueprint crossfade.
    const bp = remapSmooth(progress, ACTS.blueprint[0], ACTS.blueprint[1] - 0.02, 0, 1);
    vessel.setBlueprint(bp);

    // Sea, sky and islands all recede as the drawing takes over. Islands lead
    // slightly so the horizon empties before the water does -- the reverse
    // leaves them hanging in a void for a moment.
    stage.water.material.uniforms.uOpacity.value = 1 - bp;
    stage.water.material.uniforms.uWakeStrength.value = remapSmooth(progress, 0, ACTS.orbit[1], 1, 0.45) * (1 - bp);
    stage.water.mesh.visible = bp < 0.99;
    stage.sky.material.uniforms.uOpacity.value = 1 - bp;
    stage.sky.mesh.visible = bp < 0.99;
    stage.islands?.setOpacity(clamp(1 - bp * 1.35, 0, 1));

    scratch.copy(skyColor).lerp(blueprintColor, bp);
    stage.scene.background.copy(scratch);
    if (stage.scene.fog) {
      stage.scene.fog.color.copy(scratch);
      // Thin the haze right out for the drawing; a lines plan has no weather.
      stage.scene.fog.density = remap(bp, 0, 1, ATMOSPHERE.fogDensity, 0.000004);
    }

    const act = actFor(progress);
    if (act !== lastAct) {
      lastAct = act;
      onState?.({ act, progress, blueprint: bp });
    } else {
      onState?.({ act, progress, blueprint: bp, quiet: true });
    }
  }

  /** Small idle drift so a stationary scene still feels alive. */
  function idle(elapsed) {
    const amount = 1 - clamp(progress / ACTS.blueprint[0], 0, 1);
    if (amount <= 0.001) return;
    stage.camera.position.set(
      base.x + Math.sin(elapsed * 0.27) * 0.9 * amount,
      base.y + Math.sin(elapsed * 0.42) * 1.2 * amount,
      base.z + Math.cos(elapsed * 0.23) * 0.9 * amount
    );
    stage.camera.lookAt(target);
  }

  /**
   * Project a world-space anchor to viewport percentages for a DOM overlay.
   * @returns {{left: string, top: string, behind: boolean}}
   */
  const projected = new Vector3();
  function project(position) {
    projected.copy(position).project(stage.camera);
    return {
      left: `${(projected.x * 0.5 + 0.5) * 100}%`,
      top: `${(-projected.y * 0.5 + 0.5) * 100}%`,
      behind: projected.z > 1,
    };
  }

  update(0);

  return { update, idle, project, get progress() { return progress; }, target };
}

export { MathUtils };
