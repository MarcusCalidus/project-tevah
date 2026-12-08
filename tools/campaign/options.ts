import type { CampaignDriver } from './driver.ts';
import { SEASON_DRIVER } from './season-driver.ts';
import { DEFAULT_TURN_LIMIT } from './run.ts';

export interface Options {
  readonly seeds: number;
  readonly firstSeed: number;
  /** Empty means all strategies. */
  readonly strategies: readonly string[];
  readonly turnLimit: number;
  readonly json: string;
  readonly markdown: string;
  readonly quick: boolean;
  readonly help: boolean;
}

export const DEFAULT_JSON = 'tools/out/campaign.json';
export const DEFAULT_MARKDOWN = 'tools/out/campaign.md';

/** The engines the harness can play: the season engine of tier 1, and the engine in ticks (docs/rtwp-rules.md). */
export type EngineId = 'season' | 'rt';
export const ENGINES: readonly EngineId[] = ['season', 'rt'];
/** The engine in ticks writes its own files, so that a run of it never overwrites the season engine's. */
export const RT_JSON = 'tools/out/campaign-rt.json';
export const RT_MARKDOWN = 'tools/out/campaign-rt.md';

export class OptionsError extends Error {}

export const usage = (driver: CampaignDriver): string => `Usage: npm run campaign -- [options]
  --seeds <n>          seeds per strategy (default 20)
  --first-seed <n>     first seed (default 1)
  --strategy <name>    strategy to play; repeatable (default: all)
  --turn-limit <n>     seasons after which a run stops (default ${DEFAULT_TURN_LIMIT})
  --json <file>        JSON file (default ${DEFAULT_JSON})
  --markdown <file>    Markdown file (default ${DEFAULT_MARKDOWN})
  --quick              the checks of the gate, of both engines; writes no file
  --engine <name>      season (default) or rt, the engine in ticks; rt writes
                       ${RT_JSON} and ${RT_MARKDOWN} by default; with --quick,
                       the checks of the named engine alone
Strategies: ${driver.strategies.map((s) => s.name).join(', ')}`;
export const USAGE = usage(SEASON_DRIVER);

function integer(name: string, value: string | undefined, min: number): number {
  if (value === undefined || !/^-?\d+$/.test(value)) throw new OptionsError(`${name} needs a whole number`);
  const n = Number(value);
  if (n < min) throw new OptionsError(`${name} must be at least ${min}`);
  return n;
}

function text(name: string, value: string | undefined): string {
  if (value === undefined || value === '' || value.startsWith('--')) throw new OptionsError(`${name} needs a value`);
  return value;
}

/** Reads the command line (without node and the script). Throws OptionsError on a mistake. */
export function parseOptions(args: readonly string[], driver: CampaignDriver = SEASON_DRIVER): Options {
  const names = driver.strategies.map((s) => s.name);
  let seeds = 20;
  let firstSeed = 1;
  const strategies: string[] = [];
  let turnLimit = DEFAULT_TURN_LIMIT;
  let json = DEFAULT_JSON;
  let markdown = DEFAULT_MARKDOWN;
  let quick = false;
  let help = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    const [flag, inline] = arg.startsWith('--') && arg.includes('=') ? [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)] : [arg, undefined];
    const value = (): string | undefined => inline ?? args[++i];
    switch (flag) {
      case '--seeds':
        seeds = integer('--seeds', value(), 1);
        break;
      case '--first-seed':
        firstSeed = integer('--first-seed', value(), 0);
        break;
      case '--strategy': {
        const name = text('--strategy', value());
        if (!names.includes(name)) throw new OptionsError(`unknown strategy ${name}; known: ${names.join(', ')}`);
        if (!strategies.includes(name)) strategies.push(name);
        break;
      }
      case '--turn-limit':
        turnLimit = integer('--turn-limit', value(), 1);
        break;
      case '--json':
        json = text('--json', value());
        break;
      case '--markdown':
        markdown = text('--markdown', value());
        break;
      case '--quick':
        quick = true;
        break;
      case '--help':
        help = true;
        break;
      default:
        throw new OptionsError(`unknown option ${arg}`);
    }
  }
  return { seeds, firstSeed, strategies, turnLimit, json, markdown, quick, help };
}

/**
 * Takes `--engine <name>` (or `--engine=<name>`) out of the command line, before `parseOptions` reads the rest with the
 * chosen engine's strategies. The season engine is the default. Throws OptionsError on an unknown engine or a repeated
 * one.
 */
export function splitEngine(args: readonly string[]): { readonly engine: EngineId; readonly rest: readonly string[] } {
  let engine: EngineId | null = null;
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (arg !== '--engine' && !arg.startsWith('--engine=')) {
      rest.push(arg);
      continue;
    }
    const value = arg === '--engine' ? args[++i] : arg.slice('--engine='.length);
    const name = text('--engine', value);
    if (!(ENGINES as readonly string[]).includes(name)) throw new OptionsError(`unknown engine ${name}; known: ${ENGINES.join(', ')}`);
    if (engine !== null) throw new OptionsError('--engine given twice');
    engine = name as EngineId;
  }
  return { engine: engine ?? 'season', rest };
}

/**
 * The engines whose quick checks `--quick` runs: both when no engine is named (the gate's command,
 * `npm run campaign -- --quick`), the named one alone otherwise. Throws OptionsError as `splitEngine` does.
 */
export function quickEngines(args: readonly string[]): readonly EngineId[] {
  const named = args.some((a) => a === '--engine' || a.startsWith('--engine='));
  const { engine } = splitEngine(args);
  return named ? [engine] : ENGINES;
}

/** The options for an engine: the engine in ticks writes its own files unless the command line names others. */
export function optionsFor(engine: EngineId, rest: readonly string[], driver: CampaignDriver): Options {
  const options = parseOptions(rest, driver);
  if (engine === 'season') return options;
  const named = (flag: string) => rest.some((a) => a === flag || a.startsWith(`${flag}=`));
  return { ...options, json: named('--json') ? options.json : RT_JSON, markdown: named('--markdown') ? options.markdown : RT_MARKDOWN };
}
