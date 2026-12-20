# Checkpoint: 32e

Date: 2026-12-18

Screenshots of the built game at 1440×900 (desktop), 1180×820 (tablet) and 844×390 (landscape phone), in English and German, and of a phone held upright (390×844, the rotate screen) in each language.

## Files

- `desktop-en.png`
- `desktop-de.png`
- `tablet-en.png`
- `tablet-de.png`
- `phone-landscape-en.png`
- `phone-landscape-de.png`
- `phone-portrait-en.png`
- `phone-portrait-de.png`
- `title-*.png`, `title-unchecked-*.png`, `title-saved-*.png`, `credits-*.png`, `credits-scrolled-*.png`: the title's views (`--title`), at the three sizes in both languages
- `start-*.png`, `midgame-*.png`, `late-*.png`, `complete-*.png`: the play screen on four fixtures (`--fixture <name> --name <name>`), at the three sizes and the upright phone in both languages

## What changed

This is the checkpoint at the end of the refactor to real time with pause (issue 37, steps 17 to 32e). The page that opens is the game in real time: there is no turn-based page any more.

- The pictures without a prefix are the page as a new visitor gets it: the title, with "New game".
- `title-saved` and the credits are reached through the page's own interface since step 32e: the tool starts a game, lets it save and loads the page again; the credits open from their button on the title.
- The four fixtures are games of the turn-based version at four points (the start, the middle, late, the finished ark). The game in real time carries each over as it carries over a player's saved game, so each opens paused with the notice "Carried over" and the family at home without work.

## What to look at

- The title with a saved game at 1440×900: the plaque holds six buttons now and its last line (about the license) is cut at the lower edge; the plaque scrolls. At 844×390 it scrolls as before.
- The play screen: the strip of stocks with the round buttons, the family at the left, the notices at the right, the time bar at the lower right, in English and German.
- `complete-*`: the finished ark behind the closing's panel.
- The phone held upright shows the request to turn it.
