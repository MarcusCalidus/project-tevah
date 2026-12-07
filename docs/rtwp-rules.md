# Real time with pause: the rules

**Status: draft of 2026-12-07 for the maintainer's approval (phase 0 of issue 37). Nothing in it is built.** It was written by the lead agent from the nine decisions of issue 37 (`docs/decisions.md`, decisions 156 to 164) and from `docs/tier1-rules.md`, which it changes. The points the maintainer still has to decide are listed in section 22 and marked **(open O1)** and so on where they bite.

**How to read this file**

- `docs/tier1-rules.md` stays the record of the turn-based game, which the tag `v1-turn-based` preserves. Once this file is approved it is the source for the rules of play, and a section of the tier 1 rules that the table below calls "stays" holds as written there.
- Everything here that scripture does not state is a **game assumption** and gets an entry in the in-game notes view (section 21).
- **Every number is provisional.** Numbers live in `src/sim/data/` and are tuned by the balance pass. A change to a number is the lead's to make; a change to a rule (a sentence in this file) comes to the maintainer first if it touches theology, a failure condition, a hard rule or scope.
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
| 7 Build stages, 8 The design step | stay; progress runs smoothly, the check comes the moment a section's last stage is finished: section 10 |
| 9 Food, 10 Timber and tar | stay, with the farming year in real time: section 8 |
| 11 Violence | changed: the alert and the recall, section 11 |
| 12 Family unity | stays season by season; the worship evening and rest become a standing routine: sections 7 and 12 |
| 13 The warning | stays as a direct order: section 6 |
| 14 The death of Lamech | stays; comfort is part of the routine: section 7 |
| 15 Failure | changed: restore points, section 13 |
| 16 Order of one season's resolution | replaced: section 14 |
| 17 Game assumptions | stays and grows: section 21 |
| 18 Randomness | stays, with ticks: section 16 |
| 19 The end of tier 1 | stays |
| 20, 21 What the simulation tells; what the player may see | stay and grow: section 17 |
| 22 Tools and the smith | stays; wear counts time at work, the visit is a direct order: sections 6 and 9 |

## 1. Time

- The simulation advances in **ticks** of one tenth of a second of game time. It never reads a clock: the controller counts real time and asks for ticks, none while the game is paused, and 10, 20 or 40 a second at the speeds 1×, 2× and 4×.
- **A season lasts 30 seconds at 1×** (300 ticks), a year two minutes. A campaign of 40 to 45 years is 80 to 90 minutes at 1× and half of that at 2× **(open O1)**.
- The year keeps its four seasons and their names: `sowing`, `growing`, `harvest`, `fallow`. The campaign starts paused in the `sowing` season of year 1, after the commission.
- **No day and no night.** At this pace a day would last a quarter of a second. The light on the map does not change with time (one sun, all shadows one way, as today).
- **The map shows time lapse.** A figure walks at a pace the eye can follow while a whole year passes in two minutes. So a tree felled, a load brought in or an evening together that is shown once stands for many. The notes view says so (section 21, entry 1).
- There is no deadline and no countdown, as before. The target for balance stays about 40 to 45 years for a careful player.

## 2. The world under the map

- The map, its terrain, its nine regions, the fords, the ark's footprint and the unexplored land stay as they are in the data: 24 by 16 hexes of 20 m. **No hex is shown or named to the player** (decision 156): no grid, no hex outline, no hex-shaped field, fog or border.
- A place in the world is a point in metres. Whatever a rule needs to know of a point (its terrain, its region, whether it is explored) is read from the hex it lies in.
- **Explored land.** Land within 40 m of a member is explored as the member walks. An `explore` order explores everything within 80 m of its target (section 6). Members walk and work on explored land only.
- **Regions** are `safe`, `threatened` or `unsafe` as before; two are protected (section 11).

## 3. Walking

