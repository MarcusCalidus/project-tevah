import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkAssets, checkManifest } from '../../tools/asset-check/check.ts';
import { checkCredits, CREDITS_PATH, renderCredits, shortTitle } from '../../tools/assets/credits.ts';
import { makeRepo, removeRepo } from './helpers.ts';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeRepo(root);
});

const third = (name: string, change: Record<string, unknown> = {}) => ({
  path: `assets/textures/${name}`,
  kind: 'texture',
  title: 'Dry rock: color map, 1024 px',
  source: 'https://polyhaven.com/a/rock',
  author: 'A. Maker',
  licence: 'CC0-1.0',
  licencePage: 'https://polyhaven.com/license',
  date: '2026-12-05',
  sha256: createHash('sha256').update('x').digest('hex'),
  ...change,
});
const own = (name: string) => ({ path: `assets/models/${name}`, kind: 'model', title: 'Thing', source: 'tools/blender/m.py', author: 'Project Tevah', licence: 'own', date: '2026-12-05', sha256: 'b'.repeat(64) });

function repo(entries: unknown[]): string {
  const files: Record<string, string> = { 'assets/manifest.json': JSON.stringify({ files: entries }), 'tools/blender/m.py': '' };
  for (const e of entries as { path: string }[]) files[e.path] = 'x';
  const root = makeRepo(files);
  roots.push(root);
  mkdirSync(join(root, 'docs'), { recursive: true });
  return root;
}
const write = (root: string) => writeFileSync(join(root, CREDITS_PATH), renderCredits(root));

describe('docs/assets.md (decision 63)', () => {
  it('is deterministic', () => {
    const root = repo([third('r_color.webp'), own('a.glb')]);
    expect(renderCredits(root)).toBe(renderCredits(root));
    expect(renderCredits(root)).not.toMatch(/\d{4}-\d{2}-\d{2}T|generated on/i);
  });

  it('groups files that share a source into one row', () => {
    const root = repo([third('r_color.webp'), third('r_normal.webp', { title: 'Dry rock: normal map, 1024 px' }), third('r_rough.webp', { title: 'Dry rock: rough map' }), third('r_ao.webp', { title: 'Dry rock: ao map' }), third('s.webp', { source: 'https://ambientcg.com/a/S', title: 'Soil: color' })]);
    const page = renderCredits(root);
    const rows = page.split('\n').filter((l) => l.startsWith('| ') && l.includes('polyhaven.com/a/rock'));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain('<details><summary>4 files</summary>');
    expect(rows[0]).toContain('[CC0-1.0](https://polyhaven.com/license)');
    expect(page).toContain('| Soil |');
    expect(shortTitle('Dry rock: color map, 1024 px')).toBe('Dry rock');
  });

  it('says so when no third-party asset is used', () => {
    const root = repo([own('a.glb')]);
    expect(renderCredits(root)).toContain('No asset from a third party is used.');
    expect(renderCredits(root)).toContain('tools/blender/m.py');
  });

  it('fails when missing or stale, and passes when current', () => {
    const root = repo([third('r_color.webp')]);
    expect(checkCredits(root).join()).toContain('npm run assets:doc');
    write(root);
    expect(checkCredits(root)).toEqual([]);
    writeFileSync(join(root, CREDITS_PATH), `${renderCredits(root)}edited\n`);
    expect(checkCredits(root).join()).toContain('npm run assets:doc');
    expect(checkAssets(root).join()).toContain('npm run assets:doc');
  });

  it('rejects a third-party source that is not a page address, and a missing or non-https licence page', () => {
    for (const source of ['https://polyhaven.com', 'https://polyhaven.com/', 'http://polyhaven.com/a/x', 'polyhaven.com/a/x']) {
      expect(checkManifest(repo([third('r.webp', { source })])).join()).toContain('"source"');
    }
    expect(checkManifest(repo([third('r.webp', { licencePage: undefined })])).join()).toContain('licencePage');
    expect(checkManifest(repo([third('r.webp', { licencePage: 'http://polyhaven.com/license' })])).join()).toContain('licencePage');
    expect(checkManifest(repo([third('r.webp')]))).toEqual([]);
  });
});
