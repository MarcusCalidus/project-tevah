import { CATALOG } from '../catalog.ts';
import type { CatalogEntry } from '../catalog.ts';
import { makeLoop, scheduleAmbience } from '../engine/ambience.ts';
import type { Loops } from '../engine/ambience.ts';
import { createMixer } from '../engine/mixer.ts';
import type { Mixer } from '../engine/mixer.ts';
import { play, scheduleAll } from '../engine/player.ts';
import type { Playback } from '../engine/player.ts';
import { RECORDINGS } from '../engine/scene.ts';
import type { TimedStrike } from '../engine/scene.ts';
import { createAudio } from '../index.ts';
import type { Audio, Recording, Scene, Strike, Work } from '../index.ts';
import type { PartId } from '../music/score.ts';
import { buildTimeline, positionAt } from '../music/timeline.ts';
import type { Timeline } from '../music/timeline.ts';
import { seededRandom } from '../rng.ts';
import { CHECKS } from './checks.ts';
import { addAlbum, albumMeasures } from './album.ts';

/**
 * The audition page (development only, see index.html beside this file): every track and sound with play, stop
 * and loop, the parts of a piece switched on and off, a level reading, and the game's own sound to hear how one
 * piece gives way to the next. Its labels are for the developer.
 */

/** What each entry is, in a few words for whoever listens. */
const NOTES: Readonly<Record<string, string>> = {
  'music.title_theme': 'Title theme: harp, pipe, voices and drums. Intro, theme, middle part, theme again with everyone, coda.',
  'music.intro': 'The intro, played once: full orchestra. Dark low strings; the harp and the pipe with the main theme; the harp alone (the instruction panel); a build; the main theme on the horns, then everyone; the harp alone to end.',
  'music.opening': 'The opening of a new game, played once: a quarter of a minute. The first two bars of the main theme on the pipe, an answer, and a chord that rings.',
  'music.clearing': 'To plan and build to, before the frame: felling and hewing. Home on C; harp, pipe, voices and a light hand drum. Played once.',
  'music.frame': 'To plan and build to, the frame: posts and beams. Home on G; the first with strings and horns. Two firm steps and a leap up. Played once.',
  'music.decks': 'To plan and build to, the decks: floor above floor. In three beats, home on Bb; no horns. The tune is laid down three times: pipe, women, everyone. Played once.',
  'music.compartments': 'To plan and build to, the compartments: work inside. Home on F; the hand drum taps, no big drum. The pipe says a bar and another says it again: the harp, then the horns, then the women. Played once.',
  'music.coating': 'To plan and build to, the coating: the hull is covered with tar. The slow, dark one, home on D; men and low strings, no tapping. The tune goes to and fro: horns first, then the pipe. Played once.',
  'music.stores': 'To plan and build to, the stores: the last phase. Home on G, the main theme\'s home. A round over a bass that climbs the same four steps: the pipe begins, the horns come after it, then the women. Played once.',
  'music.window': 'To plan and build to, the window: the top of the walls. The light one, home on C; no horns, no men, no drum. The tune comes down from the pipe\'s highest note; the women sing it the second time. Played once.',
  'sound.season_end': 'A turn of the year is over: a fifth on the harp falls to rest. Heard over the music.',
  'sound.stage_checked': 'A stage of the ark is finished and checked: the main theme\'s opening, risen to the octave. Played in between, the music waits.',
  'sound.skill_learned': 'A skill is learned: the open fifth on the harp, up to the octave. Heard over the music.',
  'sound.order_given': 'An order is given: one light touch of the hand drum.',
  'sound.panel_open': 'A panel opens: two strings of the harp, upward.',
  'sound.panel_close': 'A panel closes: the same two strings, downward.',
  'music.seasons': 'The years of building go by: a tune of four phrases, one per turn of the year, over an evenly turning harp. Three years: tune, something else, tune with the women under it. Made to loop.',
  'music.worship_evening': 'The family\'s worship evening: in F, in three beats; harp, pipe and humming voices, no drum. Made to loop.',
  'music.warning': 'The warning: a walking bass; the pipe speaks four sentences, no two alike, a silence after each. Ends away from home. Made to loop.',
  'music.market': 'The market: a dance in C that keeps coming back, with other strains between; drum in front. Made to loop.',
  'music.danger': 'Danger: quiet and uneasy, home on A; scraps instead of a tune, nothing held. Made to loop.',
  'music.mourning': 'Someone of the family has died, and the others comfort one another: harp, pipe, low strings and humming voices, no drum. The main theme\'s three notes, falling; then toward Bb; the harp with the theme\'s rise over the low strings. About a minute.',
  'music.not_yet': 'A season is begun again: the main theme left unfinished, plain, no drum. It stays on D over an open chord while the harp begins the theme again. Under half a minute, played once.',
  'music.finished_ark': 'The finished ark: the main theme\'s fullest statement, whole orchestra, played once. It begins quietly; the theme, the middle part led by the horns, the theme by everyone, a broad close; the harp alone to end. 1:40.',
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
  const lift = entry.piece.lift ? ` Played ${entry.piece.lift} dB louder than written.` : '';
  name.append(el('code', undefined, entry.id), el('small', undefined, `${NOTES[entry.id] ?? ''}${lift} ${clock(timeline.length)}`));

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
  // What the music can play, also in between: the pieces and the cues.
  const music = CATALOG.filter((item) => item.kind !== 'sound');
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
    el('div', 'name', 'In between'),
    between,
    button('Play in between, once', () => game.playInterlude(between.value)),
    button('Play in between, round and round', () => game.playInterlude(between.value, { loop: true })),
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

  const round = el('div', 'row');
  const turns = CATALOG.filter((item) => item.phase !== undefined).map((item) => item.id);
  round.append(
    el('div', 'name', 'To plan and build to, in rotation'),
    el('small', undefined, turns.join(', ')),
    button('Play, 30 s between', () => game.playRotation(turns)),
    button('Play, 5 s between', () => game.playRotation(turns, { pauseMs: 5000 })),
  );

  const sound = el('select');
  for (const entry of CATALOG.filter((item) => item.kind === 'sound')) sound.append(new Option(entry.id, entry.id));
  const over = el('div', 'row');
  over.append(el('div', 'name', 'A short sound, over the music'), sound, button('Play sound', () => game.playSound(sound.value)));

  // As when an instruction panel is read: everything falls silent, and the piece goes on at its bar afterwards.
  const silence = el('div', 'row');
  silence.append(
    el('div', 'name', 'Silence for a panel that is read'),
    button('Hold', () => game.hold()),
    button('Release', () => game.release()),
    el('small', undefined, 'Holds are counted: two holds need two releases. The ambience below is held with the music.'),
  );

  parent.append(change, round, aside, parts, over, silence);
}

