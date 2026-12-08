/**
 * The credits, opened from the title (and from the menu over a game) and closed back to it (`../title/screen.ts`). One column of rows
 * that scrolls inside its own surface:
 *  1. the notice that the project is independent, the README's sentence under its own key (a unit test holds the two equal);
 *  2. what the project made itself, in a few plain lines that name the project and no person;
 *  3. every third-party asset, from `data.ts`, which `npm run assets:doc` generates from `assets/manifest.json` (grouped by source as
 *     `docs/assets.md` is), with its author, the link to its source's page and its licence: by kind, the typefaces among them;
 *  4. the code libraries that reach the build, from the same module (`package.json` and `package-lock.json`).
 * Every heading and label is a key; every name, title, licence and version is data, shown as written (`asWritten`). Every link opens
 * outside the game (`externalLink`); the game itself asks nothing of those addresses.
 */
import { asWritten } from '../../i18n/index.ts';
import type { TextKey } from '../../i18n/index.ts';
import { el, externalLink } from '../panels/base.ts';
import { PROJECT_PAGE } from '../title/links.ts';
import { CREDITS } from './data.ts';
import { CREDIT_KINDS } from './types.ts';
import type { CreditGroup, CreditKind, CreditLibrary, CreditsData, CreditWork } from './types.ts';
import './credits.css';

export interface CreditsDeps {
  /** Back to what opened the credits (the title, or the menu); the caller gives the focus back to the button that opened them. */
  onBack(): void;
  /** The data to show; the generated module by default (a unit test hands in its own). */
  readonly data?: CreditsData;
}

export interface Credits {
  readonly root: HTMLElement;
  dispose(): void;
}

/** The heading of each kind of third-party asset. */
const KIND_HEADINGS: Readonly<Record<CreditKind, TextKey>> = {
  model: 'ui.credits.kind_model',
  texture: 'ui.credits.kind_texture',
  font: 'ui.credits.kind_font',
  sample: 'ui.credits.kind_sample',
  ambience: 'ui.credits.kind_ambience',
};

/** What the project made itself: the models of the ark, the dwellings, the tools and the garments, the picture, the music and the code. */
const OWN_LINES: readonly TextKey[] = ['ui.credits.own_models', 'ui.credits.own_picture', 'ui.credits.own_music', 'ui.credits.own_code'];

function section(id: string, heading: TextKey): { node: HTMLElement; list: HTMLElement } {
  const node = el('section', 'credits-section');
  node.setAttribute('aria-labelledby', id);
  const head = el('h2', 'credits-heading', heading);
  head.id = id;
  const list = el('ul', 'credits-rows');
  node.append(head, list);
  return { node, list };
}

/** The links of a row: its source's page and its licence's page, each opening outside the game. */
function links(page: string, licence: { readonly name: CreditWork['licence']['name']; readonly page: string } | null): HTMLElement {
  const row = el('p', 'credits-links');
  row.append(externalLink('aside-link', page, 'ui.credits.source_link'));
  if (licence) {
    if (licence.page) row.append(externalLink('aside-link', licence.page, 'ui.credits.licence_link', { licence: asWritten(licence.name) }));
    else row.append(el('span', 'credits-licence', 'ui.credits.licence', { licence: asWritten(licence.name) }));
  }
  return row;
}

