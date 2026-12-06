/**
 * Looking round the boat: drag to orbit, pinch (or Ctrl + wheel, or the wheel
 * alone in full screen) to move in and out, arrow keys and + / - when the
 * window has focus. On a phone only sideways swipes turn the view, so an
 * upward swipe still scrolls the page. Left alone for a while, the view drifts
 * slowly round her, as a camera boat would.
 *
 * Angles in degrees: azimuth 0 = ahead of the boat, -90 = her port beam;
 * elevation above the horizontal.
 */

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function createControls(el, { az = -112, el: elev = 6, dist = 82, onChange, onHint } = {}) {
  const state = { az, el: elev, dist };
  const vel = { az: 0, el: 0 };
  const limits = { dist: [34, 240], el: [-4, 38] }; // below 0: looking up at her from near the water
  let enabled = true;
  let idle = 0;
  const pointers = new Map();
  let pinch = 0;
  let dragging = false;
  let horizontalLock = null; // touch: decided on the first move

  const changed = () => {
    idle = 0;
    onChange?.();
  };

  function down(e) {
    if (!enabled) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
    dragging = true;
    horizontalLock = e.pointerType === 'touch' ? null : true;
    vel.az = vel.el = 0;
  }

  function move(e) {
    const p = pointers.get(e.pointerId);
    if (!p || !enabled) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch > 0) state.dist = clamp((state.dist * pinch) / d, ...limits.dist);
      pinch = d;
      changed();
      return;
    }
    if (horizontalLock === null) {
      const tx = Math.abs(e.clientX - p.x0);
      const ty = Math.abs(e.clientY - p.y0);
      if (tx + ty < 6) return;
      horizontalLock = tx > ty;
      if (horizontalLock) el.setPointerCapture?.(e.pointerId);
    }
    if (!horizontalLock) return;
    if (e.pointerType !== 'touch') el.setPointerCapture?.(e.pointerId);
    const k = 0.28;
    vel.az = dx * k;
    state.az += dx * k;
    if (e.pointerType !== 'touch') {
      vel.el = dy * 0.18;
      state.el = clamp(state.el + dy * 0.18, ...limits.el);
    }
    el.classList.add('is-dragging');
    changed();
  }

  function up(e) {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = 0;
    if (pointers.size === 0) {
      dragging = false;
      el.classList.remove('is-dragging');
    }
  }

  function wheel(e) {
    if (!enabled) return;
    if (!(e.ctrlKey || document.fullscreenElement)) {
      onHint?.();
      return;
    }
    e.preventDefault();
    state.dist = clamp(state.dist * Math.exp(e.deltaY * 0.0015), ...limits.dist);
    changed();
  }

  function key(e) {
    if (!enabled) return false;
    const step = e.shiftKey ? 12 : 5;
    switch (e.key) {
      case 'ArrowLeft':
        state.az -= step;
        break;
      case 'ArrowRight':
        state.az += step;
        break;
      case 'ArrowUp':
        state.el = clamp(state.el + step * 0.6, ...limits.el);
        break;
      case 'ArrowDown':
        state.el = clamp(state.el - step * 0.6, ...limits.el);
        break;
      case '+':
      case '=':
        state.dist = clamp(state.dist * 0.88, ...limits.dist);
        break;
      case '-':
      case '_':
        state.dist = clamp(state.dist / 0.88, ...limits.dist);
        break;
      default:
        return false;
    }
    e.preventDefault();
    changed();
    return true;
  }

  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', wheel, { passive: false });

  return {
    state,
    key,
    get dragging() {
      return dragging;
    },
    setEnabled(on) {
      enabled = on;
      if (!on) {
        pointers.clear();
        dragging = false;
        el.classList.remove('is-dragging');
      }
    },
    /** Inertia after a drag, and the slow drift when left alone. */
    update(dt, drift = true) {
      if (!dragging) {
        const decay = Math.exp(-dt * 4);
        state.az += vel.az * (1 - decay) * 3;
        state.el = clamp(state.el + vel.el * (1 - decay) * 3, ...limits.el);
        vel.az *= decay;
        vel.el *= decay;
        idle += dt;
        if (drift && idle > 6) state.az += dt * 1.6 * Math.min(1, (idle - 6) / 4);
      }
    },
  };
}
