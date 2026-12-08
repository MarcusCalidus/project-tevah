# Balance pass 5: the careful player cured, measured with candidate A

2026-12-08 · harness keeper · engine with the values of candidate A (`a5e2346`, simulation tests at `f59e2b7`), harness at `3c720a7`

The fourth pass (`2026-12-08-fourth-pass-proposals.md`) proposed candidate A (`RT_WORK_FACTOR`: `farm` 1, every other task 1.5), and the lead took it. It also found faults of the careful player (P2 to P6, and P7 from its section 7). This pass cures them in the harness, says what each cure does, and measures again: the careful player on 60 seeds, each careless player on seeds 1 to 10, and the bench. Nothing in `src/` was changed, and no rule value.

## How the numbers were made

| What | How | Time |
| --- | --- | --- |
| The careful player, 60 seeds, until complete or year 70 | the fourth pass's probe (`/tmp/h22e/probe.ts`, copied with the worktree's path) through `tools/campaign/run.ts` and `tick-driver.ts`, as `npm run campaign -- --engine rt --strategy reference --turn-limit 280` plays it; four processes of 15 seeds; its analysis script for the tables | about 6 min |
| Each careless player, seeds 1 to 10 | `npm run campaign -- --engine rt --strategy <name> --seeds 10 --first-seed 1 --turn-limit 280 --json … --markdown …`, the four side by side | about 5 min |
| The bench | `node tools/campaign/bench.ts --out tools/out/22d-5/rt-bench.md` | 6 min 35 s |

Raw output in `tools/out/22d-5/` (not committed): `careful-2/` and `careless-2/` are the final runs; `careful/`, `careful-1/` and `careless/` are the runs before the last two cures (section 0, "found on the way"). The machine was shared and loaded throughout.

"Year" is the year of completion as the harness gives it; "exact" is the campaign's ticks ÷ 2,400.

## 0. What was wrong with the careful player, and how it plays now

Each cure is something a player could and would do with the game's own actions, from what the view shows. Each has a unit test that fails without it (`tests/unit/campaign/rt-policy.test.ts` unless named).

