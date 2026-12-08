import { describe, expect, it } from 'vitest';
import { DEFAULT_JSON, DEFAULT_MARKDOWN, OptionsError, RT_JSON, RT_MARKDOWN, optionsFor, quickEngines, splitEngine } from '../../../tools/campaign/options.ts';
import { SEASON_DRIVER } from '../../../tools/campaign/season-driver.ts';
import { TICK_DRIVER } from '../../../tools/campaign/tick-driver.ts';

describe('the --engine option', () => {
  it('is the season engine by default, and leaves the rest of the command line to parseOptions', () => {
    expect(splitEngine(['--seeds', '3', '--quick'])).toEqual({ engine: 'season', rest: ['--seeds', '3', '--quick'] });
  });

  it('takes rt with a space or an equals sign', () => {
    expect(splitEngine(['--engine', 'rt', '--seeds', '2'])).toEqual({ engine: 'rt', rest: ['--seeds', '2'] });
    expect(splitEngine(['--seeds', '2', '--engine=rt'])).toEqual({ engine: 'rt', rest: ['--seeds', '2'] });
    expect(splitEngine(['--engine=season', '--quick'])).toEqual({ engine: 'season', rest: ['--quick'] });
  });

  it.each([[['--engine']], [['--engine', 'nonsense']], [['--engine', 'rt', '--engine', 'rt']]])('refuses %j', (args) => {
    expect(() => splitEngine(args)).toThrow(OptionsError);
    expect(() => quickEngines(args)).toThrow(OptionsError);
  });

  it("--quick runs both engines' checks when no engine is named (the gate's command), the named engine's alone otherwise", () => {
    expect(quickEngines(['--quick'])).toEqual(['season', 'rt']);
    expect(quickEngines(['--engine', 'rt', '--quick'])).toEqual(['rt']);
    expect(quickEngines(['--quick', '--engine=rt'])).toEqual(['rt']);
    expect(quickEngines(['--engine=season', '--quick'])).toEqual(['season']);
    expect(splitEngine(['--engine', 'rt', '--quick'])).toEqual({ engine: 'rt', rest: ['--quick'] });
  });

  it('the engine in ticks writes its own files unless others are named; the season engine keeps its own', () => {
    expect(optionsFor('season', [], SEASON_DRIVER)).toMatchObject({ json: DEFAULT_JSON, markdown: DEFAULT_MARKDOWN });
    expect(optionsFor('rt', [], TICK_DRIVER)).toMatchObject({ json: RT_JSON, markdown: RT_MARKDOWN });
    expect(optionsFor('rt', ['--json', 'a.json', '--markdown=b.md'], TICK_DRIVER)).toMatchObject({ json: 'a.json', markdown: 'b.md' });
  });

  it("knows the chosen engine's strategies only", () => {
    expect(optionsFor('rt', ['--strategy', 'reference'], TICK_DRIVER).strategies).toEqual(['reference']);
    expect(() => optionsFor('rt', ['--strategy', 'no_rest'], TICK_DRIVER)).toThrow(OptionsError);
  });
});
