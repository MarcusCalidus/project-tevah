import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const tsc = resolve('node_modules/typescript/bin/tsc');
const i18n = resolve('src/i18n/index.ts');

function typecheck(code: string) {
  const dir = mkdtempSync(join(tmpdir(), 'tevah-tsc-'));
  try {
    const file = join(dir, 'probe.ts');
    writeFileSync(file, `import { t } from ${JSON.stringify(i18n)};\n${code}\n`);
    return spawnSync(
      process.execPath,
      [
        tsc, '--noEmit', '--strict', '--target', 'es2023', '--lib', 'es2023', '--module', 'esnext',
        '--moduleResolution', 'bundler', '--allowImportingTsExtensions', '--resolveJsonModule',
        '--skipLibCheck', file,
      ],
      { encoding: 'utf8' },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('type-safe keys', () => {
  it('accepts a key that has text', () => {
    const result = typecheck("t('ui.game_title');");
    expect(result.stdout).toBe('');
    expect(result.status).toBe(0);
  });

  it('rejects a literal that is not a key', () => {
    const result = typecheck("t('ui.game_titel');");
    expect(result.status).not.toBe(0);
    expect(result.stdout).toContain('ui.game_titel');
  });
});
