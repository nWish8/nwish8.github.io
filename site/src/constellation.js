/**
 * Drifting constellation for the page background.
 *
 * Three layers, back to front:
 *
 *   stars   faint fixed points that twinkle and creep very slowly
 *   nodes   brighter points travelling in two "shells", each shell on its own
 *           heading, so the two sets cross each other like orbital planes
 *   links   a line between any two nodes closer than LINK px, faded by
 *           distance, so connections form and break on their own as the
 *           shells pass through each other
 *
 * Every so often a pulse runs along a live link. The pointer acts as a ground
 * station and links to nodes near it.
 *
 * Plain 2D canvas, no libraries. With prefers-reduced-motion it draws a single
 * still frame and never animates.
 */

const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Two crossing shells. Heading in degrees (0 = rightward), speed in px/s. */
const SHELLS = [
  { heading: -14, spread: 6, speed: [7, 15] },
  { heading: 198, spread: 6, speed: [5, 11] },
];

const FADE_IN = 2.5; // seconds for a new node to reach full brightness

/**
 * A small irregular polygon: 4 to 7 corners, each at a jittered angle and a
 * jittered distance from the centre, so no two stars share an outline. Built
 * once per star as flat [x0, y0, x1, y1, ...] offsets; drawing just adds the
 * star's position. Drawn as lines only, no fill: the full outline plus a
 * few internal lines (see MAX_DIAGONALS), chosen at random per shape.
 *
 * Returns { pts, edges }, where edges is a flat list of corner-index pairs.
 */
const MAX_DIAGONALS = 2;

function makeShape(radius) {
  const sides = 4 + ((Math.random() * 4) | 0);
  const step = TAU / sides;
  const turn = Math.random() * TAU;
  const pts = new Float32Array(sides * 2);
  for (let i = 0; i < sides; i++) {
    const a = turn + i * step + rand(-0.35, 0.35) * step;
    const r = radius * rand(0.5, 1.15);
    pts[i * 2] = Math.cos(a) * r;
    pts[i * 2 + 1] = Math.sin(a) * r;
  }

  const edges = [];
  // Outline: every corner to the next.
  for (let i = 0; i < sides; i++) edges.push(i, (i + 1) % sides);
  // Internal lines: a random handful of the diagonals, never all of them, so
  // shapes with many corners do not fill up with lines.
  const diagonals = [];
  for (let i = 0; i < sides; i++) {
    for (let j = i + 2; j < sides; j++) {
      if (i === 0 && j === sides - 1) continue; // that pair is an outline edge
      diagonals.push([i, j]);
    }
  }
  for (let k = diagonals.length - 1; k > 0; k--) {
    const m = (Math.random() * (k + 1)) | 0;
    [diagonals[k], diagonals[m]] = [diagonals[m], diagonals[k]];
  }
  const count = Math.min(diagonals.length, 1 + ((Math.random() * MAX_DIAGONALS) | 0));
  for (let k = 0; k < count; k++) edges.push(...diagonals[k]);

  return { pts, edges: Uint8Array.from(edges) };
}

function strokeShape(ctx, x, y, { pts, edges }) {
  ctx.beginPath();
  for (let e = 0; e < edges.length; e += 2) {
    const i = edges[e] * 2;
    const j = edges[e + 1] * 2;
    ctx.moveTo(x + pts[i], y + pts[i + 1]);
    ctx.lineTo(x + pts[j], y + pts[j + 1]);
  }
  ctx.stroke();
}

/** Each shape is somewhere between its base size and this many times bigger. */
const SIZE_SPREAD = 1.7;
const sized = (base) => base * rand(1, SIZE_SPREAD);

const MARGIN = 60; // px outside the viewport before a node is recycled

