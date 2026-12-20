/**
 * A member's panel: what the member is doing now (with the errand's progress and why it waits, and the marks in words), the call home
 * while an open alert names the member, every role (the controller's `checkRole` says which can be given and why not, in words), the
 * work zone chosen from the places that fit, the three direct orders with their places, and talking a disagreement through and
 * comforting one another where the view offers them. The controller decides; the panel only asks it and says its answer.
 *
 * The panel is built when what it shows changed (another member, a list opened, a role or a zone given, newly explored land); while time
 * runs only its live lines change, and the places' and roles' refusals are asked again now and then (not on every tick).
 *
 * What a season of a role brings (step 29d, `brings.ts`): under what the member does now, the lines of the role they have, from the view
 * (every tick; a line is written only when its words changed). In the list of roles and in the list of places each row says what a season of
 * that work would bring for this member, as the controller's `outlook` answers (asked again with the refusals, not on every tick). Every row
 * has the same parts and no row is sorted, marked or named above another.
 */
import type { RtControllerAction } from '../../app/rt-interface.ts';
import { t } from '../../i18n/index.ts';
import { memberKey, regionInKey, toolConditionKey, toolSetKey } from '../../i18n/keys.ts';
import { rtOrderKindKey, rtOrderRefusalKey, rtOrderStageKey, rtOrderWaitKey, rtRoleHintKey, rtRoleKey, rtRoleOwnTasks, rtRoleRefusalKey } from '../../i18n/rt-keys.ts';
import { rt, TOOL_SETS } from '../../sim/index.ts';
import type { MemberId, RegionId, RtOrder, RtPoint, RtRoleId, RtView, RtViewMember, ToolSet } from '../../sim/index.ts';
import { button, h } from '../dom.ts';
import { tileFace } from '../play/parts.ts';
import { bringsModel } from './brings.ts';
import { inFrames } from './budget.ts';
import type { Job } from './budget.ts';
import type { BringsModel } from './brings.ts';
import { renderBrings } from './brings-view.ts';
import type { OrderChoice, Question, RtCtx, SideList } from './ctx.ts';
import { said, say } from './keys.ts';
import type { Said } from './keys.ts';
import { alertsNaming, doingLine, tileModel, whyLine } from './logic.ts';
import { explorePlaces, listHeading, roleHasZone, settlementPlaces, workLine, zoneOptional, zonePlaces } from './places.ts';
import type { Place } from './places.ts';
import type { Live, SideContent } from './side.ts';
import { setText } from './strip.ts';

/** How often, in ticks, the refusals of a list are asked again while time runs (they change with the regions and the ways). */
const RECHECK_TICKS = 30;

const ORDERS: readonly OrderChoice[] = ['explore', 'warn', 'visit_smith'];

/** What the side card's key is made of for a member's panel: it is rebuilt when one of these changed. */
export function memberPanelKey(ctx: RtCtx, view: RtView, member: MemberId, list: SideList | null): string {
  const m = view.members.find((x) => x.id === member);
  if (!m) return `member:${member}:gone`;
  const zone = m.zone ? `${m.zone.x},${m.zone.y}` : '-';
  const order = m.order ? `${m.order.kind}:${m.order.settlement ?? '-'}` : '-';
  const explored = list ? view.explored.reduce((sum, x) => sum + x, 0) : 0;
  return `member:${member}|${JSON.stringify(list)}|${m.role ?? '-'}|${zone}|${order}|${explored}|${ctx.map.canPick ? 1 : 0}`;
}

/** What the controller's check of a choice says before it is taken: the regions under threat that the player's yes is asked for, and
 * whether several would go to warn with the family not prepared (decision 64). */
export interface Ask {
  readonly regions: readonly RegionId[];
  readonly warners: boolean;
}

