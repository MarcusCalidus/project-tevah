/**
 * The two typefaces and the first picture (CONTRIBUTING section 4: text never changes face in view). Asks for both files,
 * waits for them at most `limitMs`, and, only if they have arrived, sets the class `fonts-loaded` on the root, which is what
 * makes the style sheet name them. Called before the first screen is drawn. Without the class the visit stays in the system
 * fonts, however late the files come: they are in the browser's cache for the next visit.
 */
export const FONT_LIMIT_MS = 1500;

/** Each face once; a variable font is one file for every weight. */
const FACES: readonly string[] = ['400 1em "Literata"', '400 1em "Source Sans 3"'];

export async function settleFonts(limitMs: number = FONT_LIMIT_MS): Promise<boolean> {
  const loaded = Promise.all(FACES.map((face) => document.fonts.load(face)))
    .then((lists) => lists.every((list) => list.length > 0))
    .catch(() => false);
  const limit = new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), limitMs));
  const ok = await Promise.race([loaded, limit]);
  if (ok) document.documentElement.classList.add('fonts-loaded');
  return ok;
}
