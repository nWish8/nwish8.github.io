/**
 * System schematics.
 *
 * Drawn to convention rather than for decoration: the electrical diagram is a
 * single-line diagram with IEC-style symbols, and the hydraulic diagram uses
 * ISO 1219 symbols (pump as a circle with the triangle pointing out, motor with
 * it pointing in, normally-closed relief valve, diamond filters). Anyone
 * qualified to interview Nick will read these, so they have to be right.
 *
 * Each diagram carries <title> and <desc> for screen readers, and `data-hot`
 * attributes that link regions to the case notes beside them.
 */

const STYLE = `
  .ln { fill: none; stroke: #7fd4ff; stroke-width: 1.6; }
  .ln--thin { stroke-width: 1.1; opacity: 0.68; }
  .ln--dash { stroke-dasharray: 5 4; opacity: 0.55; }
  .ln--return { stroke: #4f93b8; stroke-width: 1.3; stroke-dasharray: 7 3; }
  .bus { stroke: #ffcf6b; stroke-width: 5; stroke-linecap: round; }
  .sym { fill: none; stroke: #7fd4ff; stroke-width: 1.6; }
  .sym--fill { fill: #7fd4ff; stroke: none; }
  .box { fill: rgba(127,212,255,0.05); stroke: #7fd4ff; stroke-width: 1.4; }
  .lbl { fill: #cfe6f5; font: 500 11px ui-monospace, monospace; letter-spacing: 0.06em; }
  .lbl--sm { font-size: 9.5px; fill: #7ca8c4; }
  .lbl--key { fill: #ffcf6b; }
  .hot { cursor: pointer; }
  .hot rect.hit { fill: transparent; stroke: none; }
  .hot:hover .box, .hot:focus-visible .box { fill: rgba(255,207,107,0.12); stroke: #ffcf6b; }
  .hot:hover .lbl, .hot:focus-visible .lbl { fill: #ffcf6b; }
  .hot:hover .sym, .hot:focus-visible .sym { stroke: #ffcf6b; }
`;

const defs = `
  <defs>
    <!-- Rotating machine: G generator, M motor -->
    <g id="machine">
      <circle cx="0" cy="0" r="15" class="sym" />
    </g>
    <!-- Circuit breaker: IEC drawout symbol -->
    <g id="cb">
      <rect x="-7" y="-11" width="14" height="22" class="box" />
      <path d="M-7 -11 L7 11" class="ln ln--thin" />
    </g>
    <!-- Two-winding transformer -->
    <g id="xfmr">
      <circle cx="0" cy="-7" r="11" class="sym" />
      <circle cx="0" cy="7" r="11" class="sym" />
    </g>
    <!-- Battery bank: alternating long and short plates -->
    <g id="battery">
      <path d="M-13 0 H-5 M-5 -9 V9 M0 -5 V5 M0 0 H5 M5 -9 V9 M10 -5 V5 M10 0 H13" class="sym" />
    </g>
    <!-- ISO 1219 pump: triangle points out of the circle -->
    <g id="pump">
      <circle cx="0" cy="0" r="14" class="sym" />
      <path d="M0 -14 L-6 -4 L6 -4 Z" class="sym--fill" />
    </g>
    <!-- ISO 1219 hydraulic motor: triangle points into the circle -->
    <g id="hmotor">
      <circle cx="0" cy="0" r="14" class="sym" />
      <path d="M-6 -10 L6 -10 L0 0 Z" class="sym--fill" />
    </g>
    <!-- Normally-closed pressure relief valve with spring -->
    <g id="relief">
      <rect x="-11" y="-13" width="22" height="26" class="box" />
      <path d="M0 -8 V8 M-4 2 L0 8 L4 2" class="ln ln--thin" />
      <path d="M-16 -10 l4 4 l-4 4 l4 4 l-4 4" class="ln ln--thin" />
    </g>
    <!-- Filter / strainer -->
    <g id="filter">
      <path d="M0 -12 L12 0 L0 12 L-12 0 Z" class="sym" />
      <path d="M-7 0 H7" class="ln ln--dash" />
    </g>
    <!-- Gas-charged accumulator -->
    <g id="accum">
      <rect x="-11" y="-17" width="22" height="34" rx="11" class="sym" />
      <path d="M-11 -6 H11" class="ln ln--thin" />
    </g>
    <!-- Heat exchanger / cooler -->
    <g id="cooler">
      <path d="M0 -13 L13 0 L0 13 L-13 0 Z" class="sym" />
      <path d="M-6 -5 L6 5 M-6 5 L6 -5" class="ln ln--thin" />
    </g>
  </defs>
`;

