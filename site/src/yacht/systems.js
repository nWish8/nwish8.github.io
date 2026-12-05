/**
 * The onboard systems shown in the blueprint, as a SCHEMATIC: where each
 * piece of equipment sits and how it connects is indicative only, laid out
 * to read clearly, not taken from the yacht's drawings. The page says so.
 *
 * Each system lists:
 *   boxes   equipment, [x0, x1, y0, y1, z0, z1] in metres (hull.js axes),
 *           with an optional label shown when the system is in focus
 *   runs    pipework / cabling as polylines, animated in the direction of flow
 *   focus   [x, y] the drawing centres on, and width, the metres across the view
 *
 * The id matches data-system on the step in index.html that describes it.
 * Published figures used: 700 hp diesel, 6,000 L fuel, 2,500 L fresh water.
 */

const ENGINE = [-8.8, -6.6, -0.5, 0.5, -0.5, 0.5];
const GENERATORS = [-10.2, -9.3, -0.45, 0.35, -1.5, -0.6];
const POWER_PACK = [-6.3, -5.6, -0.4, 0.4, 0.7, 1.5];
const WATERMAKER = [-6.3, -5.6, -0.4, 0.35, -1.5, -0.7];
const SWITCHBOARD = [-5.35, -5.05, 0.0, 1.6, -1.7, -0.7];
const BATTERIES = [-4.9, -3.6, -1.0, -0.55, -1.0, 1.0];
const CHILLERS = [-14.2, -12.8, 0.1, 0.85, -0.9, 0.9];
const FUEL = [-4.4, -0.6, -1.3, -0.6, -1.5, 1.5];
const WATER = [6.2, 10.2, -1.1, -0.45, -1.3, 1.3];
const KEEL_RAM = [2.35, 2.85, -1.0, 1.9, -0.25, 0.25];

export const SYSTEMS = [
  {
    id: 'power',
    focus: [-6, 0.4],
    width: 34,
    boxes: [
      [GENERATORS, 'Generators'],
      [SWITCHBOARD, 'Main switchboard'],
      [BATTERIES, 'Battery banks'],
      [[-21.7, -21.3, 1.2, 1.6, -0.4, 0.4], 'Shore power'],
    ],
    runs: [
      [[-9.7, 0.35, -1.0], [-9.7, 1.3, -1.2], [-5.2, 1.3, -1.2]],
      [[-21.5, 1.4, 0], [-15, 1.45, 0], [-5.2, 1.45, -1.0]],
      [[-5.2, 0.9, -1.2], [-4.3, 0.2, 0], [-4.3, -0.55, 0]],
      [[-5.2, 1.1, -0.8], [2, 1.15, 2.6], [12, 1.15, 2.2], [18, 1.2, 1.2]],
      [[-5.2, 1.1, -1.6], [2, 1.15, -2.6], [12, 1.15, -2.2], [18, 1.2, -1.2]],
    ],
  },
  {
    id: 'hydraulics',
    focus: [-1, 0.8],
    width: 46,
    boxes: [
      [POWER_PACK, 'Power pack'],
      [KEEL_RAM, 'Lifting-keel ram'],
      [[5.15, 5.65, 2.35, 2.8, -0.3, 0.3], 'Boom furler & mast winches'],
      [[-20.2, -19.6, 1.2, 1.9, -0.3, 0.3], 'Backstay'],
      [[21.2, 21.7, 2.3, 2.7, -0.25, 0.25], 'Jib furler'],
    ],
    runs: [
      [[-5.6, 0.0, 1.1], [-2, -0.2, 0.4], [2.35, -0.2, 0.2], [2.6, 0.6, 0]],
      [[-5.6, 0.3, 1.1], [-5.6, 1.7, 2.5], [-8, 1.8, 2.6]],
      [[-5.6, 0.3, 1.3], [0, 1.6, 0.5], [5.4, 2.4, 0]],
      [[-6.3, 0.2, 1.1], [-14, 1.0, 0.6], [-19.9, 1.5, 0]],
      [[5.4, 1.6, 0.4], [14, 1.6, 0.3], [21.4, 2.3, 0]],
    ],
  },
  {
    id: 'propulsion',
    focus: [-8.5, -0.3],
    width: 24,
    boxes: [
      [ENGINE, 'Main engine, 700 hp diesel'],
      [[-11.55, -11.3, -1.75, -0.75, -0.5, 0.5], 'Propeller'],
    ],
    runs: [
      [[-8.8, -0.3, 0], [-11.4, -1.25, 0]],
      [[-2.5, -0.6, 0.8], [-5, -0.3, 0.6], [-6.6, -0.1, 0.3]],
    ],
  },
  {
    id: 'watermakers',
    focus: [0, -0.2],
    width: 36,
    boxes: [
      [WATERMAKER, 'Watermakers'],
      [WATER, 'Fresh-water tanks'],
    ],
    runs: [
      [[-6.0, -0.85, -0.9], [-6.0, -0.4, -1.0]],
      [[-5.6, 0.0, -1.0], [0, -0.3, -1.8], [6.2, -0.7, -0.9]],
    ],
  },
  {
    id: 'hvac',
    focus: [0, 1],
    width: 44,
    boxes: [
      [CHILLERS, 'Chillers'],
      [[-3.4, -2.6, 1.3, 1.8, 2.2, 3.0], 'Air handlers'],
      [[3.6, 4.4, 1.3, 1.8, 2.2, 3.0], null],
      [[9.6, 10.4, 1.3, 1.8, 2.2, 3.0], null],
      [[14.6, 15.4, 1.3, 1.8, 1.4, 2.2], null],
      [[-3.4, -2.6, 1.3, 1.8, -3.0, -2.2], null],
      [[3.6, 4.4, 1.3, 1.8, -3.0, -2.2], null],
    ],
    runs: [
      [[-12.8, 0.6, 0.6], [-6, 1.65, 2.8], [4, 1.65, 2.8], [15, 1.65, 2.0]],
      [[-12.8, 0.4, -0.6], [-6, 1.65, -2.8], [4, 1.65, -2.8], [15, 1.65, -2.0]],
    ],
  },
  {
    id: 'tanks',
    focus: [2.5, -0.6],
    width: 32,
    boxes: [
      [FUEL, 'Fuel, 6,000 L'],
      [WATER, 'Fresh water, 2,500 L'],
    ],
    runs: [
      [[-0.6, -0.9, 0.8], [-3.5, -0.6, 0.8], [-6.6, -0.2, 0.3]],
    ],
  },
  {
    id: 'maintenance',
    focus: [-1, 1.5],
    width: 52,
    all: true, // the planned maintenance system covers everything
    boxes: [],
    runs: [],
  },
];
