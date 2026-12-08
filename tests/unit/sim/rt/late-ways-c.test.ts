import { describeLate, WAY_PARTS, wayPart } from './late-recall.ts';

// The review of step 22b, point 2: part 3 of the members at places and on stretches of ways, on land partly unexplored.
describeLate(`a member at a place or on a way, part 3 of ${WAY_PARTS.length}`, () => wayPart(2), { cases: 5060, lost: 2468, fromSafe: 910, steppedIn: 40 });
