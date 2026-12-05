import { contentItems } from '../../src/content/items.ts';
import { clearedItems, computeSync, writeSync } from './sync.ts';

const root = process.cwd();
const check = process.argv.includes('--check');

if (process.argv.includes('--report')) {
  const { problems, lines } = clearedItems(root);
  for (const problem of problems) console.error(problem);
  for (const line of lines) console.log(line);
  console.log(`${lines.length} cleared`);
  process.exit(problems.length > 0 ? 1 : 0);
}

const result = computeSync(root, contentItems);

for (const problem of result.problems) console.error(problem);
if (result.problems.length > 0) {
  console.error(`content:sync: ${result.problems.length} problem(s); nothing written.`);
  process.exit(1);
}
if (check) {
  if (result.changed) {
    console.error('content:sync: docs/content-check.md or src/content/status.json is out of date. Run "npm run content:sync".');
    process.exit(1);
  }
  console.log('content:sync: ok');
} else {
  writeSync(root, result);
  console.log(result.changed ? 'content:sync: updated.' : 'content:sync: already up to date.');
}