/** The question before an action, or null where nothing is to be asked: a line for each region under threat, the several warners. */
export function questionFor(member: MemberId, ask: Ask, action: RtControllerAction): Question | null {
  if (ask.regions.length === 0 && !ask.warners) return null;
  const who = said(memberKey(member));
  const lines: Said[] = ask.regions.map((region) => said('ui.rt.confirm.region_under_threat', { region_in: said(regionInKey(region)) }));
  if (ask.regions.length > 0) lines.push(said('ui.rt.confirm.only_with_yes'));
  if (ask.warners) lines.push(said('ui.forecast.several_warn_unprepared'));
  lines.push(said(ask.regions.length > 0 ? 'ui.rt.confirm.send_there' : 'ui.rt.confirm.send', { member: who }));
  // The yes for land under threat goes with the action (rules section 6); the several warners need no yes of the controller.
  return { lines, yes: said('ui.rt.confirm.yes', { member: who }), action: ask.regions.length > 0 ? ({ ...action, confirmed: true } as RtControllerAction) : action };
}

/**
 * Asks first where the check says so; otherwise sends the action at once, without the yes. `askNow` asks the simulation what is to be
 * asked: now, and again when Yes is pressed. `after` runs once the action was taken.
 */
function askOrSend(ctx: RtCtx, member: MemberId, askNow: () => Ask, action: RtControllerAction, after: () => void): void {
  const again = (): Question | null => questionFor(member, askNow(), action);
  const question = again();
  if (question) {
    ctx.open(() => (ctx.ui.question = { ...question, after, again, plain: action }));
    return;
  }
  void ctx.act(action).then((ok) => {
    if (ok) after();
  });
}

/** What the controller's check asks for, from a check (null or refused: nothing; the refusal comes when the action is sent). */
const askOf = (check: { readonly ok: true; readonly consentFor: readonly RegionId[]; readonly notes: readonly string[] } | { readonly ok: false } | null): Ask =>
  check?.ok ? { regions: check.consentFor, warners: check.notes.includes('several_warners') } : NOTHING_TO_ASK;

const NOTHING_TO_ASK: Ask = { regions: [], warners: false };

