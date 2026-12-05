# nwish8.github.io — portfolio

Engineering portfolio, space-themed: black ground, white type, a drifting
constellation behind the page. **Not deployed yet** — the live site at
nwish8.github.io is still the old Spectral build in the repo root.

The previous scroll-driven sailing build is kept on the local branch
`archive/sailing-scroll`. The yacht will come back later as a project page,
rebuilt differently.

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
  voyage.js           the yacht's Atlantic circuit: ports, legs, distances
  yacht/              the 3D yacht behind the first job (three.js)
    scene.js          renderer, camera shots, scroll, the hero hand-over
    sea.js            sea, swell, foam and sky
    hull.js           hull, deck, keel and rudder
    rig.js            mast, boom, sails and rigging
    fittings.js       arch, wheels, winches, coamings, guardrails
    blueprint.js      the line drawing, dimensions and system overlays
    systems.js        the onboard systems shown in the blueprint
  css/fonts.css       D-DIN and Oxanium @font-face rules
  css/tokens.css      colours, type sizes, spacing
  css/main.css        layout and components
  fonts/              font files
public/               images, cv.pdf and font licences, copied as-is
```

**To change words, edit `index.html`.** The first job is a run of panels over
the 3D yacht (`<section class="yacht">`); each panel's `data-shot` names the
camera shot it brings up. The other jobs are a plain log: each entry is one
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

## The yacht

`src/yacht/`, built on three.js and loaded after the rest of the page. A fixed
canvas behind the content, driven by scroll:

1. **Hand-over.** As the hero scrolls away, the camera's pitch is solved so the
   sea's horizon sits exactly on the CSS horizon curve, which flattens and
   fades; night turns to an overcast day.
2. **Sailing.** The boat on starboard tack, heeled about 17°, seen from her
   elevated port quarter (the `intro` and `summary` panels).
3. **Blueprint.** The camera swings round the stern to a side elevation while
   the sea and the solid boat fade into a line drawing with dimensions.
4. **Systems.** One step per system (`systems.js`): the camera walks along the
   drawing and that system's equipment and runs light up, with labels.

Shots are keyed to the panels: a shot is reached when its panel is centred on
screen (on phones, when the panel's bottom edge is near the foot of the
screen). Shot positions are `SAILING` and `side()` in `scene.js`.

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

If WebGL is unavailable the stage is removed and the CSS horizon stays; the
panels read as plain text. With reduced motion the scene renders one frame per
scroll and the sea does not move.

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

Production build, gzipped: HTML 4.3 kB, CSS 3.8 kB, JS 5.2 kB, plus three
font files (about 52 kB, already compressed). The yacht adds a separate
155 kB chunk (three.js plus the model; no textures to download), fetched after
the page is up.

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
