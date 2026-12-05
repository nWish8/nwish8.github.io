/**
 * Entry point. Wires the constellation background, the 3D yacht behind the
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
  The first job is told over a 3D model of the yacht (src/yacht/): it takes
  over from the hero's horizon, sails behind the intro, then turns into a
  blueprint of her systems, one per step. three.js (~150 kB) loads after the
  page; if WebGL is unavailable the CSS horizon stays and the panels still
  read as plain text.
*/

const nmText = (nm) => (Math.round(nm / 10) * 10).toLocaleString('en-GB');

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

  const stage = document.querySelector('#yachtStage');
  const canvas = document.querySelector('#yachtCanvas');
  if (!stage || !canvas) return;
  import('./yacht/scene.js')
    .then(({ createYachtScene }) => {
      const yacht = createYachtScene({
        canvas,
        labelHost: document.querySelector('#yachtLabels'),
        hero: document.querySelector('.hero'),
        horizon: document.querySelector('.horizon'),
        section,
        reduceMotion,
      });
      if (import.meta.env.DEV) window.__yacht = yacht;
    })
    .catch((err) => {
      // No WebGL, or the module failed: keep the CSS horizon, carry on without.
      console.warn('Yacht scene unavailable:', err);
      stage.remove();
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
mountYacht();
mountTopbar();
mountReveals();
mountContact();
