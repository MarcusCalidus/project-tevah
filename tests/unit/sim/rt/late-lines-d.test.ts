import { describeLate, lineCases, linePart, LINE_PARTS, LINE_SEEDS } from './late-recall.ts';

// The review of step 22b, point 1: part 4 of LINE_PARTS of the lines a member walks across a zone that cross a region's border.
describeLate(`a member on a line inside a work zone, part 4 of ${LINE_PARTS}`, () => lineCases(linePart(3), LINE_SEEDS[3] as number), { cases: 4460, lost: 575, fromSafe: 2380, steppedIn: 371 });
