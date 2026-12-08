# Balance pass 4: values for the engine in ticks, proposed from measurements

2026-12-08 · `balance` agent · engine and harness at `fe750c8` (scratch copy `rtwp-22e-balance`)

This pass proposes values for `RT_WORK_FACTOR` (and leaves `HAUL_LOAD` and `CROP_LOAD` as they are) so that the careful player's campaigns land in the band of rules section 19. Every candidate was measured in the scratch copy and taken back afterwards; nothing in `src/` or `tools/` is changed by this report. It starts from the third pass (`2026-12-08-third-pass.md`), whose numbers this pass reproduced exactly before it changed anything (same 60 years of completion, seed by seed).

## How the numbers were made

| What | How | Time |
| --- | --- | --- |
| The careful player, 60 seeds, until complete or year 70 (turn limit 280) | a scratch script outside the repository (`/tmp/h22e/probe.ts`, the third pass's probe with more counters) that plays `CAREFUL` through `tools/campaign/run.ts` and `tick-driver.ts` exactly as `npm run campaign -- --engine rt --strategy reference` does, with a `TickObserver`; four processes of 15 seeds (1–15, 16–30, 31–45, 46–60). It keeps the run record the harness writes, plus per season: time by role and by what each member did, stocks and piles, the roles, every alert with whom it listed and what they were doing, and every load brought to the site. Its baseline run gave the third pass's numbers seed for seed | 7 min (base), 7 min 17 s (A), 7 min 29 s (B), on a machine with a load of 25 to 50 |
| 12-seed probes | the same script on seeds 1 to 12 (three per process) | about 2 to 3 min each |
| Each careless player with candidate A, seeds 1 to 10 | `npm run campaign -- --engine rt --strategy <name> --seeds 10 --first-seed 1 --turn-limit 280 --json … --markdown …`, the four side by side | 4 min 53 s |
| The bench with candidate A | `node tools/campaign/bench.ts --out tools/out/22e/A/rt-bench.md` | about 4 min |
| What-ifs of the careful player's faults | a copy of `rt-policy.ts` outside the repository (`/tmp/h22e/policy-x.ts`) with one switch per fault, read by the probe; the harness itself was not changed | 2 to 3 min each |

Candidate values were set with a small script that changes `RT_WORK_FACTOR` and `HAUL_LOAD` in `src/sim/data/rt.ts` and in the harness's mirror `tools/campaign/rt-rules.ts` together, so that the careful player reasons with the values it plays under. After each candidate: `git checkout -- src tools`, and `git status` clean. Results are in `tools/out/22e/<candidate>/` (not committed).

"Year" is the year of completion as the harness gives it; "exact" is the campaign's ticks ÷ 2,400. "Minutes" are minutes at 1×.

### The candidates

| Name | `RT_WORK_FACTOR` | `HAUL_LOAD` | Measured |
| --- | --- | --- | --- |
| base | as now: 1.5 for every task; 3 for `gather_tar`, `boil_tar`, `coat`, `store` | 45 | 60 seeds |
| farm 1 | `farm` 1, the rest as now | 45 | 12 seeds |
| farm 1, tar 1.5 | `farm` 1, the tar's three tasks 1.5, `store` 3 | 45 | 12 seeds |
| farm 1, tar 1.5, load 30 | as before | 30 | 12 seeds |
| **A** | **`farm` 1, every other task 1.5** | 45 | **60 seeds**, careless 4 × 10, bench |
| B | as A | 30 | 60 seeds |
| A, threat ×2 | as A, and `THREAT_FACTOR` 0.24 (a tier 1 value; only to measure the cost of more alerts) | 45 | 12 seeds |

## 1. The length of the build

### Sixty seeds

| | base (third pass) | A (proposed) | B |
| --- | ---: | ---: | ---: |
| Complete within 70 years | 60 | **59** (seed 18 stuck: section 2) | 59 (seed 11 stuck: section 2) |
| Year: least | 35 | 39 | 39 |
| Year: first quartile | 38 | 41 | 42 |
| **Year: middle** | **38** | **42** | **43** |
| Year: third quartile | 39 | 44 | 44 |
| Year: most | 43 | 47 | 50 |
| Exact: least, middle, most | 34.1, 37.6, 42.9 | 38.4, **41.2**, 46.4 | 38.7, 42.6, 49.1 |
| Inside 40 to 45 (year) | 14 | **56** | 50 |
| Lowest larder before the compartments | 3.1 (year 3, every campaign) | 4.8 (seed 50, year 13); 7.7 in 56 campaigns (year 2) | 6.6 (seed 23); 7.7 in 59 |
| Unity's worst word | tense once, strained 23, steady 36 | strained 18, steady 42 | strained 19, steady 41 |
| Failures | none | `food_out` in seed 18 (year 37), which the panel's restore points cannot undo | `food_out` in seed 11 (year 39), the same |

Years by histogram, A: 39 ×2, 40 ×2, 41 ×20, 42 ×15, 43 ×4, 44 ×11, 45 ×4, 47 ×1. By seed, A: 1:44 2:42 3:40 4:43 5:41 6:42 7:42 8:45 9:47 10:45 11:41 12:41 13:44 14:41 15:41 16:44 17:41 18:x 19:43 20:40 21:41 22:41 23:41 24:41 25:44 26:42 27:42 28:43 29:41 30:41 31:42 32:42 33:42 34:45 35:44 36:42 37:43 38:44 39:44 40:42 41:42 42:41 43:39 44:44 45:45 46:41 47:42 48:42 49:41 50:41 51:41 52:44 53:44 54:44 55:39 56:41 57:42 58:41 59:41 60:42.

### The 12-seed probes (seeds 1 to 12)

| Candidate | Exact: least, middle, most | Note |
| --- | --- | --- |
| base | 34.6, 37.4, 40.8 | |
| farm 1 | 37.5, 39.9, 42.5 | one farmer brings tier 1's crop; the household needs about a third of a farmer more |
| farm 1, tar 1.5 | 39.9, 41.4, 46.7 | the tar's line takes twice the member-seasons |
| farm 1, tar 1.5, load 30 | 39.8, 43.1, 46.0 | slower by the tar's haul; the logs' loads stay at about 20 (section 2) |
| A | 40.0, 41.7, 46.4 | the 60-seed run's first 12 |
| A, threat ×2 | 40.1, 42.9, 51.1 | section 4 |

### Stages (year.season, `sowing` = 1)

| Stage | A fastest (seed 55, year 39) | A middle (seed 40, year 42) | A slowest (seed 9, year 47) | A median of 59 | base median of 60 |
| --- | --- | --- | --- | ---: | ---: |
| frame | 14.3 | 14.3 | 14.1 | 14.5 | 13.3 |
| door | 15.1 | 15.4 | 15.1 | 15.5 | 14.3 |
| deck 1 | 20.2 | 20.4 | 20.1 | 20.3 | 19.0 |
| deck 2 | 24.1 | 25.2 | 23.4 | 24.3 | 23.0 |
| deck 3 | 29.1 | 29.2 | 28.2 | 29.0 | 27.5 |
| compartments | 34.3 | 36.3 | 35.2 | 35.3 | 34.3 |
| coating | 39.2 | 42.1 | 47.2 | 42.0 | 38.1 |
| window | 39.2 | 42.1 | 47.2 | 42.0 | 38.3 |

The timber stages take about a year longer each third of the campaign; the end (coating and stores) takes 6.5 years in the median instead of 3.75. In the slowest campaign the coating took twelve years: section 2, fault P3.

### What was short (A, share of member-ticks waiting, by the stage current at the season's end)

| Stage | Seasons | No logs at the site | No pile to haul | No raw tar | Other |
| --- | ---: | ---: | ---: | ---: | --- |
| frame | 3,260 | 7.3 | 4.1 | | |
| door | 263 | 5.7 | 0.8 | | |
| deck 1 | 1,154 | 6.2 | 0.6 | 0.7 | |
| deck 2 | 930 | 6.6 | 1.0 | 2.3 | |
| deck 3 | 1,064 | 9.9 | 0.7 | 4.7 | |
| compartments | 1,655 | 15.5 | 0.8 | 4.5 | beams 0.5 |
| coating | 1,608 | 1.8 | 1.0 | 1.8 | stores full 2.1, pitch 0.6 |

Logs at the site are still the household's shortage through the timber stages (a sixth of all time by the compartments, as in the third pass). Food is never short until the end, where it is the failure of seed 18.

### The household's time by kind (all campaigns)

| | Working | Walking | At home | Errand | Waiting | Idle |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| base | 45.3 | 20.8 | 4.9 | 5.9 | 23.1 | 0 |
| A | 52.1 | 19.4 | 5.1 | 5.7 | 17.6 | 0 |
| B | 51.3 | 20.4 | 5.1 | 5.6 | 17.6 | 0 |

By role, A (all 60): farmers 33.5 % of the household's time (base 29.8 %), working 61.8 % (base 50 %), waiting "fields need nothing" 12.3 % (base 20.1 %); hewers 18.6 %, waiting for logs 27.9 %; joiners 12.7 %, waiting for logs 20.4 %; haulers 11.7 %, walking 73.2 %, waiting for a pile 16.1 %; fellers 10.2 %, working 72 %; pitch workers 7.8 %, waiting for raw tar 25.1 % (base 45.5 %); tar gatherers 4.7 %; storekeeper 0.8 %.

Middle campaign of A (seed 40), household: working 52.8, walking 19.1, at home 4.9, errands 6.4, waiting 16.8, idle 0.

### The bench with A

One farmer on the best near field brings home 23.6 food in a plain year, which is exactly tier 1's for that field (23.6); with factor 1.5 the third pass measured 1.5 times tier 1. Two farmers on one field bring 45.6 (tier 1 47.2). The rest of the bench is as in the third pass, with the tar's tasks at half their former rate (a pitch worker alone 11.3 pitch a member-season).

## 2. Time wasted in a way a player would find silly

| # | What is seen | Cause | Kind | What would cure it |
| --- | --- | --- | --- | --- |
| P1 (corrected in section 7) | Haulers bring small loads. A, all campaigns: 5,967 loads of logs, **20.9 logs on average, 61 % under 20**, against a load of 45 to 91 (practice and sledges). Raw tar comes in loads of 52 | Fellers go to the nearest piece of wood that holds a season's work (`FELL_MIN_LOGS`, 15), and after one felling a piece regrows to at most half of its 40 to 90 logs, so the woods near the site are worked in pieces of 15 to 45. Each piece's pile is fetched in one partial load once the feller moves on (the hauler's rule lets nobody wait for more on a pile nobody adds to). At the end of a season, logs on piles averaged 40 in 2.8 piles, the largest 28; in a quarter of the seasons hewers waited for logs while 45 or more lay on piles | engine and rule (section 5's feller and hauler rules together), not a value | `HAUL_LOAD` 30 did not help (19.5 a load, B: 19.2). A feller who goes for the piece with the most timber, or a threshold of a load rather than a season's work, would make piles of a load; both are sentences of rules section 5 and are under "Needs a rule decision" |
| P2 | Hewers wait for logs 28 % of their time, joiners 20 %, while haulers wait for a pile 16 % | The timber line is limited by felling: about one feller (1.0 per season in every stage) against 1.6 to 1.8 hewers and 1.0 to 1.6 joiners who hew between joins. The share-out counts a feller at a season's base felling (15) and a hewer at 15, but the feller walks 21 % of the time and the joiners hew as well | policy | The share-out should count each line at what it measured, as the farming plan does with the crop (`cropShare`), and count joiners' hewing. Two what-ifs that did not help: haulers planned for 20-log loads (seeds 1–12, 40.9 middle against 41.7) and the left-over member made a feller instead of a hewer (41.4): the left-over is almost never there |
| P3 | At the end, all eight farm for two to three years while the coating stands (A, seed 9: years 36 to 39, 171 pitch in stock and 260 raw tar on piles; the coating took twelve years) | The farming plan aims for the whole of the stores' target (240) in one year. At one farmer's tier 1 crop that is more farmers than the household has | policy | Spread the stores over the years the coating still needs. What-if with the stores spread over three years: seeds 1–12, middle **40.5** (A 41.7), slowest 45.2 (A 46.4). So with this fix the middle of 60 would land at about 40, the low edge of the band: see section 6 |
| P4 | Pitch workers wait for raw tar (base 37 % in the middle campaign, A 25 % over all) while raw tar lies on piles at the pit (base, middle campaign: 140 to 330 from year 4 to 16) | The hauler's rule fetches raw tar first only when the site lacks it for the current stage and the next; until the coating is next, logs come first and raw tar only when no pile of logs can be reached. The careful player plans pitch workers from year 7 on | policy and engine together | A player can give one hauler a zone at the pit ("a zone may say where from"); the careful player never gives a hauler a zone. Fix for the harness's keeper: while pitch workers are planned, one hauler gets a zone at the chosen pit. Lowering the tar's factor (A) halves the wait because pitch workers boil twice as long for the same pitch |
| P5 | Raw tar left on a pile for years (base, seed 44: 39.9 from year 29 to the end) | Most likely: the coating's practice rule keeps one gatherer at the pit, so the pile counts as being added to, and a hauler sets out only for a full load (45 × practice × sledges, up to about 90), which a lone gatherer takes many seasons to reach. Not traced tick by tick | engine rule meets policy | The policy should not keep a gatherer at a pit once the raw tar needed is gathered (P6 makes that rule unnecessary with A) |
| P6 | `food_out` that the failure panel cannot undo: A seed 18 (year 37) and B seed 11 (year 39), and `no_worship` seed 2 (section 5) | Comfort after Lamech's death is taken when it is offered; the stay of two seasons fell on a sowing and growing (seed 18) or a harvest and sowing (seed 11), the year's crop was lost, and the household starved a year later. The comfort's food check counts one meal too few. Both restore points the panel offers (this year, the year before) lie after the comfort was taken, so the harness stops ("stuck"); a player could go back to any earlier year (rules section 13) | policy | Count one meal more in `planComfort` (the what-if: A seed 18 completes in year 41, B seed 11 in year 42, no failure). The harness could also try earlier years when both offered points fail at the same tick |

None of P1 to P6 is cured by `HAUL_LOAD` or `CROP_LOAD`. Of the values, only the tar's factor helps (P4, and the coating's skill in section 3).

