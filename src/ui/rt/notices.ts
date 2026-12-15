/**
 * The notices at the edge of the screen, each with something to do: an open alert with the members it names (each opens that member's
 * panel) and the call home; the part of the design that is needed, or that must be corrected after a failure; no skill in focus; the
 * carried-over game; a refusal; and the events that pause nothing (a word of unity, a stage finished, tools worn, a response to a
 * warning), each to be read in full or dismissed; and, from step 29d, the food that will not last until the next harvest (what the view's
 * forecast says: `food.ts`; it pauses nothing and offers nothing to do). A notice says only what the view, the events or the controller tell
 * (docs/rtwp-plan.md section 6).
 *
 * A notice stays until the player dismisses it or it is no longer true (a region's state changed again, a set of tools is in another
 * condition). The column scrolls inside itself. Only beyond `MAX_PLAIN` notices of events do the oldest plain ones give way: never one
 * that holds the focus, never an alert, never one that asks for something (tools to be repaired).
 *
 * Kept by id: a notice that stays keeps its node, and only notices that came or went are added or taken out.
 */
import type { HeldFailure, TickedEvent } from '../../app/rt-interface.ts';
import { setWordsWhole } from '../text.ts';
import { getLanguage, t } from '../../i18n/index.ts';
import { memberKey, regionInKey, regionNameKey, resourceKey, seasonKey, sectionKey } from '../../i18n/keys.ts';
import { rtEventTitleKey } from '../../i18n/rt-keys.ts';
import type { MemberId, RegionId, RtView, SectionId, ToolSet } from '../../sim/index.ts';
import { button, h } from '../dom.ts';
import { glyph } from '../play/glyphs.ts';
import { stockIcon } from '../play/stock-icons.ts';
import type { RtCtx } from './ctx.ts';
import { rtGlyph } from './glyphs.ts';
import { said, say } from './keys.ts';
import type { Said } from './keys.ts';
import { foodLines, foodNotice } from './food.ts';
import { eventLine, isTextEvent } from './logic.ts';
import { watchMore } from './more.ts';

/** Events told in a notice of their own: those that pause nothing and are not shown otherwise (an alert has its own notice). */
export const EVENT_NOTICES: ReadonlySet<string> = new Set([
  'region_unsafe',
  'region_safe',
  'stage_finished',
  'skill_learned',
  'tools_worn',
  'tools_repaired',
  'tools_unpaid',
  'unity_word',
  'warn_response',
  'settlement_ridicule',
  'smith_offer',
  'warn_reminder',
  'disagreement_resolved',
  'worship',
]);

/** Beyond this many plain notices of events, the oldest give way. */
export const MAX_PLAIN = 8;

export type NoticeAction =
  | { readonly kind: 'recall'; readonly region: RegionId }
  | { readonly kind: 'member'; readonly member: MemberId }
  | { readonly kind: 'read'; readonly event: TickedEvent }
  | { readonly kind: 'smith'; readonly set: ToolSet }
  | { readonly kind: 'carried_pause' }
  | { readonly kind: 'open'; readonly screen: 'design' | 'skills'; readonly section?: SectionId }
  | { readonly kind: 'dismiss' };

export interface NoticeModel {
  /** Stable while the notice stands. */
  readonly id: string;
  readonly kind: 'alert' | 'carried' | 'design' | 'design_fix' | 'focus' | 'food' | 'event';
  readonly title: Said;
  readonly line: Said | null;
  /** A second line: for an alert, when the region turns unsafe, in the calendar's words (rules section 11: never a count, never a bar). */
  readonly window?: Said;
  /** A second line of the same notice (the food's crop line). */
  readonly second?: Said;
  /** The region an alert is about, by its name: the short copy in the side card on a phone names it in place of its line. */
  readonly region?: Said;
  /** The members an alert names, each a button to their panel. */
  readonly named: readonly MemberId[];
  readonly actions: readonly { readonly action: NoticeAction; readonly label: Said; readonly primary?: boolean; readonly pressed?: boolean }[];
}

export const eventNoticeId = (e: TickedEvent): string => `event:${e.tick}:${e.event.id}:${JSON.stringify(e.event.params)}`;

/** Whether what an event's notice says is still true in the view: a region's new state, a set of tools' condition, unity's word. */
function stillTrue(view: RtView, e: TickedEvent): boolean {
  const region = view.regions.find((r) => r.id === e.event.params['region']);
  switch (e.event.id) {
    case 'region_unsafe':
      return region?.status === 'unsafe';
    case 'region_safe':
      return region?.status === 'safe';
    case 'tools_worn':
      return view.tools[e.event.params['set'] as ToolSet] === e.event.params['condition'];
    case 'unity_word':
      return view.unity === e.event.params['word'];
    default:
      return true;
  }
}

