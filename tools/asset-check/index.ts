import { ASSET_BUDGET_BYTES, assetSizes, AUDIO_BUDGET_BYTES, checkAssets } from './check.ts';

const root = process.cwd();
const problems = checkAssets(root);
for (const problem of problems) console.error(problem);
const sizes = assetSizes(root);
const mib = (bytes: number): string => (bytes / 1048576).toFixed(2);
const sums = `models, textures, fonts ${mib(sizes.other)} of ${mib(ASSET_BUDGET_BYTES)} MiB; audio ${mib(sizes.audio)} of ${mib(AUDIO_BUDGET_BYTES)} MiB`;
if (problems.length > 0) {
  console.error(`assets: ${problems.length} problem(s) (${sums}). Assets live in assets/, each on record in assets/manifest.json; sound only as instrument samples, ambient recordings and narration clips under assets/audio/, on record, and no audio file anywhere else (CONTRIBUTING section 4).`);
  process.exit(1);
}
console.log(`assets: ok (${sums})`);
