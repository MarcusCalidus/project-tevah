# Noah's Ark: Cubit by Cubit

Codename Project Tevah. A single-player builder game for the browser, on a 3D map, in real time with pause: time runs while the household works, and you can pause it at any moment to give orders. You direct Noah's household of eight through the decades between the commission and the Flood: they gather timber and tar, build the ark stage by stage as commanded, store food, and warn a violent world.

**Status: unfinished prototype (tier 1, the construction phase). Its content has not yet been checked.**

It is a game about resources, distance and time, not a 4X game: there are no rival nations, no expansion, no combat and no conversion. The lesson its rules carry is obedience in detail over a long time (Genesis 6:22).

The map is true 3D. Its models are built by the project's own Blender scripts or come from free packs, and every asset is listed with its source and licence in `assets/manifest.json`. Sound is played with the Web Audio API: effects and the interface's sounds are synthesized. On desktop and tablet the music is the maintainer's own recordings of the game's pieces, from his album "Noah's Ark: Cubit by Cubit — Symphonic Album"; on a phone, and where memory is scarce, it is played from the game's scores in code. Ambient sound may use recordings (birds, animals, a market's murmur) under CC0 or CC BY 4.0. Every file is on record in `assets/manifest.json`, and the CC BY works are credited in `docs/assets.md`. Narration, if it comes, is pre-made speech clips. No other audio file is shipped. The game plays in English and German, on desktop, tablet and a phone held sideways.

## Play

**Play online: https://marcuscalidus.github.io/project-tevah/**

New to games like this? Read [How to play](docs/how-to-play.md) (German: [So spielst du](docs/how-to-play.de.md)).

The online version is built and published by GitHub Pages from the `main` branch.

To run it from this repository you need Node 26:

```
npm install
npm run dev
```

## About the content

This is an independent, non-commercial project. It is not produced, endorsed or reviewed by Jehovah's Witnesses or by jw.org. It is free of charge and free of advertising.

The game follows the scriptural understanding of Jehovah's Witnesses and the New World Translation of the Holy Scriptures (Study Edition); the German version follows the German edition. Verses are told in the game's own words with their references and a link to wol.jw.org, and no text, artwork or other material of jw.org is reproduced.

The account leaves many details open: where the ark was built, with which tools, how the work was divided. Everything the game adds there is a game assumption, and the in-game notes view says so entry by entry. Every text in the game is marked "not yet checked" until the maintainer has checked it by hand.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) first; its rules bind every change. How the code is laid out is in [docs/development.md](docs/development.md), and the game's rules are in [docs/rtwp-rules.md](docs/rtwp-rules.md) (they build on [docs/tier1-rules.md](docs/tier1-rules.md)).

## Credits

Third-party textures and models are used under the CC0 licence and are listed with their sources and authors in [docs/assets.md](docs/assets.md).

## License

Not open source. See [LICENSE](LICENSE).
