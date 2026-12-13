import { nameGame } from '../public/dictionary.js'
import lock from '../package-lock.json' with { type: 'json' }
import samples from './sources.json' with { type: 'json' }
import { enginePath, strikePath, strikes } from '../public/recordings.js'

function dependency(name) {
  const { version, license } = lock.packages['node_modules/' + name]
  if (!license) throw Error('Missing license for ' + name)
  return { license, link: `[${name} ${version}](https://www.npmjs.com/package/${name}/v/${version})` }
}

export function credits() {
  const suppliers = [
    ['Kanit', '@fontsource/kanit', 'kanit'],
    ['Outfit', '@fontsource-variable/outfit', 'outfit'],
    ['Phosphor Icons', '@phosphor-icons/core', 'phosphor'],
  ]
  const notices = suppliers.map(([title, name, file]) => {
    const { link, license } = dependency(name)
    return `| ${title} | ${link} | [${license}](public/art/${file}.LICENSE) |`
  })
  const ws = dependency('ws')
  const vsco = samples.filter(({ url }) => url.includes('/sgossner/VSCO-2-CE/')).length
  const vcsl = samples.filter(({ url }) => url.includes('/sgossner/VCSL/')).length
  if (vsco + vcsl !== samples.length || samples.length !== strikes.length)
    throw Error('Review the instrument credits for the current sample bank')

  return `# ${nameGame} credits

These notices cover the third-party components listed below.

## Fonts and icons

The game uses Latin web fonts and a selection of Phosphor symbols. Keep the linked copyright and license notices with these files when redistributing them.

| Asset | Source | License and copyright |
| --- | --- | --- |
${notices.join('\n')}

## Sound recordings

The source recordings for both banks carry the [CC0 1.0 dedication](https://creativecommons.org/publicdomain/zero/1.0/).

- The [instrument bank](public/${strikePath}) uses two collections by Versilian Studios. It combines ${vsco} samples from [VSCO 2 Community Edition](https://versilian-studios.com/vsco-community/) and ${vcsl} from the [Versilian Community Sample Library](https://versilian-studios.com/vcsl/). The [source manifest](scripts/sources.json) identifies each recording. The [bank builder](scripts/bank.js) trims and normalizes the samples for playback.
- The [engine loops](public/${enginePath}) use GiocoSound’s exterior recordings of a BMW 120d at [low RPM](https://freesound.org/people/GiocoSound/sounds/401556/) and [high RPM](https://freesound.org/people/GiocoSound/sounds/401551/). The [engine builder](scripts/engine.js) filters and crossfades both recordings into loops.

## Multiplayer server

The [server build](scripts/build.js) bundles ${ws.link} and embeds its ${ws.license} license and copyright notice in the server file. Retain that notice when sharing the bundle.

The [dependency lockfile](package-lock.json) records the versions and licenses of the packages used to build and test the game.
`
}