export function buildMemberPanel(ctx: RtCtx, view: RtView, member: MemberId, list: SideList | null): SideContent | null {
  const m = view.members.find((x) => x.id === member);
  if (!m) return null;
  const name = t(memberKey(member));
  const live: Live[] = [];
  const nodes: Node[] = [];

  const head = h('div', 'frame-head rt-side-head rt-member-head');
  const face = h('span', 'rt-face rt-face-small');
  face.append(tileFace(member));
  const title = h('h2', 'hud-h', name);
  title.tabIndex = -1;
  title.dataset['focus'] = 'side-title';
  const close = button(t('ui.rt.panel.close'), () => ctx.close(() => (ctx.ui.side = null)), { className: 'btn rt-close', focus: 'side-close' });
  head.append(face, title, close);
  // "Show on the map" (decision 258): in the head with the name and the portrait, in every state of the panel, right after the close button
  // in the Tab order (the panel's first control stays the close button); one press moves the view once. It stands under the name, or at the
  // end of the head's one row where the card is wide enough and on the landscape phone (rt.css), never in the body that scrolls.
  if (ctx.showMember) head.append(button(t('ui.rt.member.show_on_map'), () => ctx.showMember?.(member), { className: 'btn rt-show-on-map', focus: 'member-show' }));
  nodes.push(head);

  const body = h('div', 'rt-side-body');
  body.dataset['scroll'] = `member:${member}:${list ? list.kind : 'main'}`;
  nodes.push(body);

  if (list) {
    buildList(ctx, view, m, list, body, live);
    return { nodes, live, label: t('ui.rt.member.label', { member: name }) };
  }

  // ---- Now: what the member is doing, the errand, the marks in words, the call home.
  const now = section(t('ui.rt.member.now'));
  const doing = h('p', 'rt-now-doing');
  const reason = h('p', 'rt-now-why');
  const order = h('p', 'rt-now-order');
  const wait = h('p', 'rt-now-wait');
  const marks = h('ul', 'rt-now-marks');
  const recall = button(t('ui.rt.member.recall', { member: name }), () => void ctx.act({ type: 'recall', members: [member] }), { className: 'btn btn-primary rt-recall', focus: 'member-recall' });
  const callOff = button(t('ui.rt.order.call_off'), () => void ctx.act({ type: 'order', member, order: null }), { className: 'btn rt-call-off', focus: 'member-call-off' });
  // What a season of the role they have brings, at the present pace: only for a member who has a role (a role is given by a rebuilt panel).
  const nowBrings = h('div', 'rt-now-brings');
  const nowBringsBox = h('div', 'rt-brings rt-brings-now');
  nowBringsBox.dataset['slot'] = 'role-yield';
  nowBrings.append(h('p', 'rt-brings-title', t('ui.rt.brings.title')), nowBringsBox);
  nowBrings.hidden = m.role === null;
  now.body.append(doing, reason, order, wait, marks, nowBrings, recall, callOff);
  body.append(now.root);
  live.push((v) => {
    const me = v.members.find((x) => x.id === member);
    if (!me) return;
    setText(doing, say(doingLine(me)));
    const because = whyLine(me);
    reason.hidden = because === null;
    setText(reason, because ? say(because) : '');
    const line = orderLine(me);
    order.hidden = line === null;
    setText(order, line ? say(line) : '');
    wait.hidden = me.order?.waits == null;
    setText(wait, me.order?.waits ? t(rtOrderWaitKey(me.order.waits)) : '');
    callOff.hidden = me.order === null;
    const words = tileModel(me, v).marks.map((mark) => say(mark.line));
    if (words.join('\n') !== [...marks.children].map((li) => li.textContent).join('\n')) marks.replaceChildren(...words.map((word) => h('li', undefined, word)));
    marks.hidden = words.length === 0;
    recall.hidden = alertsNaming(v, member).length === 0 || me.recalled;
    nowBrings.hidden = me.role === null;
    renderBrings(nowBringsBox, me.role === null ? null : bringsModel(me.brings, rtRoleOwnTasks(me.role)));
  });

  // ---- Work: every role, then where the member works.
  const work = section(t('ui.rt.member.work'));
  const roles = h('div', 'rt-choices');
  const roleRows = new Map<RtRoleId | null, { node: HTMLButtonElement; note: HTMLElement; brings: HTMLElement | null }>();
  for (const role of [...rt.ROLES, null] as const) {
    const row = choice(t(rtRoleKey(role)), t(rtRoleHintKey(role)), () => chooseRole(role), `role:${role ?? 'none'}`, role !== null);
    row.node.setAttribute('aria-pressed', String(m.role === role));
    roleRows.set(role, row);
    roles.append(row.node);
  }
  // What a season of each role would bring for this member is the simulation's to tell (`controller.outlook`); the note says for what it is.
  const paceNote = h('p', 'rt-brings-note', t('ui.rt.brings.pace_note'));
  paceNote.hidden = true;
  work.body.append(paceNote, roles);
  body.append(work.root);

  function chooseRole(role: RtRoleId | null): void {
    if (role !== null && roleHasZone(role) && (!zoneOptional(role) || m?.role === role)) {
      ctx.open(() => (ctx.ui.side = { kind: 'member', member, list: { kind: 'role', role } }));
      return;
    }
    askOrSend(ctx, member, () => NOTHING_TO_ASK, { type: 'set_role', member, role, zone: null }, () => undefined);
  }

  // The note stands only while some row really shows lines (a row whose box is hidden says nothing it could be a note to).
  const showNote = (): void => {
    paceNote.hidden = ![...roleRows.values()].some((row) => row.brings !== null && !row.brings.hidden);
  };
  let checkedAt = -Infinity;
  const recheckRoles = (v: RtView, full: boolean): void => {
    if (!full && Math.abs(v.tick - checkedAt) < RECHECK_TICKS) return;
    checkedAt = v.tick;
    const me = v.members.find((x) => x.id === member);
    const jobs: Job[] = [];
    for (const [role, row] of roleRows) {
      const check = ctx.host.checkRole(member, role, null);
      // A role that works in a zone is asked without one: "a zone is needed" is no refusal of the role, the list asks for the place.
      const refused = check && !check.ok && check.reason !== 'zone_needed' && check.reason !== 'zone_empty' ? check.reason : null;
      row.node.setAttribute('aria-disabled', String(refused !== null && me?.role !== role));
      setText(row.note, refused !== null && me?.role !== role ? t(rtRoleRefusalKey(refused)) : t(rtRoleHintKey(role)));
      row.node.classList.toggle('is-refused', refused !== null && me?.role !== role);
      // The roles that need a place say what they bring in the list of places; the others, here, as the controller would answer if the role were given.
      const brings = row.brings;
      if (role !== null && brings && me?.role !== role) {
        jobs.push({
          alive: () => row.node.isConnected,
          run: () => {
            renderBrings(brings, outlookFor(ctx, member, role, null));
            showNote();
          },
        });
      }
    }
    // Each answer costs the simulation a little: a few rows at once, the rest in the frames that follow (budget.ts).
    inFrames(roleRows, jobs);
    showNote();
  };
  live.push(recheckRoles);
  // The role the member has: its row says the same as the lines under what they do now, from the view, on every tick.
  live.push((v) => {
    const me = v.members.find((x) => x.id === member);
    const row = me?.role ? roleRows.get(me.role) : undefined;
    if (me?.role && row?.brings) {
      renderBrings(row.brings, bringsModel(me.brings, rtRoleOwnTasks(me.role)));
      showNote();
    }
  });

  if (m.role !== null) {
    const where = section(t('ui.rt.member.where'));
    where.body.append(h('p', 'rt-works-at', say(workLine(m.role, m.zone))));
    if (roleHasZone(m.role)) {
      const role = m.role;
      where.body.append(
        button(t(m.zone ? 'ui.rt.member.change_place' : 'ui.rt.member.choose_place'), () => ctx.open(() => (ctx.ui.side = { kind: 'member', member, list: { kind: 'role', role } })), {
          className: 'btn rt-open-list',
          focus: 'member-place',
        }),
      );
    }
    body.append(where.root);
  }

  // ---- Errands: the three direct orders.
  const errands = section(t('ui.rt.member.errands'));
  const orderList = h('div', 'rt-choices');
  for (const kind of ORDERS) {
    const row = choice(t(rtOrderKindKey(kind)), '', () => ctx.open(() => (ctx.ui.side = { kind: 'member', member, list: { kind: 'order', order: kind, sets: [...TOOL_SETS] } })), `order:${kind}`);
    row.note.hidden = true;
    orderList.append(row.node);
  }
  errands.body.append(orderList);
  body.append(errands.root);

  // ---- Talking a disagreement through, comforting one another: where the view offers them.
  const together = h('div', 'rt-together');
  const talk = button(t('ui.plan.talk'), () => void ctx.act({ type: 'talk' }), { className: 'btn rt-talk', focus: 'member-talk' });
  const comfort = button(t('ui.plan.comfort'), () => void ctx.act({ type: 'comfort' }), { className: 'btn rt-comfort', focus: 'member-comfort' });
  // Decision 204: what the stay of comforting one another would keep the family from, directly above its button (stay.ts).
  const comfortStay = ctx.stay?.line('comfort', [comfort]);
  together.append(talk, ...(comfortStay ? [comfortStay] : []), comfort);
  body.append(together);
  live.push((v) => {
    talk.hidden = !v.talkPossible;
    comfort.hidden = !v.comfortPossible;
    together.hidden = talk.hidden && comfort.hidden;
  });

  /*
   * On the landscape phone the card is low: opened, it starts at the work's choices (step 32b), so that at least two of them are in view, as
   * the turn page kept two orders in view. What the Now section says stands on the member's tile beside it, which is brought into view;
   * where the Now section offers something to do (the call home, calling an errand off), it stays at the top.
   */
  const opened = (): void => {
    if (ctx.layout() !== 'phone' || !recall.hidden || !callOff.hidden || typeof body.getBoundingClientRect !== 'function') return;
    body.scrollTop += work.root.getBoundingClientRect().top - body.getBoundingClientRect().top;
    const tile = body.closest('.rt-play')?.querySelector<HTMLElement>(`.rt-member[data-member="${member}"]`);
    tile?.scrollIntoView?.({ block: 'nearest' });
  };

  return { nodes, live, label: t('ui.rt.member.label', { member: name }), opened };
}

