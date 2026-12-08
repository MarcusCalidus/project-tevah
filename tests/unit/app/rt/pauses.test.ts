import { describe, expect, it } from 'vitest';
import { EVENT_IDS, rt } from '../../../../src/sim/index.ts';
import type { RtEvent } from '../../../../src/sim/index.ts';
import { PAUSE_RULES, eventPauses } from '../../../../src/app/rt/index.ts';
import { readOptions, writeOptions } from '../../../../src/app/options.ts';
import type { OptionsStorage } from '../../../../src/app/options.ts';
import { pausesAtSeasonEnd, pausesOnAlert } from '../../../../src/app/options.ts';

/** Rules section 15, column by column: the event ids that stand for each line of the table. */
const ALWAYS = ['commission', 'design_needed', 'section_passed', 'nephilim_event_1', 'nephilim_event_2', 'nephilim_event_3', 'nephilim_event_4', 'lamech_death', 'disagreement', 'complete'];
const ALERT = ['region_threatened'];
const NEVER_NAMED = ['warn_response', 'settlement_ridicule', 'worship', 'smith_offer', 'skill_learned', 'tools_worn', 'warn_reminder', 'region_safe'];
/** Ids section 15 does not name: a notice, as the contract of step 28 says, listed in its report. */
const NOT_NAMED = ['stage_finished', 'disagreement_resolved', 'region_unsafe', 'tools_repaired', 'tools_unpaid', 'explored', 'unity_word'];

const event = (id: string, params: RtEvent['params'] = {}): RtEvent => ({ id, params }) as RtEvent;

describe('the pause table (rules section 15)', () => {
  it('has an entry for every event id of both engines, and none besides', () => {
    const ids = [...EVENT_IDS, ...rt.RT_EVENT_IDS];
    expect(Object.keys(PAUSE_RULES).sort()).toEqual([...ids].sort());
    expect([...ALWAYS, ...ALERT, ...NEVER_NAMED, ...NOT_NAMED].sort()).toEqual([...ids].sort());
  });

  it('pauses always on what section 15 names under "Always", whatever the alert switch says', () => {
    for (const id of ALWAYS) {
      expect(PAUSE_RULES[id as keyof typeof PAUSE_RULES], id).toBe('always');
      expect(eventPauses(event(id), false), id).toBe(true);
      expect(eventPauses(event(id), true), id).toBe(true);
    }
  });

  it('pauses on a region becoming threatened only with the switch on and only when its alert concerns a member', () => {
    expect(eventPauses(event('region_threatened', { region: 'eastern_plain', concerns: true }), true)).toBe(true);
    expect(eventPauses(event('region_threatened', { region: 'eastern_plain', concerns: true }), false)).toBe(false);
    expect(eventPauses(event('region_threatened', { region: 'eastern_plain', concerns: false }), true)).toBe(false);
    expect(eventPauses(event('region_threatened', { region: 'eastern_plain' }), true)).toBe(false);
  });

  it('never pauses on a notice, named or not, and not on an id it does not know', () => {
    for (const id of [...NEVER_NAMED, ...NOT_NAMED, 'an_id_of_a_later_engine']) {
      expect(eventPauses(event(id), true), id).toBe(false);
    }
  });
});

describe('the options of the game in real time (stored apart from saved games)', () => {
  const memory = (initial: string | null): OptionsStorage & { text: string | null } => {
    const s = {
      text: initial,
      getItem: () => s.text,
      setItem: (_key: string, value: string) => {
        s.text = value;
      },
    };
    return s;
  };

  it('pauses on an alert and not at a season’s end for a new player', () => {
    const options = readOptions(memory(null));
    expect(pausesOnAlert(options)).toBe(true);
    expect(pausesAtSeasonEnd(options)).toBe(false);
  });

  it('reads a value of the wrong kind as unset, and keeps the other options when one is written', () => {
    const wrong = readOptions(memory('{"lang":"de","sound":false,"pauseOnAlert":"no","pauseAtSeasonEnd":1}'));
    expect(wrong).toEqual({ lang: 'de', sound: false });
    expect(pausesOnAlert(wrong)).toBe(true);
    expect(pausesAtSeasonEnd(wrong)).toBe(false);
    const store = memory('{"lang":"de","sound":false}');
    writeOptions(store, { pauseOnAlert: false });
    writeOptions(store, { pauseAtSeasonEnd: true });
    const read = readOptions(store);
    expect(read).toEqual({ lang: 'de', sound: false, pauseOnAlert: false, pauseAtSeasonEnd: true });
    expect(pausesOnAlert(read)).toBe(false);
    expect(pausesAtSeasonEnd(read)).toBe(true);
  });

  it('reads nothing from a text that is not an object', () => {
    for (const text of ['[]', 'true', '{', 'null']) expect(readOptions(memory(text))).toEqual({});
  });
});
