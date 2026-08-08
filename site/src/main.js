/**
 * Boot and wiring.
 *
 * Two paths: the full WebGL sequence, and a static path for reduced-motion
 * users and devices without WebGL. The static path is chosen before any of the
 * 3D modules load -- they are dynamically imported, so a phone that will never
 * render the scene never downloads Three.js either.
 */

import './css/main.css';
import { SYSTEMS } from './systems/schematics.js';

const CONTACT = {
  // Assembled at runtime rather than sitting in the markup as harvestable text.
  email: ['nick98w', 'gmail.com'],
  phone: ['+44 74', '9692', '1679'],
};

/* ----------------------------------------------------------------- systems */

function mountSystems() {
  const tabs = document.querySelector('.systems__tabs');
  const panels = document.querySelector('#systemPanels');
  if (!tabs || !panels) return;

  SYSTEMS.forEach((system, index) => {
    const tab = document.createElement('button');
    tab.className = 'systems__tab';
    tab.id = `tab-${system.id}`;
    tab.type = 'button';
    tab.role = 'tab';
    tab.textContent = system.label;
    tab.setAttribute('aria-selected', String(index === 0));
    tab.setAttribute('aria-controls', `panel-${system.id}`);
    tab.tabIndex = index === 0 ? 0 : -1;
    tabs.append(tab);

    const panel = document.createElement('div');
    panel.className = 'systems__panel';
    panel.id = `panel-${system.id}`;
    panel.role = 'tabpanel';
    panel.setAttribute('aria-labelledby', `tab-${system.id}`);
    panel.dataset.active = String(index === 0);
    panel.innerHTML = `
      <div>
        <div class="schematic">${system.svg}</div>
        <p class="schematic__caption"><span>${system.scale}</span><span>${system.standard}</span></p>
      </div>
      <div>
        <p class="prose" style="margin-bottom:1.8rem">${system.intro}</p>
        <div class="notes">
          ${system.notes
            .map(
              (note) => `
            <article class="note" id="note-${note.id}" tabindex="-1">
              <p class="note__meta">${note.meta}</p>
              <h4>${note.title}</h4>
              <p>${note.body}</p>
              <dl>${Object.entries(note.facts).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
            </article>`
            )
            .join('')}
        </div>
      </div>`;
    panels.append(panel);
  });

  function select(id) {
    for (const system of SYSTEMS) {
      const isTarget = system.id === id;
      const tab = document.querySelector(`#tab-${system.id}`);
      const panel = document.querySelector(`#panel-${system.id}`);
      tab.setAttribute('aria-selected', String(isTarget));
      tab.tabIndex = isTarget ? 0 : -1;
      panel.dataset.active = String(isTarget);
    }
  }

  tabs.addEventListener('click', (event) => {
    const tab = event.target.closest('.systems__tab');
    if (tab) select(tab.id.replace('tab-', ''));
  });

  // Arrow-key navigation, which is what makes a tablist a tablist.
  tabs.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const ids = SYSTEMS.map((s) => s.id);
    const current = ids.indexOf(document.activeElement.id?.replace('tab-', ''));
    if (current === -1) return;
    event.preventDefault();
    const next =
      event.key === 'Home' ? 0
      : event.key === 'End' ? ids.length - 1
      : (current + (event.key === 'ArrowRight' ? 1 : -1) + ids.length) % ids.length;
    select(ids[next]);
    document.querySelector(`#tab-${ids[next]}`).focus();
  });

  // Schematic hotspots jump to the matching case note.
  panels.addEventListener('click', onHotspot);
  panels.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') onHotspot(event);
  });

  function onHotspot(event) {
    const target = event.target.closest('[data-hot]');
    if (!target) return;
    const note = document.querySelector(`#note-${target.dataset.hot}`);
    if (!note) return;
    event.preventDefault();
    note.scrollIntoView({ behavior: 'smooth', block: 'center' });
    note.focus({ preventScroll: true });
    note.animate(
      [{ borderLeftColor: 'var(--brass)' }, { borderLeftColor: 'var(--rule-strong)' }],
      { duration: 1600, easing: 'ease-out' }
    );
  }
}

/* ----------------------------------------------------------------- contact */

function mountContact() {
  const host = document.querySelector('#contactLines');
  if (!host) return;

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
        button.dataset.copied = 'true';
      } catch {
        // Clipboard can be blocked by permissions policy; the link still works.
        button.textContent = 'Select it';
      }
      setTimeout(() => {
        button.textContent = 'Copy';
        delete button.dataset.copied;
      }, 2200);
    });
    host.append(row);
  }

  document.querySelector('#year').textContent = String(new Date().getFullYear());
}

/* ----------------------------------------------------------------- reveals */

