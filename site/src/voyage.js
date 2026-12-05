/**
 * The yacht's Atlantic circuit, as plain data and arithmetic (no three.js), so
 * the page's leg readout has one definition to read from.
 *
 * Out:  Palma → Strait of Gibraltar → Las Palmas → St Maarten (trade-wind run)
 * Back: St Maarten → Bermuda → Azores → Strait of Gibraltar → Palma
 *
 * COURSE lists the ports (where a leg ends) and, between them, unnamed shaping
 * points that keep the line at sea: round the Spanish coast and through the
 * Strait. Distances are great-circle nautical miles along the drawn line.
 */

const DEG = Math.PI / 180;
const NM_PER_RADIAN = 3440.065; // mean Earth radius in nautical miles

const PORTS = {
  palma: { name: 'Palma', lat: 39.55, lon: 2.63 },
  lasPalmas: { name: 'Las Palmas', lat: 28.13, lon: -15.42 },
  stMaarten: { name: 'St Maarten', lat: 18.03, lon: -63.08 },
  bermuda: { name: 'Bermuda', lat: 32.38, lon: -64.68 },
  azores: { name: 'Azores', lat: 38.53, lon: -28.62 }, // Horta, Faial
};

// Off Cabo de Palos, off Cabo de Gata, the Strait, just west of the Strait.
const STRAIT = [
  [37.5, -0.3],
  [36.6, -2.1],
  [35.95, -5.5],
  [35.85, -6.3],
];

const COURSE = ['palma', ...STRAIT, 'lasPalmas', 'stMaarten', 'bermuda', 'azores', ...[...STRAIT].reverse(), 'palma'];

/** Unit vector for (lat, lon), in the axes three.js's SphereGeometry uses. */
export function toUnit(lat, lon) {
  const la = lat * DEG;
  const lo = lon * DEG;
  return [Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo)];
}

export function toLatLon([x, y, z]) {
  return { lat: Math.asin(Math.max(-1, Math.min(1, y))) / DEG, lon: Math.atan2(-z, x) / DEG };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function slerp(a, b, t, omega) {
  const s = Math.sin(omega) || 1;
  const ka = Math.sin((1 - t) * omega) / s;
  const kb = Math.sin(t * omega) / s;
  return [a[0] * ka + b[0] * kb, a[1] * ka + b[1] * kb, a[2] * ka + b[2] * kb];
}

function build() {
  const way = COURSE.map((w) => (typeof w === 'string' ? { ...PORTS[w] } : { lat: w[0], lon: w[1] }));
  const points = [toUnit(way[0].lat, way[0].lon)];
  const nm = [0]; // distance along the course at each point
  const legs = [];
  let total = 0;
  let legStart = 0;
  let from = way[0];

  for (let i = 1; i < way.length; i++) {
    const a = toUnit(way[i - 1].lat, way[i - 1].lon);
    const b = toUnit(way[i].lat, way[i].lon);
    const omega = Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
    const steps = Math.max(2, Math.ceil(omega / (0.5 * DEG))); // a point every half degree
    for (let s = 1; s <= steps; s++) {
      points.push(slerp(a, b, s / steps, omega));
      nm.push(total + (omega * NM_PER_RADIAN * s) / steps);
    }
    total += omega * NM_PER_RADIAN;
    if (way[i].name) {
      legs.push({ from: from.name, to: way[i].name, startNm: legStart, nm: total - legStart });
      legStart = total;
      from = way[i];
    }
  }

  return { points, nm, legs, total, ports: Object.values(PORTS) };
}

export const VOYAGE = build();

/**
 * Where the boat is for a scroll progress q (0..1). Every leg gets an equal
 * share of the scroll, whatever its length, and eases in and out of port so
 * the boat seems to arrive.
 */
export function voyageAt(q) {
  const n = VOYAGE.legs.length;
  const x = Math.max(0, Math.min(1, q)) * n;
  const index = Math.min(n - 1, Math.floor(x));
  const f = x - index;
  const e = f * f * (3 - 2 * f);
  const leg = VOYAGE.legs[index];
  return { index, along: leg.startNm + e * leg.nm, legDone: e, arrived: q >= 1 };
}

/** Index of the last course point at or before a distance (nm) along it. */
export function pointIndexAt(along) {
  const { nm } = VOYAGE;
  let lo = 0;
  let hi = nm.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (nm[mid] <= along) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
