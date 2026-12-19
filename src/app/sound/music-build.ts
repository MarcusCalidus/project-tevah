/**
 * Whether this build has the album's recordings (steps 33 and 34): set by the build (`tools/music/vite-music.ts`). True in
 * every build of this repository since the recordings are in `assets/` (step 34); false in a build that has no music
 * index, and in the unit tests, which are not built. A build without them makes no request for them.
 */
declare const __TEVAH_MUSIC__: boolean | undefined;

export const MUSIC_IN_BUILD: boolean = typeof __TEVAH_MUSIC__ === 'boolean' && __TEVAH_MUSIC__;
