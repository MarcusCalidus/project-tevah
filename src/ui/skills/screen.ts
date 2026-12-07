/**
 * The skill view: ten skills in four branches, laid out left to right by what requires what. The links
 * between two skills are straight slanted lines (never level, never upright) that leave one card low and
 * enter the next one high, in a row of their own, so no two lines cross or meet at a right angle
 * (CONTRIBUTING section 3). In a narrow window the links are left out and each card says what it needs, in words.
 */
import { skillBranchKey, skillEffectKey, skillKey } from '../../i18n/keys.ts';
import { SKILL_BRANCHES } from '../../sim/index.ts';
import type { SkillId, SkillInfo } from '../../sim/index.ts';
import { t } from '../../i18n/index.ts';
import { button, el, mountRoot } from '../panels/base.ts';
import type { Mounted } from '../panels/base.ts';
import { pebbles } from '../play/ark-progress.ts';
import { toolPicture } from '../play/tools.ts';

export interface SkillsDeps {
  readonly skills: readonly SkillInfo[];
  /** The skill the household focuses on now, or null. */
  readonly focus: SkillId | null;
  /** Chooses the skill to focus on, or null to stop focusing. */
  onFocus(skill: SkillId | null): void;
  onBack(): void;
  /** The game is finished: the skills are shown as they are, with no way to choose a focus. */
  readonly readOnly?: boolean;
}

const SVG = 'http://www.w3.org/2000/svg';

/** The skills of one branch in order of what requires what (a chain: each needs the one before it). */
function chainOf(skills: readonly SkillInfo[], branch: string): SkillInfo[] {
  const inBranch = skills.filter((s) => s.branch === branch);
  const out: SkillInfo[] = [];
  let next = inBranch.find((s) => s.requires === null || !inBranch.some((o) => o.skill === s.requires));
  while (next) {
    out.push(next);
    const from: SkillInfo = next;
    next = inBranch.find((s) => s.requires === from.skill);
  }
  return out;
}

function link(): HTMLElement {
  const box = el('div', 'skill-link');
  box.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  const line = document.createElementNS(SVG, 'line');
  line.setAttribute('x1', '0');
  line.setAttribute('y1', '30');
  line.setAttribute('x2', '100');
  line.setAttribute('y2', '70');
  svg.append(line);
  box.append(svg);
  return box;
}

export function mountSkills(host: HTMLElement, deps: SkillsDeps): Mounted {
  const mounted = mountRoot(host, 'skills', deps.onBack);
  const { root } = mounted;
  const head = el('div', 'aside-head');
  const heading = el('h1', undefined, 'ui.skills.heading');
  const back = button('aside-button', 'ui.skills.back', deps.onBack);
  back.dataset['role'] = 'back';
  head.append(heading, back);

  const body = el('div', 'aside-body');
  const branches = el('div', 'skills-branches');
  const learnedIds = new Set(deps.skills.filter((s) => s.learned).map((s) => s.skill));

  for (const branch of SKILL_BRANCHES) {
    const chain = chainOf(deps.skills, branch);
    if (chain.length === 0) continue;
    const section = el('section', 'skill-branch');
    const title = el('h2', undefined, skillBranchKey(branch));
    const row = el('div', 'skill-chain');
    chain.forEach((info, index) => {
      if (index > 0) row.append(link());
      const isFocus = deps.focus === info.skill;
      const state = info.learned ? 'learned' : info.points > 0 || isFocus ? 'learning' : info.requires !== null && !learnedIds.has(info.requires) ? 'locked' : 'open';
      const card = el('article', `skill-card${isFocus ? ' is-focus' : ''}`);
      card.dataset['skill'] = info.skill;
      card.dataset['state'] = state;
      const name = el('h3', undefined, skillKey(info.skill));
      name.id = `skill-name-${info.skill}`;
      const effect = el('p', 'skill-effect', skillEffectKey(info.skill));
      const stateLine = el('p', 'skill-state');
      if (state === 'learned') stateLine.textContent = t('ui.skills.state_learned');
      else if (state === 'locked' && info.requires) stateLine.textContent = t('ui.skills.state_needs', { skill: t(skillKey(info.requires)) });
      else if (state === 'learning') stateLine.textContent = t(isFocus ? 'ui.skills.state_focus' : 'ui.skills.state_learning', { points: info.points, cost: info.cost });
      else stateLine.textContent = t('ui.skills.state_open');
      // The skill's tool at a slant beside its name, and its progress as pebbles (points over cost; learned: all).
      const head = el('div', 'skill-head');
      head.append(toolPicture(info.skill), name);
      card.append(head, effect, stateLine, pebbles(t(skillKey(info.skill)), info.learned ? 1 : info.cost > 0 ? info.points / info.cost : 0));
      if (deps.readOnly === true) {
        // Nothing to press.
      } else if (isFocus) {
        const stop = button('aside-button skill-focus', 'ui.skills.unfocus', () => deps.onFocus(null));
        stop.setAttribute('aria-describedby', name.id);
        card.append(stop);
      } else if (info.canFocus && !info.learned) {
        const focus = button('aside-button skill-focus', 'ui.skills.focus', () => deps.onFocus(info.skill));
        focus.setAttribute('aria-describedby', name.id);
        focus.dataset['skill'] = info.skill;
        card.append(focus);
      }
      row.append(card);
    });
    section.append(title, row);
    branches.append(section);
  }
  body.append(branches);
  root.append(head, body);
  root.querySelector<HTMLElement>('.skill-focus, [data-role="back"]')?.focus({ preventScroll: true });
  return mounted;
}
