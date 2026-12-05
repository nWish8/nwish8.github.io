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

    return {
      x,
      y,
      vx,
      vy,
      r: rand(0.8, 1.7),
      // Start already lit on first load so the page does not open empty.
      age: spawnOnEdge ? 0 : FADE_IN,
      glow: Math.random() < 0.18,
    };
  }

  function populate() {
    const area = w * h;
    link = clamp(Math.min(w, h) * 0.2, 110, 180);

    stars = Array.from({ length: Math.round(clamp(area / 2600, 80, 650)) }, () => ({
      x: rand(0, w),
      y: rand(0, h),
      r: Math.random() < 0.9 ? 0.6 : 1.1,
      base: rand(0.08, 0.45),
      phase: rand(0, TAU),
      rate: rand(0.3, 1.4),
    }));

    nodes = Array.from({ length: Math.round(clamp(area / 15000, 24, 110)) }, () => makeNode(false));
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
    ctx.fillStyle = '#ffffff';
    for (const s of stars) {
      ctx.globalAlpha = s.base * (0.55 + 0.45 * Math.sin(t * s.rate + s.phase));
      ctx.fillRect(s.x, s.y, s.r, s.r);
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
        const k = 1 - Math.sqrt(d2) / link;
        const al = k * k * 0.32 * Math.min(alpha(a), alpha(b));
        if (al < 0.01) continue;
        linkCount++;
        ctx.globalAlpha = al;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }

    // Ground station: the pointer links to nodes near it.
    if (pointer.active) {
      const reach = link * 1.25;
      ctx.strokeStyle = 'rgb(230, 238, 255)';
      for (const n of nodes) {
        const d = Math.hypot(n.x - pointer.x, n.y - pointer.y);
        if (d > reach) continue;
        const k = 1 - d / reach;
        ctx.globalAlpha = k * k * 0.45 * alpha(n);
        ctx.beginPath();
        ctx.moveTo(pointer.x, pointer.y);
        ctx.lineTo(n.x, n.y);
        ctx.stroke();
      }
    }

    // Nodes
    for (const n of nodes) {
      const al = alpha(n);
      if (n.glow) {
        ctx.globalAlpha = 0.12 * al;
        ctx.fillStyle = 'rgb(170, 200, 255)';
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r * 4, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 0.75 * al;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r, 0, TAU);
      ctx.fill();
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
