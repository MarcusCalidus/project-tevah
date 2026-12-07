# Real time with pause: the plan

**Status: phase 0 of issue 37, written 2026-12-07 for the maintainer's approval. No game code has changed.** The rules are in `docs/rtwp-rules.md`; this file says what is reused, what changes in `CONTRIBUTING.md`, how the three layers are rebuilt and in which steps. It is kept until the refactor is merged and then folded into `docs/development.md`.

## 1. Where things stand

| Point | Found on 2026-12-07 |
| --- | --- |
| Issue 37 | Read with its one comment (the voice options for the narration) |
| `main` | At 27a1aaf, equal to `origin/main`; no open pull request |
| Still moving | CI's two runs on the last merges (pull requests 68 and 69) were not finished when this was written. The two publishing runs before them had failed on a time limit (progress entry of that evening), so the published game is older than `main` until a run is green |
| Not in `main` | Local branch `step/14b-still-animals`: three commits made after pull request 69 was merged (the fence's and wall's end and gap pieces removed, two model files deleted). No pull request. For the maintainer to decide (section 9) |
| Not in `main`, not ours | The music session's worktrees `step-06-audio` and `audio-samples` hold uncommitted work. Left alone |
| Tag `v1-turn-based` | Exists locally on 27a1aaf, made at 19:34 CET, not by this session. **Not pushed yet:** it is pushed when CI is green on that commit, so that the tag names a commit that passed its gate |
| Branch | `refactor/rtwp` made from 27a1aaf and pushed. Each step is a branch `step/NN-rtwp-…` off it with one pull request **into `refactor/rtwp`**; CI runs the whole gate on such a pull request (its trigger has no branch filter) and deploys nothing. `main` is not touched until the refactor has passed the gate and the maintainer's playtest (decision 165) |

## 2. What is reused and what is rebuilt

Four read-only audits of `main` at 27a1aaf (renderer and art; interface; sound; tools and tests) and the lead's reading of `src/sim`. A file is counted once.

| Layer | Kept as it is | Adapted | Replaced |
| --- | --- | --- | --- |
| `assets/`, `tools/blender/` | all models, textures, fonts, recordings | the ark's low-detail files and far shell, plant cards, the pen, horns (faces and shapes that were only right from the south) | none |
| `src/sim` (41 files) | every rule value in `data/`, `design.ts`, `mapgen.ts`, `hex.ts`, `paths.ts`, `random.ts`, ids | `world.ts`, `queries.ts`, `view.ts`, `validate.ts`, `campaign.ts` (format 6), `fixtures.ts` | `resolve.ts`, `orders.ts`, `outlook.ts`, `strategy.ts` with its data (the season, hex orders, the reference strategy) |
| `src/render`, `src/art` (60 files) | 31: models, assets, lighting, water, the tar coat, terrain tiles, palette, painters, herd bodies, contact shadows | 24: camera, input, gestures, picking, shaders, crops, figures, the ark's placer, objects, placement, people, herds, the planning view | 5: `art/family.ts` (the static layout of step 15), `art/sight.ts`, `art/overlays.ts`, `art/rims.ts`, `render/overlay.ts` |
| `src/ui` (46 files) | 31: design, skills, notes, title, the closing, panels' frames, portraits, stock pictures, glyphs, the tracker | 12: the play screen's shell, strip, family tiles, notices, failure and restore panels, `play.css`, the key helpers | 3: `hud.ts`, `season.ts`, `selection.ts` |
| `src/audio` (50 files) | all scores and the engine | the mixer and the facade (a duck for narration) | none |
| `src/app` | saving (`idb.ts`, `slot.ts`, tokens), options, fonts | the controller (a clock, speeds, pausing), `sound/index.ts` and `situation.ts` (events in place of report lines) | `controller/plan.ts` |
| `tools/`, `tests/` | strings, content check, asset check, lint rules, CI, the engine tests of the sound, the save tests | the campaign harness's frame, the checkpoint tool (camera directions), fixtures, most rule tests (same assertions, set up by ticks) | the harness's season loop and strategies, the tests of the season's resolution, `play.spec.ts`, `sound.spec.ts` in part |

**What steps 11 to 16 gave, and what becomes of it**

