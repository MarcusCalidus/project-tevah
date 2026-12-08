# Balance pass 3: the engine in ticks after decisions 192 to 194, measured

2026-12-08 · `test-harness` agent · engine at `b54d824` (branch `step/22d-rtwp-harness`), harness at the commits of this step

This report measures where sixty campaigns of the engine in ticks land with the values as they stand after decision 192 (a season of 60 seconds, 600 ticks; the lead's starting values: work ×1.5 by `RT_WORK_FACTOR`, ×3 for gathering and boiling tar, coating and storing; a hauler's load of 45), decision 193 (straight walks inside a work zone) and decision 194 (no land is ever cut off). It holds numbers only. It proposes nothing: the values are proposed from these numbers by another pass. Nothing in `src/` was changed.

The targets are those of `docs/rtwp-rules.md` section 19: with the reference policy every one of 60 seeds completes, the middle one in 40 to 45 years; each failure can still be reached by a careless policy and each such campaign completes after it; the same seed twice gives the same saved text; an alert that concerns the family comes every few minutes at 1×.

## How the numbers were made

| What | How | Time |
| --- | --- | --- |
| The careful player, 60 seeds, until the ark is complete or year 70 | `npm run campaign -- --engine rt --strategy reference --seeds 15 --first-seed <1, 16, 31, 46> --turn-limit 280 --json tools/out/22d/careful-<k>.json --markdown tools/out/22d/careful-<k>.md`, four processes side by side | **5 min 11 s** (10:16:18 to 10:21:29), on a shared machine with a load of about 25 |
| Each careless player, seeds 1 to 10, until complete or year 70 | `npm run campaign -- --engine rt --strategy <name> --seeds 10 --first-seed 1 --turn-limit 280 --json tools/out/22d/<name>.json --markdown tools/out/22d/<name>.md`, the four side by side | 2 min 45 s |
| Per season, what the run record keeps only per five-year band | a scratch script outside the repository that plays the same 60 careful campaigns through `tools/campaign/run.ts` with a `TickObserver` (as `rt-audit.ts` does) and keeps, per season, every member-tick by role and by what the member did, the lowest larder and stores, the unity word at the season's end, the stocks at the season's end and every alert with whether it listed somebody. Its 60 runs end at the same tick as the harness's, seed by seed | about 5 min |
| Decision 194 | the same script works out each seed's course of the regions with `regionCourse` of `src/sim/rt/course.ts`, which is a function of the seed alone, season by season up to the season of completion: the regions held back and the named events put off. The regions that came under threat in it are those the played campaigns told, in all 60 | seconds |
| The bench | `node tools/campaign/bench.ts --out tools/out/22d/rt-bench.md` | 3 min 23 s |

The raw results are in `tools/out/22d/` (not committed). The engine played 5,472,435 ticks for the 60 careful campaigns, about 4,400 ticks a second per process on the loaded machine (step 22 measured about 31,700 on a quiet one; the two are not comparable).

"Year" is the harness's year of the last season played (the year of completion); "exact years" are the campaign's ticks ÷ 2,400. "Minutes" are minutes of play at 1×: one season is one minute.

## 0. The harness first

The harness was brought up to the engine before it measured. What the careful player's reasoning lacked, and what changed (`tools/campaign/rt-rules.ts`, `rt-policy.ts`, `rt-bench.ts`):