| # | The fault | How the careful player plays now | Test |
| --- | --- | --- | --- |
| P6 | The comfort's food check counted the stay of two seasons from the start of the season. The stay is counted from when the last one is home: with a member a season's walk away, a stay taken at the start of `harvest` ran a third of the way into `sowing`, nothing was sown, and the household starved two years later (seed 18 with A: comfort taken at tick 82800, together 83428 to 84627, `food_out` at tick 87599, after both points the panel offers) | The stay ends two seasons after the farthest member is home (each walks home from where they stand or are heading, at the loaded pace when carrying); the first `sowing` after that is the first the farmers can sow, and the food must last until its crop. Seed 18 now completes in year 41 (the run above: year 42 before the other cures) | comfort taken with everybody home, refused with one member far off, same larder |
| P6, the record | When both points the panel offers lie after the cause, the run stopped. Rules section 13 lets a player return to the start of any earlier year at any time, and the campaign keeps every year's start for good (`returnYears`) | `tick-driver.ts` (`earlierYear`): once the panel's points are all tried for a failure, the driver goes back one year further each time, the latest kept year before the earliest offered | `tests/unit/campaign/tick-driver.test.ts`, three cases |
| return mid-year | After a return to `growing` or `harvest` the farming year was planned as if from its start: farmers were moved to fields nobody had sown, and the sown ones went untended and unreaped (`no_worship`, seed 2, back to `harvest` of year 4, `food_out` a year later) | In `fallow` the plan is for the year after it; at the start of `sowing` for this year; in `growing` or `harvest` the plan is the fields as they are sown, each with the farmers its zone has (`sownFields`). The first evening's time comes off the sowing only in year 1 | a farmer on a sown field the year's-start plan leaves out is not moved |
| P3 | The stores' whole target (240) was aimed for in one year, so all eight farmed for years while the coating stood (A, seed 9, years 36 to 39) | What the stores lack is divided by the years the rest of the build will take: the work left on every line but the stores, in member-seasons, shared by the members who do not farm (`buildYearsLeft`) | fewer farmers with the whole coating ahead than with one year of it |
| P2 | The share-out counted every line at the base rate, though fellers walk to their pieces | Each line is counted at what a member of it brings: `LINE_SHARE` in the mirror (`rt-rules.ts`), the bench's measured share of a season's work: feller 0.87, hewer 0.94, joiner 0.94, tar gatherer 0.85, pitch worker 0.94 | `tests/unit/campaign/rt-bench.test.ts` runs the bench's five cases and holds `LINE_SHARE` to them within 0.01; `rt-policy.test.ts` checks the share-out uses it |
| P4 | Pitch workers waited for raw tar while it lay on piles (the hauler's rule fetches logs first until the coating is next) | While pitch workers are planned and raw tar is to be hauled, one hauler has a zone where the raw tar lies; a member is moved to it from the line with the most members for its work when one can be spared; the zone is taken away when the tar is in | zoned hauler planned; no zone once the pitch is boiled |
| P7 | The fellers kept a wood while it held a season's felling, so every wood was worked to crumbs and haulers fetched piles of under 20 logs | The fellers keep a wood only while it holds a year's felling for them (the timber standing on its explored land); then the nearest wood that does | a wood with two seasons' felling left is left, one with a year's is kept |

**Found on the way** (the first sixty-seed run after the cures above, `careful/`): my P4 cure brought a fault of its own to light, and the careless runs showed one more of the same kind.

| # | The fault | Cure | Test |
| --- | --- | --- | --- |
| P8 | Raw tar on any pile counted as gathered, wherever it lay. On seed 38 the coating's last 30 raw tar lay on a pile at a pit of the far uplands, which was unsafe or cut off for years at a time; nobody gathered anew, the one hauler had its zone at the chosen pit, and the coating waited 30 years (complete in year 67) | Raw tar on a pile counts as gathered only while its land is safe and a way leads to it, and the tar hauler's zone is at the fullest such pile, else the chosen pit | zone at another pit's pile; a pile in unsafe land not counted |
| P9 | Raw tar that recalled haulers had laid down on the way was neither counted nor fetched by the zoned hauler (`no_worship`, seed 10: 37 raw tar in the home valley for eighteen years while six pitch workers waited; complete in year 62) | Every pile of raw tar that can be fetched counts, wherever it lies | zone at a pile laid down in the home valley |

**P5, raw tar left on a pile (seed 44, third pass), traced tick by tick.** Not an engine fault. Pile 213 (a pit in the far uplands) held 39.9 raw tar from year 29 to year 43 and nobody added to it (no tar gatherer was planned from year 29), so the engine's "nobody is adding to it" was true. Three things kept it there: (1) until the coating is the current stage or the next, the site does not lack tar, so the hauler's rule fetches logs first, and piles of logs were always there (rules section 5); (2) the far uplands were unsafe or cut off half the time (the way from the site to 213 opened and closed: 617 or 767 ticks, or none, at ticks 67200, 70800, 74400, 75600, 83400, 85800, 88800, 91800, 96000, 96600, 99600, 101207); (3) the careful player then planned no hauler for it, because the haul line was counted only at the chosen pit and the gatherers' line counted the pile as gathered. In the coating the pitch ran out at tick 97500 while the region was unsafe, and a hauler fetched the pile at tick 101207, as soon as the way was open and the role was given. (1) is the rule as written; (2) is the map; (3) was the careful player's, cured by P4, P8 and P9. The fourth pass's guess (a gatherer kept at the pit by the coating's practice rule) is not what happened.

## 1. Completion

| | Third pass (old values) | A (fourth pass) | **Fifth pass (A, cures)** |
| --- | ---: | ---: | ---: |
| Complete within 70 years | 60 | 59 (seed 18: P6) | **60** |
| Year: least | 35 | 39 | 37 |
| Year: first quartile | 38 | 41 | 38 |
| **Year: middle** | 38 | 42 | **40** |
| Year: third quartile | 39 | 44 | 41 |
| Year: most | 43 | 47 | 43 |
| Exact: least, middle, most | 34.1, 37.6, 42.9 | 38.4, 41.2, 46.4 | **36.4, 39.8, 42.9** |
| Inside 40 to 45 (year) | 14 | 56 | **36** |
| Failures of the careful player | none | `food_out` seed 18 | **none**; no action refused, nobody idle without a reason |

