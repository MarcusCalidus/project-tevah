import { getMap } from '../mapgen.ts';
import { newGame } from '../newgame.ts';
import { deepFreeze } from '../world.ts';
import type { RtState } from './types.ts';

/**
 * A new campaign in real time at tick 0, the first tick of the sowing season of year 1: the values
 * of `newGame` (they are read from it, so the two engines start alike), with everybody at home. The
 * commission is in `lastEvents`. The campaign starts paused; the controller asks for ticks.
 */
export function newRtGame(seed: number): RtState {
  const g = newGame(seed);
  const home = getMap().home;
  const state: RtState = {
    seed: g.seed,
    tick: 0,
    complete: g.complete,
    members: g.members.map((m) => ({ id: m.id, practice: m.practice, place: home })),
    stock: g.stock,
    tools: g.tools,
    piles: g.piles,
    timber: g.timber,
    fields: g.fields,
    explored: g.explored,
    regions: g.regions.map((r) => ({ id: r.id, status: r.status, changeAt: -1, named: r.named })),
    violence: g.violence,
    namedEvents: g.namedEvents,
    unity: g.unity,
    disagreement: g.disagreement,
    lamechDeathSeason: -1,
    smithOfferTold: g.smithOfferTold,
    lastWarnSeason: -1,
    skillPoints: g.skillPoints,
    learned: g.learned,
    design: g.design,
    passed: g.passed,
    built: g.built,
    recentBuilt: g.recentBuilt,
    lastEvents: g.lastEvents,
  };
  return deepFreeze(state);
}
