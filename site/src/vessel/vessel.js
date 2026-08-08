/**
 * Assembles the complete vessel and exposes the handful of knobs the scroll
 * director needs: heel angle, blueprint progress, and sail visibility.
 *
 * The group is built with the bow at the origin and the hull running aft along
 * +x, then recentred so the whole vessel orbits about its own middle.
 */

import { Group, Mesh, LineSegments, Vector3, Box3, MathUtils } from 'three';
import {
  buildHullGeometry,
  buildDeckGeometry,
  buildTransomGeometry,
  buildCoachroofGeometry,
  stationAt,
} from './hull.js';
import { buildFoilGeometry, buildBulbGeometry, buildStrutGeometry, keelPlacement, rudderPlacements } from './appendages.js';
import { buildMastGeometry, buildBoomGeometry, buildMainsailGeometry, buildGenoaGeometry, riggingRuns } from './rig.js';
import { buildStationLines, buildWaterlines, buildButtocks, buildProfileLines, dimensionAnchors } from './linesplan.js';
import {
  createHullMaterial,
  createSparMaterial,
  createSailMaterial,
  createDeckMaterial,
  createBallastMaterial,
  createBlueprintLineMaterial,
  PALETTE,
} from './materials.js';
import * as spec from './spec.js';

export function createVessel({ quality = 'high' } = {}) {
  const root = new Group();
  root.name = 'vessel';

  // The hull, deck and blueprint all live in this inner group so recentring is
  // a single transform rather than an offset baked into every generator.
  const body = new Group();
  root.add(body);

  const res =
    quality === 'low'
      ? { stations: 84, sectionTop: 6, sectionBottom: 14 }
      : quality === 'medium'
        ? { stations: 120, sectionTop: 8, sectionBottom: 20 }
        : spec.RESOLUTION;

  const hullMaterial = createHullMaterial();
  const sparMaterial = createSparMaterial();
  const sailMaterial = createSailMaterial();
  const deckMaterial = createDeckMaterial();
  const ballastMaterial = createBallastMaterial();

  // --- shell -------------------------------------------------------------
  const solids = new Group();
  solids.name = 'solids';
  body.add(solids);

  const hull = new Mesh(buildHullGeometry(res), hullMaterial);
  hull.name = 'hull';
  hull.castShadow = quality === 'high';
  solids.add(hull);

  solids.add(new Mesh(buildDeckGeometry(res), deckMaterial));
  solids.add(new Mesh(buildTransomGeometry(res), hullMaterial));
  solids.add(new Mesh(buildCoachroofGeometry(res), deckMaterial));

  // --- appendages --------------------------------------------------------
  const keelPos = keelPlacement();
  const fin = new Mesh(
    buildFoilGeometry({
      rootChord: spec.keel.rootChord,
      tipChord: spec.keel.tipChord,
      span: keelPos.finSpan,
      thickness: spec.keel.thickness,
      sweep: spec.keel.sweep,
      spanSteps: quality === 'low' ? 8 : 18,
    }),
    ballastMaterial
  );
  fin.position.set(keelPos.x, keelPos.y, 0);
  solids.add(fin);

  const bulb = new Mesh(
    buildBulbGeometry({ length: spec.keel.bulb.length, radius: spec.keel.bulb.radius }),
    ballastMaterial
  );
  bulb.position.set(
    keelPos.x + spec.keel.sweep - spec.keel.bulb.length * 0.42,
    keelPos.y - keelPos.finSpan,
    0
  );
  solids.add(bulb);

  for (const r of rudderPlacements()) {
    const blade = new Mesh(
      buildFoilGeometry({
        rootChord: spec.rudders.chord,
        tipChord: spec.rudders.chord * 0.62,
        span: spec.rudders.span,
        thickness: spec.rudders.thickness,
        sweep: 0.4,
        spanSteps: quality === 'low' ? 6 : 14,
      }),
      ballastMaterial
    );
    blade.position.set(r.x, r.y, r.z);
    blade.rotation.x = r.cant;
    solids.add(blade);
  }

  // --- rig ---------------------------------------------------------------
  const rigGroup = new Group();
  rigGroup.name = 'rig';
  solids.add(rigGroup);

  rigGroup.add(new Mesh(buildMastGeometry({ steps: quality === 'low' ? 18 : 40 }), sparMaterial));
  rigGroup.add(new Mesh(buildBoomGeometry(), sparMaterial));
  for (const [a, b, radius] of riggingRuns()) {
    rigGroup.add(new Mesh(buildStrutGeometry(a, b, radius), sparMaterial));
  }

  const sails = new Group();
  sails.name = 'sails';
  const sailDetail = quality === 'low' ? { rows: 18, cols: 14 } : { rows: 34, cols: 26 };
  sails.add(new Mesh(buildMainsailGeometry(sailDetail), sailMaterial));
  sails.add(new Mesh(buildGenoaGeometry(sailDetail), sailMaterial));
  solids.add(sails);

  // --- blueprint ---------------------------------------------------------
  const blueprint = new Group();
  blueprint.name = 'blueprint';
  blueprint.visible = false;
  body.add(blueprint);

  const lineMaterials = [];
  const addLines = (geometry, options) => {
    const material = createBlueprintLineMaterial(options);
    lineMaterials.push(material);
    blueprint.add(new LineSegments(geometry, material));
  };

  addLines(buildProfileLines(), { color: PALETTE.blueprintAccent, opacity: 0.95 });
  addLines(buildStationLines(), { opacity: 0.7 });
  addLines(buildWaterlines(), { opacity: 0.5 });
  addLines(buildButtocks(), { opacity: 0.42 });

  // --- recentre ----------------------------------------------------------
  const bounds = new Box3().setFromObject(solids);
  const centre = bounds.getCenter(new Vector3());
  body.position.set(-centre.x, 0, 0);

  // Attitude is the sum of two independent contributions: the steady heel the
  // sails are holding, and the motion the swell is putting into her. Kept
  // separate so the scroll choreography can level her for the blueprint without
  // having to know anything about the sea state.
  let sailHeel = 0;
  let waveHeave = 0;
  let wavePitch = 0;
  let waveRoll = 0;

  function applyAttitude() {
    root.position.y = waveHeave;
    root.rotation.x = MathUtils.degToRad(-sailHeel) + waveRoll;
    root.rotation.z = wavePitch;
  }

  const api = {
    root,
    body,
    solids,
    sails,
    blueprint,
    hullMaterial,
    sailMaterial,
    deckMaterial,
    /** Longitudinal centre in world space, for camera targeting. */
    centreX: 0,
    length: spec.LOA,
    anchors: dimensionAnchors().map((a) => ({
      ...a,
      position: new Vector3(a.position[0] - centre.x, a.position[1], a.position[2]),
    })),

    /**
     * Heel about the fore-and-aft axis, in degrees.
     *
     * That is rotation about +x, not +z -- the hull runs along x, so rotating
     * about z pitches her bow-up instead of laying her over. Negative because
     * the sails belly to -z, putting the wind on the starboard side.
     */
    setHeel(degrees) {
      sailHeel = degrees;
      applyAttitude();
    },

    /**
     * Ride the swell. Heave in metres; pitch and roll in radians, added on top
     * of the steady heel the sails are holding.
     *
     * Rotation order matters: Three's default XYZ euler applies x (heel) before
     * z (pitch), which for a hull running along x is the right way round -- the
     * boat lays over, then pitches about its own laid-over transverse axis.
     */
    setSeaState({ heave = 0, pitch = 0, roll = 0 } = {}) {
      waveHeave = heave;
      wavePitch = pitch;
      waveRoll = roll;
      applyAttitude();
    },

    /**
     * Blueprint crossfade, 0 (solid vessel) to 1 (lines only).
     * The solids stay in the scene until they are fully transparent so the
     * silhouette never pops.
     */
    setBlueprint(progress) {
      const p = MathUtils.clamp(progress, 0, 1);
      hullMaterial.userData.uniforms.uBlueprint.value = p;
      // Every opaque material has to fade, not just the hull. Missing the spars
      // and ballast leaves a solid black mast and keel standing in the middle
      // of the drawing.
      for (const m of [deckMaterial, sailMaterial, sparMaterial, ballastMaterial]) {
        m.opacity = 1 - p;
        m.transparent = p > 0.001;
        m.depthWrite = p < 0.5;
      }

      solids.visible = p < 0.995;
      blueprint.visible = p > 0.001;

      // Lines start drawing once the solids are mostly gone.
      const draw = MathUtils.clamp((p - 0.18) / 0.72, 0, 1);
      for (const m of lineMaterials) m.uniforms.uProgress.value = draw;
    },

    setSailsVisible(visible) {
      sails.visible = visible;
    },

    dispose() {
      root.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) m.dispose();
        }
      });
    },
  };

  api.setBlueprint(0);
  return api;
}

export { stationAt };
