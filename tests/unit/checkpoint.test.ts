import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { PORT_OFFSETS, portBase } from '../../tools/lib/ports.ts';
import { makeRepo, removeRepo } from './helpers.ts';

const out = makeRepo({});
afterAll(() => removeRepo(out));

function run(...args: string[]) {
  return spawnSync('node', ['tools/checkpoint/index.ts', ...args], {
    encoding: 'utf8',
    // A port of its own: not the browser tests' (base, base + 1), and not another checkout's.
    env: { ...process.env, TEVAH_CHECKPOINT_DIR: out, TEVAH_CHECKPOINT_PORT: String(portBase() + PORT_OFFSETS.checkpoint) },
  });
}

describe('checkpoint script (step 1b, point 9)', () => {
  it('shoots the upright phone, keeps an existing README and lets one folder hold several screens', { timeout: 180_000 }, () => {
    const first = run('probe', '--name', 'one');
    expect(first.status, first.stderr).toBe(0);
    const folder = readdirSync(out).find((name) => name.endsWith('-probe'));
    expect(folder).toBeDefined();
    const dir = join(out, folder as string);
    const files = readdirSync(dir).sort();
    for (const lang of ['en', 'de']) {
      for (const viewport of ['desktop', 'tablet', 'phone-landscape', 'phone-portrait']) {
        expect(files, `${viewport} ${lang}`).toContain(`one-${viewport}-${lang}.png`);
      }
    }
    expect(files).toContain('README.md');

    writeFileSync(join(dir, 'README.md'), 'written by the lead\n');
    const second = run('probe', '--fixture', 'midgame', '--name', 'two');
    expect(second.status, second.stderr).toBe(0);
    expect(readFileSync(join(dir, 'README.md'), 'utf8')).toBe('written by the lead\n');
    expect(existsSync(join(dir, 'two-phone-portrait-de.png'))).toBe(true);
    expect(existsSync(join(dir, 'one-desktop-en.png'))).toBe(true);
  });

  it('refuses a bad fixture or label', () => {
    expect(run('probe', '--fixture', 'Bad Name').status).toBe(1);
    expect(run('probe', '--name', '../x').status).toBe(1);
  });
});
