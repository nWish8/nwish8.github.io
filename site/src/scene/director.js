/**
 * Scroll choreography.
 *
 * One normalised progress value (0..1) drives the whole sequence. Camera
 * position is expressed in spherical coordinates about the vessel rather than
 * as keyframed xyz, so the orbit stays a true orbit at any aspect ratio and the
 * framing does not have to be re-tuned per breakpoint.
 */

import { Vector3, MathUtils, Color } from 'three';
import { remapSmooth, remap, clamp, lerp } from '../lib/curves.js';
import { PALETTE } from '../vessel/materials.js';
import { surfaceHeight } from './waves.js';
import { BOAT_SPEED } from './environment.js';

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
  const skyColor = new Color();
  const blueprintColor = new Color(PALETTE.blueprintBg);
  const scratch = new Color();

  let progress = 0;
  let lastAct = null;
  let weather = 1;

  // Smoothed vessel attitude. A 45 m displacement hull has far too much inertia
  // to conform to every wavelet, so the sampled sea surface is a *target* the
  // boat is eased toward rather than a position it is snapped to. Snapping
  // reads as vibration, not as a boat.
  const attitude = { heave: 0, pitch: 0, roll: 0 };

  // Where the hull is "floated" from: fore and aft on the centreline for pitch,
  // port and starboard for roll. Inboard of the extremities, because the ends
  // of a fine hull carry little buoyancy and should not dominate the response.
  const halfLength = vessel.length * 0.5;
  const PROBE = {
    bow: -halfLength * 0.72,
    stern: halfLength * 0.72,
    beam: 3.4,
  };
  const RESPONSE = { heave: 0.85, pitch: 0.62, roll: 0.55 };
  const SMOOTHING = 2.6; // per second; higher follows the sea more closely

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

    // Weather. The sequence opens in murk and clears as the camera comes round,
    // so the golden hour is a reveal rather than the opening state. Applied
    // before the blueprint fade, which then overrides fog and opacity on top.
    weather = remapSmooth(progress, ACTS.approach[1] * 0.4, ACTS.orbit[1] * 0.92, 1, 0);
    stage.applyWeather(weather);

    // Blueprint crossfade.
    const bp = remapSmooth(progress, ACTS.blueprint[0], ACTS.blueprint[1] - 0.02, 0, 1);
    vessel.setBlueprint(bp);

    // Sea, sky and islands all recede as the drawing takes over. Islands lead
    // slightly so the horizon empties before the water does -- the reverse
    // leaves them hanging in a void for a moment.
    stage.water.material.uniforms.uWakeStrength.value = (1 - bp) * remapSmooth(progress, ACTS.blueprint[0], ACTS.blueprint[0] + 0.08, 1, 0);
    stage.water.material.uniforms.uOpacity.value = 1 - bp;
    stage.water.mesh.visible = bp < 0.99;
    stage.sky.material.uniforms.uOpacity.value = 1 - bp;
    stage.sky.mesh.visible = bp < 0.99;
    stage.islands?.setOpacity(clamp(1 - bp * 1.35, 0, 1));

    // applyWeather has just set these to the weather's own values; fade them on
    // toward the drawing ground from there.
    skyColor.copy(stage.palette.horizon);
    scratch.copy(skyColor).lerp(blueprintColor, bp);
    stage.scene.background.copy(scratch);
    if (stage.scene.fog) {
      stage.scene.fog.color.copy(scratch);
      // Thin the haze right out for the drawing; a lines plan has no weather.
      stage.scene.fog.density = remap(bp, 0, 1, stage.palette.fogDensity, 0.000004);
    }
    stage.water.material.uniforms.uFogColor.value.copy(scratch);
    stage.water.material.uniforms.uFogDensity.value = stage.scene.fog.density;

    const act = actFor(progress);
    if (act !== lastAct) {
      lastAct = act;
      onState?.({ act, progress, blueprint: bp });
    } else {
      onState?.({ act, progress, blueprint: bp, quiet: true });
    }
  }

  /**
   * Float the hull on the swell.
   *
   * Four probes on the sea surface -- fore, aft, port, starboard -- give heave
   * from their mean and pitch/roll from the differences across the hull. This
   * reads the *same* spectrum the water shader displaces, so the boat sits in
   * the waves that are actually drawn rather than in a parallel sea of its own.
   *
   * Called every frame with the real frame delta, so the smoothing is
   * framerate-independent.
   */
  function rideSwell(elapsed, delta) {
    const amount = 1 - clamp((progress - ACTS.settle[0]) / (ACTS.blueprint[0] - ACTS.settle[0]), 0, 1);
    const waves = stage.spectrum;
    const scale = stage.palette.waveScale * amount;
    const flow = elapsed * BOAT_SPEED;

    const h = (x, z) => surfaceHeight(waves, x, z, elapsed, scale, flow);
    const bow = h(PROBE.bow, 0);
    const stern = h(PROBE.stern, 0);
    const port = h(0, -PROBE.beam);
    const stbd = h(0, PROBE.beam);

    const targetHeave = ((bow + stern + port + stbd) / 4) * RESPONSE.heave;
    // rotation.z > 0 lifts the stern; rotation.x > 0 puts starboard down.
    const targetPitch = Math.atan2(stern - bow, PROBE.stern - PROBE.bow) * RESPONSE.pitch;
    const targetRoll = Math.atan2(port - stbd, PROBE.beam * 2) * RESPONSE.roll;

    const k = 1 - Math.exp(-SMOOTHING * Math.min(delta, 0.1));
    attitude.heave = lerp(attitude.heave, targetHeave, k);
    attitude.pitch = lerp(attitude.pitch, targetPitch, k);
    attitude.roll = lerp(attitude.roll, targetRoll, k);

    vessel.setSeaState(attitude);
  }

  /** Small idle drift so a stationary scene still feels alive. */
  function idle(elapsed, delta = 0.016) {
    rideSwell(elapsed, delta);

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
