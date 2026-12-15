import { describe, expect, it } from 'vitest';
import { Box3 } from 'three';
import { fetchesLogs, loadMove, LOAD_MOVES, sledgesLearned, timberShown, walkMoveOf } from '../../../src/art/rt-family.ts';
import { LOG_LENGTH, LOG_RADIUS, SLEDGE, sledgeGeometry, sledgeLogHeight } from '../../../src/art/rt-timber.ts';
import type { RtView, RtViewMember } from '../../../src/sim/index.ts';

/**
 * Step 25c (decision 130): what of timber moved by hand a member shows, read from the view alone, and
 * the shape of the sledge.
 */

type Who = Pick<RtViewMember, 'doing' | 'load' | 'role'>;
const skills = (...learned: string[]): Pick<RtView, 'skills'> => ({ skills: ['log_sledges', 'tar_boiling', 'carpentry'].map((skill) => ({ skill, learned: learned.includes(skill) })) as unknown as RtView['skills'] });
const none = skills();
const sledges = skills('log_sledges');
const both = skills('log_sledges', 'tar_boiling');
const logs = { cargo: 'logs', amount: 45 } as const;

describe('timber moved by hand, from the view (art/rt-family.ts)', () => {
  it('pulls a load of logs (drag) and carries the crop and raw tar as before (carry)', () => {
    expect(LOAD_MOVES).toEqual({ food: 'carry', raw_tar: 'carry', logs: 'drag' });
    expect(loadMove(null)).toBe('walk');
    expect(loadMove({ cargo: 'logs', amount: 30 })).toBe('drag');
    expect(loadMove({ cargo: 'food', amount: 30 })).toBe('carry');
    expect(loadMove({ cargo: 'raw_tar', amount: 30 })).toBe('carry');
  });

  it('shows no prop for a member without a load, with the crop or with raw tar', () => {
    for (const view of [none, sledges, both]) {
      for (const load of [null, { cargo: 'food', amount: 30 }, { cargo: 'raw_tar', amount: 45 }] as const) {
        for (const doing of ['carry', 'walk_home', 'idle', 'walk_to_work'] as const) {
          for (const role of [null, 'hauler', 'farmer', 'feller'] as const) expect(timberShown({ doing, load, role }, view), `${doing} ${role} ${load?.cargo}`).toEqual({ prop: null, laden: false });
        }
      }
    }
  });

  it('shows a load of logs as one log, or with log sledges learned as the laden sledge', () => {
    for (const role of ['hauler', 'feller', null] as const) {
      expect(timberShown({ doing: 'carry', load: logs, role }, none)).toEqual({ prop: 'log', laden: true });
      expect(timberShown({ doing: 'carry', load: logs, role }, sledges)).toEqual({ prop: 'sledge', laden: true });
      expect(walkMoveOf({ doing: 'carry', load: logs, role }, none)).toBe('drag');
    }
    expect(sledgesLearned(none)).toBe(false);
    expect(sledgesLearned(sledges)).toBe(true);
  });

  it('pulls the empty sledge out where the view tells that logs are fetched, and walks plainly without sledges', () => {
    const out = (role: Who['role']): Who => ({ doing: 'walk_to_pile', load: null, role });
    expect(fetchesLogs(out('feller'), none)).toBe(true);
    expect(fetchesLogs(out('hauler'), none)).toBe(true);
    // Once tar boiling is learned raw tar can lie where either goes (a feller can be sent for a load laid
    // down on a forest hex): the view does not tell which is fetched, and both walk out plainly.
    expect(fetchesLogs(out('hauler'), both)).toBe(false);
    expect(fetchesLogs(out('feller'), both)).toBe(false);
    expect(timberShown(out('feller'), both)).toEqual({ prop: null, laden: false });
    expect(walkMoveOf(out('feller'), both)).toBe('walk');
    expect(timberShown(out('feller'), sledges)).toEqual({ prop: 'sledge', laden: false });
    for (const role of ['farmer', 'storekeeper', 'tar_gatherer', null] as const) expect(fetchesLogs(out(role), none), String(role)).toBe(false);
    expect(timberShown(out('hauler'), sledges)).toEqual({ prop: 'sledge', laden: false });
    expect(walkMoveOf(out('hauler'), sledges)).toBe('drag');
    expect(timberShown(out('hauler'), none)).toEqual({ prop: null, laden: false });
    expect(walkMoveOf(out('hauler'), none)).toBe('walk');
    expect(timberShown(out('hauler'), both)).toEqual({ prop: null, laden: false });
    expect(timberShown({ doing: 'walk_to_work', load: null, role: 'feller' }, sledges)).toEqual({ prop: null, laden: false });
  });
});

describe('the sledge (art/rt-timber.ts)', () => {
  const g = sledgeGeometry();
  const pos = g.getAttribute('position');
  const box = new Box3().setFromBufferAttribute(pos as never);

  it('is a long sledge on two runners, the bridle\'s point at its front', () => {
    expect(box.min.z).toBeGreaterThan(-0.05);
    expect(box.max.z).toBeCloseTo(SLEDGE.end, 1);
    expect(box.max.x - box.min.x).toBeLessThan(2 * (SLEDGE.half + SLEDGE.runnerWidth));
    expect(box.min.y).toBeGreaterThan(-0.01);
  });

  it('lays its deck\'s poles side by side with no gap, from the outer face of one runner to that of the other', () => {
    // sledgeGeometry's spacing.
    const span = SLEDGE.half + SLEDGE.runnerWidth / 2 - SLEDGE.poleRadius;
    expect((2 * span) / (SLEDGE.poles - 1)).toBeLessThanOrEqual(2 * SLEDGE.poleRadius);
  });

  it('carries its logs lengthwise, their length the piles\' log', () => {
    expect(SLEDGE.logs.length).toBeGreaterThanOrEqual(2);
    expect(SLEDGE.logs.length).toBeLessThanOrEqual(3);
    expect(LOG_LENGTH).toBe(4);
    // Every log rests on the deck or in the groove of two, never higher than a log above them.
    for (let i = 0; i < SLEDGE.logs.length; i++) expect(sledgeLogHeight(i)).toBeLessThan(SLEDGE.runnerDepth + 2 * SLEDGE.poleRadius + 4 * LOG_RADIUS);
  });
});

