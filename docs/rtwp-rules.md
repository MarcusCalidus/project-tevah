# Real time with pause: the rules

**Status: the definition of 2026-12-07 (phase 0 of issue 37), with the maintainer's decisions of 2026-12-08 (192 to 201; section 23 lists them). Phase 1 has built the simulation of these rules on the branch `refactor/rtwp`; what the decisions of 2026-12-08 change is written in here and is built in the steps that follow them (`docs/progress.md` says how far each step has come).** Written by the lead agent from the nine decisions of issue 37 (`docs/decisions.md`, decisions 156 to 164), from the maintainer's answers of 2026-12-07 (decisions 168 to 182; section 22 lists them) and from `docs/tier1-rules.md`, which it changes. A second model reviewed the draft (decision 166); the points taken from that review are part of the text, and `docs/progress.md` names them.

**How to read this file**

- `docs/tier1-rules.md` stays the record of the turn-based game, which the tag `v1-turn-based` preserves. This file is the source for the rules of play in real time, and a section of the tier 1 rules that the table below calls "stays" holds as written there.
- Everything here that scripture does not state is a **game assumption** and gets an entry in the in-game notes view (section 21).
- **Every number is provisional.** Numbers live in `src/sim/data/` and are tuned by the balance pass. A change to a number is the lead's to make; a change to a rule (a sentence in this file) comes to the maintainer first if it touches theology, a failure condition, a hard rule or scope.
- Where a sentence is the lead's own reading and not the maintainer's word, `docs/progress.md` lists it for his review (R58 to R80).
- This file tells nothing of what a verse says. Where a rule rests on the account, the tier 1 rules and the cleared notes carry the reference.

**What becomes of each section of the tier 1 rules**

| Tier 1 section | Here |
| --- | --- |
| 1 Time | replaced: section 1 |
| 2 Map | stays as data under the map; nothing of the hexes is shown: section 2 |
| 3 The household, practice | stays; practice counts time at work: section 9 |
| 4 The season plan | replaced by roles, zones and the standing routine: sections 4 and 7 |
| 5 Orders | replaced: sections 4 to 6 |
| 6 Skills | stays; learning counts time at work: section 9 |
| 7 Build stages, 8 The design step | stay; progress runs smoothly, and the check comes the moment a section's last stage is finished: section 10 |
| 9 Food, 10 Timber and tar | stay, with the farming year in real time: section 8 |
| 11 Violence | changed: the alert and the recall, section 11 |
| 12 Family unity | stays season by season; the worship evening and rest are counted from the evenings held: sections 7 and 12 |
| 13 The warning | stays as a direct order: section 6 |
| 14 The death of Lamech | stays; comfort is offered when it is told: section 7 |
| 15 Failure | changed: restore points, section 13 |
| 16 Order of one season's resolution | replaced: section 14 |
| 17 Game assumptions | stays and grows: section 21 |
| 18 Randomness | stays, with ticks: section 16 |
| 19 The end of tier 1 | stays; completion is checked at once: section 10 |
| 20, 21 What the simulation tells; what the player may see | stay and grow: section 17 |
| 22 Tools and the smith | stays; wear counts time at work, the visit is a direct order: sections 6 and 9 |

## 1. Time

- The simulation advances in **ticks** of one tenth of a second of game time. It never reads a clock: the controller counts real time and asks for ticks, none while the game is paused, and 10, 20 or 40 a second at the speeds 1×, 2× and 4×.
- **A season lasts 60 seconds at 1×** (600 ticks), a year four minutes (decision 192, which replaces the two minutes of decision 168 after whole campaigns had been played: at two minutes the build did not fit). A campaign of 40 to 45 years is about three hours at 1×, an hour and a half at 2× and 45 minutes at 4×. What these rules give for a season (a member's work, sowing and growth, meals, spoilage, wear, practice, regrowth) stays the same for a season; what they give in seasons (the alert's window, the calendar of comings home, the stay for comfort, how long a region stays unsafe, the restore points) stays in seasons; and what they give in seconds (walking, a warning, the evening, the rest, a talk) stays in seconds.
- The year keeps its four seasons and their names: `sowing`, `growing`, `harvest`, `fallow`. The campaign starts paused in the `sowing` season of year 1, after the commission.
- **No day and no night.** At this pace a day would last about two thirds of a second. The light on the map does not change with time (one sun, all shadows one way, as today).
- **The map shows time lapse** (decision 168). Two clocks share the screen. The calendar runs in fast-forward, because forty years have to fit into about three hours. The figures do not: a walk, or the felling of a tree, is shown at a pace the eye can follow. So what a figure does is a sample: a walk to the woods that takes 40 seconds on the screen stands for the walks of all the days of that time, one felled tree for a season's felling, one load for many, one evening together for the family's regular evenings. What stays literal is the place: where a figure stands is where that member is. The notes view says so (section 21, entry 39).
- The building has no deadline and no countdown, as before. The target for balance stays about 40 to 45 years for a careful player.

## 2. The world under the map

- The map, its terrain, its nine regions, the fords, the ark's footprint and the unexplored land stay as they are in the data: 24 by 16 hexes of 20 m. **No hex is shown or named to the player** (decision 156): no grid, no hex outline, no hex-shaped field, fog or border.
- **Where a member is.** A member is either on a way, at a point of it, or at a place: home, the building ground, a settlement's edge, or a piece of land in a work zone. Whatever a rule needs to know (the terrain, the region, whether the land is explored) is read from the hex that point or piece of land lies in. Inside a place the map's layout decides the exact spot; the rules need only the place.
- **Explored land.** Land within 40 m of a member is explored as the member walks. An `explore` order explores everything within 80 m of its target (section 6). Members walk and work on explored land only, with one exception (decision 206): a member who is recalled and has no explored way home that brings them out in time takes the way the map has, over land that is not `unsafe`, and explores it by walking (section 11). *That "in time" is the lead's reading of decision 206, whose words are "where no explored way leads home": an explored way that cannot bring the member out of land under threat before its window ends does not lead home.*
- **Regions** are `safe`, `threatened` or `unsafe` as before; two are protected (section 11).

## 3. Walking