- A member walks at **3 m a second** on open ground. In a wood the pace is 0.7 of that, on a hill 0.6, at a ford 0.6. Carrying or dragging a load: 0.8. Hurrying after a recall: 1.5.
- **Members keep to one network of ways that starts at home.** It is the cheapest way from home to every explored place, so two ways share their first stretch and part at a fork; they never cross. A member leaves it only inside the place of work. A way crosses the river at a ford and nowhere else, and never enters an `unsafe` region.
- With these values a walk from home takes about: the household's fields 10 to 20 seconds, the near woods 25 to 40, the middle woods 40 to 75, the far woods 75 to 115, the tar pits 50 to 85, a settlement 65 to 90 (measured on the game's map). **An outing therefore spans seasons**: a visit to a settlement, there and back, is more than a year on the calendar **(open O1)**.
- Nobody of the household walks within 40 m of a figure of the Nephilim, and the Nephilim keep that distance from every way a member is on (today's rule of two hexes, in metres).

## 4. Roles and work zones

Each member has one **role** that stands until the player changes it, or none (the member stays at home). Every member can take every role.

| Role | Work (tier 1 task) | Where | Needs |
| --- | --- | --- | --- |
| `feller` | `fell` | a zone in a wood | |
| `hauler` | `haul` logs or raw tar to the site | from piles; a zone may say where from | |
| `hewer` | `hew` | the building ground | |
| `joiner` | `join` | the building ground | the stage's skill; its design sections set |
| `tar_gatherer` | `gather_tar` | a zone at a tar pit | |
| `pitch_worker` | `boil_tar`, `coat` | the building ground | `tar_boiling`; for coating `hull_coating` and the coating stage |
| `farmer` | `farm` | a zone of household fields | |
| `storekeeper` | `store` | home and the ark | `food_drying`; compartments finished |

- **A work zone** is a place the player marks on the map for a member's role: a point and a fixed reach round it (50 m in a wood, 60 m for fields, the whole group for a tar pit). It takes in the land of the fitting kind within that reach. Zones are soft: they may overlap, they have no grid and no straight borders, and a zone of fields never takes in a settlement's fields.
- A new campaign starts with nobody in a role and the household's fields as the default zone for the first farmer.
- A role that cannot be given (a skill is missing, the place is unexplored or in an `unsafe` region) is refused, and the interface does not offer it.

## 5. What a member does without being told

A member with a role works in a loop and decides the next step alone. The first line that is possible is done; the roster always says in words what the member is doing and, when idle, why.

| Role | Loop |
| --- | --- |
| `feller` | walk to the zone; fell the nearest standing timber and lay the logs on a pile there; when the zone has no timber left: haul from its piles; then idle |
| `hauler` | walk to the fullest pile that can be reached (in the own zone if one is set) of what the site lacks more, logs or raw tar; take one load; bring it to the site; repeat. With no pile worth a load: idle at home |
| `hewer` | hew logs at the site into beams; with no logs: idle |
| `joiner` | build beams into the current timber stage; when it is not a timber stage, or beams are out: hew; then idle |
| `tar_gatherer` | gather at the pit and lay the raw tar on a pile there |
| `pitch_worker` | coat, when the coating is the current stage and pitch is at hand; otherwise boil raw tar into pitch; with no raw tar: idle |
| `farmer` | `sowing`: sow; `growing`: tend; `harvest`: reap and carry the crop home; `fallow`, or when the fields need nothing: store if that is possible, otherwise haul |
| `storekeeper` | carry food from the larder into the ark's stores; with nothing to store: idle |

- **Idle is never a failure.** An idle member waits at the place of work or at home and a notice says why (no logs at the site, no timber left in the zone, the design is not set).
- A member on the way into a region that turns `unsafe` turns round before its border. A member whose zone lies in an `unsafe` region waits at home until it is safe again and then goes back to work unasked.

## 6. Direct orders

A direct order is one errand for one member. It sets the role aside, and when it is done the member walks home and takes the role up again.

| Order | What happens |
| --- | --- |
| `warn` | The member walks to a settlement's edge and warns. The response (ridicule or indifference, drawn from the seed) is told as text. Tier 1 section 13 holds: nobody converts, ridicule weighs once in a season, no count is kept |
| `visit_smith` | The member walks to a settlement with a smith and has one or both sets of tools repaired, at the price and by the rule of tier 1 section 22 (the household's meal comes first). The smith's offer is told once, on the first visit |
| `explore` | The member walks to a point at the edge of the explored land; on arrival everything within 80 m is explored |
| `recall` | The member drops everything, hurries home and stays there. A recall can name one member or everybody in a region. A recalled member takes the role up again when the region they left is safe, or at once when the player gives a role or an order |

- An order into an `unsafe` region is refused. An order into a `threatened` region is accepted after the interface has asked.
- The yearly reminder about the warning stays (tier 1 section 13), with no effect, counted from the last visit made.

## 7. The household's standing routine

Set once and changed when the player sees fit. It replaces the season plan's settings.

| Setting | Values | At the start |
| --- | --- | --- |
| Family worship evening | off, or a rotation of one or more of: `account`, `retell`, `prayer`, `prepare` for `ridicule`, `prepare` for `violence` | not arranged; the game says so in words until it is |
| Rest days | on or off | on |
| Talk a disagreement through | on or off | on |
| Time to comfort one another after a death | on or off | on |
| Skill in focus | one skill that can be learned, or none (tier 1 section 6) | none |

- **Coming home.** With the worship evening or rest days on, the whole family walks home every 16 seasons (eight minutes at 1×) and gathers in the courtyard **(open O2)**. The first evening is held at the start, when all eight are at home. The evening takes 12 seconds, with the rotation's next format and, for `account` and `retell`, the next topic as a text the player may open; rest days add 12 seconds of rest at home. Then everybody returns to work unasked.
- A member on a direct order finishes it first; the evening waits for up to two seasons and is then held by those who are at home.
- **What it costs** is the time it takes: the walk home and back and the time together. The flat costs of the season plan (4%, 6%, 20%, 5%) are gone.
- **What it does to unity** is counted season by season, as in tier 1 section 12 and with its numbers: a season with the worship evening arranged counts as kept, and as kept in a different format while the rotation holds two or more; a season without counts as neglected. Rest days likewise. The gathering on the map is the part of the routine that is seen; no count of evenings is kept or shown.
- **Prepared.** The household is prepared for a topic from the first evening held with its `prepare` entry, for as long as that entry stays in the rotation and four seasons longer.
- **A disagreement** begins by the seeded chance of tier 1 section 12 and pauses the game with its text. With "talk it through" on, the two couples walk home, sit together for 20 seconds, and it ends (+2). While it is open it costs unity as before.
- **After Lamech's death** (told when the coating becomes the current stage; the game pauses), with "time to comfort one another" on, the family comes home as soon as it can and stays together to the end of the second season after the death; each of those two seasons that ends with the family gathered counts as a season of comfort (tier 1 section 12).

## 8. The farming year and food

- Tier 1 section 9 holds: sowing, tending, the crop, eating, spoilage, the stores' target, storing only after the compartments.
- A farmer's work is added tick by tick in the season it belongs to. The crop reaches the larder when the farmer carries it home.
- **The household eats at each season's end**, 8 food as before, wherever its members are. If larder and stores together hold less, the season fails with `food_out`.
- The forecast says, as today, whether the food lasts until the next harvest, from the stocks and the fields as they stand.

## 9. Work, loads, practice, skills and tools

- **Work at a place** is added tick by tick. A member who works a whole season without a break does what tier 1 section 5 gives for a season: 10 times the factors for practice, team, unity, skill and tools, and from that the logs, beams, tar and food of the task table there. The `travel` and `plan` factors are gone: walking and the routine cost their own time.
- **A team** is the members with the same task within 15 m of one another; its factor is as before.
- **A load** is what one member brings in one walk: 30 logs or 30 raw tar, times the factors for practice, unity and the skill `log_sledges`. On the map it shows as one log dragged on a rope, a beam on a shoulder, or a sledge once sledges are learned.
- **Practice, learning and wear count time at work.** One practice point, one learning point for the skill in focus and one unit of wear (tier 1 sections 3, 6 and 22) for every season's worth of time (300 ticks) a member spends at productive work of the fitting kind; for a hauler, the time of every walk that brought a load in. Walking to and from work, idling, direct orders and time at home count for nothing.
- The levels, the ten skills and their costs, the tools' words and the smith's price are those of tier 1.

## 10. The ark

- Tier 1 sections 7 and 8 hold: the stages and their order, the amounts, the design sections and their options, the entrance planned with the hull.
- Progress is added tick by tick and shown as it grows.
- **The check comes at once.** The moment the last stage of a design section is finished, the section is compared with the commission. If it matches, the game pauses with the report that the stage is finished and checked. If it differs, the game fails with `design_mismatch` (section 13).
- When the next stage waits for a design section that is not set, the game pauses and says which one.

## 11. Violence: the alert and the recall

- The world's violence level, the chance that a region becomes `threatened`, the named events and the protected regions are those of tier 1 section 11. Regions change at a season's end.
- **The alert.** When a region becomes `threatened`, a notice names it and the members who are in it or on the way into it, and the game pauses if the player has left that switch on (it is on at the start). Figures of the Nephilim are seen walking into the region.
- **The window.** A `threatened` region becomes `unsafe` at the end of the second season after the alert: 60 seconds at 1×. It is told in words and by the calendar, never as a countdown.
- **The recall.** One tap on the notice recalls everybody in the region or bound for it (section 6). The window is long enough for it: measured with this draft's values, a hurrying member is out of every region within 47 seconds from its deepest point, and a test holds every region to four fifths of the window.
- **The safety check.** If a member is inside a region at the moment it becomes `unsafe`, the game fails with `member_in_danger`.
- An `unsafe` region stays so for 2 to 5 seasons, after a named event for 8 to 12, as before (hidden; to be tuned, since a season is now half a minute). No way leads through it, and a pile in it cannot be reached. A member beyond it, who cannot come home without crossing it, waits where they are in safety.
- Nobody in the household fights, and no order exists that does. The only answer to danger is to stay away.

## 12. Family unity

Tier 1 section 12 holds with its numbers, counted at each season's end: the word and its work factor, the worship evening and rest (as section 7 says when they count as kept), ridicule after a warning and near a settlement (a member counts as working near a settlement when they worked within 40 m of one in that season), the named events, a region next to home becoming `unsafe`, a disagreement, Lamech's death and comfort. If unity reaches 0 the game fails with `unity_lost`.

## 13. Failure and restore points

| Id | When | Back to |
| --- | --- | --- |
| `member_in_danger` | a region becomes `unsafe` with a member inside | the start of the season in which the alert came |
| `design_mismatch` | a finished design section differs from the commission | the start of the current season; the design changes made since are kept, so that the design can be corrected |
| `food_out` | a season ends and the household cannot eat | the start of that season |
| `unity_lost` | a season ends with unity at 0 | the start of that season |

- A failure shows "Not yet as commanded" with its reason, in German „Noch nicht genau so, wie Gott es gesagt hat“, and returns the game to the restore point named above, **paused**. The same choices lead to the same result, so the player has to change something.
- **Restore points.** The game keeps the state at the start of every year, for good, and at the start of each of the last four seasons. The player can return to the start of this season or of any earlier year at any time; returning to a year discards the later points.
- Not failures: ridicule, indifference, a blocked way, an idle member, slow progress, a neglected warning.

## 14. Order of one tick, and of a season's end

**One tick**

1. The player's actions given since the last tick are carried out.
2. The routine: a gathering is called, held or ended.
3. Each member in the fixed order of the household: decide the next step if the last is done; walk; work; land near the member is explored.
4. Stages that are finished are closed; a finished design section is checked (`design_mismatch`).
5. Skills learned, tools worn to a new word, events to tell.
6. If this tick ends a season: the season's end, below.

**A season's end**

1. Events: ridicule near a settlement, a new disagreement, a named event, the yearly reminder.
2. Unity changes (`unity_lost`).
3. The household eats (`food_out`); food spoils; at the end of `fallow` the fields are cleared.
4. Regions change; the safety check (`member_in_danger`); the violence level rises.
5. Forests grow.
6. Completion is checked (tier 1 section 19).
7. A restore point is kept.

A failure at any step ends the tick, and nothing of it is kept.

## 15. When the game pauses by itself

| Always | If the player's switch is on (on at the start) | Never: a notice at the edge only |
| --- | --- | --- |
| an instruction panel; the commission; a design section that must be set; a stage finished and checked; a named event; Lamech's death; a disagreement beginning; a failure; the ark complete; the page hidden | a region becoming `threatened` | the response to a warning; ridicule near a settlement; the worship evening's text; a skill learned; tools worn; the food forecast; the yearly reminder; a region safe again; the smith's offer |

Reading a text that paused the game does not start it again: the player does.

## 16. Randomness and determinism

- The simulation never calls `Math.random` and never reads the clock. Every draw is a pure function of the campaign's seed, the season's number, a fixed tag and an index, as in tier 1 section 18; a draw never depends on what the player did.
- **The same seed and the same actions at the same ticks give the same game**, on every device. To keep that true the simulation counts positions in whole centimetres and uses only addition, subtraction, multiplication, division and the square root on them: no sine, cosine or power, whose last digit may differ from one browser to the next. A lint rule and a test with a fixed result guard it.

## 17. What the simulation tells, and what the player may see

- As before the simulation holds no text: events, notices, reasons and refusals are ids with parameters.
- New in the player's view: the tick and how far the season has run; for each member the place, the heading, the role, the zone, what they are doing (an id) and what they carry; the routine; the open alerts with the members concerned; how far each stage has come.
- Hidden as before: the number behind unity, the violence level, how long a region stays unsafe, how long the household stays prepared, the season of the last warning visit, the seed. The window before a region becomes unsafe is told by the calendar (section 11), not as seconds left.

## 18. Saving

- The game is saved at every season's start, when it pauses, when a design changes and when the page is hidden. A failure is not saved.
- **Saved games of the turn-based game keep loading (open O3).** A migration brings a campaign of format 5 to format 6: stocks, stages, design, skills, practice, tools, unity, regions, explored land, fields, timber, piles and the yearly restore points carry over as they are; every member stands at home with the role that fits their last order suggested but not set; the routine has rest days on and the worship evening not arranged; the game opens paused at the start of the season it was saved in, with one notice that the game now runs in real time. The stored text of the old format is kept beside the new one, untouched, until the player deletes it.

## 19. Balance targets

- With the reference policy (a careful player: the design as commanded, the routine arranged, roles by need, every alert answered) every one of 60 seeds completes, the middle one in 40 to 45 years.
- Each failure can still be reached by a careless policy (a design that cuts corners, an alert ignored, no worship evening, too few farmers), and each such campaign can still be completed after it.
- The same seed twice gives the same saved text, byte for byte.

## 20. What this draft leaves as it is

Nobody is converted and nothing is counted or rewarded for a warning or a worship evening. The household never fights. Only the eight work on the ark. The animals are not part of tier 1. Jehovah is not depicted and is given no invented words; instruction panels are text, read in silence. Unity and the tools' condition are words. The outcome is fixed.

## 21. Game assumptions for the notes view

Each line becomes one entry in the notes view, written by the `content` agent in English and German, **marked `needs-check`** and listed in `docs/content-check.md` until the maintainer clears it. They continue the list of tier 1 section 17.

| # | Id | The assumption | Status |
| --- | --- | --- | --- |
| 39 | `note.assumption.time_lapse` | The map shows the household's life in time lapse: a year passes in about two minutes, no day and night are shown, and a tree felled, a load brought in or an evening together shown once stands for many | `needs-check` |
| 40 | `note.assumption.standing_roles` | That each member keeps one kind of work until told otherwise, and what a member does unasked | `needs-check` |
| 41 | `note.assumption.work_zones` | That felling, tar gathering and farming are tied to places the player marks | `needs-check` |
| 42 | `note.assumption.walking` | How fast people walk and carry, that they keep to worn ways from home, and how much one load is | `needs-check` |
| 43 | `note.assumption.errands` | Single errands: a warning visit, a visit to the smith, exploring | `needs-check` |
| 44 | `note.assumption.standing_routine` | That the worship evening, rest days, talking a disagreement through and comforting one another follow a standing routine, and how often the family is shown coming home | `needs-check` |
| 45 | `note.assumption.alert_and_recall` | That a region is known to be under threat for a time before it becomes unsafe, how long that is, and that members can be called home in that time | `needs-check` |
| 46 | `note.assumption.pause_and_speed` | Pausing and the speeds. They are aids for the player; the account has one course of events | `needs-check` |
| 47 | `note.assumption.landscape` | The look of the land: its plants, rocks and ground, and how fields are bounded. Which plants are shown is checked as a fact before they are drawn (CONTRIBUTING section 1) | `needs-check` |

Entries of tier 1 section 17 whose rule changes, and whose text therefore changes and is `needs-check` again: 2 (the year's four seasons are no longer turns), 3 (how much one person does), 10 (when regions become unsafe), 14 (the reminder), 16 and 34 (the worship evening and rest days, with 44), 20 (restarting a season and returning to a year, now restore points), 30 (unexplored land and exploring).

## 22. Open points for the maintainer

| # | Question | The draft assumes | Other ways |
| --- | --- | --- | --- |
| O1 | **Walking against the calendar.** At a pace the eye can follow, a walk from home to the middle woods takes about a minute; at two minutes a year that is half a year, and a warning visit takes more than a year | Real walking at 3 m a second, two minutes a year, and the time-lapse note (sections 1 and 3) | Faster figures (6 m a second: half the time, everybody hurries); longer years (four to five minutes: three hours and more at 1×); walking only shown, not simulated (today's arithmetic by seasons, which is not what decisions 156 and 157 describe) |
| O2 | **How often the family comes home.** A gathering costs a member in the middle woods about two minutes of walking | Every 16 seasons (eight minutes at 1×), unity counted season by season by the routine as set (section 7) | Once a year (the family does little else); only the members near home gather; the gathering is shown but costs nothing |
| O3 | **Saved games of the turn-based game** | A migration, with the old text kept beside the new one (section 18) | A notice and a new game (CONTRIBUTING section 5 would have to change); the turn-based game kept playable at an address of its own as well |
| O4 | **The selection mark.** CONTRIBUTING section 3 says it is a hex outline | A small hollow diamond on the ground at a member's feet; a zone as a soft, uneven outline with gaps; no ring, no "+", no "x" | The maintainer's wording |
| O5 | **Narration loading.** Decision 164 asks for clips loaded per language and scene; CONTRIBUTING section 5 says nothing is fetched after the game has loaded | An exception for narration clips only, from the game's own address | All clips of the chosen language in the background from the start |
| O6 | **The alert's pause** | On at the start, with a switch (section 15) | Off at the start |