| Step | Stays | Changes |
| --- | --- | --- |
| 11 to 11d: the clay-and-reed interface, portraits, stock names, five layouts | tokens, frames, strip, tracker, portrait tiles, popover cards, all five layouts | the season card and end button give way to the speed bar, the roster and the drawer |
| 12 to 12h: sound wired, stage pieces, cue, mourning, short sounds | every piece, the rotation, the hold under instruction panels, the cue, mourning, the ambience | what triggers them: events of the simulation, no longer a season's report. The stroke for an order sounds for a role or an order; the season-end sound has no place any more |
| 13 to 13e: land, models, the ark's tar coat, grass, stumps | all of it | the grid lines leave the ground's shader; cards and stump blocks are made right from every side |
| 14, 14b: herds | the animals, their timetable, their bodies | horns are made safe from every side; the code that moves a body is shared with the family |
| 15, 15a, 15b: the family works where the plan sends them; taps judged by the finger | the figures, clips, props, the building ground's places, the gesture code | the simulation says where everybody is; the static layout goes |
| 16: content cleared | all 108 items stay cleared | items whose text changes are `needs-check` again (rules section 21 lists the notes) |

Two things the audits found that the records did not say plainly: **the season's playback of decision 124 was never built** (only its first phase was), so nothing has to be taken out; and the family's `walk` movement exists in the files and is used nowhere yet.

## 3. `CONTRIBUTING.md`: the lines that change

Line numbers are those of `main` at 27a1aaf. Nothing in sections 1 and 2 about scripture, theology or the household changes, nor the rules on symbols, assets, languages and the licence. The wording below is proposed and is applied only on the maintainer's word.