/**
 * The kind of a text, for "only the newest unopened one of its kind stands": two texts are of one kind when the newer tells what the older
 * told, so that nothing is lost when the older gives way. A response to a warning is its settlement's (`hex`): another settlement's
 * response does not tell how this one answered. A peace made is its two couples' (`couple_a`, `couple_b`): another pair's does not tell
 * it. The yearly reminder, the ridicule of a season, the smith's offer (told once) and a worship evening's text are kinds of their own
 * (an evening's text replaced by the next evening's years later is the lead's reading, step 29a's fifth round).
 */
export function textKind(event: { readonly id: string; readonly params: Readonly<Record<string, unknown>> }): string {
  switch (event.id) {
    case 'warn_response':
      return `warn_response:${String(event.params['hex'])}`;
    case 'disagreement_resolved':
      return `disagreement_resolved:${String(event.params['couple_a'])}:${String(event.params['couple_b'])}`;
    default:
      return event.id;
  }
}

/**
 * Whether an event's notice holds its place whatever comes after it: one that asks the player for something (worn tools), and one that
 * carries a text the player has not opened yet (the lead's reading U60). It stays until it is opened or dismissed, or until a newer one
 * of its kind comes (`eventNotices`).
 */
const holds = (e: TickedEvent, opened: ReadonlySet<string>): boolean => e.event.id === 'tools_worn' || (isTextEvent(e.event) && !opened.has(eventNoticeId(e)));

/**
 * The events whose notices stand, in order: those of the kinds told in a notice that are not dismissed and still true; beyond `MAX_PLAIN`
 * plain ones, the oldest plain ones give way, except the one that holds the focus. `opened` holds the notices whose text was opened.
 */
export function eventNotices(
  view: RtView,
  events: readonly TickedEvent[],
  dismissed: ReadonlySet<string>,
  focused: string | null = null,
  opened: ReadonlySet<string> = new Set(),
): readonly TickedEvent[] {
  const told = events.filter((e) => EVENT_NOTICES.has(e.event.id) && !dismissed.has(eventNoticeId(e)) && stillTrue(view, e));
  // Of each kind of text (`textKind`: the yearly reminder, a settlement's response to a warning, the smith's offer, ...), only the newest
  // unopened notice stands: an older unopened one of the same kind gives way to it (the lead's reading, step 29a's fourth round).
  // Different kinds never push each other out. So the column holds at most `MAX_PLAIN` plain notices, one unopened text of each kind
  // (a response for each settlement warned, a peace for each pair of couples), up to two of worn tools (one for each set) and the one
  // with the focus.
  const newest = new Map<string, string>();
  for (const e of told) if (isTextEvent(e.event) && !opened.has(eventNoticeId(e))) newest.set(textKind(e.event), eventNoticeId(e));
  const standing = told.filter((e) => {
    const id = eventNoticeId(e);
    return !isTextEvent(e.event) || opened.has(id) || newest.get(textKind(e.event)) === id || id === focused;
  });
  let over = standing.filter((e) => !holds(e, opened)).length - MAX_PLAIN;
  return standing.filter((e) => {
    if (over <= 0 || holds(e, opened) || eventNoticeId(e) === focused) return true;
    over--;
    return false;
  });
}

export interface NoticeInputs {
  readonly view: RtView;
  readonly carried: boolean;
  readonly carriedPause: boolean;
  readonly events: readonly TickedEvent[];
  readonly dismissed: ReadonlySet<string>;
  /** The failure held, once the player has closed its panel by staying where the game went back to: its design section must be corrected. */
  readonly failureSeen: HeldFailure | null;
  /** The id of the notice that holds the focus, if one does. */
  readonly focused: string | null;
  /** The season in which the player dismissed the notice for food that will not last (`seasonId`), or null; none when left out. */
  readonly foodDismissed?: string | null;
  /** The notices whose text the player has opened; none when left out. */
  readonly opened?: ReadonlySet<string>;
  /** Whether the shell would show a screen now (step 29c): a button that opens one stands only while it would. All, when left out. */
  readonly opens?: (screen: 'design' | 'skills') => boolean;
}

