import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { consoleText, jsonText, markdownText, playBatch } from './batch.ts';
import { OptionsError, USAGE, parseOptions } from './options.ts';
import { formatChecks, quickChecks } from './quick.ts';

function write(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

let options;
try {
  options = parseOptions(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof OptionsError)) throw error;
  console.error(`campaign: ${error.message}\n\n${USAGE}`);
  process.exit(2);
}

if (options.help) {
  console.log(USAGE);
} else if (options.quick) {
  const checks = quickChecks();
  console.log(formatChecks(checks));
  if (checks.some((c) => !c.ok)) {
    console.error('campaign: quick check failed.');
    process.exit(1);
  }
  console.log('campaign: quick ok');
} else {
  const batch = playBatch(options);
  console.log(consoleText(batch));
  write(options.json, jsonText(options, batch));
  write(options.markdown, markdownText(options, batch));
  console.log(`Wrote ${options.json} and ${options.markdown}`);
}