| Line | Says now | Would say |
| --- | --- | --- |
| 57 | A failure restarts the season | A failure returns the game to an earlier point (the start of the season, or of the season in which an alert came), paused, with the same message |
| 67, 131 | The detailed rules are in `docs/tier1-rules.md` | They are in `docs/rtwp-rules.md`; the tier 1 file keeps the turn-based game's rules, which that file builds on |
| 76 | … "The borders of hexes meet three at a time and are safe" | That sentence goes. Added: the outlines of work zones and the bounds of fields are uneven and never meet at right angles |
| 77 | "The selection mark is a hex outline" | The selection mark is a small hollow diamond on the ground, and a work zone a soft uneven outline with gaps (open point O4) |
| 87 | "The four turns of a year" | "The four seasons of a year" |
| 92 | "looks like a hex-map strategy game in general … bright terrain with clear tile borders" | looks like a builder game with a living map in general, and like no particular one: land without tile borders. "Nothing is taken from Civilization or any other game" stays, and holds for the games issue 37 names as the kind meant |
| 94 | "one prominent button to end the season" … "common to hex-map strategy games" | a bar for pause and speed … common to builder and strategy games |
| 96 | hold "from every angle the camera can reach … from several directions" | The camera turns all the way round: check from at least eight directions. A cure that depends on where the camera stands no longer holds; the shape itself has to be safe |
| 107 | "The map is alive, and the game stays turn-based" with the eight-second playback | Replaced: the game runs in real time and can be paused (Pause, 1×, 2×, 4×; what pauses it by itself); the simulation says where everybody is and the map shows it; the camera never moves by itself; every rule for a walking figure stays, with "two hexes" as 40 m; ways fork and never cross |
| 109 | Animations stop for reduced motion | Added, as the lead's reading: time still runs; figures change place without playing their movements, the mist stands still, the camera does not ease |
| 110 | Camera: zoom and move | Added: it turns round its ground point (right mouse button, Q and E, two fingers twisted), a compass button turns it back to north, and the tilt never shows the land's underside |
| 111 | "every selectable hex" … "the nearest hex" | everything that can be selected on the map … the nearest one |
| 113 | "a text-to-speech model with a stock voice" | a stock voice or a voice the model made from a description, never a voice cloned from a person (the issue's comment; to be confirmed); clips as `.m4a` or `.mp3`, loaded for the language in use when their scene is next |
| 119 | "The same seed and the same plans give the same game" | The same seed and the same actions at the same ticks give the same game. The core advances in fixed ticks that the controller asks for |
| 120 | "no network request of its own after it has loaded" | One exception: narration clips, from the game's own address (open point O5) |
| 124 | "deletes a restore point only when the player returns to an earlier year" | A yearly restore point only then; the points inside a year are replaced as time goes on |

Also changed with the first step on the branch: `CLAUDE.md` line 37 and the agent definitions `renderer.md`, `sim-core.md` and `ui-layout.md`, which still describe a hex map and the season's resolution. `README.md` line 3 ("turn-based … on a hex map") changes with the merge into `main`.

## 4. Phase 1: the simulation

**Shape.** A new engine in `src/sim/rt/` beside the season engine, which stays untouched and exported until the new one carries a whole campaign; then it is removed in one step. Rule values, the design step, the map and the seeded draws are shared. `src/sim` keeps its own TypeScript project without the DOM and its lint rules.

- **`step(state, actions) → { state, events }`** is the one function that advances time: pure, one tick, state as plain JSON. The controller owns the clock, the speed and the pause. Actions carry the tick they were given at, so a recorded list of actions replays a game exactly.
- **Determinism.** Positions in whole centimetres; only `+ − × ÷` and the square root on them; a lint rule bans the other `Math` functions in `src/sim/rt`; one test holds a fixed seed and action list to a fixed fingerprint, and CI runs it on another processor than the lead's machine.
- **Walking.** The network of ways is the tree of cheapest ways from home over explored land (`paths.ts` builds it today for the path cost). A walk is a list of points on it; a member's place moves along it by speed × tick. Because it is a tree, ways fork and never cross. It is built again when land is explored or a region changes state (384 nodes: well under a millisecond).
- **Members** are small state machines (role, zone, direct order, what they are doing, the walk, the load), run in the household's fixed order (rules sections 4 to 6).
- **Season ends** keep the arithmetic of `resolve.ts` steps 5 to 9 almost line for line (events, unity, food, regions, forests), which is why its tests keep their assertions.
- **Restore points and saves**: rules sections 13 and 18; format 6 with a migration from 5, tested on the two recorded saves the repository holds.
- **The harness.** A policy is a function from the player's view to actions, asked at every season's start and at every event that pauses. The reference policy plays a careful player. `npm run campaign -- --quick` stays in the gate (three seeds, the failure policies; a campaign is about 54,000 ticks and runs in well under a second); the full run plays 60 seeds for the balance agent, with the targets of rules section 19.
- **Cost.** 8 members and a few hundred map cells: the simulation is far lighter than the renderer at every speed.

## 5. Phase 2: the map

- **Camera.** `yaw` joins the camera's state; the camera is placed on a circle round its ground point; panning follows the yaw; easing takes the shorter way round; the tilt stays tied to the zoom; near the planning view the camera eases back to north, and that view stays flat and north-up; the camera's height is held above the land under it. Right-drag, Q and E, a two-finger twist in the gesture code, and a compass button in the interface.
- **No hexes.** Grid lines out of the ground's shader; the mist as a smooth field over explored land with a soft, slowly drifting edge; regions as feathered washes, `threatened` and `unsafe` still different in pattern and in lightness, and none of it in purple ribbons; fields as joined, uneven plots with low bounds; the planning view without hex lines; picking gives a point, a member or a zone.
- **Poses.** `Figures.setPoses` takes place, heading and movement per member each tick and changes a movement only when it changes; the renderer eases between ticks. The code that moves a herd animal is shared. The rules the static layout kept (clear of the mist, 40 m from the Nephilim, nobody in tar or water) become rules of the simulation or checks at run time.
- **The ark** grows without rebuilding every batch: only the bays that changed.
- **All round.** Every rule of CONTRIBUTING section 3 that was kept by placing something for a camera looking north is kept by shape instead: horns, round things near where people stand, tools, the staging, cards. The checkpoint tool takes each scene from eight directions; the unit tests of the art rules run over all directions.
- **Polish** on steps 13 to 15: ground cover in instances, surface kinds by slope and place, foliage variation, warmer low sun with cooler shade, haze with distance. Plants that are new to the game are checked as facts before they are drawn.
- **Hand-over for visual polish.** After the camera, the hex-free ground and the pose seam are merged, visual work can be done by someone else without touching the simulation's hand-over: `terrain.ts`, the ground and water parts of `shaders.ts`, colours and roughness in `art/ground.ts`, `painter.ts`, `lighting.ts`, `water.ts`, the cover and trees of `objects.ts` and `placement.ts`, `recolour.ts`, `quality.ts`. Not to be touched: `figures.ts`, `herds.ts`, `art/people.ts`, `art/ark.ts`, `render/ark.ts`, the pose and camera parts of `index.ts`. The contract: the height lookup, the mist's "shown" rule, the pose and tap interface.
- **Independent review (decision 166).** In this phase the checkpoint pictures and the design go to Gemini through the Antigravity command line for a review of the visual and 3D polish and of the design. Where the lead and that review differ, the maintainer decides.

## 6. Phase 3: interface, sound, texts

- **The seam first**: the controller's view (time, each member's state, the routine, alerts) and its actions (speed, roles, zones, direct orders, the routine), agreed before the interface is built against it. The HUD is no longer rebuilt as a whole on every change: time-driven parts update in place, so focus, scroll and open cards survive.
- **HUD**, in the look of steps 11 to 11d: a speed and time bar where the end button was (Pause, 1×, 2×, 4×, the season medallion with its progress, the year); the roster's eight tiles with role and what each is doing; a member's panel for role, zone and direct orders; a drawer for zones and the standing routine, as a card that scrolls inside itself (at 844 × 390 there is no room for a standing panel); notices at the edge that can be acted on (an alert with its recall, the food forecast, worn tools, the yearly reminder, a design that is needed); the compass.
- **Keyboard**: Space pauses, 1, 2 and 3 set the speed, Q and E turn; the live region announces what pauses the game and never the passing of time.
- **Sound**: pieces follow events (a stage finished, an alert, the gathering, a warning's response, mourning); the hold under instruction panels is unchanged; pausing the game never pauses the sound's clock and never speeds the music. Narration: a bus of its own, a duck on the music, clips decoded through the one decoder, a switch of its own, the asset check's `narration` kind as it is.
- **Texts**: about 150 interface keys worded for seasons and plans are written anew in English and German; the notes of rules section 21 by the `content` agent; `docs/how-to-play` in both languages.
- **Tests**: the page starts paused with a hook to step N ticks and to read the tick and every member's place, so no browser test waits for real time.

## 7. Saved games of the turn-based game

Proposed (open point O3): **they keep loading.** Format 6 with a migration from 5 (rules section 18): everything the household has and has built carries over, the members stand at home, and the game opens paused with one notice. Before the first write in the new format the old text is copied to a record of its own and never touched again, so a flaw in the migration can cost nobody a campaign. The tag `v1-turn-based` keeps the game that wrote those saves.

## 8. Steps

| Phase | Step | What |
| --- | --- | --- |
| 0 | 17 | This plan, the rules, the decisions, `CONTRIBUTING.md`, the agent definitions |
| 1 | 18 | The tick, the calendar and the season's end; places in metres; the network of ways; the determinism guards; the harness behind one seam |
| 1 | 19 | Roles, zones, loops, loads; practice, skills, tools; the ark's progress and checks |
| 1 | 20 | Direct orders; the standing routine; unity, the warning, disagreement, comfort |
| 1 | 21 | The alert, the recall, failures, restore points; format 6 and the migration |
| 1 | 22 | Policies, the quick checks, 60 seeds, the balance report and tuning |
| 2 | 23 | The camera's yaw, its controls and the compass |
| 2 | 24 | Hexes off the map: ground, mist, regions, fields, marks, the planning view |
| 2 | 25 | Poses for people and animals; the ark growing smoothly |
| 2 | 26 | Right from every side: art rules, models reworked, the checkpoint from eight directions |
| 2 | 27 | Land, foliage and light; the review through Antigravity |
| 3 | 28 | The controller's clock, speeds, pausing, saving, test hooks |
| 3 | 29 | The HUD, the drawer, notices, direct orders, failure and restore; strings in both languages |
| 3 | 30 | Sound on events; the narration's hooks |
| 3 | 31 | Notes, texts that changed, how to play; the content check |
| 4 | 32 | The season engine and its interface removed; browser tests rewritten; `docs/development.md`; the gate; the checkpoint; a build for the maintainer's playtest |

From step 28 to step 31 the new game is reached with a test hook while the old one stays the default, so the gate is green at every step and no check is weakened to keep it so.

## 9. Open for the maintainer

The six open points of the rules (section 22 there), and:

| # | Question |
| --- | --- |
| P1 | The three commits on `step/14b-still-animals` that are not in `main` (two model files deleted): into `refactor/rtwp` as a step of their own, into `main` before the tag, or dropped |
| P2 | The narration's voice: the issue's comment recommends a voice the model designs from a description, used as the reference for every clip. Decision 72 says "a stock voice". To be confirmed before any clip is made |
| P3 | What "start definition" covers once the decisions are back: the lead reads it as making this plan and the rules final and applying the `CONTRIBUTING.md` lines, with phase 1's code still waiting for the maintainer's go-ahead |
