import { describe, expect, it } from 'vitest';
import * as sim from '../../../src/sim/index.ts';
import { exploreAll, map, patch, plan } from './helpers.ts';

const ID = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;
const lists = {
  MEMBERS: sim.MEMBERS,
  HUSBANDS: sim.HUSBANDS,
  TERRAINS: sim.TERRAINS,
  REGIONS: sim.REGIONS,
  REGION_STATUSES: sim.REGION_STATUSES,
  SEASONS: sim.SEASONS,
  TASKS: sim.TASKS,
  TOOL_SETS: sim.TOOL_SETS,
  TOOL_CONDITIONS: sim.TOOL_CONDITIONS,
  PRACTICE_GROUPS: sim.PRACTICE_GROUPS,
  CARGOS: sim.CARGOS,
  RESOURCES: sim.RESOURCES,
  MATERIALS: sim.MATERIALS,
  SKILLS: sim.SKILLS,
  SKILL_BRANCHES: sim.SKILL_BRANCHES,
  STAGES: sim.STAGES,
  DESIGN_SECTIONS: sim.DESIGN_SECTIONS,
  DESIGN_PARAMETER_IDS: sim.DESIGN_PARAMETER_IDS,
  WORSHIP_FORMATS: sim.WORSHIP_FORMATS,
  WORSHIP_TOPICS: sim.WORSHIP_TOPICS,
  PREPARE_TOPICS: sim.PREPARE_TOPICS,
  UNITY_WORDS: sim.UNITY_WORDS,
  FAILURES: sim.FAILURES,
  REFUSAL_REASONS: sim.REFUSAL_REASONS,
  DESIGN_REFUSALS: sim.DESIGN_REFUSALS,
  WARN_RESPONSE_KINDS: sim.WARN_RESPONSE_KINDS,
  REPORT_IDS: sim.REPORT_IDS,
  EVENT_IDS: sim.EVENT_IDS,
  FIXTURES: sim.FIXTURES,
};

