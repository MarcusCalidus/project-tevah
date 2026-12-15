# History notes

Facts that the art and the texts of Project Tevah depend on, looked up by the `content` agent on **2026-12-05**, each with the page it was read on. Everything is said in our own words; nothing from the pages is reproduced. The maintainer checks these notes by hand like any content item.

**How the pages were read.** Each page was opened once with a fetch tool that returns a summary made by a small language model, not the page itself. A summary can drop or blur a detail. Where a rendering looked shortened or doubtful, the point says so. Before a fact here goes into a game text, the maintainer or the `content` agent reads the passage on the page.

**Short names used below.** *Insight* is *Insight on the Scriptures*. "Study Edition" is the New World Translation of the Holy Scriptures (Study Edition), English, unless German is named.

## A. Every passage about Noah

Asked for by the maintainer ("Please take all Accounts of the bible about Noah into consideration", decision 45). Read by the `content` agent on 2026-12-05, 53 page reads, listed at the end of this section. The game's rules and texts were checked against it as they stood on that day (`docs/tier1-rules.md`, `src/lang/en/content.json`, `src/lang/de/content.json`). Reworked on the same day after a review, without opening the pages again, so that each entry states what the passage establishes instead of retelling it.

**How the passages were found.** (1) *Insight* "Noah" lists these references for Noah son of Lamech: Genesis 5:28-31; 6:1-5, 8, 9, 11-13, 17, 18, 22; 7:1-16, 24; 8:2-6, 10, 12-14, 18-22; 9:1-29; 10:1-32; 11:1-9; Isaiah 54:9; Ezekiel 14:14, 20; Matthew 24:37-39; Luke 17:27; Hebrews 11:7; 12:1; 1 Peter 3:20, 21; 2 Peter 2:5, 6; 3:5-7; Jude 6; and Genesis 1:28 for comparison. (2) The site's search could not be narrowed to Bible verses that name Noah (2,638 hits across all publications, with only a handful of verses shown); no concordance or Bible index of the Study Edition was found. (3) The marginal references: on Genesis 5:29 they lead to Genesis 3:17; 7:1; Ezekiel 14:14; Matthew 24:37; Hebrews 11:7; 1 Peter 3:20; 2 Peter 2:5. On Genesis 5:32 to Genesis 6:10; 10:2, 6, 21; 11:10; Luke 3:23, 36. On Genesis 6:9 to Genesis 7:1; Ezekiel 14:14; Hebrews 11:7; 2 Peter 2:5. On Genesis 6:3 to Genesis 7:4; 1 Peter 3:20; 2 Peter 3:9. (4) The brief's own list, and Genesis 6:1-4, Genesis 4:16-24 and Jude 14, 15, which set the scene. Not covered: Genesis 11:1-9 and Hebrews 12:1 (cited by *Insight*, but they do not name Noah), Luke 3:23-38 beyond verse 36, and 2 Peter 3:9.

**How to read the entries.** The verses are not retold here; each entry links to its chapter in both languages. An entry gives:

- the **facts the passage establishes** that the game depends on, in our own words and grouped by topic, each with its verse number; numbers, names and single terms are as the Study Edition has them;
- the **terms** each language uses: single words or terms of at most three words, and a description where the verse's phrase is longer;
- what is **not stated**, where that matters for the game;
- what follows **for the game**.

"Seen as verse" means the fetch tool had the verse text in front of it and answered narrow questions about it; it is still a small model's report, not the page. "Inference" marks a conclusion of ours. "Check on the page" marks a fact to read again before a text relies on it.

Links: English `https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/<book>/<chapter>`, German `https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/<book>/<chapter>`.

### A1. Genesis 4:16-24 (Cain's line), scene only

[English](https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/4) · [German](https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/4). Not read again for this section; C5 and B7 have it.

- **Sets up for the game:** a city; people who live in tents and keep livestock; music; tools of copper and iron forged before the Flood; Lamech's words about a killing. Noah is not named.
- **For the game.** As in C5 and B7.

### A2. Genesis 5:28-32. Seen as verse, both languages

[English](https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/5) · [German](https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/5)

- **Ages.** Lamech was 182 when Noah was born (v28) and 777 when he died (v31). Noah was past 500 when his three sons were born (v32).
- **Noah's name.** Lamech tied it to the ground under Jehovah's curse: this son, he said, would bring them relief from the hard work it cost them (v29). A footnote in both languages gives the probable meaning of the name: rest, or comfort.
- **Lamech's other children.** He had more sons and daughters, none of them named (v30).
- **Terms.** English: comfort (footnote: relief), ground, cursed; Jehovah. German: Erleichterung (footnote: Trost), Arbeit, Erdboden; „nachdem“ and „wurde Vater“ (v32); Sem, Ham, Japhet. Main text and footnote are the other way round in the two languages in v29. Whether the German v29 has „Jehova“ was not noted: check on the page. No study note.
- **Not stated.** That the three were born in one year, or were triplets: v32 gives only the age after which they were born (inference). Their order of birth (A10).
- **For the game.** `event.lamech_death.body` follows v28-31 and keeps "comfort" (English) and the idea of easing the work (German, „erleichtern“): agrees. Nothing in the game shows an age.

### A3. Genesis 6:1-8. Seen as verse; German terms for v3 and v8

[English](https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/6) · [German](https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/6)

- **The scene.** Angels (so the footnote explains the sons of the true God) took human wives; the sons born of those marriages are described by two terms, "mighty ones" and "men of fame"; the Nephilim belong to that time (v1, 2, 4). C2 has the rest.
- **Why the Flood.** Jehovah resolved to wipe out mankind together with the animals. What moved him was how bad people had become, even in their inclinations, and it hurt him (v5-7; footnotes: grieved, felt hurt).
- **The 120 years.** A span set by Jehovah (v3). The page has no note on what it measures; see question 3 under "Questions settled with particular care".
- **Noah the exception.** Jehovah looked on him with favor (v8).
- **Divine name.** Jehovah in v3, 5, 6, 7, 8; "the true God" in v2, 4.
- **Terms.** English: favor, mighty ones, men of fame, Nephilim. German: Gunst (v8), berühmte Männer, Nephilim. The footnotes on v3 in both languages explain the words for man and flesh (German: „der Mensch“, „sündigen Fleisch“).
- **For the game.** `note.account.violence.body` tells v4, v11, v12 and agrees. No game text tells v3 or v5-8. A text may say that Noah found favor with Jehovah (Genesis 6:8); it must say "Jehovah" there, not "God".

### A4. Genesis 6:9-12. Seen as verse; German terms for v9

[English](https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/6) · [German](https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/6)

- **Noah's standing.** v9 uses three terms for it: a walk with the true God; righteous; and faultless when set against the people of his own time.
- **His sons.** Shem, Ham and Japheth are named again (v10).
- **The state of the world.** As God saw it, violence was everywhere and the earth was ruined, because people everywhere had corrupted their way of life (v11, 12; footnote: flesh means people).
- **Divine name.** "The true God" in v9, 11; "God" in v12.
- **Terms.** English: righteous; faultless (footnote: blameless); contemporaries (footnote: generations); walked with; the true God. German: gerecht; „einwandfreies Leben“ (footnote: untadelig); for the contemporaries a phrase about the people of his time (footnote: Generationen); „ging mit“ (footnote: wandelte); wahren Gott.
- **For the game.** No game text describes Noah's character yet. Question 2 under "Questions settled with particular care" gives the terms a text may use, and the limits.

### A5. Genesis 6:13-22, the commission. Seen as verse, both languages

[English](https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/6) · [German](https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/6)

- **Speaker.** God, throughout and in both languages. The divine name does not occur in 6:13-22.
- **What is coming, and why.** A flood of waters that ends every living thing that breathes; the cause given is the violence with which people have filled the earth (v13, 17).
- **The vessel.**
  - Material: resinous wood, with tar on both sides, inside and out (v14).
  - Size in cubits: 300 long, 50 wide, 30 high (v15).
  - Inside: compartments (v14) and three decks, called lower, second and third (v16).
  - Openings: a window for light, measured one cubit from the top, and an entrance in the side (v16). B1 has the two readings of the window.
- **Who goes in.** Noah with his wife, his sons and their wives, under a covenant God makes with him (v18). The verse itself names the sons before Noah's wife.
- **The animals.** A male and a female of every kind, so that they stay alive with Noah; the groups named are flying creatures, domestic animals and creeping animals (v19, 20). Both directions are stated: Noah is to bring them in (v19), and they will come in to him (v20).
- **Food.** Every kind of food, gathered and taken along for Noah and for the animals (v21). Water is not mentioned.
- **Obedience.** Noah carried all of it out (v22).
- **Terms.** English: covenant; resinous wood; compartments; tar; cubit; window for light; entrance; lower, second and third deck; flying creatures; domestic animals; creeping animals; just so; commanded. German: Bund (v18); harzhaltiges Holz, Räume, Teer, Elle, Lichtöffnung, Eingang, unteres, mittleres und oberes Deck (see the glossary); „bringen“ (v19); „hineingehen“ (v20); „mitnehmen“ (v21, in the form „Nimm … mit“); „genau so“ and „gesagt hatte“ (v22). The German v18 names the same groups in the same order as the English: Söhne, Frau, Frauen der Söhne.
- **Not stated.** How long the work would take, who helped, where the ark was built, and how the animals would come.
- **For the game.** The instruction panels tell the same topics, each with its verse: the reason (v13, 17), wood and size (v14, 15), compartments (v14), tar (v14), decks (v16), window (v16), entrance (v16), who goes in (v18), animals (v19, 20), food (v21), and Noah's obedience (v22). **They keep the verses' order except within v14-16, where they follow the build stages:** the size comes before the compartments and the tar, and the decks before the window and the entrance. None of them tells anything from outside the commission. Two small points:
  - `instruction.household.body` (both languages) names the wife first; the verse names the sons first. The meaning is the same.
  - `instruction.did_so` tells v22 among the instructions at the start of the campaign. In the account v22 closes the commission, so the place fits; but the panel's title, "Just so", reads like an outcome before any work is done. `event.complete.body` tells v22 again at the end, where it fits best. Since decision 68 the panel is shown only when the ark is complete, and `event.complete` no longer tells the verse. See "What the game should change", item 5.

### A6. Genesis 7:1-10. Seen as verse; German terms

[English](https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/7) · [German](https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/7)

- **When.** Seven days before the rain (v4, 10). So this is a second set of instructions, not part of the commission (inference from v1-4 and v10).
- **Speaker.** Jehovah (v1, 5). In v9 the one who had commanded is called God.
- **Why Noah.** Jehovah gives Noah's righteousness as the reason; nobody else of that generation is counted righteous (v1).
- **Who.** Noah and his whole household (v1). They go in before the waters arrive (v7).
- **The animals.**
  - Clean animals and flying creatures: seven of each kind (footnote: or seven pairs), male and female (v2, 3).
  - Animals that are not clean: two (v2).
  - Purpose: offspring that survive on the earth (v3).
  - They come to Noah in pairs (v8, 9).
- **The rain.** Forty days and nights, to destroy all the life Jehovah had made (v4).
- **Noah's age.** 600 when the flood came (v6).
- **Obedience.** Noah obeyed Jehovah in everything (v5).
- **Terms.** English: household; righteous; generation; clean; commanded. German: „Hausgemeinschaft“, gerecht, Generation (v1); „nimm“ (v2); „aufgetragen“, with Jehova (v5); „paarweise“, with Gott (v9).
- **For the game.** Tier 1 ends before these instructions (decision 9). `note.account.animals.body` tells v2, 3 without saying when they were given; see "What the game should change", item 3. That Noah learned the time only seven days ahead agrees with the game having no countdown.

### A7. Genesis 7:11-24. Seen as verse; German terms

[English](https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/7) · [German](https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/7)

- **Date.** Noah's 600th year, 2nd month, 17th day (v11).
- **Where the water came from.** It broke out from beneath and poured from the sky; the rain lasted forty days and nights (v11, 12).
- **Going in.** On that day the eight went in, the three sons by name (v13), and the animals kept coming to Noah in pairs (v14-16). Jehovah then shut the door (v16).
- **Depth and duration.** The water stood 15 cubits above the mountains (v20) and stayed high for 150 days (v24).
- **Outcome.** All life on land died; only the people and animals in the ark survived (v21-23).
- **Divine name.** In v16 God is the one who had commanded, and Jehovah the one who shut the door.
- **Terms.** English: door (v16). German: Sem, Ham, Japhet (v13); „gingen“ (v15); Gott, Jehova, „Tür“ (v16).
- **Doubtful point.** A first summary of v16 had Noah's family as the ones that were male and female; the context and the German point to the animals. Check on the page before using v16.
- **For the game.** `note.account.eight.body` uses v13 and agrees. The animals go in to Noah throughout; nobody catches them (CONTRIBUTING section 1): agrees.

### A8. Genesis 8. Seen as verse, both languages

[English](https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/8) · [German](https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/8)

Only three points bear on the game. The rest of the chapter (the birds, the dates of the drying, leaving the ark, the altar and the offering) comes after tier 1; v21, 22 are in B5, and the dates in the table of question 4 below.

- **A window that opens.** Verse 6 mentions a window in the ark that could be opened, and names Noah as its maker. The word is "window" / „Fenster“, not the window for light of 6:16.
- **A covering.** Verse 13 shows that the ark had a covering that could be taken off (German: „Abdeckung“).
- **Where it came to rest.** The mountains of Ararat (v4).
- **For the game.** Tier 1 has none of this. For the ark's drawing: Noah had a window he could open, and the ark had a covering that could be taken off. Neither verse says what they looked like.

### A9. Genesis 9. Seen as verse, both languages

[English](https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/9) · [German](https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/9)

- **Food after the Flood.** From then on animals are food for people, with blood excluded (v3, 4). The verse sets this beside the green plants given earlier (v3).
- **The covenant.** No flood will ever again destroy all flesh; the rainbow is its sign (v11-13). God is the speaker throughout v1-17.
- **Noah's sons.** The whole earth was peopled from Shem, Ham and Japheth (v18, 19). The son who acted in v22, named there as Ham, is called the youngest in v24.
- **Noah after the Flood.** A farmer with a vineyard (v20); once drunk in his tent (v21); 350 more years, 950 in all (v28, 29). In the blessing of v26 Jehovah is called the God of Shem.
- **Terms.** German: Bund, Regenbogen, Zeichen; Ackerbau, Weingarten.
- **Not stated.** Whether people ate meat before the Flood.
- **For the game.** That plants were the food given before the Flood is our inference from v3. The game's food is grown in fields: agrees. Noah as a farmer after the Flood (v20) and Lamech's words about the ground (5:29) fit a household that farms (inference). Nothing of v20-27 belongs in tier 1.

### A10. Genesis 10:1, 21, 32. Seen as verse, both languages

[English](https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/10) · [German](https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/10)

- **No grandchildren before the Flood.** The sons of Shem, Ham and Japheth were born after it (v1; German: „nach der Sintflut“, „geboren“).
- **Which brother was the oldest is uncertain.** The verse can be read two ways, and the Study Edition gives both, one in the text and one in a footnote: one makes Japheth the oldest, the other makes Shem older than Japheth (v21). The German has the same pair („dem Ältesten“; footnote „ältere Bruder“).
- **The nations.** They spread from the families of Noah's sons after the Flood (v32).
- **For the game.** The household of eight adults with no children agrees (rules section 3). The account names the sons in the order Shem, Ham, Japheth; that order need not be the order of birth.

