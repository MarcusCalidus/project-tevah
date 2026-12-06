# Development

How the code of Project Tevah is laid out, what may import what, and which scripts exist. The rules behind this are in `CONTRIBUTING.md` section 5.

## Toolchain

Node 26 and npm (decided 2026-12-05). TypeScript in strict mode, Vite for the build, Vitest for unit tests, Playwright for browser tests, ESLint for lint. three.js (MIT) draws the map in 3D (decision 35); it is used by `src/render` only. The model set, textures and sky in `assets/` are served as Vite's public folder and loaded from relative addresses (`./models/…`); `src/render/assets.ts` reads `assets/manifest.json` to know what exists. A model `<name>_lod1` in the manifest is the low-detail version of `<name>`: the renderer shows it far out and at the low quality level, and without one it shows a tree without its foliage cards far out. Until the model set takes its colours from `src/art/palette.ts`, `src/render/recolour.ts` brings the needles' colours to the palette's tones when the set loads (cypress a dark warm green, pine a duller grey-green). The family's figures (`figure_<member>.glb`, their `_lod1`, the movements of `figure_moves.glb` and the props of `figure_props.glb`) are placed by `src/art/family.ts` from the `PlayerView` only (each member's hex and the last season's report; the evening is shown when all eight are at home and the report gives none of them work) and drawn by `src/render/figures.ts`; the map draws frames for them only while one in view moves and motion is allowed, at most 30 a second (20 at the low level; none on a software renderer, where they hold their calm frames), and for the water's shimmer only while explored water is in view. The village people (`villager_*`, `villager_moves.glb`) and the Nephilim (`nephilim_*`) are placed by `src/art/people.ts`: at each settlement the smith, sellers and buyers at the market stalls, two talking, one eating, one with a jar, a herder where there are tents; the Nephilim two or three per threatened or unsafe region, never on or beside a settlement and never within two steps of a family member. The ark's footprint is one levelled building ground (`src/art/site.ts` `buildingGround`, with a strip along the ark's row long enough for the longest design). The ark is put together from the art agent's kit (the contract is the docstring of `tools/blender/ark_build.py`) by `src/art/ark.ts` from the `PlayerView` only: `arkPlan` gives the bays (25 cubits each, east end at the building ground's `arkEast`, running west), which node of the kit stands in which bay with its position and scales (from the design's length, width, height, light gap and decks), how far each stage has come (step by step across the bays; the roof bay by bay from the west) and where the work goes on; a stage whose design section is not set shows nothing, and a wall height that needs the light gap uses no gap until it is set. Inside parts that later steps hide from every view the camera can reach (decks, rooms and the inside coat under a finished roof, a deck under a whole deck above it) are left out. `siteWork` follows the work with the gear (staging along the south wall where walls, upper decks, the roof or the outer coat are worked on, never taller than the wall beside it; stacks, a hewing trestle with its chips and tools, a tar pot, the log piles) and gives the family's places at it (hewers at a trestle's ends, joiners and coaters at the wall's foot past the staging, never in front of a level beam). `src/render/ark.ts` loads the kit and places it: full detail for the bays near the view, the `_lod1` files beyond and everywhere at the low level, the far stand-ins (`ark_far.glb`) for finished parts at the far zooms; the planning view shows the ark's outline, filled from the west as far as it is built. Before the frame's first timbers lie, the building ground shows the outline in pegs and lines once the design sets a length and width. The worn paths are one network (`src/art/features.ts` `pathNetwork`): routes share the hexes they pass and join and part at forks of three ways, a fork's ways leaving at a slant, never four ways in one point; they keep off the ark's row. Nothing of an unexplored hex is drawn or told (`src/render/explored.ts`): nothing stands on it or in the mist that spills over its border, its land lies level under the mist (`HeightGrid.reveal` in `src/render/heights.ts`, eased to the border of its explored neighbours), and the ground and planning pictures paint it in one plain tone (the painters' `shown`). The map has one light, the morning sun in the south-east (`src/art/light.ts`): the 3D sun and the art's pen take their direction from it, and every shadow falls to the north-west. Region rims are left out where a worn path or the river crosses them. On the 3D map the hex borders are drawn by the ground's shader after the light, 1.25 CSS px wide at every zoom, darker than light ground and lighter than dark ground; unexplored land lies under a flat, unlit mist with a feathered edge (`src/render/shaders.ts`). PixiJS is no longer used. Every dependency has a permissive license.