describe('section 20: what the simulation tells the interface', () => {
  it('exports every id list, with unique lowercase ids joined by underscores', () => {
    for (const [name, list] of Object.entries(lists)) {
      expect(list.length, name).toBeGreaterThan(0);
      expect(new Set(list).size, name).toBe(list.length);
      for (const id of list) expect(id, `${name}: ${id}`).toMatch(ID);
    }
    for (const p of sim.DESIGN_PARAMETERS) {
      for (const o of p.options) if (typeof o === 'string') expect(o).toMatch(ID);
    }
    expect(sim.EVENT_IDS).toEqual(
      expect.arrayContaining(['nephilim_event_1', 'nephilim_event_4', 'settlement_ridicule', 'disagreement', 'disagreement_resolved', 'lamech_death', 'warn_reminder', 'commission', 'complete']),
    );
    expect(sim.WORSHIP_TOPICS).toEqual(['creation', 'garden', 'promise', 'abel', 'enoch', 'ark_instructions']);
    expect(sim.WARN_RESPONSE_KINDS).toEqual(['ridicule', 'indifference']);
    expect(sim.VARIANT_COUNT).toBe(3);
  });

  it('emits only listed ids, with parameters that are ids, numbers or (ever_warned) yes/no, over a whole campaign', () => {
    let campaign = sim.newCampaign(4);
    const reports = new Set<string>();
    const events = new Set<string>();
    const idParams = new Set(['member', 'task', 'reason', 'cargo', 'stage', 'section', 'skill', 'region', 'word', 'format', 'topic', 'kind', 'couple_a', 'couple_b', 'set', 'condition']);
    const yesNoParams = new Set(['ever_warned']);
    while (!campaign.current.complete && campaign.current.turn < 300) {
      const result = sim.referenceSeason(campaign);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      campaign = result.campaign;
      for (const entry of [...result.report, ...result.events]) {
        for (const [key, value] of Object.entries(entry.params)) {
          expect(['string', 'number'].includes(typeof value) || (typeof value === 'boolean' && yesNoParams.has(key)), `${entry.id}.${key}`).toBe(true);
          if (typeof value === 'string') {
            expect(idParams.has(key), `${entry.id}.${key}`).toBe(true);
            expect(value).toMatch(ID);
          }
        }
      }
      result.report.forEach((r) => reports.add(r.id));
      result.events.forEach((e) => events.add(e.id));
    }
    for (const id of reports) expect(sim.REPORT_IDS).toContain(id);
    for (const id of events) expect(sim.EVENT_IDS).toContain(id);
    expect(events).toContain('complete');
    expect(events).toContain('lamech_death');
    expect(events).toContain('warn_response');
    expect(reports).toContain('tools_repaired');
    expect(reports).toContain('tools_worn');
  });

  it('answers the interface’s questions before the season ends', () => {
    const state = sim.fixtureState('midgame');
    const turn = sim.referenceTurn(state);
    const f = sim.forecast(state, turn.plan);
    expect(f.outputs).toHaveLength(8);
    expect(f.refused).toEqual([]);
    expect(f.foodSeasons).toBeGreaterThan(0);
    expect(f.stage?.stage).toMatch(/^deck_/);
    expect(f.yearsLeft).toBeGreaterThan(0);
    expect(sim.UNITY_WORDS).toContain(sim.unityWord(state));
    expect('workFactor' in sim).toBe(false);
    expect(sim.skillStatus(state)).toHaveLength(10);
    expect(sim.stageStatus(state).filter((s) => s.current)).toHaveLength(1);
    const threatened = state.regions.find((r) => r.status === 'threatened')!;
    const hex = map.hexes.find((h) => h.region === threatened.id)!.index;
    expect(sim.isThreatened(state, hex)).toBe(true);
    expect(sim.isThreatened(state, map.home)).toBe(false);
  });

  it('forecasts without resolving: the same work the season does, and no random draw', () => {
    const state = sim.fixtureState('early');
    const turn = sim.referenceTurn(state);
    const f = sim.forecast(state, turn.plan);
    const r = sim.resolveSeason(state, turn.plan);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    for (const out of f.outputs) {
      const order = turn.plan.orders[out.member];
      expect(out.task).toBe(order?.task ?? 'stay');
    }
    const felled = f.outputs.filter((o) => o.task === 'fell').reduce((s, o) => s + o.amount, 0);
    const reported = r.report.filter((e) => e.id === 'felled').reduce((s, e) => s + (e.params.logs as number), 0);
    expect(reported).toBeCloseTo(felled, 0);
  });

  it('shows the years left at the pace of the last four seasons', () => {
    const state = patch(exploreAll(sim.newGame(1)), { design: sim.fixtureState('midgame').design, recentBuilt: [10, 10, 10, 10] });
    const left = sim.forecast(state, plan()).yearsLeft!;
    // Decision 90: the frame 720, the entrance 60, three decks of 276, and the unset sections at their most: 432, 480, 36.
    expect(left).toBeCloseTo(2556 / 40, 1);
    expect(sim.forecast(patch(state, { recentBuilt: [10, 10] }), plan()).yearsLeft).toBeNull();
  });

  it('exposes the path and its cost from the site', () => {
    const state = exploreAll(sim.newGame(1));
    const target = map.settlements[0]!;
    const path = sim.pathTo(state, target)!;
    expect(path.path[0]).toBe(map.ark);
    expect(path.path.at(-1)).toBe(target);
    const check = sim.checkOrder(state, 'noah', { task: 'warn', hex: target });
    expect(check).toEqual({ ok: true, cost: path.cost });
  });

  it('holds no text: the core’s ids are never sentences', () => {
    for (const id of [...sim.REPORT_IDS, ...sim.EVENT_IDS, ...sim.FAILURES, ...sim.REFUSAL_REASONS]) {
      expect(id).not.toMatch(/\s/);
    }
  });

  it('runs a campaign of 250 seasons without a failure (the harness measures the time)', () => {
    // Ample stores: this measures speed, not balance.
    let state = patch(exploreAll(sim.newGame(9)), { stock: { ...sim.newGame(9).stock, stores: 1e9 } });
    const forest = map.forests.find((f) => map.hexes[f]!.region === 'home_valley')!;
    const field = map.fields.find((f) => map.hexes[f]!.region === 'home_valley')!;
    for (let i = 0; i < 250; i++) {
      const p = plan({
        shem: { task: 'fell', hex: forest },
        ham: { task: 'haul', hex: forest, cargo: 'logs' },
        japheth: { task: 'hew', hex: map.ark },
        noah_wife: { task: 'farm', hex: field },
        shem_wife: { task: 'farm', hex: field },
        ham_wife: { task: 'farm', hex: field },
      }, { worship: sim.WORSHIP_FORMATS[i % 4]!, prepareTopic: 'violence' });
      const r = sim.resolveSeason(state, p);
      if (!r.ok) throw new Error(JSON.stringify(r.failure));
      state = r.state;
    }
    expect(state.turn).toBe(250);
  });
});
