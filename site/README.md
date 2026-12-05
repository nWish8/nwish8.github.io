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
index.html            all page content: hero, about, work, credentials, contact
src/
  main.js             wires everything up; contact details live here
  constellation.js    the moving star / satellite background
  css/fonts.css       D-DIN @font-face rules
  css/tokens.css      colours, type sizes, spacing
  css/main.css        layout and components
  fonts/              D-DIN woff2 files
public/               images, cv.pdf and the font licence, copied as-is
```

**To change words, edit `index.html`.** Each work card is one `<article
class="mission">` block; copy one to add a project.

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

## Type

One family, D-DIN, self-hosted from `src/fonts/` (regular 400 and bold 700
only). Bold is for the name and headings; everything else is regular with wide
letter-spacing. D-DIN is © 2017 Datto Inc. under the SIL Open Font License; the
licence ships at `public/fonts/OFL-1.1.txt`. Keep the files unmodified: a
subset or edited copy would have to be renamed under the licence.

## Size

Production build, gzipped: HTML 3.5 kB, CSS 3.1 kB, JS 2.9 kB, plus two
font files (about 43 kB, already compressed).

## Deploying

`.github/workflows/deploy-portfolio.yml` builds `site/` and publishes it. It is
manual-trigger only. Settings → Pages → Source: GitHub Actions, then Actions →
"Deploy portfolio" → Run workflow.

## Before it goes live

- [ ] Write the full project pages behind each work card
- [ ] Decide whether the phone number should be on the page
- [ ] Check credential expiry dates in `index.html`