function mountReveals() {
  const items = document.querySelectorAll('[data-reveal]');
  if (!items.length) return;
  if (!('IntersectionObserver' in window)) {
    items.forEach((el) => (el.dataset.shown = 'true'));
    return;
  }
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.dataset.shown = 'true';
          observer.unobserve(entry.target);
        }
      }
    },
    { rootMargin: '0px 0px -12% 0px' }
  );
  items.forEach((el) => observer.observe(el));
}

/* ------------------------------------------------------------------ voyage */

async function mountVoyage() {
  const canvas = document.querySelector('#scene');
  if (!canvas) return;

  // Capability check first, from a module that does not pull in Three.js.
  // Importing the stage before deciding would download the whole renderer only
  // to discard it.
  const { detectQuality, prefersReducedMotion, webglAvailable } = await import('./scene/capability.js');

  if (prefersReducedMotion() || !webglAvailable()) {
    document.body.dataset.static = 'true';
    document.querySelectorAll('.voyage__caption').forEach((c) => (c.dataset.active = 'true'));
    return;
  }

  const [{ createStage }, { createVessel }, { createDirector, ACTS }, gsapModule, scrollTriggerModule, lenisModule] =
    await Promise.all([
      import('./scene/stage.js'),
      import('./vessel/vessel.js'),
      import('./scene/director.js'),
      import('gsap'),
      import('gsap/ScrollTrigger'),
      import('lenis'),
    ]);

  const gsap = gsapModule.gsap ?? gsapModule.default;
  const ScrollTrigger = scrollTriggerModule.ScrollTrigger ?? scrollTriggerModule.default;
  const Lenis = lenisModule.default ?? lenisModule.Lenis;
  gsap.registerPlugin(ScrollTrigger);

  const quality = detectQuality();
  const stage = createStage(canvas, { quality });
  const vessel = createVessel({ quality });
  stage.scene.add(vessel.root);

  // Dimension callouts, positioned by projecting their 3D anchors each frame.
  const labelHost = document.querySelector('#dimLabels');
  const labels = vessel.anchors.map((anchor) => {
    const el = document.createElement('span');
    el.className = 'dim';
    el.innerHTML = `${anchor.label}<b>${anchor.value}</b>`;
    labelHost.append(el);
    return { anchor, el };
  });

  const captions = new Map(
    [...document.querySelectorAll('.voyage__caption')].map((el) => [el.dataset.caption, el])
  );
  const steps = new Map([...document.querySelectorAll('#actProgress li')].map((el) => [el.dataset.act, el]));

  const titleBlock = document.querySelector('#titleBlock');

  const director = createDirector({
    stage,
    vessel,
    onState({ act, blueprint }) {
      for (const [name, el] of captions) el.dataset.active = String(name === act);
      for (const [name, el] of steps) el.dataset.active = String(name === act);
      const drawn = blueprint > 0.55;
      labelHost.dataset.active = String(drawn);
      titleBlock.dataset.active = String(drawn);
    },
  });

  // Smooth scroll, driven by GSAP's ticker so scroll and animation share a clock.
  const lenis = new Lenis({ lerp: 0.1, wheelMultiplier: 0.9 });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((time) => lenis.raf(time * 1000));
  gsap.ticker.lagSmoothing(0);

  ScrollTrigger.create({
    trigger: '.voyage',
    start: 'top top',
    end: 'bottom bottom',
    onUpdate: (self) => director.update(self.progress),
  });

  // Camera distance depends on the aspect ratio, so a resize (or a phone
  // rotating) has to re-derive the framing, not just the projection matrix.
  let resizeTimer = 0;
  window.addEventListener(
    'resize',
    () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        director.update(director.progress);
        ScrollTrigger.refresh();
      }, 120);
    },
    { passive: true }
  );

  // Do not burn GPU on a scene nobody is looking at.
  const visibility = new IntersectionObserver(
    ([entry]) => stage.setRunning(entry.isIntersecting),
    { threshold: 0 }
  );
  visibility.observe(document.querySelector('.voyage'));
  document.addEventListener('visibilitychange', () => stage.setRunning(!document.hidden));

  stage.start((elapsed, delta) => {
    director.idle(elapsed, delta);
    if (labelHost.dataset.active !== 'true') return;
    for (const { anchor, el } of labels) {
      const { left, top, behind } = director.project(anchor.position);
      el.style.left = left;
      el.style.top = top;
      el.style.opacity = behind ? '0' : '1';
    }
  });

  // Debug handle, development only -- no reason to expose the scene graph on
  // the published site.
  if (import.meta.env.DEV) {
    window.__voyage = { stage, vessel, director, lenis, ACTS };
  }
}

/* -------------------------------------------------------------------- boot */

mountSystems();
mountContact();
mountReveals();
mountVoyage().catch((error) => {
  // A WebGL failure must not take the rest of the page down with it.
  console.error('[voyage] falling back to static presentation:', error);
  document.body.dataset.static = 'true';
  document.querySelectorAll('.voyage__caption').forEach((c) => (c.dataset.active = 'true'));
});
