# Contributing

Noah's Ark: Cubit by Cubit (codename Project Tevah) is a Bible-based builder game meant to be suitable for Jehovah's Witness families. The rules below apply to everyone who changes it: the maintainer, contributors who propose changes, and AI coding assistants working in this repository. When a new rule is agreed, it is added to this file in the same change, and recorded with its date in `docs/decisions.md`.

These rules were adapted from the Paul of Tarsus project on 2026-12-05. `docs/rules-extract.md` says which of that project's rules were taken over, which were adapted and which do not apply here.

## 1. Scripture and history

### The Bible text

- Every Bible paraphrase and reference follows the **New World Translation of the Holy Scriptures (Study Edition)**, which you read on [jw.org](https://www.jw.org/en/library/bible/study-bible/books/) or in the [Watchtower Online Library](https://wol.jw.org/en/wol/binav/r1/lp-e/nwtsty).
- Look up every verse there before you write about it. Do not work from memory, and do not take what a verse means from another translation or from another edition of the New World Translation.
- Tell what a verse says in your own words, with its reference. Do not copy the Study Edition's wording into the game or its documentation (see "Terms of use of jw.org" below). A paraphrase follows the meaning of the New World Translation and must not say more or less than the verse does. Never invent a quotation, or present a paraphrase as one: a paraphrase stands without quotation marks.
- A paraphrase is your own when it keeps no run of about six or more consecutive words of the Study Edition, and does not keep the verse's clauses in their order with only other words swapped in. Its meaning, its tense and its short distinctive terms stay as the Study Edition has them. Do not get there by bending the word order: change the angle of the sentence instead, with another subject, reported speech, or the outcome or the purpose first. A plain sentence that tells less beats a faithful one that has to be read twice: one or two short sentences in natural word order, and a minor clause left out rather than a sentence bent round it, as long as nothing is added and the meaning stays the verse's.
- A verse that is told in more than one place (an event, the notes view, a worship evening) has one wording, under one translation key.
- Other translations may be consulted for ideas on wording and sentence shape, never for the meaning: in English, Byington's *The Bible in Living English* and Rotherham's *Emphasised Bible*; in German, BIBEL.HEUTE and *Hoffnung für Alle*. Never copy any of them either, and do not stitch a sentence together from their fragments.
- Use the divine name wherever the New World Translation has it in the passage: "Jehovah" (in German "Jehova"), never "the Lord", "der Herr" or "God" in its place. Where the New World Translation has "God" or "Lord", keep that.
- If you cannot check what a verse says, give the reference only, and list it for the maintainer in `docs/content-check.md`.
- Give the reference with the line it belongs to, for example "(Genesis 6:22)", with a link to the passage on wol.jw.org.

### Historical information

- Check dates, places, people, customs, trades, tools, clothing, buildings and measures against [jw.org](https://www.jw.org) or [wol.jw.org](https://wol.jw.org): the Study Edition's notes and media, *Insight on the Scriptures*, and the other publications there. This includes the ark's shape and parts, the cubit, tar, resinous wood, and the chronology of Genesis 5 to 7.
- Where those sources are silent, a detail may be invented, but it must be plausible and must not contradict them. **Every such detail, and every game rule that scripture does not state, is labelled as a game assumption in the in-game notes view.**
- If you cannot verify something, leave it out or ask the maintainer.

### Understanding and wording

- Follow the scriptural understanding of Jehovah's Witnesses. Use "Jehovah", and "C.E." and "B.C.E." where a date is given. The game speaks of Noah's "household" and "family".
- Watch for details that are easy to get wrong. The concept in `docs/` names the ones that shape this game:
  - The animals come to Noah (Genesis 6:20). Nobody catches, hunts or collects them.
  - Eight persons survived (1 Peter 3:20). Nobody else is saved, nobody converts, and the game never shows another course of history.
  - How long the building took is not stated in a verse. The publications speak of perhaps 40 to 50 years, and the game says it that way, with "perhaps" (decided 2026-12-05).
  - Noah learned the time only seven days before (Genesis 7:4). The game has no countdown and no deadline.
- Use jw.org and wol.jw.org to check facts only. Do not copy their artwork, photographs, maps or publication text into the game.

### Terms of use of jw.org

The [Terms of Use](https://www.jw.org/en/terms-of-use/) of jw.org (which cover its subdomains, such as wol.jw.org) let you view, download and print its material for your own personal, non-commercial use, and share links. They do not let you post that material or its trademarks on any website, distribute it with or as part of a software application, use it for a commercial purpose, or use it for marketing. This game is a software application and its repository is a website, so:

- Neither the game nor the documentation reproduces text from the Study Edition (verses, study notes, footnotes), from *Insight on the Scriptures* or from any other publication on jw.org or wol.jw.org: no quotation marks around their wording, and no close paraphrase that keeps a source sentence's structure and changes only a word here and there. The game links to wol.jw.org instead.
- No artwork, photograph, map, music, video, logo or trademark of the Watch Tower Bible and Tract Society or of jw.org appears in the game, its icon, its screenshots or its documentation. Everything is drawn and synthesized in code (section 4).
- The game and its pages are not marketed with the name, logo or authority of jw.org or of Jehovah's Witnesses. The README says that this is an independent, non-commercial project that they do not produce, endorse or review; keep that sentence, and keep the game free of charge and free of advertising.
- Do not build or ship a tool that collects, copies or scrapes data from jw.org or wol.jw.org. The game makes no request to those sites; it only shows links. An AI assistant may open a single page to read it before writing about it, as a person would, and keeps no copy (decided 2026-12-05).
- Check the Terms of Use again when you change anything in this section: they may be revised.

### Checked by hand

- No AI model is an authority on scripture. Every content item (an event text, an instruction panel, a notes view entry, a worship evening's content) is marked `needs-check` until the maintainer has checked it by hand on wol.jw.org. Only the maintainer clears an item, in `docs/content-check.md`.
- A text that changes after it was cleared is `needs-check` again.
- While an item is `needs-check`, the game shows a small "not yet checked" mark on it, and the title screen says that the game is an unfinished prototype whose content has not yet been checked (decided 2026-12-05).

## 2. The game's rules and story

- **The household never fights.** There is no combat, no weapon to use, and no order that harms anyone. Weapons appear in one place only: among a smith's wares, in the wares list and as a few plain models at the smithy, where they are shown and cannot be chosen (decided 2026-12-05). Scripture speaks of tools (Genesis 4:22); that weapons were made is the game's assumption, and the notes view says so. They are never drawn in use, and never with a cross-guard or in another shape that makes a cross. Danger is answered by staying away. No problem is solved by violence, by deceit or by a miracle used as a shortcut.
- **Nobody is converted.** The warning is an action that costs a family member's time; any member of the household can warn (decided 2026-12-05), and sending more members never multiplies a loss of unity: ridicule weighs once in a season (decided 2026-12-05). A family that has prepared for ridicule in a worship evening bears it; one that has not is worn down by it over the years, and the plan says so before the season ends (decided 2026-12-05). People answer with ridicule or indifference. There is no counter, no target and no reward for it, and neglecting it brings a reminder, never a failure.
- **The outcome is fixed.** A failure restarts the season with the message "Not yet as commanded", in German „Noch nicht genau so, wie Gott es gesagt hat“ (decided 2026-12-05). The game never shows a flood without the ark, a household of another size, or any other history.
- **Family only.** Every unit is one of the eight. There are no hired workers, recruits or extra units. The one dealing with people outside is the smith who repairs the household's tools for food (decided 2026-12-05); he never works on the ark, and nobody from outside the household does.
- **Jehovah is not depicted** and is given no invented words. His instructions appear as a text panel that paraphrases the verse, with its reference.
- **Unity is shown in words**, never as a number or a bar, so that worship does not read as a score. No count of worship evenings, prayers or warning visits is kept or shown.
- **Names.** The game names only those whom the account names. The wives are "Noah's wife", "Shem's wife", "Ham's wife" and "Japheth's wife". No Nephilim and no person of a settlement gets a name. Events have titles (decided 2026-12-05).
- A person named in the Scriptures appears only where the account places that person.
- Nobody in the household lies, in any event text or in any choice offered to the player. A choice may be unwise but never untrue, and where an option stands never tells which one is wise.
- Violence is told in text with restraint: a few plain sentences, no gore, no battle scene. On the map it shows as unsafe regions, and as a few figures of the Nephilim who stand or walk in a region that is threatened or unsafe (decided 2026-12-05). They are drawn about a head taller and much broader than other men (decided 2026-12-05). The account gives no size; that they are drawn bigger follows how the video "Noah – He Walked With God" pictures them, and the notes view says so. They never strike, carry no weapon and have no names, and the family never goes near them.
- No jokes unless the maintainer has approved each one. The ridicule of the people of that time is part of the setting; the game itself mocks nobody.
- Nothing in the game, its code or its documentation refers to Easter, Christmas or another holiday that Jehovah's Witnesses do not keep.
- Tier 1 is the construction phase only. A new system, a new kind of event or a change of scope is agreed with the maintainer first. The detailed rules are in `docs/tier1-rules.md`.

## 3. Images and symbols

- No halos, crosses, mystical effects or pagan symbols. No light beam, ray, voice from the sky or figure stands for Jehovah or his instructions.
- A settlement shows no temple, altar, idol or image of a god. A family worship evening shows the family together, with no altar and no rite.
- This includes cross shapes that come about by accident, at every zoom level. Watch for:
  - a tiny ellipse or a round shape smaller than about one pixel of the screen, which is drawn as a plus sign: make it a small square;
  - a vertical line over a horizontal band, such as rope lashings on a bundle of logs or on scaffolding, or a tie round a bundle;
  - lines that meet at right angles: roads or routes that cross on the map, the connecting lines of the skill tree, and the gaps where four buttons or four tiles meet in one point. The borders of hexes meet three at a time and are safe;
  - "+" or "x" shaped markers, cursors or highlights on the map. The selection mark is a hex outline, and the end of a path is a small hollow diamond. Characters on buttons ("+", "−", "×") are letters and are allowed (decided 2026-12-05);
  - four small squares set two by two, where the gap between them is a plus sign;
  - a post under the middle of a beam, a rope hanging straight down from the middle of a beam, or a post rising from the middle of a rail, each of which makes a T. The ark's frame, decks and scaffolding are made of posts and beams: set posts at the ends, or let a beam rest on a row of posts under a deep edge;
  - a plank, a strap or a band laid across the hull or across the planks of the door;
  - a tool with a head across its handle, such as a mallet, an axe or an adze, drawn hanging or lying by itself: draw it in a hand or at a slant;
  - the legs of a walking figure crossing as an X, an arm stretched out to the side, or both arms raised;
  - an upright post or tree trunk standing across a level horizon line;
  - plank joints drawn across their courses: each joint stops at the edge of its own course.
- A halo can come about by accident too: the sun, a round stack, a wheel, a round pool of tar or a round window that lies just behind a head reads as a ring round it. Give such a thing another shape, or move it.
- A tree is drawn as it grows. A conifer is never a stack of triangles: that is the picture of a Christmas tree. This holds for the forest, the timber icon and the planning view.
- No cold, snow, frost, bare winter trees or falling rain. The four turns of a year carry farming names, not spring, summer, autumn and winter (decided 2026-12-05). The sources that were read say nothing about seasons or cold before the Flood (`docs/history-notes.md`, B5).
- Look at screenshots of every changed screen, enlarged, before committing.

## 4. Look and sound

- The game looks like a hex-map strategy game in general, and like no particular one. Bright terrain with clear tile borders, small yield icons, a build site that grows stage by stage, a flat planning view and a skill tree laid out left to right are generic and are used. **Nothing is taken from Civilization or any other game:** no name, logo, icon, unit or leader art, interface layout, frame, colour scheme, font or music.
- One fixed palette (earth, forest, tar black, sky) is defined once in code and used by every drawing function and by the interface.
- **The interface is built round the map, in the colours of clay and reed, with a look of its own that matches the period** (decided 2026-12-06, on a mock the maintainer approved). The map fills the screen and everything else is anchored to its edges: a strip of stocks with small icons, a tracker for what is being built and learned, the family as portrait tiles, a panel for whoever is selected, one prominent button to end the season, notices at the edge. It uses only what is common to hex-map strategy games and draws all of it as our own; nothing of any game's own look is taken. Its surfaces are materials of the time and place (mud plaster, reed, fired clay); it shows no period object that would be a claim about the time, and no ornament of any real culture. A portrait is a soft-cornered tile, never a ring round a head (section 3). **Its manner is playful: warm, lively and made by hand** (decided 2026-12-06, on a comparison the maintainer chose from): softer and slightly uneven shapes, fuller coloured icons, progress shown as small pictures, livelier colour from the one palette, small gentle movements. Playful is never jokey or childish: no mascot, no face on an object, no joke (section 2), nothing awarded for a worship evening, and unity stays a word. The instruction panels and the commission stay plain, straight and calm. A picture of progress never shows a part of the design that is not set, and never marks the commanded option.
- **The map is true 3D and is meant to look rich** (decided 2026-12-05): real light and shadow, terrain with relief, things with volume. Everything in it is built in code as geometry, materials and textures painted at run time; there is no model file and no texture file. How this is done is the lead's reading and is recorded in `docs/decisions.md` under decisions 31 and 35. The planning view at the farthest zoom stays flat, as the concept asks.
- **In 3D a shape is seen from many angles.** The rules of section 3 hold from every angle the camera can reach: check posts, beams, fences and the ark's frame for cross shapes from several directions, and never build a conifer as a stack of cones.
- People are drawn simply, in clothing of the period, with no halo and no glow. Dress fits the period and the person and is checked as a fact (section 1).
- **Assets** (decided 2026-12-05; this replaces the earlier rule of no image or font files). The game may ship 3D models, texture images and fonts. Models are built by our own Blender scripts in `tools/blender/`, or come from free packs where they fit. Textures are produced by our own scripts or come from free libraries. Fonts are open-licensed and bundled. **Not allowed:** audio files other than the narration clips described below (all other sound is synthesized with the Web Audio API), pictures from an image generator, anything from another game, anything from jw.org, and anything loaded from a server while the game runs.
- **The interface is set in two bundled typefaces** (decided 2026-12-06): Literata for headings and texts, Source Sans 3 for controls and numbers, both under the SIL Open Font License. The system's fonts are only the fallback, so that the game looks the same on every system.
- **Every asset is on record.** Assets live in `assets/`. `assets/manifest.json` lists each file with its source, author, licence, date and checksum; a file our own script made names the script. A third-party model or texture needs the CC0 licence, a font the SIL Open Font License; a third-party model of an animal or of a person may also be under CC BY (any version) or under another free licence whose only condition is attribution, and is then credited as its licence asks (decided 2026-12-06). The lead reads that as excluding every licence with a NonCommercial, NoDerivatives or ShareAlike condition and every custom store licence; anything else needs the maintainer's yes first. Read the licence on the source's own page on the day you download. The gate fails on an asset that is missing from the manifest. **The documentation links to every third-party asset's page at the source and to its licence, in `docs/assets.md`** (decided 2026-12-05). How that page is kept in step with the manifest is the lead's reading and is recorded in `docs/decisions.md` under decision 63.
- **Model packs are for things of nature** (rock, soil, grass, bark, plants, sky, and animals: decided 2026-12-05). Photographed surface textures from free libraries may also dress our own models of man-made things, as a surface (plaster, wood grain, reed) and never as a period detail (decided 2026-12-05). Dwellings, tools, clothing and the ark are built by our own scripts, because their period details are checked as facts (section 1). **The family's figures stand on a free base body** with a skeleton where one fits our style; their garments, sashes, head cloths, hair and beards are our own scripts, and no ready-made character in a pack's clothing is used (decided 2026-12-05). What this means for the people of the settlements, and how much of the body is shown, is the lead's reading and is recorded in `docs/decisions.md` under decision 61. **The three sons differ in hair colour and skin tone** as they are traditionally pictured, and the wives may differ too (decided 2026-12-05). **People of the settlements are shown busy with daily life** (the smith at his anvil, people at the market stalls, herders with animals); nobody turns to the family or listens, and the response to a warning stays text (decided 2026-12-05). Every rule of section 3 applies to every asset, ours or not, and an asset is used only if it fits the one palette and the style of our own models.
- The ark is drawn as a long box with a flat bottom and square corners. It has no keel and no pointed bow, and its first build stage is the "hull frame" (decided 2026-12-05). **The entrance is planned with the hull and built into it** (decided 2026-12-06): its place is the second part of the design, the hull's frame cannot start before it is set, the walls go up with the opening left out, and the door is the build stage right after the frame. The ark is never drawn as a closed box that gets its door later. **On the map the ark stands at the people's scale** (decided 2026-12-05): about 134 m long and 13 m high for the commanded design, across about seven hexes. The window of Genesis 6:16 is drawn as a light gap one cubit high along the top of the walls on every side, under a roof with a slight slope, which is compatible with both readings of the verse; the notes view says that its form is not known (decided 2026-12-05). It is drawn without a rudder or a sail as well: the sources describe a vessel that was not steered (the lead's reading of `docs/history-notes.md`, B1; the maintainer has not decided this).
- **Dwellings are flat-roofed mud houses in the manner of ancient Israel and the Levant** (decided 2026-12-05), for the household's home and for the settlements. No pitched or gabled roof. Their details follow `docs/history-notes.md`, and the notes view says that the houses of Noah's time are not described and that this look is a game assumption.
- **A settlement may show a small market:** a few stalls under cloth awnings, with pots and baskets (decided 2026-12-05). That people bought and sold in Noah's time is a game assumption, and the notes view says so.
- Tools are drawn plainly: axes and adzes, with metal heads where a head is shown, and wooden mallets. No saw is drawn or heard; beams are hewn. People wear plain long garments. Each of these is labelled as a game assumption in the notes view (decided 2026-12-05).
- A log lying on its side shows one end. The ark's hull is drawn in courses of planks with staggered joints. Water runs somewhere: a river reaches the map's edge or a lake. All shadows on the map fall one way. What stands in front hides what stands behind.
- A movement says something, and what it says must be true: no crowd is drawn listening or agreeing, and a figure that works with a tool moves its arm with it.
- Nothing flashes. Any brightening comes up and fades over at least four tenths of a second. Animations and camera easing stop for a player whose device asks for reduced motion.
- **Camera:** the map zooms with the mouse wheel, a trackpad pinch and two fingers, centred on the cursor or between the fingers, and moves under one finger or the mouse. A short tap selects and does not move the map. The interface does not scale with the map, and the page itself is never zoomed.
- **Devices:** desktop and tablet come first. A phone held sideways gets a layout of its own. Held upright, a phone asks to be turned. Every button and every selectable hex is at least 44 CSS pixels on a touch screen, or selection goes to the nearest hex. Hover is never the only way to see something.
- **Music and sound are synthesized with the Web Audio API, and the tracks are meant to be rich and to sound professional** (decided 2026-12-05). No generated or recorded audio file is used for music or effects. What "rich" and "professional" mean in practice is the lead's reading and is recorded in `docs/decisions.md` under decision 30.
- **Narration** (decided 2026-12-05). The intro and the cut scenes may have spoken narration in English and German: pre-made clips from a text-to-speech model with a stock voice. This is the one exception to "no audio files". A clip is made only from a text the maintainer has cleared, and the maintainer checks every clip by ear. Narration has its own off switch. **The narrator never reads an instruction panel:** Jehovah's instructions are read, never heard (section 3). How the clips are recorded in the manifest and played is the lead's reading and is in `docs/decisions.md` under decision 72.
- **Sound** is silent until the player's first tap, click or key press. From then on it is on for a new player; the title screen's switch turns it off, and the choice is stored on the device (decided 2026-12-06). **No music sounds while an instruction panel is on screen** (decided 2026-12-06): the intro fades out when the first instruction panel appears, the panels are read in silence, and music returns when the map is free, so that nothing can be taken for music set to Jehovah's words (section 3). Which piece plays where is recorded in `docs/decisions.md` under decision 92. On iPhone and iPad the game stays quiet in Silent Mode; never work around it (no HTML audio element, no `playback` audio session). Tension is never a held drone and is no louder than the rest. Rain belongs to a later phase.

## 5. Code

- The game has three layers, described in `docs/development.md`: a simulation core (`src/sim`), a map renderer with its art and sound (`src/render`, `src/art`, `src/audio`), and a DOM interface (`src/ui`), joined by a small controller (`src/app`). The map renderer uses three.js (decided 2026-12-05).
- **The simulation core is deterministic.** It has no DOM, reads no clock and never calls `Math.random`; every random draw comes from the campaign's seed. Its state is plain data that survives a JSON round trip. The same seed and the same plans give the same game.
- **No language model is called when the game runs.** The game makes no network request of its own after it has loaded.
- **No player-facing text in code**, in any layer: see section 8.
- Rule values live in `src/sim/data/`, one place per value.
- Dependencies need a permissive license (MIT, Apache-2.0, BSD, ISC, 0BSD, BlueOak-1.0.0), also those that come in through another package. Ask the maintainer before adding one with any other license. Copyleft licenses, the weak ones such as MPL-2.0 too, are not permissive.
- **Saves are a promise from the first published version on.** A save carries a format version. Every version that was ever published must keep loading; a change of format adds a migration. Options are stored apart from saved games. The game deletes a restore point only when the player returns to an earlier year.

## 6. Testing and documentation

- **`npm run gate` must pass before every merge.** It runs lint, the type check, the string check, the content status check, the unit tests, the headless campaign harness, the build and the browser tests in three viewport sizes. Never weaken, skip or delete a check to make it pass.
- Extend the tests for every new rule, screen or feature.
- `npm run checkpoint -- <step>` takes screenshots at 1440×900, 1180×820 and 844×390 into `docs/checkpoints/`. Take one after every step that changes what is on screen, and look at it.
- Keep the documentation current: `docs/tier1-rules.md` when a rule changes, `docs/development.md` when the structure changes, `docs/progress.md` after every step, `docs/content-check.md` with every content item, and the README short.

## 7. Branches and publishing

- Work is done on a branch per step (`step/NN-name`) and reaches `main` through a pull request, after the gate has passed and the step has been reviewed (decided 2026-12-05).
- **A push to `main` publishes the game** through GitHub Pages. Merge only what has passed the gate.
- Commit tested work in small commits that say what changed and why.

## 8. Languages

The game is written in English and plays in German too. Every language is data under `src/lang/`, one folder per language, English as well: the code holds a key where a line is shown, `src/lang/en/` holds the English line for that key, and every other language holds its own text for the same key.

- New or changed player-visible text is added in every supported language in the same merge. A key says what the line is, in lowercase words joined by `_` inside a dotted namespace; it is written once and never renamed, even when its English changes later, and it is unique. In every language but English an entry is stored with the fingerprint of the English line it was made from. When an English line changes, its key stays and every translation of it becomes stale: check each one against the new English and record it again. `npm run strings` fails on a line that has no text in a language, on a translation whose English line is gone, on a stale translation, and on a key that reaches the screen without its text.
- Every rule in section 1 applies in each language. German verses are read in the German New World Translation, Study Edition ("Neue-Welt-Übersetzung der Heiligen Schrift – Studienausgabe"), on [wol.jw.org](https://wol.jw.org/de/wol/binav/r10/lp-x/nwtsty). Look up each verse there before you write about it, and tell it in your own German words with the reference. Never base a German line on your own translation of the English verse. The divine name is "Jehova" wherever the German Study Edition has it.
- References use the language's own book names and style. Names of people and places follow that language's Study Edition; look them up, do not assume them.
- In German the family says "du" to one another, and text uses „ and “ for quotation marks.
- A translation says what the English line says, no more and no less.
- The text is today's language for players under 30, in both languages. English dialogue, hints and interface text contract as people speak ("don't", "it's", "let's"); full forms stay in narration of the account and in instruction panels. American usage. No Bible English in invented text. German speech tells the past in the Perfekt; the Präteritum stays for sein, haben and the modal verbs, and in narration. No old Konjunktiv forms, and a German turn of phrase rather than the English one translated word for word.
- A period word a young player may not know (cubit, tar, resinous wood) stays, and one line says in a few words what it is.
- Fixed words (decided 2026-12-05): the opening in the ark's side is the "entrance", German „Eingang“, as in the commission; the household is „Familie“ in the game's own German texts, and „Hausgemeinschaft“ only where a text tells Hebräer 11:7; the family's worship evening is „Familienstudierabend“ in German.
- In code, write a key where player-visible text goes, never the text itself. A line put together from parts is a template with named placeholders, so that each language can word it in its own order. Logic never compares text: it compares keys and ids.
- Names that appear inside composed lines (resources, skills, stages, orders) stand without an article and must read correctly in every case; in German prefer compounds.
- Check every changed screen in each language: German is longer than English, and text must not overflow its box.

## 9. License

- The game is not open source. [LICENSE](LICENSE) lets people play it, read its code, change their own copy for private use and propose changes to this repository; it does not let them publish, host or sell a copy or a changed version, or use the game's name for another game.
- A fork is only for preparing a pull request to this repository. It is not published as a website.
- Whoever proposes a change grants the maintainer the right to use, change, publish and relicense it (LICENSE, section 3). Do not propose anything you have no right to give.