/** Rotating machine with its letter. */
const machine = (x, y, letter, label, sub = '') => `
  <g transform="translate(${x} ${y})">
    <use href="#machine" />
    <text class="lbl" x="0" y="4" text-anchor="middle">${letter}</text>
  </g>
  <text class="lbl" x="${x}" y="${y - 22}" text-anchor="middle">${label}</text>
  ${sub ? `<text class="lbl lbl--sm" x="${x}" y="${y + 30}" text-anchor="middle">${sub}</text>` : ''}
`;

/** Wraps a region so it can drive the case notes. */
const hot = (id, contents, hit) => `
  <g class="hot" data-hot="${id}" tabindex="0" role="button" aria-label="${id.replace(/-/g, ' ')}">
    ${contents}
    <rect class="hit" x="${hit[0]}" y="${hit[1]}" width="${hit[2]}" height="${hit[3]}" />
  </g>
`;

// ------------------------------------------------------------- electrical

export const electricalSvg = `
<svg viewBox="0 0 960 560" role="img" aria-labelledby="sldTitle sldDesc" xmlns="http://www.w3.org/2000/svg">
  <title id="sldTitle">Single-line diagram: 400 volt AC generation and distribution with a 24 volt DC system</title>
  <desc id="sldDesc">Shore power passes through a breaker and an isolation transformer to the 400 volt main switchboard. Two diesel generators and a shaft generator also feed the board through breakers. The board supplies a 400 to 230 volt distribution transformer for domestic loads, motor feeders for the hydraulic power pack, bow thruster and chillers, and battery chargers. The chargers feed a 24 volt DC bus carrying house, engine start and emergency banks, with an inverter returning 230 volts to essential services.</desc>
  <style>${STYLE}</style>
  ${defs}

  <!-- sources -->
  ${hot(
    'shore',
    `<text class="lbl lbl--key" x="70" y="40" text-anchor="middle">SHORE</text>
     <text class="lbl lbl--sm" x="70" y="54" text-anchor="middle">400V 3PH 63A</text>
     <path d="M70 62 V88" class="ln" />
     <g transform="translate(70 100)"><use href="#cb" /></g>
     <path d="M70 112 V138" class="ln" />
     <g transform="translate(70 152)"><use href="#xfmr" /></g>
     <text class="lbl lbl--sm" x="96" y="156">ISOLATION</text>
     <path d="M70 170 V246" class="ln" />
     <g transform="translate(70 258)"><use href="#cb" /></g>
     <path d="M70 270 V300" class="ln" />`,
    [30, 24, 130, 285]
  )}

  ${hot(
    'gensets',
    `${machine(320, 60, 'G', 'GEN 1', '80 kW')}
     <path d="M320 75 V128" class="ln" />
     <g transform="translate(320 140)"><use href="#cb" /></g>
     <path d="M320 152 V300" class="ln" />
     ${machine(470, 60, 'G', 'GEN 2', '80 kW')}
     <path d="M470 75 V128" class="ln" />
     <g transform="translate(470 140)"><use href="#cb" /></g>
     <path d="M470 152 V300" class="ln" />`,
    [270, 24, 250, 285]
  )}

  ${machine(620, 60, 'G', 'SHAFT GEN', '30 kW')}
  <path d="M620 75 V128" class="ln" />
  <g transform="translate(620 140)"><use href="#cb" /></g>
  <path d="M620 152 V300" class="ln" />

  <!-- main switchboard -->
  ${hot(
    'msb',
    `<path d="M50 300 H900" class="bus" />
     <text class="lbl lbl--key" x="50" y="288">MAIN SWITCHBOARD &#8212; 400 V 3PH 50 Hz</text>`,
    [45, 278, 860, 30]
  )}

  <!-- feeders -->
  <path d="M130 300 V336" class="ln" />
  <g transform="translate(130 350)"><use href="#cb" /></g>
  <path d="M130 362 V392" class="ln" />
  <g transform="translate(130 406)"><use href="#xfmr" /></g>
  <path d="M130 424 V452" class="ln" />
  <path d="M60 452 H240" class="bus" />
  <text class="lbl lbl--key" x="60" y="472">230 V DOMESTIC</text>
  <text class="lbl lbl--sm" x="60" y="486">GALLEY / CABINS / NAV</text>

  ${hot(
    'hydraulic-feed',
    `<path d="M300 300 V336" class="ln" />
     <g transform="translate(300 350)"><use href="#cb" /></g>
     <path d="M300 362 V396" class="ln" />
     ${machine(300, 411, 'M', '', '')}
     <text class="lbl" x="300" y="446" text-anchor="middle">HPU</text>
     <text class="lbl lbl--sm" x="300" y="460" text-anchor="middle">37 kW</text>`,
    [265, 330, 70, 140]
  )}

  <path d="M400 300 V336" class="ln" />
  <g transform="translate(400 350)"><use href="#cb" /></g>
  <path d="M400 362 V396" class="ln" />
  ${machine(400, 411, 'M', '', '')}
  <text class="lbl" x="400" y="446" text-anchor="middle">THRUSTER</text>

  <path d="M500 300 V336" class="ln" />
  <g transform="translate(500 350)"><use href="#cb" /></g>
  <path d="M500 362 V396" class="ln" />
  ${machine(500, 411, 'M', '', '')}
  <text class="lbl" x="500" y="446" text-anchor="middle">CHILLERS</text>

  <!-- DC system -->
  ${hot(
    'dc',
    `<path d="M700 300 V336" class="ln" />
     <g transform="translate(700 350)"><use href="#cb" /></g>
     <path d="M700 362 V386" class="ln" />
     <rect x="650" y="386" width="100" height="34" class="box" />
     <text class="lbl" x="700" y="407" text-anchor="middle">CHARGERS</text>
     <path d="M700 420 V452" class="ln" />
     <path d="M600 452 H900" class="bus" />
     <text class="lbl lbl--key" x="600" y="472">24 V DC BUS</text>

     <g transform="translate(630 505)"><use href="#battery" /></g>
     <path d="M630 452 V492" class="ln ln--thin" />
     <text class="lbl lbl--sm" x="630" y="530" text-anchor="middle">HOUSE</text>

     <g transform="translate(730 505)"><use href="#battery" /></g>
     <path d="M730 452 V492" class="ln ln--thin" />
     <text class="lbl lbl--sm" x="730" y="530" text-anchor="middle">START</text>

     <g transform="translate(830 505)"><use href="#battery" /></g>
     <path d="M830 452 V492" class="ln ln--thin" />
     <text class="lbl lbl--sm" x="830" y="530" text-anchor="middle">EMERGENCY</text>`,
    [595, 330, 320, 215]
  )}

  <!-- inverter return to essential services -->
  <path d="M900 452 V330 H820" class="ln ln--dash" />
  <rect x="760" y="240" width="60" height="30" class="box" />
  <text class="lbl lbl--sm" x="790" y="259" text-anchor="middle">INV</text>
  <path d="M820 330 V255 H820" class="ln ln--dash" />
  <path d="M760 255 H700 V300" class="ln ln--dash" />