## 3. The coating's skill

| | base | A |
| --- | --- | --- |
| `hull_coating` learned after the compartments were finished (the coating waited for it) | 7 of 60, at most 3.75 years | **0 of 60** |
| Year `hull_coating` learned: least, quartiles, most | 13, 14.75, 17.25, 26.5, 37.75 | 13.75, 15.5, 17.25, 19.75, 31.75 |
| Coating stage from start to end: least, middle, most (years) | 0.75, 3.75, 9.75 | 4.75, 6.5, 12 |

The skill is learned only by boiling and coating, and nobody may coat without it. With the tar's work at three times tier 1, the whole 480 pitch is 20 member-seasons of boiling, and in some campaigns it was all boiled while the focus was on other skills; after that the skill could only be practised by gathering and boiling pitch the ark does not need, which the careful player does with one member each at gathering, hauling and boiling (fix H3 of the third pass), at the pace of one gatherer. So the wait of 3.75 years was the factor of 3 and the policy's order of focus together, not the rule working as meant. With the tar at 1.5 the boiling takes 40 member-seasons and overlaps the years the focus is free; no campaign waits.

What a real player meets: the skill tree says what `hull_coating` needs, and a player who keeps it in focus while the pitch is boiled learns it in time. A player who boils all the pitch first meets a trap the game does not explain: the only way left to learn the skill is to make pitch nobody needs. That reads oddly (section "Needs a rule decision", R2).

