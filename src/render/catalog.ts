/**
 * What `assets/manifest.json` says the game ships, as relative addresses (assets.ts loads them).
 * Pure: no browser needed.
 */

export interface TextureSet {
  readonly colour?: string;
  readonly normal?: string;
  readonly rough?: string;
}

export interface Catalog {
  /** Model files by name (file name without `.glb`), as relative addresses, in the manifest's order. */
  readonly models: ReadonlyMap<string, string>;
  /** Texture sets by folder name. */
  readonly textures: ReadonlyMap<string, TextureSet>;
  /** Picture files by path without extension (`needle_cards/needle_twig`). */
  readonly pictures: ReadonlyMap<string, string>;
  /** The sky for image-based light, if there is one. */
  readonly sky: string | null;
}

/** The manifest's file entries, read loosely: any object with a `files` array of entries with a `path`. */
export function catalogFrom(manifest: unknown): Catalog {
  const models = new Map<string, string>();
  const textures = new Map<string, { colour?: string; normal?: string; rough?: string }>();
  const pictures = new Map<string, string>();
  let sky: string | null = null;
  const files = manifest && typeof manifest === 'object' && Array.isArray((manifest as { files?: unknown }).files) ? ((manifest as { files: unknown[] }).files as unknown[]) : [];
  const paths = files
    .map((f) => (f && typeof f === 'object' && typeof (f as { path?: unknown }).path === 'string' ? (f as { path: string }).path : null))
    .filter((p): p is string => p !== null && /^assets\/[A-Za-z0-9_./-]+$/.test(p) && !p.includes('..'))
    .sort();
  for (const path of paths) {
    const rel = path.slice('assets/'.length);
    const url = `./${rel}`;
    let m = /^models\/([a-z0-9_]+)\.glb$/.exec(rel);
    if (m) {
      models.set(m[1] as string, url);
      continue;
    }
    m = /^textures\/([a-z0-9_]+)\/\1_(color|normal|rough)\.(webp|png|jpg)$/.exec(rel);
    if (m) {
      const set = textures.get(m[1] as string) ?? {};
      const which = m[2] === 'color' ? 'colour' : (m[2] as 'normal' | 'rough');
      set[which] = url;
      textures.set(m[1] as string, set);
      continue;
    }
    if (/^textures\/sky\/.+\.hdr$/.test(rel)) {
      sky = url;
      continue;
    }
    m = /^textures\/([a-z0-9_]+\/[a-z0-9_]+)\.(png|webp)$/.exec(rel);
    if (m) pictures.set(m[1] as string, url);
  }
  return { models, textures, pictures, sky };
}
