import { describe, expect, it } from 'vitest';
import { english } from '../../../src/i18n/catalog.ts';
import { describeEvent, describeReport, lineText } from '../../../src/i18n/keys.ts';
import type { Line } from '../../../src/i18n/keys.ts';
import * as sim from '../../../src/sim/index.ts';
import type { GameEvent, ReportEntry } from '../../../src/sim/index.ts';
import { designOptionCases, inLanguage, keyCases, paramCases } from './cases.ts';
import { fixtureCampaign } from '../../../src/sim/fixtures.ts';

const placeholders = (text: string): string[] => [...new Set([...text.matchAll(/\{([a-z0-9_]+)\}/g)].map((m) => m[1] as string))].sort();

/** The English line exists, and its placeholders are exactly the parameters that the helper fills in. */
function expectLine(name: string, line: Line): void {
  const text = english[line.key];
  expect(text, `${name}: no English line for "${line.key}"`).toBeTypeOf('string');
  expect(placeholders(text), `${name}: placeholders of "${line.key}"`).toEqual(Object.keys(line.params ?? {}).sort());
}

describe('keys for the simulation ids (English)', () => {
  it('gives every id of every family a key with an English line and no placeholder', () => {
    const cases = keyCases();
    expect(cases.length).toBeGreaterThan(150);
    for (const { name, line } of cases) {
      // A response takes the member who warned; every other plain key has no placeholder.
      expectLine(name, line);
    }
  });

  it('gives every option of every design parameter its line', () => {
    const cases = designOptionCases();
    expect(cases.length).toBeGreaterThan(15);
    for (const { name, line } of cases) expectLine(name, line);
  });

  it('gives every report entry, event and failure a template whose placeholders match its parameters', () => {
    const cases = inLanguage('en', paramCases);
    expect(cases.length).toBeGreaterThan(300);
    for (const { name, line } of cases) expectLine(name, line);
  });

  it('gives each of the six unity words and its hint a line of its own, with no digit in it', () => {
    const lines = sim.UNITY_WORDS.flatMap((word) => [english[`ui.unity.${word}`], english[`ui.unity_hint.${word}`]]);
    expect(new Set(lines).size).toBe(12);
    for (const line of lines) expect(line).not.toMatch(/\d|\{/);
  });

  it('says nothing that counts warnings, worship evenings or prayers', () => {
    for (const [key, text] of Object.entries(english)) {
      if (!key.startsWith('ui.')) continue;
      expect(text.toLowerCase(), key).not.toMatch(/(\d|\{\w+\})\s+(warning|worship|prayer)/);
    }
  });
});

/**
 * What the simulation sent in the campaigns that were played to make the fixtures (step 32d: the season engine that played them
 * on is gone, so the recorded reports and events of every state of the fixtures are read instead).
 */
function collect(): { reports: ReportEntry[]; events: GameEvent[] } {
  const reports: ReportEntry[] = [];
  const events: GameEvent[] = [];
  for (const name of sim.FIXTURES) {
    const campaign = fixtureCampaign(name);
    for (const state of [campaign.current, campaign.seasonStart, ...campaign.restorePoints]) {
      events.push(...state.lastEvents);
      reports.push(...state.lastReport);
    }
  }
  return { reports, events };
}

describe('the played campaigns of the fixtures', () => {
  const seen = collect();

  it('shows every report entry that occurs through a key with its text', () => {
    expect(new Set(seen.reports.map((r) => r.id)).size).toBeGreaterThan(12);
    inLanguage('en', () => {
      for (const entry of seen.reports) {
        const line = describeReport(entry);
        expectLine(`report ${entry.id}`, line);
        expect(lineText(line)).not.toMatch(/\{\w+\}/);
      }
    });
  });

  it('shows every event that occurs, with a title and a text', () => {
    expect(new Set(seen.events.map((e) => e.id)).size).toBeGreaterThan(2);
    inLanguage('en', () => {
      for (const event of seen.events) {
        const { title, body } = describeEvent(event);
        expectLine(`event ${event.id} title`, title);
        expectLine(`event ${event.id} body`, body);
        expect(lineText(body)).not.toMatch(/\{\w+\}/);
      }
    });
  });
});
