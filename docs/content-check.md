# Content check

Every text in the game that tells or refers to scripture or history, for Marco to check by hand on wol.jw.org. Until an item is cleared here, the game shows it with a "not yet checked" mark.

**How to clear an item:** check the English and the German text against the reference on wol.jw.org, then change `[ ]` to `[x]` on its line. Leave the rest of the line as it is. If the text changes later, `npm run content:sync` sets the item back to `[ ]`.

**What an agent may do here:** add items, and add what it read under "Looked up". An agent never sets `[x]`.

Line format: `- [ ] \`id\` · kind · references · en:fingerprint · de:fingerprint`

## Open questions for Marco

These are points an agent could not settle. They are not content items. Each is explained, with the pages that were read, in `docs/history-notes.md` under "Questions for the maintainer".

1. **Name of the first build stage.** The sources describe a chest-like vessel with a flat bottom and no keel. Working name: "hull frame" / „Rumpfrahmen“.
2. **Names of the four season turns.** Working names are farming names (sowing, growing, harvest, and a fourth). No cold, snow or falling rain is shown.
3. **German failure message.** The German Genesis 6:22 has no form of „gebieten“. Proposal: „Noch nicht genau so, wie Gott es gesagt hat“.
4. **The window on the design screen.** Genesis 6:16 has two readings; the option "cubits below the top" follows one of them.
5. **Building time.** "Likely 40 to 50 years remained" rather than "the building took 40 to 50 years"?
6. **Tools.** Metal-headed axes and adzes, plainly drawn, labelled as an assumption? Saws are not mentioned in anything read.
7. **Boiling tar.** Keep it as a labelled game assumption?
8. **"Entrance" and "door".** Use "entrance" / „Eingang“ where the game refers to the commission?

Added by the `content` agent on 2026-12-05, with the tier 1 texts. Details are under "Looked up" below.

9. **Seasons before the Flood.** Settled by decision 21: farming names; no text mentions cold, snow, frost or falling rain.
10. **Genesis 6:19, "bring".** Settled by decision 23: `instruction.animals` now tells both verbs, bring (6:19) and go in (6:20), in each language from its own page.
11. **One wording per verse.** Settled by decision 26: the notes entries for Genesis 6:14-21 list the instruction keys and keep a key of their own only for what they add.
12. **German deck names.** Settled by decision 27: by position, as drafted.
13. **Window label.** Settled by decision 19: the label now says the window and cubits only ("Window for light, in cubits" / „Lichtöffnung in Ellen“).
14. **Resource names.** Settled by decisions 28 and 29: „Teer (roh)“ / „Teer (gekocht)“; "Ark stores" / „Archenvorrat“.
15. **`failure.member_in_danger`.** Settled by decision 24: the line states what 1 Peter 3:20 says, then the game rule.
16. **`event.lamech_death`.** Settled by decision 25: the age stays.
17. **Singular cubit.** Accepted: `design.unit.cubit` stays.

Added by the `content` agent on 2026-12-05, after the paraphrase audit:

