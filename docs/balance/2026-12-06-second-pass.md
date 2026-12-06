# Balance pass 2: the rules after step 7

2026-12-06 · `balance` agent · simulation at `main`, commit `1ad9090` (worktree `step/08-followups`)

This report judges the tier 1 numbers again, now that the first pass's values are in, tools and the smith exist, any member can warn, ridicule weighs once a season, food is stored only once the compartments are built, felled forest grows back only to half, and the ark's footprint is one place for orders. It proposes value changes in `src/sim/data/` and lists what needs a rule decision. Nothing in `src/`, `tools/` or `tests/` was changed.

## How the numbers were made

| What | How |
| --- | --- |
| Baseline, all 19 strategies the harness knows, 60 seeds each (seeds 1 to 60) | `npm run campaign -- --seeds 60 --json <scratch>/base60.json --markdown <scratch>/base60.md`, run in the worktree. About 50 seconds |
| A richer record of every season | A scratch script that plays each strategy exactly as `tools/campaign/run.ts` does (same recovery after a failure) and also stores the unity number, the stocks at the start and end of each season, the current stage, the tools' condition, the season's events and every order. All tables below with means, stage times or unity shares come from it |
| Extra strategies, value variants | **Throwaway copies** of `src/sim` and `tools/campaign` outside the repository, under `/private/tmp/…/scratchpad/balance2-tevah/`. In the copies only: 27 probe strategies added to `tools/campaign/strategies.ts`, and two options added to the reference planner for them (`farmWhenLow`: sow only when the larder would not last six season ends; `smithCareless`: pay the smith whenever the season's meal is covered). Value variants changed only the named values in `src/sim/data/` |
| Counterfactuals (not proposals) | Copies with violence switched off (`THREAT_FACTOR` 0, named events never reached), and a copy with the design check switched off in `resolve.ts`, to price what violence costs and how big the temptation of a wrong design is |

Every variant was run on 60 seeds. "Mean year" below is the mean finishing turn ÷ 4, which shows differences of a season or two. "Min / median / max" are the harness's whole years. Over 60 seeds the reference's standard deviation is 0.86 years, so the standard error of a mean is about 0.1 years; all strategies are played on the same 60 seeds, so differences of 0.3 years and more are real.

## 0. The harness first

The harness plays correctly: the reference completes all 60 seeds with no failure, and the same seed gives the same campaign. The first pass's caveats stand as follows.

| # | First pass | Now |
| --- | --- | --- |
| H1 | `more_farmers` threw away labour by design | **Fixed.** Sowers and harvesters stop at the field's room. `more_farmers` now finishes with the reference (33.9 against 33.9) |
| H2 | `fewer_farmers` planned too few fields | **Fixed.** Each field is reckoned with its own team. `fewer_farmers` now completes all 60 seeds |
| H3 | Storing for the ark began long before the coating | **Fixed** by decision 51 (storing waits for the compartments) and the reworked planner. `stores_from_start` and the reference now play the same, as the option's comment says |
| H4 | A strategy that never reacts gets stuck | **Still so, by design.** After a failure the harness replays the season with the reference plan, goes back to the start of the year once, and otherwise stops the run as "stuck". "Stuck" means "a habit kept although the word kept falling", not what a player who reads the word would do |
| H5 | `no_prepare` measures only the loss of halving | Still so |

New caveats for this pass:

| # | What | What it means for the numbers |
| --- | --- | --- |
| H6 | **The reference farms a little more than it needs.** `fewer_farmers` (one farmer per field) finishes in 32.0 years against 33.9, with no failure in 60 seeds, though its stock before harvest touches 0 in years 11 to 25 | A lean player is about 2 years faster than the reference. The reference is careful, not fastest |
| H7 | **The reference's prepare topic.** It prepares for violence whenever any region is not safe (about two seasons in three), so it is seldom prepared for ridicule | `no_prepare` and the reference are the same (33.9). Preparing only shows for households that warn every season (section 4 below) |
| H8 | **My newcomer strategies are scripts.** `farmWhenLow` almost never skips a year: the larder never lasts six seasons, so in practice the newcomer farms every year as the reference does. A first version that counted the ark stores as food ate the stores and never filled them; I corrected it to look at the larder only. The game's forecast counts the stores as food too, which is worth knowing (section 6) | The newcomer numbers measure lapses in worship, design and timing, not under-farming |

## 1. Which of the first pass's proposals were applied

All values the first pass marked ★ are in `src/sim/data/`, and so are items 4 to 6.

| First pass | Value | Proposed | Now in `src/sim/data/` |
| --- | --- | --- | --- |
| A1 | `WORSHIP_GAIN` | 1 | 1 ✓ |
| A2 | `WORSHIP_VARIETY_GAIN` | 1 | 1 ✓ |
| A3 | `REST_GAIN` | 0 | 0 ✓ |
| A4 | `REST_NEGLECT` | [4, 5, 6] | [4, 5, 6] ✓ |
| B1 | `UNITY_LEVELS` | close 95, steady 80 / 0.96, strained 65 / 0.90, tense 50 / 0.82, divided 25 / 0.70 | the same ✓ |
| B2 | `UNITY_START` | 95 | 95 ✓ |
| C1 | `LARDER_SPOILAGE` | 0.10 | 0.10 ✓ |
| C2 | `START_LARDER` | 60 | 60 ✓ |
| 4, 5, 6 | `LAMECH_DEATH_LOSS`, `COMFORT_GAIN`, `COMFORT_COST` | 20, 8, 0.05 | 20, 8, 0.05 ✓ |
| 7 | the reference's harvest target | 50, after the planner fix | replaced by a reworked food planner (`REFERENCE_FOOD_MARGIN` 1.25) ✓ |
| 8 | stage amounts | 660 / 400, only if the fixed reference ends below about 39 | **not applied:** decision 53, wait for real play |

The first pass's rule questions were answered too: the household climbs back to the top (decision 55), a skipped season no longer makes the next evening count as "different" (`lastWorship` keeps the last evening held), storing waits for the compartments (decision 51), the forecast counts the expected crop (section 9), felled forest grows back only to half (decision 54).

## 2. Can it be finished, and when? (question 1)

60 seeds per strategy. Strategies below the line are my probes, on a throwaway copy with the same values.

| Strategy | Completed | Mean year | Min / median / max | Failures over 60 runs |
| --- | --- | --- | --- | --- |
| reference | 60 | 33.9 | 33 / 34 / 37 | none |
| one_format | 60 | 34.9 | 34 / 35 / 39 | none |
| no_prepare | 60 | 33.9 | 33 / 34 / 37 | none |
| never_warn | 60 | 32.9 | 32 / 33 / 37 | none |
| always_warn (one member every season) | 60 | 37.3 | 36 / 38 / 40 | none |
| many_warn (three every season, rarely prepared) | 24 | 63.4 | 53 / 64 / 74 | 223 unity_lost; 36 stuck |
| ignore_threat | 60 | 33.8 | 33 / 34 / 36 | 524 member_in_danger |
| careless_design | 60 | 34.1 | 33 / 34.5 / 37 | 240 design_mismatch |
| stores_from_start | 60 | 33.9 | 33 / 34 / 37 | none |
| no_stores_until_late | 60 | 34.5 | 34 / 35 / 39 | none |
| fewer_farmers | 60 | 32.0 | 31 / 32 / 36 | none |
| more_farmers | 60 | 33.9 | 33 / 34 / 37 | none |
| never_smith | 60 | 37.0 | 36 / 37 / 38 | none |
| no_worship | 0 | | | stuck in year 4 (median turn 13) |
| no_rest | 0 | | | stuck in year 6 (turn 21) |
| no_worship_no_rest | 0 | | | stuck in year 2 (turn 7) |
| alternate_worship | 0 | | | stuck in year 18 (turn 69) |
| home_only | 0 | | | turn limit: no tar pit lies in the protected regions |
| no_skill_focus | 0 | | | turn limit: nothing can be built |
| *newcomer_builder: worship every season but always the same form, never prepares, never comforts* | 60 | 35.3 | 34 / 35 / 39 | none |
| *newcomer_forgetful: worship and rest only every second season while the word is close or steady, every season once it is lower* | 60 | 36.3 | 35 / 36.5 / 40 | none |
| *newcomer_short_hull: hull set 250 cubits long once, corrected after the check* | 60 | 33.9 | 33 / 34 / 36 | 60 design_mismatch |
| *newcomer_bigger: hull 350 × 60 × 40 and four decks, each corrected after its check* | 60 | 37.9 | 37 / 38 / 40 | 120 design_mismatch |
| *newcomer_combined: the builder and the forgetful together, and the short hull once* | 59 | 39.4 | 37 / 39 / 45 | 60 design_mismatch, 5 unity_lost; 1 stuck |
| *many_warn_prepared: three warn every season, prepare evenings always for ridicule* | 60 | 53.9 | 51 / 54 / 59 | none |

**Answer.** Yes, a careful household always finishes, and every strategy that keeps its worship evenings and rest in most seasons finishes too. But it finishes early: **the careful script needs 33 to 37 years (mean 33.9), and the newcomer scripts 34 to 45 (means 35.3 to 39.4).** The concept asks for about 45, the publications speak of perhaps 40 to 50. Decision 53 says to wait for real play before tuning the length; a measured option is ready in the proposals (item 2), so that the maintainer can choose it without another pass.

## 3. Where does it run short? (question 2)

The reference, 60 seeds, by build stage. "Empty" is the share of the stage's seasons that ended with that stock below one unit (log piles below three).

| Stage | Seasons | Years (mean) | Built per season | Most work | Empty at the season's end: beams / logs at site / log piles | What holds it up |
| --- | --- | --- | --- | --- | --- | --- |
| hull frame (600) | 35.5 | 1.0 to 9.9 | 16.9 | fell 21 %, hew 19 %, farm 19 %, join 18 % | 21 % / 22 % / 16 % | the whole timber chain at once: six of eight members on it, each step empty about one season in five. Skills: felling craft and carpentry in year 2, joinery 2.8, scaffolding 4.5, log sledges 6.5 |
| lower deck (230) | 18.0 | 9.9 to 14.4 | 12.8 | farm 19 %, haul 18 %, hew 14 %, fell 13 % | 21 % / 22 % / 15 % | hauling: two members go to the tar, and the near forest is spent (longest haul path cost 8 to 9) |
| middle deck (230) | 17.2 | 14.4 to 18.7 | 13.4 | the same | 26 % / 23 % / 16 % | hauling, now from path cost 13 |
| upper deck (230) | 16.9 | 18.7 to 22.9 | 13.6 | haul 19 %, farm 19 %, fell 15 %, hew 14 % | 24 % / 26 % / 15 % | hauling, path cost 13 |
| compartments (360) | 25.7 | 22.9 to 29.3 | 14.0 | the same | 24 % / 21 % / 14 % | hauling, path cost 13 |
| coating (400 pitch) | 19.6 | 29.3 to 34.2 | 20.4 | farm 39 %, coat 25 %, store 15 % | pitch empty 6 % | **members:** all the pitch is there when the coating begins (median 401, lowest 342), but half the household farms and stores food for the ark. The ark stores reach 240 about seven seasons before the coating ends |
| window, entrance (30, 50) | 2.7 | 34.2 to 34.9 | 27 to 31 | join | | nothing: beams are left over; 46 % of members stay |

**Timber against the protected regions.** At the start the home valley holds 403 logs and the protected far forest 1,512, together 1,915. The commanded ark needs 1,730 beams, one log each. The reference fells 1,738 logs: 983 in the home valley (its stand grows back to half three times over), 300 in `lower_river`, 179 in `southern_hills`, 96 in `river_bend`, and only 180 in the protected far forest, which lies at path cost 13 to 20. So timber never runs out; distance does the work. The longest haul (median per five years) is 6, 8, 9, 13, 13, 11, 7: with regrowth to half (decision 54) it stays at 13 from year 16 to the end of the timber stages, where the first pass saw it fall back after year 30.

**Tar.** Both groups of tar pits lie outside the protected regions (`southern_hills`, `far_uplands`). The reference sends two members from the end of the frame on (first tar in year 9.75; tar boiling learned in year 10.8, hull coating in 14.3). By the coating, 400 pitch is in stock. One tar region is unsafe in 36 % of seasons, both at once in 3 %. **Tar never holds the reference up.** It would hold up a player who leaves it to the end: 400 pitch is about 70 member-seasons of gathering, hauling and boiling.

**Food.** Farming takes 19 % of the household's work in years 1 to 25 and 30 % in the last third, when the ark stores are filled. The stock at the start of a harvest season (the thinnest point) has a median of 22 food in years 1 to 10 and 36 to 38 from year 11. Its lowest value is 9.4, in years 6 to 10, about one meal: the smith's price comes out of the same larder, and `never_smith` never falls below 15. No careful or newcomer run ran out of food in 60 seeds, also not when the smith is paid without looking ahead to the harvest (`smith_careless`: 33.9, no failure). The forecast's warning now carries information: it warns only for the lean `fewer_farmers`, whose stock touches 0 before some harvests and still never fails.

**Tools and the smith's price.** The reference keeps both sets "sharp" in 94 to 97 % of seasons with 7.7 visits a campaign, and pays 47 food over 34 years (about 4 % of what the household eats). Never visiting a smith costs 3.1 years (`never_smith` 37.0): both sets are "blunt" in 68 to 80 % of seasons. So the tools are felt only when ignored, which fits decision 41's "light mechanic". Every smith is unsafe at once in 9 % of seasons. I propose no change.

## 4. Unity (question 4)

**The careful household** is "close" in 98 % of seasons. Its lowest value after year 2 is 81 (median of runs; Lamech's death), 77 at worst. It never comes near a threshold that costs a failure.

**What a lapse costs now.** Time against the reference's 33.9, 60 seeds. "Words" is the share of seasons close / steady / strained / tense / divided / breaking.

| Lapse | Saves of each season's work | Mean year | Words | Verdict |
| --- | --- | --- | --- | --- |
| Rest skipped one season in four | 1.5 % | **33.6** | 83 / 17 / 1 / 0 / 0 / 0 | **a small free win: 0.3 years faster** |
| Rest skipped one season in three | 2 % | 34.3 | 42 / 47 / 10 / 1 / 0 / 0 | slower, visible |
| Rest every second season | 3 % | 4 of 60 finish | | slides to failure (year 33) |
| Never rest | 6 % | 0 of 60 | | fails in year 6 |
| Rest only while the word is not "close" | about 4 % | 34.3 | 31 / 68 / 1 / 0 / 0 / 0 | slower |
| No rest from the coating on | | 51 of 60, 35.0 | | slower; 9 stuck |
| From the coating on, rest only while not "close" | | 34.0 | 88 / 12 / 0 / 0 / 0 / 0 | the same |
| Worship skipped one season in four | 1 % | 34.1 | 51 / 44 / 5 / 0 / 0 / 0 | about the same: decision 52's "3 of 4" holds |
| Worship only while the word is not "close" | about 3 % | 34.4 | 23 / 76 / 1 / 0 / 0 / 0 | slower |
| Worship and rest only while not "close" | about 7 % | 34.9 | 13 / 86 / 1 / 0 / 0 / 0 | slower |
| Worship every second season | 2 % | 0 of 60 | | fails in year 18 |
| Never worship | 4 % | 0 of 60 | | fails in year 4 |
| Always the same form of evening | 0 | 34.9 | 45 / 40 / 12 / 2 / 0 / 0 | 1 year slower |
| Never prepare | 0 | 33.9 | 90 / 9 / 0 / 0 / 0 / 0 | no time lost (H7) |
| Never comfort | 5 % for 2 seasons | 34.0 | 91 / 9 / 0 / 0 / 0 / 0 | the same |
| Never talk a disagreement through | 20 % for 4 members, about 8 times | 34 of 60, 41.6 | | 26 stuck |

Read plainly: **the first pass's "rest that can be skipped for free" is almost gone, but not quite.** Skipping rest in one season of four is still 0.3 years faster than keeping it (about one season in 34 years), and the word shows "steady" in one season of six. Every other lapse costs time, and the reactive lapse a min-maxing player would try ("skip while the word is close") is slower in every form. Worship cannot be farmed: there is nothing above "close", and its gain only refills what events took. The worship formats now make a difference (one form: 1 year slower). Preparing does not make a difference for a household that warns once a year, and makes a large one for a household that warns every season (below). Proposal 1 closes the last free lapse.

**What warning costs.**

| Who warns | Prepared for ridicule? | Mean year | Words | |
| --- | --- | --- | --- | --- |
| nobody | | 32.9 | 98 % close | |
| Noah, once a year | as the reference chooses | 33.9 | 98 % close | a yearly visit costs 1.0 year (3 %) |
| one member every season | always, on the prepare evening | 37.2 | 95 % close | |
| one member every season | as the reference chooses | 37.3 | 82 % close | |
| one member every season | never | 40.5 | 19 / 35 / 25 / 14 / 8 / 0 | **3.3 years slower than prepared**, lowest unity 21 |
| three members every season | always | 53.9, all finish | 95 % close | the cost is their seasons, as option C intends |
| three members every season | as the reference chooses | 24 of 60, 63.4 | mostly divided and breaking | as decision 64 says |

Decision 60 works as intended: a prepared household bears ridicule whatever the number of warners, and the plan's note (decision 64) is what an unprepared one needs.

**How fast neglect fails, and how early the word says so.** Median seasons between the first season the word showed each level and the first `unity_lost`:

| Strategy | Fails at turn (median) | steady | strained | tense | divided | breaking |
| --- | --- | --- | --- | --- | --- | --- |
| no worship and no rest (**the plan as the game offers it each season**) | 7 | 7 | 6 | 5 | 4 | 2 |
| no worship | 13 | 13 | 10 | 8 | 6 | 3 |
| no rest | 21 | 21 | 17 | 14 | 11 | 5 |
| worship every second season | 69 | 68 | 54 | 45 | 34 | 14 |
| never talk | 134 | 116 | 94 | 72 | 52 | 24 |
| three warn, unprepared | 199 | 189 | 159 | 120 | 89 | 37 |

The word always comes early enough: even the fastest collapse shows "strained" six seasons and "divided" four seasons before the failure, and each word's hint names worship and rest. But see section 6: the fastest collapse is the one a first-time player meets by doing nothing.

## 5. Violence (question 5)

| Measure (reference, 60 seeds) | Value |
| --- | --- |
| Seasons in which a region next to the home valley is unsafe | 65 % |
| Seasons in which a region the household works in (outside the two protected ones) is unsafe | 63 % |
| A tar region unsafe / both tar regions unsafe | 36 % / 3 % |
| Every smith unsafe at once | 9 % |
| Neighbour regions turning unsafe per campaign (−2 each, −1 prepared) | 34 |
| Orders refused for an unsafe target | 0 (the reference never plans one) |
| `member_in_danger` for the careful player | **0 in 60 runs** |
| `member_in_danger` for `ignore_threat` | 8.7 a campaign, each a restarted season; it still finishes in 33.8 |
| What all violence costs the careful player | **0.5 years**: 33.9 with it, 33.4 with it switched off (copy). The spread narrows from 0.86 to 0.48 |

Violence shapes where the household works almost every season, but costs the careful player little time: it works elsewhere. **A careful player never fails by it**, and one who ignores the threatened warning loses only a restarted season each time. Its larger effect is on unity: 34 drops of 2 a campaign are the biggest single item in the ledger, ahead of ridicule.

## 6. A first-time player (question 6)

Three plain scripts and their combination, in a throwaway copy (table in section 2):

- **The builder** (worship every season but always the same form, never prepares, never comforts, farms only when the larder runs low): **35.3 years**, no failure. The word is "strained" or lower in 22 % of all seasons: in 4 % before Lamech's death and in 98 % after it, because one form gives +1 a season, and the household needs about +1 to +2 a season just to hold level against ordinary events.
- **The forgetful** (worship and rest every second season while the word is close or steady, every season once it is lower): **36.3 years**, no failure, "strained" in 76 % of seasons. It costs work, never a failure.
- **The wrong design**: a hull set 250 cubits long once costs **nothing measurable** (33.9): the check fails when the frame is done, the material built in is kept, and the frame needs 33 more beams. A hull and decks set **larger** than commanded cost **4 years** (37.9): the check fails only when the frame is built to 740 beams, and the 140 beams over 600 are lost; the fourth deck's 230 beams are lost whole.
- **All of it together**: **39.4 years (37 to 45)**, 59 of 60 finish; one run is stuck in year 47 on lost unity, after 63 seasons of "divided" and "breaking".

**Can a newcomer understand the failures?** The design failure names the section and opens the design screen: yes. A unity failure comes after many seasons of the words "strained", "tense", "divided" and "breaking", each with a hint: yes, as far as it goes. Two things a newcomer cannot learn from the screen, both found in the code, not by playing:

1. **Every new season's plan starts with no worship evening and rest off** (`emptyPlan`), and "Same as last season" copies the orders only. A player who sets only the orders neglects both every season: the household fails in **the eighth season** (`no_worship_no_rest`, turn 7 in every seed). The word warns from the first season, but this is the most likely first failure of a new player.
2. **Nothing on screen says that a different form of evening than last time does more than the same form.** The hints say "worship and rest". A newcomer who holds the same form every season gets half the gain. In the newcomer runs this is the difference between "strained" and a stuck campaign.

These are for the lead and the interface, not values. Neither needs a counter or a score: saying how the rule works is not a reward.

Also seen: the forecast counts the ark stores as food. A player who farms "when the food runs low" in the last years eats the ark stores and refills them in a loop (my first newcomer script did exactly that and ran to year 90). A player who watches the stores' number would see it fall.

## 7. The designs (question 3)

| Design | Beams | Pitch | Year if the check let it pass (copy, check off) | Year with the check |
| --- | --- | --- | --- | --- |
| commanded | 1,730 | 400 | 33.9 | 33.9 |
| cheapest (any wood, 200 × 40 × 20, one deck, open holds, one side coated) | 637 (37 %) | 142 (36 %) | **16.2** | 34.1 (`careless_design`) |
| a single cut (hull 250 cubits) | 1,633 (94 %) | 378 | 32.4 | 33.9 |
| dearest (350 × 60 × 40, four decks) | 2,419 (140 %) | 493 | 44.8 | 37.9 (`newcomer_bigger`) |

The cheapest ark would take under half the time, so the temptation is real and plain on the design screen. The commanded ark does not feel like a punishment, because no wrong design can ever be finished: the check stops it at the end of each section. But **cutting corners costs one restarted season and nothing lasting** (the first pass's point 7, still so), while **building larger than commanded costs years** through the material lost above the commanded amount. Both are disobedience to the same commission; only one of them is felt. That is a rule matter (below).

## 8. Does delay make it harder?

Probes that build nothing for the first 3, 5 or 10 years (they farm, warn and worship) and then play the reference:

| Delay | Mean year | Cost of the delay |
| --- | --- | --- |
| none | 33.9 | |
| 3 years | 36.9 | 3.0 years |
| 5 years | 39.1 | 5.2 years |
| 10 years | 44.0 | 10.1 years |

**Delay costs one year per year, not more.** Forest is used up by felling, not by time, so a late start finds the forest untouched; and violence costs the careful player only half a year in all. Raising the threat (`THREAT_FACTOR` 0.18, or `VIOLENCE_RISE` 0.5) did not change this (delay of 10 years: 10.1 years in both), but made 16 of 60 newcomer campaigns stuck. No value I tried gives the concept's "every year of delay costs more work". It is not impossible either: every delayed run finishes.

## Proposals

Measured on throwaway copies, 60 seeds per strategy. ★ marks the one this report recommends first. Both are rule values (`docs/tier1-rules.md` sections 7, 8 and 12): neither is applied, and applying either is the maintainer's decision.

| # | Value, file | Now | Proposed | What it changes (measured) | Confirming run after applying |
| --- | --- | --- | --- | --- | --- |
| ★1 | `REST_NEGLECT`, `unity.ts` | [4, 5, 6] | **[5, 6, 7]** | Removes the last free lapse: skipping rest one season in four goes from 33.6 to 33.9 years, the same as keeping it. Skipping one in three goes from 34.3 to 37.4. Unchanged: reference 33.9, worship 3 of 4 34.1, the reactive lapses, one form 34.9, the newcomers (forgetful 36.4, builder 35.3, combined 39.3). Every-second-season rest goes from 4 to 0 finishing runs | `npm run campaign -- --seeds 60`: the reference unchanged, `no_rest` still stuck; and a probe "rest skipped one season in four" if the lead adds it to the harness |
| 2 | stage `amount`s, `stages.ts` | frame 600, each deck 230, compartments 360, coating 400, window 30, entrance 50 | **× 1.2:** 720, 276, 432, 480, 36, 60 | **Held by decision 53** (wait for real play); measured so that it is ready. With proposal 1: reference **39.7 (39 to 43)**, newcomers 41.6 (builder), 42.1 (forgetful), 46.9 (combined, 2 of 60 stuck), always warning 43.4, never the smith 43.5, a five-year delay 44.6. × 1.3 gives the reference 42.1 and the combined newcomer 50.5 with 3 stuck. The commanded ark then needs 2,076 logs, more than the protected regions hold at the start (1,915); that changes nothing in play, because the household fells mostly outside them already | `npm run campaign -- --seeds 60`; the gate's sanity bound of 60 years holds |

Not proposed, though tested:

- `REST_NEGLECT` [6, 7, 8]: skipping rest one in four then costs 1.3 years and one in three fails in 56 of 60 runs. Heavier than needed.
- "steady" work factor 0.96 → 0.94: does not remove the free lapse (33.7) and slows the newcomers.
- `THREAT_FACTOR` 0.12 → 0.18, `VIOLENCE_RISE` 0.35 → 0.5: delay still costs one year per year; newcomers fail more.
- Anything for food, the smith or tools: no failure in any careful or newcomer run, and the smith is clearly worth his price.

After applying 1, `docs/tier1-rules.md` section 12's row "Rest neglected" needs −5 / −6 / −7, and unit tests that pin [4, 5, 6] need the lead's attention. After 2, sections 7 and 8 and the tests that pin 600 beams.

## Needs a rule decision

These cannot be fixed by a number. Each describes the problem and the options; I do not choose.

1. **Delay costs one year per year, not more.** The concept says every year of delay costs more work because nearby forest is used up. In the game the forest is used up by felling, whenever it happens, so a late start finds it whole; violence, which does rise with time, costs a careful player half a year in all. Options: keep it, and let the concept's sentence say that delay costs time and nothing more; or a rule under which the near forest thins with the years whatever the household does (for example, the people of the settlements fell too), which would be new and touches scope.
2. **A wrong design costs one season if it is smaller, years if it is larger.** Material built in is kept up to the new amount and the excess is lost (section 8). So cutting corners teaches by one restarted season, and building larger "to be safe" loses up to 370 beams (4 years). Options: keep it; or let a corrected section keep no material, or all material, either way the same for both directions.
3. **The plan for a new season starts with no worship and rest off.** Rules section 4 says the player sets both each season; the interface resets them, and "Same as last season" carries only orders. The game's most likely first failure is therefore an untouched plan (unity lost in the eighth season). Whether the settings carry over from the last season, or a new plan starts with rest on, is for the maintainer: it decides how most new players first meet the unity rules. (The lead has since made the plan say in words when neither is planned, and left the defaults as they are: `docs/progress.md`, U32.)

For the lead's awareness, not a decision: the hints for the unity words do not say that the form of the evening matters (section 6). Saying how the rule works is not a counter or a reward.

## What I am unsure of

1. **The copy is not the branch.** All variant numbers come from throwaway copies of `1ad9090` with only the named values changed. Only the confirming runs prove them on the branch.
2. **Newcomers are scripts.** A real first-time player plans worse than my newcomers in ways I cannot script: idle members, haul orders to the wrong pile, the tar left to the end. My 34 to 45 years for newcomers is a lower bound for real players, not a measurement of them. This is why decision 53 is sensible, and why proposal 2 waits.
3. **The 0.3-year win of skipping rest** is about one season in 34 years. It is real over 60 paired seeds, but a player would hardly notice it. I propose the fix because the concept asks that neglect never be the fast way, not because a player would find it.
4. **The reference over-farms a little (H6).** If the lead makes the reference leaner, all years drop by up to 2, and proposal 2 should be measured again.
5. **Unity drops from violence** (34 neighbour regions turning unsafe a campaign) are the largest item in the ledger. Halving them by preparing for violence is what the reference does. I did not test changing `NEIGHBOUR_UNSAFE_LOSS`, because nothing in the runs shows it as a problem.
