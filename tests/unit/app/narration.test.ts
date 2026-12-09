import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contentItems } from '../../../src/content/index.ts';
import { NARRATION_CLIPS, NARRATION_DIR, clipFor, createNarration, narratable } from '../../../src/app/sound/narration.ts';
import type { ClipTable, NarrationOptions, NarrationVoice } from '../../../src/app/sound/narration.ts';
import { narrationIsOn, readOptions, writeOptions } from '../../../src/app/options.ts';
import type { OptionsStorage } from '../../../src/app/options.ts';

/*
 * The narration's hooks (step 30; decisions 72, 164, 177 and 178): no clip exists, so nothing is heard and nothing is fetched today; a
 * clip added to the table later is fetched from the game's own address only when its scene is next and only while the switch is on; a
 * scene without its clip is text; and an instruction panel never has one.
 */

const instructions = contentItems.filter((item) => item.kind === 'instruction').map((item) => item.id);
const scene = 'event.commission';

function voice(): NarrationVoice & { readonly said: string[] } {
  const said: string[] = [];
  return { said, play: (bytes) => (said.push(`play ${bytes.byteLength}`), new Promise(() => undefined)), stop: () => void said.push('stop') };
}

function make(overrides: Partial<NarrationOptions> = {}) {
  const fetched: string[] = [];
  const stored: boolean[] = [];
  const narration = createNarration({
    enabled: true,
    store: (on) => void stored.push(on),
    language: () => 'en',
    soundOn: () => true,
    load: (address) => (fetched.push(address), Promise.resolve(new ArrayBuffer(8))),
    ...overrides,
  });
  return { narration, fetched, stored };
}

const flush = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

describe('today: no clip, nothing heard, nothing fetched', () => {
  it('has no clip in its table, and every scene is text', async () => {
    expect(NARRATION_CLIPS).toEqual({});
    const v = voice();
    const t = make({ voice: v });
    t.narration.ahead([scene]);
    t.narration.show([scene, 'event.lamech_death']);
    await flush();
    expect(t.fetched).toEqual([]);
    expect(v.said).toEqual([]);
    expect(t.narration.speaking()).toBeNull();
  });

  it('fetches nothing without the engine\'s voice for narration, even for a scene with a clip', async () => {
    const t = make({ clips: { [scene]: { en: 'en/intro.m4a' } } });
    t.narration.ahead([scene]);
    t.narration.show([scene]);
    await flush();
    expect(t.fetched).toEqual([]);
  });
});

describe('a clip added later', () => {
  const clips: ClipTable = { [scene]: { en: 'en/intro.m4a', de: 'de/intro.m4a' } };

  it('is fetched from the game\'s own address for the language in use when its scene is next, and spoken once while its text stands', async () => {
    const v = voice();
    let language: 'en' | 'de' = 'de';
    const t = make({ voice: v, clips, language: () => language });
    t.narration.ahead([scene]);
    expect(t.fetched).toEqual([`${NARRATION_DIR}de/intro.m4a`]);
    expect(NARRATION_DIR.startsWith('./')).toBe(true);
    await flush();
    t.narration.show([scene]);
    t.narration.show([scene]);
    expect(v.said).toEqual(['play 8']);
    expect(t.narration.speaking()).toBe(scene);
    // Its text goes: it stops, and the music comes back (the voice's to do).
    t.narration.show([]);
    expect(v.said).toEqual(['play 8', 'stop']);
    language = 'en';
    t.narration.ahead([scene]);
    expect(t.fetched).toEqual([`${NARRATION_DIR}de/intro.m4a`, `${NARRATION_DIR}en/intro.m4a`]);
  });

  it('is fetched only while the switch is on; turned off, what speaks stops and nothing more is fetched', async () => {
    const v = voice();
    const off = make({ voice: v, clips, enabled: false });
    off.narration.ahead([scene]);
    off.narration.show([scene]);
    await flush();
    expect(off.fetched).toEqual([]);
    expect(v.said).toEqual([]);
    const on = make({ voice: v, clips });
    on.narration.show([scene]);
    await flush();
    expect(v.said).toEqual(['play 8']);
    on.narration.setEnabled(false);
    expect(on.stored).toEqual([false]);
    expect(v.said).toEqual(['play 8', 'stop']);
    on.narration.ahead(['event.lamech_death']);
    expect(on.fetched).toEqual([`${NARRATION_DIR}en/intro.m4a`]);
  });

  it('a scene whose clip cannot be had is shown as text, and is not asked for again', async () => {
    const v = voice();
    let asked = 0;
    const t = make({ voice: v, clips, load: () => (asked++, Promise.reject(new Error('offline'))) });
    t.narration.show([scene]);
    await flush();
    t.narration.show([]);
    t.narration.show([scene]);
    await flush();
    expect(asked).toBe(1);
    expect(v.said).toEqual([]);
  });

  it('takes only a plain file in the language\'s own folder, as .m4a or .mp3', () => {
    const odd: ClipTable = { [scene]: { en: '../x.m4a', de: 'en/intro.m4a' } };
    expect(clipFor(scene, 'en', odd)).toBeUndefined();
    expect(clipFor(scene, 'de', odd)).toBeUndefined();
    expect(clipFor(scene, 'en', { [scene]: { en: 'en/intro.wav' } })).toBeUndefined();
    expect(clipFor(scene, 'en', { [scene]: { en: 'en/intro.mp3' } })).toBe(`${NARRATION_DIR}en/intro.mp3`);
    expect(clipFor('no.such.text', 'en', { 'no.such.text': { en: 'en/x.m4a' } })).toBeUndefined();
  });
});