- A member walks at **4 m a second** on open ground. In a wood the pace is 0.85 of that, on a hill 0.75, at a ford 0.75. With a load: 0.9. Hurrying after a recall: 1.5.
- **Members keep to one network of ways that starts at home.** It is the cheapest way from home to every explored place over land that is neither `unsafe` nor `threatened`, so two ways share their first stretch and part at a fork; they never cross. A way crosses the river at a ford and nowhere else. Into a `threatened` region there are ways only for those the player sent there and for those who are inside and come out (section 5); into an `unsafe` one there is none. When land is explored or a region changes its state the network is made anew; a member on the way finishes the stretch to its next point and takes the new way from there, and turns round at once where that stretch would lead into a region that has just become `threatened` or `unsafe`.
- **Inside their own work zone a member walks straight from place to place** (decision 193); the ways are for the journey there and back. As built in step 22b: a member who works a zone goes straight from one piece of that zone's land to the next where every piece of land the line touches is explored, can be walked, is not `unsafe` and is not `threatened` (unless the member holds the player's yes for that region), and where a way between the two exists as well and the straight line is the quicker one. A line crosses the river at a ford and nowhere else. A hauler's trips, the walk between home or the ark and the zone and every errand keep to the ways, and so does a recalled member, except for the way off a line they were on when the recall came (section 11). So nobody carries a load on a line: whoever carries is on a way (a test holds it, and a saved game that says otherwise is refused). On a line a member is at a point between two places, as on a stretch of a way, and what holds on a stretch holds there, with one difference: the land they are on is the land under that point, where on a stretch it is the nearer end's (section 11). An order or a change of role waits for the line's end, and the alert's list counts the land under the member and the land still ahead on the line, never what lies behind. *The conditions are the lead's readings, built in step 22b and not decided; they are put to the maintainer (`docs/progress.md`, U61).*
- With these values a walk from home takes about (measured on the game's map): the household's fields 5 to 15 seconds, the near woods 16 to 27, the middle woods 27 to 53, the far woods 53 to 79, a tar pit 35 to 62, a settlement 47 to 63. **An outing therefore spans seasons** on the calendar, as section 1 explains.
- Nobody of the household comes within 40 m of a figure of the Nephilim, and the Nephilim keep at least 40 m from every member of the household, wherever the member stands or walks (today's rule of two hexes, in metres).

## 4. Roles and work zones

Each member has one **role** that stands until the player changes it, or none (the member stays at home). Every member can take every role.

| Role | Work (tier 1 task) | Where | Can be given once |
| --- | --- | --- | --- |
| `feller` | `fell` | a zone in a wood | always |
| `hauler` | `haul` logs or raw tar to the site | from piles; a zone may say where from | always |
| `hewer` | `hew` | the building ground | always |
| `joiner` | `join`; hews while nothing can be joined | the building ground | `carpentry` is learned |
| `tar_gatherer` | `gather_tar` | a zone at a tar pit | always |
| `pitch_worker` | `boil_tar`, `coat` | the building ground | `tar_boiling` is learned |
| `farmer` | `farm` | a zone of household fields | always |
| `storekeeper` | `store` | home and the ark | `food_drying` is learned and the compartments are finished |

- **A work zone** is a place the player marks on the map for one member's role: a point and a fixed reach round it (50 m in a wood and for a hauler, 60 m for fields; at a tar pit the whole group of the pit that lies within 50 m of the point). It takes in the land of the fitting kind within that reach that is explored and not in an `unsafe` region, nor in a `threatened` one for a member who is not there (section 5); what it takes in follows the map as land is explored and regions change. Zones are soft: they may overlap, two members may mark the same wood, they have no grid and no straight borders, and a zone of fields never takes in a settlement's fields.
- A new campaign starts with nobody in a role and the household's fields as the zone of the first farmer.
- A role or zone that cannot be given (a skill is missing, the place is unexplored or in an `unsafe` region) is refused, and the interface does not offer it. One in a `threatened` region is accepted after the interface has asked, as for a direct order.
- The player's actions take effect at once, also while the game is paused; the view shows them, and no time passes for it.

## 5. What a member does without being told

A member with a role works in a loop and decides the next step alone. The first line that is possible is done; the roster always says in words what the member is doing and, when idle, why.

| Role | Loop |
| --- | --- |
| `feller` | walk to the zone; go to the nearest piece of it where at least a season's work stands (15 logs: tier 1's 10 times the factor of section 9), fell it bare and lay the logs on a pile there; when no piece holds that much, the nearest with any timber; when the zone has no timber left: haul from its piles; then idle |
| `hauler` | fetch one load from a pile and bring it to the site, by the rule below; with no pile to fetch from: idle at home |
| `hewer` | hew logs at the site into beams; with no logs: idle |
| `joiner` | build beams into the current stage while it is a timber stage, its skill is learned, its design is set and beams are at hand; otherwise hew; then idle |
| `tar_gatherer` | gather at the pit and lay the raw tar on a pile there |
| `pitch_worker` | coat while the coating is the current stage, `hull_coating` is learned and pitch is at hand; otherwise boil raw tar into pitch; with no raw tar: idle |
| `farmer` | `sowing`: sow; `growing`: tend; `harvest`: reap and carry the crop home (section 8); in every other season, when the fields need nothing: carry in what is bundled where that trip fits (section 8), then store if that is possible, otherwise hew at the building ground, each only where the walk there and back to the fields fits into what is left of the season. **Never a walk that could not be back at the fields when the next season begins**: with nothing that fits, the farmer waits at the fields in `sowing` and `growing`, and at home in `fallow` until it is time to walk to them |
| `storekeeper` | carry food from the larder into the ark's stores until they hold their target, keeping 20 food in the larder for the household's meal and the smith; when the stores have lost to spoilage, fill them up again; with nothing to store: idle |

*The storekeeper as built does not carry yet:* since step 19 the engine has had the storekeeper stand at home while the food passes into the ark's stores without a walk. The maintainer decided on 2026-12-08 that the engine follows the row above (decision 203); it is built in a step of its own, and the sixty campaigns are measured again after it.

- **The hauler's rule.** Raw tar is fetched only once `tar_boiling` is learned. The site lacks a material while it holds less of it than the current stage and the next one still need; of two that are lacking the hauler fetches the one that is covered less, and logs when nothing is lacking. Among the piles that can be reached (in the hauler's own zone if one is set) the one that gives the most for the walk is taken: what it holds and is not yet spoken for, up to one load, divided by the time there and back. A hauler speaks for its load on setting out, so that two never walk for the same logs, and on arrival takes up to one load of what nobody else has spoken for. A hauler sets out only for a full load, or for the last part of a pile that nobody is adding to any more.
- **Idle is never a failure.** An idle member waits and a notice says why (no logs at the site, no timber left in the zone, the design is not set): at the building ground if the role's work is there, and otherwise at home.
- A member on the way into a region that turns `unsafe` turns round before its border. A member whose zone lies in an `unsafe` region waits at home until it is safe again and then goes back to work unasked.
- **Nobody enters a `threatened` region unasked.** Its land is left out of the network (section 3) and out of every zone for a member who is not there. So a loop, a load, a coming home or a return to a role takes another way if the network has one, and otherwise waits; a member whose work lies in the region and who is not there waits at home, as for an `unsafe` one. Only a role, a zone or an order that the player gave after being asked (sections 4 and 6) leads in. **The player's yes belongs to what it was given with and ends with it**: given with an order, when that order ends (done, taken back or replaced); given with a role or a zone, when the role or the zone changes. Every yes ends when the member is recalled and when the region stops being `threatened`, so that under a later threat nobody goes in unasked. A member who is inside when the alert comes works on there until recalled, and has a way out at any time: that is the player's call (section 11). So no member is ever in danger without the player having been told and asked.
- **What comes first** when two things call a member at once: a recall; turning round at an `unsafe` border; comforting one another; talking a disagreement through; an errand that is under way; coming home for the evening; the role; idling. No errand begins while the family is called home, at home together, or while a talk or a comfort is under way, and the errand of a member whom a talk or a comfort calls is broken off: it waits and is taken up again when that is over. The errand of a member whom a talk does not call goes on. A new errand is not started when it could not be back before the next date on the calendar of comings home (section 7), whatever the routine's switches say at that moment.

