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
    atmosphere.js       <- sun, palette, shared sky/noise GLSL
    stage.js            renderer, camera, lights
    environment.js      Gerstner sea, sky dome
    islands.js          procedural archipelago
    director.js         scroll -> camera choreography
  systems/schematics.js the three system diagrams + case notes
```

## How the environment works

Golden hour, opening in foul weather and clearing as the camera sweeps. No
textures and no HDR environment map — it is all procedural, which is why the
whole environment costs a couple of kB gzipped.

**Weather is one number.** `atmosphere.js` defines a `CLEAR` and a `FOUL`
palette and interpolates between them: sun colour and intensity, fill, ambient,
fog density, cloud coverage, sea colour, exposure, and wave height. The director
drives it from scroll position, 1 → 0 across the approach and orbit. Adding a
third mood means adding a palette, not a code path.

**One sky function.** `skyColor()` is called by both the sky dome and the
water's reflection term. Hand-tuning a separate "reflection blue" is what makes
web water look like plastic — the horizon ends up reflecting a colour the sky
above it is not. At golden hour the warm band follows the sun's *bearing* around
the horizon rather than washing the whole rim orange, which is the difference
between light and a filter.

**One sea state.** `waves.js` owns the spectrum and is read by both the shader
and the CPU buoyancy sampler that floats the hull. If they each had their own,
the boat would heave to a swell other than the one being drawn. Two things keep
it from looking like corduroy: deep-water dispersion (`c = sqrt(gL/2π)`, so long
swell outruns short chop and the components never re-sync) and a directional
spreading function (long swell near the primary bearing, short chop fanned wide).

`baseAmplitude` in `waves.js` sets the sea state. Surface variance is
`sum(A²)/2`, so significant wave height is `4·sqrt(that)` — currently ~4.3 m,
going to ~6.7 m in the murk.

The sea mesh is a *polar* grid centred on the vessel with exponentially growing
ring spacing — roughly 1.5 m quads at the hull, reaching 9 km, for fewer
vertices than a uniform 700 m plane. Each wave fades once the local grid is too
coarse to resolve it, which is what stops the surface aliasing into shards.

Colour, in order of how much it matters:

1. **Upwelling** — sunlight entering a wave face, scattering, returning. The
   everyday blue-green.
2. **Subsurface transmission** — looking toward the sun through a backlit crest.
   Without it the sea reads as cold northern water however blue you make it.
3. **Sun glitter** — a detail normal from an fBm gradient. Watch
   `RIPPLE_SLOPE`: the raw gradient is roughly a 60° tilt per pixel, which
   randomises every reflection and averages the whole sea to flat sky.

**The wake displaces geometry, not just colour.** A painted foam V reads as a
decal. `GLSL_WAKE` is shared verbatim between the vertex shader (which pushes a
bow wave up, digs a hollow under the transom, and stands the divergent arms out
at the Kelvin angle) and the fragment shader (which foams it), so the white
water always sits exactly on the geometry that made it. The hull stays at the
origin and the wave field slides aft past it — the camera orbits the boat, so
translating the boat would drag the framing with it.

Islands are low-poly heightfields built from *ridged* fBm (plain fBm gives
rounded lumps; ridged gives volcanic crests, which is all that carries at
range). Geometry stays cheap and everything that reads as detail — beach band,
noisy tree line, rock on steep faces, canopy mottling — is done in the fragment
shader, where it costs a few ALU on a few hundred pixels instead of thousands of
vertices. They also feed shoal positions to the water, which is where the
turquoise shallows and the surf line come from.

To change the time of day, edit `SUN_DIRECTION` and the `CLEAR` palette — key
light, specular track, cloud lighting, island shading and water all derive from
them.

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
| Blocking first paint (HTML + CSS + app JS) | **16.9 kB** |
| Deferred 3D (Three.js + GSAP + Lenis + scene) | 192.6 kB |
| Reduced-motion / no-WebGL visitors | **17.2 kB, no Three.js at all** |

60 fps median with no frame spikes at both the high and medium tiers, measured
in-browser over 100 frames. Not yet measured on real phone hardware.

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