/** What is in view, as the sliders of the ambience have it. */
interface View {
  land: { forest: number; water: number; open: number; tarpit: number };
  nearness: number;
  work: Partial<Record<Work, number>>;
  smith: number;
  herd: number;
  market: number;
}

const NO_VIEW: View = { land: { forest: 0, water: 0, open: 0, tarpit: 0 }, nearness: 0.5, work: {}, smith: 0, herd: 0, market: 0 };

/** Places to listen to, one click each. */
const PLACES: readonly (readonly [string, Partial<View>])[] = [
  ['Forest, near', { land: { forest: 1, water: 0, open: 0, tarpit: 0 }, nearness: 0.9 }],
  ['By the river, near', { land: { forest: 0.2, water: 0.7, open: 0.1, tarpit: 0 }, nearness: 0.9 }],
  ['Tar pit, tar on the boil', { land: { forest: 0, water: 0, open: 0.5, tarpit: 0.5 }, nearness: 0.8, work: { boil_tar: 0.6 } }],
  ['Open land, from high up', { land: { forest: 0.1, water: 0.1, open: 0.8, tarpit: 0 }, nearness: 0 }],
  ['Felling and hewing, far away', { land: { forest: 0.6, water: 0, open: 0.4, tarpit: 0 }, nearness: 0.15, work: { fell: 0.6, hew: 0.6 } }],
  ['The build site, far away', { land: { forest: 0.1, water: 0, open: 0.9, tarpit: 0 }, nearness: 0.2, work: { hew: 0.5, join: 0.8 } }],
  ['A settlement with a smith, far away', { land: { forest: 0, water: 0.1, open: 0.9, tarpit: 0 }, nearness: 0.2, smith: 0.8 }],
  ['The herd, near', { land: { forest: 0.1, water: 0, open: 0.9, tarpit: 0 }, nearness: 0.8, herd: 0.8 }],
  ['A settlement with a market', { land: { forest: 0, water: 0, open: 1, tarpit: 0 }, nearness: 0.6, market: 0.8 }],
  ['Forest, river and herd, from half way up', { land: { forest: 0.5, water: 0.25, open: 0.25, tarpit: 0 }, nearness: 0.5, herd: 0.3 }],
];

