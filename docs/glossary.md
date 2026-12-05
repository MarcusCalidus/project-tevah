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
| larder (fresh food) | Nahrung | working | Shown as "Food" / „Nahrung“ (`resource.larder`); the one-year store is "Ark stores" / „Archenvorrat“ (decision 29) |
| Home valley, Western woods, Northern hills, Southern hills, Upper river, Lower river, River bend, Eastern plain, Far uplands | Heimattal, Westwald, Nordhügel, Südhügel, Oberlauf, Unterlauf, Flussbogen, Ostebene, Fernes Hochland | working | The nine regions (`region.*.name`). Invented descriptions of the land, not places from scripture or from anywhere real (`note.assumption.map`). In a sentence the game uses `region.*.in` ("in the western woods" / „im Westwald“) |

## Terms from the account

Looked up by the `content` agent on 2026-12-05 in the English Study Edition (`https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/<chapter>`) and in the German Study Edition (`https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/<chapter>`), each in its own language. Names are given without the marks that show stress. A German term that the verse has in an inflected form is given in its base form, with the verse's form in the note.

| English | German | Status | Reference | Note |
| --- | --- | --- | --- | --- |
| ark | Arche | confirmed from the Study Edition | Genesis 6:14 / 1. Mose 6:14 | Both footnotes explain the word as a large vessel; the English footnote adds that it literally means a chest |
| resinous wood | harzhaltiges Holz | confirmed from the Study Edition | Genesis 6:14 / 1. Mose 6:14 | The verse has the dative form "harzhaltigem Holz" |
| compartments | Räume | confirmed from the Study Edition | Genesis 6:14 / 1. Mose 6:14 | |
| tar | Teer | confirmed from the Study Edition | Genesis 6:14 / 1. Mose 6:14 | Both footnotes give "pitch" / "Pech" as another rendering |
| cubit | Elle (plural Ellen) | confirmed from the Study Edition | Genesis 6:15 / 1. Mose 6:15 | Both footnotes give about 44.5 cm. The game explains the word once, in a few words |
| window for light | Lichtöffnung | confirmed from the Study Edition | Genesis 6:16 / 1. Mose 6:16 | Hebrew *tsohar* (German footnote: *zóhar*). Both footnotes name a second view: a roof sloping about one cubit. See `docs/history-notes.md`, B1 |
| entrance (in the side) | Eingang | confirmed from the Study Edition | Genesis 6:16 / 1. Mose 6:16 | The word in the commission. Genesis 7:16 / 1. Mose 7:16 has "door" / "Tür" for what Jehovah shut |
| door | Tür | confirmed from the Study Edition | Genesis 7:16 / 1. Mose 7:16 | |
| lower deck, second deck, third deck | unteres Deck, mittleres Deck, oberes Deck | confirmed from the Study Edition | Genesis 6:16 / 1. Mose 6:16 | English numbers the decks; German names the three by position |
| male and female | Männchen und Weibchen | confirmed from the Study Edition | Genesis 6:19 / 1. Mose 6:19 | 1. Mose 6:20 has "je zwei" |
| food | Nahrungsmittel | confirmed from the Study Edition | Genesis 6:21 / 1. Mose 6:21 | The verse has the form "Nahrungsmitteln" |
| violence | Gewalt | confirmed from the Study Edition | Genesis 6:11-13 / 1. Mose 6:11-13 | |
| ruined | verdorben | confirmed from the Study Edition | Genesis 6:11-13 / 1. Mose 6:11-13 | The condition of the earth |
| sons of the true God | Söhne des wahren Gottes | confirmed from the Study Edition | Genesis 6:4 / 1. Mose 6:4 | An English footnote in 6:1-4 says the phrase refers to angels |
| men of fame | berühmte Männer | confirmed from the Study Edition | Genesis 6:4 / 1. Mose 6:4 | The verse has "berühmten Männer" |
| Noah | Noah | confirmed from the Study Edition | Genesis 5:29; 6:10 / 1. Mose 5:29; 6:10 | |
| Shem, Ham, Japheth | Sem, Ham, Japhet | confirmed from the Study Edition | Genesis 6:10; 7:13 / 1. Mose 6:10; 7:13 | |
| Lamech | Lamech | confirmed from the Study Edition | Genesis 5:25-31 / 1. Mose 5:25-31 | Noah's father. Not the Lamech of Genesis 4 |
| Methuselah | Methusalah | confirmed from the Study Edition | Genesis 5:21-27 / 1. Mose 5:21-27 | German is not "Methusalem" |
| Enoch | Henoch | confirmed from the Study Edition | Genesis 5:21-24 / 1. Mose 5:21-24 | |
| Nephilim | Nephilim | confirmed from the Study Edition | Genesis 6:4 / 1. Mose 6:4 | Never given to a single person by name (decision 11) |
| Tubal-cain | Tubal-Kain | confirmed from the Study Edition | Genesis 4:22 / 1. Mose 4:22 | |
| Cain, Abel | Kain, Abel | confirmed from the Study Edition | Genesis 4 / 1. Mose 4 | |
| household | Hausgemeinschaft | confirmed from the Study Edition | Hebrews 11:7 / Hebräer 11:7 | The game's own German texts say „Familie“; open question in `docs/content-check.md` |
| preacher of righteousness | Prediger der Gerechtigkeit | confirmed from the Study Edition | 2 Peter 2:5 / 2. Petrus 2:5 | |
| Flood | Sintflut | confirmed from the Study Edition | Genesis 7 / 1. Mose 7 | |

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
