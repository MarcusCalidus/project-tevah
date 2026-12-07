import type { Bar, Piece } from './score.ts';
import { bar } from './writing.ts';

/**
 * Not yet: a season did not turn out as commanded and is begun again. A little under half a minute for harp,
 * pipe and soft strings, played once under the message. It is plain and it does not punish: no drum, nothing
 * low and dark, no falling close.
 *
 * It is the main theme left unfinished. The pipe sets out with the theme's first bar; in the second, where the
 * theme climbs back to D, it sinks to A instead. It looks up once more and stays on D, the note the theme was
 * on its way through, over an open chord of G that is neither sad nor glad. Under that last note the harp
 * begins the theme again from its first note: the season can be tried again.
 *
 *   sets_out  bars 1-2   the pipe with the theme's first bar; the second sinks
 *   waits     bars 3-4   harp and strings for a bar, the pipe silent; then the pipe looks up
 *   again     bars 5-6   it stays on D over the open chord; the harp begins the theme again
 */
const BARS: readonly Bar[] = [
  bar('sets_out', { chord: 'Gm', bass: '[G2+D3+G3]:4', shape: 'walk', pipe: 'G4:1.5~ Bb4:.5~ D5:2', strings: ['[G3+D4]:4<'], level: { harp: 0.5, pipe: 0.62, strings: 0.3 } }),
  bar('sets_out', { chord: 'C', bass: 'C3:4', shape: 'walk', pipe: 'E5:1 D5:.5~ C5:.5~ A4:1.5 -:.5', strings: ['[C3+G3]:4'], level: { harp: 0.5, pipe: 0.6, strings: 0.32 } }),
  bar('waits', { chord: 'F', bass: 'F2:4', shape: 'walk', more: ['*0.8 -:2 C5:1 A4:1'], strings: ['[F3+C4]:4'], level: { harp: 0.5, strings: 0.3 } }),
  bar('waits', { chord: 'Dm', bass: 'D3:4', shape: 'walk', pipe: '-:1 A4:1~ D5:1.5 -:.5', strings: ['[D3+A3]:4'], level: { harp: 0.5, pipe: 0.54, strings: 0.32 } }),
  bar('again', { chord: 'C', bass: 'C3:4', shape: 'walk', pipe: 'E5:1~ D5:2 -:1', strings: ['[C3+G3]:4'], level: { harp: 0.5, pipe: 0.54, strings: 0.32 }, pace: 0.92 }),
  bar('again', { chord: 'Open', bass: '[G2+D3+G3]:4', shape: '*0.9 -:1 G4:1.5 Bb4:.5 D5:1', pipe: 'D5:3 -:1', strings: ['[G2+D3]:3 -:1', '*0.85 D4:3 -:1'], level: { harp: 0.5, pipe: 0.5, strings: 0.3 }, pace: 0.8 }),
];

export const NOT_YET: Piece = { id: 'music.not_yet', tempo: 66, meter: 4, bars: BARS, tail: 4, seed: 4099 };
