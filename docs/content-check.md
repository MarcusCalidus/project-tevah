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

9. **Seasons before the Flood (open point).** What the seasons and the weather before the Flood were like is not settled by anything read (`docs/history-notes.md`, B5). No text describes cold, snow, frost or rain. The season names are farming names, and `note.assumption.seasons` says the account does not describe them.
10. **Genesis 6:19, "bring".** In both languages the verse says Noah is to bring two of each into the ark; 6:20 says they come to him. To keep the rule that nobody catches or collects animals, `instruction.animals` and `note.account.animals` leave the verb out and say the animals were to be with Noah in the ark and would come to him. Is that acceptable as "telling less", or should the verb stay?
11. **One wording per verse.** The notes entries `note.account.materials`, `.size`, `.decks_window_door`, `.food` and `.animals` tell Genesis 6:14-21 again, in other words than the instruction panels. CONTRIBUTING section 1 asks for one wording under one key. Should the notes view show the instruction keys for those verses instead?
12. **German deck names.** The German verse names the decks by position (unteres, mittleres, oberes). With a design of two decks the second is still „Mittleres Deck“, and with four the extra one is „Viertes Deck“ above the „Oberes Deck“. English numbers them and has no such problem. Keep, or use numbered German names for the stages?
13. **Window label.** `design.window_gap.label` follows each verse's own wording: English "from the top", German „Abstand zum Dach“ (the German verse measures from the roof, Dach). It claims no more than the verse, but it still reads as the first of the two readings.
14. **Resource names.** "Prepared tar" / „Streichteer“ (a compound so that it reads in every case; not a common German word) and "Ark stores" / „Archenvorrat“. The tier 1 rules call the second "voyage stores"; *Insight* says the ark did not need to travel, so "voyage" was avoided.
15. **`failure.member_in_danger`** cites 1 Peter 3:20 for the point that all eight had to come through. Is that use of the verse acceptable?
16. **`event.lamech_death`** gives Lamech's age at death (777, Genesis 5:31). It names no number of years before the Flood. Keep the age?
17. **Singular cubit.** `design.unit.cubit` ("{count} cubit") was added next to `design.unit.cubits`, because the window options include 1.

## Items

