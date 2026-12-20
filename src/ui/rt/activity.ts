/**
 * The symbol on a member's tile for what the member is doing now (decision 257). It is chosen from the very values that give the tile its
 * words: the same `doing` (`rtDoingKey`) and the same `role` (`rtRoleKey`), so that symbol and words cannot disagree, and nothing else
 * of the game's state is read. The words say what the symbol shows; the symbol is decoration (aria-hidden).
 *
 * Three groups, told apart first by shape and then by tone: no work (a member with no role: a dashed chip with a dash), waits (a member
 * with a role and nothing to do just now: an outlined chip with three dots) and works (a filled chip with the picture of the work). Where
 * the interface already has a picture for the same thing it is the same picture: the orders' pictures for the work, the arrow for a walk.
 */
import type { RtDoingId } from '../../sim/index.ts';

export type ActivityGroup = 'no_work' | 'waits' | 'works';

/** What a symbol can stand for: every doing except "idle", which is told apart by the role into "no_work" and "waits". */
export type ActivityId = Exclude<RtDoingId, 'idle'> | 'no_work' | 'waits';

/*
 * The names are plain strings here (this file is read by the tests of the simulation's project, which has no DOM): the roster hands them to
 * `glyph` and `rtGlyph`, whose types refuse a name that is not drawn.
 */
type GlyphName = 'back' | 'arrow' | 'haul' | 'fell' | 'hew' | 'join' | 'gather_tar' | 'boil_tar' | 'coat' | 'farm' | 'store' | 'warn';
type RtGlyphName = 'no_work' | 'waits' | 'worship' | 'rest' | 'talk' | 'comfort';

/** A picture of the turn-based screen's set (`play`) or of the real-time screen's own (`rt`). */
export type ActivityPicture = { readonly set: 'play'; readonly name: GlyphName } | { readonly set: 'rt'; readonly name: RtGlyphName };

const play = (name: GlyphName): ActivityPicture => ({ set: 'play', name });
const rt = (name: RtGlyphName): ActivityPicture => ({ set: 'rt', name });

/**
 * Every activity and its picture. Shared on purpose: the three kinds of walking to a place (work, pile, errand) are one arrow, since to
 * the player they are "on the way"; sowing, tending and reaping are one sprout, since they are "field work"; walking home and hurrying
 * home are one arrow back (the picture of "called home" on the tile's marks), the mark and the words say which.
 */
export const ACTIVITY_PICTURES: Readonly<Record<ActivityId, ActivityPicture>> = {
  no_work: rt('no_work'),
  waits: rt('waits'),
  walk_home: play('back'),
  hurry_home: play('back'),
  walk_to_work: play('arrow'),
  walk_to_pile: play('arrow'),
  walk_to_errand: play('arrow'),
  carry: play('haul'),
  fell: play('fell'),
  hew: play('hew'),
  join: play('join'),
  gather_tar: play('gather_tar'),
  boil_tar: play('boil_tar'),
  coat: play('coat'),
  sow: play('farm'),
  tend: play('farm'),
  reap: play('farm'),
  store: play('store'),
  warn: play('warn'),
  worship: rt('worship'),
  rest: rt('rest'),
  talk: rt('talk'),
  comfort: rt('comfort'),
};

/** The member's symbol, from the same two values the tile's words come from. */
export function activityOf(member: { readonly doing: RtDoingId; readonly role: unknown }): ActivityId {
  if (member.doing !== 'idle') return member.doing;
  return member.role === null ? 'no_work' : 'waits';
}

export const groupOf = (activity: ActivityId): ActivityGroup => (activity === 'no_work' ? 'no_work' : activity === 'waits' ? 'waits' : 'works');