| # | What was wrong | What it did to the numbers | Now |
| --- | --- | --- | --- |
| H1 | The mirror held `HAUL_LOAD` 30 and had no `RT_WORK_FACTOR` | A season's work was counted as 10 for every task. The plan of the farming year counted two thirds of the crop a farmer brings, and the share-out of members gave the tar's lines (factor 3) twice the members of the others (factor 1.5) for the same work | The mirror holds `RT_WORK_FACTOR` and `HAUL_LOAD` 45; a season's work at a task is `BASE_WORK × RT_WORK_FACTOR` (`seasonWork`), used for the crop, the harvest of a coming-home year, the wood's season of felling and every line of the share-out. The mirror test holds both to `src/sim/data/rt.ts`, and holds a season's felling to `FELL_MIN_LOGS` |
| H2 | Two farmers on a field were counted at three quarters of a full field (measured on step 22's bench at 10 work a season) | With 15 a season the plan counted a second farmer as adding nothing | Sowing and tending are reckoned as tier 1 does, with the team factor; this bench measures exactly that (section 7) |
| H3 | `hull_coating` is learned only by boiling and coating. With the tar's work at three times tier 1's, all 480 pitch was boiled before the skill could be the focus; then nobody boiled, nobody practised, and nobody may coat without it | Before the fix: **57 of 60** complete; seeds 32, 42 and 57 waited at the coating from year 32 to 34 until year 70, all their pitch in stock | Once the coating is the current stage or the next and the skill is not learned, the tar's line keeps one member each at gathering, hauling and boiling |
| H4 | While food could go into the ark, the crop's plan aimed for what the stores lacked and also counted the stores as food left over | Before the fix: **59 of 60**; seed 33 built every stage by year 38 and was not complete at year 70, its stores at 140 to 190, six members waiting as hewers. Seeds 44 and 46 took 4 and 9 years longer | The stores are counted on one side only |
| H5 | `ignore_threat` recalled nobody but gave the members an alert listed new roles and zones at its next decision, which took them out as a recall would | With a window of 1,200 ticks it reached `member_in_danger` on none of seeds 1 to 3 in 30 years: the gate's quick check failed | It leaves everybody an alert lists as they are (it still never gives the yes). It now reaches the failure on 6 of 10 seeds (section 6) |
| H6 | The bench's coating estimate scaled tier 1's coating by the joiner's measured share, ignoring that coating has the factor 3 and joining 1.5 | The best case's pitch member-seasons were too many | Scaled by each task's own factor |

Rule values the policy reads that the new rules did not make wrong: the walks it estimates come from the ways (`wayTicks`), and inside a zone it estimates none, so decision 193 changes none of its numbers; the season's length is read from `rt.SEASON_TICKS` everywhere. The comments that told of a season of 30 seconds were corrected.

Known weaknesses of the careful player that these numbers carry:

- **After a return to a restore point in the middle of a year** it plans the farming year anew as if at its start. In 5 of the 40 careless campaigns the careful player then met `food_out` once (section 6). It never happened in the 60 careful campaigns, which never return.
- **Raw tar left on piles.** In the slowest campaign (seed 44) 39.9 raw tar lay on a pile at a pit from year 29 to the end, while the coating stood 40 pitch short for two years (years 41 and 42) with the pitch workers waiting for raw tar. Not looked into further.
- **`hull_coating` learned late.** In 53 of 60 campaigns it is learned before the compartments are finished. In the others the coating waited for it: in the middle campaign (seed 32) 3.75 years, the most of any.

## 1. Can it be finished, and when?

**60 of 60 complete within 70 years, no failure, no action refused, no member idle without a reason.**

| | Least | First quartile | Middle | Third quartile | Most |
| --- | ---: | ---: | ---: | ---: | ---: |
| Year of completion | 35 | 38 | **38** | 39 | 43 |
| Exact years | 34.1 | 37.2 | 37.6 | 38.7 | 42.9 |

| Year | 35 | 36 | 37 | 38 | 39 | 40 | 41 | 42 | 43 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Campaigns | 4 | 2 | 8 | 26 | 6 | 4 | 5 | 3 | 2 |

By seed: 1:38 2:37 3:38 4:38 5:40 6:38 7:38 8:38 9:38 10:35 11:37 12:41 13:38 14:38 15:38 16:38 17:38 18:41 19:35 20:38 21:37 22:39 23:39 24:38 25:37 26:37 27:41 28:41 29:38 30:40 31:35 32:38 33:38 34:38 35:39 36:36 37:42 38:38 39:37 40:38 41:43 42:38 43:37 44:43 45:37 46:39 47:38 48:35 49:38 50:39 51:38 52:40 53:41 54:39 55:36 56:40 57:38 58:42 59:38 60:42.

The middle campaign (by ticks, seed 32) completes in year 38, two to seven years before the target's band of 40 to 45; 14 of 60 campaigns land inside the band.

## 2. Food and unity

| Measure (careful player, 60 seeds) | Value |
| --- | --- |
| Lowest larder before the compartments are finished (storing for the ark has not begun) | 3.1 to 3.2 in **every** campaign, always at the end of `growing` in year 3 |
| Lowest larder plus stores at a season's end | the same, 3.1 to 3.2 in year 3 |
| Lowest larder at any tick | 0 in every campaign, in its last years (year 31 or later), while the storekeeper fills the ark's stores; the stores feed the household then, and the larder fills again at the harvest |
| Failures | **none** in 60 campaigns |
| Lowest unity word over a campaign | "steady" in 36, "strained" in 23, "tense" in 1 (seed 46, year 33) |
| Where the lowest word came | "steady": anywhere from year 4 to 35, most often years 6 and 7; "strained": years 32 to 37 in every case |
| Season ends by word, all campaigns | close 88.5 %, steady 10.6 %, strained 0.8 %, tense 0.1 % |

For the pass that proposes values only (never shown in the game): the lowest unity value over a campaign was 57 at worst, 80 in the middle campaign.

## 3. The build

**When each stage finished** (year.season, `sowing` = 1 to `fallow` = 4). The commanded design has three decks; `deck_4` is not built.

| Stage | Fastest (seed 48, year 35) | Middle (seed 32, year 38) | Slowest (seed 44, year 43) | Median over all 60 (year) |
| --- | --- | --- | --- | ---: |
| frame | 12.4 | 12.4 | 14.1 | 13.3 |
| door | 14.2 | 13.4 | 15.1 | 14.3 |
| deck 1 | 18.3 | 19.2 | 19.2 | 19.0 |
| deck 2 | 23.2 | 23.3 | 23.4 | 23.0 |
| deck 3 | 26.3 | 26.3 | 29.2 | 27.5 |
| compartments | 32.1 | 32.4 | 37.3 | 34.3 |
| coating | 34.4 | 38.2 | 43.4 | 38.1 |
| window | 35.1 | 38.3 | 43.4 | 38.3 |

The frame takes about eleven years (years 2 to 13), then each deck four to five, the compartments six to eight; the coating took 0.75 to 9.75 years (median 3.75) from its first pitch to its end. From the window to completion (the stores at their target): 0.25 years in the median, 4 at most.

Skills (middle campaign): carpentry year 2, joinery 4, tar boiling 7, felling craft 10, log sledges 17, scaffolding 21, field care 22, food drying 25, hull coating 36. Slowest campaign: scaffolding 22, hull coating 28, field care 30, food drying 33, log sledges 34.

**What was short, and when.** Share of all member-ticks spent waiting for a material, by the stage current at the season's end, all 60 campaigns:

| Current stage | Seasons | Logs at the site (hewers, joiners) | No pile to haul | Raw tar at the site (pitch workers) | Beams | Pitch |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| frame | 2,947 | 6.7 % | 3.1 % | 0.9 % | | |
| door | 238 | 12.0 % | | 4.3 % | 0.5 % | |
| deck 1 | 1,085 | 10.9 % | 0.8 % | 5.8 % | | |
| deck 2 | 1,019 | 13.7 % | 1.0 % | 5.3 % | 0.6 % | |
| deck 3 | 1,064 | 15.0 % | 0.9 % | 4.2 % | 0.6 % | |
| compartments | 1,624 | 16.8 % | 0.8 % | 3.3 % | 0.5 % | |
| coating | 983 | 2.8 % | 0.8 % | 2.6 % | | |
| window | 74 | 11.1 % | 1.9 % | 0.7 % | | 0.6 % |
| all built, stores not full | 116 | 15.0 % | | | | 0.5 % |

- **Logs at the site** are the household's shortage from the door on, growing to a sixth of all time by the compartments. Logs lie on piles in the woods meanwhile (in the middle campaign 45 to 114 on piles at the end of most years from year 11 on). Raw tar lay on piles at the pit too, 140 to 330 from year 4 to year 16, before the haul of raw tar began in earnest.
- **Beams** are never the shortage for long: the joiners wait for logs, not beams.
- **Pitch** is there early: in the middle campaign all 480 by year 22, in the slowest 440 by year 29. The pitch workers wait for raw tar 37 % of their time in the middle campaign.
- **Food**: the larder runs lowest in year 3 (section 2) and is never the shortage after; no `larder_low` wait above 0.1 %.
- **Stores**: the ark's stores reach their target within one to two years of the compartments; in the slowest campaign they stood at 230 for three years while the coating went on.

## 4. How the household's time is spent

Middle campaign (seed 32), share of each role's member-ticks. "Working": at the task; "walking": every walk, with and without a load; "at home": the evening, the rest, talks and comfort; "errand": a direct order under way (the smith, exploring, a warning); "waiting": idle with a reason (no logs, nothing in the fields, called home, recalled …); "idle": idle with no reason.

| Role | Member-years | Share of the household | Working | Walking | At home | Errand | Waiting | Idle | Main waits |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| farmer | 93.8 | 31.2 % | 52.4 | 22.0 | 5.4 | 0.5 | 19.8 | 0 | fields need nothing 18.5 |
| hewer | 59.6 | 19.8 % | 39.5 | 5.2 | 5.1 | 24.9 | 25.3 | 0 | no logs 23.7 |
| joiner | 41.5 | 13.8 % | 70.2 | 4.3 | 4.9 | 0 | 20.6 | 0 | no logs 17.6, no beams 1.5 |
| hauler | 40.1 | 13.3 % | 0 | 73.4 | 4.8 | 5.6 | 16.2 | 0 | no pile 14.6 |
| feller | 33.0 | 11.0 % | 71.1 | 22.3 | 4.9 | 0 | 1.7 | 0 | |
| pitch worker | 16.7 | 5.5 % | 48.7 | 9.7 | 2.4 | 1.2 | 38.0 | 0 | no raw tar 36.6 |
| tar gatherer | 14.7 | 4.9 % | 71.8 | 19.9 | 6.6 | 0 | 1.7 | 0 | recalled 1.7 |
| storekeeper | 1.0 | 0.3 % | 38.3 | 24.2 | 0 | 0 | 37.5 | 0 | stores full 37.4 |
| **household** | 300.8 | | **48.1** | **22.3** | **5.0** | **5.9** | **18.7** | **0** | |

Over all 60 campaigns the household works 45.3 %, walks 20.8 %, is at home 4.9 %, on errands 5.9 % and waits 23.1 %; nobody is ever idle without a reason. The hewer's errands are Noah's (he runs them and keeps the hewer's role meanwhile).

## 5. Alerts and decision 194

**Alerts that concern a member** (they list somebody, and the game pauses on them), all 60 campaigns, by thirds of each campaign's length:

| Third of the campaign | Minutes played (all campaigns) | Alerts that list somebody | One every | All alerts | One every |
| --- | ---: | ---: | ---: | ---: | ---: |
| first | 3,040 | 153 | **19.9 min** | 751 | 4.0 min |
| middle | 3,040 | 209 | **14.5 min** | 1,171 | 2.6 min |
| last | 3,040 | 261 | **11.6 min** | 1,436 | 2.1 min |

Per campaign: 4 to 24 alerts that list somebody (median 10) in about 150 minutes, of 43 to 81 alerts in all (median 56). Between two alerts that list somebody: 7 minutes in the median, 4 and 16 at the quartiles, 79 at most. In years 1 to 10 a campaign has 0 to 7 of them (median 2). The middle campaign (seed 32): 2, 2 and 6 alerts that list somebody in its three thirds of 50 minutes each, of 17, 18 and 23 alerts.

**Decision 194.** In every campaign some region was held back: 491 region-seasons in all, 2 to 16 a campaign (median 8), in 439 separate spells; by thirds of the campaigns 39, 194 and 258. By region: river bend 163, upper river 106, lower river 92, eastern plain 67, far uplands 63. Of the 240 named events told, 8 were put off by it, for 19 season ends in all: the first event (eastern plain) in seeds 30 and 57 by two and three seasons; the second (river bend) in seeds 33, 34, 35 and 41 by one to four seasons; the fourth (far uplands) in seeds 27 and 46 by one and two.

## 6. The careless players

Seeds 1 to 10 each, until complete or year 70. "Back to" is the restore point the run went on from.

| Policy | Its failure reached | When (year) | Back to | Completes after it | Other failures after the return |
| --- | --- | --- | --- | --- | --- |
| `careless_design` | `design_mismatch` on **10 of 10** | 7 to 9 (when the frame is done) | the start of that season | **10 of 10**, years 34 to 42 (median 38) | `food_out` once in seeds 3, 5 and 8, in year 9, back to the start of year 8 |
| `ignore_threat` | `member_in_danger` on **6 of 10** (seeds 3, 6, 7, 8, 9, 10) | 6, 6, 7, 13, 14, 28 | the start of the season in which its alert came, two seasons before | **10 of 10**, years 35 to 41 (median 38); the six with the failure 35 to 39 | `food_out` once in seeds 7 and 9, a year after the return |
| `no_worship` | `unity_lost` on **10 of 10** | 4, at the end of its `growing` (8 seeds) or `harvest` (2) | the start of that season; seeds 1 and 7 failed again at the same tick and went back to the start of year 3 | **10 of 10**, years 38 to 46 (median 44) | seeds 1 and 7: `food_out` twice in year 3 after that, back to the start of year 2 |
| `few_farmers` | `food_out` on **10 of 10** | 4, at the end of its `growing` | the start of that season; it fails again at the same tick there, so the start of year 3 | **10 of 10**, years 37 to 44 (median 39.5) | none |

`ignore_threat` reaches its failure on none of seeds 1, 2, 4 and 5 within 70 years: the members whom alerts list there walk out of the region by their own loops (a load to carry, a coming home) before the window ends.

## 7. The bench beside it

Seed 1, practice at a new game's, tools sharp, unity close, regions safe (`tools/out/22d/rt-bench.md`). What step 22's bench said (seasons of 300 ticks, work as tier 1, a load of 30), against today:

| Measure | Step 22 | Now |
| --- | --- | --- |
| One farmer on the nearest field, food home a year (tier 1: 19.8) | 18.9 | **29.7** (1.5 times tier 1) |
| Two farmers on the nearest field, each | | 19.8 (tier 1 exactly: the field is sown and tended full at 20) |
| Three, four farmers on one field, each | | 13.2, 9.9 (they wait "fields need nothing" 63 to 75 % of their time) |
| A feller in the near, middle, far wood, logs a member-season (tier 1 at the place: 9.4, 8.5, 7.4) | 7.3, 7.7, 5.0 | **13.0, 12.9, 11.0** |
| A hauler alone at a full pile in the near, middle, far wood (109, 318, 609 ticks from the site), logs a member-season | | 112.5, 36.6, 16.9 (45 a trip) |
| Haulers a feller needs, near, middle, far wood | | 0.12, 0.35, 0.65 |
| Hewers a feller needs | | 0.92, 0.92, 0.78 |
| A hewer, joiner, pitch worker alone at the site, a member-season (their season's work: 15, 12, 24) | about 12 % lost to the routine | 14.1, 11.3, 22.6: **about 6 %** lost to the routine (the evening and the rest are seconds, the season twice as long) |
| A tar gatherer at the nearest pit (400 ticks from the site), raw tar a member-season (season's work 18) | | 15.3 |
| Best case, years at practice 1 (and at practice ×1.45 with the skills): 4, 3, 2 farmers | | 46.8 (26.8), 36.4 (20.8), 29.8 (17.0) |

The bench still says what it said in step 22 in kind: one member alone brings in what the rules give less the routine and the walks, and the far wood costs more than its distance (the feller walks to the wood and the hauler waits). In numbers it says what the factors of decision 192 make of it: everything at a place half as much again (the tar's tasks three times), the loss to the routine halved, and the far wood's feller now at 85 % of the near one's instead of 68 %, since decision 193 lets him walk straight inside the wood.

## What I am unsure of

1. **The careful player is a script.** Its farming plans to a margin of 1.25 and measures its own crop; its share-out of members follows the work left at the base rate. A real player who fills the stores later or farms leaner would land elsewhere. The fixes H1 to H4 were each found in these runs; the weaknesses listed under section 0 were not fixed and are in the numbers.
2. **Seed-bound tests.** Several tests in `tests/unit/campaign/` are bound to seeds and ticks of the values before decision 192; they are left as they are until the values are tuned again (the step's report lists them).
3. **The alert's rate** is counted from the alerts told (`region_threatened` with `concerns`). Who an alert lists depends on where the family works, which the careful player chooses: a player who works in other regions meets other alerts.