## 6. Direct orders

A direct order is one errand for one member. It sets the role aside, and when it is done the member walks home and takes the role up again. Giving the member a role or another order ends it.

| Order | What happens |
| --- | --- |
| `warn` | The member walks to a settlement's edge and warns. The response (ridicule or indifference, drawn from the seed, the season of arrival and the member, as in tier 1) is told as text when the member arrives. Tier 1 section 13 holds: nobody converts, ridicule weighs once in a season however many visits met it, and no count is kept |
| `visit_smith` | The member walks to a settlement with a smith and has one or both sets of tools repaired, at the price and by the rule of tier 1 section 22: the price is paid from the larder on arrival, and only if the larder holds it beyond the season's meal. The set is in full condition again when the member is home. A set that is on its way to a smith cannot be sent with a second member. The smith's offer is told once, on the first visit, as a text the player may open |
| `explore` | The member walks to a point at the edge of the explored land, never one in water; on arrival everything within 80 m is explored |
| `recall` | The member puts everything down, hurries home and stays there; section 11 says which way they take and what happens where no way leads home. A recall can name members, or a region: then it brings home everybody the region's alert lists. A recall ends the member's yes for the region. A recalled member takes the role up again unasked at the end of the season in which every region they were recalled from is `safe` again, or at once when the player gives a role, a zone or an order; a member who was recalled from no threatened region stays until the player gives one. A recall of members who are all at home and in no danger is refused |

- An order into an `unsafe` region is refused. An order into a `threatened` region is accepted after the interface has asked.
- **A load is never lost.** A member who is recalled, given another task or stopped at an `unsafe` border lays the logs or the raw tar on a pile where they stand; a member who is called home for the evening, to talk or to comfort keeps the load and brings it in. A farmer finishes carrying the crop home, and on a recall lays it back at the field.
- **Several warners** (decision 64). When a member is sent to warn while another is on the same errand or has warned in the same season, and the household is not prepared for ridicule, the game says so in words before the order is taken.
- The yearly reminder about the warning stays (tier 1 section 13), with no effect, counted from the last arrival at a settlement.

## 7. The household's standing routine

Set once and changed when the player sees fit (decision 159). It replaces the season plan's settings.

| Setting | Values | At the start (decision 172) |
| --- | --- | --- |
| Family worship evening | not arranged, or a rotation of one or more of: `account`, `retell`, `prayer`, `prepare` for `ridicule`, `prepare` for `violence` | not arranged; the game says so in words until it is |
| Rest days | on or off | on |
| Skill in focus | one skill that can be learned, or none (tier 1 section 6) | none; a notice stays while none is in focus |

