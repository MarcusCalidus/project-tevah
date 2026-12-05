# Noah's Ark: Cubit by Cubit — Game Concept

Dec 5, 2026 · @Marco Warm

## Core idea

Noah's Ark: Cubit by Cubit (codename Project Tevah) is a single-player, turn-based builder-strategy browser game. It is set on a hex map with a Civilization-like look. The player directs Noah's household of eight through the decades between Jehovah's commission and the Flood. They gather timber and tar, build the ark in stages, store a year of food, and give the warning to a violent world.

- **Player role:** head of Noah's household. Every unit is a family member.
- **What it is:** a resource, logistics and time-management game. The ark is the game's one "wonder", and the player watches it grow hex by hex.
- **What it is not:** a 4X. There are no rival civilizations, no expansion, no combat and no conversion victory.
- **Win condition:** the ark is complete as commanded, provisioned, and the household is inside when the door is shut.
- **Lesson carried by the mechanics:** obedience in detail over a long time (Genesis 6:22), not speed or conquest.

## Design premises and hidden assumptions

The Noah account fits a Civilization look but not Civilization's mechanics. Six assumptions in "Civ-style Noah game" need to be made explicit.

1. **Civ visual style is not Civ gameplay.** Of the four Xs, only two remain: explore (find timber, tar, food) and exploit (use resources carefully). Expand and exterminate contradict the account. The account has one household, no rival nations and no war.
2. **The outcome is fixed.** Noah did everything he was commanded (Genesis 6:22), and eight persons survived (1 Peter 3:20). The player cannot save more people. A failure restarts the current season with the message "not yet as commanded". The game never shows a different history, such as a flood without the ark.
3. **The animals are not collected.** The account says the animals would come in to Noah (Genesis 6:20). Catching or hunting animals as a mechanic would contradict this. The player's task is to prepare compartments and food for them.
4. **Jehovah is not depicted.** Instructions appear as text with scripture references. There are no light beams, voices from the sky or figures. This matches the rules of the Paul of Tarsus game.
5. **The Bible leaves many details open.** It does not state the build site, tools, methods, or whether anyone outside the family helped. Everything the game adds there is a gameplay abstraction, and the game must label it as such in an in-game notes view.
6. **The look must be inspired, not copied.** Game mechanics are not protected by copyright, but audio-visual expression is (*Tetris Holding v. Xio*, 2012). No Civilization name, icons, UI layout, fonts, leader screens or music.

## Platform: desktop and tablet first

The primary targets are desktop browsers and tablets. Phones are supported from tier 1, in landscape orientation only. A phone held upright shows a "rotate your device" screen, because browsers cannot reliably lock the orientation. Desktop and tablet remain the primary design targets; every screen is also checked on a landscape phone.

- **Input:** mouse and keyboard on desktop, touch on tablets. Every function works with both.
- **Touch instead of hover:** on touch screens the first tap on a hex opens its details in a panel, and a second tap or an action button carries out the order. Hover tooltips are an extra on desktop, never the only way to see information.
- **Hit targets:** at least 44 to 48 px for every button and selectable hex on tablets and phones. On phones the zoom-out limit stops before hexes get smaller than that, or selection snaps to the nearest hex.
- **Interface:** side panels on wide screens, including landscape phones; frequent actions in fixed positions that can be reached with the thumbs. Landscape phones have only about 360 to 430 CSS px of height, so panels there scroll or collapse.
- **Saving:** the game saves after every turn and opens at the last turn.
- **Performance:** static terrain is drawn once into cached textures and redrawn only when the zoom level changes. The frame rate drops when nothing moves, to save tablet battery.

## Scriptural framework

Every system in the game traces back to a fact in this table. Facts are paraphrased with references, not quoted. Scripture text must not ship inside the game, because the jw.org Terms of Use forbid distributing its text as part of software. The game links to wol.jw.org instead.

