# Content check

Every text in the game that tells or refers to scripture or history, for Marco to check by hand on wol.jw.org. Until an item is cleared here, the game shows it with a "not yet checked" mark.

**How to clear an item:** check the English and the German text against the reference on wol.jw.org, then change `[ ]` to `[x]` on its line. Leave the rest of the line as it is. If the text changes later, `npm run content:sync` sets the item back to `[ ]`.

**What an agent may do here:** add items, and add what it read under "Looked up". An agent never sets `[x]`. (On 2026-12-07 and on 2026-12-20 the lead set the marks at Marco's own word that he had checked every item: decisions 151 and 260.)

Line format: `- [ ] \`id\` · kind · references · en:fingerprint · de:fingerprint`

## Open questions for Marco

These are points an agent could not settle. They are not content items. The pages that were read are named in `docs/history-notes.md` and under "Looked up" below.

**Settled on 2026-12-05** (`docs/decisions.md`): decisions 17 to 22 (hull frame and no keel, the German failure message, the window's wording, the building time (decision 20, since replaced by decision 49: "perhaps 40 to 50 years"), farming names and no cold or rain, tools, boiled tar and clothing as game assumptions) and decisions 23 to 29 (both verbs of Genesis 6:19, 20; 1 Peter 3:20 as a fact with the game rule beside it; Lamech's age stays; one wording per verse in the notes view; German deck names by position; „Teer (roh)“ and „Teer (gekocht)“; "Ark stores" / „Archenvorrat“), and decisions 48 to 59 with the findings recorded beside them. These settle the old questions 1 ("entrance" / „Eingang“, decision 57), 2 (no saw, decision 56), 3 (the German working title, decision 59), 7 (ridicule cites no verse) and 8 („Familie“, and „Hausgemeinschaft“ only for Hebräer 11:7, decision 58). Decisions 64 to 71 settle the old questions 9 ("holy myriads" keeps the term with a few words on it, decision 70), 13 (Enoch lived 365 years, decision 69), 15 („Familienstudierabend“, decision 71), 16 ("Just so" only when the ark is complete, decision 68) and 23 (the responses name the member, decision 67).

**Settled on 2026-12-07** (decision 152). Marco read the questions below on a page of their own, each with links to the lines it is about and to the Study Edition, and answered: "Q6 acceptable no tense", "Q5 acceptable", "Q14 non formal. use indicative in reported speech", "C2 correct", "all other approved". The lead reads "approved" as "keep as written" for every point, also where a point asked which of two wordings or asked him to hold a line against a source himself; so every text stays as written and no item became `needs-check` again. The questions are kept as they were asked (each keeps the number it was first given, so that the notes under "Looked up" still point to it)

- 4. **Names longer than five words.** The tree in Genesis 2 (`worship.topic.garden`) and "the sons of the true God" in Genesis 6:4 (`note.account.violence`) are kept as names, although each is a run of five to eight words of the verse. Acceptable as distinctive terms?
- 5. **Genesis 3:15 in German.** The page summary said twice that the serpent's offspring is plural and the woman's singular; the German line follows that. English "offspring" is neutral. Please check 1. Mose 3:15.
- 6. **Jude 14, 15.** The main text puts Jehovah's coming in the past tense. Both lines speak of "Jehovah's coming" / „vom Kommen Jehovas“ so as to set no tense. Acceptable?
- 10. **Inches and feet** are left out of the German `glossary.cubit` and `note.account.size`. Acceptable?
- 11. **Region names.** The nine regions are named by the land only: Home valley, Western woods, Northern hills, Southern hills, Upper river, Lower river, River bend, Eastern plain, Far uplands; German Heimattal, Westwald, Nordhügel, Südhügel, Oberlauf, Unterlauf, Flussbogen, Ostebene, Fernes Hochland. Is „Oberlauf“ / „Unterlauf“ clear enough on a map without „des Flusses“?
- 12. **The violence events and Genesis 6:4.** The four events now cite Genesis 6:11 only and say nothing about the Nephilim, although their ids say `nephilim_event`. Each begins with the same sentence on 6:11, so the verse has one wording. Is the repetition acceptable, or should the verse stand once beside the panel instead?
- 14. **German covenant verb.** 1. Mose 6:18 has the present tense. `instruction.household` says „dass er mit ihm einen Bund schließt“ (indicative in reported speech). The Konjunktiv I „schließe“ is more formal. Which?
- 17. **The order in `instruction.household`** (wife before sons, while Genesis 6:18 names the sons first; item 4 of the same list) was not changed: the meaning is the same, and the verse's order would bring the line back towards the verse's clause order, which the second pass moved it away from. Change it anyway?
- 18. **The building time.** `note.assumption.building_time` now names only the book Imitate Their Faith, whose chapter on Noah speaks of perhaps 40 to 50 years. *Insight* "Noah", cited there before, speaks of the years that were left when the instructions came, which is another statement, so it is no longer cited. The 40 to 50 years were noted from the English chapter; please check that the German chapter (*Ahmt ihren Glauben nach*, Kapitel 2) says the same.
- 19. **What the video says.** `note.assumption.trade`, `note.assumption.warning_shown` and `note.assumption.settlement_people` name the video "Noah – He Walked With God" / „Noah – er wandelte mit Gott“ for buying and selling, for the family warning with Noah, and for mockery. They rest on the lead's notes of an automatic transcript (`docs/history-notes.md`, D) and, since the review, on the video's German on-screen captions, which the lead read on stills for all three points (buying and selling at the market scene, Noah and his family having to warn all people, and the laughing and mocking; D2). It stays the video's portrayal, not a verse. Your own look at those passages is still wanted.
- 20. **The smith's offer** (`event.smith_offer`). The smith says that many people fear the Nephilim and that a weapon would help against the dangers out there. Since the review, everything he says stands inside his reported speech ("He said that …", „Er sagte, dass …“, with the everyday Konjunktiv II „hätten“ and „helfen würde“, no Konjunktiv I), so the narrator does not agree with him. It names no deed, size or name, and the household says no in one sentence. Is that the tone you want?
- 21. **„Zimmermannswerkzeug“** is now the German name of the shaping tools (adzes and mallets), as the review proposed, instead of „Zimmerwerkzeug“. It is one word that reads in every case and in both composed lines („Zimmermannswerkzeug reparieren“). Alternatives: „Formwerkzeug“, or „Dechsel und Hämmer“, which changes in the dative.
- 22. **`resource.stores.note`** was added although the name "Ark stores" / „Archenvorrat“ does not mention food, because decision 50 asks the description to say that the stores stand for food and water. Nothing in the interface uses it yet.
- 24. **„Lukas“** was confirmed today on the German book list (one read), and so was „Hesekiel“; `docs/glossary.md` now says so. Nothing is open here.
- 25. **How "holy myriads" is explained** (`worship.topic.enoch`, decision 70). Both footnotes on Jude 14 give "tens of thousands" / „Zehntausenden“ as another rendering, introduced with "Or" / „Oder“; neither says who the myriads are. The lines follow that: "his holy myriads, or tens of thousands," and „seinen heiligen Myriaden oder Zehntausenden“. The page tool judged „also Zehntausenden“ (that is) to say more than the footnote, so it was not used. Is "or" / „oder“ clear enough, or would you rather have "that is" / „also“?
- 26. **Where the "Just so" panel stands** (decision 68). The content index now gives `instruction.did_so` a field `placement: 'complete'`: it is shown only when the ark is complete, after `event.complete`, as the last panel of tier 1. `event.complete.body` no longer tells Genesis 6:22, so the verse has one wording under one key. The order (first "The ark stands", then "Just so") is the `content` agent's proposal; the panel's own text is unchanged.
- 27. **The market** (decision 66) was added to `note.assumption.trade` as one sentence instead of a new entry, because that entry already says that buying and selling in Noah's time is a game assumption and already tells Matthew 24:38, 39 and Luke 17:27, 28. Is one entry for trade and market what you want?
- 28. **The second reading of Genesis 6:16.** Read again today, the footnote in both languages gives the window for light as the reading of the main text and the sloping roof as another view („möglicherweise auch“), with a one-cubit slope and no "about". `note.account.decks_window_door` no longer says that the verse "can be read in two ways", which made the two equal, and the German no longer shares a run of nine words with the German footnote. `docs/history-notes.md`, B1, still says "about one cubit" for the roof; only the glossary row was corrected.
- 29. **`note.assumption.prepared`** (decisions 60 and 64) also says that preparing for danger helps in the same way, because the rule halves drops from violence too (`docs/tier1-rules.md`, section 12). It gives no number. Keep that sentence, or name ridicule only?
- 30. **"As they're often pictured"** (`note.assumption.family_look`, decision 74). That the sons are often pictured with different skin and hair tones is taken from the decision; no publication was looked up for it, and the note gives no reason for the tones and cites no verse. Keep the phrase, or say only that the game shows them so?
- 31. **The Nephilim's look** (`note.assumption.nephilim_shown`, decisions 75, 76). The note says the figures are drawn taller and broader than other men "after the way" the video pictures them. The video pictures them as huge men (`docs/history-notes.md`, D, point 2, and D2), more than the game draws; "after the way" / „angelehnt an“ is meant to say that the game follows it only in part. The note gives no height and does not use the word giants. It names only the video, not *Insight*, because *Insight* "Nephilim" says that Genesis gives no size. Is that the tone you want?

**To compare with the source** (wordings the review asked you to hold against the page; not reworded, because no run of six words was seen without the page). Settled on 2026-12-07 with the questions above (decision 152); on his page they were numbered C1 to C4 in this order: C2 "correct", the other three "approved"

- The German Matthäus 24:38, 39 sentence in `note.assumption.settlement_people` and `note.assumption.trade` (one shared wording): does it keep the verses' clauses in their order?
- "two of every animal that is not clean" / „von den unreinen Tieren aber nur zwei“ in `note.account.animals` (Genesis 7:2).
- Genesis 4:20 in `note.assumption.tents`, and Genesis 4:22 in `note.assumption.tools`, `.smith` and `.weapons`, in both languages.
- "perhaps 40 to 50 years" in `note.assumption.building_time` against the chapter on Noah in "Imitate Their Faith" / „Ahmt ihren Glauben nach“.

**Still open:** nothing of the questions above.

**Cleared on 2026-12-20** (decision 260). Marco said, first hand: "also remove all aproval tags on the texts. all manually verified and approved". The lead set every item of the list to `[x]` on that word. The questions below were not put to him then and stay open, as on 2026-12-07, when he cleared every item and asked to see the questions as a list first (decision 151): the lines they are about are cleared as they stand, and a line that changes on his answer is `needs-check` again.

**Open since 2026-12-08** (the notes for the game in real time, step 31a, `content` agent):

- 32. **Chapters named for what the account does not say.** The ten new entries that set the game against the account say "Genesis 6 and 7 don't …" / „1. Mose 6 und 7 … nicht …“ and link both chapters, because those are the chapters that were read for them; the cleared entries say "The account doesn't …" with no reference. The narrower form says only what was checked, but it may read as if another passage did say it. Where a new entry and a cleared one make the same claim, the two forms now stand side by side: `.standing_roles` says "Genesis 6 and 7 don't say who did which work", the cleared `.all_work` "The account doesn't say who did which work"; `.work_zones` says Genesis 6 and 7 don't say where the wood and the tar came from, the cleared `.forest` that the account doesn't say where the wood came from; `.standing_routine` says Genesis 6 and 7 don't say how the household rested, `.rest_comfort` (changed in this step, its second sentence as cleared) that the account doesn't. Keep the chapters, or use the cleared form?
- 33. **The sheep in the title picture** (`note.assumption.title_picture_sheep`, decision 186). The entry says that Genesis 6 and 7 do not say whether Noah's household had animals of its own, and that the sheep are the game's own choice (its first wording, that the chapters do not describe the household's animals, could be read as false, since they tell of the animals that go into the ark; the reviewer's correction). That flocks were kept before the Flood at all rests on Genesis 4 (Abel's flock, 4:2, 4; livestock, 4:20), which the entry does not cite. Cite it, or leave it out as now? The picture is not in the repository yet (decision 188), so the entry stands before what it describes.
- 34. **Numbers in `note.assumption.time_lapse`.** The entry says that at normal speed a season passes in one minute and a year in four minutes: the value of `src/sim/data/rt.ts` today (`SEASON_SECONDS`). If the balance pass changes it, the entry is untrue until it is rewritten. Keep the numbers, or say them without figures? *The lead's answer (2026-12-08):* `.time_lapse` keeps its numbers (decision 192); `.walking` now names no figure at all and says that the pace and the load are the game's choice. Still open for Marco.
- 35. **`note.assumption.pause_and_speed`** says "This is a game assumption", where the cleared `note.assumption.restart`, which it follows, says only that going back is an aid for the player. The rule that every entry says plainly that it is a game assumption asked for the sentence; `restart` was changed only as far as its rule changed and keeps its old second sentence. Make the two alike?
- 36. **Field bounds** (`note.assumption.landscape`). Nothing on jw.org or wol.jw.org was read about how fields were bounded in Noah's time. May the entry say that how the fields are marked off from one another is the game's choice, as it does now, without describing the bound?
- 37. **`note.assumption.seasons`, a sentence you cleared, kept word for word:** "The account doesn't describe the seasons or the weather of Noah's time" / „Der Bericht beschreibt die Jahreszeiten und das Wetter zur Zeit Noahs nicht.“ The reviewer holds that Noah's time takes in the rain of the Flood and what Genesis 8:22 says of seasons, so the sentence may claim too much; he names those verses from his recollection, and they were not looked up for this question. His proposal: "… of Noah's time before the Flood" / „… zur Zeit Noahs vor der Sintflut“. Keep the sentence, or narrow it? **Answered by the maintainer on 2026-12-15** (question tool, "Narrow it (Recommended)"; the lead records it in `docs/decisions.md`): the entry was reworded by the `content` agent the same day. It now names the game's assumptions (four seasons with farming names, one harvest a year, a time without field work after it) and says that the account doesn't describe the seasons or the weather before the Flood; it tells no verse and cites no publication. The new text is `needs-check`; the pages behind it are in `docs/history-notes.md`, B5 (read 2026-12-15).
- 38. **`note.assumption.disagreements`, a sentence you cleared, kept word for word:** "The account says nothing about quarrels in Noah's household" / „Der Bericht sagt nichts über Streit in Noahs Familie.“ The reviewer points to Genesis 9:20-27, after the Flood, from his recollection; those verses were not looked up for this question. His proposals: "Genesis 6 and 7 say nothing about quarrels in Noah's household", or "… while the ark was being built". Keep the sentence, or narrow it?
- 39. **The yard in the title picture** (`note.assumption.title_picture`; step 29e; numbered 32 on its own branch before step 31a's questions took 32 to 38). Please compare: (a) the sentence that an oven in the courtyard and stairs outside are known from houses in ancient Israel, against *Insight* "House" (https://www.jw.org/en/library/books/Insight-on-the-Scriptures/House/), also for a run of six or more of its words, since only a summary of the page was read; the German article was not read, so the German sentence rests on the English one. (b) The things named are those the picture shows at the home: oven, jars, baskets, a reed mat with food laid out on it, a reed shade on four poles, the outside stair. The grinding stone of the home's model is not visible in the picture and is not named; the things on the roof (a roller stone, mats, a jar) are too small to name and are left to the last sentence. The sheep are not told here (see "Looked up", 2026-12-08).

## Items

**Cleared on 2026-12-07 by Marco, all 108 items** (decision 151). He was given a review page with every item's English and German wording and a link to each reference in the Study Edition; he wrote "all text agreed", and, asked what to record, with what clearing means stated to him, chose "Clear all 108 as checked". The marks below were set by the lead agent on that word, as the one exception to the rule above that an agent never sets `[x]`; from here on the rule stands again. The open questions above were not answered by it: he asked to see them as a list first, and answered them the same afternoon (decision 152; see the head of that list).

- [x] `term.members` · term · Genesis 7:13 · en:39ed4de2 · de:7dfe8156
- [x] `term.seasons` · term · - · en:086b87db · de:1e96325c
- [x] `term.stages` · term · Genesis 6:14-16 · en:944cdccf · de:55edd589
- [x] `term.design` · term · Genesis 6:14-16 · en:ef774c6a · de:8f8fc634
- [x] `term.resources` · term · Genesis 6:14, 21 · en:4f84282c · de:b1f43521
- [x] `term.tools` · term · - · en:5f703603 · de:212529d4
- [x] `term.smith` · term · - · en:7b3498e9 · de:14602bc8
- [x] `term.glossary` · term · Genesis 6:14, 15 · en:c03e40ca · de:ce40ae5d
- [x] `term.regions` · term · - · en:be47531d · de:ff3ad410
- [x] `event.commission` · event · Genesis 6:11; Genesis 6:13-18 · en:424ee209 · de:46269fd3
- [x] `instruction.reason` · instruction · Genesis 6:13, 17 · en:37f389cd · de:36aebd72
- [x] `instruction.hull` · instruction · Genesis 6:14, 15 · en:0c140b5f · de:90a0506d
- [x] `instruction.compartments` · instruction · Genesis 6:14 · en:d781b60a · de:52001c30
- [x] `instruction.coating` · instruction · Genesis 6:14 · en:e528dfce · de:3026fb38
- [x] `instruction.decks` · instruction · Genesis 6:16 · en:c3ff22b8 · de:c2676bea
- [x] `instruction.window` · instruction · Genesis 6:16 · en:1fd62d84 · de:98d78160
- [x] `instruction.door` · instruction · Genesis 6:16 · en:ac3e86e6 · de:418176ca
- [x] `instruction.household` · instruction · Genesis 6:18 · en:0455a84f · de:83fb20a3
- [x] `instruction.animals` · instruction · Genesis 6:19, 20 · en:e2a3c053 · de:6be84ecc
- [x] `instruction.food` · instruction · Genesis 6:21 · en:a55d0abd · de:51e3f1a3
- [x] `instruction.did_so` · instruction · Genesis 6:22 · en:f6bd0e95 · de:bb275cb9
- [x] `failure.headline` · failure · Genesis 6:22 · en:611752bc · de:41df5df6
- [x] `failure.food_out` · failure · Genesis 6:21 · en:05ad0e11 · de:036bacaa
- [x] `failure.member_in_danger` · failure · Genesis 6:11; 1 Peter 3:20 · en:fadc6087 · de:1b26cc54
- [x] `failure.design_mismatch` · failure · Genesis 6:14-16, 22 · en:a5248e70 · de:0d018e42
- [x] `failure.unity_lost` · failure · - · en:f2e34b9f · de:5b6e77e7
- [x] `event.nephilim_event_1` · event · Genesis 6:11 · en:68e12b7a · de:6e1a7867
- [x] `event.nephilim_event_2` · event · Genesis 6:11 · en:620ae291 · de:70f79fbb
- [x] `event.nephilim_event_3` · event · Genesis 6:11 · en:d676776a · de:ecd18471
- [x] `event.nephilim_event_4` · event · Genesis 6:11 · en:72fde77a · de:636218fc
- [x] `event.lamech_death` · event · Genesis 5:28-31 · en:75ad29b6 · de:c0ea1654
- [x] `event.warn_reminder` · event · 2 Peter 2:5 · en:e8fa949f · de:db5edde2
- [x] `event.settlement_ridicule` · event · - · en:857877e3 · de:60003555
- [x] `event.disagreement` · event · - · en:0b61ef99 · de:62b39071
- [x] `event.disagreement_resolved` · event · - · en:3855a037 · de:e87d4081
- [x] `event.complete` · event · - · en:f12d6a22 · de:f62f5642
- [x] `event.smith_offer` · event · - · en:bcc065af · de:87e9d2bb
- [x] `response.ridicule` · response · - · en:0680b7e3 · de:660670d8
- [x] `response.indifference` · response · Matthew 24:38, 39 · en:0cfb4a0a · de:1d7e73a2
- [x] `worship.formats` · worship · - · en:80725ff5 · de:42263522
- [x] `worship.topic.creation` · worship · Genesis 1 · en:39858a38 · de:b6aa7a19
- [x] `worship.topic.garden` · worship · Genesis 2 · en:6065614c · de:17adae4d
- [x] `worship.topic.promise` · worship · Genesis 3:14, 15 · en:899027cf · de:68f3e6c4
- [x] `worship.topic.abel` · worship · Genesis 4:2-10 · en:eb45d1d7 · de:05806f17
- [x] `worship.topic.enoch` · worship · Genesis 5:21-24; Jude 14, 15 · en:eb52adc5 · de:3f3106ef
- [x] `worship.topic.ark_instructions` · worship · Genesis 6:14-22 · en:5773e5e7 · de:37da406a
- [x] `worship.prayer` · worship · - · en:f633ea86 · de:8c42551c
- [x] `worship.prepare.ridicule` · worship · - · en:c1b4e348 · de:bbe9f25d
- [x] `worship.prepare.violence` · worship · - · en:af72ea4e · de:a6cc1b59
- [x] `note.intro` · note · - · en:5fdb0559 · de:d41929fb
- [x] `note.independent` · note · - · en:e1ab6891 · de:05ad721b
- [x] `note.account.violence` · note · Genesis 6:4, 11, 12 · en:3461dbcf · de:849c28f8
- [x] `note.account.commission` · note · Genesis 6:18 · en:6df44a86 · de:7bc02bec
- [x] `note.account.size` · note · Genesis 6:14, 15 · en:c1e307a6 · de:9dc3b376
- [x] `note.account.materials` · note · Genesis 6:14 · en:7f26e63e · de:12cdfcc0
- [x] `note.account.decks_window_door` · note · Genesis 6:16 · en:1af498fb · de:d27676a7
- [x] `note.account.food` · note · Genesis 6:21 · en:a55d0abd · de:51e3f1a3
- [x] `note.account.animals` · note · Genesis 6:19, 20; Genesis 7:1, 4, 10; Genesis 7:2, 3 · en:7d72878b · de:0e6694a2
- [x] `note.account.preacher` · note · 2 Peter 2:5; Hebrews 11:7 · en:a7797947 · de:bc170161
- [x] `note.account.eight` · note · 1 Peter 3:20; Genesis 7:13 · en:b2833a35 · de:a1b2567f
- [x] `note.assumption.map` · note · - · en:bca451f2 · de:fb236f3b
- [x] `note.assumption.exploring` · note · - · en:4c4a4489 · de:02771051
- [x] `note.assumption.settlement_fields` · note · - · en:0b7173db · de:778490f8
- [x] `note.assumption.seasons` · note · - · en:37225521 · de:f00506be
- [x] `note.assumption.tasks` · note · - · en:cfeaa60c · de:9dde1d2d
- [x] `note.assumption.all_work` · note · - · en:6036381a · de:8c3c4b2e
- [x] `note.assumption.skills` · note · - · en:bfd4b10e · de:368149c9
- [x] `note.assumption.practice` · note · - · en:cc549b3c · de:8a76c2ae
- [x] `note.assumption.amounts` · note · - · en:ddecd414 · de:8f1b30db
- [x] `note.assumption.build_order` · note · Genesis 6:14-16 · en:2cce6dd8 · de:aead844b
- [x] `note.assumption.building_site` · note · Genesis 6:15 · en:722abe52 · de:543bf163
- [x] `note.assumption.design_options` · note · - · en:907b1306 · de:877f4627
- [x] `note.assumption.forest` · note · - · en:1ec9823e · de:6b9685f9
- [x] `note.assumption.food` · note · Genesis 6:21 · en:0fa5b0ff · de:303432a3
- [x] `note.assumption.unsafe_regions` · note · - · en:5f5ec85f · de:06d80813
- [x] `note.assumption.violence_rising` · note · - · en:6b3fa489 · de:7dab5b12
- [x] `note.assumption.violence_events` · note · Genesis 6:4, 11 · en:5e945100 · de:5ac90312
- [x] `note.assumption.nephilim_shown` · note · Genesis 6:4 · en:aa3e1646 · de:42b5f33f
- [x] `note.assumption.settlement_people` · note · Matthew 24:38, 39 · en:51c5e556 · de:48e31951
- [x] `note.assumption.warning_shown` · note · 2 Peter 2:5 · en:d9d2c66d · de:82db84d2
- [x] `note.assumption.warning_reminder` · note · - · en:099afae0 · de:4713d234
- [x] `note.assumption.unity` · note · - · en:2de77d6d · de:2e618c60
- [x] `note.assumption.rest_comfort` · note · - · en:90bed5be · de:4d22144e
- [x] `note.assumption.family_worship` · note · - · en:d0f37767 · de:a18e44c9
- [x] `note.assumption.prepared` · note · - · en:de2d1356 · de:e51ccc5c
- [x] `note.assumption.accounts_known` · note · - · en:05741eb4 · de:42b4a44b
- [x] `note.assumption.disagreements` · note · - · en:84372e73 · de:ede9707a
- [x] `note.assumption.lamech_timing` · note · Genesis 5:31 · en:365b1087 · de:2ab8daef
- [x] `note.assumption.restart` · note · - · en:d5938505 · de:c7bb5d7f
- [x] `note.assumption.tar_boiled` · note · Genesis 6:14 · en:f227e045 · de:f4b55a2a
- [x] `note.assumption.tools` · note · Genesis 4:22 · en:b739afd0 · de:75fe4b6f
- [x] `note.assumption.family_look` · note · - · en:a87254d0 · de:b2de381d
- [x] `note.assumption.clothing` · note · - · en:55b85a3d · de:fb8a7a9f
- [x] `note.assumption.houses` · note · - · en:6b15016d · de:4060b1a5
- [x] `note.assumption.title_picture` · note · - · en:c7227aa0 · de:8c2663ce
- [x] `note.assumption.tree` · note · Genesis 6:14 · en:6401a7b2 · de:8f5b68ef
- [x] `note.assumption.roof_window` · note · Genesis 6:16 · en:e7cbc2c5 · de:78a510f0
- [x] `note.assumption.hold_fittings` · note · Genesis 6:14, 19-21 · en:5614f585 · de:3ef9ed1c
- [x] `note.assumption.ark_shape` · note · Genesis 6:14-16 · en:b27181ef · de:b1e1d0a1
- [x] `note.assumption.entrance` · note · Genesis 6:16; Genesis 7:16 · en:67f9d925 · de:91a7b6d2
- [x] `note.assumption.ark_details` · note · Genesis 6:14-16 · en:4574a90a · de:b2c2dcac
- [x] `note.assumption.building_time` · note · - · en:e6d74bf4 · de:05869e8b
- [x] `note.assumption.trade` · note · Matthew 24:38, 39; Luke 17:27, 28 · en:879410e4 · de:239d47b9
- [x] `note.assumption.smith` · note · Genesis 4:22 · en:0ffbd366 · de:f3562a3a
- [x] `note.assumption.weapons` · note · Genesis 4:22 · en:19dc46bd · de:5ca398ae
- [x] `note.assumption.tool_wear` · note · - · en:12f0fe4a · de:7423aead
- [x] `note.assumption.tents` · note · Genesis 4:20 · en:078a336e · de:76099f2d
- [x] `note.assumption.pens_herds` · note · Genesis 4:2, 20 · en:6a5e12e5 · de:8addae24
- [x] `note.assumption.music` · note · Genesis 4:21 · en:56d11449 · de:044e5ace
- [x] `note.assumption.stores_water` · note · Genesis 6:21 · en:8307ad46 · de:ae2aaa84
- [x] `note.assumption.storing_late` · note · - · en:5c1b3776 · de:92cf9e40
- [x] `note.assumption.time_lapse` · note · Genesis 6; Genesis 7 · en:985e4e1c · de:abfeac45
- [x] `note.assumption.standing_roles` · note · Genesis 6; Genesis 7 · en:16f19d26 · de:fc68281a
- [x] `note.assumption.work_zones` · note · Genesis 6; Genesis 7 · en:12d05083 · de:8ad9e5bf
- [x] `note.assumption.walking` · note · Genesis 6; Genesis 7 · en:b40980cf · de:4f59f890
- [x] `note.assumption.errands` · note · - · en:7e473f58 · de:4a37db90
- [x] `note.assumption.standing_routine` · note · Genesis 6; Genesis 7 · en:576b66dd · de:97748efc
- [x] `note.assumption.alert_and_recall` · note · Genesis 6; Genesis 7 · en:79048679 · de:3bfe4aa7
- [x] `note.assumption.pause_and_speed` · note · - · en:9e8e9737 · de:8922090c
- [x] `note.assumption.landscape` · note · Genesis 6; Genesis 7 · en:d6445d2a · de:a573d83d
- [x] `note.assumption.title_picture_sheep` · note · Genesis 6; Genesis 7 · en:bbd66b94 · de:5711a38e

## Looked up

Per item: which page on wol.jw.org the agent read, in which language, and on which date. No text from those pages is copied here.

### 2026-12-05: tier 1 texts, `content` agent

Each page was opened with a fetch tool that returns a small model's summary, not the page. Each read asked about a few verses only, Bible text without the study notes. A summary can drop or blur a word; where it looked doubtful, it says so below. 36 reads in all.

**Pages**

| Code | Page | Language | Verses asked about |
| --- | --- | --- | --- |
| G1e / G1d | Genesis 1: https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/1, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/1 | en / de | 1-31 in outline |
| G2e / G2d | Genesis 2: …/nwtsty/1/2 | en / de | 7-24 in outline |
| G3e / G3d | Genesis 3: …/nwtsty/1/3 | en / de | 14, 15 |
| G4e / G4d | Genesis 4: …/nwtsty/1/4 (two reads each) | en / de | 2-10; 22 |
| G5e / G5d | Genesis 5: …/nwtsty/1/5 | en / de | 21-24, 28-31 |
| G6e / G6d | Genesis 6: …/nwtsty/1/6 (three reads each) | en / de | 4, 11-13; 14-16; 17-22 |
| G7e / G7d | Genesis 7: …/nwtsty/1/7 | en / de | 2, 3, 13, 16 |
| Mt24e / Mt24d | Matthew 24: …/nwtsty/40/24 (two reads each; the verses are in the second half of the page) | en / de | 37-39 |
| Heb11e / Heb11d | Hebrews 11: …/nwtsty/58/11 (two reads in English) | en / de | 7 |
| 1Pe3e / 1Pe3d | 1 Peter 3: …/nwtsty/60/3 | en / de | 20 |
| 2Pe2e / 2Pe2d | 2 Peter 2: …/nwtsty/61/2 | en / de | 5 |
| Jud1e / Jud1d | Jude: …/nwtsty/65/1 | en / de | 14, 15 |
| I-Noah | *Insight* "Noah": https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Noah/ | en | when the instructions came; years remaining; who helped; preaching |
| I-Res | *Insight* "Resinous Tree": https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Resinous-Tree/ | en | which tree |
| I-Bit | *Insight* "Bitumen": https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Bitumen/ | en | what it is; heating |

**Per item**

- `term.members`: G7e, G7d (names in 7:13; German Sem, Ham, Japhet). Wives by role only (decision 11).
- `term.seasons`: no page; farming names as recommended in `docs/history-notes.md`, B5. Settled by decision 21 (old open question 9).
- `term.stages`, `term.design`: G6e, G6d (14-16). The doubts raised here were settled on 2026-12-05: the window's label by decision 19, the German deck names by decision 27, and the singular "1 cubit" as a technical matter (`design.unit.cubit`).
- `term.resources`: G6e, G6d (14, 21), I-Bit. *Insight* says bitumen in liquid form is called pitch; raw and prepared tar as two game states are an assumption (`note.assumption.tar_boiled`).
- `term.glossary`: G6e, G6d (footnotes on 14 and 15: the ark as a chest-like vessel, tar or pitch, a cubit of 44.5 cm); I-Res (tree not identified for certain); I-Bit (black or brownish, natural, waterproof). The German glossary lines rest on the German verse and footnotes; the German *Insight* articles were not opened (see "Not looked up").
- `event.commission`: G6e, G6d (11, 13-18); I-Noah for the sons being grown and married.
- `instruction.reason`: G6e, G6d (13, 17). The English verses have all flesh; the German summary gave Menschen in 6:12, 13 and a footnote on 6:17 with the literal all flesh. Each language follows its own verse. In both, the speaker is God, not Jehovah.
- `instruction.hull`, `.compartments`, `.coating`: G6e, G6d (14, 15).
- `instruction.decks`, `.window`, `.door`: G6e, G6d (16). English window: one cubit from the top; German: one Elle below the roof (Dach). The German verb for making the entrance was not seen.
- `instruction.household`: G6e, G6d (18). The German verb for the covenant was not seen; „einen Bund schließen“ is my wording. Please check.
- `instruction.animals`: G6e, G6d (19, 20). Settled by decision 23 (old open question 10).
- `instruction.food`: G6e, G6d (21).
- `instruction.did_so`: G6e, G6d (22). English: God had commanded; German: God had said (gesagt). Each language follows its own verse.
- `failure.headline`: G6e, G6d (22). German uses the first proposal of the glossary, accepted by decision 18.
- `failure.food_out`: G6e, G6d (21). `failure.member_in_danger`: G6e, G6d (11), 1Pe3e, 1Pe3d. `failure.design_mismatch`: G6e, G6d (14-16, 22). `failure.unity_lost`: no page; says it is a game assumption.
- `event.nephilim_event_1` to `_4`: G6e, G6d (4, 11-13), checked against the list in `docs/history-notes.md`, C2: no name, no size, no children, no survivor, no fight, nobody listens, nothing about their fathers, no gore. The bodies speak of violent men, not of the Nephilim, because nothing read ties a single deed to them.
- `event.lamech_death`: G5e, G5d (28-31). English main text comfort (footnote relief); German main text Erleichterung (footnote Trost). Jehovah is named in 5:29 in both. That the household grieved is dramatization.
- `event.warn_reminder`: 2Pe2e, 2Pe2d.
- `event.settlement_ridicule`, `event.disagreement`, `event.disagreement_resolved`: invented; no page. Nobody lies, nobody is shown at fault, no named person is put in a bad light.
- `event.complete`: G6e, G6d (22).
- `response.ridicule`, `response.indifference`: Mt24e, Mt24d (38, 39: eating, drinking, marrying, and taking no note until the Flood), 2Pe2e, 2Pe2d. Noah is given no words.
- `worship.formats`, `worship.prayer`, `worship.prepare.ridicule`, `worship.prepare.violence`: no page; dramatization. No words of a prayer.
- `worship.topic.creation`: G1e, G1d. God, not Jehovah, in the chapter. English male and female; German Mann und Frau.
- `worship.topic.garden`: G2e, G2d. English living person; German lebendes Wesen.
- `worship.topic.promise`: G3e, G3d (14, 15). Doubt: the German summary was unclear about whether the serpent's offspring is singular or plural, and garbled the footnote; the German line says only that the offspring of both would be enemies.
- `worship.topic.abel`: G4e, G4d (2-10). Doubt: the English summary reported that Cain had to master sin; the German summary reported only that sin wanted to rule over him. Each line follows its own summary; please compare 4:7 in both.
- `worship.topic.enoch`: G5e, G5d (21-24), Jud1e, Jud1d. The German footnote on 5:22 gives a literal walked; the German line uses ging mit.
- `worship.topic.ark_instructions`: G6e, G6d (14-22). It points to the instruction panels and does not tell the verses again.
- `note.intro`, `note.independent`: no page. `note.independent` keeps the README's meaning.
- `note.account.violence`: G6e, G6d (4, 11-13). It does not say that the Nephilim were the sons born to the sons of the true God; it gives the two statements side by side, as the verse does.
- `note.account.commission`: G6e, G6d (18), I-Noah (English only).
- `note.account.materials`, `.size`, `.decks_window_door`, `.food`: G6e, G6d. The metres are those of *Insight* "Ark" (`docs/history-notes.md`, B1); the feet (438 by 73 by 44) are my own conversion from 44.5 cm.
- `note.account.animals`: G6e, G6d (19, 20), G7e, G7d (2, 3, with the footnote that allows seven pairs).
- `note.account.preacher`: 2Pe2e, 2Pe2d, Heb11e, Heb11d. Doubt: the English summary said Hebrews 11:7 names neither God nor Jehovah (it speaks of a divine warning); the German summary said Gott appears once, in the godly fear. The English line says divine warning; the German line says von Gott gewarnt. Please compare. Heb11d confirms Hausgemeinschaft as the German word for household.
- `note.account.eight`: 1Pe3e, 1Pe3d, G7e, G7d. English souls (footnote persons); German Seelen (footnote Personen). Both lines say people / Menschen.
- `note.assumption.*`: each follows `docs/tier1-rules.md`, section 17. The ones that cite a verse: `.food` (G6e, G6d, 21), `.violence_events` (G6e, G6d), `.warning_shown` (2Pe2e, 2Pe2d), `.lamech_timing` (G5e, G5d, 31), `.tar_boiled` (G6e, G6d, I-Bit, which says nothing about heating), `.tools` (G4e, G4d, 22: tools of copper and iron; German Tubal-Kain), `.tree` (G6e, G6d, I-Res), `.roof_window` (G6e, G6d, footnote on 16), `.building_time` (I-Noah: some 40 or 50 years likely remained, an estimate).

**Not looked up**

- The German *Insight* articles on Noah, on the resinous tree and on bitumen: not opened, because their German addresses were not known and the budget was spent on verses. The German lines of `note.account.commission`, `note.assumption.building_time`, `term.glossary` (tar, resinous wood) rest on the English articles and on the German verses and footnotes. The German title „Einsichten über die Heilige Schrift“ is taken from `docs/history-notes.md`, B1.
- *Insight* "Dress" for `note.assumption.clothing`: not opened again; the note rests on `docs/history-notes.md`, B4 (same date), and says only that the account does not describe the clothing.
- Seasons: no page; `note.assumption.seasons` rests on `docs/history-notes.md`, B5 (read again 2026-12-15; the entry tells no verse).
- Genesis 6:9, 10 and Luke 17:27: not opened and not used.

**Terms confirmed in the German Study Edition today, for `docs/glossary.md`:** Hausgemeinschaft (Hebräer 11:7), Tubal-Kain (1. Mose 4:22), Kain and Abel (1. Mose 4), Henoch (Judas 14), Sintflut (Matthäus 24:38, 39), Prediger der Gerechtigkeit (2. Petrus 2:5).

### 2026-12-05: paraphrase audit, `content` agent (second pass)

An audit of the drafted texts against CONTRIBUTING section 1, "The Bible text", and the maintainer's decisions 17 to 29. Each page was opened with the same fetch tool, which returns a small model's summary. The tool was given the candidate sentences and asked only three things per sentence: which runs of five or more words it shares with the named verses, whether it follows them clause by clause, and whether it adds or leaves out anything that changes the meaning. It was never asked for the verse text, and none is recorded here. 34 reads in all.

**Pages**

| Code | Page | Language | Reads | What was asked |
| --- | --- | --- | --- | --- |
| A1e / A1d | Genesis 1 | en / de | 1 / 1 | creation lines; God or Jehovah; terms of verse 27 and 31 |
| A2e / A2d | Genesis 2 | en / de | 1 / 2 | garden lines; living person / lebendes Wesen; tree; verbs of verse 15 |
| A3e / A3d | Genesis 3 | en / de | 1 / 2 | serpent lines; verbs; number of the offspring in German |
| A4e / A4d | Genesis 4 | en / de | 1 / 1 | Abel lines; whether 4:7 ends in a question; 4:22 tools |
| A5e / A5d | Genesis 5 | en / de | 1 / 1 | Lamech and Enoch lines |
| A6e / A6d | Genesis 6 | en / de | 3 / 3 | all instruction panels, the commission, the violence note, the window footnote, the glossary footnotes; second read of the rewrites |
| A7e / A7d | Genesis 7 | en / de | 1 / 1 | 7:1-3 and 7:13 |
| AMt24e / AMt24d | Matthew 24 (second half of the page) | en / de | 2 / 1 | the response lines against 24:37-39 |
| AHeb11e / AHeb11d | Hebrews 11 | en / de | 2 / 1 | 11:7 |
| A1Pe3e / A1Pe3d | 1 Peter 3 | en / de | 1 / 1 | 3:20 |
| A2Pe2e / A2Pe2d | 2 Peter 2 | en / de | 1 / 1 | 2:4, 5 |
| AJude-e / AJude-d | Jude | en / de | 2 / 2 | 14, 15; second read of the rewrites |

Addresses follow the pattern in `docs/history-notes.md`, C4: `https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/<book>/<chapter>` and `https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/<book>/<chapter>`.

**Where the tool's answer was unreliable:** AHeb11e first read (it found only study notes and no verse; a second read further down the page found the verse); AMt24e first read (same); A7d (it said the German list put the wife after the sons, which the sentence did not do); A3d (the number of the offspring: see open question 5); A6e (it said in one read that verse 19 has "bring" and in the next that verse 19 does not name Noah as the one who brings).

**Per item: what changed and why** (lines not named here were read in both languages and left as they were)

- `term.design`: `design.window_gap.label` names the window and cubits only (decision 19); the draft said where the cubit is measured from.
- `term.resources`: German „Teer (roh)“ and „Teer (gekocht)“ (decision 28); „Streichteer“ removed.
- `term.glossary`: German `glossary.ark` says „Schiff“ instead of a word that the German footnote on 1. Mose 6:14 uses and that reads like official language (A6d).
- `instruction.reason`: rewritten in both languages, flood first, then the reason; the draft followed 6:13 clause by clause. German uses the verse's verb for flooding, not „Flut“ (A6e, A6d).
- `instruction.coating`: German rewritten; the draft shared a run of five words with 1. Mose 6:14 (A6d).
- `instruction.decks`, `instruction.door`: German rewritten in natural word order; the draft had bent order (A6d).
- `instruction.window`: English no longer shares a run of five words with 6:16; German says „unter dem Dach“ in natural order (A6e, A6d). Both keep the verse's main text.
- `instruction.household`: rewritten in both languages, those going in first, then the covenant (A6e, A6d). German verb for the covenant confirmed as „schließen“.
- `instruction.animals`: both verbs now told, bring (6:19) and go in (6:20), each from its own page (decision 23); a five-word run removed in both languages (A6e, A6d). Nothing suggests catching or collecting.
- `instruction.food`: rewritten purpose first. English says gather, as the English verse does; German says take along into the ark, as the German verse does, and no longer adds a store (A6e, A6d).
- `instruction.did_so`: German rewritten; the draft's ending read like translated English (A6d).
- `failure.member_in_danger`: states what 1 Peter 3:20 says, then the game rule (decision 24) (A1Pe3e, A1Pe3d).
- `event.lamech_death`: rewritten in both languages, the naming left out (telling less); age kept (decision 25); German keeps the main-text sense of relief (A5e, A5d).
- `event.warn_reminder`, `note.assumption.warning_shown`: "describes Noah as" instead of a form that shared five words with 2 Peter 2:5 (A2Pe2e, A2Pe2d).
- `event.complete`: "ark stores" / „Archenvorrat“ (decision 29); German last sentence reworded, it read like translated English.
- `worship.topic.creation`: opening sentence no longer shares six words with 1:1; German closing sentence no longer shares seven words with 1:31 (A1e, A1d).
- `worship.topic.garden`: rewritten outcome first; adds the warning that eating from the tree meant death, whose absence changed the meaning; German no longer shares six words with 2:7 (A2e, A2d). The tree's name stays: open question 4.
- `worship.topic.promise`: rewritten; Jehovah God is again the one who makes them enemies; heel before head (A3e, A3d). Open question 5.
- `worship.topic.abel`: rewritten; 4:7 is now a question, as in both verses, and the German uses the verse's term for getting sin under control; a five-word run removed (A4e, A4d).
- `worship.topic.enoch`: rewritten; Jude 14, 15 no longer shares a run of five words, and no tense is set for the coming (A5e, A5d, AJude-e, AJude-d). Open question 6.
- `worship.topic.ark_instructions`: German last sentence reworded; „Tafeln des Bauplans“ was unclear.
- `note.account.violence`: rewritten in both languages with the same opening as the other lines on 6:11; German no longer shares six words with 6:4 (A6e, A6d). Open question 4.
- `note.account.materials`, `.size`, `.decks_window_door`, `.food`, `.animals`: now list the instruction keys (decision 26). Own keys kept only for the size in metres, the second reading of the window (both languages name both readings, decision 19) and Genesis 7:2, 3, rewritten with "take" as both verses have it (A7e, A7d). `note.account.materials.body` and `note.account.food.body` removed in both languages.
- `note.account.preacher`: rewritten in both languages; the draft followed 2 Peter 2:5 and Hebrews 11:7 clause by clause. English keeps "divine warning", German keeps „Ehrfurcht vor Gott“ and „Hausgemeinschaft“, as each verse has (AHeb11e, AHeb11d, A2Pe2e, A2Pe2d).
- `note.account.eight`: rewritten in both languages; the draft shared five words with 1 Peter 3:20 (A1Pe3e, A1Pe3d, A7e, A7d).
- `note.assumption.lamech_timing`: reworded in both languages to read in one pass.
- `note.assumption.tools`, `note.assumption.clothing`: name axes, adzes and mallets, and plain long clothing (decision 22); 4:22 told with Tubal-cain / Tubal-Kain as the maker (A4e, A4d).
- `note.assumption.roof_window`: the two readings moved to `note.account.decks_window_door`, so that the footnote has one wording.
- `response.ridicule`, `response.indifference`: no run of five words (AMt24e, AMt24d). Open question 7.

### 2026-12-05: review fixes, `content` agent (third pass)

Fixes after a review against the rules and the simulation (`src/sim/ids.ts`, `docs/tier1-rules.md` sections 11 to 14, 17 and 21 of the simulation branch). Same fetch tool and the same kind of question as in the second pass: for each candidate sentence, which of its own words form a run of five or more with the verse, whether it keeps the verse's clauses in order, and whether it says more or less; plus single terms where named. No verse text was asked for or recorded. 16 reads in all.

**Pages**

| Code | Page | Language | Reads | What was asked |
| --- | --- | --- | --- | --- |
| R6e / R6d | Genesis 6 | en / de | 1 / 1 | 6:4, 6:11, 6:12 (God or the true God), 6:13-16 (verb for making the ark), 6:18 (tense of the covenant verb) |
| R3e / R3d | Genesis 3 | en / de | 1 / 1 | 3:14, 15; German verbs for head and heel, number of the offspring |
| R4e / R4d | Genesis 4 | en / de | 1 / 1 | 4:2-10; whether 4:22 names tools and Tubal-cain as their maker; German word for Abel's work |
| R5e / R5d | Genesis 5 | en / de | 1 / 1 | 5:21-24; German verbs for walking with God and for being taken |
| RJude-e / RJude-d | Jude | en / de | 1 / 1 | 14, 15 |
| R2Pe2e / R2Pe2d | 2 Peter 2 | en / de | 1 / 1 | 2:5; God or Jehovah; German Flut or Sintflut |
| RHeb11e / RHeb11d | Hebrews 11 | en / de | 2 / 1 | 11:7 (the English verse is in the second part of the page) |
| R1Pe3e / R1Pe3d | 1 Peter 3 | en / de | 1 / 1 | 3:20 |

**Per item: what changed and why**

- `term.resources`: `resource.food` renamed `resource.larder`, the simulation's id; text unchanged.
- `term.design`: "In the top" is now "On top".
- `term.glossary`: German `glossary.ark` says „schwimmender Kasten“; „Schiff“ went against *Insight* "Ark" (not built like a ship).
- `term.regions` (new): names and "in …" phrases of the nine regions, invented and plain; no page.
- `event.commission`: the sons being grown is left out (it came from *Insight*, not the cited verses); 6:11 in the shared wording; "make" as in 6:14 (R6e); German „sagte ihm“, not „erklärte“, and „bauen“ as in 1. Mose 6:14 (R6d).
- `instruction.household`: rewritten from another angle, the others as subject (R6e, R6d). German present-tense covenant verb: open question 14.
- `failure.member_in_danger`: shared wordings of Genesis 6:11 and 1 Peter 3:20 as sentences of their own, then the game rule (decision 24).
- `event.nephilim_event_1` to `_4`: no deeds of the violent any more; each told through what the household notices or does (an unused road, word from travelers, a region the family agrees to avoid, danger spreading while the work goes on); each opens with the shared 6:11 sentence; Genesis 6:4 removed; `{region_in}` only, which reads in every region in both languages. Titles renamed. Open question 12.
- `event.warn_reminder`: title added; `body` says a year or more; `first.body` for a household that has not yet warned; 2 Peter 2:5 in the shared wording.
- `event.settlement_ridicule`, `event.disagreement`, `event.disagreement_resolved`: titles added. Disagreements use `{couple_a}` and `{couple_b}`; in German both stand in the nominative only, so „Sem und seine Frau“ reads in every case; `disagreement.1` now in one tense.
- `event.complete`: 6:22 in the wording of `instruction.did_so`; German „voll“.
- `response.ridicule`: Matthew 24:38, 39 removed from its references (open question 7).
- `worship.formats`: `worship.title` added.
- `worship.topic.promise`: outcome first; "strike his heel" no longer shares five words with 3:15 (R3e); German „verwunden“ as in the verse, number of the offspring as in the verse (R3d). Reference stays 3:14, 15, because 3:14 names Jehovah God as the speaker (R3e).
- `worship.topic.abel`: outcome first; "looked with favor" as in 4:4, 5; "master it" no longer shares five words with 4:7 (R4e); German „Schafhirte“ and „an der Tür“, which no longer shares five words with 1. Mose 4:7 (R4d).
- `worship.topic.enoch`: two short sentences that tell less; German no longer shares eight words with 1. Mose 5:22 and drops „wegen allem“ (R5e, R5d, RJude-e, RJude-d). Open question 13.
- `worship.topic.ark_instructions`: German last sentence says what the English says, without an instruction to the player.
- `note.account.violence`: 6:12 says God, not the true God (R6e, R6d), and now has its own reference; German no longer shares six words with 1. Mose 6:4; the Nephilim sentence is the shared wording of 6:4.
- `note.account.commission`: shows `instruction.household.body` (Genesis 6:18 has one wording) and adds only the inference and *Insight*.
- `note.account.preacher`: rewritten from another angle, purpose first for Hebrews 11:7; German no longer shares two runs of six words with Hebräer 11:7 (RHeb11d); „Flut“ as in 2. Petrus 2:5 (R2Pe2d); "divine warning" / „göttliche Warnung“ as each verse has it.
- `note.account.eight`: 1 Peter 3:20 in the shared wording; "only" and "came" removed (R1Pe3e); "while the ark was being" and „während die Arche gebaut wurde“ removed (R1Pe3e, R1Pe3d).
- `note.assumption.map`: says the region names are invented descriptions of the land.
- `note.assumption.seasons`, `note.assumption.clothing`: narrowed to Noah's time (`docs/history-notes.md`, B4, B5); German „eingeteilt“.
- `note.assumption.skills`: names log sledges and food drying as assumptions; no page.
- `note.assumption.all_work`, `.unsafe_regions`, `.warning_shown`, `.warning_reminder`: now say plainly that they are game assumptions; „Besuch zum Warnen“ removed.
- `note.assumption.violence_events`: shared wordings of 6:11 and 6:4; German title and body without „Ereignisse über Gewalt“.
- `note.assumption.food`: no longer retells Genesis 6:21 in other words than `instruction.food`.
- `note.assumption.family_worship`: rewritten in both languages; the ending no longer dangles.
- `note.assumption.tools`: Genesis 4:22 does name tools and Tubal-cain as the one who forged them (R4e, R4d); rewritten without the verse's run of words.
- `note.assumption.roof_window`: German without the chain of „und wie“; both say "not in detail", because 6:16 does say something about the window.
- `note.assumption.design_options`: German no longer adds „Gott“.
- New, no page: `note.assumption.exploring`, `.settlement_fields`, `.practice`, `.violence_rising`, `.rest_comfort` (`docs/tier1-rules.md`, sections 2, 3, 4, 11 and 12 of the simulation branch).

**One wording per verse.** The groups are listed in `src/content/shared.ts`; `tests/unit/shared-wording.test.ts` fails when a sentence of a group differs between its texts, or when a text tells a grouped verse without being listed.

**Not looked up today:** *Insight* (all articles); Genesis 7 and Matthew 24 (lines unchanged). `worship.title` and the German region names were not compared with any publication.

### 2026-12-05: houses, `content` agent

For the 3D dwellings. Same fetch tool, which returns a small model's summary. Asked about the parts of a house only; no text of the pages was asked for or recorded. 7 reads in all, one of them a 404. Details and the facts found are in `docs/history-notes.md`, B6.

- `note.assumption.houses` (new): the Study Edition media page "A First-Century House", English https://wol.jw.org/en/wol/d/r1/lp-e/1001072003 (two reads) and German https://wol.jw.org/de/wol/d/r10/lp-x/1001072003 (one read; the term „Lehmziegel“ comes from it); *Insight* "Everyday Life in Ancient Israel", https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Everyday-Life-in-Ancient-Israel/ (one read; mainly pictures, which were not seen; its text has flat roofs); *Insight* "House", English, https://www.jw.org/en/library/books/Insight-on-the-Scriptures/House/ (two reads); Genesis 4, English (one read, 4:17 and 4:20: a city built by Cain, and tent dwellers; nothing on how either looked). The note says only what the game draws and that the account does not describe houses of Noah's time; it cites no verse.
- The German *Insight* article „Haus“ was not read: the address tried (https://www.jw.org/de/bibliothek/buecher/einsichten-ueber-die-heilige-schrift/Haus/) does not exist. Genesis 4 was not read in German, because the note does not use it.
- "A later time than Noah's" / „aus einer späteren Zeit als der Noahs“ is my inference: the pages are about Israel, which came after the Flood. No date was looked up for it.

### 2026-12-05: smith, tools, trade, and the corrections after reading every passage about Noah, `content` agent (fourth pass)

Written from `docs/history-notes.md` (sections A, B3, B7, C2, C5 and D) and `docs/decisions.md` (decisions 39 to 59), without opening the Bible pages again. One page was read: the German book list of the Study Edition, https://wol.jw.org/de/wol/binav/r10/lp-x/nwtsty, once, to confirm „Lukas“ for the references to Luke 17 (it also showed „Hesekiel“). Nothing of it is recorded here beyond the two book names.

**New items**

- `event.smith_offer`: decision 46; `docs/history-notes.md`, C2 (what may be said of the Nephilim: no deed, no size, no name) and C5 (the smith unnamed, nobody's descendant). A dramatization; no reference. Open question 20.
- `term.smith`: decisions 42 and 43; `docs/tier1-rules.md`, section 22 (the price in food, no money). No reference.
- `term.tools`: `docs/tier1-rules.md`, section 22 (two sets, three words). No reference. Open question 21.
- `note.assumption.trade`: decision 47; `docs/history-notes.md`, A14, A16 and question 1 (Matthew 24:38, 39 and Luke 17:27 for Noah's day, Luke 17:28 for Lot's day), and D, point 1 (the video). Luke 17:27 is not cited for trade. Open question 19.
- `note.assumption.smith`: `docs/history-notes.md`, C5, "Smiths and tools" (unnamed, not Tubal-cain, no descendant; a smith in Noah's day is not stated). Genesis 4:22 in the wording of `note.assumption.tools`.
- `note.assumption.weapons`: decision 43; `docs/history-notes.md`, C5, "Weapons". It cites Genesis 4:22 only; it names neither the 1980 article nor any tradition, and does not mention Lamech.
- `note.assumption.tool_wear`: `docs/tier1-rules.md`, section 22; `docs/history-notes.md`, C5 (nothing read says how tools were kept or mended before the Flood).
- `note.assumption.tents`: decision 40; `docs/history-notes.md`, B7 (Genesis 4:20 in both languages: founder / „Stammvater“, tents / „in Zelten wohnen“, livestock / „Vieh züchten“; the tents' look from later periods; no descendant of Jabal). "Even before the Flood" / „Schon vor der Sintflut“ is the place of Genesis 4 in the account, not a word of the verse. To avoid the verse's run of words, the German says „lebten … in Zelten und züchteten Vieh“.
- `note.assumption.stores_water`: decision 50; `docs/history-notes.md`, A5 and question 7 (Genesis 6:21 names food; water is not mentioned).
- `note.assumption.storing_late`: decision 51; `docs/history-notes.md`, A, question 7 (when the food was put into the ark is not stated).

**Changed items**

- `term.resources`: `resource.stores.note` added (decision 50). Open question 22.
- `event.warn_reminder`: both bodies speak of anyone from the household (decision 48); 2 Peter 2:5 keeps its shared wording (`docs/history-notes.md`, A19).
- `response.ridicule`, `response.indifference`: each line names the member who warned as `{member}`, the subject of its clause in both languages, so the German name stays in the nominative and reads for all eight („Noahs Frau warnte“, „Als Sem ging“, „während Japhets Frau sprach“). No line gives anyone words. References: ridicule none (`docs/history-notes.md`, A, question 8); indifference Matthew 24:38, 39 only (A14). 2 Peter 2:5 removed from both, as the lines no longer speak of Noah. Open question 23.
- `note.assumption.settlement_people`: says what Jesus said of the people of Noah's day, who took no note (Matthew 24:38, 39, a wording shared with `note.assumption.trade`), that the account does not say they mocked Noah or his family, and that the mockery in the game follows *Imitate Their Faith*, chapter 2, and the video (`docs/history-notes.md`, A, question 8; D, point 5). It is the entry that covers the responses and `event.settlement_ridicule`, which keeps no reference.
- `note.assumption.warning_shown`: any member warns (decision 48); Noah stays the preacher of righteousness (2 Peter 2:5, shared wording); that the family warned with him follows the video (`docs/history-notes.md`, A19; D, point 5).
- `note.assumption.warning_reminder`: the reminder comes when nobody from the household has warned (decision 48).
- `note.account.animals`: a first sentence says that Jehovah spoke to Noah again seven days before the Flood (Genesis 7:4, 10), so that Genesis 7:2, 3 no longer reads as part of the commission (`docs/history-notes.md`, A6 and question 5). The sentence on 7:2, 3 is otherwise unchanged; it now opens "He told Noah" / „Er sagte ihm“.
- `note.assumption.tools`: adds that the game shows no saw and the beams are hewn (decision 56; `docs/history-notes.md`, B3).
- `note.assumption.forest`: felled forest grows back slowly and only to about half (decision 54; `docs/tier1-rules.md`, section 10).
- `note.assumption.building_time`: no verse gives the time; *Imitate Their Faith*, chapter 2, speaks of perhaps 40 to 50 years (decision 49; `docs/history-notes.md`, A, question 3). Open question 18.

**German words across all texts:** „Hausgemeinschaft“ stands only in `note.account.preacher` (Hebräer 11:7); every other German text says „Familie“ (decision 58). The opening in the ark's side is „Eingang“ everywhere; „Tür“ occurs only in `worship.topic.abel` (sin at the door, 1. Mose 4:7), which is another matter (decision 57). No German text needed a change for these two decisions.

**"What the game should change" (`docs/history-notes.md`, A), item by item:** 1 done (`note.assumption.trade`); 2 done for the texts (`response.*`, `note.assumption.settlement_people`), while rules section 13 is not a text matter; 3 done (`note.account.animals`); 4 not changed (open question 17); 5 left to the maintainer (open question 16); 6 done (`note.assumption.warning_shown`, `.warning_reminder`, `event.warn_reminder`); 7 done (`note.assumption.building_time`); 8 done (`note.assumption.stores_water`, `.storing_late`, `resource.stores.note`); 9 and 10 are not text matters (no text cites Genesis 7:16, the rain note on Hebrews 11:7, or *Insight* on Matthew 24).

**One wording per verse:** new groups in `src/content/shared.ts` for Genesis 4:22 (`note.assumption.tools`, `.smith`, `.weapons`) and Matthew 24:38, 39 (`note.assumption.settlement_people`, `.trade`).

### 2026-12-05: corrections after the review, `content` agent (fifth pass)

No page was opened. Each change follows the reviewer's notes and `docs/history-notes.md`.

- `event.smith_offer`: everything the smith says stands inside his reported speech, so that the narrator does not agree with him (open question 20).
- `note.assumption.warning_shown`: the family warning with Noah is now worded as the game's assumption, following the video's portrayal (`docs/history-notes.md`, D, point 5, and D2, captions).
- `note.assumption.building_time`, `note.assumption.settlement_people`, `note.account.commission`: publication titles stand in quotation marks in both languages. `note.account.commission` was not named in the review; it is changed for the same reason.
- `note.assumption.weapons`: Genesis 4:22 speaks of tools and not of weapons, and that weapons were made before the Flood at all is the game's assumption (`docs/history-notes.md`, C5).
- `note.assumption.trade`: English "but", to match the German „dagegen“.
- `response.ridicule`: German line 1 says „die Warnung“, not „sie“, which read as "her" with a wife as `{member}`. German line 2 says „die Familie und die Arche“, because „ihre Arche“ read as "her ark". All six lines in both languages were read with each of the eight names; no other slip was found.
- `term.tools`, `term.smith`: German „Zimmermannswerkzeug“ (open question 21).
- `note.account.animals`: cites Genesis 7:1 as well, where the account names Jehovah as the one who speaks (`docs/history-notes.md`, A6).
- Decision 60 (ridicule after warning weighs once in a season): no note or term says or implies that each visit costs unity, so nothing was reworded for it.

### 2026-12-05: decisions 64 to 71, `content` agent (sixth pass)

Same fetch tool, which returns a small model's summary of the page. Each read asked about a few verses and their footnotes, and whether the candidate sentences share a run of five or more words with them, keep their clauses in order, or say more or less. No verse text is recorded here. 6 reads in all.

**Pages**

| Code | Page | Language | What was asked |
| --- | --- | --- | --- |
| E5e / E5d | Genesis 5: https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/5, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/5 | en / de | 5:21-24: lifespan, age when taken, the true God, the verb for taking; footnotes |
| EJude-e / EJude-d | Jude: …/nwtsty/65/1 | en / de | 14, 15: Jehovah, tense, the term for those who come with him and its footnote, whether any note says who they are |
| E6e / E6d | Genesis 6: …/nwtsty/1/6 | en / de | 6:16: the window, where the cubit is measured from, the footnote's readings |

**Per item**

- `worship.topic.enoch` (decisions 69, 70): E5e, E5d, EJude-e, EJude-d. Both languages give 365 years as Enoch's whole lifespan and no age for the moment God took him; the one he walked with is the true God / „dem wahren Gott“; the verb is took / „nahm ihn weg“. The line now says only that his life lasted 365 years. The first German draft („Henoch lebte insgesamt 365 Jahre“) matched verse 23 word for word and was replaced. Jude 14 has Jehovah in both languages; the footnote on "holy myriads" / „heiligen Myriaden“ gives "tens of thousands" / „Zehntausenden“ as another rendering, and no note says who they are (open question 25). The tense question of open question 6 stands.
- `instruction.did_so`, `event.complete` (decision 68): no page; the text of `instruction.did_so` is unchanged. `event.complete.body` drops its Genesis 6:22 sentence and its reference; the group for Genesis 6:22 is gone from `src/content/shared.ts`, because one key tells the verse now (open question 26).
- `note.account.decks_window_door`, `note.assumption.roof_window` (decision 65): E6e, E6d. English main text: a window for light, one cubit from the top; German: „Lichtöffnung“, one Elle below the roof. The footnote gives the window as the main reading and the sloping roof as another view, one cubit, no "about"; nothing says the form is known (open question 28). `instruction.window` was read against the verse again and left as it is: no run of five words in either language. `note.assumption.roof_window` now says what the game draws, that the picture fits both readings (pointing to "Decks, window and entrance" instead of telling the footnote again) and that the form is not known.
- `note.assumption.trade` (decision 66): no page; one sentence on the market, which is a game assumption that follows decision 47. The verse sentences are unchanged (open question 27).
- `note.assumption.prepared` (new; decisions 60, 64): no page; `docs/tier1-rules.md`, sections 12 and 13. `note.assumption.unity` says only in general that whatever raises or lowers unity is assumed, so the rule got its own entry (open question 29).
- `worship.formats`, `note.assumption.family_worship` (decision 71): no page. German „Familienstudierabend“ in `worship.title`, in the title of the note and in its first sentence; no other German line named the evening. The English is unchanged.
- Decision 67 (the responses name the member): nothing to change.

### 2026-12-05: decisions 74 to 77, `content` agent (seventh pass)

No page was opened. The texts rest on the maintainer's decisions 74 to 77 as the lead passed them on, and on `docs/history-notes.md`, C2 (what the account and *Insight* "Nephilim" say, and what an invented text must never claim) and D (point 2 and D2: how the video pictures the Nephilim, and the market and daily life in its town scenes).

- `note.assumption.family_look` (new; decision 74): a separate entry rather than a longer `note.assumption.clothing`, because it is about the eight only, while the clothing note covers everyone in the game. No verse, no reason for the tones, nothing about peoples or descent (open question 30).
- `note.assumption.nephilim_shown` (new; decisions 75, 76): Genesis 6:4 in the shared wording of `note.account.violence` and `note.assumption.violence_events`, added to that group in `src/content/shared.ts`; it points to "Violence and the Nephilim" / „Gewalt und die Nephilim“ for the rest. No height, no name, no deed, no word giants or „Riesen“ (open question 31).
- `note.assumption.settlement_people` (decision 77): two sentences after the first: the people are shown busy with daily life, and nobody turns to the family or listens. The Matthew 24:38, 39 sentence is unchanged.
- Checked against decisions 75 and 76, unchanged: `event.nephilim_event_1` to `_4` (they speak of violent men making a region unsafe, which the figures on the map show; none says that violence is told only in text), `note.account.violence`, `note.assumption.violence_events`, `note.assumption.unsafe_regions`, and the glossary row for Nephilim.

### 2026-12-06: the building site, `content` agent

- `note.assumption.building_site` (new; `docs/tier1-rules.md`, section 17, item 35; decision 79): Genesis 6, English and German (https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/6, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/6), one read each, asked only what verse 15 gives and whether verses 14 to 22, their footnotes or study notes say anything about the site. Verse 15 gives the measurements in cubits / Ellen; nothing on the pages names a place or describes the site. The entry gives the reference only and does not tell the verse again; its measurements stay under `instruction.hull.body`. The content index has no mapping from section 17 to item ids, so nothing else was added.

### 2026-12-06: the ark's shape and the entrance, `content` agent

Six reads with the same fetch tool, each asking narrow questions; no text of the pages is recorded here.

- `note.assumption.ark_shape` (new; CONTRIBUTING section 4, decision 17): Genesis 6, English and German (https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/6, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/6): verses 14 to 16, their footnotes and study notes name no keel, bow, rudder, sail or steering. *Insight* "Ark", English (https://wol.jw.org/en/wol/d/r1/lp-e/1200000367) and German „Arche“ (https://wol.jw.org/de/wol/d/r10/lp-x/1200000367): a box-like vessel, probably with square corners and a flat bottom, that needed no rounded bottom, no sharp bow and no steering, because it only had to stay afloat and watertight; neither language mentions a rudder or a sail, so leaving them out is labelled as the game's assumption. No earlier entry covered keel and bow, so this one names all four.
- `note.assumption.entrance` (new): Genesis 6 (as above: the entrance is placed in the side, nothing on its form, a leaf or a ramp) and Genesis 7, English and German (https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/7, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/7): in 7:16 Jehovah shuts the door („Tür“), with no note on it, and nothing in 7:1-16 describes the door's form or a way up to it. *Insight* "Ark" in both languages places a door in the side for loading and unloading and says nothing of its form or a ramp. The entry shows `instruction.door.body` for Genesis 6:16 and cites Genesis 7:16 by reference only, because no key tells that verse yet.

### 2026-12-06: decisions 89 to 91, `content` agent

Genesis 6 read once in each language (https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/6, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/6), asked only whether 6:14-16 name the entrance and whether the verses, footnotes or study notes give an order of building or a time for the entrance. They name the entrance (6:16) and give no order of building.

- `note.assumption.build_order` (new; decision 91; `docs/tier1-rules.md`, sections 7 and 8): the fixed order of stages, and the entrance planned with the hull and built right after the hull frame, are a game assumption. Its own entry, so that `note.assumption.amounts` (amounts and the number of stages) and `note.assumption.entrance` (the entrance's look) each keep one matter. Genesis 6:14-16 is cited, not told again.
- Read against decisions 89 to 91 and left as they are: `note.assumption.amounts` (eight stages is still the count for the commanded design with three decks; it names no amount), `note.assumption.lamech_timing` (the coating, which still starts the panel, is now stage 7 of 8, so "a late stage" still fits), `note.assumption.entrance` (it speaks of the look, not of when the entrance is built), `note.assumption.rest_comfort` (rest days stay a game assumption whether the plan starts with them or not), `worship.topic.ark_instructions` (it lists the instructions, not an order of building), the instruction panels, `failure.design_mismatch`, and every other entry: none puts the entrance last, gives an order of building, or names a number of beams or tar. Section 17 of the rules gained one item with this step: item 36, the order of building, which `note.assumption.build_order` tells.

### 2026-12-06: the ark's corner timbers, roof edge, blocks and entrance (decision 134), `content` agent

Five reads with the same fetch tool, one page each, each asking narrow yes-or-no questions; no text of the pages is recorded here.

- Genesis 6, English and German (https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/6, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/6): verses 14 to 16, their footnotes and study notes say nothing of corner timbers, an edge or overhang of the roof, a frame of the entrance, a ramp or way up, or anything the ark stood on while it was built. The footnote's other reading of the window is a sloping roof, not an overhang. No divine name in verses 14 to 16. The German verse 16 has „Lichtöffnung“ for the window and „Eingang“ for the opening in the side, the words the game's texts already use (decision 57).
- Genesis 7, English and German (https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/7, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/7): in 7:16 Jehovah / Jehova shuts the door („Tür“); verses 1 to 16 describe neither the door's form nor its frame, a ramp, the corners, the roof's edge or what the ark stood on.
- *Insight* "Ark", English (https://wol.jw.org/en/wol/d/r1/lp-e/1200000367): mentions none of the four parts and says nothing about supports while building; it does not describe the framing. Nothing in it is told in the entries, so the German article was not read again.
- `note.assumption.ark_details` (new; decision 134): names the corner timbers and the blocks under the hull as game assumptions, and says that Genesis 6:14-16 names neither and the account does not say what the ark stood on while it was built. No reason and no building method is given. Genesis 6:14-16 is cited, not told again.
- `note.assumption.roof_window` (changed; decision 134): the roof's edge now juts out a little over the light gap, so that the look of roof and window is labelled in one entry; the rest says the same as before.
- `note.assumption.entrance` (changed; decision 134): "earth ramp" became the framed entrance and the ramp of earth and timber; the rest says the same as before. The entrance's parts stay in this one entry, so that each of the four parts is named once (`docs/tier1-rules.md`, section 17, items 25 and 37).
- `note.assumption.entrance` (changed again, 2026-12-07; no new look-up): with the entrance in the roof the game draws a frame of beams round the hatch and the leaf thrown back on the roof, but no ramp, so the ramp is now named only for an entrance in a wall (side or end, where the models draw the framed doorway, the leaf and the ramp: `tools/blender/models_ark.py`, `door_side`, `door_end`, `door_top`). The title became "How the entrance looks" / „Wie der Eingang aussieht“. The text names no place for the entrance as the right one; it still says that Genesis 6:16 and 7:16 describe neither its look nor a way up.

### 2026-12-07: the music's instruments, `content` agent

- `note.assumption.music` (new; decision 120; `docs/tier1-rules.md`, section 17, item 38): Genesis 4 read once in each language (https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/4, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/4), asked who verse 21 names, his role, the instruments with their footnotes and the tense, and whether the candidate sentence shares a run of five words with the verse. English: Jubal, founder, harp and pipe (footnote: flute), present tense; German: Jubal, „Stammvater“, „Harfe“ and „Flöte“ (footnote: „Pfeife“), present tense; no run of five words in either. It agrees with `docs/history-notes.md`, C5. "For the time before the Flood" / „Für die Zeit vor der Sintflut“ is the place of Genesis 4 in the account, not a word of the verse, as in `note.assumption.tents`. The other four instruments and that the music was written for the game come from the music's own files (`src/audio/music/`), as the lead reported them; they are the game's choice.
- Second pass the same day, no page opened: the sentence on Genesis 4:21 kept the verse's clause in its order with other words swapped in, so it now tells it as reported speech, with the account as the subject, in both languages from the readings above. „Flöte“ is the German main text's word (footnote „Pfeife“). The rules' item is number 38, because another branch takes 37.

### 2026-12-08: the notes for the game in real time (step 31a), `content` agent

Six reads with the same fetch tool, which returns a small model's summary of the page; one page each, each asked narrow yes-or-no questions with the verse numbers that bear on them. No verse text was asked for or is recorded here.

| Code | Page | Language | What was asked |
| --- | --- | --- | --- |
| T6e / T6d | Genesis 6: https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/6, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/6 | en / de | whether verses 1 to 22, their footnotes and study notes say where the ark was built or describe the land or fields; who did which work, or the household's daily life; where the wood and the tar came from; how far anyone walked or how loads were carried; where violence made the land unsafe; animals of the household's own; worship evenings, rest days, mourning or quarrels; how long the building took; the divine name in verses 9 to 22 |
| T7e / T7d | Genesis 7: https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/7, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/7 | en / de | the same questions for verses 1 to 24, before the Flood |
| T4e / T4d | Genesis 4: https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/4, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/4 | en / de | which verses tell of flocks or livestock kept before the Flood, their single terms, and whether Noah is named |

**What the reads gave.** In both languages and both chapters every answer was no: Genesis 6 and 7 do not say where the ark was built or describe the land, its plants or fields; do not say who did which work or describe daily life; do not say where the wood and the tar came from, how far anyone walked or how loads were carried; name no place where violence made the land unsafe (6:11-13 speak of the earth as a whole); mention domestic animals only as animals that perish or go into the ark, never as the household's own; mention no worship evening, rest day, mourning or quarrel; give no time for the building. In 6:9-22 the account says God and the true God, not Jehovah, in both languages (the German read found the name only in the title of a publication listed beside verse 9); none of the new entries names the one who gave the instructions. Genesis 4: flocks before the Flood with Abel, livestock with Jabal (4:20); the English read put the flock in verses 2 and 4, the German one put „Schafhirte“ in verse 3 and „Herde“ and „Lämmer“ in verse 4, which is likely the tool's slip, as the cleared `worship.topic.abel` has the shepherd in 4:2 in both languages. Noah is not named in Genesis 4.

**Per item**

- New, `docs/rtwp-rules.md` section 21, entries 39 to 47, with the numbers of `src/sim/data/rt.ts`: `note.assumption.time_lapse` (a season in 60 seconds at 1×, a year in four minutes, rules section 1; T6, T7 for the household's daily life), `.standing_roles` (rules sections 4 and 5; T6, T7 for who did which work), `.work_zones` (rules section 4; T6, T7 for the wood and the tar), `.walking` (no figures, on the lead's word: the pace and the load are the game's choice; slower in woods, on hills and at fords (`PACE` below 1 for exactly these three) and with a load (`LOADED_PACE`), the ways from home, fords only, straight across inside a member's own zone; practice and log sledges make a load of logs or raw tar bigger and a unity below the top word makes it smaller (`HAUL_LOAD` times the factors in `src/sim/rt/labour.ts`; the unity factor is at most 1, so the entry does not say unity makes it bigger); the crop's load takes no factor and the entry says nothing of it: rules sections 3 and 9; T6, T7), `.errands` (rules section 6 and section 2 for land explored on the way; no claim about the account, it points to `note.assumption.warning_shown`), `.standing_routine` (rules section 7: the first evening at the start, then the start of `fallow` every third year, an evening counting for the seasons until the next; T6, T7 for evenings and rest; it points to `note.assumption.family_worship` for the lasting principles), `.alert_and_recall` (rules section 11: `THREAT_WINDOW_SEASONS`, told as "the end of the second season after that", never in seconds; decision 194; how long a region stays unsafe is hidden and not named; T6, T7 for where violence made the land unsafe, the claim of the cleared `note.assumption.unsafe_regions`), `.pause_and_speed` (rules section 15; no claim about a verse, the sentence on one course of events as in the cleared `note.assumption.restart`), `.landscape` (no plant is named; the field bounds only as the game's choice, with no description; T6, T7 for the land). Open questions 32, 34 to 36.
- New, decision 186: `note.assumption.title_picture_sheep` (T6, T7 for the household's animals; T4 read for whether flocks were kept before the Flood, not cited in the entry). Open question 33.
- Changed, rules section 21, last paragraph: `note.assumption.seasons` (entry 2: "four turns" became four seasons; the second sentence is the cleared one), `.disagreements` (entry 18: the couples come home and talk it through, rules section 7; T6, T7 for quarrels), `.restart` (entry 20: going back to the start of a season or of an earlier year, after a failure or at any time, rules section 13; title "Going back" / „Zurückkehren“), `.rest_comfort` (entries 34 and 44: rest days spent at home, and the two seasons of comfort at home, rules section 7, `COMFORT_STAY_SEASONS`; T6, T7 for rest and mourning).
- Changed after the reviewer's reading (2026-12-08), on the lead's word: `note.assumption.title_picture_sheep` (now only that Genesis 6 and 7 do not say whether the household had animals of its own: read again, T6e/T6d and T7e/T7d, see "Read again after the review" below); `.errands` (land the family hasn't seen yet, not land nobody has seen); `.walking` (said of the family; only those who fell, gather tar or farm walk straight across their place of work, as `straightLand` in `src/sim/rt/loops.ts` has it, a hauler's trips stay on the ways); `.work_zones` ("without sharp borders" / „ohne scharfe Grenzen“, beside the zone's fixed reach, rules section 4); `.standing_routine` (the first evening is held as soon as you arrange it, the word of the play screen, rules section 7); `.rest_comfort` (the two seasons of comfort the family *can* spend at home: comfort is offered, not automatic); German only, the reviewer's wording taken: `.time_lapse` („ein Gang in den Wald für viele Gänge, ein gefällter Baum für eine ganze Jahreszeit Holzfällen“), `.standing_roles` („ohne dass man es ihnen sagen muss“), `.walking` („die von zu Hause ausgehen“), `.rest_comfort`. Open questions 37 and 38 added for two cleared sentences the reviewer doubts; neither sentence was changed.
- Changed, on the lead's word: `event.disagreement` bodies 0 and 2 lose "this season" / „in dieser Jahreszeit“, because in real time the couples talk it through at home and no plan is made for a season (rules section 7). Invented; no page; nothing else in the lines changed.
- Read against the rules in real time and left as they are, because every sentence is still true: `note.assumption.tasks` (entry 3), `.unsafe_regions` (10), `.warning_reminder` (14), `.unity` (15), `.family_worship` (16), `.smith`, `.tool_wear`, `.trade`, `.weapons` (29), `.exploring` (30), `.practice` (32). What is new in their rules is labelled in the new entries: the window before a region becomes unsafe in `.alert_and_recall`, the evenings held in `.standing_routine`, the visit to the smith and exploring as errands in `.errands`.
- No German line was translated from an English verse: the only verse-related sentences are the "1. Mose 6 und 7 … nicht" claims, each checked on T6d and T7d. German words from the play screen in real time follow its glossary rows (step 29a): „Arbeitsort“, „Auftrag“, „fester Ablauf“, „nach Hause rufen“, „Ruhetage“, „Tempo“, „anhalten“.

**Read again after the review (2026-12-08)**, for the corrected sentence of `note.assumption.title_picture_sheep`, with the same tool and the same four pages as T6e/T6d and T7e/T7d above, each asked only whether Genesis 6 or 7 says that Noah or his household owned animals of their own, and which verses mention animals in what role. In both languages the answer was no for both chapters: animals appear only as those that perish, those brought into the ark and those to be fed in it (6:7, 19-21; 7:2-3, 8-9, 14-16, 21-23), with no word on who owned them.

**Not looked up:** nothing on jw.org about the household's animals, about field bounds or about the land's look; the entries claim nothing beyond the game's choice and the two chapters. Genesis 8:22 and 9:20-27, named by the reviewer in questions 37 and 38, were not looked up: the lead asked that those two questions be put to Marco, not settled here.

### 2026-12-08: the title picture, `content` agent

Six reads with the same fetch tool, one page each, each asking narrow questions; no text of the pages is recorded here.

- `note.assumption.title_picture` (new; placed after `note.assumption.houses`, because it follows on from the houses and names what that entry does not cover). **Used:** *Insight* "House", English (https://www.jw.org/en/library/books/Insight-on-the-Scriptures/House/): houses of the land of Israel, known from excavations, often had an oven in the courtyard, and stairs outside (or a ladder in poorer homes) led from the courtyard to the roof; baskets are named as household things, but no jars, mats, shades on poles or grinding; nothing about houses before the Flood or where animals were kept. It agrees with `docs/history-notes.md`, B6. Genesis 6, English and German (https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/6, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/6), asked whether verses 8 to 22, their footnotes or study notes say anything about animals of Noah's own household or its daily life at home: no, only the animals that were to go into the ark. *Insight* "Noah", English (https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Noah/): nothing about animals, farming, a home or daily life of the household before the Flood; Noah's farming and his tent come after it. These two back the last sentence (the account doesn't describe the household's daily life). **Read for the sheep, not used:** Genesis 4, English and German (https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/4, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/4), asked about Abel's work, his offering and verse 20: Abel is a shepherd with a flock, and verse 20 speaks of tent dwellers with livestock; neither page names the kind of animal for verse 20, and neither has a footnote on verses 2 or 20. Both summaries placed Abel's work in verse 3, not verse 2; that numbering looks wrong. The animal part of Genesis 6 and *Insight* "Noah" above is not used either.
- The sheep in the title picture (decision 186) are told in step 31a's entry `note.assumption.title_picture_sheep`, not here; a first version of this entry told them too and was cut back on the lead's word the same day, so that they are told once. The entry says that the yard at the home in the title picture (oven, jars, baskets, reed mat, shade on poles, the outside stair) is a game assumption, that an oven in the courtyard and outside stairs are known from houses in ancient Israel, much later, and that the account doesn't describe the household's daily life. It cites no verse. „Schilfmatte“ is used for the mat on the ground; the glossary's „Schilfgeflecht“ is the reed layer of a roof. „Titelbild“ follows `ui.credits.own_picture`.

### 2026-12-14: troughs and tether posts in the open holds (decision 237), `content` agent

Five reads with the same fetch tool, one page each, each asking narrow questions; no text of the pages is recorded here.

- Genesis 6, English and German (https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/6, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/6): verse 14 has the compartments (German „Räume“), verses 19 and 20 the animals that come to Noah, two of each kind, verse 21 food for the household and for the animals. Neither page, its footnotes or its study notes say how the animals were housed, tied up or fed; nothing about troughs, stalls, hay, fodder or posts.
- Genesis 7, English and German (https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/7, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/7): verses 14 to 16 tell the animals going in to Noah by kinds, male and female, and Jehovah / Jehova shutting the door; nothing on how they were kept or fed inside.
- *Insight* "Ark", English (https://wol.jw.org/en/wol/d/r1/lp-e/1200000367): it gives the decks and the floor space and says that food for more than a year had to be stored, but it does not say how the animals were housed, kept, tied or fed, and names no stall, pen, trough, hay or fodder. Nothing in it is told in the entry, so the German article was not read.
- `note.assumption.hold_fittings` (new; placed right after `note.assumption.roof_window`): the troughs with hay and the posts are drawn only when the design has open holds instead of compartments (`open_holds` in `tools/blender/models_ark.py`, chosen in `src/art/ark.ts`); the entry says so, says that the account does not say how the inside of the ark was fitted out or how the animals were kept and fed there, and labels the troughs, the hay and the posts as game assumptions. It points to “Options on the design screen” / „Optionen im Bauplan“ for the open holds themselves rather than labelling that option again. Genesis 6:14, 19-21 is cited, not told again: the compartments, the animals and the food keep their one wording in `instruction.compartments`, `instruction.animals` and `instruction.food`. The German line was written from the German readings above, not from the English one; „offene Laderäume“ is the design screen's word (`design.compartments_layout.option.open_holds`).

### 2026-12-14: stone pens and herds at the settlements (step 34c), `content` agent

Four reads with the same fetch tool, one page each, each asking narrow questions; no text of the pages is recorded here.

- Genesis 4, English (https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/4), read twice: verse 2 tells Abel's birth and that he tended sheep while Cain farmed (the first summary placed the work in verse 3, as in an earlier read noted above; asked again verse by verse, it placed it in verse 2, with Abel's birth); verse 4, Abel's offering from the firstborn of his flock; verse 20, Jabal as founder of those who live in tents and keep livestock, no kind of animal named. No footnote on verses 2, 4 or 20; the divine name is in neither 2 nor 20.
- Genesis 4, German (https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/4): verse 2 has Abel as „Schafhirte“ and Cain in farming; verse 20 has „Jabal“ (Jạbal) as „Stammvater“ of those in „Zelten“ who keep „Vieh“. No footnote on verses 2, 4 or 20; no „Jehova“ in 2 or 20.
- *Insight* "Sheepfold", English (https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Sheepfold/): a fold kept sheep safe at night, often a lasting pen with stone walls and an entrance; caves were used too. It names no period before the Flood (its references are Numbers, 1 Samuel, Zephaniah and John 10) and speaks of sheep only. Used only for "drawn after those of much later times" / „nach dem Vorbild viel späterer Zeiten gezeichnet“; nothing in it is told. The German article was not read.
- `note.assumption.pens_herds` (new; placed right after `note.assumption.tents`). What the game draws is taken from `src/art/herds.ts` and `src/art/cattle.ts` and from the lead's brief: low pens of stacked field stones with a gap at the front; inside, a ewe with one or two lambs or a nanny goat; the cattle and a billy goat are too long for the pen and graze close by, near the herder. The entry therefore says the animals "stand in them or graze close by", not that the cattle are penned. The horns are as the lead described the models (cattle swept up and back); the goats are only called horned, because the billy's horns are longer and sweep back over the neck (`goat` in `tools/blender/models_animals.py`, the review's correction); the cattle's hanging ears are left out. Wattle fences are not named, as the lead asked, since none is drawn today. Genesis 4:2 and 4:20 are cited, not told again: Abel's work is told in `worship.topic.abel` and Genesis 4:20 in `note.assumption.tents`, to which the entry points, so each verse keeps one wording. The entry says only that the account speaks of herders before the Flood and names Abel among them; "herders" / „Hirten“ covers Abel's sheep (4:2) and the livestock of 4:20. "Before the Flood" / „vor der Sintflut“ is the place of Genesis 4 in the account, not a word of the verse. The German line was written from the German readings, not from the English one. „Pferch“ is the game's own word for the pen; the German *Insight* term for a sheepfold was not looked up.

### 2026-12-15: the seasons note and „Flut“ (decisions 243 to 247, the maintainer's answers of the same day), `content` agent

The pages are in `docs/history-notes.md`, B5 (Pages read, with a third round); each was read once or twice with the same fetch tool, asking narrow questions, and no text of the pages is recorded here.

- `note.assumption.seasons` (reworded; open question 37 answered "Narrow it"): names the game's assumptions (four seasons with farming names, one harvest a year, a time without field work after it) and says that the account doesn't describe the seasons or the weather before the Flood. It tells no verse.
- **„Flut“ in the game's own German** (the maintainer's words: In German call it "Flut"; with a link to the German *Geh mutig deinen Weg mit Gott*, chapter 2, whose running text says „Flut“ throughout, with „Sintflut“ only in its study questions; read on the page by the lead on 2026-12-15). The German Study Edition's verse text has „Flut“ in 1. Mose 7:7, 17 and „Sintflut“ in 1. Mose 10:1, 32 and Matthäus 24:38, 39 (read 2026-12-15; 1. Mose 7 and Matthäus 24 also read on the page by the lead the same day). The one word „Sintflut“ became „Flut“, and nothing else in the sentence, in: `failure.member_in_danger`, `note.account.animals` (it tells 1. Mose 7:1-4, 10, whose German has „Flut“), `note.assumption.seasons`, `note.assumption.weapons`, `note.assumption.tents`, `note.assumption.pens_herds`, `note.assumption.music`. Five of these were cleared and are `needs-check` again. **Kept „Sintflut“, because the line tells Matthäus 24:38, 39, whose German verse text has it:** `note.assumption.settlement_people`, `note.assumption.trade` (the lead's reading of the answer: a text that tells a verse keeps the verse's word, as „Hausgemeinschaft“ stays where a text tells Hebräer 11:7). The notes above for `note.assumption.tents`, `.music` and `.pens_herds` (2026-12-05, 2026-12-07, 2026-12-14) quote their German as it stood then; the entries now say „vor der Flut“.
- `docs/glossary.md` gave „Sintflut“ as confirmed from 1. Mose 7; read on 2026-12-15, 1. Mose 7 has „Flut“, and „Sintflut“ stands in 1. Mose 10 and Matthäus 24. The lead corrected the row the same day.
