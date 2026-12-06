# Checkpoint: home

Date: 2026-12-06

The home scene again, after the review of the 2026-12-05 pictures. Taken with `npm run checkpoint -- home --fixture start` and `--fixture midgame`.

## Files

- `start-home-{desktop,tablet,phone-landscape}-en.png`: a new campaign; the family sits together in the evening by the home.
- `midgame-home-{desktop,tablet,phone-landscape}-en.png`: mid-game, the ark's east end (walls whole) beside the home.
- `midgame-market-desktop-en.png`: a settlement's smith at his anvil, the market stalls.
- `midgame-nephilim-desktop-en.png`: a Nephilim figure in an unsafe region.
- `*-phone-portrait-{en,de}.png`: the rotate screen.

## What changed

- The sun stands in the south-east (morning light, `src/art/light.ts`): the house fronts, the ark's long south wall and its east end are lit, and every shadow falls to the north-west, away from the viewer and off the home. The planning view's marks and the art's pen take the same direction.
- The smith's coals are a dull dark red-brown bed with a faint warm tone (`src/render/coals.ts`), never white.
- Nothing stands in the mist that spills over the border of an unexplored hex; unexplored land lies level under the mist and is painted in one plain tone.
- The tools by the hewing trestle lie at a slant; the worn paths fork further apart.

## What to look at

- Section 3: the tools (in `midgame` they lie by the hewing trestle, west of these pictures), the paths' forks south-west of the home, the coals under the smithy's roof.