The herd animals (decision 102). Today the renderer shows the still models `cattle_`, `sheep_` and `goat_` + `standing` or `grazing` (kind `animal`), placed by `src/art/placement.ts`. Beside them lie the animated herd files, not yet wired: `herd_<animal>.glb` for `cow`, `bull`, `ewe`, `lamb`, `nanny` and `billy` (a skinned mesh in the rest pose, at most 900 triangles), each with `herd_<animal>_lod1.glb` (at most 300 triangles, same skeleton) for distance and the low quality level, and one `herd_moves.glb` with the clips `walk`, `idle`, `idle_headlow` and `eating` for every animal. To play one, as `src/render/figures.ts` does the people: load `herd_moves.glb` once; clone the animal's scene with `SkeletonUtils.clone`, give the clone an `AnimationMixer` and play a clip of the moves file on it (the tracks bind to the joints by name). Each file holds its size in a joint `size` under `root`, so one clip moves every size. The animal faces +X; while `walk` plays, move it along its facing at `extras.walkSpeed[animal]` metres a second from the moves file (a sheep or a goat may play the walk faster, then move it faster by the same factor). The meshes have smooth normals and their colours in `COLOR_0`: set `flatShading` (and `vertexColors`) on their material to get the facets the still models show. Cull a skinned animal by a sphere that holds it in every clip. The full contract is the docstring of `tools/blender/animals_build.py`.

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
  audio/                  Web Audio: the scores, the engine that plays them, and the rule for recorded instruments (see "Sound engine" below)
  render/                 the three.js map: terrain, objects (model library), water, overlays, camera, picking, planning view
  ui/                     the DOM interface (see "The interface" below): shell.ts, play/ (the play screen), design/, title/, notes/, skills/, panels/ (failure, complete, restore), preview.ts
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
- **The season plan** begins anew after every resolved season and after a return to a year, as `seasonPlan(campaign, previous)` in `src/sim` makes it (rules section 4: rest kept, no worship evening, no orders, and the skill in focus of the previous plan kept until it is learned, decision 123; the interface reads it from `plan().focusSkill` and computes nothing). It is kept whole on a restart of the season. A new campaign starts with `emptyPlan()`. The plan in the making is written to its own record after every change, so a reload starts with the kept focus too. The plan of the last resolved season stays readable through `lastPlan()`, so that a screen can offer it again; the controller never applies it by itself.
- **A failure is not saved.** After a reload the failed season is played again with the plan that was saved.
- **A completed campaign** allows a return to an earlier year only when the action carries the token of the stored completed game, because the return writes over it; restarting the season is refused with `campaign_complete`.
- **Saving:** the controller writes the campaign to IndexedDB as versioned JSON (`serializeCampaign`, restore points included, one per in-game year) after every resolved season, after a design change, a restart and a return to a year. The plan in the making is written at once, to a record of its own, after every change. Options (language, sound) are stored separately.

### The save slot

**A stored text T is replaced or deleted only if this controller wrote T itself or loaded T as the game it plays, or the player's action carried T's token, which the controller hands out only through `stored()` and its notices.** `tests/unit/app/saves-invariant.test.ts` checks this on seeded runs of two tabs and a failing store.

- **`stored()`** says what the controller knows to be in the campaign record: `{ state: 'unknown' }` (no read has succeeded, or the last one failed), `{ state: 'empty' }`, or `{ state: 'present', token, kind, turn?, year? }`. `kind` is `ours` (the game being played), `readable` (another game; `turn` and `year` say where it stands), `unreadable` or `newer`. `token` is a short fingerprint of exactly that text.
- **Consent is a token.** `new_campaign`, `delete_save`, `keep_this_game` and `return_to_year` from a completed campaign carry the token of the stored text they replace. The write is a compare and swap against exactly the text the token names. No token, or one that does not match what is stored at that moment: nothing is written or deleted, and `stored()` and the notice now show what was found, so that the player can be told and consent with its token.
- **`replace`** is about the game being played, not about stored text: `new_campaign` and `load_save` drop the game being played only with `replace: true`, otherwise they are refused with `replace_needed`.
- **The controller's own writes** (a season, a design change, a restart, a return to a year, the plan) need no token. Each is a compare and swap against the text this controller last wrote or loaded; a record that already holds the very text being written counts as written. A plan is written in one step with a look at the campaign record, and only beside the controller's own campaign text (or an empty record). In IndexedDB each write is one `readwrite` transaction, and `written` is reported only when it has completed; a failed or aborted one stores nothing and the write waits for a retry. If another writer got there first, nothing is written and the stored text is shown as another game's.
- **A read that fails** leaves the record `unknown`: play goes on in memory, nothing is written, and the controller reads again before its next write. **Every storage operation has a time limit**: a read, a compare and swap, a plan write or a delete that does not answer within `storageTimeoutMs` (a controller option, default 4 seconds, `STORAGE_TIMEOUT_MS`) counts as failed, the record becomes `unknown`, `saving()` says `unavailable`, and the action returns (`new_campaign` with the game in memory; `load_save`, `delete_save` and `keep_this_game` with `save_unreachable`), so the queue goes on. Whether a timed-out write landed is not known: the next operation reads first, and finds either the text the write tried to store or the text from before it, each recognised as what it was. A write that answers after its limit makes the record `unknown` again, and the game being played is saved again (reading first). IndexedDB has its own limit on an open and on each transaction (`indexedDbSaveStores(factory, { timeoutMs })`, default 4 seconds): a transaction that runs out is aborted, and may still commit.
- **`saving()`** is `ok`, `unavailable` (the record is unknown, or a write did not get through) or `conflict` (a game is played and another text is stored).
- **`notice()`** always matches `stored()`: `save_conflict` while a game is played and another readable game is stored; `save_unreadable` or `save_newer` while such a text is stored. With no game being played, a readable stored game is no conflict: `stored()` shows it and `load_save` plays it. Each notice carries the token of the text it speaks of, and a new `serial` whenever it speaks of another text.

