import { describe, expect, it } from 'vitest';
import * as sim from '../../../src/sim/index.ts';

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

});
