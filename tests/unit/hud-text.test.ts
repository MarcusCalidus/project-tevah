import { describe, expect, it } from 'vitest';
import { english, german } from '../../src/i18n/catalog.ts';
import { unityHintKey, unityKey } from '../../src/i18n/keys.ts';
import { UNITY_WORDS } from '../../src/sim/index.ts';

describe('the words of the play screen that a first-time player reads', () => {
  it('has, for every state of family unity, a word and a hint with it, and neither carries a digit', () => {
    for (const word of UNITY_WORDS) {
      for (const key of [unityKey(word), unityHintKey(word)]) {
        expect(english[key].length, key).toBeGreaterThan(3);
        expect(english[key], key).not.toMatch(/\d/);
      }
    }
  });

  it('calls the skill view by one name in the button, the heading and the refusal that points to it', () => {
    expect(english['ui.skills.heading']).toBe(english['ui.bar.skills']);
    expect(english['ui.refusal.skill_missing']).toContain(english['ui.bar.skills']);
    expect(english['ui.refusal.skill_missing']).not.toMatch(/skill tree|know-how/i);
    // German: the button and the heading are one word, as they were.
    expect(german['ui.skills.heading']).toBe(german['ui.bar.skills']);
  });

  it('says, in a line of its own, that no skill is in focus, without a number', () => {
    expect(english['ui.forecast.no_focus']).toMatch(/no skill/i);
    expect(english['ui.forecast.no_focus']).not.toMatch(/\d/);
  });
});