</svg>
`;

// -------------------------------------------------------------- hydraulic

export const hydraulicSvg = `
<svg viewBox="0 0 960 560" role="img" aria-labelledby="hydTitle hydDesc" xmlns="http://www.w3.org/2000/svg">
  <title id="hydTitle">Hydraulic power pack and services schematic</title>
  <desc id="hydDesc">A reservoir feeds two pumps through suction strainers: an electrically driven main pump and an engine power-take-off pump. Both discharge through a common pressure line protected by a relief valve returning to tank, with a gas accumulator smoothing demand. The pressure manifold supplies captive winches and furlers through hydraulic motors, and the lifting keel and steering through double-acting cylinders. Return flow passes through a cooler and a return filter back to the reservoir.</desc>
  <style>${STYLE}</style>
  ${defs}

  <!-- reservoir -->
  ${hot(
    'reservoir',
    `<path d="M60 470 V530 H200 V470" class="sym" />
     <path d="M60 486 H200" class="ln ln--thin" />
     <text class="lbl" x="130" y="548" text-anchor="middle">RESERVOIR 400 L</text>`,
    [55, 462, 150, 92]
  )}

  <!-- suction and pumps -->
  <path d="M95 470 V400" class="ln" />
  <g transform="translate(95 386)"><use href="#filter" /></g>
  <path d="M95 372 V300" class="ln" />

  ${hot(
    'pumps',
    `<g transform="translate(95 286)"><use href="#pump" /></g>
     ${machine(95, 232, 'M', '', '')}
     <path d="M95 247 V272" class="ln ln--thin" />
     <text class="lbl lbl--sm" x="95" y="205" text-anchor="middle">37 kW</text>
     <path d="M95 272 V272" class="ln" />

     <path d="M165 470 V420" class="ln" />
     <g transform="translate(165 406)"><use href="#filter" /></g>
     <path d="M165 392 V330" class="ln" />
     <g transform="translate(165 316)"><use href="#pump" /></g>
     <rect x="130" y="248" width="70" height="30" class="box" />
     <text class="lbl lbl--sm" x="165" y="267" text-anchor="middle">ENGINE PTO</text>
     <path d="M165 278 V302" class="ln ln--thin" />`,
    [55, 195, 160, 290]
  )}

  <!-- common pressure line -->
  <path d="M95 272 V180 H760" class="ln" />
  <path d="M165 302 V210 H165" class="ln" />
  <path d="M165 210 H95" class="ln" />
  <text class="lbl lbl--key" x="250" y="170">PRESSURE 320 BAR</text>

  <!-- relief and accumulator -->
  ${hot(
    'relief',
    `<g transform="translate(300 232)"><use href="#relief" /></g>
     <path d="M300 180 V219" class="ln" />
     <path d="M300 245 V470" class="ln ln--return" />
     <text class="lbl lbl--sm" x="322" y="236">RELIEF</text>`,
    [275, 175, 80, 300]
  )}

  <g transform="translate(400 218)"><use href="#accum" /></g>
  <path d="M400 180 V201" class="ln" />
  <text class="lbl lbl--sm" x="420" y="222">ACCUMULATOR</text>

  <!-- manifold -->
  ${hot(
    'manifold',
    `<rect x="470" y="160" width="300" height="40" class="box" />
     <text class="lbl lbl--key" x="620" y="185" text-anchor="middle">PROPORTIONAL MANIFOLD</text>`,
    [465, 155, 310, 50]
  )}

  <!-- services -->
  ${hot(
    'winches',
    `<path d="M510 200 V266" class="ln" />
     <g transform="translate(510 280)"><use href="#hmotor" /></g>
     <text class="lbl" x="510" y="315" text-anchor="middle">WINCHES</text>
     <text class="lbl lbl--sm" x="510" y="329" text-anchor="middle">CAPTIVE</text>

     <path d="M600 200 V266" class="ln" />
     <g transform="translate(600 280)"><use href="#hmotor" /></g>
     <text class="lbl" x="600" y="315" text-anchor="middle">FURLERS</text>
     <text class="lbl lbl--sm" x="600" y="329" text-anchor="middle">IN-BOOM</text>`,
    [470, 195, 180, 145]
  )}

  ${hot(
    'keel-ram',
    `<path d="M700 200 V262" class="ln" />
     <rect x="660" y="262" width="80" height="34" class="sym" />
     <path d="M700 262 V296" class="ln ln--thin" />
     <path d="M700 279 H770" class="sym" />
     <rect x="694" y="264" width="12" height="30" class="sym--fill" />
     <text class="lbl" x="706" y="320" text-anchor="middle">KEEL RAM</text>
     <text class="lbl lbl--sm" x="706" y="334" text-anchor="middle">DOUBLE ACTING</text>`,
    [655, 195, 130, 150]
  )}

  <path d="M760 200 V240 H860 V262" class="ln" />
  <rect x="820" y="262" width="80" height="34" class="sym" />
  <path d="M860 262 V296" class="ln ln--thin" />
  <rect x="854" y="264" width="12" height="30" class="sym--fill" />
  <text class="lbl" x="860" y="320" text-anchor="middle">STEERING</text>

  <!-- return circuit -->
  <path d="M510 294 V380 H860 V340" class="ln ln--return" />
  <path d="M600 294 V380" class="ln ln--return" />
  <path d="M700 296 V380" class="ln ln--return" />
  ${hot(
    'return',
    `<g transform="translate(470 400)"><use href="#cooler" /></g>
     <text class="lbl lbl--sm" x="470" y="428" text-anchor="middle">COOLER</text>
     <path d="M510 380 H483" class="ln ln--return" />
     <path d="M457 400 H340" class="ln ln--return" />
     <path d="M510 380 V400 H483" class="ln ln--return" />
     <g transform="translate(326 400)"><use href="#filter" /></g>
     <text class="lbl lbl--sm" x="326" y="430" text-anchor="middle">RETURN FILTER</text>
     <path d="M314 400 H200 V470" class="ln ln--return" />`,
    [190, 375, 320, 65]
  )}
