# Decisions

Every decision Marco has taken for Project Tevah, with its date. Newest section at the bottom. A decision here outranks `docs/rules-extract.md` and is outranked only by the kickoff's hard rules and by a later decision in this file.

## 2026-12-05: kickoff questions

Asked by the lead agent with the question tool, in four rounds. The chosen answer is given first; the options that were not chosen are listed so that the choice can be revisited.

### Git and remote

| # | Question | Marco's answer | Not chosen |
| --- | --- | --- | --- |
| 1 | Remote repository and who creates it | **`MarcusCalidus/project-tevah` on GitHub, private; the lead may create it.** | Public; Marco creates it; local only |
| 2 | Branch, commit and push policy | **One branch per work step (`step/NN-name`), small commits, one pull request per step. The lead merges into `main` when the gate passes (lint, type check, tests, campaign harness, browser tests) and the `reviewer` agent has reviewed the step. The lead may push branches and `main`.** Default branch: `main`. | Marco merges; local merges without push; commits straight to `main` |

Note on answer 1: the repository already existed when the lead looked (private, empty, no branches, no Pages). The lead uses it as `origin` and created nothing.

### Autonomy and budget

| # | Question | Marco's answer | Not chosen |
| --- | --- | --- | --- |
| 3 | Detailed rules the concept leaves open (skill list, stage costs and design parameters, map layout, event list, all numbers) | **The lead writes `docs/tier1-rules.md` and continues at once. Every value lives in data files. Marco reviews when he can and the lead applies corrections. Anything that touches theology, the failure conditions, the hard rules or scope still comes to Marco first.** | Wait for approval of the spec; ask per system |
| 4 | Unattended time and spend | **Up to about 8 hours per run (overnight). Work that depends on a blocking checkpoint stops there; simulation, tests and content continue.** No spend cap was given. The lead cannot read exact spend inside the session and limits wall-clock time and the number of subagent runs. | About 3 hours; about 1 hour |

### Hosting, license, toolchain, devices

| # | Question | Marco's answer | Not chosen |
| --- | --- | --- | --- |
| 5 | Hosting and when it publishes | **GitHub Pages; every push to `main` deploys.** | Manual deploy only; no hosting yet |
| 6 | License | **Same model as Paul of Tarsus: source visible, all rights reserved. The lead adapts the Paul LICENSE text with this game's name.** | No license file yet; MIT |
| 7 | Toolchain | **Node 26 and npm.** Planned tools: TypeScript, Vite, Vitest, Playwright, ESLint, PixiJS, a viewport library checked against the PixiJS version. | bun; pnpm |
| 8 | Real test devices | **iPad (Safari), Android tablet, iPhone.** No low-end Android phone. | |

Consequences the lead draws from answers 1, 2 and 5 together:

- Every merge the lead makes is published. The gate therefore has to pass before a merge, not after.
- GitHub Pages on a private repository needs a paid GitHub plan. The lead could not read the account's plan. If enabling Pages fails for that reason, the lead stops and reports instead of making the repository public.
- The concept asks for regular tests on a real low-end phone. None is available, so the browser tests add a run with CPU throttling as a stand-in. This is weaker than a real device and is listed as an open point in `docs/progress.md`.

### Open points in the concept

| # | Question | Marco's answer | Not chosen |
| --- | --- | --- | --- |
| 9 | Where tier 1 ends | **When every build stage has passed its design check and the one-year voyage food store is full. A closing text panel says the ark stands as commanded and that the next phase follows in a later version.** The seven-day phase and the door scene stay in tier 2. | Build stages complete only |
| 10 | Deaths of Lamech and Methuselah | **Tied to build progress, with no interval stated. Lamech's death is told when a late build stage begins (the lead proposes the coating). Methuselah's death belongs to the final year and waits for tier 2. The text names no number of years, and the notes view says the timing in the game is an assumption.** | Fixed campaign years; not in tier 1 |
| 11 | Names of people the account does not name | **Role names only: "Noah's wife", "Shem's wife", "Ham's wife", "Japheth's wife". Nephilim events have titles; no individual Nephilim or settlement dweller is given a name.** "Named Nephilim events" in the kickoff means events with their own titles. | Invented names for the wives; invented names for wives and event figures |
| 12 | May the `content` agent read wol.jw.org | **Yes: single pages, read-only, in English and German, to look up a verse or a historical detail before paraphrasing it. Nothing is saved, nothing is downloaded in bulk, no script fetches from the site. `docs/content-check.md` records which page was read for each item. Every item stays `needs-check` until Marco has checked it by hand.** | No web access for agents |

Also settled with question 9: the concept's tier table lists the warning system and family unity under tier 2, and the kickoff lists both under tier 1. The kickoff holds.

### Interface, scope extras, reporting

| # | Question | Marco's answer | Not chosen |
| --- | --- | --- | --- |
| 13 | How the published build shows texts that are still `needs-check` | **A prototype notice on the title screen (unfinished, content not yet checked) and a small "not yet checked" mark on every text panel that is still `needs-check`. The mark goes away per item when Marco clears it in `docs/content-check.md`.** | Title notice only; hold content back; publish as it is |
| 14 | Do "+" and "×" on buttons count as cross shapes | **No. Text glyphs are letters: "+", "−" and "×" as characters on buttons are allowed. Drawn markers, cursors and highlights on the map still avoid cross shapes.** | Avoid them in the interface too |
| 15 | Save export code and installable offline app | **Neither in tier 1.** Tier 1 has automatic saves after every turn and yearly restore points in IndexedDB. Both extras are listed for a later tier. | Export code in tier 1; both in tier 1 |
| 16 | How checkpoints are shown | **One private page per checkpoint with desktop, tablet and landscape phone side by side and the short notes; the lead gives the link. The files are also in `docs/checkpoints/` and listed in `docs/progress.md`.** | Open the files locally; paths only |

## 2026-12-05: repository made public, Pages enabled

GitHub refused to enable Pages on the private repository ("Your current plan does not support GitHub Pages for this repository"). Marco's instruction, in his words: "Make the repository public and enable Pages".

- **The repository `MarcusCalidus/project-tevah` is public** since 2026-12-05. This replaces the word "private" in answer 1.
- **GitHub Pages is enabled**, deployed by the GitHub Actions workflow. The game's address is https://marcuscalidus.github.io/project-tevah/.
- Answer 5 stands: every push to `main` deploys, after the gate has passed in CI.
- Everything in the repository can now be read by anyone, including `docs/` and the history. The rule that no jw.org or wol.jw.org text appears anywhere in the repository (CONTRIBUTING section 1) now protects a public website.

## 2026-12-05: six proposals from the lookup accepted

After the lookup of terms and history (`docs/history-notes.md`) the lead listed six findings with a proposal each. Marco's answer, in his words: "Accept all six proposals".

| # | Topic | Decided |
| --- | --- | --- |
| 17 | The ark's shape and the first stage's name | **No keel.** The first build stage is called "hull frame", German „Rumpfrahmen“. The ark is drawn as a long box with a flat bottom and square corners, with no keel and no pointed bow. This replaces "keel and frame" in the concept. |
| 18 | German failure message | **„Noch nicht genau so, wie Gott es gesagt hat“.** The English stays "Not yet as commanded". |
| 19 | The window on the design screen | **The parameter stays, and its wording fits both readings of Genesis 6:16**: it speaks of the window and one cubit and does not say "below the top". The notes view says that the verse can be read in two ways. |
| 20 | Building time | **Replaced by decision 49.** At the time: the game says that the Flood was likely 40 to 50 years away when the instructions came, not that the building took 40 to 50 years. The balance target of about 45 years stays. |
| 21 | Seasons | **Farming names for the four turns** (sowing, growing, harvest, and a fourth). **No cold, snow, frost or falling rain is shown.** |
| 22 | Tools, tar, clothing | **All three are labelled game assumptions in the notes view.** Metal-headed axes and adzes are drawn plainly. Boiling the tar stays in the game. People wear plain long garments. |

The lead's reading of two points that the proposals left open; Marco can overrule either:

- **Saws.** Nothing that was read mentions saws, so for now no saw is drawn and no saw is heard, and the concept's list of work sounds (axe, saw, mallet) becomes axe, adze and mallet. This is not Marco's decision; it is listed as open in `docs/content-check.md`.
- **Mallets, rudder.** Mallets are drawn as wooden; the ark is drawn without a rudder or a sail, because the sources describe a vessel that was not steered. Both are the lead's reading, not part of decisions 17 and 22.
- **The fourth season's name.** The English working name is "fallow season". It is content and stays `needs-check` like every other text.

Still open from the lookup: whether the game says "entrance" or "door" where it refers to the commission (working choice: "entrance" / „Eingang“, the word of Genesis 6:16), and the German working title „Noahs Arche: Elle um Elle“.

## 2026-12-05: content questions 9 to 17

The `content` agent raised nine questions with its draft. Three were already settled (the seasons by decision 21, the window label by decision 19, and a singular form "1 cubit", which is a technical matter). The lead asked the other six with the question tool, in seven questions. Marco chose the recommended option each time.

| # | Question | Marco's answer | Not chosen |
| --- | --- | --- | --- |
| 23 | Genesis 6:19 says Noah is to bring the animals into the ark; 6:20 says they will come in to him. May the panel leave out "bring"? | **No. The panel tells both verbs.** A paraphrase must not say less than the verse where that changes the meaning. That nobody catches animals is kept by the game itself, which has no such action. | Leave "bring" out |
| 24 | How the failure text for a member in an unsafe region uses 1 Peter 3:20 | **It states the fact the verse states (eight people came through the Flood in the ark) and then says, as a game rule, that the game lets nobody be lost before then.** Fact and game assumption stay apart. | "All eight had to come through safely"; no reference to 1 Peter |
| 25 | Lamech's age at his death (777, Genesis 5:31) in the event text | **Keep the age.** The text still names no number of years before the Flood (decision 10). | Leave the age out |
| 26 | One wording per verse in the notes view | **The notes view shows the instruction panels' own texts for Genesis 6:14-21** and adds only what is new there (the size in metres, the second reading of the window, Genesis 7:2, 3). | Separate wordings |
| 27 | German names of the deck stages | **Position names as in the German Genesis 6:16: „Unteres Deck“, „Mittleres Deck“, „Oberes Deck“.** A wrongly designed fourth deck is „Viertes Deck“. | Numbered names |
| 28 | German names of the two states of tar | **„Teer (roh)“ and „Teer (gekocht)“.** English: "Raw tar" and "Prepared tar". | „Rohteer“ and „Kochteer“; „Rohteer“ and „Streichteer“ |
| 29 | Name of the one-year food store | **"Ark stores" / „Archenvorrat“.** The game does not say "voyage": the ark did not need to travel. This also replaces "voyage stores" in `docs/tier1-rules.md`. | "Food for the ark"; "Voyage stores" |

## 2026-12-05: music and sound

Marco asked whether the music should come from Google Lyria or be generated in code, and which would sound more like a Civilization game. The lead recommended code-generated music: Lyria produces audio files, which the hard rules exclude, and sounding like Civilization's score is what the concept rules out. Marco's answer, in his words: "use web audio. create rich audio tracks that sound professional".