Years: 37 ×2, 38 ×17, 39 ×5, 40 ×12, 41 ×18, 42 ×3, 43 ×3. By seed: 1:42 2:41 3:38 4:40 5:40 6:41 7:40 8:41 9:40 10:43 11:41 12:38 13:41 14:38 15:39 16:39 17:40 18:41 19:39 20:39 21:38 22:40 23:37 24:38 25:38 26:41 27:43 28:38 29:40 30:41 31:38 32:41 33:38 34:40 35:41 36:40 37:38 38:38 39:40 40:41 41:40 42:38 43:41 44:41 45:41 46:42 47:39 48:42 49:38 50:40 51:38 52:38 53:41 54:41 55:37 56:38 57:41 58:43 59:41 60:38.

**The middle campaign (by ticks, seed 34) completes in year 40, at 39.8 years: inside the band at its lowest year, and below 40 by exact years.** 36 of 60 land inside 40 to 45; 24 land in years 37 to 39; none after 43. The balance agent expected about 40; that is where it lands. The spread narrowed (36.4 to 42.9 against 38.4 to 46.4): the cures took most off the slow campaigns.

## 2. Food and unity

| | Third pass | A | Fifth pass |
| --- | --- | --- | --- |
| Lowest larder before the compartments | 3.1 (year 3, every campaign) | 4.8 (seed 50); 7.7 in 56 | **4.0** (seed 47, year 9 `growing`); 7.7 in 55 of 60 |
| Unity's worst word per campaign | tense 1, strained 23, steady 36 | strained 18, steady 42 | **strained 19, steady 41** |

The larder runs down to nothing in the last years in 59 campaigns while the stores feed the household, as the rules allow (food in the stores is food); larder and stores together never fell below 4.0 at a season's end.

## 3. The build

| Stage (year.season) | Fastest (seed 23, 36.4) | Middle (seed 34, 39.8) | Slowest (seed 58, 42.9) | Median of 60 | A median of 59 | Third pass median |
| --- | --- | --- | --- | ---: | ---: | ---: |
| frame | 14.1 | 13.3 | 14.2 | 14.4 | 14.5 | 13.3 |
| door | 14.4 | 14.3 | 15.1 | 15.3 | 15.5 | 14.3 |
| deck 1 | 18.2 | 18.3 | 19.3 | 20.3 | 20.3 | 19.0 |
| deck 2 | 23.1 | 25.2 | 26.1 | 24.3 | 24.3 | 23.0 |
| deck 3 | 26.2 | 29.1 | 31.4 | 28.8 | 29.0 | 27.5 |
| compartments | 32.3 | 36.1 | 37.4 | 35.1 | 35.3 | 34.3 |
| coating | 37.2 | 40.3 | 43.4 | 40.4 | 42.0 | 38.1 |
| window | 37.2 | 40.4 | 43.4 | 40.6 | 42.0 | 38.3 |

The timber stages are where they were with A; the gain is at the end: the coating and the stores take 5.3 years in the median (A 6.5), and nobody farms through the coating for years (P3).

### What was short (share of member-ticks waiting, by the stage current at the season's end)

| Stage | Seasons | No logs at the site | No pile to haul | No raw tar | Other |
| --- | ---: | ---: | ---: | ---: | --- |
| frame | 3,229 | 4.0 (A 7.3) | 3.8 (A 4.1) | | |
| door | 228 | 5.5 | 3.5 | | |
| deck 1 | 1,166 | 5.8 | 2.1 | | |
| deck 2 | 1,003 | 5.2 | 3.0 | 1.1 (A 2.3) | |
| deck 3 | 965 | 8.3 | 2.1 | 1.0 (A 4.7) | |
| compartments | 1,583 | 17.4 (A 15.5) | 1.8 | (A 4.5) | beams 0.5 |
| coating | 1,186 | 1.7 | | (A 1.8) | stores full 0.5 (A 2.1) |