/** A section of the panel with its heading. */
function section(heading: string): { root: HTMLElement; body: HTMLElement } {
  const root = h('section', 'rt-section');
  root.append(h('h3', 'rt-section-h', heading));
  const body = h('div', 'rt-section-body');
  root.append(body);
  return { root, body };
}

/** One row of a list of choices: its word, and a line under it (a hint, or why it cannot be chosen). One column: no gaps meet. */
function choice(word: string, note: string, onClick: () => void, focus: string, withBrings = false): { node: HTMLButtonElement; note: HTMLElement; brings: HTMLElement | null } {
  const node = button('', onClick, { className: 'btn rt-choice', focus });
  const line = h('small', 'rt-choice-note', note);
  node.append(h('b', 'rt-choice-word', word), ' ', line, ' ');
  // What a season of this work would bring: the same parts in every row, empty (and hidden) where the controller gives no answer.
  let brings: HTMLElement | null = null;
  if (withBrings) {
    brings = h('span', 'rt-brings rt-choice-brings');
    renderBrings(brings, null);
    node.append(brings);
  }
  return { node, note: line, brings };
}

/** What a season of `role` with `zone` would bring the member, as the controller says (null: refused, or no answer). */
function outlookFor(ctx: RtCtx, member: MemberId, role: RtRoleId, zone: RtPoint | null): BringsModel | null {
  const result = ctx.host.outlook(member, role, zone);
  return result?.ok ? bringsModel(result.outlook, rtRoleOwnTasks(role)) : null;
}

