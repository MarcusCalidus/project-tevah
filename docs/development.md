# Development

How the code of Project Tevah is laid out, what may import what, and which scripts exist. The rules behind this are in `CONTRIBUTING.md` section 5.

## Toolchain

Node 26 and npm (decided 2026-12-05). TypeScript in strict mode, Vite for the build, Vitest for unit tests, Playwright for browser tests, ESLint for lint. three.js draws the map (decision 35). Every dependency has a permissive license.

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
  render/                 the three.js map, the camera, cached terrain textures, selection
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
| `src/i18n` | `src/lang`, `src/content`, `src/sim` (ids and types, for the key helpers in `keys.ts`) | |
| `src/art`, `src/audio` | `src/sim` (types and ids), three.js | the DOM interface |
| `src/render` | `src/sim`, `src/art`, `src/i18n`, three.js | `src/ui` |
| `src/ui` | `src/sim` (types and pure forecast functions), `src/i18n`, `src/content`, the controller's interface | `src/render` internals, three.js |
| `src/app` | everything | |
| `tools/campaign` | `src/sim/index.ts` only | |

`src/sim` is type-checked by its own TypeScript project that does not include the DOM library, so a DOM call there does not compile.

## How the layers talk

- **The controller** (`src/app`) holds the campaign. The interface and the renderer read the current state from it and subscribe to changes. They send **actions** to it: set an order, change the season plan, change a design section, end the season, return to a restore point, change the language.
- **Ending a season** calls the pure function `resolveSeason(state, plan)` in `src/sim`. It returns either the next state with a list of report entries, or a failure with its reason. On a failure the controller keeps the state it had.
- **Report entries, events and failures are ids with parameters**, never sentences. The interface looks them up through `t(key, params)`.
- **The renderer** reports what the player pointed at (a hex was tapped). It never carries out an order itself.
- **The season plan** is cleared after every resolved season and after a return to a year, and kept on a restart of the season. The plan of the last resolved season stays readable through `lastPlan()`, so that a screen can offer it again; the controller never applies it by itself.
- **A failure is not saved.** After a reload the failed season is played again with the plan that was saved.
- **A completed campaign** allows a return to an earlier year only when the action says `replace: true`, because the return discards the completed state; restarting the season is refused with `campaign_complete`.
- **Saving:** the controller writes the campaign to IndexedDB as versioned JSON (`serializeCampaign`, restore points included, one per in-game year) after every resolved season, after a design change, a restart and a return to a year. The plan in the making is written at once, to a record of its own, after every change. Options (language, sound) are stored separately.
- **The save slot is never written over by accident.** A read of the slot that fails leaves its state unknown, not empty: play goes on in memory, nothing is written to it, and `saving()` says `unavailable` until a read succeeds (the controller tries again before the next write and on `load_save`). A stored text that cannot be read, or one of a newer format, is kept until the player replaces or deletes it. Loading a save, or starting a new campaign, while a campaign is held or stored needs `replace: true`.
- **Every write is a compare and swap.** A campaign write (`SaveStore.replace(expected, next)`) stores its text only if the record still holds the text this controller last read or wrote; a record that already holds the very text being written counts as written, so two tabs writing the same game are no conflict. A plan write (`SaveStores.replacePlan`) reads the campaign record in the same step and stores the plan only beside the campaign text this controller holds as its own. In IndexedDB each is one `readwrite` transaction, and `written` is reported only once the transaction has completed; a failed or aborted one stores nothing and the write waits for a retry. When another writer got there first, nothing is written, the record becomes another game's (`foreign`) and `save_conflict` is raised. No plan is written while the record is not the controller's own.
- **`saving()`** is `ok`, `unavailable` (storage does not answer, or the record's state is unknown) or `conflict` (storage works, but it holds another game than the one being played). The notice `save_conflict` (`lastNotice()`) is raised each time the record is found to hold another game's text that the player has not yet been told of.
- **Consent covers only what the player has been told of.** `replace`, `delete_save` and `keep_this_game` may go over or delete only a stored text that the controller has announced before the action: the game being played, an unreadable or newer save named by the load notice, or another game named by `save_conflict`. A text that a read inside the action finds for the first time is never written over or deleted by that action; it is announced (loaded, when no game is being played, or told through `save_conflict`), and the next explicit action after the notice is consent.

What each action does to the save slot, by the state of its campaign record while a campaign is played. `unknown`: no read has succeeded; the action reads the record first. `ours`: it holds the game being played. `foreign`: it holds another game, the player has been told of it, and `saving()` is `conflict`.

| Action | `unknown` | `ours` | `foreign` |
| --- | --- | --- | --- |
| `new_campaign` with `replace` | The record is read. Empty: the new game is played and saved. Holds a text: the new game is played in memory, the text is kept, the record is `foreign`, and the result is ok with the notice `save_conflict`. No answer: the new game is played in memory and written only once a later read finds the record empty | The new game replaces the stored one (a compare and swap; if another tab wrote first, the new game is played in memory and `save_conflict` is raised) | The new game replaces both the game in memory and the stored one (a compare and swap against the text told of) |
| `load_save` with `replace` | The record is read. A readable save is taken and the game in memory dropped; nothing is written. An unreadable or newer text is refused (`save_unreadable`, `save_newer`): the game in memory stays, the text is kept, the record is `foreign` and `save_conflict` is raised. Empty: refused with `no_save`, and the game in memory is saved. No answer: refused with `save_unreachable` | As in `unknown`, read now | As in `unknown`, read now |
| `delete_save` | The record is read. Holds a text: refused with `save_conflict`, nothing is deleted, the record is `foreign` and the conflict is told. Empty: as in `ours`. No answer: refused with `save_unreachable` | The stored game is deleted and the campaign ends (if another tab wrote first: refused with `save_conflict`, the campaign stays) | The stored game is deleted; the game in memory is kept and saved in its place |
| `keep_this_game` | Refused: `no_conflict` | Refused: `no_conflict` | The game in memory is written over the stored one. If a third writer changed it since the notice: refused with `save_conflict`, nothing is written, and the new text is told |
| `return_to_year` with `replace` (complete campaign) | The earlier year is played; it is saved only once a read finds the record empty | The earlier year is played and saved over the completed one | The earlier year is played in memory; the stored game stays until `keep_this_game`, `delete_save` or a new game with `replace` |

Without `replace`, `new_campaign` and `load_save` are refused with `replace_needed` while a campaign is played. With no campaign in memory: `new_campaign` needs `replace` only when the record holds a save that was announced by the load notice, and a save found by its own read is loaded and shown instead (refused with `replace_needed`); `delete_save` deletes a stored text that was announced, and loads and shows one it finds for the first time (refused with `save_conflict`); `keep_this_game` is refused with `no_campaign`.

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
| `seed=<number>` | The seed of the next new campaign the player starts. It never starts or replaces a campaign by itself, stored or held, readable or not |
| `fixture=<name>` | Starts from a prepared state (for example `midgame`, `design`, `complete`) built by pure functions in `src/sim`. It runs on a save slot in memory and neither reads nor writes the player's save |
| `nosave=1` | Does not read or write IndexedDB |

Test hooks never cost a player a save.

## Checks that guard the rules

| Rule | Where |
| --- | --- |
| Layers, absolute `/src/...` paths, `new URL(..., import.meta.url)`, `new Worker(...)` | ESLint `tevah/layers` |
| `src/sim`: no clock, timer, DOM, `Math.random`, `Intl`, `Temporal`, `WeakRef`, `.constructor`, `localeCompare`, `toLocale*` | ESLint `tevah/sim` and the `no-restricted-*` rules; its TypeScript project has no DOM |
| No file with the extension `.mts`, `.cts`, `.tsx` or `.jsx` under `src/`; no `.env*` file anywhere | ESLint (src) and `tests/unit/repo-files.test.ts` |
| No request to a remote host from the game, a tool or a test (local `127.0.0.1` and `localhost` are allowed); any request to jw.org or wol.jw.org names CONTRIBUTING section 1; `<link rel=prefetch|preload|preconnect|dns-prefetch>` | ESLint `tevah/no-network`; `npm run assets` for the `<link>` |
| The link that the player opens (`<a href>` to wol.jw.org, built by `chapterAddress` or listed in the content index) is the one allowed address | `src/content/` only |
| No text on the canvas or in the 3D scene, also through a computed member (`ctx[k]`, `THREE[k]`): no `fillText`, no `TextGeometry`, `FontLoader`, `CSS2DRenderer`, `CSS3DRenderer`, `CSS2DObject`, `CSS3DObject` or sprite text. Labels on the map are DOM elements that the interface positions | ESLint `tevah/no-canvas-text` (off in `src/render/label.ts` only); the lists of three.js and PixiJS text classes are in `tools/eslint-rules/canvas-text.ts`, and `tests/unit/canvas-text-list.test.ts` checks them against the packages once `three` or `pixi.js` is installed |
| three.js loaders may load a relative address (into `assets/`), never a remote one | ESLint `tevah/no-network`: `load`, `loadAsync`, `setPath` and `setResourcePath` are checked like `fetch` |
| Hidden values stay hidden: `src/ui`, `src/render`, `src/art`, `src/audio` and `src/i18n` work from `PlayerView` (`playerView(state)`). They may not import `GameState`, `Campaign`, `resolveSeason`, `endSeason`, `newGame`, `newCampaign`, `fixtureState`, `fixtureCampaign` and the other names that hold the state (list in `tools/eslint-rules/hidden.ts`), and may not read `unity`, `violence`, `safeAfter`, `preparedUntil` or `lastWarnTurn`. `src/app` holds the campaign | ESLint `tevah/hidden`; `tests/unit/lint-hidden.test.ts` |
| `import.meta.env` is read in `src/i18n/index.ts` only | ESLint `tevah/no-import-meta-env`; `tests/unit/two-builds.test.ts` builds `dist/` and `dist-e2e/` and proves they differ in that one flag |
| No skipped test (`it.skip`, `it.todo`, `it.skipIf`, `it.runIf`, `describe.skip`, `test.skip`, `test.fixme`, `xit`, ...) | ESLint `tevah/no-skipped-tests`. The one way to allow a skip: the line before it is a comment such as `// allowed skip, docs/progress.md: "<entry>"`, where the quoted text (eight characters or more) occurs in `docs/progress.md` |
| `// @ts-expect-error` and `// @ts-ignore` carry a reason on the same line | ESLint `@typescript-eslint/ban-ts-comment` |
| Text that appears later in a browser test (a toast, delayed text, a changed attribute, a panel built hidden and shown later) | the recorder (`tests/e2e/recorder.ts`) that the shared fixture `tests/e2e/fixtures.ts` installs in every test that takes `test` from it. That is enforced by the lint rule `tevah/fixture-only`: in `tests/e2e/`, `test` and `expect` may not be imported from `@playwright/test` (exempt: `fixtures.ts` and `pseudo-check.ts`) |
| The pseudo-language markers ⟦ ⟧ ⟪ ⟫ are made by `src/i18n/index.ts` only; numbers are marked only inside a template in `t()` | not exported; ESLint `tevah/no-marker-characters` for `src/` |
| A literal that names jw.org | ESLint `tevah/no-network`: an error everywhere except `src/content/` and `tests/unit/` (and the rule files) |

## Assets

The asset policy of CONTRIBUTING section 4 and decisions 36 to 38, as `npm run assets` (`tools/asset-check/`) checks it:

- Models, textures and fonts live under `assets/` and nowhere else. An image, model, font or video file anywhere else in the repository fails, except images under `docs/checkpoints/**` (screenshots for the maintainer), which must not reach `dist/`. An audio file fails everywhere. With no `assets/` folder the check passes.
- `assets/manifest.json` is `{ "files": [ ... ] }`. Each entry has `path` (from the repository root, forward slashes), `kind` (`model`, `texture` or `font`, matching the extension), `title`, `source`, `author`, `licence`, `date` (`YYYY-MM-DD`) and `sha256`, and may have `decision`, `note`, `licencePage` and `conversion`. `licencePage` is the `https` address of the licence page that was read on the day of download: it is required for every entry whose licence is not `own` (an approved other licence too) and forbidden for `own`. `conversion` is a free string telling how an original was converted (for example the `cwebp` command). Unknown keys fail. A generator for the file (`npm run assets:manifest`, `tools/assets/manifest.ts`) arrives with the first assets; until then the file is written by hand.
- Licences: `CC0-1.0` for a third-party model or texture, `OFL-1.1` for a font, `own` for a file made by this project's scripts (then `source` is a path in the repository that exists). Any other licence passes only with `decision` set to a number in `docs/decisions.md` whose row contains the asset's `path` or its `source` address, so the exception is written down for that asset by name.
- Licence and credit texts (`OFL*.txt`, `LICENSE*`, `COPYING*`, `*.license.txt`, `CREDITS.md`) may sit beside the assets and need no entry. `.DS_Store` is ignored. Source files (`.blend`, `.blend1`, `.psd`, `.xcf`, `.kra`, `.fbx`, `.obj`) must not be in `assets/` at all: the game loads `.glb`, and sources belong to the scripts in `tools/blender/`. The folders `node_modules`, `.git`, `dist`, `dist-e2e`, `coverage`, `playwright-report`, `test-results`, `.claude` and `tools/out` are skipped at the repository root only.
- The check fails on: a file under `assets/` with no entry; an entry with no file; a wrong checksum; a missing or empty field; a licence that is not allowed; an audio file; a remote address for an asset (or an embedded `data:` one) in `src/`, `index.html` or a style sheet; an asset in `dist/` (or `dist-e2e/`) that is not in the manifest or differs from it; `assets/` above `ASSET_BUDGET_BYTES` (25 MB, `tools/asset-check/check.ts`).
- **How assets reach the build:** `vite.config.ts` sets `publicDir: 'assets'`. Vite copies the folder as it is into the root of the build output (`assets/models/tree.glb` becomes `dist/models/tree.glb`) and serves it the same way in `npm run dev`. The build keeps relative paths (`base: './'`): code loads `'./models/tree.glb'`. `assets/manifest.json` is copied too and is harmless.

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
| `npm run assets` | The asset check (section "Assets" below); the gate runs it after the build |
| `npm run campaign` | Headless campaign harness: seeded campaigns with scripted strategies, no browser. Options `--seeds`, `--first-seed`, `--strategy` (repeatable), `--turn-limit`, `--json`, `--markdown`; files go to `tools/out/` (git-ignored). `-- --quick` runs the checks of the gate (under three seconds); the Markdown and JSON also hold a table per five-year band for each strategy |
| `npm run checkpoint -- <step>` | Screenshots in three viewports and the upright phone into `docs/checkpoints/<date>-<step>/`; `--fixture <name>` and `--name <label>` add another screen to the same folder; an existing `README.md` is kept |
| `npm run gate` | Everything that must pass before a merge (`CLAUDE.md`) |

## Publishing

`.github/workflows/ci.yml` runs the gate on every pull request and on every push to `main`. In the same workflow, a second job deploys the `dist/` of the gate run to GitHub Pages on a push to `main`, and only after the gate job has passed (decided 2026-12-05). The build uses relative paths, so it works under any address.
