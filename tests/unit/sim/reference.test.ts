import { describe, expect, it } from 'vitest';
import { STAGE_DEFS } from '../../../src/sim/data/stages.ts';
import { currentStage, sectionIsSet } from '../../../src/sim/design.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';
import { yearOf } from '../../../src/sim/world.ts';




describe('fixtures', () => {
  it('start: turn 0', () => {
    expect(fixtureState('start').turn).toBe(0);
  });

  it('early: about year 3', () => {
    expect(yearOf(fixtureState('early').turn)).toBe(3);
  });

  it('midgame: decks under way, at least one region unsafe and one threatened', () => {
    const s = fixtureState('midgame');
    const stage = currentStage(s)!;
    expect(stage).toMatch(/^deck_/);
    expect(s.built[stage]).toBeGreaterThan(0);
    expect(s.regions.some((r) => r.status === 'unsafe')).toBe(true);
    expect(s.regions.some((r) => r.status === 'threatened')).toBe(true);
  });

  it('design: a stage waiting for its design', () => {
    const s = fixtureState('design');
    const stage = currentStage(s)!;
    expect(s.turn).toBeGreaterThan(0);
    expect(sectionIsSet(s.design, STAGE_DEFS[stage].section)).toBe(false);
  });

  it('late: coating under way', () => {
    const s = fixtureState('late');
    expect(currentStage(s)).toBe('coating');
    expect(s.built.coating).toBeGreaterThan(0);
  });

  it('complete: the end of tier 1', () => {
    expect(fixtureState('complete').complete).toBe(true);
  });
});

