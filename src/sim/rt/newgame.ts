import { COMING_HOME_FIRST_SEASON, THREAT_WINDOW_SEASONS } from '../data/rt.ts';
import { getMap } from '../mapgen.ts';
import { newGame } from '../newgame.ts';
import type { RegionState } from '../types.ts';
import { deepFreeze } from '../world.ts';
import type { RtRegion, RtRoutine, RtState } from './types.ts';

/**
 * A region of the season engine at the start of season `season`, as the engine in real time keeps
 * it: an `unsafe` region turns safe at the end of the same season; a `threatened` one gets its whole
 * window, as if its alert had come at the end of the season before (rules sections 11 and 18).
 */
export function regionOf(r: RegionState, season: number): RtRegion {
  const changeAt = r.status === 'unsafe' ? r.safeAfter : r.status === 'threatened' ? season - 1 + THREAT_WINDOW_SEASONS : -1;
  return { id: r.id, status: r.status, changeAt, named: r.named };
}

/**
 * The routine of a new campaign (rules section 7, decision 172, and the lead's reading of 2026-12-08):
 * rest days on, no worship evening arranged, all eight at home and nobody held there: work begins at
 * the first tick. An evening arranged at tick 0 is held at once, for its 12 seconds, with no rest stay
 * after it (the family has not worked yet); one arranged later calls the family at once. Until an
 * evening is arranged the seasons count as worship neglected, from the first; rest counts by its
 * switch (kept in a season at whose end rest days are on) until the first coming home, and from then
 * by the rest taken. The next coming home on the calendar is due at the start of the `fallow` season
 * of year 3.
 */
export function firstRoutine(nextTopic: number): RtRoutine {
  return {
    rotation: [],
    next: 0,
    topic: nextTopic,
    rest: true,
    dueSeason: COMING_HOME_FIRST_SEASON,
    stay: 'none',
    callDue: -1,
    offCalendar: false,
    ends: -1,
    evening: null,
    withRest: false,
    last: null,
    lastSeason: -1,
    different: false,
    worshipKept: false,
    restKept: null,
    restAlone: false,
    atOnce: false,
  };
}

/**
 * A new campaign in real time at tick 0, the first tick of the sowing season of year 1: every value
 * is read from `newGame`, so the two engines start alike (the turn 0 is season 0, a turn is a season's
 * index), with everybody at home, in no role and with no zone, carrying nothing (rules section 4),
 * and the fields with nothing reaped or bundled; the routine as `firstRoutine` has it. The commission
 * is in `lastEvents`. The campaign starts paused; the controller asks for ticks.
 */
export function newRtGame(seed: number): RtState {
  const g = newGame(seed);
  const home = getMap().home;
  const season = g.turn;
  const state: RtState = {
    seed: g.seed,
    tick: 0,
    complete: g.complete,
    members: g.members.map((m) => ({
      id: m.id,
      practice: m.practice,
      where: { kind: 'place', hex: home },
      route: [],
      role: null,
      zone: null,
      doing: 'idle',
      why: 'no_role',
      load: null,
      job: { claim: null, walkTicks: 0, field: -1 },
      order: null,
      repairs: [],
      lastWarnSeason: g.lastWarnTurn,
      consent: [],
      recall: null,
    })),
    stock: g.stock,
    tools: g.tools,
    piles: g.piles,
    timber: g.timber,
    fields: g.fields.map((f) => ({ hex: f.hex, sown: f.sown, tended: f.tended, reaped: 0, bundled: 0 })),
    explored: g.explored,
    regions: g.regions.map((r) => regionOf(r, season)),
    // Tier 1's new game has no region threatened, so no alert is open.
    alerts: [],
    violence: g.violence,
    namedEvents: g.namedEvents,
    unity: g.unity,
    routine: firstRoutine(g.nextTopic),
    worshipNeglect: g.worshipNeglect,
    restNeglect: g.restNeglect,
    preparedUntil: g.preparedUntil,
    ridiculed: false,
    nearSettlement: false,
    disagreement: g.disagreement,
    talk: null,
    talked: false,
    comfort: null,
    lamechDeathSeason: g.lamechDeathTurn,
    smithOfferTold: g.smithOfferTold,
    lastWarnSeason: g.lastWarnTurn,
    skillPoints: g.skillPoints,
    learned: g.learned,
    focus: null,
    design: g.design,
    passed: g.passed,
    built: g.built,
    recentBuilt: g.recentBuilt,
    seasonBuilt: 0,
    finishedUntold: [],
    lastEvents: g.lastEvents,
  };
  return deepFreeze(state);
}
