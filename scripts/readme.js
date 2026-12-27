import { readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import project from '../package.json' with { type: 'json' }
import { axes, buttonLabel, createBindings } from '../public/bindings.js'
import { routes } from '../public/catalog.js'
import { contestTuning } from '../public/contest.js'
import { cupLimit } from '../public/cup.js'
import * as messages from '../public/dictionary.js'
import { languages } from '../public/locale.js'
import { racePath } from '../public/network.js'
import { reportBytes, reportHistory, reportPath, slowMs, stallMs } from '../public/race-report.js'
import { formatField, raceFormats } from '../public/race-rules.js'
import { codeSize } from '../public/paddock.js'
import { circuits, hz, items, kartSpecs, maxLaps, maxRacers, minRacers, pilotSpecs } from '../public/track.js'
import { clientArchive } from './delivery.js'
import { gallery, scenes } from './gallery-scenes.js'
import { metaFields } from './preview.js'
import { runtimeLimits, serverOptions } from './runtime.js'

// Server-side lookups return the French source for circuit tips and controls.
const en = Object.keys(languages).indexOf('en')
const words = new Map(Object.values(messages).filter(Array.isArray).map(row => [row[0], row[en]]))
const label = text => words.get(text) ?? text
function padButton(index) {
  const names = ['PlayStation', 'Xbox'].map(id => label(buttonLabel(index, { id })))
  return [...new Set(names)].join(' / ')
}

function controls() {
  // The game stores physical keyboard codes and standard gamepad indices.
  // Print the primary assignments in English using the in-game legends.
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
    const pads = action === 'steer' ? label(axes[first.axis]) : padButton(first.buttons[action][0])
    return '| ' + title + ' | ' + keys.join(' / ') + ' | ' + pads + ' |'
  }).join('\n')
}

