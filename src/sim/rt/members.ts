import { PRODUCED_MIN } from '../data/household.ts';
import { STORES_TARGET } from '../data/food.ts';
import { CROP_LOAD, SETTLEMENT_NEAR_MM } from '../data/rt.ts';
import { STAGE_DEFS } from '../data/stages.ts';
import { TOOL_OF_TASK } from '../data/tools.ts';
import { TASK_GROUP } from '../data/work.ts';
import { HEX_COUNT } from '../hex.ts';
import type { WhyId } from '../ids.ts';
import { getMap } from '../mapgen.ts';
import { changeField, changePile, fieldAt, layDown, pileAmount, stateOf, takeTimber, working } from './draft.ts';
import type { Working, WorkingMember } from './draft.ts';
import { arriveHome, errandArrive } from './errands.ts';
import { centreOf } from './geometry.ts';
import { loadSize, TASK_OF, teaches, withLearning, withPractice, wornBy, workPerTick, yieldOf } from './labour.ts';
import { claimedByOthers, cropLeft, farmerNothingWhy, fieldRoom, stageRoom, storesLoad, storeTake, straightTo, WORK_DOINGS } from './loops.ts';
import type { Step, WorkDoing } from './loops.ts';
import { headHome, nextStep } from './priority.ts';
import type { RtEvent, RtJob, RtState } from './types.ts';
import { redirect, setOff, walkTick } from './walk.ts';
import { currentOf, factsOf } from './stages.ts';
import { ticksIntoSeason } from './time.ts';
import { hexOfMember, withinReach } from './zones.ts';

export { layDown } from './draft.ts';

/*
 * Rules section 14, "One tick", step 2: each member in the fixed order of the household decides the
 * next step if the last is done (by what comes first: `nextStep`, priority.ts), walks, and works; land
 * near the member is explored as they walk (walk.ts); an errand that arrives is carried out. The work
 * of the tick is added after every member has decided and walked, so that a team (rules section 9:
 * the members doing the same task at the same place in this tick) is known before anyone's work is
 * added.
 */

const NO_JOB: RtJob = { claim: null, walkTicks: 0, field: -1 };

/** The members' part of one tick: the state with every member's step, walk and work done, and the events it tells (errands that arrived). */
export function membersStep(base: RtState): { readonly state: RtState; readonly events: readonly RtEvent[] } {
  const w = working(base);
  w.ticking = true;
  const moved = new Set<WorkingMember>();
  const seasonBegins = ticksIntoSeason(w.base.tick) === 0;
  for (const m of w.members) {
    if (m.where.kind !== 'place') {
      headHome(w, m);
      // Step 22e (the second review of step 22b): `doing` says what the member does. A member who
      // hurried home and whose recall has ended (the regions safe again, or an order or a role given on
      // the way) decides anew: on a way or a line they finish the stretch or the line, and off a line
      // the walk to the middle, and take the way to the new target from there.
      if (m.recall === null && m.doing === 'hurry_home') {
        decideAgain(w, m, true, moved);
        continue;
      }
      // Step 21 (rules section 8): a farmer's work belongs to its season. A farmer on the way to work
      // decides anew at a season's first tick, as the new season's work and the fields stand; so does a
      // farmer who carries food from the larder to the ark (the review of step 22g: loops.ts `farmerKeeps`).
      const farmerWalks = m.doing === 'walk_to_work' || (m.doing === 'carry' && storesLoad(m));
      if (seasonBegins && m.role === 'farmer' && farmerWalks && m.order === null && m.recall === null) {
        decideAgain(w, m, true, moved);
        continue;
      }
      moved.add(m);
      moveOn(w, m);
    } else {
      carryOut(w, m, nextStep(w, m), true, moved);
    }
  }
  workAll(w, moved);
  return { state: stateOf(w), events: w.events };
}

/** `membersStep` without its events: the state only. */
export function membersTick(base: RtState): RtState {
  return membersStep(base).state;
}

