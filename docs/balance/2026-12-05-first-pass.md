# Balance pass 1: first look at the tier 1 numbers

2026-12-05 · `balance` agent · simulation at `step/03-map`, commit `15fccb1`

This report judges the provisional numbers of `docs/tier1-rules.md` from harness runs. It proposes value changes in `src/sim/data/` and lists what needs a rule decision. Nothing in `src/`, `tools/` or `tests/` was changed.

## How the numbers were made

| What | Command (run from a clean checkout of `15fccb1`) |
| --- | --- |
| Baseline, all 17 strategies, 60 seeds each | `npm run campaign -- --seeds 60 --json <scratch>/c60.json --markdown <scratch>/c60.md` |
| Numeric unity, events and stocks per season (the harness records only the unity word) | a scratch script that plays each strategy exactly as `tools/campaign/run.ts` does and also stores `state.unity`, the season's events and the stocks: 14 strategies × 60 seeds |
| Proposed values, measured | the same harness run on **throwaway copies outside the repository** in which only the named values in `src/sim/data/` were changed: `node tools/campaign/index.ts --seeds 60 --json … --markdown …` |
| Extra probe strategies | in the throwaway copies only, nine strategies were added to `tools/campaign/strategies.ts`: `alternate_rest`, `rest_2_of_3`, `alternate_worship_no_rest`, `alternate_both`, `one_format_no_rest`, `two_formats`, `no_talk`, `no_comfort` (and the plan tweak they need). They are not in the repository |

About 30 value variants were tried, each on 40 or 60 seeds. The tables below show the current values (`cur`) and the proposed set (`P1`, section "Proposals"). Every proposal is measured on a copy, not just estimated. Even so, each needs the confirming run named in its row once the lead has applied it, because a copy is not the branch.

"Mean year" below is the mean finishing turn ÷ 4. It is finer than the harness's whole-year median and shows differences of a few seasons.

## 0. The harness first

The harness plays correctly: the reference completes every seed with no failure, and the same seed gives the same campaign. But five results come from how a strategy is scripted, not from the game. They must be read with that in mind.

| # | Strategy | What it really measures |
| --- | --- | --- |
| H1 | `more_farmers` (year 58) | With `farmers: 1`, `need()` returns `Infinity`. So every field gets three sowers and tenders, although `sown` and `tended` stop at 20, and five harvesters, whatever the crop is. Then `planStore` stores the surplus with up to three members. The 17 extra years are labour the script throws away by design. They do not show a food cliff. |
| H2 | `fewer_farmers` (year 36, 8 of 60 stuck) | `planFood` reckons each field at a full `2 × 20 × fertility`, whatever the team size. With one farmer per field it plans too few fields for the farmers it has. When the harvest target is lowered to 50 (test F1), this strategy starves in every seed. The 8 food failures at the current values are real, though (finding 4). |
| H3 | `storeFood: 'final_phase'` (the reference) and `no_stores_until_late` (year 54) | The option's comment says "from the coating on". In fact `planStore` stores everything above 70 in the larder from the moment `food_drying` is learned (median year 8). The reference holds about 200 in the ark stores by year 30 and about 250 when the coating begins. In the final phase the harvest target is `70 + (270 − stores)`, and everything is stored, so the reference keeps farming 36 to 42 % and storing 13 to 18 % while the coating waits. `after_build` also loses the `− stores/2` discount on the harvest target, so it farms two full fields (38 % of labour) for 45 years. Its year 54 comes mostly from that rule. Only years 46 to 54 are the late filling. |
| H4 | `no_worship` and every strategy that neglects unity | After a failure the harness plays the reference plan once and then goes back to the strategy. A strategy that never reacts therefore sits at 1 to 10 unity, logs thousands of `unity_lost` failures (5,277 in 60 runs) and gets stuck when a scripted drop lands there: named event 3 at turn 92, Lamech at about turn 205 to 212. These runs show "never reacting is not viable". They do not show what a lapse costs a player who reads the word and corrects. |
| H5 | `no_prepare` | It replaces `prepare` with `account`, which keeps the formats varied (prayer, account, retell). So it measures only the loss of halving, which is the right test. `one_format` measures the loss of variety and of preparation together. |

