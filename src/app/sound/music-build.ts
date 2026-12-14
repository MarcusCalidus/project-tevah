/**
 * Whether this build has the album's recordings (step 33): set by the build (`tools/music/vite-music.ts`), and false in
 * every build that has no music index, the published one among them, and in the unit tests, which are not built. A
 * build without them makes no request for them.
 */
declare const __TEVAH_MUSIC__: boolean | undefined;

export const MUSIC_IN_BUILD: boolean = typeof __TEVAH_MUSIC__ === 'boolean' && __TEVAH_MUSIC__;
