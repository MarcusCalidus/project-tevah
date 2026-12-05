import { checkAssets } from './check.ts';

const problems = checkAssets(process.cwd());
for (const problem of problems) console.error(problem);
if (problems.length > 0) {
  console.error(`assets: ${problems.length} problem(s). The game has no image, audio or font files (CONTRIBUTING section 4).`);
  process.exit(1);
}
console.log('assets: ok');
