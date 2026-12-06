/**
 * Entry point. Wires the constellation background, the 3D yacht window in the
 * first job, the top bar, scroll reveals and the contact lines. No framework:
 * every element it touches is already in index.html.
 */

import './css/fonts.css';
import './css/tokens.css';
import './css/main.css';
import { createConstellation } from './constellation.js';
import { VOYAGE } from './voyage.js';

// Split so the address is not sitting in the HTML for scrapers.
const CONTACT = {
  email: ['nick98w', 'gmail.com'],
  phone: ['+44 74', '9692', '1679'],
};

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ------------------------------------------------------------ constellation */

function mountSky() {
  const canvas = document.querySelector('#sky');
  const nodesOut = document.querySelector('#statNodes');
  const linksOut = document.querySelector('#statLinks');
  if (!canvas) return;

  const pad = (n) => String(n).padStart(3, '0');
  createConstellation(canvas, {
    onStats({ nodes, links }) {
      if (nodesOut) nodesOut.textContent = pad(nodes);
      if (linksOut) linksOut.textContent = pad(links);
    },
  });

  // Full strength over the hero, receding to a faint backdrop behind the
  // content so it never competes with text.
  let ticking = false;
  const update = () => {
    ticking = false;
    const p = Math.min(window.scrollY / (window.innerHeight * 0.9), 1);
    canvas.style.opacity = String(1 - p * 0.65);
  };
  window.addEventListener('scroll', () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(update);
    }
  }, { passive: true });
  update();
}

/* ---------------------------------------------------------------- decode */
/*
  The hero name arrives like a received signal: every letter cycles through
  random characters and locks in, left to right, in about a second.

  Each letter gets its own fixed-width slot, measured once the real font has
  loaded, so the line does not jitter as glyphs of different widths cycle.
*/

const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/<>#+=';
const DECODE = { delay: 200, stagger: 75, jitter: 140, tick: 45 };

