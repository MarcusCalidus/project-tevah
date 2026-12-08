import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { auditMarkdown, auditRun } from './rt-audit.ts';
import type { BenchRates } from './rt-audit.ts';
import { CAREFUL } from './rt-policy.ts';

/*
 * `node tools/campaign/audit.ts [--seeds 1,2,3] [--turn-limit 240] [--out <file>]`: plays the careful player on the
 * seeds and writes where it loses against the bench (rt-audit.ts), by default to tools/out/rt-audit.md.
 */
const args = process.argv.slice(2);
const value = (flag: string, fallback: string): string => {
  const k = args.indexOf(flag);
  return k >= 0 ? (args[k + 1] ?? fallback) : fallback;
};
const seeds = value('--seeds', '1,2,3').split(',').map(Number);
const limit = Number(value('--turn-limit', '240'));
const file = value('--out', 'tools/out/rt-audit.md');
/**
 * The bench's rates at practice 1, over 16 seasons (tools/out/rt-bench.md, `node tools/campaign/bench.ts`): the near
 * wood (249) for felling and hauling, the tar chain at the nearest pit (370), and food carried home per farmer-season
 * by one farmer alone on the nearest field (227), years 2 to 4.
 */
const BENCH: BenchRates = { feller: 7.3, hauler: 33.8, hewer: 8.8, joiner: 7.1, tar_gatherer: 4.2, pitch_worker: 7.1, farmer: 18.9 / 4 };
const audits = seeds.map((seed) => auditRun(CAREFUL, seed, limit));
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, `${auditMarkdown(audits, BENCH, `Audit of ${CAREFUL.name} against the bench`)}\n`);
console.log(`Wrote ${file}`);