export function noticeModels(input: NoticeInputs): readonly NoticeModel[] {
  const { view } = input;
  const list: NoticeModel[] = [];
  const dismiss = { action: { kind: 'dismiss' as const }, label: said('ui.hud.dismiss') };
  for (const alert of view.alerts) {
    list.push({
      id: `alert:${alert.region}`,
      kind: 'alert',
      title: said('ui.rt.event.region_threatened'),
      line: said('ui.report.region_threatened', { region_in: said(regionInKey(alert.region)) }),
      window: said('ui.rt.notice.unsafe_after', { season: said(seasonKey(alert.unsafeAfter.season)), year: alert.unsafeAfter.year }),
      region: said(regionNameKey(alert.region)),
      named: alert.members,
      actions: alert.members.length > 0 ? [{ action: { kind: 'recall', region: alert.region }, label: said('ui.rt.notice.recall_all'), primary: true }] : [],
    });
  }
  if (foodNotice(view, input.foodDismissed ?? null).stands) {
    // After the alerts and before what the design and the skills ask for (a fact about the food is seen first). A fact and nothing to do: the
    // two lines of the food's card, and the player's own way to put the notice away.
    const [line, second] = foodLines(view.food);
    list.push({ id: 'food_short', kind: 'food', title: said(resourceKey('larder')), line: line ?? null, ...(second ? { second } : {}), named: [], actions: [dismiss] });
  }
  const fix = input.failureSeen?.failure.id === 'design_mismatch' ? (input.failureSeen.failure.params['section'] as SectionId | undefined) : undefined;
  if (fix) {
    list.push({ id: `design_fix:${fix}`, kind: 'design_fix', title: said('ui.rt.notice.design_fix_title'), line: said('ui.rt.notice.design_fix_line', { section: said(sectionKey(fix)) }), named: [], actions: [{ action: { kind: 'open', screen: 'design', section: fix }, label: said('ui.rt.failure.to_design') }] });
  }
  if (input.carried) {
    list.push({
      id: 'carried',
      kind: 'carried',
      title: said('ui.rt.notice.carried_title'),
      line: said('ui.rt.notice.carried_line'),
      named: [],
      actions: [
        { action: { kind: 'carried_pause' }, label: said('ui.rt.notice.carried_pause'), pressed: input.carriedPause },
        { action: { kind: 'dismiss' }, label: said('ui.rt.notice.carried_ok'), primary: true },
      ],
    });
  }
  if (view.designNeeded !== null && !input.dismissed.has(`design:${view.designNeeded}`)) {
    list.push({
      id: `design:${view.designNeeded}`,
      kind: 'design',
      title: said('ui.rt.notice.design_title'),
      line: said('ui.plan.design_needed', { section: said(sectionKey(view.designNeeded)) }),
      named: [],
      actions: [{ action: { kind: 'open', screen: 'design', section: view.designNeeded }, label: said('ui.plan.open_design') }, dismiss],
    });
  }
  if (view.focus === null && !view.complete && !input.dismissed.has('focus')) {
    list.push({ id: 'focus', kind: 'focus', title: said('ui.rt.notice.focus_title'), line: said('ui.hud.skill_none_line'), named: [], actions: [{ action: { kind: 'open', screen: 'skills' }, label: said('ui.rt.notice.open_skills') }, dismiss] });
  }
  for (const ticked of eventNotices(view, input.events, input.dismissed, input.focused, input.opened)) {
    const found = eventLine(ticked.event);
    if (!found) continue;
    const actions: NoticeModel['actions'][number][] = [];
    if (isTextEvent(ticked.event)) actions.push({ action: { kind: 'read', event: ticked }, label: said('ui.rt.notice.open_text') });
    if (ticked.event.id === 'tools_worn') actions.push({ action: { kind: 'smith', set: ticked.event.params['set'] as ToolSet }, label: said('ui.rt.notice.tools_go') });
    actions.push(dismiss);
    // An event with no line of its own (the yearly reminder, the smith's offer) shows its heading once, and no second line.
    list.push({ id: eventNoticeId(ticked), kind: 'event', title: said(rtEventTitleKey(ticked.event.id)), line: found.titleOnly ? null : found.line, named: [], actions });
  }
  const opens = input.opens;
  return opens ? list.map((notice) => ({ ...notice, actions: notice.actions.filter(({ action }) => action.kind !== 'open' || opens(action.screen)) })) : list;
}

export interface Notices {
  readonly node: HTMLElement;
  /** The alerts that name members, for the side card on the layouts where it hides the notices (mid, narrow, phone). */
  readonly sideAlerts: HTMLElement;
  update(input: NoticeInputs, refusal: Said | null): void;
}

