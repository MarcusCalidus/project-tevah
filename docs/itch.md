# Putting the game on itch.io

The game is a static website. itch.io plays an HTML5 game from one ZIP file that has `index.html` at its top. Its own page on the subject is <https://itch.io/docs/creators/html5>; read it again before an upload, because it may change.

## Where the ZIP is

After every merge into `main`, CI (job `itch` of `.github/workflows/ci.yml`) makes the ZIP from the site that the gate checked and keeps it for 90 days:

1. Open the run of the merge in the repository's Actions tab.
2. Under "Artifacts", download `itch-<commit>`. GitHub wraps it in a ZIP of its own: unpack that once and you have the ZIP for itch.io (`project-tevah-<commit>.zip`).
3. Nothing is uploaded for you. There is no key or account in CI, on purpose.

To make the same ZIP on your own machine: `npm run build && npm run package:itch`. It writes `out/itch/project-tevah-<commit>.zip` and refuses a site that itch.io would refuse (more than 1,000 files, a path over 240 characters, a file over 200 MB or all files over 500 MB, an address that starts with `/` or `http`, two names that differ only in case, a ready-compressed `.gz` or `.br` file, no `index.html`). The same files give the same ZIP, byte for byte.

## Uploading by hand

On the game's project page, add a file, choose the ZIP and tick the box that says it will be played in the browser. Settings that fit this game, as the project page offers them:

- Embed the game in the page with a size that fits a landscape window; a width of about 1280 and a height of about 720 is a start, and the game adapts to the frame. The page has a "click to launch in fullscreen" choice and can show a fullscreen button; both are fine for this game.
- Turn "Mobile friendly" on: the game has its own layout for a phone held sideways and asks an upright phone to be turned. If the project page offers a setting for the orientation, choose landscape.
- Music starts at the player's first tap, click or key press. That should work inside the frame as it does on the site, but sound and fullscreen were not tried when the package was proved in a frame: try both after the first upload.
- A saved game belongs to the address it was made at. A game saved on the project's own site is not there on itch.io, and the other way round.

## What the project's own rules say

`CONTRIBUTING.md` section 1 asks that the game stays free of charge and free of advertising, and that the game and its pages are not marketed with the name, logo or authority of jw.org or of Jehovah's Witnesses. The lead's advice from that, for the page on itch.io: set no price and add no advertising, and put the README's sentence on the page, that this is an independent, non-commercial project which Jehovah's Witnesses and jw.org do not produce, endorse or review.

[LICENSE](../LICENSE) lets people play the game at its official address, which the README gives, and lets nobody but the maintainer publish or host a copy without his written permission. A page on itch.io is the maintainer's own upload. Whether the README should name it as a second official address is his to decide before the first upload.
