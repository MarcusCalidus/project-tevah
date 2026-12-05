/** A stand-in for the notes view. */
import { t } from '../../i18n/index.ts';
import { button, h } from '../dom.ts';
import type { Mounted, NotesDeps } from '../slots.ts';

export function notesStandin(host: HTMLElement, deps: NotesDeps): Mounted {
  const column = h('div', 'standin-column');
  column.append(h('h1', undefined, t('ui.standin.notes_title')), h('p', undefined, t('ui.standin.notes_text')), button(t('ui.play.back_to_map'), deps.onClose, { focus: 'back', className: 'btn btn-primary' }));
  host.replaceChildren(column);
  return { dispose: () => host.replaceChildren() };
}