/** Rules section 12: the hexes whose centre lies within SETTLEMENT_NEAR_MM of a settlement's centre. Computed once. */
let near: ReadonlySet<number> | null = null;
function nearSettlement(hex: number): boolean {
  if (!near) {
    const settlements = getMap().settlements;
    const out = new Set<number>();
    for (let h = 0; h < HEX_COUNT; h++) if (settlements.some((s) => withinReach(h, centreOf(s), SETTLEMENT_NEAR_MM))) out.add(h);
    near = out;
  }
  return near.has(hex);
}

/**
 * Carries out a step for a member who stands at a place. With `walk`, a member who sets off walks in
 * this tick; without it (an action of the player, or the end of a tick's walk) they only set off.
 * Members who walk are added to `moved`, so that they do no work in the same tick. A walk whose target
 * is where they stand arrives at once, and the member decides once more (`again`), so that what they
 * are doing is told right; no more than once, so that nothing is carried twice in one tick.
 */
export function carryOut(w: Working, m: WorkingMember, step: Step, walk: boolean, moved: Set<WorkingMember>, again = true): void {
  const map = getMap();
  const here = hexOfMember(m);
  m.why = step.why;
  // Decision 203: food from the larder that a member at home is not carrying to the ark goes back into
  // the larder (a coming home that holds them, a new step that walks elsewhere): food at home is the larder's.
  const load = m.load;
  if (load && storesLoad(m) && m.where.kind === 'place' && here === map.home && !(step.kind === 'go' && step.target !== here)) {
    w.stock.larder += load.amount;
    m.load = null;
  }
  // A walk for a load keeps the ticks walked for it so far; anything else ends the errand.
  const hauling = step.kind === 'go' && (step.doing === 'walk_to_pile' || step.doing === 'carry');
  const walkTicks = hauling ? m.job.walkTicks : 0;
  if (m.job.claim !== null || m.job.walkTicks !== walkTicks) m.job = { ...m.job, claim: null, walkTicks };
  if (step.kind === 'work' || step.kind === 'stay') {
    m.doing = step.doing;
    return;
  }
  const target = step.kind === 'go' ? step.target : step.home ? map.home : here;
  if (target === here && step.kind === 'idle') {
    m.doing = 'idle';
    return;
  }
  // Decision 193: from a piece of the zone's land to another, straight across where that is quicker.
  const straight = step.kind === 'go' && (step.doing === 'walk_to_work' || step.doing === 'walk_to_pile') && straightTo(w, m, here, target);
  if (straight) {
    m.where = { kind: 'line', from: here, to: target, mm: 0 };
    m.route = [];
  }
  const result = straight ? 'set' : setOff(w, m, target);
  if (result === 'none') {
    // No way leads there: a load is laid down where they stand, and they wait (rules sections 5 and 6).
    layDown(w, m);
    m.job = { ...m.job, walkTicks: 0 };
    m.doing = 'idle';
    m.why = 'no_way';
    return;
  }
  m.doing = step.kind === 'go' ? step.doing : 'walk_home';
  if (step.kind === 'go' && step.claim) m.job = { ...m.job, claim: step.claim };
  if (result === 'here') {
    arrive(w, m);
    if (again) carryOut(w, m, nextStep(w, m), walk, moved, false);
    return;
  }
  if (walk) {
    moved.add(m);
    moveOn(w, m);
  }
}

/**
 * Step 21: a member's next step decided anew, wherever they stand (rules section 4: a role or a zone
 * given takes effect at once; section 8: a farmer's walk at a season's first tick). At a place, or on a
 * way at its very start (they stand at the hex they set off from), as `carryOut` does. On a way, they
 * walk towards the step's place from the next tick (`redirect`): the target of a walk, home for an idle
 * step that waits at home, and otherwise the hex they are nearer to, where they decide again; where no
 * way leads there, they finish the stretch and decide at its end. What they carry stays with them (a
 * load is never lost: the caller has laid down what the new task does not bring in). With `walk`, they
 * walk in this tick.
 */
