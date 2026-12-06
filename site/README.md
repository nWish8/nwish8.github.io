# nwish8.github.io — portfolio

Engineering portfolio, space-themed: black ground, white type, a drifting
constellation behind the page. **Not deployed yet** — the live site at
nwish8.github.io is still the old Spectral build in the repo root.

The previous scroll-driven sailing build is kept on the local branch
`archive/sailing-scroll`.

## Running it

```bash
npm install --prefix site
npm run dev --prefix site
```

| Command | What it does |
|---|---|
| `npm run dev --prefix site` | Dev server with hot reload |
| `npm run build --prefix site` | Production build into `site/dist/` |
| `npm run preview --prefix site` | Serve the built output |

## Where things are

```
index.html            all page content: hero, work, about, credentials, contact
src/
  main.js             wires everything up; contact details live here
  constellation.js    the moving star / satellite background
  globe.js            the Earth the hero's horizon turns into (three.js)
  voyage.js           the yacht's Atlantic circuit: ports, legs, distances
  yacht/              the 3D yacht window in the first job (three.js)
    scene.js          renderer, camera, seakeeping, modes, the frame loop
    weather.js        the two weather presets and how they blend
    atmosphere.js     sky model (GLSL and a JS twin for the lighting)
    sea.js            swell, sea surface shading, foam, the sky dome
    ocean-fft.js      short waves: an FFT ocean computed on the GPU
    post.js           HDR, bloom, tone mapping, adaptive resolution
    controls.js       drag / pinch / keys to look round the boat
    rain.js           rain and lightning for the squall
    hull.js           hull, deck, keel and rudder
    rig.js            mast, boom, sails and rigging
    fittings.js       arch, wheels, winches, coamings, guardrails
    blueprint.js      the line drawing, dimensions and system overlays
    systems.js        the onboard systems shown in the blueprint
  css/fonts.css       D-DIN and Oxanium @font-face rules
  css/tokens.css      colours, type sizes, spacing
  css/main.css        layout and components
  fonts/              font files
public/               images, cv.pdf, font licences and the Earth texture, copied as-is
```

**To change words, edit `index.html`.** The first job is two columns: the
words on the left two-thirds (introduction, particulars, circuit, then a text
panel per system in `#yachtDetail`), and on the right third the globe's slot
(`#globeSlot`) and under it the 3D yacht window (`<figure id="yachtViewer">`); the readout line for each weather is `READOUT` in
`src/main.js`. The other jobs are a plain log: each entry is one
`<li class="log__entry">`; copy one to add a project.

## The constellation

Plain 2D canvas, no libraries. Faint stars twinkle at the back; brighter nodes
drift across in two "shells" on different headings, so they cross each other.
Any two nodes closer than a set distance are joined by a line that fades with
distance, which is what makes connections form and break on their own. Now and
then a pulse runs along a live link, and the mouse pointer links to nodes near
it. The Nodes / Links readout in the hero corner is live.

Tuning lives at the top of `src/constellation.js`: `SHELLS` (direction and
speed), `FADE_IN`, and the counts and link distance in `populate()`. Visitors
with reduced motion switched on get one still frame.

## The globe

`src/globe.js`, three.js on a fixed full-screen canvas between the stars and
the page, loaded straight after the page. As the hero scrolls away, the CSS
horizon curve at its foot becomes the Earth: at the top the globe sits exactly
on the curve (it reads the curve's position, so the swap is invisible), unlit
from behind; it rises into full view as the sun comes round, then shrinks and
moves right into `#globeSlot` beside the first job, turns to the Atlantic and
draws the yacht's circuit (from `voyage.js`) with a small boat going round it.
From there it is pinned to the slot, so it scrolls away with it and the yacht
window below takes its place. On phones the slot sits under the introduction.

Texture: NASA Blue Marble Next Generation, August 2004 (public domain, NASA
Earth Observatory), resized to 2048 × 1024 at `public/textures/`. Without
WebGL the CSS horizon stays; with reduced motion the horizon stays and the
globe simply sits in its slot.

## The yacht

`src/yacht/`, built on three.js and loaded only when the window comes near the
screen. It sits in a rounded window in the right third of the first job, with
two modes:

**At sea.** The boat on starboard tack in one of two weathers, picked with the
chips under the window or keys 1–2: golden hour in a 3 m sea, or a squall in
3.5 m with rain and lightning. Weathers blend over 3.5 s; each sets the sun, sky, cloud,
haze, wind, sea height, heel and boat speed (`weather.js`). Drag to look round
her (sideways swipes on a phone, so the page still scrolls), pinch or
Ctrl + scroll to zoom, arrow keys and + / − when the window has focus. Left
alone, the view drifts slowly round. Space pauses; the corner button goes full
screen.

- *Sea.* Long swell from Gerstner waves, worked out the same way on the GPU
  and in JavaScript so the boat can float on it. The weather scales the wave
  heights; the crests' sharpness follows only up to a cap (`MAX_SHARP` in
  `sea.js`), so the bigger seas never fold over; short waves from an FFT ocean
  (JONSWAP spectrum, two tiles, 256² and 128², computed on the GPU each frame).
  Without float render targets the short waves fall back to a few analytic
  ripples.