export function createConstellation(canvas, { onStats } = {}) {
  const ctx = canvas.getContext('2d');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  let w = 0;
  let h = 0;
  let link = 140;
  let stars = [];
  let nodes = [];
  let pulses = [];
  let raf = 0;
  let last = 0;
  let pulseClock = 0;
  let statsClock = 0;
  let linkCount = 0;

  const pointer = { x: 0, y: 0, active: false };

  /* ------------------------------------------------------------ population */

  function makeNode(spawnOnEdge) {
    const shell = SHELLS[Math.random() < 0.55 ? 0 : 1];
    const angle = (shell.heading + rand(-shell.spread, shell.spread)) * (Math.PI / 180);
    const speed = rand(...shell.speed);
    const vx = Math.cos(angle) * speed;
    const vy = Math.sin(angle) * speed;

    let x = rand(0, w);
    let y = rand(0, h);
    if (spawnOnEdge) {
      // Enter from the edge the node is travelling away from.
      if (Math.abs(vx) > Math.abs(vy)) x = vx > 0 ? -MARGIN : w + MARGIN;
      else y = vy > 0 ? -MARGIN : h + MARGIN;
    }

    const r = sized(rand(3.5, 6));
    return {
      x,
      y,
      vx,
      vy,
      r,
      shape: makeShape(r),
      // Start already lit on first load so the page does not open empty.
      age: spawnOnEdge ? 0 : FADE_IN,
    };
  }

  function populate() {
    const area = w * h;
    link = clamp(Math.min(w, h) * 0.2, 110, 180);

    stars = Array.from({ length: Math.round(clamp(area / 5200, 40, 325)) }, () => ({
      x: rand(0, w),
      y: rand(0, h),
      shape: makeShape(sized(Math.random() < 0.88 ? rand(2, 3.5) : rand(3.8, 5.5))),
      base: rand(0.12, 0.55),
      phase: rand(0, TAU),
      rate: rand(0.3, 1.4),
    }));

    nodes = Array.from({ length: Math.round(clamp(area / 30000, 12, 55)) }, () => makeNode(false));
    pulses = [];
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    populate();
    if (reduceMotion) draw(0);
  }

  /* ---------------------------------------------------------------- update */

  function step(dt) {
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      n.x += n.vx * dt;
      n.y += n.vy * dt;
      n.age += dt;
      if (n.x < -MARGIN * 1.5 || n.x > w + MARGIN * 1.5 || n.y < -MARGIN * 1.5 || n.y > h + MARGIN * 1.5) {
        nodes[i] = makeNode(true);
      }
    }

    // Stars creep with the dominant shell, much slower: a hint of parallax.
    const sx = Math.cos(SHELLS[0].heading * (Math.PI / 180)) * 0.8 * dt;
    const sy = Math.sin(SHELLS[0].heading * (Math.PI / 180)) * 0.8 * dt;
    for (const s of stars) {
      s.x += sx;
      s.y += sy;
      if (s.x > w) s.x -= w;
      if (s.y < 0) s.y += h;
    }

    // Pulses: advance, and drop any whose link has broken.
    pulses = pulses.filter((p) => {
      p.t += dt / p.duration;
      return p.t < 1 && dist(p.a, p.b) < link;
    });

    pulseClock -= dt;
    if (pulseClock <= 0) {
      pulseClock = rand(0.6, 1.6);
      spawnPulse();
    }

    statsClock -= dt;
    if (statsClock <= 0 && onStats) {
      statsClock = 0.4;
      onStats({ nodes: nodes.length, links: linkCount });
    }
  }

  function spawnPulse() {
    // Try a few random pairs rather than scanning the whole set.
    for (let tries = 0; tries < 30; tries++) {
      const a = nodes[(Math.random() * nodes.length) | 0];
      const b = nodes[(Math.random() * nodes.length) | 0];
      if (a !== b && dist(a, b) < link * 0.8 && alpha(a) > 0.8 && alpha(b) > 0.8) {
        pulses.push({ a, b, t: 0, duration: rand(1.1, 1.9) });
        return;
      }
    }
  }

  /* ------------------------------------------------------------------ draw */

  function draw(t) {
    ctx.clearRect(0, 0, w, h);

    // Stars
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 0.8;
    ctx.lineJoin = 'miter';
    ctx.miterLimit = 2; // keeps sharp corners from spiking out
    for (const s of stars) {
      ctx.globalAlpha = s.base * (0.55 + 0.45 * Math.sin(t * s.rate + s.phase));
      strokeShape(ctx, s.x, s.y, s.shape);
    }

    // Links
    ctx.lineWidth = 0.7;
    ctx.strokeStyle = 'rgb(190, 210, 255)';
    linkCount = 0;
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > link * link) continue;
        const d = Math.sqrt(d2);
        const k = 1 - d / link;
        const al = k * k * 0.32 * Math.min(alpha(a), alpha(b));
        if (al < 0.01 || d <= a.r + b.r) continue;
        linkCount++;
        const ux = dx / d;
        const uy = dy / d;
        ctx.globalAlpha = al;
        ctx.beginPath();
        ctx.moveTo(a.x - ux * a.r, a.y - uy * a.r);
        ctx.lineTo(b.x + ux * b.r, b.y + uy * b.r);
        ctx.stroke();
      }
    }

    // Ground station: the pointer links to every corner of each node near it.
    if (pointer.active) {
      const reach = link * 1.25;
      ctx.strokeStyle = 'rgb(230, 238, 255)';
      for (const n of nodes) {
        const d = Math.hypot(n.x - pointer.x, n.y - pointer.y);
        if (d > reach || d <= n.r) continue;
        const k = 1 - d / reach;
        ctx.globalAlpha = k * k * 0.45 * alpha(n);
        ctx.beginPath();
        const pts = n.shape.pts;
        for (let i = 0; i < pts.length; i += 2) {
          ctx.moveTo(pointer.x, pointer.y);
          ctx.lineTo(n.x + pts[i], n.y + pts[i + 1]);
        }
        ctx.stroke();
      }
    }

    // Nodes
    for (const n of nodes) {
      ctx.globalAlpha = 0.85 * alpha(n);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      strokeShape(ctx, n.x, n.y, n.shape);
    }

    // Pulses
    for (const p of pulses) {
      const x = p.a.x + (p.b.x - p.a.x) * p.t;
      const y = p.a.y + (p.b.y - p.a.y) * p.t;
      const fade = Math.sin(p.t * Math.PI);
      ctx.globalAlpha = 0.25 * fade;
      ctx.fillStyle = 'rgb(170, 200, 255)';
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 0.9 * fade;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x, y, 1.2, 0, TAU);
      ctx.fill();
    }

    ctx.globalAlpha = 1;
  }

  /* ------------------------------------------------------------------ loop */

  function frame(now) {
    // Clamp the step so returning to a background tab does not teleport nodes.
    const dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
    last = now;
    step(dt);
    draw(now / 1000);
    raf = requestAnimationFrame(frame);
  }

  /* ----------------------------------------------------------------- wiring */

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resize, 150);
  });

  if (!reduceMotion) {
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
    });
    document.addEventListener('pointerleave', () => (pointer.active = false));
  }

  resize();
  if (!reduceMotion) raf = requestAnimationFrame(frame);
  else onStats?.({ nodes: nodes.length, links: linkCount });

  return {
    destroy() {
      cancelAnimationFrame(raf);
    },
  };
}

function alpha(n) {
  return Math.min(n.age / FADE_IN, 1);
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
