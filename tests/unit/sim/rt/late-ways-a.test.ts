import { describeLate, WAY_PARTS, wayPart } from './late-recall.ts';

// The review of step 22b, point 2: part 1 of the members at places and on stretches of ways, on land partly unexplored.
describeLate(`a member at a place or on a way, part 1 of ${WAY_PARTS.length}`, () => wayPart(0), { cases: 5920, lost: 2564, fromSafe: 1330, steppedIn: 102 });
