/**
 * Monotone cubic interpolation (Fritsch-Carlson).
 *
 * Hull curves are defined as tables of control points and sampled densely to
 * build geometry. A natural cubic spline would overshoot between widely spaced
 * points -- on a beam curve that means a hull wider than its own maximum beam,
 * and on the rocker line it means a bump in what should be a fair run. The
 * Fritsch-Carlson tangent limiter guarantees the interpolant stays monotone
 * between successive points, so the surface stays fair.
 */

/**
 * Build an interpolating function from control points.
 * @param {[number, number][]} points - [x, y] pairs, ascending in x.
 * @returns {(x: number) => number}
 */
export function monotoneCurve(points) {
  const pts = [...points].sort((a, b) => a[0] - b[0]);
  const n = pts.length;
  if (n === 0) throw new Error('monotoneCurve: no control points');
  if (n === 1) return () => pts[0][1];

  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);

  // Secant slopes between successive points.
  const dx = [];
  const dy = [];
  const slope = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = xs[i + 1] - xs[i];
    if (dx[i] <= 0) throw new Error('monotoneCurve: control points must be strictly ascending in x');
    dy[i] = ys[i + 1] - ys[i];
    slope[i] = dy[i] / dx[i];
  }

  // Initial tangents: average of adjacent secants, one-sided at the ends.
  const tangent = new Array(n);
  tangent[0] = slope[0];
  tangent[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (slope[i - 1] * slope[i] <= 0) {
      tangent[i] = 0; // local extremum: flatten to avoid overshoot
    } else {
      tangent[i] = (slope[i - 1] + slope[i]) / 2;
    }
  }

  // Fritsch-Carlson limiter: clamp tangents into the monotone region.
  for (let i = 0; i < n - 1; i++) {
    if (slope[i] === 0) {
      tangent[i] = 0;
      tangent[i + 1] = 0;
      continue;
    }
    const a = tangent[i] / slope[i];
    const b = tangent[i + 1] / slope[i];
    const s = a * a + b * b;
    if (s > 9) {
      const scale = 3 / Math.sqrt(s);
      tangent[i] = scale * a * slope[i];
      tangent[i + 1] = scale * b * slope[i];
    }
  }

  return function sample(x) {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];

    // Binary search for the containing interval.
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] > x) hi = mid;
      else lo = mid;
    }

    const h = dx[lo];
    const t = (x - xs[lo]) / h;
    const t2 = t * t;
    const t3 = t2 * t;

    // Hermite basis.
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;

    return h00 * ys[lo] + h10 * h * tangent[lo] + h01 * ys[lo + 1] + h11 * h * tangent[lo + 1];
  };
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export const lerp = (a, b, t) => a + (b - a) * t;

export const smoothstep = (t) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};

/** Remap v from [inA, inB] to [outA, outB], clamped at both ends. */
export function remap(v, inA, inB, outA, outB) {
  if (inB === inA) return outA;
  return lerp(outA, outB, clamp((v - inA) / (inB - inA), 0, 1));
}

/** Remap with smoothstep easing -- the workhorse for scroll choreography. */
export function remapSmooth(v, inA, inB, outA, outB) {
  if (inB === inA) return outA;
  return lerp(outA, outB, smoothstep((v - inA) / (inB - inA)));
}