</svg>
`;

// ------------------------------------------------------------- mechanical

export const mechanicalSvg = `
<svg viewBox="0 0 960 560" role="img" aria-labelledby="mechTitle mechDesc" xmlns="http://www.w3.org/2000/svg">
  <title id="mechTitle">Propulsion, cooling, fuel and fresh water schematic</title>
  <desc id="mechDesc">A main engine drives a gearbox, shaft and propeller. Raw water is drawn through a seacock and strainer by an engine-driven pump, passes through the heat exchanger and gearbox cooler, and is injected into the wet exhaust. A closed fresh water jacket circuit carries engine heat to the same exchanger through a header tank and thermostat. Fuel passes from the tanks through a transfer pump, water-separating pre-filters and a fine filter to the engine, with a return to tank. A reverse osmosis watermaker takes a separate raw water feed through a high pressure pump and membranes to the fresh water tank.</desc>
  <style>${STYLE}</style>
  ${defs}

  <!-- propulsion train -->
  ${hot(
    'propulsion',
    `<rect x="300" y="60" width="150" height="90" class="box" />
     <text class="lbl lbl--key" x="375" y="98" text-anchor="middle">MAIN ENGINE</text>
     <text class="lbl lbl--sm" x="375" y="116" text-anchor="middle">440 kW DIESEL</text>
     <rect x="470" y="88" width="70" height="40" class="box" />
     <text class="lbl lbl--sm" x="505" y="112" text-anchor="middle">GEARBOX</text>
     <path d="M540 108 H660" class="ln" stroke-width="3" />
     <path d="M660 88 L690 108 L660 128 Z" class="sym--fill" />
     <text class="lbl lbl--sm" x="600" y="98" text-anchor="middle">SHAFT</text>
     <text class="lbl lbl--sm" x="676" y="146" text-anchor="middle">PROP</text>`,
    [295, 55, 400, 100]
  )}

  <!-- raw water circuit -->
  ${hot(
    'raw-water',
    `<path d="M70 470 V440" class="ln" />
     <path d="M58 470 H82" class="sym" />
     <text class="lbl lbl--sm" x="70" y="490" text-anchor="middle">SEACOCK</text>
     <g transform="translate(70 424)"><use href="#filter" /></g>
     <text class="lbl lbl--sm" x="70" y="398" text-anchor="middle">STRAINER</text>
     <path d="M70 410 V330" class="ln" />
     <g transform="translate(70 316)"><use href="#pump" /></g>
     <path d="M70 302 V240 H190" class="ln" />
     <g transform="translate(204 240)"><use href="#cooler" /></g>
     <text class="lbl lbl--sm" x="204" y="212" text-anchor="middle">HEAT EXCH</text>
     <path d="M218 240 H300" class="ln" />
     <path d="M300 240 V190 H375 V150" class="ln" />
     <text class="lbl lbl--sm" x="330" y="182">TO WET EXHAUST</text>`,
    [50, 200, 300, 300]
  )}

  <!-- fresh water jacket -->
  ${hot(
    'jacket',
    `<path d="M300 150 V200 H240" class="ln ln--thin" />
     <path d="M204 226 V200" class="ln ln--thin" />
     <rect x="248" y="34" width="66" height="26" class="box" />
     <text class="lbl lbl--sm" x="281" y="52" text-anchor="middle">HEADER</text>
     <path d="M281 60 V60 M281 60 V60" class="ln ln--thin" />
     <path d="M314 47 H400 V60" class="ln ln--thin" />
     <path d="M190 240 V120 H300" class="ln ln--thin" />
     <text class="lbl lbl--sm" x="196" y="112">JACKET RETURN</text>`,
    [185, 30, 230, 220]
  )}

  <!-- fuel -->
  ${hot(
    'fuel',
    `<path d="M760 470 V530 H900 V470" class="sym" />
     <text class="lbl" x="830" y="548" text-anchor="middle">FUEL 6 000 L</text>
     <path d="M790 470 V430" class="ln" />
     <g transform="translate(790 416)"><use href="#pump" /></g>
     <path d="M790 402 V370" class="ln" />
     <g transform="translate(790 356)"><use href="#filter" /></g>
     <text class="lbl lbl--sm" x="812" y="360">SEPARATOR</text>
     <path d="M790 342 V310" class="ln" />
     <g transform="translate(790 296)"><use href="#filter" /></g>
     <text class="lbl lbl--sm" x="812" y="300">FINE 2&#181;m</text>
     <path d="M790 282 V200 H450 V130" class="ln" />
     <path d="M430 150 V420 H870 V470" class="ln ln--return" />
     <text class="lbl lbl--sm" x="700" y="412">RETURN</text>`,
    [420, 190, 490, 360]
  )}

  <!-- watermaker -->
  ${hot(
    'watermaker',
    `<path d="M70 302 V270 H120" class="ln ln--dash" />
     <g transform="translate(134 270)"><use href="#pump" /></g>
     <text class="lbl lbl--sm" x="134" y="244" text-anchor="middle">HP 60 BAR</text>
     <rect x="160" y="330" width="150" height="34" class="box" />
     <text class="lbl lbl--sm" x="235" y="352" text-anchor="middle">RO MEMBRANES</text>
     <path d="M134 284 V347 H160" class="ln ln--dash" />
     <path d="M310 347 H400 V400" class="ln ln--dash" />
     <path d="M340 400 V460 H480 V400" class="sym" />
     <text class="lbl lbl--sm" x="410" y="480" text-anchor="middle">FRESH WATER</text>`,
    [110, 238, 380, 250]
  )}
