# Real time with pause: the plan

**Status: the definition of 2026-12-07 (phase 0 of issue 37), kept current as the steps are built. The maintainer gave the go-ahead for phase 1 on 2026-12-07; phase 1 (steps 18 to 22) and step 23 are merged into `refactor/rtwp`, and `docs/progress.md` says how far each step has come.** The rules are in `docs/rtwp-rules.md`; this file says what is reused, what changed in `CONTRIBUTING.md`, how the three layers are rebuilt and in which steps. It is kept until the refactor is merged and then folded into `docs/development.md`.

## 1. Where things stand

| Point | On 2026-12-07 |
| --- | --- |
| Issue 37 | Read with its one comment (the voice options for the narration) |
| `main` | At 27a1aaf; no open pull request. Not touched by the refactor until the whole of it has passed the gate and the maintainer's playtest (decision 165) |
| Tag `v1-turn-based` | On GitHub at 27a1aaf. The maintainer said not to wait for CI on `main` for it (decision 167) |
| Branch | `refactor/rtwp`, made from 27a1aaf, on GitHub. Each step is a branch `step/NN-rtwp-…` off it with one pull request **into `refactor/rtwp`**; CI runs the whole gate on such a pull request (its trigger has no branch filter) and deploys nothing |
| Phase 0 | This step, 17: the plan, the rules, decisions 156 to 181, `CONTRIBUTING.md`. The rules draft was reviewed by Gemini 4 Neon through the Antigravity command line (decision 166), and the maintainer answered fourteen questions (decisions 168 to 181) |
| Left alone | The music session's worktrees `step-06-audio` and `audio-samples`, which hold uncommitted work that is not ours |

## 2. What is reused and what is rebuilt

Four read-only audits of `main` at 27a1aaf (renderer and art; interface; sound; tools and tests) and the lead's reading of `src/sim`. A file is counted once.

| Layer | Kept as it is | Adapted | Replaced |
| --- | --- | --- | --- |
| `assets/`, `tools/blender/` | all models, textures, fonts, recordings | the ark's low-detail files and far shell, plant cards, the pen, horns (faces and shapes that were only right from the south) | none |
| `src/sim` (41 files) | every rule value in `data/`, `design.ts`, `mapgen.ts`, `hex.ts`, `paths.ts`, `random.ts`, ids | `world.ts`, `queries.ts`, `view.ts`, `validate.ts`, `campaign.ts` (format 6), `fixtures.ts` | `resolve.ts`, `orders.ts`, `outlook.ts`, `strategy.ts` with its data (the season, hex orders, the reference strategy) |
| `src/render`, `src/art` (60 files) | 31: models, assets, lighting, water, the tar coat, terrain tiles, palette, painters, herd bodies, contact shadows | 25: camera, input, gestures, picking, shaders, crops, figures, the ark's placer, objects, placement, people, herds, the planning view, and `art/family.ts` (the layout of step 15 keeps placing a member inside a place) | 4: `art/sight.ts`, `art/overlays.ts`, `art/rims.ts`, `render/overlay.ts` |
| `src/ui` (46 files) | 31: design, skills, notes, title, the closing, panels' frames, portraits, stock pictures, glyphs, the tracker | 12: the play screen's shell, strip, family tiles, notices, failure and restore panels, `play.css`, the key helpers | 3: `hud.ts`, `season.ts`, `selection.ts` |
| `src/audio` (50 files) | all scores and the engine | the mixer and the facade (a duck for narration) | none |
| `src/app` | saving (`idb.ts`, `slot.ts`, tokens), options, fonts | the controller (a clock, speeds, pausing), `sound/index.ts` and `situation.ts` (events in place of report lines) | `controller/plan.ts` |
| `tools/`, `tests/` | strings, content check, asset check, lint rules, CI, the engine tests of the sound, the save tests | the campaign harness's frame, the checkpoint tool (camera directions), fixtures, most rule tests (same assertions, set up by ticks) | the harness's season loop and strategies, the tests of the season's resolution, `play.spec.ts`, `sound.spec.ts` in part |

**What steps 11 to 16 gave, and what becomes of it**