| # | Topic | Decided |
| --- | --- | --- |
| 30 | Music and sound | **Web Audio synthesis only; no generated or recorded audio files.** The tracks are to be rich and to sound professional. |

What the lead takes "rich" and "professional" to mean, as the bar for the `art-audio` agent; Marco judges the result by ear at an audio checkpoint:

- Several distinct instrument voices built from proper synthesis (plucked strings, a frame drum, a reed flute, a soft sustained voice), not bare oscillators.
- Space and balance: a reverb whose impulse response is generated in code, stereo placement, and a limiter on the output, so that nothing clips on a phone speaker and nothing sounds dry.
- Composed music: a theme with a melody, a bass line and harmony, in sections that return, with a layer added as each build stage of the ark is finished (the concept's "theme that slowly grows richer").
- Ambience per terrain and work sounds (axe, adze, mallet) that sit in the same space as the music.
- It still follows `CONTRIBUTING.md` section 4: silent until the first tap, quiet in Silent Mode on iPhone and iPad, tension never as a held drone, no rain in tier 1.

## 2026-12-05: art direction

Marco asked whether the art would look professional like Civilization VI. The lead answered no: those games are hand-made 3D art, and this game draws everything in code. Marco's answer, in his words: "I know that code generated graphics are very powerful based on the paul game and also demos I saw from claude/gemini generated game code online. I would suggest you do your best in claude to make it look rich (lighting, texture, etc.) and we have another polishing run with Gemini later?"

| # | Topic | Decided |
| --- | --- | --- |
| 31 | The look of the map | **Rich, with lighting and texture, as far as code-drawn art can go.** This replaces the flat cut-paper look the lead had first given the `art-audio` agent. Everything is still painted in code at run time; no image file is shipped. |
| 32 | Polishing | **A later polishing run on the art with Gemini.** |

What the lead takes decision 31 to mean, as the bar for the `art-audio` agent; Marco judges the result at the first blocking checkpoint:

- One light for the whole map. The ground has relief and is shaded from that light.
- Texture from code: grass and soil, furrows, bark and needles, ripples and depth in water, a dull gloss on tar.
- Terrain flows across hex borders, and the hex grid lies on top as a quiet, clear line.
- Trees and dwellings stand up, with a lit side, a shadow side and a cast shadow.
- The flat planning view at the farthest zoom stays flat, as the concept asks.
- The standard is the Paul game's painted backdrops (detail, depth, real lighting), not its pixel-art style.
- Colours stay on the one palette: lighting moves a colour along the palette's own ramps and adds no new hue.
- **Confirmed by Marco on 2026-12-05 (decision 34):** the kickoff says "Procedural art (Canvas/PixiJS)" and "no generated bitmap art". The second excludes image files and pictures made by an image generator. Painting pixels into a canvas in code while the game runs, as the Paul game does, is procedural art and is allowed.

For the Gemini run (decision 32): `CONTRIBUTING.md` binds every assistant that changes this repository, so the run works on a branch, follows the same rules (one palette, no image files, the cross-shape list, the tree rule) and passes the same gate before it is merged.

## 2026-12-05: Civilization imagery, and 2.5D or 3D

Marco asked that the art agent do its best to make the map look like Civilization imagery, with a link to a review of Civilization VII, and whether that needs 3D rendering.

- **What the lead did not do:** point the art agent at that game's pictures to imitate them. The concept and the kickoff's hard rule exclude Civilization's art, and the lead does not recreate a specific game's look. What is pursued instead is the richness of the genre, which no game owns: a tilted map with relief and lighting, dense forest, water with depth, haze in the distance, cast shadows; with this game's own palette, shapes, icons and interface.
- **2.5D or 3D:** the lead set out both routes. Painted relief in PixiJS (the concept's stack) is lighter and under way. True 3D with three.js gets closer to the depth of modern strategy maps but replaces PixiJS for the map and costs more work and more load on phones. Both keep the no-assets rule.

| # | Topic | Decided |
| --- | --- | --- |
| 33 | How the map is rendered | **Settled by decision 35 (3D).** At the time: not decided yet, on purpose; Marco sees both and then chooses. The `art-audio` agent finishes the painted relief. The `renderer` agent builds a small 3D sample of the same piece of map in `tools/spike-3d/`. Both are shown side by side at the first blocking checkpoint. |

## 2026-12-05: the map is 3D

Marco saw the first pass of the painted 2.5D map as a preview, before the planned side-by-side with the 3D sample. His answer, in his words: "2.5D looks cheap, don't use it. I want rich 3d graphics". He then asked whether objects need Blender; the lead answered no: every object is built in code, and a model file would be an asset from outside.

| # | Topic | Decided |
| --- | --- | --- |
| 35 | How the map is rendered | **True 3D, with rich graphics. The painted 2.5D map is not used.** This settles decision 33 and replaces "PixiJS renderer for the hex map" in the concept's stack with three.js for the map. |

What follows from decision 35, as the lead reads it:

- **No assets, as before.** Terrain, trees, dwellings, the ark and the family members are built in code as geometry and materials. No model file, no texture file, no modelling tool.
- **The painted ground is reused.** The art agent's painter becomes the ground's colour texture without baked light, and its height field becomes the terrain's shape. Light, shadow, tilt and everything that stands up come from the 3D scene.
- **The flat planning view at the farthest zoom stays 2D,** as the concept asks.
- **The interface stays DOM** and does not scale with the map.
- **PixiJS is removed** once nothing uses it.
- **The first blocking checkpoint** is now the 3D map alone: the look of the terrain and the palette under real light.
- **Costs the lead named before the decision:** every object needs a shape built in code (the eight family members and the ark's eight stages are the large items); more load on phones and tablets, to be measured on Marco's iPad, Android tablet and iPhone; organic shapes, people above all, come out stylized.
- **Hard rules that 3D makes harder to keep:** cross shapes can appear from any camera angle (posts and beams, fences, the ark's frame), a conifer must never be a stack of cones, and a round thing must not sit behind a head from the camera's usual angles. The reviewer checks screenshots from several angles.

## 2026-12-05: models, textures and fonts are allowed

After deciding for 3D, Marco said: "model files are not banned. Which other rules restrict well designed graphics?" The lead listed the rules that cap the look (no image files, no font files, "people drawn simply", the phone requirement, the one palette) and asked three questions with the question tool. These answers change the kickoff's hard rule "Procedural art and Web Audio sound only. No image, audio or font assets from outside, and no generated bitmap art".

| # | Question | Marco's answer | Not chosen |
| --- | --- | --- | --- |
| 36 | Where 3D models come from | **Our own Blender scripts, plus free model packs where they fit.** Blender 5.3 is installed on Marco's Mac and is run by script. | Our scripts only; models supplied by a person; code-built at run time only |
| 37 | Texture images | **Allowed: textures our own scripts produce, and photographed surface textures from free libraries.** | Only our own; no texture files |
| 38 | Fonts | **Open-licensed fonts may be bundled with the game.** The lead proposes candidates at the interface checkpoint. | System fonts only |

What stays as it was:

- **Sound:** Web Audio synthesis only, no audio files (decision 30).
- **No picture from an image generator** (the part of the old rule that these answers do not touch).
- **Nothing from Civilization or any other game, and nothing from jw.org.**
- **No request to a server while the game runs:** every asset ships with the game.

The policy the lead derives from these answers; Marco can change any point:

1. **Licences.** A third-party model or texture is used only under CC0 (public domain dedication). A font is used only under the SIL Open Font License. Anything else needs Marco's yes first. The licence is read on the source's own page on the day of download, not assumed.
2. **A record for every file.** All assets live in `assets/`, and `assets/manifest.json` lists each one with what it is, where it came from, its author, its licence, the date and a checksum. Files our own scripts made name the script. The gate fails on an asset that is not in the manifest, on a licence that is not allowed, and on any audio file.
3. **What packs are used for.** Things of nature: rock, soil, grass, bark, plants, sky. Man-made things of the time (dwellings, tools, clothing, the ark) are built by our own scripts, because their period details have to be checked and a pack's cannot be taken on trust.
4. **The content rules apply to every asset,** ours or not: no cross shape from any angle, no conifer that is a stack of cones, no symbol, idol or temple, no snow or frost, nothing that belongs to a later age.
5. **One look.** A pack asset is used only if it fits the palette and the style of our own models, or is retextured until it does.
6. **Size.** The first load of the game stays small enough for a phone on mobile data; the lead sets a budget when the first assets are in and reports it.
7. **Models are reproducible.** The Blender scripts are in the repository under `tools/blender/`, and running them again gives the same files.

## 2026-12-05: houses

Marco looked at the first 3D study. His words: "terrain looks way better. houses look too modern. must look like ancient israelite, levante houses with flat roofs. houses made of mud". He named two pages as references: an article on wol.jw.org (document 1001072003) and *Insight on the Scriptures*, "Everyday Life in Ancient Israel".

| # | Topic | Decided |
| --- | --- | --- |
| 39 | Dwellings | **Flat-roofed mud houses in the manner of ancient Israel and the Levant.** No pitched or gabled roofs. This holds for the household's home and for the settlements. |

Also noted from the same message: the terrain of the 3D study is on the right track.

How the lead handles the references: the two pages are read for facts only, by the `content` agent, and what they establish goes into `docs/history-notes.md` in our own words. No picture from those pages is copied or imitated. Houses of ancient Israel are later than Noah's time, and nothing read so far describes houses before the Flood, so the notes view gets an entry that says the houses are a game assumption drawn after the houses of ancient Israel.

## 2026-12-05: tent dwellers and smiths

Marco proposed two additions to the settlements. His words: "for settlements outside of Noah's dwellings there could also be some tent dwellers (refer to the bible text about the family that dwelled in tents before noah's time). also iron was wrought at that time. maybe Noah can buy /repair his tools with the smiths. They also sell weapons which noah would not touch." The lead named the costs (a new game system that the tier 1 list does not have; weapons are an inference, not stated in what was read so far) and asked three questions with the question tool. He then asked: "also read all information available on wol.jw.org on tubal-cain".

| # | Question | Marco's answer | Not chosen |
| --- | --- | --- | --- |
| 40 | Tent dwellers in the settlements | **Tents with livestock.** Some settlements are tent camps or have tents beside the mud houses, with sheep, goats or cattle as simple models. | Tents and pens without animals; no tents |
| 41 | Smiths who work iron | **A light mechanic in tier 1.** The household's tools wear with use and slow the work when worn. A member can take them to a settlement that has a smith for a season, and the household pays in food or timber. | A smithy on the map now and the mechanic later; scenery only |
| 42 | Weapons at the smith's | **Shown as wares that cannot be chosen.** (The question first came back without an answer; Marco answered it afterwards in his own words: "weapons shown as wares that cannot be chosen".) The smith's wares list shows weapons greyed out, with a line that the household does not take up weapons. | In text only; not mentioned |

Decision 41 adds a system to tier 1, so it changes the scope the kickoff set. It is Marco's change.

What follows, as the lead reads it:

- The passage (Genesis 4:19-22) and everything wol.jw.org has on Tubal-cain is being read by the `content` agent; `docs/history-notes.md` gets what is established and what is not.
- The game shows a smith in a settlement, not Tubal-cain himself, unless the lookup supports more.
- That the household traded with the people around it is not stated in anything read so far. It is a game assumption and gets a notes entry, like the tents, the livestock and the smithy.
- The rule for tools (how they wear, what a repair costs, what a worn tool does) is written by the lead into `docs/tier1-rules.md` and built by the `sim-core` agent, with the balance values.
- The hard rule stands: no combat, no player-chosen violence. No order to take a weapon will exist.
- For decision 42: the simulation knows nothing of weapons; they exist only as a line in the interface's wares list and as a few plain models at the smithy. No weapon is drawn with a cross-guard or in any way that makes a cross shape, and none is shown in use. That weapons were made before the Flood is the game's assumption unless the lookup on Tubal-cain finds it stated, and the notes view says which.

## 2026-12-05: what the lookup on Tubal-cain found, and two confirmations

The `content` agent read 43 pages on wol.jw.org and jw.org (`docs/history-notes.md`, sections B7 and C5). Three findings ran against what decisions 40 to 42 had assumed, so the lead put them to Marco:

- **Weapons.** No verse, footnote or current *Insight* article says that weapons were made before the Flood. Genesis 4:22 speaks of tools. Only an *Awake!* article of 1980 raises it, as a Jewish tradition with the article's own inference.
- **Who and when.** Genesis 4:20-22 places the tent dwellers and Tubal-cain in Cain's line; *Insight* puts Tubal-cain in the fourth millennium B.C.E., which is before Noah's birth, possibly only shortly before (the lead first wrote "well before", which overstated the notes). Nothing says such people lived near Noah.
- **Trade.** Nothing says Noah traded with anyone. Buying and selling are listed for Lot's day (Luke 17:28), not for Noah's. Paying a smith sits at the edge of the concept's "family only" rule.

| # | Question | Marco's answer | Not chosen |
| --- | --- | --- | --- |
| 43 | Weapons, with this known | **Shown in the smith's wares list as wares that cannot be chosen, and as a few plain models at the smithy.** This confirms decision 42 and adds the models. The notes view says that scripture speaks of tools and that weapons are the game's assumption. | Wares list only; leave weapons out |
| 44 | The smith and the tent dwellers, with this known | **Keep both, labelled as assumptions.** Their presence in Noah's time, the wear of tools, the repair and the payment in food are game assumptions, and the notes view says so. | Scenery only, no trade; drop both |

What binds texts and models as a result:

- Nobody in a settlement is named, and nobody is called a descendant of Jabal or Tubal-cain. Tubal-cain may be named in the notes view as the one of whom Genesis 4:22 speaks; he does not appear in the game.
- No text says or implies that scripture mentions weapons before the Flood, and none ties Lamech's words in Genesis 4:23, 24 to a weapon.
- The smith repairs tools. He never works on the ark, and no one from outside the household does. The household still builds alone.
- A weapon model has no cross-guard and no shape that makes a cross, is never shown in use, and stands apart from the tools.
- The tents' look is an assumption: the sources describe tents of later periods only.

## 2026-12-05: buying and selling; all accounts about Noah; the smith's offer

**A point where Marco and the lookup differ.** The lead had reported that buying and selling are listed for Lot's day, not Noah's. Marco's correction, in his words: "buying and selling were stated by Jesus as being commonplace in Noah's time as was marrying so the people were too busy to take notice of Noah's message and work. Please take all Accounts of the bible about Noah into consideration". The lead had the verses read again, in English and German. What came back: Luke 17:27 (the days of Noah) lists eating, drinking, marrying and being given in marriage; Luke 17:28 (the days of Lot) lists eating, drinking, buying, selling, planting and building, and opens with a linking word ("Likewise"); Matthew 24:38 lists eating, drinking and marrying. These readings came through a tool's summary of each page. **Marco then looked at the passage himself** and pasted Luke 17:26, 27 from another translation into the session: verse 27 there names eating, drinking, marrying and being given in marriage, with no buying or selling, which agrees with the lookup. His paste ended before verse 28; that verse is confirmed by the lookup of all passages about Noah (decision 45). So: texts about the people of Noah's day name eating, drinking and marrying and that they took no note (Matthew 24:38, 39; Luke 17:26, 27), and no text says that Jesus named buying and selling for Noah's day. It changes nothing in decision 44: the trade with the smith is a labelled game assumption either way.

| # | Topic | Decided |
| --- | --- | --- |
| 45 | All accounts about Noah | **Every passage of the Bible about Noah is taken into consideration.** The `content` agent reads them all and writes what each states into `docs/history-notes.md`; the lead then checks the rules and the texts against that list. |
| 46 | The smith's offer | Marco's suggestion: "maybe smith can advertise in dialog that weapons would help when venturing out to the Nephilim". **Taken up as a text at the smith's, with no choice attached.** |

How the lead builds decision 46; Marco sees the text as a content item and can change it:

- On the household's first visit to a smith a text panel tells that the smith offers weapons and says they would help against the dangers out there. The household declines and takes only its tools. It is told, not chosen: there is no option to accept, because the hard rule excludes player-chosen violence.
- It is the smith's sales talk, a dramatization. The text does not say that he is right, does not describe anything the Nephilim did, and gives the household no sermon in reply.
- The weapons stay in the wares list, shown and not choosable (decisions 42 and 43).

## 2026-12-05: buying and selling are assumed

After the reading of Luke 17:26-28 was settled (above), Marco decided, in his words: "Let's then just assume there was selling and buying. also this can be seen or inferred from one image on https://wol.jw.org/en/wol/d/r1/lp-e/1102013272?q=noah&p=par".

| # | Topic | Decided |
| --- | --- | --- |
| 47 | Buying and selling in Noah's time | **The game assumes it.** It is a labelled game assumption and the basis of the trade with the smith. |

How it is said in the game:

- The notes view says that the game assumes people bought and sold in Noah's time, and that Jesus' words about Noah's day name eating, drinking and marrying (Matthew 24:38; Luke 17:27), while buying and selling are named for Lot's day (Luke 17:28).
- No text says that scripture or Jesus states buying and selling for Noah's day.
- Marco's reference is an illustration. The lookup tool cannot see pictures, so that observation is recorded as Marco's own and was not verified by an agent. The page's text is read for facts; nothing of its artwork is copied or imitated.
- **A second reference, checked.** Marco then named the animated video "Noah – He Walked With God" on jw.org (German: „Noah – er wandelte mit Gott“) and asked for its audio to be checked. It has no subtitles. The lead downloaded the German video once, transcribed its audio on Marco's machine with a speech-recognition program (whisper.cpp, installed for this), read the transcript and deleted the video, the audio and the transcript afterwards. **Result: the narration does say it.** Describing the people of that violent world, it says that they married, ate and drank, that they bought and sold, and that they gave no thought to God. So decision 47 has a publication behind it: the notes view may name this video as portraying buying and selling in Noah's day. The verses themselves (Matthew 24:38; Luke 17:27) still name eating, drinking and marrying, and the game does not say otherwise. An automatic transcript can mishear; the other things the video says are being written into `docs/history-notes.md` with that caution.

## 2026-12-05: four rule decisions after reading every passage about Noah

The `content` agent read every passage of the Bible about Noah (21 passages, in English and German) and three publications beside them, and the lead wrote up what the video "Noah – He Walked With God" portrays. The balance report had left one rule question open. The lead asked four questions with the question tool; Marco chose the recommended option each time.

| # | Question | Marco's answer | Not chosen |
| --- | --- | --- | --- |
| 48 | Who can warn | **Any family member.** Each uses their own season. The texts still call Noah the preacher of righteousness (2 Peter 2:5). The yearly reminder appears when nobody from the household has warned for a year. The rest of option C stands: no counter, no target, nobody converts. This replaces "only Noah" in the concept's option C. | Only Noah |
| 49 | How the building time is worded | **"Perhaps 40 to 50 years."** The notes view says that no verse gives the time and that the publications speak of perhaps 40 to 50 years of building. **This replaces decision 20.** | Keep decision 20 |
| 50 | Water | **No new resource.** The ark stores stay one resource; their description and the notes view say that they stand for food and water, as a game assumption. | Water as its own provision; leave water out |
| 51 | When food can be stored in the ark | **Only once the compartments are built.** Before that there is nowhere to put it. The household may still eat from the ark stores when the larder is empty. | Ark stores set aside and never eaten; leave it as it is |

Findings from the same reading that need no decision, only correction:

- **Ridicule is in no verse.** Matthew 24:38, 39 supports that people took no note. That they mocked comes from the publications and the video. The rules and texts cite the verses for indifference only and label ridicule as an assumption.
- **Genesis 7:2, 3** (seven of each clean animal) was said seven days before the Flood, not with the commission. The notes view says when.

## 2026-12-05: eight open questions answered

Marco asked whether there were open questions. The lead put the eight that needed a decision to him with the question tool; he chose the recommended option each time.

| # | Question | Marco's answer | Not chosen |
| --- | --- | --- | --- |
| 52 | How heavy neglecting the worship evening weighs | **Keep it strict.** A household has to hold the evening in at least 3 of 4 seasons through the campaign; one missed season is made up in two. The interface must make sliding unity impossible to miss. | Gentler; let rest restore a little too |
| 53 | The scripted careful player finishes in about 37 years; the concept aims at about 45 | **Wait for real play before tuning.** (Lifted on 2026-12-06 by decision 90.) | Raise the timber now |
| 54 | Delay stops costing timber after about year 30, because forest grows back fully | **Felled forest grows back only partly,** to about half of what it was, so that hauling distance keeps growing as the concept says. | Keep full regrowth |
| 55 | A careful household always climbs back to the top word for unity | **Keep it.** Unity has no decline of its own, as the concept decided. | Recover only part of the way |
| 56 | Saws | **No saw.** Tools are axes, adzes and mallets; beams are hewn. This settles what was the lead's reading under decision 22. | Keep the saw as a labelled assumption |
| 57 | "Entrance" or "door" | **"Entrance" / „Eingang“,** the word of the commission (Genesis 6:16), for the build stage and the design screen. "Door" / „Tür“ is kept for the scene of Genesis 7:16 in a later tier. | "Door" everywhere |
| 58 | German word for the household | **„Familie“ in the game's own texts.** „Hausgemeinschaft“ only where a text tells Hebräer 11:7. | „Hausgemeinschaft“ throughout |
| 59 | German working title | **„Noahs Arche: Elle um Elle“ stays as the working title** until the release title check. | The English title in German too |

Smaller wording points stay open in `docs/content-check.md` for Marco's check of the texts by hand.

## 2026-12-05: ridicule weighs once per season

The review of step 2c measured what decision 48 does to unity. Each warning visit that met ridicule cost 3, and the worship evening restores 2 a season at most. With two members warning every season, unity was lost completely after 11 to 26 years, with worship and rest kept all the time; with three members, after 6 to 12 years. Before decision 48, with Noah alone, worship could carry it. The lead put this to Marco with the question tool.

| # | Question | Marco's answer | Not chosen |
| --- | --- | --- | --- |
| 60 | How ridicule weighs when several members warn in one season | **Once per season, however many warn.** If one or more warning visits of a season meet ridicule, unity drops once: by 3, or by 1 when the household is prepared. Sending more members costs their work time, as option C intends, and does not multiply the loss. | Each ridiculed visit costs 1; keep 3 for each visit |

The lead's reading, not Marco's words: each visit still gets its own response as text; ridicule near a settlement where members work (rules section 12) is another cause and keeps its own drop.

## 2026-12-05: people and animals

Marco looked at the samples page and asked how the family will be rendered and whether free models are used for the people. Nothing was built yet. The lead put two questions to him with the question tool; he chose the recommended option each time.

| # | Question | Marco's answer | Not chosen |
| --- | --- | --- | --- |
| 61 | How the eight family members are built as 3D figures | **A free base body, our own clothing.** A free (CC0) plain human base body with a skeleton gives the proportions and the movement. Garments, sashes, head cloths, hair and beards are built by our own scripts, so that every period detail stays ours. The licence is read on the source's page first. If no base fits our style, the figures are built by our own scripts and Marco is told. | Our own scripts only; ready-made free characters in a pack's clothing |
| 62 | Whether free models may be used for animals | **Yes.** Animals count as things of nature. A model needs the CC0 licence, its entry in the manifest, and must fit the palette and the style; otherwise our own models stay. | Keep our own scripts for animals |

Marco also asked that the family be shown to him only when at least one full pass is done. That is blocking checkpoint 2.

Later the same evening Marco added: "Please also add the links in the documentation to the models used."

| # | Matter | Marco's words | The lead's reading |
| --- | --- | --- | --- |
| 63 | Where a reader finds what was used | **The documentation links to the models used.** | `docs/assets.md` lists every asset from a third party, textures and fonts as well as models, each with a link to its page at the source, its author and a link to its licence. The page is generated from `assets/manifest.json`, so that it cannot fall behind; the gate fails when the two differ; the README links to it. The tool arrives with the assets branch. |

The lead's reading of decision 61, not Marco's words: the base body is a plain mannequin without clothing of its own, and the game shows it only where a garment leaves it free (head, hands, feet); the same holds for the people of the settlements. Marco was asked about the eight family members only.

## 2026-12-05: eight more answers

Marco asked again whether there were open questions. The lead put eight to him with the question tool, in two rounds.

| # | Question | Marco's answer | Not chosen |
| --- | --- | --- | --- |
| 64 | Step 2d measured that a family which has not prepared for ridicule loses unity over the years when several members warn every season, while a prepared one bears it for the whole game. Is that right? | **Yes, preparing matters.** It stays. The worship evening that prepares for ridicule gets its meaning, and the plan screen shows a note when several members warn and the family is not prepared. | Warning never wears unity; lower the cost to 2 |
| 65 | How the 3D ark shows the window of Genesis 6:16, for which the Study Edition's footnote gives two readings | **A light gap under a gently sloped roof:** an opening one cubit high along the top of the walls on every side, under a roof with a slight slope. The picture is compatible with both readings, and the notes view says that the form is not known. | Light gap under a flat roof; sloped roof without a gap |
| 66 | Whether settlements show a market | **Yes, a small market:** a few stalls under cloth awnings with pots and baskets at each settlement, labelled as a game assumption in the notes view. It follows decision 47. | Only at the smith's settlements; no market |
| 67 | Whether each response to a warning visit names the member who went | **Yes, name the member.** | Name nobody |
| 68 | Where the panel on Genesis 6:22 with the title "Just so" appears | **Only when the ark is complete,** as the closing text of tier 1. | At the start with another title; keep it |
| 69 | Enoch's age in the worship evening text | **He lived 365 years.** The text says only what the verses say and no longer gives his age at the moment God took him. | Keep "when he was 365" |
| 70 | "Holy myriads" / „heilige Myriaden“ in the text on Jude 14, 15 | **Keep the term and add what it means,** in a few words, as with cubit and tar. | The term alone; „Zehntausende“ in German |
| 71 | The German title of the family's worship evening | **„Familienstudierabend“.** Marco wrote the word himself; it was not among the options. The English title stays "Family worship". | „Gemeinsame Anbetung“; „Studierabend der Familie“; „Familienanbetung“ |

Not yet asked, because they need the page beside them and not a choice: the points under "Still open" and "To compare with the source" in `docs/content-check.md`. Also open and the lead's reading until Marco says otherwise: when both tool sets are in the same condition and only one can be paid, the smith repairs the felling tools (rules section 22).

## 2026-12-05: narration

Marco asked whether spoken narration would suit the game, "only for the cut scenes and intro", and proposed a synthetic voice made with Qwen3 TTS. The lead answered that it fits the genre, named the rules it touches (decision 30, the rule against a voice that stands for Jehovah, the check of every text by hand), and put two questions to him with the question tool. He chose the recommended option each time.

| # | Question | Marco's answer | Not chosen |
| --- | --- | --- | --- |
| 72 | Whether the intro and the cut scenes get spoken narration | **Yes, a synthetic voice, made late.** Pre-made clips for the intro and the scene texts, in English and German, from a text-to-speech model such as Qwen3 TTS with a stock voice. A clip is made only once the maintainer has cleared its text. The lead reads the model's licence first and lists it in `docs/assets.md`. Marco checks every clip by ear. Narration has its own off switch. This is the one exception to decision 30: music and effects stay synthesized. | A real person reads; decide after the first playable build; no narration |
| 73 | Whether the narrator also reads the instruction panels | **No. The panels stay silent text.** The narrator tells the story round them; the instructions are read, never heard, so that nothing can be taken for the voice of God. | Read them in reported speech |

The lead's reading, not Marco's words: the clips ship with the game under `assets/` with an entry in the manifest (the model, its licence, the key of the text and the fingerprint of the text the clip was made from), and the gate fails on a clip whose text has changed or is not cleared; the clips play through the Web Audio API, never through an audio element, so that Silent Mode is respected; the text stays on screen while a clip plays; no voice is cloned from a real person; a changed text gets a new clip. Nothing is built until the first texts are cleared.

## 2026-12-05: the family's look, the Nephilim, village people

Marco saw the first pass of the family figures and wrote: "rendering of family already goes into right direction. Traditionally the sons can have different hair color and skin tone. Ham is usually depicted as dark skinned, Japheth as lighter (maybe with red or blond beard) and Sem as typically semitic. Also the wives could have different skin tones. The nephilim are depicted as being "giants", so bigger than usual and more muscular. also render some village people, like smith etc."

The lead told him what the rules and the notes said until then (the violence is told in text and shows on the map as unsafe regions; Genesis 6 gives no size, *Insight* treats "giants" as other translations' word, the jw.org video pictures them as huge men: `docs/history-notes.md`, C2 and D) and put three questions to him with the question tool. He chose the recommended option each time.

| # | Matter | Marco's decision | Not chosen |
| --- | --- | --- | --- |
| 74 | The look of the eight | **The sons differ in hair colour and skin tone, as they are traditionally pictured:** Ham dark-skinned, Japheth lighter, perhaps with a red or blond beard, Shem as typically Semitic. The wives can have different skin tones too. | |
| 75 | Where Nephilim figures appear | **On the map, in unsafe regions.** A few of them stand or walk in a region that is threatened or unsafe, as the visible reason to stay away. They never strike, carry no weapon in use, have no names, and the family never goes near them. The notes view says that the account gives no size and that their look follows how the publications picture them. | Also beside event texts; build the models and place them later |
| 76 | How much bigger they are | **A head taller and much broader:** about 2.1 to 2.2 m with a heavy, muscular build. Clearly stronger than anyone else at a glance, and still men. | Half again as tall; twice as tall |
| 77 | What village people do on the map | **Busy with daily life:** the smith at his anvil, people at the market stalls, herders with animals, people eating and talking. Nobody turns to the family or listens. The response to a warning stays text. | Also show the response to a warning; standing figures only |

The lead's reading, not Marco's words: for decision 74, tone and colour only, on one shared face model, never caricature; the texts of the game still give the Nephilim no height and do not call them giants (history notes C2), and the picture is labelled as a game assumption; village people stand on the same base body as the family (decision 61) and have no names (CONTRIBUTING section 2). For the map: a Nephilim figure is never drawn within two hexes of a family member, so that the note "never close to the family" (`note.assumption.nephilim_shown`) stays true even when a member crosses a threatened region; the figures are a display of the region's state and change no rule.

## 2026-12-05: blocking checkpoint 1, the 3D map

The lead showed Marco the map in 3D at desktop, tablet and phone size as a private page (the pictures are in `docs/checkpoints/2026-12-05-map/`), with his own verdict and the planning view's white fog named as not for approval.

| # | Matter | Marco's words | What follows |
| --- | --- | --- | --- |
| 78 | The look of the map | "texture of ground and the whole map look just fine. Buildings on it a bit rough though. may be because of just rendering ground? I would like to see a scene with the family home if that is possible at this stage." | **The ground and the map as a whole are approved.** Work that depends on this look may go on. The buildings get a detail pass, the home first. The family is put onto the real map, and Marco is shown the home at the closest zoom with the family there. |

Still open from the same evening: the faces of the family figures (accept as they are, look for a better free head, or leave them to the polishing run) and whether the tones are right.

## 2026-12-05: the ark's size on the map, faces, textures, clothing

After the map's approval the lead put three questions to Marco with the question tool. A fourth point came from him unasked.

| # | Question | Marco's answer | Not chosen |
| --- | --- | --- | --- |
| 79 | How big the ark is on the map, where a hex is drawn 20 m across and houses and people stand at their real size | **True to the people's scale, about seven hexes:** about 134 m long and 13 m high for the commanded design, as high as four house storeys. The map round the home is rearranged for it, and the rules' map data changes. | Three hexes at about half scale (the lead's recommendation); one hex, symbolic |
| 80 | The family's faces, still simple close up after three passes | **Look for a better free head model.** A CC0 head with real facial shapes, fitted to the figures; the licence has to be clear. | Accept them for the map; leave them to the polishing run |
| 81 | Whether free library textures may be the surface of man-made things (plaster on mud walls, reed, hewn wood) | **Yes, as a surface on our own models.** Shapes and period details stay ours and are checked as facts. This settles the lead's reading of decision 37. | Only for nature |
| 82 | Clothing | Marco, unasked: **"clothing texture shall be more detailed (it was more detailed in Paul of Tarsus)".** | |

The lead's reading, not Marco's words: for decision 79 the ark is built from the design the player has set, so its footprint has to hold the largest design on offer (350 by 60 cubits, about 156 by 27 m), with building ground beside it; the ark hex of the rules stays the place where the work is ordered. For decision 82, "more detailed" means cloth that shows its weave, folds, seams, hems and wear, and layered dress (an outer garment over a tunic, a sash with a knot), at the level of the figures in Marco's Paul of Tarsus project; nothing of that project's first-century dress (fringes, cases, Roman dress) is taken over, and the plain long garments of decision 22 stay.

## 2026-12-05: blocking checkpoint 2, part one: the figures

The lead showed Marco the figures three times on a private page: the first pass; then the tones, the sitting group and the heads; then the new head (decision 80), the detailed dress (decision 82), round arms and hands, the people of the settlements, the smith and the Nephilim.

| # | Matter | Marco's words | What follows |
| --- | --- | --- | --- |
| 83 | The figures | "figures approved with dress and faces" | **The family's figures, their dress and their faces are approved.** The people of the settlements and the Nephilim figures, built with the same body, head and dress, were on the same page. The figures go onto the map. The second part of checkpoint 2, the ark's build stages, is still to come. |

Named on that page as still to correct, and not part of what was approved: two tools at the smithy that lean almost upright, and a stray stone on an awning.

## 2026-12-05: the night without the maintainer

Marco: "for the rest of the night you will work unattended. ask open questions now. go with best guess if a blocker arises, record for review". The lead put three questions to him with the question tool; he chose the recommended option each time.

| # | Question | Marco's answer | Not chosen |
| --- | --- | --- | --- |
| 84 | The blocking checkpoints that come up while he sleeps (the build-design screen, the ark's build stages, the first full interface layout) | **Go on by the lead's own verdict.** The lead judges each, fixes what it finds, goes on with dependent work, and puts every checkpoint on a page for the morning. Each is recorded as not yet approved, and anything Marco rejects is redone. | Stop at each checkpoint |
| 85 | What should be furthest along in the morning | **A campaign that can be played in the browser:** the interface with the map and orders, the season plan, reports and events, the worship evening, the design screen, the notes view, save and load. Plain where it has to be, playable from the commission onwards, in English and German. | The best-looking scene; both evenly |
| 86 | The audio worktree, which his own session is still editing | **Merge what is committed and leave the rest to his session.** The review's findings go to that session as a note. | The lead takes over the audio; leave audio alone |

What the lead decides alone in this time is listed in `docs/progress.md` under "Taken unattended, for Marco's review".

## 2026-12-06: the morning after

Marco looked at the published game. He wrote: "I checked the visual appearance of the ark and it looks good." A little later: "One small fix on the ark: during building process, the door must already be planned and built in the ark. Right now, the box is created closed and the door appears automatically later, which is wrong. The door must be appearing in the building phase". The lead put eight questions to him with the question tool, each with a recommended option first (five on the game, then three on the music, after his music session had committed its work on his word); he chose the recommended option seven times and the narrower one for decision 87. Decision 95 is his answer in his own words to a proposal of the lead.

| # | Question | Marco's answer | Not chosen |
| --- | --- | --- | --- |
| 87 | The ark's look on the map (blocking checkpoint 2, second half), and whether his approval also covers the closing that the lead had added in the night, where the two closing panels lie over the map with the finished ark and the player may choose "Look at the ark" | **The ark's look is approved. Only the ark's look:** the closing stays as built and is not yet approved; he looks at it later. | The closing too; the closing needs changes |
| 88 | The interface's typeface. Until now it used the system's font, which differs in width between systems | **Literata for headings and texts, Source Sans 3 for controls and numbers.** Both are under the SIL Open Font License and are bundled with the game. | Source Sans 3 alone; Bitter alone; not yet |
| 89 | What a new season's plan starts with. Until now: no worship evening and rest off, so that a player who set only orders lost the season on unity in the eighth season | **Rest days kept; the worship evening chosen each season.** Rest is the family's normal practice and skipping it is the player's choice. The worship evening stays a choice every season, and the plan keeps saying in words when none is planned. | Keep as it is; carry both over from the season before |
| 90 | The length of a campaign. Careful play ended in years 33 to 37; the concept says about 45 | **Every stage amount times 1.2:** the hull frame 720 beams, each deck 276, the compartments 432, the coating 480 prepared tar, the window 36, the entrance 60. Measured by the second balance pass: careful play then ends about year 40. This lifts decision 53. | Leave the amounts; lengthen another way |
| 91 | How the entrance is planned and built. Until now it was the last design part and the last build stage, so that the walls were planked closed and the door came at the very end | **The entrance is second and is built after the frame.** The design's order is hull, entrance, decks, compartments, coating, window. The hull's frame cannot start until the hull and the entrance are both set, so that the walls always go up with the opening left out. The door itself (frame, panel, ramp) is the build stage right after the hull frame. Its check stays its own. (All of this stood in the option he chose; he added no words of his own to it.) | The entrance as part of the hull's design part; only a change of how it is drawn |
| 92 | Where the music plays. His music session had seven pieces ready and reported that he had named their subjects but no screens | **As each piece was written:** the title theme on the title screen; the intro once when a new game begins; "seasons" while planning and building; the pieces for the worship evening, the warning and the market in the report of a season in which that happened; "danger" when a region turns threatened or unsafe. No music at a failed season or at the closing, for which no pieces exist. | Title and play only; title only for now |
| 93 | What the music does while an instruction panel is on screen | **Silence during instruction panels.** The intro plays under the commission's opening text and fades out when the first instruction panel appears; the panels are read in silence; music returns when the map is free. | A quiet harp under them; no intro at the start |
| 94 | Whether a new player's game starts with sound | **Sound on:** music starts with the player's first tap, click or key on the title screen. The switch there turns it off, and the choice is remembered on that device. | Sound off until switched on |
| 95 | Whether enough music is composed for tier 1. He asked; the lead answered that the seven pieces cover the moments but that the hours of planning and building rest on one loop of a minute, and listed what it would add | **More and longer music, and ambient sound:** "I agree to your music proposal that we need more music, also ambient sound." The lead passes its list to his music session as a commission: play music of about twenty minutes in six to eight pieces drawn from the main theme and following the build; a piece for the finished ark; quiet pieces for a death in the family and for a failed season; short cues; ambient and work sounds; interface sounds. All of it synthesized, as CONTRIBUTING section 4 requires. | (no options were put) |
| 96 | The interface's look, after he had seen the typeface in the game | **A unique look that matches the period:** "Text is fine … however ui looks very generic. Will visuals improve later? There should be a unique UI look. that matches the period". The typeface of decision 88 stands. The lead prepares directions as samples on the real screens for his choice; what "matches the period" means in practice is the lead's reading until he has chosen. | (no options were put) |
| 97 | Three questions his music session put to him the same morning; the lead has them as that session relayed them, not from Marco directly | **A short opening at the start of a new game:** a new piece of 15 to 20 seconds (`music.opening`) that can end at any moment; the long intro stays as it is for the later intro scene with narration. This changes decision 92 in that one point. **The engine gets what the wiring needs** (a fade-out of chosen length, a change between pieces, a piece played once in between, parts brought in by progress). **The music session may commit engine and test changes itself when the rendered sound is unchanged;** anything he would hear waits for his word. | (as relayed: the long intro at the start; not building them; every commit on his word) |
| 98 | The licence of recorded instrument samples, put to him by a third session that is testing the score played from recorded single notes; the lead has it as that session relayed it | **CC0 or CC BY 4.0, for every instrument, the choir included:** "Accept CC BY 4.0 as well, also for all instruments". A CC BY asset is credited as its licence asks. This settles the licence only. Whether recorded samples may be used at all is still open: decision 30 and CONTRIBUTING section 4 allow no recorded or generated audio file for music or effects, and CONTRIBUTING is not changed until he has decided that. | (as relayed: CC0 only) |
| 99 | The interface's look, after he had seen three period directions (timber and tar, clay and reed, cloth and cord) | **The colours of clay and reed, and another approach:** "color scheme of clay and reed looks good. but we need to have an ohter approach for UI." He pointed to the interface of Civilization VI as the kind of interface he means. The lead's reading, told to him and to be shown as a mock before anything is rebuilt: a game interface built round the map (a slim strip of stocks with icons, a tracker for the build stage and the skill, a panel for whoever is selected, one prominent button to end the season, notices at the edge, framed panels with depth), taken only as far as it is common to the genre and drawn as our own. Nothing of that game's own look is taken (its colours, frame ornaments, icons, fonts, the exact arrangement of its panels): the hard rule of CONTRIBUTING section 4 stands. | Timber and tar; cloth and cord; the flat panels as they were |
| 100 | The licence of third-party models of animals and of people, as an extension of decision 98. First relayed to the lead by the third session ("This new licensing rule also applies for animal and person figures."), then put to Marco by the lead with the question tool | **CC0, CC BY 4.0 or CC BY 3.0 for models of animals and of people:** he chose "Yes, and CC BY 3.0 too", and added a little later: "in case other free licenses with attribution are in place consider this as well". So a model of an animal or of a person may be under CC0, under CC BY in any version, or under another free licence whose only condition is attribution. Every such asset is credited as its licence asks. The lead's reading of "free with attribution": no NonCommercial, NoDerivatives or ShareAlike condition, no custom store licence, and nothing that forbids passing the file on inside the game's repository; each licence other than CC BY is named in `docs/progress.md` for his review the first time it is used. Textures and all other third-party models stay CC0. What decision 61 says about the figures stays: the family's garments, hair and beards are our own, and no ready-made character in a pack's clothing is used. | CC0 or CC BY 4.0 only; CC0 only |
| 101 | A better base for the people. He had asked for a check; it found MakeHuman bodies (CC0 as exported; the tool itself is under the GPL and stays outside the repository), which can be varied in age, build and skin tone | **A trial with two figures:** Noah and one of the wives are rebuilt on that base with our own garments, hair and beard and shown beside today's figures at the game's size and close up. He decides after seeing it; until then the approved figures (decision 83) stay. | Compare three bare bases first; keep today's figures |
| 102 | Animals. The check found a CC0 pack with cattle, a donkey and dogs in one style with walk cycles (Quaternius), and no sheep or goats in it | **The pack, plus our own sheep and goats** built by our scripts on that pack's skeletons and walk cycles, so that all share one style and one way of moving. | The pack plus a single CC BY sheep; a farm pack built by code an AI assistant wrote; not now |
| 103 | The people, after the trial of decision 101: Noah and Ham's wife on MakeHuman bodies beside today's figures. Clearly better faces close up, no difference at the game's usual sizes, and four flaws that can be fixed (splayed fingers, angular forearms, sandal straps, Noah's head band) | **Fix the flaws, then switch all.** One more pass on the two trial figures, which he sees again; then the eight of the family, the people of the settlements and the Nephilim move to the new base. The approved figures (decision 83) stay in the game until then. | Switch the family only; keep today's figures |
| 104 | The interface, after the mock of decision 99: an interface built round the map, in clay and reed | **Yes, build it.** The play screen is rebuilt as the mock shows (stocks as icons in a strip at the top, what is being built and learned at the top left, the family as portrait tiles, the selected member's orders as rows, one round button to end the season, notices at the edge), with real data and working controls; the design, skill, notes and title screens get the same frames. He sees it again before it is merged. Three smaller points on the mock's page he did not answer; the lead builds them as mocked and lists them for him: the end button's label counts members without an order ("3 without orders"); each order row says what it gives and takes; the portrait tiles carry no names on a phone. | Yes, with changes; not this; not looked at yet |
| 105 | The animal pack of decision 102 (cow and bull by Quaternius). Its own page and the licence file inside its download say CC0 (both read on 2026-12-06); the author's site also carries a general licence, dated 28 August 2026, that forbids passing assets on | **The pack's own CC0 counts.** The cattle built from it go into the repository. The asset records keep what the pack's page said that day, the licence file's checksum, and a note on the site's general licence. | Only our own animals; hold everything |
| 106 | The interface's character, after decision 104 | **More playful, not so conservative; the approved rendering stands as preliminarily approved:** "Tell the UI interface agent to make it a little bit more playful not so conservative. The current rendering is preliminary approved what can be done better? Please make a comparison between the current approved rendering and a new suggestion." A suggestion is made as a mock and set beside the approved rendering for his choice. The lead's reading of "playful", told to him: warm, lively and made by hand (softer forms, fuller icons, progress as small pictures, livelier colour from the one palette, gentle movement), not jokey and not childish, and nothing that makes light of the account or of worship. | (no options were put) |
| 107 | Which look the interface gets, on the comparison of the approved rendering with the more playful suggestion (decision 106) | **Playful, as shown.** The suggestion is built: the season as a medallion, the stocks as pebbles with fuller icons, the build's progress as an ark that fills with planks (only a plain footprint while the hull is not set), larger portrait tiles with names, coloured round buttons, small movements that stop for reduced motion. The faults the lead named at tablet and phone size are corrected in the build. The lead's readings: the same manner goes onto the design screen, the skill view and the title, and he sees those before they are merged; the names on the tiles show where there is room for them (the widest layout), so decision 104's "no names on tiles on a phone" stands; and playful stops where the lead told him it would (decision 106): never jokey or childish, no mascot and no face on an object, nothing awarded for a worship evening, the instruction panels and the commission plain, and a picture of progress that tells nothing of the design that is not set and never marks the commanded option. | Playful, but calmer; even more playful; stay with the approved look |
| 108 | Whether the corrected trial pair (Noah and Ham's wife with only the head from the MakeHuman body; body and dress as approved) is good enough to switch all twenty figures (decisions 101 and 103) | **One more round on the pair.** No note came with the answer; the lead asks what still bothers him before anything is changed. | Yes, switch all twenty; keep today's figures |
| 109 | What the next round on the trial pair should change (decision 108) | **"leave them for now."** The people stay as the figures approved by decision 83. The trial on the MakeHuman head is put aside as it stands, uncommitted, outside the repository; nothing of it is in the game. The lead's reading: the interface's portraits are made from today's figures, and the question comes back only when he raises it. | Noah's face; Noah's neck, beard or band; Ham's wife's face; head and body do not match |
| 110 | Whether recorded instruments may be used for the music. Decision 30 allowed synthesis only. He decided it in the session that ran the listening test, after hearing its second round; the lead has his words as that session relayed them, and put the scope to him directly | **Yes, for music and for ambient sound.** Relayed: "Yes, recorded instruments may replace synths. Versions are chosen after I listened to them." To the lead, on how far it goes: "Music and ambient sound". Recorded instrument and choir samples under CC0 or CC BY 4.0 (decision 98), each on record with its source, may be shipped and played by our own scores; recordings are also allowed for ambient sound that synthesis does poorly (birds, animals, a market's murmur), under the same licences and with the same records. **This changes decision 30** and CONTRIBUTING section 4. The lead's readings: (a) the earlier rule is lifted for these two kinds only: effects (tool blows, the interface's sounds) stay synthesized, a recording of a finished piece of music stays out, and the samples are recorded by others under one of the two licences (the asset check refuses a sample marked as our own until he says otherwise); (b) synthesized instruments stay as the fallback, for a player whose samples have not arrived or cannot be decoded; (c) an ambient recording carries no speech that can be understood, no music and no sound of a modern thing, and no rain (CONTRIBUTING section 4); (d) a CC BY recording is credited in `docs/assets.md`, which the title screen links to; (e) how large the recordings may be and when they are fetched (the asset check's size limit, and "no network request after it has loaded") are put to him with measured numbers before any recording is merged. | Music only; not a rule yet |
| 111 | Which version of the recorded music: B (recorded instruments and choir, the score as written) or C (recorded and fuller); relayed by the session that ran the listening test | **C:** "accept C ... good quality". As that session describes C: the CC0 instruments (VSCO 2, VCSL and others) with the CC BY 4.0 choir; doublings (double basses, trombones, a second string desk, a big tom and a second drum under the big drum); added strings and horns in the title theme, its melody unchanged; a larger hall and a compressor on the whole. | B |
| 112 | When the game fetches the recorded instruments, given the rule that it makes no network request after it has loaded | **In the background from the start.** The title appears as fast as today; the recordings arrive behind it from the game's own address; until they are there the music is synthesized, and the next piece that begins is played on the recorded instruments. Nothing is fetched later on demand. The rule is read as: the game is loaded when these files have arrived (CONTRIBUTING section 5). | Before the title appears; only when the player asks |
| 113 | Whether phones play the recorded instruments too (unpacked, the notes take 90 to 120 MB of memory beside the 3D map, not yet measured on a real phone) | **Desktop and tablet only for now.** Phones keep the synthesized music until the recorded set has been tried on a real phone. | Phones too; phones get the leaner set |
| 114 | Whether the asset limit may be raised for audio (the samples session measured sets of 7.9 MiB and 4.4 MiB; version C "as accepted" is 35 MB to download and about 650 MB unpacked) | **Not decided; he asked back:** "I understand that \"as accepted\" will not fit into a web app? What alternatives do I have? if it fits, I want to have \"as accepted\" because it sounds best". The lead answers with the alternatives and comes back with the sound sessions' numbers; the limit stays at 25 MiB until he decides. | Audio gets its own 8 MiB; its own 5 MiB; no raise |
| 115 | How the recorded music is shipped, after the lead laid out five alternatives (A: the full set on desktop only; B: a middle set; C: the full set fetched in the background and unpacked piece by piece; D: each piece rendered to a file at build time; E: the lean set everywhere) and after he asked whether the game still makes sense in a browser at that size | **C, with a fallback:** "go with alternative C then, is it possible to fall back to synthetic music on mobile devices if memory is scarce?" The full set of version C, as he accepted it by ear, is shipped (about 35 MB), fetched in the background (decision 112), and only the notes the next piece uses are unpacked. Where memory is scarce the music falls back to the synthesized instruments. This answers decision 114. The lead's readings, told to him: (a) audio gets a size limit of its own in the asset check, set to the measured size of the set as shipped and rounded up to the next MiB; the 25 MiB for models, textures and fonts stay; (b) "memory is scarce" cannot be measured reliably by a web page, so the fallback has four parts: phones are synthesized from the start (decision 113); a device that reports little memory starts synthesized; a piece that cannot be unpacked in time is played synthesized to its end, and after repeated failures the session stays synthesized; and the title offers a switch for recorded instruments, turned off by the game itself after a visit that ended in a forced reload while recordings were in use; (c) the numbers for memory per piece are measured on a tablet before the recordings are merged. | A, B, D, E |
| 116 | What the people should gain, asked by the lead after he pointed to another free base body (OpenGameArt, "Base Human Models (Low Poly)" by Clint Bellanger, CC BY 3.0) | **The bodies, not the faces:** "I want to improve the bodies actually. the faces are fine already. so, under all circumstances keep the heads but have more beautiful bodies". The approved heads stay exactly as they are (face, hair, beard, head band, head cloth). The bodies are tried anew. This takes up the figures again after decision 109. The lead notes his own misstep: the second showing of the trial (decision 108) had kept only the new head and gone back to the old body, the opposite of what he wanted. The lead's reading of "more beautiful": natural proportions, shoulders, arms and hands, a relaxed stance, and garments that fall well over them; the dress stays the plain long dress approved by decision 83, modest and of the period. | (no options were put) |
| 117 | The body trial of decision 116 (Noah and Ham's wife with the approved heads, as today's figure, on a natural base body, and on today's body improved) | **Today's figures stay:** "all figures are almost equal. let's stay with what we have". The figures approved by decision 83 are kept as they are; the trial ends and nothing of it goes into the game. The lead's reading: the portraits of the interface are rendered from today's figures. | A (natural base body); B (today's body improved) |
| 118 | The brown bits beside Noah's white hair, which he noticed on the body trial's page ("what are the strange artifacts around noah's head, brown next to his white hair"): the two ends of the head band of the approved figure, the rest hidden by the hair, so that they read as stubs or small horns | **Remove the band.** Noah has his hair and beard and nothing else on his head; the same for any other figure with the same band. This changes a figure approved by decision 83. The lead notes that this should have been caught when the figures were first checked, and has every figure's head looked at again for anything that sticks out. | A flat band all the way round; leave it as it is |
| 119 | Whether the lead, working unattended, may merge and publish visible changes he has not seen (the rebuilt playful interface, Noah without his head band, the family's portrait tiles, the animated herds), once the gate, the reviewer and CI are green | **"Yes, publish; I review the live game".** Each step is merged on the reviewers' verdict and the lead's own look at the pictures, and recorded in `docs/progress.md` for his review; what he dislikes is corrected afterwards. This holds for this stretch of unattended work and for the changes named. | Hold the interface, publish the rest; hold everything visible |
| 120 | Whether the sound wiring may be published unattended: the published game then plays the synthesized music he approved on the audition page, sound on by default (decision 94), silent under instruction panels (decision 93), before he has heard it inside the game | **"Yes, publish it".** | Build it, hold the publish; wait with the wiring |
| 121 | The size limit for audio in the asset check (the recorded instruments as accepted are 33.2 MiB; decision 115) | **40 MiB for audio, apart from the 25 MiB for models, textures and fonts:** "Yes, with room: 40 MiB". The room is for ambient recordings (decision 110). This replaces the lead's reading (a) under decision 115. | 34 MiB; not yet |
| 122 | A guide for players | **A how-to-play in the docs:** "also it should include a how to play in the docs. I never played this genre myself successfully". The lead's reading: a guide in English and German under `docs/`, linked from the README, written for someone who has never played a hex-map builder game; it tells what the game does and how to get through the first years, with advice checked against the campaign harness's careful player; it tells no verse and gives no value of the commanded design, and points to the game's own commission text and notes view for those. Whether the game itself should also show it is asked when he has read it. | (no options were put) |
| 123 | Whether the skill in focus should carry over to the next season. Today each new season's plan starts with no skill in focus, as it starts with no worship evening, so a player who does not set it again learns nothing that season; the writer of the how-to-play guide found this | **It carries over:** "learned skills should not be cleared". The lead's reading, told to him: the choice of which skill is being learned stays from season to season until that skill is learned or the player changes it; skills already learned were never lost and are not touched. The worship evening is still chosen each season (decision 89). This changes a game rule (`docs/tier1-rules.md` section 4). | (no options were put) |
| 124 | The feel of the map, in a brief he wrote out | **A living world: turn-based planning and a living 3D map.** His words: "I want to bring more of a \"The Settlers\" (\"Wuselfaktor\") feel into the game while keeping the current turn-based structure, the 45-year pacing, the family of eight, and the deterministic simulation unchanged." Two parts: a brief, readable, always skippable animated playback of the season's resolved work when a season ends (members walking the worn paths to their hexes and back, supply chains in motion, the stage's progress appearing smoothly), and a living diorama while planning (the eight in continuous work loops at their places, settlement life going on calmly, queued orders reflected without clutter). His constraints: purely presentation, driven from the player's view and the season report, no rule of the simulation changed and nothing hidden exposed; every rule of CONTRIBUTING (only the eight, no saw, no cross shapes from any angle, the Nephilim never within two hexes of the family and never striking, settlement people never turning to listen, nothing flashes, calm pacing); reduced motion, `?still=1`, the frame budgets of tablets and phones, and the speed of CI's browser tests respected. The lead's readings of how the rules of CONTRIBUTING section 3 apply to moving figures: a carried beam lies along one shoulder and never across both, any route the map itself shows never crosses another at right angles, and a browser test never waits for the playback. (That the Nephilim's two hexes hold for a figure on its way is his own constraint, not a reading.) The lead told him what is taken from the game he named: the quality of a busy world one likes to watch, and nothing of its look, figures, buildings or sounds (CONTRIBUTING section 4). | (his own brief) |
| 125 | Living world: the season playback's length and default | **"On, about 8 seconds".** Always skippable with a click, tap or key; skipped entirely for reduced motion and `?still=1`; a setting turns it off. | On, about 4 seconds; off by default |
| 126 | Living world: when the season's report appears | **"After the playback".** Skipping the playback brings the report at once. | Alongside it; report first |
| 127 | Living world: the camera during the playback | **"Stay where I left it".** The map never moves by itself; work outside the window is not seen. | Frame home and the ark; follow the main work |
| 128 | Living world: how an order just given shows on the map while planning | **"The member goes and works there".** The living map is the preview; no extra lines. | A route along the path; both |
| 129 | Living world: scope in tier 1 and how he sees it | **"All phases, each published when green".** Phases as the lead proposed them: 1 the family working where ordered, piles that follow the stocks, the family together at home for rest and worship; 2 walking the paths with carried timber and sledges; 3 the season playback; 4 work sounds. Built after the rebuilt interface and the herds; each phase published when its gate, review and CI pass; he reviews the live game (decision 119). | Phase 1 first, then he looks; phases 1 to 3, sound later |
| 130 | Living world: how moving timber by hand is shown before log sledges are learned | **"Logs dragged, beams shouldered".** A log is dragged along the ground on a rope over the shoulder; a hewn beam is carried on one shoulder, pointing the way the figure walks, never across both shoulders; with sledges learned, logs ride on a sledge. A game assumption with its entry in the notes view. | Everything on one shoulder; keep the sack until sledges |
| 131 | Living world: whether the simulation's read-only side may be extended for the playback (for example the spot of the building ground where someone worked, the way between two places over explored land) | **"Yes, read-only additions".** No rule changes and nothing hidden exposed; tests show that nothing leaks and that results stay identical. | No, presentation only |
| 132 | Living world: whether the season playback runs on phones | **"Yes, the same 8 seconds".** At the phone's frame rate and quality; a phone that cannot keep 20 frames a second during it skips the playback by itself. | Shorter on phones; off by default on phones |
| 133 | Asset space for a visual polish pass on the map, which he briefed in another session on 2026-12-06 (light and shadow, the ark, terrain, buildings and settlements; no change to `src/sim`); the lead has decisions 133 to 136 as that session relayed them, each his choice in the question tool. Put to him: models, textures and fonts use about 23 of the 25 MiB limit; the polish adds grass and scrub cards, tar variation and denser ark textures; where should that come from? | **"Raise limit to 32 MiB":** the cards and ark textures are stored as files; the limit for models, textures and fonts is 32 MiB. The audio limit (decision 121) stays apart. | Paint at run time (within 25 MiB); files, within what is left |
| 134 | Which structural changes to the ark's look, approved by decision 87, the polish pass builds (the surface work on tar sheen, seams and plank tones happens in every option) | **"All, blocks labelled":** heavier corner timbers, a lip of the roof over the light gap, a stronger entrance frame and a ramp, and blocks under the hull's edge. The blocks get a new entry in the notes view in English and German, `needs-check`, because how the ark was supported is not described. The approved shape, the one-cubit gap and CONTRIBUTING section 3 stay. The lead's reading: the ramp is not described either and stands in the same entry. | All but the blocks; surface only |
| 135 | Whether varied poses and facing directions for the workers along the ark's wall come with the polish pass or with living-world phase 1 (decision 129) | **"Leave to living world".** The polish pass does only the plank-by-plank edge of the tar. | Do it now |
| 136 | How the polish pass's batches reach `main` (he had asked to see before-and-after pictures first; decision 119 lets visible changes be published on a green gate and review) | **"Publish when green":** each batch is merged on gate, reviewer and CI; he reviews the live game and what he dislikes is corrected afterwards. The lead merges them in turn with the other branches. | Hold for his look |
| 137 | The look of the map's polish, batch 13a (light and shade, a soft shadow on the ground under people and animals, the mist, region borders, the building ground, fields, the front of the tar coat), shown to him as before-and-after pictures on a private page | **The after-pictures are approved.** To the lead, after the page was put before him: "approved". To the session that made the batch, asked what he meant: "I meant this. the after is approved" (relayed by that session). The batch still reaches `main` by gate, review and CI in its turn (decision 136). | (no options were put) |
| 138 | How the ambient sound of water and of leaves is made, after he listened to the synthesized ambience on the audition page; answered to the music session through the question tool, relayed by that session | **Recordings for both.** He wrote: "water and forest still sound a bit off", and, asked what was off, picked "Hiss, not the thing" and "Too loud or sharp". Asked how they should be made from here: "Recordings for both": a recorded brook and recorded wind in leaves, under CC0 like the birds. Wind, the boiling tar and the tools stay synthesized. This changes his earlier answer ("Elements and tools") for water and leaves only and lies within decision 110. The music session's reading: recorded ambience is mixed low and is never sharp. | (as relayed; the options not chosen were not passed on) |
| 139 | The market's ambient recording (a present-day outdoor market in a French town), after the lead told him that it may hold French words that can be understood and sounds of today, and that the lead's reading of decision 110 (no speech that can be understood, no modern sound) is not his decision | **Held back:** "Hold back the market Ambient then. I didn't listen to the whole thing. Maybe we can readdress this tomorrow". The market has no recorded layer until he has listened to the whole stretch and decided. | (no options were put) |
| 140 | The other four ambient recordings as the cuts that ship (a forest stream, soft wind in leaves 3 dB lower than he first heard it, forest birds, a sheep herd; all CC0), and whether the synthesized wind, boiling tar and tool blows go in with them; answered to the music session through the question tool, relayed by that session | **"All four good"**, and for wind, tar and tool blows: "Yes, all of it". His first choice, typed to that session: "Accept: Water: water-forest-stream.wav / Leaves: leaves-soft-wind.wav -> should be a bit quieter though / Birds: birds-forest.wav / Herd: sheep-herd.wav / Market: market-a.wav" (the market since held back, decision 139). He had been told that the session cannot hear and judges by pictures of the sound, and that the herd's picture shows a very faint low hum; he did not ask for it to be taken off. He allowed the lossless originals of the birds and the market to be fetched, and the originals and cuts to be kept in a folder outside the repository. | (as relayed) |
| 141 | The visual updates of the day: the map's polish, batch 13a live in the published game and batch 13b on a before-and-after page, which the lead had put before him with three points for his eye (the low level's light on phones, the tents' tone, the generic plants) | **"i verified the visual updates and i like them. keep going."** The lead's reading: he likes the map's polish as he saw it; he did not say which batch he looked at, and the tents' tone against `docs/history-notes.md` (dark goat-hair cloth) is not thereby decided as a period question. With it: "Finish rest of your work unattended" and "I am saying good night": the lead works on unattended under decisions 119 and 120. | (no options were put) |
| 142 | The wired sound, as he listened to it on the private page of captures (ten recordings of what the wired game sends to the audio output, with twelve things to listen for: the intro against the building music, the title theme into the intro, the fade for an instruction panel and the return after it with the ambience a little ahead of the music, a held piece going on from its bar, the building music coming round, a failed season's fade and the restart at full level, the closing without music and the menu reached from it silent, the ambience by place, the switch after its fix); said to the music session on 2026-12-07 at about 08:25 CET (07:25 UTC), half an hour before the wiring was merged, relayed by that session | **"approved as listened to on artifact page"**. He asked for no change. The music session's reading, and the lead's: what the page held is approved as it sounds (the title theme, the intro and the building music as synthesized, in a desktop Chromium; the levels and joins as they are). The lead does not take it as his decision on the wiring's readings (R29 to R37 in `docs/progress.md`: the design screen and the notes view silent, the menu reached from the closing silent, and the others): he heard them on the page, and they stay on his list until he says so himself. Not on the page and so not judged: the pieces for the market, the warning, danger and the worship evening while playing; Safari, iPhone and iPad, phones, German; the keyboard's way to the switch; the music session's pieces that are not on `main`; the market's recording (decision 139). | (no options were put) |
| 143 | Three things on the second private listening page ("Music and sounds to judge": offline renders of the pieces he had not judged, and three recordings for the market's murmur), on which the music session had put three questions to him: the opening ("if it is good, it takes the intro's place at the start. Say so only if you would now rather keep the intro there"); not yet and the finished ark ("should a failed season and the closing get them, or stay silent? No pieces existed for those places when you decided where the music plays"); the market ("which of the three recordings, if any … the market stays silent until you pick"). Said to the music session on 2026-12-07 at about 09:10 CET (08:10 UTC), relayed by that session | **"Outdoor Market #1 is approved"**; **"opening approved and wanted"**; **"not yet and finished ark approved"**. What follows from his words: the market's murmur is the cut of "Outdoor Market #1" that decision 139 held back (he approved it by ear on a page that held the whole cut by itself; the lead had told him on 2026-12-06 that it is a present-day market and may hold words that can be understood); `music.opening` is good and goes under a new game's first text, as decision 97 says. The music session's reading and the lead's, not his words: `music.not_yet` and `music.finished_ark` are good as pieces, and since the question he answered was whether a failed season and the closing get them or stay silent, they are placed there, which changes decision 92 in that point. He wrote "and wanted" only for the opening; the music session told him its reading, and the lead lists it for him. Still unjudged on that page: danger, the warning, the worship evening, the market's piece, the seven build pieces, mourning, the cue and the five short sounds. | The other two market recordings; keeping the long intro at the start; silence at a failed season and at the closing |
| 144 | The two readings that decision 143 left open; put to him by the music session with the question tool on 2026-12-07 in the late morning, relayed by that session. Asked: "You wrote 'not yet and finished ark approved'. Should a failed season and the closing now have these two pieces playing, as the lead has built and I have measured it?" and "Where in the closing should The finished ark begin? The closing is: a first page ('The ark stands'), then the instruction panel on Genesis 6:22, which is read in silence, then 'Look at the ark'." | **"Yes, both places (Recommended)"**: a failed season plays `music.not_yet` once, then silence; the closing plays `music.finished_ark` once. This changes decision 92 in that point, now by his own answer. **"After the panel (Recommended)"**: the piece begins at "Look at the ark", or in the menu if the player goes there from the panel, and plays through once. | Silence at a failed season and at the closing; "On the first page" |
| 145 | Everything that still waited for his ear on the second listening page, in its version of 11:10 CET on 2026-12-07: the pieces for danger, the warning, the worship evening and the market; the seven pieces for the building's stages (clearing, frame, decks, compartments, coating, window, stores; the stores piece in a new form after his "Change stores piece" that morning); mourning; the cue for a finished stage; a level for each of the five short sounds. Said to the music session between 11:10 and 11:35 CET (10:10 and 10:35 UTC), relayed by that session | **"all approved as heard"**. Asked with the question tool which of three levels of each short sound is kept, he chose **"Order +12, others +6 (Recommended)"** (described to him as bringing every sound's peak to about where the music's own peaks lie). His words judge how these sound, not where they play: the page said so itself, and placement is decision 146. | (the other two levels of the short sounds) |
| 146 | Where the newly approved music and sounds play: three questions of the lead's, with its recommendation first, put to him by the music session with the question tool on 2026-12-07 shortly after 11:45 CET (10:45 UTC), relayed by that session. (1) "The seven pieces for the building's stages are approved. How should they share the map with the building music you already hear there?" (he was told that each stage's piece is about two and a half minutes and the building music about one, and that the lead maps the game's stages to the seven pieces and tells him if a stage has none). (2) "The piece Mourning is approved. Where does it play?" (3) "The five short sounds and the cue for a finished stage are approved. Which of them should the game make?" | (1) **"They take turns (Recommended)"**: while a stage of the ark is being built, its piece and the building music take turns on the map, each played through, with a stretch of ambient sound alone between them. (2) **"Under that event's text (Recommended)"**: once while the text of the event in which Lamech dies is up, in place of the building music, which returns after. (3) **"All, as written (Recommended)"**: a soft drum stroke when an order is given; a harp sound when a panel that is no instruction panel opens and closes, when a skill is learned and when a season ends; the cue when a stage of the ark is finished and checked, with the music waiting for it. What these leave to the lead's reading is in `docs/progress.md` with the step that builds them (the length of the pause, which piece the entrance's stage gets, which panels, the moment after the cue). | (1) Once when a stage begins; the stage's piece only. (2) Nowhere for now. (3) Only the events, not the clicks; none for now |
| 147 | Whether CI may run the gate in parts (draft pull request 50). The lead had held it for him, because `CLAUDE.md` says the checks pass "in one run of `npm run gate`", and had told him what a split gives (every command of the gate once on the same commit; the check named `gate` green only if every job succeeded and all built identical files; one trial run of 26 minutes against 64 to 118 for the single job that day) and what it does not (one process on one machine: a fault that shows only when the whole browser suite runs together would not show; CI's list is kept equal to the gate's by a unit test, not by the command itself), with the recommendation to take it and keep the one local `npm run gate` run for every step. Said in the lead's session on 2026-12-07 | **"take the CI split, merge pull request 50"**. CI runs the gate in parts from that merge on. The lead's reading: the local `npm run gate` stays one command and one run and is still run for every step, as recommended; he did not say otherwise. | (leaving CI as one job) |
| 148 | The level of the drum stroke for an order given (decision 145 had it 12 dB above its written level). The music session told him it had made a measuring mistake: its renders of a sound alone began 0.05 s into a new audio context, where a new limiter is still turned down, so the stroke alone had come out about 5 dB too quiet on the listening page; at +12 dB it peaks at -8.6 dBFS in the game, not at -13.8 as he had been told. The renders over the building music were true. Asked with the question tool by that session on 2026-12-07 in the early afternoon, relayed by it: "Which level should the order stroke have?" | **"+6 dB (Recommended)"**. All five short sounds are now 6 dB above their written level. This changes decision 145 in that one point. | Keep +12 dB; listen again first |
| 149 | The music. That morning he had listened to the page of captures of the wired game (decision 142) and to the page of pieces and sounds to judge (decisions 143 and 145). Said to the lead in its own session on 2026-12-07 at about 14:00 CET, first hand | **"I listened to the music and approve it."** The lead until then had his approvals only as relayed. What he had listened to, the lead asked him: decision 150, point 1. | (no options were put) |
| 150 | Four questions the lead put to him with the question tool on 2026-12-07 at about 14:05 CET, first hand. (1) Where he had listened when he wrote decision 149's sentence: in the published game, or on the two listening pages. (2) Whether the design screen and the notes view stay silent for as long as they are open, which the lead had read into decision 93. (3) Told that in the game Lamech's death always falls in the same season as the end of the compartments' stage, so that mourning and the cue for a finished stage meet every time: whether mourning alone is right there. (4) Whether the six stocks in the strip at the top should show their names, which two reviewers had named as a place where a first-time player stalls. | (1) **"The listening pages"**: the pieces are approved as heard there; how they sit in the game stays for when he has played it. (2) **"Keep both silent (Recommended)"**. (3) **"Mourning only (Recommended)"**: at that one stage's end only mourning plays, and the cue is heard at every other stage's end. (4) **"Names on wide screens (Recommended)"**: on desktop and tablet each stock shows its name with its picture and number; on a phone a tap shows it, as before. | (1) Both; the published game. (2) Only the design screen; music on both. (3) Cue first, then mourning; mourning, then the cue. (4) Leave as it is |
| 151 | The check of the game's content against the Study Edition on wol.jw.org. He had asked for a page with the game's wording beside the original wording, to approve or reject in a separate tabular document. The lead told him that the original wording cannot be copied onto a page (CONTRIBUTING section 1, jw.org's terms of use) and gave him, at 14:35 CET on 2026-12-07, a review page with all 108 content items in English and German, each reference as a link that opens its chapter in the Study Edition in both languages, and a sheet with one row per item for his verdicts. At 14:39 he wrote **"all text agreed"**; the sheet was empty. The lead asked with the question tool what to record, saying that clearing an item means by his own rule that he has checked it by hand against the Study Edition, and that the published game then drops its "not yet checked" marks and the title no longer calls the content unchecked | **"Clear all 108 as checked"**. All 108 items are cleared as checked by him on 2026-12-07; the lead set the marks in `docs/content-check.md` on his word. Asked in the same dialog whether that also answers the about twenty open questions the writing agents had left for him (for example the German of Genesis 3:15, the tense in Jude 14, 15, the German verb for the covenant in Genesis 6:18) as "keep as written", he chose **"Show me the list first (Recommended)"**: those stay open, and an item whose text changes for one of them is `needs-check` again. | Wording agreed, marks stay; only what he marks in the sheet. For the open questions: yes, keep all as written |
| 152 | The points the writing and reviewing agents could not settle and had left for him in `docs/content-check.md`: twenty open questions (numbered there 4 to 31) and four wordings to hold against the source (C1 to C4), which he had asked to see as a list before answering (decision 151). The lead gave him a page with each point, links to the lines it is about and to the chapters in the Study Edition. Said to the lead on 2026-12-07 at about 14:50 CET, first hand | His whole answer: **"Q6 acceptable no tense"** (Jude 14, 15: both lines speak of Jehovah's coming without setting a tense); **"Q5 acceptable"** (the German of Genesis 3:15); **"Q14 non formal. use indicative in reported speech"** (the German covenant verb in `instruction.household` stays „schließt“); **"C2 correct"** (the animals that are not clean, Genesis 7:2); **"all other approved"**. Every text stays as written; no item became `needs-check` again, and nothing is open in that list any more. | (for each point: change it; talk it through) |

What these change in detail (which skill the entrance's stage needs, what happens when a design is changed late, how a saved campaign from before carries over) is the lead's reading and is written in `docs/tier1-rules.md`; where it goes beyond what Marco chose, `docs/progress.md` lists it for his review.

## 2026-12-05: painting into a canvas

The lead had read the hard rule "no generated bitmap art" as allowing pixels painted into a canvas by code at run time, and asked Marco to confirm. His answer, in his words: "confirmed, painting into a canvas by code is allowed".

| # | Topic | Decided |
| --- | --- | --- |
| 34 | What "no generated bitmap art" excludes | **Image files and pictures made by an image generator.** Painting into a canvas by code while the game runs is allowed. |

## 2026-12-05: findings that change the kickoff's assumptions

- **`effort` in subagent frontmatter is supported** by the installed Claude Code (2.1.337), with the values `low`, `medium`, `high`, `xhigh` and `max`. The lead uses it as the kickoff table says. Source: the Claude Code documentation page on subagents, read on 2026-12-05.
- **Subagents can start other subagents by default** in this version, up to three layers deep. The kickoff assumed they cannot. To keep all hand-offs with the lead, no agent definition lists the Agent tool.

## 2026-12-05: defaults the lead took without asking

These follow from the concept, the kickoff or the Paul project and did not seem to need a question. Marco can overrule any of them.

| Topic | Default | Why |
| --- | --- | --- |
| Source language of the strings | English is written first; German is the translation and records the fingerprint of the English line it was made from | Same as paul-of-tarsus (CONTRIBUTING section 8) |
| Scripture paraphrases in German | Written by the `content` agent from the German Study Edition, not translated from English by the `translator` agent | CONTRIBUTING section 8 |
| `.claude/` in git | `.claude/agents/` and `.claude/settings.json` are committed; `.claude/settings.local.json` is ignored | The agent definitions are part of how this project is built. Paul ignores all of `.claude/` |
| Review by Gemini 4 Carbon | The lead cannot call Gemini. It puts the design document, each balance report and the test plan in `docs/review/` for Marco to take there | The concept names Gemini as independent reviewer |
| Jokes | None in tier 1 | Paul's rule: every joke needs Marco's approval |
| Worship evening on screen | The family together and a text panel. No altar, no rite | CONTRIBUTING section 3 |
| Site address | The build uses relative paths, so it works under `…github.io/project-tevah/` and under a custom domain | No domain was named |
| Fonts | System font stacks only. Superseded: fonts may be bundled (decision 38), and decision 88 names the two typefaces | The hard rule at the time: no font assets from outside |
| Names of the four season turns | Internal ids are `sowing`, `growing`, `harvest`, `fallow`. The names shown to the player are content and stay `needs-check` | What the account says about seasons before the Flood has to be checked before the game calls a turn "winter" |
| Map | The map is the same in every game (fixed map seed). The seed for events differs per campaign | "One map" in the tier 1 list; seeded events in the concept |
| Vite version | Pinned to Vite 7. Vite 8 depends on `lightningcss`, which is under MPL-2.0 (weak copyleft, build time only) | The kickoff says to ask before adding a dependency with a non-permissive license. Staying on Vite 7 avoids the question; moving to Vite 8 later needs Marco's yes |
| What counts as permissive | MIT, Apache-2.0, BSD, ISC, 0BSD and BlueOak-1.0.0 | Two small packages under the Blue Oak Model License come in with the lint tooling; that license is permissive |