What each action does to the stored text:

| Action | Record empty | Holds the game being played (`ours`) | Holds another text |
| --- | --- | --- | --- |
| `new_campaign` (`replace` while a game is played) | The new game is played and saved | With its token: the new game is saved over it. Without: the new game is played in memory, the stored one stays and becomes another game, and the result carries `save_conflict` | With its token: the new game is saved over it. Without: the new game is played in memory and the result carries the notice |
| `load_save` (`replace` while a game is played) | Refused: `no_save` | Played again from the stored text | Readable: played (nothing is written). Unreadable or newer: refused (`save_unreadable`, `save_newer`), nothing changes |
| `delete_save` | Refused: `no_save` | With its token: deleted, and the game ends. Without: refused, `save_conflict` | With its token: deleted; a game being played stays and is saved in its place. Without: refused, `save_conflict` |
| `keep_this_game` | Refused: `no_conflict` | Refused: `no_conflict` | With its token: the game being played is saved over it. Without: refused, `save_conflict` |
| `return_to_year` from a completed campaign | The earlier year is played and saved | With its token: the earlier year is saved over the completed game. Without: refused, `save_conflict` | With its token: saved over it. Without: refused, `save_conflict` |
| A season, a design change, a restart, the plan | Saved | Saved over it | Not saved: `saving()` is `conflict` |

While the record is `unknown`, `new_campaign`, `load_save` and `delete_save` read it first (`load_save` and `delete_save` are refused with `save_unreachable` if that fails), `keep_this_game` is refused with `no_conflict`, and the controller's own writes read it before they write. A new game is then played in memory, and it is saved once a later read finds the record empty or the player consents with a token.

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

## The interface

`src/app/main.ts` builds the controller (IndexedDB stores, memory with `?nosave=1`, or a fixture) and hands `mountShell` (`src/ui/shell.ts`) the controller, `mountMap` (the interface never imports `src/render`), the palette's CSS text, the ark sketch function, `newSeed`, `setLanguage` and an optional `onFirstGesture` (sound will hang on it).

