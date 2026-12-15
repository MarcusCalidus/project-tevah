import { describe, expect, it } from 'vitest';
import { SKILL_DEFS } from '../../../src/sim/data/skills.ts';
import { SKILLS } from '../../../src/sim/ids.ts';
import { skillStatus } from '../../../src/sim/queries.ts';
import { canFocus } from '../../../src/sim/work.ts';
import { campaignFromState } from '../../../src/sim/campaign.ts';
import { newCampaign } from '../../../src/sim/season-campaign.ts';
import type { Campaign } from '../../../src/sim/campaign.ts';
import { currentStage } from '../../../src/sim/design.ts';
import { referenceSeason } from '../../../src/sim/strategy.ts';
import { exploreAll, learn, map, patch, plan, quietGame, resolveOk } from './helpers.ts';

const stocked = () => patch(exploreAll(quietGame()), { stock: { ...quietGame().stock, logs: 500 } });
const hew = { task: 'hew', hex: map.ark } as const;

describe('section 6: know-how', () => {
  it('has ten skills in four branches with the costs and earlier skills of the table', () => {
    expect(SKILLS).toHaveLength(10);
    expect(SKILL_DEFS.carpentry).toMatchObject({ requires: null, practiceTasks: ['hew'], cost: 6 });
    expect(SKILL_DEFS.joinery).toMatchObject({ requires: 'carpentry', practiceTasks: ['hew', 'join'], cost: 14 });
    expect(SKILL_DEFS.scaffolding).toMatchObject({ requires: 'joinery', practiceTasks: ['join', 'hew'], cost: 18 });
    expect(SKILL_DEFS.felling_craft).toMatchObject({ requires: null, practiceTasks: ['fell'], cost: 8 });
    expect(SKILL_DEFS.log_sledges).toMatchObject({ requires: 'felling_craft', practiceTasks: ['haul'], cost: 12 });
    expect(SKILL_DEFS.tar_boiling).toMatchObject({ requires: null, practiceTasks: ['gather_tar'], cost: 8 });
    expect(SKILL_DEFS.hull_coating).toMatchObject({ requires: 'tar_boiling', practiceTasks: ['boil_tar', 'coat'], cost: 12 });
    expect(SKILL_DEFS.field_care).toMatchObject({ requires: null, practiceTasks: ['farm'], cost: 8 });
    expect(SKILL_DEFS.food_drying).toMatchObject({ requires: 'field_care', practiceTasks: ['farm'], cost: 10 });
    expect(SKILL_DEFS.store_keeping).toMatchObject({ requires: 'food_drying', practiceTasks: ['store'], cost: 12 });
    expect(new Set(SKILLS.map((s) => SKILL_DEFS[s].branch))).toEqual(new Set(['building', 'timber', 'tar', 'food']));
  });

  it('gains one learning point per member whose task is a practice task of the focus skill', () => {
    const result = resolveOk(stocked(), plan({ shem: hew, ham: hew, japheth: { task: 'stay' } }, { focusSkill: 'carpentry' }));
    expect(result.state.skillPoints.carpentry).toBe(2);
    expect(result.report).toContainEqual({ id: 'skill_progress', params: { skill: 'carpentry', points: 2, cost: 6 } });
  });

  it('learns only the focus skill, one at a time', () => {
    const result = resolveOk(stocked(), plan({ shem: hew }, { focusSkill: null }));
    expect(Object.values(result.state.skillPoints).every((p) => p === 0)).toBe(true);
  });

  it('learns a skill when its points reach its cost', () => {
    const state = patch(stocked(), { skillPoints: { ...stocked().skillPoints, carpentry: 5 } });
    const result = resolveOk(state, plan({ shem: hew }, { focusSkill: 'carpentry' }));
    expect(result.state.learned).toContain('carpentry');
    expect(result.report).toContainEqual({ id: 'skill_learned', params: { skill: 'carpentry' } });
  });

  it('needs the earlier skill first: a focus that cannot be learned is ignored', () => {
    const state = stocked();
    expect(canFocus(state, 'joinery')).toBe(false);
    const result = resolveOk(state, plan({ shem: hew }, { focusSkill: 'joinery' }));
    expect(result.state.skillPoints.joinery).toBe(0);
    expect(canFocus(learn(state, 'carpentry'), 'joinery')).toBe(true);
    expect(canFocus(learn(state, 'carpentry'), 'carpentry')).toBe(false);
  });

  it('reports each skill with its progress and whether it can be the focus', () => {
    const info = skillStatus(learn(patch(stocked(), { skillPoints: { ...stocked().skillPoints, joinery: 3 } }), 'carpentry'));
    expect(info.find((s) => s.skill === 'carpentry')).toMatchObject({ learned: true, canFocus: false });
    expect(info.find((s) => s.skill === 'joinery')).toMatchObject({ learned: false, canFocus: true, points: 3, cost: 14 });
    expect(info.find((s) => s.skill === 'scaffolding')).toMatchObject({ canFocus: false });
  });

  it('field_care multiplies the crop by 1.25 (section 9)', () => {
    const field = map.fields.find((f) => map.hexes[f]!.region === 'home_valley')!;
    const state = patch(exploreAll(quietGame()), { turn: 2, fields: [{ hex: field, sown: 10, tended: 10 }] });
    const crop = 20 * map.hexes[field]!.fertility;
    const harvest = (s: typeof state) =>
      resolveOk(s, plan({ shem: { task: 'farm', hex: field }, ham: { task: 'farm', hex: field }, japheth: { task: 'farm', hex: field } }))
        .report.filter((r) => r.id === 'harvested')
        .reduce((sum, r) => sum + (r.params.food as number), 0);
    expect(harvest(state)).toBeCloseTo(crop, 0);
    expect(harvest(learn(state, 'field_care'))).toBeCloseTo(crop * 1.25, 0);
  });

  it('sections 3 and 6: hewing with no logs at the site gives neither practice nor learning points', () => {
    const empty = exploreAll(quietGame());
    const idle = resolveOk(empty, plan({ shem: hew }, { focusSkill: 'carpentry' }));
    expect(idle.state.members.find((m) => m.id === 'shem')!.practice.hew).toBe(0);
    expect(idle.state.skillPoints.carpentry).toBe(0);
    const busy = resolveOk(stocked(), plan({ shem: hew }, { focusSkill: 'carpentry' }));
    expect(busy.state.members.find((m) => m.id === 'shem')!.practice.hew).toBe(1);
    expect(busy.state.skillPoints.carpentry).toBe(1);
  });

  it('sections 3 and 6: other work that produces nothing teaches nothing either', () => {
    const field = map.fields.find((f) => map.hexes[f]!.region === 'home_valley')!;
    const full = patch(exploreAll(quietGame()), { fields: quietGame().fields.map((f) => (f.hex === field ? { ...f, sown: 20 } : f)) });
    const result = resolveOk(full, plan({ shem: { task: 'farm', hex: field } }, { focusSkill: 'field_care' }));
    expect(result.state.members.find((m) => m.id === 'shem')!.practice.farm).toBe(0);
    expect(result.state.skillPoints.field_care).toBe(0);
  });

  it('section 6: a campaign that reaches the third deck without scaffolding can still learn it (by hewing) and finish', () => {
    let campaign: Campaign = newCampaign(3);
    while (currentStage(campaign.current) !== 'deck_3') {
      const r = referenceSeason(campaign);
      if (!r.ok) throw new Error(JSON.stringify(r));
      campaign = r.campaign;
    }
    const s = campaign.current;
    campaign = campaignFromState({
      ...s,
      learned: s.learned.filter((k) => k !== 'scaffolding'),
      skillPoints: { ...s.skillPoints, scaffolding: 0 },
    });
    expect(canFocus(campaign.current, 'scaffolding')).toBe(true);
    while (!campaign.current.complete && campaign.current.turn < 400) {
      const r = referenceSeason(campaign);
      if (!r.ok) throw new Error(JSON.stringify(r));
      campaign = r.campaign;
    }
    expect(campaign.current.learned).toContain('scaffolding');
    expect(campaign.current.complete).toBe(true);
  });
});