18. **Names longer than five words.** The tree in Genesis 2 (`worship.topic.garden`) and "the sons of the true God" in Genesis 6:4 (`note.account.violence`) are kept as names, although each is a run of five to eight words of the verse. Acceptable as distinctive terms?
19. **Genesis 3:15 in German.** The page summary said twice that the serpent's offspring is plural and the woman's singular; the German line follows that. English "offspring" is neutral. Please check 1. Mose 3:15.
20. **Jude 14, 15.** The main text puts Jehovah's coming in the past tense. Both lines speak of "Jehovah's coming" / „vom Kommen Jehovas“ so as to set no tense. Acceptable?
21. **Same wording, separate keys.** 2 Peter 2:5 ("describes Noah as a preacher of righteousness") stands in `event.warn_reminder`, `note.account.preacher` and `note.assumption.warning_shown`; Genesis 6:11 ("the earth was full of violence") in four lines; 1 Peter 3:20 ("eight people came safely through the water in the ark") in two. The wording is now the same in each place, but the keys are not one key. Is that enough, or should these lines be built from a shared key?
22. **`response.ridicule`** cites Matthew 24:38, 39, which says the people took no note; ridicule is not in those verses. Keep the reference, or cite 2 Peter 2:5 only?
23. **"Household" in German.** `docs/glossary.md` lists Hausgemeinschaft (to confirm); the German texts say „Familie“ everywhere except where Hebräer 11:7 has „Hausgemeinschaft“. Keep? (The glossary also still lists Tubal-cain's German name as "to confirm"; 1. Mose 4:22 has „Tubal-Kain“, seen today. The `content` agent does not edit the glossary.)
24. **"Holy myriads" / „heilige Myriaden“** is the verse's term and rare for young players; the German footnote gives „Zehntausende“ as another rendering (the English footnote was not asked about). Keep, or add a few words?
25. **Inches and feet** are left out of the German `glossary.cubit` and `note.account.size`. Acceptable?

## Items

- [ ] `term.members` · term · Genesis 7:13 · en:39ed4de2 · de:7dfe8156
- [ ] `term.seasons` · term · - · en:086b87db · de:1e96325c
- [ ] `term.stages` · term · Genesis 6:14-16 · en:944cdccf · de:55edd589
- [ ] `term.design` · term · Genesis 6:14-16 · en:369364d1 · de:8f8fc634
- [ ] `term.resources` · term · Genesis 6:14, 21 · en:591fed81 · de:4dae6ada
- [ ] `term.glossary` · term · Genesis 6:14, 15 · en:c03e40ca · de:a30a0a04
- [ ] `event.commission` · event · Genesis 6:11, 13-18 · en:91c59fe2 · de:7f959818
- [ ] `instruction.reason` · instruction · Genesis 6:13, 17 · en:37f389cd · de:36aebd72
- [ ] `instruction.hull` · instruction · Genesis 6:14, 15 · en:0c140b5f · de:90a0506d
- [ ] `instruction.compartments` · instruction · Genesis 6:14 · en:d781b60a · de:52001c30
- [ ] `instruction.coating` · instruction · Genesis 6:14 · en:e528dfce · de:3026fb38
- [ ] `instruction.decks` · instruction · Genesis 6:16 · en:c3ff22b8 · de:c2676bea
- [ ] `instruction.window` · instruction · Genesis 6:16 · en:1fd62d84 · de:98d78160
- [ ] `instruction.door` · instruction · Genesis 6:16 · en:ac3e86e6 · de:418176ca
- [ ] `instruction.household` · instruction · Genesis 6:18 · en:76ef607d · de:0f2247fe
- [ ] `instruction.animals` · instruction · Genesis 6:19, 20 · en:e2a3c053 · de:6be84ecc
- [ ] `instruction.food` · instruction · Genesis 6:21 · en:a55d0abd · de:51e3f1a3
- [ ] `instruction.did_so` · instruction · Genesis 6:22 · en:f6bd0e95 · de:bb275cb9
- [ ] `failure.headline` · failure · Genesis 6:22 · en:611752bc · de:41df5df6
- [ ] `failure.food_out` · failure · Genesis 6:21 · en:05ad0e11 · de:036bacaa
- [ ] `failure.member_in_danger` · failure · Genesis 6:11; 1 Peter 3:20 · en:411ec398 · de:84591011
- [ ] `failure.design_mismatch` · failure · Genesis 6:14-16, 22 · en:a5248e70 · de:0d018e42
- [ ] `failure.unity_lost` · failure · - · en:f2e34b9f · de:5b6e77e7
- [ ] `event.nephilim_event_1` · event · Genesis 6:4, 11-13 · en:4032cc03 · de:2aa256c9
- [ ] `event.nephilim_event_2` · event · Genesis 6:4, 11-13 · en:82f45d96 · de:ecc98b1d
- [ ] `event.nephilim_event_3` · event · Genesis 6:4, 11-13 · en:b8695b99 · de:e3e051e2
- [ ] `event.nephilim_event_4` · event · Genesis 6:4, 11-13 · en:47062f98 · de:66de8c44
- [ ] `event.lamech_death` · event · Genesis 5:28-31 · en:75ad29b6 · de:c0ea1654
- [ ] `event.warn_reminder` · event · 2 Peter 2:5 · en:23209a6c · de:22acd6b0
- [ ] `event.settlement_ridicule` · event · - · en:29e723dc · de:ff0fed8d
- [ ] `event.disagreement` · event · - · en:65b8b8c7 · de:04e5075d
- [ ] `event.disagreement_resolved` · event · - · en:9e120a5b · de:1e4ff3b8
- [ ] `event.complete` · event · Genesis 6:22 · en:b10b74ed · de:c2593647
- [ ] `response.ridicule` · response · Matthew 24:38, 39; 2 Peter 2:5 · en:b3262730 · de:044f3325
- [ ] `response.indifference` · response · Matthew 24:38, 39; 2 Peter 2:5 · en:5a4327fb · de:d3473eaf
- [ ] `worship.formats` · worship · - · en:56b80379 · de:17e301e3
- [ ] `worship.topic.creation` · worship · Genesis 1 · en:39858a38 · de:b6aa7a19
- [ ] `worship.topic.garden` · worship · Genesis 2 · en:6065614c · de:17adae4d
- [ ] `worship.topic.promise` · worship · Genesis 3:14, 15 · en:fe3a6a7b · de:c219b9d3
- [ ] `worship.topic.abel` · worship · Genesis 4:2-10 · en:41522d86 · de:b7706d53
- [ ] `worship.topic.enoch` · worship · Genesis 5:21-24; Jude 14, 15 · en:d053553c · de:3b027830
- [ ] `worship.topic.ark_instructions` · worship · Genesis 6:14-22 · en:5773e5e7 · de:69099ef9
- [ ] `worship.prayer` · worship · - · en:f633ea86 · de:8c42551c
- [ ] `worship.prepare.ridicule` · worship · - · en:c1b4e348 · de:bbe9f25d
- [ ] `worship.prepare.violence` · worship · - · en:af72ea4e · de:a6cc1b59
- [ ] `note.intro` · note · - · en:5fdb0559 · de:d41929fb
- [ ] `note.independent` · note · - · en:e1ab6891 · de:05ad721b
- [ ] `note.account.violence` · note · Genesis 6:4, 11-13 · en:80005ed2 · de:bedb153f
- [ ] `note.account.commission` · note · Genesis 6:18 · en:8757c7e3 · de:312a2acc
- [ ] `note.account.size` · note · Genesis 6:14, 15 · en:c1e307a6 · de:9dc3b376
- [ ] `note.account.materials` · note · Genesis 6:14 · en:7f26e63e · de:12cdfcc0
- [ ] `note.account.decks_window_door` · note · Genesis 6:16 · en:a9c741d7 · de:95c84770
- [ ] `note.account.food` · note · Genesis 6:21 · en:a55d0abd · de:51e3f1a3
- [ ] `note.account.animals` · note · Genesis 6:19, 20; Genesis 7:2, 3 · en:a851d891 · de:ce07a1b5
- [ ] `note.account.preacher` · note · 2 Peter 2:5; Hebrews 11:7 · en:dc4fdd27 · de:3df9fc41
- [ ] `note.account.eight` · note · 1 Peter 3:20; Genesis 7:13 · en:a854ec7e · de:01f37d92
- [ ] `note.assumption.map` · note · - · en:49a88ccf · de:ba26e1c6
- [ ] `note.assumption.seasons` · note · - · en:b62cd30b · de:2ea71d2c
- [ ] `note.assumption.tasks` · note · - · en:cfeaa60c · de:9dde1d2d
- [ ] `note.assumption.all_work` · note · - · en:5ec38dbb · de:df0644aa
- [ ] `note.assumption.skills` · note · - · en:dd68712d · de:99001e9f
- [ ] `note.assumption.amounts` · note · - · en:ddecd414 · de:8f1b30db
- [ ] `note.assumption.design_options` · note · - · en:907b1306 · de:e02af617
- [ ] `note.assumption.forest` · note · - · en:2df9803c · de:8e42230c
- [ ] `note.assumption.food` · note · Genesis 6:21 · en:e3910490 · de:59d5e5c5
- [ ] `note.assumption.unsafe_regions` · note · - · en:f9c1cf40 · de:67298cb4
- [ ] `note.assumption.violence_events` · note · Genesis 6:4, 11-13 · en:ea68d130 · de:443edb99
- [ ] `note.assumption.settlement_people` · note · - · en:445e2c8b · de:b98b2f8b
- [ ] `note.assumption.warning_shown` · note · 2 Peter 2:5 · en:14e8e894 · de:740e91de
- [ ] `note.assumption.warning_reminder` · note · - · en:a9b76b7d · de:f5091297
- [ ] `note.assumption.unity` · note · - · en:2de77d6d · de:2e618c60
- [ ] `note.assumption.family_worship` · note · - · en:550e3335 · de:68e59f8f
- [ ] `note.assumption.accounts_known` · note · - · en:05741eb4 · de:42b4a44b
- [ ] `note.assumption.disagreements` · note · - · en:f962a005 · de:ea00d380
- [ ] `note.assumption.lamech_timing` · note · Genesis 5:31 · en:365b1087 · de:2ab8daef
- [ ] `note.assumption.restart` · note · - · en:10e2e2c1 · de:b22f4239
- [ ] `note.assumption.tar_boiled` · note · Genesis 6:14 · en:f227e045 · de:f4b55a2a
- [ ] `note.assumption.tools` · note · Genesis 4:22 · en:37e6672a · de:ed428d34
- [ ] `note.assumption.clothing` · note · - · en:39abf537 · de:569e3420
- [ ] `note.assumption.tree` · note · Genesis 6:14 · en:6401a7b2 · de:8f5b68ef
- [ ] `note.assumption.roof_window` · note · Genesis 6:16 · en:8ca3c769 · de:512c09a6
- [ ] `note.assumption.building_time` · note · - · en:6ec6df3c · de:fe3ecd21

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
- `term.seasons`: no page; farming names as recommended in `docs/history-notes.md`, B5. See open question 9.
- `term.stages`, `term.design`: G6e, G6d (14-16). Doubts: open questions 12 and 13.
- `term.resources`: G6e, G6d (14, 21), I-Bit. *Insight* says bitumen in liquid form is called pitch; raw and prepared tar as two game states are an assumption (`note.assumption.tar_boiled`).
- `term.glossary`: G6e, G6d (footnotes on 14 and 15: the ark as a chest-like vessel, tar or pitch, a cubit of 44.5 cm); I-Res (tree not identified for certain); I-Bit (black or brownish, natural, waterproof). The German glossary lines rest on the German verse and footnotes; the German *Insight* articles were not opened (see "Not looked up").
- `event.commission`: G6e, G6d (11, 13-18); I-Noah for the sons being grown and married.
- `instruction.reason`: G6e, G6d (13, 17). The English verses have all flesh; the German summary gave Menschen in 6:12, 13 and a footnote on 6:17 with the literal all flesh. Each language follows its own verse. In both, the speaker is God, not Jehovah.
- `instruction.hull`, `.compartments`, `.coating`: G6e, G6d (14, 15).
- `instruction.decks`, `.window`, `.door`: G6e, G6d (16). English window: one cubit from the top; German: one Elle below the roof (Dach). The German verb for making the entrance was not seen.
- `instruction.household`: G6e, G6d (18). The German verb for the covenant was not seen; „einen Bund schließen“ is my wording. Please check.
- `instruction.animals`: G6e, G6d (19, 20). See open question 10.
- `instruction.food`: G6e, G6d (21).
- `instruction.did_so`: G6e, G6d (22). English: God had commanded; German: God had said (gesagt). Each language follows its own verse.
- `failure.headline`: G6e, G6d (22). German uses the first proposal of the glossary; open question 3 stands.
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
- Seasons: no page; `note.assumption.seasons` rests on `docs/history-notes.md`, B5.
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

**Where the tool's answer was unreliable:** AHeb11e first read (it found only study notes and no verse; a second read further down the page found the verse); AMt24e first read (same); A7d (it said the German list put the wife after the sons, which the sentence did not do); A3d (the number of the offspring: see open question 19); A6e (it said in one read that verse 19 has "bring" and in the next that verse 19 does not name Noah as the one who brings).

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
- `worship.topic.garden`: rewritten outcome first; adds the warning that eating from the tree meant death, whose absence changed the meaning; German no longer shares six words with 2:7 (A2e, A2d). The tree's name stays: open question 18.
- `worship.topic.promise`: rewritten; Jehovah God is again the one who makes them enemies; heel before head (A3e, A3d). Open question 19.
- `worship.topic.abel`: rewritten; 4:7 is now a question, as in both verses, and the German uses the verse's term for getting sin under control; a five-word run removed (A4e, A4d).
- `worship.topic.enoch`: rewritten; Jude 14, 15 no longer shares a run of five words, and no tense is set for the coming (A5e, A5d, AJude-e, AJude-d). Open question 20.
- `worship.topic.ark_instructions`: German last sentence reworded; „Tafeln des Bauplans“ was unclear.
- `note.account.violence`: rewritten in both languages with the same opening as the other lines on 6:11; German no longer shares six words with 6:4 (A6e, A6d). Open question 18.
- `note.account.materials`, `.size`, `.decks_window_door`, `.food`, `.animals`: now list the instruction keys (decision 26). Own keys kept only for the size in metres, the second reading of the window (both languages name both readings, decision 19) and Genesis 7:2, 3, rewritten with "take" as both verses have it (A7e, A7d). `note.account.materials.body` and `note.account.food.body` removed in both languages.
- `note.account.preacher`: rewritten in both languages; the draft followed 2 Peter 2:5 and Hebrews 11:7 clause by clause. English keeps "divine warning", German keeps „Ehrfurcht vor Gott“ and „Hausgemeinschaft“, as each verse has (AHeb11e, AHeb11d, A2Pe2e, A2Pe2d).
- `note.account.eight`: rewritten in both languages; the draft shared five words with 1 Peter 3:20 (A1Pe3e, A1Pe3d, A7e, A7d).
- `note.assumption.lamech_timing`: reworded in both languages to read in one pass.
- `note.assumption.tools`, `note.assumption.clothing`: name axes, adzes and mallets, and plain long clothing (decision 22); 4:22 told with Tubal-cain / Tubal-Kain as the maker (A4e, A4d).
- `note.assumption.roof_window`: the two readings moved to `note.account.decks_window_door`, so that the footnote has one wording.
- `response.ridicule`, `response.indifference`: no run of five words (AMt24e, AMt24d). Open question 22.
