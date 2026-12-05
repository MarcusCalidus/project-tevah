import { checkStrings, recordFingerprints } from './check.ts';

const root = process.cwd();
const args = process.argv.slice(2);

function usage(): never {
  console.error('Usage: npm run strings                      check (the gate runs this)');
  console.error('       npm run strings -- --list-stale      list German entries whose English line has changed');
  console.error('       npm run strings -- --record <key>... record the current English fingerprint for translations that were checked');
  process.exit(2);
}

if (args[0] === '--list-stale') {
  const { stale } = checkStrings(root);
  for (const key of stale) console.log(key);
  console.log(`${stale.length} stale`);
} else if (args[0] === '--record') {
  const keys = args.slice(1);
  if (keys.length === 0) usage();
  const errors = recordFingerprints(root, keys);
  for (const error of errors) console.error(error);
  if (errors.length > 0) process.exit(1);
  console.log(`Recorded ${keys.length} fingerprint(s).`);
} else if (args.length === 0) {
  const { problems, warnings } = checkStrings(root);
  for (const warning of warnings) console.warn(warning);
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) {
    console.error(`strings: ${problems.length} problem(s).`);
    process.exit(1);
  }
  console.log('strings: ok');
} else {
  usage();
}
