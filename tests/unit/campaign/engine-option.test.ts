import { describe, expect, it } from 'vitest';
import { OptionsError, RT_JSON, RT_MARKDOWN, optionsFor, quickEngines, splitEngine } from '../../../tools/campaign/options.ts';
import { TICK_DRIVER } from '../../../tools/campaign/tick-driver.ts';

describe('the --engine option', () => {
  it('is the engine in ticks by default (the only one since step 32d), and leaves the rest of the command line to parseOptions', () => {
    expect(splitEngine(['--seeds', '3', '--quick'])).toEqual({ engine: 'rt', rest: ['--seeds', '3', '--quick'] });
  });

  it('takes rt with a space or an equals sign', () => {
    expect(splitEngine(['--engine', 'rt', '--seeds', '2'])).toEqual({ engine: 'rt', rest: ['--seeds', '2'] });
    expect(splitEngine(['--seeds', '2', '--engine=rt'])).toEqual({ engine: 'rt', rest: ['--seeds', '2'] });
  });

  it.each([[['--engine']], [['--engine', 'nonsense']], [['--engine', 'rt', '--engine', 'rt']]])('refuses %j', (args) => {
    expect(() => splitEngine(args)).toThrow(OptionsError);
    expect(() => quickEngines(args)).toThrow(OptionsError);
  });

  it("--quick runs the checks of the engine in ticks, named or not (the gate's command names none)", () => {
    expect(quickEngines(['--quick'])).toEqual(['rt']);
    expect(quickEngines(['--engine', 'rt', '--quick'])).toEqual(['rt']);
    expect(quickEngines(['--quick', '--engine=rt'])).toEqual(['rt']);
    expect(splitEngine(['--engine', 'rt', '--quick'])).toEqual({ engine: 'rt', rest: ['--quick'] });
  });

  it('the engine in ticks writes its own files unless others are named', () => {
    expect(optionsFor('rt', [], TICK_DRIVER)).toMatchObject({ json: RT_JSON, markdown: RT_MARKDOWN });
    expect(optionsFor('rt', ['--json', 'a.json', '--markdown=b.md'], TICK_DRIVER)).toMatchObject({ json: 'a.json', markdown: 'b.md' });
  });

  it("knows the chosen engine's strategies only", () => {
    expect(optionsFor('rt', ['--strategy', 'reference'], TICK_DRIVER).strategies).toEqual(['reference']);
    expect(() => optionsFor('rt', ['--strategy', 'no_rest'], TICK_DRIVER)).toThrow(OptionsError);
  });
});
