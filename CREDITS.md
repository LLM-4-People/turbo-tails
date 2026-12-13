# Turbo Tails credits

These notices cover the third-party components listed below.

## Fonts and icons

The game uses Latin web fonts and a selection of Phosphor symbols. Keep the linked copyright and license notices with these files when redistributing them.

| Asset | Source | License and copyright |
| --- | --- | --- |
| Kanit | [@fontsource/kanit 5.3.1](https://www.npmjs.com/package/@fontsource/kanit/v/5.3.1) | [OFL-1.1](public/art/kanit.LICENSE) |
| Outfit | [@fontsource-variable/outfit 5.3.1](https://www.npmjs.com/package/@fontsource-variable/outfit/v/5.3.1) | [OFL-1.1](public/art/outfit.LICENSE) |
| Phosphor Icons | [@phosphor-icons/core 2.1.1](https://www.npmjs.com/package/@phosphor-icons/core/v/2.1.1) | [MIT](public/art/phosphor.LICENSE) |

## Sound recordings

The source recordings for both banks carry the [CC0 1.0 dedication](https://creativecommons.org/publicdomain/zero/1.0/).

- The [instrument bank](public/art/combo.mp3) uses two collections by Versilian Studios. It combines 4 samples from [VSCO 2 Community Edition](https://versilian-studios.com/vsco-community/) and 10 from the [Versilian Community Sample Library](https://versilian-studios.com/vcsl/). The [source manifest](scripts/sources.json) identifies each recording. The [bank builder](scripts/bank.js) trims and normalizes the samples for playback.
- The [engine loops](public/art/engine.mp3) use GiocoSound’s exterior recordings of a BMW 120d at [low RPM](https://freesound.org/people/GiocoSound/sounds/401556/) and [high RPM](https://freesound.org/people/GiocoSound/sounds/401551/). The [engine builder](scripts/engine.js) filters and crossfades both recordings into loops.

## Multiplayer server

The [server build](scripts/build.js) bundles [ws 8.23.2](https://www.npmjs.com/package/ws/v/8.23.2) and embeds its MIT license and copyright notice in the server file. Retain that notice when sharing the bundle.

The [dependency lockfile](package-lock.json) records the versions and licenses of the packages used to build and test the game.
