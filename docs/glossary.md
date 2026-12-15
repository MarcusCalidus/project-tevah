# Glossary

The fixed terms of the game in both languages. The `translator` and `content` agents use them exactly and add to this list.

**Status values:** `fixed` (decided), `working` (in use, may still change), `to confirm` (must be looked up in the Study Edition of that language before it is used in the game), `confirmed from the Study Edition` (looked up by the `content` agent in the Study Edition of each language; the maintainer still checks it by hand).

## Interface terms

| English | German | Status | Note |
| --- | --- | --- | --- |
| season (a turn) | Jahreszeit | working | The four turns have farming names (decision 21) |
| household | Familie (in the game's own texts) | working | The Study Edition has „Hausgemeinschaft“ at Hebräer 11:7; see the table below |
| build stage | Bauabschnitt | working | |
| design (of a stage) | Bauplan | working | |
| restore point | Wiederherstellungspunkt | working | |
| notes (the notes view) | Anmerkungen | working | |
| game assumption | Spielannahme | working | |
| not yet checked | noch nicht geprüft | fixed | The mark on unchecked content |
| not yet as commanded | noch nicht genau so, wie Gott es gesagt hat | fixed | The failure message (decision 18, 2026-12-05). The German follows the German Genesis 6:22, which has no form of "gebieten": see "Failure message" below |
| hull frame | Rumpfrahmen | fixed | The first build stage (decision 17, 2026-12-05). The sources describe no keel |
| Sowing, Growing, Harvest, Fallow (the four seasons) | Aussaat, Wachstum, Ernte, Brache | working | Farming names (decision 21), as the texts have them (`season.*`). The wording is content and `needs-check` |
| Family worship (the family's evening; `worship.title`) | Familienstudierabend | fixed | Decision 71, 2026-12-05: Marco's own word. The English stays "Family worship". Replaces „Gemeinsame Anbetung“ |
| larder (fresh food) | Nahrung | working | Shown as "Food" / „Nahrung“ (`resource.larder`); the one-year store is "Ark stores" / „Archenvorrat“ (decision 29) |
| pause / paused; resume | anhalten / angehalten; fortsetzen | working | The game in real time (`ui.rt.*`), step 29a. The time bar's buttons are infinitives: „Anhalten“, „Fortsetzen“ (`ui.rt.time.pause`, `ui.rt.time.resume`). In a sentence too, resume is always „fortsetzen“, never „weiterlaufen lassen“ or „weitermachen“, so that the text names the button's word |
| commission (the game's word for what its instruction panels tell; `event.commission.*`) | Auftrag | working | As `event.commission.title` „Der Auftrag“; a line says „passt (noch nicht) zum Auftrag“, as `failure.design_mismatch.body` |
| speed | Tempo | working | |
| role (a member's standing work) | Arbeit; the roles as activities: Holzfällen, Transport, Behauen, Zimmern, Teersammeln, Teerkochen, Feldarbeit, Einlagern | working | Activity nouns, so that a role reads the same for a man and a wife. „Vorratshaltung“ stays the skill's name |
| work zone | Arbeitsort (in a list: Ort) | working | |
| direct order, errand | Auftrag | working | As `ui.hud.tile_label` |
| recall, call home | nach Hause rufen | working | |
| alert (a region coming under threat) | Gefahrenmeldung | working | Never „Warnung“: that is the family's warning to the people |
| threatened, unsafe | bedroht, unsicher | working | As `ui.region_state.*` |
| notice (at the edge) | Hinweis | working | As `ui.hud.notices_label` |
| standing routine | fester Ablauf | working | |
| coming home (for the evening and rest) | Heimkommen | working | |
| rest, rest days | Ruhe, Ruhetage | working | |
| talk a disagreement through | sich aussprechen; Aussprache | working | |
| drawer (the overview) | Überblick | working | |
| family unity | Einheit der Familie | working | As `ui.unity.title`; never „Zusammenhalt“ |
| ark site | Archenbaustelle | working | |
| pile (of logs or raw tar) | Haufen | working | |
| set (a part of the design) | festlegen | working | |
| options (the screen of settings) | Einstellungen | working | `ui.rt.options.title`, step 29c |
| saved game; kept game (an old save of the turn-based version, kept unchanged) | Spielstand (as a label: gespeicherter Spielstand); aufbewahrter Spielstand | working | As the title has it: „Gespeicherter Spielstand: Jahr {year}, {season}.“ (`ui.title.stored_game`), „Spielstand“ in a sentence and on a button. `ui.rt.menu.*`, `ui.rt.kept.*`, step 29c |
| Credits (the screen of sources and licences) | Credits | working | `ui.title.credits`, `ui.credits.heading`, step 29e. The word German games and films use, known to players under 30; „Mitwirkende“ would name people, and the screen lists sources and licences. In `tools/strings/allow-same.json` |
| Home valley, Western woods, Northern hills, Southern hills, Upper river, Lower river, River bend, Eastern plain, Far uplands | Heimattal, Westwald, Nordhügel, Südhügel, Oberlauf, Unterlauf, Flussbogen, Ostebene, Fernes Hochland | working | The nine regions (`region.*.name`). Invented descriptions of the land, not places from scripture or from anywhere real (`note.assumption.map`). In a sentence the game uses `region.*.in` ("in the western woods" / „im Westwald“) |
| time lapse | Zeitraffer (title: „Im Zeitraffer“) | working | `note.assumption.time_lapse` (step 31a) |
| place of work (in the notes, for a work zone) | Arbeitsort | working | `note.assumption.work_zones`, `.standing_roles`, `.walking`; as the play screen's „Arbeitsort“ |
| title picture | Titelbild | working | `note.assumption.title_picture_sheep` (decision 186) |

## Terms from the account

Looked up by the `content` agent on 2026-12-05 in the English Study Edition (`https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/<chapter>`) and in the German Study Edition (`https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/<chapter>`), each in its own language. Names are given without the marks that show stress. A German term that the verse has in an inflected form is given in its base form, with the verse's form in the note.

| English | German | Status | Reference | Note |
| --- | --- | --- | --- | --- |
| ark | Arche | confirmed from the Study Edition | Genesis 6:14 / 1. Mose 6:14 | Both footnotes explain the word as a large vessel; the English footnote adds that it literally means a chest |
| resinous wood | harzhaltiges Holz | confirmed from the Study Edition | Genesis 6:14 / 1. Mose 6:14 | The verse has the dative form "harzhaltigem Holz" |
| compartments | Räume | confirmed from the Study Edition | Genesis 6:14 / 1. Mose 6:14 | |
| tar | Teer | confirmed from the Study Edition | Genesis 6:14 / 1. Mose 6:14 | Both footnotes give "pitch" / "Pech" as another rendering |
| cubit | Elle (plural Ellen) | confirmed from the Study Edition | Genesis 6:15 / 1. Mose 6:15 | Both footnotes give about 44.5 cm. The game explains the word once, in a few words |
| window for light | Lichtöffnung | confirmed from the Study Edition | Genesis 6:16 / 1. Mose 6:16 | Hebrew *tsohar* (German footnote: *zóhar*). Both footnotes name a second view: a roof with a slope of one cubit (read again on 2026-12-05: no "about"; German „möglicherweise auch“). See `docs/history-notes.md`, B1 |
| entrance (in the side) | Eingang | confirmed from the Study Edition | Genesis 6:16 / 1. Mose 6:16 | The word in the commission. Genesis 7:16 / 1. Mose 7:16 has "door" / "Tür" for what Jehovah shut |
| door | Tür | confirmed from the Study Edition | Genesis 7:16 / 1. Mose 7:16 | |
| lower deck, second deck, third deck | unteres Deck, mittleres Deck, oberes Deck | confirmed from the Study Edition | Genesis 6:16 / 1. Mose 6:16 | English numbers the decks; German names the three by position |
| male and female | Männchen und Weibchen | confirmed from the Study Edition | Genesis 6:19 / 1. Mose 6:19 | 1. Mose 6:20 has "je zwei" |
| food | Nahrungsmittel | confirmed from the Study Edition | Genesis 6:21 / 1. Mose 6:21 | The verse has the form "Nahrungsmitteln" |
| violence | Gewalt | confirmed from the Study Edition | Genesis 6:11-13 / 1. Mose 6:11-13 | |
| ruined | verdorben | confirmed from the Study Edition | Genesis 6:11-13 / 1. Mose 6:11-13 | The condition of the earth |
| sons of the true God | Söhne des wahren Gottes | confirmed from the Study Edition | Genesis 6:4 / 1. Mose 6:4 | An English footnote in 6:1-4 says the phrase refers to angels. A fixed name, so a deliberate exception to the limit of three words for a term |
| men of fame | berühmte Männer | confirmed from the Study Edition | Genesis 6:4 / 1. Mose 6:4 | The verse has "berühmten Männer" |
| Noah | Noah | confirmed from the Study Edition | Genesis 5:29; 6:10 / 1. Mose 5:29; 6:10 | |
| Shem, Ham, Japheth | Sem, Ham, Japhet | confirmed from the Study Edition | Genesis 6:10; 7:13 / 1. Mose 6:10; 7:13 | |
| Lamech | Lamech | confirmed from the Study Edition | Genesis 5:25-31 / 1. Mose 5:25-31 | Noah's father. Not the Lamech of Genesis 4 |
| Methuselah | Methusalah | confirmed from the Study Edition | Genesis 5:21-27 / 1. Mose 5:21-27 | German is not "Methusalem" |
| Enoch | Henoch | confirmed from the Study Edition | Genesis 5:21-24 / 1. Mose 5:21-24 | |
| holy myriads (footnote: tens of thousands) | heilige Myriaden (Fußnote: Zehntausende) | confirmed from the Study Edition | Jude 14 / Judas 14 | Both footnotes give the other rendering with "Or" / „Oder“; no note says who they are. The verse has the dative „seinen heiligen Myriaden“ (decision 70) |
| Nephilim | Nephilim | confirmed from the Study Edition | Genesis 6:4 / 1. Mose 6:4 | Never given to a single person by name (decision 11) |
| Tubal-cain | Tubal-Kain | confirmed from the Study Edition | Genesis 4:22 / 1. Mose 4:22 | |
| Cain, Abel | Kain, Abel | confirmed from the Study Edition | Genesis 4 / 1. Mose 4 | |
| household | Hausgemeinschaft | confirmed from the Study Edition | Hebrews 11:7 / Hebräer 11:7 | The game's own German texts say „Familie“; open question in `docs/content-check.md` |
| preacher of righteousness | Prediger der Gerechtigkeit | confirmed from the Study Edition | 2 Peter 2:5 / 2. Petrus 2:5 | |
| Flood | Flut | confirmed from the Study Edition | Genesis 7:7, 17 / 1. Mose 7:7, 17 | The game's own German texts say „Flut“ (decision 246, 2026-12-15). The German Study Edition has „Sintflut“ at Matthäus 24:38, 39 (read on the page) and at 1. Mose 10:1, 32 (read through a fetch tool only); the lead reads the decision so that a line that tells one of those verses keeps the verse's word. Corrected 2026-12-15: this row had named „Sintflut“ for 1. Mose 7 |

## Terms about Noah in the whole account

Looked up by the `content` agent on 2026-12-05 in the English and the German Study Edition, each in its own language, for `docs/history-notes.md`, section A. Status `confirmed from the Study Edition` unless the note says otherwise; read through a fetch tool's report, so the maintainer still checks each one.

| English | German | Reference | Note |
| --- | --- | --- | --- |
| comfort (footnote: relief) | Erleichterung (Fußnote: Trost) | Genesis 5:29 / 1. Mose 5:29 | Text and footnote the other way round in the two languages. The name Noah: probably rest or comfort |
| ground | Erdboden | Genesis 5:29 / 1. Mose 5:29 | |
| after (he was 500), became father to | nachdem, wurde Vater | Genesis 5:32 / 1. Mose 5:32 | |
| favor | Gunst | Genesis 6:8 / 1. Mose 6:8 | Favor with Jehovah; the divine name stands in the verse in both languages |
| righteous | gerecht | Genesis 6:9; 7:1 / 1. Mose 6:9; 7:1 | |
| faultless (footnote: blameless) | einwandfreies Leben (Fußnote: untadelig) | Genesis 6:9 / 1. Mose 6:9 | Said of Noah in comparison with the people of his time. German footnote on the people: „Generationen“ |
| walked with | ging mit (Fußnote: wandelte) | Genesis 6:9 / 1. Mose 6:9 | In both languages the one Noah walked with is the true God („wahren Gott“) |
| covenant | Bund | Genesis 6:18; 9:9-11 / 1. Mose 6:18; 9:9-11 | |
| bring (the animals) into the ark; go in to you | bringen (in die Arche); hineingehen | Genesis 6:19, 20 / 1. Mose 6:19, 20 | Decision 23 |
| take (food) | mitnehmen („Nimm … mit“) | Genesis 6:21 / 1. Mose 6:21 | |
| household | Hausgemeinschaft | Genesis 7:1 / 1. Mose 7:1 | Also Hebrews 11:7 |
| commanded (Jehovah) | aufgetragen (Jehova) | Genesis 7:5 / 1. Mose 7:5 | Genesis 6:22 has God and „gesagt hatte“ |
| by twos | paarweise | Genesis 7:9 / 1. Mose 7:9 | |
| window (that Noah opened) | Fenster | Genesis 8:6 / 1. Mose 8:6 | Not the word of Genesis 6:16 („Lichtöffnung“) |
| covering (of the ark) | Abdeckung | Genesis 8:13 / 1. Mose 8:13 | |
| altar, burnt offerings | Altar, Brandopfer | Genesis 8:20 / 1. Mose 8:20 | After the Flood; nothing in tier 1 |
| raven, dove, olive leaf | Rabe, Taube, Olivenblatt | Genesis 8:7-11 / 1. Mose 8:7-11 | |
| rainbow, sign | Regenbogen, Zeichen | Genesis 9:13 / 1. Mose 9:13 | |
| farmer; vineyard | Ackerbau; Weingarten | Genesis 9:20 / 1. Mose 9:20 | German is not „Weinberg“ |
| the days of Noah | Zeit Noahs (Fußnote: wörtlich Tage Noahs) | Matthew 24:37 / Matthäus 24:37 | Luke 17:26 has „Tage Noahs“ in the text |
| took no note | nahmen keine Notiz | Matthew 24:39 / Matthäus 24:39 | |
| divine warning | göttliche Warnung | Hebrews 11:7 / Hebräer 11:7 | |
| godly fear | Ehrfurcht vor Gott | Hebrews 11:7 / Hebräer 11:7 | Not „Gottesfurcht“ |
| heir of righteousness | Erbe der Gerechtigkeit | Hebrews 11:7 / Hebräer 11:7 | The German verse ties the righteousness to faith („aus dem Glauben“) |
| eight souls (footnote: persons) | acht Seelen (Fußnote: Personen) | 1 Peter 3:20 / 1. Petrus 3:20 | |
| with seven others | mit sieben anderen | 2 Peter 2:5 / 2. Petrus 2:5 | |
| Noah, Daniel, Job | Noah, Daniel, Hiob | Ezekiel 14:14, 20 | „Hesekiel“ confirmed on the German book list of the Study Edition on 2026-12-05 |

Book names seen on the pages: „1. Chronika“ (1 Chronicles), „Jesaja“ (Isaiah), „Judas“ (Jude, page title „Der Brief von Judas“). „Lukas“ (Luke) and „Hesekiel“ (Ezekiel) were confirmed on the German book list of the Study Edition on 2026-12-05 (one read by the `content` agent).

## Cain's line, tents and metal (Genesis 4:16-24)

Looked up by the `content` agent on 2026-12-05 in Genesis 4 of the English Study Edition (https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/4) and of the German Study Edition (https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/4), each in its own language. Background in `docs/history-notes.md`, B7 and C5. None of these persons may appear in a settlement of the game (CONTRIBUTING section 2); the names are here for the notes view and for checking.

| English | German | Status | Reference | Note |
| --- | --- | --- | --- | --- |
| land of Exile (footnote: Nod) | Land der Verbannung (Fußnote: Land Nod) | confirmed from the Study Edition | Genesis 4:16 / 1. Mose 4:16 | Where Cain settled, east of Eden |
| Enoch (son of Cain, and his city) | Henoch | confirmed from the Study Edition | Genesis 4:17 / 1. Mose 4:17 | Not Enoch the son of Jared (Genesis 5) |
| Irad, Mehujael, Methushael | Irad, Mehujaël, Methuschaël | confirmed from the Study Edition | Genesis 4:18 / 1. Mose 4:18 | German spellings as printed, without the stress marks |
| Lamech (son of Methushael) | Lamech | confirmed from the Study Edition | Genesis 4:18-24 / 1. Mose 4:18-24 | Cain's line. Not Noah's father (Genesis 5) |
| Adah, Zillah | Ada, Zilla | confirmed from the Study Edition | Genesis 4:19 / 1. Mose 4:19 | Lamech's two wives |
| Jabal, Jubal | Jabal, Jubal | confirmed from the Study Edition | Genesis 4:20, 21 / 1. Mose 4:20, 21 | Sons of Adah |
| Naamah | Naama | confirmed from the Study Edition | Genesis 4:22 / 1. Mose 4:22 | Tubal-cain's sister; the verse says nothing more of her |
| founder | Stammvater | confirmed from the Study Edition | Genesis 4:20, 21 / 1. Mose 4:20, 21 | Said of Jabal and of Jubal |
| dwell in tents; tent | in Zelten wohnen; Zelt | confirmed from the Study Edition | Genesis 4:20 / 1. Mose 4:20 | |
| (have) livestock | Vieh (züchten) | confirmed from the Study Edition | Genesis 4:20 / 1. Mose 4:20 | The German verse has the verb „züchten“. Neither language says which animals |
| harp | Harfe | confirmed from the Study Edition | Genesis 4:21 / 1. Mose 4:21 | |
| pipe (footnote: flute) | Flöte (Fußnote: Pfeife) | confirmed from the Study Edition | Genesis 4:21 / 1. Mose 4:21 | The two languages have text and footnote the other way round |
| forger (of tools) | schmiedete (verb) | confirmed from the Study Edition | Genesis 4:22 / 1. Mose 4:22 | English has a noun, German a verb in the Präteritum |
| tool | Werkzeug | confirmed from the Study Edition | Genesis 4:22 / 1. Mose 4:22 | German verse: „Kupfer- und Eisenwerkzeuge“, „die verschiedensten“ |
| copper, iron | Kupfer, Eisen | confirmed from the Study Edition | Genesis 4:22 / 1. Mose 4:22 | |
| smith | Schmied | working | | Not a word of either verse. „Schmied“ is the German *Insight* article „Tubal-Kain“'s word for him; the English *Insight* says "forger" and has an article "Metalworker" (German title „Metallbearbeiter“, seen in the search list, not opened). Interface use only |

## Parts of a house

Read by the `content` agent on 2026-12-05 in the German Study Edition's media page „Haus im 1. Jahrhundert“ (https://wol.jw.org/de/wol/d/r10/lp-x/1001072003), beside its English page "A First-Century House". Single terms only, in base form. They describe houses of Israel in the first century, not of Noah's time (`docs/history-notes.md`, B6). Status: `working`, from a publication page rather than a verse; the maintainer still checks them.

| English | German | Note |
| --- | --- | --- |
| mud brick (sun-dried) | Lehmziegel | The page has the plural |
| rough stone | grob behauener Stein | |
| plastered (walls) | verputzt | The noun „Putz“ does not occur |
| roof | Dach | |
| beam | Balken | |
| rafter | Sparren | |
| branch | Zweig | |
| reed mat | Schilfgeflecht | „Schilf“ is reed |
| earth layer | Erdschicht | Also „Erde“, „Lehm“ |
| post | Pfosten | |
| stairs | Treppe | |
| outside ladder | Außenleiter | |
| floor | Boden | Packed earth is „gestampfte Erde“; paved is „gepflastert“ |

Not read in German: courtyard, window, lattice, door, doorpost, threshold, parapet. The German *Insight* article „Haus“ was not found at the address tried. Use „Hof“, „Fenster“, „Tür“ only as plain words of the interface until they are looked up.

## Book names in references

From the Bible book list of each Study Edition: `https://wol.jw.org/en/wol/binav/r1/lp-e/nwtsty` and `https://wol.jw.org/de/wol/binav/r10/lp-x/nwtsty`, read on 2026-12-05. A reference is written like "(Genesis 6:14)" and "(1. Mose 6:14)". German numbered books have a period and a space after the number; English ones have a space and no period.

| English | German | Status |
| --- | --- | --- |
| Genesis | 1. Mose | confirmed from the Study Edition |
| Matthew | Matthäus | confirmed from the Study Edition |
| Mark | Markus | confirmed from the Study Edition |
| Hebrews | Hebräer | confirmed from the Study Edition |
| 1 Peter | 1. Petrus | confirmed from the Study Edition |
| 2 Peter | 2. Petrus | confirmed from the Study Edition |
| Jude | Judas | confirmed from the Study Edition |

## Failure message (Genesis 6:22)

What the verse has, in single terms: in English, Noah did "just so", as God "had commanded" him; in German, „Genau so“, as God had told him ("gesagt hatte"). In both languages the one who gave the instruction is called God, not Jehovah. The German verse uses no form of "gebieten" or "befehlen".

Proposals by the `content` agent. Marco accepted them on 2026-12-05 (decision 18): the English stays, and the German is the first proposal.

- **English:** "Not yet as commanded" can stay. It keeps the verse's verb and says no more than the verse.
- **German:** „Noch nicht genau so, wie Gott es gesagt hat“. It keeps the verse's two distinctive terms (genau so, gesagt) in a sentence of its own. A shorter option is „Noch nicht genau wie gesagt“. „Noch nicht wie geboten“ reads well but rests on the English verb, not on the German verse.