- **Coming home** (decisions 170 and 182). With the worship evening arranged or rest days on, the whole family comes home every three years. **The first evening is at the start of the campaign**, when all eight are at home: it is held as soon as it is arranged, takes its 12 seconds, and is not followed by a stay for rest, since the family has not worked yet; with no evening arranged nobody is kept at home and work begins at once. **Every later coming home is due at the start of the `fallow` season of every third year** (years 3, 6, 9 and so on), when the fields need nothing, so that the family never stays home through a sowing or a harvest. The family is called before it: each member sets off in time to be home at that moment, the farthest first, and begins no walk that could not be back by then. The evening takes 12 seconds, in the rotation's next format and, for `account` and `retell`, with the next topic of their cycle as a text the player may open; the rotation and the topics keep only their place in the cycle. With rest days on, the family then stays at home and rests for 17 seconds, so that the stay is over before `sowing` begins (decision 171). Then everybody returns to work unasked. A member who is called home keeps what they carry and brings it in.
- **Arranging the evening later.** When a coming home was due and no worship evening was arranged, as at the start of a campaign, arranging one calls the family home at once: the evening is held as soon as all eight are there, with its rest (not at the very start). While a member's errand is under way this call waits until that member is home, and everybody works on until then. The calendar does not move for it: the next coming home is the next date on the calendar, except that a date which would fall less than four seasons after a stay held off the calendar is left out. An evening that has been called is held: taking the arrangement back changes the next one.
- **Never without all eight** (the lead's reading of CONTRIBUTING section 3). The evening begins when the last of the eight is home, and from then to the end of the stay all eight take part: it is never shown with somebody missing. **The calendar's dates are fixed** (the start of `fallow` in years 3, 6, 9 and so on), whatever the routine's switches say at the moment: an errand is not started when it could not be back before the next date, and an order given during a stay waits until it is over. An errand, a talk or a comfort that is still under way at a date (a way grew longer) does not move the date: the family is called on it, the others wait at home, and the stay is held as soon as the last one is home. **Only a member who has no way home puts a coming home off** (section 11), and then nobody is held: whoever was called goes back to work, and when a way is open again the coming home is due at the start of the next `fallow` season.
- **What it costs** is the time it takes: the walk home and back and the time together. The flat costs of the season plan (4%, 6%, 20%, 5%) are gone. Measured over twelve years with these values: everybody is at home together for 9% of the time; a member at the building ground is at work 14% less than without the routine, a farmer 17%, a feller in the near woods 7%, in the middle and far woods 30 to 35%, a hauler about 20% (a hauler begins no trip that could not be back for the evening); a household spread as a careful player spreads it, 22% less. Tier 1 took a tenth; the balance pass sets the work rates to it.
- **The evening that is held counts** (decision 169). At each season's end the worship evening counts for that season as tier 1 section 12 says and with its numbers:
  - **kept**, from the season in which an evening is called, that season included, for every season until the next coming home is due, and for as long as a due evening is put off because a member is cut off from home, or waits for the last member to come home;
  - kept **in a different format**, when the last evening held had another format than the one before it; the first evening of a campaign counts as different;
  - **neglected**, when a coming home was due and no worship evening was arranged: from that season, and so from the first season of a campaign, up to the season before the one in which an evening is arranged and called. Decision 52's strictness stands.
- **Rest that is taken counts** (decision 171: "The time away from work is the cost"). Until the first date on the calendar rest days count by their switch: a season at whose end they are on counts as kept. From the first date on they count only by rests taken: kept from the season in which a stay's whole rest has been held, for every season until the next date; neglected, by tier 1's run, from the season of a date that passed without its whole rest (rest days were off, were switched off during the stay, or were switched off after the call when no evening was arranged, so that nothing was left to come home for), until a whole rest has been held. While a date's stay is called and waits for the last member, rest goes on counting as it did before the date. **Turning rest days on while they count as neglected calls the family home at once for a rest alone**, as arranging an evening later does, and from the season in which it has been held rest counts as kept; such a rest is no date and moves none. The view says in words while rest is not being kept. Rest prevents a loss and adds no gain, as before.
- **Prepared.** An evening held with `prepare` for a topic makes the household prepared for that topic for the 48 seasons after it: four times the span between two evenings, as tier 1 had four seasons. The state keeps the season in which that ends, as in tier 1.
- The routine keeps where the rotation and the topics stand, the format and the season of the last evening held, whether the worship evening counts as kept, when the next coming home is due, what is under way, and until which season the household is prepared. **No count of evenings is kept or shown**, and unity stays a word.
- **A disagreement** (decision 173) begins by the seeded chance of tier 1 section 12 at a season's end and pauses the game with its text. That panel offers to talk it through, and the drawer shows the same choice for as long as the disagreement is open. When it is taken, the two couples break off, come home, sit together for 20 seconds, and it ends (+2); a warning that one of them was giving is cut short, and an errand that was still on its way is taken up again afterwards. While it is open it costs unity as before.
- **After Lamech's death** (decision 173), told at the end of the season in which the coating becomes the current stage, with the game paused: that panel offers time to comfort one another, and the drawer shows the same choice for the two seasons in which it can be taken. When it is taken everybody breaks off, comes home and stays together for two seasons, counted from when the last one is home; each of those two seasons' ends counts as a season of comfort (tier 1 section 12).
- **What a stay at home will cost is said before the choice** (decision 204). Where arranging the evening or taking comfort would keep the family from a harvest or a sowing that is under way or about to begin, the panel says so in one plain line, as a fact and not as advice: what stands on the fields and that nobody will be there for it. No rule above changes for it. *Not built yet: the simulation's answer to "what would this stay cost" and the panel's line follow in steps of their own.*

## 8. The farming year and food

- Tier 1 section 9 holds: sowing, tending, the crop, eating, spoilage, the stores' target, storing only after the compartments.
- A farmer's work is added tick by tick in the season it belongs to, at the nearest field of the zone that still needs it. **What is reaped is safe**: it lies bundled at the field, the farmer carries it home a load at a time (30, whoever carries it), and what is left when nothing more is to be reaped is carried in then, in `harvest`. **Outside `harvest` the field's own work comes first**: a bundled crop is fetched only when the walk to it, home with it and back to the fields fits into what is left of the season, and otherwise it waits, safe, for the next `harvest` at the latest. Only a crop that nobody reaped is lost when the fields are cleared.
- **The household eats at each season's end**, 8 food as before, wherever its members are. If larder and stores together hold less, the game fails with `food_out`.
- The forecast says, as today, whether the food lasts until the next harvest, from the stocks and the fields as they stand.

## 9. Work, loads, practice, skills and tools

- **Work at a place** is added tick by tick. A member who works a whole season without a break does what tier 1 section 5 gives for a season: 10 times the factors for practice, team, unity, skill and tools, and from that the logs, beams, tar and food of the task table there, **times the task's factor in real time**: 1 for farming, so that a farmer brings tier 1's crop, and 1.5 for every other task (`RT_WORK_FACTOR`, set by the balance of step 22b). The `travel` and `plan` factors are gone: walking and the routine cost their own time. The factor of 1.5 is the balance's: with it the build fits the target of section 19 at a year of four minutes.
- **A team** is the members with the same task at the same place: the same piece of land in a zone, or the building ground as a whole, however far apart they stand along the hull. Its factor is as before.
- **A load** is what one member brings in one walk. Logs and raw tar: 45 (`HAUL_LOAD`; tier 1 had 30) times the factors for practice, unity and the skill `log_sledges`. The crop: 30 (`CROP_LOAD`), whoever carries it, with no factor (section 8). A load has no team factor. On the map it shows as one log dragged on a rope, a beam on a shoulder, or a sledge once sledges are learned.
- **Practice, learning and wear count time at work**, for the task that is actually done, a role's second task included. For every season's worth of time (600 ticks) a member spends at productive work: one practice point in the task's group, one learning point for the skill in focus if the task is one of its practice tasks, and the wear of tier 1 section 22 (1 for the felling tools, 0.8 for the shaping tools). For a hauler the time of every walk that brought a load in counts. Walking to and from work, carrying the crop home, idling, direct orders and time at home count for nothing. Learning points belong to the skill and stay with it when the focus changes. The factors for unity and for the tools are those of the tick, where tier 1 took the tools as they were at the season's start.
- The levels, the ten skills and their costs, the tools' words and the smith's price are those of tier 1.

## 10. The ark

- Tier 1 sections 7 and 8 hold: the stages and their order, the amounts, the design sections and their options, the entrance planned with the hull.
- Progress is added tick by tick and shown as it grows.
- **The check comes at once.** On every tick, each design section that has not passed and whose stages are all finished is compared with the commission; this also covers a design that was changed so that a stage fell away. If it matches, the game pauses with the report that the stage is finished and checked. If it differs, the game fails with `design_mismatch` (section 13).
- When the next stage waits for a design section that is not set, the game pauses and says which one.
- **Completion** (tier 1 section 19) is checked on every tick: every section passed and the ark's stores at their target.

## 11. Violence: the alert and the recall

- The world's violence level, the named events and the protected regions are those of tier 1 section 11. Regions change at a season's end. How often a region becomes `threatened` and how long it stays `unsafe` are numbers to be set anew, since a season is now a minute and no longer a turn: the aim is an alert that concerns the family every few minutes, not every season.
- **The alert.** When a region becomes `threatened`, a notice names it. Figures of the Nephilim are seen walking into the region.
- **Whom it concerns.** The alert lists exactly who would be in danger if nothing were done: a member who is in the region; a member whose stretch or route leads into or through it; a member who would have a way home if the region were `safe` and has none once it is `unsafe`; and a member who holds the player's yes for it. A member at home whose work zone lies in the region is not in danger and is not listed; a member who has gone round the region is no longer listed. The notice names them, the game pauses on the alert only when the list is not empty (section 15), and one list serves the notice, the pause and the recall, at every tick while the threat lasts. Nobody else walks into the region unasked afterwards (section 5).
- **The pause** (decision 174). The game pauses on an alert only when it concerns a member, and only while the player has left that switch on; it is on at the start. Every other alert is a notice at the edge.
- **The window.** A `threatened` region becomes `unsafe` at the end of the second season after the alert: 120 seconds at 1×. **It always has its whole window**: a named event that falls on a region already `threatened` does not shorten it. It is told in words and by the calendar, never as seconds running down.
- **The recall.** One tap on the notice recalls everybody the alert lists (section 6). **A recall is the way out.** A recalled member takes their usual way home if it brings them out of every `threatened` region before that region's window ends; otherwise the quickest way home over land that is not `unsafe` on which they are out of each `threatened` region in time. So a recalled member, and nobody else, may cross land that is under threat while its window lasts; nobody ever crosses `unsafe` land. Where no such way leads home, they hurry to the nearest `safe` land they can reach in time and wait there; only where even that does not exist do they wait where they are. A member who is recalled on a stretch between two places and has no way out in time turns towards the safer of its two ends: the `safe` one where there is one; between two ends under threat, the one whose window ends later; between an end under threat and an `unsafe` one, the end under threat. **A member who is recalled on a straight line inside a zone** (section 3) is on the land under their point, and the sentences above hold for them as for anybody at a place: they walk on home while that walk still brings them out in time; otherwise, where the land under them is `safe`, they wait where they stand; where it is under threat, they go to the nearest point of the line in `safe` land that they reach in time, ahead or back (or to the nearest `safe` land beyond either end of the line, where they are there sooner), and wait there; where there is none, they wait where they are. While they wait they count as cut off (below), and when the land is open again they go home through whichever end of the line is the quicker. A member counts as out of a region once they are past the middle of a stretch that leads out of it, which is where the safety check below counts them in the next piece of land. Nobody walks on from `safe` land into land under threat. *That a member on a line waits, where one on a stretch of a way turns towards the safer end, is the lead's reading of the two sentences before, built in step 22b after its review and not decided (`docs/progress.md`, U61).* **Known and not yet cured** (the second review of step 22b; step 22e): a member leaves a line only at its ends, so a member who waits on a line in a region under threat can be shut in on it when the land at both ends turns `unsafe` first, and is then lost although a way led home from the land under them; a member who waits on `safe` land on a line is held there for as long as the land ahead is `unsafe`; and the planner gives up a member whom the safety check would count out in the very tick the window ends (it is a few thousandths of a tick stricter than the check). None of the three happens to a member who is recalled in the tick of the alert.
- **No land is ever cut off** (decision 194). A region does not come under threat while it is the only way home for land that is not `unsafe`: nobody is ever sealed in, and a recall always leads home. The regions' course still follows from the seed alone, never from where a member stands, from what is explored or from anything the player did. It changes how violence spreads: the last door to the far east stays open until another one opens. As built in step 22b: where a region would become `threatened`, by its draw or by a named event, it does so only if every piece of land that had a way home before still has one afterwards; otherwise it stays `safe` for the time being and draws again at the next season's end. A way home is counted over all the map's land, explored or not, crossing the river at fords only: for land in a `safe` region over `safe` land, for land in a `threatened` region over that region's own land and `safe` land. Regions that would come under threat at one season's end are judged one after another, a named event's region first. A named event whose region is held back is not told yet: it comes whole, with its text and its loss of unity, at the first season's end at which its region may come under threat. *These are the lead's readings, built in step 22b. Two of them are decided since (2026-12-08): a named event whose region is held back is told later, whole, as built (decision 205); and where no explored way leads home, a recalled member walks home over land that is not explored, so that a recall leads home from everywhere (decision 206; to be built in step 22e, and until then such a member waits cut off). The others are still put to the maintainer (`docs/progress.md`, U61).*
- **How far the window reaches.** Before decision 194 this was measured on the whole map, for every state of the seven regions that can change and a member recalled at the centre of every piece of land they can stand on (598,870 cases, a test): a member recalled in the tick of the alert was out of all land under threat within 59 seconds at worst, of the window's then 60. Two cases stood open (`docs/progress.md`, U49): the far edge of the eastern plain and of the far uplands when two of the three river regions were `unsafe` and the third came under threat together with both far regions, and a member who waited cut off in `safe` land that then came under threat while every way out was `unsafe`. **Decision 194 closes both:** neither state comes about any more. **Measured again in step 22b**, with the window of 120 seconds (1,200 ticks) and the whole map explored: each of the seven regions that can change `safe` or `unsafe`, every set of `safe` ones that decision 194 lets come under threat together, each with its whole window, and an unloaded member recalled in the tick of the alert at the centre of every piece of land that had a way home (385,066 cases, a test). Every one comes home; none has to wait in `safe` land and none is lost. The slowest is out of all land under threat after 33.4 seconds and home after 75.1. A member on a straight line inside a zone (section 3) is out within 53.2 seconds at worst, measured over every line the engine admits; the test proves a bound of 58.8. The check does not enumerate regions whose window has partly run, land that is not explored, a member who carries, a member on a stretch of a way, or a recall given later than the alert. **A recall given later than the alert** is held by sweeps instead (tests, step 22b after its review): every straight line across a wood's zone that crosses a region's border (192 lines, each on one of four seeds), with the member at points along it and each region the line touches under threat in turn (16,780 cases), and on two seeds with land partly unexplored, members at places and on stretches of ways, with and without a load (15,590 cases), each recalled with 1, 3, 6, 10, 20, 30, 60, 100, 300 and 1,200 ticks of the window left. In every case nobody who stood on `safe` land at the recall is lost; nobody steps from `safe` land into land under threat except on a way home that is out in time; and whoever is lost stood in land under threat with no land outside it within reach in the ticks left, by a search of the tests' own and not by the engine's answer (2,247 of the cases on lines and 7,213 of those at places and on ways). So a recall given late does not save everybody: the alert pauses the game for the player (section 15) so that the recall can be given in its tick, and the window is two seasons long.
- **The safety check.** If a member is inside a region at the moment it becomes `unsafe`, the game fails with `member_in_danger`. Inside is the land they stand on, or on a way the nearer end of the stretch, or on a straight line inside a zone (section 3) the land under the point.
- An `unsafe` region stays so for a time that is drawn from the seed and hidden, longer after a named event. No way leads through it, and a pile in it cannot be reached.
- **Cut off.** A member who cannot come home over `safe` land waits where they are, in safety: they go on working if their zone is there, and otherwise wait. They come home unasked when a way is open. While a member is cut off a coming home is put off (section 7), and a talk or a comfort that calls such a member begins when their way is open; the others do not wait at home for it. On the game's map no one or two regions that are `threatened` or `unsafe` cut any land off from home, and a test keeps it so; three could: the three river regions together cut off the eastern plain and the far uplands. Since decision 194 no region comes under threat while land that still has a way home would lose it by that, so no member is cut off by a region that closes behind them, however many regions are closed. **One case is left, and it is the lead's reading that leaves it** (U61): the rule judges the ways home over all the map's land, explored or not, so that the regions' course tells nothing of land nobody has explored, while members walk on explored land only. A member whose only explored way home closes while the map has another through unexplored land is therefore still cut off. The alert that closes that way lists them, and a recall in its tick brings them home in time; left unanswered they wait, cut off, in safety, and if their own land then comes under threat while every explored way out is `unsafe`, they are lost. A test holds the smallest such case. Decision 206 (2026-12-08) closes it: where no explored way leads home, a recalled member walks home over unexplored land that is not `unsafe` (section 2). Until step 22e builds that, the case stands as described.
- Nobody in the household fights, and no order exists that does. The only answer to danger is to stay away.

## 12. Family unity

Tier 1 section 12 holds with its numbers, counted at each season's end: the word and its work factor, the worship evening and rest (as section 7 says when they count as kept), ridicule after a warning and near a settlement (a member counts as working near a settlement when they worked within 40 m of one in that season; a visit to the smith counts in the season of arrival), the named events, a region next to home becoming `unsafe`, a disagreement, Lamech's death and comfort. If unity reaches 0 the game fails with `unity_lost`.

## 13. Failure and restore points

| Id | When | Back to |
| --- | --- | --- |
| `member_in_danger` | a region becomes `unsafe` with a member inside | the moment its alert appeared: the start of the season that began with it, with the alert up and the whole window ahead (where that point is no longer kept, the earliest season start kept after it); the panel also offers the start of this year and of the year before |
| `design_mismatch` | a finished design section differs from the commission | the start of the current season; the design changes made since are kept, so that the design can be corrected |
| `food_out` | a season ends and the household cannot eat | the start of that season; the panel also offers the start of this year and of the year before |
| `unity_lost` | a season ends with unity at 0 | the start of that season; the panel also offers the start of this year and of the year before |

- A failure shows "Not yet as commanded" with its reason, in German „Noch nicht genau so, wie Gott es gesagt hat“, and returns the game to the restore point named above, **paused**. The same choices lead to the same result, so the player has to change something.
- **Restore points.** The game keeps the state at the start of every year, for good, and at the start of each of the last four seasons. The player can return to the start of this season or of any earlier year at any time. A return brings back everything as it stood then, roles and routine included, and discards the later points. A failure's return across a year's start discards that year's point too, since it lies ahead of the state returned to; it is kept anew when the year begins again, and no earlier year's point is ever lost by a failure. A year's start that is the very point returned to is not offered a second time.
- Not failures: ridicule, indifference, a blocked way, an idle member, slow progress, a neglected warning.

## 14. Order of one tick, and of a season's end

**One tick**

1. The routine: a coming home is called, held or ended.
2. Every member, in the fixed order of the household, decides the next step if the last is done and walks; land is explored as a member reaches a new piece of it; an errand that has arrived is carried out (the warning's response, the smith's price). Then, in the same order, everybody's work is added: who works with whom is known only once everybody has moved.
3. Stages that are finished are closed; every finished design section is checked (`design_mismatch`); completion is checked.
4. Skills learned, tools worn to a new word, events to tell.
5. If this tick ends a season: the season's end, below.

**A season's end**

1. Events: ridicule after the season's warnings, weighed once; ridicule near a settlement; a new disagreement; a named event; Lamech's death; the yearly reminder.
2. Unity changes (`unity_lost`).
3. The household eats (`food_out`); food spoils; at the end of `fallow` the fields are cleared.
4. Regions change; the safety check (`member_in_danger`); the violence level rises.
5. Forests grow.
6. A restore point is kept.

A failure at any step ends the tick, and nothing of it is kept. The player's actions are not part of a tick: each is carried out when it is given (section 4).

## 15. When the game pauses by itself

| Always | If the player's switch for it is on | Never: a notice at the edge only |
| --- | --- | --- |
| an instruction panel; the commission; a design section that must be set; a stage finished and checked; a named event; Lamech's death; a disagreement beginning; a failure; the ark complete; the page hidden | a region becoming `threatened`, when it concerns a member (on at the start: decision 174); a season's end (off at the start: decision 200) | an alert that concerns nobody; the response to a warning; ridicule near a settlement; the worship evening's text; the smith's offer; a skill learned; no skill in focus; tools worn; the food forecast; the yearly reminder; a region safe again |

Reading a text that paused the game does not start it again: the player does. A notice that carries a text (a response, the smith's offer, an evening's topic) opens it in full.

**The pause at a season's end** (decisions 200 and 201) is for a player who wants the rhythm of the turn-based game: plan, let a season run, read, plan again. Its switch is off for a new player. It is in the options, and the one notice that a game carried over from the turn-based version opens with (section 18) offers it; nothing switches it on for the player. With it on, the game pauses when a season's end has been carried out (section 14), before the first tick of the next season, and a small panel lists the notices of the season that just ended: what was built, the food, unity's word if it changed, alerts. The panel adds nothing that the notices did not tell and counts nothing new: no number of worship evenings, prayers or warning visits. Closing it does not start time: the player does, and time goes on at the speed last chosen. Where something else pauses the game at the same season's end (a named event, a disagreement, an alert that concerns a member, a failure), there is one pause, and that text comes first. The switch belongs to the controller and is kept with the options on the device, apart from saved games: it changes no rule, and the same seed with the same actions at the same ticks gives the same game with it on or off. *The lead's readings, not decided: the moment of the pause, the one pause where two fall together, that time goes on at the speed last chosen, and that the panel is not shown after a failure.*

## 16. Randomness and determinism

- The simulation never calls `Math.random` and never reads the clock. Every draw is a pure function of the campaign's seed, the season's number, a fixed tag and an index, as in tier 1 section 18; a draw never depends on what the player did.
- **The same seed and the same actions at the same ticks give the same game**, on every device. To keep that true: a place on a way is kept as the stretch and the whole millimetres gone along it; a direction is two whole numbers, never an angle; and the simulation uses only addition, subtraction, multiplication, division and the square root, no sine, cosine or power, whose last digit may differ from one browser to the next. Amounts reach their thresholds by tier 1's rule of a fixed small tolerance. A lint rule and a test with a fixed result guard it.

## 17. What the simulation tells, and what the player may see

- As before the simulation holds no text: events, notices, reasons and refusals are ids with parameters.
- New in the player's view: the tick and how far the season has run; for each member the place or the point on a way, the direction, the role, the zone, what they are doing (an id) and what they carry; the routine; the open alerts with the members concerned; how far each stage has come; what a member's role brings in a season at the present pace, which is also where unity's work factor shows, as an effect and never as a number of its own.
- Hidden as before: the number behind unity, the violence level, how long a region stays unsafe, until when the household is prepared, the season of the last warning visit, the seed. The window before a region becomes unsafe is told by the calendar (section 11), not as seconds left.

## 18. Saving

- The game is saved at every season's start, when it pauses, when a design changes and when the page is hidden. A failure is not saved.
- **Saved games of the turn-based game keep loading** (decision 175). A campaign of any earlier format is brought to format 5 by the migrations that exist and from there to format 6, every yearly restore point with it. Stocks, stages, design, skills, practice, tools, unity, regions, explored land, fields, timber and piles carry over as they are. A region that was `threatened` gets its whole window anew. An open disagreement stays open; what was left of being prepared carries over in the same share (one season left of four becomes twelve of forty-eight); comfort that could still be taken can still be taken. Every member stands at home with the role that fits their last order suggested but not set; rest days are on and the worship evening is not arranged; a coming home is due at once, as at the start of a campaign. The game opens paused at the start of the season it was saved in, with one notice that it now runs in real time and that offers the pause at each season's end (decision 200, section 15). The stored text of the old format is kept beside the new one, untouched, until the player deletes it.
- **Format 6** is the campaign in real time: the current state, the start of every year and the starts of the last four seasons. Loading is strict: a field that is missing, unknown or of the wrong kind is refused with its path, and so is a state that no play leads to (a way over water, a tick beyond a thousand years, a talk without a disagreement, restore points out of order, more or fewer alerts than regions under threat). A test changes two thousand single fields of saved games: each is refused cleanly or loads and plays on.
- **What a campaign carried over starts with**, beside what is listed above: the routine of a campaign's start (so arranging the evening calls the family, who stand at home, and it is held at once); the alerts of regions that were `threatened` concern nobody; the last warning and Lamech's death as the seasons they fell in; and, beside the state, a list of the suggested roles, which the first action clears.

## 19. Balance targets

- With the reference policy (a careful player: the design as commanded, the routine arranged, roles by need, every alert answered) every one of 60 seeds completes, the middle one in 40 to 45 years.
- Each failure can still be reached by a careless policy (a design that cuts corners, an alert ignored, no worship evening, too few farmers), and each such campaign can still be completed after it.
- The same seed twice gives the same saved text, byte for byte.
- A region comes under threat every few minutes at 1×; a household that works or runs errands outside the two protected regions meets an alert that concerns it about every ten to twenty minutes (decision 207; before it the target read "an alert that concerns the family comes every few minutes at 1×", which the measured game did not meet: a region every two to four minutes, an alert that names a member once in 11 to 18).
- **Where this stands (2026-12-08, with the values of step 22b).** Measured with the reference policy on 60 seeds (`docs/balance/2026-12-08-fifth-pass.md`): all 60 complete with no failure; the middle campaign finishes in year 40 (39.8 counted exactly; the quickest in year 37, the slowest in 43), and 36 of the 60 inside years 40 to 45. The first target is met at its lower edge; the lead leaves it there, because the reference policy makes none of a person's mistakes, and the pace is judged again in the maintainer's playtest (`docs/progress.md`, U57). The careless policies on seeds 1 to 10: `careless_design`, `no_worship` and `few_farmers` reach their failure on all ten and `ignore_threat` on eight (on the other two it never comes to it), and all 40 campaigns complete, the 38 with a failure after it. A region comes under threat once in 4.0, 2.6 and 2.1 minutes in a campaign's first, middle and last third; an alert that lists a member comes once in 18, 11 and 12 minutes. So the fourth target's old wording held for regions and not for alerts that concern the family; decision 207 reworded it, and the measured rates meet the new wording. **What the gate holds:** the third target; the reference policy playing ten years on three seeds with every action accepted and no failure; each careless policy reaching its failure and playing on from its restore point; and two whole campaigns played to the finished ark, the reference policy's on one seed without a failure and inside years 37 to 45, and `few_farmers` on one seed through its failure by food (`tests/unit/campaign/rt-complete.test.ts`). Sixty whole campaigns do not fit in the gate: they are played with `npm run campaign -- --engine rt` and reported under `docs/balance/`.
- **The levers** of the balance pass, in this order: the work a member does in a season, the size of a load, the walking pace and its factors, how long the family stays at home, how often regions become `threatened` and how long they stay `unsafe`. The tier 1 numbers are the starting point and are not expected to hold unchanged: walking and coming home take more of the household's time than the flat factors they replace.

## 20. What stays as it is

Nobody is converted. No count of warning visits or worship evenings is kept or shown, and nothing is awarded for either; unity stays a word. The household never fights. Only the eight work on the ark. The animals are not part of tier 1. Jehovah is not depicted and is given no invented words; instruction panels are text, read in silence. The tools' condition is a word too. The outcome is fixed.

## 21. Game assumptions for the notes view

Each line becomes one entry in the notes view, written by the `content` agent in English and German, **marked `needs-check`** and listed in `docs/content-check.md` until the maintainer clears it. They continue the list of tier 1 section 17.

| # | Id | The assumption | Status |
| --- | --- | --- | --- |
| 39 | `note.assumption.time_lapse` | The map shows the household's life in time lapse: a year passes in about four minutes, no day and night are shown, and a walk, a tree felled, a load brought in or an evening together shown once stands for many | `needs-check` |
| 40 | `note.assumption.standing_roles` | That each member keeps one kind of work until told otherwise, and what a member does unasked | `needs-check` |
| 41 | `note.assumption.work_zones` | That felling, tar gathering and farming are tied to places the player marks | `needs-check` |
| 42 | `note.assumption.walking` | How fast people walk and carry, that they keep to worn ways from home and walk straight across inside their work zone, and how much one load is | `needs-check` |
| 43 | `note.assumption.errands` | Single errands: a warning visit, a visit to the smith, exploring | `needs-check` |
| 44 | `note.assumption.standing_routine` | That the worship evening and rest days follow a standing routine, how often the family is shown coming home, and that an evening shown once counts for the seasons until the next | `needs-check` |
| 45 | `note.assumption.alert_and_recall` | That a region is known to be under threat for a time before it becomes unsafe, how long that is, that members can be called home in that time, and that a region does not come under threat while it is the only way home for other land | `needs-check` |
| 46 | `note.assumption.pause_and_speed` | Pausing and the speeds. They are aids for the player; the account has one course of events | `needs-check` |
| 47 | `note.assumption.landscape` | The look of the land: its plants, rocks and ground, and how fields are bounded. Which plants are shown is checked as a fact before they are drawn (CONTRIBUTING section 1) | `needs-check` |

Entries of tier 1 section 17 whose rule changes, and whose text therefore changes and is `needs-check` again: 2 (the year's four seasons are no longer turns), 3 (how much one person does), 10 (when regions become unsafe), 14 (the reminder), 15 (what raises and lowers unity: the evenings held), 16 and 34 (the worship evening and rest days, with 44), 18 (disagreements: talked through at home), 20 (restarting a season and returning to a year, now restore points), 29 (the visit to the smith as an errand), 30 (unexplored land and exploring), 32 (learning by time at work).

## 22. Decided on 2026-12-07

The maintainer's answers to the fourteen questions of the definition, each the option the lead had suggested (`docs/decisions.md` has the questions, the options not chosen and where the second review stood).

| Decision | Question | Answer | Here |
| --- | --- | --- | --- |
| 168 | How walking relates to the calendar | Time lapse: two minutes a year (the year replaced by decision 192: four minutes), figures really walk at about 4 m a second | sections 1 and 3 |
| 169 | What makes a season count as a worship evening kept | The evening that is held counts | section 7 |
| 170 | How often the family is seen coming home | Every 3 years | section 7 |
| 171 | How rest days show and what they cost | Seen at home | section 7 |
| 172 | What a new game starts with | Rest on, the evening still to arrange | section 7 |
| 173 | Where talking and comforting are chosen | On the event, and in the drawer while it applies | section 7 |
| 174 | When a threat alert pauses the game | On, and only when a member is concerned | sections 11 and 15 |
| 175 | Saved games of the turn-based game | They keep loading | section 18 |
| 176 | The selection mark | A hollow diamond at the feet, a soft outline for a zone | `docs/rtwp-plan.md` section 5 |
| 177 | When narration clips may be loaded | One exception, for narration only | `docs/rtwp-plan.md` section 6 |
| 178 | The narration's voice | A voice designed from a description | `docs/rtwp-plan.md` section 6 |
| 179 | A sound at a season's end | No | `docs/rtwp-plan.md` section 6 |
| 180 | Three commits left behind | Into the refactor branch | `docs/rtwp-plan.md` section 8 |
| 181 | What "start definition" covers | The documents, then the lead stops | `docs/rtwp-plan.md` section 1 |
| 182 | Whether every 3 years stays, with the real cost known (about a sixth of the household's time) | Three years; it may still be tuned later | section 7 |

## 23. Decided on 2026-12-08

The maintainer's decisions after whole campaigns had first been played on the engine in ticks (`docs/decisions.md` has the questions, his words and the options not chosen).

| Decision | Question | Answer | Here |
| --- | --- | --- | --- |
| 192 | What gives way so that the build fits the balance target | A year of four minutes; the figures keep their pace | sections 1, 9, 11 and 19 |
| 193 | How a member gets from place to place inside a work zone | Straight across; the ways are for the journey there and back | section 3 |
| 194 | A member sealed in where no recall helps | No land is ever cut off | section 11 |
| 195 | Whether a recalled member may walk home through land under threat | Yes, as built | section 11 |
| 196 | How long the player's yes to a region under threat lasts | As built: it ends with the errand, role or zone it was given with | sections 5 and 11 |
| 197 | When the family comes home, and whether anything moves the date | As built: fixed dates at the start of `fallow` of every third year | section 7 |
| 198 | What makes rest days count as kept | As built: rest that is taken counts | section 7 |
| 200 | A switch to pause at each season's end | Yes: off for a new player, in the options, and offered in a carried-over game's notice | sections 15 and 18 |
| 201 | What that pause shows | The season in a few lines | section 15 |
| 203 | The storekeeper: carry the food to the ark, as the rules say, or store it at home, as it was built | Built as the rules say | section 5 |
| 204 | A stay at home that costs a harvest or a sowing | Said in words, before the choice | section 7 |
| 205 | When a named event is told whose region is held back | Later, whole, as built | section 11 |
| 206 | Whether a recall leads home over land nobody has explored | Yes: a recalled member may walk home over unexplored land | sections 2 and 11 |
| 207 | How often an alert should concern the family | The target reworded, the rate left | section 19 |
