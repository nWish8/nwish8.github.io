/**
 * Device and preference probes.
 *
 * Deliberately free of any Three.js import. These decide *whether* to load the
 * 3D pipeline at all, so they must not be reachable only by first pulling in
 * the thing they might veto -- otherwise a reduced-motion visitor downloads
 * ~130 kB of renderer to be told it will not be used.
 */

/** Pick a quality tier from device signals, without benchmarking. */
export function detectQuality() {
  if (typeof navigator === 'undefined') return 'high';
  const cores = navigator.hardwareConcurrency || 4;
  const memory = navigator.deviceMemory || 4;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const narrow = window.innerWidth < 900;

  if (memory <= 3 || cores <= 3) return 'low';
  if (coarse || narrow) return 'medium';
  return 'high';
}

/** True when the visitor has asked for reduced motion. */
export function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Probe for a usable WebGL context before committing to the pipeline. */
export function webglAvailable() {
  try {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}
