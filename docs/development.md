# Development

How the code of Project Tevah is laid out, what may import what, and which scripts exist. The rules behind this are in `CONTRIBUTING.md` section 5.

## Toolchain

Node 26 and npm (decided 2026-12-05). TypeScript in strict mode, Vite for the build, Vitest for unit tests, Playwright for browser tests, ESLint for lint. three.js (MIT) draws the map in 3D (decision 35); it is used by `src/render` only. The model set, textures and sky in `assets/` are served as Vite's public folder and loaded from relative addresses (`./models/…`); `src/render/assets.ts` reads `assets/manifest.json` to know what exists. PixiJS is no longer used. Every dependency has a permissive license.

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
  render/                 the three.js map: terrain, objects (model library), water, overlays, camera, picking, planning view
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
| `src/sim` | nothing outside `src/sim` | DOM, three.js, `Date`, timers, `Math.random`, any text |
| `src/content` | `src/sim` (ids only) | prose; that lives in `src/lang` |
| `src/i18n` | `src/lang`, `src/content` | |
| `src/art`, `src/audio` | `src/sim` (types and ids) | the DOM interface, three.js |
| `src/render` | `src/sim` (the map and `PlayerView`, never the full state), `src/art`, `src/i18n`, three.js | `src/ui` |
| `src/ui` | `src/sim` (types and pure forecast functions), `src/i18n`, `src/content`, the controller's interface | `src/render` internals, three.js |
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
- **The pseudo-language** `?lang=xx` exists for tests only. It marks what the i18n layer produces, so a browser test can find text on screen that did not come from the translation files. Only the literal parts of a template are wrapped in `⟦ ⟧`; a value filled into a placeholder keeps what it is: a text from `t()` is a marked segment of its own, a number is formatted by `formatNumber` and wrapped in `⟪ ⟫`, and a string that code wrote itself stays bare, where the test finds it. The rule of the browser test (`tests/e2e/text-rules.ts`): once a string contains a marked segment, nothing but white space may be left outside the markers; a bare string may be only digits, punctuation and signs. So a number that belongs to a sentence goes through a template parameter, never glued on in code.
- **Numbers** that reach a template as parameters are formatted by `formatNumber()` in `src/i18n/index.ts` for the current language (German "1.234,5", English "1,234.5"). `label()` in `src/render/label.ts` does the same as `t()`.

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
| `fixture=<name>` | Starts from a prepared state (for example `midgame`, `design`, `complete`) built by pure functions in `src/sim`. Until the DOM interface exists, the page then shows that state's map full-screen; tapping a hex selects it |
| `nosave=1` | Does not read or write IndexedDB |
| `still=1` | With `fixture`: no animation at all, and every picture of the map painted before it is shown (for screenshots) |
| `quality=low\|medium\|high` | With `fixture`: the map's quality level instead of the device's guess |
| `hex=<index>`, `zoom=<0 to 1>` | With `fixture`: where the map's camera starts (home and a middle zoom by default; 1 is the planning view) |

The map's container (`.map-view`) carries data attributes for browser tests: `data-map-ready`, `data-painted`, `data-selected`, `data-zoom`, `data-centre-hex`, `data-quality`, `data-frames`. `src/render/index.ts` describes them and the map's interface.

## Checks that guard the rules

