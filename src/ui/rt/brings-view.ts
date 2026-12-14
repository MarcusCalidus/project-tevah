/**
 * Draws what a season of a role brings (`brings.ts`) into the DOM. The same parts stand in every box, whatever the model holds: the single
 * line, and the three groups (the season's work, what it gives, what it takes) with a label and their items, each item a line of its own. While time runs the amounts
 * change from tick to tick and the lines come and go with them (a season's work changes with the season): no node is taken out. A node is
 * made when a group needs one more item than it has had, and a part that has nothing to say is hidden; only the words that changed are
 * written. So nothing is rebuilt under a finger and nothing flickers.
 */
import { t } from '../../i18n/index.ts';
import { h } from '../dom.ts';
import { say } from './keys.ts';
import type { BringsModel } from './brings.ts';
import { setText } from './strip.ts';

/** The groups of a model, in the order they stand, with the line that names each. */
const GROUPS = [
  { name: 'tasks', label: 'ui.rt.brings.tasks_label' },
  { name: 'gives', label: 'ui.outlook.gives_title' },
  { name: 'takes', label: 'ui.outlook.takes_title' },
] as const;

interface Parts {
  readonly none: HTMLElement;
  readonly groups: readonly { readonly node: HTMLElement; readonly label: HTMLElement; readonly items: HTMLElement[] }[];
}

/** The parts of each box, made when it is first drawn. */
const parts = new WeakMap<HTMLElement, Parts>();

function partsOf(box: HTMLElement): Parts {
  const found = parts.get(box);
  if (found) return found;
  const none = h('span', 'rt-brings-none');
  none.hidden = true;
  const groups = GROUPS.map(({ name }) => {
    const node = h('span', `rt-brings-group rt-brings-${name}`);
    const label = h('span', 'rt-brings-label');
    node.hidden = true;
    node.append(label, ' ');
    return { node, label, items: [] as HTMLElement[] };
  });
  // A space between the parts: the text of a button that holds a box reads as separate words (a name for the button, a screen reader's line),
  // and a space between boxes of a flex or grid container takes no room.
  box.append(none, ' ', ...groups.flatMap((group) => [group.node, ' ']));
  const made = { none, groups };
  parts.set(box, made);
  return made;
}

/** Draws the model into the box; null: the box is hidden (its parts stay, for the next time). */
export function renderBrings(box: HTMLElement, model: BringsModel | null): void {
  box.hidden = model === null;
  // The parts stand in every box from the first drawing on, also in a row that has nothing to say.
  const { none, groups } = partsOf(box);
  if (model === null) return;
  none.hidden = model.line === null;
  setText(none, model.line ? say(model.line) : '');
  GROUPS.forEach(({ name, label }, k) => {
    const group = groups[k];
    if (!group) return;
    const words = model.line ? [] : model[name];
    group.node.hidden = words.length === 0;
    // A group with nothing to say holds no words at all: the text of the box (and of a button that holds it) is only what it shows.
    setText(group.label, words.length === 0 ? '' : t(label));
    while (group.items.length < words.length) {
      const item = h('span', 'rt-brings-item');
      group.items.push(item);
      group.node.append(item, ' ');
    }
    group.items.forEach((item, i) => {
      const word = words[i];
      item.hidden = word === undefined;
      setText(item, word ? say(word) : '');
    });
  });
}