- *Boat motion.* Heave, pitch and roll come from a plane fitted to the sea
  under ten points of the hull, followed through damped springs with her own
  periods, so she rides the swell rather than stuck to it.
- *Light.* An analytic sky (Preetham) with one cloud layer, baked to a cube
  map for the sea's reflections and the boat's ambient light. The boat is
  also mirrored in the water by a half-resolution planar reflection, broken
  up by the waves. Sails let light through when the sun is behind them.
- *Frame.* Rendered in HDR, with bloom and ACES tone mapping. Resolution
  follows the frame time (0.55–1.75× the CSS pixels). Frames are drawn only
  while something moves and the window is on screen.

**Systems.** The sea and boat fade into a line drawing with dimensions; the
chips pick a system and the camera moves to it with its equipment lit and
labelled, and that system's text panel shows under the window.

Accuracy. The hull, rig and deck are modelled from published figures (LOA
44.85 m, DWL 37.66 m, beam 8.28 m, draft 6.66 / 4.10 m with a lifting keel,
700 hp diesel, 6,000 L fuel, 2,500 L water) and from photographs, by eye, not
from the designer's drawings. **The mast height (50 m above deck) is an
estimate.** **Equipment positions in the blueprint are schematic**, and the
page says so; to make them real, replace the boxes in `systems.js` with
positions from a general arrangement.

The yacht is not named anywhere on the page, by choice.

**Placeholder copy.** Each system panel says "Notes to come"; replace those
paragraphs (class `placeholder`) in `index.html` with your notes.

If WebGL 2 is unavailable the window is removed and the system panels read as
plain text. With reduced motion the scene starts paused and the view does not
drift.

## Type

One family, D-DIN, self-hosted from `src/fonts/` (regular 400 and bold 700
only). Bold is for the name and headings; everything else is regular with wide
letter-spacing. D-DIN is © 2017 Datto Inc. under the SIL Open Font License; the
licence ships at `public/fonts/OFL-1.1.txt`. Keep the files unmodified: a
subset or edited copy would have to be renamed under the licence.

The hero name alone is set in **Oxanium** Bold (Latin subset, 8.8 kB), picked
for a W with near-vertical sides that sits squarely under the N. © 2019 The
Oxanium Project Authors, SIL Open Font License with no reserved name; licence at
`public/fonts/OFL-Oxanium.txt`. The two words are nudged left by measured
amounts (`margin-left` on `.hero__first` / `.hero__last`) so the N's stem, the
W's side and the text below share one edge — re-measure if the font changes.

## Size

Production build, gzipped: HTML 5.2 kB, CSS 4.8 kB, JS 6.3 kB, plus three
font files (about 52 kB, already compressed). Fetched straight after the page
for the globe: three.js (146 kB, shared with the yacht), the globe (3 kB) and
the Earth texture (276 kB JPEG). The yacht's own code (27 kB; no textures or
models) comes as its window nears the screen.

## Deploying

`.github/workflows/deploy-portfolio.yml` builds `site/` and publishes it. It is
manual-trigger only. Settings → Pages → Source: GitHub Actions, then Actions →
"Deploy portfolio" → Run workflow.

## Before it goes live

- [ ] Write the full project pages behind each work card
- [ ] Decide whether the phone number should be on the page
- [ ] Check credential expiry dates in `index.html`
- [ ] Replace the "Notes to come" placeholders on the seven system panels
- [ ] Optional: real equipment positions for `src/yacht/systems.js`
