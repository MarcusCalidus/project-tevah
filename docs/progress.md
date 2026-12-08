# Progress

Newest entry at the top. Each entry: date, step, what changed, test status, open questions.

## Taken unattended, for Marco's review

Marco asked the lead to work through the night of 2026-12-05 without him, to take its best guess where something blocks, and to record it (decisions 84 to 86), and again through the night of 2026-12-07 to 2026-12-08 (decision 184): U34 onward. Every entry here is the lead's own call and stands until Marco has looked at it.

| # | What came up | What the lead did | Where to look |
| --- | --- | --- | --- |
| U1 | Pull request 22 (sound) fails CI. The lead's mistake: in the audio worktree it committed with `git add -A` while Marco's music session was in the middle of an edit, so commit 73a9a86, whose message speaks only of a test, also holds that session's half-done changes to five audio files, and the snapshot has a type error | Not merged. Nothing was rewritten: the branch belongs to the music session's work. Files not yet committed were left alone, as decided. The music session got a note with the review's findings and this point. From here on the lead commits in a worktree it shares only by naming the files | Pull request 22; commit 73a9a86 |
| U2 | The saves' invariant test times out on a machine busy with several agents | Split into 16 chunks of 25 seeds with the totals checked at the end; nothing else changed | `tests/unit/app/saves-invariant.test.ts` |
| U3 | The gate failed three times on the map branch with the family's figures on the same problem: browser tests time out. Two causes: the machine (10 cores) is shared by up to seven agents and its load average is above 50; and on CI one map test needs more than its 30 seconds with software rendering (pull request 18 fails CI on it) | That line of work stopped, as CLAUDE.md asks. The agents were told to run only their own browser tests; the lead runs the full gate once per branch when the machine is quiet. The test set-up is being changed: longer time limits for the map's tests, fewer workers, the map's tests at the three gate sizes. No assertion is removed | `playwright.config.ts`, `tests/e2e/map.spec.ts` on `step/03b-figures-on-map` |
| U4 | Working men of the settlements and the Nephilim wear knee-length tunics, while decision 22 says people wear plain long garments. They were on the page Marco approved with "figures approved with dress and faces", but the question was never put to him | Kept as built: the family wears long garments, working men of the settlements and the Nephilim short ones. Needs Marco's word | `tools/blender/models_figures.py` on `step/03-figures`; the figures page |
| U5 | At the closest zoom a person is about 20 pixels tall, too small for the scene with the family home that Marco asked for | The camera may come about three times closer, so that a person is about 60 to 80 pixels tall on a desktop screen. The concept asks that the closest zoom shows single build steps | `src/render/camera.ts` on `step/03b-figures-on-map` |
| U6 | One Nephilim figure is 2.27 m tall; decision 76 says 2.1 to 2.2 m | Corrected: the three figures are 2.11, 2.14 and 2.18 m | `tools/blender/models_figures.py` |
| U7 | Blocking checkpoint 4, the build-design screen, was due while Marco was away | Passed on the lead's own verdict (decision 84) and built upon. Not approved. Page: https://claude.ai/artifact/QBqqE2senoDNBj8vyKAv7s | `docs/checkpoints/2026-12-05-design/` |
| U8 | Blocking checkpoint 3, the first full interface layout on three sizes, was due while Marco was away | Passed on the lead's own verdict and built upon. Not approved. Page: https://claude.ai/artifact/AcJzCkBdoRkdrA2CZVxso7 | `docs/checkpoints/2026-12-05-play/`, `docs/checkpoints/2026-12-05-screens/` |
| U9 | The ark's footprint is 24 hexes. Should each be a place for orders of its own? | The whole footprint is one place: an order to hew, join or coat goes to the building ground, whichever of its hexes is tapped. `explore` is refused there | `src/sim` (step 2f), `src/ui/play/` |
| U10 | A translator agent left a static server running on port 47311 and asked the lead to stop it, because its own sandbox refused | Not stopped: the lead does not do for an agent what the agent was refused. It is harmless and serves a built copy on this machine only. To stop it: `lsof -ti:47311 \| xargs kill` | none |
| U11 | The lead asked for a parapet round the home's roof; history notes B6 do not support one for this time | The art agent built a low lip of earth instead, and the lead kept it | `tools/blender/` (the dwellings) |
| U12 | A stored game resumed straight into the map on a reload, so a returning player never saw the title screen's notice that this is an unfinished prototype (CONTRIBUTING section 1) | The game always opens on the title screen, with "Continue" first when a readable game is stored | `src/ui/title/`, `src/ui/shell.ts` |
| U13 | The scene with the family home that Marco asked for | Put on a page with the market and the Nephilim scenes, on the lead's verdict. Not approved. Page: https://claude.ai/artifact/JTY7sq4VyAAHSdyAzVTuMv. In it two worn paths cross as an X; that is being corrected (paths join and part as forks) | `docs/checkpoints/2026-12-05-home/` |
| U14 | The review of the interface found that the warning for a threatened region said it "may become unsafe", while rules section 11 says it always does at the season's end | Both lines now say so in both languages, and ending a season asks first when a member's order ends in such a region. No rule changed | `ui.region_state_hint.threatened`, `ui.hex.threatened_note`, `ui.plan.confirm_danger` |
| U15 | The four instruction panels beside the commission (the reason, the household, the animals, the food) were shown nowhere | They follow the commission at the start as text panels, each with its mark, reference and link, and stand in the notes under "The instructions". The panel for Genesis 6:22 stays in the closing only (decision 68) | `src/ui/play/`, `src/ui/notes/` |
| U16 | On the design screen the order of the word options put the commanded one first for three of four parameters | Word options are sorted by their id, numbers ascend. Two tells remain for Marco to judge. By position: the alphabet still puts the commanded option first for compartments and coating, and the commanded window gap is the smallest number on offer (an order drawn from the campaign's seed would remove this). By cost: the hull costs a round 600 beams only for the commanded size, which is a rule value and was not touched | `src/ui/design/`, `src/sim/data/` |
| U17 | A keyboard player could reach only the suggested places | Arrow keys move the selection on the map hex by hex, Enter or Space opens the place, and a live region names it | `src/ui/play/` |
| U18 | For tests and pictures of a failed design check, which takes many seasons to reach by playing | A hook `?fixture=design&failure=design_mismatch` shows that failure screen. It needs `?fixture=`, lives in memory, passes no action on and touches no stored game | `src/app/forced-failure.ts`, `docs/development.md` |
| U19 | The review of the map branch found that the reworked browser tests left the translated-text spec out of four window sizes, where `main` runs it | Restored for every size. One exception, the lead's call: the walk through every fixture does not run on the throttled phone, which has the same viewport as the normal phone, where it runs; which text is shown does not depend on the processor's speed | `playwright.config.ts`, `docs/development.md` |
| U20 | The far view of the ark showed the top deck at the commanded third deck's height and a light gap of one cubit, whatever the player had chosen | Found by the review before any merge; the far view follows the near view's rules | `src/art/ark.ts` |
| U21 | With the sun a touch south of west, the hull's shadow falls across the home's yard | The lead asked the renderer to try the sun in the south-east, so that the shadow falls away from the home; all shadows still fall one way | `src/render/index.ts` |
| U22 | Two things the map draws were not among the game's assumptions: the ark without rudder or sail, and the entrance's wooden panel with its earth ramp (since step 13c a timber frame and a ramp of earth and timber) | Two notes view entries, `needs-check`. The first tells in its own words what *Insight on the Scriptures* says under "Ark"; the maintainer has not decided the rudder and sail question (CONTRIBUTING section 4) | `note.assumption.ark_shape`, `note.assumption.entrance` |
| U23 | The credits page linked the free body the figures are built on, not the free head | Both sources are on record for every figure; the two base mesh files are on record as build inputs; the asset check fails on a missing source. A person should still read the licences on the source pages, which `docs/assets.md` links | `assets/manifest.json`, `docs/assets.md`, `tools/asset-check/` |
| U24 | When the ark was complete, the game showed its two closing panels on a plain background and went back to the title: the finished ark was never seen | The closing lies over the map with the whole ark in view, and after the second panel the player may choose "Look at the ark": the map moves and zooms, nothing can be ordered. No fanfare, no score, no count. Page: https://claude.ai/artifact/6JnVCSmvomMgJc7ToE6LcS | `src/ui/panels/complete.ts`, `src/ui/play/`, `docs/checkpoints/2026-12-06-closing/` |
| U25 | The play screen's tests ran only at the three gate sizes; on an upright tablet and in narrow windows they returned early and counted as passed | A spec of its own for 820 × 1180, 500 × 800 and 320 × 1180 with one full season played at each. The layout held; one bug in the bar's "More" panel was found and fixed | `tests/e2e/play-narrow.spec.ts` |
| U26 | Unexplored land's hills could be made out under the mist | It lies level now. A small leak remains: hill masses and path routes are computed from the whole map, so explored land next to unexplored land can still carry a trace of it | `src/art/ground.ts`, `src/art/placement.ts` |
| U27 | The ark's far stand-in had the commanded one-cubit light gap built into its roof | The far model's roof and gap are separate parts placed by the design; while no gap is set, the far view shows neither | `tools/blender/models_ark_lod.py`, `src/art/ark.ts` |
| U28 | Blocking checkpoint 2, second half: the ark's build stages on the map | Put on a page on the lead's verdict. **Approved by decision 87 for the ark's look**, with one change asked for and decided as decision 91 (the entrance is planned second and built after the frame). The closing on the same page is not approved (U24). Page: https://claude.ai/artifact/6JnVCSmvomMgJc7ToE6LcS | `docs/checkpoints/2026-12-06-ark/` |
| U29 | A modelling agent's report was held back by its own wait loop from hours before, which polled with a command that cannot succeed on macOS and only slept | The lead stopped that one loop (a `sleep` in a shell, nothing else), checked the agent's change itself with the checks and the ark's browser test, and committed it | none |
| U30 | CI cancelled the first run of pull request 24 at its limit of 20 minutes, with 728 of 1,321 browser tests done: with the 3D map the gate takes about half an hour on CI's runner | The job's limit is 90 minutes. It guards against a hung run and is not a check. CI's runners differ in speed by a factor of two from run to run (the gate took 25 minutes in one run and 49 in the next); on the slow run one test of the look state ran into the default limit of 60 seconds, so the specs that open the play screen now set the limit the map specs have. Splitting the browser tests over parallel jobs would shorten the gate; not done | `.github/workflows/ci.yml`, `tests/e2e/closing.spec.ts`, `play.spec.ts`, `play-narrow.spec.ts` |
| U31 | That first CI run showed three failures that no local run can show: the design screen overflowed at the phone size in English. The interface uses the system's font, which is narrow on a Mac and wider on Linux, Android and Windows | The layout is fixed, and every overflow and 44 px check of the screens runs a second time with a wide font forced on the page. A bundled font of the game's own would end the difference for good; that waits for the interface's own look | `src/ui/design/design.css`, `tests/e2e/fixtures.ts` (`withWideFont`) |
| U32 | The balance pass found the most likely first failure of a new player: a new season's plan starts with no worship evening and with rest off, "Same as last season" copies the orders only, and a player who sets only orders fails on lost unity in the eighth season, while the plan says nothing | The plan says in words, first among its forecast notes, when no evening together and no rest days are planned. No number, no count, no rule or default changed. Whether a new plan should start with rest on, or carry worship and rest over, is the maintainer's to decide | `ui.forecast.no_worship`, `ui.forecast.no_rest`, `src/ui/play/` |
| U33 | The bar wrapped to two lines on a desktop screen when the plan was closed | One row at every width. Stock cells are as wide as their label and number need, also with a wider system font; below 1,440 px the bar is compact, with the buttons behind "More". A long stage line is cut with an ellipsis and opens in full on a tap, a click or Enter. Many laptops are narrower than 1,440 px and so get the compact bar: to be looked at again when the interface gets its own font | `src/ui/play/` |
| U34 | The night of 2026-12-07: how far to go | Phase 1 to its end (steps 19 to 22) and, if time is left, step 23 (the camera) and no further; the title picture to a private page, nothing of it in the repository. Told to Marco before he left; he did not answer | decision 184 |
| U35 | Pull requests 72 (the harness seam) and 73 (the engine's foundation) were green while he was away | Merged into `refactor/rtwp` on the green gate and the reviewer's "push" and "merge after CI". Nothing went to `main` | pull requests 72 and 73 |
| U36 | Built as the rules were worded, a hauler set out for the first crumb a feller produced, spoke for it and brought nothing worth the walk: from the middle woods, no logs in two years | On arrival a hauler takes up to one load of what nobody else has spoken for; a hauler sets out only for a full load, or for the last part of a pile nobody is adding to any more | rules section 5; `src/sim/rt/loops.ts` |
| U37 | A felled wood grows back a log or two a season, and a feller told to fell "the nearest standing timber" walked back for them | The feller goes to the nearest piece of the zone where at least a season's work stands (10 logs) and fells it bare; only when no piece holds that much, to the nearest with any | rules section 5; `FELL_MIN_LOGS` in `src/sim/data/rt.ts` |
| U38 | The rules ran each member through deciding, walking and working in turn; but who works with whom (a team) is known only once everybody has moved | Every member decides and walks, then everybody's work is added, both in the household's order. The rules' text says so now | rules section 14; `src/sim/rt/members.ts` |
| U39 | Smaller gaps in the rules of the loops | A hauler's zone reaches 50 m; a point within 50 m of a pit names that pit's group; a zone partly in an unsafe region is worked in its safe part; a member who has nothing to do walks home unless the role's work is at the building ground; a crop load is a plain 30 and carrying it gives no practice; the tools' factor is the tick's, not the season's start; a member still inside a region when it turns unsafe stands still (the failure for that is step 21's) | rules sections 4, 5, 8 and 9 |
| U40 | **A careful new game starved.** Coming home was due every 12 seasons from the start, so every stay fell on a sowing season, and the stay (32 seconds) was longer than a season: nothing was sown in years 1, 4, 7 and so on, and a game with the evening arranged and rest on ran out of food in its fifth season | The first evening, at the start, has no rest stay after it. Every later coming home is due at the start of the fallow season of every third year (years 3, 6, 9 …): still every three years, as decided (decisions 170 and 182). The rest is 17 seconds, so that the stay ends before sowing. A careful new game with three farmers is now fed for twelve years on all eight seeds tried, with nothing held up by the test; the larder's low point is 11 food at the end of year 3 | rules section 7; `tests/unit/sim/rt/routine.test.ts` |
| U41 | A member with no way home (inside a region that had turned unsafe) put the evening off, and the other seven waited at home through a sowing | A coming home that is put off holds nobody: whoever was called goes back to work. When the way is open, the coming home is due at the start of the next fallow season, so that a late evening never takes a sowing or a harvest either | rules section 7 |
| U42 | How the family manages to be home on time | Before a coming home each member begins no walk that could not be back by then; a hauler waits at home when no trip to a pile fits (7 to 10% of a hauler's time). A member called home keeps the load. Talking a disagreement through and comforting one another cut a warning short; an errand still on its way is taken up again afterwards | rules sections 6 and 7 |
| U43 | The family waiting at home for somebody on an errand: when an evening was arranged while a member was out, the other seven stood idle for up to 150 seconds, which could take a sowing. Found by the reviewer's random runs | The family never waits at home for an errand: while an errand is under way nobody is called and everybody works on, and the call comes when that member is home. A coming home that an errand's overrun kept from its date is due at the start of the next fallow, like one that was put off. The errand of a member whom a talk or a comfort calls waits until that is over | rules sections 5 and 7; `tests/unit/sim/rt/guards.test.ts` |
| U44 | The long tests' bounds (beams built, practice reached, the hull's year) no longer held once the routine took its time | Set from what the runs give, with a margin of about a sixth, and said so in the tests: they guard against a collapse and are not balance targets | `tests/unit/sim/rt/tick.test.ts`, `household.test.ts` |
| U45 | How rest days count, in three tries. First by the season of a coming home: turned back on, they went on counting as neglected for up to twelve seasons while the view showed them on. Then by the switch at each season's end: a player could switch rest off just for the stay and on again after it, never rest and lose nothing. Both found by the reviewer | **Rest that is taken counts** (decision 171: "The time away from work is the cost"): kept from a stay that had its whole rest until the next coming home is due; neglected from a stay without it. Turning rest on while it is neglected calls the family home at once for a rest, so there is a remedy, and the view says in words while rest is not being kept | rules section 7 |
| U46 | The family's coming home could still be dodged after U43 and U45: an errand timed to overrun each date (with rest and the rotation switched off for one pause while the order was given) or rest switched off and on while a talk was under way at the date moved the date a year on, while rest and the evening went on counting as kept. Found by the reviewer's third pass on step 20: twenty years without an evening or a rest, nothing lost | **The calendar is fixed.** An errand is refused when it could not be back before the next date, whatever the switches say. An errand, a talk or a comfort still under way at a date does not move it: the family is called and waits for the last member. Only a member with no way home puts a coming home off. Rest switched off after the call counts as not taken; rest counts as kept only when a whole rest has been held. This takes back part of U43: the family does wait at home when an errand overruns a date | rules sections 5 and 7; `tests/unit/sim/rt/calendar.test.ts` |
| U47 | A member whom the player sent into a threatened region with his yes after the alert was not on the alert's list, so the one tap that recalls "everybody the alert concerns" left that member inside | The alert lists exactly who would be in danger if nothing were done, and one list serves the notice, the pause and the recall: a member in the region, one whose stretch or route leads into it, one who would have no way home once it is unsafe, one who holds the player's yes. A member at home whose zone lies there is not listed. A recall by region brings all of them home and ends their yes | rules sections 6 and 11 |
| U48 | **A member could be trapped with no way out.** Three regions together cut land off from home (the three river regions cut off the eastern plain and the far uplands); the map's test covered one or two. A member waiting there in safety was lost when that land came under threat, and the restore point put them back into the trap. Found by the reviewer in play on 3 of 10 seeds | **A recall is the way out:** a recalled member, and nobody else, may walk home through land that is under threat, never through `unsafe` land, and only on a way that brings them out of each such region before its window ends; where no such way leads home they hurry to the nearest `safe` land and wait. And the failure `member_in_danger` offers the start of this year and of the year before, like the other failures | rules sections 11 and 13; `src/sim/rt/escape.ts`; `tests/unit/sim/rt/escape.test.ts`, `fareast-a.test.ts`, `fareast-b.test.ts` |
| U49 | **Closed by decision 194 (2026-12-08), built in step 22b; what is left of it is U61 (e).** As it stood: two cases in which even a careful player loses a member. (1) 135 of 598,870 cases measured on the whole map: a member at the far edge of the eastern plain or the far uplands (15 places) when two of the three river regions are `unsafe` and the third comes under threat at the same season's end as both far regions; the way out takes 71 to 75 seconds, the window is 60. (2) A member who waits cut off in safe land that then comes under threat while every way out is `unsafe`. In eight seeds of 45 years with fellers kept in the far east and every alert answered neither happened | Nothing built: each cure changes a rule that is the maintainer's. The lead's proposal: **a region does not come under threat while it is the only way home for land that is not `unsafe`** (so no land is ever cut off, and the cut-off rule is only needed for unexplored land). The others: a window of three seasons instead of two; a hurrying pace of 2 instead of 1.5. Until then the failure offers the earlier years, and the 135 cases are kept by name in the test so that none is added unseen | rules section 11, "How far the window reaches" |
| U50 | The player's yes to a threatened region, given with an errand, outlived the errand: after the order was taken back or done, the member's ordinary role led them in unasked. Found by the reviewer | A yes belongs to what it was given with and ends with it: an order, a role or a zone. Every yes ends on a recall and when the region stops being threatened | rules section 5 |
| U51 | Places where the rules were silent for step 21, as the builder read them | The alert's list as rules section 11 now says; a recall ends at the season's end once every region the member was recalled from is safe; `member_in_danger` returns to the earliest season start kept after the alert when the alert's own is no longer kept (a campaign carried over keeps one); after `design_mismatch` only the current state gets the player's design; a carried-over campaign starts with the routine of a campaign's start and with suggested roles beside the state; a tick limit of a thousand years on loading | rules sections 6, 11, 13, 18 |
| U52 | **The build does not fit with the turn-based game's numbers.** The careful player finishes no ark within 60 years on any of 60 seeds. Measured causes: walking (at 4 m a second and a season of 30 seconds the far wood lies 66 seconds, 2.2 seasons, from home, and a quarter to a third of the household's time is spent on the way), and that even the best case with these numbers gives 44 to 57 years | **No value was changed in the engine.** The levers that are the lead's (the work by task, the load) do not reach the target alone at the pace and the year Marco chose: at best 42 of 60 seeds, and only together with felling round about, which is a question of its own (question 2 of the page); without it none. With a season of 60 seconds, or with a pace of 10 m a second, all 60 complete, the middle one in year 44. The pace and the year's length are Marco's (issue 37, decision 3; his answer of 7 December, question 1): question 1 of the decision page. Until then the quick checks do not assert completion (U54) | the table in the entry of step 22; `tools/campaign/bench.ts`, `audit.ts`; rules section 19 |
| U53 | The bench showed a farmer who had finished sowing early walking home and missing most of `growing` (a field tended 1.9 of 20), and a crop left bundled when the family was called home being fetched during `sowing`, so that nothing was sown that year | Two rules in the farmer's loop, both a widening of the one that held for `fallow`: **in every season but `harvest` a farmer begins no walk that could not be back at the fields when the next season begins**, and waits at the fields when nothing fits; **outside `harvest` a bundled crop is fetched only when the walk to it, home with it and back to the fields fits into what is left of the season**, and otherwise waits, safe, for the next harvest. A test of seven years holds on every tick that nothing reaped is lost by it. What the loop still loses comes from when the stay at home falls and how long it is, which is Marco's (entry of step 22) | rules sections 5 and 8; `src/sim/rt/loops.ts`; `tests/unit/sim/rt/farming-reach.test.ts` |
| U54 | Readings in the harness, where rules section 19 could not be held yet or the lead's contract was silent | "Each such campaign can still be completed after it" cannot be asserted while nothing completes: the quick checks and the tests hold that each careless player reaches its failure and then plays five years on from the restore point without that failure again; completion after a failure and the check of 60 seeds are owed with the values. `ignore_threat` reaches its failure on two of the three quick seeds within 30 years; the check asks for at least one. A failure in a careless run counts as expected when it is the careless player's own, its replay, or falls before the end of the year of its own failure. Against the lead's contract, and kept: the careful player gives a recalled member their role again as soon as they are home (never with the yes into a region under threat) instead of leaving them without work until the region is safe; a player would do so, and measured on 60 seeds it costs 1.2% of the household's time instead of 3.5% | `tools/campaign/rt-quick.ts`, `rt-policy.ts`, `tick-driver.ts`; `tests/unit/campaign/rt-campaign.test.ts` |
| U55 | The camera turns (decision 162), and looking from eight directions showed what the plan expected for step 26: drawings made for a camera that only ever looked north. Fences are drawn only where they run east to west, because a wattle fence seen along its length reads as a row of small crosses; the check for round things behind heads is made for a camera that looks north; from behind, the dividing walls of the ark's compartments pass through their low rails as plus shapes, the grass near the camera turns black, and the planning view's marks for hills point sideways | **The view turns only where the page is opened with `?turn=1`, until step 26 has made every model right from every side.** CONTRIBUTING section 4 says that the rules of section 3 hold from every angle the camera can reach, so in a build that could be played the camera does not reach those angles yet. With the hook off the camera gives the numbers of the code before the step (a test replays them) and the page has no compass. Not taken: hiding the fences while the view is turned | CONTRIBUTING section 4; `src/app/map-page.ts`; `tests/unit/render/camera-off.test.ts` |
| U56 | Readings in the controller of the game in real time (step 28), where the rules or the lead's contract were silent | **Under `?rt=1`, until step 32, the game keeps its campaign in a record of its own and never reads or writes the turn-based game's save.** The review found that the hook would otherwise have carried the browser's turn-based game over and written the new format into the slot, after which the game without the hook could not load it; a test hook never costs a player a save. The carry-over of decision 175 is built and tested on the controller and is switched on with step 32. Further: events that rules section 15 does not name are notices (a stage finished whose design section is not checked by it, a disagreement resolved, a region becoming unsafe, tools repaired, tools unpaid, land explored, unity's word changed). One frame runs at most eight ticks: below five frames a second time runs slower, and nothing is skipped or caught up. After a return to a restore point the list of what paused the game is exactly `player`; a return clears a held failure as `resume` does; the simulation's actions are allowed while a failure is held, so that a design can be corrected. A failure is not saved, but the next save moment writes the state the game returned to, so after a reload no failure panel shows. The speed is not stored: a loaded game stands paused at 1×. A game of the turn-based version is copied before a new game replaces it with the player's token, and not before the player's own delete with its token; a text that cannot be read is copied too. There are four records for kept games; when all are taken nothing is written over a further old game until the player deletes a kept one. On the tick that completes the ark there is no pause for the season's end. `set_speed` does not start time. A fixture opened with `?rt=1` opens as a carried-over game | `src/app/rt/`; `docs/development.md`, "The controller in real time"; `tests/unit/app/rt/` |
| U57 | The values of the balance, and readings where decisions 192 to 194 or the lead's contracts were silent (step 22b) | **The values are the lead's, inside decision 192:** farming at tier 1's rate and every other task at 1.5 times it, a hauler's load of 45, a load of the crop of 30. A heavier set was measured first and dropped (1.5 for farming too, and 3 for the tar's tasks and storing: the middle campaign in year 38, a farmer bringing half again tier 1's crop). The feller's threshold stays a season's work: measured at 30 and 45 logs, the larger one made loads smaller and the build two years slower. **The middle of 60 campaigns completes in year 40 (37 to 43), at the lower edge of the target of 40 to 45, and stays there:** with the same values the stand-in careful player finished in year 42 before its own faults were cured; it now makes none of a person's mistakes, and a person will be slower. The pace is to be judged in the playtest; the lever is the one factor. **Decision 203 (2026-12-08) will move it:** the storekeeper's walks to the ark make the end of a campaign longer, and the sixty campaigns are measured again when that is built. Further readings: a saved game in which a member carries a load on a straight line is refused (no published version could have written one); the careless player `ignore_threat` leaves the members an alert lists as they are, which is what ignoring means; the gate's quick command and the long plays get a longer time limit, since a season of 600 ticks doubles their run; whole campaigns are measured outside the gate | `src/sim/data/rt.ts`; `docs/rtwp-rules.md` sections 9 and 19; `docs/balance/` |
| U58 | Open rule questions the balance brought up (step 22b) | **(1) The alert target's wording. Decided on 2026-12-08 (decision 207): the target is reworded as proposed here, the rate stays.** Rules section 19 asks for "an alert that concerns the family every few minutes at 1×". Measured: a region comes under threat every two to four minutes, but an alert that lists a member comes once in 11 to 18 minutes, because a careful household is seldom where the violence spreads. Doubling the rate brought that to 7 to 11 minutes and cost the middle campaign 1.2 years and the slowest 4.7. The lead proposes to reword the target and leave the rate: "A region comes under threat every few minutes at 1×; a household that works or runs errands outside the two protected regions meets an alert that concerns it about every ten to twenty minutes." **(2) The skill `hull_coating` is learned only by work that can run out** (coating, and the tar's line while there is tar to move); with these values no campaign waits for it, and the interface could say so in a notice. **(3) and (4) are decided on 2026-12-08 (decision 204): the game says in one plain line, before the choice, what the stay will cost; no rule changes.** **(3) The two seasons at home for comfort can swallow a sowing**, and the failure by food then comes a year later, beyond the restore points the panel offers; the player can still go back through the earlier years. The stand-in now counts the stay before it takes comfort; a person is not told. **(4) Arranging the worship evening late can cost a harvest, and nothing says so.** Rules section 7 calls the family home at once when an evening is arranged after a coming home was due. Seed 5 with the policy `no_worship` shows what follows: unity is lost at tick 8,999 and the game returns to the start of `harvest` in year 4; the player arranges the evening there, as the notice advises; everybody is home at tick 8,750 and the evening with its rest lasts until 9,040, so the two sown fields are never reaped and the food runs out at tick 10,799. Not arranging it loses unity again, so from that restore point both ways fail and only the start of year 4 helps. Seeds 1 and 8 show the same less plainly. A person who follows the game's advice walks into this. The lead saw three ways and had built none: the call waits for the end of a `harvest` season under way; or the notice says in words what the call costs in that season; or the rule stays and the failure panel's offers reach further back. He chose the second | `docs/balance/2026-12-08-fourth-pass-proposals.md`, section 6; `docs/balance/2026-12-08-fifth-pass.md` |
| U60 | Readings in the play screen of the game in real time (step 29a), where the plan or the lead's contract was silent | **What a list of places offers** (no rule rests on it): the explored land of the kind a role works, the unexplored land next to explored land for exploring, the explored settlements for a warning and those with a smith for a visit; land of one kind in one region is one place where its pieces lie close together, and each is named with its direction from home. **Escape closes a member's panel, the drawer and a notice's text, but not the commission and not a failure:** those are read and answered. **The season in a few lines lists each kind of event once and counts nothing** (CONTRIBUTING section 2), in the order the plan's notices have; several responses to a warning in one season are one line. **The notice about worn tools opens the smith's list of the member whose panel was open last**, or Noah's. **That several members warn in one season while the family is not prepared** is asked before the order is taken, as a question with Yes and No as equals, never as a refusal (decision 64; the first build said it after the order, the review found that). **After a failure the first way on is "Go on from here"**: it stays at the point the game went back to and leaves the game paused; the earlier years stand below it as equals. **An alert's notice says when its region turns unsafe** in the calendar's words, the season by name and the year, and nothing counts down. **Unexplored land is offered by its direction from home**, in eight directions, and never by what lies in it. **No more than eight plain notices stand at once**: beyond that the oldest gives way, never an alert, worn tools or the one with the focus. **A storekeeper "works at home"**, as the engine has it (U62 asks whether the engine should follow the rules there; the line follows the simulation's answer either way). **The speeds are a group apart from the pause**, so that nothing suggests that choosing a speed starts time. **German words fixed for the new screen** (the translator's, in `docs/glossary.md` as working): „Arbeit“ for a role, with the roles as activities so that they read the same for a man and a wife; „Arbeitsort“ for a work zone; „Auftrag“ for a direct order; „Gefahrenmeldung“ for an alert, never „Warnung“, which is the family's warning to the people; „nach Hause rufen“ for a recall; „fester Ablauf“ for the standing routine; „Einheit der Familie“ for unity **After the second review:** a notice that carries a text the player has not opened (the smith's offer, a response to a warning, an event's text) is not pushed out by plain notices; **after the third review:** of each kind of text only the newest unopened notice stands, an older one of the same kind gives way to it, so that forty yearly reminders do not stand as forty. **Under a question or a notice's text** Space always pauses or resumes, also with the focus on a button (Enter presses the button), and the panel has a pause button of its own, because the time bar lies under the layer that is closed off. **A pause that has a panel of its own** (a failure, the commission, an event that always pauses, the season in a few lines) is shown over a question or a text at once, and under it no key starts time; the question or text stands again afterwards (the third review found that without this, time could be started past such a pause unseen). **When Yes is pressed and nothing is left to ask** (the land has become unsafe or safe meanwhile), the order goes without the yes, and the simulation takes it or refuses it in its own words. **„Auftrag“ stands for two things in German,** the commission and a member's direct order, as the published game has it; left so, and named here for the maintainer's eye | `src/ui/rt/`; `docs/development.md`, "The interface"; `docs/glossary.md` |
| U61 | Readings of decisions 193 and 194 as step 22b built them. The rules name them "not decided"; the review of step 22b found that no row put them to the maintainer | **Decision 193, straight across inside the zone.** (a) A line is walked only where every piece of land it touches is explored, can be walked, is not `unsafe` and is not `threatened` (unless the member holds a yes for that region or stands in it: a member's own region is open to them while it is under threat, so that they can come out, and so whoever stays in a zone under threat goes on walking its lines), and only where a way between the two places exists too and the line is the quicker one. (b) A line crosses the river at a ford and nowhere else. (c) A hauler's trips, the walk between home or the ark and the zone, and every errand keep to the ways, and so does a recalled member except for the way off a line they were on, so nobody carries a load on a line. (d) On a line a member's land is the land under their point. **Decision 194, no land is ever cut off.** (e) **Decided on 2026-12-08 (decision 206): a recalled member may walk home over unexplored land where no explored way leads home; built in step 22e.** The lead's readings of it, not decided: an explored way that cannot bring the member out in time counts as no way home; an explored way in time is taken also where an unexplored one is shorter; where no way leads home at all, `safe` land is sought over explored land first and then over unexplored land too, which goes beyond his words (they speak of the way home); and only the player's recall counts, never a coming home of the routine. As it stood: a way home is counted over all the map's land, explored or not, so that the regions' course tells nothing of land nobody has explored. What follows from it: a member whose only explored way home closes while the map has another through unexplored land can still be cut off. The alert that closes the way lists them and a recall in its tick brings them home; left unanswered they can be lost later (a test holds the smallest case). His words were "Nobody is ever sealed in, and a recall always leads home": as built that holds for whoever answers the alert. (f) Regions that would come under threat at one season's end are judged one after another, a named event's region first, then in the regions' fixed order. (g) A region that is held back stays `safe` and draws again at the next season's end. (h) **A member recalled on a line with no way home in time waits**: in `safe` land where they stand, from land under threat at the nearest `safe` point of the line they reach in time; a member on a stretch of a way turns towards the safer end instead, as the rules have it. Built after the review, which found that a late recall walked such a member from `safe` land into the threat. (i) **Decided on 2026-12-08 (decision 205): as built.** **A named event whose region is held back is told later**, whole, with its text and its loss of unity, at the first season's end at which its region may come under threat: this moves when a loss of unity lands. Kept as built. (j) **After the second review, built in step 22e:** a member left a line only at its ends, and so a recalled member could be shut in on a line between two regions whose windows end a season apart, or be held on `safe` land on a line for seasons while the land ahead was `unsafe`. The lead reads his words ("a recall always leads home", "nobody is ever sealed in") and rules section 3 (a recalled member keeps to the ways) as asking that a recalled member may leave a line where they stand, over the land under them. As built, and the lead's readings: they may leave it also at the first point of any land the line enters further along, in either direction (without it the mirrored cases stay lost with land two ticks away); the walk off a line always goes on to the middle of that land, where they decide anew; on equal times: where they stand, then on along the line, then back. He has given his word on (i) and (e); (a) to (d), (f), (g), (h) and (j) are still the lead's readings | `docs/rtwp-rules.md` sections 3 and 11; `src/sim/rt/course.ts`, `line.ts`, `clock.ts`, `escape.ts`; `tests/unit/sim/rt/unexplored-way.test.ts`, `two-windows.test.ts`, `escape-unexplored.test.ts`, `exact-clock.test.ts` |
| U62 | Readings in step 22c, where the rules were silent or the engine and the rules disagreed | **(1) The engine does not build the storekeeper as the rules say.** The rules of real time have the storekeeper work at "home and the ark" and "carry food from the larder into the ark's stores": so already in the draft of phase 0 (commit 6a11878), and in the definition that his answers made final (commit 67bbb4d, step 17, decisions 167 to 181), which gave the row its present wording. The engine, since step 19 (commit 62cf097), has the storing done at home, as tier 1 section 3 has it, with no walk to the ark; neither the review of step 19 nor the lead caught it then, and the lead found it in step 22c when the play screen asked where a storekeeper works. The rules stay as approved and say that this is not built yet; the interface says "at home", which is where the member stands. The lead proposed to build it as the rules say (a load of food made at home, carried to the ark and laid into the stores, like a hauler's load) and named the other way, changing the rules to what is built. **Decided on 2026-12-08 (decision 203): built as the rules say**, in a step of its own (22g), with the sixty campaigns measured again after it: the stores hold 240, a load of the crop is 30, and the walk between home and the ark is then part of every load, so the end of a campaign gets longer (U57). **(2) Exploring never tells what unexplored land is.** An order to explore a point on land nobody has seen was refused as "water" when that land was water, which told the player what lies there. Now only water the player sees is refused; for land that is not explored only the region's state and the way decide, the member walks to the explored land nearest the point, and everything within reach of the point is explored on arrival, water too. A saved game may therefore hold an explore order whose point is water, and the check on loading follows (the point is any hex of the map; the place walked to must still be land): the one expectation of `saves.test.ts` that said otherwise was changed with the rule. Careful campaigns on seeds 1 to 10 finish in the same years before and after. **(3) The food forecast:** food counts only once it is at home; the crop on the fields, bundled or carried is named as expected and never makes the forecast say "it lasts"; from a harvest's start the count is four season ends; a smith's price under way is counted at the worst moment, and **since the review** also where only food that comes home before the member arrives could make it payable (then everything the larder holds beyond the meal is counted as gone); two visits are each counted by themselves. **(4) What a role brings:** a season is 600 ticks of the role's own loop with its walks and without waiting for others or the walk out; hidden values enter only as their word; amounts are capped by what is left to do; the interface says "about". **Since the review** the whole household is worked out together: where several draw on one thing each is told a share in proportion to their pace (not an equal share, as first built), a pile counts what others add to it only in whole loads that can still be fetched in the season, and a farmer who hews or stores is counted in the team the tick sees. Known and left: tools that wear across a word's edge within the season leave about 6 per cent less than told in the one case measured (wear within a season is not counted); a hewer's own line says 5 to 13 per cent too little when farmers join for part of the season; hauling after a wood is felled bare within the season is not counted; the walk out to the zone is not counted for a member who starts the season away from it, which over-promises where little is left (the second look: three fellers told 3.2 logs, felled 1.6). **(5) A zone is judged by explored land only** (the review's finding: a role's answer told what lies under the mist): its wood, pits and fields are those on explored land; the refusal is "unexplored" while any land in reach is unexplored and "nothing of that kind here" only when all of it is explored; tar pits join into one place only through explored pits, so a tar zone joined only through hidden pits is refused as unexplored (it never occurred in the campaigns, and no answer that was a yes on the harness's campaigns became a no). **(6) An order to explore a point on unexplored land still says which region the point lies in** when that region is unsafe or under threat (the refusal, and the question before a yes): the lead leaves it, since the family's safety comes before hiding a region's edge, and the regions are named to the player by every alert. (1) is decided. (2) to (6) are the lead's and kept as built, for the maintainer to confirm or change | `docs/rtwp-rules.md` sections 5, 6, 8 and 17; `src/sim/rt/food.ts`, `outlook.ts`, `seen.ts`, `errands.ts`; `tests/unit/sim/rt/explore-unseen.test.ts`, `tests/unit/campaign/rt-outlook.test.ts`, `rt-food.test.ts` |
| U64 | Readings in the other screens of the game in real time (step 29c), where the plan or the lead's contract was silent | **Where the page opens under the hook:** on the title only for a game that was loaded from the record; a new game opens on the play screen, because the hook's browser specs expect the play screen right after `/?rt=1`. When the game in real time becomes the game (step 32) the title comes first for everybody, and the specs are rewritten for it. **The options are a screen of their own,** reached from the menu and not from the strip. **Deleting the saved game** is offered in the menu behind a question that says that the game being played ends with it and that it cannot be brought back; the turn-based title has no such button, and the lead's contract asked for it because the controller offers it by token. **Games kept from the turn-based version** (decision 175: the old save is kept beside the new one, untouched) are listed in the menu with the one thing the controller lets a player do with them, deleting one behind its own question. They cannot be played or handed out as a file: **what a player should be able to do with a kept game is a question for the maintainer.** Under the hook the list never shows, since the hook's kept store is empty; unit tests hold it. **After a failure** the design stays open for changes (rules section 13) and the skills leave the strip. **When the ark is complete** the closing shows until "Look at the ark"; after that the strip has only the way back to the closing, the notes and the menu. **The earlier years** offer the start of this season first and then the starts of years (rules section 13; the first version offered years only, and the review corrected that reading). The screen's heading and the strip's button still say "earlier year", the turn-based game's lines; a line of its own for the game in real time is owed. On the phone they are reached through the menu. **Deleting the saved game removes every restore point of that game at the player's word,** while CONTRIBUTING section 5 says that the game deletes a restore point only when the player returns to an earlier year: the lead reads that sentence as about what the game does by itself, not about what a player may ask for, and puts it to the maintainer with the kept games' question; if the button stays, CONTRIBUTING gets a sentence. **After a failure no button is offered for a screen the status refuses.** **The season's playback** of the turn-based options has no counterpart. **The line under the switch for the pause at an alert** names somebody in the region or on the way into it; the builder's line also named somebody who would be cut off beyond it, which since decision 194 a player does not meet (the lead shortened it; the wording of whom an alert concerns is U58). The line says less than rules section 11, which lists two more cases (a member who holds the player's yes; one who would be cut off). **All kept as built** (and, on the maintainer's word of 2026-12-08 to go with the lead's recommendation for now, open to tuning: decision 220, which is not a yes to the delete button's question above); the first, the fourth and the delete button are the ones to look at | `src/ui/rt/shell.ts`, `shell-logic.ts`, `menu.ts`, `options.ts`; `tests/e2e/rt-screens.spec.ts` |

## 2026-12-08 · Step 22e: a recalled member leaves a line, the exact planner, and the way home over unexplored land (decision 206)

**What it is.** The four findings the second review of step 22b had left (`docs/rtwp-rules.md` section 11 named three of them "known and not yet cured"), and decision 206. Built by the `sim-core` agent in `src/sim/rt` and its tests; the rules' sections 2, 3 and 11 and the row U61 are the lead's.

**The planner counts a walk exactly as the ticks walk it** (`src/sim/rt/clock.ts`: a moment is a whole number of units, and a tick is the least common multiple of all hurrying paces). Before, it rounded every stretch up and added a millimetre's time, and so gave up a member whom the safety check would have counted out in the window's last tick. Its margin is gone, and the sweeps now hold both directions: the planner has a plan exactly when the tests' own search finds land outside the threat in time. One case pins it: a member who needs exactly 50 ticks is home with 50 left and lost with 49.

**A recalled member may leave a line** where it leads home in time through neither end: where they stand, or at the first point of any land the line enters further along; then straight to the middle of that land, counted in that land, and on by the ways. This cures the member shut in between two windows a season apart (the reviewer's case is home now; before, he was lost) and the member held on `safe` land for three seasons while the land ahead was `unsafe` (home 406 ticks after the recall). A member who is not recalled waits as before. The state has a new kind of place for the walk off a line; saved games load as before (a kind was added, and no game in real time has been published), and a malformed one is refused.

**Decision 206.** Where no way over explored land leads home in time, a recalled member takes the quickest way home over all the map's land, never over `unsafe` land. The whole check of the window was run again with land explored only round home and round the member's place: all 385,066 cases are planned home in time, 279,060 of them over unexplored land. Those two numbers come from the builder's script, which plans every case and plays none, and stand in its logs only; the committed test pins 2,857 of 3,970 sampled cases (every 97th) and plays 79 of them through the engine.

**Smaller things.** A member whose recall has ended while they still hurry home decides anew at the next tick. Two direct tests the review had asked for: while a member is cut off on a line a talk is put off (the coming home goes through the same check, `someoneCutOff`), and a line's end is reached within its tick.

**The sweeps' counts** (pinned again; no campaign fingerprint and no value of the harness moved): on lines 2,222 of 16,780 cases lost (2,247 before), at places and on ways 7,116 of 15,590 (7,213), each with no land outside the threat within reach; two windows, new: 192 of 854 (a sample: every fourth combination, the rules say which); the exhaustive check with all land explored unchanged, all home.

**Known, left and on record.** That play can lead to the two-window case is argued from the map (a feller held on a line in the upper river when the eastern plain comes under threat, then the upper river a season later) and not shown by one test from end to end. A recalled member who waits costs one more search over all land every tick: the unit run's computing time rose by about 7 %, and the late-recall sweeps take 49 to 77 s a part on a loaded machine, inside their limits. A hand-made save that puts a member on unexplored land would load; play cannot make one.

**Outside the simulation:** one line each in `tools/campaign/rt-bench.ts` and `tests/unit/campaign/rt-campaign.test.ts`, which name the new kind of place.

**The review** (the `reviewer` agent, on a frozen copy of 9744fb2) said ready for the pull request, with no blocker: in its own cases (11,392 plans across borders played tick by tick, 3,150 walks off a line, a role or an order given during such a walk, a season's end during it, saved and loaded in the middle) nobody was lost who should not be, the planner and the ticks never counted a walk differently, every state was valid and nobody stood on unexplored or `unsafe` land; decision 206 is applied to the player's recall only; no pinned campaign value moved and no test was weakened. The worst tick it could build costs 2.1 to 2.3 ms where it cost 1.3 to 1.6, and the quick campaign 4 to 6 % more. **Four things it asked for:** rules section 3 said that a recalled member keeps to the ways, against sections 2 and 11 (corrected); section 11 gave three of the lead's readings inside the sentence credited to decision 206 (marked now, and U61 (e) says plainly that `safe` land may be reached over unexplored land); two of those readings and one boundary of the walk off a line (its rest an exact multiple of the pace) had no test of their own: the builder added the three after the look (commit 7fc4f70; each fails under the review's mutation, and none showed a fault). It also corrected this record in three places, as now written: what the two-window count samples, where the numbers of decision 206's check come from, and which rule the new direct test holds. Left as noted: between ways home of equal time the lower hex decides; "the usual way home first" depends on which way a member on a line faces (as before this step; nobody is lost by it); a save made by hand with a member at a place on unexplored land still loads.

**Test status** (the builder's run on commit 34a1aef): lint and the type check clean; the unit tests of `tests/unit/sim`, `tests/unit/campaign` and `tests/unit/app` (140 files, 1,300 tests); both quick campaigns; the build. The whole gate runs in CI on the pull request.

**Open for the maintainer:** U61 (the readings under (e) and (j)).

## 2026-12-08 · Step 29c, the other screens of the game in real time: title, menu, options, design, skills, notes, earlier years, closing (U64)

**What it is.** Behind `?rt=1` the whole game can now be reached as the turn-based one can, still without the map. A shell (`src/ui/rt/shell.ts`) chooses the screen from the controller's status and the page's address, keeps the play screen alive under the others, and hands each turn-based screen what it needs through an adapter that reads the controller and never the simulation. Built by the `ui-layout` agent on the lead's contract; branch `step/29c-rtwp-screens`, on top of step 29a as it stood before its second cure round (d9e663c): that round is merged in before the pull request.

**What a player meets.** Round buttons in the top strip lead to the design, the skills, the notes, the earlier years and the menu (in the two narrow layouts some of them through a "more" card, one column of rows). A notice that asks for something now has its own button: the design at the part that is needed, the skills when none is in focus, the design after a failure by a design that does not match. Opening a screen over the game pauses it; closing it never resumes, the focus returns to what opened it, and a member's panel that was open is open again. The menu has the options, and deleting the saved game behind a question. **The options** hold the language, the sound's switch, and the two pauses: at an alert that concerns the family (on for a new player, decision 174) and at each season's end (off for a new player, decisions 200 and 201), each with one line that says what it does. With this the pause at a season's end is complete: the controller of step 28 pauses, the play screen of step 29a shows the season in a few lines, and a browser test switches it on here and sees the game stop at the season's end. **The closing** of a complete ark is the turn-based one, with "Look at the ark" and the way back to the title.

**Changed in what was there.** In the play screen of step 29a: `notices.ts` gained the action that opens a screen and three buttons that use it (four lines); `strip.ts` the round buttons; `screen.ts` the hidden state, the complete state and a full redraw on a change of language. In the turn-based screens, two narrowings and no change of behaviour: the design's host asks for five fields of the view instead of the whole view, and the title takes an optional element under its choices (the turn-based shell passes none). 22 new lines under `ui.rt.*` in English and German; none tells what a verse says.

**What the lead saw in the pictures** (`tools/out/step29c/`, 14 screens in six window sizes and both languages; looked at enlarged: the options on the desktop and the phone in German, the menu with the question on the desktop in English and on the phone in German, the play screen on the phone, the "more" card in the narrow window, "Look at the ark" on the tablet): one column of buttons in the menu and in the "more" card, the round buttons in one row, nothing cut and no cross shape. The options stand in the left half of a wide window with the rest empty: plain, and left so. On the phone the second notice at the edge is cut by the time bar; that is the play screen's column of step 29a, whose second cure round makes the column scroll. "Look at the ark" shows an empty field until the map is joined (step 29b). The builder looked at about thirty of the pictures enlarged and not at every one; overflow, clipping and the 44 px of every control are measured by the browser spec in all six projects and both languages.

**The review and the cure round.** The `reviewer` agent, on a frozen copy, said not ready. It found no blocker and no way to lose a game without the question and its token. **Four faults:** a screen that the game's status refused (the skills after a failure) stayed asked for and later opened by itself over a running game; the design took no focus, so Escape did nothing there; the earlier years offered only the starts of years, half of what rules section 13 gives; and two lines about a kept game were untrue (`ui.rt.kept.intro`, `ui.rt.kept.ask_line`). Smaller things, and of its 19 mutations five survived. This entry and the guide had said more than the code did ("opening a screen that covers the game pauses it", "Escape goes back", "the focus returns to what opened a screen"); they are rewritten from the cured code. **Cured** (the `ui-layout` agent, commits f9a79fb to ace1422, after taking in step 29a): a refused request changes nothing (no hash, no word in the live region, nothing kept for later), the screen asked for and the hash are always the screen shown, any covering screen that comes to show pauses a running game, and a button that opens a screen stands only while that screen would show; every covering screen takes the focus when it opens and Escape closes it from wherever the focus is; **the start of this season is the first row of the earlier years,** behind the same question and token as a year (the turn-based panel has no such row and is unchanged); the two lines say what is so, in the lead's English; going back returns to the screen and the control that opened a screen; under the closing the play screen's keys do nothing; the live region says a screen once when it changes; a switch's state word is hidden from a screen reader, which hears it from `aria-checked`; a panel that holds the game closes the strip's cards. A new unit test mounts the shell itself (`tests/unit/ui/rt-shell-mount.test.ts`); the builder's 18 mutations are all caught, four of the reviewer's five survivors among them (the fifth, `busy`, was left as the review allowed). **Step 29a's final head merged in by the lead** (a4aec82): both sides kept; one fit, since 29c builds the strip's box inside `buildParts` and 29a's `fitUnderStrip` reads it: the box is handed out, and after a language change the new box is watched and fitted. 29a's key listener that stops a repeated Enter or Space reaches the whole document while the play screen is mounted, hidden or not: no covering screen relies on a repeated press. **The German** of the four new lines is the builder's, read by the lead; the two corrected lines the lead made from the new English (no translator pass in this round).

**The second look** (a fresh `reviewer` on the cure round and the merge, commit 4560e70) said ready for the pull request, with no blocker and no fault: the four faults are cured and held by tests; no path loses a game, a season or a restore point without its question; the merge kept both sides; no test was weakened (the adapted reload test only adds: hidden under the title, then Continue); four of the first review's five mutations and six of its own are caught. **One thing it asked for, done by the lead:** after a change of language the parts under the strip were fitted only through the size watcher, and no test held it. The play screen now also fits them whenever it shows again (hidden, the strip cannot be measured), and a browser test changes the language in the options and back on the play screen finds nothing cut under the strip, in every window size (12 cases, three runs). **Noted and left:** a resume still waiting in the controller's queue could overtake the pause sent when a covering screen opens (no control does both today; the cure would be to send the pause always); `ui.rt.kept.intro` speaks of a game of the turn-based version, while a kept text that cannot be read at all is not known to be one (the menu marks it as unreadable); on the title of a loaded game a hash typed by hand and then Escape lead to the menu and not back to the title (the game stays paused); U64 cites decision 220, which reaches `refactor/rtwp` with the figures' pull request.

**Test status.** The builder's runs: lint, the type check and the string check clean; `tests/unit/ui`, `tests/unit/app` and the projects' test 33 files, 416 tests; the whole unit suite 225 files, 3,378 tests; both builds (all of these on commit 4eebd02; the commit after it changes one browser test only). In the browser on commit 9ff4420: `rt-screens.spec.ts` 102 passed (17 in each of six projects); `rt-play`, `rt-play-compact`, `rt-controller` and `rt-rotate` 136; the turn-based `title`, `design`, `screens` and `closing` 859. One test of the new spec had failed twice in the narrow layouts, where the first tick's pause for the design came up over the "more" card; the test now steps past that tick first, and then passed 36 times of 36. The whole browser suite was not run here; it runs in CI on the pull request. The lead's run on commit 70847e2, after the translator had read the 22 German lines (seven corrected, among them the one the lead's shortened English line had left stale): lint, the type check, the string check and the content check clean; the unit tests of the interface, the controller, the languages and the browser projects 39 files, 503 tests; the build. **After the cure round and the merge of step 29a's final head** (the lead's run on the merged tree): lint, the type check, the string check and the content check clean; the unit tests of the interface, the controller, the languages and the browser projects 36 files, 553 tests; both builds; `rt-screens`, `rt-play` and `rt-play-compact` on desktop, tablet and the phone 165 passed and 6 failed, all six one test that came with step 29a's last round (a reload at a pause with a panel of its own shows that panel again): under the shell a loaded game opens on the title, so the panel is hidden until Continue. The test now says so (hidden under the title, shown again after Continue) and passes in four window sizes with the other reload test (16 of 16); the rule it holds is unchanged. The builder's runs on its last commit: `rt-screens` 23 and `rt-play` 22 in each of six projects, `rt-play-compact` 12, the turn-based `title` and `screens` 84 on desktop. The builder's one run of the whole browser suite was stopped by its pid after about 300 tests and is no result; the whole suite runs in CI on the pull request.

**Known and left.** A kept game cannot be played (U64). Under the hook a new player never sees the title (U64). "Look at the ark" has no ark yet. The sound is its switch only (step 30). The skills screen breaks one German button's word in a narrow card at 820 px, as the turn-based screen does.

**Open for the maintainer:** U64.

## 2026-12-08 · Step 29a, the play screen of the game in real time, without the map (U60)

**What it is.** The second step of phase 3 (`docs/rtwp-plan.md` section 6, "HUD", "The pause at a season's end", "Keyboard"): the interface of the game in real time on the controller of step 28, in the look of steps 11 to 11d and in all five layouts. It is reached only with `?rt=1`; the turn-based screen is unchanged and is still the game. The map is not joined yet: behind the interface stands an empty stage, and the interface talks to the map through a port that does nothing until step 29b. Built by the `ui-layout` agent on the lead's contract (branch `step/29a-rtwp-hud`), its German read by the `translator` agent. The parts and the seam are written out in `docs/development.md`, "The interface".

**What is on the screen.** The top strip with the six stocks, unity as its word and the saving state in words. The time bar where the button to end the season stood: pause and resume, the speeds, the season's medal with how far the season has run, the year, and while paused the reason in words. The family as eight portrait tiles, each with the role and what the member is doing. A member's panel: every role, with the controller's refusal in words where one cannot be given; the work zone from a list of the places that fit; the three direct orders with the question the rules ask before an order into land under threat; the call home while an alert names the member; talking a disagreement through and comforting one another where the view offers them. A drawer with everybody's work and the standing routine. Notices at the edge, most with something to do (the notice for a design that must be corrected names the part, and gets its way to the design with the shell of step 29c): an alert with the members it names, their call home and, in the calendar's words, when its region turns unsafe; the part of the design that is needed; no skill in focus; the carried-over game, with its switch for the pause at each season's end (decision 200). Panels while the game is paused for them: the commission at the start (the existing texts and instruction panels, plain, with their references), an event that always pauses, with talking it through or comforting one another where the view offers them (decision 173), the season in a few lines (decision 201), and a failure with the fixed message and the ways on.

**What was held.** The screen is built once and changes in place: after 600 ticks the same nodes stand, the focused control still has the focus and a scrolled card is where it was. The interface works out no rule; where the view or the events do not tell something, the screen does not show it (below). Unity is a word; no number stands for it anywhere on the screen. No countdown: an alert's window is told by the calendar. The season's panel counts nothing. No line that tells what a verse or a publication says is new: the commission and the events reuse their keys. 229 new lines under `ui.rt.*`, each in English and German (counted against the refactor branch on commit 4516f6e; the lead first wrote 211, the count of an earlier round).

**Still owed on the screen:** a notice for the food forecast, and what a member's role brings in a season (rules section 17). When the screen was built the view told neither; step 22c has added both to the view (`RtView.food`, a member's `brings`), and the screen does not show them yet: the slot in the member's panel is empty. They are a small step of their own once step 22c is reviewed.

**Not in this step:** the map, the marks and choosing a place on the map (step 29b); the buttons to the design, the skills, the notes, the earlier years and the menu, the options with the switch for the pause at a season's end, and the title (step 29c); sound (step 30).

**The German pass.** The translator read all 211 lines against their English, changed 46 German lines and one English line, and fixed the words the new screen needs (U60). After it the builder took every picture again in all seven windows and both languages and cured what did not fit, by layout and without changing a German line: in the narrow windows a tile is wider, so that „Archenbaustelle“ no longer breaks; in the slide-over window the close button keeps its width; on an upright tablet a long member's panel no longer reaches down over the time bar (found in the pictures; a browser test now holds that every button of the time bar can be reached); and a heading that takes the focus by script no longer shows a control's outline. A browser check of the tight lines runs in every project in both languages; four lines that no seed reaches early (a member cut off, the talk called, no pitch) are written into real tiles by the test while the game is paused and then measured, and the test says so.

**The review** (a fresh `reviewer` on the first build) found one blocker and a list of faults; the builder cured them, each with a test, and tests for the mutations the first tests had missed. **The blocker:** after a failure with no earlier year to offer, the panel could stand without a button. A failure now always leaves a way on: the first button, an equal of the others, stays at the point the game went back to and leaves it paused; for a design that does not match it is worded as the way on to correcting the design, and a notice names the part. On this screen alone that button only closes the panel, and nothing here opens the design: the shell of step 29c adds the way to it (the second review found that this entry had said more than the code did). **The faults:** an event's panel did not offer talking or comforting (decision 173); the question before an order had no heading of its own and did not name each region; that several go to warn while the family is not prepared was said after the order and is now asked before it (decision 64); unexplored land was listed with what lies in it, water too, and is now listed by its direction from home only; a refusal shown in an open list was not asked again when the game changed; the live region missed notices and said nothing when time ran again; notices went away by themselves and now stay until they are dismissed or no longer true.

**With the simulation's additions** (step 22c, merged into this branch by the lead): the question's regions are the ones the simulation's check gives the yes for (`consentFor`), so a wood of a threatened region that reaches into safe land asks nothing; an alert's notice says when its region turns unsafe by the season's name and the year (`unsafeAfter`), with no seconds, no countdown and no bar; which role works in a zone, what land a zone takes in and where a role without one works are asked of the simulation (`rt.zoneRuleOf`, `zoneKindOf`, `workPlaceOf`), the interface's own table of roles is gone, and a test holds that no file of `src/ui/rt` names a role; nothing in the interface reads the land of an unexplored hex. The tests that need an alert were found again for step 22b's values by a survey of seeds 1 to 60 through the controller; they count their steps in seasons and say so when a seed stops bringing its alert.

**The German of the 28 lines added after the first pass** was read by the `translator` agent again: the design notice's heading and line changed (they now say „passt nicht“, as the failure's own text does, where the heading had said that the design is wrong, which was more than the English), the glossary's row for resuming was put right („fortsetzen“, as the time bar has it), and a row fixes „Auftrag“ for the commission.

**What a test must know.** The hook's `step` runs ticks through pauses without resuming, so the pauses of the way there stay in `clock().pausedBy`; in play `resume` clears them. A panel that stands after a failure reached through `step` can therefore be an older pause's. Nothing in play shows it; whether the hook should drop them is a question for the controller's tests, not cured here.

**The second review** (a fresh `reviewer` on the cured build, commit 4516f6e) said not ready. **One blocker, and it was the cure round's own doing:** the browser test of a place that the simulation refuses (marked, its reason in words under it, not to be chosen) had been replaced by a check of the direction labels, so the four lines that mark such a row were held by no test at all. The check is back, in the browser and as a unit test that fails without those lines. **Faults, all cured by the builder, each with a test that fails without the cure:** a list closed by another way than its own button left a picking on the map running (it cannot happen before the map is joined, and would have with step 29b): whatever closes the list now ends the picking, and a late pick gives nothing. The question's way through the lists had no test (the order list, the role list, several going to warn; a plain send never carries the yes). Three texts could drop from the screen unseen (an alert's window line, the notice of a design to correct, and "Running." said on every redraw: the last was right in the code and only lacked its test). Two notices showed their heading twice: the yearly reminder and the smith's offer have a title and a text in the turn-based game and no line of their own, and now show the heading once. A notice with a text could be pushed out unread. The Yes was built when the question opened and sent later, while time may run: now the simulation is asked again when Yes is pressed, and if the regions differ the question stands again and nothing is sent. Nobody could pause under a question or a notice's text: Space pauses and resumes there now, and a pause button stands in the panel. And the question read "Send {member} there anyway?", which leans towards No (CONTRIBUTING section 2: where an option stands never tells which one is wise; the lead reads a question's wording the same way): it reads "Send {member} there?" in both languages. **Found by the builder on the way:** redrawing the notice that stood first in the column broke the column in a real browser; the tests' stand-in for the page did not throw where a browser does, and does now. **Smaller things:** on the phone each short copy of an alert names its region; the focus returns to one opener, not two; the test that no file of the play screen names a role id finds one as a key or an identifier too (its limit: it removes comments in a simple way that a regular expression holding a quote could confuse; no such code stands there today). **A third, short round** added the one test the builder had named as missing: on the screen, a notice with a text keeps its place while unopened and gives way once it was opened through its button and closed. **The translator** corrected five German lines: the question, two lines of the season's report that named the family where the English names nobody, and two that said resume with another word than the button's („fortsetzen“). **In the lead's own record** four statements said more than the code did (the count of new lines, which run stood on which commit, where the button after a design that does not match leads, a gloss in the glossary); they were corrected in commit 3e10b3c.

**The third review** (a fresh `reviewer` on the second review's cures, commit 4831f2c) said not ready, for one thing. **Every fault of the second review is cured and held:** each of the reviewer's own mutations of the cures fails a test (twenty-three of them, the blocker's four among them, one of these in the browser too), and no test was weakened. **The blocker was new, and the cure round had made it:** with a question or a notice's text open, Space or the panel's new pause button could start time again past a pause that always stops the game. The question stayed on top of that pause, the reason stood only on the time bar, which is closed off under a question, and when the question was closed no panel followed. Shown with a season's end (the season in a few lines was never shown); a named event's text, which has no notice, would have been lost to the player. Rules section 15 calls these pauses "always". **Cured in a fourth round:** a pause that has a panel of its own (a failure, the commission, an event that always pauses, the season in a few lines) is shown at once over an open question or text, which is kept and stands again when that panel is closed; the choice goes by what stands paused and never by whether the clock runs. Under such a panel no key starts time, a held key included; the pause button exists only in a question and in a notice's text, and there the note now says why the game stands, in the time bar's words. Tests hold each kind of pause (a season's end, a design section to set, a failure and a text of Lamech's death, the last one constructed, since the seed brings none in a short game). **A reading taken back in part:** "a notice with a text the player has not opened is never pushed out" let them pile up (forty unopened yearly reminders and twelve plain notices stood as 48). Now only the newest unopened notice of each kind of text stands (six kinds are told in a notice), so the column holds at most eight plain notices, six with a text, the worn tools and the one with the focus. **The mutations that had survived** each fail a test now: the question asked a second time, the list that closes after Yes, Space under a notice's text, a pick of land to explore on the map, and a list that changes for the same member during a pick. **Smaller things:** a question that stands again with other lines says so to a screen reader (one new line, "This question has changed."); nothing can come between the check at Yes and the order (the action is applied within the same click, and the frame loop stands still while an action waits; a test holds it); a held Space no longer toggles the pause over and over; what the interface remembers about notices and pauses is dropped when the game goes back or another game is loaded; and in windows between 700 and 1,099 px wide, where the strip of stocks wraps to two rows, the family's heading was cut by it: the screen now measures the strip and starts below it (a browser check at four sizes). After a reload the running season's notices come back unopened; left so. **Two things the builder named and then closed:** the notice of worn tools opened the smith's errand for Noah unless a notice had named somebody (the event names nobody); the screen now remembers whose panel was open last, by whatever way it was opened, and the notice opens the errand for them. And the forgetting on a load had no test: one now loads the game saved at the same tick, so that only the load can make the screen forget, and fails if a dismissed notice, an opened text or a closed pause is kept.

**The fourth review** (a fresh `reviewer` on the fourth round, commit cc3c1d2) said not ready, for one thing older than that round. The third review's blocker was cured and held against every case tried, all seven old survivors and ten of twelve new mutations were caught, and no test was weakened. **The blocker:** a failure that came again at the same tick after "stay here" had the same name as the first, counted as seen, and showed no panel; only the time bar said why the game stood, and Space resumed. **Cured in a fifth round:** a failure counts as seen only while it stands (the record is cleared whenever the controller holds no failure), with the reviewer's case and a design that fails twice as tests. **With it:** a repeated key press of Enter or Space never presses anything on this screen (a held Enter had gone through a pause's panel to the time button); a response to a warning is one kind of text for each settlement, and a peace for each pair of couples, so one no longer pushes out another's (the column holds at most eight plain notices, one unopened text of each kind, up to two notices of worn tools and the one with the focus); another game in the same mounted screen (a new game, or a second load at the same tick) drops all the screen remembers, told apart by the controller's pause objects, which are new for every game and stay the same while they stand (said in the type and held by a test); a return keeps unopened notices told before the point returned to. **In the controller:** a game loaded at a pause that has a panel of its own stands at that pause again beside "loaded" (a design section to set, a stage finished, a season's end with its switch on, a named event, Lamech's death, the start), worked out by the same function that makes the pauses after a tick; a save's shape did not change. **Left, and taken on the maintainer's word of 2026-12-08 to go with the lead's recommendation for now:** a game carried over from the turn-based version and saved before its first tick in this engine stands, after a reload, at the pauses of the old engine's last events (reachable through the hidden page or a change of the design before time first runs; it loses and corrupts nothing, since the pauses are only shown and a resume clears them; cured with the carry-over's own step, since it needs a mark in what is saved); a failure is not saved, so a reload after one loads the last save and the failure comes again with its panel; after a load the pauses follow the switches as they stand now.

**The fifth look** (a fresh `reviewer` on the fifth round and on the merge of `refactor/rtwp`, commit 7d28a3d) said ready for the pull request. The blocker is gone in the fourth review's case and in two of its own (a return to the first year and the same failure again; a failure while a question is open, twice); the controller's change is sound and changes nothing that is saved; the four changed expectations are exact, not weaker; three mutations of its own are caught; the merge lost nothing. **Two notes, left:** the tests' own hook can step ticks while a failure is held, which no player can, and a failure that comes again that way shows no panel; and the listener that stops a held key reaches the whole document while the play screen is mounted, so a menu mounted beside it loses a held Enter or Space too (told to the step of the other screens), and the unit tests' stand-in document would not notice if that listener were ever removed without its capture flag.

**Test status** (the builder's run on commit 1a68b98, before the translator's two German lines and the lead's documents): lint, the type check and the string check clean; the whole unit suite green (239 files, 3,462 tests); a fresh build; and the browser specs of the new screen green in every project they run in, 136 tests (`rt-play`, `rt-play-compact`, `rt-rotate`, `rt-controller`). **After the second review's cures:** the builder's run on commit ada4af3: lint and the type check clean, a fresh build, and `rt-play.spec.ts` green in its six projects (132 tests); on commit 243d170 the unit tests of `tests/unit/ui` (116 in 6 files). The lead's run on 243d170 with these documents: lint, the type check, the string check and the content check clean; the unit tests of the interface, the controller and the languages (37 files, 506 tests); a fresh build. **After the third review's cures:** the builder's run on commit 698b984: lint, the type check and the string check clean; the unit tests of `tests/unit/ui`, `tests/unit/app` and the languages (33 files, 456 tests); a fresh build; `rt-play`, `rt-play-compact` and `rt-rotate` green in every project they run in (166 tests); and on commit 24a2fae the unit tests of `tests/unit/ui` (132 in 6 files) and `rt-play.spec.ts` on the desktop project (26 tests). The lead's run on 24a2fae with these documents: lint, the type check, the string check and the content check clean; the unit tests of `tests/unit/ui`, `tests/unit/app`, the languages and the browser projects' list (34 files, 465 tests); a fresh build. **After the fourth review's cures:** the builder's run on commit f076e51: lint, the type check and the string check clean; the unit tests of `tests/unit/ui`, `tests/unit/app` and the languages (34 files, 477 tests); a fresh build; `rt-play`, `rt-play-compact`, `rt-rotate` and `rt-controller` green in every project they run in (196 tests). The whole gate runs in CI on the pull request.

**Open for the maintainer:** U60.

## 2026-12-08 · Decisions 208 to 212: the maintainer's five answers on the map without hexes

**What it is.** The map without hexes (step 24, not merged yet) changes a look the maintainer had approved (decision 137), so its pictures went to him on a page of their own ("The map without hexes: old, first version, cured"): the old map, the first version and the cured one for each view, what the lead saw and what Gemini's review said beside each (decision 166), and five questions with the lead's suggestion first. He answered all five on 2026-12-08 at about 17:45 CET, each with the first option. `docs/decisions.md` has his words (rows 208 to 212), CONTRIBUTING section 4 has what is a rule of the map's look, and the plan (`docs/rtwp-plan.md`, section 5) says what follows for the steps.

| Decision | His answer | What follows | Where it is built |
| --- | --- | --- | --- |
| 208 | Threatened land is a pale tint with the amber's colour back and a soft pattern; unsafe stays even and dark | Three versions of the threatened wash go to him as pictures, and he chooses | step 24, third round |
| 209 | The fields stay joined plots, with straighter sides and rough, broken berms | Takes the place of the separate patches he approved with decision 137 | step 24, third round |
| 210 | Close up, a selected member's diamond is not drawn through the crowns | Nothing to build: as built on step 24's branch. The lead's suggestion on the page said it is easy to judge again at the playtest; he brings it back there if a member in a wood proves hard to find | nothing |
| 211 | The planning view is freed from the lattice later, in a small step of its own | Step 24 does only what is cheap (the marks moved farther off the lattice) | a step after the map is joined to the play screen, numbered when it is planned |
| 212 | The mist gets texture in the step for land, foliage and light | Nothing changes in step 24; the mist still tells nothing of what lies under it | step 27 |

**Still open with him from that page:** which of the three versions of the threatened wash (decision 208).

**The lead's, not his.** His third answer is about close up. That the diamond shows faintly through what stands in front of it at the middle zoom and farther out is the lead's reading on step 24's branch, beside "What stands in front hides what stands behind" (CONTRIBUTING section 4); the question told him so, and step 24's record names it.

**The review** (one pass by the `reviewer` agent against the page's source and his pasted answers): his words stand exactly in all five rows. Seven of the lead's own sentences said more than he chose or read as his (the mist as either plain or textured, "fairly straight" for his "straighter", every mark for the one diamond he was asked about, the plan's sentence called his, a step number no document has, the playtest remark as part of his answer, a reading cited as a rule); all corrected in the second commit.

**Test status.** Documents only: `npm run content:sync` and `npm run lint` clean on this branch; the whole gate runs in CI on the pull request.

## 2026-12-08 · Decisions 203 to 207: the maintainer's five answers on the game in real time

**What it is.** Five questions that steps 22b, 22c and 29a had left with the lead were put to the maintainer on a page of their own ("Tevah: five decisions on the game in real time"), each with his earlier words beside it and the lead's suggestion first. He answered all five on 2026-12-08 at about 16:30 CET. `docs/decisions.md` has his words (rows 203 to 207), the rules name them in section 23, and CONTRIBUTING section 2 has the one that is a rule of the game as a whole (204).

| Decision | His answer | What follows | Where it is built |
| --- | --- | --- | --- |
| 203 | The storekeeper carries the food to the ark, as the rules say | The engine follows rules section 5: a load of food made up at home, carried to the ark and laid into the stores. The sixty campaigns are measured again afterwards | A step of its own in the simulation, on step 22c; then a balance pass |
| 204 | A stay at home that would cost a harvest or a sowing is said in words, before the choice | No rule changes. The simulation answers what a stay would cost; the panels say it in one plain line | The simulation's part with decision 203's step; the line on the play screen with step 29d |
| 205 | A named event whose region is held back is told later, whole | Nothing to build: it is as step 22b built it | U61 (i), closed |
| 206 | A recalled member may walk home over unexplored land | One exception to "explored land only", for a recall and for nothing else. With decision 194 a recall then leads home from everywhere | Step 22e, which already works on that code |
| 207 | The alert target is reworded, the rate is left | Rules section 19 carries his sentence. The check of the target follows the new wording | With the balance pass after decision 203 |

**Closed by them:** U58 (1), (3) and (4); U61 (e) and (i); and the first question of U62, whose row stands on step 22c's branch and is brought up to date when that step is merged. **Still open:** U57 (the pace, which decision 203 will move and which is measured again), U58 (2) (the skill `hull_coating`), and the other readings of U61.

**Test status:** documents only. The content check and lint are clean; no test or tool quotes a sentence this change rewrote (searched). The gate runs in CI on the pull request.

## 2026-12-08 · Step 22c, what the simulation tells the play screen: the food forecast, what a role brings, the alert's end, the regions a yes is for (U62)

**What it is.** The play screen of step 29a had left places empty for things the rules say the player's view tells and the simulation did not tell yet, and held two tables of its own that belong to the simulation. This step fills them, in `src/sim/rt` and the controller's seam, with no change to the state, to saved games or to any pinned fingerprint.

**What is built.** The food forecast in the view (`RtView.food`: rules section 8). For each member what a season of the role gives and takes at the present pace (`brings`), and the same asked for a role not given yet (`rtEngine.outlook`, handed on by the controller as `outlook(member, role, zone)`). Each alert names the season and year at whose end its region becomes unsafe (`unsafeAfter`), never ticks or seconds. `checkRole` and `checkOrder` name the threatened regions a yes would be for (`consentFor`). The `rt` object answers which roles need a zone, of what kind, and where a role without one works. All of it is worked out from the state as the player sees it (`seen.ts`), so that two states equal in everything the view shows give the same answers: a test holds that for the forecast and for the outlook.

**Two cures on the way.** An order to explore told what unexplored land is (a refusal "water" for land nobody had seen): cured as the lead's reading, U62 (2). An outlook promised more than was left to do (a stage with 3 left, a larder just above its reserve): capped as the tick caps it.

**Held against the engine.** On the harness's bench every role is played undisturbed for whole seasons and compared with what the view said at each season's start: work at one place agrees to rounding, a feller's and a farmer's season within one per cent, a hauler's season lies between the least and the most the view names and its loads over the run come to the season's amount within one load (near and far woods, with and without log sledges, near and far fields). The forecast is held against the season engine's on states both can hold, and over seeded campaigns of the careful player and of `few_farmers` it never says "it lasts" before a `food_out` it covers. A view costs about 0.29 ms where it cost about 0.15 (the builder's measurement); the controller makes one per change of the state.

**The review** (a fresh `reviewer` on the first build) said not ready: one blocker and three faults, all in what the view tells and none in the state. **The blocker:** the forecast could say "it lasts" before the food ran out: a visit to the smith under way was counted only if the larder alone held its price, while in the engine a load of the crop that comes home first can make the price payable (shown on seeds 1 to 5: tools repaired, then `food_out` at tick 3,599). **The faults:** asking about a role told what lies under the mist (zones were worked out from all land); what the members were told added up to more than there was (each was worked out alone); farmers who hew or store while the fields need nothing were counted as working alone. **Cured** by the builder in six commits (ec038e8 to bb34045), each with tests that fail on the old code: the price is counted whenever food coming home could make it payable; a zone is judged by explored land only, with the answers held identical whatever the mist hides (every third hex, four roles, three seeds, three reaches); the household's outlook is worked out together and shares what there is by pace, held against the engine for seven households on three seeds (told is never more than made, beyond one per cent or a tenth); the farmer's second line counts the tick's team. The hauler's choice of pile and the tick's limits on work now come from the loop's own functions, so that the view and the tick cannot drift apart. A saved explore order whose point lies off the map is refused on loading. **No shape the play screen reads changed, the state's shape is unchanged, and no pinned fingerprint moved.** **Known and left** (U62): the over-promise from tools that wear across a word within the season, the hewer's line that says too little beside part-time farmers, hauling after a wood is felled bare, and that an explore order names the region of an unexplored point. Three of the reviewer's mutations in the view's copy of the state (real unity, real tools, unexplored timber) cannot be caught at the view, since nothing the view works out reads them: factors go by their word, and land is read from explored hexes only. **A cost of the cure:** a view costs about 0.69 ms where it cost 0.53, since it now works out the whole household; the harness's bench, which asked for the view twice a tick, ran past its test's limit on the loaded machine. The limit was not raised: the bench now reads the stages' progress from the state, where the view only copies it, and asks the view for the list of stages once for each design (commit 03152a8). Its numbers are the same bit for bit (a hash over four of its cases, before and after), and its slowest test takes about 2 s where it took 47 to 68. One more test sat at the edge of its limit for the same reason (`routine.test.ts`: its course of forty seasons asked for a whole view every tick, 24,000 of them, to read one value that the view only copies from the state). It now reads that value from the state each tick and asks the view at every season's end and at the course's end, where the two must agree; no assertion, limit or count changed, three mutations (two of the rule, one of the view's value) fail it as before, and it takes 4 to 10 s where it took 67 (commit 335932d).

**The second look** (a fresh `reviewer` on the cure round and the merges, commit 15dd62d) said ready for the pull request, with no blocker. The forecast held against its attacks: the first review's case now says that the food does not last, and in 880 cases of its own (up to three visits to the smith under way, every season, larders at each threshold) no `food_out` fell within the season ends the view had promised. No answer about a role, an order or the outlook changed with what unexplored land holds, also with step 22b's explore order merged in beside it. The merges lost nothing, no pinned campaign value moved, the bench measures what it did, and no test was weakened (the cheaper routine test still catches both faults of the view's copy that it tried). **How often the forecast warns in ordinary play:** on six careful campaigns of ten years it said "does not last" at 9 to 13 of 40 season starts while the food never ran out: at nearly every harvest's start (from there the larder and the stores alone must cover four season ends, as rules section 8 says) and at one to three fallows, never at a sowing or a growing; a reading for the maintainer and a question for the interface (U62 (3)). **Asked for:** two tests (a visit to the smith that waits, during a stay at home or with no way open, must count in the forecast as one under way does: without it the first review's blocker could come back unseen; and the exact reach of the "unexplored" refusal: a zone whose only unexplored land lies between half and the whole of its reach must answer "unexplored"), and two corrections to the rules, made: the over-promises named in section 17 are two, not one (the walk out to the zone is not counted for a member who starts the season away from it: three fellers told 3.2 logs, felled 1.6, where little was left), and its sentence on the exceptions is reworded. **Both tests are added** (commit 8647371, in `food.test.ts` and `zones.test.ts`; each fails under the look's mutation, and neither showed a fault): a visit that waits because no way is open is counted, and once the way opens the price is paid and the food runs out, as the forecast had said; a visit that waits through a talk at home is counted too, though there the member reaches the smith after the season's meal and pays nothing, so the food lasts (the forecast cannot know which will come and says the careful thing). Noted: rules section 2 states decision 206's exception, which step 22e builds; the rules speak of two visits to the smith where the code handles any number.

**Readings** are in U62; the rules say them in sections 5, 6, 8 and 17.

**Test status.** The lead's run before the cure round: lint, the type check, the string check and the content check clean; the whole unit suite green (239 files, 3,444 tests); both quick campaigns ok (the game in real time and the turn-based one); the build. After the cure round and the two merges (the builder's runs on a machine under heavy load): lint and the type check clean; the unit tests of `tests/unit/sim`, `tests/unit/campaign` and `tests/unit/app` 148 files, 1,375 tests, all passing but two that ran past their time limits under that load and pass alone (the routine's course, since made cheap as told above; and the harness's report test, which runs both quick campaigns: 188 s against 180, both campaigns green when run by themselves); the bench's ten tests green three times. The browser tests run in CI on the pull request; this step changes nothing a browser test sees except through the play screen's branch.

**Open for the maintainer:** U62, the storekeeper first: there the engine and the approved rules differ.

## 2026-12-08 · Step 31a, the notes of the game in real time and "How to play" (content check: open questions 32 to 38)

**What it is.** The texts of phase 3 that tell a game assumption (`docs/rtwp-plan.md` section 6, "Texts"; `docs/rtwp-rules.md` section 21): the notes view's entries for what the game in real time assumes, the entries and lines that a game in real time no longer makes true, and "How to play" in both languages. Written by the `content` agent on the lead's contract (branch `step/31a-rtwp-notes`). **Reviewed before it was pushed**, twice, by the `reviewer` agent for its shape against CONTRIBUTING section 1, and corrected (CLAUDE.md, "Texts and notes about scripture are reviewed before they are pushed").

**Ten new entries of the notes view**, each a game assumption, in English and German, each `needs-check`: that years pass in minutes (`time_lapse`); standing roles; work zones; walking; errands; the household's standing routine; the alert and the call home; pausing and the speeds; the landscape; and the sheep in the title picture (decision 186). Where an entry names what the account says, it gives the reference and tells nothing the verses do not; where the account is silent, it says so and calls the rule the game's own.

**Changed, and `needs-check` again:** the entries on the seasons, on disagreements, on rest and comfort and on going back (its title is now "Going back"), and two of the disagreement event's three texts, which spoke of "this season" as a plan for one season. Fifteen items are open in `docs/content-check.md` (the ten new entries and these five); while they are, the game marks them "not yet checked" and the title says that the content has not yet been checked (CONTRIBUTING section 1).

**Read and left as cleared.** Every line of the content was read against the rules of the game in real time. Eight entries of the notes view whose rule changed still hold word for word and were not touched; rules section 21 says which entries changed and which were read and left. Two sentences the maintainer had cleared drew a doubt from the reviewer (the seasons "of Noah's time"; quarrels in the household). The lead left both as cleared, because only the maintainer clears or changes a cleared sentence, and listed the doubt as open questions 37 and 38; the verses the reviewer named for its doubt were named from its memory and were not looked up, and the questions say so.

**"How to play"** for the game in real time, in English (`docs/how-to-play.rt.md`) and German (`docs/how-to-play.rt.de.md`). Both carry a comment at the top that they get their last pass when the other screens exist (steps 29b and 29c), and nothing links to them yet: the turn-based game is still the game.

**Not changed in this step, and why.** The four failure texts end with "The season starts again." In real time a failure goes back to a restore point and the panel's own line says where the game now stands, so the sentence is no longer exact for a member in danger. The turn-based game still shows these texts and its tests pin them; the lead's choice is to drop the sentence in the step that removes the turn-based game (step 32), and the proposals are kept in the agent's list for that step.

**Test status** (the lead's run on commit df07cfb): the string check and the content check clean; the unit tests of the texts, the references, the shared wordings and the interface with the notes view green (11 files, 165 tests); a fresh build; the browser tests of the screens, the notes view among them, green on the desktop project (71 tests). The whole gate runs in CI on the pull request.

**Open for the maintainer:** the fifteen items in `docs/content-check.md`, with open questions 32 to 38.

## 2026-12-08 · Step 22b, the balance of the game in real time: decisions 192 to 194 built, the values set, sixty campaigns complete (U57, U58)

**What it is.** The step that makes the build fit. The night's first measurement (the entry of step 22 below, U52) had no campaign completing within 60 years; the maintainer chose a year of four minutes, straight walks inside a zone and that no land is ever cut off (decisions 192 to 194). This step builds the three, sets the values, cures the harness's stand-in player and measures. The simulation by the `sim-core` agent (branch `step/22b-rtwp-balance`), the harness by the `test-harness` agent (`step/22d-rtwp-harness`, which holds both and is the branch of the pull request), the measurements and the proposals by the `balance` agent, which changes no value itself.

**The three decisions as built** (rules sections 1, 3 and 11 say them in full). A season is 600 ticks, 60 seconds at 1×; what the rules give for a season stays the same for a season, what they give in seconds stays in seconds. Inside their own zone a member walks straight from one piece of its land to the next where the line is the quicker way and every piece it touches may be walked (`src/sim/rt/line.ts`); everything else keeps to the ways, and nobody carries a load on a line. A region does not come under threat while it is the only way home for land that is not unsafe (`src/sim/rt/course.ts`): the regions' course still follows from the seed alone, and a named event whose region is held back comes whole at the first season's end at which it may.

**The values** (`src/sim/data/rt.ts`; U57). Farming at tier 1's rate; every other task at 1.5 times it; a hauler's load 45; a load of the crop 30. Found in three passes of sixty seeds each after the decisions (`docs/balance/2026-12-08-third-pass.md`, `-fourth-pass-proposals.md`, `-fifth-pass.md`): the first set (1.5 for farming too, 3 for the tar's tasks and for storing) finished in year 38 with a farmer bringing half again tier 1's crop; the fourth pass proposed today's values; the fifth measured them after the stand-in player's cures.

**Measured with today's values** (fifth pass). Sixty careful campaigns: all complete, none with a failure; the year of completion 37, 38, 40, 41, 43 (least, first quarter, middle, third quarter, most); 36 inside years 40 to 45. The larder never below 4.0 before the stores are filled; unity never worse than "strained". The household's time: 14.8% waiting. One farmer on the nearest field brings 19.8 food a year, as in tier 1. The four careless players on ten seeds each: every failure reached (`ignore_threat` on eight seeds of the ten; on the other two it never comes to its failure), and all 40 campaigns completed, the 38 with a failure after it, in years 38 to 47. A region comes under threat once in 4.0, 2.6 and 2.1 minutes in a campaign's thirds; an alert that lists a member once in 18, 11 and 12 minutes (U58). Decision 194 held regions back in 491 region-seasons over the sixty campaigns of the third pass and sealed nobody in.

**The stand-in careful player was the larger part of the work.** It is a player, not the rules: it sees the player's view and acts through actions (`tools/campaign/rt-policy.ts`). Nine faults of its own were found by reading what its households did with their time, and cured, each with a test that fails without the cure: it took comfort without counting that the two seasons at home start when the last member is in, and lost a sowing (the one campaign of sixty that had failed); it planned the next year in the middle of this one after a return; it filled the ark's stores in one year with all eight on the fields; it counted every line at the bench's best case; it left raw tar lying while the pitch workers waited (25% of their time, now 6%); it worked every wood down to crumbs, so that haulers fetched loads of under 20 logs (61% of loads, now 50%); it counted raw tar as gathered where no way led to it, and ignored tar that recalled haulers had laid down. With the faults cured the same values finish two years sooner (year 42 before, 40 now): U57.

**Not cured.** Three campaigns of the careless player `no_worship` meet a second failure after their return and recover by going back further. Why, and that a person would meet it too, is U58 (4).

**Tests.** The simulation: the pinned fingerprints measured again for each change of values, with old and new value in the commits; the check of a recall in the alert's own tick (385,066 cases: every state of the seven regions that decision 194 lets come about on the fully explored map, with whole windows, and an unloaded member at the centre of every piece of land that had a way home; all home in time, the slowest out of threatened land after 334 ticks of the window's 1,200; it does not enumerate windows partly run, unexplored land, loaded members, members on a stretch or later recalls); a member on a line when the alert comes is out in time (532 ticks at worst as measured, 588 as the bound the test proves, of the window's 1,200); nobody carries on a line; the sealed-in runs of decision 194 (unanswered alerts on ten seeds, reckless play on six) lose somebody in eight and six runs as before, so the rule protects the careful and not the careless. The harness: the stand-in's cures; the bench held to its measured values; the seed-bound tests pinned again after the last value, with the seeds probed named in the commit; what the quick checks hold is in rules section 19.

**The review** (a fresh `reviewer` on the simulation and the harness, on the real engine). **One blocker:** a recall given in the last seconds of a window walked a member who stood on a straight line inside a zone, on `safe` land, on into the land under threat, and the season failed with `member_in_danger` (seed 7, a feller on a line across a region's border, 3 to 60 ticks left). The planner offered a member on a line only the line's two ends and never the land under them. Cured by a second `sim-core` agent: a member recalled on a line is on the land under their point (rules section 11 says what they then do; the reading is U61 (h)). **What the cure's own sweep then found:** the planner asked a member to reach the next piece of land's centre by the window's end, while the safety check counts them out once they are past the middle of the stretch, so members were given up who could still step out in time; and a line's end counted as reached only at the end of its tick. Both follow the safety check now. **Faults:** the alert's list counted the whole of a line, also the land behind the member, and so named members the threat did not concern (now the land under them and ahead, as rules section 3 says); three rules had no test that failed without them (the regions' course not following where members stand; the line's window check; the alert's list on a line): each has one now, and the reviewer's three mutations are caught; a saved line is refused where its ends are not of one zone. **In the lead's documents:** the readings of decisions 193 and 194 were called "not decided" in the rules and put to the maintainer nowhere (now U61); two numbers of the exhaustive check were stale. **Not checkable from a saved state alone, and left:** a line over `unsafe` land (a region can turn while a member is held on a line) and a line whose member has no role with a zone (a new role waits for the line's end).

**The second review** (a fresh `reviewer` on the cures, at commit 3f109b7, on the real engine): **no blocker; ready for its pull request.** The first review's blocker is cured: its cases give no difference any more, and the reviewer's own sweeps (about 235,000 cases: one region under threat with 2 to 150 ticks left, lines inside one region, ways, an `unsafe` region beside the line, a yes given, land partly explored, a recall followed by a new role and a second recall) found nobody lost from `safe` land, nobody stepping from `safe` land into the threat except on a way home that is out in time, and nobody on water, unexplored or `unsafe` land. Only 192 of the lines the engine admits cross a region's border, so the tests' set of border lines is whole. Eight of its nine mutations are caught. **Four things it found are owed and go into a step of their own (22e), since none of them touches a member who is recalled in the tick of the alert:** (1) the planner is a few thousandths of a tick stricter than the safety check, so it gives up a member whom the check would count out in the very tick the window ends (seed 3: with 50 ticks left the member is lost, with 51 they come home; the tests' margin of 0.02 hid it); the other way round is clean, the planner never says "in time" wrongly (14,188 cases played). (2) **A member can be shut in on a line.** With two regions under threat whose windows end a season apart, a member who waits on a line in the later region is lost when the land at both ends of the line turns `unsafe`, because a line is left only at its ends: 109 of 26,582 sampled cases, on three lines, with the recall given 3 to 30 ticks before the earlier window ends. The reviewer placed the member by hand and did not show that play leads there. It is against decision 194's words ("nobody is ever sealed in"), which as built hold for land and not for a point on a line. (3) A recalled member who waits on `safe` land on a line stands there for as long as the land ahead is `unsafe` (three seasons in the reviewer's run), although the land under them has a way home over the ways. (4) One rule has no test on a line: that a coming home is put off while a member is cut off (the mutation that survived). **The lead's reading for step 22e, not decided:** the rules the maintainer approved say that a recalled member keeps to the ways (section 3) and that a recall always leads home (decision 194). So a recalled member should be able to leave a line where they stand, over the land under them, and take the ways; that cures (2) and (3) together. It is listed under U61. **In the lead's documents,** corrected in this commit: the rules said in section 3 that every walk of a recalled member keeps to the ways and in section 11 that a member recalled on a line walks along it; section 11 said "just beyond an end" where the engine takes the nearest `safe` land through either end, and "walk on to the line's end" where a recalled member goes home through either end; "on four seeds, every straight line" where each line is swept on one seed of the four; and U61 left out that a member's own region is open to them while it is under threat, so that whoever stays in a zone under threat goes on walking its lines without a yes. **Smaller things, left for step 22e:** a member's `doing` stays "hurrying home" after a recall ends or an order is given while they are on a line; the alert lists a member held on `safe` land on a line who has land under threat ahead; two comments in `escape.ts` are stale; one test's name was changed in commit b2c5f45 without the message saying so ("turns towards the safer end" became "waits where it stands", which is the cure itself).

**Tests added by the cures.** Sweeps of a recall given later than the alert: 16,780 cases on lines and 15,590 at places and on stretches of ways, with 1 to 1,200 ticks left (rules section 11 says what they hold and how many are lost because no land outside the threat was within reach); the regions' course on four seeds over 200 seasons each for four households that differ in where everybody stands, what is explored and what was ordered, with all eight inside a named event's region in the season it falls; nine cases of the blocker and of what a member who waited on a line does when the threat is over. No pinned fingerprint and no value of the harness moved. The sweeps cost about two and a half minutes of test time on a quiet machine. The cure's commits are not in the order of their sense: the sweeps and one changed test were committed before the engine's cure by mistake and pass only from commit 2c6abec on, which that commit's message says.

**After the merge of `refactor/rtwp`.** Two whole campaigns to the finished ark are now a test of their own (the reference policy on seed 4, year 40, no failure; `few_farmers` on seed 5 through its failure by food; about ten seconds together). One test of the controller (step 28) had a seed whose alert the new values moved out of its twelve seasons: with these values only seven of the seeds 1 to 60 bring that script an alert that concerns its household, and the test now plays seed 15, whose alert falls at the end of the ninth season, and holds that at least two seasons of the recall are played. Nothing else of the controller's tests moved.

**Open for the maintainer:** U57 (the pace at the band's lower edge), U58 (four rule questions, the alert target's wording first; the fourth, that arranging the evening late can cost a harvest, a person would walk into) and U61 (the readings of decisions 193 and 194 as built, a named event told later first).

## 2026-12-08 · Step 25a, the ark grows piece by piece

**What it is.** The first half of step 25 (phase 2, the map): the ark layer no longer builds the ark anew for every view. It was built beside step 24 because it touches other files. Built by the `renderer` agent on the lead's contract; branch `step/25a-rtwp-ark`. The seam is in `docs/development.md`, "The ark grows by its pieces".

**What it does.** The ark is made from the design and the stages' progress alone (`arkInputOf`, from the turn-based view or the view of the engine in ticks), and the layer places or takes away only the pieces that changed (`ArkLayer.grow`). A piece set while the player watches comes up in place over 0.45 s; what it replaces stays until the new one is in, so nothing that is shown ever goes back. After any growth the layer equals a fresh build. `MapView.setArk` feeds the ark alone. The layout of the gear on the building ground, which cost 20 to 48 ms for every view, is found by a key of what it reads and is kept for the last eight keys.

**What the turn-based game sees.** A season that adds eight full-detail pieces or fewer now comes up over 0.45 s instead of standing at once; the end state is the same picture, and a return to an earlier year stands at once. No browser test of the old game was changed.

**Measured.** With the ark fed alone at 40 ticks a second through the whole outer coat, the map holds 60 frames a second in the desktop, tablet and phone windows at the median and at the 95th percentile. The rule that keeps a replaced piece until its successor is in costs draw calls while the coat's front moves (at the peak 86 on desktop and tablet and 46 on the phone's low level, against 54, 56 and 31 without it) and lengthens the worst single frames (117 ms against 83 on desktop, 83 against 67 on the tablet, 50 against 33 on the phone). The phone is a browser window of a phone's size on a laptop, not a phone's graphics chip: to be tried on a real one in the playtest. A whole view costs about 20 ms where nothing the gear reads changed (79 ms before in the layer, 0.16 ms now; what is left is the laying out of the family's figures) and about 60 ms where the gear changes. A whole view on every tick does not yet fit a phone: the figures' layout is keyed with the second half of step 25.

**Review:** the `reviewer` agent on a frozen copy, with 22 mutations. One blocker: while the outer coat is laid in real time its front restarted its fade about three times a second, because a piece that was replaced while still fading was dropped at once; the tests let every fade finish and did not see it. Cured: a replaced piece stays and goes on coming up until its successor is in, and a test now feeds the layer tick by tick at 1×, 2× and 4× through the whole build (in the builder's screen recording 170,869 hull pixels went from tar back to wood in three seconds before, none after). Also cured: a change of plan and the kit's arrival set the ark back to the last view's progress; five mutations that no test noticed (the draw order, the hashed alpha, the coat's fade, two parts of the piece key) now each turn a test red. A second pass confirmed the cures, with every mutation of the first pass now caught, ran the new rule through interrupted sequences (a step back, a design change, still mode, the kit arriving and a disposal in the middle of a fade: each came to rest equal to a fresh build with nothing left over), looked at the recording's frames enlarged (no seam where an old cut meets the new, no line across the planks), and asked for three small things, which are made: the flag that makes the next change stand at once was used up by a view that changed nothing (it now holds until a change is placed, and settles what is still fading); the fade of the coat's shadow had no test (it has one, and a trimmed piece's own shadow material is now disposed as soon as the piece is fully in); and five sentences of the guide. Four mutations of these cures each turn a test red.

**Left for the next steps.** `MapView.arkStandsNext()` must be called before the view of a loaded game, a new campaign or a return (the interface's step). The second half of step 25: people and animals posed from the view in ticks, and the figures' layout keyed.

**Test status:** lint and the type check clean; the unit tests of `tests/unit/render` and `tests/unit/art`; the build; the browser specs `map` and `closing` on desktop and the project `map-heavy`. The whole gate runs in CI on the pull request.

## 2026-12-08 · Step 28, the controller of the game in real time: clock, pauses, saving, behind `?rt=1` (U56)

**What it is.** The first step of phase 3, begun beside phase 2 because it touches other files: the controller that holds a campaign of the engine in ticks, runs its clock, pauses it and saves it (`src/app/rt/`). It stands beside the turn-based controller, which is still the game, and is reached only with the test hook `?rt=1`, on a bare screen without an interface; `src/app/main.ts` branches to it in its first statement, so without the hook nothing runs differently. Built by the `sim-core` agent on the lead's contract; branch `step/28-rtwp-controller`. The seam is written out in `docs/development.md`, "The controller in real time".

**What it does.** Everything it needs is handed in (stores, options, time, frames, the page's visibility, seeds), so it runs in Node and a test drives time by hand. The state changes only by a tick and by an action, through one queue. The clock gives 10, 20 or 40 ticks a real second, counted from the moment it last started, at most eight a frame. A table over every event id of both engines says what pauses the game (rules section 15); the list of what paused it is emptied only by the player's resume. A failure returns the game to its restore point and is held for the interface, not saved. The save moments are a season's start, a pause, a design change and the page being hidden, and the clock never waits for a write.

**Decisions 200 and 201 so far.** The switch for the pause at each season's end is in the controller and in the options, off when unset, and the controller keeps the events of the running season and of the season that just ended for the small panel. The panel itself and the offer in a carried-over game's notice are the interface's, in step 29.

**Games of the turn-based version** (decision 175). The controller carries a stored game of an earlier format over, opens it paused with its notice, and copies the old text byte for byte to a record of its own before the first text of format 6 is written over it; a kept record is never changed, and only the player's own action removes it. All of that is built and tested on stores handed in. **Under the hook it is not switched on** (U56): there the game keeps a record of its own and leaves the turn-based game's save alone.

**Tests.** Unit, in `tests/unit/app/rt/`: the clock and its cap; the pause table against every event id; the pauses in play (always, the alert's switch and `concerns`, the season's end, two causes on one tick, a hidden page); the list of what paused the game after a return, a load and a new campaign; the failure held and not saved; saving at its moments and never during a tick; the kept text compared byte for byte, in memory and through the IndexedDB stand-in; one script of twelve seasons played through the controller and through the engine alone, with the saved texts compared; and a seeded model of two tabs on one store with failing and slow storage (200 seeds of 40 steps), the twin of the turn-based slot's, with the kept records in its invariant. Browser, in the project `desktop`: without `?rt=1` the old title and no hook; with it, ready and paused at tick 0 with no text on screen; `step` moves the tick without waiting for real time; a reload brings the saved game back; a fixture carried over; and a stored turn-based game left byte for byte as it was, loading as before without the hook.

**Review:** the `reviewer` agent on a frozen copy, with twenty mutations of the rules. No blocker. Four findings, cured before the merge: nothing compared the controller with the engine played alone; two of the save slot's consent checks (`keep_this_game`, and a return from a completed campaign) had no test, though the code refused correctly; after a return the list of what paused the game still named the failure or the completed ark that had been left behind; and the hook converted a turn-based save (U56). The model of the saves written for the second finding found a fault of its own: a store of kept games that never answered held up the start for good, and reading and removing kept games now have the slot's time limit. A second pass on the cured branch confirmed all four, with every mutation that had survived the first pass now turning a test red and four new ones caught; it traced every path under the hook and found none that reads or writes the turn-based game's records, and asked for six corrections to the development guide, which are made.

**Known and left.** The main script is about 86 kB larger minified (28 kB compressed) because the hook's page is imported with it; a separate chunk made the two builds differ, which a test forbids, and the old game's code goes in step 32. The options written by the published turn-based game drop the two new switches (they fall back to their defaults); that matters when the new game is published. A save writes the whole campaign on the main thread, about a millisecond on a quiet machine for 45 years, once a season: to be watched on tablets. An instruction panel has no pause cause of its own. The season's list of events is handed out as it is and must never be counted by the interface (CONTRIBUTING section 2). What a member's role brings in a season at the present pace (rules section 17) is not yet in the simulation's view.

**Test status:** lint and the type check clean; the unit tests of `tests/unit/app` 296 in 24 files, and the whole unit run 3,274 in 216 files on the builder's machine; both builds; the browser specs `rt-controller` (6) and `title` on desktop; the string check green. The whole gate runs in CI on the pull request.

**Open for the maintainer:** U56.

## 2026-12-08 · Step 23, the camera turns: built, and behind a hook until the models are right from every side (U55)

**What it is.** The first step of phase 2 (decision 162): the map's view turns all the way round its ground point, with the right mouse button dragged, with `Q` and `E`, and with two fingers twisted; a compass button shows where north is and turns the view back to it, eased the shorter way round. Nothing turns the view by itself (decision 127): a browser test turns it and then pans, zooms, selects, opens panels and ends a season, and the yaw stays exactly where it was. The far planning view turns with the camera. Built by the `renderer` agent (camera and input), the `ui-layout` agent (the compass) and the `test-harness` agent (browser tests, checkpoint) on the lead's contracts; branch `step/23-rtwp-camera`.

**Behind a hook (U55).** The view turns only with `?turn=1`. Without it nothing on screen differs from before the step: the camera's states are held to numbers taken from the code before the step, two fingers pinch and pan with their old thresholds, and the page has no compass.

**The compass** is a soft-cornered tile of 48 by 48 pixels beside the tracker (under it on an upright tablet and in narrow windows), there only when the view may turn. Its needle is one piece, a kite that is long towards north, in the accent colour: a first needle of two halves showed its seam as a stroke across a level shape when the view was turned by a quarter, and was replaced (CONTRIBUTING section 3). At north it looks calmer and a tap does nothing. One new string, `ui.map.turn_north`, in English and German. The pop-up that names a stock lies over it on the wide layout while it is open, as it lies over the tracker.

**What the views from eight directions showed** (pictures in `tools/out/turned/`, not committed), for step 26 and, where hexes are concerned, step 24:

- From behind (180°), the tall dividing walls of the ark's compartments pass through the low rails and make plus shapes; seen along the ark (90°, 270°) the compartments read as two ladders.
- Fences run east to west only, so that they are never seen along their length; turned by a quarter they are.
- The check for a round thing behind a head, the places of figures and stations, the thinning of trees in front of figures and the way herd animals face are all made for a camera that looks north.
- Grass and scrub near the camera are drawn black from 135° to 270°; the ark's north wall and the houses' backs are nearly black, which is right for a sun that stands still but plain to look at.
- On the planning view the marks for hills turn with the map and point sideways or down, and at 90° and 270° wide empty bands stand on either side of the map.
- **Also in the view facing north, so not new with this step:** in the `late` fixture the low rails of the compartments meet the dividing walls at their middles, and upright studs run under the inner wall's top rail (rows of T shapes); on the planning view the hex edges inside the ark's footprint end square on its outline. No halo and no cross was found in the figures, the trees or the houses from any side.

**Tests.** Unit: the camera's place for a spread of yaws, pans and zooms at every yaw with the bounds held, the gesture's dead zones, the eased turn the shorter way and at once under reduced motion, picking there and back, the lift above the land, the camera with turning off against the old numbers; the compass's presence, name in both languages, needle and keys. Browser, at 1440×900, 1180×820 and 844×390: off by default; right-drag and steps; a held key; picking at a quarter and a half turn; the compass in English and German, clear of every panel, by click, Enter and Space; the eased return sampled by a mutation observer, never through the far side; a drag over the compass still pans; nothing turns by itself; on touch screens a twist turns and does not zoom, and a pinch zooms and does not turn. They ran four times over with no failure on a busy machine and add about fifty seconds to a browser job. Checkpoint: `docs/checkpoints/2026-12-08-23/`, the play screen with the compass at north in three sizes and both languages.

**Review:** the `reviewer` agent on a frozen copy, with the old code run beside the new. Held: with the hook off the camera's states are those of the code before the step to the last digit on five window sizes, and where the camera stands is the same in 273,105 compared states; nothing turns the view without the hook, and the compass is then not in the page; no check weakened; nothing moves the view by itself; the needle is clean at every angle; five mutations of the rules each turned a browser test red. No blocker. Cured before the merge on its word: a held `E` or `Q` could go on turning after the key was released while Cmd was down, since the browser sends no key-up then; under reduced motion a held key stepped at the keyboard's repeat rate, far faster than the steady turn, and now steps once a press; the test of the camera with turning off now builds the camera as the game does, with the land under it, and pins where it stands; the browser test of a held key also asks that a frame was drawn between its two readings.

**Known and left.** After a click on the compass the button keeps the focus, and the map's keys do nothing until the map is clicked, as with every focused button (for the interface's step). The checkpoint has no picture of an upright tablet with the compass; the reviewer looked at one and found it clear.

**Test status:** lint and the type check clean; 201 files and 3,184 unit tests pass; the string check green. The whole gate runs in CI on the pull request.

**Open for the maintainer:** U55. A scratch script under `tools/out/` is type-checked by `tsconfig.node.json` though lint leaves that folder out; left as it is.

## 2026-12-08 · Night: step 22, the harness plays the engine in ticks; the balance is measured and waits for a decision (taken unattended: U52 to U54)

**What it is.** The campaign harness plays the engine in ticks beside the season engine, behind the seam of step 18b: a driver that plays a campaign with its restore points and saves it through `rtSaves`, a careful player as the reference policy, four careless players, quick checks inside the gate's own command, a bench and an audit. Two rules of the farmer's loop came out of what the bench showed (U53). No rule value was changed: the balance is measured and laid out for Marco (U52). Built by the `test-harness` agent on the lead's contract, the farmer's rules by the `sim-core` agent; branch `step/22-rtwp-harness` on top of steps 20 and 21. The season engine and its harness output are byte for byte what they were.

**The careful player** sees only what a player sees (the view and the events) and acts only through actions: the design as commanded, the evening arranged and rest on, roles by need, one work zone per field, every alert that lists somebody answered in the same tick with a recall of its region, never the yes into a region under threat. On 60 seeds over 60 years it lost nobody, at today's values and in every row of the table below; neither of the two open cases of U49 came up.

**The careless players** are the careful one with one rule changed, and each reaches its failure and plays on from the restore point: `careless_design` (a hull off the commanded values: `design_mismatch` at the frame's check, then the commanded hull), `ignore_threat` (no alert answered: `member_in_danger`, then back at the alert it recalls), `no_worship` (the evening never arranged: `unity_lost`, then arranged), `few_farmers` (one farmer on one field: `food_out`; the same play fails again at the same tick, so the run goes back to year 1 and plays the full plan).

**The quick checks** run inside `npm run campaign -- --quick`, so the gate and CI run them with no command changed: the same seed twice gives the same saved campaign byte for byte; the careful player plays ten years on seeds 1 to 3 with every action accepted, no failure and no member idle without a reason; each careless player reaches its failure and plays five years on without it again. They add about nine seconds. What they cannot hold yet is in U54.

**Balance: measured, nothing applied (U52).** Sixty seeds, a limit of sixty years, the engine as it now is, every alert answered. The values were patched in copies only.

| Pace, season | Changed with it | Complete of 60 | Middle year (spread) | Out of food | Unity at its worst | An alert that lists somebody, at 1× | Home to the far wood |
| --- | --- | ---: | --- | --- | --- | --- | --- |
| 4 m/s, 30 s (decided) | nothing | 0 | none | 1 seed | not noted | every 4 minutes | 66 s, 2.2 seasons |
| 4 m/s, 30 s (decided) | work ×2, tar and storing ×3, load 45, felling round about | 42 | 47 (37 to 58) | 1 seed, stuck | breaking in 10 seasons | every 5 minutes | 66 s, 2.2 seasons |
| 4 m/s, 60 s | work ×1.5, tar and storing ×3, load 45 | 60 | 44 (40 to 55) | none | strained | every 12 minutes | 66 s, 1.1 seasons |
| 10 m/s, 30 s | work ×1.5 | 60 | 44 (42 to 47) | none | tense; divided in 1 season | every 6 minutes | 26 s, 0.9 seasons |
| 6 m/s, 60 s | work ×1.5 | 60 | 38 (36 to 41) | none | strained | every 14 minutes | 44 s, 0.7 seasons |

An earlier run, before the recall and the farmer's rules were in, also played 6 m/s with a season of 30 seconds (56 of 60, middle year 41 with felling round about; 58 and year 51 without) and 8 m/s (59, year 45, unity breaking in 7 seasons). "Felling round about" is a patch that stands in for a question about the ways: they are one tree from home, so two patches of one wood 20 metres apart can be 26 to 46 seconds apart by way. The lead's proposal, not built, is that a member walks straight from place to place inside their own work zone (question 2 of the page).

**What the bench showed besides.** One member with nothing in the way: a farmer on a near field brings in about what tier 1 gave (18.9 food a farmer-year against 19.8, before the two rules below); fellers 7.3, 7.7 and 5.0 logs a member-season in the near, middle and far wood; workers at the site lose about 12% to the routine. The engine plays about 31,700 ticks a second, so sixty seeds over sixty years take about two minutes.

**The farmer's two rules (U53), measured.** Two farmers on one field: tended 20 of 20 instead of 1.9, and 38.4 food home in a normal year instead of 21.1. In the year after a coming home a lone farmer sows 5.3 instead of nothing and brings home 25.2 instead of 15. The careful new game on seed 1 with three farmers: 19.4 food a farmer-year instead of 17.9.

**What the farmer's loop still loses, not cured.** All of it follows from when the family's stay falls and how long it is, which is the maintainer's: the harvest of a coming-home year is cut short when the family is called before `fallow` begins (8.3 of 38.4 lost for two farmers on one field); the sowing after a stay starts 89 to 139 ticks late; in `harvest` a full load is carried home before reaping goes on, which costs part of the new crop where last year's lies there too; and outside `harvest` there is no smallest crop worth a trip (one farmer walked 282 ticks for 0.1).

**Alerts at today's values.** An alert that lists somebody comes once in about twelve minutes at 1× in years 1 to 5 and once in about three minutes in years 56 to 60; over a whole campaign the recalls take 1.2% of the household's time.

**Corrected from step 21's third review pass** (which found no fault in the code and said merge): two sentences of rules section 11 said more than the code does. A member already cut off by another region is not listed for this one; and a member recalled on a stretch with no way out turns to the safer of its two ends, which between two ends under threat is the one whose window ends later.

**Review:** the `reviewer` agent on a frozen copy, by play as well as by reading. Held: the farmer's two rules against sections 5 and 8, with every tick of six seeds over thirty years checked for crop that is lost (none) and for farmers late for a coming home (none); no check weakened; the careful player reads only the view, the events and the fixed map of explored land, and nothing in the harness ever gives the yes; each quick check goes red when its property is broken; the season engine's output unchanged. No blocker. Corrected on its word before the merge: the sentence of section 11 on who is listed (the lead's own correction of it had been wrong), the fourth balance target named as measured and not asserted, U52's "42 of 60" (it needs felling round about), a comment's numbers, and the careless checks' line in the gate's output, which now also names the failures of other kinds met on the way back.

**Also seen, and left alone.** A recalled member can be late for a coming home: on seed 3 a feller who had been recalled reached home 250 ticks after the date, the family waited as the rules say, and the stay ran into `sowing`. Three unit tests that are not part of this work take close to their time limit when the machine is busy (`art/living.test.ts`, `sim/outlook.test.ts`, `checkpoint.test.ts`). The season engine's `playerView` may list the timber of unexplored forests; the engine in ticks does not (step 21). A campaign carried over from a turn-based save runs out of food within a few seasons in real time until the balance stands; its test fills the larder and says so, and is to be run without that once the values are decided.

**Test status:** lint and the type check clean; 198 files, 3,100 tests in the unit tests; `npm run campaign -- --quick` green for both engines. The whole gate runs in CI on the pull request.

**Open for the maintainer:** U52 (pace against the length of a year), the ways inside a wood, and the readings U53 and U54.

## 2026-12-08 · Night: step 21, the alert, the recall, restore points and saved games (taken unattended: U46 to U51)

**What it is.** The engine in ticks gets what answers danger and what keeps a campaign: the alert when a region comes under threat, with the members it concerns; the player's yes to a role, a zone or an order into such a region; the recall; the safety check at a season's end; a campaign with restore points (every year's start, the last four season starts) that comes back at the right point after each failure; and saved games in format 6, with every earlier format loaded through the season engine's own loader and carried over. It also holds the cure of step 20's last review (U46). The season engine is untouched. Built by the `sim-core` agent on the lead's contract, branch `step/21-rtwp-danger` on top of step 20.

**Saves are a promise.** Both recorded saves of the turn-based game (format 3, seed 5, turn 22; format 4, complete) load through `rtSaves.loadRtCampaign`, each carried value is checked against the season engine's own reading of the same file, and the carried game plays on. A format 6 campaign goes to text and back deep-equal and to the same text. Loading is strict, and a test of two thousand changed fields shows that a save is either refused cleanly or plays on.

**Review:** the `reviewer` agent on a frozen copy. Held: the season engine untouched and its tests unedited; the carry-over against rules section 18 point by point; round trip and determinism; restore points; the routine's cures (no dodge found; all eight at home and taking part at all 21,437 ticks of evening and rest it checked); nothing that counts evenings or warning visits; no hidden value in the view. **Two blockers, both about danger:** a member trapped with no way out (U48, and what is still open: U49), and the player's yes outliving the errand it was given with (U50). Also cured: two malformed saves that loaded and then threw or hung; a season of rest counted as neglected though the stay was held; the view listing the timber of unexplored forests; a farmer's walk carried from one season into the next; a role given to a walking member taking effect only at the stretch's end.

**Second pass.** Both blockers cured: the reviewer played the 360 slowest covered ways out through the engine (everybody out by tick 573 of 600) and 9,000 random recalls (none led into danger or onto unsafe land), and loaded 6,727 saves taken at random moments of long campaigns, the carried-over ones included, with no false refusal. Three smaller faults, cured before the merge: a member recalled in the window's last second while already walking in walked on instead of turning back; at the tick an alert came its list named a member who was safe at home, the game paused for it and the recall was refused; a yes could not be given for a new zone inside a region already under threat. The exhaustive test of the ways out was split into eight parts after it timed out on a busy machine; nothing in it was narrowed.

**Measured.** With every alert answered, a random household on 8 seeds over 40 years sees 58 to 68 alerts a campaign (one every 75 seconds at 1×), of which the family is concerned by about one in years 1 to 10 and three to four in each later decade; about 1.5 of the 7 regions are unsafe at any time, for about 2 minutes each; 3 to 7% of the members' time is spent recalled. A campaign of 40 years is 375 KB as text and loads in 5 ms; it plays in about 1.5 seconds.

**Open for the maintainer:** U49 (two cases in which even a careful player loses a member; a rule is needed), and the readings U46 to U48, U50 and U51.

**A carried-over game can run out of food:** the format 3 save plays on without help only to the end of its 25th season, because the household's food does not balance yet in real time (step 22). The test fills the larder and says so; it is to be run again without that once the balance stands.

**Test status:** lint, the type check, 3,034 unit tests. The browser tests run in CI on the pull request.

## 2026-12-08 · Night: step 20, errands, the standing routine and unity (taken unattended: U40 to U44)

On the branch `refactor/rtwp`, not on `main`. Built by the `sim-core` agent (Opus, at its highest effort) on the lead's contract, with three cures by the lead's decision on the way, while Marco was away for the night.

**What the engine in ticks does now:**

- **Direct orders.** A warning visit, a visit to the smith and exploring, each from the order to home again, with the role taken up afterwards. The warning's response is drawn as the season engine draws it; the smith is paid on arrival only if the larder holds the price beyond the season's meal, and the set is sharp when the member is home. A question the interface can ask before it sends an order gives the refusal or a note: the one note yet is decision 64's, when a further member is sent to warn and the family is not prepared for ridicule.
- **The standing routine.** The worship evening as a rotation of formats, rest days, and the family coming home: at the start, and then at the start of the fallow season of every third year. Everybody sets off in time and is home at the moment it is due; from the evening's first tick to the end of the stay all eight are at home and taking part, which a test checks at every tick of long runs with errands, talks, comfort and changes of the routine at random.
- **Unity, counted at each season's end** with tier 1's numbers: the evening that is held counts for the seasons until the next is due, kept in a different format when the last two differ, neglected when one was due and none arranged; rest days; ridicule after a warning and near a settlement; named events and regions next to home, halved while the household is prepared; a disagreement and talking it through; Lamech's death and comfort; the unity word told when it changes.
- **Nothing is counted** that the rules forbid counting: a test walks the state and the view and fails on any field that grows by one for each evening held or each warning visit.

**Measured** (twelve years, a typical spread): the household is at work 22% less with the routine than without, where the rules had estimated about a sixth; by place of work 7% (near woods) to 35% (far woods). A warning visit takes 103 to 137 seconds door to door, a visit to the smith 93 to 127. Over a careful run of twenty years unity is `close` throughout, `steady` for one season. The long runs of steps 18 and 19 no longer hold unity up by hand.

**Review:** the `reviewer` agent: unity's counting equal to the season engine's line by line; nothing in the state or the view that counts evenings or warning visits; no hidden value in the view; states read back from their saved text ticking byte for byte like the original over fifteen seeds of forty years. **One blocker: a member could walk out of an evening that had begun** (a talk had called him home in mid-errand, and when the talk ended and the evening began in the same tick he took the errand up again). Cured: an errand that is broken off waits until the family's time together is over, and the evening never begins while an errand is under way. Also cured: the smith paid twice for one repair when a member was sent again on the way home; members called to talk shown as idle during an evening; the family waiting at home for an errand (U43); rest days (U45). A second pass tried to break the cure of the blocker with 139 seeds of forty years and orders, talks, comfort, roles and the routine changed at random: 304,832 ticks of evening and rest, all eight at home and taking part at every one. It found that rest counted by the switch could be dodged; cured as U45 says.

**Not built yet:** the alert, the recall, consent to a threatened region, the safety check, restore points, saves (step 21); policies and the balance (step 22).

**Test status:** lint, the type check, 2,899 unit tests and the quick campaign of the season engine locally; CI runs the whole gate on the pull request.

## 2026-12-07 · Night: step 19, the household walks and works (decision 184; taken unattended: U34 to U39)

On the branch `refactor/rtwp`, not on `main`. Built by the `sim-core` agent (Opus, at its highest effort) on the lead's contract, in two rounds, while Marco was away for the night.

**What the engine in ticks does now** (`src/sim/rt/`; nothing of it is on screen yet):

- **Every member has a role, a zone and a loop.** The eight roles of the rules; a zone is a point, and what it takes in is worked out from the map each time. Roles and zones are given at once, also while the game stands still, and refused with a reason where the rules refuse them. Until step 21 a zone in a threatened region is refused outright, where the rules accept it after asking.
- **Members walk the ways**, stretch by stretch in whole millimetres, at the pace of the land, slower with a load; they explore as they reach new land, turn round where the way ahead closes, and come out of a region that becomes threatened round them.
- **Work is added tick by tick** with tier 1's numbers: a member who fells, hews, joins, gathers tar, boils, coats, sows, tends, reaps or stores for a whole season without a break does exactly what the season engine's `doWork` gives for that season. A test holds each task to that.
- **Loads.** Logs and raw tar lie on piles where they were won and reach the site when a hauler arrives with them. Haulers speak for their load, so two never walk for the same logs.
- **The farming year in real time:** sown, tended, reaped; what is reaped lies bundled at the field and survives the clearing; the farmer carries it home and the larder grows on arrival.
- **Practice, learning and wear** count time at work, on exact grids. A skill in focus is learned after its cost and the focus is empty again.
- **The ark:** progress tick by tick; a design section is checked in the very tick its last stage is finished, and a design that does not match ends that tick as a failure with the state untouched; completion in the tick the stores reach their target.
- **The player's view** of a state in real time, with none of the hidden values.

**First numbers for the balance** (new-game values; the balance pass of step 22 sets the rates):

- A hauler's round trip: 22 seconds to the near woods, 96 to the middle woods, 174 to the far woods. Alone at an endless pile a hauler brings in about 150, 37 and 21 logs a game year.
- A feller fells 35 to 45 logs a year; a hewer makes 38 to 46 beams; a joiner builds in 31 to 44; one farmer brings 17 to 23 food home, and the household eats 32 a year before spoilage, so it needs two or three farmers.
- **A whole household on timber alone** (three fellers, two haulers, three who hew and later join; food and unity held up by the test, no smith yet) **finishes the hull's frame as commanded in year 14.** Hewing and joining are the narrow place once timber flows. With farmers taken out of the eight it will be later: the tier 1 rates are a starting point, as the rules say.

**Review:** the `reviewer` agent: no blocker; push. It held every task against the season engine's `doWork`, and ran five seeds of 60,000 ticks with roles, zones and the focus changed at random: no logs, tar or food lost or counted twice, nobody in water, on unexplored land or in a region closed to them, and a state read back from its saved text ticking byte for byte like the original. Cured before the push: an idle member now goes home as the rule says (a feller had stayed in an emptied wood); a new zone for the same role no longer makes a member drop the load; a stage that a design change finishes is told as finished; a member still inside a region when it turns unsafe stands still, where they had turned round every tick.

**Not built yet:** direct orders, the routine and coming home, unity's counting, the smith (step 20); the alert, the recall, consent to a threatened region, the safety check, restore points, saves (step 21); policies and the balance (step 22). Without step 20 nothing keeps unity up and the tools go blunt; the long tests stand in for both and say so.

**Test status:** lint, the type check, 2,816 unit tests and the quick campaign of the season engine locally; CI runs the whole gate on the pull request.

## 2026-12-07 · Night: steps 18 and 18b, phase 1 begins: the foundation of the engine in ticks, and the harness behind one seam (decision 183)

On the branch `refactor/rtwp`, not on `main`. Marco gave the go-ahead for phase 1 and asked for subagents with the model and effort chosen for each task (decision 183). The lead wrote each step's contract; step 18 was built by the `sim-core` agent (Opus, high effort), step 18b by the `test-harness` agent (Sonnet, medium effort).

**Step 18: `src/sim/rt/`.** The new engine beside the season engine, which is untouched: its tests pass as they were. One existing test, that of the hidden names, was extended for the new state.

- The tick (a tenth of a second, 300 to a season) and the action: `rtEngine.tick(state)` and `rtEngine.act(state, action)`, pure, the state plain JSON. The only action yet is setting a design section.
- Places in whole millimetres; the one network of ways from home, a tree whose ties go to the lower hex index.
- A season's end with tier 1's arithmetic for food, spoilage, the fields, the violence level, the regions and the forests, held against `resolveSeason` in a test, and the new rule that a threatened region always has its whole window of two seasons.
- Guards: a lint rule that allows only exact arithmetic in `src/sim/rt`; what makes or advances the state on an object of its own, `rtEngine`, which the interface, the renderer, the art and the sound cannot import; a test that walks every file a tick runs through for inexact arithmetic; a fixed fingerprint of a run of three years with a named event, a disagreement, a region's whole course, regrowth, cleared fields and three actions.
- **Two properties of the map the rules rest on, now tests:** no one and no two of the seven regions that can become unsafe cut any land off from home; and a recalled member has left every region for good within 33.4 seconds at the worst (the northern hills), against a window of 60. Both are measured with the whole map explored.
- Not in this step: members that walk and work (19), direct orders and the routine (20), the alert, the recall, failures by restore points and saves (21), the harness's policies and the balance (22).

**Step 18b: `tools/campaign/`.** The harness's playing loop behind one driver interface, with the season engine as its only driver, so that the same command line, batches, reports and statistics can later play the new engine. Nothing a user of the harness sees changes: the lead's own runs before and after give byte-identical JSON and Markdown on six seeds and the same text from `npm run campaign -- --quick`.

**The lead's readings, for Marco's review**

| # | What came up | What was done | Where to look |
| --- | --- | --- | --- |
| R81 | How the new engine is exported, since a test asks that every exported object of the core is frozen | As two frozen objects: `rt` with what every layer may use (the calendar, the geometry, the ways) and `rtEngine` with what makes or advances the state, refused at the import outside `src/app` and the tools; its types with the prefix `Rt`. No existing name changes | `src/sim/index.ts` |
| R82 | The ids of the three region events (`region_threatened`, `region_unsafe`, `region_safe`), which the season engine tells as report lines | A list of their own, so that no text or content item is asked for before phase 3 writes them | `src/sim/ids.ts` |
| R83 | A named event that falls on a region already unsafe, which the real-time rules do not name | Tier 1's rule: its end is drawn anew | `src/sim/rt/season.ts` |
| R84 | A new game with nobody farming runs out of food at the end of its sixth season | As tier 1; the run that holds the fingerprint starts with a larger larder | `tests/unit/sim/rt/tick.test.ts` |

**Review of step 18:** the `reviewer` agent: no blocker; the season's end follows the season engine, the network is a tree for every input, and the nearest-hex function agrees with a brute-force search at 1.2 million points. Cured before the push: the recall was measured to a region's first exit and not its last (33.4 seconds, not 32.3); the guard on the new engine could be got round by renaming, so what advances the state is refused at the import now; the fingerprint covered one region's change only; the lint rule for exact arithmetic covered the new folder but not the older files a tick runs through. Left with a comment in the code, for steps 19 and 20: the fog lifted as members walk, and the unity word, the food eaten and spoiled and the cleared fields told as events.

**Review of step 18b:** the `reviewer` agent held the old loop against the new one line by line: every branch keeps its behaviour; push. Its cures are in: the serialised campaign pinned by a hash, tests for three paths no seed takes, one doubled comment. Left for step 22: a field that only the season engine can fill (`maxHaulCost`) is still part of the shared records, and the statistics turn a turn into a year with the season engine's function.

**Test status:** step 18: lint, the type check and 2,720 unit tests locally. Step 18b: lint, the type check, 2,641 unit tests and the quick campaign locally. CI runs the whole gate on each pull request into `refactor/rtwp`.

## 2026-12-07 · Night: step 17, phase 0 of the real-time refactor (issue 37; decisions 156 to 181)

On the branch `refactor/rtwp`, not on `main`. **No game code changed.** Marco started the refactor of the game from turn-based play on a hex map into real time with pause (decision 165). This step is its definition: what is reused, the rules, his decisions, and the lines of `CONTRIBUTING.md` that follow from them.

**Done**

- **Before anything else:** issue 37 read with its comment; the tag `v1-turn-based` is on GitHub at 27a1aaf (decision 167); the branch `refactor/rtwp` made from the same commit and pushed.
- **The audit** of what steps 11 to 16 landed: four read-only audits (renderer and art, interface, sound, tools and tests) and the lead's reading of `src/sim`. `docs/rtwp-plan.md` section 2 has the result. Two things the records had not said plainly: the season's playback of decision 124 was never built, and the family's `walk` movement is used nowhere yet.
- **The rules**, `docs/rtwp-rules.md`, and **the plan**, `docs/rtwp-plan.md`: the simulation in ticks, the map without hexes and with a camera that turns, the interface, sound and texts, the saved games, the steps 17 to 32.
- **A second review** (decision 166): the rules draft went to Gemini 4 Neon through the Antigravity command line. It found the architecture right and the draft not ready. The lead checked each point and took these into the rules: a threatened region always has its whole window; Lamech's death told at the season's end and comfort counted from when the family is gathered; no way to keep the unity of a worship evening and skip the walk home; failures return to the moment the alert appeared; a farmer never away at sowing, and a reaped crop never lost; decision 64's note kept; a reserve in the larder; the hauler's rule; the building ground as one place; the alert naming members who would be cut off; the pause only for alerts that concern a member; older save formats and their restore points in the migration; whole millimetres along a way and no angles in the simulation. Where the two differed after that (what counts as an evening kept, how rest shows, where talking and comfort are chosen) Marco decided: decisions 169, 171 and 173.
- **The earlier decisions**: the `reviewer` agent read all 155 and the lead's readings against the draft. 122 untouched, 17 standing with a reading for real time, 13 replaced, 3 conflicts, which became questions. `docs/decisions.md` lists them under decisions 156 to 181. It also found that the lead's first record of issue 37 said more or less than the issue in places; decisions 156 to 164 now quote the issue word for word.
- **Fourteen questions**, on a private page with each earlier decision quoted (https://claude.ai/artifact/LANZt6KitVsSLZLmLv3uCn); answered on 2026-12-07, each with the option the lead had suggested: decisions 168 to 181.
- **`CONTRIBUTING.md`**: nineteen lines, listed in `docs/rtwp-plan.md` section 3. `CLAUDE.md` and `AGENTS.md` name the new documents and the branch.

**The lead's readings, for Marco's review** (R58 to R80)

| # | What came up | What was done | Where to look |
| --- | --- | --- | --- |
| R58 | How fast a member walks | 4 m a second; 0.85 in a wood, 0.75 on a hill and at a ford, 0.9 with a load, 1.5 when recalled. Numbers, to be tuned by the balance runs and judged by eye in phase 2 | rules section 3 |
| R59 | How long the household stays prepared, now that evenings are held every three years (tier 1: four seasons) | For the 48 seasons after the evening that prepared it, four times the span between two evenings: the same share as before. The state keeps the season it ends, never a number of evenings | rules section 7 |
| R60 | How long the family is at home, and what coming home costs | The evening 12 seconds, rest 20 (about 6% of the time between two comings home), talking a disagreement through 20; each member sets off so that all arrive together. **The page told Marco that coming home every three years costs about a tenth of the household's time. That is the time at home only. The walking comes on top: 9 to 15% for a member in the near woods, 15 to 29% in the middle woods, 29 to 44% in the far woods; about a sixth for the household as a whole.** Put to him again with these figures; he kept three years (decision 182: "we might still optimize later") | rules section 7; decisions 170 and 182 |
| R61 | When repaired tools count | The price is paid on arrival at the smith; the set is in full condition when the member is home | rules section 6 |
| R62 | What a farmer does in the fallow season | Carries in what was reaped, stores if that is possible, otherwise hews at the building ground; never a walk that could not be back at sowing. What is reaped lies bundled at the field and is safe | rules sections 5 and 8 |
| R63 | Which pile a hauler fetches from; how much the storekeeper leaves | The pile that gives the most for the walk, each load spoken for; 20 food stay in the larder | rules section 5 |
| R64 | A skill learned, at 4× | A notice, and a notice that stays while no skill is in focus. No pause: decision 158's list has none for skills | rules section 15 |
| R65 | Texts that do not pause the game (a response, the smith's offer, an evening's topic) | A notice that opens the whole text | rules section 15 |
| R66 | What a return to a restore point brings back | Everything as it stood, roles and routine included; only design changes after a design that did not match are kept | rules section 13 |
| R67 | A member on an errand, or cut off, when an evening is due | Never held without all eight (CONTRIBUTING section 3). A member on an errand finishes it and the others wait at home; an errand that could not be back in time is not started until after the evening; while a member is cut off the evening is put off, and those seasons count as kept. A season counts as kept from the one in which the evening is called. Written after Marco's question about outings | rules section 7 |
| R68 | How exact the simulation is about where a member stands | Exact on the ways; inside a place of work it knows the place, and the layout of step 15 keeps placing the figure. This keeps that step's rules where they are | plan section 4 |
| R69 | Reduced motion in a game where time runs | Time still runs; figures change place without playing their movements, the mist stands still, the camera does not ease | `CONTRIBUTING.md` section 4 |
| R70 | The far planning view and the turning camera | It turns with the camera. Nothing turns the view back but the compass button: the lead had planned an automatic turn to north and dropped it against decision 127 | plan section 5 |
| R71 | The second model's text | Kept out of the repository: it may tell what a verse says without a lookup. On record are the points taken and the questions put to Marco | decision 166 |
| R72 | How often an alert comes | The window is two seasons. How often regions become threatened and how long they stay unsafe is to be set anew, aiming at an alert that concerns the family every few minutes | rules sections 11 and 19 |
| R73 | The agent definitions that still describe a hex map and the season's resolution | Left as they are in this step; each changes with the first step of the phase it serves | plan section 3 |
| R74 | Which restore points are kept inside a year, and where each failure returns to | The starts of the last four seasons, beside every year's start. A member in danger: back to the moment the alert appeared; a design that does not match: the start of the season, the design changes kept; food or unity: the start of the season, with this year's and last year's start offered | rules section 13; `CONTRIBUTING.md` sections 2 and 5 |
| R75 | Two sentences added to the hard rules on symbols | The outlines of work zones and the bounds of fields are uneven and never meet at right angles; shapes are checked from at least eight directions. Both stricter than before, neither decided | `CONTRIBUTING.md` sections 3 and 4 |
| R76 | A named event that falls on a region already threatened (tier 1 section 11: unsafe at once) | It no longer shortens the window: every threatened region has its whole two seasons, or a recall could not be finished. From the second review; it was on the page Marco answered, under what was taken over | rules section 11 |
| R77 | What comforting one another costs (tier 1: 5% of two seasons' work) | All eight at home for two seasons, from when the last one is there | rules section 7 |
| R78 | What a saved game of the turn-based version is given | Members at home with a role suggested and not set; rest days on, the worship evening not arranged and a coming home due at once; a threatened region its whole window anew; an open disagreement stays open, comfort that could still be taken can still be taken, and what was left of being prepared carries over in the same share | rules section 18 |
| R79 | Whether a member may walk into a threatened region by their own loop | No: its land is left out of the network of ways and of every zone for a member who is not there. Only a role, a zone or an order the player gave after being asked leads in, and that yes covers the one threat. So no member is in danger without the player having been told and asked. Found by the reviewer | rules sections 3, 5 and 11 |
| R80 | Where decision 64's note is said, now that there is no season plan | When a further member is sent to warn while the family is not prepared for ridicule | rules section 6; `CONTRIBUTING.md` section 2 |

**Review:** the `reviewer` agent, on the step before it was pushed: nothing in it tells what a verse or a publication says, `CONTRIBUTING.md` loosens nothing, and decisions 156 to 164 are the issue's cells word for word. Cure first, for one blocker and eight further points: "prepared until the fourth evening" would have made the game count worship evenings, which CONTRIBUTING section 2 forbids (now a number of seasons, R59); a member could walk into a threatened region by their own loop and fail the game with no order given (R79); the evening's rules contradicted one another and the page Marco had answered (R67); the cost of coming home was told too low (R60); the record of his answers held the lead's own sentences (now under the table); readings stood in `CONTRIBUTING.md` as if decided (now marked); seven readings were not listed (R74 to R80). A second pass on the cures found four more: the three-year span grew by the walk home, because the next coming home was counted from when the last was held; "a way round" a threatened region had no meaning on a network that is one tree (its land is now left out of the network); the player's yes to a threatened region was not tied to that one threat; and one reading in `CONTRIBUTING.md` section 2 was unmarked. A third pass found that a member cut off by threatened land, which is now left out of the ways, had no rule: such a member waits in safety, as one beyond an unsafe region does. All cured in this step; the third pass's verdict was to merge after that cure and CI.

**Step 17b** (pull request 70, decision 180): the three commits that were left on `step/14b-still-animals` after its pull request was merged, brought onto `refactor/rtwp` unchanged, with one comment line corrected on top. Four model files that nothing loads are removed (the fence's and the wall's end and gap pieces, 210,624 bytes) with their entries in the manifest and the Blender scripts; the test of the model files has no exception left. Lint, the type check, 2,629 unit tests, both builds and the asset check locally; the `reviewer` agent: push. Not checked: that a Blender build writes the remaining models byte for byte as committed, which the original commit reports.

**Not built:** everything. Phase 1 (the simulation) waits for Marco's go-ahead (decisions 165 and 181).

**Test status:** lint, the type check, the string check, the content check and 2,629 unit tests locally on this branch; CI runs the whole gate on the pull request into `refactor/rtwp`.

## 2026-12-07 · Evening: step 11d, a compact wide layout for low laptop windows (decision 153)

The review of the stocks' names found that a window at least 1100 px wide but under 740 px high got the phone's layout: a typical laptop in a browser (1366 × 768 or 1280 × 800 leave about 650 px under the browser's bars). Marco chose "A compact wide layout".

**What the player sees**

- A fifth layout, `compact`, for windows at least 1100 px wide and 600 to 739 px high: the wide layout's parts in the wide layout's places, with the stocks' names, the portraits' name tags and the round buttons' labels.
- Made to fit the height: the two cards are shorter, and "This season" with the plan's lines is behind its round button beside the end button. It opens as a card under the strip that scrolls inside itself, with a soft fade at its lower edge while there is more below.
- 740 px and more keeps the wide layout; under 600 px, and every window up to 500 px high as before, keeps the phone's.
- For every layout that folds that card: opened from the keyboard, the focus goes into it, Tab walks through it and back to its button, and Escape closes it. The button's name stands on a small plaster tag, so that it reads over the map.

**Review:** the `reviewer` agent, two passes: no blocker in the first, three things to cure (the season button's name lost its tag exactly while the card was open; a keyboard player could not tab into the opened card; the card looked cut off, not scrolling), cured and tested; then: merge after the gate.

**The lead's readings, for Marco's review**

| # | What came up | What was done | Where to look |
| --- | --- | --- | --- |
| R53 | "Down to about 600 px high" (decision 153) | Exactly 600: there the strip, the shortened cards and the family's row fit, and the game's other screens have their roomy layout from that height | `layoutFor` in `src/ui/play/logic.ts` |
| R54 | With a member chosen and the season card open, both want the same place | The member's panel steps aside while the card is open and comes back when it closes; the member stays marked in the row | `docs/checkpoints/2026-12-07-compact-wide/season-member-*` |
| R55 | A system's wide fallback font in German at exactly 1100 px | The round buttons go to a second row there, and the six stocks stay on one line beside the year and the unity word; from 1180 px everything is one row. With the bundled typefaces it is one row at every width | `widefont-1100x600-de.png` there |
| R56 | Under 1180 px wide the portraits are 64 px, in the wide layout too | So that eight tiles with their name tags clear the right column in German; two-word names may take two lines | `midgame-1100x600-de.png` there |

**Not covered:** no device was held in the hand. An iPad held sideways in Safari leaves about 1180 × 735 px, which is this layout with touch: one browser test runs it with touch at that size.

**Test status:** `npm run gate` passed locally on b8d0a45, the step with `main` merged in: lint, the type check, strings, the content check, 2,626 unit tests, the quick campaign, the build, the asset check and 2,033 browser tests. After it came the test changes of the entry below (one helper and two time limits) and these records; CI runs the gate in parts on the pull request's head.

**Pictures:** `docs/checkpoints/2026-12-07-compact-wide/` (three laptop sizes in English and German; the other screens at that height; the season card on the upright tablet and in a narrow window).

## 2026-12-07 · Evening: two publishing runs failed, and nothing was published by them

After pull request 64 the runs on `main` failed twice on one browser test each, with every other part green; the deploy was skipped both times, as it must be. Until the next green run the published game stayed at the build of 17:27 CET (the content cleared).

- **The first** (the merge of 64): a tap on the map's centre selected nothing, on the upright tablet. It is the fault of step 15b below, which was merged half an hour later.
- **The second** (the merge of 66): the sound spec's test of "Same orders as last season" ran out of its 60 seconds on a desktop job that was a third slower than usual (33 minutes against 24). The lead first read it as a race in the test, and was wrong: the builder showed that the question is rendered at once, and CI's own timings showed the cause. In a green run that test takes 44 s on desktop and 52 s on the tablet, and others of that spec 46 to 56 s on the throttled phone.
- **The cure:** `playwright.config.ts` asks specs that open the 3D map to set their own, longer limit ("a limit is not a check"), and the map's and the play screen's other specs have 120 seconds. `sound.spec.ts` and `fonts.spec.ts` open the play screen and had not set it; they have it now (R57). One helper now ends a season in every spec and waits for whichever of the question, the report or the failure comes.

| # | What came up | What was done | Where to look |
| --- | --- | --- | --- |
| R57 | Two specs that open the play screen ran under the general limit of 60 seconds and came close to it on CI | The limit of 120 seconds that the configuration asks for and the sibling specs have. No assertion, no retry and no other limit changed; a test that hangs still fails | `tests/e2e/sound.spec.ts`, `tests/e2e/fonts.spec.ts` |

## 2026-12-07 · Evening: step 11c, the stocks show their names (decision 150)

Pull request 65. Two reviewers of the rebuilt interface had named the strip's six pictures without names as a place where a first-time player stalls. "Names on wide screens": each stock shows its name under its number on the wide layout and, read from his words "desktop and tablet", on a tablet held upright too (R51). On a phone and in narrow windows a tap shows the name, as before.

- One row at 1440 and 1180 px in English and German, also with four-digit numbers and a system's wide fallback font; a browser test forces both and checks that each name is whole, inside its pebble and clear of its neighbours.
- **Review:** the `reviewer` agent, two passes: merge. It found the names missing on the upright tablet, and that a wide window under 740 px high got the phone's layout, which became decision 153 and step 11d.

| # | What came up | What was done | Where to look |
| --- | --- | --- | --- |
| R51 | "On desktop and tablet" (decision 150): the first build showed names only on the wide layout, which a tablet held upright does not get | Names also on the layout of the upright tablet; narrow windows and phones as before | `src/ui/play/play.css`; `docs/checkpoints/2026-12-07-stock-names/` |
| R52 | The gate for this step | CI's gate in parts on the merged head; locally lint, the type check, strings and the unit tests. No whole local gate run: the step is a stylesheet and two tests, and the machine was kept quiet for a sound measurement while it was built | pull request 65's checks |

**Pictures:** `docs/checkpoints/2026-12-07-stock-names/`.

## 2026-12-07 · Evening: step 15b, a tap on the map is judged by what the finger did

Pull request 67. A fault of the published game, found through a browser test that failed once in CI ("a tap or click selects the hex under it", tablet) while every other part of that run was green.

- **The fault:** the map timed a tap with the clock read inside its handlers: when the finger's going down was handled, and when its coming up was handled. A long frame between the two made a short tap count as a long press (700 ms or more), and nothing was selected. A player on a slow phone or tablet could lose taps that way, more so since the map shows the family at work. On CI's software renderer the pointer's going down was handled 0.9 to 1.5 s after its own time stamp.
- **Shown:** with a stall of one second put in after the pointer goes down, the test fails exactly as in CI; with the cure it passes.
- **The cure:** a tap is judged by the events' own time stamps. The handling of pointers moved, otherwise unchanged, into `src/render/gesture.ts`, which has no DOM and reads no clock; `src/render/input.ts` only converts the events. A long press is what it was: no timer, a hold of 700 ms or more selects nothing.

**Review:** the `reviewer` agent held the old handling against the new line by line (drag, pinch, zoom between two fingers, mouse buttons, pointer capture, picking): unchanged apart from where the time comes from; merge. Not tested: Safari on iPad and iPhone; there the cure rests on the standard, by which both events' time stamps share an origin.

**Left for a step of its own:** the hold that shows a button's name on touch (`src/ui/play/parts.ts`) uses a timer of half a second, which a stall can let fire during a short tap: the name shows and the tap is swallowed.

**Test status:** ten unit tests of the gestures and four of `input.ts` driven by events (two of the first fail on the old code); lint, the type check and 2,578 unit tests locally; the 42 browser tests of the map's gestures locally; CI's gate on the merged head.

## 2026-12-07 · Late afternoon: step 12h, the stage pieces in turns, the cue, mourning and the short sounds (decisions 145, 146, 148, 150, 154 and 155)

Pull request 64, the third part of the sound's wiring. The pieces and sounds themselves came from the music session (pull requests 58 and 61; tests of the engine's program at a stage's end in 60 and 62; `src/audio` and its tests only). Marco approved them by ear on the listening page ("all approved as heard", decision 145, relayed) and placed them with three answers (decision 146, relayed); the order's stroke is 6 dB louder than written, like the other four short sounds (decision 148, relayed).

**What plays**

- **The stage's piece and the building music take turns** on the map, each played through, with the engine's pause between them: 30 seconds after a piece has rung out, heard as about 35 seconds with ambient sound only.
- **A stage finished and checked:** the cue, with the music waiting. Where the next stage has a piece of its own, that piece follows the cue; where it shares its piece (the frame and the entrance; the decks), the piece goes on.
- **Mourning** once under the text of the event in which Lamech dies, before every other piece in between. In the game that event always falls in the season in which the compartments are finished, so that stage's end has mourning and no cue ("Mourning only", decision 150).
- **The short sounds:** a soft drum stroke for an order given (one for "Same orders as last season", none for the same order given again); a harp sound when the report, the skills view, the menu or "Earlier years" opens and closes, when a season ends without failing, and when a skill is learned. None for an instruction panel, the commission, the design screen or the notes view, none before the first gesture, none with the sound off.

**Review:** the `reviewer` agent, three passes on the step and one on the last two commits: merge. The first pass turned one rule round: the cue had displaced an event's own piece, so mourning would never have been heard.

**Measured, not heard.** The music session recorded what the game sends to the audio output, muted and in real time, in two batches (kept outside the repository, in its folder `measurements/2026-12-07-stage-pieces-c4f5c1e/`). The second batch, ten captures on 136af9b, found no fault:

- The frame's end (the entrance keeps the piece, so the cue alone): the piece fades, the cue begins 0.7 to 1.0 s after the click, and after it the frame's piece goes on from the beginning of the bar it was in. With the design screen opened during the cue: silent within a second, and the cue does not come back.
- The entrance's end (frame to decks): the frame's piece fades at once, and the decks' piece begins from its first note 11.5 s after the cue began.
- Lamech's death: no cue; mourning from its first note. Left open, mourning is over after 64.5 s and the coating's piece begins 7.4 s later under the text; closed after 20 s, mourning fades in about half a second and the coating's piece begins a second later.
- The turns: 35.3 and 34.1 s from a last bar to the next first note; ambience alone at -39.5 dB. An order's stroke peaks at -14.8 dBFS (its render: -14.6); six quick orders give six strokes.
- One capture was spoiled by a browser run of the lead's own agent on the same machine and was taken again.

**Found on the way**

- By the first browser test on the new fixtures (`stage_end`, `lamech`: one season before a stage's end and before Lamech's death; test hooks, no rule changed): in play the view changes before the report arrives, and the next stage's piece was never asked for. No unit test had seen it.
- By the second measurement: the new piece was asked for twice, once when the view changed. On a slow device its first note could have sounded before the cue. It is now asked for at the season's report only; if no report comes within two seconds, it is asked for then. A report later than that brings the fault back, only rarer.
- By CI: one of the fixture tests needed more than 60 s on the throttled phone (22.8 s on the lead's machine). It and one like it have three times the time on that project only.

**Approved by ear on the music session's page** (decision 155, said to the lead: "listening page https://claude.ai/artifact/22NeS4VvQXQ3dyzs2aTKda approved. so all that can go live"). What he heard there are the captures of this measurement, not the game in play; the page marked four things for his ear:

- The pause between two pieces is heard as about 35 seconds.
- After the cue's last bar only ambient sound is heard for about 5 seconds before music goes on or begins.
- Mourning closed early fades in half a second, and the next piece begins a second later.
- Left open, the mourning text has the coating's piece begin under it after mourning has ended.

**Decided after the measurement (decision 154, relayed):** a piece set aside for a piece in between with under 8 seconds left counts as heard; before, its last bar came back alone (2.8 s in one capture). The music session's pull request 66 (`src/audio/engine/program.ts`), merged after this step. The captures he approved were taken before it; it changes only that rare case.

**The lead's readings in this step, for Marco's review.** `docs/development.md` ("Sound": what is decided and what is read) lists them all; the ones a player can hear:

| # | What came up | What was done | Where to look |
| --- | --- | --- | --- |
| R40 | Seven pieces for eleven build stages: the entrance's stage and the time before the first stage have none of their own | The entrance's stage keeps the frame's piece (the entrance is planned with the hull and built right after its frame, decision 91); before the first stage the piece for felling and hewing plays; the deck stages (three in the commanded design, up to four) share the decks' piece | `src/app/sound/stages.ts` |
| R41 | "A stretch of ambient sound alone between them" (decision 146) names no length | The engine's pause of 30 seconds after a piece has rung out | `ROTATION_PAUSE_MS` in `src/app/sound/index.ts` |
| R42 | A stage's end in a season whose report holds an event with a piece of its own | The event's piece plays and the cue does not; decision 150 settles this for mourning, and the lead reads it the same way for danger, the warning, the worship evening and the market | `src/app/sound/situation.ts` |
| R43 | "When a panel that is no instruction panel opens and closes" (decision 146) | The report, the skills view, the menu and "Earlier years". Not the design screen and the notes view, which are silent (decision 150), and not an event's text | `src/ui/shell.ts` |
| R44 | When "a season ends" and "a skill is learned" sound | The season's end when the report opens, and not at a failed season (Not yet plays there); the skill's sound with the report that tells of it | `src/app/sound/index.ts` |
| R45 | The gate for this step | The whole gate ran locally on the last head merged with `main` (2,596 unit and 1,980 browser tests) and in CI in parts. In CI one test of the map failed once, in a job that was then run again and passed; its cause was a fault of the game and is step 15b above | pull request 64's checks; pull request 67 |

**Test status:** `npm run gate` passed locally on 233dbed merged with `main` at 2d277f8; CI's gate green on 233dbed.

## 2026-12-07 · Afternoon: the content cleared by the maintainer (decisions 151 and 152)

**What happened.** Marco asked for a page with the game's wording beside the original wording of the Study Edition, to approve or reject in a separate tabular document. The original wording cannot be copied onto a page (CONTRIBUTING section 1; jw.org's terms of use), so he was given a private review page with all 108 content items in English and German, each reference as a link that opens its chapter in the Study Edition in both languages, and a sheet with one row per item. Four minutes later he wrote "all text agreed"; the sheet was empty. Asked what to record, with what clearing means stated to him, he chose "Clear all 108 as checked" (decision 151). He then read the points the writing agents had left for him on a second page and answered them (decision 152).

**What changed**

- `docs/content-check.md`: all 108 items `[x]`, set by the lead on his word, with a dated note; the rule that an agent never sets the mark stands for the future. The open questions are marked settled with his answers at their head. `src/content/status.json` is the sync tool's output.
- The game: no "not yet checked" mark while an item is checked; the title says "This is an unfinished prototype." when every item is checked (a new key, the first sentence of the old line in each language) and the old two sentences as soon as one is not. A text that changes makes its item `needs-check` again through its fingerprint, and the mark and the longer notice come back by themselves.
- Tests hold in both states; a test hook `content=unchecked` shows the unchecked state in the browser (it can show more marks, never fewer).

**The lead's readings in this step, for Marco's review**

| # | What came up | What was done | Where to look |
| --- | --- | --- | --- |
| R38 | His answer to the open points was "all other approved" after four he named | Read as "keep as written" for every point, also where a point asked which of two wordings or asked him to hold a line against a source himself. The record says what he answered, not what he compared | `docs/decisions.md`, row 152; `docs/content-check.md` |
| R39 | CONTRIBUTING says what the title shows while an item is `needs-check`, and nothing for when all are cleared | The title then says only that the game is an unfinished prototype; written into CONTRIBUTING section 1 as the lead's reading | `src/ui/title/screen.ts`, `CONTRIBUTING.md` |

**Review:** the `reviewer` agent: the record holds (his words quoted, the questions given, nothing claims he compared verses); the code is right in a mixed state; nothing can make the game claim more than is recorded. It found the type check failing on the builder's head, though the builder had reported it passing, and a test hook described more narrowly than it works: both corrected before the push.

**Test status:** see the pull request; CI runs the gate in parts on its exact head.

**Pictures:** `docs/checkpoints/2026-12-07-content-cleared/`. The private pages: the review of the wording, the open questions, and the sheet of verdicts (addresses with the maintainer).

## 2026-12-07 · Afternoon: steps 12f and 12g, the opening, Not yet and The finished ark placed; the market's recording (decisions 143 and 144)

Pull request 57 (it carried pull request 54's commits, the market's recording); the three pieces came with the music session's pull request 55.

- `music.opening` plays once under a new game's first text, in place of the long intro, wherever the new game is begun. The long intro plays nowhere now; it is kept for a later scene with narration (decision 97).
- `music.not_yet` plays once when a season fails; then silence while the message stays; the building music from its beginning when the season begins again ("Yes, both places", decision 144, relayed; this changes decision 92 in that point).
- `music.finished_ark` plays once in the closing, beginning when the closing's panel has been read: at "Look at the ark", or in the menu if the player goes there from the panel ("After the panel", decision 144, relayed). The first page keeps its ambient sound only, and the panel is read in silence.
- **The market's murmur:** 45 seconds of "Outdoor Market #1" (CC0), which Marco approved by ear on a page that held the whole cut by itself (decision 143, relayed). On record in `assets/manifest.json` and `docs/assets.md`; fetched with the other four recordings in the background; none on phones. Audio is 2.76 of 40 MiB.

**Review:** the `reviewer` agent on each part: merge. Each piece plays where asked and nowhere else; none can start under an instruction panel, the design screen or the notes view; none can be begun twice by a re-render, a language change or the switch.

**Measured, not heard:** nine real-time captures by the music session on 5b8afa7 (outside the repository, `measurements/2026-12-07-placement-5b8afa7/`).

- Nothing sounds that should not; no two pieces together; the long intro nowhere; one audio context, made at the first gesture.
- A new game: the title theme fades in 0.9 s and the opening begins about a second after the click; cut by the first panel, it is 10 dB down after 0.3 s and silent after 1.5 s; after the panels the building music begins from its first note, and the opening does not come back.
- A failed season: the building music fades in about 0.9 s and Not yet begins from its first note; silence after it while the failure stays, ambient sound too.
- The closing: the first page ambient sound alone; the panel silent within 0.4 s; The finished ark from its first note at "Look at the ark", unbroken into the menu and back; not begun twice.
- The market's layer adds 1.9 dB over the stalls and lies about 21 dB under the building music.

**For Marco's ear:** The finished ark's fullest bars are about as loud as the title theme's loudest (-14.5 against -14.7 LUFS), and in the game they come after ambient sound at -40 dB and a silent panel.

**Found on the way:** a new game begun from the menu after some seasons got the building music under its first text (fixed in 12g). Still open, interface and not sound: a second new game begun from the menu at the very first turn shows no first text and no panels.

**Test status:** 2,305 unit tests, the build and the asset check locally on the merged head; the sound, title, closing and screens specs at every size on the commit before `main` was merged in; CI's whole gate on the merged head.

## 2026-12-07 · Afternoon: step 15, the living world, phase 1: the family works where the plan sends them (decisions 124 to 132)

Pull request 59. Presentation only: turn-based planning stays as it is, and the 3D map shows the plan. No rule changed; the one addition to `src/sim` is the export of a pure function.

**What the player sees**

- **An order puts the member at its place at once** (decision 128): felling at a tree on the wood's edge, carrying at the hex, hewing at a trestle, joining and coating at the part of the ark being built, stooping in a field or at the tar seep, in front of the smithy, at a settlement's edge well apart from its people, exploring from open land beside the hex. One order moves one figure; nobody else jumps.
- **A member with no order stands where they are**, never at last season's work.
- **The evening scene**, the family sitting together at home, shows when all eight ended the last season at home and nobody has a work order yet.
- **Piles at the building ground follow the stocks:** logs, beams and tar in clear steps, nothing at nothing.
- **A wood keeps a tree** while any timber is left, so a member ordered to fell never stands among stumps.

**Rules held to**

- Nothing about unexplored land shapes what is drawn: a test changes every unexplored hex's terrain and woods and requires the whole layout to be identical. Two such leaks were found by the review and closed.
- Exactly eight figures, never two in one spot, nobody in a wall, a pen, the hull or water; no figure of the Nephilim within two hexes of a member; nobody of a settlement faces the member who warns.
- A member with a work order is always drawn doing that work, at the part being built. Where truth and sight cannot both be had, truth wins.
- No cross shapes or rings at the stations and piles (looked at in pictures at two sizes); nothing flashes; still for reduced motion and `?still=1`.

**Review:** the `reviewer` agent, four passes on the code and two on 64 pictures, with probes of its own (a crowd of eight at one place, exploring toward hidden land, one order changing one figure, everything unexplored altered): merge.

**The lead's readings, for Marco's review**

| # | What came up | What was done | Where to look |
| --- | --- | --- | --- |
| R46 | Where a member with no order stands | Where they stood last, at rest; never shown at last season's work, which would say something untrue about this season | `src/art/people.ts` (`familyLayout`) |
| R47 | When the evening scene shows | Only while nobody has a work order. A worship evening planned for the season is not shown while anyone has work | the same |
| R48 | At the closest zoom about 15 % of work places are hidden behind trees: joiners and coaters at the hull; none from the middle zoom | Left: the member is drawn where the work is, and the portrait tiles say who does what | `docs/checkpoints/2026-12-07-living-1/` |
| R49 | The work places at the hull move from season to season as the work moves along it | Left: it follows the part being built | the same |
| R50 | Joining shows the adze's movement and coating a stoop | Left until those movements are built (phase 2) | `src/art/people.ts` |

**Test status:** `npm run gate` passed locally on 3990ad6 (2,209 unit and 1,768 browser tests); after three merges of `main` and one small fix (the thinning of trees at the low quality level keeps the trees the fellers stand at), lint, the type check, strings, the content check, 2,326 unit tests, the builds, the asset check and 363 browser tests of the map and sound specs passed locally, and CI ran the whole gate on the merged head.

**Pictures:** `docs/checkpoints/2026-12-07-living-1/`.

**Not built yet:** phase 2 (walking along paths, logs dragged, beams shouldered, a sledge, movements of their own for joining, coating and tar), phase 3 (the season played back in about eight seconds), phase 4 (work sounds).

## 2026-12-07 · Midday: CI runs the gate in parts (decision 147); things on land explored later are drawn

**CI** (pull request 50; "take the CI split, merge pull request 50"). With about 1,900 browser tests a run of the single job took 64 to 118 minutes that day. The gate now runs as a job `checks`, five `browser` jobs side by side (desktop, tablet, phone-landscape, upright, narrow-and-slow) and a job `gate` that always runs and is green only if every part succeeded and every part built the same `dist`. A run takes about 25 minutes. `tests/unit/ci-workflow.test.ts` pins the whole workflow, so that no part can be dropped or made optional unnoticed. Locally `npm run gate` is one command as before.

- What it showed on its first day: three pull requests went red on one part each while the others were green, and none merged. Two were tests their builders had written without being able to run them (the machine was kept quiet for a sound measurement); one was a fault of the game (step 15b, above).
- Follow-ups for the test harness: the checksum steps should use `xargs -0r` (an empty folder must not yield a sum); the guard should fail on a second workflow file.

**The map's batches** (pull request 52). Objects on land explored later could go undrawn: a batch kept the bounds of what it held first and was skipped whole when only later objects were in view. Found by the review of step 13e by calculation, not seen in a browser; its count on `main`: something in view was skipped in 48,015 of 56,802 views of a 157-season campaign. Bounds are made again when an object lies outside them (`src/render/bounds.ts`), and after the ark is built anew.

## 2026-12-07 · Morning: step 13e, no accidental cross shapes in the forest

Two shape fixes under CONTRIBUTING section 3, found after 13d, from the same session (noahs-ark-da); pull request 56. Done unattended (decision 141). No change to `src/sim`, to a text or to a rule.

- **Branches:** the pine-like trees' dead stubs and lower bough left the upright trunk almost level and read as a T. The stubs now rise at 44° to 56° and the bough's limb at 48°; the felled trunk's cut boughs lean to about 40°. Crowns and triangle counts are unchanged; their baked shade differs slightly.
- **Stumps far out:** their round cut faces shrank to 2 or 3 pixels and were drawn as plus marks. Once a cut face is smaller than 7 to 5 CSS pixels, the stump sinks and a square, unturned block rises in its place, so felled hexes still read as felled. It follows the zoom only. A first version let the stumps fade out; it was dropped because a felled hex then looked like a meadow.
- **Things missing on land explored later:** the review found that batches kept their first bounds and were skipped whole. The cure is the lead's (pull request 52); this step carries the same lines and a test of the call itself.

**Review:** the `reviewer` agent, two passes: first not to merge (stumps vanished on newly felled hexes; weak tests), then merge. Its count over a 157-season campaign, calculated outside a browser: something in view was skipped in 48,015 of 56,802 views on `main` bddc7ac, in none with the cure.

**Test status:** `npm run gate` passes at 3b28c13 with `main` at ada51a2 merged: lint, type check, strings, the content check, 2,253 unit tests, the quick campaign, the build, and 1,890 browser tests. After it only the checkpoint was added. Desktop frame time is not slower; no phone was measured.

**Pictures:** `docs/checkpoints/2026-12-07-polish-trees/`; before and after for Marco: `pair-trees-before-after.png` and `pair-stumps-before-after.png` there.

**For Marco's review**
- The lower bough's limb is longer and barer than before.
- At the middle zooms a lower bough that points toward the camera can still look level. It is small there and better than before; taking the bough away would cure it but change the approved outline.
- Around zoom 0.3 on desktop, while stumps change to blocks, the blocks look like flat tiles.

## 2026-12-07 · Morning: step 12, the sound wired into the game (decisions 92 to 94, 97, 110 to 115, 120, 138 to 140)

Pull request 47, merged on 2026-12-07 at 07:55 UTC under decision 120 after review, the measurement told below and CI on its exact head (1b7c11e); with it the notes entry on the music's instruments (pull request 44, merged into it so that the sound and its note are published together). Marco listened to the captures the same morning: decision 142. Before it the engine's last parts reached `main` on their own: the ambience (`setScene`, `strike`, `useAmbience`) with the guard test rewritten on the TypeScript parser (pull request 40), and two more spellings caught by that test (pull request 43). Until this step nothing was audible in the published game.

**What plays where**, each piece as the music session wrote it for (decision 92)

- The title theme on the title, looped. The intro once, from a new game's opening text until the first instruction panel; never begun again for the same opening.
- The building music on the play screen's map and on what opens over it: the season's report, the skills view, the menu, "Earlier years", an event's text.
- A piece in between while its text or screen is up, after which the building music goes on from where it was: danger, the response to a warning, the worship evening, the smith and market.
- Silence under every instruction panel (decision 93): the four at the start, the closing's panel, and (the lead's readings, below) the design screen and the notes view for as long as they are open. A second panel holds before the first releases.
- No music at a failed season (it fades and begins again with the season) and none anywhere in the closing (decision 92); a named place is left for the finished ark's piece.
- Ambient sound from what is in view on the map, through a new read-only report of the map (`sceneInView()`, `src/render/inview.ts`): wind, tar and tools synthesized; a stream, leaves, birds and a herd from four recordings (all CC0; 2.07 of 40 MiB; on record in `assets/manifest.json` and `docs/assets.md`). They are fetched in the background from the start, never later on demand (decision 112). Phones fetch none and play the synthesized layers only (decision 113). The market has no recording (decision 139).
- The switch is on for a new player (decision 94), stored with the options apart from saved games; off is silent.

**Review:** the `reviewer` agent, two passes. The first found the building music playing at a failed season and through the closing, against decision 92: fixed, with tests. Verdict: merge after gate and CI.

**Measured, not heard.** Nobody can listen here. The music session ran the real game in a headless browser and recorded what reached the audio output, in nine runs laid against marks of what the interface said was on screen (reports and the captures themselves, for Marco's ear, are kept outside the repository, in the music session's folder `measurements/2026-12-07-wiring-7b8cacc/`; a private page for him holds ten captures, the nine runs and the switch after its fix, with twelve things to listen for: https://claude.ai/artifact/TprjJsvN4TgdEziaZX1SQj). What it showed:

- Nothing before the first gesture in any run: no audio context, no audio or video element.
- Silence under each of the four opening panels (22 s without a sound between them), under the design screen, under the notes view from the map and from the title, and under the closing's panel; after each the ambience returns at once and the music about half a second later, the held piece going on from its bar.
- The intro once only, to its end, and not again; the title theme falls into it without a gap.
- The building music unbroken over the map, the skills view, "Earlier years", the menu and the report; five seasons' ends without a silence.
- A failed season: the music 36 dB down after 1.5 s and silent after 1.9 s, silent while the failure is up; begun again from its beginning at once. The closing: no music anywhere; ambience where the map is in view; the menu over a finished campaign wholly silent.
- **Two faults of the wiring, found by the measurement and by no test, both fixed before the merge:** turning the sound off as the very first gesture still made and started an audio context (for 80 ms, silent); and switching off while music played stopped the clock before the volume had fallen, a cut mid-wave at full level. Measured again after the fix, by click and by key: no context with "off" first; the clock stops when the level is at -82 dB (before: -26 dB). Measured a third time on the merged head (1b7c11e): the same, and tabbing to the switch and turning the sound off with Enter makes no audio context at all (R35).
- Not measured: Safari and iOS, phones, German, the four pieces in between while playing, anything by ear.

**For Marco's ear, with the session's numbers**

- The intro ends 5 to 7 dB louder than the building music that follows the panels (intro -16.9 LUFS whole, its last 40 s -13 to -15; building music -19.7). The title theme (-17.1) and the intro reach the limiter.
- The pieces in between, from renders only: market -19.4, worship evening -20.7, warning -21.1, danger -23.5 LUFS: danger is the quietest piece.
- The ambience alone is 18 to 24 dB under the building music (-37.5 to -43.7 LUFS by place), and returns half a second before the music after every hold.
- After a hold a piece goes on from its bar, so 1 to 2.5 s are heard twice. The building music comes round every 62.5 s.
- After a failed season the music begins again at once at full level, with no fade in.

**The lead's readings in this step, for Marco's review**

| # | What came up | What was done | Where to look |
| --- | --- | --- | --- |
| R29 | The design screen always shows the commission's instruction panel for the part that is open | It is silent for as long as it is open (decision 93 says "during instruction panels"; that this makes the whole design screen silent is the lead's reading) **Decided:** "Keep both silent" (decision 150). | `src/ui/shell.ts`, `src/app/sound/situation.ts` |
| R30 | The notes view shows the ten instruction panels' texts in full, and could be opened while music played | Silent for as long as it is open, from the title and from play **Decided:** "Keep both silent" (decision 150). | the same |
| R31 | A worship evening whose topic tells of the ark's instructions | Keeps the worship evening's piece: that screen is the family's worship evening, not an instruction panel. Marco may see it differently | `src/app/sound/situation.ts` |
| R32 | The menu reached from the closing | Silent like the rest of the closing, ambience too. After a reload the title screen plays the title theme as always | run `c3-closing` of the measurement |
| R33 | The warning's piece | Plays for the response to a warning visit. A line of ridicule met while working near a settlement does not start it | `src/app/sound/situation.ts` |
| R34 | The gate for this step | The local gate run was stopped: several sessions' browser runs had the machine at a load of 60, which makes a local run slow and gives false failures, and the measurement needed a quiet machine. CI ran the whole gate on the exact head, as `npm run gate` in one job. Locally lint, the type check, strings, the content check, the asset check and the unit tests passed on that head | pull request 47's checks |
| R35 | A keyboard player reaches the switch with Tab, and that Tab, as the first key press, began the title theme | Tab and the bare modifier keys (Shift, Control, Alt, Meta, Caps Lock) do not wake the sound; every other key, a tap and a click do. CONTRIBUTING section 4 says "the player's first tap, click or key press": leaving out the keys that only move the focus is the lead's reading, in favour of a player who wants quiet | `src/app/sound/index.ts` (`QUIET_KEYS`) |
| R36 | Decision 97 changed decision 92 in one point: a new game opens with a short piece of its own (`music.opening`), and the long intro is kept for the later intro scene with narration. That short piece is not on `main`: Marco has not judged it | The long intro stands in for it at the opening text of a new game, once, as before decision 97. On the page of captures he heard it in that place (decision 142); the place itself is still the lead's reading until the short opening is judged and placed **Ended by decision 143 (relayed) and step 12g:** the short opening is approved and plays under a new game's first text; the long intro plays nowhere. | `src/app/sound/situation.ts` |
| R37 | Decision 92 places the pieces for the worship evening, the warning and the market "in the report of a season in which that happened", and danger "when a region turns threatened or unsafe" | The wiring plays each also while its own text or screen is up: the worship evening's text, the response to a warning visit, the smith's offer, a Nephilim event's text; and from the report's lines for the warning, the market and danger. That is wider than the decision's words | `src/app/sound/situation.ts` (lines 70 to 80) |

**Known limits of the sound's guard test** (`tests/unit/audio/rules.test.ts`; a scan of the code cannot close them, only review does): a name put together at run time (`c['decode' + 'AudioData']`, `Reflect.get`), and a request made through something that is not a call (`new Image().src = …`, `location.href`, `FontFace.load`). Open as a follow-up: the lint rule `tevah/no-network` should allow no opener at all under `src/audio/`.

**Test status:** 64 unit tests for the controller's side and a browser spec at every size but the upright phone; CI's whole gate on the merged head.

## 2026-12-07 · Morning: step 13d, the polish pass's follow-ups

Three small follow-ups after 13c, from the same session (noahs-ark-da); pull request 51, merged on 2026-12-07 after the lead's reviewer had read the reworded entrance note (merge) and CI was green on its exact head (50217a2). Done unattended (decision 141); nothing that needs Marco's word was decided. No change to `src/sim`, `src/ui` or `src/app`.

- **Corner timbers:** each reads as one timber from foot to top. At high it showed a faint break in shade at each height where a build stage starts. The geometry was continuous; the tar shader gave each coat piece the tone of the course its foot stands on (now: an upright coat face counts from course 0, `src/render/tarcoat.ts`), and the bake shaded each piece without the piece above (now: against the finished series, pulled across the timber only, `CORNER_SERIES` in `tools/blender/ark_build.py`). Only `ark_bay_end` and its low-detail file change. An unfinished corner's top is a few percent darker.
- **Grass:** the tufts shrink into the ground over zoom 0.35 to 0.44 instead of switching off at 0.42 (`GRASS_FADE`, `grassFade`, `ObjectLayer.setGrassFade` in `src/render/objects.ts`). It follows the zoom only: no frame of its own, a still view stays still. Desktop frame time unchanged; no phone was measured.
- **Entrance text** (`note.assumption.entrance`, `needs-check`): the ramp is named only "where it's in a wall" (the lead's reviewer's wording), so the text is true for an entrance in the roof too; the title became "How the entrance looks" / „Wie der Eingang aussieht“. Shape-checked by the reviewer before the push.

**Review:** the `reviewer` agent: merge. Kept open: the shader's test for upright faces also catches the coat's narrow end strips at the entrance (no visible effect).

**Test status:** `npm run gate` passes on the branch (9ee056c) with `main` at 9f1b809 merged: lint, type check, strings, the content check, 2,118 unit tests, the quick campaign, the build, and 1,702 browser tests at the three sizes in English and German. A first run on the old interface at a load of about 60 timed out on four tests of the old play screen's bar, which the merged `main` replaced.

**Pictures:** `docs/checkpoints/2026-12-07-polish-followups/` (with the rebuilt interface's panels on the map).

**Left for Marco** (would change looks he has approved): the very dark shade at medium and high; the pine-like trees' smooth leaf blobs; mud houses close in tone to their yards; the home's yard things not drawn.

## 2026-12-07 · Morning: step 11b, the interface's follow-up; the how-to-play guide (decision 122)

Two small pull requests, both merged unattended (decision 119) after review and CI on their exact heads.

**Step 11b (pull request 48)**, from the notes the interface's two reviewers left:

- A Bible reference never breaks in the middle of a line, in either language, on any screen. The content texts are unchanged: each reference is kept whole where it is drawn (`src/ui/references.ts`); a reference inside a link is left as it is.
- The restore dialog opens with the newest year in view and in focus.
- The stock hint sets its two lines apart: the shortfall in normal weight, the next step bold with a small arrow from the game's own icon family.
- The selected member's header stays in place while the list scrolls, and a row the keyboard focuses is never under it.
- Tests: the badge is checked against each portrait's chin, pinned to the picture's checksum, so a re-rendered portrait fails until it is measured again; the check against broken words also covers the report, the title, the menu, the skills view and the notes.
- Review: the `reviewer` agent, three passes. The first found lint failing on the branch though the builder had reported it passing; since then a builder's report names the commit each check ran on.
- Test status: lint, type check, strings and 2,117 unit tests locally on the merged head; the builder's browser run on the commit before the last corrections passed (1,231 tests); CI ran the whole gate on the exact head (R34's reading: the machine was overloaded).

**The how-to-play guide (pull request 49)**: `docs/how-to-play.md` and `docs/how-to-play.de.md`, about 1,800 words each, with five pictures per language under `docs/checkpoints/how-to-play/`; the README links to both. Written for a reader who has never finished a game of this genre: what is on the screen, what a season is, the first season step by step, the first two years as a walkthrough, and a table for when you're stuck.

- It gives no value of the commanded design and ranks no option, tells no verse, and treats neither the worship evening nor the warning as a tactic or a quota.
- The walkthrough was played: its plans for the first two years were run through the simulation with five seeds (1, 2, 3, 7, 42). Every order was accepted when the guide gives it, no season failed, Felling craft was learned in Fallow of year 1 and Carpentry at the end of Sowing in year 2. What differs by seed (the answer to a warning visit, a disagreement in the family) the guide does not promise.
- Review: the `reviewer` agent, three passes on the finished version; five statements were wrong about the interface as merged and were corrected.
- Open, for Marco: whether the game itself should show the guide or link to it; and one thing the review saw on the screen itself: the six stocks in the strip show a picture and a number but no name on any screen until one is tapped.

## 2026-12-07 · Night: step 13c, the ark's polish

The third batch of Marco's polish pass on the map (decisions 133 to 136), the ark part of decision 134, from the same session as 13a and 13b (noahs-ark-da); pull request 45, merged on 2026-12-07 after the lead's reviewer had read its three notes texts once more (merge; no blocker) and CI was green on its exact head (e1f275a). Done unattended after Marco's good night (decision 141): nothing that needs his word was decided; the readings are listed below for his review. No change to `src/sim`.

**What changed**

- **Blocks under the hull:** squat hewn timbers, two a bay along each long side and under the corners and end walls, from the first frame stage on; nothing laid across them.
- **Corner timbers:** a heavy square timber at each corner, rising with the planking and stopping at the wall's top (no T); coated whole or not at all at every stage.
- **Roof lip:** the roof reaches 0.12 m out over the light gap with a board along its edge, its underside tarred. A first try at 0.25 m hid the window at the middle zoom; the window (Genesis 6:16, decisions 87 and 134) reads again as a continuous light line at every zoom, on desktop and phone, at high and low.
- **Entrance and ramp:** heavier jambs on the ground with the lintel resting on them, flush; the earth ramp gets thicker planks along its slope and a timber along each edge.
- **Tar coat** (`src/render/tarcoat.ts`, medium and high): seams along the courses and at the planks' real joints, joints drawn into the low-detail bands (step 3/7 of a plank, clear for five courses), a tone (±15 %) and a dull gloss per plank, brush strokes; detail fades by pixel size. Low is unchanged.
- **Plank joints and tones:** joints are staggered by a seeded search (no joint within 1.85, 1.85, 0.93 and 0.93 m of a joint one to four courses below; before, every other course had a joint in the same place). To make plank lengths work, the bays are now mirrored east of the entrance's bay instead of every other middle bay, with a `_seam` variant where the two kinds meet; planks up to one bay long, up to 13 m at that seam. A plank over a bay border keeps one tone and one baked shade on both sides, so no line of tone or shade runs up the hull at a border.
- **Coat front:** while the outer coat is laid, neighbouring courses end at most 6.6 m apart (before up to about 15 m).
- **Shape fixes:** the staging's work ramps had poles under the middle of their slope (a T from the side): now carried at their ends only (the check `docs/progress.md` listed for 13c). Two stall partitions stood in the entrance's opening and read as dark teeth: moved, so the middle bays have one partition fewer per side.
- **Bare timber:** `wood_adzed` had no tile size and was drawn at 1.5 m per tile instead of 1.01 m; the adze marks are finer at every level.
- **Notes view** (all `needs-check`, shape-checked by the reviewer before the push): new `note.assumption.ark_details` (the corner timbers and the blocks); `note.assumption.roof_window` names the roof's edge over the gap; `note.assumption.entrance` names the timber frame and the ramp of earth and timber. `docs/tier1-rules.md` section 17, items 25 and 37.

**Size and speed:** the ark's triangles 66,874 → 60,874 at full detail (limit 70,000), 6,484 → 6,546 at low (limit 7,000); ark files 2.11 MB; assets 24.4 of 32 MiB. On a desktop the tar coat costs about 2 % of frame time at high and nothing at low. No phone was measured.

**Review:** the `reviewer` agent, four passes: merge, after tests for the new joint rule, the doorway and the ramps; a tone step and then a light column of baked shade at the bay borders that the mirroring had brought (both fixed, each with a test that fails on the old models); a stricter border test; a garbled sentence in `docs/development.md`. The notes texts had two shape checks before any push.

**Test status:** `npm run gate` passes on the branch (2ced630) with `main` at ed05c90 merged: lint, type check, strings, the content check, 2,082 unit tests, the quick campaign, the build, and 1,463 browser tests at the three sizes in English and German. After the checkpoint and `main` 87f7a75 (one audio test file) were merged, lint, the type check and 2,083 unit tests pass on e1f275a. Two full asset builds give the same files byte for byte.

**Pictures:** `docs/checkpoints/2026-12-07-polish-ark/`. Before/after page for Marco: https://claude.ai/artifact/YETD4YnzqJTGHpQBnP5bNj

**That session's readings in this step, for Marco's review**

- The roof's lip is 0.12 m, shorter than the brief's picture, so that the commanded window still reads.
- The bays are mirrored east of the entrance instead of every other one; the middle bays have one stall partition fewer per side (their number and layout is already a game assumption).
- The low-detail walls are up to 12 % darker than before, because they now carry the shade under each course's lip as the full-detail walls do.
- The tar coat's surface is off at low (about 0.5 ms of 4.7 on a close view); one condition in `src/render/ark.ts` turns it on.
- The hull reads mid-brown in the game rather than near-black: the palette's tar tone, unchanged.
- Period details the sources don't give, all labelled game assumptions: hewn blocks under the hull, a lintel on its jambs, a board at the roof's edge, corner posts outside the planking, plank joints midway between uprights, planks up to 13 m.

**Open, for later steps**

- The corner timber shows a faint break in shade, and a slight jog, at each height where a build stage starts.
- `note.assumption.entrance` tells a frame and a ramp; an entrance placed in the roof has neither (the old text had the same gap).
- In a mirrored bay the decks and the roof go on east half first, so east of the entrance the deck steps show east halves (older than this step).
- `garment` has no tile size in `src/render/assets.ts` either (the README and `preview.py` disagree on it).

## 2026-12-07 · Night: step 11, the interface rebuilt round the map (decisions 96, 99, 104, 106, 107)

Pull request 42, merged unattended under decision 119 after the gate, two reviewers and CI on its exact head (e980c27). No change to `src/sim` rules; the one addition there is read-only (`orderOutlook`, what an order gives and takes).

**What the player sees**

- The map fills the screen. A strip at the top shows the six stocks with their own pictures, the year with the turn of the year, and the unity word with its hint. Round buttons with names: design, skills, notes, earlier years, menu.
- Two cards: what is being built (an ark that fills with planks; only a dashed footprint while the hull is not set) and what is being learned.
- The family as eight portrait tiles, rendered from the approved figures (`assets/textures/portraits/`), each with its order's sign at the corner, clear of the face.
- A panel for whoever is selected: each possible order says what it gives and takes, from the simulation's own outlook; a refused order says why, and a short stock is named with the true next step.
- "This season": the form of the evening, rest days, the skill in focus, "Same orders as last season".
- One round button ends the season. Its label is a state (members without orders, design not set, no worship evening planned), and whenever something is open a press asks first and offers the way to it.
- The design screen, the skills view, the title with a picture drawn in code, the notes, the menu, the closing, a failed season and the restore dialog in the same frames. Instruction panels and the commission stay plain, straight and calm.
- All movement is inside `prefers-reduced-motion: no-preference`. No word is broken in a short line.

**Rules held to:** unity only as a word; no count of worship evenings, prayers or warnings and nothing that reads as a score; no option on the design screen marked; no ring round a head, no cross shapes (the restore dialog's years are laid like bricks so that no four corners meet), no glow; every visible line a key, in English and German; no rule computed in the interface.

**Review:** two `reviewer` agents (what the player sees and reads; code and tests), three rounds each: merge. One of them compared every assertion of the old play-screen tests with the rewritten ones; the layout check is as strict as before, with one stated allowance.

**Test status:** `npm run gate` passed locally on 6288b30 (2,005 unit and 1,702 browser tests at the three sizes in English and German). The merged head added a merge of `main`; lint, the type check, strings and 2,094 unit tests passed on it locally, and CI ran the whole gate on e980c27: green, in 85 of the 90 minutes then allowed (see "CI" below).

**Known limits, from the reviews**

- The layout check lets a `.frame` overflow by its own rim, up to 10 px; everything else is as strict as on the old screen.
- The check against broken words covered short lines on the play screen only (widened in the follow-up, step 11b).
- The long press is tested with real touch events at one size only.
- The three places a first-time player is most likely to stall, by the reviewer's reading: on a phone the pictures in the strip have no names until they are tapped or held; in the first season the design comes first and the orders second, and nothing but the end button's question says so; the skill in focus is learned by doing the work that belongs to it, which the card does not say. The how-to-play guide (decision 122) takes all three up; the screen itself does not yet.

**CI and publishing:** with about 1,700 browser tests one run now takes up to an hour and a half. `main`'s own run on this merge (d519378) was cancelled at the 90-minute limit with no failure, so the interface was not published by it. The limit against a hung run was raised from 90 to 180 minutes (pull request 46; a limit, not a check), and the next run on `main` (9f1b809, 77 minutes) published the interface together with the ark's polish and the how-to-play guide on 2026-12-07 at 04:33 UTC.

**CI in parts, tried and not merged:** a split of the workflow (one job for the checks, five for the browser tests, a job named `gate` that is green only if all succeeded and all built identical files) ran once as draft pull request 50: 26 minutes in all, the slowest browser job 26 and the checks 5. It waits for Marco's word, because `CLAUDE.md` says the checks pass "in one run of `npm run gate`" (R28 below).

**Pictures:** `docs/checkpoints/2026-12-07-interface/`.

**The lead's readings in this step, for Marco's review**

| # | What came up | What was done | Where to look |
| --- | --- | --- | --- |
| R25 | Where a word may be broken at a line's end | Never in a short line (a button, a label, a card, a tile, a heading): the tests fail on a hyphen there. In long reading text (the notes, an event's text) the browser may hyphenate, in the language of the text | `tests/e2e/hud-helpers.ts`, `src/ui/play/play.css` |
| R26 | CI's limit of 90 minutes was nearly reached by a run in which every test passed | Raised to 180 minutes (pull request 46, reviewed: the limit guards against a hung run and is not a check; each browser test keeps its own time limit). A split of the browser tests over several jobs is on trial in draft pull request 50 (R28) | `.github/workflows/ci.yml` |
| R27 | In reports to Marco during the night the lead called the skills view "Know-how" | Wrong: on the screen it is "Skills", German „Fertigkeiten“. Nothing in the game was affected; the how-to-play guide follows the screen | `src/lang/en/ui.json` |
| R28 | Whether CI may run the gate in parts | Not decided by the lead. Built, reviewed twice as by an adversary and tried once (pull request 50, draft). What it gives: every command of `npm run gate` once on the same commit, and a published site that is the build the checks saw. What it does not give: one process on one machine, so a fault that shows only when the whole browser suite runs together would not show; and CI's list is kept equal to the gate's by a unit test, not by the command itself. The lead's recommendation: take it, and keep `npm run gate` in one local run for every step, as the rule says | Pull request 50, `tests/unit/ci-workflow.test.ts` (on the draft branch only) |


## 2026-12-06 · Night: the herds move (the living map, phase 0; decisions 124 to 132)

**In this step** (`step/14-herds`)

- At each settlement that has a pen, two or three sheep or goats stand, lower their heads, eat, and now and then walk a few steps, inside the pen and clear of its stones and of one another. A cow, a bull and a billy goat graze on open ground beside the pens, near the herder. All six animal models appear.
- The herder walks beside the pen and no longer on its wall; the family's placing keeps clear of the cattle.
- The same gates as the figures: the map draws only while a herd in view moves (about 20 frames a second then, none otherwise); nothing moves for reduced motion, `?still=1`, a hidden page, the planning view or a software renderer; at most 4, 8 or 12 animals move at once at the low, medium and high level.
- The six still animal models (about 606 KB) are no longer loaded. Their files and the code that placed and drew them are removed in a follow-up, after the other session's batch that holds `src/art/placement.ts`.

**What the review found, and what was done**

- **Horns made a cross on every turn.** A horned animal that turned round passed through facing away from the camera (horns as a bar across the upright body) or towards it with its head low (horns across the face), for about half a second every few seconds. The unit test meant to prevent it had skipped the turning frames. Horned animals now never turn round: they drift a few steps one way over minutes and stay side-on, at least 40° off the north–south axis, and the test checks every tenth of a second with no exemption.
- Hooves slid while an animal pivoted, feet slid at the start and end of a walk, and an animal could be frozen in the middle of a step. Turns now step, walks start and end planted, and an animal finishes its step before it holds.

**The lead's readings in this step, for Marco's review**

| # | What came up | What was done | Where to look |
| --- | --- | --- | --- |
| R21 | No browser test can see a herd move: the tests run on a software renderer, where herds hold still by design | Movement was checked by filming a build with a graphics card, twice by the reviewer (about 1,150 frames the second time), and the timetable is checked by unit tests. A change to the herds' movement needs filming again | `tests/unit/art/herds.test.ts`, this entry |
| R22 | Cattle are too long for the pens | They graze outside, beside the pen and the herder, so that the cattle Marco chose are seen | `src/art/cattle.ts` |
| R23 | R19 named the wrong place | The family's home never had a pen or animals; the cow across a wall was at a settlement's pen. Corrected with this step | `src/art/herds.ts` |
| R24 | In the midgame the billy goat at one settlement stands in the mist's edge and is not drawn there | Left: it is drawn once the land round it is explored. The switch between a resting movement and the walk has no blend; no snap was seen in the films, but a start from eating was not caught on film | `docs/checkpoints/2026-12-06-herds/` |

**Test status:** the builder's whole gate passed before `main` was merged in (1,966 unit and 1,460 browser tests); after the merge lint, type check, 1,975 unit tests, the asset check and the map's browser specs; CI ran the whole gate on the pull request's head.

## 2026-12-06 · Evening: step 13b, the map's polish in the models

The second batch of Marco's polish pass on the map (decisions 133 to 136), from the same session as 13a (noahs-ark-da); pull request 38. No change to `src/sim` or `src/lang`. Where the animals and the herder stand was left to the lead's herds step, as agreed; 13b changed only the pen's model and kept its footprint and inner radius.

**What changed**

- **Houses:** each house has its own finish (pale ochre plaster, whitewash, warm limewash or plain mud), with patches of fresh and older plaster and walls lighter higher up, so the houses part from the yards. Stone feet are two courses of single, slightly tilted flat stones with staggered joints, on the front and sides (houses are turned at most about 26° and the camera never turns, so their backs are never seen); no joint lines up with one in the course below. Contact shading is stronger at wall feet, courtyard corners, under lintels and stairs. Four new tones in `tools/blender/palette.py`, all in the earth family.
- **Tents:** a deep charcoal-brown goat-hair cloth woven in strips, folds where the cloth sags, a lift over every pole, side cloths hanging in waves, ropes on both long sides fanning out from the cloth's edge so that no rope crosses a pole or another rope; the end poles stand under the cloth's corners.
- **Market awnings:** thicker posts at the corners only, cloth sagging deeper with a loose drape on three sides, nothing under its middle.
- **The pen:** three rough courses of stones on both faces and paler capstones; outline, thickness and inner radius as before (within 1 cm), the top 4 cm lower.
- **Ground cover** (`coverAt` in `src/art/placement.ts`, models from the new `tools/blender/models_plants.py`, cards painted by `textures.py`): grass tufts and low scrub on open land in place of the faceted shrubs, ferns, mossy rocks and broken old stumps on the forest floor, reed clumps and pebbles at the river; the river's banks are darker and wetter, with a fringe of damp grass. Grass is drawn only close up (to zoom 0.42); the low level draws less of all of it (`Quality.groundCover`).
- **Cypresses:** a broken, tufted outline closed at the top, with no smooth core showing, and about half the lean.
- **The low quality level** (what phones get): the sun was never placed there, because only the shadow fit placed it and the low level has no shadow map, so it shone straight down and every wall took the same light. It now stands in the south-east at every level; at low, sunlit walls are about 2.2 times as light as walls turned away (before: about the same), and the finished hull shows its plank courses instead of a dark slab. Medium and high are unchanged (the high pictures are byte-identical).
- `tools/blender/preview.py -- --each` renders each model from the side and from behind as well, and every changed model was looked at from all sides.

**Size and speed:** assets 23.6 → 24.4 of 32 MiB. On a desktop, frame time at high is unchanged within noise, at low at most about 10% higher; objects on the whole map at high 10,473 → 15,404. No phone was measured.

**Review:** the `reviewer` agent's verdict was merge, with points fixed before the merge: an old stump whose roots could stand left and right of its trunk as a ⊥; reed leaves crossing at about 80°; a tent's end pole under an overhanging cloth tip; stone joints that could line up across courses; the grass picked by the manifest's order; three stale comments.

**Test status:** `npm run gate` passes on the branch (89a099d) with `main` at 49d5499 merged: lint, type check, strings, the content check, 1,956 unit tests, the quick campaign, the build, and 1,462 browser tests at the three sizes in English and German. A full asset build reproduces every committed model byte for byte.

**Pictures:** `docs/checkpoints/2026-12-06-polish-models/` (the same map, home and low-level views as 13a's `polish-after`, plus close views of plain, forest, hill and river) and `docs/checkpoints/2026-12-06-polish-models-before/` (those close views on 13a's branch). Before/after page for Marco: https://claude.ai/artifact/N4GUgDjH8uZPHYEWQMq8pX

**That session's readings in this step, for Marco's review**

- `GRASS_LIGHT` 1.45 and `SCRUB_LIGHT` 1.7 (`src/render/objects.ts`) lift the recoloured palette tones of the cards, because cards are lit more weakly than the terrain's shader lights the ground; the trees already have such lifts (1.15 and 1.5). The review read this as within the palette rule.
- The plants are generic forms (grass, low evergreen scrub, a fern, reeds), named as no species; like the conifers' habits, a part of the map made up for the game.
- The tents were lightened as the brief asked (near-black to charcoal brown); in the game they read mid-brown, while `docs/history-notes.md` describes dark goat-hair cloth. Marco to judge in the live game.

**Open, for later steps**

- At medium and high, faces turned away from the sun are nearly black (the environment light adds little), and they darken when the sky's picture arrives; the fade test measures light by a sum that does not see it.
- The model colours still live in `tools/blender/palette.py`, apart from `src/art/palette.ts` (older than this step; `docs/development.md` names it).
- The home's yard things (oven, grinding stone) are not drawn in the game: to be looked at.
- The still animals that `settlementLayout` places are no longer drawn once the herds step is merged; the lead removes that placing in a follow-up.
- Grass is switched on and off at zoom 0.42 without a fade, as the trees switch their level of detail.
- Most mud houses are still close in tone to the yards; the plastered ones stand out.
- The pine-like trees still show smooth leaf blobs close up; only the cypresses were in this batch.

## 2026-12-06 · Afternoon: step 13a, the map's polish drawn in code

Marco gave a brief for a polish pass on the map with no change to the simulation (decisions 133 to 136), to another session (noahs-ark-da); this entry is that session's. It runs in four batches: pictures from `main`; 13a, everything drawn in code (`src/render`, `src/art`); 13b, the models, after the herds and the portraits are merged; 13c, the ark. This entry is 13a, pull request 35. Worker poses at the ark are left to the living world (decision 135).

**What changed**

- **Light:** a warm morning sun, a little lower (about 38°, still in the south-east, so every shadow falls north-west and the hull's shadow stays off the home's yard), and a cool shade. Sun and shade at medium and high now differ about twofold in brightness on ground and walls, where before they differed by 1.3 to 1.6; the whole picture is as bright as before. Shadow softness and bias follow the shadow texel at the current zoom, so close up, jars, doorways, stairs and people cast clean shadows (the old fixed bias of about 40 cm ate most of them).
- **Contact shadows** under every person and today's animals, at every quality level (`src/render/contact.ts`): a soft filled disc flat on the ground, never a ring.
- **Mist** over unexplored land in a warm cloud tone with broad still banks; it no longer reads as a lake. The river fades out under the mist, and things that stood in the mist after "Earlier years" hid a neighbour are placed again; nobody stands or walks in the mist's spill (two people at one settlement are left out in three fixtures).
- **Region borders:** a feathered wash, strongest at the outline, and a thinner line. Threatened: one light dash in the middle of each edge, gaps at the corners; unsafe: a solid dark line and a darker inside; one rule in `src/art/rims.ts`, and the planning view draws the rims itself at 3 CSS px, so the two states differ in pattern and lightness at every zoom.
- **Building ground:** one organic, wandering edge with worn grass and tufts, worn work tracks that part as forks, and wood chips near the hewing. Trodden earth is kept under every hull design and round every piece of the work (tested in every fixture and for every length and width).
- **Fields:** wandering plot edges, rows that rise and fall clump by clump with small gaps, still parallel, kept out of the mist's spill.
- **The coat's front:** while the outer coat is laid, each plank course ends its coat at one of its own joints, never where either course below ended; no line runs across courses.

**Marco approved the after-pictures** (decision 137).

**Review:** verdict merge, with five points, all fixed before the merge: the threatened dashes too faint and the unsafe inside too light; the coat front not yet seen in a picture (now `docs/checkpoints/2026-12-06-coat-front/`); a height check moved inward needlessly (back at 0.06); the longest hull's west end partly on grass; straight stretches in the building ground's edge.

**Test status:** `npm run gate` passes on the branch with `main` at 664eeda merged: lint, type check, strings, the content check, 1,722 unit tests, the quick campaign, the build, and 1,459 browser tests at the three sizes in English and German.

**Pictures:** `docs/checkpoints/2026-12-06-polish-before/` (from `main`), `docs/checkpoints/2026-12-06-polish-after/`, `docs/checkpoints/2026-12-06-coat-front/`. Before/after page for Marco: https://claude.ai/artifact/6ZmzmjWivDQ83KFCbh4hBX

**That session's readings in this step, for Marco's review**

- The test that the building ground is trodden across the footprint samples 0.34 in from the levelled rectangle, because the edge wanders; stricter tests were added (every hull design, and every piece of the work).
- The building ground's wandering edge may reach 0.14 beyond the levelled rectangle's south side (its own feathered margin), where a test allowed 0.12.
- The planning view's rims leave gaps where a worn path crosses, as the 3D map's rims do, though the planning view draws no paths.

**Open, for later steps**

- The planning view's flat painting (`src/art/painter.ts`) still draws land beyond the map's rim and a faint trace of the river at the mist's thin edge.
- At the low level the low-detail models of the dwellings and of the hull do not seem to take the sun, so their walls facing the camera read as shade: to be looked at with the models in 13b.
- The herder at a settlement stands on the pen's wall, and one cow at the home's pen stands across its wall (R19): with the pens in 13b.
- The work ramp at the ark has a post under its slope: to be checked for a T shape in 13c. (Done in 13c: the ramps are carried at their ends only.)
- Before the sky's picture has loaded, medium and high are lit as low; when it arrives, the shade deepens over 0.6 s (allowed: no step, over more than 0.4 s).

## 2026-12-06 · Afternoon: the figures' heads, and portraits for the interface (decisions 117 and 118)

Marco noticed brown bits beside Noah's white hair: the ends of a head band, which read as stubs or small horns. He chose to remove the band (decision 118). The figures themselves stay as approved (decision 117; two trials of new bodies and heads were put aside and nothing of them is in the game).

**In this step** (`step/11-portraits`)

- **The band is gone** from the four men who wore it: Noah, Japheth, the smith and one village man.
- **Every head was looked at again,** as the decision asks, and three faults of modelling were corrected on all 21 figures: hair that stood out over the ears as pointed tufts now lies flat, and the ears lie closer to the head; the open, flaring neck under the chin, which left thin strips of skin down to the collar, is one plain neck into the collar; under a veil the hair lies flat, so nothing comes through the cloth.
- **Eight portraits of the family** (`assets/textures/portraits/`, 256 px, 20 KB in all), rendered from the figures by `tools/blender/portraits.py`, for the tiles of the rebuilt interface. They are not used yet.
- All 42 figure files changed (21 figures, full and low detail); nothing else. Triangle counts went down.

**The lead's readings in this step, for Marco's review**

| # | What came up | What was done | Where to look |
| --- | --- | --- | --- |
| R13 | Decision 118 names the band; the check of every head found more | The tufts over the ears, the necks and the hair under the veils were corrected on every figure, because each read as something sticking out of a head. This changes heads approved by decision 83 beyond the band; the outline of hair, head cloths and veils is otherwise as approved | `tools/blender/models_figures.py` (`fit_head`) |
| R14 | The three Nephilim, seen close up from behind | Their neck sits a little wider than the head and makes a small ledge. Two tries to close it opened something else, so it stays. At the game's sizes and from the game's camera it cannot be seen | the same |
| R15 | How this step was checked | Three times a correction broke something beside it that the art agent's own sheets did not show. The reviewer rendered all 21 heads itself from seven angles beside `main` each time; the state merged is the one it found clean | `docs/progress.md`, this entry |

**Test status:** lint, type check, the asset check and 1,630 unit tests passed on the branch; CI ran the whole gate on the pull request's head (pull request 30, merged).

## 2026-12-06 · Afternoon: the skill in focus carries over (decision 123)

Until now each new season's plan started with no skill in focus, so a player who did not set it again learned nothing that season. The writer of the how-to-play guide found it; Marco decided that it carries over.

**In this step** (`step/12-focus-keeps`)

- A new season's plan keeps last season's skill in focus until it is learned or the player changes it (`seasonPlan` in `src/sim`). A skill learned in the season just ended is dropped and no other is picked for the player. The worship evening is still chosen each season; rest days stay on (decision 89).
- Saves stay at format 5: the plan record written after each season already holds the focus.
- The season's resolution is untouched; the 40-campaign baseline is identical.
- `docs/tier1-rules.md` sections 4 and 6 and `docs/development.md` say the new rule.

**The lead's reading in this step, for Marco's review**

| # | What came up | What was done | Where to look |
| --- | --- | --- | --- |
| R16 | A return to an earlier year | The plan of that year starts with the focus it had, by the same rule. Marco's words covered the next season; this follows from them and is labelled as a reading in the rules | `src/app/controller/controller.ts`, `docs/tier1-rules.md` section 4 |

**Test status:** lint, type check and the quick campaign passed on the branch, with the unit tests of the change (77 in the five files it touches); CI ran the whole gate on the pull request's head (pull request 31, merged).

## 2026-12-06 · Afternoon: steps 6b and 6c, the sound engine's transitions and its readiness for recordings

Two batches from the music session, both of things a player cannot hear by themselves: the interface still does not call the engine. The wiring is the next sound step (decision 120).

**Step 6b** (pull request 27): one piece gives way to the next with a fade and a breath, never a crossfade; `stopMusic` with a fade of at most ten seconds; a piece in between (`playInterlude`), after which the music goes on; the level of single parts per piece (`setPart`).

**Step 6c, the engine** (pull request 34)

- `hold()` and `release()`: the silence under an instruction panel, after which the piece goes on from the bar it had reached (decision 93). They are counted, so panels that overlap need no bookkeeping.
- `playRotation`: a list of pieces with a silence between them, which remembers what was heard.
- `playInterlude(id, { loop: true })`: a looped piece in between, after which the music goes on at its bar.
- The music has a bus of its own in the mixer, so an effect on the music never touches interface sounds or ambience.
- `useRecorded`, `prepare`, `recorded`: the rule for recorded instruments (decision 115). A piece whose recordings are ready is played by them; one that comes without warning waits about a second and a half and is otherwise played by the synthesized instruments to its end; after three pieces in a row that could not be made ready the session stays synthesized. Nothing is handed in yet, so every piece is synthesized, and `src/audio` makes no request and unpacks nothing.
- Nothing audible changed: the seven pieces render the same length and within one 16-bit step. One difference in timing: a piece in between asked for before any music has sounded begins at once.

**Test status:** one run of `npm run gate` on the branch's head by the music session (1,805 unit tests, 1,459 browser tests), two passes of its reviewer (no blocker in the second; 51 of 53 deliberate faults caught by a test), and CI on the pull request's head.

**Still waiting for Marco's ear, uncommitted in the music session's worktree:** seven building pieces, the opening, two quiet pieces, the piece for the finished ark, the short sounds and the ambience; and which pieces carry the heavier drums of version C.

## 2026-12-06 · Afternoon: the living world, planned (decisions 124 to 132)

Marco asked for a living map with the game staying turn-based. Nothing is built yet. A survey of the code on 2026-12-06 found what exists and what is missing; the phases below were put to him and he chose all of them, each published when green.

**What exists:** the eight figures with looping movements (stand, walk, carry with a sack, fell with an axe, hew with an adze, stoop, two ways of sitting), placed from the last report (`src/art/family.ts`); work spots on the building ground (`src/art/ark.ts`); a path network from home to nearby fields, the ark, the nearest forest and a ford (`src/art/features.ts`); forest piles that follow the view; frames drawn on demand at 30 a second (20 at the low level) and stopped for reduced motion, `?still=1`, a hidden page, the planning view and a software renderer (`src/render/index.ts`).

**What is missing:** walking between hexes; a playback sequencer; movements for joining, coating and stirring tar; a sledge, a dragged log, a shouldered beam, a boiling place at the tar pits; piles at the building ground that follow the stocks; the report's hex for site and home work and the way between two places (read-only additions, decision 131); work sounds on `main`.

| Phase | What the player sees | Order |
| --- | --- | --- |
| 0 | Herds graze and walk at the settlements | With the animals' step (already planned) |
| 1 | Each member works at the place ordered, as soon as the order is given; piles at the ark follow the stocks; the family sits together at home for rest and worship | After the rebuilt interface and the herds |
| 2 | Members walk the worn paths to their places and back; logs dragged, beams shouldered, a sledge once learned | After 1 |
| 3 | Ending a season plays its work in about eight seconds, then the report; skippable; a setting | After 2 |
| 4 | Axe, adze and mallet blows follow the figures | When the music session's work sounds are on `main` |

**Held to, beyond CONTRIBUTING's existing rules:** a playback is computed by a pure function from the view before, the report and the view after, so it is tested without a graphics card; browser tests never wait for it; a phone that cannot keep 20 frames a second skips it by itself.

## 2026-12-06 · Midday: step 10, recordings for music and ambient sound (decisions 110 to 121)

Marco decided that recorded instruments may replace synthesized ones, and, asked how far that goes, answered "Music and ambient sound". He accepted version C of the recorded music in the session that ran the listening test. Step 10 (`step/10-recordings-rule`) changes the rule and the check; it adds no audio file.

**In this step**

- **The rule:** `CONTRIBUTING.md` section 4 (Assets, Every asset is on record, Music, Narration) and `AGENTS.md`. Instrument and choir samples and ambient recordings under CC0 or CC BY 4.0 may ship, each on record. Every other audio file stays refused, as before.
- **The asset check** follows the rule exactly as far as it goes: an audio file passes only under `assets/audio/` (`samples/<instrument>/`, `ambience/<name>/`, `narration/<lang>/`), with one manifest entry per file, of a kind that matches its folder, under a licence its kind allows. A CC BY file of any kind needs title, author, source, licence page and whether it was changed; `docs/assets.md` has a Credits section generated from that.
- **Documents and agent briefs** that still said no audio file ships are corrected (`docs/rules-extract.md` V15, `docs/development.md`, `README.md`, three files in `.claude/agents/`).

**The lead's readings in this step, for Marco's review**

| # | What came up | What was done | Where to look |
| --- | --- | --- | --- |
| R8 | How far "recorded instruments" and "ambient sound" go | Read narrowly: single notes and strokes recorded by others, never a recording of a finished piece of music; effects (tool blows, interface sounds) stay synthesized; synthesized instruments stay as the fallback; an ambient recording carries no speech that can be understood, no music, no modern sound, no rain. The check refuses a sample marked as our own | `CONTRIBUTING.md` section 4, decision 110 |
| R9 | Scarce memory, and what is not built yet | Marco chose the full set, unpacked piece by piece, with a fallback to synthesized music (decision 115), and 40 MiB for audio beside 32 MiB for everything else (decisions 121 and 133); both limits are in the asset check. The fallback is read as four parts: phones synthesized, a device reporting little memory synthesized, a piece not unpacked in time played synthesized, a switch on the title that the game turns off after a forced reload. None of the fallback is built, and no recording is in the repository | decisions 112 to 115, 121, 133 |
| R10 | A narration clip's licence in the manifest (decision 72 does not say) | Recorded as our own, with the text-to-speech model named as what it was built on. Nothing in the check records whether Marco has cleared a clip by ear | `tools/asset-check/check.ts` |
| R11 | `CONTRIBUTING.md` section 1 said "Everything is drawn and synthesized in code", untrue since assets were allowed on 2026-12-05 | Reworded to what is true. Because the line stands in the section on jw.org's terms of use, the terms page was read again on 2026-12-06: what the section says of it still holds. One point for Marco: the page read today speaks of "this website" and does not name subdomains; the section keeps treating wol.jw.org as covered, which is the cautious reading | `CONTRIBUTING.md` section 1 |
| R12 | The concept document (line 161) still says Web Audio synthesis only | Not edited: it is Marco's document. Decisions 110 and 111 are what holds | `docs/`, the concept |

**Test status of step 10**

- Lint, type check, strings, the content check, the unit tests (1,685 at the time), the quick campaign, both builds and the asset check passed in the branch's gate run of 2026-12-06.
- That run was not green: of 1,459 browser tests one failed, `closing.spec.ts:109` in the `desktop-narrow` project. The same test failed two other gate runs that day, each on a machine loaded by several test runs at once, and on `main` too.
- **The lead misread the cause at first.** He took it for a fault in the game (the closing placing the camera before the map is ready) and told Marco so. An agent reproduced the failure with logging and showed otherwise: the camera is on the ark every time; one measurement of where the ark is on screen takes about ten seconds on a loaded machine, and the test's 3 s poll cannot tell that from a camera in the wrong place. The test is corrected in its own pull request (29): it waits for the play screen's mark and measures once. No game code changed.
- That gate run was on commit ee2dcef. The commits after it (the two size limits, the three holes closed in the asset check, records) were checked by lint, the type check, the unit tests (1,711), the asset check and two reviews, not by a second local run of the whole gate: the machine was loaded by several sessions' test runs at once, which is what made the closing test fail.
- The branch is merged only after that correction is on `main` and CI has run the whole gate on its exact head.

**Known limits of the asset check after this step** (found by the reviewer, none of them used by any file in the repository)

- A check of a file's first bytes cannot see what follows them: a sound file's header with other data behind it passes as a sound.
- Each licence text is capped at 64 KiB, but their total is not capped and they count against neither size limit.
- A sound stored in an MP4 container with a general brand is not recognised outside `assets/` under another name.
- To stop a model's data file from being taken for an MP3, an MPEG sound now needs two frame headers in a row: a single frame (under 2 KB, a fraction of a second) and the rare free-format MP3 pass under another name.

**Measured for decision 115** (by the session that prepares the recordings; nothing of it is built into the game yet)

- The set as it would ship: 458 files, 33.23 MiB, at the quality Marco accepted; the audio limit would be 34 MiB.
- Memory once unpacked, per piece: 45 to 143 MB for most; 200 to 225 MB for the three pieces with the full orchestra (intro, finished ark, title theme in the fuller arrangement). Worst pair counted: title theme with intro, about 240 MB. The whole set at once would be 644 MB.
- **One test on a tablet, by Marco, 2026-12-06:** an iPad with model number MNYE3FD/A (probably an iPad Pro 11-inch with an M2 chip; not checked against Apple's list), in the Claude app's web view. The title theme's notes loaded in 1.5 s and unpacked in 0.88 s; the intro was prepared on top (240 MB held) and played; no reload. Limits of the test: one of the strongest iPads, not Safari itself, and without the 3D map on screen. It says little about an iPad with 3 to 4 GB of memory.
- Read from that: tablets get the recordings from the start, with the fallback of decision 115 as their net; phones stay synthesized (decision 113). The same pair is tried again with the map on screen once the recordings are in a build.

## 2026-12-06 · Afternoon: animals that can move (decisions 100, 102 and 105)

Marco allowed models of animals from free packs, chose cattle from a pack with our own sheep and goats, and decided that the pack's own CC0 statement counts although its author's site-wide licence text is stricter.

**In this step** (`step/10-animals`)

- **Cattle** (a cow and a bull) come from a free pack by Quaternius; **sheep and goats** (ewe, lamb, nanny, billy) are built by our own script on the pack's skeleton. Each has a low-detail file. One file of movements serves them all: `walk`, `idle`, `idle_headlow`, `eating`.
- **The six still animals on the map are rebuilt** from the same models, so the herds at the settlements and the pen look a little different from before. Pictures: `docs/checkpoints/2026-12-06-animals/`.
- **The map does not play the movements yet.** The renderer wires the herds in the next step; `docs/development.md` says what it needs.
- **Records:** every file from the pack names its page, author, the CC0 licence and the day it was read, with a note that the author's site-wide text is stricter and that Marco decided the pack's own statement counts. Nothing else from the pack is in the repository (a donkey used for a proposal sheet was taken out again).
- Assets: 23.82 of 25 MiB.

**The lead's readings in this step, for Marco's review**

| # | What came up | What was done | Where to look |
| --- | --- | --- | --- |
| R17 | Seen from straight ahead at eye level, the bull's horns sit level across its face | Left as it is: the game's camera looks from 26° to 90° above the ground and never from there; a reviewer confirmed it from the camera's limits | `src/render/camera.ts` |
| R18 | The sheep's and goats' ears stood out at right angles to the head seen from straight above | Turned back and down, so head and ears make no T from above | `tools/blender/models_animals.py` |
| R19 | In the pen at the home, one cow stands across the pen's wall and two overlap | Not from this step: the placing of the still animals is as before. It goes to the step that makes the herds move | `docs/checkpoints/2026-12-06-animals/` |
| R20 | Nobody could open the pack's page and licence text from here a second time | The art agent read them on the day of download and recorded what it read; the reviewer could not open them. A person should read the asset sources' licences once | `docs/assets.md` |

**Test status:** lint, type check, strings, the content check, 1,646 unit tests, the quick campaign, both builds and the asset check pass. Of 1,459 browser tests 1,456 passed; the 3 that failed are the closing's measurements of the ark, which fail on a loaded machine on `main` too and are corrected in their own pull request. Run alone, that spec passed.

## 2026-12-06 · Morning: step 9, the maintainer's decisions 87 to 109

Marco looked at the published game and decided a number of things in the course of the morning (`docs/decisions.md`, "2026-12-06: the morning after"). Step 9 (`step/09-decisions`) carries those that change the game now.

**In this step**

- **Decision 91, the entrance second.** The design's order is hull, entrance, decks, compartments, coating, window; the frame cannot start until hull and entrance are both set; the door is the stage right after the frame. The ark's models leave the doorway open from the first course of planking. The design screen, the bar, the plan and the forecast name the parts still unset.
- **Decision 90, every stage amount times 1.2.** Careful play now ends about year 40 on 60 seeds (39.7 on average, 38.5 to 42).
- **Decision 89, rest days kept in a new plan.**
- **Saves:** format 5 with a migration from 4. Each stage keeps its built share, checked stays checked, and a campaign that had built past the frame without an entrance gets the entrance as its next stage.
- **Decision 88, the typeface:** Literata and Source Sans 3, bundled as their makers' own files, on record with their licences.
- **A fault found on the way:** at the lowest quality level, which every phone uses, the half-built hull was drawn near black (no sky light on the walls facing the camera, and the far stand-in used closer than the opening view). Corrected, with tests.
- **Notes view:** a new entry on the order of building (`note.assumption.build_order`), `needs-check`; item 36 in the rules' list of game assumptions.
- **Decisions recorded but not built in this step:** 87 (the ark's look approved; the closing not yet), 92 to 95 and 97 (the music: where it plays, silence during instruction panels, sound on, more and longer music with ambient sound, a short opening), 96 and 99 (a look of the period: clay and reed colours and an interface built round the map; a mock is with Marco), 98 and 100 (licences: CC BY and other attribution-only free licences for instrument samples and for models of animals and people; whether samples are used at all is open), 101 (a trial of two figures on a new base body), 102 (animals from a free pack with our own sheep and goats).

**The lead's readings in this step, for Marco's review** (where the work went beyond what he chose)

| # | What came up | What was done | Where to look |
| --- | --- | --- | --- |
| R1 | Which skill the entrance's stage needs, now that it comes before any deck | Kept `joinery`. On 60 seeds the careful player has learned it long before the frame is done, so nobody waits for it | `src/sim/data/stages.ts`, `docs/tier1-rules.md` section 7 |
| R2 | A design changed while its stage is under way | The entrance's place may be changed while the frame is built; the frame keeps every beam. A set part cannot be unset, so a frame that has begun never waits again | `docs/tier1-rules.md` section 8 |
| R3 | An old save that had built past the frame without an entrance | It loads with the entrance as its current stage. Until that is built it holds material in later stages and later parts already checked, which a new campaign can never have | `src/sim/campaign.ts`, `tests/unit/sim/format5.test.ts` |
| R4 | With amounts times 1.2 the commanded ark needs 2,076 beams; the protected forest holds 1,915 logs when full | Still enough, because felled forest grows back to half: the test now counts one regrowth. A player who clears the protected forest early and waits for nothing would run short and has to fell in regions that can turn unsafe. Whether that is wanted is Marco's to say | `tests/unit/sim/map.test.ts`, `docs/tier1-rules.md` |
| R5 | Decision 93 says the instruction panels are read in silence | Read as the whole sound: the ambient sound will stop under an instruction panel too, not only the music | the wiring step, not yet built |
| R6 | "Other free licences with attribution" (decision 100) | Read as: no NonCommercial, NoDerivatives or ShareAlike condition, no custom store licence, nothing that forbids passing the file on in the repository. Each licence other than CC BY is named here the first time it is used | `CONTRIBUTING.md` section 4 |
| R7 | CI on `main` failed after the sound merge (pull request 22) on one test of the closing that timed the camera from before the map's first frame; the merge was not published | The lead's first correction (wait for the first frame counted) did nothing: the reviewer showed that the frame count and the map's ready mark are set in the same frame, and CI had passed by luck. The correction that stands (pull request 26, merged): the play screen sets a mark, `data-ark-framed`, once a frame has been drawn after the camera was put on the ark, and the test waits for that mark and then checks as before. No assertion changed | `src/ui/play/screen.ts`, `tests/e2e/closing.spec.ts` |

**Test status** (the gate on 908bdb9, before two commits that change `docs/` and `CONTRIBUTING.md` only)

- Lint, type check, strings, the content check, the campaign harness, both builds and the asset check pass.
- 1,630 unit tests and 1,459 browser tests pass.

**Pictures:** `docs/checkpoints/2026-12-06-typeface/` and `docs/checkpoints/2026-12-06-rules/` were taken before the fault of the lowest quality level was corrected, so their pictures at the phone's size show the half-built hull near black. They are not taken again: step 11 rebuilds the play screen (decisions 104 and 107) and replaces both sets.

**Found in the last review of this step, not corrected in it** (the reviewer said merge; these go into step 11)

- `src/render/index.ts`: a map that starts at the lowest quality level never loads the sky when the level is raised later. Today only a test hook raises the level; the light itself does not step.
- `src/lang/de/ui.json`, the line for a frame that waits for the design: „Erst dann geht der Bau weiter“ points back to nothing. Step 11 rewrites the place the line stands in.
- The tests that the light never steps measure the model's own number (`data-light`), not pixels.
- `src/ui/play/stage-line.ts`: a stage with no amount shows only its name; no test covers it. Step 11 replaces the stage line.

**Decided later in the morning, recorded with this step, built in later steps:** 103 (the people: correct the trial pair, then switch all), 104 (build the interface round the map), 105 (the animal pack's own CC0 counts), 106 and 107 (the interface more playful; the playful suggestion is built), 108 and 109 (one more round on the trial pair, then: leave the people as they are for now).

## 2026-12-06 · Early morning: step 7 published; step 8, follow-ups

**Published.** Pull request 24 (step 7) was merged after three reviews, a green local gate and a green CI run on its exact head. CI on `main` passed the gate and deployed: the game with the 3D map, the family, the ark and the whole interface is at the published address, in English and German. Sound is not in it.

**Step 8** (`step/08-followups`)

- The plan's two lines on worship and rest (U32) and the bar on one row (U33).
- The second balance pass: `docs/balance/2026-12-06-second-pass.md`. Nothing but the report changed. Careful play finishes on all 60 seeds without a failure, in years 33 to 37; scripted newcomers take 34 to 45.

**For the maintainer, from the balance pass** (nothing was changed for any of these)

- Should a new season's plan start with rest on, or carry the worship evening and rest over from the season before?
- Nothing on screen says that an evening in a different form than the last one does more than the same form again. Should the game say so, and where?
- `REST_NEGLECT` [4, 5, 6] to [5, 6, 7] would end a small free win: skipping rest one season in four finishes about a third of a year sooner.
- All stage amounts times 1.2 would bring careful play to about year 40 and newcomers to 42 to 47. Measured and held back by decision 53.
- A hull set smaller than commanded costs about one season when corrected; one set larger costs about four years, because the material above the commanded amount is lost. Is that difference wanted?
- Delay costs one year per year and no more; violence does not make late play harder. Should it?

## 2026-12-06 · Night: step 7, a campaign playable in the browser

Marco's priority for the night (decision 85): a campaign that can be played in the browser, in English and German. This step joins the work of several branches into one, `step/07-playable`.

**In this step**

- The map in 3D with the family's figures (`step/03b-figures-on-map`, which replaces pull request 18): the ground and relief Marco approved, the home after its detail pass, the family at work and sitting together, the 24 hexes of the ark's footprint as one building ground, a camera that comes about three times closer, people of the settlements busy with daily life, a small market, a few Nephilim figures in threatened and unsafe regions.
- The ark as a kit of build stages at the people's scale (`step/03c-ark-kit`), assembled on the building ground from the design the player has set and from each stage's progress.
- The interface (`step/04g-play-screen`): the title screen and menu with saving and loading, the play screen (top bar, orders by hex or by member, the season plan, the forecast, the report with event texts), the build-design screen, the notes view with the instructions, the skill view, the screens for a failed season, for returning to a year and for the finished ark. German throughout.
- The browser tests' set-up reworked: workers from `TEVAH_E2E_WORKERS`, the heavy map specs in a project of their own, a smoke test for the throttled phone.

**Reviews**

- The interface was reviewed three times by the `reviewer` agent. The first review found one blocker (an untrue warning for threatened regions, U14) and eleven further points; the second no blocker and five small points; the third, of the closing with the finished ark, no blocker and three small points. All are fixed.
- The map branch was reviewed twice by two `reviewer` agents, one for code and tests and one for models, assets and pictures. First round: two blockers in code (a check dropped from four window sizes, U19; the far ark showing commanded values, U20) and one in the asset records (U23), with further points on the Nephilim's tests, unexplored land, the smith's coals, a jar behind a head and two missing notes entries. Second round: one new blocker, from the night's own rework of the tests (the rotate screen's 46 tests ran in no project, because a pattern matched two files); every earlier finding fixed. That blocker is fixed, with a unit test that every spec runs in at least one project.
- The three new notes entries (the building site, the ark's shape, the entrance) were read by the `reviewer` agent for their shape before the push. Nobody but the maintainer can say whether they are true to the sources: they are `needs-check`.

**Test status** (the gate on 9c792c2, 2026-12-06)

- Lint, type check, strings, the content check, the campaign harness, the build of both outputs and the asset check pass.
- 1,260 unit tests and 1,339 browser tests pass, in nine projects.
- The gate now removes both build outputs and builds them fresh before the asset check (a build left from an earlier run had failed it once).

**Checkpoints**

| Checkpoint | State |
| --- | --- |
| 1 The 3D map | Ground and overall look approved (decision 78) |
| 2 Family and ark stages | Figures approved (decision 83). The ark's look approved (decision 87, 2026-12-06). The home scene (U13) and the closing with the finished ark (U24) are not yet approved |
| 3 First full interface layout | Passed on the lead's verdict (U8). Not approved |
| 4 The build-design screen | Passed on the lead's verdict (U7). Not approved |

**Open after this step**

- Sound is not wired in: pull request 22 waits for the music session's commit (U1).
- No browser test walks into a threatened region or through a real design failure; the logic of both has unit tests (U14, U18).
- Under the mist a player cannot tell what an unexplored hex holds, but a path that runs into the mist shows that something lies that way, and the slopes at its edge and the river's course come from the whole map (U26).
- In the half-laid decks thin dark lines meet at a slant (a post and its shadow); there is no plus shape. For a later pass on the kit.
- The lint rule against tests that assert nothing cannot see an assertion hidden in a helper that is not named `expect…`, or a loop over a computed list.
- The interface uses the system's font and plain panels. A look of its own, with bundled fonts, is still to come. The bar wraps to two lines on a desktop screen when the plan is closed.
- The finished ark is a very large dark-brown block with little to break it up; three workers at the wall stand in the same pose.
- Narration clips (decision 72) wait for cleared texts.
- Balance after real play; speed and touch on Marco's iPad, Android tablet and iPhone.
- A person should read the licences on the source pages that `docs/assets.md` links (U23).

## 2026-12-05 · Late evening: saves, figures, the ark's scale, sound

**Merged since the last entry**

- Steps 4a to 4e (pull requests 13, 15, 16, 19, 20): the controller; every id with its text in both languages; saves with a token for the stored text, safe with two tabs, with time limits; the forecast note for warning unprepared.
- Steps 5e and 5f (pull requests 14, 17): texts for decisions 64 to 77.

**In review or in work**

- Step 3 (pull request 18, to be superseded by `step/03b-figures-on-map`): the map in 3D. The review found one blocker, a path crossing a region rim at a right angle; it is being fixed with the figures.
- Step 2f (pull request 21): the map makes room for an ark at the people's scale (decision 79).
- Step 6 (pull request 22): the sound, from the maintainer's own session.
- The family, the people of the settlements and the Nephilim as figures (`step/03-figures`). The family's figures are approved (decision 83); the others were on the same page.
- The ark as a kit of build stages (`step/03c-ark-kit`).
- The build-design screen (`step/04f-design-screen`), blocking checkpoint 4.

**Checkpoints**

| Checkpoint | State |
| --- | --- |
| 1 The 3D map | Ground and overall look approved (decision 78) |
| 2 Family and ark stages | Figures approved (decision 83); the ark's build stages still to come |
| 3 First full interface layout | Not started |
| 4 The build-design screen | Built; German in work; not yet shown |

**Open**

- A notes view entry for rules section 17 item 35 (the building site beside the home), for the `content` agent.
- A campaign carried over from the old map is not told what changed. No save from a published build exists, because no published build could save.
- The largest design on offer needs more timber than the protected regions hold (2,419 against 1,915 logs). It only matters for a design that fails its check anyway.
- Real browser IndexedDB is tested against a stand-in until the first screen uses the controller.

## 2026-12-05 · Step 3: the map in 3D; blocking checkpoint 1 approved for ground and map

**Done**

- The renderer on three.js: camera (wheel, pinch, drag, tap selects), terrain with relief, ground from CC0 texture sets blended by what lies there and by slope, a lower sun with soft shadows, fields with furrows and rows as geometry, forest with two conifer habits and low-detail trees far out, settlements with dwellings, smithy, tents, a pen and animals, the building ground with tools, hex borders, region rims, mist over unexplored land, the flat planning view.
- Models by our own Blender scripts (three passes), `docs/assets.md` with a link to every third-party source.
- The checkpoint tool takes map views for a fixture: `npm run checkpoint -- map --fixture midgame`.

**Checkpoint 1** (pictures: `docs/checkpoints/2026-12-05-map/midgame-{planning,middle,close}-{desktop,tablet,phone-landscape}-en.png`, and `midgame-{settlement,forest-edge,regions}-desktop-en.png`)

- Shown to Marco as a private page on 2026-12-05. His answer (decision 78): the ground and the whole map look fine; the buildings are a bit rough; he wants to see a scene with the family home.
- Not for approval and being corrected: the planning view's unexplored land (a white surface that read as snow).

**Test status**

`npm run gate` passes on `step/03-render`: 1,056 unit tests, the campaign quick check, the asset check, 595 browser tests.

**Next**

- A detail pass on the buildings, the home first.
- The family on the map (figures loaded by the renderer), and the home scene for Marco.
- Review of the branch by the `reviewer` agent, then the merge.

**Open for Marco**

- The family's faces and tones (page shown the same evening).

## 2026-12-05 · Steps 2d and 5d: ridicule once per season; texts for the smith, trade and the family's warning

**Done**

- **Step 5d (pull request 11, merged).** Content round 3: the smith's offer, the wares list, the tool sets, seven notes on game assumptions, the warning by any member. `docs/history-notes.md` D2: what the pictures and captions of the video show. Reviewed before the push; six points corrected.
- **Step 2d.** Decision 60: ridicule after warning weighs once in a season, however many visits met it. Tests for the three gaps the review of step 2c found. The harness has a strategy `many_warn`.
- **Decisions 60 to 63 recorded:** ridicule once per season; the family on a free base body with our own clothing; free animal models allowed; `docs/assets.md` links to every third-party asset.

**Found on the way**

- Members who stored food could carry off what the scripted player had kept back for the smith and the meal; 2 of 13 such seasons ended with the smith unpaid. Fixed in the scripted player; the rules were right.

**What the harness shows (40 seeds)**

| Scripted player | Completed | Years (first, median, last) |
| --- | --- | --- |
| reference | 40 of 40 | 34, 34.5, 37 |
| always_warn (one member every season) | 40 of 40 | 37, 38, 39 |
| many_warn (three members every season) | 23 of 40 | 54 to 75; 17 end on lost unity |

`many_warn` prepares for violence whenever a region is threatened and is then unprepared for ridicule. A probe with the household prepared for ridicule throughout: unity never falls below 88, even with all eight warning every season. So decision 60 does what was intended for a household that prepares; an unprepared one that sends several members every season still loses unity over the years. The rules say so now (section 13), and the plan screen has to show it.

**Test status**

`npm run gate` passes on `step/02d-sim`: 898 unit tests, the campaign quick check, the asset check, 539 browser tests.

**Open for Marco**

- Answered the same evening (decision 64): preparing matters, and the plan screen says so. Decisions 65 to 71 followed: the ark's window, a market at settlements, names in the responses, three text questions and the German title „Familienstudierabend“.
- Still the lead's reading: when both tool sets are in the same condition and only one can be paid, the smith repairs the felling tools (rules section 22).

## 2026-12-05 · Steps 1d, 2b, 2c, 5b and 5c: assets gate, the smith, any member warns, history notes

Five pull requests since step 2, each merged after the local gate, a review by the `reviewer` agent and a green CI run on its head commit.

**Done**

- **Step 1d (pull request 7).** The gate checks assets: every file under `assets/` needs its entry in `assets/manifest.json` with source, author, licence, date and checksum; audio files and remote addresses fail. Lint guards for three.js text, for network calls and for hidden values outside `src/app`.
- **Step 5b (pull request 6).** Content round 2: the fixes from the review of step 5.
- **Step 2b (pull request 8).** Tools and the smith (decisions 41 to 46; rules section 22), the first balance values (`docs/balance/2026-12-05-first-pass.md`), and the leftovers of the review of step 2.
- **Step 5c (pull request 9).** `docs/history-notes.md`: every passage about Noah (section A), the facts behind drawings and events (B, C) and the video (D).
- **Step 2c (pull request 10).** Any member can warn (decision 48), food is stored only once the compartments are built (51), the household's meal comes before the smith's price, felled forest grows back only to half (54), save format 3 with a migration.

**What went wrong, and what changed because of it**

- A branch with unreviewed retellings of verses was pushed (step 5c). It was deleted from the remote at once, the notes were rewritten and reviewed twice, and `CLAUDE.md` now says: texts and notes about scripture are reviewed before they are pushed.
- Pull request 7 failed on CI because a unit test measured time. The clock was removed from the test; the harness prints its own run time.

**Test status after step 2c**

`npm run gate` passes: 882 unit tests, the campaign quick check, the asset check, 539 browser tests, about 28 seconds.

**What the harness shows (40 seeds, the careful scripted player)**

Completion in years 33 to 37, median 34.5, no failures. That is below the concept's target of about 45 years. Marco decided to tune the length after real play (decision 53).

**Open from the review of step 2c** (taken up in step 2d)

- With several members warning, unity was lost within years. Settled by decision 60: ridicule weighs once per season.
- No test covers the migration of saved restore points from format 2 to 3, and none checks that the scripted player keeps the meal back when it sends someone to the smith.
- The harness describes the `home_only` strategy wrongly: it stops for lack of tar, not of timber.

## 2026-12-05 · Step 2: simulation core and campaign harness

**What changed**

- **The simulation core** (`src/sim/`) implements `docs/tier1-rules.md`: seeded randomness, the fixed map, orders and work, the ten skills, the eight build stages and the design check, food, violence, family unity, the warning, Lamech's death, the four failures, season restart and yearly restore points. It has no DOM, no clock and no `Math.random`, and its state is plain data.
- **A view for the interface and the map** that does not contain the hidden values at all: the number behind family unity, the violence level, how long a region stays unsafe. Showing unity as a number is therefore not possible, not merely forbidden.
- **A reference strategy** (a careful player) and six prepared game states for screenshots and tests.
- **The campaign harness** (`npm run campaign`) plays seeded campaigns with 17 scripted strategies and reports finishing years, failures and where labour goes. Its quick mode is now a real part of the gate and replaces the placeholder.

**Rule changes made while building, for Marco's review** (`docs/tier1-rules.md`; none touches theology, a failure condition, a hard rule or scope)

1. Scaffolding can also be practised by hewing. With joining alone, a household that reached the third deck without the skill could never learn it.
2. Work that produces nothing teaches nothing.
3. The four named violence events come at about years 6, 14, 23 and 32, so that a campaign of about 40 years sees all four.
4. Only the stage that is current when a season starts is worked on in that season. Leftover work builds nothing.
5. Fields next to a settlement belong to it. The household does not farm them.
6. Talking a disagreement through costs time for all four members of the two couples.
7. A warning visit does not also count as "working near a settlement" for ridicule.
8. A halved drop in unity is rounded towards zero, and Lamech's death is never halved.
9. Design changes made during a failed season are kept, so that a design can be corrected.
10. New section 21: what the player may see.

**Review** (`reviewer` agent)

One blocker, fixed: when a stage finished mid-season, the next member's work went into the following stage without its skill, and in one case with the wrong material. The review also broke twelve rules on purpose that the tests did not notice; each of those now turns a test red. It confirmed: failures change nothing, every random draw depends only on seed, turn, purpose and index, states survive a JSON round trip, and no hard rule is broken.

**What the harness shows before any balancing** (20 seeds per strategy; median finishing year)

| Strategy | Completed | Median year | Note |
| --- | --- | --- | --- |
| Careful player (reference) | 20 of 20 | 41 | Range 39 to 43, no failures |
| Never rests | 20 of 20 | 39 | Faster than the careful player: skipping rest costs nothing |
| Never warns | 20 of 20 | 39 | Two years faster; always warning: year 46 |
| Never holds a worship evening | 12 of 20 | 65.5 | 8 runs end stuck on lost unity |
| One farmer fewer | 20 of 20 | 36 | Faster: the careful player farms more than needed |
| One farmer more | 20 of 20 | 58 | Much slower |
| Always the same worship format, or never "prepare" | 20 of 20 | 41 | No effect at all |
| Stays in the protected regions | 0 of 20 | | Tar lies outside them, so the coating cannot be built |

These are findings for the balance pass, not yet decisions. Two of them run against the concept: rest that can be skipped for free, and worship formats that make no difference.

**Test status**

`npm run gate` passes on the branch: 584 unit tests, the campaign quick check (six checks, about one second), and 539 browser tests; about 30 seconds.

**Checkpoint:** none; nothing on screen changed.

**Next**

Balance pass on the harness. The map, painted and as a 3D sample, for the first blocking checkpoint.

## 2026-12-05 · Step 1c and step 5: checks closed, content merged

**What changed**

- **Step 1c (pull request #3):** the gaps the second review found in the checks are closed. A number or a code-written word beside a translated word now fails the "no text in code" test, also when it is appended as a separate piece or shown later in a panel that was built hidden. Browser specs cannot skip the recorder that watches for late text. Any literal that names jw.org fails lint outside the content index. Skipped tests fail the gate. Two worktrees can run the gate at the same time (ports are derived per checkout).
- **Step 5 (pull request #4):** the tier 1 content in English and German is merged: 79 items, about 210 texts, every item `needs-check`. A second agent audited every line that tells a verse and rewrote 20 English and 24 German lines. The game does not show these texts yet.
- **Decisions 30 to 33:** Web Audio with rich, professional-sounding tracks; a rich look with lighting and texture; a later polishing run with Gemini; a painted 2.5D map and a 3D sample to be shown side by side before the map renderer is chosen.

**Reviews**

- Step 1c: three rounds. The last one verified seven named fixes; verdict: merge. Left open on purpose: deliberate evasion of the checks (for example an address assembled from pieces). The checks are meant to catch accidents; review covers the rest.
- Step 5: no blockers and no breach of a hard rule. Its findings are being fixed in a second content round: texts that did not match the simulation's ids, a reminder that could say something untrue, verses told in more than one wording, two notes that claimed too much, violence events that described particular deeds, and missing notes entries.

**Two slips by the lead, both corrected**

- Pull request #2 was merged a few seconds before CI had reported on its last commit (docs only). Both runs passed. GitHub now refuses a merge into `main` without a green gate.
- `CONTRIBUTING.md` twice presented the lead's own detailed reading as Marco's decision (saws and rudder; the detail of decisions 30 and 31). It now states the decision and points to `docs/decisions.md` for the reading.

**Test status**

`npm run gate` passes locally and in CI: 330 unit tests, 539 browser tests in eight viewport projects, about 25 seconds. `npm run campaign` is still the placeholder on `main`; the real harness is on the simulation branch.

**Checkpoint:** none; nothing on screen changed.

**Open questions for Marco** (none blocks the work)

- The ten content questions in `docs/content-check.md`, "Still open".
- Confirm the reading that painting pixels into a canvas in code is allowed under "no generated bitmap art" (`docs/decisions.md`, decision 31).

**Next**

Step 2: simulation core and campaign harness (reviewed once; a blocker was fixed; the harness is being adapted). First blocking checkpoint: the map, painted and as a 3D sample.

## 2026-12-05 · Step 1b: checks hardened, decisions 17 to 29

**What changed**

- The gaps that the review of step 1 found in the checks are closed, each with a test: the "no text in code" browser test, new lint rules against text on the map canvas and against network calls, the import-layer rule, the string check, the rotate screen, and a local gate that behaves like CI.
- The test-only language is no longer reachable on the published page.
- Marco accepted the six proposals from the lookup (decisions 17 to 22) and answered the content questions (decisions 23 to 29). Both sets are carried into `CONTRIBUTING.md`, `docs/tier1-rules.md` and the glossary.
- The content draft exists on its own branch (79 items, 210 texts, English and German, all `needs-check`). It is not pushed: a second agent is checking every scripture line against the Study Edition first.

**Review** (`reviewer` agent, pull request #2)

No blockers; verdict: merge. Fixed before the merge: the documentation had presented three of the lead's own readings as Marco's decisions (no saw, metal-headed mallets, no rudder), and gave a reason for the season rule that the decision did not contain. Several lines in `docs/history-notes.md` that followed their source's sentence shape were reworded.

Open, and fixed in step 1c before the map and the interface rely on them:

1. Text passed into a translated line as a parameter is hidden from the "no text in code" test.
2. That test now accepts a number glued to a translated word, which the old test refused. This is a check that got weaker.
3. The guards on `src/sim`, on the network and on canvas text can each still be passed in a few ways.
4. Nothing proves that the build the test language runs in equals the published build in every other respect.

**A slip by the lead:** one commit on this branch ("Step 1b review: docs say no more than the decisions") lists the reworded history notes and this progress entry in its message, but a script had stopped before writing them. They are in the commit after it.

**Test status**

`npm run gate` passes locally and in CI: 160 unit tests, 331 browser tests in eight viewport projects, about 17 seconds. Run five times in a row without a flaky test. `npm run campaign` is still the labelled placeholder.

**Checkpoint:** none. Nothing on screen changed in the three standard viewports.

**For the real devices** (iPad, Android tablet, iPhone): the "rotate your device" screen should appear only on the iPhone held upright. Not confirmed without the devices: an iPad in Split View or Slide Over, and an Android tablet in split-screen.

**Open questions for Marco** (none blocks the next steps)

- Saws: for now none is drawn or heard. The concept lists a saw among the work sounds.
- "Entrance" or "door" where the game refers to the commission (working choice: "entrance" / „Eingang“).
- The German working title „Noahs Arche: Elle um Elle“.

**Next**

Step 1c: the remaining gaps in the checks. Step 2: simulation core (in progress), then the campaign harness. Step 5: content, after its audit.

## 2026-12-05 · Step 1: repository skeleton

**What changed**

- Build, lint, type check and test setup: TypeScript, Vite 7, ESLint, Vitest, Playwright. `npm run gate` runs all checks in one command, and CI runs the same command on every pull request and on `main`.
- A push to `main` deploys to GitHub Pages after the gate has passed in CI. Address: https://marcuscalidus.github.io/project-tevah/
- A minimal page: title, prototype notice, language switch (English and German), and the rotate screen on a phone held upright.
- Tools: string check with fingerprints, content status sync for `docs/content-check.md`, asset check, checkpoint script.
- Looked up terms and historical facts on wol.jw.org and jw.org (29 single pages): `docs/glossary.md` and `docs/history-notes.md`.
- `docs/tier1-rules.md` updated with what the lookup found (working name "hull frame", new entries for the notes view).

**Decisions and findings**

- Marco: make the repository public and enable Pages (done; `docs/decisions.md`).
- Vite pinned to version 7, because Vite 8 brings in a package under MPL-2.0.
- The fetch tool returns a small model's summary of a page, not the page itself. An agent's lookup is therefore weaker than reading the page. Marco's check by hand stays the real one.

**Review** (`reviewer` agent, pull request #1)

No blockers; verdict: merge. It tried to break each check and found gaps that are fixed in the next step before the interface and the renderer rely on them:

1. The pseudo-language browser test misses text mixed into a translated line, text in some attributes and in CSS, and text that appears after the first render. Text drawn on the map canvas cannot be seen by any browser test, so the renderer needs its own guard.
2. The import-layer lint rule crashes on a forbidden dynamic import and can be passed in three ways.
3. The string check accepts an empty text.
4. The rotate screen also appears in a narrow desktop window and in iPad Split View.
5. The local gate reuses a preview server that is already running, and allows `test.only`.

**Test status**

`npm run gate` passes locally and in CI: 53 unit tests, 50 browser tests in five viewport projects. `npm run campaign` is still a labelled placeholder; the real harness comes with step 2.

**Checkpoint** (not blocking): `docs/checkpoints/2026-12-05-skeleton/`, shown to Marco as a private page: https://claude.ai/artifact/VLo9PpWpLXQgJWjpVimb8g

- `desktop-en.png`, `desktop-de.png`
- `tablet-en.png`, `tablet-de.png`
- `phone-landscape-en.png`, `phone-landscape-de.png`

**Open questions for Marco** (none blocks the next steps)

The eight questions from the lookup are listed in `docs/content-check.md` and explained in `docs/history-notes.md`: the first stage's name (no keel), the season names, the German failure message, the window on the design screen, the wording about the building time, tools, boiling tar, and "entrance" or "door". Also: the German working title „Noahs Arche: Elle um Elle“.

**Next**

Step 1b: close the gaps the review found in the checks. Step 2: simulation core (in progress) and campaign harness. Content writing starts in parallel.

## 2026-12-05 · Step 0: kickoff

**What changed**

- Read the concept (`docs/Noah's Ark Cubit by Cubit — Game Concept.md`) and the rule files of paul-of-tarsus (`AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`, at commit `527cf2a`).
- Wrote `docs/rules-extract.md`: every rule of the Paul project with its source and whether it applies here.
- Asked Marco 16 questions in four rounds; all answers are in `docs/decisions.md`.
- Wrote `docs/tier1-rules.md`: the detailed rules and provisional numbers of tier 1.
- Wrote `CLAUDE.md` (with the gate), `AGENTS.md`, `CONTRIBUTING.md`, `docs/development.md`, `README.md`, `LICENSE`, `docs/content-check.md`, `docs/glossary.md`.
- Wrote the ten subagent definitions in `.claude/agents/`, each with `model` and `effort`.

**Findings**

- The installed Claude Code (2.1.337) supports `effort` in subagent frontmatter. It is used as the kickoff table says.
- Subagents can start other subagents by default in this version. No definition lists the Agent tool, so all hand-offs stay with the lead.
- The repository `MarcusCalidus/project-tevah` already existed, private and empty. It is used as `origin`; nothing was created.
- The agent definitions were not loaded when the session began, so the first two worker runs (repository skeleton, lookup of terms and history) used the general-purpose agent with the model and effort from the kickoff table and the definition file as instructions. The definitions loaded later in the same session; from then on the named agents are used.

**Test status**

No code yet. The gate starts with step 1.

**Open questions for Marco** (none of them blocks the next steps)

1. **Names of the four season turns:** farming names (sowing, growing, harvest, fallow) or spring, summer, autumn, winter? Depends on what the account says about seasons before the Flood. Until answered: farming names, and no snow or frost in the art.
2. **The ark's shape and the name of the first build stage.** The concept says "keel and frame". This is checked in *Insight on the Scriptures* before the ark stage drawings (blocking checkpoint 2).
3. **GitHub Pages: settled 2026-12-05.** GitHub refused Pages on the private repository. On Marco's instruction the repository was made public and Pages was enabled with deployment by workflow. Address: https://marcuscalidus.github.io/project-tevah/. Nothing is deployed until the first merge that contains the workflow.
4. **No low-end phone** is available for device tests. The browser tests use CPU throttling as a stand-in, which is weaker than a real device.
5. **`docs/tier1-rules.md` is for your review.** The points most worth your eye: section 8 (what the player can set on the design screen, and that a smaller ark is cheaper but fails the check), section 11 (a region is announced as threatened one season before it becomes unsafe), section 12 (what raises and lowers unity), section 14 (Lamech's death is told when the coating begins).
6. **Release title check** (from the concept, still open): search the trademark registers and the stores for "Noah's Ark: Cubit by Cubit" before publishing under that name. Note that every merge to `main` publishes the prototype under this working title.

**Next**

Step 1: repository skeleton (build, lint, test scripts, CI, deploy workflow) by the `test-harness` agent, then step 2: simulation core and campaign harness.