## 4. Alerts that concern the family

| | base | A | A, threat ×2 (seeds 1–12) |
| --- | --- | --- | --- |
| Alerts that list somebody, one every (thirds of the campaign) | 19.9, 14.5, 11.6 min | 18.7, 11.7, 13.4 min | 10.6, 7.4, 7.1 min |
| All alerts, one every | 4.0, 2.6, 2.1 min | 3.9, 2.5, 2.0 min | 2.6, 1.7, 1.4 min |
| Between two that list somebody: quartiles, middle, most | 4, 7, 16; 79 | 4, 8, 15; 77 | 2, 5, 10; 40 |
| Per campaign: listing / all (middle) | 10 / 56 | 12 / 63 | 20.5 / 96.5 |
| In years 1 to 10, listing (middle per campaign) | 2 | 2 | |
| Exact years, seeds 1–12: middle, most | 37.4, 40.8 | 41.7, 46.4 | 42.9, **51.1** |

**What drives it.** Two of the nine regions are protected: the home valley and the western woods, where the near and the middle woods and all the household's fields lie. The careful player chooses woods and pits whose land is all safe. So an alert reaches the family only where somebody stands in or walks into one of the other seven regions. In A, of 3,795 alerts, 711 listed somebody (19 %); in 530 somebody stood inside, in 181 somebody was on the way in. Who was listed: a warning visit 297 (42 %), a tar gatherer 159, a hauler 131, a feller 124 (woods in the southern hills and along the rivers), a visit to the smith 58, exploring 47. By region: river bend 207 listing of 616, lower river 146 of 523, southern hills 129 of 350, far uplands 99 of 663, eastern plain 89 of 740, upper river 35 of 533, northern hills 6 of 370 (the woods there that a zone takes in lie in the protected part, 268 alerts with a zone in it and almost nobody inside).