export function buildNotices(ctx: RtCtx, handle: (notice: NoticeModel, action: NoticeAction) => void): Notices {
  const box = h('section', 'rt-notices');
  box.setAttribute('aria-label', t('ui.hud.notices_label'));
  const refusal = button('', () => ctx.close(() => (ctx.ui.refusal = null)), { className: 'frame rt-notice rt-refusal', focus: 'notice:refusal' });
  refusal.hidden = true;
  const list = h('div', 'rt-notice-list');
  list.dataset['scroll'] = 'notices';
  box.append(refusal, list);
  // Where the column is cut at its lower edge, a soft fade says that it scrolls (more.ts).
  const more = watchMore(list);
  const sideAlerts = h('div', 'rt-side-alerts');
  sideAlerts.hidden = true;
  const shown = new Map<string, { node: HTMLElement; key: string }>();
  const shownSide = new Map<string, { node: HTMLElement; key: string }>();

  function render(notice: NoticeModel, prefix: string): HTMLElement {
    const node = h('article', `frame rt-notice is-${notice.kind}`);
    // The copy in the side card is a notice of its own name, so that each is found once.
    node.dataset['notice'] = prefix === 'notice:' ? notice.id : `side:${notice.id}`;
    const head = h('div', 'rt-notice-head');
    const icon = h('span', 'ico');
    icon.append(notice.kind === 'alert' ? rtGlyph('danger') : notice.kind === 'food' ? stockIcon('larder') : glyph(notice.kind === 'design' || notice.kind === 'design_fix' ? 'design' : notice.kind === 'focus' ? 'skills' : 'note'));
    head.append(icon, h('b', undefined, say(notice.title)));
    node.append(head);
    // A short line: a word with a hyphen inside it ("turn-based") stays whole.
    const line = (className: string, said: string): HTMLElement => {
      const p = h('p', className);
      setWordsWhole(p, said);
      return p;
    };
    if (notice.line) node.append(line('t', say(notice.line)));
    if (notice.window) node.append(line('t rt-notice-window', say(notice.window)));
    if (notice.second) node.append(line('t rt-notice-second', say(notice.second)));
    // Only the copy in the side card names the region apart; the style sheet shows it on a phone, where that copy is one short row.
    if (notice.region && prefix !== 'notice:') node.append(h('b', 'rt-notice-region', say(notice.region)));
    if (notice.named.length > 0) {
      const names = h('div', 'rt-named');
      names.setAttribute('role', 'group');
      names.setAttribute('aria-label', t('ui.rt.notice.named'));
      // From three names on, one column: two rows of buttons whose gaps line up would make a plus sign.
      names.dataset['many'] = String(notice.named.length >= 3);
      names.append(h('span', 'rt-named-label', t('ui.rt.notice.named')));
      for (const member of notice.named) {
        names.append(button(t(memberKey(member)), () => handle(notice, { kind: 'member', member }), { className: 'btn rt-named-member', focus: `${prefix}${notice.id}:${member}` }));
      }
      node.append(names);
    }
    if (notice.actions.length > 0) {
      const row = h('div', 'rt-notice-actions');
      for (const [index, entry] of notice.actions.entries()) {
        const options = { className: entry.primary ? 'btn btn-primary' : 'btn', focus: `${prefix}${notice.id}:${index}` };
        row.append(button(say(entry.label), () => handle(notice, entry.action), entry.pressed === undefined ? options : { ...options, pressed: entry.pressed }));
      }
      node.append(row);
    }
    return node;
  }

  /** Puts the notices into a host by id: a notice that stays keeps its node, one whose words changed is drawn again with the focus kept. */
  function reconcile(host: HTMLElement, shownHere: Map<string, { node: HTMLElement; key: string }>, models: readonly NoticeModel[], prefix: string): void {
    const keep = new Set(models.map((m) => m.id));
    for (const [id, entry] of shownHere) {
      if (!keep.has(id)) {
        entry.node.remove();
        shownHere.delete(id);
      }
    }
    let before: Node | null = host.firstChild;
    for (const model of models) {
      const key = JSON.stringify([getLanguage(), model.title, model.line, model.window, model.second, model.named, model.actions.map((a) => [a.label, a.pressed])]);
      let entry = shownHere.get(model.id);
      if (!entry || entry.key !== key) {
        const node = render(model, prefix);
        const focused = entry && document.activeElement instanceof HTMLElement && entry.node.contains(document.activeElement) ? document.activeElement.dataset['focus'] : undefined;
        if (entry) {
          // The node drawn again takes the old one's place, also as the place the next notice goes before.
          if (before === entry.node) before = node;
          entry.node.replaceWith(node);
        }
        entry = { node, key };
        shownHere.set(model.id, entry);
        if (focused) node.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
      }
      if (entry.node !== before) host.insertBefore(entry.node, before);
      before = entry.node.nextSibling;
    }
  }

  function update(input: NoticeInputs, refused: Said | null): void {
    refusal.hidden = refused === null;
    if (refused !== null) {
      const text = say(refused);
      if (refusal.dataset['text'] !== text) {
        refusal.dataset['text'] = text;
        refusal.replaceChildren(h('b', undefined, t('ui.hud.notice_refused')), h('span', 't', text), h('small', 'rt-notice-dismiss', t('ui.hud.dismiss')));
      }
    }
    const models = noticeModels(input);
    reconcile(list, shown, models, 'notice:');
    more.check();
    const named = models.filter((m) => m.kind === 'alert' && m.named.length > 0);
    reconcile(sideAlerts, shownSide, named, 'side-alert:');
    sideAlerts.hidden = named.length === 0;
    box.hidden = models.length === 0 && refused === null;
  }

  return { node: box, sideAlerts, update };
}
