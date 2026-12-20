/**
 * The family: eight portrait tiles (soft-cornered, never a ring round a head), each with the member's name, the role in a word and what
 * the member is doing in words, with a symbol for it before the portrait (activity.ts), and small marks for carrying a load, being called home, being cut off from home and being named in an
 * open alert. Each mark is a picture with its words beside it for a screen reader; the member's panel says the same in words for
 * everybody. A tap, Enter or Space opens the member's panel. Built once: on every change only texts and attributes change.
 */
import { t } from '../../i18n/index.ts';
import { memberKey } from '../../i18n/keys.ts';
import { MEMBERS } from '../../sim/index.ts';
import type { MemberId, RtView } from '../../sim/index.ts';
import { button, h } from '../dom.ts';
import { glyph } from '../play/glyphs.ts';
import { tileFace } from '../play/parts.ts';
import { ACTIVITY_PICTURES, groupOf } from './activity.ts';
import type { ActivityId } from './activity.ts';
import type { RtCtx } from './ctx.ts';
import { rtGlyph } from './glyphs.ts';
import { say } from './keys.ts';
import { tileModel } from './logic.ts';
import type { MarkId } from './logic.ts';
import { watchMore } from './more.ts';
import { setText } from './strip.ts';

const MARKS: readonly MarkId[] = ['alert', 'recalled', 'cut_off', 'carrying'];

function markPicture(id: MarkId): SVGSVGElement {
  switch (id) {
    case 'carrying':
      return glyph('haul');
    case 'recalled':
      return glyph('back');
    case 'cut_off':
      return rtGlyph('cut_off');
    case 'alert':
      return rtGlyph('danger');
  }
}

function activityPicture(id: ActivityId): SVGSVGElement {
  const picture = ACTIVITY_PICTURES[id];
  return picture.set === 'play' ? glyph(picture.name) : rtGlyph(picture.name);
}

interface Row {
  readonly node: HTMLButtonElement;
  readonly act: HTMLElement;
  readonly pictures: Map<ActivityId, SVGSVGElement>;
  readonly role: HTMLElement;
  readonly doing: HTMLElement;
  readonly why: HTMLElement;
  readonly marks: ReadonlyMap<MarkId, { readonly node: HTMLElement; readonly words: HTMLElement }>;
}

export interface Roster {
  readonly node: HTMLElement;
  update(view: RtView): void;
}

export function buildRoster(ctx: RtCtx, onDrawer: () => void): Roster {
  const box = h('section', 'frame rt-roster');
  box.setAttribute('aria-label', t('ui.rt.roster.label'));
  const head = h('div', 'frame-head');
  const title = h('h2', 'hud-h');
  title.append(h('span', undefined, t('ui.hud.family_label')));
  const drawer = button('', onDrawer, { className: 'btn rt-drawer-toggle', focus: 'drawer' });
  drawer.append(glyph('stay'), h('span', undefined, t('ui.rt.drawer.open')));
  drawer.setAttribute('aria-expanded', 'false');
  head.append(title, drawer);
  const list = h('div', 'rt-roster-list');
  list.dataset['scroll'] = 'roster';
  const rows = new Map<MemberId, Row>();
  for (const member of MEMBERS) {
    const node = button('', () => ctx.ui.side?.kind === 'member' && ctx.ui.side.member === member ? ctx.close(() => (ctx.ui.side = null)) : ctx.open(() => (ctx.ui.side = { kind: 'member', member, list: null })), {
      className: 'rt-member',
      focus: `member:${member}`,
      pressed: false,
    });
    node.dataset['member'] = member;
    const face = h('span', 'rt-face');
    face.append(tileFace(member));
    const badges = h('span', 'rt-badges');
    face.append(badges);
    const words = h('span', 'rt-words');
    const role = h('span', 'rt-role');
    const doing = h('span', 'rt-doing');
    const why = h('span', 'rt-why-line');
    words.append(h('b', 'rt-name', t(memberKey(member))), role, doing, why);
    const marks = new Map<MarkId, { node: HTMLElement; words: HTMLElement }>();
    for (const id of MARKS) {
      const mark = h('span', 'rt-mark');
      mark.dataset['mark'] = id;
      mark.hidden = true;
      mark.append(markPicture(id));
      badges.append(mark);
      // The mark's words, for a screen reader: part of the tile's name, after what the member is doing.
      const said = h('span', 'visually-hidden');
      said.dataset['markWords'] = id;
      said.hidden = true;
      words.append(said);
      marks.set(id, { node: mark, words: said });
    }
    // The symbol for what the member is doing stands before the portrait, in a column of its own, so that the eight can be read down the list.
    const act = h('span', 'rt-act');
    act.setAttribute('aria-hidden', 'true');
    node.append(act, face, words);
    rows.set(member, { node, act, pictures: new Map(), role, doing, why, marks });
    list.append(node);
  }
  box.append(head, list);
  // Where the column is cut at its lower edge (a phone held sideways), a soft fade says that it scrolls (more.ts); its rows' sizes are watched.
  watchMore(list);

  function update(view: RtView): void {
    const open = ctx.ui.side;
    drawer.setAttribute('aria-expanded', String(open?.kind === 'drawer'));
    for (const member of view.members) {
      const row = rows.get(member.id);
      if (!row) continue;
      const model = tileModel(member, view);
      setText(row.role, say(model.role));
      setText(row.doing, say(model.doing));
      row.why.hidden = model.why === null;
      setText(row.why, model.why ? say(model.why) : '');
      if (row.act.dataset['act'] !== model.activity) {
        row.act.dataset['act'] = model.activity;
        row.act.dataset['group'] = groupOf(model.activity);
        // Built once, shown and hidden: the screen's nodes are never replaced while it runs.
        for (const [id, picture] of row.pictures) picture.setAttribute('display', id === model.activity ? 'inline' : 'none');
        if (!row.pictures.has(model.activity)) {
          const picture = activityPicture(model.activity);
          row.pictures.set(model.activity, picture);
          row.act.append(picture);
        }
      }
      const pressed = String(open?.kind === 'member' && open.member === member.id);
      if (row.node.getAttribute('aria-pressed') !== pressed) row.node.setAttribute('aria-pressed', pressed);
      row.node.dataset['role'] = member.role ?? 'none';
      for (const [id, mark] of row.marks) {
        const found = model.marks.find((m) => m.id === id);
        mark.node.hidden = !found;
        mark.words.hidden = !found;
        setText(mark.words, found ? say(found.line) : '');
      }
      row.node.dataset['marks'] = model.marks.map((m) => m.id).join(' ');
    }
  }

  return { node: box, update };
}
