import { describe, expect, it } from 'vitest';
import { english } from '../../../src/i18n/catalog.ts';
import { describeEvent, describeFailure, describeReport, lineText, refusalKey } from '../../../src/i18n/keys.ts';
import type { Line } from '../../../src/i18n/keys.ts';
import * as sim from '../../../src/sim/index.ts';
import type { Campaign, Failure, GameEvent, ReportEntry } from '../../../src/sim/index.ts';
import { designOptionCases, inLanguage, keyCases, paramCases } from './cases.ts';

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

  it('gives every report entry, event, failure and forecast note a template whose placeholders match its parameters', () => {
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

/** Plays some seasons from each fixture, and collects what the simulation sends. */
function collect(): { reports: ReportEntry[]; events: GameEvent[]; failures: Failure[]; refusals: Set<string> } {
  const reports: ReportEntry[] = [];
  const events: GameEvent[] = [];
  const failures: Failure[] = [];
  const refusals = new Set<string>();
  const map = sim.getMap();
  const askAll = (campaign: Campaign, stride: number): void => {
    for (const member of ['noah', 'shem_wife'] as const) {
      for (let hex = 0; hex < map.hexes.length; hex += stride) {
        for (const { check } of sim.ordersAt(campaign, member, hex)) if (!check.ok) refusals.add(check.reason);
      }
    }
  };
  for (const name of sim.FIXTURES) {
    let campaign = sim.fixtureCampaign(name);
    events.push(...campaign.current.lastEvents);
    reports.push(...campaign.current.lastReport);
    askAll(campaign, 1);
    for (let season = 0; season < 10 && !campaign.current.complete; season++) {
      const result = sim.referenceSeason(campaign);
      if (!result.ok) break;
      campaign = result.campaign;
      reports.push(...result.report);
      events.push(...result.events);
      askAll(campaign, 5);
    }
  }
  // A household that does nothing runs out of food: that gives a failure.
  let idle = sim.newCampaign(1);
  for (let season = 0; season < 40; season++) {
    const result = sim.endSeason(idle, sim.emptyPlan());
    if (!result.ok) {
      if ('failure' in result) failures.push(result.failure);
      break;
    }
    idle = result.campaign;
    reports.push(...result.report);
    events.push(...result.events);
  }
  return { reports, events, failures, refusals };
}

describe('a played campaign', () => {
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

  it('shows every failure that occurs', () => {
    expect(seen.failures.length).toBeGreaterThan(0);
    inLanguage('en', () => {
      for (const failure of seen.failures) {
        for (const line of describeFailure(failure)) {
          expectLine(`failure ${failure.id}`, line);
          expect(lineText(line)).not.toMatch(/\{\w+\}/);
        }
      }
    });
  });

  it('refuses orders only for reasons that have a line', () => {
    expect(seen.refusals.size).toBeGreaterThan(2);
    for (const reason of seen.refusals) {
      expect((sim.REFUSAL_REASONS as readonly string[]).includes(reason)).toBe(true);
      expectLine(`refusal ${reason}`, { key: refusalKey(reason as sim.RefusalReason) });
    }
  });
});
