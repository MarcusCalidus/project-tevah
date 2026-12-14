# Tier 1 rules

Written 2026-12-05 by the lead agent, under Marco's answer 3 in `docs/decisions.md`: the lead writes the detailed rules, builds on them at once, and Marco corrects them when he reviews.

**How to read this file**

- The concept in `docs/` fixes the systems. This file fills in what the concept leaves open: lists, formulas and numbers.
- Everything here that scripture does not state is a **game assumption** and gets an entry in the in-game notes view (section 17).
- **Every number is provisional.** Numbers live in `src/sim/data/` and are tuned by the balance pass. A change to a number is the lead's to make. A change to a rule (a sentence in this file) comes to Marco first if it touches theology, a failure condition, a hard rule or scope.
- Statements about what scripture says are taken from the concept's tables, with the concept's references. Nothing here was written from memory of a verse, and the wording of every reference is checked by the `content` agent on wol.jw.org and then by Marco.

## 1. Time

- One turn is one season. A year has four turns, in this order: `sowing`, `growing`, `harvest`, `fallow`. The names shown to the player are farming names, and the game shows no cold, snow, frost or falling rain (decision 21). The names are content (`needs-check`).
- The campaign starts in the `sowing` season of year 1, right after the commission.
- There is no deadline. The target for balance is about 45 years (180 turns) for a careful player. The game's texts say that no verse gives the building time and that the publications speak of perhaps 40 to 50 years (decision 49).

## 2. Map

- One map, the same in every game: generated from a fixed map seed and checked by tests against the constraints below.
- Pointy-top hexes in a rectangle of 24 columns by 16 rows, stored in axial coordinates.
- Terrain and movement cost per hex entered:

| Terrain | Cost | Notes |
| --- | --- | --- |
| `plain` | 1 | |
| `field` | 1 | Fertile ground that can be farmed. Fertility 0.8 to 1.2, fixed per hex |
| `forest` | 2 | Resinous wood. Holds timber (40 to 90 logs at full growth) |
| `hill` | 3 | |
| `water` | blocked | River or lake. A river reaches the map edge or a lake |
| `ford` | 2 | The only places where a river can be crossed |
| `tarpit` | 1 | Does not run out |
| `settlement` | 1 | People of the world of that time. Target of the warning |
| `home` | 1 | The household's dwelling, larder and store |
| `ark` | 1 | The ark's footprint: the ark and its building ground, 24 hexes (see below). The build site is its hex next to `home` |