| Step | Stays | Changes |
| --- | --- | --- |
| 11 to 11d: the clay-and-reed interface, portraits, stock names, five layouts | tokens, frames, strip, tracker, portrait tiles, popover cards, all five layouts | the season card and end button give way to the speed bar, the roster and the drawer |
| 12 to 12h: sound wired, stage pieces, cue, mourning, short sounds | every piece, the rotation, the hold under instruction panels, the cue, mourning, the ambience | what triggers them: events of the simulation, no longer a season's report. The stroke for an order sounds for a role or an order; the season's end has no sound any more (decision 179) |
| 13 to 13e: land, models, the ark's tar coat, grass, stumps | all of it | the grid lines leave the ground's shader; cards and stump blocks are made right from every side |
| 14, 14b: herds | the animals, their timetable, their bodies | horns are made safe from every side; the code that moves a body is shared with the family |
| 15, 15a, 15b: the family works where the plan sends them; taps judged by the finger | the figures, clips, props, the building ground's places, the layout of a member inside a place, the gesture code | the simulation says which place everybody is at and walks them between places |
| 16: content cleared | all 108 items stay cleared | items whose text changes are `needs-check` again (rules section 21 lists the notes) |

Two things the audits found that the records did not say plainly: **the season's playback of decision 124 was never built** (only its first phase was), so nothing has to be taken out; and the family's `walk` movement exists in the files and is used nowhere yet.

## 3. `CONTRIBUTING.md`: the lines changed in this step

Line numbers are those of `main` at 27a1aaf. The rules on scripture, on theology and on symbols are not loosened by any of them; section 2 changes in three places where it named the plan, the season and the rules' file, and section 3 in three where it named hexes and turns. Where a new sentence is the lead's reading and not a decision, the line says so and `docs/progress.md` lists it.

| Line | Said | Says now |
| --- | --- | --- |
| 56 | "the plan says so before the season ends" (the note of decision 64) | the game says so when a further member is sent to warn |
| 57 | A failure restarts the season | A failure returns the game to an earlier point, paused, with the same message |
| 67, 131 | The detailed rules are in `docs/tier1-rules.md` | They are in `docs/rtwp-rules.md`; the tier 1 file keeps the turn-based game's rules, on which that file builds |
| 76 | "The borders of hexes meet three at a time and are safe" | That sentence is gone. Added: the outlines of work zones and the bounds of fields are uneven and never meet at right angles |
| 77 | "The selection mark is a hex outline" | A small hollow diamond on the ground at a member's feet, drawn heavier and in another colour than the diamond at a path's end; a work zone a soft, uneven outline with irregular gaps; never a ring (decision 176) |
| 87 | "The four turns of a year" | "The four seasons of a year" |
| 92 | "looks like a hex-map strategy game in general … clear tile borders" | looks like a builder game with a living map in general, and like no particular one: land without tile borders. "Nothing is taken from Civilization or any other game" stays |
| 94 | "one prominent button to end the season" … "common to hex-map strategy games" | a bar for pause and speed … common to builder and strategy games |
| 96 | hold "from every angle the camera can reach … from several directions" | The camera turns all the way round: check from at least eight directions. A cure that depends on where the camera stands no longer holds; the shape itself has to be safe |
| 98 | Not allowed: "anything loaded from a server while the game runs" | The same, with the narration clips as the one exception named below it |
| 107 | "The map is alive, and the game stays turn-based", with the eight-second playback | Replaced: the game runs in real time and can be paused; what pauses it by itself; the simulation says where everybody is; the camera never moves or turns by itself; every rule for a walking figure stays, with "two hexes" as 40 m; ways fork and never cross; time lapse |
| 109 | Animations stop for reduced motion | Added, as the lead's reading: time still runs; figures change place without playing their movements, the mist stands still |
| 110 | Camera: zoom and move | Added: it turns round its ground point (right mouse button, Q and E, two fingers twisted), a compass button turns it back to north, and the tilt never shows the land's underside |
| 111 | "every selectable hex" … "the nearest hex" | everything that can be selected on the map … the nearest one |
| 113 | "The intro and the cut scenes"; "a text-to-speech model with a stock voice" | The intro, key moments of the story, milestones and the closing (decision 164); a voice the model designs from a description, never one cloned from a person (decision 178); clips as `.m4a` or `.mp3`, loaded for the language in use when their scene is next and only while narration is on (decision 177) |
| 119 | "The same seed and the same plans give the same game" | The same seed and the same actions at the same ticks give the same game. The core advances in fixed ticks that the controller asks for |
| 120 | "no network request of its own after it has loaded" | One exception: narration clips, from the game's own address (decision 177) |
| 124 | "deletes a restore point only when the player returns to an earlier year" | A yearly restore point only then; the points inside a year are replaced as time goes on |

