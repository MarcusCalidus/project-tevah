/** The panel that must be read, as a plain text panel. */
import { t } from '../../i18n/index.ts';
import { h } from '../dom.ts';
import { createCheckMark } from '../mark.ts';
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