- **The ark's footprint** (decision 79). A hex on the map is 20 m across, and the ark stands at the people's scale, as houses and people do. It stands on a row of 8 hexes from west to east, long enough for the largest design on offer (350 by 60 cubits, about 156 by 27 m). The rows above and below that row, in the same 8 columns, are its building ground, because the ark is wider than one row. These 24 hexes have terrain `ark`, belong to the home region and are explored from the start. Nothing else lies on them: no field, forest, hill, water, ford, tar pit or settlement, and no river runs through them. The footprint lies at least two hexes from every edge of the map.
- **The build site** is the end of the ark's row next to `home`, called the `ark` hex. Path costs `d` are measured from it.
- **The footprint is one place for orders** (the lead's reading of decision 79). An order at the site given on any hex of the footprint is the same order on the `ark` hex: the same work, the same path cost, and members with the same task on different footprint hexes are one team. At the season's end they stand on the `ark` hex. `store` given on the footprint is the same order on `home`. `explore` is not possible there: the footprint is explored from the start. So no order leaves a member on the footprint anywhere but on the `ark` hex.
- Constraints on the generated map: `home` and the `ark` hex are neighbours, west of the centre, and `home` is not on the footprint. At least 6 `field` hexes lie within 3 steps of `home`. Forest lies in three belts by path cost from the site: near (cost 3 to 6, about 8 hexes), middle (7 to 12, about 20 hexes) and far (13 to 20, about 40 hexes). Two groups of tar pits lie at path cost of about 8 and about 14. Three settlements lie at path cost 9 to 16; one or two of them have a smith, and one or two are tent camps or have tents beside their houses (section 22; decisions 40 and 41). One river crosses the map with two or three fords.
- Fields next to a settlement belong to that settlement. The household does not farm them: an order to do so is not possible.
- **Regions.** The map is divided into 9 named regions. The home region contains `home`, the whole footprint and the nearest fields. One far forest region and the home region are *protected*: they never become unsafe. Every other region has a danger weight of 1, 2 or 3; a region with a settlement has 3.
- **Fog.** At the start, hexes within 3 steps of `home` and the hexes of the ark's footprint are explored. At each season's end, hexes within 2 steps of every family member are explored. Orders can target explored hexes only; `explore` can also target an unexplored hex that touches an explored one.
- **Path cost** between two hexes is the cheapest sum of entry costs over explored hexes. Hexes in an `unsafe` region are blocked. The path cost from the site to a hex is called `d` below.

## 3. The household

Eight members, all adults from the start, with these ids: `noah`, `noah_wife`, `shem`, `shem_wife`, `ham`, `ham_wife`, `japheth`, `japheth_wife`. The game shows role names only (decision 11).

- Every member can do every task, the warning included (decision 48).
- **Practice.** A member gains one practice point in a task group for each season worked in it, if the work produced something. A season of hewing with no logs at the site teaches nothing. The groups are `fell`, `haul`, `hew`, `join`, `tar` (gathering, boiling, coating), `farm`, `store`. Practice gives a level, shown in words:

| Level | Practice points | Work multiplier |
| --- | --- | --- |
| 0 | 0 | 1.00 |
| 1 | 4 | 1.15 |
| 2 | 12 | 1.30 |
| 3 | 28 | 1.45 |

## 4. The season plan

Each season the player sets, for the whole household:

| Setting | Values | Cost in work | Effect |
| --- | --- | --- | --- |
| `worship` | `none`, or one format: `account`, `retell`, `prayer`, `prepare` | 4% | Section 12 |
| `prepareTopic` | `ridicule` or `violence`; only with `prepare` | | Section 12 |
| `rest` | on or off | 6% | Section 12 |
| `talk` | on or off; only while a disagreement is open | 20% for the four members of the two couples | Section 12 |
| `comfort` | on or off; only in the two seasons after a death | 5% | Section 12 |
| `focusSkill` | one skill that can be learned, or none | | Section 6 |

and gives each member one order (section 5). Design changes (section 8) take effect at once and are not part of the season's resolution.

- **A new season's plan starts with rest days kept** (decision 89): `rest` on, `worship` `none`, `talk`, `comfort` off, every member on `stay`. The worship evening stays a choice the player makes each season. "Same as last season" copies the orders only.
- **The skill in focus stays** (decision 123): a new season's plan keeps last season's `focusSkill` until that skill is learned or the player changes it. When it was learned in the season just ended, the new plan has no focus, and no other skill is chosen for the player. A new campaign starts with none. A season begun again (after "not yet as commanded", or by hand) keeps the plan it had, its focus included. A return to an earlier year keeps the skill in focus if it can be the focus in that year (the lead's reading). Skills already learned are never lost.

## 5. Orders

A member's **work** in a season is

`work = 10 × practice × team × unity × plan × travel × skill × tools`

- `practice`: the multiplier from section 3.
- `team`: `1 + 0.1 × (n − 1)`, at most 1.3, where `n` is the number of members with the same task on the same hex.
- `unity`: the factor from section 12.
- `plan`: 1 minus the costs from section 4.
- `travel`: for every task except `haul`: `1 − 0.02 × d`, at least 0.5.
- `skill`: the multiplier of a learned skill, where one applies (section 6).
- `tools`: the factor from the state of the tools the task uses (section 22).

| Task | Where | Needs | Result |
| --- | --- | --- | --- |
| `fell` | a `forest` hex | | `work` logs, limited by the hex's timber, added to the pile on that hex |
| `haul` | a hex with a pile | | Brings `30 × practice × team × unity × plan × skill ÷ (1 + 0.25 × d)` units from that pile to the site. The order names the cargo: logs or raw tar |
| `hew` | `ark` | | Turns `work` logs at the site into the same number of beams |
| `join` | `ark` | the current stage's skill; every design section the stage waits for is set (section 8) | Builds `0.8 × work` beams into the current timber stage |
| `gather_tar` | a `tarpit` hex | | `0.6 × work` raw tar, added to the pile on that hex |
| `boil_tar` | `ark` | `tar_boiling` | Turns `0.8 × work` raw tar at the site into pitch |
| `coat` | `ark` | `hull_coating`, current stage is the coating | Applies `0.6 × work` pitch to the coating stage |
| `farm` | a `field` hex | not in `fallow` | Section 9 |
| `store` | `home` | `food_drying`; the compartments stage is finished (section 9) | Turns `1.5 × work` food from the larder into ark stores |
| `explore` | see section 2 | | Explores all hexes within 4 steps of the target |
| `warn` | a `settlement` hex | | Section 13 |
| `visit_smith` | a `settlement` hex that has a smith | at least one named set is below 100, and the larder holds its price beyond this season's meal | Section 22 |
| `stay` | `home` | | Nothing. The default order |

- `ark` in the table above is the build site. The whole footprint is one place for orders (section 2): `hew`, `join`, `boil_tar` and `coat` may be given on any of its hexes and count as given on the `ark` hex; `store` given there counts as given on `home`.
- A member is on the hex of the order at the season's end. This is the position that the safety check uses (section 11).
- An order that is not possible (unexplored target, blocked path, missing skill, farming in `fallow`) is treated as `stay`. The interface does not let the player give one.
- Work started in one task can be used by another in the same season: logs felled this season can be hauled, hewn and joined this season. Tasks are resolved in the order of section 16.
- The stage that is current when the season starts is the only stage worked on in that season. If it is finished before every member's work is used, the rest of that work builds nothing, and the beams or the tar stay in stock. So a member joins or coats only with the skill and the material of that stage, and no stage is ever started in the season in which the one before it was finished.

## 6. Know-how: ten skills

The household learns one skill at a time, the `focusSkill`, which stays in focus from season to season until it is learned or the player changes it (section 4, decision 123). In each season it gains one learning point for every member whose task is one of the skill's practice tasks and whose work produced something. A skill is learned when its points reach its cost, and its earlier skill must be learned first.

| Skill | Earlier skill | Practice tasks | Cost | Effect |
| --- | --- | --- | --- | --- |
| `carpentry` | | `hew` | 6 | Allows the frame stage and the `join` task |
| `joinery` | `carpentry` | `hew`, `join` | 14 | Allows the entrance, the deck stages and the compartments. `join` × 1.2 |
| `scaffolding` | `joinery` | `join`, `hew` | 18 | Allows the third deck and the window. `join` × 1.15 on top |
| `felling_craft` | | `fell` | 8 | `fell` × 1.25 |
| `log_sledges` | `felling_craft` | `haul` | 12 | `haul` × 1.4 |
| `tar_boiling` | | `gather_tar` | 8 | Allows `boil_tar` |
| `hull_coating` | `tar_boiling` | `boil_tar`, `coat` | 12 | Allows the coating stage. `coat` × 1.25 |
| `field_care` | | `farm` | 8 | Crop × 1.25 |
| `food_drying` | `field_care` | `farm` | 10 | Allows `store` |
| `store_keeping` | `food_drying` | `store` | 12 | Less spoilage (section 9) |

The tree has four branches (building, timber, tar, food) and is drawn left to right. There are no eras.

`scaffolding` can also be practised by hewing, so that a household that reaches the third deck without it can still learn it. With `join` alone it could not: joining the third deck needs the skill itself.

## 7. Build stages

The ark is built in this fixed order. Each stage needs one skill and one material. The amounts are for the commanded design; a different design changes them (section 8). They are those of decision 90 (every amount times 1.2 on 2026-12-06; it lifts decision 53). The entrance is the second stage, right after the hull's frame (decision 91).

| # | Stage | Skill | Material | Amount | Design section | Waits for the sections |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `frame` | `carpentry` | beams | 720 | hull | hull, door |
| 2 | `door` | `joinery` | beams | 60 | door | hull, door |
| 3 | `deck_1` | `joinery` | beams | 276 | decks | hull, decks |
| 4 | `deck_2` | `joinery` | beams | 276 | decks | hull, decks |
| 5 | `deck_3` | `scaffolding` | beams | 276 | decks | hull, decks |
| 6 | `compartments` | `joinery` | beams | 432 | compartments | hull, compartments |
| 7 | `coating` | `hull_coating` | pitch | 480 | coating | hull, coating |
| 8 | `window` | `scaffolding` | beams | 36 | window | hull, window |

- The number of deck stages follows the design: a design with 2 decks has 2 deck stages, one with 4 has 4. Every deck above the second needs `scaffolding`.
- A stage is finished when the material built into it reaches its amount. Amounts are rounded to whole units.
- The current stage is the first stage in this order that is not finished. **The hull's frame waits for the hull and the entrance** (decision 91): it cannot be worked on until both sections are set, so the walls always go up with the opening left out. The entrance itself (its frame, panel and ramp) is the stage right after the frame.
- The entrance keeps `joinery` (the lead's reading of decision 91, not decided by the maintainer). Measured with the reference strategy on 60 seeds, `joinery` is learned 33 to 36 seasons before the frame is finished, and no season passes with the entrance current and `joinery` not learned; a careful player does not wait idle after the frame. A player who never makes `joinery` the focus waits, as before for the decks.
- The concept calls stage 1 "keel and frame". The lookup of 2026-12-05 found that *Insight on the Scriptures*, "Ark", describes a chest-like vessel with a flat bottom and does not mention a keel (`docs/history-notes.md`, B1). The id stays `frame`. The name shown to the player is "hull frame", German „Rumpfrahmen“ (decision 17).
- Stage 2 builds what Genesis 6:16 calls the entrance in the side (German „Eingang“). Genesis 7:16 has "door" (German „Tür“). The id stays `door`; the name shown follows the commission.
- **Campaigns saved before decisions 90 and 91** (save format 4 and older) load with each stage's built share kept: a frame built to 300 of 600 is built to 360 of 720, a finished stage stays finished, and every section that was checked stays checked. The stage order alone then places the campaign: one that built past the frame without an entrance has the entrance as its current stage, to be set if it is not and then built, and its later stages wait with what they hold. Until the entrance is built, such a campaign holds what the rules never make otherwise: material in stages after the current one, and sections checked after the entrance's. Lamech's death, if it was told, is not told again.

## 8. The design step

Before a stage can be worked on, the player sets the parameters of the design sections it waits for (section 7: the hull and its own section; the frame waits for the hull and the entrance) on the build-design screen. The sections are listed in the order hull, entrance, decks, compartments, coating, window (decision 91). The screen shows the commission as a text panel with its reference and a link to Genesis 6 on wol.jw.org, next to the parameters.

| Section | Parameter | Options | As commanded | Reference | Effect of the option on cost |
| --- | --- | --- | --- | --- | --- |
| hull | `hull_material` | `resinous`, `any_wood` | `resinous` | Genesis 6:14 | `any_wood`: all timber amounts × 0.85 |
| hull | `hull_length` (cubits) | 200, 250, 300, 350 | 300 | Genesis 6:15 | see below |
| hull | `hull_width` (cubits) | 40, 50, 60 | 50 | Genesis 6:15 | see below |
| hull | `hull_height` (cubits) | 20, 30, 40 | 30 | Genesis 6:15 | see below |
| door | `door_position` | `side`, `end`, `top` | `side` | Genesis 6:16 | none |
| decks | `deck_count` | 1, 2, 3, 4 | 3 | Genesis 6:16 | One deck stage per deck |
| compartments | `compartments_layout` | `compartments`, `open_holds` | `compartments` | Genesis 6:14 | `open_holds`: amount × 0.4 |
| coating | `coating_sides` | `inside`, `outside`, `both` | `both` | Genesis 6:14 | One side only: amount × 0.5 |
| window | `window_gap` (cubits) | 1, 2, 3 | 1 | Genesis 6:16 | none |

- The size factor is the mean of `length ÷ 300`, `width ÷ 50` and `height ÷ 30`. It multiplies every timber amount and the pitch amount.
- The point of the cost effects: a smaller or simpler ark is cheaper, so the player is tempted to cut corners. The check below is what stops that. The lesson is the concept's: obedience in detail, not speed.
- **The check.** When the last stage of a design section is finished, the section is compared with the commanded values. If any parameter differs, the season fails with `design_mismatch` (section 15). The message names the section, not the parameter, and opens the design screen with the commission panel.
- The footnote on Genesis 6:16 gives two readings of the window (an opening for light, or a roof sloping about one cubit). The parameter `window_gap` stays, and its label is worded to fit both: it speaks of the window and a number of cubits and does not say "below the top" (decision 19; `docs/history-notes.md`, B1). The notes view names both readings.
- A section can be changed until its check has passed. After that it is locked. Changing a section whose stage is under way recalculates the amount; material already built in is kept up to the new amount, and any excess is lost.
- **The hull's check does not look at the entrance**, and the entrance's check comes when its own stage is finished (decision 91).
- What follows for the entrance (the lead's reading of decision 91, in the spirit of the rule above): every stage's amount follows the hull's size, the entrance's too. A changed hull changes the entrance's amount; while the frame is under way the entrance holds nothing, so nothing of it is lost. If the frame is finished with a hull that is not as commanded, the season fails (`design_mismatch`) and changes nothing, the entrance included. The entrance's place (`door_position`) changes no amount: changing it while the frame is being built keeps every beam of the frame (the walls are closed where the opening was and left open where it now is, at no cost), and changing it while the entrance is being built keeps what the entrance holds. Once set, a section cannot be unset, so the frame never waits again after it has begun.

## 9. Food

- Two stocks: the **larder** (fresh food) and the **ark stores** (preserved food for the year on board; decision 29).
- The household starts with 60 food in the larder.
- **Farming.** A `field` hex keeps two values per year, `sown` and `tended`.
  - In `sowing`: `sown` grows by the farmers' `work`, up to 20 per field.
  - In `growing`: `tended` grows by the farmers' `work`, up to the field's `sown`.
  - In `harvest`: the crop is `sown × (1 + tended ÷ sown) × fertility`, times 1.25 with `field_care`. Farmers bring in up to `3 × work` of it. The harvest goes to the larder.
  - At the end of `fallow` both values return to 0. A crop that nobody harvested is lost.
- **Eating.** At the season's end the household eats 8 food, from the larder first and then from the ark stores. If both together hold less than 8, the season fails with `food_out`.
- **Spoilage**, after eating: the larder loses 10% per season and the ark stores 4%. With `store_keeping`: 6% and 1.5%.
- **The forecast** that the player sees counts the food in stock and the crop that the sown and tended fields are expected to give, and says whether the food lasts until the next harvest. It warns when it will not, seasons before the household would run out.
- **Target.** The ark stores are full at 240. This stands for one year of food and water for the household and the animals (Genesis 6:21 for the food; that the stores stand for water too is a game assumption, decision 50).
- **Storing waits for the compartments** (decision 51). Food can be put into the ark only once the compartments stage is finished: before that there is nowhere to put it. So filling the ark stores is work of the last years, and spoilage makes its timing matter. The household may eat from the ark stores when the larder is empty.

## 10. Timber and tar

- A `forest` hex loses the logs that are felled on it. It grows back by 1.5% of its full amount per season, but only up to half of its full amount (decision 54): a stand that has been felled does not become the forest it was within the campaign. A hex that still holds more than half does not grow.
- Logs, raw tar, beams and pitch do not spoil.
- A pile on a hex in an `unsafe` region cannot be reached until the region is safe again.

## 11. Violence

- The world's violence level starts at 10 and rises by 0.35 per season, up to 80. It never falls.
- A region is `safe`, `threatened` or `unsafe`. Protected regions are always `safe`.
- At the season's end, each `safe` region becomes `threatened` with a chance of `level ÷ 100 × weight × 0.12`.
- A `threatened` region is shown to the player for one whole season. It can still be entered and crossed during that season. **At that season's end it always becomes `unsafe`.**
- An `unsafe` region stays so for 2 to 5 seasons (drawn from the seed and not shown), then is `safe` again.
- **The safety check.** After the changes above, if any member's position lies in an `unsafe` region, the season fails with `member_in_danger`. The player can always avoid this, because `threatened` is announced a season ahead; the interface warns before it accepts an order into a `threatened` region.
- **Named events.** When the level first reaches 18, 30, 42 and 54, a named event is told in a text panel with its reference (Genesis 6:4, 11-13). Each one makes one region, chosen in the map data, `unsafe` for 8 to 12 seasons, after one season as `threatened` like any other. Family unity drops by 5.
- If the region of a named event is already `threatened` or `unsafe` when the event comes, it is `unsafe` at once, for 8 to 12 seasons from then.
- When a region next to the home region becomes `unsafe`, unity drops by 2.
- Nobody in the household fights, and no order exists that does. The only answer to danger is to stay away.

## 12. Family unity

Unity is a value from 0 to 100 that starts at 95. The player never sees the number, only a word:

| Value | Word (id) | Work factor |
| --- | --- | --- |
| 95 to 100 | `close` | 1.00 |
| 80 to 94 | `steady` | 0.96 |
| 65 to 79 | `strained` | 0.90 |
| 50 to 64 | `tense` | 0.82 |
| 25 to 49 | `divided` | 0.70 |
| 1 to 24 | `breaking` | 0.55 |

Unity has no decline of its own. It changes only as follows:

| Cause | Change |
| --- | --- |
| Worship evening kept this season | +1, and +1 more if the format differs from the last evening that was held |
| Worship neglected | −3 the first season, −5 the second in a row, −7 from the third |
| Rest days kept | 0: rest prevents a loss and adds no gain |
| Rest neglected | −4 the first season, −5 the second in a row, −6 from the third |
| Ridicule after warning (section 13) | −3 once in a season, however many of that season's visits met ridicule (decision 60). That people mocked is not in a verse; it is a game assumption taken from how the publications portray the response |
| Ridicule near a settlement: a seeded chance of `level ÷ 100 × 0.3` per season if any member works within 2 steps of a settlement. A member who is there to warn does not count here; each warning visit has its own response (section 13) | −2 |
| Named violence event | −5 |
| A region next to the home region becomes `unsafe` | −2 |
| A disagreement between two couples is open: a seeded chance of 6% per season that one begins | −2 per season while open, from the season it begins |
| The disagreement is talked through (`talk`) | It ends; +2 |
| The death of Lamech (section 14) | −20 |
| `comfort` in one of the two seasons after it | +8 each |

- The first worship evening of a campaign counts as a different format.
- **Prepared.** A worship evening with the format `prepare` and a topic makes the household prepared for that topic for the next 4 seasons. While prepared, a drop from that topic (ridicule or violence) is halved.
- A halved drop is rounded towards zero: −3 becomes −1, −5 becomes −2, −2 becomes −1. Unity is always a whole number. The drop at Lamech's death is never halved.
- The format `prepare` needs a topic. Without one the evening counts as a worship evening and prepares for nothing.
- If unity reaches 0, the season fails with `unity_lost`.
- The worship evening's content is a text panel chosen from the season's format: an account from before Noah's time (Genesis 1 to 5), Enoch's warning (Jude 14, 15), or the instructions for the ark. Which accounts Noah knew is a game assumption, and the notes view says so.

## 13. The warning (option C)

- `warn` is an order for any member of the household (decision 48) on an explored `settlement` hex that is not in an `unsafe` region. It uses that member's whole season. More than one member may warn in a season, at the same settlement or at different ones; each visit has its own response.
- The response is told as text and is one of two kinds, drawn from the seed with even odds: `ridicule` or `indifference` (the concept cites Matthew 24:38, 39). Nobody converts.
- Ridicule lowers unity as in section 12, once in a season however many visits met it (decision 60). A second or third member who warns costs that member's season and no further unity. Indifference changes nothing.
- What follows from this, measured in step 2d and by its review (40 seeds, 40 years, worship held every season in changing formats, rest kept): with several members warning, some visit meets ridicule in most seasons. A household that is prepared for ridicule bears that for the whole campaign: unity never fell below 88, with one warner or with all eight. A household that is not prepared loses unity when several warn every season: with three warners unity was lost on all 40 seeds, in years 17 to 24; with two, on 33 of 40; with one, never (lowest value 47). The worship evening gives its +2 only when its format changes from season to season. The household can be prepared for ridicule and for violence at the same time, through two `prepare` evenings (section 12).
- **This stays** (decision 64): preparing matters. The plan shows a note when more than one member warns and the household is not prepared for ridicule.
- The game keeps no count of warning visits and shows none. It remembers only the season of the last visit by anyone of the household. If a year begins and nobody has warned for four seasons or more, a reminder panel is shown (the concept cites 2 Peter 2:5). The reminder has no effect, and neglect never fails the game.

## 14. The death of Lamech

- When the coating stage becomes the current stage, Lamech's death is told in a text panel at the end of that season (the concept cites Genesis 5:28-31).
- The text names no number of years before the Flood. The notes view says that the timing in the game is an assumption (decision 10).
- Methuselah's death is not part of tier 1.

## 15. Failure

| Id | Condition | From the concept |
| --- | --- | --- |
| `food_out` | Larder and ark stores together hold less than the household eats | Yes |
| `member_in_danger` | A member ends the season in an `unsafe` region | Yes |
| `design_mismatch` | A finished design section differs from the commanded design | Yes |
| `unity_lost` | Unity reaches 0 | Yes |

- A failed season changes nothing: the game returns to the state at the start of that season and shows the message "not yet as commanded" with the reason.
- Design changes that the player made during the failed season are kept, so that a design can be corrected after `design_mismatch`. Restarting the season by hand discards them.
- The same plan gives the same result again, so the player has to change the plan (section 18).
- At the start of every year the game keeps a restore point. The player can return to the start of any earlier year. Returning discards the later restore points.
- Not failures: ridicule, indifference, a blocked route, slow progress, a neglected warning.

## 16. Order of one season's resolution

1. Orders that are not possible become `stay`.
2. Work is done in this order: `explore`, `fell`, `gather_tar`, `haul`, `hew`, `boil_tar`, `join`, `coat`, `farm`, `store`, `warn`, `visit_smith`. The `tools` factor of a season is the one the tools have at its start.
3. Stages that are finished are closed; a finished design section is checked (`design_mismatch`).
4. Practice and learning points are added.
5. Events: the warning's response, ridicule near a settlement, a new disagreement, a named violence event, Lamech's death.
6. Unity changes (`unity_lost`).
7. The household eats (`food_out`); food spoils; in `fallow` the fields are cleared.
8. Regions change; the safety check runs (`member_in_danger`); the violence level rises.
9. Fog lifts round the members; forests grow.
10. Completion is checked (section 19). The turn number rises. If a new year begins, a restore point is kept.

A failure at any step ends the resolution, and nothing of it is kept.

## 17. Game assumptions for the notes view

Each line below becomes one entry in the notes view, written by the `content` agent and marked as a game assumption. The list grows whenever a rule is added.

1. The map, its regions and its places are invented. The account does not say where the ark was built.
2. Dividing the year into four turns, and their names.
3. The tools, tasks and working methods, and how much one person does in a season.
4. That every member of the household does every kind of work.
5. The ten skills and their order.
6. The amounts of timber and tar, and splitting the building into eight stages.
7. The options on the design screen other than the commanded ones.
8. That forests thin out near the site and grow back slowly.
9. How food is grown, how fast it spoils, and the size of the store.
10. The regions that become unsafe, when, and for how long.
11. The named events about the violence of that time: the account says the earth was full of violence and that the Nephilim lived then (Genesis 6:4, 11-13); the single events are invented.
12. The people of the settlements and everything they say.
13. How the warning is shown. The account calls Noah a preacher of righteousness (2 Peter 2:5) and does not describe how he preached. That members of his family warned with him follows how the publications portray it. That people mocked is not in a verse either: what Jesus said of that time is that they took no note (Matthew 24:38, 39).
14. The reminder when no warning visit was made for a year.
15. Family unity as a value, and everything that raises or lowers it.
16. The family worship evening, its formats and its topics. They are practices recommended to families today; the account does not record them of Noah's household.
17. Which earlier accounts Noah's household knew.
18. Disagreements between the couples.
19. The moment at which Lamech's death is told.
20. Restarting a season and returning to an earlier year. These are aids for the player; the account has one course of events.
21. That the tar was boiled before it was put on. The account says only that the ark was covered with tar inside and outside (Genesis 6:14).
22. The tools. Metal tools existed before the Flood (Genesis 4:22); which tools the household used is not stated. The game shows axes, adzes and mallets and no saw (decisions 22 and 56).
23. The clothing of the people.
24. The kind of tree. The account says resinous wood (Genesis 6:14); which tree that was is not known for certain.
25. The look of the ark's roof and window, with the roof's lip over the light gap (decision 134), and the number and layout of its compartments.
26. How long the building took. No verse gives the time. The publications speak of perhaps 40 to 50 years.
27. The houses. They are drawn after houses of ancient Israel: mud walls and flat roofs. The account does not describe the houses of Noah's time.
28. Tent dwellers and their livestock in the settlements. The account names tent dwellers with livestock before the Flood (Genesis 4:20) and does not describe their camps.
29. The smith, the wear of tools, and that the household has its tools repaired for food. The account says that tools of copper and iron were forged (Genesis 4:22); the trade is invented. That people bought and sold in Noah's time is the game's assumption (decision 47): what Jesus said of Noah's day names eating, drinking and marrying, and buying and selling are named for Lot's day. That the smith also makes weapons is the game's assumption unless the sources are found to state it.
30. Unexplored land and exploring.
31. Fields that belong to a settlement and are not farmed by the household.
32. Learning skills by practice.
33. A level of violence that keeps rising through the campaign.
34. Rest days, and time set aside to comfort one another after a death.
35. The building site: that the ark was built on open ground beside the household's home, with room to work along both its long sides. The account gives the ark's size (Genesis 6:15) and does not describe where or how the site was laid out.
36. The order of building: that the ark is built in a fixed order of stages, with the entrance planned together with the hull and built right after the hull's frame, so that the walls go up with the opening left out (decision 91). The account names the entrance among the ark's parts (Genesis 6:16) and gives no order of building.
37. Heavier timbers at the ark's corners, and the timber blocks its hull rests on while it is built (decision 134). The account gives the ark's material, size and parts (Genesis 6:14-16) and describes neither. The entrance's frame and the ramp of earth and timber up to it are told in the entrance's own entry, `note.assumption.entrance`.
38. The music's instruments (decision 120). The account names the harp and the pipe for the time before the Flood (Genesis 4:21); that the game's music also uses drums, wordless voices, strings and horns is the game's own choice. The music was written for the game.
39. The feeding troughs with hay and the posts to tie an animal to, drawn in the open holds (decision 237). The account does not say how the inside of the ark was fitted out or how the animals were kept and fed there (Genesis 6:14, 19-21).
40. The low stone pens at the settlements and the look of the herd animals in and beside them (step 26e of the refactor to real time). The account speaks of herders before the Flood (Genesis 4:2, 20) and does not say how herds were kept in Noah's time or what the animals looked like; the pens are drawn after those of much later times.

## 18. Randomness

- The simulation never calls `Math.random` and never reads the clock.
- Every random draw is a pure function of the campaign seed, the turn number, a fixed tag for the purpose and an index: for example `(seed, turn, "region_threat", regionIndex)`. A draw does not depend on how many draws came before it.
- So the world's events for a season are fixed by the seed and the state at the season's start. Changing an unrelated order does not change them.

## 19. The end of tier 1

When, at a season's end, every design section has passed its check and the ark stores hold at least 240, the campaign is `complete` (decision 9). A closing text panel says that the ark stands as commanded and that the next phase follows in a later version. No further season can be played.
- **The closing texts** (decision 68): first the event "The ark stands" (`event.complete`), then, as the last panel of tier 1, the panel on Genesis 6:22 (`instruction.did_so`, marked `placement: 'complete'` in the content index). That panel is not shown among the instructions at the start. The order of the two was proposed by the `content` agent; the lead took it over, and it stands until the maintainer says otherwise.

## 20. What the simulation tells the interface

The simulation holds no text. A season's result is a list of entries, each an id with parameters, for example `{ id: "felled", params: { member: "shem", logs: 12 } }`. The interface looks a report entry up as `report.<id>` and an event as `event.<id>` in the translation files. A few events have their texts under other keys (the response to a warning under `response.<kind>.<variant>`, a worship evening under `worship.*`); the interface maps every id to its keys in one place. The forecast for a plan says, as yes or no, whether two or more of its `warn` orders are possible while the household is not prepared for ridicule in that season (decision 64); a `prepare` evening in the same plan does not change it, because it prepares for the seasons after it. Ids for events, instruction panels, worship topics and notes are listed in `src/content/` with their references and their check status.
- **An unset design section tells nothing.** While a design section is not set, nothing the simulation tells the interface depends on its commanded values. Its stages have no amount.
- **Which sections a stage waits for** (decision 91) is told as ids, never as text: `designMissing` lists the sections that must still be set before the current stage can be worked on, the hull first, in the player's view, in the forecast's `stage`, and for every stage in `stageStatus`. While the frame waits it is `["hull", "door"]`, `["hull"]` or `["door"]`. `designNeeded` is its first entry. A `join` order on a stage that waits is refused with `design_not_set`. While the deck count is not set, the list of stages holds one deck stage, `deck_1`, which every design on offer has; the further deck stages appear once the count is set. The years the build still takes count a section that is not set at the most any of its options would need.

## 21. What the player may see

Some values of the state are hidden from the player on purpose: the number behind family unity (only its word is shown), the world's violence level, how long a region stays unsafe, how long the household stays prepared, and the season of the last warning visit. The simulation gives the interface a view of the state that does not contain them. The interface and the map renderer work from that view and never from the full state.

The work factor of unity is shown only as its effect in the forecast (what an order is expected to produce), never as a number of its own.

## 22. Tools and the smith

Added on 2026-12-05 by Marco's decision 41. Everything in this section is a game assumption: the account says that tools of copper and iron were forged before the Flood (Genesis 4:22, as recorded in `docs/history-notes.md`) and says nothing of Noah's tools or of any trade.

- The household has two sets of tools: **felling tools** (axes; used by `fell`) and **shaping tools** (adzes and mallets; used by `hew` and `join`). Each set has a condition from 0 to 100 that starts at 100. The player sees it as a word.

| Condition | Word (id) | `tools` factor |
| --- | --- | --- |
| 60 to 100 | `sharp` | 1.00 |
| 30 to 59 | `worn` | 0.90 |
| 0 to 29 | `blunt` | 0.75 |

- **Wear.** Each member-season of `fell` that produced something lowers the felling tools by 1. Each member-season of `hew` or `join` that produced something lowers the shaping tools by 0.8. Condition never falls below 0, and tools never break: a blunt set still works, slowly.
- **The smith.** Some settlements have a smith (the map data says which; at least one, at most two). `visit_smith` is an order for any member on such a settlement's hex, if the hex is explored, can be reached and is not in an `unsafe` region. It uses the member's whole season. The order names one or both sets.
- **The price** is 6 food from the larder for each set, paid when the season is resolved. The household's meal comes first: a set is repaired only if the larder holds its price beyond what the household eats this season. If it does not, that set is not repaired and nothing is paid for it. When the larder covers one set only, the set in the worse condition is repaired; if both are in the same condition, the felling tools (the lead's reading). A set that is already at 100 is not paid for. There is no money in the game.
- **The repair** brings each paid set back to 100.
- A member at the smith's counts as working near a settlement for ridicule (section 12), and the safety check of section 11 applies as for any order.
- The household cannot repair its tools itself.
- **The smith's offer** (decision 46). On the household's first visit to a smith, an event is told once: the smith offers weapons, and the household declines. It has no effect and no choice.
- **Weapons** (decision 42). The smith's wares include weapons. The interface shows them in the wares list as wares that cannot be chosen, with a line that says the household does not take up weapons. The simulation has no order, state or value for a weapon, and none will be added.
- The forecast shows what an order is expected to produce with the tools as they are, and names a set that is `worn` or `blunt`.
- The reference strategy decides from the words the player sees (`sharp`, `worn`, `blunt`), never from the number behind them.
- The reference strategy sends a member when a set is `worn`, a smith can be reached in a region that is neither `unsafe` nor `threatened`, and the larder can spare the price.
