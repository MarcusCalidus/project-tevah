import { describe, expect, it } from 'vitest';
import { continueAction, keepThisAction, newGameStep, takeStoredAction, titleModel } from '../../../src/ui/title/flow.ts';
import type { Spot, TitleInputs } from '../../../src/ui/title/flow.ts';
import type { Stored } from '../../../src/app/controller-interface.ts';

/** A stand-in of what the controller's `stored()`, `notice()` and `saving()` report, for every row of the table in docs/development.md. */
const playing: Spot = { year: 3, season: 'harvest' };
const stored = {
  unknown: { state: 'unknown' } as Stored,
  empty: { state: 'empty' } as Stored,
  ours: { state: 'present', token: 'T-ours', kind: 'ours', turn: 10, year: 3 } as Stored,
  readable: { state: 'present', token: 'T-other', kind: 'readable', turn: 6, year: 2 } as Stored,
  unreadable: { state: 'present', token: 'T-bad', kind: 'unreadable' } as Stored,
  newer: { state: 'present', token: 'T-new', kind: 'newer' } as Stored,
};
const inputs = (current: Spot | null, s: Stored, over: Partial<TitleInputs> = {}): TitleInputs => ({ current, stored: s, notice: null, saving: 'ok', ...over });

describe('the title screen with no game being played', () => {
  it('nothing stored: no Continue, and a new game starts without a question', () => {
    const i = inputs(null, stored.empty);
    expect(titleModel(i).canContinue).toBe(false);
    expect(continueAction(i)).toBeNull();
    expect(newGameStep(i)).toEqual({ step: 'go', action: { type: 'new_campaign' } });
  });

  it('storage not reachable: the controller may try to read, a new game starts in memory without a question', () => {
    const i = inputs(null, stored.unknown, { saving: 'unavailable' });
    expect(titleModel(i).stored).toEqual({ kind: 'unreachable' });
    expect(continueAction(i)).toEqual({ type: 'load_save' });
    expect(newGameStep(i)).toEqual({ step: 'go', action: { type: 'new_campaign' } });
  });

  it('a readable stored game: Continue plays it, a new game asks first and carries its token', () => {
    const i = inputs(null, stored.readable);
    expect(titleModel(i).stored).toEqual({ kind: 'game', spot: { year: 2, season: 'harvest' }, ours: false });
    expect(continueAction(i)).toEqual({ type: 'load_save' });
    const step = newGameStep(i);
    expect(step.step).toBe('ask');
    expect(step.action).toEqual({ type: 'new_campaign', token: 'T-other' });
    if (step.step === 'ask') expect(step.question).toEqual({ dropsCurrent: null, replacesStored: { kind: 'game', spot: { year: 2, season: 'harvest' }, ours: false } });
  });

  for (const kind of ['unreadable', 'newer'] as const) {
    it(`a stored game that is ${kind}: never offered for Continue, replaced only after the question, with its token`, () => {
      const i = inputs(null, stored[kind], { notice: { id: kind === 'unreadable' ? 'save_unreadable' : 'save_newer', token: stored[kind].state === 'present' ? stored[kind].token : '' } });
      expect(titleModel(i).canContinue).toBe(false);
      expect(continueAction(i)).toBeNull();
      const step = newGameStep(i);
      expect(step.step).toBe('ask');
      expect(step.action).toEqual({ type: 'new_campaign', token: kind === 'unreadable' ? 'T-bad' : 'T-new' });
      if (step.step === 'ask') expect(step.question.replacesStored?.kind).toBe(kind);
    });
  }
});

describe('the menu over a game being played', () => {
  it('the stored text is this game: no conflict, no Continue, a new game asks and replaces with the token', () => {
    const i = inputs(playing, stored.ours);
    const model = titleModel(i);
    expect(model.conflict).toBeNull();
    expect(model.canContinue).toBe(false);
    const step = newGameStep(i);
    expect(step).toEqual({ step: 'ask', question: { dropsCurrent: playing, replacesStored: null }, action: { type: 'new_campaign', replace: true, token: 'T-ours' } });
  });

  it('nothing stored or unreachable: a new game still asks, because the game being played is dropped', () => {
    for (const s of [stored.empty, stored.unknown]) {
      const step = newGameStep(inputs(playing, s));
      expect(step.step).toBe('ask');
      expect(step.action).toEqual({ type: 'new_campaign', replace: true });
    }
  });

  it('another readable game is stored: both are named, and the two ways out carry the right action and token', () => {
    const i = inputs(playing, stored.readable, { saving: 'conflict', notice: { id: 'save_conflict', token: 'T-other' } });
    const { conflict } = titleModel(i);
    expect(conflict).not.toBeNull();
    if (!conflict) return;
    expect(conflict.stored).toMatchObject({ kind: 'game', ours: false });
    expect(keepThisAction(conflict)).toEqual({ type: 'keep_this_game', token: 'T-other' });
    expect(takeStoredAction(conflict)).toEqual({ type: 'load_save', replace: true });
    // A new game in a conflict asks, and replaces over the stored text it names.
    const step = newGameStep(i);
    expect(step.step).toBe('ask');
    expect(step.action).toEqual({ type: 'new_campaign', replace: true, token: 'T-other' });
  });

  for (const kind of ['unreadable', 'newer'] as const) {
    it(`a ${kind} text is stored beside the game: keeping this game is offered, taking the stored one never`, () => {
      const i = inputs(playing, stored[kind], { saving: 'conflict' });
      const { conflict } = titleModel(i);
      expect(conflict?.canTakeStored).toBe(false);
      if (!conflict) return;
      expect(takeStoredAction(conflict)).toBeNull();
      expect(keepThisAction(conflict)).toEqual({ type: 'keep_this_game', token: kind === 'unreadable' ? 'T-bad' : 'T-new' });
    });
  }

  it('no action that replaces or deletes goes out without its question: every new-game step with stored text is an ask', () => {
    for (const current of [null, playing]) {
      for (const s of Object.values(stored)) {
        const step = newGameStep(inputs(current, s));
        const destructive = current !== null || s.state === 'present';
        expect(step.step === 'ask').toBe(destructive);
      }
    }
  });

  it('a stored game without a turn or year is named without a place', () => {
    const i = inputs(null, { state: 'present', token: 'T', kind: 'readable' });
    expect(titleModel(i).stored).toEqual({ kind: 'game', spot: null, ours: false });
  });
});
