/**
 * Entry point. Wires the constellation background, the top bar, scroll
 * reveals and the contact lines. No framework: every element it touches is
 * already in index.html.
 */

import './css/fonts.css';
import './css/tokens.css';
import './css/main.css';
import { createConstellation } from './constellation.js';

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
  const items = document.querySelectorAll('[data-reveal]');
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
mountTopbar();
mountReveals();
mountContact();
