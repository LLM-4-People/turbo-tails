<h1 align="center">
  <a href="#play"><img src="public/art/social.jpg" width="100%" alt="Turbo Tails"></a>
</h1>

<p align="center">
  <strong>3D kart racing in your browser</strong><br>
  Solo · Two-player split screen · Up to 12 online<br>
  Français · English · Español
</p>

<p align="center">
  <a href="#play"><strong>Play</strong></a> ·
  <a href="https://github.com/LLM-4-People/turbo-tails/releases/latest/download/turbo-tails.zip">Download</a> ·
  <a href="#controls">Controls</a> ·
  <a href="#host-a-race">Host a race</a> ·
  <a href="https://github.com/LLM-4-People/turbo-tails/releases">Releases</a> ·
  <a href="CREDITS.md">Credits</a>
</p>

**Try three laps of Baie Azur.** Put Roxy in the Sprint for a quick launch. Hold a drift through the first bend, then release it for a turbo. Roxy charges the boost 30% faster. Each lap brings a different stretch of sky, deep water or glacial ice. The game shuffles their order at the start.

<p align="center">
  <a href="docs/grid.webp"><img src="docs/grid.webp" width="49%" alt="12 karts on the starting grid at Baie Azur"></a>
  <a href="docs/race.webp"><img src="docs/race.webp" width="49%" alt="Kiko driving the Raie at Canyon Solaire"></a>
</p>

- **Choose a line.** A shortcut might mean jumping a gap. The longer road has boost pads. Watch for fog, sandstorms and ice on the next lap.
- **Pick your kart.** Pair 12 drivers with 12 karts. Collect 13 kinds of items from question-mark bubbles and stack them for later.
- **Make a cup.** Set 1–5 laps on any of 12 circuits. Queue up to 12 races, leave a slot for a surprise and chase the points lead. Watch the finish replay before the next race.

## Play

**[Download the game](https://github.com/LLM-4-People/turbo-tails/releases/latest/download/turbo-tails.zip)** · Node.js `>=22.14`

Extract both files into the same folder. Open a terminal there and run `node server.mjs`. The ZIP includes all game assets and server dependencies.

**Docker** · [GitHub Container Registry](https://github.com/LLM-4-People/turbo-tails/pkgs/container/turbo-tails)

```sh
docker run --rm -p 3000:3000 ghcr.io/llm-4-people/turbo-tails:latest
```

For a private image, [sign in to the registry](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry#authenticating-to-the-container-registry) first. You can also build the image locally with `docker build -t ghcr.io/llm-4-people/turbo-tails:latest .` from the source directory.

**From source** · Node.js `>=22.14` and npm

```sh
git clone https://github.com/LLM-4-People/turbo-tails.git
cd turbo-tails
npm ci
npm start
```

Open **[localhost:3000](http://localhost:3000)**. Choose **Quick race** or try the **Tutorial**, which waits for you to complete each move.

The game follows your browser’s language preferences. Use the **globe** on the title screen or **Settings → General → Language** to switch at any time. **Automatic** follows the browser again. Your choice is saved on this device and other racers can each use a different language.

## Controls

| Action | QWERTY P1 / P2 | PlayStation / Xbox |
| --- | --- | --- |
| Steer | ← → / A D | Left stick |
| Accelerate | ↑ / W | R2 / RT |
| Brake | ↓ / S | L2 / LT |
| Drift | Right Shift / Left Shift | R1 / RB |
| Use item | Enter / Space | Square / X |
| Camera | C / V | R3 / RS |
| Pause | P / O | Options / Menu |

**In the air and underwater, drift to climb and brake to descend.** Remap either player's controls in **Settings**. On mobile, use touch or a gamepad. For split screen, press a button on each controller and choose **Multiplayer → Split screen**.

## Host a race

Create a room in **Multiplayer** and share the server address and 5-character code. Vote on a circuit or run a cup. Bots fill open spots on a grid of 4–12 karts.

- **LAN** · Use the host's network address and port. `HOST` and `PORT` default to `0.0.0.0:3000`.
- **Internet** · Set `SITE_ORIGIN` to the public HTTPS origin. Forward the original host header and WebSocket upgrades on `/race` through your proxy, or supply `TLS_KEY` and `TLS_CERT` file paths for direct HTTPS.
- **Rooms** · Each server keeps its rooms in memory. `MAX_ROOMS` defaults to 128. Use `INVITE_ORIGIN` to override local invite links. See [all settings](scripts/runtime.js).

## Contribute

[![CI](https://github.com/LLM-4-People/turbo-tails/actions/workflows/ci.yml/badge.svg)](https://github.com/LLM-4-People/turbo-tails/actions/workflows/ci.yml) · [Workflow](.github/workflows/ci.yml)

- **Test** with `npm test`. For the complete browser and artwork checks, use the [CI toolchain](scripts/ci-verify.sh). It pins Chromium because browser versions can produce different pixels.
- **Translate** by editing [the message catalog](public/dictionary.js). Each row holds French, English and Spanish in that order. Proper names have one spelling, shared by all players. Keep numbered placeholders such as `{0}` intact. The build sends a player just the selected language. Tests catch missing keys, placeholder mismatches and hardcoded labels.
- **Build** with `npm run build`. Keep `dist/server.mjs` and `dist/client.bin` together and start the bundle with `node dist/server.mjs`.
- **Update docs** through the [README](scripts/readme.js) and [credits](scripts/credits.js) producers. [Register](scripts/docs.js) new Markdown files, run `npm run docs` and verify with `npm run docs:check`. Recreate the screenshots with `npm run gallery`.

Open a pull request against `main` and request an independent review. After checks pass on `main`, the [release workflow](.github/workflows/release.yml) publishes the tested game ZIP and a container for Linux on amd64 and arm64. The same build is available by version, commit and `latest`.

The first version is `v1.0.0`. After that, a breaking change (`!` or `BREAKING CHANGE:`) bumps the major version, `feat:` bumps the minor, and other changes bump the patch.

If publishing fails, rerun the failed jobs in Actions. The publisher verifies the commit, ZIP and image digest before restoring any missing tags. If the verified artifact expired before publication, rerun all jobs for the current main commit. Older drafts starting with `pending-` can stay in place. If a draft already uses the final version tag, inspect it before retrying.
