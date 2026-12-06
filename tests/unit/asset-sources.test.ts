import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkManifest } from '../../tools/asset-check/check.ts';
import { checkCreditLinks, CREDITS_PATH, renderCredits } from '../../tools/assets/credits.ts';
import { makeRepo, removeRepo } from './helpers.ts';

// A file built on more than one third-party source (decision 63, CONTRIBUTING section 4): every source is on record in the
// manifest's `builtOn`, the third-party data the build reads is on record under `buildInputs`, and docs/assets.md links them all.

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeRepo(root);
});

const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
const CC0 = 'https://creativecommons.org/publicdomain/zero/1.0/';
const body = { name: 'Body', author: 'A. Maker', page: 'https://example.org/content/body', licence: 'CC0-1.0', licencePage: CC0 };
const head = { name: 'Head', author: 'A. Maker', page: 'https://example.org/content/head', licence: 'CC0-1.0', licencePage: CC0 };

const figure = (builtOn: unknown[] = [body, head]) => ({
  path: 'assets/models/figure_a.glb',
  kind: 'model',
  title: 'A figure',
  source: body.page,
  author: 'A. Maker; clothing: Project Tevah',
  licence: 'CC0-1.0',
  licencePage: body.page,
  date: '2026-12-05',
  builtOn,
  sha256: sha('x'),
});

const input = (path: string, content: string) => ({
  path,
  title: 'Mesh data',
  source: head.page,
  author: 'A. Maker',
  licence: 'CC0-1.0',
  licencePage: CC0,
  date: '2026-12-05',
  note: 'Extracted by a script.',
  sha256: sha(content),
});

function repo(manifest: Record<string, unknown>, extra: Record<string, string> = {}): string {
  const root = makeRepo({ 'assets/manifest.json': JSON.stringify(manifest), 'assets/models/figure_a.glb': 'x', ...extra });
  mkdirSync(join(root, 'docs'), { recursive: true });
  roots.push(root);
  return root;
}

describe('sources a file is built on', () => {
  it('passes with both sources and the base file on record, and the page links every source and its licence', () => {
    const root = repo({ files: [figure()], buildInputs: [input('tools/blender/base/heads.json', 'h')] }, { 'tools/blender/base/heads.json': 'h' });
    expect(checkManifest(root)).toEqual([]);
    writeFileSync(join(root, CREDITS_PATH), renderCredits(root));
    const page = readFileSync(join(root, CREDITS_PATH), 'utf8');
    expect(page).toContain(`](${head.page})`);
    expect(page).toContain(`](${CC0})`);
    expect(page).toContain('tools/blender/base/heads.json');
    expect(checkCreditLinks(root)).toEqual([]);
  });

  it('fails on a file under tools/blender/base/ that is not on record', () => {
    const root = repo({ files: [figure()] }, { 'tools/blender/base/heads.json': 'h' });
    expect(checkManifest(root).join('\n')).toMatch(/tools\/blender\/base\/heads\.json: .*no entry in the "buildInputs"/);
  });

  it('fails on a build input whose checksum does not match its file', () => {
    const root = repo({ files: [figure()], buildInputs: [input('tools/blender/base/heads.json', 'other')] }, { 'tools/blender/base/heads.json': 'h' });
    expect(checkManifest(root).join('\n')).toMatch(/checksum does not match/);
  });

  it('fails on an item of builtOn that lacks a field', () => {
    const noLicencePage: Partial<typeof head> = { ...head };
    delete noLicencePage.licencePage;
    const root = repo({ files: [figure([body, noLicencePage])] });
    expect(checkManifest(root).join('\n')).toMatch(/builtOn\[1\]: missing field "licencePage"/);
  });

  it('fails when docs/assets.md lacks a link the manifest names', () => {
    const root = repo({ files: [figure()] });
    writeFileSync(join(root, CREDITS_PATH), renderCredits(root).replace(`](${head.page})`, '](https://example.org/elsewhere)'));
    expect(checkCreditLinks(root).join('\n')).toContain(head.page);
  });
});
