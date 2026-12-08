/**
 * The notices at the edge of the screen, each with something to do: an open alert with the members it names (each opens that member's
 * panel) and the call home; the part of the design that is needed; no skill in focus; the carried-over game; a refusal or a note after
 * an order; and the events of the season that pause nothing (a word of unity, a stage finished, tools worn, a response to a warning),
 * each to be read in full or dismissed. A notice says only what the view, the events or the controller tell (docs/rtwp-plan.md
 * section 6); the forecast of food is not in the view, so there is no notice for it yet.
 *
 * Kept by id: a notice that stays keeps its node, and only notices that came or went are added or taken out.
 */
import type { TickedEvent } from '../../app/rt-interface.ts';
import { t } from '../../i18n/index.ts';
import { memberKey, regionInKey, sectionKey } from '../../i18n/keys.ts';
import { rtEventTitleKey } from '../../i18n/rt-keys.ts';
import type { MemberId, RegionId, RtView } from '../../sim/index.ts';
import { button, h } from '../dom.ts';
import { glyph } from '../play/glyphs.ts';
import type { RtCtx } from './ctx.ts';
import { rtGlyph } from './glyphs.ts';
import { said, say } from './keys.ts';
import type { Said } from './keys.ts';
import { eventLine, isTextEvent } from './logic.ts';

/** Events told in a notice of their own: those that pause nothing and are not shown otherwise (an alert has its own notice). */
const EVENT_NOTICES: ReadonlySet<string> = new Set([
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

/** How many notices of events stand at once: the newest. */
const MAX_EVENT_NOTICES = 3;

export type NoticeAction =
  | { readonly kind: 'recall'; readonly region: RegionId }
  | { readonly kind: 'member'; readonly member: MemberId }
  | { readonly kind: 'read'; readonly event: TickedEvent }
  | { readonly kind: 'smith' }
  | { readonly kind: 'carried_pause' }
  | { readonly kind: 'dismiss' };

export interface NoticeModel {
  /** Stable while the notice stands. */
  readonly id: string;
  readonly kind: 'refusal' | 'note' | 'alert' | 'carried' | 'design' | 'focus' | 'event';
  readonly title: Said;
  readonly line: Said | null;
  /** The members an alert names, each a button to their panel. */
  readonly named: readonly MemberId[];
  readonly actions: readonly { readonly action: NoticeAction; readonly label: Said; readonly primary?: boolean; readonly pressed?: boolean }[];
}

/** Events kept for the notices: the newest, of the kinds told in a notice, not dismissed. */
export function eventNotices(events: readonly TickedEvent[], dismissed: ReadonlySet<string>): readonly TickedEvent[] {
  return events.filter((e) => EVENT_NOTICES.has(e.event.id) && !dismissed.has(eventNoticeId(e))).slice(-MAX_EVENT_NOTICES);
}

export const eventNoticeId = (e: TickedEvent): string => `event:${e.tick}:${e.event.id}:${JSON.stringify(e.event.params)}`;

export interface NoticeInputs {
  readonly view: RtView;
  readonly refusal: string | null;
  readonly note: Said | null;
  readonly carried: boolean;
  readonly carriedPause: boolean;
  readonly events: readonly TickedEvent[];
  readonly dismissed: ReadonlySet<string>;
}

export function noticeModels(input: NoticeInputs): readonly NoticeModel[] {
  const { view } = input;
  const list: NoticeModel[] = [];
  const dismiss = { action: { kind: 'dismiss' as const }, label: said('ui.hud.dismiss') };
  if (input.note) list.push({ id: 'note', kind: 'note', title: said('ui.order.warn'), line: input.note, named: [], actions: [dismiss] });
  for (const alert of view.alerts) {
    list.push({
      id: `alert:${alert.region}`,
      kind: 'alert',
      title: said('ui.rt.event.region_threatened'),
      line: said('ui.report.region_threatened', { region_in: said(regionInKey(alert.region)) }),
      named: alert.members,
      actions: alert.members.length > 0 ? [{ action: { kind: 'recall', region: alert.region }, label: said('ui.rt.notice.recall_all'), primary: true }] : [],
    });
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
      actions: [dismiss],
    });
  }
  if (view.focus === null && !view.complete && !input.dismissed.has('focus')) {
    list.push({ id: 'focus', kind: 'focus', title: said('ui.rt.notice.focus_title'), line: said('ui.hud.skill_none_line'), named: [], actions: [dismiss] });
  }
  for (const ticked of eventNotices(input.events, input.dismissed)) {
    const found = eventLine(ticked.event);
    if (!found) continue;
    const actions: NoticeModel['actions'][number][] = [];
    if (isTextEvent(ticked.event)) actions.push({ action: { kind: 'read', event: ticked }, label: said('ui.rt.notice.open_text') });
    if (ticked.event.id === 'tools_worn') actions.push({ action: { kind: 'smith' }, label: said('ui.rt.notice.tools_go') });
    actions.push(dismiss);
    list.push({ id: eventNoticeId(ticked), kind: 'event', title: said(rtEventTitleKey(ticked.event.id)), line: found.line, named: [], actions });
  }
  return list;
}