/** The errand and where it stands (why it waits is a line of its own). */
function orderLine(member: RtViewMember): Said | null {
  const order = member.order;
  return order ? said('ui.rt.order.line', { order: said(rtOrderKindKey(order.kind)), stage: said(rtOrderStageKey(order.stage)) }) : null;
}

/** The list of places for a role's zone or for an order. */
function buildList(ctx: RtCtx, view: RtView, m: RtViewMember, list: SideList, body: HTMLElement, live: Live[]): void {
  const member = m.id;
  const back = button(t('ui.rt.member.back'), () => ctx.close(() => (ctx.ui.side = { kind: 'member', member, list: null })), { className: 'btn rt-back', focus: 'list-back' });
  body.append(back);
  const title = h('h3', 'rt-section-h', say(listHeading(list)));
  title.tabIndex = -1;
  title.dataset['focus'] = 'list-title';
  body.append(title);

  if (list.kind === 'order' && list.order === 'visit_smith') {
    const sets = h('div', 'rt-sets');
    sets.setAttribute('role', 'group');
    sets.setAttribute('aria-label', t('ui.rt.member.sets_label'));
    const options: readonly (readonly ToolSet[])[] = [...TOOL_SETS.map((set) => [set] as const), [...TOOL_SETS]];
    for (const option of options) {
      const label = option.length === 1 && option[0] ? t(toolSetKey(option[0])) : t('ui.rt.member.both_sets');
      const pressed = option.length === list.sets.length && option.every((set) => list.sets.includes(set));
      const pick = (): void => {
        ctx.ui.side = { kind: 'member', member, list: { ...list, sets: [...option] } };
        ctx.refresh();
      };
      sets.append(button(label, pick, { className: 'btn rt-set', focus: `set:${option.join('-')}`, pressed }));
    }
    body.append(sets);
    const state = h('ul', 'rt-tool-state');
    for (const set of TOOL_SETS) state.append(h('li', undefined, t('ui.rt.member.tool_state', { set: t(toolSetKey(set)), condition: t(toolConditionKey(view.tools[set])) })));
    body.append(state);
  }

  const places: readonly (Place & { readonly order?: RtOrder })[] =
    list.kind === 'role'
      ? zonePlaces(view, list.role)
      : list.order === 'explore'
        ? explorePlaces(view).map((place) => ({ ...place, order: place.point ? { kind: 'explore' as const, x: place.point.x, y: place.point.y } : undefined }))
        : settlementPlaces(view, list.order === 'visit_smith').map((place) => ({
            ...place,
            order: list.order === 'warn' ? { kind: 'warn' as const, settlement: place.settlement } : { kind: 'visit_smith' as const, settlement: place.settlement, sets: list.sets },
          }));

  // On the map (step 29b): where the list takes a point (a role's zone, exploring); a settlement is chosen from the list. While the
  // place is being chosen, a line says how (`hint`), and the zone and the aim show where the list's entry or the keyboard aims.
  const marks = listMarks(ctx, m, list);
  marks.rest();
  if (ctx.map.canPick && (list.kind === 'role' || list.order === 'explore')) {
    // The way with the arrow keys is told only where a keyboard can be expected (`keyboardLikely`); it works everywhere.
    const how = t('ui.plan.picking', { member: t(memberKey(member)) });
    const hint = h('p', 'rt-pick-hint', keyboardLikely() ? `${how} ${t('ui.rt.pick.keys')}` : how);
    hint.hidden = true;
    body.append(
      button(t('ui.plan.choose_on_map'), () => void pickOnMap(ctx, m, list, hint, marks), { className: 'btn rt-pick', focus: 'list-pick' }),
      hint,
    );
  }

  const choices = h('div', 'rt-choices rt-places');
  const rows: { place: (typeof places)[number]; node: HTMLButtonElement; note: HTMLElement; brings: HTMLElement | null }[] = [];
  // For a role's places each row also says what a season there would bring for the member; the note says for what the amounts are.
  const paceNote = h('p', 'rt-brings-note', t('ui.rt.brings.pace_note'));
  paceNote.hidden = true;
  if (list.kind === 'role') body.append(paceNote);
  for (const place of places) {
    const row = choice(say(place.label), '', () => choosePlace(place), `place:${place.id}`, list.kind === 'role');
    rows.push({ place, ...row });
    choices.append(row.node);
    // An entry that has the focus or is pointed at shows on the map where it aims (the settlement's own point for an errand).
    const at = place.point ?? ('settlement' in place && typeof place.settlement === 'number' ? rt.centreOf(place.settlement) : null);
    if (at) {
      row.node.addEventListener('focus', () => marks.aim(at));
      row.node.addEventListener('pointerenter', () => marks.aim(at));
      row.node.addEventListener('blur', () => marks.rest());
      row.node.addEventListener('pointerleave', () => marks.rest());
    }
  }
  if (places.length === 0) body.append(h('p', 'rt-none', t('ui.rt.member.places_none')));
  body.append(choices);

  /** What the controller says of a place now: null when it can be chosen, else why not; and what is to be asked before it is taken. */
  function checkOf(place: (typeof places)[number]): { refused: string | null; ask: Ask } {
    // The regions the player's yes is given for are the controller's to name (`consentFor`); the question names exactly those.
    if (list.kind === 'role') {
      const check = ctx.host.checkRole(member, list.role, place.point);
      return { refused: check && !check.ok ? t(rtRoleRefusalKey(check.reason)) : null, ask: askOf(check) };
    }
    if (!place.order) return { refused: null, ask: NOTHING_TO_ASK };
    const check = ctx.host.checkOrder(member, place.order);
    return { refused: check && !check.ok ? t(rtOrderRefusalKey(check.reason)) : null, ask: askOf(check) };
  }

  function choosePlace(place: (typeof places)[number]): void {
    const done = (): void => ctx.close(() => (ctx.ui.side = { kind: 'member', member, list: null }));
    if (list.kind === 'role') {
      const action: RtControllerAction =
        m.role === list.role ? { type: 'set_zone', member, zone: place.point } : { type: 'set_role', member, role: list.role, zone: place.point };
      askOrSend(ctx, member, () => checkOf(place).ask, action, done);
    } else if (place.order) {
      askOrSend(ctx, member, () => checkOf(place).ask, { type: 'order', member, order: place.order }, done);
    }
  }

  // Asked again on every change but time (a refusal must not go stale while the game is paused), and now and then while time runs.
  let checkedAt = -Infinity;
  live.push((v, full) => {
    if (!full && Math.abs(v.tick - checkedAt) < RECHECK_TICKS) return;
    checkedAt = v.tick;
    const jobs: Job[] = [];
    for (const row of rows) {
      const found = checkOf(row.place);
      row.node.setAttribute('aria-disabled', String(found.refused !== null));
      row.node.classList.toggle('is-refused', found.refused !== null);
      row.note.hidden = found.refused === null;
      setText(row.note, found.refused ?? '');
      const brings = row.brings;
      if (!brings || list.kind !== 'role') continue;
      // What a season there would bring, from the top row down: a few rows at once, the rest in the frames that follow (budget.ts).
      const role = list.role;
      if (found.refused !== null) renderBrings(brings, null);
      else {
        jobs.push({
          alive: () => row.node.isConnected,
          run: () => {
            renderBrings(brings, outlookFor(ctx, member, role, row.place.point));
            paceNote.hidden = !rows.some((each) => each.brings !== null && !each.brings.hidden);
          },
        });
      }
    }
    inFrames(rows, jobs);
    paceNote.hidden = !rows.some((row) => row.brings !== null && !row.brings.hidden);
  });
}