describe('never an instruction panel (CONTRIBUTING section 4)', () => {
  it('no instruction item can name a clip, in either language, whatever the table says', () => {
    expect(instructions.length).toBe(11);
    const forged: ClipTable = Object.fromEntries(instructions.map((id) => [id, { en: 'en/x.m4a', de: 'de/x.m4a' }]));
    for (const id of instructions) {
      expect(narratable(id), id).toBe(false);
      expect(clipFor(id, 'en', forged), id).toBeUndefined();
      expect(clipFor(id, 'de', forged), id).toBeUndefined();
    }
    for (const id of Object.keys(NARRATION_CLIPS)) expect(narratable(id), id).toBe(true);
  });

  it('never fetches or speaks a clip for an instruction panel that stands', async () => {
    const v = voice();
    const forged: ClipTable = Object.fromEntries(instructions.map((id) => [id, { en: 'en/x.m4a' }]));
    const t = make({ voice: v, clips: forged });
    t.narration.ahead(instructions);
    t.narration.show(instructions);
    await flush();
    expect(t.fetched).toEqual([]);
    expect(v.said).toEqual([]);
  });
});

describe('with the sound\'s own switch off', () => {
  const clips: ClipTable = { [scene]: { en: 'en/intro.m4a' } };

  it('narration neither fetches nor speaks, whatever its own switch says; turned off while it speaks, it stops', async () => {
    const v = voice();
    let soundOn = false;
    const t = make({ voice: v, clips, soundOn: () => soundOn });
    t.narration.ahead([scene]);
    t.narration.show([scene]);
    await flush();
    expect(t.fetched).toEqual([]);
    expect(v.said).toEqual([]);
    soundOn = true;
    t.narration.show([]);
    t.narration.show([scene]);
    await flush();
    expect(v.said).toEqual(['play 8']);
    soundOn = false;
    t.narration.show([scene]);
    expect(v.said).toEqual(['play 8', 'stop']);
    expect(t.narration.speaking()).toBeNull();
  });
});

describe('the switch is offered only while something can be spoken', () => {
  it('is not available without the engine\'s voice, or without a clip named for any scene (today: neither)', () => {
    expect(make().narration.available()).toBe(false);
    expect(make({ voice: voice() }).narration.available()).toBe(false);
    expect(make({ clips: { [scene]: { en: 'en/intro.m4a' } } }).narration.available()).toBe(false);
    // A table that names only what can never be a clip (an instruction panel, a file outside its folder) is no clip.
    expect(make({ voice: voice(), clips: { [instructions[0] ?? '']: { en: 'en/x.m4a' }, [scene]: { en: '../x.m4a' } } }).narration.available()).toBe(false);
    expect(make({ voice: voice(), clips: { [scene]: { de: 'de/intro.m4a' } } }).narration.available()).toBe(true);
  });

  it('the shell hands the switch to the options only when it is available', () => {
    const shell = readFileSync('src/ui/rt/shell.ts', 'utf8');
    expect(shell).toContain('deps.narration?.available() ? { narration: deps.narration.enabled()');
  });
});

describe('the switch is stored with the options', () => {
  function memory(): OptionsStorage & { text(): string | null } {
    let text: string | null = null;
    return { getItem: () => text, setItem: (_key, value) => void (text = value), text: () => text };
  }

  it('is on when not stored, keeps the other options, and reads a value of another kind as not set', () => {
    expect(narrationIsOn({})).toBe(true);
    const storage = memory();
    writeOptions(storage, { sound: false });
    writeOptions(storage, { narration: false });
    expect(JSON.parse(storage.text() ?? '')).toEqual({ sound: false, narration: false });
    expect(narrationIsOn(readOptions(storage))).toBe(false);
    storage.setItem('tevah.options', JSON.stringify({ narration: 'no' }));
    expect(readOptions(storage)).toEqual({});
  });

  it('is offered in the options of the game in real time, with its one line in both languages', () => {
    expect(readFileSync('src/ui/rt/options.ts', 'utf8')).toContain("'ui.rt.options.narration'");
    for (const lang of ['en', 'de']) {
      const entries = JSON.parse(readFileSync(`src/lang/${lang}/ui.json`, 'utf8')) as Record<string, unknown>;
      expect(entries['ui.rt.options.narration'], lang).toBeDefined();
    }
  });
});
