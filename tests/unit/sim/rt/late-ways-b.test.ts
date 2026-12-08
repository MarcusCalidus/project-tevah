import { describeLate, WAY_PARTS, wayPart } from './late-recall.ts';

// The review of step 22b, point 2: part 2 of the members at places and on stretches of ways, on land partly unexplored.
describeLate(`a member at a place or on a way, part 2 of ${WAY_PARTS.length}`, () => wayPart(1), { cases: 4610, lost: 2141, fromSafe: 920, steppedIn: 75 });