export function decideAgain(w: Working, m: WorkingMember, walk: boolean, moved: Set<WorkingMember>): void {
  const map = getMap();
  if ((m.where.kind === 'way' || m.where.kind === 'line') && m.where.mm === 0) {
    m.where = { kind: 'place', hex: m.where.from };
    m.route = [];
  }
  if (m.where.kind === 'place') {
    carryOut(w, m, nextStep(w, m), walk, moved);
    return;
  }
  const step = nextStep(w, m);
  const here = hexOfMember(m);
  const target = step.kind === 'go' ? step.target : step.kind === 'idle' && step.home ? map.home : here;
  m.why = step.why;
  m.doing = step.kind === 'go' ? step.doing : target === map.home ? 'walk_home' : 'walk_to_work';
  const hauling = step.kind === 'go' && (step.doing === 'walk_to_pile' || step.doing === 'carry');
  const walkTicks = hauling ? m.job.walkTicks : 0;
  if (m.job.claim !== null || m.job.walkTicks !== walkTicks) m.job = { ...m.job, claim: null, walkTicks };
  if (step.kind === 'go' && step.claim) m.job = { ...m.job, claim: step.claim };
  if (redirect(w, m, target) === 'none') m.route = [];
  if (walk) {
    moved.add(m);
    moveOn(w, m);
  }
}

/** One tick of walking for a member on a way, and what happens when they arrive. */
function moveOn(w: Working, m: WorkingMember): void {
  const result = walkTick(w, m);
  // Held on a stretch closed at both ends (cut off, rules section 11): `doing` keeps what they walk
  // for, so that the walk goes on when a way opens; `why` says that they stand.
  if (result === 'held') {
    m.why = 'cut_off';
    return;
  }
  if (m.why === 'cut_off') m.why = null;
  if (m.doing === 'walk_to_pile' || m.doing === 'carry') m.job = { ...m.job, walkTicks: m.job.walkTicks + 1 };
  if (result === 'walking') return;
  if (result === 'stopped') {
    m.doing = 'idle';
    m.why = 'no_way';
  } else {
    arrive(w, m);
  }
  // At the end of a walk the member decides the next step at once and sets off, so that what they
  // are doing is told right; they walk on in the next tick.
  carryOut(w, m, nextStep(w, m), false, new Set());
}

/**
 * What happens when a walk reaches its target: an errand arrives at its place, and at home the sets of
 * tools from the smith are full again and an errand ends (rules section 6, errands.ts); a hauler picks
 * up its load (rules section 5); a farmer picks up a crop load at the field (rules section 8); a load
 * arrives at the site and joins its stock, and the ticks walked for it count as practice in `haul` and
 * as learning for a skill in focus that `haul` teaches (rules section 9); the crop arrives home and
 * goes into the larder.
 *
 * The rules say that a hauler speaks for its load on setting out and do not say what is picked up.
 * The reading built here (the lead's of 2026-12-07): on arrival, up to one load of what the pile holds
 * and no other member has spoken for, so that logs felled while the hauler walked come along, and
 * another's claim is never taken. What was spoken for is always there: only pick-ups take from a pile.
 */