**Decision 194** held back 588 region-seasons in A (base 491) in all 60 campaigns, about one in seven threats that would have come; by region: river bend 202, upper river 126, lower river 106, eastern plain 84, far uplands 70. It put off 8 named events by 19 season ends in all, as in the third pass. It lowers the rate of alerts a little and changes nothing in kind.

**What "every few minutes" would cost.** Doubling how often a region comes under threat (`THREAT_FACTOR` 0.12 → 0.24) brought the alerts that list somebody to one in 7 to 11 minutes, still not every few minutes, and cost the middle campaign 1.2 years and the slowest 4.7 (seed 6: 52 years). Unsafe land then closes tar pits and settlements for long spells. Getting to one in three to five minutes would need the rate three to four times today's, with more unsafe land than the build can bear; I did not measure it, and I do not propose it.

**My reading.** The careful player's low rate is the mark of care on this map, not of a quiet world: all regions together already raise an alert every two to four minutes, and the ones that concern the family come from the errands and the outlying work the player chooses. The target as worded cannot be met by the careful player without making the build fail its first target. I propose a wording that can be measured and held: see "Needs a rule decision", R1.

## 5. The careless players with A (seeds 1 to 10)

| Policy | Its failure reached | When (year) | Back to | Completes after it | Other failures after the return |
| --- | --- | --- | --- | --- | --- |
| `careless_design` | `design_mismatch` on **10 of 10** | 8 to 10 (when the frame is checked) | the start of that season | **10 of 10**, years 38 to 45 (middle 41) | seed 8: `food_out` in year 9, back to year 8 |
| `ignore_threat` | `member_in_danger` on **8 of 10** (seeds 3 to 10; third pass 6 of 10) | 2, 6, 6, 6, 12, 13, 16, 16 | the alert's season, or the year before | **10 of 10**, years 41 to 45 (middle 42) | seed 9: `food_out` in year 19, back to year 18 |
| `no_worship` | `unity_lost` on **10 of 10** | 4 | the start of that season (seed 7 twice, then year 3) | **9 of 10**, years 44 to 48; **seed 2 stuck** | seed 2: `food_out` in year 5 three times, the panel's points exhausted (P6-like: the evening arranged after the return calls the family home in `harvest`); seeds 5 and 7: `food_out` once, then complete |
| `few_farmers` | `food_out` on **10 of 10** | 3 | the start of that season, then year 2 | **10 of 10**, years 42 to 45 | none |

