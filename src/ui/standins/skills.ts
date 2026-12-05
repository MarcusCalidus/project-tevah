/** A stand-in for the skill view: the skills with their state, and a way to choose the one in focus. */
import { t } from '../../i18n/index.ts';
import { skillBranchKey, skillEffectKey, skillKey } from '../../i18n/keys.ts';
import { button, h } from '../dom.ts';
import type { Mounted, SkillsDeps } from '../slots.ts';

export function skillsStandin(host: HTMLElement, deps: SkillsDeps): Mounted {
  let answer: string | null = null;
  const column = h('div', 'standin-column standin-wide');
  column.append(h('h1', undefined, t('ui.standin.skills_title')));
  const list = h('ul', 'standin-list');
  for (const skill of deps.skills) {
    const item = h('li', 'standin-item');
    item.append(h('strong', undefined, t(skillKey(skill.skill))), h('span', 'hint', t(skillBranchKey(skill.branch))), h('span', undefined, t(skillEffectKey(skill.skill))));
    if (skill.learned) item.append(h('span', 'state', t('ui.standin.learned')));
    else if (deps.focus === skill.skill) {
      item.append(button(t('ui.standin.unfocus'), () => void send(null), { focus: `skill:${skill.skill}` }));
    } else if (skill.canFocus) {
      item.append(button(t('ui.standin.focus'), () => void send(skill.skill), { focus: `skill:${skill.skill}` }));
    }
    list.append(item);
  }
  const status = h('p', 'notice-line');
  column.append(list, status, button(t('ui.play.back_to_map'), deps.onClose, { focus: 'back', className: 'btn btn-primary' }));
  host.replaceChildren(column);

  async function send(skill: Parameters<SkillsDeps['onFocus']>[0]): Promise<void> {
    answer = await deps.onFocus(skill);
    status.textContent = answer ?? '';
  }
  return { dispose: () => host.replaceChildren() };
}
