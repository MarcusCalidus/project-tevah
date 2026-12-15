# Rules extract from paul-of-tarsus for Project Tevah

Written 2026-12-05 by the lead agent. Source project: [paul-of-tarsus](https://github.com/MarcusCalidus/paul-of-tarsus) at commit `527cf2a`.

Files read in full:

- `AGENTS.md` (10 lines): notes for AI coding assistants
- `CLAUDE.md` (5 lines): imports `AGENTS.md` and `CONTRIBUTING.md`, nothing else
- `CONTRIBUTING.md` (190 lines, sections 1 to 9)

**Status values**

- **Applies**: taken over as written.
- **Adapted**: the rule's intent applies; the wording or mechanism changes for this game. The last column says how.
- **N/A**: does not apply. The last column says why.

**Order of authority in this project:** the kickoff's hard rules, then the game concept in `docs/`, then Marco's answers in `docs/decisions.md`, then this extract. Where a Paul rule and a hard rule differ, section 6 lists the difference.

Lines marked **(lead's reading)** are consequences I drew myself. They are not in the source files, and Marco may correct them.

## 1. Agent rules

| Id | Rule | Source | Status | In Project Tevah |
| --- | --- | --- | --- | --- |
| A1 | Read CONTRIBUTING before changing anything. Its rules bind every change, also rules the person you work for did not mention. | AGENTS.md, intro | Applies | Every subagent definition tells the agent to read `CONTRIBUTING.md` and this extract first. |
| A2 | Look up every Bible verse in the New World Translation (Study Edition) on wol.jw.org before writing about it. Tell it in your own words with its reference. Never copy wording, artwork or other material from jw.org or wol.jw.org into the game or its documentation. | AGENTS.md, bullet 1 | Applies | Binds the `content` agent. See open point O1 on whether agents may open wol.jw.org pages. |
| A3 | Other translations only for wording ideas, never copied. Use "Jehovah" (German "Jehova") wherever the New World Translation has it. | AGENTS.md, bullet 1 | Applies | |
| A4 | Check every historical detail on jw.org or wol.jw.org. If you cannot reach those sites, stop and say so. Never fall back on memory. | AGENTS.md, bullet 1 | Applies | No agent writes a scriptural or historical statement from model memory. What cannot be checked gets the reference only and a line in `docs/content-check.md`. |
| A5 | The game is in English and German. Add every new line in both. Check German verses against the German Study Edition, never against your own translation of the English. | AGENTS.md, bullet 2 | Applies | German scripture paraphrases are content work, not translation work (see L3). |
| A6 | When the maintainer states a new rule, add it to CONTRIBUTING.md in the same change. | AGENTS.md, bullet 3 | Applies | Also recorded with its date in `docs/decisions.md`. |
| A7 | Before calling work done, run the playtest and look at screenshots of every changed scene, including a check for accidental cross shapes. | AGENTS.md, bullet 4 | Adapted | The gate is lint, type check, unit tests, the campaign harness and the Playwright tests in three viewports. Checkpoint screenshots are looked at enlarged, with the cross-shape check of section 3. **Changed 2026-12-15 (decision 239):** accidental cross and plus shapes are no longer searched for; the maintainer names severe cases after playing. |
| A8 | Commit tested work. Do not push unless asked: a push to `main` publishes the game. | AGENTS.md, bullet 5 | Applies | Push policy follows Marco's answer in `docs/decisions.md`. Until then: no push. |
| A9 | `CLAUDE.md` holds no rules of its own. It imports `AGENTS.md` and `CONTRIBUTING.md`. | CLAUDE.md | Adapted | Same structure, plus the "playtest must pass" gate that the kickoff wants written into `CLAUDE.md`. |

## 2. Content rules: scripture, history, story

### 2.1 The Bible text (CONTRIBUTING section 1)

| Id | Rule | Source | Status | In Project Tevah |
| --- | --- | --- | --- | --- |
| S1 | Every paraphrase and reference follows the New World Translation of the Holy Scriptures (Study Edition). | §1 "The Bible text" | Applies | |
| S2 | Look up every verse before writing. Do not work from memory. Do not take the meaning from another translation or another edition. | §1 "The Bible text" | Applies | |
| S3 | Tell a verse in your own words with its reference. A paraphrase must not say more or less than the verse. Never invent a quotation or present a paraphrase as one. A paraphrase stands without quotation marks. | §1 "The Bible text" | Applies | Matches the hard rule "paraphrased in our own words with references". The words "on the wax tablets too" are Paul-specific. |
| S4 | A paraphrase is your own when it keeps no run of about six or more consecutive words of the Study Edition and does not keep the verse's clauses in order with only words swapped. Meaning, tense and short distinctive terms stay. Natural word order. A plain sentence that tells less beats a faithful one that must be read twice. | §1 "The Bible text" | Applies | The `reviewer` agent checks sentence shape. Only Marco's check on wol.jw.org clears `needs-check`. |
| S5 | A verse that is told in more than one place has one wording in all of them. | §1 "The Bible text" | Adapted | A verse paraphrase has one translation key, reused by event text, the notes view and worship content. |
| S6 | Other translations for wording ideas only: Byington and Rotherham in English; BIBEL.HEUTE and *Hoffnung für Alle* in German. Never copied, never stitched together from fragments. | §1 "The Bible text" | Applies | |
| S7 | Use the divine name wherever the New World Translation has it: "Jehovah", German "Jehova". Never "the Lord", "der Herr" or "God" in its place. Where the translation has "God" or "Lord", keep that. | §1 "The Bible text" | Applies | |
| S8 | If you cannot check a verse, give the reference only and list it for the maintainer. | §1 "The Bible text" | Applies | Listed in `docs/content-check.md`. |
| S9 | Give the reference with the line it belongs to, or on the end screen. | §1 "The Bible text" | Adapted | The reference stands with the line in the text panel and in the notes view, and links to wol.jw.org. |

### 2.2 Historical information (CONTRIBUTING section 1)

| Id | Rule | Source | Status | In Project Tevah |
| --- | --- | --- | --- | --- |
| H1 | Check dates, places, people, customs, trades, clothing, buildings and similar details against jw.org or wol.jw.org (Study Edition notes and media, *Insight on the Scriptures*, other publications). | §1 "Historical information" | Applies | Covers the cubit, tar, resinous wood, the ark's shape and parts, period clothing, tools, and the chronology of Genesis 5 to 7. |
| H2 | Where the sources are silent, a detail may be invented, but it must be plausible and must not contradict them. | §1 "Historical information" | Applies | The hard rules go further: every game rule that scripture does not state is labelled as a game assumption in the notes view. |
| H3 | If you cannot verify something, leave it out or ask the maintainer. In a pull request, list what you checked and where. | §1 "Historical information" | Applies | `docs/content-check.md` records, per item, what was looked up and where. |

### 2.3 Understanding and wording (CONTRIBUTING section 1)

| Id | Rule | Source | Status | In Project Tevah |
| --- | --- | --- | --- | --- |
| U1 | Follow the scriptural understanding of Jehovah's Witnesses. Use "Jehovah", "C.E." and "B.C.E.". | §1 "Understanding and wording" | Applies | Era labels are needed only if a date is shown. |
| U2 | Use "the congregation" and "the brothers". | §1 "Understanding and wording" | N/A | There was no Christian congregation before the Flood. The game says "household" and "family". |
| U3 | Fellow believers call one another brother and sister the way the Scriptures do, never as a title before a name. | §1 "Understanding and wording" | N/A | First-century Christian usage. Noah's household are relatives. |
| U4 | Watch for details that are easy to get wrong (example: Acts 11:26). | §1 "Understanding and wording" | Adapted | The example is Paul-specific; the principle applies. The concept's design premises name this game's risks: the animals come to Noah and are not collected; nobody converts; the outcome is fixed; the length of construction comes from the publications with "likely", not from a verse. |
| U5 | Use jw.org and wol.jw.org to check facts only. Do not copy their artwork, photographs, maps or publication text. | §1 "Understanding and wording" | Applies | |

### 2.4 Terms of use of jw.org (CONTRIBUTING section 1)

| Id | Rule | Source | Status | In Project Tevah |
| --- | --- | --- | --- | --- |
| T1 | Neither the game nor the documentation reproduces text from the Study Edition, *Insight* or any other publication: no quotation marks around their wording and no close paraphrase that keeps a source sentence's structure. | §1 "Terms of use" | Applies | Same as the hard rule. This covers `docs/` too, including this file and `docs/content-check.md`. |
| T2 | No artwork, photograph, map, music, video, logo or trademark of the Watch Tower Society or jw.org in the game, its icon, its screenshots or its documentation. | §1 "Terms of use" | Applies | |
| T3 | Do not market the game with the name, logo or authority of jw.org or of Jehovah's Witnesses. The README says the project is independent and non-commercial, and that they do not produce, endorse or review it. Keep the game free of charge and free of advertising. | §1 "Terms of use" | Applies | The README of this project carries that sentence from the first commit. |
| T4 | Do not build or ship a tool that collects, copies or scrapes data from jw.org or wol.jw.org. Look things up by hand. | §1 "Terms of use" | Applies | The game makes no request to those sites at run time; it only shows links. No script in `tools/` fetches from them. See open point O1. |
| T5 | Check the Terms of Use again when you change anything in this section. | §1 "Terms of use" | Applies | |

### 2.5 Story and puzzles (CONTRIBUTING section 2)

| Id | Rule | Source | Status | In Project Tevah |
| --- | --- | --- | --- | --- |
| P1 | Problems are solved by trade, cooperation, honesty, practical wisdom and trust in Jehovah. Never by violence, deceit or a miracle used as a shortcut. | §2, bullet 1 | Adapted | The household solves problems by work, planning, cooperation and avoiding danger. Matches the hard rule: no combat, no player-chosen violence. No event resolves a shortage by a miracle. |
| P2 | Paul never lies. Every choice offered to the player may be unwise but never untrue. | §2, bullet 2 | Adapted | No family member lies or deceives, in any event text or choice. |
| P3 | Where a line stands in a choice never tells which one is right; choices have the same order in every language. | §2, bullet 3 | Adapted | The `choose` engine is SCUMM-specific. The principle holds wherever an event offers options: the position does not reveal the wise option, and the order is fixed by key, not by language. |
| P4 | Humour is light and kind, rare, never about anyone named in the Scriptures, never in narration of the account, a Bible line or a scene of suffering, never at the expense of Jehovah or the faith. German gets a joke of its own. Every new joke is approved by the maintainer. | §2, bullet 4 | Adapted | **(lead's reading)** Tier 1 ships no jokes unless Marco approves each one. The ridicule that the people of Noah's day show is part of the setting and is told with restraint; the game itself mocks nobody. |
| P5 | "Pray to Jehovah" is the hint system and never changes the game's state. | §2, bullet 5 | N/A | Tier 1 has no hint system. See difference D4: the concept makes prayer one of the family unity practices. |
| P6 | Timed beat puzzles. | §2, bullet 6 | N/A | Turn-based game with no timing. |
| P7 | Invented characters and all dialogue are dramatization, and the game says so (end screen, "About the content"). | §2, bullet 7 | Adapted | The notes view says which people, events and texts are invented, next to the labelled game assumptions. |
| P8 | A person named in the Scriptures appears only where the account places that person, or where the publications say the person was likely there. | §2, bullet 8 | Applies | Named persons in this game: Noah, Shem, Ham, Japheth, and Lamech and Methuselah in the scripted events the concept names. **(lead's reading)** Nobody else from the Scriptures is placed in a scene. Enoch appears only as an account discussed at a worship evening. |
| P9 | The narration follows the account's own voice (Saul and Paul, "we" and "they"). | §2, bullet 9 | N/A | Specific to Acts. |
| P10 | The story ends where Acts ends; rules for the scenes after Acts. | §2, bullet 10 | N/A | Specific to Acts. The concept has its own rule of this kind: the outcome is fixed and no other history is ever shown. |
| P11 | In Rome the game does not show more response to the preaching than the letters report. | §2, bullet 11 | Adapted | Same principle, already decided in the concept: nobody converts, and responses are ridicule or indifference. |
| P12 | Before building a new chapter, agree on its episode with the maintainer. | §2, bullet 12 | Adapted | A new event category, a new system or a change of tier scope is agreed with Marco first (kickoff section 7). |
| P13 | Every chapter hides one hidden treasure. | §2, bullet 13 | N/A | A rule about chapters; tier 1 has none and the concept asks for no treasure. |
| P14 | The game never says "Easter eggs", and nothing in it refers to Easter. | §2, bullet 14 | Applies | **(lead's reading)** Extended to code comments, documentation and commit messages: no reference to Easter, Christmas or other holidays that Jehovah's Witnesses do not keep. |

## 3. Content rules: images and symbols (CONTRIBUTING section 3)

| Id | Rule | Source | Status | In Project Tevah |
| --- | --- | --- | --- | --- |
| I1 | No halos, crosses, mystical effects or pagan symbols. | §3, bullet 1 | Applies | The concept adds: no light beams, voices from the sky or figures; Jehovah's instructions are a parchment-style text panel. The white screen of the road to Damascus is Paul-specific. |
| I2 | Watch for cross shapes that come about by accident in drawn art. | §3, bullet 2 and its list | Adapted | The list was written for pixel art. The shape classes below carry over to procedural drawing on a canvas, at every zoom level. **Changed 2026-12-15 (decision 239):** accidental cross and plus shapes are no longer searched for; the maintainer names severe cases after playing. |
| I3 | A halo can come about by accident: a round thing just behind a head. | §3, bullet 3 | Applies | Watch the sun, a round stack, a wheel, a round pool of tar or a round window behind a family member's head. **Changed 2026-12-15 (decision 241):** accidental halos are no longer searched for and their checks may be removed; the maintainer names severe cases after playing. |
| I4 | A tree is painted as it grows. A conifer is never a stack of triangles, which is the picture of a Christmas tree. | §3, bullet 4 | Applies | Important here: forest is the main terrain and the wood is resinous. This also binds the timber yield icon and the flat planning view. |
| I5 | A letter in an inscription is a letter, not a cross shape. | §3, bullet 5 | Adapted | Text set in the DOM is text. No inscriptions are planned. |
| I6 | Something used in false worship may be shown plainly when the scene is about refusing it. | §3, bullet 6 | N/A | Tier 1 has no such scene. |
| I7 | A temple, an altar, a statue or an image of a god is not shown. Exceptions exist for four cities. | §3, bullet 7 | Adapted | The base rule applies: settlements show no temple, altar, idol or image. The exceptions are for Athens, Corinth, Ephesus and Rome and do not carry over. **(lead's reading)** A worship evening is shown as the family together, with no altar and no rite. |
| I8 | Jehovah's temple in Jerusalem; Roman standards and a figurehead; the grain ship's anchor, ropes and sternpost; two accepted shapes. | §3, bullets 8 to 11 | N/A | Objects of the Paul game. |
| I9 | Look at screenshots of every changed scene before committing. | §3, last bullet | Applies | Done through the checkpoint screenshots. |

**Shape classes from I2 that matter for this game's art (lead's reading of the list)**

Kept as a record since 2026-12-15 (decision 239): these shapes are no longer searched for and removed one by one; the maintainer names severe cases after playing.

- Small round shapes under about one device pixel, and one-pixel-high ellipses: draw them as small squares. This matters at far zoom, where yield icons and people get very small.
- A vertical line over a horizontal band: rope lashings on log bundles and scaffolding, bindings on a tar pot, ties round a bundle.
- Lines that meet at right angles: the borders of a hex grid meet three at a time at 120 degrees, which is safe. Risky are roads or routes that cross on the map, a skill tree's connecting lines, UI tables, and four button corners meeting at one point.
- "+" or "x" markers and cross-shaped cursors or highlights: the selection mark on the map and the end of a path. Characters on buttons are letters and are allowed (open point O2, answered).
- Four small squares set two by two: yield icons, window panes, stacked blocks.
- T shapes: a post under the middle of a beam, a rope hanging from the middle of a beam, a post rising from the middle of a rail. The ark's frame, its decks and its scaffolding consist of posts and beams, so each stage drawing needs this check.
- A plank or strap laid across a hull, and bands laid across the planks of a door: both apply directly to the ark's hull and door.
- A tool with a head across its handle, such as a mallet, an axe or an adze, when drawn hanging or lying alone.
- Walking legs that cross as an X; an arm stretched out to the side; both arms raised.
- An upright post that crosses a horizon line.
- Planking joints: each joint stops at the edge of its own course.

## 4. Content rules: look and sound (CONTRIBUTING section 4)

| Id | Rule | Source | Status | In Project Tevah |
| --- | --- | --- | --- | --- |
| V1 | Backdrops in the manner of early-1990s VGA adventure games. | §4, bullet 1 | N/A | The SCUMM-era look belongs to the Paul game. The concept sets a hex-map strategy look with one fixed palette. |
| V2 | The scenes are our own. Never copy another game's art, characters or music. | §4, bullet 1 | Applies | Sharpened by the hard rule on Civilization names, icons, layouts, fonts, music and art. |
| V3 | Pixel-placed sprites, three-quarter view, five heads tall, hand-drawn heads. | §4, bullets 2 and 3 | N/A | Adventure-sprite standard. The concept asks for simply drawn people. |
| V4 | Dress and head coverings fit the period, the place and the person. | §4, bullet 2 | Applies | Period clothing is checked as a fact under H1 and drawn in our own way. |
| V5 | Greek dress; rooms with depth sorting, seats, footprints and one horizon; inventory icons; niche lamps; room light and cast shadows; talk frames; the lane map; the narrator's scroll; the finale; the swaying deck. | §4, several bullets | N/A | Mechanisms of the room-based adventure engine. Three principles carry over: what stands in front hides what stands behind; all shadows on the map fall one way; a figure working with a tool moves its arm with the tool. |
| V6 | A round thing lying on its side shows one end. | §4 | Adapted | Applies to felled logs, log piles and beams, which this game draws often. |
| V7 | Water runs somewhere: a river has no end that stops short in the land. | §4 | Adapted | A rule for the map: a river reaches the map edge, a lake or the sea. |
| V8 | A ship's hull is painted in plank strakes with staggered joints that stop inside each course, never with a floorboard texture. | §4 | Adapted | Applies to the ark's hull planking. |
| V9 | A movement says something, and what it says must be true. | §4 | Adapted | No animation suggests what did not happen, for example a crowd at a settlement that appears to listen or agree. |
| V10 | Animals are drawn to the same standard as people; every part grows out of the one before it; a sprite is one piece. | §4 | Adapted | Applies to any animal drawn. In tier 1 that is at most field animals; the silhouettes of the final phase belong to tier 2. |
| V11 | A bird in flight is a bent line or a shallow V, never a level stroke with a body across it. | §4 | Adapted | Applies only if birds are drawn. The bird ambience itself is not in tier 1. |
| V12 | The game is silent until the player clicks or presses a key, and never tries to sound before that. | §4 | Applies | Web Audio starts on the first user gesture. |
| V13 | On a phone held sideways the screen is laid out for the phone. Held upright, a phone asks to be turned. The page itself is never zoomed. Buttons are large enough for a finger. | §4 | Applies | Matches the hard rules. Paul's minimum is 32 points; the concept's 44 to 48 px is stricter and wins. |
| V14 | The gaps between the buttons of two columns never meet as a plus sign. | §4 | Applies | Binds button grids, the skill tree and the build-design screen. **Changed 2026-12-15 (decision 239):** no longer searched for and cured; layouts that offset their rows stay as they are. |
| V15 | There are no image or audio files. Everything is painted in code, and all sound is synthesized with the Web Audio API. | §4 | Adapted | The hard rule changed here. Models, textures and fonts ship as assets, each on record (decided 2026-12-05). Recorded instrument samples and ambient recordings under CC0 or CC BY 4.0 may ship too (decision 110, 2026-12-06), besides the narration clips. Still as there: no picture from an image generator, effects synthesized, nothing loaded from another server. |
| V16 | Each chapter has its own score. | §4 | N/A | No chapters. The concept has one theme that grows richer as the ark grows. |
| V17 | Nothing sways for a player whose device asks for reduced motion. | §4 | Adapted | **(lead's reading)** Camera easing and work animations respect `prefers-reduced-motion`. |
| V18 | The screen never flashes; a brightening comes up and fades over at least four tenths of a second. | §4 | Adapted | The lightning is Paul-specific. The principle holds: no flashing effect anywhere, also not for violence events. |
| V19 | Tension is never a held drone, and a tense mood is no louder than the other music. | §4 | Adapted | Applies to the sound of violence events and unsafe regions. |
| V20 | Sound follows the player's device. On iPhone and iPad the game stays quiet in Silent Mode; never work around it. | §4 | Applies | No HTML audio element and no `playback` audio session. |

## 5. Contributor rules: code, testing, publishing, languages, license

### 5.1 Code (CONTRIBUTING section 5)

| Id | Rule | Source | Status | In Project Tevah |
| --- | --- | --- | --- | --- |
| C1 | `index.html` is the engine; each chapter is one file loaded on demand. | §5, bullet 1 | N/A | Different architecture: a TypeScript simulation core without DOM, a PixiJS renderer and a thin DOM UI. |
| C2 | The game must run when `index.html` is opened from disk: no build step, no server, no dependencies. | §5, bullet 2 | N/A | The concept's stack needs TypeScript, PixiJS and a build. See difference D1. |
| C3 | The game is an installable app that plays offline; its icon and manifest are made in code. | §5, bullet 3 | N/A | Not in the tier 1 list. If added later, the icon is made in code. |
| C4 | Save codes are a promise: every code that works today must keep working. A new need gets a new format that the decoder can tell from the old one. Options live apart from saved games. The farthest point is never overwritten by a point that is not farther, and only the player deletes it. | §5, bullet 4 | Adapted | Saves are versioned JSON in IndexedDB. **(lead's reading)** From the first build that Marco publishes, every save version must keep loading through migrations. Options are stored apart from saves. Yearly restore points are never deleted by the game without the player. |
| C5 | No time played and no count of prayers is kept or shown at the end. | §5, bullet 5 | Adapted | Same spirit as the concept: no counter for warnings, worship evenings or prayers; unity is shown in words. |
| C6 | A choice carried from one chapter into the next. | §5, bullet 6 | N/A | No chapters. |

### 5.2 Testing and documentation (CONTRIBUTING section 6)

| Id | Rule | Source | Status | In Project Tevah |
| --- | --- | --- | --- | --- |
| Q1 | The playtest must pass. Extend it for every new puzzle step or feature. | §6, bullet 1 | Adapted | The gate before every merge: lint, type check, unit tests, the campaign harness and the Playwright tests. Every new rule or screen extends them. |
| Q2 | Add a harness stop for every new scene or feature, and look at its screenshot. | §6, bullet 2 | Adapted | `npm run checkpoint` covers every screen; a new screen adds a shot. |
| Q3 | Keep the documentation current; keep the README short; every new feature gets a screenshot. | §6, bullet 3 | Adapted | `docs/progress.md`, `docs/decisions.md`, `docs/content-check.md`, `docs/how-to-play.md`, `docs/development.md` and a short README. Chapter pages do not apply. |

### 5.3 Publishing (CONTRIBUTING section 7)

| Id | Rule | Source | Status | In Project Tevah |
| --- | --- | --- | --- | --- |
| G1 | GitHub Pages serves the game from the root of `main`, so a push to `main` publishes it. Push only tested changes. | §7 | Adapted | A built game cannot be served from the repository root. The mechanism follows Marco's hosting answer. The intent stays: nothing untested is published, and nothing is pushed without permission. |

### 5.4 Languages (CONTRIBUTING section 8)

| Id | Rule | Source | Status | In Project Tevah |
| --- | --- | --- | --- | --- |
| L1 | Every language is data, English as well. The code holds a key where a line is shown. | §8, intro | Applies | Same as the hard rule. |
| L2 | New or changed text is added in every supported language in the same change. A key says what the line is, in lowercase words joined by `_`; it is written once and never renamed, and is unique. A translation records the fingerprint of the English line it was made from, so a changed English line marks its translations stale. The playtest fails on a missing text, an orphan translation, a stale translation and a key that reaches the screen without text. | §8, bullet 1 | Adapted | Same key rules and the same four checks, done by a string-check script that is part of the gate. "Same change" means the same merge: the lead passes new ids from `content` to `translator` before merging. |
| L3 | German verses are read in the German Study Edition and told in your own German words. Never base a German line on your own translation of the English verse. | §8, bullet 2 | Applies | **(lead's reading)** The `content` agent writes scripture paraphrases in both languages, each from its own Study Edition. The `translator` agent handles all other text and adds no content. |
| L4 | References use the language's own book names and style. Names of people and places follow that language's Study Edition. | §8, bullet 3 | Applies | The German book names and the German spellings of the names are looked up, not assumed. |
| L5 | German terms: "Jehova", "u. Z." and "v. u. Z."; characters say "du"; German text uses „ and “. | §8, bullet 4 | Applies | "die Versammlung", "die Brüder" and "unverdiente Güte" are not expected in this setting (see U2). |
| L6 | A translation says what the English line says, no more and no less. | §8, bullet 5 | Applies | |
| L7 | Today's language for players under 30. English dialogue, hints and UI use contractions and American usage; full forms stay in narration of the account and in Bible lines. German speech uses the Perfekt; narration uses the Präteritum; no old Konjunktiv forms; German turns of phrase, not English ones translated word for word. | §8, bullet 6 | Applies | Style guide for `content` and `translator`. |
| L8 | A period word a young player may not know stays, and one line says in a few words what it is. | §8, bullet 6 | Applies | "Cubit" is one of Paul's own examples. Here also tar and resinous wood. |
| L9 | A line put together from parts is a template with named placeholders, so each language can order it. Logic compares keys, never text. | §8, bullet 7 | Applies | |
| L10 | Names shown after verbs stand without an article and read correctly in every case; in German prefer compounds. | §8, bullet 8 | Adapted | Applies to names of resources, skills, stages and orders wherever a line is composed. |
| L11 | Mouth movement follows the words on screen; sung lines are written as notes. | §8, bullets 9 and 10 | N/A | No speaking or singing figures. |
| L12 | Check every changed scene in each language: German is longer, and text must not overflow its box. | §8, bullet 11 | Applies | The Playwright tests and the checkpoint shots run in both languages. The landscape phone layout (390 px high) is the hard case. |

### 5.5 License (CONTRIBUTING section 9)

| Id | Rule | Source | Status | In Project Tevah |
| --- | --- | --- | --- | --- |
| N1 | The game is not open source. The license lets people play, read and propose changes, and does not let them publish, host or sell a copy or reuse the name. A fork is only for preparing a pull request. Whoever proposes a change grants the maintainer the right to use and relicense it. | §9 | Applies | Marco chose the same license model on 2026-12-05 (`docs/decisions.md`, answer 6). The LICENSE text is adapted with this game's name. |
| N2 | Code contributed under the MIT License before 18 November 2026 keeps its notice. | §9 | N/A | History of the Paul repository. |

## 6. Where Paul's rules and this project's rules differ

| Id | Difference | Which one holds |
| --- | --- | --- |
| D1 | Paul: no build step and no dependencies (C2). Tevah: TypeScript, PixiJS, a viewport library and a build. | The concept. Dependencies need a permissive license (kickoff section 7). |
| D2 | Paul: the agent looks every verse up itself (A2, S2). Tevah: every content item also stays `needs-check` until Marco has checked it by hand. | Both. An agent's lookup never clears `needs-check`. |
| D3 | Paul: a push to `main` publishes (A8, G1). Tevah: a built game needs a deploy step. | Marco's answers on git and hosting. |
| D4 | Paul: prayer never changes the game's state (P5). Tevah: the concept lists prayer among the practices that restore family unity, shown in words and without a number. | The concept, which decided this. Listed here so that the difference is a known one. |
| D5 | Paul: buttons at least 32 points tall (V13). Tevah: hit targets of 44 to 48 px. | The concept. |
| D6 | Paul: hidden treasures, an installable offline app and humour are part of the game (P13, C3, P4). Tevah: none of them is in the tier 1 list. | Not built in tier 1 unless Marco says so. |
| D7 | Paul: no image or audio files; everything is painted and synthesized in code (V15). Tevah: since 2026-12-05 the map is true 3D, and models, textures and fonts may be shipped under the policy in `docs/decisions.md` (decisions 35 to 38). Sound: since 2026-12-06 recorded instrument and choir notes and ambient recordings may be shipped under CC0 or CC BY 4.0, each on record (decisions 98, 110); effects stay synthesized. | Marco's decisions 35 to 38. |

## 7. Open points from this extract

- **O1. Reading wol.jw.org. Answered 2026-12-05.** A2 and A4 require looking every verse up; T4 forbids tools that collect or scrape. Marco's answer: the `content` agent may open single pages, read-only, in English and German. Nothing is saved or downloaded in bulk, and no script fetches from the site (`docs/decisions.md`, answer 12).
- **O2. "+" and "×" in the interface. Answered 2026-12-05.** Paul's list (I2) names "+" and "x" markers. Marco's answer: text glyphs are letters, so "+", "−" and "×" as characters on buttons are allowed. Drawn markers, cursors and highlights on the map still avoid cross shapes (`docs/decisions.md`, answer 14).
- **O3. The ark's shape and the stage name "keel and frame". Answered 2026-12-05.** The lookup found that the sources describe a chest-like vessel with a flat bottom and no keel (`docs/history-notes.md`, B1). Marco decided: the first stage is the "hull frame", and the ark is drawn as a long box (`docs/decisions.md`, decision 17).
- **O4. Names of the German Bible books and persons.** Under L4 they must be looked up in the German Study Edition before the first German content is written.
