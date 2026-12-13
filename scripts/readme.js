import { readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import project from '../package.json' with { type: 'json' }
import { axes, buttonLabel, createBindings } from '../public/bindings.js'
import { cupLimit } from '../public/cup.js'
import * as messages from '../public/dictionary.js'
import { languages } from '../public/locale.js'
import { racePath } from '../public/network.js'
import { codeSize } from '../public/paddock.js'
import { circuits, items, kartSpecs, maxLaps, maxRacers, minRacers, pilotSpecs } from '../public/track.js'
import { clientArchive } from './delivery.js'
import { gallery, scenes } from './gallery-scenes.js'
import { metaFields } from './preview.js'
import { runtimeLimits, serverOptions } from './runtime.js'

function controls() {
  // The game stores physical keyboard codes and standard gamepad indices.
  // Print the primary assignments in English using the in-game legends.
  const words = new Map(Object.values(messages).filter(Array.isArray).map(([french, english]) => [french, english]))
  const label = text => words.get(text) ?? text
  const { getBindings, keyLabel } = createBindings()
  const drivers = getBindings()
  const [first] = drivers
  const actions = {
    steer: 'Steer', gas: 'Accelerate', brake: 'Brake', drift: 'Drift',
    use: 'Use item', camera: 'Camera', pause: 'Pause',
  }
  return Object.entries(actions).map(([action, title]) => {
    const keys = drivers.map(({ keys }) => {
      const key = name => label(keyLabel(keys[name][0]))
      return action === 'steer' ? key('left') + ' ' + key('right') : key(action)
    })
    const pads = ['PlayStation', 'Xbox'].map(id => action === 'steer'
      ? label(axes[first.axis]) : label(buttonLabel(first.buttons[action][0], { id })))
    return '| ' + title + ' | ' + keys.join(' / ') + ' | ' + [...new Set(pads)].join(' / ') + ' |'
  }).join('\n')
}

export function readme(root) {
  const game = readFileSync(join(root, 'public/index.html'), 'utf8')
  const hero = posix.join('public', metaFields(game)['og:image'])
  const repo = project.repository.url.replace(/^git\+/, '').replace(/\.git$/, '')
  const image = 'ghcr.io' + new URL(repo).pathname.toLowerCase()
  const ci = repo + '/actions/workflows/ci.yml'
  const entry = posix.normalize(project.imports['#release'])
  const archive = posix.join(posix.dirname(entry), clientArchive)
  const { host, port } = serverOptions({})
  const pilot = pilotSpecs.find(p => p.chargeRate > 1)
  const start = kartSpecs.reduce((a, b) => a.launch > b.launch ? a : b)
  const charge = Math.round(100 * (pilot.chargeRate - 1))

  const shots = scenes.map(({ file, tick, circuit, skin, car, racers }) => {
    const src = gallery + file
    const view = tick < 0 ? `${racers} karts on the starting grid at ${circuits[circuit]}`
      : `${pilotSpecs[skin].name} driving the ${kartSpecs[car].name} at ${circuits[circuit]}`
    return `  <a href="${src}"><img src="${src}" width="49%" alt="${view}"></a>`
  }).join('\n')

  return `<h1 align="center">
  <a href="#play"><img src="${hero}" width="100%" alt="${messages.nameGame}"></a>
</h1>

<p align="center">
  <strong>3D kart racing in your browser</strong><br>
  Solo · Two-player split screen · Up to ${maxRacers} online<br>
  ${Object.values(languages).join(' · ')}
</p>

<p align="center">
  <a href="#play"><strong>Play</strong></a> ·
  <a href="${repo}/releases/latest/download/${project.name}.zip">Download</a> ·
  <a href="#controls">Controls</a> ·
  <a href="#host-a-race">Host a race</a> ·
  <a href="${repo}/releases">Releases</a> ·
  <a href="CREDITS.md">Credits</a>
</p>

**Try three laps of ${circuits[0]}.** Put ${pilot.name} in the ${start.name} for a quick launch. Hold a drift through the first bend, then release it for a turbo. ${pilot.name} charges the boost ${charge}% faster. Each lap brings a different stretch of sky, deep water or glacial ice. The game shuffles their order at the start.

<p align="center">
${shots}
</p>

- **Choose a line.** A shortcut might mean jumping a gap. The longer road has boost pads. Watch for fog, sandstorms and ice on the next lap.
- **Pick your kart.** Pair ${pilotSpecs.length} drivers with ${kartSpecs.length} karts. Collect ${items.filter(Boolean).length} kinds of items from question-mark bubbles and stack them for later.
- **Make a cup.** Set 1–${maxLaps} laps on any of ${circuits.length} circuits. Queue up to ${cupLimit} races, leave a slot for a surprise and chase the points lead. Watch the finish replay before the next race.

## Play

**[Download the game](${repo}/releases/latest/download/${project.name}.zip)** · Node.js \`${project.engines.node}\`

Extract both files into the same folder. Open a terminal there and run \`node ${posix.basename(entry)}\`. The ZIP includes all game assets and server dependencies.

**Docker** · [GitHub Container Registry](${repo}/pkgs/container/${project.name})

\`\`\`sh
docker run --rm -p ${port}:${port} ${image}:latest
\`\`\`

For a private image, [sign in to the registry](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry#authenticating-to-the-container-registry) first. You can also build the image locally with \`docker build -t ${image}:latest .\` from the source directory.

**From source** · Node.js \`${project.engines.node}\` and npm

\`\`\`sh
git clone ${repo}.git
cd ${project.name}
npm ci
npm start
\`\`\`

Open **[localhost:${port}](http://localhost:${port})**. Choose **Quick race** or try the **Tutorial**, which waits for you to complete each move.

The game follows your browser’s language preferences. Use the **globe** on the title screen or **Settings → General → Language** to switch at any time. **Automatic** follows the browser again. Your choice is saved on this device and other racers can each use a different language.

## Controls

| Action | QWERTY P1 / P2 | PlayStation / Xbox |
| --- | --- | --- |
${controls()}

**In the air and underwater, drift to climb and brake to descend.** Remap either player's controls in **Settings**. On mobile, use touch or a gamepad. For split screen, press a button on each controller and choose **Multiplayer → Split screen**.

## Host a race

Create a room in **Multiplayer** and share the server address and ${codeSize}-character code. Vote on a circuit or run a cup. Bots fill open spots on a grid of ${minRacers}–${maxRacers} karts.

- **LAN** · Use the host's network address and port. \`HOST\` and \`PORT\` default to \`${host}:${port}\`.
- **Internet** · Set \`SITE_ORIGIN\` to the public HTTPS origin. Forward the original host header and WebSocket upgrades on \`${racePath}\` through your proxy, or supply \`TLS_KEY\` and \`TLS_CERT\` file paths for direct HTTPS.
- **Rooms** · Each server keeps its rooms in memory. \`MAX_ROOMS\` defaults to ${runtimeLimits().maxRooms}. Use \`INVITE_ORIGIN\` to override local invite links. See [all settings](scripts/runtime.js).

## Contribute

[![CI](${ci}/badge.svg)](${ci}) · [Workflow](.github/workflows/ci.yml)

- **Test** with \`npm test\`. For the complete browser and artwork checks, use the [CI toolchain](scripts/ci-verify.sh). It pins Chromium because browser versions can produce different pixels.
- **Translate** by editing [the message catalog](public/dictionary.js). Each row holds French, English and Spanish in that order. Proper names have one spelling, shared by all players. Keep numbered placeholders such as \`{0}\` intact. The build sends a player just the selected language. Tests catch missing keys, placeholder mismatches and hardcoded labels.
- **Build** with \`npm run build\`. Keep \`${entry}\` and \`${archive}\` together and start the bundle with \`node ${entry}\`.
- **Update docs** through the [README](scripts/readme.js) and [credits](scripts/credits.js) producers. [Register](scripts/docs.js) new Markdown files, run \`npm run docs\` and verify with \`npm run docs:check\`. Recreate the screenshots with \`npm run gallery\`.

Open a pull request against \`main\` and request an independent review. After checks pass on \`main\`, the [release workflow](.github/workflows/release.yml) publishes the tested game ZIP and a container for Linux on amd64 and arm64. The same build is available by version, commit and \`latest\`.

The first version is \`v${project.version}\`. After that, a breaking change (\`!\` or \`BREAKING CHANGE:\`) bumps the major version, \`feat:\` bumps the minor, and other changes bump the patch.

If publishing fails, rerun the failed jobs in Actions. The publisher verifies the commit, ZIP and image digest before restoring any missing tags. If the verified artifact expired before publication, rerun all jobs for the current main commit. Older drafts starting with \`pending-\` can stay in place. If a draft already uses the final version tag, inspect it before retrying.
`
}
