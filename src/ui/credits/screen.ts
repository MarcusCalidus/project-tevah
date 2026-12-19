/**
 * The credits, opened from the title (and from the menu over a game) and closed back to it (`../title/screen.ts`). One column of rows
 * that scrolls inside its own surface:
 *  1. the notice that the project is independent, the README's sentence under its own key (a unit test holds the two equal);
 *  2. what the project made itself, in a few plain lines that name the project and no person;
 *  3. every third-party work the game's files come from or are built on, from `data.ts`, which `npm run assets:doc` generates from
 *     `assets/manifest.json`: by kind, each with its own title, its maker, its licence linked to the licence's page, and the link to
 *     its source's page; a changed work under a licence that asks for credit says so, and a copyright notice is kept as written;
 *  4. the code libraries that reach the build, from the same module, each with its licence's text behind a disclosure;
 *  5. where the full list of files stands (`docs/assets.md`, which keeps what each work is and what was done to it).
 * Every heading and label is a key; every name, title, licence, version and legal text is data, shown as written (`asWritten`).
 * Every link opens outside the game (`externalLink`); the game itself asks nothing of those addresses.
 */
import { afterUnderscores, asWritten } from '../../i18n/index.ts';
import type { TextKey } from '../../i18n/index.ts';
import { el, externalLink } from '../panels/base.ts';
import { ASSET_LIST_PAGE, PROJECT_PAGE } from '../title/links.ts';
import { CREDITS } from './data.ts';
import { CREDIT_KINDS } from './types.ts';
import type { CreditKind, CreditLibrary, CreditsData, CreditWork } from './types.ts';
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

function workRow(work: CreditWork): HTMLElement {
  const row = el('li', 'credits-row');
  row.dataset['kind'] = work.kind;
  const what = el('p', 'credits-what');
  // A title that is a file name is one long word: on a narrow screen it may break after an underscore it holds, and nowhere else.
  afterUnderscores(asWritten(work.work)).forEach((piece, i) => {
    if (i > 0) what.append(document.createElement('wbr'));
    what.append(piece);
  });
  const links = el('p', 'credits-links');
  links.append(externalLink('aside-link', work.page, 'ui.credits.source_link'));
  for (const licence of work.licences) {
    links.append(licence.page ? externalLink('aside-link', licence.page, 'ui.credits.licence_link', { licence: asWritten(licence.name) }) : el('span', 'credits-licence', 'ui.credits.licence', { licence: asWritten(licence.name) }));
  }
  row.append(what, el('p', 'credits-by', 'ui.credits.by', { author: asWritten(work.by) }), links);
  // A licence that asks for credit is told that the work was changed (CONTRIBUTING section 4); what was done stays on docs/assets.md.
  if (work.attribution && work.changed) row.append(el('p', 'credits-changed', 'ui.credits.changed'));
  if (work.notice) {
    const notice = el('p', 'credits-legal');
    notice.textContent = asWritten(work.notice);
    row.append(notice);
  }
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
  // The licence's own text, which it asks to be kept with every copy: closed at first, opened by the player.
  const text = el('details', 'credits-licence-text');
  const summary = el('summary', 'credits-licence-summary', 'ui.credits.licence_text');
  const body = el('pre', 'credits-licence-body');
  body.textContent = asWritten(library.licenceText);
  text.append(summary, body);
  row.append(text);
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
    const works = data.works.filter((work) => work.kind === kind);
    if (works.length === 0) continue;
    const part = section(`credits-${kind}`, KIND_HEADINGS[kind]);
    part.node.dataset['kind'] = kind;
    for (const work of works) part.list.append(workRow(work));
    sheet.append(part.node);
  }

  if (data.libraries.length > 0) {
    const part = section('credits-libraries', 'ui.credits.libraries_heading');
    part.node.dataset['kind'] = 'library';
    for (const library of data.libraries) part.list.append(libraryRow(library));
    sheet.append(part.node);
  }

  // The full list: docs/assets.md in the project's repository, with what each work is and what was done to it.
  const foot = el('div', 'credits-foot');
  foot.append(el('p', undefined, 'ui.credits.full_list'));
  const listLink = el('p');
  listLink.append(externalLink('aside-link', ASSET_LIST_PAGE, 'ui.credits.full_list_link'));
  const pageLink = el('p');
  pageLink.append(externalLink('aside-link', PROJECT_PAGE, 'ui.title.project_link'));
  foot.append(listLink, pageLink);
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
