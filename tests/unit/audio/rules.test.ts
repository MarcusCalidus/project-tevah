import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { filesOf } from '../../../tools/lib/repo-files.ts';

/** The rules of CONTRIBUTING section 4 for sound, held against the source of src/audio. */
const root = process.cwd();
const rel = (file: string): string => relative(root, file).split('\\').join('/');
const audio = filesOf(join(root, 'src', 'audio'));
const game = audio.filter((file) => !rel(file).startsWith('src/audio/audition/'));
const read = (file: string): string => readFileSync(file, 'utf8');
/** The code of a file without its comments, which may name what the code must not do. */
const code = (file: string): string => read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

describe('the sound follows its rules', () => {
  it('has source to check', () => {
    expect(game.length).toBeGreaterThan(8);
  });

  it('is synthesized: no audio element, no decoded file, no microphone, no request', () => {
    const forbidden = /new Audio\(|HTMLAudioElement|createMediaElementSource|MediaElementAudioSourceNode|decodeAudioData|getUserMedia|MediaRecorder|\bfetch\(|XMLHttpRequest|<audio/;
    for (const file of audio) expect(code(file), rel(file)).not.toMatch(forbidden);
  });

  it('does not work around Silent Mode on iPhone and iPad: no audio session setting', () => {
    for (const file of audio) expect(code(file), rel(file)).not.toMatch(/audioSession/i);
  });

  it('makes its audio context in one place of the game code, and only when asked to unlock', () => {
    const makers = game.filter((file) => /new AudioContext\(/.test(code(file))).map(rel);
    expect(makers).toEqual(['src/audio/index.ts']);
    expect(code(join(root, 'src', 'audio', 'index.ts'))).toMatch(/async unlock\(\) \{\s*if \(!context\) \{\s*context = new AudioContext\(\);/);
  });

  it('draws nothing at random outside the seeded generator, so a sound is the same on every device', () => {
    for (const file of audio) expect(code(file), rel(file)).not.toMatch(/Math\.random/);
  });
});

describe('the audition page is for development only', () => {
  it('exists beside the code it plays', () => {
    expect(audio.map(rel)).toContain('src/audio/audition/index.html');
    expect(audio.map(rel)).toContain('src/audio/audition/audition.ts');
  });

  it('is not reachable from the game: nothing outside its folder names it', () => {
    const others = [...filesOf(join(root, 'src')).filter((file) => !rel(file).startsWith('src/audio/audition/')), join(root, 'index.html'), join(root, 'vite.config.ts')];
    for (const file of others) {
      if (!/\.(?:ts|html|css|json)$/.test(file)) continue;
      // The one mention allowed is the comment in src/audio/index.ts that says where the page is.
      expect(code(file), rel(file)).not.toMatch(/audition/i);
    }
  });

  it('is not an entry of the build: the build has the one page at the root', () => {
    const config = read(join(root, 'vite.config.ts'));
    expect(config).not.toMatch(/rollupOptions|input\s*:/);
  });
});
