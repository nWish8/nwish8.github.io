/**
 * Parametric definition of the vessel.
 *
 * A stylised 45 m carbon sloop in the spirit of the boat Nick sailed as sole
 * engineer -- deliberately not a facsimile of any specific hull. Every curve is
 * a table of control points sampled by monotoneCurve(), so the shape is tuned
 * by editing numbers here rather than by touching geometry code.
 *
 * Coordinate system (metres, right-handed, matching Three.js):
 *   +x  aft        (0 = bow / forward perpendicular)
 *   +y  up         (0 = design waterline, DWL)
 *   +z  starboard  (0 = centreline; the hull is built as a half and mirrored)
 *
 * Longitudinal station parameter `u` runs 0 (stem) -> 1 (transom).
 */

export const LOA = 44.8; // length overall, m
export const BMAX = 9.1; // maximum beam, m
export const HALF_BEAM = BMAX / 2;

/**
 * Half-beam at deck level, as a fraction of HALF_BEAM.
 *
 * A plumb-bowed performance hull: fine entry, maximum beam carried well aft
 * (~62% LOA), and a broad transom rather than a pinched counter.
 */
export const deckBeamCurve = [
  [0.0, 0.0],
  [0.02, 0.11],
  [0.06, 0.28],
  [0.14, 0.53],
  [0.26, 0.76],
  [0.40, 0.91],
  [0.54, 0.985],
  [0.66, 1.0],
  [0.80, 0.98],
  [0.92, 0.93],
  [1.0, 0.87],
];

/**
 * Half-beam at the design waterline, as a fraction of HALF_BEAM.
 *
 * Consistently narrower than the deck line (the difference is topside flare),
 * and much finer forward -- this is what gives a sharp entry with a wide deck.
 */
export const waterlineBeamCurve = [
  [0.0, 0.0],
  [0.02, 0.035],
  [0.06, 0.13],
  [0.14, 0.33],
  [0.26, 0.58],
  [0.40, 0.79],
  [0.54, 0.92],
  [0.66, 0.955],
  [0.80, 0.945],
  [0.92, 0.90],
  [1.0, 0.84],
];

/**
 * Sheer line: deck edge height above DWL, in metres.
 *
 * Springs up forward for reserve buoyancy and dryness, with the low point aft
 * of amidships. Modern yachts run comparatively low, flat sheers.
 */
export const sheerCurve = [
  [0.0, 4.55],
  [0.08, 4.05],
  [0.20, 3.65],
  [0.36, 3.38],
  [0.55, 3.22],
  [0.74, 3.20],
  [0.90, 3.28],
  [1.0, 3.38],
];

/**
 * Rocker / keel line: bottom of the canoe body below DWL, in metres (negative).
 *
 * Deepest just aft of amidships, with a long flat run aft so the hull planes
 * out rather than dragging a quarter wave.
 */
export const rockerCurve = [
  [0.0, 0.02],
  [0.03, -0.62],
  [0.10, -1.32],
  [0.22, -1.76],
  [0.38, -1.94],
  [0.55, -1.97],
  [0.72, -1.84],
  [0.88, -1.52],
  [1.0, -1.18],
];

/**
 * Section shape exponent for the superellipse describing the underwater body.
 *
 * n -> 1 gives a sharp V, n = 2 an ellipse, larger n an increasingly U-shaped
 * (flat-bottomed, hard-bilged) section. Fine V forward for wave-piercing,
 * flat U aft for form stability and planing.
 */
export const sectionExponentCurve = [
  [0.0, 1.12],
  [0.12, 1.35],
  [0.28, 1.72],
  [0.45, 2.15],
  [0.62, 2.65],
  [0.80, 3.10],
  [1.0, 3.45],
];

/**
 * Topside flare: how much the section leans outboard between DWL and deck.
 * 0 = slab-sided, 1 = fully rounded transition. Most forward, least aft.
 */
export const flareCurve = [
  [0.0, 0.72],
  [0.18, 0.55],
  [0.40, 0.36],
  [0.65, 0.24],
  [1.0, 0.18],
];

/** Deep fin keel with a torpedo bulb. */
export const keel = {
  positionU: 0.50, // fraction of LOA aft of the stem
  rootChord: 3.6,
  tipChord: 2.3,
  draft: 6.4, // to the bottom of the bulb, below DWL
  thickness: 0.42, // maximum foil thickness at the root
  sweep: 1.15, // aft offset of the tip relative to the root, m
  bulb: { length: 6.4, radius: 0.58 },
};

/** Twin rudders, canted outboard so the leeward blade stays immersed when heeled. */
export const rudders = {
  positionU: 0.845,
  offsetZ: 2.05, // outboard from centreline
  chord: 1.55,
  span: 3.5,
  thickness: 0.2,
  cant: 0.28, // radians outboard from vertical
};

/** Masthead sloop rig, carbon spar. */
export const rig = {
  mastU: 0.375,
  mastHeight: 57.5, // above deck
  mastBaseRadius: 0.34,
  mastTipRadius: 0.15,
  mastRake: 1.6, // aft offset of the masthead, m
  boomLength: 16.5,
  boomHeight: 2.1, // above deck at the gooseneck
  boomRadius: 0.24,
  spreaders: [
    { height: 0.24, length: 3.3 },
    { height: 0.44, length: 2.9 },
    { height: 0.63, length: 2.4 },
    { height: 0.80, length: 1.9 },
  ],
  forestayU: 0.012, // where the forestay lands on the deck
};

/** Low-profile coachroof. */
export const coachroof = {
  startU: 0.30,
  endU: 0.66,
  height: 0.95,
  beamFraction: 0.62, // of the local deck half-beam
};

/**
 * Mesh resolution. Halved on constrained devices -- see stage.js.
 * Station count drives longitudinal fairness; section count drives girth.
 */
export const RESOLUTION = {
  stations: 168,
  sectionTop: 10, // vertices from deck edge down to DWL
  sectionBottom: 26, // vertices from DWL down to the keel line
};
