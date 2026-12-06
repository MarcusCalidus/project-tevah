import { CATALOG } from '../catalog.ts';
import type { CatalogEntry } from '../catalog.ts';
import { createMixer } from '../engine/mixer.ts';
import type { Mixer } from '../engine/mixer.ts';
import { play, scheduleAll } from '../engine/player.ts';
import type { Playback } from '../engine/player.ts';
import { createAudio } from '../index.ts';
import type { Audio } from '../index.ts';
import type { PartId } from '../music/score.ts';
import { buildTimeline, positionAt } from '../music/timeline.ts';
import type { Timeline } from '../music/timeline.ts';
import { CHECKS } from './checks.ts';

/**
 * The audition page (development only, see index.html beside this file): every track and sound with play, stop
 * and loop, the parts of a piece switched on and off, a level reading, and the game's own sound to hear how one
 * piece gives way to the next. Its labels are for the developer.
 */

/** What each entry is, in a few words for whoever listens. */
const NOTES: Readonly<Record<string, string>> = {
  'music.title_theme': 'Title theme: harp, pipe, voices and drums. Intro, theme, middle part, theme again with everyone, coda.',
  'music.intro': 'The intro, played once: full orchestra. Dark low strings; the harp and the pipe with the main theme; the harp alone (the instruction panel); a build; the main theme on the horns, then everyone; the harp alone to end.',
  'music.seasons': 'The years of building go by: a tune of four phrases, one per turn of the year, over an evenly turning harp. Three years: tune, something else, tune with the women under it. Made to loop.',
  'music.worship_evening': 'The family\'s worship evening: in F, in three beats; harp, pipe and humming voices, no drum. Made to loop.',
  'music.warning': 'The warning: a walking bass; the pipe speaks four sentences, no two alike, a silence after each. Ends away from home. Made to loop.',
  'music.market': 'The market: a dance in C that keeps coming back, with other strains between; drum in front. Made to loop.',
  'music.danger': 'Danger: quiet and uneasy, home on A; scraps instead of a tune, nothing held. Made to loop.',
  'check.harp_strings': 'Every string of the harp, low to high (G Dorian).',
  'check.harp_soft_and_firm': 'Four strings plucked softly, normally and firmly.',
  'check.harp_chords': 'Rolled chords.',
  'check.pipe_notes': 'Long notes from the lowest to the highest: breath, start of the note, vibrato.',
  'check.pipe_tongued_and_slurred': 'A scale tongued, the same scale slurred, then grace notes.',
  'check.pipe_theme': 'The pipe alone: the theme (bars 5 to 12).',
  'check.pipe_middle_part': 'The pipe alone: the middle part (bars 13 to 20).',
  'check.voices_soft_to_full': 'Men, women, both; then louder and more open, and a swell.',
  'check.voices_theme': 'The voices alone: the theme and the coda (bars 21 to 32).',
  'check.strings_notes': 'The strings: long notes from low to high.',
  'check.strings_soft_to_full': 'A chord of the strings softly, normally, then all of them firmly, and a swell.',
  'check.strings_dark': 'The strings alone: the opening of the intro (bars 1 to 6).',
  'check.strings_driven': 'The strings alone: the driven figure of the build (bars 16 to 23).',
  'check.strings_theme': 'The strings alone: the theme and the close of the intro (bars 24 to 34).',
  'check.horns_notes': 'The horns: long notes from low to high.',
  'check.horns_soft_to_full': 'A fifth on the horns softly, normally, firmly, and a swell: soft is round, loud is brassy.',
  'check.horns_theme': 'The horns alone: their call in the build, the theme, the close (bars 18 to 34).',
  'check.drum_strokes': 'The strokes one by one: big drum, low firm, low light, edge firm, edge light, tap.',
  'check.drum_patterns': 'The drum patterns of the title theme, from the lightest to the last stroke.',
};

const SAMPLE_RATE = 48000;
/** The piece whose parts the game lets in one by one. */
const SEASONS_ENTRY = CATALOG.find((entry) => entry.id === 'music.seasons') as CatalogEntry;

let context: AudioContext | undefined;
let mixer: Mixer | undefined;
let analyser: AnalyserNode | undefined;
let volume = 0.8;
let room = 1;