/**
 * The recordings that were chosen on this page, by layer. The page reads no file by itself and makes no
 * request: whoever listens picks the files by hand, and they are read where the browser hands them over.
 */
const chosen = new Map<Recording, File>();

const LAYER_NAMES: Readonly<Record<Recording, string>> = { leaves: 'Leaves', water: 'Water', birds: 'Birds', herd: 'A herd', market: 'A market' };

/** Which layer a file is for, by the beginning of its name. */
const LAYER_OF: readonly (readonly [RegExp, Recording])[] = [
  [/^leaves/i, 'leaves'],
  [/^(?:water|brook|stream)/i, 'water'],
  [/^birds?/i, 'birds'],
  [/^(?:sheep|goats?|cows?|cattle|herd)/i, 'herd'],
  [/^(?:market|murmur)/i, 'market'],
];

const STATE_NAMES = { idle: 'waits for a scene that has it', preparing: 'is being made ready', ready: 'ready', failed: 'could not be read or unpacked' } as const;

/** The recorded layers of the ambience: files chosen by hand, one for each layer, handed to the game as the controller would. */
function addRecordings(parent: HTMLElement, game: Audio): void {
  let files: File[] = [];
  const selects = new Map<Recording, HTMLSelectElement>();
  const states = new Map<Recording, HTMLElement>();

  /** Hands the game what is chosen now. Every change begins anew, as other recordings would in the game. */
  const hand = (): void => {
    chosen.clear();
    for (const [layer, select] of selects) {
      const file = files.find((one) => one.name === select.value);
      if (file) chosen.set(layer, file);
    }
    const now = new Map(chosen);
    game.useAmbience(now.size === 0 ? undefined : { layers: [...now.keys()], read: (layer) => now.get(layer)?.arrayBuffer() ?? Promise.reject(new Error('no_file')) });
  };

  /** Takes more files in. A layer that has none yet gets the first one that is named for it. */
  const take = (list: FileList | null | undefined): void => {
    if (!list || list.length === 0) return;
    const byName = new Map([...files, ...list].map((file) => [file.name, file]));
    files = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
    for (const [layer, select] of selects) {
      const before = select.value;
      const none = el('option', undefined, 'none');
      none.value = '';
      select.replaceChildren(
        none,
        ...files.map((file) => {
          const option = el('option', undefined, file.name);
          option.value = file.name;
          return option;
        }),
      );
      const named = files.find((file) => LAYER_OF.find(([pattern]) => pattern.test(file.name))?.[1] === layer);
      select.value = before || (named?.name ?? '');
    }
    hand();
  };

  const pick = el('div', 'row');
  const input = el('input');
  input.type = 'file';
  input.multiple = true;
  input.accept = 'audio/*';
  input.addEventListener('change', () => {
    take(input.files);
    input.value = '';
  });
  const note = el(
    'small',
    undefined,
    'Leaves, water, birds, a herd and a market are recordings, and this page loads none by itself: choose the files here (several at once), or drop them on this box. A file goes to the layer its name begins with (leaves; water, brook or stream; birds; sheep, goat, cow, cattle or herd; market or murmur); change it below. Until then these five are silent.',
  );
  pick.append(el('div', 'name', 'Recordings'), input, note);
  pick.addEventListener('dragover', (event) => event.preventDefault());
  pick.addEventListener('drop', (event) => {
    event.preventDefault();
    take(event.dataTransfer?.files);
  });

  const layers = el('div', 'row');
  layers.append(el('div', 'name', 'Which recording plays each layer'));
  for (const layer of RECORDINGS) {
    const label = el('label');
    const select = el('select');
    const none = el('option', undefined, 'none');
    none.value = '';
    select.append(none);
    select.addEventListener('change', hand);
    const state = el('small', undefined, '');
    selects.set(layer, select);
    states.set(layer, state);
    label.append(LAYER_NAMES[layer], select, state);
    layers.append(label);
  }
  window.setInterval(() => {
    const now = game.ambience();
    for (const [layer, state] of states) state.textContent = chosen.has(layer) ? ` ${STATE_NAMES[now[layer]]}` : '';
  }, 300);

  parent.append(pick, layers);
}

/** The loops of the recordings that are chosen on this page, made for a context that renders ahead of time. */
async function chosenLoops(context: BaseAudioContext): Promise<Loops> {
  const loops: Partial<Record<Recording, AudioBuffer>> = {};
  for (const [layer, file] of chosen) {
    const loop = await makeLoop(context, await file.arrayBuffer());
    if (loop) loops[layer] = loop;
  }
  return loops;
}

