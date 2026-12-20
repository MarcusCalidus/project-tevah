import { describe, expect, it } from 'vitest';
import { DEFAULT_JSON, DEFAULT_MARKDOWN, OptionsError, parseOptions } from '../../../tools/campaign/options.ts';

describe('campaign options', () => {
  it('has defaults', () => {
    expect(parseOptions([])).toEqual({
      seeds: 20,
      firstSeed: 1,
      strategies: [],
      turnLimit: 400,
      json: DEFAULT_JSON,
      markdown: DEFAULT_MARKDOWN,
      quick: false,
      help: false,
    });
  });

  it('reads every option, with a space or an equals sign', () => {
    const o = parseOptions(['--seeds', '5', '--first-seed=7', '--turn-limit', '50', '--json', 'a.json', '--markdown=b.md', '--quick']);
    expect(o).toMatchObject({ seeds: 5, firstSeed: 7, turnLimit: 50, json: 'a.json', markdown: 'b.md', quick: true });
  });

  it('collects repeated strategies once each, in the order given', () => {
    expect(parseOptions(['--strategy', 'few_farmers', '--strategy', 'reference', '--strategy', 'few_farmers']).strategies).toEqual(['few_farmers', 'reference']);
  });

  it.each([
    [['--seeds']],
    [['--seeds', 'x']],
    [['--seeds', '0']],
    [['--seeds', '1.5']],
    [['--turn-limit', '0']],
    [['--first-seed', '-1']],
    [['--strategy', 'nonsense']],
    [['--json']],
    [['--json', '--quick']],
    [['--nonsense']],
  ])('refuses %j', (args) => {
    expect(() => parseOptions(args)).toThrow(OptionsError);
  });
});