Line 112 (the recorded instruments and ambience "never later on demand") stands as it is: it speaks of those recordings only.

Also changed in this step: `CLAUDE.md` and `AGENTS.md` name the two new documents and the refactor's branch. The agent definitions `renderer.md`, `sim-core.md` and `ui-layout.md`, which still describe a hex map and the season's resolution, change with the first step of the phase they serve. `README.md` line 3 ("turn-based … on a hex map") changes with the merge into `main`.

## 4. Phase 1: the simulation

**Shape.** A new engine in `src/sim/rt/` beside the season engine, which stays untouched and exported until the new one carries a whole campaign; then it is removed in one step. Rule values, the design step, the map and the seeded draws are shared. `src/sim` keeps its own TypeScript project without the DOM and its lint rules.

- **`tick(state) → { state, events }`** advances time by one tick, and **`act(state, action) → state`** carries out one action of the player at once, also while the game is paused. Both are pure, and the state is plain JSON. The controller owns the clock, the speed and the pause. A recorded list of actions with their ticks replays a game exactly.
- **Determinism.** A place on a way as the stretch and whole millimetres along it; a direction as two whole numbers; only `+ − × ÷` and the square root; a lint rule bans the other `Math` functions in `src/sim/rt`; one test holds a fixed seed and action list to a fixed fingerprint, and CI runs it on another processor than the lead's machine.
- **Exact on the ways, by place inside a place.** The simulation walks a member along the network point by point, and at a place of work it knows only the place: a piece of land in a zone, the building ground, home, a settlement's edge. Where exactly a figure stands inside a place stays with the layout code of step 15, whose rules (clear of the mist, never in tar or water, a place for each of the eight at the building ground) keep their home.
- **Walking.** The network of ways is the tree of cheapest ways from home over explored land (`paths.ts` builds it today for the path cost). Because it is a tree, ways fork and never cross. It is built again when land is explored or a region changes state (384 nodes: well under a millisecond).
- **Members** are small state machines (role, zone, direct order, what they are doing, the walk, the load), run in the household's fixed order (rules sections 4 to 6). Nobody enters a `threatened` region unasked, so a failure by danger always follows an alert the player was shown and a choice the player made.
- **Season ends** keep the arithmetic of `resolve.ts` steps 5 to 9 almost line for line (events, unity, food, regions, forests), which is why its tests keep their assertions.
- **Restore points and saves**: rules sections 13 and 18; format 6 with a migration from 5, tested on the two recorded saves the repository holds.
- **The harness.** A policy is a function from the player's view to actions, asked at every season's start and at every event that pauses. The reference policy plays a careful player. `npm run campaign -- --quick` stays in the gate (three seeds, the failure policies; a campaign is about 54,000 ticks and runs in well under a second); the full run plays 60 seeds for the balance agent, with the targets of rules section 19.
- **Cost.** 8 members and a few hundred map cells: the simulation is far lighter than the renderer at every speed. On a device that cannot keep its frames, the game asks for fewer ticks and time runs slower; it never skips rules to keep up.

## 5. Phase 2: the map

