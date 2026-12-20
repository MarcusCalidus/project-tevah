import { describe, expect, it } from 'vitest';
import * as sim from '../../../src/sim/index.ts';
import { CAREFUL } from '../../../tools/campaign/rt-policy.ts';
import { playRun } from '../../../tools/campaign/run.ts';
import { tickRunDriver } from '../../../tools/campaign/tick-driver.ts';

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

  it('holds no text: the core’s ids are never sentences', () => {
    for (const id of [...sim.REPORT_IDS, ...sim.EVENT_IDS, ...sim.FAILURES, ...sim.REFUSAL_REASONS]) {
      expect(id).not.toMatch(/\s/);
    }
  });

  /*
   * Step 32d's review (item 4.7): the season engine's test played a whole campaign of seed 4 with its reference
   * strategy and read every report line and event. In real time there is no report; what the interface is told is the
   * events of each tick (`RtEvent`). One whole campaign of seed 4 played by the harness's careful player, every tick
   * seen. Parameters: ids, numbers, and two yes/no values: `ever_warned` (warn_reminder) as before, and `concerns`
   * (region_threatened: whether the alert concerns anybody, src/sim/rt/season.ts about line 246), which real time adds.
   */
  it('emits only listed ids, with parameters that are ids, numbers or yes/no (ever_warned, concerns), over a whole campaign in real time', { timeout: 180_000 }, () => {
    const events = new Set<string>();
    const idParams = new Set(['member', 'task', 'reason', 'cargo', 'stage', 'section', 'skill', 'region', 'word', 'format', 'topic', 'kind', 'couple_a', 'couple_b', 'set', 'condition']);
    const yesNoParams = new Set(['ever_warned', 'concerns']);
    const yesNoSeen = new Set<string>();
    const run = playRun(
      tickRunDriver(CAREFUL, () => ({
        tick(_before, _after, told) {
          for (const entry of told) {
            events.add(entry.id);
            for (const [key, value] of Object.entries(entry.params)) {
              expect(['string', 'number'].includes(typeof value) || (typeof value === 'boolean' && yesNoParams.has(key)), `${entry.id}.${key}`).toBe(true);
              if (typeof value === 'boolean') yesNoSeen.add(key);
              if (typeof value === 'string') {
                expect(idParams.has(key), `${entry.id}.${key}`).toBe(true);
                expect(value).toMatch(ID);
              }
              if (typeof value === 'number') expect(Number.isFinite(value), `${entry.id}.${key}`).toBe(true);
            }
          }
        },
      })),
      4,
      280,
    ).record;
    expect(run.completed).toBe(true);
    expect(run.failures).toEqual([]);
    const listed: readonly string[] = [...sim.EVENT_IDS, ...sim.rt.RT_EVENT_IDS];
    for (const id of events) expect(listed, id).toContain(id);
    for (const id of ['complete', 'lamech_death', 'warn_response', 'tools_repaired', 'tools_worn']) expect(events, id).toContain(id);
    expect([...yesNoSeen].sort()).toEqual(['concerns', 'ever_warned']);
  });

});