</svg>
`;

/**
 * Case notes keyed to the hotspot ids above. These are the part that actually
 * converts -- the schematic buys attention, the fault-finding story is the
 * evidence. Placeholders are marked so they are obvious to fill in.
 */
export const SYSTEMS = [
  {
    id: 'electrical',
    label: 'Electrical',
    svg: electricalSvg,
    scale: '400 V 3PH 50 Hz / 230 V / 24 V DC',
    standard: 'Drawn to IEC 60617 single-line convention',
    intro:
      'The degree is in electrical and electronic engineering, and it is the system I am asked about first. Generation and distribution, protection discrimination, and DC reliability are where a sailing yacht either works or does not.',
    notes: [
      {
        id: 'msb',
        title: 'Nuisance tripping under load transfer',
        meta: 'SY Visione / sole engineer',
        body:
          'Placeholder for a real case: what the symptom was, how you isolated it, what the root cause turned out to be, and what changed afterwards. Keep the numbers in -- currents, settings, part numbers.',
        facts: { Symptom: 'To fill in', Method: 'To fill in', Cause: 'To fill in', Outcome: 'To fill in' },
      },
      {
        id: 'dc',
        title: 'DC bus reliability and battery management',
        meta: 'House, start and emergency banks',
        body:
          'Placeholder: charge regime, monitoring, how you proved capacity rather than trusting a state-of-charge display, and what you changed.',
        facts: { Scope: 'To fill in', Method: 'To fill in', Outcome: 'To fill in' },
      },
      {
        id: 'shore',
        title: 'Shore connection and galvanic isolation',
        meta: 'Marina and yard periods',
        body:
          'Placeholder: isolation transformer, earth arrangements, and how you verified there was no galvanic path back through the shore earth.',
        facts: { Scope: 'To fill in', Outcome: 'To fill in' },
      },
    ],
  },
  {
    id: 'hydraulic',
    label: 'Hydraulic',
    svg: hydraulicSvg,
    scale: '320 bar / captive winches, furlers, lifting keel, steering',
    standard: 'Drawn to ISO 1219 symbols',
    intro:
      'On a sloop this size every sail-handling load is hydraulic. The power pack is the single point whose failure stops the boat sailing, so it gets the most attention in planned maintenance.',
    notes: [
      {
        id: 'pumps',
        title: 'Power pack: electric and PTO pump changeover',
        meta: 'Redundancy under sail',
        body:
          'Placeholder: how the two pumps share the circuit, the changeover procedure, and what you learned running it in anger.',
        facts: { Scope: 'To fill in', Method: 'To fill in', Outcome: 'To fill in' },
      },
      {
        id: 'keel-ram',
        title: 'Lifting keel ram: seal service and position sensing',
        meta: 'Scheduled and unscheduled work',
        body:
          'Placeholder: the job, the tooling, the safety case for working on a suspended keel, and how position feedback was proved after reassembly.',
        facts: { Scope: 'To fill in', Cause: 'To fill in', Outcome: 'To fill in' },
      },
      {
        id: 'return',
        title: 'Oil condition, filtration and cooling',
        meta: 'Planned maintenance',
        body: 'Placeholder: sampling regime, filter differential monitoring, oil temperature limits and what drove changes to the interval.',
        facts: { Interval: 'To fill in', Outcome: 'To fill in' },
      },
    ],
  },
  {
    id: 'mechanical',
    label: 'Mechanical & Maintenance',
    svg: mechanicalSvg,
    scale: 'Propulsion, raw and fresh water cooling, fuel, watermaker',
    standard: 'Process and instrumentation, simplified',
    intro:
      'AEC 1 and 2 plus the engineering degree cover both ends of this: the mechanical work itself, and the instrumentation and control that tells you whether it is going wrong before it does.',
    notes: [
      {
        id: 'raw-water',
        title: 'Raw water circuit: the failure that hides',
        meta: 'Overheat diagnosis',
        body:
          'Placeholder: impeller, strainer, exchanger fouling, and the diagnostic order you work through so you find the actual restriction rather than replacing parts.',
        facts: { Symptom: 'To fill in', Method: 'To fill in', Cause: 'To fill in' },
      },
      {
        id: 'fuel',
        title: 'Fuel cleanliness and polishing',
        meta: 'Long passages',
        body: 'Placeholder: separator service, water detection, tank management on passage, and what a bad bunker taught you.',
        facts: { Scope: 'To fill in', Outcome: 'To fill in' },
      },
      {
        id: 'watermaker',
        title: 'Watermaker: membranes, pickling and product quality',
        meta: 'Planned maintenance',
        body: 'Placeholder: production rates, TDS monitoring, flush and pickle regime, and how you extended membrane life.',
        facts: { Interval: 'To fill in', Outcome: 'To fill in' },
      },
    ],
  },
];
