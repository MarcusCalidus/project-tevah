import { checkAssets } from './check.ts';

const problems = checkAssets(process.cwd());
for (const problem of problems) console.error(problem);
if (problems.length > 0) {
  console.error(`assets: ${problems.length} problem(s). Assets live in assets/, each on record in assets/manifest.json; no audio file anywhere (CONTRIBUTING section 4).`);
  process.exit(1);
}
console.log('assets: ok');