- **Camera.** `yaw` joins the camera's state; the camera is placed on a circle round its ground point; panning follows the yaw; easing takes the shorter way round; the tilt stays tied to the zoom; the camera's height is held above the land under it. Right-drag, Q and E, a two-finger twist in the gesture code, and a compass button in the interface. **The camera never moves or turns by itself** (decision 127): the far planning view stays flat and turns with the camera, and only the compass button turns the view back to north. Until step 26 the view turns only with `?turn=1` (`docs/progress.md`, U55).
- **No hexes.** Grid lines out of the ground's shader; the mist as a smooth field over explored land with a soft, slowly drifting edge; regions as feathered washes, `threatened` and `unsafe` still different in pattern and in lightness, and none of it in purple ribbons; fields as joined, uneven plots with low bounds; the planning view without hex lines; picking gives a point, a member or a zone. **Decided on 2026-12-08 (decisions 208 to 212):** land under threat is a pale tint, clearly amber and mottled, and unsafe land stays even and dark (three versions of the threatened wash go to the maintainer as pictures); the fields are joined plots with straighter sides and rough, broken berms; close up the diamond at a selected member's feet is hidden by what stands in front of it; the planning view, which still shows the lattice in the places of its marks and in its edges, is cured in a small step of its own after the map is joined to the play screen; the mist gets its texture with the polish below.
- **Marks** (decision 176). A selected member has a small hollow diamond on the ground at the feet, heavier and in another colour than the diamond at a path's end. A work zone is a soft, uneven outline with irregular gaps, shown while it is chosen or being set. Its area on shown land is tinted faintly in the same pale tone, ending softly at the outline (decision 256): on the ground only, never over water or hidden land, and weaker than and unlike the washes of threatened and unsafe regions. The place an errand or a zone is aimed at shows the small diamond of a path's end while it is being set. No route lines are drawn: the member who walks is the preview (decision 128). Never a ring, a "+" or an "x".
- **Poses.** The renderer takes, each tick, where every member is: a point and direction on a way, or a place and what is done there; it eases between ticks and lets the layout place the figure inside a place. The code that moves a herd animal is shared. A member who walks straight across their work zone (decision 193, rules section 3) is shown walking and nothing else: such a walk leaves no worn track and no line on the map, so two of them that meet draw nothing that crosses (CONTRIBUTING section 3).
- **The ark** grows without rebuilding every batch: only the bays that changed.
- **All round.** Every rule of CONTRIBUTING section 3 that was kept by placing something for a camera looking north is kept by shape instead: horns, round things near where people stand, tools, the staging, cards, the ledge at the Nephilim's neck that only the back view shows. The checkpoint tool takes each scene from eight directions; the unit tests of the art rules run over all directions.
- **Polish** on steps 13 to 15: ground cover in instances, surface kinds by slope and place, foliage variation, warmer low sun with cooler shade, haze with distance. The mist gets slow, soft variation inside and a less even edge, and still tells nothing of what lies under it (decision 212). Plants that are new to the game are checked as facts before they are drawn.
- **Back to the maintainer.** His approvals of the ground, the mist, the region borders and the fields (decisions 78 and 137) and of the ark's look (decision 87) were given for the map as it was and for the ark seen from the south. The new ground and the ark's other sides come to him at this phase's checkpoint.
- **Hand-over for visual polish.** After the camera, the hex-free ground and the pose seam are merged, visual work can be done by someone else without touching the simulation's hand-over: `terrain.ts`, the ground and water parts of `shaders.ts`, colours and roughness in `art/ground.ts`, `painter.ts`, `lighting.ts`, `water.ts`, the cover and trees of `objects.ts` and `placement.ts`, `recolour.ts`, `quality.ts`. Not to be touched: `figures.ts`, `herds.ts`, `art/people.ts`, `art/family.ts`, `art/ark.ts`, `render/ark.ts`, the pose and camera parts of `index.ts`. The contract: the height lookup, the mist's "shown" rule, the pose and tap interface.
- **Independent review (decision 166).** In this phase the checkpoint pictures and the design go to Gemini through the Antigravity command line for a review of the visual and 3D polish and of the design. Where the lead and that review differ, the maintainer decides.

## 6. Phase 3: interface, sound, texts

