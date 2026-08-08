# nwish8.github.io — new portfolio

Scroll-driven engineering portfolio. **Not deployed yet** — the live site at
nwish8.github.io is still the old Spectral build in the repo root. Nothing here
touches it until you choose to deploy.

## Running it

```bash
npm install --prefix site
npm run dev --prefix site
```

Then open http://localhost:5173.

| Command | What it does |
|---|---|
| `npm run dev --prefix site` | Dev server with hot reload |
| `npm run build --prefix site` | Production build into `site/dist/` |
| `npm run preview --prefix site` | Serve the built output |
| `npm run check --prefix site` | Geometry validation (38 assertions, no browser needed) |

## How the yacht works

There is no 3D model file. The vessel is generated from about forty numbers in
`src/vessel/spec.js` — tables of control points for the beam distribution, sheer
line, rocker, and section shape, sampled with a monotone cubic interpolator and
lofted into a surface.

That choice is what makes the blueprint scene honest: the stations, waterlines
and buttocks drawn in `src/vessel/linesplan.js` come from the same curves that
built the hull, so the drawing is the construction geometry rather than a
wireframe of a mesh.

**To change the boat, edit `spec.js` and nothing else.** Want more freeboard?
Raise `sheerCurve`. Finer bow? Lower the first few `waterlineBeamCurve` values.
Run `npm run check --prefix site` afterwards — it will catch a hull wider than
its own maximum beam, sections that cross the centreline, and NaN normals.

```
src/
  lib/curves.js         monotone cubic interpolation (Fritsch-Carlson)
  vessel/
    spec.js             <- every hull number lives here
    hull.js             hull, deck, transom, coachroof
    appendages.js       NACA-section keel and rudders, torpedo bulb
    rig.js              mast, boom, rigging, cambered sails
    linesplan.js        blueprint line geometry
    materials.js        hull banding + the blueprint reveal shader
    vessel.js           assembly; setHeel / setBlueprint
  scene/
    capability.js       device probes (no Three.js import — see below)
    stage.js            renderer, camera, lights
    environment.js      Gerstner sea, sky dome
    director.js         scroll -> camera choreography
  systems/schematics.js the three system diagrams + case notes
```

## Content you still need to write

The schematics are drawn and correct, but the **case notes are placeholders**.
They are in `src/systems/schematics.js` under `SYSTEMS[].notes` and marked
"To fill in". This is the part that actually gets you hired — the diagram buys
thirty seconds of attention, the fault-finding story with an outcome is what
converts. Keep real numbers in: currents, pressures, part numbers, intervals.

## Performance

Measured on the production build:

| | gzipped |
|---|---|
| Blocking first paint (HTML + CSS + app JS) | **16.8 kB** |
| Deferred 3D (Three.js + GSAP + Lenis + scene) | 186.5 kB |
| Reduced-motion / no-WebGL visitors | **10.2 kB, no Three.js at all** |

The capability probe lives in its own module with no Three.js import
specifically so that last row holds. If you ever move those functions back into
`stage.js`, reduced-motion visitors will start downloading the whole renderer to
be told it is not needed.

## Deploying

The build is static, so GitHub Pages can serve it either way.

**Option A — GitHub Actions (recommended).** `.github/workflows/deploy-portfolio.yml`
is already written and set to manual trigger only, so it will never fire on its
own. When you are ready:

1. Repo → Settings → Pages → Source: **GitHub Actions**
2. Repo → Actions → "Deploy portfolio" → **Run workflow**

From then on the site rebuilds whenever you run it. The old root files stay in
the repo but stop being served.

**Option B — commit the built files.** Run `npm run build --prefix site`, then
copy everything in `site/dist/` over the repo root and commit. Keeps the current
"Pages serves from main" setting. Cruder, and it puts build output in git.

Either way, `base: './'` in `vite.config.js` means the build works from the
domain root or a subdirectory without changes.

## Before it goes live

- [ ] Fill in the case notes (above)
- [ ] Replace the intro photograph if you want something more on-message than
      a marina portrait — a shot of you working on a system would say more
- [ ] Check the credential expiry dates in `index.html` are still current
- [ ] Decide whether the phone number should be on the page at all