- **The shell** chooses the screen from the controller's status and one piece of interface state, the open screen, reflected in `location.hash` (`#play`, `#design`, `#notes`, `#skills`, `#menu`). `screenFor` in `src/ui/play/logic.ts` holds the rule: no game shows the title; after a failure only the failure panel, the menu, the notes and the earlier years; the closing only once the ark is complete. The play screen (and with it the map) stays alive and hidden while another screen covers it. The title (mode `start` without a game, `menu` over one), notes, skills, failure, complete and restore are mounted with `deps` made from the controller; the title gets `stored()`, `notice()` and `saving()` straight from it and redraws on `subscribe`, and the shell adds the seed to a new game.
- **The play screen** (`src/ui/play/`): the map under a bar (season, amounts, unity word, stage, buttons), the plan (a sheet, docked beside the map from 1100 x 600), the hex panel, and a panel that must be read (the commission at turn 0, the report of a season). It holds only `UiState` (what is open, who is chosen); orders and settings go to the controller as actions. `compact` (narrow or low window: one line of bar, one sheet at a time, a "more" control) and `wide` follow two media queries.
- **The game opens on the title** (`titleFirst`), also with a stored game: the title offers "Continue" for the game that was loaded at startup. The test hooks (`fixture=`) open the play screen directly.
- **Keyboard:** with the map focused (it is a tab stop), the arrow keys move the selection to the neighbouring hex (`stepHex`: left and right along the row; up and down alternate right and left), the camera follows, the place is announced in a polite live region, and Enter or Space opens its hex panel; the focus returns to what opened a panel when it closes.
- **The closing** (status `complete`): the map stays behind the closing's two panels and the camera frames the whole finished ark (`arkRow`) in the part of the window the panel leaves free (the panel sits low, or at the right side on a low window). After the second panel, "Look at the ark" leaves the map free to move and zoom: the play screen then shows no plan and no hex panel, takes no tap as an order, and its bar has only the way back to the closing, the notes and the menu. "Back to the title" opens the menu as before; saving is not touched.
- **Ordering** works hex first (tap a hex, pick the member, pick an order) and member first (the plan's member row: "choose on the map", or a place from the suggested list, so that nothing depends on hitting a small hex).
- **The test hooks** `screen=<side screen>` mount one piece alone (`src/ui/preview.ts`); `tests/e2e/screens.spec.ts` uses them.

## Test hooks in the page

The page accepts these query parameters, for the browser tests and the checkpoint script:

| Parameter | Effect |
| --- | --- |
| `lang=en`, `lang=de`, `lang=xx` | Starts in that language (`xx` is the pseudo-language; it works only in `npm run dev` and in the browser tests' own build, never in the published build) |
| `seed=<number>` | The seed of the next new campaign the player starts. It never starts or replaces a campaign by itself, stored or held, readable or not |
| `fixture=<name>` | Starts from a prepared state (for example `start`, `midgame`, `design`, `complete`) built by pure functions in `src/sim`. It runs on a save slot in memory and neither reads nor writes the player's save. Without `screen`, the page shows the play screen on that state |
| `screen=design` | With `fixture`: the build-design screen of that state (`src/ui/design/`, full-window) instead of the map. The fixtures `start` (nothing set), `design` (a stage waits for its design), `midgame` (hull locked) and `late` (coating under way) give four states. The page sets `data-ready="1"` once the screen is drawn |
| `screen=title\|menu\|notes\|skills\|failure\|complete\|restore` | With `fixture`: that side screen alone, through `src/ui/preview.ts` (the real pieces with example `deps` made from the fixture's controller). `data-ready="1"` once it is drawn |
| `failure=design_mismatch` | With `fixture`: the play screen shows a failed season of that kind (`src/app/forced-failure.ts`; `available()` is what the real controller says after a failure), to test the way to the design screen and to take its pictures. It is for tests and pictures only, needs `?fixture=`, lives in memory, and shows a failure the controller is not in: no action reaches the controller, so the failure screen's buttons do nothing but "Look at the design" and its way back. Never used in a game |
| `panel=none` | With `fixture`: the play screen with the plan closed (also on a wide window, where it is docked otherwise), no start texts, and for the `complete` fixture the state "Look at the ark" at once (no closing panels). For pictures of the map, the ark and the home; the checkpoint tool uses it, and keeps one view per step without it (the screen as the player gets it) |
| `nosave=1` | Does not read or write IndexedDB |
| `still=1` | With `fixture`: no animation at all, and every picture of the map painted before it is shown (for screenshots) |
| `quality=low\|medium\|high` | With `fixture`: the map's quality level instead of the device's guess |
| `hex=<index>`, `zoom=<0 to 1>` | With `fixture`: where the map's camera starts (home and a middle zoom by default; 0 is the people's scale, a person about 67 px tall at 1440 × 900; 0.15 is where one hex fills most of the view; 1 is the planning view); `toward=<index>` starts the camera part of the way from `hex` towards that hex. When `hex` or `zoom` is given the camera stays where it says: the closing over a finished ark does not frame the ark (a real game has no hook and frames it) |

Test hooks never cost a player a save.

The map's container (`.map-view`) carries data attributes for browser tests: `data-map-ready`, `data-painted`, `data-assets` (the model set, textures and sky are loaded, or failed and the stand-ins stay), `data-figures` (how many of the family's figures stand on the map), `data-selected`, `data-zoom`, `data-centre-hex`, `data-quality`, `data-frames`. `src/render/index.ts` describes them and the map's interface.

## Checks that guard the rules

| Rule | Where |
| --- | --- |
| Layers, absolute `/src/...` paths, `new URL(..., import.meta.url)`, `new Worker(...)` | ESLint `tevah/layers` |
| `src/sim`: no clock, timer, DOM, `Math.random`, `Intl`, `Temporal`, `WeakRef`, `.constructor`, `localeCompare`, `toLocale*` | ESLint `tevah/sim` and the `no-restricted-*` rules; its TypeScript project has no DOM |
| No file with the extension `.mts`, `.cts`, `.tsx` or `.jsx` under `src/`; no `.env*` file anywhere | ESLint (src) and `tests/unit/repo-files.test.ts` |
| Every third-party asset is credited in `docs/assets.md`, generated from the manifest, with links to its source and licence | `npm run assets` (decision 63) |
| No request to a remote host from the game, a tool or a test (local `127.0.0.1` and `localhost` are allowed); any request to jw.org or wol.jw.org names CONTRIBUTING section 1; `<link rel=prefetch|preload|preconnect|dns-prefetch>` | ESLint `tevah/no-network`; `npm run assets` for the `<link>` |
| The link that the player opens (`<a href>` to wol.jw.org, built by `chapterAddress` or listed in the content index) is the one allowed address | `src/content/` only |
| No text on the canvas or in the 3D scene, also through a computed member (`ctx[k]`, `THREE[k]`): no `fillText`, no `TextGeometry`, `FontLoader`, `CSS2DRenderer`, `CSS3DRenderer`, `CSS2DObject`, `CSS3DObject` or sprite text. Labels on the map are DOM elements that the interface positions | ESLint `tevah/no-canvas-text` (off in `src/render/label.ts` only); the lists of three.js and PixiJS text classes are in `tools/eslint-rules/canvas-text.ts`, and `tests/unit/canvas-text-list.test.ts` checks them against the packages once `three` or `pixi.js` is installed |
| three.js loaders may load a relative address (into `assets/`), never a remote one | ESLint `tevah/no-network`: `load`, `loadAsync`, `setPath` and `setResourcePath` are checked like `fetch` |
| Hidden values stay hidden: `src/ui`, `src/render`, `src/art`, `src/audio` and `src/i18n` work from `PlayerView` (`playerView(state)`). They may not import `GameState`, `Campaign`, `resolveSeason`, `endSeason`, `newGame`, `newCampaign`, `fixtureState`, `fixtureCampaign` and the other names that hold the state (list in `tools/eslint-rules/hidden.ts`), and may not read `unity`, `violence`, `safeAfter`, `preparedUntil` or `lastWarnTurn`. `src/app` holds the campaign | ESLint `tevah/hidden`; `tests/unit/lint-hidden.test.ts` |
| `import.meta.env` is read in `src/i18n/index.ts` only | ESLint `tevah/no-import-meta-env`; `tests/unit/two-builds.test.ts` builds `dist/` and `dist-e2e/` and proves they differ in that one flag |
| No skipped test (`it.skip`, `it.todo`, `it.skipIf`, `it.runIf`, `describe.skip`, `test.skip`, `test.fixme`, `xit`, ...) | ESLint `tevah/no-skipped-tests`. The one way to allow a skip: the line before it is a comment such as `// allowed skip, docs/progress.md: "<entry>"`, where the quoted text (eight characters or more) occurs in `docs/progress.md` |
| No browser test that can `return` before its first `expect` (`tests/e2e`): a test that does not apply to a project is left out of that project with `testIgnore` in `playwright.config.ts`, never ended early | ESLint `tevah/no-vacuous-tests` (`tools/eslint-rules/vacuous-tests.ts`) |
| `// @ts-expect-error` and `// @ts-ignore` carry a reason on the same line | ESLint `@typescript-eslint/ban-ts-comment` |
| Text that appears later in a browser test (a toast, delayed text, a changed attribute, a panel built hidden and shown later) | the recorder (`tests/e2e/recorder.ts`) that the shared fixture `tests/e2e/fixtures.ts` installs in every test that takes `test` from it. That is enforced by the lint rule `tevah/fixture-only`: in `tests/e2e/`, `test` and `expect` may not be imported from `@playwright/test` (exempt: `fixtures.ts` and `pseudo-check.ts`) |
| The pseudo-language markers ⟦ ⟧ ⟪ ⟫ are made by `src/i18n/index.ts` only; numbers are marked only inside a template in `t()` | not exported; ESLint `tevah/no-marker-characters` for `src/` |
| A literal that names jw.org | ESLint `tevah/no-network`: an error everywhere except `src/content/` and `tests/unit/` (and the rule files) |

## Assets

The asset policy of CONTRIBUTING section 4 and decisions 36 to 38, as `npm run assets` (`tools/asset-check/`) checks it:

- Models, textures, fonts and recorded sound live under `assets/` and nowhere else. An image, model, font or video file anywhere else in the repository fails, except images under `docs/checkpoints/**` (screenshots for the maintainer), which must not reach `dist/`. **An audio file fails everywhere except under `assets/audio/`, on record, as one of three kinds** (decisions 72, 98, 110; see "Sound" below). With no `assets/` folder the check passes.
- `assets/manifest.json` is `{ "files": [ ... ] }`. Each entry has `path` (from the repository root, forward slashes), `kind` (`model`, `texture`, `font`, `sample`, `ambience` or `narration`, matching the file), `title`, `source`, `author`, `licence`, `date` (`YYYY-MM-DD`) and `sha256`, and may have `decision`, `note`, `licencePage`, `conversion`, `builtOn`, `changed` and `subject`. `licencePage` is the `https` address of the licence page that was read on the day of download: it is required for every entry whose licence is not `own` (an approved other licence too) and forbidden for `own`. `conversion` is a free string telling how an original was converted (for example the `cwebp` command). Unknown keys fail. A generator for the file (`npm run assets:manifest`, `tools/assets/manifest.ts`) arrives with the first assets; until then the file is written by hand.
- Licences: `CC0-1.0` for a third-party model or texture, `OFL-1.1` for a font, `own` for a file made by this project's scripts (then `source` is a path in the repository that exists). Any other licence for a model, texture or font passes only with `decision` set to a number in `docs/decisions.md` whose row contains the asset's `path` or its `source` address, so the exception is written down for that asset by name.
- **Credits (decision 63):** `docs/assets.md` lists every third-party asset with its author, a link to its page at the source and a link to its licence. It is generated from the manifest by `tools/assets/credits.ts` (`npm run assets:doc`, no date in it) and must not be edited by hand. `npm run assets` fails when it is missing or differs, and when a third-party entry's `source` is not an `https` address with a path beyond the site's root or its `licencePage` is not `https`. The README links to it.
- Licence and credit texts (`OFL*.txt`, `LICENSE*`, `COPYING*`, `*.license.txt`, `CREDITS.md`) may sit beside the assets and need no entry. `.DS_Store` is ignored. Source files (`.blend`, `.blend1`, `.psd`, `.xcf`, `.kra`, `.fbx`, `.obj`) must not be in `assets/` at all: the game loads `.glb`, and sources belong to the scripts in `tools/blender/`. The folders `node_modules`, `.git`, `dist`, `dist-e2e`, `coverage`, `playwright-report`, `test-results`, `.claude` and `tools/out` are skipped at the repository root only.
- The check fails on: a file under `assets/` with no entry; an entry with no file; a wrong checksum; a missing or empty field; a licence that is not allowed; an audio file that is outside `assets/audio/`, off the record, of a kind or licence the rule does not allow, or a score file (`.mid`); a CC BY file without its credit fields; a remote address for an asset (or an embedded `data:` one) in `src/`, `index.html` or a style sheet; an asset in `dist/` (or `dist-e2e/`) that is not in the manifest or differs from it; a size limit: **two limits**, each failing on its own (CONTRIBUTING section 4). `ASSET_BUDGET_BYTES` is 32 MiB (decision 133) for every counted file under `assets/` outside `assets/audio/` (models, textures, fonts); `AUDIO_BUDGET_BYTES` is 40 MiB (decision 121) for every counted file under `assets/audio/`. Counted means: not the manifest, not `.gitkeep`, not a licence text, so a licence text under `assets/audio/` counts in neither. **A licence text** has a licence name (`OFL*.txt`, `LICENSE*`, `COPYING*`, `*.license.txt`, `CREDITS.md`, with no extension, `.txt` or `.md`) and reads as text: at most 64 KiB (`LICENCE_TEXT_MAX_BYTES`; the largest today is 4,579 bytes), valid UTF-8, no NUL byte, and it does not begin as audio, an image, a model, a font or an archive. A file with such a name that is not one is refused with the reason, and counts against its limit like any file. A file under `assets/audio/` that is no sound file is refused, so it cannot hide there. The numbers are in `tools/asset-check/limits.json`, read by `tools/asset-check/check.ts` and by `tools/blender/build.py` (a unit test makes sure neither keeps a copy); `npm run assets` prints both sums against their limits.
- **CC BY credit (any kind).** A file under a `CC-BY-x.y` licence needs, besides `author`, `title`, `source` (the page) and `licencePage` (the licence's page at `https://creativecommons.org/licenses/by/<version>/`), the field `changed` (`true` or `false`: whether the file differs from the original; when `true`, `conversion` or `note` says what changed). The check fails when one is missing. `docs/assets.md` has a "Credits" section that lists every such file with these. Only licences of exactly the form `CC-BY-<version>` count: `-SA`, `-NC` and `-ND` are none of them and stay refused.
- **A model under CC BY** (decision 100) is allowed only when its entry says `"subject": "animal"` or `"subject": "person"`; any other model, and every texture and font, still needs CC0 (font: OFL) or a `decision` naming it. Another attribution-only free licence still goes through `decision`.
- **Sound** (decisions 72, 98, 110). The three kinds and where they live: `sample` (one recorded note or stroke of an instrument or a choir) under `assets/audio/samples/<instrument>/`, `ambience` (an ambient recording) under `assets/audio/ambience/<name>/`, and `narration` (a pre-made speech clip) under `assets/audio/narration/<language>/`. **Every file has its own entry** (no entry covers a folder): then "every file is on record" means exactly that, each file has its own checksum, and the credits page and the build comparison need no second shape. A tool generates the entries from a folder when many small files share one source. A `sample` or an `ambience` file needs the licence `CC0-1.0` or `CC-BY-4.0`; no `decision` lifts that, and `own` is refused (a recording is made by others). A `narration` clip needs licence `own`, `source` the script that made it, and `builtOn` naming the text-to-speech model with its licence page. A score file (`.mid`, `.midi`) is refused everywhere. An audio file in `dist/` or `dist-e2e/` must be in the manifest as one of the three kinds with the same checksum. The kind must fit the folder; a recording that is not on record, outside `assets/`, of another kind or under another licence fails with a message that names the rule.
- **What a file's first bytes say** (renamed files do not pass). A file listed as audio must begin as the audio its extension names (OggS for `.ogg`, two consecutive MPEG frames or an ID3 tag for `.mp3`, RIFF/WAVE, fLaC, `ftyp` of an audio brand, EBML for `.weba`/`.mka`, ASF for `.wma`, AMR, and so on) and not as an image, model or font; a file with another name that begins as audio is refused outside `assets/audio/`, in `assets/`, and in a build output. MPEG and ADTS count only with two consecutive valid frame headers, so a raw model buffer that begins `FF Ex` passes. A screenshot under `docs/checkpoints/` must begin as the image its extension names.
- **How assets reach the build:** `vite.config.ts` sets `publicDir: 'assets'`. Vite copies the folder as it is into the root of the build output (`assets/models/tree.glb` becomes `dist/models/tree.glb`) and serves it the same way in `npm run dev`. The build keeps relative paths (`base: './'`): code loads `'./models/tree.glb'`. `assets/manifest.json` is copied too and is harmless.

## Ports

The gate starts servers: the browser tests use the base port and the base port plus 1 (the deployed build and the pseudo-language build), and the unit test of the checkpoint script uses the base port plus 2. A server that is already running is never reused. To let two checkouts (for example two git worktrees) run `npm run gate` at the same time, each needs its own base:

- `TEVAH_PORT_BASE=<number>` sets it (`TEVAH_E2E_PORT` is the old name and still works).
- Without it the base comes from the path of the checkout, a number from 4200 to 9190 in steps of 10 (`tools/lib/ports.ts`), so two checkouts normally differ. If two happen to share one, the second run stops with a "port already used" message; set `TEVAH_PORT_BASE` in one of them.

## Browser tests: projects, workers and time limits

A test runs only in a project where it asserts something: a spec that does not apply to a project is left out of it in `playwright.config.ts` (`testIgnore`), never ended early with a `return`. Specs by project (Y = runs there; "before" was Y in all eight projects for every spec, except `title.spec` which was not in `phone-portrait`):

| Spec | desktop 1440×900 | tablet 1180×820 | phone-landscape 844×390 | phone-portrait 390×844 | tablet-portrait, desktop-narrow, tablet-slide-over | phone-landscape-slow (CPU ×6) | map-heavy (1440×900) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `map.spec.ts` (camera, mouse, keys, stillness; first test in en and de) | Y | Y | Y | no (see `map-rotate`) | no (before: yes) | no (before: yes) | no |
| `map-touch.spec.ts` (two fingers; touch screens only) | no (no touch) | Y | Y | no | no | no | no |
| `map-phone.spec.ts` (opening zoom on the landscape phone) | no | no | Y | no | no | no | no |
| `map-rotate.spec.ts` (the rotate screen hides the map, en and de) | no | no | no | Y | no | no | no |
| `map-smoke.spec.ts` (loads, ready, one tap selects) | no | no | no | no | no | Y | no |
| `map-heavy.spec.ts` (medium-quality shimmer, region rim; serial) | no | no | no | no | no | no | Y (before: desktop only) |
| `pseudo.spec.ts` (title screen in the pseudo-language) | Y | Y | Y | Y | Y | Y | no |
| `pseudo-walk.spec.ts` (walk over all fixtures, lowest quality, still map) | Y | Y | Y | Y | Y | no (same viewport as phone-landscape, where it runs unthrottled; which text is shown does not depend on the processor's speed: the lead's decision) | no |
| `play.spec.ts` (the play screen; the three sizes of the gate only) | Y | Y | Y | no (see `rotate-screens`) | no | no | no |
| `play-narrow.spec.ts` (the play screen on an upright tablet and in narrow windows: layout, plan, hex panel, report, bar screens, one season) | no | no | no | no | Y | no | no |
| `fonts.spec.ts` (the two typefaces: no change of face in view with the files late or early; which kind of text takes which face) | Y | Y | Y | no | Y | no | no |
| `closing.spec.ts` (the finished ark: the map behind the closing, the whole ark in view, "Look at the ark") | Y | Y | Y | no | Y | no | no |
| `screens.spec.ts`, `design.spec.ts`, `title.spec.ts` | Y | Y | Y | no (see `rotate-screens`) | Y | Y | no |
| `rotate-screens.spec.ts` (the rotate screen hides every screen the specs above open) | no | no | no | Y | no | no | no |
| `layout`, `rotate`, `prod`, `pseudo-check` | Y | Y | Y | Y | Y | Y | no |

Proof that no test disappeared when specs are moved: `npx playwright test --list --reporter=json > list.json` before and after, then `node tools/e2e-compare/compare.ts before.json after.json` prints every pair of project and test title that is in the first list and not in the second (each must be explained: moved to another spec, or not applicable for a written reason).

Workers: `TEVAH_E2E_WORKERS=<n>` sets them; otherwise 2 on CI (the runner has 4 cores and draws in software) and half the cores locally. Run with `TEVAH_E2E_WORKERS=2` on a loaded machine. `retries` stays 0. Specs that open the 3D map set a time limit of 120 s (the heavy file 400 s, the smoke test 300 s) so that a software renderer cannot run into it; no test asserts on elapsed time. A wait that observes that nothing is drawn stays a wait on purpose.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run clean` | Removes the build outputs `dist/` and `dist-e2e/`; the gate runs it first, then `build` and `build:e2e`, so the asset check compares the models in both outputs with the manifest on files this gate has just built, never on a left-over from an earlier run |
| `npm run build` | Production build into `dist/` |
| `npm run build:e2e` | The same build with `--mode e2e` into `dist-e2e/`, the only difference being that `?lang=xx` works; used by the browser tests |
| `npm run preview` | Serves `dist/` |
| `npm run lint` | ESLint, including the import rules in the table above |
| `npm run typecheck` | Type check of every TypeScript project |
| `npm run strings` | String check: missing, orphan, stale and unused keys |
| `npm run content:sync` | See above; `-- --report` lists every item cleared with `[x]`, with its fingerprints |
| `npm run test:unit` | Vitest |
| `npm run test:e2e` | Playwright at 1440×900, 1180×820 and 844×390, in English and German (ports: see above) |
| `npm run assets:doc` | Writes `docs/assets.md` (every third-party asset with links to its page and licence) from `assets/manifest.json`; `npm run assets:manifest` does it too; `npm run assets` fails when the page is out of date |
| `npm run assets` | The asset check (section "Assets" below); the gate runs it after the build |
| `npm run campaign` | Headless campaign harness: seeded campaigns with scripted strategies, no browser. Options `--seeds`, `--first-seed`, `--strategy` (repeatable), `--turn-limit`, `--json`, `--markdown`; files go to `tools/out/` (git-ignored). `-- --quick` runs the checks of the gate (under three seconds); the Markdown and JSON also hold a table per five-year band for each strategy |
| `npm run checkpoint -- <step>` | Screenshots in three viewports and the upright phone into `docs/checkpoints/<date>-<step>/`; `--fixture <name>` and `--name <label>` add another screen to the same folder; an existing `README.md` is kept. On a fixture page it waits until the map reports `data-painted` and `data-assets`. `--map` with a fixture (the step `map` implies it, so `npm run checkpoint -- map --fixture midgame`) shoots the map checkpoint instead (`tools/checkpoint/views.ts`): per viewport the planning view, a middle zoom round home, a close view of home and the building ground and the home scene at the closest zoom (`--home`, or the step `home`, shoots only that: `npm run checkpoint -- home --fixture start`), and at the desktop size a settlement with tents and a smithy, a forest edge, a threatened region beside an unsafe one, and the ark (`--ark`, or the step `ark`, shoots only that and the home scene: the building ground at a middle zoom, in every viewport once the ark is complete, and the closest zoom at the bay under work); still, at the high quality level, English only (the map holds no words) |
| `npm run gate` | Everything that must pass before a merge (`CLAUDE.md`) |

## Publishing

`.github/workflows/ci.yml` runs the gate on every pull request and on every push to `main`. In the same workflow, a second job deploys the `dist/` of the gate run to GitHub Pages on a push to `main`, and only after the gate job has passed (decided 2026-12-05). The build uses relative paths, so it works under any address.

## Sound engine

`src/audio` plays through one `AudioContext` and is reached through `createAudio()` in `src/audio/index.ts`; nothing is made and nothing sounds before `unlock()`. A piece is a score under `music/`, built into a timeline. `engine/transport.ts` hands a timeline's notes out against the audio clock, `engine/player.ts` sets the instruments of one piece up on the mixer, and `engine/program.ts` decides what plays when: the music, a rotation of pieces with a silence between them, a piece in between, and the silence under an instruction panel (`hold()` and `release()`). `engine/mixer.ts` sums the music and the single sounds on a bus each, through one generated room, a limiter and the volume. `engine/recorded.ts` decides for every piece that begins whether recorded instruments play it or the synthesized ones (decision 115); it makes no request and unpacks nothing, and what unpacks recordings is handed in through `useRecorded()`. Until something is handed in, every piece is played by the synthesized instruments. The interface does not call the engine yet.
