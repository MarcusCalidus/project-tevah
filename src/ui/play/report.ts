/** The panel that must be read: the commission at the start, and the report of a season that has ended. */
import { t } from '../../i18n/index.ts';
import { describeReport, lineText, seasonKey } from '../../i18n/keys.ts';
import type { GameEvent, PlayerView, ReportEntry } from '../../sim/index.ts';
import { button, h } from '../dom.ts';
import { createCheckMark } from '../mark.ts';
import type { Ctx } from './ctx.ts';
import { START_INSTRUCTIONS, instructionBlock, textBlockOf } from './places.ts';
import type { TextBlock } from './places.ts';

/** One text from the content files as a plain panel: title, text, the "not yet checked" mark and the link to wol.jw.org. */
export function textPanel(block: TextBlock, className = 'text-panel'): HTMLElement {
  const article = h('article', className);
  article.append(h('h3', 'text-title', block.title), h('p', 'text-body', block.body));
  const meta = h('p', 'text-meta');
  const mark = block.contentId ? createCheckMark(block.contentId) : null;
  if (mark) meta.append(mark);
  if (block.link) {
    const link = h('a', 'text-link', t('ui.reportview.read_link'));
    link.href = block.link;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    meta.append(link);
  }
  if (meta.childNodes.length > 0) article.append(meta);
  return article;
}

export function buildReport(ctx: Ctx, view: PlayerView, commission: boolean): HTMLElement[] {
  const head = h('div', 'sheet-head');
  const entries: readonly ReportEntry[] = commission ? [] : ctx.host.report().entries;
  // The closing shows "The ark stands"; the report does not show it a second time.
  const events: readonly GameEvent[] = commission ? view.lastEvents : ctx.host.report().events.filter((event) => event.id !== 'complete');
  head.append(h('h2', 'sheet-title', commission ? t('ui.reportview.before') : t('ui.reportview.title', { season: t(seasonKey(view.season)), year: view.year })));
  const body = h('div', 'sheet-body');
  body.dataset['scroll'] = 'report';
  // At the start the texts come one at a time: the commission's intro, then the instruction panels.
  const steps: TextBlock[] = [];
  if (commission) {
    for (const event of events) steps.push(textBlockOf(event));
    for (const id of START_INSTRUCTIONS) {
      const block = instructionBlock(id);
      if (block) steps.push(block);
    }
  }
  const step = Math.min(ctx.ui.commissionStep, Math.max(0, steps.length - 1));
  const last = !commission || step >= steps.length - 1;
  if (entries.length > 0) {
    const list = h('ul', 'facts report-lines');
    for (const entry of entries) list.append(h('li', 'fact', lineText(describeReport(entry))));
    body.append(list);
  }
  if (commission) {
    const block = steps[step];
    if (block) body.append(textPanel(block));
  } else {
    for (const event of events) body.append(textPanel(textBlockOf(event)));
  }
  const foot = h('div', 'sheet-foot');
  foot.append(
    button(t(!commission ? 'ui.reportview.next' : last ? 'ui.reportview.begin' : 'ui.reportview.next_text'), () => {
      if (commission && !last) {
        ctx.ui.commissionStep = step + 1;
        ctx.render();
        return;
      }
      if (commission) ctx.ui.commissionOpen = false;
      else ctx.ui.reportOpen = false;
      ctx.closeOverlay();
    }, { className: 'btn btn-primary', focus: 'report-next' }),
  );
  return [head, body, foot];
}
