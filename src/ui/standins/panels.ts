/** Stand-ins for the three panels over the map: failure, the finished ark, and going back to an earlier year. */
import { t } from '../../i18n/index.ts';
import { button, h } from '../dom.ts';
import { createCheckMark } from '../mark.ts';
import { textPanel } from '../play/report.ts';
import type { CompleteDeps, FailureDeps, Mounted, RestoreDeps } from '../slots.ts';

export function failureStandin(host: HTMLElement, deps: FailureDeps): Mounted {
  const head = h('div', 'sheet-head');
  head.append(h('h2', 'sheet-title', deps.headline));
  const body = h('div', 'sheet-body');
  body.dataset['scroll'] = 'failure';
  for (const line of deps.lines) body.append(h('p', undefined, line));
  const meta = h('p', 'text-meta');
  for (const id of deps.contentIds) {
    const mark = createCheckMark(id);
    if (mark) {
      meta.append(mark);
      break;
    }
  }
  if (meta.childNodes.length > 0) body.append(meta);
  const status = h('p', 'notice-line');
  const foot = h('div', 'sheet-foot');
  const row = h('div', 'row');
  if (deps.canRestart) row.append(button(t('ui.standin.restart'), () => void deps.onRestart().then((text) => (status.textContent = text ?? '')), { className: 'btn btn-primary', focus: 'restart' }));
  if (deps.canReturn) row.append(button(t('ui.standin.return'), deps.onReturn, { focus: 'return' }));
  foot.append(status, row);
  host.replaceChildren(head, body, foot);
  return { dispose: () => host.replaceChildren() };
}

export function completeStandin(host: HTMLElement, deps: CompleteDeps): Mounted {
  const head = h('div', 'sheet-head');
  head.append(h('h2', 'sheet-title', t('ui.status.complete')));
  const body = h('div', 'sheet-body');
  body.dataset['scroll'] = 'complete';
  for (const block of deps.texts) body.append(textPanel(block));
  const foot = h('div', 'sheet-foot');
  const row = h('div', 'row');
  row.append(button(t('ui.standin.look_at_ark'), deps.onClose, { className: 'btn btn-primary', focus: 'look' }));
  if (deps.canReturn) row.append(button(t('ui.standin.return'), deps.onReturn, { focus: 'return' }));
  foot.append(row);
  host.replaceChildren(head, body, foot);
  return { dispose: () => host.replaceChildren() };
}

export function restoreStandin(host: HTMLElement, deps: RestoreDeps): Mounted {
  const head = h('div', 'sheet-head');
  head.append(h('h2', 'sheet-title', t('ui.standin.restore_title')));
  const body = h('div', 'sheet-body');
  body.dataset['scroll'] = 'restore';
  const status = h('p', 'notice-line');
  const list = h('div', 'stack');
  for (const year of deps.years) {
    list.append(button(t('ui.standin.restore_year', { year }), () => void deps.onReturn(year).then((text) => (status.textContent = text ?? '')), { focus: `year:${year}` }));
  }
  body.append(h('p', undefined, t('ui.standin.restore_text')), list, status);
  const foot = h('div', 'sheet-foot');
  foot.append(button(t('ui.play.close'), deps.onClose, { className: 'btn', focus: 'close' }));
  host.replaceChildren(head, body, foot);
  return { dispose: () => host.replaceChildren() };
}