function groupRow(group: CreditGroup): HTMLElement {
  const row = el('li', 'credits-row');
  row.dataset['kind'] = group.kind;
  if (group.works.length > 0) {
    // Files the project built on others' works: each work is credited with its maker, its page and its licence.
    for (const work of group.works) {
      const what = el('p', 'credits-what');
      what.textContent = asWritten(work.name);
      row.append(what, el('p', 'credits-by', 'ui.credits.by', { author: asWritten(work.author) }), links(work.page, work.licence));
    }
    row.append(el('p', 'credits-used', 'ui.credits.used_for', { what: asWritten(group.title) }));
  } else {
    const what = el('p', 'credits-what');
    what.textContent = asWritten(group.title);
    row.append(what, el('p', 'credits-by', 'ui.credits.by', { author: asWritten(group.author) }));
    const [first, ...more] = group.licences;
    const linkRow = links(group.source, first ?? null);
    for (const licence of more) linkRow.append(externalLink('aside-link', licence.page, 'ui.credits.licence_link', { licence: asWritten(licence.name) }));
    row.append(linkRow);
  }
  // A licence that asks for credit is told whether the files were changed, and how (CONTRIBUTING section 4).
  if (group.attribution) row.append(group.changed ? el('p', 'credits-changed', 'ui.credits.changed', { change: asWritten(group.changed) }) : el('p', 'credits-changed', 'ui.credits.unchanged'));
  return row;
}

function libraryRow(library: CreditLibrary): HTMLElement {
  const row = el('li', 'credits-row');
  row.dataset['kind'] = 'library';
  const what = el('p', 'credits-what');
  what.textContent = asWritten(library.name);
  row.append(what, el('p', 'credits-by', 'ui.credits.version', { version: asWritten(library.version) }));
  const linkRow = el('p', 'credits-links');
  linkRow.append(externalLink('aside-link', library.page, 'ui.credits.library_link'), el('span', 'credits-licence', 'ui.credits.licence', { licence: asWritten(library.licence) }));
  row.append(linkRow);
  return row;
}

/** Mounts the credits into `host` (the title's root), with the focus on "Back". */
export function mountCredits(host: HTMLElement, deps: CreditsDeps): Credits {
  const data = deps.data ?? CREDITS;
  const root = el('div', 'title-credits');
  root.setAttribute('role', 'region');
  root.setAttribute('aria-labelledby', 'credits-title');

  const head = el('div', 'credits-head');
  const back = el('button', 'aside-button credits-back', 'ui.credits.back');
  back.type = 'button';
  back.dataset['role'] = 'credits_back';
  back.addEventListener('click', () => deps.onBack());
  const title = el('h1', undefined, 'ui.credits.heading');
  title.id = 'credits-title';
  head.append(back, title);

  const scroll = el('div', 'credits-scroll');
  scroll.dataset['scroll'] = 'credits';
  const sheet = el('div', 'credits-sheet');

  const notice = el('section', 'credits-notice');
  notice.setAttribute('aria-labelledby', 'credits-notice-heading');
  const noticeHead = el('h2', 'credits-heading', 'ui.credits.notice_heading');
  noticeHead.id = 'credits-notice-heading';
  notice.append(noticeHead, el('p', undefined, 'ui.credits.independent'));
  sheet.append(notice);

  const own = section('credits-own', 'ui.credits.own_heading');
  for (const key of OWN_LINES) {
    const row = el('li', 'credits-row is-own');
    row.append(el('p', undefined, key));
    own.list.append(row);
  }
  sheet.append(own.node);

  for (const kind of CREDIT_KINDS) {
    const groups = data.groups.filter((group) => group.kind === kind);
    if (groups.length === 0) continue;
    const part = section(`credits-${kind}`, KIND_HEADINGS[kind]);
    part.node.dataset['kind'] = kind;
    for (const group of groups) part.list.append(groupRow(group));
    sheet.append(part.node);
  }

  if (data.libraries.length > 0) {
    const part = section('credits-libraries', 'ui.credits.libraries_heading');
    for (const library of data.libraries) part.list.append(libraryRow(library));
    sheet.append(part.node);
  }

  const foot = el('div', 'credits-foot');
  foot.append(el('p', undefined, 'ui.credits.full_list'));
  const pageLink = el('p');
  pageLink.append(externalLink('aside-link', PROJECT_PAGE, 'ui.title.project_link'));
  foot.append(pageLink);
  sheet.append(foot);

  scroll.append(sheet);
  root.append(head, scroll);
  host.append(root);
  back.focus({ preventScroll: true });
  return {
    root,
    dispose(): void {
      root.remove();
    },
  };
}