async function mountDecode() {
  const title = document.querySelector('.hero__title');
  const words = [...document.querySelectorAll('[data-decode]')];
  if (!title || !words.length) return;
  if (reduceMotion) return; // CSS shows the name as-is

  await document.fonts.ready;

  // Split every word into one span per letter and lock each slot's width.
  const letters = [];
  for (const word of words) {
    const text = word.textContent.trim();
    word.textContent = '';
    for (const char of text) {
      const span = document.createElement('span');
      span.className = 'ch';
      span.textContent = char;
      word.append(span);
      letters.push({ span, char });
    }
  }
  for (const l of letters) l.span.style.width = `${l.span.getBoundingClientRect().width}px`;

  const start = performance.now();
  letters.forEach((l, i) => {
    l.lockAt = DECODE.delay + i * DECODE.stagger + Math.random() * DECODE.jitter;
    l.span.textContent = GLYPHS[(Math.random() * GLYPHS.length) | 0];
  });
  title.classList.add('is-decoding');

  let last = 0;
  const frame = (now) => {
    const t = now - start;
    const scramble = now - last >= DECODE.tick;
    if (scramble) last = now;
    let pending = 0;
    for (const l of letters) {
      if (l.done) continue;
      if (t >= l.lockAt) {
        l.span.textContent = l.char;
        l.done = true;
      } else {
        pending++;
        if (scramble) l.span.textContent = GLYPHS[(Math.random() * GLYPHS.length) | 0];
      }
    }
    if (pending) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/* -------------------------------------------------------------------- yacht */
/*
  The first job, with a live 3D window on the yacht (src/yacht/): at sea in
  two kinds of weather, or as a blueprint of her systems with the text for
  each one under the window. three.js (~160 kB) loads only when the window
  nears the screen; without WebGL the window is removed and the system
  panels all show as plain text.
*/

const nmText = (nm) => (Math.round(nm / 10) * 10).toLocaleString('en-GB');

// What the readout says for each weather: wind, sea (significant height),
// boat speed. Keep in step with the presets in yacht/weather.js.
const READOUT = {
  golden: 'Golden hour · wind 17 kn · sea 3 m · 11.5 kn',
  squall: 'Squall · wind 32 kn · sea 3.5 m · 14 kn',
};

function mountYacht() {
  const section = document.querySelector('#work');
  if (!section) return;

  // The circuit, leg by leg, from voyage.js.
  const legs = document.querySelector('#circuitLegs');
  if (legs) {
    VOYAGE.legs.forEach((leg, i) => {
      const row = document.createElement('li');
      row.innerHTML = `<span>${String(i + 1).padStart(2, '0')}</span>
        <span>${leg.from} → ${leg.to}</span>
        <span>${nmText(leg.nm)} nm</span>`;
      legs.append(row);
    });
  }
  const total = document.querySelector('#circuitTotal');
  if (total) total.textContent = nmText(VOYAGE.total);

  const viewer = document.querySelector('#yachtViewer');
  const stage = document.querySelector('#yachtStage');
  const canvas = document.querySelector('#yachtCanvas');
  const detail = document.querySelector('#yachtDetail');
  if (!viewer || !stage || !canvas) return;
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return; // panels stay as plain text
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  viewer.hidden = false;
  detail?.classList.add('is-tabbed');

  const panels = [...(detail?.querySelectorAll('[data-system]') ?? [])];
  const hint = document.querySelector('#yachtHint');
  // On a touchscreen only sideways swipes turn the view (see yacht/controls.js).
  if (hint && matchMedia('(pointer: coarse)').matches) hint.textContent = 'Swipe sideways to look around';
  const readout = document.querySelector('#yachtReadout');
  const pauseBtn = document.querySelector('#yachtPause');
  const fullBtn = document.querySelector('#yachtFull');
  let yacht = null;
  let hintTimer = 0;

  function show(state) {
    viewer.dataset.mode = state.mode;
    viewer.querySelectorAll('[data-mode]').forEach((b) => {
      if (b.tagName === 'BUTTON') b.setAttribute('aria-pressed', String(b.dataset.mode === state.mode));
    });
    viewer.querySelectorAll('.viewer__chips').forEach((g) => (g.hidden = g.dataset.for !== state.mode));
    viewer.querySelectorAll('[data-weather]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.weather === state.weather)));
    viewer.querySelectorAll('[data-system]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.system === (state.system || ''))));
    const id = state.mode === 'systems' ? state.system || '' : '';
    panels.forEach((p) => p.classList.toggle('is-active', p.dataset.system === id));
    if (readout) readout.textContent = state.mode === 'sail' ? READOUT[state.weather] : '';
    pauseBtn?.setAttribute('aria-pressed', String(state.paused));
    pauseBtn?.setAttribute('aria-label', state.paused ? 'Play' : 'Pause');
    viewer.classList.toggle('is-paused', state.paused);
  }
  show({ mode: 'sail', weather: 'golden', system: null, paused: reduceMotion });

  const flashHint = (text) => {
    if (!hint) return;
    hint.textContent = text;
    viewer.classList.add('show-hint');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => viewer.classList.remove('show-hint'), 1600);
  };

  viewer.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !yacht) return;
    if (b.dataset.weather) yacht.setWeather(b.dataset.weather);
    else if (b.dataset.system !== undefined && b.classList.contains('chip')) yacht.setSystem(b.dataset.system);
    else if (b.dataset.mode) yacht.setMode(b.dataset.mode);
    else if (b === pauseBtn) yacht.togglePause();
    else if (b === fullBtn) {
      if (document.fullscreenElement) document.exitFullscreen();
      else viewer.requestFullscreen?.().catch(() => {});
    }
  });

  stage.addEventListener('keydown', (e) => {
    if (!yacht) return;
    const order = ['golden', 'squall'];
    if (/^[1-2]$/.test(e.key)) {
      yacht.setMode('sail');
      yacht.setWeather(order[Number(e.key) - 1]);
    } else if (e.key === ' ') {
      e.preventDefault();
      yacht.togglePause();
    } else yacht.key(e);
  });

  stage.addEventListener('pointerdown', () => viewer.classList.add('has-dragged'), { once: true });

  // Load three.js and the scene only as the window comes near the screen.
  const io = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      import('./yacht/scene.js')
        .then(({ createYachtScene }) => {
          yacht = createYachtScene({
            canvas,
            viewer: stage,
            labelHost: document.querySelector('#yachtLabels'),
            reduceMotion,
            onHint: () => flashHint('Ctrl + scroll to zoom'),
            onState: show,
          });
          viewer.classList.add('is-ready');
          if (import.meta.env.DEV) window.__yacht = yacht;
        })
        .catch((err) => {
          // The module failed or WebGL gave out: carry on without the window.
          console.warn('Yacht scene unavailable:', err);
          viewer.remove();
          detail?.classList.remove('is-tabbed');
        });
    },
    { rootMargin: '600px 0px' }
  );
  io.observe(viewer);
}