export function readme(root) {
  const game = readFileSync(join(root, 'public/index.html'), 'utf8')
  const hero = posix.join('public', metaFields(game)['og:image'])
  const repo = project.repository.url.replace(/^git\+/, '').replace(/\.git$/, '')
  const [, owner, slug] = new URL(repo).pathname.split('/')
  const demo = `https://${owner.toLowerCase()}.github.io/${slug}/`
  const download = `${repo}/releases/latest/download/${project.name}.zip`
  const image = `ghcr.io/${owner}/${slug}`.toLowerCase()
  const details = {
    elimination: 'The last survivor can win early.',
    potato: 'Each explosion briefly stuns the carrier.',
    heist: 'Parking for ' + contestTuning.dropTicks / hz + ' seconds can cost you the loot.',
    leapfrog: 'Teammates share their place and cup points.',
    echo: 'Your ghost follows your previous lap.',
    chaos: 'In a cup, each rule appears once before any repeats.',
  }
  const formats = Object.entries(raceFormats).map(([key, [name, tip]]) => {
    const text = tip[en].replaceAll('{0}', formatField.parameters[key])
    return '| ' + name[en] + ' | ' + [text, details[key]].filter(Boolean).join(' ') + ' |'
  }).join('\n')
  const worlds = routes.filter(route => route.world)
  const guide = worlds.map(({ name, length, tip }) =>
    '| ' + name + ' | ' + length / 1000 + ' km | ' + label(tip) + ' |').join('\n')
  const ci = repo + '/actions/workflows/ci.yml'
  const entry = posix.normalize(project.imports['#release'])
  const archive = posix.join(posix.dirname(entry), clientArchive)
  const { host, port } = serverOptions({})
  const pilot = pilotSpecs.find(p => p.chargeRate > 1)
  const start = kartSpecs.reduce((a, b) => a.launch > b.launch ? a : b)
  const charge = Math.round(100 * (pilot.chargeRate - 1))
  const [vault, vaultTip] = messages.menuVaultTip[en].replace('{0}', '**' + messages.drift[en] + '**').split(' · ')

  const shots = scenes.map(({ file, tick, circuit, skin, car, racers }) => {
    const src = gallery + file
    const view = tick < 0 ? `${racers} karts on the starting grid at ${circuits[circuit]}`
      : `${pilotSpecs[skin].name} driving the ${kartSpecs[car].name} at ${circuits[circuit]}`
    return `  <a href="${src}"><img src="${src}" width="49%" alt="${view}"></a>`
  }).join('\n')

  return `<h1 align="center">
  <a href="${demo}"><img src="${hero}" width="100%" alt="Play ${messages.nameGame}"></a>
</h1>

<h2 align="center"><a href="${demo}">Play now in your browser</a></h2>

<p align="center">
  3D kart racing · Solo or two-player split screen · No installation<br>
  ${Object.values(languages).join(' · ')}
</p>

<p align="center">
  <a href="#race-formats">Race formats</a> ·
  <a href="#controls">Controls</a> ·
  <a href="#host-a-race">Host up to ${maxRacers} players</a> ·
  <a href="${download}">Server ZIP</a> ·
  <a href="${repo}/releases">Releases</a> ·
  <a href="CREDITS.md">Credits</a>
</p>

**Try three laps of ${messages.nameTinyTrouble} in ${messages.formatPotato[en]}.** Launch off a giant spoon, dodge the cat’s paw and bump a rival to pass the potato before it explodes. Put ${pilot.name} in the ${start.name} for a quick start. Hold a drift through a bend, then release it for a turbo. ${pilot.name} charges the boost ${charge}% faster.

<p align="center">
${shots}
</p>

- **Choose a line.** A shortcut might mean jumping a gap. The longer road has boost pads. Each race shuffles stretches of sky, deep water and ice. Watch for fog and sandstorms.
- **Pick your kart.** Pair ${pilotSpecs.length} drivers with ${kartSpecs.length} karts. Collect ${items.filter(Boolean).length} kinds of items from question-mark bubbles and stack them for later.
- **Make a cup.** Choose from ${circuits.length} circuits and queue up to ${cupLimit} races. Leave a slot for a surprise. Each round awards points by place, with a bonus for the podium.

## Play

**[Open the demo](${demo})** and choose **${messages.quickRace[en]}** for a solo race against bots.

For two players on one device, choose **${messages.splitScreen[en]}** on the title screen. Share a keyboard or connect two controllers and press a button on each. Each player picks their own driver and kart with their assigned controller. Player 1 then chooses the circuit and rules once for both. You can also use the keyboard at any step.

**${messages.tutorial[en]}** waits for you to complete each move. In **${messages.garage[en]}**, pick your driver and kart for the next race.

Use the **globe** on the title screen or **${messages.settings[en]} → ${messages.general[en]} → ${messages.language[en]}** to switch languages. Your browser remembers the choice. Select **${messages.automatic[en]}** to follow your browser’s language again.

### Race formats

On the circuit screen, select **${messages.formatTitle[en]}** to change the rules. Choose up to ${maxLaps} laps. In a cup, the same format applies to every round.

| Mode | How to play |
| --- | --- |
${formats}

**Knocked out in ${messages.formatElimination[en]}?** Your camera follows your split-screen partner if they’re still racing, otherwise a frontrunner. You can still orbit and switch views. Fast-forward starts ${contestTuning.spectatorDelay / hz} seconds after the last human driver is out and can reach ${contestTuning.spectatorMax}× speed. Online rooms stay at normal speed while a player reconnects.

**${messages.formatHeist[en]}** and **${messages.formatLeapfrog[en]}** award points every quarter lap, including the finish. Rivals can keep scoring until everyone finishes or time runs out. Finish order breaks ties, then distance. ${messages.formatLeapfrog[en]} uses each team’s last kart to break ties.

<details>
<summary>Driving tips for ${worlds.length} interactive circuits</summary>

| Circuit | Lap length | What to try |
| --- | ---: | --- |
${guide}

</details>

## Controls

| Action | QWERTY P1 / P2 | PlayStation / Xbox |
| --- | --- | --- |
${controls()}

**${messages.menuAltitudeTip[en]}** Remap either player's controls in **${messages.settings[en]}**.

On a phone, hold it comfortably as the race starts. Tilt to steer, tap the wheel to recenter and brake to override automatic acceleration. Use HTTPS for motion controls and tap **${messages.touchEnable[en]}** if prompted. The arrows work without sensor access. Change tilt sensitivity and touch acceleration in **${messages.settings[en]} → ${messages.controls[en]}**. Keyboard and gamepad controls stay manual unless you enable driving assists.

### ${vault}

Look for cyan chevrons on the guardrails. ${vaultTip} When the chevrons double and turn gold, the gauge reads **${messages.hudStuntRelease[en]}**.

### Replay your finish

Select **${messages.menuReplay[en]}** on the results screen to open the timeline. In split screen, select a finisher’s play button. If the automatic replay starts first, let it finish or select **${messages.homeSkip[en]}**.

| Action | ${messages.keyboard[en]} | PlayStation / Xbox | Touch or mouse |
| --- | --- | --- | --- |
| Pause or resume | ${messages.inputEnterKey[en]} or ${messages.spaceKey[en]} | ${padButton(0)} | Pause or play button |
| Move through the clip | ← → | ${messages.resultDPad[en]} ← → | Drag the timeline |
| ${messages.switchCamera[en]} | ↑ | ${messages.resultDPad[en]} ↑ | Camera button |
| ${messages.replayPass[en]} or finish | ↓ | ${messages.resultDPad[en]} ↓ | Lightning bolt or checkered flag |
| ${messages.replayPhoto[en]} | ${messages.resultTab[en]} to the download button, then ${messages.inputEnterKey[en]} | ${padButton(2)} | Download button |
| Return to results | ${messages.inputEscapeKey[en]} | ${padButton(1)} | ${messages.homeSkip[en]} |

Press ↓ to jump to your last overtake in the clip. Press it again to see the finish. With no overtake, ↓ goes straight to the line. **${messages.replayPhoto[en]}** saves the current view as a JPEG without the playback controls.

## Host a race

Online rooms require the full server. Start it with the ZIP, Docker or the source code below. You can vote on a circuit or run a cup. Bots fill open spots on a grid of ${minRacers}–${maxRacers} karts.

**[Download the server ZIP](${download})** · Node.js \`${project.engines.node}\`

Extract both files into the same folder. Open a terminal there and run \`node ${posix.basename(entry)}\`. The ZIP includes all game assets and server dependencies.

**Docker** · [GitHub Container Registry](${repo}/pkgs/container/${project.name})

\`\`\`sh
docker run --rm --name ${project.name} -p ${port}:${port} ${image}:latest
\`\`\`

Build the same image locally with \`docker build -t ${image}:latest .\` from the source directory.

**From source** · Node.js \`${project.engines.node}\` and npm

\`\`\`sh
git clone ${repo}.git
cd ${project.name}
npm ci
npm start
\`\`\`

Open **[localhost:${port}](http://localhost:${port})** and create a room in **${messages.multiplayer[en]}**. Share the server address and ${codeSize}-character room code with friends. Each player can choose a language on their own device. After a server update, have everyone refresh their game tab before joining so all players use the same multiplayer protocol.

For local play on the full server, choose **${messages.multiplayer[en]} → ${messages.splitScreen[en]}**.

- **LAN** · Use the host's network address and port. \`HOST\` and \`PORT\` default to \`${host}:${port}\`.
- **Internet** · Set \`SITE_ORIGIN\` to the public HTTPS origin. Forward the original host header and WebSocket upgrades on \`${racePath}\` through your proxy, or supply \`TLS_KEY\` and \`TLS_CERT\` file paths for direct HTTPS.
- **Rooms** · Each server keeps its rooms in memory. \`MAX_ROOMS\` defaults to ${runtimeLimits().maxRooms}. Use \`INVITE_ORIGIN\` to override local invite links. See [all settings](scripts/runtime.js).

## Race reports

Open **${messages.settings[en]} → ${messages.general[en]} → ${messages.reportsTitle[en]}**. The game keeps the latest ${reportHistory} attempts in this browser by default. Download them as NDJSON, clear the history or switch recording off. The public demo stays local. On a game server, **${messages.reportsShare[en]}** asks before sending future reports. Changing the setting affects this browser across tabs. Turning sharing off also covers a race in progress. Clearing local history does not delete server logs.

Each report covers the first local driver. It records race settings, language, screen orientation, renderer, input type, finish or exit, progress, timing, gameplay counters and interruptions. It excludes names, room codes, account and device identifiers, raw input, sensor readings, route traces and error messages. A network request still exposes its source address to the host. Review proxy logs separately and set an appropriate retention period.

**For hosts** · Each accepted upload to \`${reportPath}\` produces one JSON line on standard output. The request body is limited to ${reportBytes} bytes. The server allows ${runtimeLimits().clientReportsPerMinute} submissions per minute by default. Set \`CLIENT_REPORTS_PER_MINUTE=0\` to disable collection and hide the sharing option. See [server settings](scripts/runtime.js) for concurrency and timeout limits. Keep raw logs private.

From a source checkout, turn a player export or captured server output into a standalone dashboard. Unrelated log lines are ignored.

\`\`\`sh
npm run --silent insights -- Turbo-Tails-races.ndjson > race-report.html
docker logs ${project.name} | npm run --silent insights > race-report.html
\`\`\`

The second command uses a container named \`${project.name}\`. Open the HTML file locally. Start with **Where to look first** to see how many attempts had stalls, slow frames, long launches or connection trouble. Compare solo and split screen within the same renderer. Select a linked attempt count or a slow stage in **Mode and renderer** to inspect just that group. Use **Compare attempts** to check differences by build, circuit, race format, car, driver, display and input.

Frames longer than ${slowMs} ms count as slow. Those longer than ${stallMs} ms also count as stalls. The dashboard shows which part of a slow frame took more than half of its time. Check input and simulation, feedback such as audio and rumble, drawing commands, and time between callbacks. Mixed frames have no single majority. The browser measures how long drawing commands take to submit. GPU execution time remains unknown. A gap between accepted server updates includes browser scheduling as well as network delays.

The dashboard can read earlier reports alongside new ones. Earlier reports contribute only to measures they contain. Race format comparisons exclude tutorials and earlier reports without a format. A report represents a single player's attempt. Several players can report the same race, so counts cannot identify unique players. Online action estimates use confirmed snapshots and may combine events occurring between updates. Frame timing excludes countdowns, background intervals and network holds. The build label comes from the loaded client in local exports and the receiving server in server logs.

## Check 4K performance

Run \`npm run --silent test:4k\` from a source checkout on a machine with hardware-accelerated Chrome. On Linux, set \`CHROME_BIN\` to the browser executable. The test locks native resolution and drives every circuit solo and in split screen. Each JSON sample includes the actual grid, simulation ticks, frame times and shadow passes. A sample misses the target if it averages below 59 fps or loses native 3840 × 2160 rendering or full shadows.

For shorter comparisons, repeat the same race seed, grid size and sample duration on both builds. These commands cover ${circuits[5]} and ${circuits[9]}, then ${circuits[0]} and ${circuits[1]}. Circuit numbers start at zero.

\`\`\`sh
npm run --silent test:4k -- --seed=5 --racers=${maxRacers} --ms=10500 5 9
npm run --silent test:4k -- --seed=25 --racers=${maxRacers} --ms=10500 0 1
\`\`\`

Samples longer than 30 seconds use ${maxLaps} laps so the race can stay active for the full minute. Lap count affects where weather and alternate routes appear. Compare runs with the same seed and lap count. Frame times also depend on the machine, browser and other running applications.

## Contribute

[![CI](${ci}/badge.svg)](${ci}) · [Workflow](.github/workflows/ci.yml)

- **Test** with \`npm test\`. For the complete browser and artwork checks, use the [CI toolchain](scripts/ci-verify.sh). It pins Chromium because browser versions can produce different pixels.
- **Translate** by editing [the message catalog](public/dictionary.js). Each row holds French, English and Spanish in that order. Proper names have one spelling, shared by all players. Keep numbered placeholders such as \`{0}\` intact. The build sends a player just the selected language. Tests catch missing keys, placeholder mismatches and hardcoded labels.
- **Build** with \`npm run build\`. Keep \`${entry}\` and \`${archive}\` together and start the bundle with \`node ${entry}\`.
- **Update docs** through the [README](scripts/readme.js) and [credits](scripts/credits.js) producers. [Register](scripts/docs.js) new Markdown files, run \`npm run docs\` and verify with \`npm run docs:check\`. Recreate the screenshots with \`npm run gallery\`.

Open a pull request against \`main\` and request an independent review. After checks pass on \`main\`, CI deploys the demo to GitHub Pages. The [release workflow](.github/workflows/release.yml) publishes the tested game ZIP and a container for Linux on amd64 and arm64. The same build is available by version, commit and \`latest\`.

The first version is \`v${project.version}\`. After that, a breaking change (\`!\` or \`BREAKING CHANGE:\`) bumps the major version, \`feat:\` bumps the minor, and other changes bump the patch.

If publishing fails, rerun the failed jobs in Actions. The publisher verifies the commit, ZIP and image digest before restoring any missing tags. If the verified artifact expired before publication, rerun all jobs for the current main commit. Older drafts starting with \`pending-\` can stay in place. If a draft already uses the final version tag, inspect it before retrying.
`
}