### A11. 1 Chronicles 1:1-4. Seen as verse, both languages

[English](https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/13/1) · [German](https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/13/1)

- **The line.** Ten names from Adam to Noah, then Noah's three sons. German spellings: Adam, Seth, Enosch, Kenan, Mahalalel, Jared, Henoch, Methusalah, Lamech, Noah, Sem, Ham, Japhet. German book name: „1. Chronika“. No footnote on 1:4.
- **For the game.** Nothing in the game; agrees with the spellings already in the glossary.

### A12. Isaiah 54:9, 10. Seen as verse, both languages

[English](https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/23/54) · [German](https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/23/54)

- **Noah's time as a pledge.** To assure Zion, Jehovah recalls what he swore in Noah's time: no second flood over the earth (v9). Jehovah is named in v10.
- **Terms.** German: „Zeit Noahs“, „geschworen“. No footnote.
- **For the game.** Nothing in tier 1.

### A13. Ezekiel 14:12-20. Seen as verse, both languages

[English](https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/26/14) · [German](https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/26/14)

- **Noah as an example.** He is named with Daniel and Job as righteous men (v14, 20).
- **The point Jehovah makes.** Righteousness rescues only the righteous person; in a land under his judgment, even these three could not have rescued a son or a daughter (v14, 20). The judgments listed are famine, wild beasts, the sword and pestilence.
- **Terms.** English: righteousness; themselves (footnote: their souls). German: Noah, Daniel, Hiob; Gerechtigkeit; „sich selbst“ (footnote: „Seele“); Söhne, Töchter.
- **For the game.** Noah stands in scripture as an example of righteousness. The passage is about Israel in Ezekiel's day and says nothing about Noah's own household (his sons were saved with him, Genesis 7:13). The German book name was not confirmed on the page (`Hesekiel` is in the address of the page read).

### A14. Matthew 24:37-39. Seen as verse, both languages (English page read in two parts)

[English](https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/40/24) · [German](https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/40/24)

- **The comparison.** Jesus likens his own future presence, as Son of man, to Noah's days (v37).
- **What people were busy with** in the time before Noah went into the ark: eating, drinking, marrying (said of men) and being given in marriage (said of women) (v38).
- **Their failing, and the end.** The Flood swept all of them away, and before it came they took no note (v39).
- **Not in v37-39:** buying, selling, planting, building (English and German checked).
- **Terms.** English: days of Noah; took no note. German: „Zeit Noahs“ in the text, footnote literally „Tage Noahs“ (v37); „nahmen keine Notiz“ (v39).
- **Study notes.** Those on v37, 38 explain the expression "the days of" someone as a span of years (pointing to Luke 17:28 for the same use) and comment on the words for Flood and ark. None on v39; its marginal references are Genesis 7:23 and 2 Peter 3:6.
- **For the game.** `response.indifference.*` (people busy with meals and weddings, paying no heed) agrees with v38, 39. The verses support indifference, not ridicule (question 8 below).

### A15. Luke 3:36. Seen as verse, both languages

[English](https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/42/3) · [German](https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/42/3)

- **Noah's place in Luke's genealogy.** Between Lamech, his father, and Shem, his son; a Cainan follows as son of Arpachshad (v36). A study note says some manuscripts lack that name, which Genesis does not have either.
- **Terms.** German: Kainan, Arpachschad, Sem, Noah, Lamech.
- **For the game.** Nothing.

### A16. Luke 17:26-30. Seen as verse, both languages

[English](https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/42/17) · [German](https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/42/17)

| Verse | Period | Activities named | End point |
| --- | --- | --- | --- |
| 26 | Noah's days, set beside the Son of man's days | none | none |
| 27 | Noah's days | eating, drinking, marrying (men), being given in marriage (women) | Noah's entry into the ark; the Flood destroys all |
| 28 | the days of Lot | eating, drinking, buying, selling, planting, building | (in v29) |
| 29 | Lot's days | none | Lot's departure from Sodom; fire and sulfur destroy all |
| 30 | the Son of man's revealing | none | like both periods |

- **Verse 27, on Noah's day, names eating, drinking and marrying only. Buying, selling, planting and building stand in verse 28, on Lot's day**, in both languages.
- **Linking words.** v28 opens with "Likewise" / „Und wie“. German v30: „Ebenso“; the Son of man is „offenbart“.
- **Study notes.** On v26, 27: the span-of-years sense of "the days of" someone, here applied to the Son of man's days as well; and the words Flood and ark, as on Matthew 24. **No study notes on v28-30**, only marginal references (Genesis 19:15, 24, 25; 1 Corinthians 1:7; 2 Thessalonians 1:7, 8). The German notes agree.
- **For the game.** See question 1. Decision 47 makes buying and selling in Noah's day a game assumption.

### A17. Hebrews 11:7. Seen as verse, both languages (English page read in three parts)

[English](https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/58/11) · [German](https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/58/11)

- **What the ark was for.** Saving Noah's household (v7).
- **What led him to build.** God had warned him about things nobody had yet seen (v7).
- **His motives, in the verse's terms.** Faith, and godly fear (v7).
- **What his faith brought about.** Two results are named: a judgment on the world of that time, and for Noah a righteousness that comes through faith; the verse's term for him is "heir" (v7).
- **Terms.** English: divine warning; faith; godly fear; household; condemned; heir of righteousness. German: „göttliche Warnung“; for the things not yet seen, a phrase about what could not yet be seen; Glauben; „Ehrfurcht vor Gott“; Arche; „Hausgemeinschaft“; Welt; „Erbe der Gerechtigkeit“; „aus dem Glauben“.
- **Study notes** (four); the points that matter for the game:
  - whether Noah had ever seen rain is left open, and the note compares Genesis 2:5, 6, a time long before him when a mist watered the ground and no rain had fallen;
  - godly fear here is reverence that shows in obeying, not terror;
  - the people around him must have known of the building, and so of the coming Flood, and did not act on it (the note cites 2 Peter 2:5; Matthew 24:38, 39);
  - heir: a standing as righteous with God, by faith.
- **Doubtful point.** A first summary reported the rain note as saying that rain may not have fallen before the Flood; a second, narrower reading gave the point above. Check the note on the page before using it.
- **For the game.** `note.account.preacher.body` tells v7 and agrees. The rain note supports decision 21 (no falling rain shown): the account does not say whether Noah had seen rain. "Household" is „Hausgemeinschaft“ here (glossary).

### A18. 1 Peter 3:18-21. Seen as verse, both languages

[English](https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/60/3) · [German](https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/60/3)

- **How many survived.** Eight souls (footnote: persons), in the ark, through the water (v20).
- **God's patience.** It lasted through the time of building (v20; footnote: literally, his patience was waiting).
- **The disobedient.** Those who disobeyed in Noah's day appear to be the spirits in prison of v19, to whom Christ preached. That is how the sentence reads (inference); the page does not say who they are.
- **Baptism** is presented as corresponding to this rescue (v21).
- **Not mentioned:** Noah's preaching.
- **Terms.** German: Geister, Gefängnis, ungehorsam, „Zeit Noahs“, „geduldig wartete“, acht Seelen (footnote: Personen).
- **Study notes.** None with text on v19, 20; only index headings (Nephilim, Sons of God, Prison) and marginal references to 2 Peter 2:4 and Jude 6.
- **For the game.** `failure.member_in_danger.body` and `note.account.eight.body` use v20 and agree. No text may use this verse for people disobeying Noah's warning.

### A19. 2 Peter 2:4-9. Seen as verse, both languages

[English](https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/61/2) · [German](https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/61/2)

- **Who survived the Flood.** Noah and seven others; the ungodly world of former times did not escape it (v5).
- **Noah's title.** Preacher of righteousness (v5).
- **The point of the passage.** Jehovah can rescue people devoted to him (v9). Noah and Lot are the examples (v5-8), set beside the angels who sinned and were put in Tartarus (v4).
- **Terms.** English: preacher of righteousness; seven others. German: „eine ehemalige Welt“, „Prediger der Gerechtigkeit“ (footnote: see the glossary), „mit sieben anderen“, „Flut“, „Welt gottloser Menschen“.
- **Study notes.** None on v5 in English. The Research Guide points to *Insight* "Preacher, Preaching" and "Herald".
- ***Insight* "Preacher, Preaching".** Two points. The word behind "preacher" belongs to the work of a herald who makes a public announcement. From Matthew 24:38, 39 the article reasons that Noah's message held a warning of destruction and a call to repent (hedged with "evidently"). It is silent on how, where, how often and to whom he preached.
- **For the game.** The reminder texts and `note.assumption.warning_shown.body` use v5 and agree. Under decision 48 any member of the household may warn; v5 names only Noah as preacher, and the texts keep calling him that.

### A20. 2 Peter 3:3-7. Seen as verse, both languages

[English](https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/61/3) · [German](https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/61/3)

- **Who the ridiculers are.** People of the last days, who scoff at the promise of Christ's presence (v3, 4). **They are not people of Noah's day.**
- **The Flood as precedent.** The ridiculers choose to ignore that water once overwhelmed and destroyed the world as it then was (v5, 6).
- **Terms.** German: „bewusst ignorieren“, Welt, „überflutet“, „vernichtet“.
- **For the game.** No text may cite 2 Peter 3:3 for the mockery of Noah.

### A21. Jude 6, 14, 15. Seen as verse, both languages

[English](https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/65/1) · [German](https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/65/1)

- **The angels.** For angels who abandoned their proper place, judgment is still to come; until then they are held in darkness (v6). The marginal references lead to Genesis 6:1-4 and 1 Peter 3:19, 20.
- **Enoch's prophecy.** Jude gives Enoch's place in Adam's line: number seven (v14). His subject is judgment by Jehovah on the ungodly for what they did and said, with holy myriads (footnote: tens of thousands) coming with him (v14, 15).
- **Not named:** Noah.
- **Terms.** German: Henoch, „ursprüngliche Stellung“, Wohnort, „heilige Myriaden“, Jehova; book: Judas.
- **For the game.** `worship.topic.enoch.body` agrees (Jehovah named in both languages).

### Questions settled with particular care

**1. Luke 17:26-30 and Matthew 24:37-39** (decided by the maintainer on 2026-12-05 as a game assumption, decision 47; laid out here so the record is complete)

- **What the verses name.** Seen as verses, in English and German. There are two lists:
  - **Noah's day** (Matthew 24:38; Luke 17:27): eating, drinking, marrying and being given in marriage. Matthew 24:39 adds that the people took no note.
  - **Lot's day** (Luke 17:28): eating, drinking, buying, selling, planting, building.
  - A linking word at the start of Luke 17:28 ("Likewise" / „Und wie“) joins the two periods, and verse 30 ties both to the Son of man's revealing. No study note carries the list of verse 28 over to Noah's day; Luke 17:28-30 has no study note at all.