export interface Notices {
  readonly node: HTMLElement;
  update(input: NoticeInputs): void;
}

export function buildNotices(ctx: RtCtx, handle: (notice: NoticeModel, action: NoticeAction) => void): Notices {
  const box = h('section', 'rt-notices');
  box.setAttribute('aria-label', t('ui.hud.notices_label'));
  const refusal = button('', () => ctx.close(() => (ctx.ui.refusal = null)), { className: 'frame rt-notice rt-refusal', focus: 'notice:refusal' });
  refusal.hidden = true;
  const list = h('div', 'rt-notice-list');
  list.dataset['scroll'] = 'notices';
  box.append(refusal, list);
  const shown = new Map<string, { node: HTMLElement; key: string }>();

  function render(notice: NoticeModel): HTMLElement {
    const node = h('article', `frame rt-notice is-${notice.kind}`);
    node.dataset['notice'] = notice.id;
    const head = h('div', 'rt-notice-head');
    const icon = h('span', 'ico');
    icon.append(notice.kind === 'alert' ? rtGlyph('danger') : glyph(notice.kind === 'design' ? 'design' : notice.kind === 'focus' ? 'skills' : 'note'));
    head.append(icon, h('b', undefined, say(notice.title)));
    node.append(head);
    if (notice.line) node.append(h('p', 't', say(notice.line)));
    if (notice.named.length > 0) {
      const names = h('div', 'rt-named');
      names.setAttribute('role', 'group');
      names.setAttribute('aria-label', t('ui.rt.notice.named'));
      names.append(h('span', 'rt-named-label', t('ui.rt.notice.named')));
      for (const member of notice.named) {
        names.append(button(t(memberKey(member)), () => handle(notice, { kind: 'member', member }), { className: 'btn rt-named-member', focus: `notice:${notice.id}:${member}` }));
      }
      node.append(names);
    }
    if (notice.actions.length > 0) {
      const row = h('div', 'rt-notice-actions');
      for (const [index, entry] of notice.actions.entries()) {
        const options = { className: entry.primary ? 'btn btn-primary' : 'btn', focus: `notice:${notice.id}:${index}` };
        row.append(button(say(entry.label), () => handle(notice, entry.action), entry.pressed === undefined ? options : { ...options, pressed: entry.pressed }));
      }
      node.append(row);
    }
    return node;
  }

  function update(input: NoticeInputs): void {
    refusal.hidden = input.refusal === null;
    if (input.refusal !== null) {
      const text = `${t('ui.hud.notice_refused')}\n${input.refusal}`;
      if (refusal.dataset['text'] !== text) {
        refusal.dataset['text'] = text;
        refusal.replaceChildren(h('b', undefined, t('ui.hud.notice_refused')), h('span', 't', input.refusal), h('small', 'rt-notice-dismiss', t('ui.hud.dismiss')));
      }
    }
    const models = noticeModels(input);
    const keep = new Set(models.map((m) => m.id));
    for (const [id, entry] of shown) {
      if (!keep.has(id)) {
        entry.node.remove();
        shown.delete(id);
      }
    }
    let before: Node | null = list.firstChild;
    for (const model of models) {
      const key = JSON.stringify([model.title, model.line, model.named, model.actions.map((a) => [a.label, a.pressed])]);
      let entry = shown.get(model.id);
      if (!entry || entry.key !== key) {
        const node = render(model);
        // Keeps the focus on a notice whose words changed (the members it names).
        const focused = entry && document.activeElement instanceof HTMLElement && entry.node.contains(document.activeElement) ? document.activeElement.dataset['focus'] : undefined;
        if (entry) entry.node.replaceWith(node);
        entry = { node, key };
        shown.set(model.id, entry);
        if (focused) node.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
      }
      if (entry.node !== before) list.insertBefore(entry.node, before);
      before = entry.node.nextSibling;
    }
    box.hidden = models.length === 0 && input.refusal === null;
  }

  return { node: box, update };
}
