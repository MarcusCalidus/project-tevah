import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { consoleText, jsonText, markdownText, playBatch } from './batch.ts';
import type { CampaignDriver } from './driver.ts';
import { OptionsError, optionsFor, quickEngines, splitEngine, usage } from './options.ts';
import type { EngineId } from './options.ts';
import { formatChecks, quickChecks } from './quick.ts';
import type { QuickCheck } from './quick.ts';
import { rtQuickChecks } from './rt-quick.ts';
import { SEASON_DRIVER } from './season-driver.ts';
import { TICK_DRIVER } from './tick-driver.ts';

function write(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

let options;
let driver: CampaignDriver = SEASON_DRIVER;
let quickOf: readonly EngineId[] = [];
try {
  const { engine, rest } = splitEngine(process.argv.slice(2));
  driver = engine === 'rt' ? TICK_DRIVER : SEASON_DRIVER;
  options = optionsFor(engine, rest, driver);
  quickOf = quickEngines(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof OptionsError)) throw error;
  console.error(`campaign: ${error.message}\n\n${usage(driver)}`);
  process.exit(2);
}

if (options.help) {
  console.log(usage(driver));
} else if (options.quick) {
  const checks: QuickCheck[] = [...(quickOf.includes('season') ? quickChecks() : []), ...(quickOf.includes('rt') ? rtQuickChecks() : [])];
  console.log(formatChecks(checks));
  if (checks.some((c) => !c.ok)) {
    console.error('campaign: quick check failed.');
    process.exit(1);
  }
  console.log('campaign: quick ok');
} else {
  const batch = playBatch(options, undefined, driver);
  console.log(consoleText(batch));
  write(options.json, jsonText(options, batch));
  write(options.markdown, markdownText(options, batch));
  console.log(`Wrote ${options.json} and ${options.markdown}`);
}
