import { afterEach, describe, expect, it } from 'vitest';
import { forbiddenFiles } from '../../tools/lib/repo-files.ts';
import { makeRepo, removeRepo } from './helpers.ts';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeRepo(root);
});
const repo = (files: Record<string, string>): string => {
  const root = makeRepo(files);
  roots.push(root);
  return root;
};

describe('files that must not be in the repository (step 1c, points 4 and 8)', () => {
  it('finds none in this repository', () => {
    expect(forbiddenFiles(process.cwd())).toEqual([]);
  });

  it.each(['src/sim/a.mts', 'src/sim/a.cts', 'src/ui/a.tsx', 'src/ui/a.jsx', 'src/sim/deep/er/a.MTS', 'src/sim/a.d.mts'])('finds %s', (path) => {
    expect(forbiddenFiles(repo({ [path]: 'x' }))).toHaveLength(1);
  });

  it.each(['.env', '.env.local', '.env.e2e', '.env.production', 'tools/.env', 'src/app/.env.development'])('finds %s', (path) => {
    expect(forbiddenFiles(repo({ [path]: 'X=1' }))).toHaveLength(1);
  });

  it('accepts what looks similar', () => {
    expect(forbiddenFiles(repo({ 'src/app/a.ts': '', 'src/app/envelope.ts': '', 'tools/a.mts': '', 'docs/.environment-notes.md': '', 'node_modules/x/.env': '' }))).toEqual([]);
  });
});
