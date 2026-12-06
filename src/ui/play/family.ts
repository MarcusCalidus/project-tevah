/** The family row, bottom left: eight portrait tiles, each with this season's order as a small picture. A tile chooses the member. */
import { t } from '../../i18n/index.ts';
import { memberKey } from '../../i18n/keys.ts';
import { MEMBERS } from '../../sim/index.ts';
import type { PlayerView } from '../../sim/index.ts';
import { button, h } from '../dom.ts';
import type { Ctx } from './ctx.ts';
import { glyph, orderGlyph } from './glyphs.ts';
import { tileFace } from './parts.ts';
import { orderText } from './places.ts';
import { endangered } from './season.ts';

/** Who was chosen at the last drawing: a tile that has just been chosen is drawn at rest first and lifts a moment later (play.css). */
let lastChosen: string | null = null;

export function buildFamily(ctx: Ctx, view: PlayerView): HTMLElement {
  const { ui, host } = ctx;
  const plan = host.plan();
  const row = h('div', 'hud-family');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', t('ui.hud.family_label'));
  for (const member of MEMBERS) {
    const order = plan.orders[member];
    const selected = ui.hexOpen && ui.member === member;
    const label = t('ui.hud.tile_label', { member: t(memberKey(member)), order: order ? orderText(view, order) : t('ui.plan.no_order') });
    const lifts = selected && lastChosen !== member;
    const tile = button('', () => ctx.selectMember(member), { className: `tile${selected && !lifts ? ' is-selected' : ''}`, focus: `tile:${member}`, pressed: selected, label });
    tile.dataset['member'] = member;
    if (endangered(ctx, member)) tile.dataset['endangered'] = 'true';
    if (lifts) window.requestAnimationFrame(() => window.requestAnimationFrame(() => tile.classList.add('is-selected')));
    const badge = h('span', `badge${order ? '' : ' is-empty'}`);
    if (order) badge.dataset['task'] = order.task;
    // Every badge carries a sign: the order's picture, or the dashed square that says "no order".
    badge.append(glyph(order ? orderGlyph(order.task) : 'empty'));
    // The name on a small tag where it fits (the wide layout: play.css); elsewhere the name is the tile's label.
    tile.append(tileFace(member), badge, h('span', 'tag', t(memberKey(member))));
    row.append(tile);
  }
  lastChosen = ui.hexOpen ? ui.member : null;
  return row;
}