/* -------------------------------------------------------------------- globe */
/*
  The Earth that the hero's horizon turns into (src/globe.js). three.js and the
  texture load after the page; the globe replaces the CSS horizon only once it
  has drawn, and without WebGL the horizon simply stays. With reduced motion
  there is no hand-over: the horizon stays and the globe just sits in its slot.
*/

function mountGlobe() {
  const canvas = document.querySelector('#globe');
  const slot = document.querySelector('#globeSlot');
  const hero = document.querySelector('.hero');
  const horizon = document.querySelector('.horizon');
  if (!canvas || !slot || !hero || !horizon) return;
  import('./globe.js')
    .then(({ createGlobe }) =>
      createGlobe({
        canvas,
        hero,
        horizon,
        slot,
        reduceMotion,
        onReady() {
          if (!reduceMotion) document.documentElement.classList.add('has-globe');
        },
      })
    )
    .catch((err) => {
      console.warn('Globe unavailable:', err);
      canvas.remove();
    });
}

/* ------------------------------------------------------------------- topbar */

function mountTopbar() {
  const bar = document.querySelector('#topbar');
  if (!bar) return;
  const update = () => bar.classList.toggle('is-solid', window.scrollY > 40);
  window.addEventListener('scroll', update, { passive: true });
  update();
}

/* ------------------------------------------------------------------ reveals */

function mountReveals() {
  const items = document.querySelectorAll('[data-reveal], [data-slide]');
  if (reduceMotion || !('IntersectionObserver' in window)) {
    items.forEach((el) => el.classList.add('is-in'));
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-in');
        io.unobserve(entry.target);
      }
    },
    { rootMargin: '0px 0px -10% 0px', threshold: 0.12 }
  );
  items.forEach((el) => io.observe(el));
}

/* ------------------------------------------------------------------ contact */

function mountContact() {
  const host = document.querySelector('#contactLines');
  if (host) {
    const email = `${CONTACT.email[0]}@${CONTACT.email[1]}`;
    const phone = CONTACT.phone.join(' ');

    for (const [label, value, href] of [
      ['Email', email, `mailto:${email}`],
      ['Phone', phone, `tel:${phone.replace(/\s/g, '')}`],
    ]) {
      const row = document.createElement('div');
      row.className = 'contact__line';
      row.innerHTML = `
        <span class="contact__label">${label}</span>
        <a class="contact__value" href="${href}">${value}</a>
        <button class="copy" type="button">Copy</button>`;
      row.querySelector('.copy').addEventListener('click', async (event) => {
        const button = event.currentTarget;
        try {
          await navigator.clipboard.writeText(value);
          button.textContent = 'Copied';
        } catch {
          // Clipboard can be blocked by permissions policy; the link still works.
          button.textContent = 'Select it';
        }
        setTimeout(() => (button.textContent = 'Copy'), 2200);
      });
      host.append(row);
    }
  }

  const year = document.querySelector('#year');
  if (year) year.textContent = String(new Date().getFullYear());
}

mountSky();
mountDecode();
mountGlobe();
mountYacht();
mountTopbar();
mountReveals();
mountContact();