/** The first click on Play makes the context: no sound before a gesture. */
async function desk(): Promise<Mixer> {
  if (!context || !mixer) {
    context = new AudioContext();
    mixer = createMixer(context);
    mixer.setVolume(volume);
    mixer.setRoom(room);
    analyser = new AnalyserNode(context, { fftSize: 2048 });
    mixer.output.connect(analyser);
  }
  if (context.state !== 'running') await context.resume();
  return mixer;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function checkbox(text: string, checked: boolean, onChange: (checked: boolean) => void): HTMLLabelElement {
  const label = el('label');
  const input = el('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  label.append(input, text);
  return label;
}

function slider(text: string, value: number, onInput: (value: number) => void): HTMLLabelElement {
  const label = el('label');
  const input = el('input');
  input.type = 'range';
  input.min = '0';
  input.max = '1';
  input.step = '0.01';
  input.value = String(value);
  input.addEventListener('input', () => onInput(Number(input.value)));
  label.append(text, input);
  return label;
}

const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const decibels = (value: number): string => (value <= 1e-5 ? '-inf' : (20 * Math.log10(value)).toFixed(1));

interface Row {
  readonly entry: CatalogEntry;
  readonly timeline: Timeline;
  readonly node: HTMLElement;
  readonly state: HTMLElement;
  readonly muted: Set<PartId>;
  loop: boolean;
  playback: Playback | undefined;
}

const rows: Row[] = [];

function stop(row: Row): void {
  row.playback?.stop();
  row.playback = undefined;
  row.node.classList.remove('playing');
  row.state.textContent = '';
}

async function start(row: Row): Promise<void> {
  const to = await desk();
  stop(row);
  const playback = play(to, row.timeline, {
    loop: row.loop,
    onEnded: () => {
      if (row.playback === playback) stop(row);
    },
  });
  for (const part of row.muted) playback.setPart(part, 0);
  row.playback = playback;
  row.node.classList.add('playing');
}

/** Renders a piece ahead of time, without loudspeakers, exactly as it would sound. */
async function render(row: Row, mute: readonly PartId[] = []): Promise<AudioBuffer> {
  const seconds = row.timeline.length + row.entry.piece.tail + 0.1;
  const offline = new OfflineAudioContext({ numberOfChannels: 2, length: Math.ceil(seconds * SAMPLE_RATE), sampleRate: SAMPLE_RATE });
  scheduleAll(createMixer(offline), row.timeline, 0.05, mute);
  return offline.startRendering();
}

async function measure(row: Row, into: HTMLElement): Promise<void> {
  into.textContent = 'measuring ...';
  const buffer = await render(row, [...row.muted]);
  let peak = 0;
  let squares = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    for (const sample of buffer.getChannelData(c)) {
      peak = Math.max(peak, Math.abs(sample));
      squares += sample * sample;
    }
  }
  const rms = Math.sqrt(squares / (buffer.length * buffer.numberOfChannels));
  into.textContent = `whole piece, as switched: peak ${decibels(peak)} dBFS, average ${decibels(rms)} dBFS, ${buffer.duration.toFixed(1)} s`;
}

function addRow(parent: HTMLElement, entry: CatalogEntry): void {
  const timeline = buildTimeline(entry.piece);
  const node = el('div', 'row');
  const row: Row = { entry, timeline, node, state: el('div', 'state'), muted: new Set(), loop: false, playback: undefined };

  const name = el('div', 'name');
  name.append(el('code', undefined, entry.id), el('small', undefined, `${NOTES[entry.id] ?? ''} ${clock(timeline.length)}`));

  const buttons = el('div', 'buttons');
  const playButton = el('button', undefined, 'Play');
  playButton.type = 'button';
  playButton.addEventListener('click', () => void start(row));
  const stopButton = el('button', undefined, 'Stop');
  stopButton.type = 'button';
  stopButton.addEventListener('click', () => stop(row));
  const loop = checkbox('Loop', false, (checked) => {
    row.loop = checked;
    row.playback?.setLoop(checked);
  });
  buttons.append(playButton, stopButton, loop);

  const parts = el('div', 'parts');
  if (timeline.parts.length > 1) {
    for (const part of timeline.parts) {
      parts.append(
        checkbox(part, true, (checked) => {
          if (checked) row.muted.delete(part);
          else row.muted.add(part);
          row.playback?.setPart(part, checked ? 1 : 0);
        }),
      );
    }
  }

  const result = el('div', 'measure');
  const measureButton = el('button', undefined, 'Measure');
  measureButton.type = 'button';
  measureButton.addEventListener('click', () => void measure(row, result));

  node.append(name, buttons, parts, measureButton, row.state, result);
  parent.append(node);
  rows.push(row);
}

/**
 * The game's own sound, used as the controller uses it (`createAudio` in ../index.ts): one piece at a time, a
 * fade and a breath between pieces, a piece in between, parts that come and go. It has an audio context of its
 * own, so the level reading above does not show it.
 */
function addGame(parent: HTMLElement, game: Audio): void {
  const music = CATALOG.filter((item) => item.kind === 'music');
  const button = (text: string, action: () => void): HTMLButtonElement => {
    const node = el('button', undefined, text);
    node.type = 'button';
    node.addEventListener('click', () => {
      // Every click is a gesture: the first makes the sound possible, a later one wakes it.
      void game.unlock();
      action();
    });
    return node;
  };
  const pick = (): HTMLSelectElement => {
    const select = el('select');
    for (const entry of music) select.append(new Option(entry.id, entry.id));
    return select;
  };

  let loop = true;
  const piece = pick();
  piece.value = 'music.seasons';
  const change = el('div', 'row');
  change.append(
    el('div', 'name', 'Change to'),
    piece,
    button('Play', () => game.playMusic(piece.value, { loop })),
    checkbox('Loop', loop, (checked) => {
      loop = checked;
    }),
    button('Stop', () => game.stopMusic()),
    button('Stop over 1.5 s', () => game.stopMusic({ fadeMs: 1500 })),
    button('Stop over 4 s', () => game.stopMusic({ fadeMs: 4000 })),
  );

  const between = pick();
  between.value = 'music.worship_evening';
  const aside = el('div', 'row');
  aside.append(
    el('div', 'name', 'In between, once'),
    between,
    button('Play in between', () => game.playInterlude(between.value)),
    button('End it, back to the music', () => game.endInterlude()),
  );

  const parts = el('div', 'row');
  const boxes = el('div', 'parts');
  for (const part of buildTimeline(SEASONS_ENTRY.piece).parts) {
    boxes.append(
      checkbox(part, true, (checked) => {
        game.setPart(SEASONS_ENTRY.id, part, checked ? 1 : 0);
      }),
    );
  }
  parts.append(el('div', 'name', `Parts of ${SEASONS_ENTRY.id}, as the ark grows`), boxes);

  parent.append(change, aside, parts);
}

function build(root: HTMLElement): void {
  root.append(
    el('h1', undefined, 'Audio audition'),
    el('p', undefined, 'Development only. Everything here is synthesized in the browser when it is played; nothing is a recording. Listen once on headphones and once on the loudspeakers of a phone or laptop.'),
  );

  const game = createAudio();
  game.setVolume(volume);
  const top = el('div', 'desk');
  const stopAll = el('button', undefined, 'Stop all');
  stopAll.type = 'button';
  stopAll.addEventListener('click', () => {
    rows.forEach(stop);
    game.stopMusic();
  });
  const meter = el('div', 'meter');
  top.append(
    stopAll,
    slider('Volume', volume, (value) => {
      volume = value;
      mixer?.setVolume(value);
      game.setVolume(value);
    }),
    slider('Room', room, (value) => {
      room = value;
      mixer?.setRoom(value);
    }),
    meter,
  );
  root.append(top);

  root.append(el('h2', undefined, 'Music'));
  for (const entry of CATALOG.filter((item) => item.kind === 'music')) addRow(root, entry);
  root.append(
    el('h2', undefined, 'As the game plays it'),
    el('p', undefined, 'One piece at a time. A new piece lets the one before fade and begins after a breath. A piece in between plays once, and then the music goes on from the bar it had reached.'),
  );
  addGame(root, game);
  root.append(el('h2', undefined, 'Sounds'));
  const sounds = CATALOG.filter((item) => item.kind === 'sound');
  if (sounds.length === 0) root.append(el('p', undefined, 'None yet: ambience and work sounds come later.'));
  for (const entry of sounds) addRow(root, entry);
  root.append(el('h2', undefined, 'Instruments by themselves'));
  for (const entry of CHECKS) addRow(root, entry);

  // The reading: where each playing piece is, the loudest sample of the last second, and how hard the limiter works.
  const samples = new Float32Array(2048);
  const peaks: number[] = [];
  window.setInterval(() => {
    for (const row of rows) {
      if (!row.playback) continue;
      const seconds = row.playback.position();
      const at = positionAt(row.timeline, seconds);
      row.state.textContent = `${clock(seconds)} · bar ${at.bar}, beat ${at.beat} · ${at.section}`;
    }
    if (!analyser || !mixer) return;
    analyser.getFloatTimeDomainData(samples);
    let peak = 0;
    for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
    peaks.push(peak);
    if (peaks.length > 10) peaks.shift();
    meter.textContent = `peak ${decibels(Math.max(...peaks))} dBFS · limiter ${mixer.limiter.reduction.toFixed(1)} dB`;
  }, 100);

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    rows.forEach(stop);
    game.stopMusic();
  });
}

const root = document.getElementById('audition');
if (root) build(root);

/**
 * For measuring from a script: renders an entry ahead of time and hands back its samples, one array per channel.
 * Nothing is written anywhere by this page.
 */
Object.assign(window, {
  tevahAudition: {
    ids: (): string[] => rows.map((row) => row.entry.id),
    async render(id: string, mute: readonly PartId[] = []): Promise<{ sampleRate: number; channels: Float32Array[] }> {
      const row = rows.find((candidate) => candidate.entry.id === id);
      if (!row) throw new Error(`unknown_entry:${id}`);
      const buffer = await render(row, mute);
      return { sampleRate: buffer.sampleRate, channels: [buffer.getChannelData(0), buffer.getChannelData(1)] };
    },
  },
});