| Rule | Where |
| --- | --- |
| Layers, absolute `/src/...` paths, `new URL(..., import.meta.url)`, `new Worker(...)` | ESLint `tevah/layers` |
| `src/sim`: no clock, timer, DOM, `Math.random`, `Intl`, `Temporal`, `WeakRef`, `.constructor`, `localeCompare`, `toLocale*` | ESLint `tevah/sim` and the `no-restricted-*` rules; its TypeScript project has no DOM |
| No file with the extension `.mts`, `.cts`, `.tsx` or `.jsx` under `src/`; no `.env*` file anywhere | ESLint (src) and `tests/unit/repo-files.test.ts` |
| No request to a remote host from the game, a tool or a test (local `127.0.0.1` and `localhost` are allowed); any request to jw.org or wol.jw.org names CONTRIBUTING section 1; `<link rel=prefetch|preload|preconnect|dns-prefetch>` | ESLint `tevah/no-network`; `npm run assets` for the `<link>` |
| The link that the player opens (`<a href>` to wol.jw.org, built by `chapterAddress` or listed in the content index) is the one allowed address | `src/content/` only |
| No text on the canvas, also through a computed member (`ctx[k]`, `PIXI[k]`) | ESLint `tevah/no-canvas-text`; the list of PixiJS text classes is in `tools/eslint-rules/canvas-text.ts` and `tests/unit/canvas-text-list.test.ts` checks it against `pixi.js` once that is installed. three.js's text and font add-ons (`TextGeometry`, `FontLoader`, `TTFLoader`, `CSS2DRenderer`, `CSS3DRenderer`) are not yet on that rule, and the layer rule does not yet list `three` for `src/render` (both open) |
| `import.meta.env` is read in `src/i18n/index.ts` only | ESLint `tevah/no-import-meta-env`; `tests/unit/two-builds.test.ts` builds `dist/` and `dist-e2e/` and proves they differ in that one flag |
| No skipped test (`it.skip`, `it.todo`, `it.skipIf`, `it.runIf`, `describe.skip`, `test.skip`, `test.fixme`, `xit`, ...) | ESLint `tevah/no-skipped-tests`. The one way to allow a skip: the line before it is a comment such as `// allowed skip, docs/progress.md: "<entry>"`, where the quoted text (eight characters or more) occurs in `docs/progress.md` |
| `// @ts-expect-error` and `// @ts-ignore` carry a reason on the same line | ESLint `@typescript-eslint/ban-ts-comment` |
| Text that appears later in a browser test (a toast, delayed text, a changed attribute, a panel built hidden and shown later) | the recorder (`tests/e2e/recorder.ts`) that the shared fixture `tests/e2e/fixtures.ts` installs in every test that takes `test` from it. That is enforced by the lint rule `tevah/fixture-only`: in `tests/e2e/`, `test` and `expect` may not be imported from `@playwright/test` (exempt: `fixtures.ts` and `pseudo-check.ts`) |
| The pseudo-language markers ⟦ ⟧ ⟪ ⟫ are made by `src/i18n/index.ts` only; numbers are marked only inside a template in `t()` | not exported; ESLint `tevah/no-marker-characters` for `src/` |
| A literal that names jw.org | ESLint `tevah/no-network`: an error everywhere except `src/content/` and `tests/unit/` (and the rule files) |

## Ports

The gate starts servers: the browser tests use the base port and the base port plus 1 (the deployed build and the pseudo-language build), and the unit test of the checkpoint script uses the base port plus 2. A server that is already running is never reused. To let two checkouts (for example two git worktrees) run `npm run gate` at the same time, each needs its own base:

- `TEVAH_PORT_BASE=<number>` sets it (`TEVAH_E2E_PORT` is the old name and still works).
- Without it the base comes from the path of the checkout, a number from 4200 to 9190 in steps of 10 (`tools/lib/ports.ts`), so two checkouts normally differ. If two happen to share one, the second run stops with a "port already used" message; set `TEVAH_PORT_BASE` in one of them.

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
| `npm run test:e2e` | Playwright at 1440×900, 1180×820 and 844×390, in English and German (ports: see above) |
| `npm run assets` | Fails if `dist/` holds an image, audio or font file, or if the source refers to a remote or embedded one; the gate runs it after the build |
| `npm run campaign` | Headless campaign harness: seeded campaigns with scripted strategies, no browser. Options `--seeds`, `--first-seed`, `--strategy` (repeatable), `--turn-limit`, `--json`, `--markdown`; files go to `tools/out/` (git-ignored). `-- --quick` runs the checks of the gate (under three seconds); the Markdown and JSON also hold a table per five-year band for each strategy |
| `npm run checkpoint -- <step>` | Screenshots in three viewports and the upright phone into `docs/checkpoints/<date>-<step>/`; `--fixture <name>` and `--name <label>` add another screen to the same folder; an existing `README.md` is kept |
| `npm run gate` | Everything that must pass before a merge (`CLAUDE.md`) |

## Publishing

`.github/workflows/ci.yml` runs the gate on every pull request and on every push to `main`. In the same workflow, a second job deploys the `dist/` of the gate run to GitHub Pages on a push to `main`, and only after the gate job has passed (decided 2026-12-05). The build uses relative paths, so it works under any address.