| Fact (paraphrased) | Reference | Design consequence |
| --- | --- | --- |
| The earth was full of violence; the Nephilim lived then | Genesis 6:4, 11-13 | A world "violence" level that makes regions unsafe; the household avoids danger and never fights |
| The commission came after the three sons were grown and married | Genesis 6:18; [Insight "Noah"](https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Noah/) | The game starts with all eight family members as adults |
| Construction likely took 40 to 50 years | [Insight "Noah"](https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Noah/); [Meeting Workbook, Jan 2020](https://www.jw.org/en/library/jw-meeting-workbook/january-2020-mwb/Our-Christian-Life-and-Ministry-Schedule-for-January-20-26-2020/He-Did-Just-So/) | The campaign covers about 45 in-game years. Some older publications say 50 to 60 years |
| Resinous wood, compartments, tar inside and outside | Genesis 6:14 | Resources: timber and tar; build stages: frame, compartments, coating |
| 300 × 50 × 30 cubits; one cubit about 44.5 cm | Genesis 6:15 (NWT footnote) | The ark hex shows a 133.5 × 22.3 × 13.4 m hull, about 40,000 m³ ([Insight "Deluge"](https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Deluge/)) |
| A window one cubit from the top, a door in the side, three decks | Genesis 6:16 | Three deck stages plus window and door as final build steps |
| Food for the household and the animals | Genesis 6:21 | A food store sized for one year ([Meeting Workbook](https://www.jw.org/en/library/jw-meeting-workbook/january-2020-mwb/Our-Christian-Life-and-Ministry-Schedule-for-January-20-26-2020/He-Did-Just-So/)) |
| Pairs of animals; clean animals and birds by sevens | Genesis 6:19-20; 7:2-3 | Compartment capacity per animal class; animals arrive, the player does not catch them |
| Noah was a preacher of righteousness | 2 Peter 2:5; Hebrews 11:7 | A warning action; people's responses are shown, but nobody converts |
| Seven days' notice before the rain | Genesis 7:4, 10 | A final seven-turn phase: animals and household enter |
| Jehovah shut the door | Genesis 7:16 | Told in text; the game takes control away from the player at this point |
| A lunar year and ten days in the ark | Genesis 7:11; 8:14; [wol.jw.org article](https://wol.jw.org/en/wol/pc/r1/lp-e/1200270001/112/28) | An optional second phase managing life on board |
| Noah's family worked together | [wol.jw.org, "He Walked With the True God"](https://wol.jw.org/en/wol/d/r1/lp-e/2013246) | Units are effective in teams; family morale is a resource |

## Core gameplay loop and systems

Each turn the player assigns eight family members to hexes, spends resources on the next build stage, and keeps the household fed, safe and united. One turn is one season. That gives about 180 turns over 45 years, close to a typical Civilization game length.

| System | Player actions | Scriptural basis | Design note |
| --- | --- | --- | --- |
| Hex map | Explore forests, tar pits, fields, settlements | None stated; abstraction | One region around the build site; fog of war lifts as family members travel |
| Family units (8) | Fell, haul, hew, join, coat, farm, store, warn | Genesis 7:13 | Family only: no hired workers, recruits or extra units; skills grow with use |
| Timber | Fell trees, haul logs, cut beams | Genesis 6:14 | Forests regrow slowly; hauling distance costs turns |
| Tar | Gather and boil tar | Genesis 6:14 | Needed for the coating stage inside and outside |
| Know-how (tech tree) | Unlock carpentry, joinery, tar boiling, food preserving | None stated; abstraction | Small tree of about 10 skills, no eras |
| Ark build stages | Spend resources on keel and frame, three decks, compartments, coating, window, door | Genesis 6:14-16 | Visible on the ark hex; each stage checked against the commanded design |
| Food store | Farm, harvest, dry and store | Genesis 6:21 | Target: one year for household and animals; spoilage forces timing |
| Violence level | Avoid unsafe regions; protect the household | Genesis 6:11-13 | Rises over time; unsafe regions block routes; named events about the Nephilim told in text panels (Genesis 6:4), checked on wol.jw.org; no combat option exists |
| Warning | Noah visits settlements | 2 Peter 2:5 | Option C: warning uses Noah's turn instead of building; responses are ridicule or indifference; no counter, no target, no converts; a yearly reminder if neglected, never a failure |
| Family unity | Weekly family worship evening, prayer, talking problems through, support in grief, rest | Genesis 6:9; Hebrews 11:7 | Does not get harder over time; drops only after outside events (ridicule, violence, deaths) or when worship and rest are neglected; low unity slows work |

The absence of rival nations removes the hardest technical problem named in the feasibility report: computer opponents. Pressure comes instead from time, distance, spoilage, violence and family unity.

**Failure rule:** when a failure condition occurs, the current season restarts from its starting state with the message "not yet as commanded". Randomness is seeded, so the same actions give the same result and the player has to change the plan. A season restart cannot repair a mistake made years earlier, such as too little food stored. The game therefore keeps one restore point per in-game year, so the player can also go back to the start of an earlier year.

**Failure conditions** (decided)

| Condition | Detected | Rolls back to | Basis |
| --- | --- | --- | --- |
| The household's food store runs out | During the season | Season start | Genesis 6:21 |
| A family member ends the season in an unsafe region | Season end | Season start | Genesis 6:11; all eight survive (1 Peter 3:20) |
| A build stage differs from the commanded design (size, material, compartments, coating, decks, window, door) | When the stage is finished | Season start | Genesis 6:14-16, 22 |
| Family unity drops to zero | During the season | Season start | Gameplay abstraction |

The build-stage check needs a design step: the player sets each stage's parameters from the commission, with a link to Genesis 6 on wol.jw.org. There is no deadline failure. The seven-day phase begins when the ark and the voyage food store are complete, so the player's progress sets the campaign length. This matches the account, in which Noah learned the exact time only seven days before (Genesis 7:4).

Not failures: ridicule, nobody listening to the warning, blocked routes, or slow progress that the forecast still shows as on time.

**Warning system options (decided: C)**

| Option | How it works | Strength | Risk |
| --- | --- | --- | --- |
| A. Counted duty | Warning visits are counted per year and shown as a record, with no target number | Makes the preaching visible as ongoing work | A counter invites "more is better" play and reads like a quota |
| B. Narrative only | Warnings happen as scripted text scenes at fixed points; the player takes no action | No risk of turning the ministry into a score | Costs no time, so it carries no weight in play |
| C. Time cost without score (recommended) | Warning is an action Noah takes on a settlement hex. It uses his turn instead of building. The response is shown as text: ridicule or indifference (Matthew 24:38, 39). No counter, no target, nobody converts | The player weighs building against warning, as Noah's household did | A rule for neglect would be a gameplay abstraction; the proposal is a yearly reminder only, never a failure |

**Family unity** (decided)

Unity has no built-in decline. It is kept by practices that Jehovah's Witnesses recommend to families today and that Noah's household could also have followed. The game presents them as lasting principles, not as Noah's recorded practice, and the in-game notes view says so.

| Practice | In the game | Source |
| --- | --- | --- |
| A regular family worship evening at a fixed time | The season plan sets one evening per week; it costs a small share of work time and restores unity | [The Watchtower, Oct 15, 2009](https://www.jw.org/en/library/magazines/w20091015/Family-Worship-Vital-for-Survival/) |
| Relaxed and enjoyable, with a part for everyone | All eight members take part; varied formats (discussing an account, retelling, prayer) restore more than repeating one format | [The Watchtower, Mar 15, 2014](https://wol.jw.org/en/wol/d/r1/lp-e/402014205) |
| Practical topics for what lies ahead | Discussing ridicule or violence before such an event reduces its effect on unity | [The Watchtower, Oct 15, 2009](https://www.jw.org/en/library/magazines/w20091015/Family-Worship-Vital-for-Survival/) |
| Solving problems by talking; peace with relatives | Occasional events between the four couples, resolved by talking them through | [Your Family Can Be Happy, sections 3 and 5](https://www.jw.org/en/library/brochures/happy-family/) |
| Support when tragedy strikes | After the deaths of Lamech and Methuselah, time set aside to comfort one another | [Your Family Can Be Happy, section 8](https://www.jw.org/en/library/brochures/happy-family/) |
| Rest | Seasons without rest days lower unity | Mark 6:31 |

Content of the worship evenings: accounts from before Noah's time (Genesis 1-5), Enoch's warning (Jude 14, 15) and the instructions for the ark. Which accounts Noah knew is not stated in scripture; this is a labelled game assumption. Unity is shown in words (for example "close", "strained"), not as a number, so worship does not read as a score to farm.

**Time pressure** (decided): unity does not get harder over time. Pressure comes from hauling distance, which grows as nearby forest is used up (a labelled game rule); from outside events (ridicule, violence); and from the scripted deaths of Lamech and Methuselah near the end (Genesis 5:28-31, 25-27). Every year of delay therefore costs more work.

## Turn structure and game phases

The campaign runs in five phases from the commission to leaving the ark. The turn length changes by phase: seasons during construction, days during the final week, and weeks on board.

&#91;embedded content: campaign phases · 5 phases, 2 gates, 3 tiers\]

The prototype covers the first two phases. The door being shut ends the main campaign. The year on board and leaving the ark are an optional extension that needs its own design.

## Visual and audio direction

The game takes the generic traits of the Civilization look and draws everything itself in code. It uses the same procedural approach as the Paul of Tarsus game.

**Generic traits to use** (not protectable)

- A tilted top-down view of a hex map with bright, saturated terrain and clear tile borders
- Small yield icons on tiles (timber, tar, food)
- A build site that shows the ark growing stage by stage, like a wonder under construction
- A flat, low-detail map mode for planning routes
- Turn-end summaries and a skill tree laid out left to right

**Things not to take from Civilization**

- The name, logo, fonts, icons, unit and leader art, UI frames and colours
- The leader-screen layout and the music

**Own visual rules**

- One fixed palette (earth, forest, tar black, sky), defined once in code and reused by every drawing function
- People drawn simply, in period clothing, with no halos or glowing effects
- Jehovah's instructions shown as a parchment-style text panel with references, never as an image
- The violence level shown on the map as unsafe regions (darkened tiles, closed roads), not as battle scenes
- Animals appear only in the final phase, as simple silhouettes grouped by kind

**Camera and zoom** (requirement)

- Zoom with the mouse wheel, trackpad pinch, and two-finger pinch on phones and tablets
- Zoom centres on the cursor or on the midpoint between the two fingers, not on the screen centre
- Pan by dragging with one finger or the mouse; a short tap or click selects and does not pan
- Zoom limits: fully out shows the whole region; fully in shows single build steps on the ark hex
- At the farthest zoom, the map switches to the flat planning view; at the closest, work animations become visible
- The DOM interface (panels, buttons, text) does not scale with map zoom
- Browser page zoom is disabled on the map canvas only, so pinching zooms the map and not the page

Procedural drawing supports this directly: shapes are redrawn sharply at every zoom level. Bitmap images would need several resolutions to stay sharp when zoomed in.

**Audio:** Web Audio synthesis, as in the Paul game: ambient sounds per terrain, work sounds (axe, saw, mallet), and a theme that slowly grows richer as the ark grows. Rain begins only after the door is shut.

## Technical scope for an AI-built browser game

This concept fits the feasibility report's prototype tier better than a 4X game would. It has no computer opponents, one map and one main build project. The report rated that tier feasible with high confidence. It is still not "AI only": the brief, the look, playtesting and the scripture check stay with Marco.

**Proposed stack** (from the report's recommended architecture)

- A new repository named after the codename (project-tevah), separate from paul-of-tarsus
- German and English from tier 1; every text in translation files keyed by id, none in code, so further languages need no code change
- Simulation core in TypeScript with no DOM: plain serializable state, a seeded random number generator, pure turn-resolution functions
- PixiJS renderer for the hex map, with a thin DOM UI on top; camera control (drag, wheel, pinch, zoom limits) through a viewport library such as pixi-viewport, checked against the PixiJS version used
- Versioned JSON saves in IndexedDB with one restore point per in-game year, plus an export code like the Paul game's safe points
- Procedural art and Web Audio sound, so there are no asset files to keep consistent or license

**Roles of the models**

- Claude Fable 5.2 in Claude Code: lead builder
- Gemini 4 Carbon: independent reviewer of the design document, the balance reports and the test plan
- Neither model is an authority on scripture; every content item is checked by hand on wol.jw.org

**Testing**

- A headless simulation harness that plays many seeded campaigns with scripted strategies. It reports whether the ark can be finished in about 45 years and where resources run short. This replaces the 4X self-play harness.
- Playwright browser tests in desktop, tablet and landscape phone sizes, plus regular tests on a real tablet and a real low-end phone, and a "playtest must pass" rule in CLAUDE.md, as in the Paul project

**Scope tiers**

| Tier | Content | Feasibility |
| --- | --- | --- |
| 1. Prototype (first release) | Construction phase only, desktop, tablet and landscape phone layouts, one map, 8 family members, about 10 skills, food store, violence level | Feasible; the report estimates 4 to 8 weeks of evenings for a 4X prototype, and this scope is smaller in AI work |
| 2. Full campaign | Tier 1 plus the warning system, family unity, the seven-day phase and the door scene, EN/DE | Feasible with sustained playtesting; I don't know the effort precisely |
| 3. Extended | Tier 2 plus the year on board and leaving the ark | Feasible, but the on-board phase is a second game design and needs its own prototype |

Source for estimates and architecture: the feasibility research report earlier in this conversation.

## Open decisions for Marco

- [ ] **Release title check:** before publishing, search "Noah's Ark: Cubit by Cubit" in the EUIPO and DPMA trademark registers (classes 9 and 41) and on Steam, itch.io and the app stores. No game with the name "Cubit by Cubit" was found on 2026-12-05.

## Sources

- [Genesis 6, NWT Study Edition, wol.jw.org](https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/6)
- [Insight on the Scriptures, "Noah"](https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Noah/)
- [Insight on the Scriptures, "Deluge"](https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Deluge/)
- [Meeting Workbook, January 2020, "He Did Just So"](https://www.jw.org/en/library/jw-meeting-workbook/january-2020-mwb/Our-Christian-Life-and-Ministry-Schedule-for-January-20-26-2020/He-Did-Just-So/)
- ["He Walked With the True God", wol.jw.org](https://wol.jw.org/en/wol/d/r1/lp-e/2013246)
- [The World of Noah's Day, wol.jw.org](https://wol.jw.org/en/wol/pc/r1/lp-e/1200270001/112/28)
- [jw.org Terms of Use](https://www.jw.org/en/terms-of-use/)
- [Tetris Holding v. Xio Interactive (D.N.J. 2012)](https://www.courtlistener.com/opinion/8715588/tetris-holding-llc-v-xio-interactive-inc/)