- **What the publications say.**
  - *Insight* "Noah" (read twice): neither buying nor selling for Noah's day. It cites Luke 17:27 and Matthew 24:38, 39 in its part on Noah's drunkenness; two readings today reported a link to heavy drinking that blunted people to the warning. **This differs from C1**, where an earlier summary reported a link to everyday life. Check that part of the article on the page.
  - *Imitate Their Faith*, chapter 2 (the maintainer's page, below), paragraph 13: its examples of everyday life are eating, drinking and marrying. Its text has no trade, market, buying or selling, in English or German.
  - *Jesus—The Way, the Truth, the Life*, chapter 93: buying and selling appear there for Lot's day only. The chapter does not fault the activities themselves, which it says the families of Noah and Lot shared in part; the fault it names is ignoring God's will.
  - *The Watchtower*, December 15, 2006 ("Jehovah Will 'Cause Justice to Be Done'", paragraph 4) and February 1, 1988 ("Why You Should Be Interested", near the end): both treat the days of Noah and of Lot as one picture of people absorbed in ordinary life, buying and selling included, with Luke 17:26-30 as the reference. **They do not keep the two lists apart.**
  - The site's search (English, "Noah buying selling", 21 results) found no publication that names buying and selling for Noah's day alone. Six place them in Lot's day; three (1976, 1988, 2006) speak of both days together. The 1976 article was seen only as a search snippet.
- **For the game.** Buying and selling in Noah's day is the game's assumption (decision 47). A text **may** say that the game assumes trade, that Jesus compared the days of Noah and of Lot (Luke 17:26-30), that some publications speak of both periods together as times of everyday business, and that the video portrays trade in Noah's day (section D). A text **must not** say that Jesus named buying and selling for Noah's day, or cite Luke 17:27 or Matthew 24:38 for trade. The household's own dealings with the smith are not a fault in themselves: *Jesus—The Way*, chapter 93, says Noah's family did some of the everyday things too.

**2. Noah's character and standing**

- **Stated, by reference.**
  - Favor with Jehovah: Genesis 6:8.
  - Righteous: Genesis 6:9; in 7:1 as Jehovah's verdict on him within his generation.
  - Faultless, measured against his contemporaries: Genesis 6:9.
  - A walk with the true God: Genesis 6:9.
  - Obedient in everything: Genesis 6:22 (God); 7:5 (Jehovah).
  - An example of righteousness, with Daniel and Job: Ezekiel 14:14, 20.
  - Faith, godly fear, the world condemned, heir of righteousness: Hebrews 11:7.
  - Preacher of righteousness: 2 Peter 2:5.
  - After the Flood, drunk once: Genesis 9:21.
- **The game may** use these terms with their references, keep the divine name where the verse has it (6:8 and 7:1 have Jehovah; 6:9 has the true God), and show him obeying in detail. **It must not** call him sinless or perfect (faultless is said in comparison with the people of his time), invent words of his that a verse does not give, or show him unsure of the commission (Hebrews 11:7: faith). The game has no line of Noah's speech today: agrees.

**3. The 120 years (Genesis 6:3)**

- **The verse.** Jehovah sets 120 years. The page has no note on it; the marginal references are Genesis 7:4; 1 Peter 3:20; 2 Peter 3:9.
- ***Insight* "Noah".** It takes the 120 years as a deadline for that world, set by God, not as a limit on a person's age. It dates Japheth's birth some 20 years after the decree and Shem's about two years after his, and reasons that the ark commission came once the sons were grown and married, likely 40 to 50 years before the Flood. It gives no age of Noah at the decree.
- ***Imitate Their Faith*, chapter 2.** Two separate points: the 120 years as Jehovah's decision to end that society (paragraph 6), and a building time of decades, perhaps 40 to 50 years (paragraph 12, hedged). It does not connect them.
- **Inference.** The Flood came in Noah's 600th year, so the decree fell about his 480th year, and Japheth was born when Noah was about 500 (Genesis 5:32).
- **For the game.** Decision 49 replaces decision 20: the game says that no verse gives the building time and that the publications speak of perhaps 40 to 50 years. That follows *Imitate Their Faith*. *Insight* reasons differently: it speaks of the time that was left when the commission came (some 40 to 50 years), which is not a statement about how long the building took. The video says more than 40 years (section D). `note.assumption.building_time` still gives *Insight*'s reading: "What the game should change", item 7.

**4. Noah's age**

| Point | Age | Reference |
| --- | --- | --- |
| Sons born | after 500 | Genesis 5:32 |
| Decree of 120 years | about 480 (inference from Genesis 6:3; 7:6 and *Insight*) | |
| Commission | not stated; about 550 to 560 by *Insight*'s reckoning of 40 to 50 years left (inference) | |
| Lamech dies | 595 (inference, C3) | Genesis 5:30, 31 |
| Flood begins | 600; 600th year, 2nd month, 17th day | Genesis 7:6, 11 |
| Earth drained | 601st year, 1st month, 1st day | Genesis 8:13 |
| After the Flood | lived 350 more years | Genesis 9:28 |
| Death | 950 | Genesis 9:29 |

- **For the game.** The game shows no age. Lamech's age of 777 is in `event.lamech_death.body`; with no years named before the Flood, nothing contradicts the table. One point to know: Lamech died about five years before the Flood (C3), so a player who finishes the ark fast hears of his death earlier, in story time, than the account allows by inference. `note.assumption.lamech_timing` already labels the moment as a game assumption.

**5. What Noah was told, and when**

- **At the commission** (Genesis 6:13-21; the speaker is God): the reason; the ark and its parts; the flood; the covenant and who goes in; the animals, two of every kind; the food. Noah did all of it (6:22).
- **Seven days before the Flood** (Genesis 7:1-4; the speaker is Jehovah): the household is to go in; seven of each kind for the clean animals and the flying creatures, two for the others; rain for forty days and nights, starting in seven days. Noah did all of it (7:5).
- **For the game.** The instruction panels tell only 6:13-22: right. The notes view entry on the animals tells 7:2, 3 without its time: change item 3.

**6. Who was in the household, each time it is listed**

- **The lists.** Full lists: Genesis 6:18; 7:7, 13; 8:16, 18. As one word: Genesis 7:1 and Hebrews 11:7 (household). As a number: 1 Peter 3:20 (eight); 2 Peter 2:5 (Noah and seven others). Every full list has the same four groups: Noah, his wife, his sons and the sons' wives. Only Genesis 7:13 names the sons, and none names a wife. Most lists put the sons before Noah's wife; Genesis 8:16 puts the wife first.
- **Others.** Genesis 9:1, 8 address Noah and his sons only; 9:18 speaks of the sons who came out of the ark. Genesis 10:1: the sons had sons only after the Flood.
- **For the game.** Eight adults, no children, the wives by role only: agrees everywhere.

**7. The animals and the food**

- **The animals.** Noah is to bring them in (6:19), and they will go in to him (6:20). Seven days before the Flood, Jehovah sets the number for the clean animals and the flying creatures at seven (7:2, 3). They went in to Noah in pairs (7:8, 9) and kept coming (7:14-16).
- **The food.** Noah is to take food for himself and for the animals (6:21).
- **Not stated.** How the food was grown, gathered or stored; when it was put into the ark; that water was taken.
- **For the game.** Decision 23 (the panel tells both verbs) matches 6:19, 20. The game has no animal phase in tier 1 and no order that catches or gathers animals: agrees. The ark stores stand for 6:21, and for water as well as a game assumption (decision 50). That food goes into the ark only once the compartments are built (decision 51) is a game rule; no verse says when the food was stored. Both need a line in the notes view: change item 8.

**8. Preaching and the people's response**

- **Stated.** Noah was a preacher of righteousness (2 Peter 2:5); by his faith he condemned the world (Hebrews 11:7); the people took no note until the Flood, busy with eating, drinking and marrying (Matthew 24:38, 39; Luke 17:27).
- **Not stated in any verse read:** how he preached, where, how often, to whom, what he said, whether his family preached too, and **that anyone mocked him**. The ridiculers of 2 Peter 3:3 belong to the last days.
- **Where mockery comes from.** The publications and the video. *Imitate Their Faith*, chapter 2, pictures the neighbours' reaction with hedges throughout: ridicule or indifference from most, possibly threats against Noah and attempts to damage the work. The video shows people calling the family fools (section D).
- **For the game.** Indifference is supported by Matthew 24:39. Ridicule is a portrayal in the publications, not a verse. Rules section 17, item 13, and the unity table now say so (decision of 2026-12-05, findings after reading every passage); rules section 13 still says that the concept cites Matthew 24:38, 39 for both responses. Change item 2.

**9. The game's assumptions against the passages** (rules section 17, and the notes view)

| Item (section 17) | Passages that bear on it | Verdict |
| --- | --- | --- |
| 1 Map; where the ark was built | none says | agrees |
| 2 Seasons | Hebrews 11:7 study note (whether Noah had seen rain is not stated); Genesis 8:22 | agrees with decision 21 |
| 3 Tools, tasks | *Imitate Their Faith* ch. 2 names felling, hauling, hewing, joining (publication, not verse) | agrees; still an assumption |
| 4 Everyone does every work | *Insight* "Noah" and *Imitate Their Faith* ch. 2: the whole family worked; the latter says the women perhaps made the ark fit to live in (hedged) | agrees |
| 9 Food | Genesis 6:21 (food); Genesis 9:3 suggests that plants were the food before the Flood (inference, A9) | agrees; water is part of the ark stores as an assumption (decision 50); storing waits for the compartments (decision 51) |
| 11 Violence events | Genesis 6:4, 11-13 | agrees (C2) |
| 12 People of the settlements | Matthew 24:38, 39; Luke 17:27 | agrees for indifference; ridicule see change item 2 |
| 13 How the warning is shown | 2 Peter 2:5 names Noah; the video has the family warn | any member may warn (decision 48); labelled in rules section 17; the notes view texts still say only Noah (change item 6) |
| 16 Family worship | none records it | agrees as labelled |
| 19 Lamech's death | Genesis 5:30, 31: about five years before the Flood (inference) | labelled |
| 21 Boiling tar | *Imitate Their Faith* ch. 2, paragraph 1, mentions hot tar (check on the page) | still an assumption; a publication pictures it so |
| 26 Building time | *Insight*: 40 to 50 years likely left at the commission; *Imitate Their Faith*: the work took perhaps 40 to 50 years; video: more than 40 | "perhaps 40 to 50 years" (decision 49); the notes view text still to change (change item 7) |
| 29 Smith and trade | Luke 17:28 (Lot's day); decision 47; the video (section D) | rules item 29 names decision 47; the notes view has no entry yet (change item 1) |

### What the game should change

1. **Trade in Noah's day (decision 47).** Rules section 17, item 29, now names decision 47 but still says "the trade is invented" beside it, and the notes view has no entry for the smith yet. Add an entry that says, as a game assumption, that people bought and sold in Noah's time; that Jesus compared the days of Noah and of Lot (Luke 17:26-30); that **verse 27, on Noah's day, names eating, drinking and marrying, while verse 28, on Lot's day, names buying and selling**; and that the video portrays buying and selling in Noah's day (section D). The entry cites Luke 17:28 for trade and never Luke 17:27. **Done** for the text in content round 3 (`note.assumption.trade`); the wording of rules section 17, item 29, is the lead's.
2. **Ridicule is not in the verses.** Rules section 13 still says that the concept cites Matthew 24:38, 39 for "ridicule or indifference"; the verses support indifference only. Cite Matthew 24:39 for indifference, and say in `note.assumption.settlement_people` (or a new entry) that mockery is the game's assumption, following how the publications portray the response (*Imitate Their Faith*, chapter 2). Never cite 2 Peter 3:3 for it. **Done** for the texts in content round 3 (`response.*` without a verse for ridicule, `note.assumption.settlement_people`); rules section 13 is the lead's.
3. **`note.account.animals.body`** (both languages) tells Genesis 7:2, 3 without its time. Add that Jehovah said this seven days before the Flood (Genesis 7:1-4), so that it does not read as part of the commission. **Done** in content round 3.
4. **`instruction.household.body`** (both languages): optionally follow the verse's order (his sons, his wife, his sons' wives; Genesis 6:18). The meaning is already right.
5. **The title of `instruction.did_so`** ("Just so", both languages) reads like an outcome before any work is done. Either give the panel a title that marks it as the account's own close of the commission, or show it only at the end, where `event.complete.body` already tells Genesis 6:22. The maintainer decides. **Settled** by decision 68: the panel is shown only when the ark is complete, as the closing text of tier 1, and `event.complete.body` no longer tells the verse.
6. **Who warns (decision 48).** `note.assumption.warning_shown.body` still says that only Noah's visits are shown as warning, and `note.assumption.warning_reminder.body` that the reminder comes when Noah has not warned. Reword both for any member of the household, keep Noah as the preacher of righteousness (2 Peter 2:5), and say that the family's warning with him follows how the publications portray it (rules section 17, item 13). **Done** in content round 3, with `event.warn_reminder` too.
7. **Building time (decision 49).** `note.assumption.building_time.body` still gives *Insight*'s reading (40 or 50 years likely remained). Reword it: no verse gives the time; the publications speak of perhaps 40 to 50 years of building. **Done** in content round 3 (it names *Imitate Their Faith*).
8. **Ark stores (decisions 50 and 51).** `note.assumption.food.body` should say that the ark stores stand for food and water as a game assumption (Genesis 6:21 names food only), and that food can be stored in the ark only once the compartments are built, which is a game rule. If the ark stores get a description in the interface, it says the same. **Done** in content round 3, as two new entries (`note.assumption.stores_water`, `note.assumption.storing_late`) and `resource.stores.note`.
9. **Two doubtful readings** to check on the page before any text relies on them: Genesis 7:16 (whether "male and female" refers to the animals, A7) and the study note on Hebrews 11:7 about rain (A17). No game text cites either today.
10. **C1 of these notes** says *Insight* "Noah" ties Matthew 24:38, 39 to everyday life; today's two readings tie it to heavy drinking. Settle it on the page before a text cites *Insight* for it.

### Questions for the maintainer

Settled since these notes were first written: who warns (decision 48), the building time (decision 49), water (decision 50), and ridicule (the findings recorded with decisions 48 to 51: the verses are cited for indifference only, and ridicule is a labelled assumption).

1. **For tier 2, the animals.** The video shows the family leading the animals into the ark. Genesis 7:9, 15, 16 say that they went in to Noah, and CONTRIBUTING section 1 says that nobody catches, hunts or collects them. Whether members of the household may be shown leading them in is for the maintainer to decide when tier 2 is planned.

### Pages read for section A (2026-12-05)

- Study Edition, English (`https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/<book>/<chapter>`): Genesis 5 (two reads), 6 (two), 7 (two), 8, 9 (three), 10; 1 Chronicles 1 (13/1); Isaiah 54 (23/54); Ezekiel 14 (26/14); Matthew 24 (40/24, two reads, the second from offset 100,000); Luke 3 (42/3); Luke 17 (42/17); Hebrews 11 (58/11, three reads, one from offset 100,000); 1 Peter 3 (60/3); 2 Peter 2 (61/2); 2 Peter 3 (61/3); Jude (65/1).
- Study Edition, German (`https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/<book>/<chapter>`): 1. Mose 5, 6, 7, 8, 9, 10; 1. Chronika 1; Jesaja 54; Hesekiel 14; Matthäus 24 (from offset 100,000); Lukas 3; Lukas 17; Hebräer 11; 1. Petrus 3; 2. Petrus 2; 2. Petrus 3; Judas.
- *Insight* "Noah", https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Noah/ (two reads); *Insight* "Preacher, Preaching", https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Preacher-Preaching/.
- *Imitate Their Faith*, chapter 2: https://wol.jw.org/en/wol/d/r1/lp-e/1102013272 (two reads) and https://wol.jw.org/de/wol/d/r10/lp-x/1102013272 (one).
- *Jesus—The Way, the Truth, the Life*, chapter 93: https://wol.jw.org/en/wol/d/r1/lp-e/1102014693.
- *The Watchtower* December 15, 2006: https://wol.jw.org/en/wol/d/r1/lp-e/2006926; February 1, 1988: https://wol.jw.org/en/wol/d/r1/lp-e/1988088.
- Search: https://wol.jw.org/en/wol/s/r1/lp-e?q=Noah&p=sen&r=occ&st=b and https://wol.jw.org/en/wol/s/r1/lp-e?q=Noah+buying+selling&p=par&r=occ.
- Seen in the search only, not opened: *The Watchtower* 1976 (1976525), 1989 (1989442), 1980 (1980885), 1979 (1979364), 1951 (1951840), 1965 (1965726); *The Greatest Man* (1101991095).

No page was opened again for the rework of this section.

### The maintainer's page: *Imitate Their Faith*, chapter 2

The maintainer named https://wol.jw.org/en/wol/d/r1/lp-e/1102013272 as support for buying and selling, seen or inferred from an image on it. Read twice in English and once in German (*Ahmt ihren Glauben nach*, Kapitel 2).

- **What it is.** *Imitate Their Faith*, chapter 2, on Noah and his walk with the true God (pages 17-24). German title of the book: *Ahmt ihren Glauben nach*.
- **Everyday life.** The chapter describes a violent, ungodly world; its examples of what absorbed people are eating, drinking and marrying (paragraph 13; German: Essen, Trinken, Heiraten). **Its text does not speak of trade, markets, buying, selling, merchants or goods**, in English or German, nor in the captions as they came through.
- **Response to Noah** (paragraph 13, hedged throughout): ridicule or indifference from most people; possibly threats against Noah and attempts to damage the work; the neighbours thinking the family foolish.
- **The work.**
  - Who: Noah, his wife, his sons and the sons' wives.
  - How long: decades, perhaps 40 to 50 years (paragraph 12, hedged).
  - What: felling, hauling, hewing and joining, and tar (paragraphs 1, 10, 12); paragraph 1 mentions the tar as hot (German: „Pech“).
  - Roof and windows: described only with hedges ("likely", "evidently").
- **Wife and sons.** The sons' wives are described as women who put Jehovah first, who shared the work on the ark and perhaps saw to it that it could be lived in. The sons are said to have turned out well, their parents having shielded them from bad influences.
- **Captions** (text on the page, reported in our own words; the pictures were not seen): an opening picture of Noah with a tool; Noah and his wife shielding their children from bad influences; the family working together to carry out the commands; people ridiculing Noah and ignoring his message despite signs of God's blessing.
- **Result.** The text does not speak of trade. **The maintainer's observation rests on an illustration, which could not be seen.** Nothing of any picture is described here.

## B. Facts the drawings depend on

### B1. The ark's shape and parts

**Established**

- **Shape.** According to *Insight*, the ark was not built like a ship. It was a long box: straight sides, a level bottom, and corners that were probably square. Its job was to float and stay dry inside. Nobody had to sail or steer it, so a hull with curves and a sharp front end would have served no purpose. The Hebrew word is *tevah*; the Study Edition's footnote on Genesis 6:14 explains "ark" as a large vessel, literally a chest.
- **Keel, bow and stern.** The article does not use the word "keel" (English) or "Kiel" (German), nor stern or rudder. A keel is not addressed, and the shape it describes (flat bottom, no sharp bow) gives no reason for one.
- **Size.** 300 × 50 × 30 cubits (Genesis 6:15). The Study Edition's footnote gives a cubit of about 44.5 cm. With that cubit *Insight* gives about 133.5 × 22.3 × 13.4 m, a gross volume of about 40,000 m³ and a length six times the width. It mentions that a longer cubit is possible too. *Insight* "Deluge" also gives about 40,000 m³.
- **Decks.** Two inner floors made three decks, with a floor space of about 8,900 m² in all (*Insight* "Ark"). The verse names a lower, a second and a third deck (Genesis 6:16).
- **Compartments.** The verse has them (Genesis 6:14). The *Insight* article does not describe them. Their number, size and layout are not stated anywhere read.
- **Window.** The Hebrew word is *tsohar* (German Study Edition: *zóhar*). The Study Edition's footnote on Genesis 6:16, in both languages, gives two readings: an opening for light, or a roof sloping one cubit (read again on 2026-12-05: the footnote has no "about"). *Insight* says scholars differ: some connect the word with light, others with a roof. It names two possibilities for the one cubit: a gap for light, one cubit tall, along the top of the walls on every side (the article works out roughly 140 m² for it), or a roof whose middle line lies one cubit higher than its edges. Neither is stated as certain.
- **Roof.** *Insight* leaves the roof open: flat or slightly sloped; it mentions one scholar who pictures a slightly pitched roof from which water drains.
- **Door.** A door in the side, for loading and unloading (*Insight* "Ark"; Genesis 6:16, where the Study Edition says "entrance", German "Eingang"; Genesis 7:16 says "door", German "Tür").

**Not known or not stated:** the number and layout of the compartments, the roof's exact form, how the window was made, where on the side the door was, how the decks were reached, the construction method, and the exact length of the cubit used.

**For the game**

- The first build stage should not be called "keel and frame". Proposed neutral name: **"hull frame"**, German **„Rumpfrahmen“** (or "bottom and frame" / „Boden und Rahmen“). The id `frame` can stay. The drawing: a long flat-bottomed box with square corners, no keel, no pointed bow.
- The window option on the design screen (`window_gap`, "cubits below the top") assumes one of the two readings. Wording such as "the window, a cubit" fits both readings better than "one cubit below the top". This is for the maintainer to decide.

**Pages read**

- *Insight*, "Ark", English: https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Ark/ and the same article on wol.jw.org, https://wol.jw.org/en/wol/d/r1/lp-e/1200000367 (both 2026-12-05).
- *Einsichten über die Heilige Schrift*, „Arche“, German: https://wol.jw.org/de/wol/d/r10/lp-x/1200000367 (2026-12-05). German terms found there: kastenähnlich, flacher Boden, Bug, Decks, Lichtöffnung, Tür, Dach, Giebeldach, Zypresse, Teer, Pech, Elle. "Kiel" and "Heck" do not occur. **Doubtful rendering:** the summary said the German text ended after the first paragraph of the second entry, while the English article has four entries. The German page may have been rendered only in part; the terms above are still usable.
- Genesis 6, Study Edition, English and German (see C4).

### B2. Wood and tar

**Established**

- **Wood.** The verse names resinous wood (German: harzhaltiges Holz) (Genesis 6:14). *Insight* "Resinous Tree" says the Hebrew word is *gopher*, that the tree cannot be identified with certainty, that some link the name to the Hebrew word for tar because the words sound alike, and that the cypress is the tree most often suggested, because its wood lasts and does not rot easily. *Insight* "Ark" also mentions cypress as a suggestion.
- **Tar.** The verse says the ark was to be covered with tar inside and outside (Genesis 6:14). The footnote in both languages gives "pitch" / "Pech" as another rendering. *Insight* "Bitumen" describes bitumen as a dark mineral substance, asphalt, that occurs naturally; it gives the Hebrew word at Genesis 6:14 as *kopher*, tied to its use as a coating for woodwork, and says its waterproofing made it useful even before the Flood. It mentions bitumen pits in the Dead Sea region (Genesis 14:10) and its use as mortar at Babel (Genesis 11:3).

**Not known or not stated:** which tree it was; how the tar was gathered, prepared or applied (no page read says it was heated or boiled); how thick the coating was. *Insight* "Bitumen" refers to a separate article "Pitch", which was not read.

**For the game:** a tree drawn as a conifer of no particular species fits; the notes view says the species is unknown. Gathering tar at pits in the ground fits what *Insight* says about natural bitumen. **Boiling tar (the `tar_boiling` skill and the `boil_tar` task) is a game assumption** and needs a notes view entry.

**Pages read:** *Insight* "Resinous Tree", English, https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Resinous-Tree/; *Insight* "Bitumen", English, https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Bitumen/; Genesis 6:14 in both languages (2026-12-05).

### B3. Tools and metal before the Flood

**Established:** Genesis 4:22 names Tubal-cain, a descendant of Cain, in connection with copper and iron. *Insight* "Tubal-cain" says he made tools of copper and iron, and leaves open whether he invented such tools or was a leading craftsman of the trade. So metal tools existed in the world before the Flood.

**Not known or not stated:** which tools Noah's household used, whether they used metal tools at all, and anything about axes or saws. *Insight* "Tubal-cain" says nothing about building tools or about Noah. *Insight* "Noah" and "Ark" describe no tools or methods. No article on tools or on saws was read.

**For the game:** metal-headed axes and adzes do not contradict the sources and are plausible, because Genesis 4:22 places copper and iron tools before the Flood. Drawn plainly, without detail that suggests a later era, and labelled in the notes view as a game assumption (tier 1 rules, section 17, item 3). Saws are less certain: nothing read mentions them. Drawing rules in CONTRIBUTING section 3 (a tool head across its handle) still apply.

**Pages read:** Genesis 4, Study Edition, English, https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/4; *Insight* "Tubal-cain", English, https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Tubal-cain/ (2026-12-05). **Doubtful point:** the chapter summary gave only the metals named in 4:22, and the word "tools" came from the *Insight* summary. Read 4:22 on the page before writing about it.

### B4. Clothing

**Established:** *Insight* "Dress" says the first coverings were of fig leaves, sewn by Adam and Eve, and that they were then given clothing made from skins (Genesis 3:7, 21). It describes later Hebrew dress (an inner garment, a tunic, a large outer mantle, a girdle, wool and linen), which belongs to a much later time.

**Not stated:** the article says nothing about how people dressed in Noah's time or before the Flood. Its only Noah-related detail is after the Flood. **The sources read are silent on clothing before the Flood.**

**For the game:** plain long garments, as the task proposes. The notes view says that this is an assumption.

**Page read:** *Insight* "Dress", English, https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Dress/ (2026-12-05).

### B5. Seasons and weather before the Flood

First look by the `content` agent on 2026-12-05. **Read again in full on 2026-12-15**, asked for by the maintainer ("Investigate in JW Org literature how seasons manifested before the flood"), with the Study Edition's chapters, its study note on Hebrews 11:7, sixteen articles of *Insight*, two of *Aid to Bible Understanding*, and the older articles the library's search gave. The 2026-12-05 points still hold except where a point below says otherwise. Pages are listed at the end.

**Dating the publications.** The pages of *Insight*, *Aid to Bible Understanding* and the book *Good News to Make You Happy* show no year. *The Watchtower* and *Awake!* show their issue. Where an older and a newer source differ, the newer one is given the weight, and the Study Edition's own notes the most. **Aid and Insight** (looked up on 2026-12-15, after the maintainer asked): *The Watchtower* of 1 October 1971 reports that *Aid to Bible Understanding* was released at that year's assemblies, a work of about 1,700 pages that took seven years (a search snippet from *The Watchtower* of 1 September 1969 points to an earlier release of part of it; not opened). The Publications Index 1986-2026 lists *Insight on the Scriptures* among the releases at the "Divine Justice" District Conventions of 1988, and *The Watchtower* of 15 March 1989, pp. 10-11, presents it as a new Bible encyclopedia. By that article *Aid* is the older work that *Insight* grew out of: a large part of its material went into the new one, many parts were reworked, the scientific points too, and the new work is the larger (read on the page by the lead). No page read says in so many words that *Insight* replaced *Aid*; it is the later work, built on *Aid* and revised, and *Kingdom Ministry* still listed both in 1991 and 1992 (search snippets only). So in this section *Aid* stands for 1971 and *Insight* for 1988, and where they differ *Insight* has the weight.

**1. Rain before the Flood**

*Stated*

- **Genesis 2:5, 6** (read as verse, both languages): at a time before there was a man to work the ground, Jehovah God had not yet made it rain, no plant of the field had come up yet, and a mist (German *Dunst*) rose from the ground and watered it. Past tense, about that early time. No footnote and no study note on either verse in either language.
- **Genesis 7:4, 11, 12**: seven days ahead, rain for 40 days and 40 nights is announced; then the springs of the deep burst open, the floodgates of the heavens open, and the rain falls. No footnote or study note. The marginal reference of 7:4 points back to 2:5, a cross-reference only, with no comment.
- **Study Edition, study note on Hebrews 11:7** (the note on the things Noah had not yet seen; English, the current note). Read on 2026-12-15 three times: twice in the long chapter page, and once on the page that holds the study notes of Hebrews 11 alone, where the tool found the note whole (five sentences, not cut off); each of those reads was a fetch tool's summary; **the lead then read the note on the page itself, in a browser, on 2026-12-15, and found it as given here.** The note: the things Noah had not yet seen were the Flood and its waters. The note says without a hedge that the Bible **does not say whether Noah had ever seen rain**. It places the time of mist and no rain (Genesis 2:5, 6) long before Noah, and adds that a storm of 40 days and nights was beyond anything Noah could have pictured, whether or not he had seen rain. **This is the newest and most direct statement found, and it leaves the question open.** The German Study Edition has no study note on this verse yet: the maintainer's statement of 2026-12-15, which agrees with the German page read here. Where a German text of the game ever rests on this note, it tells the English note in the game's own German words (CONTRIBUTING section 1: told, never reproduced, and no translated run of its sentences).
- *Insight* "Rain": puts the time without rain early in the third creative day, calls the Flood account the first place where the Bible mentions rain falling, and does not say whether rain fell between that early time and the Flood. *Insight* "Mist": gives the Hebrew word and notes that some old translations take it as a spring of water instead; places the mist in the creative days; says nothing of how long it lasted or of the Flood. *Aid* "Rain" is the same in substance.

*Said by the publications to be not known:* whether Noah had seen rain (Hebrews 11:7 study note); how long the mist went on (not said anywhere read).

*Older view, not repeated in newer sources:* *Aid* "Cloud" says that there were apparently no rain clouds before the Flood, held back by a canopy of water (it cites Proverbs 8:28), and that their appearance after the Flood gave the rainbow its point. *Insight* "Cloud" no longer says any of this.

*Commonly assumed, found nowhere read:* that no rain at all fell until the Flood; that the people of Noah's day mocked him because they had never seen rain.

**2. Seasons before the Flood**

*Stated*

- **Genesis 1:14** (both languages): the lights in the sky are to mark seasons, days and years. The German Study Edition has *Zeiten* there (check on the page). No footnote on the word; no note says whether weather seasons or set times are meant. Marginal reference to Genesis 8:22.
- **Genesis 8:22** (read again in both languages on 2026-12-15): Jehovah is the speaker (8:21). The verse looks ahead from the Flood and names four pairs, among them sowing and harvest, and cold and heat; it promises that they go on for good. It says that they **continue**; it does not say that they begin. The German has the same four pairs. No footnote or study note; marginal references Genesis 1:14, Psalm 74:17, Ecclesiastes 1:4.
- *Insight* "Seasons": the lights mark the seasons (Genesis 1:14); the tilt of the earth's axis gives a yearly round of weather seasons; the seasons will not cease (Genesis 8:22). It does not say when the round began, and nothing about the time before the Flood.
- *Insight* "Year": the Creator set the earth's path and tilt so that years could be measured (Genesis 1:14-16; 8:22), and people counted years and months from the beginning. Noah evidently counted months of 30 days. The year of early times probably ran from autumn to autumn, a farming year that began with ploughing and sowing and closed with the last harvest; the article ties this, with a hedge, to people before and after the Flood in the region where they lived. It does not say when Noah's year began.
- *Insight* "Calendar": years counted from Adam on; by the Flood months of 30 days; nothing on seasons or climate before the Flood.
- *Insight* "Noah", "Perfection", "Harvest": they cite Genesis 8:22 as a promise that the round goes on, and say nothing about whether it existed before.
- *Insight* "Deluge", "Expanse", "Heaven", "Water": the waters above the expanse were held up from the second creative day until the Flood and supplied its water ("Water" treats this as beyond doubt; "Deluge" says the Bible does not explain how they were held up, and that the explanations offered are guesses). "Expanse" takes the expanse to be the atmosphere. **None of the four says anything about their effect on climate, seasons or temperature.** "Deluge" reports others' suggestion that these waters screened out radiation and adds that the Bible is silent on it.
- *The Watchtower*, 2011, March 15, "Prove Yourself Ready!": still speaks of a canopy of water that broke open at the Flood; nothing on climate, seasons or rain before it.

*Older view, not repeated in newer sources:* *The Watchtower*, 1963, December 15, Questions From Readers, says firmly that before the Flood the canopy gave the whole earth a mild, even climate like a hothouse, that this ended when the canopy fell, and that the seasons of Genesis 8:22 came out of that change. The same climate is described in *The Watchtower*, 1961, February 15, p. 119, and *Awake!*, 1972, April 8 (both found by search, snippets only, not opened), and in the book *Good News to Make You Happy*, chapter 9 (no year on the page; a greenhouse climate under the canopy, tropical or subtropical over much of the land, with no high mountains). **The newest dated publication found that says this is *The Watchtower* of 1 December 1976, p. 712** ("Insight on the News"; search snippet only, not opened); *Good News to Make You Happy* shows no year. The seven searches of the library (pages below) found nothing later that repeats it; the 2011 *Watchtower* above still speaks of the canopy but not of the climate. *Insight* (all the articles above) and the Study Edition's notes are silent on climate. This is the clearest case of an older statement that the newer sources do not repeat; it is not withdrawn anywhere read, only no longer said.

*Commonly assumed, found nowhere in the newer sources:* that there were no seasons, no summer and no winter before the Flood; that seasons began with the Flood.

**3. Snow, frost, ice and cold before the Flood**

*Stated:* nothing about the time before the Flood. *Insight* "Snow" is about snow in the land of Israel and in figures of speech, and says nothing about the Flood. *Insight* "Deluge" mentions in passing, among changes after the Flood, that the polar ice caps built up; it does not say whether there was ice or snow before. Genesis 8:22 names cold and heat after the Flood. No *Insight* article "Winter", "Summer", "Cold" or "Frost" exists at the addresses tried.

*Older view:* the mild, even climate of the 1961 to 1976 publications (point 2) implies no hard cold, but none of the pages opened says in words that there was no snow or frost.

*Commonly assumed, found nowhere read:* that there was no snow or frost before the Flood.

**4. Farming before the Flood and the year's round**

*Stated* (read as verse, English): Adam was put in the garden to work it and look after it (Genesis 2:15). After the sin the ground was cursed; food would come from it only by painful toil, with thorns and thistles and sweat (3:17-19), and Jehovah God sent Adam out to work the ground (3:23). Cain worked the ground and Abel kept sheep (4:2); some time later Cain brought produce of the ground to Jehovah (4:3; no footnote on the time phrase); the ground would no longer give Cain its yield (4:12; footnote: literally its power). Noah's name probably means rest or consolation (footnote on 5:29): his father Lamech hoped that this son would bring relief from their heavy labour on the ground that Jehovah had cursed (5:29; a footnote gives relief as another rendering of comfort). Once the household had left the ark, Noah took up farming, and one of the things he planted was a vineyard (9:18-20; read again on 2026-12-15). **None of these verses names a season, a harvest time, rain or weather.**

*Insight* "Agriculture" retells the same verses for the time before the Flood and describes a farming year only for Israel after the Exodus; there, a field left fallow is the sabbath year and the Jubilee of the Law, not a time of the year. *Insight* "Harvest" gives the harvest months of Israel (barley in spring, wheat after it, fruit into autumn) and nothing before the Flood. *Insight* "Year" (point 2) is the only page that links an autumn-to-autumn farming year with people before the Flood, and it hedges it.

*Not stated:* that Noah or his household farmed before the Flood (*Insight* "Noah" does not say it either); how often they harvested; whether there was a time of year without field work.

**5. The mist of Genesis 2:6**

*Stated:* a mist rose from the ground and watered it, in place of rain, at a time before man (Genesis 2:5, 6). *Insight* "Mist": the Hebrew word; some old translations take it as a spring, which would mean water coming up from under the ground. *Insight* "Rain" and the study note on Hebrews 11:7 place it early (the third creative day; long before Noah).

*Not stated anywhere read:* how long the mist lasted, or that it went on until the Flood.

**The maintainer's three assumptions, by these sources**

- *No rain before the Flood:* **not supported as a fact.** Genesis 2:5, 6 says it had not yet rained at an early stage before man. The current study note on Hebrews 11:7 says the Bible does not say whether Noah had ever seen rain. Not showing rain stays a sound choice for the game, because nothing shows that it rained either.
- *No snow:* **not stated anywhere read, either way.** Only the older publications' mild, even climate (1961 to 1976) points that way, and they do not name snow; the newer ones are silent.
- *No winter seasons:* **stated only in older publications** (*The Watchtower*, 1963: the seasons of Genesis 8:22 came with the Flood). The verse itself says these things will not cease, not that they begin; *Insight* "Seasons" and "Year" tie the seasons to the earth's tilt and to Genesis 1:14 without dating their start; the Study Edition's notes are silent. Weak by today's sources.

**Recommendation to the maintainer (the decision is the maintainer's)**

- **Keep the four farming names** (`season.sowing` Sowing / Aussaat, `season.growing` Growing / Wachstum, `season.harvest` Harvest / Ernte, `season.fallow` Fallow / Brache), and keep showing no cold, snow, frost or falling rain (decision 21). Farming names rest on the one pair the account itself names in a year's round (sowing and harvest, Genesis 8:22), take no side on the climate, and avoid "winter", which the older publications deny for that time and the newer leave open.
- **"Fallow" / „Brache“ is the weakest of the four.** Nothing read speaks against it, but nothing supports a time of year without field work before the Flood either, and in the publications read a fallow field belongs to the sabbath year of the Law, not to a season. Its order (sowing, growing, harvest, then a time without field work) matches the autumn-to-autumn farming year that *Insight* "Year" describes, with a hedge, for early people. It can stand if the notes view labels it. A name that claims less, if wanted: "After harvest" / „Nach der Ernte“ (not looked up; a suggestion only).
- **One harvest a year and a time without field work are game assumptions.** Label them in the notes view.
- **`note.assumption.seasons.body` should be narrowed.** Its second sentence, as it stood (the account does not describe the seasons or the weather of Noah's time), claimed too much: the rain of the Flood (Genesis 7:12) falls in Noah's time, and Genesis 8:22 speaks of the seasons after it, which Noah lived through. Open question 37 of `docs/content-check.md` asked the maintainer whether to narrow it to the time before the Flood; the answer was his (below).
- **Nothing the game shows or says today was found to go against these sources.** The rule of no falling rain stays a choice, not a fact the game may state: no text should say that it never rained before the Flood, that there was no winter, or that the climate was mild everywhere. No current text says any of this (`src/lang/en/*.json` and `src/lang/de/*.json` searched for rain, cold, winter, snow, frost, climate, weather and their German words on 2026-12-15).

**Decided by the maintainer on 2026-12-15** (question tool; the lead records them in `docs/decisions.md`)

- Notes entry: **"Narrow it (Recommended)"**. `note.assumption.seasons.body` now names the game's assumptions (the year split into four seasons with farming names, one harvest a year, a time without field work after it) and says that the account doesn't describe the seasons or the weather before the Flood. It tells no verse, cites no publication and says nothing about rain, cold or climate either way. Reworded the same day by the `content` agent, both languages, `needs-check`. Its German says *Flut* (next point).
- "Fallow": **"Keep, labelled (Recommended)"**. The name stays; the notes entry says that a time without field work after the harvest is the game's assumption.
- Decision 21: **"Keep decision 21 (Recommended)"**. Nothing else changes.
- The German word for the Flood (the maintainer, 2026-12-15, pointing to the German *Geh mutig deinen Weg mit Gott*, chapter 2, whose running text says *Flut* throughout and *Sintflut* only in its study questions): **the game's own German texts say *Flut*.** The German Study Edition's verse text has *Flut* in 1. Mose 7:7, 17, and *Sintflut* in 1. Mose 10:1, 32 and Matthäus 24:38, 39 (read 2026-12-15). Lines that tell a verse with *Sintflut* keep it (the lead's reading of his answer): `note.assumption.settlement_people` and `note.assumption.trade`, which tell Matthäus 24:38, 39.

**Still open:** what the list below names as read only through the tool or seen only as search snippets, to be read on the page before a text relies on it.

**Pages read** (English unless German is named; all on 2026-12-15 except where marked)

- Study Edition: Genesis 1, https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/1 (and 2026-12-05); Genesis 2, https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/2 (two reads); Genesis 3, https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/3; Genesis 4, https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/4; Genesis 5, https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/5; Genesis 7, https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/7; Genesis 8, https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/8 (two reads, and 2026-12-05); Genesis 9, https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/9; Hebrews 11 with its study notes, https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/58/11 (two reads; the page is long and the reads covered its first part, which holds the notes on verse 7); the study notes of Hebrews 11 on their own page, https://wol.jw.org/en/wol/d/r1/lp-e/1001070815 (second round, one read). In the second round Genesis 5, 8 and 9 were read again for verses 5:29, 8:21, 22 and 9:18-20.
- German Study Edition: 1. Mose 1, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/1; 1. Mose 2, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/2; 1. Mose 6, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/6 (verse 17, the word for the Flood; second round); 1. Mose 7, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/7 (the word for the Flood; second round); 1. Mose 8, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/8 (two reads); Hebräer 11, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/58/11 (two reads: the page shows the verse, its cross-references and index entries, but no study notes).
- *Insight*: "Rain", https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Rain/ (and 2026-12-05); "Mist", https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Mist/; "Deluge", https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Deluge/ (and 2026-12-05) and https://wol.jw.org/en/wol/d/r1/lp-e/1200001150; "Expanse", https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Expanse/; "Heaven", https://wol.jw.org/en/wol/d/r1/lp-e/1200001949; "Water", https://wol.jw.org/en/wol/d/r1/lp-e/1200004582; "Cloud", https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Cloud/; "Rainbow", https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Rainbow/; "Snow", https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Snow/; "Seasons", https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Seasons/ (two reads); "Year", https://wol.jw.org/en/wol/d/r1/lp-e/1200004635 (two reads); "Calendar", https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Calendar/; "Agriculture", https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Agriculture/; "Harvest", https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Harvest/; "Noah", https://wol.jw.org/en/wol/d/r1/lp-e/1200003266; "Perfection", https://wol.jw.org/en/wol/d/r1/lp-e/1200003440.
- Third round (2026-12-15): *Geh mutig deinen Weg mit Gott*, chapter 2, German, https://wol.jw.org/de/wol/d/r10/lp-x/1102025902 (the maintainer's link; how it names the Flood); Matthäus 24, German, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/40/24 (two reads, the second from the middle of the long page); 1. Mose 10, German, https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/10; *The Watchtower*, 15 March 1989, https://wol.jw.org/en/wol/d/r1/lp-e/1989204; *The Watchtower*, 1 October 1971, https://wol.jw.org/en/wol/d/r1/lp-e/1971724; Publications Index 1986-2026, "Divine Justice" District Conventions, https://wol.jw.org/en/wol/d/r1/lp-e/1200271716; four searches of the library for the two works and the convention (result lists only).
- *Aid to Bible Understanding*: "Cloud", https://wol.jw.org/en/wol/d/r1/lp-e/1200010983; "Rain", https://wol.jw.org/en/wol/d/r1/lp-e/1200013546.
- *The Watchtower*: 1957, October 15, Questions From Readers, https://wol.jw.org/en/wol/d/r1/lp-e/1957768 (about the day the household went in; nothing on climate); 1963, December 15, Questions From Readers, https://wol.jw.org/en/wol/d/r1/lp-e/1963929; 2011, March 15, "Prove Yourself Ready!", https://wol.jw.org/en/wol/d/r1/lp-e/2011205.
- *Good News to Make You Happy*, chapter 9, https://wol.jw.org/en/wol/d/r1/lp-e/1101976009.
- Searches of the library (result lists only): "canopy before the Flood", "water canopy", "Ge 8:22", "rain before the Flood", "climate before the Flood", "canopy Flood climate", "waters above the expanse", at https://wol.jw.org/en/wol/s/r1/lp-e?q=… Results named above but not opened: *The Watchtower* 1961, February 15, p. 119; *The Watchtower* 1976, December 1, p. 712; *Awake!* 1972, April 8, pp. 11-15; and the other Genesis 8:22 citations of the Publications Index (*Awake!* 1963 to 1972; the book "The Nations Shall Know That I Am Jehovah", p. 377).
- **Tried and not found (404):** *Insight* "Season" (2026-12-05), "Winter", "Summer", "Frost", "Cold" at https://www.jw.org/en/library/books/Insight-on-the-Scriptures/<name>/; the German study notes on Hebrews 11 at https://wol.jw.org/de/wol/d/r10/lp-x/1001070815 (the address was a guess from the English one; the maintainer states that no German note on Hebrews 11:7 exists yet). *Insight* "Ice", "Earth", "Dew", "Climate", "Weather" and "Sowing" were not tried.

**Doubtful points.** The `content` agent read every page through a fetch tool's summary, not as the page itself. **The lead then read these on the page, in a browser, on 2026-12-15, and found them as this section has them:** *Zeiten* in 1. Mose 1:14; Genesis 8:22 in both languages (the opening phrase meaning from now on, the four pairs that never stop, Jehovah as the speaker in verse 21); the study note on Hebrews 11:7 on its own page (all four points as given under 1 above); *Insight* "Year" (the article leaves open how a year of 30-day months was fitted to the sun's year in Noah's day; the autumn-to-autumn year said to suit the farming life of the peoples before and soon after the Flood, as a fit, not as a record); *Insight* "Deluge" (the waters above evidently held from the second creative day until the Flood, the explanations of how called speculative, the polar ice caps building up after the waters fell, the radiation idea given as some people's suggestion); *Insight* "Seasons" (a short article: the tilted axis gives the seasons, Genesis 1:14 and 8:22, nothing on when they began or before the Flood); *Insight* "Rain" (no rain early on the third creative day, before plants; and before the Flood account the record names no rain that falls); *Flut* in 1. Mose 7:7, 17 and *Sintflut* twice in Matthäus 24:38, 39; and the maintainer's page, whose running text says *Flut* throughout, with *Sintflut* only in the study questions at its end. **Still read only through the tool, to be read on the page before a text relies on them:** the Study Edition's English Genesis 2, 3, 4, 5, 7 and 9 and German 1. Mose 2 and 10; *Insight* "Mist", "Expanse", "Heaven", "Water", "Cloud", "Rainbow", "Snow", "Calendar", "Agriculture", "Harvest", "Noah" and "Perfection"; *Aid* "Cloud" and "Rain"; *The Watchtower* of 1963, 1971 and 2011, the book *Good News to Make You Happy* and the Publications Index entry on the 1988 conventions. **Seen only as search snippets, never opened:** *The Watchtower* of 1 September 1969, 15 February 1961 and 1 December 1976, *Awake!* of 8 April 1972, and *Kingdom Ministry* of 1991 and 1992.

### B6. Houses

Asked for by the maintainer after the first 3D dwellings ("too modern"): houses of ancient Israel and the Levant, flat roofs, mud. Read by the `content` agent on 2026-12-05. Short names: **P1** is the Study Edition's media page "A First-Century House" (attached to Matthew 1:20), **P2** is the *Insight* picture section "Everyday Life in Ancient Israel", **P3** is the *Insight* article "House".

**Established**

- **Walls: material.**
  - Two materials, depending on the owner's means: sun-dried mud brick, and roughly dressed stone (P1, P3).
  - Mud brick was usual in the lowlands; kiln-fired brick occurs too (P3).
  - Stone was the better choice: it lasted and was harder to break into (P3; Isaiah 9:10; Amos 5:11; Job 24:16 for a mud wall dug through).
- **Walls: footing and thickness.** Under a mud-brick wall there were often two or three courses of stone, and foundations of stone were set into the ground or on rock (P3; Matthew 7:24). P3 gives some walls a thickness of about 1 m, without a verse.
- **Walls: surface.**
  - Inside: plastered, often (P1). P3 says the plaster was the same mix as the mortar, clay with straw and at times lime (Leviticus 14:41, 42).
  - Outside: often whitewashed. A mud wall facing the street might get a skin of small stones (P3; Ezekiel 13:11, 15).
- **Roof: shape.** Flat, with just enough fall to shed water (P3). P2: flat roofs were the rule (Luke 17:31).
- **Roof: build-up, top to bottom** (as a drawing needs it; P1, P3):
  - a hard-pressed top layer of earth or clay, at times with lime, that kept out most rain;
  - under it, branches and reeds;
  - under those, smaller rafters;
  - at the bottom, heavy beams spanning from wall to wall.
  - Wooden posts could carry the roof as well, standing on stone bases in P3 (P1, P3).
- **Roof: upkeep** (P3). Before the rains it was mended and rolled smooth (no verse; the article does not say with what). Grass might grow on it (Psalm 129:6), and leaks were a familiar trouble (Proverbs 19:13; 27:15; Ecclesiastes 10:18).
- **What the roof was used for.** Drying flax, talking with visitors, an evening walk, sleeping (P2, P3; Joshua 2:6; 1 Samuel 9:25, 26; 2 Samuel 11:2); also prayer and false worship, booths at a festival and public announcements (P3), which belong to Israel's later history.
- **The way up.** Stairs outside, from the courtyard; in poorer or simpler houses a ladder outside instead. Better houses had a staircase inside to an upper storey (P1, P3, no verse).
- **Parapet.** Described only as a requirement of the Law given to Israel: a roof had to have a parapet round it so that nobody fell (P3, Deuteronomy 22:8). P1 and P2 do not mention one.
- **Size and layout.** Houses varied a great deal; excavated ones ran from about 5 m square to about 32 × 30 m, with rooms often 3.5 to 4.5 m square (P3, no verse). The rooms opened onto a courtyard, which had a single door to the street (P3). An oven stood in the courtyard, and some courtyards had a well or cistern (P3, 2 Samuel 17:18). A cool room on the roof often served guests; some houses had two storeys (P3, Judges 3:20; 2 Kings 4:10).
- **Windows.** Rectangular openings in the wall; some were big enough for a man to get through (P3, Joshua 2:15; Acts 20:9). Windows to the street had a lattice (P3, Judges 5:28; Proverbs 7:6). No number, height or shutter is given.
- **Doors.** Usually wood, turning on pins in sockets in the threshold and in the lintel above, of wood or stone, with two upright wooden doorposts (P3, Proverbs 26:14; Exodus 12:22, 23). No lock or bar is described.
- **Floors.** Beaten earth, or paved with stone, brick or lime plaster (P1: packed earth usually, sometimes paved; P3). A hollow in the floor often held the fire; smoke went out through a hole in the roof (P3, Hosea 13:3).
- **Poor and wealthy.** Poor: mud brick, a ladder to the roof, very little furniture (P1, P3). Wealthy: stone, cedar beams, panelled and painted walls, ivory inlay, an inner staircase and an upper storey (P3, Jeremiah 22:14; Amos 3:15). P2 says nothing on this.
- **Houses together.** Many houses stood so close that one could go from roof to roof (P3, Matthew 24:17). Some were built on top of a wide town wall (P3, Joshua 2:15). Nothing read describes a village as a whole, its streets or its gates.
- **Period and region.** P1: Israel in the first century C.E. P2: Israel in general, no period. P3: Israel and its land across the Hebrew Scriptures and into the first century, with excavated examples; no single period. All three are about Israel, long after the Flood.

**Not known or not stated**

- **Houses before the Flood.** None of the three pages says anything about houses before the Flood or in Noah's time, and nothing else in this file does. Genesis 4 (read again for this section) has only two mentions: Cain built a city and named it after his son (Genesis 4:17), and Jabal is linked with those who live in tents and keep livestock (Genesis 4:20). The page has no note on either and describes no building, material or shape. Where Noah's household lived, and in what, is not stated anywhere read.
- Where animals were kept in a house (P3 does not say; P1 and P2 do not either). Store rooms are not described.
- The number of windows and rooms of an ordinary house; how a roof was rolled; how the parapet looked; how a village looked from outside.

**For the game** (all of it a game assumption, labelled in `note.assumption.houses`)

- **Walls:** mud brick, the colour of dried earth, on a low footing of two or three courses of rough stone; thick, about 1 m on a large house, less on a small one; smooth plastered faces, pale where whitewashed. A few walls of rough stone are fine. No fired-brick patterning, no timber framing, no corner columns.
- **Roof:** flat, with a barely visible fall to one side; a thick earthen top (a slab of earth colour, a little rounded at the edges), with beam ends showing just under it in a row along one wall. A few tufts of grass on it may be shown. No pitched roof, no tiles, no eaves.
- **Way up:** an outside stair along a wall, rising from the courtyard, or a plain ladder leaning on the wall for a small house.
- **Openings:** one door to the outside, plain wood between two posts; a few small rectangular windows, dark, with no glass and no frame bars (the size and height of windows are not stated; small is a choice). Mind CONTRIBUTING section 3: no lattice or bars that read as a cross, no four panes, no round window behind a head, no post centred under a lintel.
- **Yard:** the rooms on one, two or three sides of a small open courtyard, with a low wall closing the rest and the one door to the outside; an oven in the yard is fine (its shape is not stated).
- **Together:** in a settlement the houses stand close, wall against wall, at slightly different heights, as one cluster; most are single storey, a few have a small room on the roof. A low earth-coloured wall round the cluster is plausible but not stated for Noah's time; leave out gates and towers.
- **Leave out:** a parapet as a feature (it rests on Deuteronomy 22:8, the Law given to Israel, much later; a low lip at the roof edge to hold the earth is enough); anything on the roof suggesting worship (no altar, no incense stand, no booth of branches, which is tied to Israel's festival); household idols or figures in niches; writing or marks on doorposts (Deuteronomy 6:9 and the Passover blood, Exodus 12:22, 23, belong to Israel); ivory, cedar panelling and painted walls of rich houses; glass, chimneys, metal fittings, fired roof tiles. Tents (Genesis 4:20) are possible as a second kind of dwelling, but the game has none for now.

**Pages read** (2026-12-05)

- P1, English: https://wol.jw.org/en/wol/d/r1/lp-e/1001072003 (two reads: walls and roof; layout and the rest). It is mainly text with one picture, which was not looked at or described.
- P1, German, „Haus im 1. Jahrhundert“: https://wol.jw.org/de/wol/d/r10/lp-x/1001072003 (one read, for the German terms). It agrees with the English; it says the ladder belonged to simpler houses („einfacheren Häusern“) and that floors were sometimes paved.
- P2, English: https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Everyday-Life-in-Ancient-Israel/ (one read). **Mainly pictures with captions**, with one short introduction. The pictures were not seen and nothing of them is described here. The text has one point on houses: flat roofs and their everyday use.
- P3, *Insight* "House", English: https://www.jw.org/en/library/books/Insight-on-the-Scriptures/House/ (two reads: walls and roof; layout, openings, poor and wealthy, towns).
- Genesis 4, English: https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/4 (one read, verses 17 and 20 only).
- Tried and not found: https://www.jw.org/de/bibliothek/buecher/einsichten-ueber-die-heilige-schrift/Haus/ (404; the address was a guess). The German *Insight* article "Haus" was therefore not read, and its terms are not in the glossary.

**Doubtful points.** The page summaries may have dropped detail. P3's figures (about 1 m walls, 5 m to 32 × 30 m houses, 3.5 to 4.5 m rooms) and the roof's slight fall were reported without a verse and should be read on the page before they go into a text. P1 was first reported as not calling the roof flat; P2 and P3 do. The summary said P3 lists worship among the roof's uses with references both to false worship and to prayer; the game shows neither.

### B7. Tents and livestock

Asked for by the maintainer: tent dwellers with livestock in the settlements of the map, with reference to the family of Genesis 4:20. Read by the `content` agent on 2026-12-05. The family itself, and the pages read for both sections, are in C5.

**Established**

- **The verse.** Genesis 4:20: Jabal, a son of Adah, is called the founder (German: „Stammvater“) of tent dwellers who keep livestock. German key terms: „in Zelten wohnen“, „Vieh züchten“. Neither language has a footnote or a study note on the verse. [Genesis 4, English and German]
- **Whose line.** Jabal is a son of Lamech and Adah, in the line of Cain (Genesis 4:17-20), not in the line of Seth that leads to Noah (Genesis 5). [*Insight* "Jabal", "Lamech", "Adah"]
- **What "founder" means here.** [*Insight* "Jabal"]
  - The tent may have been Jabal's invention, a home that could move on when grazing ran out; the article hedges this with "perhaps".
  - He was not the first herder: Abel kept flocks before him. "Founder" is taken to mean the one who started a herding life on the move, or led in it.
  - *Insight* "Adah" and *Insight* "Cain" agree in describing Jabal, and some of Cain's descendants, as herders who moved about.
- **Tents in general.** [*Insight* "Tent"]
  - **The earliest tents.** The article counts tents among the oldest dwellings, citing Genesis 4:20 and Noah's own tent after the Flood (Genesis 9:21). For what the first ones were made of it reports only a view of many scholars: animal skins (Genesis 3:21; Exodus 26:14).
  - **Everything else is from later periods:** the patriarchs (Abraham, Hebrews 11:9; Genesis 18:1), Israel in the wilderness, shepherds and soldiers in the Promised Land, and Bedouin today.
  - **For a drawing, from those later periods:**
    - plan: rectangular, bigger for a richer and larger household;
    - frame: several poles of about 1.5 to 2 m, the tallest towards the middle, held by cords to tent pins against the wind (Judges 4:21);
    - cover: strips of cloth sewn into one; dark goat-hair cloth such as Bedouin weave today, which the article takes to be much like the cloth of Bible times (Exodus 36:14; Song of Solomon 1:5);
    - sides: hanging cloths for privacy and shelter, rolled up for air;
    - inside: in bigger tents, two rooms or more, parted by a hanging cloth; mats on the ground called probable, with no verse.
  - **People.** A family's sons might pitch the tent (Jeremiah 10:20). Women sometimes had tents of their own: the summary gave Genesis 31:33, and also Genesis 13:5, which looks garbled; Genesis 24:67 (Sarah's tent) may mean her own tent or her room.

**Not known or not stated**

- How tents before the Flood were made, of what, in what colour or shape. "Tent" describes later tents; for the earliest it reports only a view of scholars (skins).
- How a camp was laid out. "Tent" does not describe it for any period.
- **Which animals "livestock" covers in Genesis 4:20.** The verse has no note, and none of the articles read says. Abel's herding (Genesis 4:2) is mentioned in "Jabal" only to say Jabal was not the first; Genesis 4:2 itself was not read for this section.
- Whether tent dwellers lived near Noah's household, or anywhere, in Noah's own lifetime. That Jabal's way of life was still followed in Noah's day is an inference (see C5, "Time").

**For the game** (all of it a game assumption, labelled in the notes view)

- **May show:** a small group of low, dark, rectangular tents on poles with cords to pegs, sides partly rolled up; a few sheep and goats grazing near them; people of the camp going about their work. The animals are kept by the camp's own people and are not taken or caught by anyone of the household.
- **May say:** that Genesis 4:20 tells of people who lived in tents and kept livestock, and that their founder was Jabal, of Cain's line. The verse, with its reference, can stand in the notes view.
- **Must not claim:** that the tent dwellers of the map are Jabal's descendants, or that Jabal himself is there; what tents before the Flood looked like; which animals they kept; any name for a person of the camp (CONTRIBUTING section 2); that they listened to Noah.
- **Label as a game assumption:** the look of the tents (taken from later periods), the kinds of animals, where the camps stand, and that such people lived in the region in Noah's time.
- **Mind CONTRIBUTING section 3:** a tent pole standing upright under the middle of a ridge makes a T; set poles in a row or at the ends. Cords that cross a pole at right angles, and a tent drawn from the gable end with a centre pole and a level ridge, can read as a cross. A round tent behind a head can read as a halo.

## C. Facts the events depend on

### C1. Noah's commission and the building time

**Established**

- **When.** *Insight* "Noah" says the instructions for the ark came when Noah's three sons were grown and married (Genesis 6:13-18). It dates Japheth's birth about 20 years after God set the 120-year limit of Genesis 6:3, and Shem about two years later. It does not give Noah's age at the commission.
- **How long.** *Insight* "Noah" reasons from those dates that the Flood was likely 40 to 50 years away when the instructions came. It presents this as likely, not certain. *Insight* "Deluge" says the building took years and gives perhaps 50 years. Neither gives the building time as a figure from scripture.
- **Who helped.** *Insight* "Noah" says Noah's family helped him: his wife, his sons and their wives. It mentions no one else.
- **Preaching.** Noah is called a preacher of righteousness (2 Peter 2:5); by faith he built the ark to save his household (Hebrews 11:7). *Insight* "Noah" says the people did not believe the warning. They carried on with everyday life and took no notice until the Flood was upon them (Matthew 24:38, 39; Luke 17:27). Neither article says how Noah preached.
- **The Flood.** Noah was 600 years old when the Flood began, in the second month on the 17th day (Genesis 7:6, 11). *Insight* "Deluge" dates it to 2370 B.C.E.

**Not stated:** Noah's age at the commission, the exact building time, where the ark was built, the methods, and how the preaching was done.

**Pages read:** *Insight* "Noah", English, https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Noah/; *Insight* "Deluge" (B5); Genesis 7, English (2026-12-05). 2 Peter, Hebrews, Matthew and Luke were not opened; those verses are known here only through *Insight*.

### C2. The Nephilim and the violence

**Established**

- Genesis 6:1-4: angels, here called sons of the true God, took women as wives. The sons born to them are described as mighty and famous. The passage says that the Nephilim lived in that time. The Study Edition's footnotes say that the sons of the true God are angels, and that the name Nephilim probably has to do with causing others to fall.
- Genesis 6:11-13: violence was everywhere, and in God's eyes the earth was ruined.
- *Insight* "Nephilim": the fathers were angels who took human form; the Nephilim were violent men who oppressed others and made life on earth worse. The article describes no single deed. Genesis 6 does not give their size; some translations call them giants, and the article treats the giants of Numbers 13:33 as part of the spies' frightening report, not as the same people. The Nephilim did not survive the Flood; their fathers are now held under restraint and can no longer take human form. The summary also reported that the article says they apparently had no children (check this on the page before using it).
- *Insight* "Noah" describes the violence and the corruption of that time without the word Nephilim.

**Not stated:** any single deed, any name, their size, where they lived, how many there were, and how they died in the Flood.

**What an invented event must never claim:** a name for any of them; a specific height or a giant's size; that they had children; that any of them survived; that the household fought, outwitted or defeated them; that any of them listened or changed; anything about their fathers beyond what is stated; gore or a battle scene. An event says only that people who used violence made a region unsafe, and the household stayed away (CONTRIBUTING section 2). Since decisions 75 and 76 the map draws figures of the Nephilim about a head taller and broader than other men, as a labelled game assumption; the texts still give no height and do not call them giants.

**Pages read:** Genesis 6, English and German; *Insight* "Nephilim", English, https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Nephilim/ (2026-12-05). The summary did not show which volume of *Insight* the article is in.

### C3. Lamech and Methuselah

**Established from the ages (Genesis 5:25-31, read in English and German; the numbers agree):** Methuselah fathered Lamech at 187 and lived 969 years. Lamech fathered Noah at 182 and lived 777 years. The Flood came in Noah's 600th year (Genesis 7:6, 11).

**Reasoning in our own words:** Lamech lived 777 − 182 = 595 years after Noah was born, so he died when Noah was 595, about five years before the Flood. Methuselah was 187 + 182 = 369 when Noah was born and lived to 969, which is 600 years after Noah's birth, so he died in the year the Flood came.

**Do the publications state it directly?**

- *Insight* "Lamech" says directly that Noah's father died about five years before the Flood. It gives no year B.C.E.
- *Insight* "Methuselah" says directly that he died in 2370 B.C.E., the year the Flood began. It notes that the account says he died, not that he perished in the Flood. Whether he died before the rain began is not stated.

**For the game:** this agrees with decision 10 and tier 1 rules, section 14 (Lamech's death during a late stage, no number of years named, Methuselah not in tier 1).

**Pages read:** Genesis 5, English https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/5 and German https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/5; Genesis 7, English; *Insight* "Lamech", https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Lamech/; *Insight* "Methuselah", https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Methuselah/ (2026-12-05).

### C4. Links

Opened on 2026-12-05 unless noted.

| Page | English | German |
| --- | --- | --- |
| Genesis 5 | https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/5 | https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/5 |
| Genesis 6 | https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/6 | https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/6 |
| Genesis 7 | https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/7 | https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/7 |
| *Insight* "Ark" / „Arche“ | https://wol.jw.org/en/wol/d/r1/lp-e/1200000367 (also https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Ark/) | https://wol.jw.org/de/wol/d/r10/lp-x/1200000367 |
| *Insight* "Deluge" / „Sintflut“ | https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Deluge/ | https://wol.jw.org/de/wol/d/r10/lp-x/1200001150 (seen in a search result, not opened) |
| *Insight* "Nephilim" | https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Nephilim/ | https://wol.jw.org/de/wol/d/r10/lp-x/1200003223 (seen in a search result, not opened) |
| *Insight* "Noah" | https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Noah/ | open |
| *Insight* "Lamech" | https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Lamech/ | open |
| *Insight* "Methuselah" | https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Methuselah/ | open |
| *Insight* "Bitumen" | https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Bitumen/ | open (the German "Arche" article refers to „Asphalt“) |
| *Insight* "Resinous Tree" | https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Resinous-Tree/ | open |
| *Insight* "Tubal-cain" | https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Tubal-cain/ | open |
| *Insight* "Dress" | https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Dress/ | open |
| *Insight* "Rain" | https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Rain/ | open |
| Study Edition media "A First-Century House" / „Haus im 1. Jahrhundert“ (B6) | https://wol.jw.org/en/wol/d/r1/lp-e/1001072003 | https://wol.jw.org/de/wol/d/r10/lp-x/1001072003 |
| *Insight* "Everyday Life in Ancient Israel" (B6, mainly pictures) | https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Everyday-Life-in-Ancient-Israel/ | open |
| *Insight* "House" (B6) | https://www.jw.org/en/library/books/Insight-on-the-Scriptures/House/ | open (a guessed jw.org address returned 404) |
| Genesis 1, 4, 8 (English only) | https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/1, …/1/4, …/1/8 | not opened |

The wol.jw.org address of an *Insight* article appears to use the same document number in both languages (seen for "Ark" / „Arche“). The English wol.jw.org addresses of the other articles were not looked up.

### C5. The family of Lamech, Tubal-cain and the working of metal

Asked for by the maintainer: smiths in the settlements, where the household's worn tools can be repaired or replaced, and who also offer weapons that Noah will not touch; and a reading of what wol.jw.org has on Tubal-cain. Read by the `content` agent on 2026-12-05: Genesis 4 in both languages, the site's search in both languages, and the pages listed at the end. Short names: **IT** is *Insight on the Scriptures* (current), **Aid** is its forerunner *Aid to Bible Understanding*, **g** is *Awake!*, **w** is *The Watchtower*, with the year.

**Established: the family (Genesis 4:16-24)**

- **Place and city.** Cain's home was a land east of Eden called Exile (footnote: Nod; German „Land der Verbannung“) (4:16). The city he built bore the name of his son Enoch (4:17).
- **Names, father to son** (4:17, 18): Cain, Enoch, Irad, Mehujael, Methushael, Lamech. German spellings: Henoch, Irad, Mehujaël, Methuschaël, Lamech.
- **Lamech's wives and children** (4:19-22). IT "Lamech" and IT "Zillah" call him the first man in the Bible record with more than one wife.

| Mother | Child | What the verse ties the child to | Terms |
| --- | --- | --- | --- |
| Adah (Ada) | **Jabal** | tents and livestock; he is their founder (4:20; B7) | founder / „Stammvater“ |
| Adah (Ada) | **Jubal**, Jabal's brother | harp and pipe; he is the founder of those who play them (4:21) | harp / „Harfe“; pipe (footnote: flute) / „Flöte“ (footnote: „Pfeife“) |
| Zillah (Zilla) | **Tubal-cain** (Tubal-Kain) | tools of every sort, of copper and of iron, which he forged (4:22) | forger / „schmiedete“; „Kupfer- und Eisenwerkzeuge“; „die verschiedensten“ |
| Zillah (Zilla) | **Naamah** (Naama), Tubal-cain's sister | nothing else (4:22) | |

- **Notes on the page.** Neither language has a footnote on 4:18-20 or 4:22, and neither has a study note on 4:16-24; the page has only index links. No name meaning is given in the verses.
- **Name meanings given by IT** (not by the verses): Naamah, pleasant; Zillah, shadow or shelter; Jubal, possibly ram. IT gives none for Tubal-cain or Jabal, and only a longer form of the name for Adah. [IT "Naamah", "Zillah", "Jubal", "Adah", "Tubal-cain", "Jabal"]
- **Their place beside Noah's line.** They are Cain's line. Noah descends from Seth (Genesis 5; see C3). The two lines are told in separate chapters. IT "Lamech" says Cain's Lamech lived while Adam was still alive and that, as it appears, no descendant of Cain survived the Flood. IT "Cain" says plainly that Cain's line ended with the Flood. Neither gives a verse for this; it follows from 1 Peter 3:20 and the account of the eight, which these articles do not cite here.

**Established: Tubal-cain**

- **What he made.** Tools, of copper and of iron (Genesis 4:22). The verse names no other product. "Weapon" does not occur in 4:16-24 in either language, nor in their footnotes.
- **Inventor, founder or leading craftsman.** IT "Tubal-cain" (and Aid, in the same words) does not decide between three readings of the verse: inventor of such tools, founder of the trade, or a leading man in it. It does not call him a teacher. German IT says the same and calls him a „Schmied“.
- **First known.** IT "Iron" calls him the first person known to forge and work iron. IT "Metalworker" calls him the first such forger in the record. IT "Copper, Brass, Bronze" says that before the Flood he forged tools of copper, one of the oldest known metals. IT "Mine, Mining" places him in the days before the Flood.
- **Heat.** IT "Fire" reasons that he must have used very hot fires, since iron melts only at about 1,535 °C. This is the article's inference; no furnace, bellows or method is described anywhere read for his time.
- **Copper or bronze.** IT "Copper, Brass, Bronze" does not say whether the metal of 4:22 was pure copper or an alloy. It says copper edges could be hardened by hammering cold.
- **What the publications draw from it about crafts before the Flood** (all of it their reasoning, not a verse):
  - w 2002 (March 1, "Why Did That Ancient World Perish?"): the world before the Flood had forges making copper and iron tools, likely used in building, carpentry, tailoring and farming; skills such as metalwork, farming, herding, writing and the arts developed over the generations.
  - g 1993 ("Science—Mankind's Ongoing Search for Truth"): by Tubal-cain's time knowledge and technology had clearly grown; Cain's city-building implies tools.
  - g 1973 ("Was There a Prehistoric 'Stone Age'?"): possibly only stone tools were used before Tubal-cain; that metal was forged in his lifetime does not mean that everyone could do it. After the Flood, some of the people scattered from Babel likely carried the skill with them and others did not.
  - g 1971 ("Uncovering the Basic Source"): Jubal and Tubal-cain show that invention as such is not the problem, its misuse is.
  - w 2013 (December 1) and g 1973 (July 8): mention Genesis 4:22 only as an opening to articles on copper mining.
- **Name meaning.** None is given on any page read.

**Established: weapons, and Lamech's words**

- **The verse and the current publications.** Genesis 4:22 speaks of tools. No verse, footnote or study note read says that weapons were made before the Flood, by him or by anyone. IT "Tubal-cain", "Metalworker", "Iron", "Copper, Brass, Bronze", "Arms, Armor", "Lamech" and w 2002 say nothing about weapons before the Flood. IT "Arms, Armor" cites Genesis 3:24 only for the Hebrew word for sword and describes no weapon before the time of the patriarchs.
- **The one publication that speaks of it.** g 1980 (June 8, "A Nuclear Doomsday—Does the Bible Predict It?") reports that ancient Jewish comments claim he made weapons, naming the commentator Rashi and the historian Josephus, and presents this as their claim. Its own view is that metal weapons doubtless added to the violence before the Flood (Genesis 6:11, 12). It also adds its own gloss that the tools were cutting instruments. The Publications Index 1930-1985 lists this page under "Tubal-cain" as Jewish comments on his making of weapons. This is a 1980 inference and a report of tradition, not a statement of scripture, and the current *Insight* does not repeat it.
- **Lamech's words (Genesis 4:23, 24).**
  - What they establish: Lamech, speaking to his two wives, claims to have killed a young man who had wounded him, and sets the vengeance due for him far above Cain's: 77 times against Cain's 7.
  - What they do not say: the victim's name, and any weapon.
  - IT "Lamech" (and Aid) treats the words as a poem and draws two things from it: Lamech is pleading self-defence, so that nobody should take revenge on him, and unlike Cain he did not kill on purpose ("evidently" is the article's hedge); and the poem shows how violent that time was.
  - No page read links the poem to Tubal-cain's work or to a weapon.
- **Repair by a smith, later.** IT "Metalworker" says metalworkers also repaired things (2 Chronicles 24:12, the time of Joash). IT "Iron" says that under Saul the Israelites had no metalworker and had to take their tools to the Philistines to be sharpened (1 Samuel 13:19-22). Both are long after the Flood; 1 Samuel 13 itself was not opened.

**Established: trade and contact**

- **What the verses name for Noah's day:** eating, drinking and marrying, and that the people took no note before the Flood ended them all (Matthew 24:38, 39; Luke 17:27). The study notes take "the days of Noah" as a span of years. Details in A14 and A16. **Buying, selling, planting and building are named in Luke 17:28, for the days of Lot, not for Noah's.**
- Nothing read says that Noah or his household bought from, sold to or traded with anyone, or that they had tools made or mended by others. No page read mentions money or barter before the Flood. w 2002 mentions only Noah's warning among his dealings with people.

**Established: time**

- IT "Iron" places Tubal-cain in the fourth millennium B.C.E. g 1973 ("Stone Age") puts him seven generations after Adam. IT "Lamech" says his father's life overlapped Adam's.
- w 1950 (September 1, "Writing Before the Flood") reasons that he was probably of the time of Enoch the son of Jared, whom it dates to the 34th century B.C.E., or perhaps a century earlier. This is an old article and its dating is its own reasoning.
- By the dates in C1 and C3 (the Flood in 2370 B.C.E., Noah 600 years old then), Noah was born about 2970 B.C.E., after the fourth millennium. So *Insight* places Tubal-cain's work before Noah's birth, possibly only shortly before it: "fourth millennium" ends about thirty years earlier by these dates. That he lived long before Noah rests on the 1950 article's own reasoning alone and is an inference. **Whether Tubal-cain, Jabal or Jubal was still alive in Noah's day is not stated anywhere read.** That Cain's line lasted until the Flood (IT "Cain") means that people of that line lived in Noah's time; that they were still smiths or tent dwellers then is an inference.

**Not known or not stated**

- Whether Tubal-cain or anyone else made weapons before the Flood (only a 1980 inference and Jewish tradition reported in g 1980).
- What tools he made, how he worked, where he lived, when he died, and what his name means.
- Whether smiths were working in Noah's lifetime, near Noah's home or anywhere; whether metal tools were common or rare.
- Whether Noah's household used metal tools (B3), and whether it got tools from anyone outside the family.
- Any trade, money or barter before the Flood.
- Whom Lamech killed, and with what.

**For the game**

*Smiths and tools*

- **May show:** a smith at work in a settlement: a hot fire, a hammer, tools of a dull reddish or dark metal (copper, iron), drawn plainly. Worn tools mended or replaced there.
- **May say:** that Genesis 4:22 tells of Tubal-cain, of Cain's line, who forged tools of copper and iron, so such tools existed before the Flood. The publications differ on whether he invented the craft, founded it or led in it; a text says no more than that he forged them.
- **Must not claim:** that the smith is Tubal-cain or his descendant; that Tubal-cain lived in Noah's day or near him; that he invented smithing or iron (IT leaves it open; "first known" is the most the articles say); a name for the smith; that the smith listened to Noah; any method of smelting or forging as fact.
- **Label as a game assumption:** that smiths worked in the settlements in Noah's time; that the household's tools wear and are mended or replaced by a smith; that Noah got anything from a smith, and how he paid; that metal was smelted or forged in the way shown.
- **Ask the maintainer:** the household buying a repair from an outsider is a service, not a hired worker, but it touches the rule "Family only" (CONTRIBUTING section 2). And how is paid: nothing read mentions money or barter before the Flood.

*Weapons*

- **What the sources allow:** the violence of the time is stated (Genesis 6:11-13); Lamech's poem speaks of killing (4:23, 24); weapons before the Flood are stated nowhere, and suggested only in g 1980 as tradition and inference.
- **The game may** have a smith who also offers blades that Noah does not take, as a labelled game assumption with the plain note that the account names only tools (Genesis 4:22). It **must not** say that Tubal-cain made weapons, that scripture says weapons were sold, or tie Lamech's poem to a weapon. Noah's refusal is shown in a choice or a plain line, without a sermon and without anyone being mocked.
- **Drawing:** a sword with a crossguard, a sword hanging point down, or a spear crossed with another is a cross shape (CONTRIBUTING section 3). If a weapon is shown at all, a short blade or a spearhead lying at a slant, with no guard, is safer; leaving weapons out of the picture and naming them only in text is safest.

*Naming Tubal-cain*

- **Supported:** naming him in the notes view as the scriptural basis for metal tools before the Flood, with Genesis 4:22, as note 22 of the tier 1 rules already does.
- **Goes too far:** showing him or naming him in a settlement, a smith said to be his son, or any line that puts him in Noah's lifetime or near Noah. A person named in scripture appears only where the account places him (CONTRIBUTING section 2), and the account places him only in Cain's genealogy. The same holds for Jabal, Jubal, Naamah, Lamech, Adah and Zillah. Cain's Lamech must not be mixed up with Noah's father Lamech (Genesis 5).

**Search on wol.jw.org.** The site's search could be read. English, "Tubal-cain": 44 results on two pages. German, „Tubal-Kain“: 26 results on one page (29 entries shown, some twice).

**Pages read** (each once unless noted, 2026-12-05; 43 reads in all)

- Genesis 4, Study Edition, English: https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/4
- 1. Mose 4, Studienausgabe, German: https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/4 (two reads; the second for the single terms of 4:20-22)
- Search, English: https://wol.jw.org/en/wol/s/r1/lp-e?q=Tubal-cain&p=par&r=occ and page 2 (…&pg=2)
- Search, German: https://wol.jw.org/de/wol/s/r10/lp-x?q=Tubal-Kain&p=par&r=occ
- IT "Tubal-cain": https://wol.jw.org/en/wol/d/r1/lp-e/1200004489; German „Tubal-Kain“: https://wol.jw.org/de/wol/d/r10/lp-x/1200004489
- IT "Lamech": https://wol.jw.org/en/wol/d/r1/lp-e/1200002673
- IT "Jabal": https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Jabal/
- IT "Jubal": https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Jubal/
- IT "Naamah": https://wol.jw.org/en/wol/d/r1/lp-e/1200003148
- IT "Zillah": https://wol.jw.org/en/wol/d/r1/lp-e/1200004732
- IT "Adah": https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Adah/
- IT "Irad": https://wol.jw.org/en/wol/d/r1/lp-e/1200002194
- IT "Metalworker": https://wol.jw.org/en/wol/d/r1/lp-e/1200003020
- IT "Iron": https://wol.jw.org/en/wol/d/r1/lp-e/1200002199
- IT "Copper, Brass, Bronze": https://wol.jw.org/en/wol/d/r1/lp-e/1200001030
- IT "Fire": https://wol.jw.org/en/wol/d/r1/lp-e/1200001523 (opening section only)
- IT "Mine, Mining": https://wol.jw.org/en/wol/d/r1/lp-e/1200003066
- IT "Tent": https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Tent/
- IT "Cain": https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Cain/
- IT "Enoch" (the son of Cain and the city): https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Enoch/. It calls the city the first one the Bible mentions and gives no size, walls or fate; IT "Cain" says it may have been no more than a fortified village by today's standards.
- IT "Arms, Armor": https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Arms-Armor/
- Aid "Tubal-Cain": https://wol.jw.org/en/wol/d/r1/lp-e/1200014383 (same as IT)
- Aid "Lamech": https://wol.jw.org/en/wol/d/r1/lp-e/1200012618 (same as IT on Cain's Lamech)
- Publications Index 1986-2026, "Tubal-cain": https://wol.jw.org/en/wol/d/r1/lp-e/1200275960 (points only to IT)
- Publications Index 1930-1985, "Tubal-cain": https://wol.jw.org/en/wol/d/r1/lp-e/1200028006 (points to Aid, g 1980 on weapons, w 1950 on his time, and to older books qm and w48 that have no link)
- Publications Index 1986-2026, "Metalworkers": https://wol.jw.org/en/wol/d/r1/lp-e/1200273794
- Publications Index 1930-1985, "Weapons": https://wol.jw.org/en/wol/d/r1/lp-e/1200028313 (only g 1980 concerns Tubal-cain)
- Publications Index 1930-1985, "Josephus, Flavius": https://wol.jw.org/en/wol/d/r1/lp-e/1200024244 (only g 1980)
- g 1980 June 8: https://wol.jw.org/en/wol/d/r1/lp-e/101980404
- w 1950 September 1: https://wol.jw.org/en/wol/d/r1/lp-e/1950646
- g 1973 May 8 ("Stone Age"): https://wol.jw.org/en/wol/d/r1/lp-e/101973326
- g 1973 July 8 ("Copper"): https://wol.jw.org/en/wol/d/r1/lp-e/101973486
- w 2013 December 1 (copper): https://wol.jw.org/en/wol/d/r1/lp-e/2013886
- g 1993 April 22: https://wol.jw.org/en/wol/d/r1/lp-e/101993286
- g 1971 April 22: https://wol.jw.org/en/wol/d/r1/lp-e/101971287
- w 2002 March 1, linked from the Research Guide on Genesis 4:22 (not a search hit): https://www.jw.org/en/library/magazines/w20020301/Why-Did-That-Ancient-World-Perish/
- Matthew 24, Study Edition, English: https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/40/24 (two reads; the page is long)
- Luke 17, Study Edition, English: https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/42/17
- Tried and not found: https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Tools/ (404). No *Insight* article on tools in general was found.

**Search results not opened**

- English: g 1974 August 8, "Are You 'Thinking Metric'?" (101974567); g 1979 June 8, "Treat Fire with Respect!" (101979405); g 1978 August 8, "When Metals Fail Due to Fatigue" (101978567); the two crossword puzzles, g 1996 June 8 (101996405) and g 1981 April 8 (101981247); the Aid forerunners of articles read in IT: "Irad" (1200012144), "Iron (Steel)" (1200012149), "Metalworker" (1200012951), "Fire" (1200011481), "Naamah" (1200013077), "Zillah" (1200014628), "Copper" (1200011012), "Mine, Mining" (1200012997); the Research Guide on Genesis (1200029010); the Bible texts that matched (Study Edition Genesis 1001070105, New World Translation 1001061105, Reference Bible 1001060004, American Standard Version 1001100401, Rotherham 1101897101, Byington 1101972134), since Genesis 4 itself was read. The index also names the older books qm (pages 126, 267) and w48 page 198, which have no link on the site.
- German: every German result except „Tubal-Kain“ in *Einsichten* and 1. Mose 4. The German list holds the same publications as the English one, with no German-only item. Not read in German: „Lamech“, „Zilla“, „Naama“, „Irad“, „Eisen“, „Kupfer, Bronze (Erz)“, „Metallbearbeiter“, „Bergbau“, „Feuer“, the indexes, w13, and the *Erwachet!* articles of 1973, 1974, 1980, 1993 and 1996, and the German „Zelt“ article. Matthäus 24 and Lukas 17 were not read in German for this section; they were read later, for section A (A14, A16).

**Doubtful points.** The pages were read through summaries by a small model. The summary of IT "Tent" gave Genesis 13:5 for women's own tents, which looks wrong. The IT "Metalworker" claim (first such forger in the record) and the IT "Iron" claim (first known to work iron; fourth millennium B.C.E.) should be read on the page before a text uses them. The exact wording of the hedge in IT "Lamech" (evidently self-defence) should also be read on the page. The B3 doubtful point is settled: Genesis 4:22 names tools, of copper and iron, in both languages.

## D. The video "Noah – He Walked With God"

**What it is.** An animated video on jw.org for families, about 24 minutes, German title „Noah – er wandelte mit Gott“, media item `pub-ivno_x_VIDEO`, page https://www.jw.org/de/bibliothek/videos/#de/mediaitems/VODMoviesAnimated/pub-ivno_x_VIDEO. It is a dramatization: it shows how the publications portray the account, and it is not scripture.

**How it was read.** No subtitle file was found for it (a later copy carried captions on screen: D2). At the maintainer's request its German audio was transcribed on the maintainer's machine on 2026-12-05 with a speech-recognition program; the lead read the transcript, and the video, the audio and the transcript were then deleted. The `content` agent did not see the video or the transcript and wrote this section from the lead's notes. **An automatic transcript mishears words: listen to the passage before a game text relies on any point below.**

**What the video portrays.** Each sentence about the video says by itself that it reports the video: what the video shows, or what its narration says. Sentences that set it beside the verses or *Insight* are marked as a comparison.

1. **The people of Noah's day.** The narration says that violence was everywhere, that innocent people suffered and that people gave God no thought. Among the things it says they were busy with are buying and selling, beside marrying, eating and drinking. **This is the source for decision 47:** the game assumes buying and selling in Noah's time, and the notes view may name this video as portraying it. The verses, for comparison: Luke 17:27 and Matthew 24:38 name eating, drinking and marrying for Noah's day; buying and selling stand in Luke 17:28, for Lot's day (A14, A16).
2. **The Nephilim.** The video portrays the Nephilim as violent giants who beat people, and the narration says that many followed their example. It says that their fathers were angels who had taken human form to marry women. The video goes beyond C2 here: Genesis gives no size, and *Insight* "Nephilim" treats "giants" as other translations' word and describes no single deed. The game's events stay within C2's limits (no size, no named deed, no names).
3. **Noah's family.** The narration gives a birth order, with a "probably": Japheth first, then Shem, then Ham. It says that the sons and their wives, whom it calls faithful, were a great help to Noah. The verses, for comparison: Genesis 10:21 can be read either way on which brother was older (A10); Genesis 9:24 calls the son of 9:22, Ham, the youngest (A9).
4. **The ark.** The video shows the ark as a huge chest, long and narrow, with a flat bottom and square sides. The narration gives its length as more than 120 m and its width as about 20 m, and compares its height with a house of four storeys. The video shows a large area cleared of trees to mark out the base, and the narration says that Noah surely built near a forest, where wood was close at hand. The narration says that only eight people built the ark, and that God helped them.
5. **The warning.** The narration says that warning the people around them was the whole family's task, besides the building, and not Noah's alone. In the video people call the family fools for building the great chest and say that they are wasting their time; the narration says that people paid no attention and went on as before. At its close the narration sums up the family's work as building the ark, caring for the animals and preaching to an unbelieving world, and it calls Noah a preacher of righteousness.
6. **Time.** The narration says that the family worked on the ark for more than 40 years.
7. **The finished ark.** The video shows the ark watertight, with window openings all the way round for light and fresh air, and a large door in the side.
8. **Provisions.** The video shows fruit, grain and other food stored for the long time in the ark, and a supply of water for the family and the animals.
9. **The animals.** The video shows Noah and his family leading the animals into the ark within the seven days, and the narration says that Jehovah must have helped him. The narration gives seven of each clean animal and two of the others.
10. **The door.** The narration says that Jehovah shut the door. The video's refrain is that they did just so.

**For the game**

| Point | The game today | Agrees or differs |
| --- | --- | --- |
| 1 Buying and selling | Decision 47; the smith takes food for repairs (rules section 22) | Agrees with the video; the verses name trade only for Lot's day (Luke 17:28). Done: `note.assumption.trade` |
| 2 Nephilim as giants who beat people | Events say only that violent men made a region unsafe (`event.nephilim_event_*`) | The game says less than the video, which keeps it within scripture and *Insight*. No change |
| 3 Birth order, the sons' help | Shem, Ham, Japheth in the account's order; all eight work (rules section 3) | Agrees; the game names no birth order |
| 4 Chest shape, flat bottom, square sides | Decision 17; the ark drawn as a box | Agrees |
| 4 Size in rounded metres | Design screen in cubits; `note.account.size.body` gives 133.5 × 22.3 × 13.4 m | Agrees; the video rounds. No change |
| 4 Cleared base near a forest | Near forest belt at path cost 3 to 6 from the site (rules section 2) | Fits the map |
| 4 Built by eight, with God's help | Family only; no miracle as a shortcut (CONTRIBUTING section 2) | Agrees; the game shows no help from God as an effect |
| 5 The family warns | Any member may warn (decision 48; rules sections 3, 13, 17 item 13) | Agrees. Done: the notes view texts now speak of any member (change item 6 of section A) |
| 5 Called fools, time wasted, no attention | `event.settlement_ridicule.*`, `response.*` | Agrees with the video's portrayal; ridicule is not in a verse. Done: labelled as a game assumption (change item 2 of section A) |
| 6 More than 40 years | "Perhaps 40 to 50 years" (decision 49, replacing decision 20); balance target about 45 years | Compatible. Done: `note.assumption.building_time` (change item 7 of section A) |
| 7 Window openings all round | `window_gap` worded for both readings (decision 19); `instruction.window.body` follows Genesis 6:16 | Agrees; the video shows the first reading of B1 (a light gap round the top) |
| 7 Door in the side | Stage `door`, shown as "Entrance" | Agrees |
| 8 Food and water | The ark stores stand for food and water, as a game assumption (decision 50; rules section 9) | Agrees with the video. Genesis 6:21 names food only, so water is labelled as an assumption. Done: `note.assumption.stores_water` (change item 8 of section A) |
| 9 The family led the animals in | No animal phase in tier 1; decision 23 | A tier 2 matter. Leading them in is the video's portrayal; Genesis 7:9, 15, 16 say that they went in to Noah, and CONTRIBUTING section 1 says that nobody catches, hunts or collects them. Whether members may be shown leading them is a question for the maintainer (section A, question 1) |
| 10 Jehovah shut the door; "just so" | Failure message (decision 18); `instruction.did_so` | Agrees; the door is tier 2 |

### D2. What the pictures of the video show

Looked at by the lead on 2026-12-05 at the maintainer's request: one still every fifteen seconds, and a denser pass over the town scenes and over the clearing scenes. The video and the stills were then deleted. The video mixes painted scenes with scenes played by actors. Every point below reports how the video pictures a thing. It is a dramatization and no source for a fact about Noah's time. Nothing of its artwork is copied or imitated: the points serve our own models as a comparison only.

**The captions.** The copy of the video that was downloaded for the pictures carried German captions on screen, with the sounds described as for viewers who cannot hear. The first reading above found no subtitle file and worked from the automatic transcript. The captions are in simple language and may shorten the narration, and only the captions on the stills were read. On these points they agree with the transcript:

- The caption at the video's market scene names buying and selling among the things the people were after, beside marrying, eating and drinking (point 1).
- One caption of the video makes the warning a task of Noah together with his family. The captions that follow it tell of laughter and mockery, and of nobody listening (point 5).
- The video's captions describe the ark as a very large chest that is long and narrow with a flat bottom. They give its width as about 20 m, compare its height with a house of four storeys, and speak of windows on every side (points 4 and 7).
- One caption of the video supposes that the ark was built near a forest (point 4).
- The video's captions call Japheth the first son and Shem the second (point 3).
- One caption of the video credits Jehovah with helping Noah to get the animals into the ark (point 9).

**Towns and houses**

- The video pictures towns as dense clusters of pale box-shaped houses with flat roofs, between one and three storeys high, with small square openings, outside stairs and roof terraces.
- The video pictures a town wall of large rough stones and a gate with heavy wooden doors.
- The video pictures a market on open ground before a town: stalls under cloth awnings on poles, goods in baskets and in clay pots and bowls on the ground, and a crowd.
- In the video's indoor scenes the walls are plastered with mud, oil lamps stand in wall niches, and there are large storage jars, woven baskets and floor mats.

**People and clothing**

- The video dresses the men of Noah's family in loose tunics with short sleeves that end between the knee and the ankle, in plain earth and plant colours, tied with a wide cloth sash. In the video they wear a band or a wrapped cloth round the head, beards and sandals.
- The video dresses the women of the family in ankle-length dresses, with a cloth over head and shoulders.

**The work**

- In the video the ark's outline is scratched into the ground with a stick, as a long rectangle.
- The video's building place is a wide clearing at the edge of a forest of tall straight conifers with bare trunks. In the video stumps and brushwood lie on it, and the family is spread over it at work.
- In the video a man swings a large wooden mallet, a caption names the sound of axe strokes, and a woman works on an axe head at a block beside a house.

**The ark**

- The video's paintings show the ark as a very long dark box of level planks in many courses, with upright ends and a nearly flat roof that overhangs a little.
- The video's paintings show a row of small openings just under the roof along the sides.
- The video's paintings show a long ramp on a timber trestle up to an opening in the side, scaffolding of poles tied with rope, and a hoist of poles with a rope.

**For the game**

- Clothing: the eight figures keep plain long garments (CONTRIBUTING section 4; decision 22): tunics to the calf with a sash for the men and ankle-length dresses for the women, in plain colours. Head and hair follow the maintainer's decision 202 of 2026-12-08, not a fact the lead checked. His words: "According to JW.org tradition, the women usually do not wear a veil or head covering and men also don’t". So nobody wears a veil, a head cloth or a head wrap, the women wear their hair open, and some men wear a band round the hair. The video as the lead read it on 2026-12-05 ("People and clothing" above) dresses the women with a cloth over head and shoulders and the men with a band or a wrapped cloth round the head; the lead has not compared it with the pictures the maintainer named and does not say here what the publications show more often. Dress stays a labelled game assumption, because the account does not describe clothing.
- A settlement can have a market of stalls under cloth awnings, with pots and baskets. This fits decision 47.
- The building ground as a clearing with stumps at the forest's edge fits the map.
- The ark as a long box of plank courses, with a row of openings under the roof and a ramp to the entrance, fits decisions 17 and 19. A row of openings is one of the two readings of Genesis 6:16 (B1).
- **Not to take over:** the video's paintings brace scaffolds and trestles with crossing diagonals, close a window with a lattice of crossing slats, and hang a rope from the middle of a beam. Each of these is a cross or a T shape under CONTRIBUTING section 3. Our scaffolds use upright poles and level rails tied at the ends. The video pictures the Nephilim as huge men and shows blows. The game shows no blows. Since decisions 75 and 76 its map draws figures of the Nephilim about a head taller and broader than other men, as a labelled game assumption; its texts give no height (point 2).

## Questions for the maintainer

**Answered on 2026-12-05** (`docs/decisions.md`, decisions 17 to 22): questions 1, 2, 3, 4, 5 and 7, and question 6 as far as axes and adzes go. Still open: saws (question 6) and "entrance" or "door" (question 8). The questions are kept below as they were asked.

1. **First stage name.** *Insight* "Ark" describes a flat-bottomed, chest-like vessel and does not mention a keel. May the stage be called "hull frame" / „Rumpfrahmen“ (or another neutral name) instead of "keel and frame"?
2. **Season names.** Farming names (sowing, growing, harvest, a fourth) and no cold, snow or falling rain, as recommended in B5? Or another choice?
3. **German failure message.** The German Genesis 6:22 has „genau so“ and „gesagt hatte“, not „geboten“. Which wording: „Noch nicht genau so, wie Gott es gesagt hat“, „Noch nicht genau wie gesagt“, or keep „Noch nicht wie geboten“? (See `docs/glossary.md`.)
4. **Window on the design screen.** The parameter "cubits below the top" follows one of two readings of Genesis 6:16. Keep it, or word the option so that it fits both?
5. **Building time.** The concept says construction likely took 40 to 50 years. *Insight* "Noah" says rather that 40 or 50 years likely remained when the instructions came; *Insight* "Deluge" says perhaps 50 years. Should the notes view say "likely 40 to 50 years remained" rather than "the building took"?
6. **Tools.** Metal-headed axes and adzes, plainly drawn and labelled as an assumption (B3)? Saws are not mentioned in anything read.
7. **Boiling tar.** Nothing read says the tar was heated. Keep `boil_tar` as a labelled game assumption?
8. **"Entrance" and "door".** The commission (Genesis 6:16) says "entrance" / „Eingang“, and Genesis 7:16 says "door" / „Tür“. Should the design screen and the stage use "entrance" / „Eingang“ when it refers to the commission?
