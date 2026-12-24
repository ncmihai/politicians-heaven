# Politicians Heaven

A 3D top-down roguelike in the browser (Three.js + TypeScript + Vite): you fight waves of dragons across one Bucharest with its real places, where the seed changes the streets, the chests and the open districts; collect gold, open chests, pick upgrades and beat the boss of each district.

**This is a pamphlet (pamflet).** The playable characters are caricatures of Romanian public figures. Nothing in the game is a claim of fact about any person, and it does not express a position of [cumvoteaza](https://cumvoteaza.ncmihai.dev), where it can be played under *Jocuri*. The site's other games stay neutral and built on public records; this one is satire and is labelled as such.

## Run

```bash
npm install
npm run dev        # http://localhost:5174
npm test
npm run typecheck
npm run build      # dist/, with relative paths: it works from any folder
```

Desktop keyboard and mouse. Touch controls are not built yet.

## On cumvoteaza

The site serves the build as static files from `apps/web/public/games/politicians-heaven/` and shows it in an iframe on `/jocuri/politicians-heaven`. To update the site's copy after a change here:

```bash
npm run build
rsync -a --delete dist/ ../cumsevoteaza/apps/web/public/games/politicians-heaven/
```

Then commit that folder in the site repo.

## Rules for this repo

- No photos. Characters are modelled in code; reference pictures stay outside the repo (`.gitignore` blocks image files).
- No keys or `.env` files.
- Romanian text uses comma-below ș and ț, never the cedilla forms.

## Licences

- Code: MIT, see `LICENSE`.
- `public/sounds/shout.mp3`: the author's own recording, shipped under the same licence.
- Fonts: Anybody and Familjen Grotesk (SIL Open Font License 1.1), from Google Fonts.