/** Seconds from one blow of a worker to the next, for the workers of this page. */
const WORKER_PACE: Readonly<Record<Strike, number>> = { fell: 1.5, hew: 0.8, join: 0.9, smith: 0.85 };

/** The ambience as the game makes it: what is in view on sliders, and blows as the renderer would report them. */
function addAmbience(parent: HTMLElement, game: Audio): void {
  let view: View = structuredClone(NO_VIEW);
  let on = false;
  const tell = (): void => game.setScene(on ? (view satisfies Scene) : undefined);
  const inputs: (() => void)[] = [];
  const dial = (text: string, read: () => number, write: (value: number) => void): HTMLLabelElement => {
    const label = slider(text, read(), (value) => {
      write(value);
      tell();
    });
    const input = label.querySelector('input');
    inputs.push(() => {
      if (input) input.value = String(read());
    });
    return label;
  };
  const button = (text: string, action: () => void): HTMLButtonElement => {
    const node = el('button', undefined, text);
    node.type = 'button';
    node.addEventListener('click', () => {
      void game.unlock();
      action();
    });
    return node;
  };

  const heard = checkbox('A map is in view', on, (checked) => {
    void game.unlock();
    on = checked;
    tell();
  });
  const box = heard.querySelector('input');
  const places = el('div', 'row');
  places.append(el('div', 'name', 'A place'), heard);
  for (const [name, place] of PLACES) {
    places.append(
      button(name, () => {
        view = { ...structuredClone(NO_VIEW), ...structuredClone(place) };
        on = true;
        if (box) box.checked = true;
        for (const show of inputs) show();
        tell();
      }),
    );
  }

  const land = el('div', 'row');
  land.append(
    el('div', 'name', 'What is in view'),
    dial('Forest', () => view.land.forest, (value) => (view.land.forest = value)),
    dial('Water', () => view.land.water, (value) => (view.land.water = value)),
    dial('Open land', () => view.land.open, (value) => (view.land.open = value)),
    dial('Tar pit', () => view.land.tarpit, (value) => (view.land.tarpit = value)),
    dial('A herd', () => view.herd, (value) => (view.herd = value)),
    dial('A market', () => view.market, (value) => (view.market = value)),
    dial('Nearness', () => view.nearness, (value) => (view.nearness = value)),
  );

  const work = el('div', 'row');
  const kinds: readonly (readonly [string, Work])[] = [['Felling', 'fell'], ['Hewing', 'hew'], ['Joining', 'join'], ['Gathering tar', 'gather_tar'], ['Boiling tar', 'boil_tar']];
  work.append(el('div', 'name', 'Work in view, too far to see the hands'));
  for (const [name, kind] of kinds) work.append(dial(name, () => view.work[kind] ?? 0, (value) => (view.work[kind] = value)));
  work.append(dial('A smith', () => view.smith, (value) => (view.smith = value)));

  // A worker of this page: blows in a rhythm that is not quite even, as the renderer would report them.
  const random = seededRandom(5);
  const workers = new Map<Strike, number>();
  let place = 0;
  let near = 0.9;
  const swing = (kind: Strike): void => {
    game.strike(kind, { pan: place, nearness: near });
    workers.set(kind, window.setTimeout(() => swing(kind), WORKER_PACE[kind] * (0.9 + 0.2 * random()) * 1000));
  };
  const seen = el('div', 'row');
  const tools: readonly (readonly [string, Strike])[] = [['Axe', 'fell'], ['Adze', 'hew'], ['Mallet', 'join'], ['Smith\'s hammer', 'smith']];
  seen.append(el('div', 'name', 'A blow that is seen'));
  for (const [name, kind] of tools) {
    seen.append(
      button(name, () => game.strike(kind, { pan: place, nearness: near })),
      checkbox('at work', false, (checked) => {
        void game.unlock();
        window.clearTimeout(workers.get(kind));
        if (checked) swing(kind);
      }),
    );
  }
  seen.append(
    slider('Left to right', 0.5, (value) => {
      place = value * 2 - 1;
    }),
    slider('Near', near, (value) => {
      near = value;
    }),
  );

  parent.append(places, land, work, seen);
}