- **The seam first**: the controller's view (time, each member's state, the routine, alerts) and its actions (speed, roles, zones, direct orders, the routine), agreed before the interface is built against it. The HUD is no longer rebuilt as a whole on every change: time-driven parts update in place, so focus, scroll and open cards survive.
- **HUD**, in the look of steps 11 to 11d and in all five layouts, the compact wide one and the narrow windows included: a speed and time bar where the end button was (Pause, 1×, 2×, 4×, the season medallion with its progress, the year); the roster's eight tiles with role and what each is doing; a member's panel for role, zone and direct orders, which also says what the role brings in a season at the present pace (the successor of what an order "gives and takes"); a drawer for zones and the standing routine, as a card that scrolls inside itself; notices at the edge that can be acted on (an alert with its recall, the food forecast, worn tools, no skill in focus, the yearly reminder, a design that is needed); the compass.
- **The pause at a season's end** (decisions 200 and 201, rules section 15): a switch in the options, off for a new player, and offered in the notice that a carried-over game opens with (section 7). With it on the controller pauses when a season's end has been carried out and shows the season in a few lines: the notices of that season in one small panel. The clock and the switch are step 28's, the panel and the notice's offer step 29's, the strings in both languages with them.
- **Keyboard**: Space pauses, 1, 2 and 3 set the speed, Q and E turn. A place is chosen from the keyboard too: the arrow keys move a ground mark in steps, Enter takes it, and every panel that asks for a place also lists the places that fit (woods, fields, tar pits, settlements). The live region announces what pauses the game and never the passing of time.
- **Sound**: pieces follow events. A stage finished and checked: the cue. An alert that concerns a member, and a region becoming unsafe: danger. The family's evening: the worship piece. A warning's response: the warning. A visit to the smith: the market. Lamech's death: mourning, before every other. The hold under instruction panels is unchanged; pausing the game never pauses the sound's clock and never speeds the music. The season's end has no sound (decision 179); the stroke, the panel sounds, the skill's sound and the cue stay.
- **Narration** (decisions 164, 177, 178): a bus of its own, a duck on the music, clips decoded through the one decoder, a switch of its own. A clip is fetched from the game's own address for the language in use when its scene is next, only while narration is on, and a scene without its clip is shown as text. The voice is one the model designs from a description. The audio limit of 40 MiB left about 2 to 4 MiB beside the recorded instruments and the ambience: five to ten minutes of narration for both languages together. (Step 34: the limit is 64 MiB since the album's recordings came in, and they leave about 3.7 MiB.)
- **Texts**: about 150 interface keys worded for seasons and plans are written anew in English and German; the notes of rules section 21 by the `content` agent; `docs/how-to-play` in both languages.
- **The title picture** (decisions 185 to 190 and 199): the view along the hull goes in with the new title and credits screens, as a WebP under `assets/` with its manifest entry, its scene script and its sheep script under `tools/blender/`; renders, previews and Blender files stay out. The notes view gets its entry on the sheep in both languages, `needs-check`. The design branch is deleted afterwards.
- **Tests**: the page starts paused with a hook to step N ticks and to read the tick and every member's place, so no browser test waits for real time; the play screen's tests run at the gate's three sizes, in the compact wide layout and in the narrow windows, as today.

## 7. Saved games of the turn-based game

**They keep loading** (decision 175). Format 6 with a migration from 5, and every older format through the migrations that exist (rules section 18): everything the household has and has built carries over, the members stand at home, and the game opens paused with one notice. That notice also offers the pause at each season's end (decision 200). Before the first write in the new format the old text is copied to a record of its own and never touched again, so a flaw in the migration can cost nobody a campaign. The tag `v1-turn-based` keeps the game that wrote those saves.

## 8. Steps

| Phase | Step | What |
| --- | --- | --- |
| 0 | 17 | This plan, the rules, decisions 156 to 181, `CONTRIBUTING.md` |
| 0 | 17b | The three commits left on `step/14b-still-animals` (the fence's and wall's end and gap pieces, never loaded, removed), as a step of their own (decision 180) |
| 1 | 18 | The tick and the action; the calendar and the season's end; the network of ways; the determinism guards; the harness behind one seam; the agent definition of the simulation |
| 1 | 19 | Roles, zones, loops, loads; practice, skills, tools; the ark's progress and checks |
| 1 | 20 | Direct orders; the standing routine; unity, the warning, disagreement, comfort |
| 1 | 21 | The alert, the recall, failures, restore points; format 6 and the migrations |
| 1 | 22 | Policies, the quick checks, 60 seeds, the balance report and tuning |
| 2 | 23 | The camera's yaw, its controls and the compass |
| 2 | 24 | Hexes off the map: ground, mist, regions, fields, marks, the planning view |
| 2 | 25 | Poses for people and animals; the ark growing smoothly |
| 2 | 26 | Right from every side: art rules, models reworked, the checkpoint from eight directions |
| 2 | 27 | Land, foliage and light; the review through Antigravity; the checkpoint for the maintainer |
| 3 | 28 | The controller's clock, speeds, pausing, saving, test hooks |
| 3 | 29 | The HUD, the drawer, notices, direct orders, failure and restore; strings in both languages |
| 3 | 30 | Sound on events; the narration's hooks |
| 3 | 31 | Notes, texts that changed, how to play; the content check |
| 4 | 32 | The season engine and its interface removed; browser tests rewritten; `docs/development.md`; the gate; the checkpoint; a build for the maintainer's playtest |

From step 28 to step 31 the new game is reached with a test hook while the old one stays the default, so the gate is green at every step and no check is weakened to keep it so.

**Phase 1 does not start before the maintainer says so** (decisions 165 and 181).
