/** The project's page: the licence and the sources of the assets are there. */
export const PROJECT_PAGE = 'https://github.com/MarcusCalidus/project-tevah';
/** The list of every asset file with its source and licence: docs/assets.md in the repository, as GitHub shows it (the README links it too). */
export const ASSET_LIST_PAGE = `${PROJECT_PAGE}/blob/main/docs/assets.md`;
/** The full guide to playing, on the project's page: `docs/how-to-play.md` (English) and `docs/how-to-play.de.md` (German) on the default branch. */
export const HOW_TO_PLAY_PAGES = {
  en: `${PROJECT_PAGE}/blob/main/docs/how-to-play.md`,
  de: `${PROJECT_PAGE}/blob/main/docs/how-to-play.de.md`,
} as const;
