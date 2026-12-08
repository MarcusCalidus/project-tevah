import { describeLate, lineCases, linePart, LINE_PARTS, LINE_SEEDS } from './late-recall.ts';

// The review of step 22b, point 1: part 2 of LINE_PARTS of the lines a member walks across a zone that cross a region's border.
describeLate(`a member on a line inside a work zone, part 2 of ${LINE_PARTS}`, () => lineCases(linePart(1), LINE_SEEDS[1] as number), { cases: 4280, lost: 540, fromSafe: 2230, steppedIn: 348 });