/** The marks of a list on the map (decision 176): the aim's diamond where an entry or a point aims, and for a role its zone's outline. */
interface ListMarks {
  /** Aims at a point: the diamond there, and for a role the zone it would take in. */
  aim(point: RtPoint): void;
  /** Nothing aimed at: for a role, the zone the member works now (where it is this role's), else nothing. */
  rest(): void;
}

function listMarks(ctx: RtCtx, m: RtViewMember, list: SideList): ListMarks {
  return {
    aim: (point) => {
      ctx.map.markAim(point);
      if (list.kind === 'role') ctx.map.markZone({ point, role: list.role });
    },
    rest: () => {
      ctx.map.markAim(null);
      ctx.map.markZone(list.kind === 'role' && m.role === list.role && m.zone ? { point: m.zone, role: list.role } : null);
    },
  };
}

/**
 * Whether a keyboard can be expected: not where the main pointer is a finger that cannot hover, the interface's own test for touch
 * (`(pointer: coarse) and (hover: none)`, src/app/style.css), unless a fine pointer is at hand as well (`(any-pointer: fine)`: a tablet
 * with a trackpad, which comes with a keyboard). Where it cannot be asked, a keyboard is expected.
 */
function keyboardLikely(): boolean {
  if (typeof matchMedia !== 'function') return true;
  return !matchMedia('(pointer: coarse) and (hover: none)').matches || matchMedia('(any-pointer: fine)').matches;
}