function build(root: HTMLElement): void {
  root.append(
    el('h1', undefined, 'Audio audition'),
    el(
      'p',
      undefined,
      'Development only. The music, the short sounds, the wind, the tar and the tools are synthesized in the browser when they are played. Leaves, water, birds, a herd and a market are recordings that you choose from files, further down. Listen once on headphones and once on the loudspeakers of a phone or laptop.',
    ),
  );

  const game = createAudio();
  game.setVolume(volume);
  const top = el('div', 'desk');
  const stopAll = el('button', undefined, 'Stop all');
  stopAll.type = 'button';
  stopAll.addEventListener('click', () => {
    rows.forEach(stop);
    game.stopMusic();
    game.setScene(undefined);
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
  root.append(
    el('h2', undefined, 'The album\u2019s recordings (local playtest)'),
    el('p', undefined, 'Each recording beside its synthesized score, at the game\u2019s level: the same music bus, limiter and volume. Choose the files below; the game section above plays them too, as the game would.'),
  );
  addAlbum(root, game, desk, el);
  root.append(el('h2', undefined, 'Sounds'));
  // The cues, which are played in between, and the short sounds, which are heard over the music.
  const sounds = CATALOG.filter((item) => item.kind !== 'music');
  for (const entry of sounds) addRow(root, entry);
  root.append(
    el('h2', undefined, 'Around the music: air, tar and tools, and what is recorded'),
    el(
      'p',
      undefined,
      'As the game makes it from what is in view. The wind never breaks off; a bubble of tar and the blow of a tool far away come when they come. A blow the player sees is reported by the map at the moment the tool lands. Leaves, running water, birds, a herd and a market are recordings, each a loop that is heard where the view has it. Listen with music playing above, too.',
    ),
  );
  addRecordings(root, game);
  addAmbience(root, game);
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
    ...albumMeasures,
    ids: (): string[] => rows.map((row) => row.entry.id),
    async render(id: string, mute: readonly PartId[] = []): Promise<{ sampleRate: number; channels: Float32Array[] }> {
      const row = rows.find((candidate) => candidate.entry.id === id);
      if (!row) throw new Error(`unknown_entry:${id}`);
      const buffer = await render(row, mute);
      return { sampleRate: buffer.sampleRate, channels: [buffer.getChannelData(0), buffer.getChannelData(1)] };
    },
    /**
     * Renders a stretch of ambience for a scene, with the blows that are seen in it, and with a piece of music
     * over it if one is named. If `until` is given, the scene is taken away at that second, as by a panel. The
     * recorded layers sound if their files were chosen on the page.
     */
    async renderAmbience(scene: Scene, seconds: number, strikes: readonly TimedStrike[] = [], music?: string, until?: number): Promise<{ sampleRate: number; channels: Float32Array[] }> {
      const offline = new OfflineAudioContext({ numberOfChannels: 2, length: Math.ceil(seconds * SAMPLE_RATE), sampleRate: SAMPLE_RATE });
      const to = createMixer(offline);
      // With the recordings that are chosen on the page, if any are.
      scheduleAmbience(to, scene, seconds, strikes, until, await chosenLoops(offline));
      const row = rows.find((candidate) => candidate.entry.id === music);
      if (row) scheduleAll(to, row.timeline, 0.05, []);
      const buffer = await offline.startRendering();
      return { sampleRate: buffer.sampleRate, channels: [buffer.getChannelData(0), buffer.getChannelData(1)] };
    },
    /**
     * Renders the first seconds of a piece that goes on at `from` seconds, as after a hold: it comes up over
     * `rise` seconds (0: it begins as written). If `fadeAt` is given, it is stopped at that second with a fade
     * of `fade` seconds, and if `again` is given, stopped once more at that second with a fade of `hurried`
     * seconds. Not more than the three seconds the player hands out ahead.
     */
    async renderGoingOn(
      id: string,
      seconds: number,
      from: number,
      rise: number,
      fadeAt?: number,
      fade = 1.5,
      again?: number,
      hurried = 1.5,
    ): Promise<{ sampleRate: number; channels: Float32Array[] }> {
      const row = rows.find((candidate) => candidate.entry.id === id);
      if (!row) throw new Error(`unknown_entry:${id}`);
      const offline = new OfflineAudioContext({ numberOfChannels: 2, length: Math.ceil(Math.min(3, seconds) * SAMPLE_RATE), sampleRate: SAMPLE_RATE });
      const playback = play(createMixer(offline), row.timeline, { from, rise });
      const stops: [number | undefined, number][] = [
        [fadeAt, fade],
        [again, hurried],
      ];
      for (const [at, length] of stops) {
        if (at === undefined) continue;
        void offline.suspend(at).then(() => {
          playback.stop(length);
          void offline.resume();
        });
      }
      const buffer = await offline.startRendering();
      playback.stop(0);
      return { sampleRate: buffer.sampleRate, channels: [buffer.getChannelData(0), buffer.getChannelData(1)] };
    },
  },
});