function arrive(w: Working, m: WorkingMember): void {
  const map = getMap();
  if (m.where.kind !== 'place') return;
  const here = m.where.hex;
  // Step 20: an errand at its place; at home, the sets brought from the smith and an errand's end.
  errandArrive(w, m);
  if (here === map.home) arriveHome(w, m);
  const claim = m.job.claim;
  if (m.doing === 'walk_to_pile' && claim && claim.cargo === 'food') {
    // Decision 203: a load of food from the larder for the ark's stores, at home: up to what was spoken
    // for, as the larder and the stores' room allow now (loops.ts `storeTake`).
    m.job = { claim: null, walkTicks: 0, field: -1 };
    const amount = here === map.home && m.load === null ? storeTake(w, claim.amount) : 0;
    if (amount > PRODUCED_MIN) {
      w.stock.larder -= amount;
      m.load = { cargo: 'food', amount };
    }
    return;
  }
  if (m.doing === 'walk_to_pile' && claim && claim.hex === here && claim.cargo !== 'food') {
    const free = pileAmount(w.piles, here, claim.cargo) - claimedByOthers(w, m, here, claim.cargo);
    const amount = Math.min(Math.max(claim.amount, loadSize(w.base, m.practice)), free);
    m.job = { ...m.job, claim: null };
    if (amount > PRODUCED_MIN) {
      changePile(w, here, claim.cargo, -amount);
      m.load = { cargo: claim.cargo, amount };
    } else {
      m.job = { ...m.job, walkTicks: 0 };
    }
    return;
  }
  const field = fieldAt(w, here);
  if (m.doing === 'walk_to_pile' && m.role === 'farmer' && field && field.bundled > PRODUCED_MIN) {
    // Rules section 8: a crop load from what lies bundled at the field.
    const amount = Math.min(CROP_LOAD, field.bundled);
    changeField(w, here, { bundled: field.bundled - amount });
    m.load = { cargo: 'food', amount };
    m.job = { ...m.job, field: here };
    return;
  }
  // A load arrives wherever its walk ends at its place, also when the member came home for the family
  // with it, or turned there: logs and raw tar at the site, the crop at home. Decision 203: food from the
  // larder that comes home (its carrier called home, recalled, sent on an errand or given another role,
  // or the stores filled up) goes back into the larder; at the ark it is laid into the stores by the work
  // of storing (`workAll`), not on arrival.
  const load = m.load;
  if (!load) return;
  if (load.cargo !== 'food' && here === map.ark) {
    if (load.cargo === 'logs') w.stock.logs += load.amount;
    else w.stock.rawTar += load.amount;
    m.practice = withPractice(m.practice, 'haul', m.job.walkTicks);
    const focus = w.base.focus;
    if (teaches(focus, 'haul')) w.skillPoints[focus] = withLearning(w.skillPoints, focus, m.job.walkTicks);
    m.load = null;
    m.job = { ...NO_JOB };
  } else if (load.cargo === 'food' && here === map.home) {
    // Rules section 8: the crop carried home goes into the larder when it arrives; so does food from the larder.
    w.stock.larder += load.amount;
    m.load = null;
    m.job = { ...NO_JOB };
  }
}

/** Why a member who meant to work produced nothing in this tick: another member used up what it needed earlier in the tick. */
const NOTHING: Readonly<Record<WorkDoing, WhyId>> = {
  fell: 'no_timber',
  hew: 'no_logs',
  join: 'no_beams',
  gather_tar: 'no_way',
  boil_tar: 'no_raw_tar',
  coat: 'no_pitch',
  sow: 'fields_need_nothing',
  tend: 'fields_need_nothing',
  reap: 'fields_need_nothing',
  store: 'larder_low',
};

/**
 * The work of the tick (rules section 9), in the household's order, for every member who stands at a
 * place of work and did not walk in this tick. A team is the members with the same task at the same
 * place: the same hex of a zone or field, or the building ground (the site's hex). The factors are
 * those of the tick's start (the tools' condition included). Joining and coating build into the stage
 * that was current at the tick's start, never past its amount or the stock (tier 1 section 5); the
 * stage is closed and checked after the work (rules section 14, step 3). Work that produced something
 * gives, for each tick: 1 ÷ SEASON_TICKS of a practice point in the task's group, 1 ÷ SEASON_TICKS of
 * a learning point to the skill in focus when the task is one of its practice tasks, and the wear of
 * the set of tools the task uses (tier 1 section 22) divided by SEASON_TICKS: what tier 1 gives for a
 * season, for a season's worth of ticks.
 */
