# Balance pass 6: measured again after the storekeeper carries

2026-12-14 · harness keeper · engine at `6a10719` on `step/22g-rtwp-storekeeper` (decision 203 built; no rule value changed since pass 5)

Step 22g makes the storekeeper carry food from the larder to the ark and lay it in there (decision 203). Decision 203 asked that the sixty campaigns be measured again after it. This pass does that, and cures one fault of the careful player that the walk brought out.

## How the numbers were made

The careful player on seeds 1 to 60 as `npm run campaign -- --engine rt --strategy reference --turn-limit 280` plays it, through the fifth pass's probe; "before" is the same probe on `fee887b` (step 22b's values with the storekeeper standing at home), which gives the fifth pass's years seed for seed. Each careless player on seeds 1 to 10. Raw output in `tools/out/step22g/` (not committed). "Year" is the year of completion as the harness gives it; "exact" is the campaign's ticks ÷ 2,400.

## 0. The careful player: one fault cured

It read the larder alone. On seed 2 the comfort after Lamech's death was offered with 69 food in the larder and 19.5 in a storekeeper's hands; it refused, where before the step it had 85 in the larder and accepted. The careful player now counts food on its way to the stores as being in the larder, as the game's own forecast does (a storekeeper's load, or a load at the ark or on the stretch to it), and only once food may go into the ark; it uses that in the comfort's food check, the farming plan and the smith's visit, and keeps a storekeeper at the work while a load is under way. Tests in `tests/unit/campaign/rt-policy.test.ts`, failing without the cure.

## 1. The careful player on 60 seeds

| | Before (`fee887b`) | Now (`6a10719`) | Target (rules section 19) |
| --- | --- | --- | --- |
| Complete | 60 | 60 | all 60: met |
| Year: least, lower quarter, median, upper quarter, most | 37, 38, 40, 41, 43 | 37, 38, 40, 41, 44 | median 40 to 45: met, at the lower edge |
| Exact years: least, median, most | 36.43, 39.80, 42.94 | 36.70, 39.91, 43.72 | |
| Inside years 40 to 45 | 36 | 39 | |
| Failures | none | none | |
| Household walking | 20.4% | 20.7% | |
| Household idle | 14.8% | 14.8% | |
| From the window finished to the stores full, in seasons: least, median, most | 0, 0, 5.37 | 0, 0.26, 5.51 | |
| Seeds on which the window completes the ark | 34 | 14 | |
| From storing allowed to complete, median years | 5.02 | 5.33 | |
| A region under threat | one in 2.67 min | one in 2.67 min | every few minutes: met |
| An alert that lists a member | one in 13.1 min | one in 13.1 min | about every 10 to 20 minutes (decision 207): met |
| Lowest larder plus stores while storing | 8.4 | 9.4 | |

Seed by seed, 54 campaigns finish later and 6 earlier; the median is 0.26 years later, the range −1.9 to +3.6 years. Campaigns are identical with before until the first tick of storing (seed 1: tick 88,438; seed 2: 81,864; seed 3: 80,599).

**Seed 11 moves most (year 40 to 44).** After the first storekeeper's walk the comfort is taken at the last tick it is offered, when crop has just come home; the stay covers the fallow season and most of sowing, the player then plans many more farmers for years, and the build slows. The careful player's check for a comfort counts food and not the build. This is the cost decision 204's line is to tell a person before the choice; the careful player was not made to read it, because the play screen does not show it yet.

**At the end** every spare member is given the storekeeper's role, as before; with walks the extra ones wait with "the stores are full" while others carry (about 22 seconds at 1× a campaign). There is no other work at that point.

## 2. The careless players, seeds 1 to 10

| Policy | Reach their failure | Complete | Years |
| --- | --- | --- | --- |
| `careless_design` | 10 | 10 | 40 to 41 |
| `ignore_threat` | 8 (not seeds 2 and 7, as before) | 10 | 39 to 43 |
| `no_worship` | 10 | 10 | 42 to 47 |
| `few_farmers` | 10 | 10 | 39 to 44 |

`no_worship` on seeds 1, 5 and 8 meets a second failure, the same ones in the same places as before (`docs/progress.md`, U58 (4)).

## 3. Not done

No rule value was proposed or changed. The storekeeper's line in the careful player's plan is still counted at the full rate (a storekeeper stores 64% of the time and walks about 19%); storing is seldom what a campaign waits for. No bench case for the storekeeper.
