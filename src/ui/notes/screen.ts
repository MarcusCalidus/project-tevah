/**
 * The notes view: what the account says, what the game assumes, how the game is independent, and the words
 * explained. Every word of an entry comes from the content files; only the headings and buttons are ours.
 * An entry's first text key is its title, every further key a paragraph (`src/content/items.ts`).
 */
import { contentItems, isChecked } from '../../content/index.ts';
import type { ContentItem } from '../../content/index.ts';
import { t } from '../../i18n/index.ts';
import type { TextKey } from '../../i18n/index.ts';
import { english } from '../../i18n/catalog.ts';
import { arrowKeys, button, el, markFor, mountRoot, passageLinks } from '../panels/base.ts';
import type { Mounted } from '../panels/base.ts';

export interface NotesDeps {
  /** Closes the notes view. */
  onBack(): void;
  /** The id of the entry to open first (default: the first one). */
  readonly open?: string;
}

type GroupId = 'intro' | 'instructions' | 'account' | 'assumption' | 'glossary' | 'independent';

const GROUPS: readonly { readonly id: GroupId; readonly heading: TextKey }[] = [
  { id: 'intro', heading: 'ui.notes.group_intro' },
  { id: 'instructions', heading: 'ui.notes.group_instructions' },
  { id: 'account', heading: 'ui.notes.group_account' },
  { id: 'assumption', heading: 'ui.notes.group_assumption' },
  { id: 'glossary', heading: 'ui.notes.group_glossary' },
  { id: 'independent', heading: 'ui.notes.group_independent' },
];

interface Entry {
  readonly id: string;
  readonly group: GroupId;
  readonly title: TextKey;
  readonly paragraphs: readonly TextKey[];
  readonly references: readonly string[];
}

const isKey = (key: string): key is TextKey => key in english;

function groupOf(item: ContentItem): GroupId | null {
  if (item.id === 'term.glossary') return 'glossary';
  // The instruction panels, all but the one that belongs to the closing only.
  if (item.kind === 'instruction' && item.placement !== 'complete') return 'instructions';
  if (item.kind !== 'note') return null;
  if (item.id === 'note.intro') return 'intro';
  if (item.id === 'note.independent') return 'independent';
  if (item.id.startsWith('note.account.')) return 'account';
  return 'assumption';
}

/** Every entry of the notes view, in the order of the content index, by group. */
/** The instruction panels in the order of the design (the account's reason first, the household, the animals and the food last). */
const INSTRUCTION_ORDER: readonly string[] = [
  'instruction.reason',
  'instruction.hull',
  'instruction.door',
  'instruction.decks',
  'instruction.compartments',
  'instruction.coating',
  'instruction.window',
  'instruction.household',
  'instruction.animals',
  'instruction.food',
];

export function noteEntries(): readonly Entry[] {
  const out: Entry[] = [];
  for (const item of contentItems) {
    const group = groupOf(item);
    if (!group) continue;
    const keys = item.textKeys.filter(isKey);
    if (group === 'glossary') out.push({ id: item.id, group, title: 'ui.notes.glossary_entry', paragraphs: keys, references: item.references });
    else if (keys[0]) out.push({ id: item.id, group, title: keys[0], paragraphs: keys.slice(1), references: item.references });
  }
  const rank = (id: string): number => {
    const at = INSTRUCTION_ORDER.indexOf(id);
    return at < 0 ? INSTRUCTION_ORDER.length : at;
  };
  return [...out.filter((e) => e.group !== 'instructions'), ...out.filter((e) => e.group === 'instructions').sort((a, b) => rank(a.id) - rank(b.id))];
}

export function mountNotes(host: HTMLElement, deps: NotesDeps): Mounted {
  const entries = noteEntries();
  let selected: Entry | undefined = entries.find((e) => e.id === deps.open) ?? entries[0];
  const mounted = mountRoot(host, 'notes', deps.onBack);
  const { root } = mounted;
  root.dataset['view'] = deps.open ? 'entry' : 'list';

  const head = el('div', 'aside-head');
  const heading = el('h1', undefined, 'ui.notes.heading');
  const back = button('aside-button', 'ui.notes.back', deps.onBack);
  back.dataset['role'] = 'back';
  head.append(heading, back);

  const layout = el('div', 'notes-layout');
  const list = el('nav', 'notes-list');
  list.setAttribute('aria-label', t('ui.notes.list_label'));
  const detail = el('article', 'notes-entry');
  detail.tabIndex = -1;

  const buttons = new Map<string, HTMLButtonElement>();
  for (const group of GROUPS) {
    const inGroup = entries.filter((e) => e.group === group.id);
    if (inGroup.length === 0) continue;
    const title = el('h2', undefined, group.heading);
    // One mark at the head of a group when every entry in it is unchecked; a mark beside a title only when the group is mixed.
    const allOpen = inGroup.every((e) => !isChecked(e.id));
    const headMark = allOpen ? markFor(inGroup.map((e) => e.id)) : null;
    const ul = el('ul');
    for (const entry of inGroup) {
      const li = el('li');
      const item = button('notes-item', entry.title, () => {
        selected = entry;
        root.dataset['view'] = 'entry';
        showEntry();
        detail.focus();
      });
      item.dataset['id'] = entry.id;
      buttons.set(entry.id, item);
      li.append(item);
      if (!allOpen && !isChecked(entry.id)) {
        const beside = markFor([entry.id]);
        if (beside) li.append(beside);
      }
      ul.append(li);
    }
    list.append(title);
    if (headMark) list.append(headMark);
    list.append(ul);
  }
  arrowKeys(list);

  function showEntry(): void {
    for (const [id, b] of buttons) {
      if (id === selected?.id) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    }
    detail.replaceChildren();
    if (!selected) return;
    detail.dataset['id'] = selected.id;
    const panel = el('div', 'aside-panel');
    const toList = button('aside-button notes-entry-back', 'ui.notes.all_entries', () => {
      root.dataset['view'] = 'list';
      buttons.get(selected?.id ?? '')?.focus();
    });
    const title = el('h2', undefined, selected.title);
    title.id = 'notes-entry-title';
    detail.setAttribute('aria-labelledby', 'notes-entry-title');
    const mark = markFor([selected.id]);
    panel.append(toList, title);
    if (mark) panel.append(mark);
    for (const key of selected.paragraphs) panel.append(el('p', undefined, key));
    const links = passageLinks(selected.references);
    if (links) panel.append(links);
    detail.append(panel);
  }

  layout.append(list, detail);
  root.append(head, layout);
  showEntry();
  buttons.get(selected?.id ?? '')?.focus({ preventScroll: true });
  return mounted;
}
