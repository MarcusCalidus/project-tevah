import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { bestCase, bestCaseMarkdown, benchCases, benchMarkdown, runBench } from './rt-bench.ts';

/*
 * `node tools/campaign/bench.ts [--out <file>]`: plays the bench of the engine in ticks (rt-bench.ts) and writes its
 * table and the best case with today's values as Markdown, by default to tools/out/rt-bench.md.
 */
const args = process.argv.slice(2);
const k = args.indexOf('--out');
const file = k >= 0 ? (args[k + 1] ?? 'tools/out/rt-bench.md') : 'tools/out/rt-bench.md';
const results = benchCases().map((c) => runBench(c));
const text = `${benchMarkdown(results)}\n\n${bestCaseMarkdown(bestCase(results))}`;
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, `${text}\n`);
console.log(`Wrote ${file}`);