### The haul, the hewers and the woods (P2, P7)

| | A (60 seeds) | A, P7 what-if (seeds 1–12) | Fifth pass (60) |
| --- | ---: | ---: | ---: |
| Loads of logs: mean | 20.9 | 24.3 | **24.1** |
| Loads under 20 logs | 61 % | 50 % | **49.6 %** (under 30: 73.3 %) |
| Hewers waiting for logs (share of their time) | 27.9 % | 28 % | **24.3 %** |
| Joiners waiting for logs | 20.4 % | | **16.3 %** |
| Fellers: working / walking | 72.0 / 20.9 | | 67.8 / 24.9 |
| Logs felled a feller member-season | | | 14.5 (21.3 at the felling itself) |
| Standing timber in the home valley at the end of years 10 / 20 / 30 (median) | 99 / 56 / 80 (A15, seeds 1–12) | 97 / 93 / 110 | **89.5 / 92.3 / 112.5** |
| Mean distance of felled logs (m), years 1–10 / 11–20 / 21–30 / 31+ | 72 / 103 / 113 / 121 (A15) | | 77 / 106 / 121 / 114 |
| Raw tar loads: mean | 52 | | 43.5 |

Hewers still wait for logs about a quarter of their time; their share of the household's time is 19.4 %, and a quarter of it is the errand runner (Noah is a hewer between errands: "errand" 25.4 % of hewer time). The timber line is still limited by felling, about one feller in every timber stage (1.0 to 1.1 at season ends): the share-out now counts fellers at the bench's 0.87, but in the campaigns they walk a quarter of their time (24.9 %), against 6 to 7 % on the bench's near wood, so they still bring less than the share-out counts. The bench measures a fixed near wood; I did not tune the share to the campaigns (that would be a number typed into the policy).

## 4. The household's time

| | Working | Walking | At home | Errand | Waiting | Idle |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Third pass, all | 45.3 | 20.8 | 4.9 | 5.9 | 23.1 | 0 |
| A, all | 52.1 | 19.4 | 5.1 | 5.7 | 17.6 | 0 |
| **Fifth pass, all** | **53.6** | **20.4** | **5.1** | **6.1** | **14.8** | **0** |
| Fifth pass, middle campaign (seed 34) | 53.1 | 20.1 | 4.7 | 6.6 | 15.5 | 0 |

By role, all 60: farmers 32.1 % of the household's time, working 62.6 %, waiting "fields need nothing" 11.2 %; hewers 19.4 %, waiting for logs 24.3 %; haulers 12.6 %, walking 69.7 %, waiting for a pile 20.1 %; joiners 12.6 %, waiting for logs 16.3 %; fellers 11.5 %, working 67.8 %; pitch workers 6.2 %, waiting for raw tar **6.3 %** (A 25.1 %); tar gatherers 5.0 %; storekeeper 0.7 %.

## 5. Alerts and decision 194

| | Third pass | A | Fifth pass |
| --- | --- | --- | --- |
| Alerts that list somebody, one every (thirds) | 19.9, 14.5, 11.6 min | 18.7, 11.7, 13.4 min | 18.3, 10.8, 12.2 min |
| All alerts, one every | | 3.9, 2.5, 2.0 min | 4.0, 2.6, 2.1 min |
| Listing per campaign: least, middle, most | | middle 12 | 5, 12, 19 |
| Region-seasons held back by decision 194 | 491 | 588 | 520 |
| Named events put off | 8 by 19 season ends | 8 by 19 | 8 by 19 |

Unchanged in kind; the fourth pass's R1 stands.

## 6. The careless players (seeds 1 to 10)

