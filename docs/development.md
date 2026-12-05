# Development

How the code of Project Tevah is laid out, what may import what, and which scripts exist. The rules behind this are in `CONTRIBUTING.md` section 5.

## Toolchain

Node 26 and npm (decided 2026-12-05). TypeScript in strict mode, Vite for the build, Vitest for unit tests, Playwright for browser tests, ESLint for lint. PixiJS draws the map. Every dependency has a permissive license.

## Layout

```
index.html                the page shell; holds no text
src/
  sim/                    the simulation core: deterministic, no DOM, no clock, no Math.random
    index.ts              the only file other layers import from
    data/                 every rule value, one place per value
  content/                the content index: ids, references, links, check status (no prose)
  lang/en/  lang/de/      every player-facing text, by key
  i18n/                   looks a key up in the current language; the pseudo-language for tests
  art/                    the one palette and the drawing functions (terrain, family, ark stages, icons)
  audio/                  Web Audio synthesis
  render/                 the PixiJS map, the camera, cached terrain textures, selection
  ui/                     DOM panels, the three layouts, the build-design screen, the notes view
  app/                    main entry, the controller, saving to IndexedDB
tools/                    campaign harness, string check, content status sync, checkpoint script
tests/unit/               Vitest
tests/e2e/                Playwright
docs/                     concept, decisions, rules, progress, checkpoints, balance reports
```

## What may import what

| Layer | May import | Must not |
| --- | --- | --- |
| `src/sim` | nothing outside `src/sim` | DOM, PixiJS, `Date`, timers, `Math.random`, any text |
| `src/content` | `src/sim` (ids only) | prose; that lives in `src/lang` |
| `src/i18n` | `src/lang`, `src/content` | |
| `src/art`, `src/audio` | `src/sim` (types and ids), PixiJS | the DOM interface |
| `src/render` | `src/sim`, `src/art`, `src/i18n` | `src/ui` |
| `src/ui` | `src/sim` (types and pure forecast functions), `src/i18n`, `src/content`, the controller's interface | `src/render` internals, PixiJS |
| `src/app` | everything | |
| `tools/campaign` | `src/sim/index.ts` only | |

`src/sim` is type-checked by its own TypeScript project that does not include the DOM library, so a DOM call there does not compile.

## How the layers talk

- **The controller** (`src/app`) holds the campaign. The interface and the renderer read the current state from it and subscribe to changes. They send **actions** to it: set an order, change the season plan, change a design section, end the season, return to a restore point, change the language.
- **Ending a season** calls the pure function `resolveSeason(state, plan)` in `src/sim`. It returns either the next state with a list of report entries, or a failure with its reason. On a failure the controller keeps the state it had.
- **Report entries, events and failures are ids with parameters**, never sentences. The interface looks them up through `t(key, params)`.
- **The renderer** reports what the player pointed at (a hex was tapped). It never carries out an order itself.
- **Saving:** after every season the controller writes the campaign to IndexedDB as versioned JSON, together with the restore points (one per in-game year). Options (language, sound) are stored separately.

## Text

- Code holds keys. `src/lang/en/*.json` holds the English text, `src/lang/de/*.json` holds `[text, fingerprint]` pairs, where the fingerprint is that of the English line the German was made from.
- Keys are lowercase words joined by `_` inside a dotted namespace: `ui.season.end_season`, `event.lamech_death.body`, `report.felled`.
- A line with changing parts is a template with named placeholders: `"{member} felled {logs} logs."`
- **The pseudo-language** `?lang=xx` exists for tests only. It wraps every looked-up string in markers, so a browser test can find text on screen that did not come from the translation files.

## Content and its check status

- `src/content/` lists every content item: its id, its kind (instruction, event, response, worship, note), its text keys, its references, and the links to wol.jw.org built from the references.
- `docs/content-check.md` is the list the maintainer works through. Each item is one checklist line:

  ```
  - [ ] `event.lamech_death` · event · Genesis 5:28-31 · en:1a2b3c4d · de:5e6f7a8b
  ```

  The two codes are the fingerprints of the current English and German text. The maintainer clears an item by changing `[ ]` to `[x]`.
- `npm run content:sync` compares that file with the content index and the translation files. It adds missing items as unchecked, sets an item back to unchecked when its text has changed since it was cleared, and writes the status that the build uses to show the "not yet checked" mark. With `--check` it changes nothing and fails if the file is out of date; the gate runs it that way.

## Test hooks in the page

The page accepts these query parameters, for the browser tests and the checkpoint script:

| Parameter | Effect |
| --- | --- |
| `lang=en`, `lang=de`, `lang=xx` | Starts in that language (`xx` is the pseudo-language; it works only in `npm run dev` and in the browser tests' own build, never in the published build) |
| `seed=<number>` | Starts a new campaign with that seed |
| `fixture=<name>` | Starts from a prepared state (for example `midgame`, `design`, `complete`) built by pure functions in `src/sim` |
| `nosave=1` | Does not read or write IndexedDB |

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build into `dist/` |
| `npm run build:e2e` | The same build with `--mode e2e` into `dist-e2e/`, the only difference being that `?lang=xx` works; used by the browser tests |
| `npm run preview` | Serves `dist/` |
| `npm run lint` | ESLint, including the import rules in the table above |
| `npm run typecheck` | Type check of every TypeScript project |
| `npm run strings` | String check: missing, orphan, stale and unused keys |
| `npm run content:sync` | See above; `-- --report` lists every item cleared with `[x]`, with its fingerprints |
| `npm run test:unit` | Vitest |
| `npm run test:e2e` | Playwright at 1440×900, 1180×820 and 844×390, in English and German |
| `npm run assets` | Fails if `dist/` holds an image, audio or font file, or if the source refers to a remote or embedded one; the gate runs it after the build |
| `npm run campaign` | Headless campaign harness: seeded campaigns with scripted strategies, no browser. Options `--seeds`, `--first-seed`, `--strategy` (repeatable), `--turn-limit`, `--json`, `--markdown`; files go to `tools/out/` (git-ignored). `-- --quick` runs the checks of the gate (under three seconds); the Markdown and JSON also hold a table per five-year band for each strategy |
| `npm run checkpoint -- <step>` | Screenshots in three viewports and the upright phone into `docs/checkpoints/<date>-<step>/`; `--fixture <name>` and `--name <label>` add another screen to the same folder; an existing `README.md` is kept |
| `npm run gate` | Everything that must pass before a merge (`CLAUDE.md`) |

## Publishing

`.github/workflows/ci.yml` runs the gate on every pull request and on every push to `main`. In the same workflow, a second job deploys the `dist/` of the gate run to GitHub Pages on a push to `main`, and only after the gate job has passed (decided 2026-12-05). The build uses relative paths, so it works under any address.