Also noted. The reference picks the topic "violence while any region is threatened or unsafe". At least one region is unsafe in most seasons (0.7 to 2.3 regions on average), so it almost never prepares for ridicule. Yet ridicule after the yearly warning is its most frequent loss. This is not a bug, but the reference is not the most careful player on this point.

**What the lead may want to fix in the harness** (not mine to change): H1 to H3 in `src/sim/strategy.ts` (team size in the expected yield, `need` capped at the field's room, storing only from the coating on as the comment says, a final-phase target that stops when the stores are full). Also adding probe strategies like the nine above, so that partial neglect can be measured and not only total neglect.

## 1. The step 2 results explained

Baseline, 60 seeds per strategy. The table is from `c60.md`, plus the probes run on an unchanged copy.

| Strategy | Completed | Year min / median / max | Mean year | Failures |
| --- | --- | --- | --- | --- |
| reference | 60 | 39 / 41 / 44 | 40.5 | none |
| no_rest | 60 | 37 / 39 / 41 | 38.5 | none |
| alternate_rest (probe) | 60 | 38 / 39 / 42 | 39.1 | none |
| alternate_worship | 60 | 38 / 40 / 43 | 39.7 | none |
| one_format | 60 | 39 / 41 / 44 | 40.5 | none |
| no_prepare | 60 | 39 / 41 / 44 | 40.5 | none |
| no_talk (probe) | 60 | 40 / 42 / 45 | 41.7 | none |
| no_comfort (probe) | 60 | 39 / 41 / 44 | 40.4 | none |
| never_warn | 60 | 37 / 39 / 41 | 38.5 | none |
| always_warn | 60 | 44 / 45.5 / 49 | 45.6 | none |
| no_worship | 35 | 64 / 66 / 72 | 66.0 | 5,277 unity_lost, 25 stuck |
| no_worship_no_rest | 44 | 63 / 65 / 75 | 65.0 | 7,358 unity_lost, 16 stuck |
| fewer_farmers | 52 | 35 / 36 / 37 | 35.4 | 32 food_out, 8 stuck |
| more_farmers | 60 | 56 / 58 / 65 | 58.6 | none |
| stores_from_start | 60 | 41 / 43 / 45 | 42.5 | none |
| no_stores_until_late | 60 | 52 / 54 / 56 | 53.8 | none |
| ignore_threat | 60 | 39 / 41 / 44 | 40.6 | 574 member_in_danger |
| careless_design | 60 | 39 / 41 / 44 | 40.8 | 240 design_mismatch |
| home_only | 0 | | | reaches the turn limit |
| no_skill_focus | 0 | | | reaches the turn limit |

**Careful player, 39 to 43 (median 41).** Confirmed: on 60 seeds the range is 39 to 44, mean 40.5. The map is fixed, so the spread comes from the seeded events: disagreements (talking costs 20 % for four members), regions that block a route, and the timing of the named events.

**Never resting is faster (39).** Per season the careful plan earns a worship evening (+3), a different format (+2) and rest (+1), so +6. Without rest the neglect reaches −4 from the third season, and +5 − 4 = +1 is still positive. Unity after year 2 never falls below 74 (median lowest value 81). The work factor is 1.00 from 70 upwards, so the 6 % that rest costs is saved for free: 40.5 → 38.5 years, 5 %.

**Same format, or never `prepare`, changes nothing.** With one format the gain is +3 + 1 = +4 a season. The careful household loses about 1.6 to 3.8 a season on average (ledger below). So it stays pinned at 100. Halving a drop that never reaches the factor-relevant range cannot show.

**Unity never below 81.** That 81 is the first season: start 75 + 6. After year 2 the reference's lowest value is 92 to 95 (median 95), and it sits at exactly 100 in 74 % of seasons. In a typical ten-year stretch (years 11 to 20) the reference has, per run: 40 worship evenings, 4.8 ridiculed warning visits, 9.4 neighbour regions turning unsafe, 1 named event, 2.3 disagreements (each talked through the next season) and 0.2 ridicule near a settlement. That is +240 against −16 (all drops prepared) to −38 (none prepared). Most of section 12 is never felt.

**One farmer fewer 36, one more 58.** See H1 and H2, and finding 4.

**Warning.** One visit a year costs 2.0 years of 40.5 (5 %). Noah's one season a year is 3.1 % of the household's member-seasons. The rest is travel and the warning season displacing his other work. Warning every season costs 5.1 years (12.6 %), which matches four of Noah's seasons a year. Ridicule costs no time at the current values, because unity is pinned. I find the size sensible. It is felt, it is clearly smaller than neglecting the household, and it scales with how often Noah goes. Under the proposed values the time cost stays the same (38.5 / 40.4 / 45.7), and frequent warning shows a little more in the unity word (always_warn: lowest unity 62 to 69 instead of 81). That is the existing rule "ridicule lowers unity", made visible. It is not a new penalty. Preparing for ridicule halves it.

**Never a worship evening.** Rest (+1) against worship neglect (−3, −5, then −7) gives −6 a season. From 75, unity reaches 0 in about 13 seasons. The harness then rescues with the reference plan (+6), the strategy drops it again, and unity hovers at 1 to 10 ("breaking", factor 0.55). So the finish is about 25 years late, or the run is stuck: 25 of 60 runs stick at turn 92 (named event 3, −5) or turns 205 to 212 (Lamech, −10), where even the reference plan cannot stay above 0 (H4).

**Storing late 54, from the start 43.** See H3. Storing everything from the start empties the larder each season, and the store work costs about 3 % of labour. Since the ark stores spoil at 4 % (1.5 % with `store_keeping`) and the larder at 15 %, the ark stores are simply the better pantry. That is why storing from year 8 is the best of the three timings the harness offers.

**Staying in the protected regions never finishes.** Both tar groups lie outside them: `southern_hills` at path cost 6 to 7 (weight 1, unsafe 12 % of seasons) and `far_uplands` at 11 to 12 (weight 3, unsafe 31 %). Without tar there is no coating. That is a property of the map, and it fits the concept: the household must go out, and it does so safely by reading the threat.

**No skill focus, nothing built.** `frame` needs `carpentry`, which is only learned through the focus. The game cannot progress, and nothing tells the player why (finding 7).

## 2. Unity

### What it does now

Gains per season: +6 for the careful player, +4 with one format, +1 without rest. Losses: about −1.6 to −3.8 per season on average, plus Lamech −10 once. The work factor is flat at 1.00 from 70 to 100. So the whole system reduces to one constraint, "stay above 70", with 30 points of free cushion. Any lapse that keeps unity above 70 is free. Talking, comfort and preparation make no measurable difference: no_talk 41.7, no_comfort 40.4, no_prepare 40.5 against 40.5.

### What the rules allow, and its limit

Unity has no decline of its own. So **any plan with a positive net gain returns to 100 between events**. No value can keep a healthy household below the maximum all the time. Values can do three things:

1. Make the gain small, so that a dip lasts several seasons instead of one.
2. Make the work factor slope near the top, so that a dip of a few points is felt.
3. Make every lapse cost more than the gain, so that skipping is not a free win.

The proposed set P1 does all three. Its values are in the proposals table.

### Proposed values at a glance

| | Now | P1 |
| --- | --- | --- |
| Worship evening, varied / same format as last season | +5 / +3 | +2 / +1 |
| Rest kept | +1 | 0 (rest prevents a loss) |
| Rest neglected, 1st / 2nd / 3rd+ season in a row | −2 / −3 / −4 | −4 / −5 / −6 |
| Words and work factor | close 80+ 1.00, steady 70+ 1.00, strained 55+ 0.93, tense 40+ 0.85, divided 20+ 0.70, breaking 0.55 | close 95+ 1.00, steady 80+ 0.96, strained 65+ 0.90, tense 50+ 0.82, divided 25+ 0.70, breaking 0.55 |
| Start | 75 | 95 |
| Lamech's death / comfort / cost of comfort | −10 / +4 each / 10 % | −20 / +8 each / 5 % |
| Worship neglect, talk, ridicule, named event, neighbour unsafe, disagreement | unchanged | unchanged |

### The careful player's ten years under P1 (years 11 to 20)

Event counts are per run, 60 seeds, P1.

| Item | Count | Each | Sum |
| --- | --- | --- | --- |
| Worship evening, format varied | 40 | +2 | +80 |
| Rest kept | 40 | 0 | 0 |
| Ridicule after a warning visit | 4.8 | −3 (−1 if prepared) | −14 (−5) |
| A neighbour region becomes unsafe | 9.4 | −2 (−1 if prepared) | −19 (−9) |
| Named event | 1.0 | −5 (−2 if prepared) | −5 (−2) |
| Disagreement, talked through the next season | 2.3 | −2, then +2 | 0 (costs 1.9 member-seasons of talking) |
| Ridicule near a settlement | 0.2 | −2 | 0 |
| **Net** | | | **+42 (nothing prepared) to +64 (everything prepared)** |

Now the same ten years give +240 against the same losses. Under P1, each event takes 1 to 3 seasons to recover instead of less than one. Because "close" starts at 95, two unprepared events in a row show as "steady" (factor 0.96). In years 31 to 45 the reference's lowest unity is 78 to 81: Lamech −20 drops the household to "steady". Comfort brings it back within 2 seasons; without comfort it takes about 10, and 47 % of seasons in years 36 to 40 are "steady".

### Unity words of the careful player and of the lapses (P1, share of seasons per band)

| Strategy | Years 1–15 | Years 16–30 | Years 31–45 |
| --- | --- | --- | --- |
| reference | close 100 % | close 99–100 % | close 94–100 %, steady up to 6 % |
| no_prepare | close 97–100 % | close 80–95 %, steady 5–20 % | close 82–96 %, steady 4–17 % |
| no_comfort | close 100 % | close 99–100 % | years 36–40: close 47 %, steady 52 % |
| one_format | close 67–93 %, steady 7–34 % | steady 58–70 %, strained up to 18 % | strained 45–51 %, tense 18–32 % |
| rest_2_of_3 | close 52–61 %, steady 39–48 % | steady 56–70 %, strained up to 13 % | strained 53–77 %, tense up to 5 % |

So under P1 a careful household is "close" almost always and dips visibly after events. Varied formats clearly beat one format, and preparing and comforting show in the word. Nothing declines by itself: every drop in this table comes from an event or a lapse.

## 3. Rest and worship as a trade

The finishing year is the mean of 60 seeds. "Saves" is the share of each member's work no longer spent.

| Choice | Saves | Now: unity per season | Now: result | P1: unity per season | P1: result |
| --- | --- | --- | --- | --- | --- |
| Keep both (reference) | | +6 | 40.5 | +2 | 40.4 |
| Never rest | 6 % | +1 | **38.5, a free win** | −2 to −4 | collapses: 0 of 60 finish without correction |
| Skip rest every 2nd season | 3 % | +4 average | **39.1, free** | −1 average, minus events | slides to "divided": 0 of 60 without correction |
| Skip rest every 3rd season | 2 % | +5 average | 39.6, free | +0.7 average, minus events | 40.8: **slower than keeping it**; slides from close to strained by year 35 |
| Worship every 2nd season | 2 % | +2 average (a skipped season makes the next format count as varied) | **39.7, free** | −0.5 average, minus events | slides: 0 of 60 without correction |
| Same format every season | 0 | +4 | 40.5, no effect | +1 | 42.0: varied formats are worth 1.6 years |
| Never prepare | 0 | | 40.5, no effect | | 40.6, a little more "steady" |
| Never talk | 20 % for 4 members in about 1 season in 4 years | +4 | 41.7 | 0 while a disagreement is open | 22 of 60 finish, median year 56 |
| Never comfort | 10 % → 5 % for 2 seasons | | 40.4 | | 40.4: comfort pays for itself and shortens the dip from about 10 seasons to 2 |

Read plainly: **at the current values, skipping rest is the fast way (2 years), and worship every second season is a small free win (0.8 years).** Both contradict the concept. Under P1 no tested lapse is faster than keeping both. Skipping one rest in three is the cheapest lapse and costs about 0.4 years, with the word sliding to "strained". So a player can choose it in a crunch, and can see it. Keeping both costs 10 % of every season's work. That remains a real price, and it buys nothing beyond a household that stays "close". There is no score and no bonus above the base factor. "Collapses" in the table means a player who never reacts. The slide takes years and shows as "steady", "strained", "tense" before anything fails.

A gentler alternative, also measured: rest neglect −3, −4, −5 instead of −4, −5, −6 (variant V12). With it, skipping rest every second season survives, at 42 years. Skipping one in three is then a small win (39.7 against 40.5). I prefer P1, because the concept says neglect must not be the fast way.

## 4. Food

**The household needs about 42 food a year from the harvest.** Food arrives once a year, at the harvest. The larder must then last four seasons at 8 eaten each, losing 15 % a season. Solving `0.85³·L − 8·(0.85 + 0.85² + 0.85³) ≥ 8` gives L ≥ 41.5, so about 10 food a year spoils.

One field fully sown (20) and tended (20) gives 40 × fertility, or 50 × fertility with `field_care`, for about 6 member-seasons of work.

**The reference farms far more than needed early.** Its harvest target is 70 (`REFERENCE_HARVEST_TARGET`), so in years 1 to 5 it uses 38 % of all member-seasons on farming (two fields × two farmers). The household needs about 19 %, which is what the reference farms from year 11 on. Setting the target to 50 alone makes the reference finish 2.5 years sooner (40.5 → 37.9, test F1). In the final phase it farms and stores again although the ark stores are already full (H3).

**The low side is a cliff.** With one farmer per field the larder bottoms out at 1.4 food before each harvest. A single season of talking (20 % less work for four members in sowing or growing) gives a smaller harvest a year later, and the household runs out (8 of 60 seeds, years 3 to 5). The player cannot repair it. After a short harvest comes `fallow`, when nobody can farm, and the next crop is four seasons away. The forecast warns too: "less than 2 seasons of food" shows before every harvest for seven years running, in the runs that survive as well as in those that fail. So the warning carries no information. This is partly a value problem, partly a forecast-rule problem (see "Needs a rule decision").

**Measured with the larder losing 10 % a season and a starting larder of 60** (test F3, and inside P1):

- `fewer_farmers` finishes 60 of 60, 0 food failures, never shows the short forecast.
- The reference is unchanged (40.4).
- `more_farmers` is unchanged (58.3, because of H1).

The surplus of a good year now carries into the next, which is the buffer a lean household needs.

**Ark stores.** The stores spoil at 4 % (1.5 % with `store_keeping`), the larder at 15 %, and the household eats from both. So the ark stores are the best pantry and fill as a side effect from year 8. The rule makes them a buffer, not a late-game effort. Holding 240 costs about 38 food a year at 4 % (14 a year after `store_keeping`). That is the only timing pressure, and it is too weak to make late filling the better plan. I found no value that turns filling the stores into a late effort without spoiling the pantry role. It needs a rule decision.

## 5. Length and pressure

**Is 41 close enough to 45?** For the reference as scripted, yes. But the reference over-farms by roughly 2.5 years early and 1 to 2 years late (H3). A player who farms lean finishes in about 35 years (`fewer_farmers`: 35.1 under P1, with no failure). A real player will plan worse than the script in every other respect, so I expect real players at 42 to 48 and skilled players under 40. Once the reference's food planning is fixed, it will finish about 38. If the lead then wants the careful script near 41 again, the frame and compartments are the place: frame 600 → 660 and compartments 360 → 400 gave 39.6 with the leaner target (test P3). This is low priority and low confidence, and should wait for the real playtest.

**Does delay make it harder?** Partly:

- **Hauling.** The median of the longest haul each band rises from path cost 4 (years 1–5) to 6, 7, and 13 from year 16 on. Hauling then yields `30 ÷ (1 + 0.25 × 13)` = 7.1 a season instead of 15, and hauling takes 11 % of labour early and 18 to 21 % in the middle years. But the near forest grows back fully in 67 seasons (1.5 % a season), so the longest haul falls again to 9 (years 31–35) and 6 (years 36–40). For slow strategies it stays at 13 until about year 40 and then falls. **The timber cost of delay therefore stops growing after about year 30.** Halving the regrowth (0.008) changed nothing measurable (reference 40.3, always_warn 46.0, more_farmers 59.1), because most of the timber is needed before then. I do not propose a regrowth change.
- **Violence.** It keeps rising until year 50 (level 80). Unsafe regions per season, out of 7 that can be: 0.66 (years 1–5), 1.3, 1.3, 1.8, 2.0, 1.9, 2.3, 2.2, 2.2, 2.5 (years 46–50). Ark stores, once filled, also leak every season. So late years cost more through blocked routes and spoilage, not through timber.
- **Not impossible.** Every strategy that keeps worship and rest completes, including the slowest (`more_farmers` 58 to 66, `no_stores_until_late` 52 to 56).

**What limits progress (reference):**

| Part | Stages (median years) | Largest work share | Limit |
| --- | --- | --- | --- |
| First third, years 1–14 | skills learned by year 5; frame 2.5 to 12.5 | farm 30–38 % (over-farming), then fell and hew | the timber chain for the 600-beam frame; food takes more labour than it needs. (The harness's "pitch empty 89 %" here is not a limit: no tar is needed yet.) |
| Middle third, years 14–28 | decks 1 to 3, 12.8 to 29.5 | haul 18–19 %, rising | hauling distance (path cost 13 from year 16); beams are empty at 41–47 % of season ends. Tar is gathered alongside from year 11, so about 400 pitch is in stock when the coating begins |
| Last third, years 28–41 | compartments 29.8 to 35.5; coating 35.8 to 40.3; window and door 40.5 to 41 | farm 36–42 %, store 13–18 %, coat 23 % | members for the coating, because the reference spends half the household on food it does not need (H3). Pitch and stores are already there |

## 6. Violence

- **Named events** come at violence 18, 30, 42 and 54: turns 23, 58, 92 and 126, so years 6, 15, 24 and 32. They hit `eastern_plain`, `river_bend`, `northern_hills` and `far_uplands`, each unsafe for 8 to 12 seasons. They are spread over the frame, deck 1, deck 3 and the compartments, all before Lamech's death (year 36). The coating years have no named event, but ordinary threats are then at their highest. I find these sensible points. Only the second one (`river_bend`: the nearest settlement and fields, next to the home region) and the third (`northern_hills`: middle forest, next to the home region) touch the reference's routes. The fourth hits the far tar group, which the reference does not use. At current values the −5 is never felt. Under P1 it shows as a dip of 2 to 5 points.
- **How often violence changes what the careful player does.** `ignore_threat` fails `member_in_danger` 574 times in 60 runs: about 10 times per campaign the announced threat is what keeps a member out. The reference also sees the yearly warning reminder about 0.6 times per campaign, in years when no settlement can be reached. Each unprotected region is unsafe in 12 % (`southern_hills`, the near tar) to 33 % (`eastern_plain`) of seasons.
- **Failure avoidable?** Yes, every time. The reference, which reads the threats, has 0 `member_in_danger` in 60 runs.

## 7. Other things a player would feel

1. **No skill focus means no progress, silently.** The household can work for 100 years and build nothing (`no_skill_focus` reaches the turn limit with 59–60 % of members idle). This is not a failure by the rules. The interface should make an empty focus obvious, or the game could carry the focus over from the season before. That is for the lead and the interface.
2. **The design check costs nothing lasting.** `careless_design` fails 4 times per run and finishes in 40.8 years against 40.5. When the section is corrected, the built material is kept and the amount rises. There is nothing to exploit (no gain), and the lesson costs one restarted season.
3. **The prepare topic.** "Prepared" lasts 4 seasons, so a household on the four-format cycle is always prepared for one topic. Which topic is a guess the game does not explain. The view hides how long the household stays prepared (section 21), so a player cannot tell which topic still holds.
4. **Talking is essential under P1.** It costs 20 % for four members for one season, and an open disagreement (−2 a season) cancels all of worship's gain. A player who ignores the disagreement panel will slide. That fits the concept, and the panel must be impossible to miss.
5. **Comfort was a net loss at current values.** It cost 2 × 10 % and gave nothing measurable, because unity was pinned. Under P1 it pays for itself (5 % cost, the dip shortens from about 10 seasons to 2).

## Proposals

Measured as one set (P1) on a throwaway copy. The numbers in "Effect" are from that set, 60 seeds per strategy. ★ marks the three to apply first. Groups A and B only work together; tested alone, they leave holes:

- Without the steeper levels (B), skipping one rest in three still pays (V14: 39.5 against 40.4).
- Without the lower gains (A), nothing changes at all.

| # | Value, file | Now | Proposed | Effect expected (measured) | Sure? | Confirming run after applying |
| --- | --- | --- | --- | --- | --- | --- |
| ★A1 | `WORSHIP_GAIN`, `unity.ts` | 3 | 1 | A worship evening restores less, so events stay visible for 1–3 seasons | measured | `npm run campaign -- --seeds 60` (all strategies). Expect the reference 39–44 with 0 failures, one_format about 1.5 years slower, no_prepare and no_comfort showing "steady" in late bands |
| ★A2 | `WORSHIP_VARIETY_GAIN`, `unity.ts` | 2 | 1 | Varied +2 against repeated +1: one format is 1.6 years slower and slides to "strained"/"tense" late | measured | same |
| ★A3 | `REST_GAIN`, `unity.ts` | 1 | 0 | Rest prevents a loss and does not add a gain. It removes the surplus that made skipping free | measured; see "unsure" 2 | same; no_rest must not complete without correction |
| ★A4 | `REST_NEGLECT`, `unity.ts` | [2, 3, 4] | [4, 5, 6] | Never resting, or resting every second season, slides to failure; skipping one in three is 0.4 years slower than keeping rest | measured | same, plus a probe `rest_2_of_3` if the lead adds it |
| ★B1 | `UNITY_LEVELS`, `unity.ts` | close 80 / 1.00, steady 70 / 1.00, strained 55 / 0.93, tense 40 / 0.85, divided 20 / 0.70 | close 95 / 1.00, steady 80 / 0.96, strained 65 / 0.90, tense 50 / 0.82, divided 25 / 0.70 (breaking unchanged) | The 30-point free cushion goes. Two unprepared events show as "steady" (−4 %); a lapse costs work long before it fails | measured | same |
| ★B2 | `UNITY_START`, `unity.ts` | 75 | 95 | The household starts "close", as the old 75 effectively did (it reached 100 within 5 seasons) | measured | same |
| ★C1 | `LARDER_SPOILAGE`, `food.ts` | 0.15 | 0.10 | A good year's surplus carries over, so a lean plan no longer starves from one season of talking. Measured: fewer_farmers 60 of 60, no short forecast, reference unchanged | measured | `npm run campaign -- --seeds 60 --strategy reference --strategy fewer_farmers --strategy stores_from_start` |
| ★C2 | `START_LARDER`, `food.ts` | 40 | 60 | Year 1 is no longer the thinnest year: the first harvest comes before any practice | measured with C1 | same |
| 4 | `LAMECH_DEATH_LOSS`, `unity.ts` | 10 | 20 | The death is felt: "close" drops to "steady" (it is never halved) | measured | all strategies; check bands 7–8 for no_comfort |
| 5 | `COMFORT_GAIN`, `unity.ts` | 4 | 8 | Two seasons of comfort recover most of the drop | measured | same |
| 6 | `COMFORT_COST`, `work.ts` | 0.10 | 0.05 | Comfort pays for itself instead of costing time | measured | same |
| 7 | `REFERENCE_HARVEST_TARGET`, `strategy.ts` (the reference, not a game value) | 70 | 50, **only after** the planner fixes of H2 and H3 | The reference stops over-farming. Measured: 40.5 → 37.9 alone, 38.1 with P1 | measured; the planner fix is code | reference and fewer_farmers, 60 seeds |
| 8 | stage `amount`, `stages.ts` (frame, compartments) | 600, 360 | 660, 400; **only if** the fixed reference ends below about 39 | Brings the careful script back to about 40 (measured 39.6 with item 7) | low | reference, 60 seeds, after item 7 |

Not proposed, though tested:

- `NAMED_EVENT_LOSS` 5 → 8 and `NEIGHBOUR_UNSAFE_LOSS` 2 → 3 (V8): one repeated format then collapses (9 of 40 finish), and preparing gains no time.
- `FOREST_REGROWTH` 0.015 → 0.008: no measurable effect.

After applying, `docs/tier1-rules.md` sections 4, 9 and 12 need their tables updated. Unit tests that pin the old numbers (for example a "steady" factor of 1.00) will need the lead's attention. The gate's quick check passed in the P1 copy's runs: the reference has no failure, `careless_design` and `ignore_threat` complete, and `no_worship` produces `unity_lost`.

## Needs a rule decision

These cannot be fixed by a number. Each one describes the problem and the options; I do not choose.

1. **A careful household always returns to the maximum.** "Unity has no decline of its own" plus any positive gain means the reference sits at 100 between events (62 % of seasons under P1, 74 % now). Values can only make the dips deeper and longer. If the household should live below the maximum, a rule must change. Options:
   - keep it, and accept "close almost always" as what a careful household earns;
   - make worship and rest restore only towards a level set by recent events;
   - lower the top of the scale.
2. **Does a worship evening after a skipped season count as a different format?** The simulation compares with `none`, so it always does, and alternating gets the variety bonus every time. Options:
   - keep it;
   - compare with the last held format.
3. **Preparation weighs little.** On the four-format cycle `prepare` costs nothing extra, and halving with rounding towards zero saves 1 to 3 points per event. Never preparing costs about 0.2 years even under P1. Making it weigh more by bigger event drops makes a single repeated format collapse (tested). Options:
   - keep it gentle;
   - let preparation cover both topics or last longer;
   - make the reduction larger than half.
4. **The ark stores are the household's best pantry.** Section 9 lets the household eat from them, and they spoil far less than the larder. So they fill as a side effect from year 8, and "filling the ark stores is a late-game effort that spoilage makes worth timing" does not happen. Options:
   - the household may not eat from the ark stores, or only to avoid `food_out`;
   - the stores count towards completion only from the last stage on;
   - keep the rule and drop the expectation.
5. **The food forecast cannot warn early.** It counts only what is in stock. A lean household sees "less than 2 seasons" before every harvest, year after year, and a short harvest cannot be repaired (no farming in `fallow`, one harvest a year). Options:
   - the forecast also counts the expected crop of sown and tended fields;
   - it states "food until the next harvest";
   - allow a small second harvest.
6. **Delay stops costing timber after about year 30,** because the near forest regrows within 17 years. The concept says "every year of delay costs more work, because nearby forest is used up". A slower regrowth value did not change that measurably. If it matters, the rule about regrowth would have to change (for example, felled hexes regrow only partly). Otherwise, delay costs come from violence and spoilage, and the concept's sentence could say so.
7. **The design check has no lasting cost** (built material is kept when the section is corrected). Not exploitable. Marco may still want to know that the check teaches by a restart only.
8. **Warning.** Nothing to change: no counter, no reward, a time cost of about 5 % for a yearly visit. For Marco's awareness: under P1, the ridicule drop (−3, an existing rule) becomes visible in the word for a household that warns every season.

## What I am unsure of

1. **The copy is not the branch.** All P1 numbers come from throwaway copies of `15fccb1` with only the named values changed. I expect the branch to give the same numbers after the lead applies them, but only the confirming runs prove it.
2. **`REST_GAIN` 0** leaves the rule table's row "Rest days kept +1" as "no change". If the lead prefers to keep +1, rest neglect probably has to go to [5, 6, 7] for the same effect. I did not measure that.
3. **"Collapse" is how a non-reacting script behaves.** How a real player responds to "strained" can only be seen in a playtest. The thresholds at 95 / 80 / 65 may make the word change too often for comfort. Under P1 the reference shows "steady" in at most 6 % of seasons, but a real player will lapse more.
4. **Food was tested with a reference that over-farms.** Once H2 and H3 are fixed, the margin should be measured again with a lean plan. My estimate is that the 10 % larder loss leaves 5 to 10 food of slack before each harvest, against 1.4 now.
5. **The length target.** I cannot tell from scripts how far a real player is from the reference. My 42 to 48 for real players is a judgement, not a measurement.