- [ ] `term.members` · term · Genesis 7:13 · en:39ed4de2 · de:7dfe8156
- [ ] `term.seasons` · term · - · en:086b87db · de:1e96325c
- [ ] `term.stages` · term · Genesis 6:14-16 · en:944cdccf · de:55edd589
- [ ] `term.design` · term · Genesis 6:14-16 · en:b0573ab2 · de:20a3acf6
- [ ] `term.resources` · term · Genesis 6:14, 21 · en:591fed81 · de:6456325d
- [ ] `term.glossary` · term · Genesis 6:14, 15 · en:c03e40ca · de:e5fe07fa
- [ ] `event.commission` · event · Genesis 6:11, 13-18 · en:91c59fe2 · de:7f959818
- [ ] `instruction.reason` · instruction · Genesis 6:13, 17 · en:b178abec · de:04249e6b
- [ ] `instruction.hull` · instruction · Genesis 6:14, 15 · en:0c140b5f · de:90a0506d
- [ ] `instruction.compartments` · instruction · Genesis 6:14 · en:d781b60a · de:52001c30
- [ ] `instruction.coating` · instruction · Genesis 6:14 · en:e528dfce · de:f123ad2a
- [ ] `instruction.decks` · instruction · Genesis 6:16 · en:c3ff22b8 · de:b6b353ce
- [ ] `instruction.window` · instruction · Genesis 6:16 · en:82d48435 · de:28870aee
- [ ] `instruction.door` · instruction · Genesis 6:16 · en:ac3e86e6 · de:b7262518
- [ ] `instruction.household` · instruction · Genesis 6:18 · en:e8839920 · de:09db73b5
- [ ] `instruction.animals` · instruction · Genesis 6:19, 20 · en:36425771 · de:c995656f
- [ ] `instruction.food` · instruction · Genesis 6:21 · en:0dc2fa81 · de:e99ddba4
- [ ] `instruction.did_so` · instruction · Genesis 6:22 · en:f6bd0e95 · de:3e55012e
- [ ] `failure.headline` · failure · Genesis 6:22 · en:611752bc · de:41df5df6
- [ ] `failure.food_out` · failure · Genesis 6:21 · en:05ad0e11 · de:036bacaa
- [ ] `failure.member_in_danger` · failure · Genesis 6:11; 1 Peter 3:20 · en:163845e0 · de:055c51a7
- [ ] `failure.design_mismatch` · failure · Genesis 6:14-16, 22 · en:a5248e70 · de:0d018e42
- [ ] `failure.unity_lost` · failure · - · en:f2e34b9f · de:5b6e77e7
- [ ] `event.nephilim_event_1` · event · Genesis 6:4, 11-13 · en:4032cc03 · de:2aa256c9
- [ ] `event.nephilim_event_2` · event · Genesis 6:4, 11-13 · en:82f45d96 · de:ecc98b1d
- [ ] `event.nephilim_event_3` · event · Genesis 6:4, 11-13 · en:b8695b99 · de:e3e051e2
- [ ] `event.nephilim_event_4` · event · Genesis 6:4, 11-13 · en:47062f98 · de:66de8c44
- [ ] `event.lamech_death` · event · Genesis 5:28-31 · en:b7f88987 · de:d76fd7bc
- [ ] `event.warn_reminder` · event · 2 Peter 2:5 · en:fca390a9 · de:a2441ee7
- [ ] `event.settlement_ridicule` · event · - · en:29e723dc · de:ff0fed8d
- [ ] `event.disagreement` · event · - · en:65b8b8c7 · de:04e5075d
- [ ] `event.disagreement_resolved` · event · - · en:9e120a5b · de:1e4ff3b8
- [ ] `event.complete` · event · Genesis 6:22 · en:bd648535 · de:897ebd1e
- [ ] `response.ridicule` · response · Matthew 24:38, 39; 2 Peter 2:5 · en:b3262730 · de:044f3325
- [ ] `response.indifference` · response · Matthew 24:38, 39; 2 Peter 2:5 · en:5a4327fb · de:d3473eaf
- [ ] `worship.formats` · worship · - · en:56b80379 · de:17e301e3
- [ ] `worship.topic.creation` · worship · Genesis 1 · en:fa10661b · de:a38bb0eb
- [ ] `worship.topic.garden` · worship · Genesis 2 · en:bc2c4c47 · de:005f685d
- [ ] `worship.topic.promise` · worship · Genesis 3:14, 15 · en:c595dd4b · de:9756d87f
- [ ] `worship.topic.abel` · worship · Genesis 4:2-10 · en:9c8f4d02 · de:2203f1cf
- [ ] `worship.topic.enoch` · worship · Genesis 5:21-24; Jude 14, 15 · en:d7ce1a3d · de:7efbf312
- [ ] `worship.topic.ark_instructions` · worship · Genesis 6:14-22 · en:5773e5e7 · de:3cec5ada
- [ ] `worship.prayer` · worship · - · en:f633ea86 · de:8c42551c
- [ ] `worship.prepare.ridicule` · worship · - · en:c1b4e348 · de:bbe9f25d
- [ ] `worship.prepare.violence` · worship · - · en:af72ea4e · de:a6cc1b59
- [ ] `note.intro` · note · - · en:5fdb0559 · de:d41929fb
- [ ] `note.independent` · note · - · en:e1ab6891 · de:05ad721b
- [ ] `note.account.violence` · note · Genesis 6:4, 11-13 · en:9cbf5572 · de:ca5641ca
- [ ] `note.account.commission` · note · Genesis 6:18 · en:8757c7e3 · de:312a2acc
- [ ] `note.account.materials` · note · Genesis 6:14 · en:cb133c07 · de:01bbaa69
- [ ] `note.account.size` · note · Genesis 6:15 · en:96563b3b · de:1d07d5e0
- [ ] `note.account.decks_window_door` · note · Genesis 6:16 · en:9cedd39a · de:606a6551
- [ ] `note.account.food` · note · Genesis 6:21 · en:8e4695e8 · de:a829e826
- [ ] `note.account.animals` · note · Genesis 6:19, 20; Genesis 7:2, 3 · en:67434aba · de:338e7c9e
- [ ] `note.account.preacher` · note · 2 Peter 2:5; Hebrews 11:7 · en:79993485 · de:6be151b0
- [ ] `note.account.eight` · note · 1 Peter 3:20; Genesis 7:13 · en:0081de36 · de:218e9df0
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
- [ ] `note.assumption.warning_shown` · note · 2 Peter 2:5 · en:cb263cb7 · de:707e6ed1
- [ ] `note.assumption.warning_reminder` · note · - · en:a9b76b7d · de:f5091297
- [ ] `note.assumption.unity` · note · - · en:2de77d6d · de:2e618c60
- [ ] `note.assumption.family_worship` · note · - · en:550e3335 · de:68e59f8f
- [ ] `note.assumption.accounts_known` · note · - · en:05741eb4 · de:42b4a44b
- [ ] `note.assumption.disagreements` · note · - · en:f962a005 · de:ea00d380
- [ ] `note.assumption.lamech_timing` · note · Genesis 5:31 · en:0e8b12f7 · de:c9fccf23
- [ ] `note.assumption.restart` · note · - · en:10e2e2c1 · de:b22f4239
- [ ] `note.assumption.tar_boiled` · note · Genesis 6:14 · en:f227e045 · de:f4b55a2a
- [ ] `note.assumption.tools` · note · Genesis 4:22 · en:74e3affc · de:73ef9c66
- [ ] `note.assumption.clothing` · note · - · en:5b79a42a · de:dd081ac3
- [ ] `note.assumption.tree` · note · Genesis 6:14 · en:6401a7b2 · de:8f5b68ef
- [ ] `note.assumption.roof_window` · note · Genesis 6:16 · en:3729d73b · de:0a8097ad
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
