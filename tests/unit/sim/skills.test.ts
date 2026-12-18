import { describe, expect, it } from 'vitest';
import { SKILL_DEFS } from '../../../src/sim/data/skills.ts';
import { SKILLS } from '../../../src/sim/ids.ts';
import { skillStatus } from '../../../src/sim/queries.ts';
import { exploreAll, learn, patch, quietGame } from './helpers.ts';

const stocked = () => patch(exploreAll(quietGame()), { stock: { ...quietGame().stock, logs: 500 } });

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

  it('reports each skill with its progress and whether it can be the focus', () => {
    const info = skillStatus(learn(patch(stocked(), { skillPoints: { ...stocked().skillPoints, joinery: 3 } }), 'carpentry'));
    expect(info.find((s) => s.skill === 'carpentry')).toMatchObject({ learned: true, canFocus: false });
    expect(info.find((s) => s.skill === 'joinery')).toMatchObject({ learned: false, canFocus: true, points: 3, cost: 14 });
    expect(info.find((s) => s.skill === 'scaffolding')).toMatchObject({ canFocus: false });
  });

});
