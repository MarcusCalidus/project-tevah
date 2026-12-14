/**
 * Which track of the album is which piece of the game (step 33): one row per track, by the track's slug in its file
 * name (`NN-slug.wav`), with the id of the piece in the game's catalogue (`src/audio/catalog.ts`). A track without a
 * row, or a row without a track, fails the import with a message that names it (`matchPieces`).
 */
export const PIECE_OF_SLUG: Readonly<Record<string, string>> = {
  'title-theme': 'music.title_theme',
  intro: 'music.intro',
  opening: 'music.opening',
  clearing: 'music.clearing',
  seasons: 'music.seasons',
  frame: 'music.frame',
  market: 'music.market',
  warning: 'music.warning',
  'worship-evening': 'music.worship_evening',
  decks: 'music.decks',
  danger: 'music.danger',
  compartments: 'music.compartments',
  mourning: 'music.mourning',
  coating: 'music.coating',
  'not-yet': 'music.not_yet',
  window: 'music.window',
  stores: 'music.stores',
  'finished-ark': 'music.finished_ark',
};

/**
 * The pieces that carry tension: danger alone, the one piece whose score is written as tension (`src/audio/music/danger.ts`).
 * Tension is no louder than the rest of the music (CONTRIBUTING section 4), so the import refuses an index in which such a
 * piece, after its gain, is louder than the median of the other pieces (`loudnessProblems` in music-index.ts). The
 * warning, mourning and not yet are not tension: the warning is speech over a walk, mourning is grief, and not yet is
 * written not to punish.
 */
export const TENSION_PIECES: readonly string[] = ['music.danger'];

/**
 * The one level offset the game applies to every recording, in decibels (`gain` in the index). One number for all
 * pieces keeps the album's own balance between them; it is chosen so that the symphonic pieces sit where the approved
 * synthesized building music sits, measured at the same point of the chain (the audition page's offline render, after
 * the music bus, the limiter and the volume): see the step's report for the measurement.
 */
export const GAIN_DB = 0;

/** A master's file name: two digits, a slug in lowercase words joined by `-`, and `.wav`; a loop cut ends in `.loop.wav`. */
export const MASTER_FILE = /^(\d{2})-([a-z0-9]+(?:-[a-z0-9]+)*)(\.loop)?\.wav$/;

/** The file of a piece in the output folder: its id without `music.` (`title_theme.aac`), and `.loop.aac` for a loop cut. */
export function fileOf(piece: string, loop = false): string {
  const name = piece.replace(/^music\./, '');
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`the piece id "${piece}" does not give a plain file name`);
  return `${name}${loop ? '.loop' : ''}.aac`;
}

export interface Track {
  /** The track's number, as in its file name (`01`). */
  readonly number: string;
  readonly slug: string;
  readonly piece: string;
  /** The master's file name. */
  readonly master: string;
  /** The loop cut's file name, if the folder has one. */
  readonly loop?: string;
}

/**
 * The tracks of a folder of masters, each with its piece. Fails, naming each, on a file that looks like a master and
 * is not named as one, on a track whose slug has no row, on a row whose track is missing (unless `only` limits the
 * import to some tracks), on two masters for one slug, and on a loop cut without its master.
 */
export function matchPieces(names: readonly string[], only?: readonly string[], table: Readonly<Record<string, string>> = PIECE_OF_SLUG): Track[] {
  const problems: string[] = [];
  const masters = new Map<string, { number: string; master: string; loop?: string }>();
  const loops = new Map<string, string>();
  for (const name of [...names].sort()) {
    if (!name.toLowerCase().endsWith('.wav')) continue;
    const match = MASTER_FILE.exec(name);
    if (!match) {
      problems.push(`${name}: not named NN-slug.wav (or NN-slug.loop.wav)`);
      continue;
    }
    const [, number = '', slug = '', loop] = match;
    if (loop) {
      loops.set(slug, name);
      continue;
    }
    const before = masters.get(slug);
    if (before) problems.push(`${name}: a second master for "${slug}" beside ${before.master}`);
    else masters.set(slug, { number, master: name });
  }
  for (const [slug, name] of loops) {
    const master = masters.get(slug);
    if (master) master.loop = name;
    else problems.push(`${name}: a loop cut without its master`);
  }
  const wanted = only === undefined ? undefined : new Set(only);
  for (const [slug, { number, master }] of masters) {
    if (wanted && !wanted.has(number)) continue;
    if (!Object.hasOwn(table, slug)) problems.push(`${master}: the track "${slug}" has no row in tools/music/pieces.ts`);
  }
  if (wanted) {
    const numbers = new Set([...masters.values()].map((one) => one.number));
    for (const number of wanted) if (!numbers.has(number)) problems.push(`--only ${number}: no master with that number`);
  } else {
    for (const slug of Object.keys(table)) if (!masters.has(slug)) problems.push(`the row "${slug}" (${table[slug]}) has no track: no NN-${slug}.wav among the masters`);
  }
  const pieces = new Map<string, string>();
  for (const [slug, piece] of Object.entries(table)) {
    const before = pieces.get(piece);
    if (before) problems.push(`the rows "${before}" and "${slug}" name the same piece ${piece}`);
    pieces.set(piece, slug);
  }
  if (problems.length > 0) throw new Error(`The masters do not match the table of pieces:\n  ${problems.join('\n  ')}`);
  return [...masters.entries()]
    .filter(([, { number }]) => !wanted || wanted.has(number))
    .map(([slug, { number, master, loop }]) => ({ number, slug, piece: table[slug] as string, master, ...(loop ? { loop } : {}) }))
    .sort((a, b) => a.number.localeCompare(b.number));
}