/** What the simulation's check answers for a point being aimed at from the keyboard, in words: it fits (and where a yes is asked), or why not. */
function aimedLine(ctx: RtCtx, member: MemberId, list: SideList, point: RtPoint): string {
  const check = list.kind === 'role' ? ctx.host.checkRole(member, list.role, point) : ctx.host.checkOrder(member, { kind: 'explore', x: point.x, y: point.y });
  if (!check) return '';
  if (!check.ok) return t(list.kind === 'role' ? rtRoleRefusalKey(check.reason as Parameters<typeof rtRoleRefusalKey>[0]) : rtOrderRefusalKey(check.reason as Parameters<typeof rtOrderRefusalKey>[0]));
  const threat = check.consentFor.map((region) => t('ui.rt.confirm.region_under_threat', { region_in: t(regionInKey(region)) }));
  return [t('ui.rt.pick.fits'), ...threat].join(' ');
}

/** The place picked on the map, when the map can pick (step 29b): sent as the list's choice would be. */
async function pickOnMap(ctx: RtCtx, m: RtViewMember, list: SideList, hint: HTMLElement, marks: ListMarks): Promise<void> {
  const member = m.id;
  hint.hidden = false;
  ctx.announce?.(hint.textContent ?? '');
  // The check's answer is said when it changes (it fits, or another reason not to), not on every step that keeps it.
  let said: string | null = null;
  const point = await ctx.map.pickPoint({
    aimed: (at) => {
      const line = aimedLine(ctx, member, list, at);
      if (line === said) return;
      said = line;
      if (line) ctx.announce?.(line);
    },
  });
  hint.hidden = true;
  if (!point) return;
  // A pick that comes after its list has closed (another tile, the drawer, a notice) gives nothing (the screen also ends the picking).
  const side = ctx.ui.side;
  if (side?.kind !== 'member' || side.member !== member || JSON.stringify(side.list) !== JSON.stringify(list)) return;
  const back = (): void => ctx.close(() => (ctx.ui.side = { kind: 'member', member, list: null }));
  // The point stays marked while its question stands or its refusal is said.
  marks.aim(point);
  if (list.kind === 'role') {
    const action: RtControllerAction = m.role === list.role ? { type: 'set_zone', member, zone: point } : { type: 'set_role', member, role: list.role, zone: point };
    askOrSend(ctx, member, () => askOf(ctx.host.checkRole(member, list.role, point)), action, back);
    return;
  }
  // Only exploring takes a point; a settlement is chosen from the list.
  if (list.order !== 'explore') return;
  const order: RtOrder = { kind: 'explore', x: point.x, y: point.y };
  askOrSend(ctx, member, () => askOf(ctx.host.checkOrder(member, order)), { type: 'order', member, order }, back);
}