function workAll(w: Working, moved: ReadonlySet<WorkingMember>): void {
  const workers = w.members.filter((m) => !moved.has(m) && m.where.kind === 'place' && WORK_DOINGS.includes(m.doing));
  const teams = new Map<string, number>();
  const key = (m: WorkingMember) => `${m.doing}@${hexOfMember(m)}`;
  for (const m of workers) teams.set(key(m), (teams.get(key(m)) ?? 0) + 1);
  const base = w.base;
  const factors = { learned: base.learned, tools: base.tools, unity: base.unity };
  const stage = currentOf(base);
  const facts = factsOf(base.design);
  const room = (): number => stageRoom(w, stage, facts);
  for (const m of workers) {
    const doing = m.doing as WorkDoing;
    const task = TASK_OF[doing];
    if (!task) continue;
    const here = hexOfMember(m);
    // Rules section 12: work within 40 m of a settlement, for the season's yes or no.
    if (nearSettlement(here)) w.nearSettlement = true;
    const rate = workPerTick(factors, m.practice, task, teams.get(key(m)) ?? 1);
    let produced = 0;
    switch (doing) {
      case 'fell':
        produced = takeTimber(w, here, yieldOf('fell', rate));
        if (produced > 0) changePile(w, here, 'logs', produced);
        break;
      case 'hew':
        produced = Math.min(yieldOf('hew', rate), w.stock.logs);
        w.stock.logs -= produced;
        w.stock.beams += produced;
        break;
      case 'join':
      case 'coat': {
        const beams = doing === 'join';
        if (!stage || STAGE_DEFS[stage].material !== (beams ? 'beams' : 'pitch')) break;
        produced = Math.max(0, Math.min(yieldOf(doing, rate), beams ? w.stock.beams : w.stock.pitch, room()));
        w.built[stage] += produced;
        w.seasonBuilt += produced;
        if (beams) w.stock.beams -= produced;
        else w.stock.pitch -= produced;
        break;
      }
      case 'gather_tar':
        produced = yieldOf('gather_tar', rate);
        changePile(w, here, 'raw_tar', produced);
        break;
      case 'boil_tar':
        produced = Math.min(yieldOf('boil_tar', rate), w.stock.rawTar);
        w.stock.rawTar -= produced;
        w.stock.pitch += produced;
        break;
      case 'sow':
      case 'tend':
      case 'reap': {
        const field = fieldAt(w, here);
        if (!field) break;
        const work = yieldOf(doing, rate);
        if (doing === 'sow') {
          produced = Math.max(0, Math.min(work, fieldRoom(field, 'sow')));
          changeField(w, here, { sown: field.sown + produced });
        } else if (doing === 'tend') {
          produced = Math.max(0, Math.min(work, fieldRoom(field, 'tend')));
          changeField(w, here, { tended: field.tended + produced });
        } else {
          // Tier 1 section 9: farmers bring in up to HARVEST_FACTOR × work of the crop (`yieldOf`); here it is reaped and bundled.
          produced = Math.min(work, cropLeft(w, field));
          changeField(w, here, { reaped: field.reaped + produced, bundled: field.bundled + produced });
        }
        break;
      }
      case 'store': {
        // Decision 203: the work of storing is done at the ark, on the food a member carried there from
        // the larder: it goes from the load into the stores, never past their target. What is left of a
        // load below the tolerance goes in with the last of it, so that no food is lost to rounding.
        const carried = m.load;
        if (!carried || !storesLoad(m) || here !== getMap().ark) break;
        produced = Math.max(0, Math.min(yieldOf('store', rate), carried.amount, STORES_TARGET - w.stock.stores));
        const rest = carried.amount - produced;
        if (rest <= PRODUCED_MIN) {
          w.stock.stores += carried.amount;
          m.load = null;
          m.job = { ...NO_JOB };
        } else {
          w.stock.stores += produced;
          m.load = { cargo: 'food', amount: rest };
        }
        break;
      }
    }
    const group = TASK_GROUP[task];
    if (produced > PRODUCED_MIN && group) {
      m.practice = withPractice(m.practice, group, 1);
      if (teaches(base.focus, task)) w.skillPoints[base.focus] = withLearning(w.skillPoints, base.focus, 1);
      const set = TOOL_OF_TASK[task];
      if (set) w.tools[set] = wornBy(w.tools[set], set, 1);
    } else {
      // Step 22i (decision 235): a farmer whose field work came to nothing tells the reason true after it.
      const field = m.role === 'farmer' && (doing === 'sow' || doing === 'tend' || doing === 'reap');
      m.why = doing === 'store' && w.stock.stores >= STORES_TARGET - PRODUCED_MIN ? 'stores_full' : field ? farmerNothingWhy(w, m, here) : NOTHING[doing];
      m.doing = 'idle';
    }
  }
}
