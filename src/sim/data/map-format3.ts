/**
 * Section 2, saves: the terrain of the map that formats 1 to 3 of the saved game were played on,
 * before the ark's footprint (decision 79), one string per row from row 0, one character per
 * column: `.` plain, `f` field, `T` forest, `^` hill, `~` water, `=` ford, `t` tar pit,
 * `S` settlement, `H` home, `A` ark. The migration to format 4 reads it to re-seat an old campaign
 * on today's map (campaign.ts). It is a record and never changes.
 */
export const FORMAT3_TERRAIN_ROWS: readonly string[] = [
  '..^..^^^...^.....~TTTTT.',
  'T....^..^.^..^..~TTTTT..',
  'TT^^.^^.........~TTT..^.',
  '^T^^...^^.......~.TT....',
  'TT...^^..........=..^f..',
  'T.^^^^..........~...Sf..',
  'T^.^.^.f.........~......',
  'TTT...f.ff....^..=fS.^..',
  'T^TT^..f.HA.......~f.tt^',
  '^TT^...TT..f.....~.^.t.^',
  'TTTT^.TTTT......T.~T..^.',
  'TT..^^Tff..TT....~..ff^.',
  'TTT...^^^.......^=..^S..',
  '^T..........TT^.T~..^.^.',
  '.T...^^t^^.^.TTTTT~.^^..',
  '.^.^..tt.^...TTTTT~^TT^.',
];

/** The character of a forest hex in FORMAT3_TERRAIN_ROWS. */
export const FORMAT3_FOREST = 'T';