| Policy | Its failure reached | Completes after it | Year, A (fourth pass) | Year, fifth pass | Other failures after the return |
| --- | --- | --- | --- | --- | --- |
| `careless_design` | 10 of 10, in years 8 to 9 | 10 of 10 | 38 to 45, middle 41 | **38 to 41, middle 40** | none (A: seed 8 `food_out`) |
| `ignore_threat` | 8 of 10 (not seeds 2 and 7), years 6 to 23 | 10 of 10 | 41 to 45, middle 42 | **38 to 43, middle 39** | none (A: seed 9 `food_out`) |
| `no_worship` | 10 of 10, year 4 | **10 of 10** (A: 9, seed 2 stuck) | 44 to 48 | **41 to 47, middle 45** | seed 1: `food_out` at tick 10799, met again from the season's start and from year 5, then a `food_out` at tick 7199 after the return to year 4, and from year 3 the run completes; seed 5: `food_out` at tick 10799 once; seed 8: `unity_lost` again at tick 16199 |
| `few_farmers` | 10 of 10, at tick 5999 (end of year 3's `harvest`) | 10 of 10 | 42 to 45 | **40 to 44** | none: back to the start of year 3's harvest, then of year 2 |

`ignore_threat` reaches its failure only on seeds where somebody stands in a region as it turns unsafe; on seeds 2 and 7 nobody did within the campaign. The quick check of the gate uses seeds 1 to 3, where it reaches it on seeds 1 and 3; the check passes, as it did before.

**`no_worship` after its return.** Three of ten meet another failure after the careless policy's own (`food_out` on seeds 1 and 5, `unity_lost` on seed 8), against three with A (seeds 2, 5, 7), one of which stuck. All ten complete. The cause on seed 1, from its trace: the careless policy's own failure comes in `sowing` of year 4; back at its start, the careful player arranges the worship evening, and arranging it late calls the family home at once (rules section 7, "Arranging the evening later"), with its rest, in `sowing`; that year nothing was sown, and the household starved at the end of year 5's `harvest`. A player could arrange the evening in `fallow` instead, but unity is at its lowest and the evening is what holds it, so the careful player would fail with `unity_lost` again. I have not cured this; it is the careless policy's legacy, and the run recovers by going back further. The driver counts these as unexpected because they come after the end of the year of the careless failure.

## 7. The bench (candidate A)

| Case | Per member-season | Tier 1 |
| --- | ---: | ---: |
| One farmer, nearest field, a year | 19.8 food (year 1: 14.2, from home) | 19.8 |
| Two farmers, nearest field, a year | 19.8 each | 19.8 |
| Feller in the chain: near, middle, far wood | 13.0, 12.9, 11.0 | 9.4, 8.5, 7.4 at the place |
| Hauler alone at a full pile: near, middle, far wood | 112.5, 36.6, 16.9 (loads of 45) | 19.4, 11.6, 7.4 |
| Hewer alone | 14.1 | 10 |
| Joiner alone | 11.3 | 8 |
| Tar gatherer in the chain | 7.6 | 5.0 at the place |
| Hauler alone at a full pile at the pit | 28.1 | 10 |
| Pitch worker alone | 11.3 | 8 |
| Pitch worker in the chain (waits for raw tar 57 %) | 4.5 | |

The fourth pass's bench with A gave a farmer 23.6 on "the best near field"; this bench's farming cases are on the nearest field (227), where tier 1 gives 19.8.

## What I am unsure of

1. **The middle is at the band's edge.** Year 40 by the harness's year, 39.8 by exact years; 24 of 60 below year 40. If the lead reads the band by exact years, candidate A with the cures is a little fast, and the fourth pass's reserve (B, `HAUL_LOAD` 30, or the coating's own factor) is the lever; I re-pinned the seed-bound tests to A because the middle lands in year 40, as the instructions put it.
2. **`LINE_SHARE` is the bench's, not the campaigns'.** Fellers walk four times as much in campaigns as on the bench's near wood, so the felling line is still counted a little high and the hewers still wait for logs a quarter of their time.
3. **P4 takes a member from another line** when one can be spared; on a household of six builders and six lines none can, and the cure does nothing there.
4. **The probe's counters are the fourth pass's**; the "A" columns are copied from that report, not measured again.
5. **`no_worship` after its return** (section 6) is not cured.
