import { describeLate, lineCases, linePart, LINE_PARTS, LINE_SEEDS } from './late-recall.ts';

// The review of step 22b, point 1: part 1 of LINE_PARTS of the lines a member walks across a zone that cross a region's border.
describeLate(`a member on a line inside a work zone, part 1 of ${LINE_PARTS}`, () => lineCases(linePart(0), LINE_SEEDS[0] as number), { cases: 4230, lost: 586, fromSafe: 2170, steppedIn: 373 });