Each failure is still reachable. `ignore_threat` reaches its failure on more seeds than before (8 against 6), because the family spends longer at the tar pits. The one campaign that does not complete (`no_worship`, seed 2) is the careful player's known weakness after a return in the middle of a year (third pass, section 0) made worse by the thinner larder of a tier 1 farmer: arranging the evening in `harvest` calls the family home through it, and the year's crop is lost. A player who arranged it at the next `fallow` would not starve; the harness only tries the two points the panel offers.

## Proposed value changes

All in `src/sim/data/rt.ts`, `RT_WORK_FACTOR` (the lead's lever by decision 192), with the mirror in `tools/campaign/rt-rules.ts` following:

| Task | Now | Proposed | Why | Run |
| --- | ---: | ---: | --- | --- |
| `farm` | 1.5 | **1** | A farmer brings tier 1's crop (bench: 23.6 on the best near field, tier 1 23.6), the household needs its farmers again (farmers wait for their fields 12 % of their time, not 20 %), and the build lengthens by about two years | farm 1, 12 seeds; A, 60 seeds |
| `gather_tar` | 3 | **1.5** | One factor for all work at a place but farming. The tar's line takes the time it needs, so `hull_coating` is never waited for (0 of 60 against 7), pitch workers wait for raw tar half as much, and the build lengthens by about 1.5 years | farm 1, tar 1.5, 12 seeds; A |
| `boil_tar` | 3 | **1.5** | as above | as above |
| `coat` | 3 | **1.5** | as above | as above |
| `store` | 3 | **1.5** | One factor for all; storing is never the shortage (storekeepers wait "stores full" about half their time with either value) | A |

`HAUL_LOAD` stays 45 (1.5 × tier 1's 30, as the work) and `CROP_LOAD` stays 30. With these the rule reads simply: the engine in ticks gives one and a half times tier 1's work for everything done at a place and for a load, and a farmer exactly tier 1's crop.

**Effect, measured (A, 60 seeds):** 59 of 60 complete, the middle in year 42 (exact 41.2), the fastest 38.4, the slowest 46.4 (23.6 years of room before the harness's limit of 70); 56 of 60 inside 40 to 45 by year (third pass 14); no campaign waits for the coating's skill; the lowest larder 4.8, unity never below "strained". The one campaign that does not complete fails by fault P6 of the careful player and completes in year 41 when that is cured.

**In reserve (B):** `HAUL_LOAD` 30 on top of A, measured on 60 seeds: middle 42.6, but the slowest 49.1 and four campaigns past 46. Use it only if the harness's fixes (P3 above all) bring A's middle below 40: the what-if of P3 suggests about 40.

### What I would not change, and why

- **`HAUL_LOAD`.** The logs' loads are small because the piles are small (P1), not because the load is large; 30 made the tar's haul slower and widened the spread (B).
- **`CROP_LOAD`.** The crop is never short in carrying; farmers walk with it 6 % of their time.
- **The walking pace, the stay at home, the threat's rate and the unsafe time** (the later levers of section 19). The first lever reaches the length target; these are tier 1 values or set by decisions 168, 170 and 182, and nothing measured here needs them. The threat's rate would raise the alert rate only at a cost the first target cannot bear (section 4).

## Needs a rule decision

- **R1. The alert target as worded is not met by a careful player.** "An alert that concerns the family comes every few minutes at 1×": the careful player meets one in 12 to 19 minutes with A, because it keeps to protected land except for errands, tar and outlying woods. Doubling the rate of threats got it to 7 to 11 minutes and cost the slowest campaign five years. A wording that can be measured and held: *"A region comes under threat every few minutes at 1× (measured: one every two to four minutes); a household that works or runs errands outside the two protected regions meets an alert that concerns it about every ten to twenty minutes, more often in the campaign's later years."* Both parts are what the harness measures today. The choice is the maintainer's.
- **R2. A skill learned by doing whose doing can run out.** `hull_coating` is practised only by boiling and coating, and nobody may coat without it, so a player who boils all the pitch first can learn it only by making pitch the ark does not need. With A it no longer happens to the careful player, but a real player can still walk into it. Possible readings for the lead: let gathering tar count as practice too, or say in the skill tree that boiling teaches it.
- **R3. Comfort across a harvest.** After Lamech's death, comfort keeps everybody home for two seasons; taken when it is offered, it can swallow a sowing or a harvest, and the starvation it causes comes a year later, when both restore points the failure panel offers lie after the choice. The forecast does not foresee the stay. Rule section 13 lets the player return to any earlier year, so the game can go on, but a player is not told that the comfort was the cause.
- **R4. Fellers work the near woods in small pieces** (P1; measured since in section 7, which finds the threshold the wrong lever: read that section first). Rules section 5 sends a feller to the nearest piece that holds "a season's work"; after one felling the near woods regrow to pieces of 15 to 45 logs, and haulers carry 20 logs on average. A threshold of one load instead of a season's work, or the piece with the most timber within the zone, would make the haul look and work as a player expects. Both change a sentence of section 5.

## What I am unsure of

1. **The careful player's faults are in the numbers** (P2 to P6). When the harness's keeper cures them, the campaign gets faster: the stores spread over three years (P3) took a year off the middle of seeds 1 to 12 (41.7 → 40.5). A's middle of 60 would then lie at about 40, the low edge of the band; candidate B is measured and ready for that case, and a 60-seed run should be made again after the fixes.
2. **The what-ifs ran on 12 seeds** with a copy of the policy that is not the harness's; they show the direction and the size, not the numbers to rely on.
3. **The farmer's crop with A** is the bench's best near field; the household's fields differ in fertility, and the careful player plans at a margin of 1.25.
4. **The alerts** are counted from the alerts told (`region_threatened` with `concerns`), as the third pass did. Who is listed depends on where the careful player sends people; a player who works the far eastern woods meets more.
5. **P5** (raw tar left on a pile) is explained from the rules and the third pass's description; I did not trace that campaign tick by tick.
6. **The machine was loaded** (25 to 50); the times above are not comparable with a quiet machine's.

## 7. The feller's threshold (R4), measured

Asked by the lead after the proposal was taken: `FELL_MIN_LOGS` in `src/sim/data/rt.ts` (a value, the lead's reading of section 5) sends a feller first to the nearest piece of its zone that holds at least that many logs; today a season's work for one member, 15 with A. Measured on top of A: **A45** (`FELL_MIN_LOGS` 45, a load) and **A30** (30) on seeds 1 to 12, then A30 on all 60; A again on seeds 1 to 12 with the new counters (**A15**). Same probe and commands as above, with counters added for felling, loads under 30, standing timber and the distance of the felled logs; results in `tools/out/22e/p-A15`, `p-A30`, `p-A45`, `A30`. Values restored after each run.

**Who reads the value.** Only the engine's feller loop (`src/sim/rt/loops.ts`). The careful player does not reason with it: its choice of wood keeps a wood "while it holds a season's felling", computed from `seasonWork('fell')`, which equals `FELL_MIN_LOGS` today only by construction. Two unit tests pin the two to each other (`tests/unit/campaign/rt-rules.test.ts`, line 66, and `tests/unit/sim/rt/balance.test.ts`, line 38); they would fail on any other threshold and need the lead's attention if one is taken. Nothing was mirrored for the measurement because nothing in the harness reads the value.

### Seeds 1 to 12

| | A15 (A as proposed) | A30 | A45 |
| --- | ---: | ---: | ---: |
| Years, exact: least, middle, most | 40.0, 41.7, 46.4 | 40.4, 41.2, 46.4 | 40.4, **43.8**, 47.3 |
| Complete | 12 | 12 | 12 |
| Hauler's load of logs: mean | 20.5 | 18.5 | **17.5** |
| Loads under 20 / under 30 | 60.8 % / 77.2 % | 65.3 % / 77.3 % | 67.9 % / 80.1 % |
| Logs felled a feller member-season (at the felling itself) | 15.3 (21.3) | 15.3 (21.5) | 14.8 (21.3) |
| Fellers: working / walking / waiting | 71.9 / 21.3 / 1.1 | 71.0 / 21.9 / 1.4 | 69.5 / 23.0 / 1.3 |
| Fellers idle with timber standing in the zone (`idle_no_timber`) | 0 | 0 | 0 |
| Hewers waiting for logs | 28.2 % | 28.3 % | 29.3 % |
| Joiners waiting for logs | 21.0 % | 20.1 % | 23.6 % |
| No logs at the site, by stage: frame, deck 3, compartments | 7.9, 8.7, 16.3 | 8.0, 9.1, 14.9 | 7.8, 10.9, 15.6 |
| Household: working, walking, at home, errands, waiting | 51.7, 19.3, 5.2, 5.5, 18.3 | 51.7, 19.8, 4.9, 5.6, 17.9 | 50.5, 19.9, 5.1, 5.5, 19.0 |
| Mean distance of felled logs from the site (m), years 1–10 / 11–20 / 21–30 / 31+ | 72 / 103 / 113 / 121 | 72 / 104 / 112 / 126 | 73 / 107 / 114 / 121 |
| Standing timber in the home valley at the end of years 10 / 20 / 30 (median) | 99 / 56 / 80 | 88 / 65 / 68 | 95 / 80 / 67 |

### A30 on 60 seeds, beside A

| | A (60) | A30 (60) |
| --- | ---: | ---: |
| Complete | 59 (seed 18: P6) | **60** |
| Year: least, Q1, middle, Q3, most | 39, 41, 42, 44, 47 | 39, 41, 42, 44, 48 |
| Exact: least, middle, most | 38.4, 41.2, 46.4 | 38.1, 41.7, 47.1 |
| Inside 40 to 45 (year) | 56 | 51 |
| Hauler's load: mean, under 20, under 30 | 20.9, 61.3 %, – | 18.8, 64.4 %, 77.0 % |
| Hewers / joiners waiting for logs | 27.9 / 20.4 % | 28.3 / 20.9 % |
| Fellers: working / walking, felled a member-season | 72.0 / 20.9 | 71.1 / 22.1, 15.3 |
| Household: working, walking, at home, errands, waiting | 52.1, 19.4, 5.1, 5.7, 17.6 | 51.7, 19.7, 5.0, 5.6, 17.9 |
| Stages, median: frame, deck 3, compartments, coating | 14.5, 29.0, 35.3, 42.0 | 14.8, 29.1, 36.1, 42.5 |
| Lowest larder before the compartments; worst unity word | 4.8; strained | 4.7; strained |

Seed 18 completes with A30 (year 44) because the comfort fell at another time; fault P6 is not cured by it, only moved.

### What the numbers say

- **The threshold is the wrong lever.** A larger one makes loads smaller, not larger (45: 17.5 logs a load and 2.1 years slower on seeds 1 to 12; 30: 18.8 and no change in the year). The second half of the rule works: no feller ever stood idle with timber left in the zone in any run.
- **Where the small loads come from** (A, seeds 1 to 3, every pickup of logs traced: `/tmp/h22e/haul.ts`): of 303 pickups, 164 were under 20 logs from a pile that was small when it was made, and only 12 were the rest of a pile a full load had just been taken from. The small piles are crumbs: pieces that regrew a few logs after being felled bare (regrowth is 1.5 % of a piece's full amount a season, up to half), felled one by one by the rule's second half once the wood's big pieces are gone. A higher threshold sends the feller to those crumbs sooner, because fewer pieces qualify (with the regrowth cap at half, a piece of under 90 never regrows to 45). That is why A45 made loads smaller.
- **Why fellers stay among the crumbs: the careful player.** Its choice of wood keeps the fellers' wood while it holds a season's felling for them (15 logs for one feller), so a wood is worked down to crumbs before the fellers move on. What-if (scratch policy, A values, seeds 1 to 12): keep a wood only while it holds a year's felling: loads 24.3 on average, 50 % under 20 (A15: 20.5, 61 %), middle 41.4, most 43.6 (A15: 41.7, 46.4), home valley's standing timber at years 10 / 20 / 30 97 / 93 / 110 (A15: 99 / 56 / 80). This goes to the harness's keeper with P2 to P4 and P6 as **P7**.
- **Small loads cost little; felling is the limit.** Haulers wait for a pile 15 to 19 % of their time under every threshold, and hewers wait for logs 28 to 29 % under every threshold and in the what-if too. The timber line is limited by about one feller (P2), not by the haul.
- **The near woods.** The threshold hardly changes how far the logs come from (72 m in the first ten years to 120 m after year 30 in every run) or how much stands in the home valley; the differences are within the spread of twelve seeds. A larger threshold spares regrown pieces a little longer and thins the unfelled ones first; the policy's choice of wood decides far more (the what-if left a third more standing by year 20).

### What I would take

**Neither: keep `FELL_MIN_LOGS` at a season's work** (15 with A), as the lead's reading has it. 30 is neutral in the year and slightly worse in the loads; 45 is worse in both. The cure for the small loads is P7 in the careful player, and the cure for the hewers' wait is P2; neither is a value. With this, R4 no longer needs a rule decision.

**What it does to the middle campaign:** nothing to take, so A's middle stays at 41.2. The fixes of the harness's keeper (P3 above all, and P7) would bring it to about 40.5 on seeds 1 to 12, so the middle of 60 may fall to about 40. **The reserve if it falls below 40:** `HAUL_LOAD` 30 (candidate B, middle 42.6) still works, but not because piles become large: they do not under any threshold, and the logs' loads stay at 19 to 21. It slows the build through the raw tar's haul (loads of 42 instead of 52, pitch workers waiting for raw tar 35 % instead of 25 %), which is a lever on the tar's line, and it widened the spread (most 49.1). If the lead wants a reserve that a player reads more plainly, the next one to measure after the keeper's fixes would be the coating's own factor (`coat` 1.5 → 1, so the coating takes what tier 1 gives), which lengthens the end where the build waits on the tar line anyway; I have not measured it.

