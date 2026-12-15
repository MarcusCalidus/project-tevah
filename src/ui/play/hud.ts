/**
 * The play screen's interface, laid over the map and anchored to its edges and corners (the middle stays free):
 * the top strip, the tracker, the family row, the selection panel, the plan's lines, "this season" and the round button
 * that ends the season, and the notices. Built again from the controller after every change.
 */
import type { PlayerView } from '../../sim/index.ts';
import { t } from '../../i18n/index.ts';
import { h } from '../dom.ts';
import { compassPlace } from './compass.ts';
import type { Ctx } from './ctx.ts';
import { buildFamily } from './family.ts';
import { glyph } from './glyphs.ts';
import { labelled } from './parts.ts';
import { buildNotices } from './notices.ts';
import { buildEnd, buildPlanLines, buildSeasonCard } from './season.ts';
import { buildSelection } from './selection.ts';
import { buildTop, focusSeasonCard } from './top.ts';
import { buildTracker } from './tracker.ts';

/** The compass, ready to be put where it stands (nothing in a context without one, as a unit test's). `alone`: no tracker is shown. */
function compassNode(ctx: Ctx, alone: boolean): HTMLElement | null {
  if (!ctx.compass) return null;
  ctx.compass.refresh();
  ctx.compass.node.classList.toggle('is-alone', alone);
  return ctx.compass.node;
}

export function buildHud(ctx: Ctx, view: PlayerView): HTMLElement[] {
  const top = buildTop(ctx, view);
  if (ctx.viewing) {
    const head = h('div', 'hud-head');
    const compass = compassNode(ctx, true);
    head.append(top, ...(compass ? [compass] : []));
    return [head];
  }
  const tracker = buildTracker(ctx, view);
  const dock = h('div', 'hud-dock');
  const right = h('div', 'hud-right');
  const selection = buildSelection(ctx, view);
  if (selection) right.append(selection);
  // Where the window has room, the plan's lines and "this season" stand open; elsewhere they are in the card that the round "this season" button opens.
  const inline = ctx.layout === 'full';
  if (inline) right.append(buildPlanLines(ctx, view));
  const bottom = h('div', 'hud-bottom');
  if (inline) bottom.append(buildSeasonCard(ctx));
  else {
    const open = ctx.ui.popover === 'season';
    const label = t('ui.hud.this_season');
    const toggle = h('button', `hud-round hud-season-btn${open ? ' is-open' : ''}`);
    toggle.type = 'button';
    toggle.dataset['focus'] = 'season';
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', label);
    toggle.title = label;
    toggle.dataset['k'] = 'season';
    toggle.append(glyph('plan'));
    toggle.addEventListener('click', (event) => {
      ctx.ui.popover = open ? null : 'season';
      ctx.render();
      // From the keyboard (Enter or Space: a click without a pointer) the focus goes into the card, whose controls stand far from the button in the page's order.
      if (!open && event.detail === 0) focusSeasonCard();
    });
    bottom.append(labelled(toggle, label));
  }
  bottom.append(buildEnd(ctx, view));
  right.append(bottom);
  dock.append(buildNotices(ctx, view), buildFamily(ctx, view), right);
  const head = h('div', 'hud-head');
  const compass = compassNode(ctx, false);
  if (compass && compassPlace(ctx.layout) === 'tracker') {
    // Beside the tracker, in a row of their own: the compass lies in no box of the tracker's, so nothing of it overflows one.
    const row = h('div', 'hud-tracker-row');
    row.append(tracker, compass);
    head.append(top, row);
  } else {
    head.append(top, tracker);
    if (compass) head.append(compass);
  }
  return [head, dock];
}
