# dsh-skin-kit

A skin toolbox for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH). **Install once, then everything happens in the UI.**

[中文](README.md) · [Make your own skin](docs/DIY指南.md) · [Troubleshooting](docs/TROUBLESHOOTING.md)

[![Node.js >=18.17](https://img.shields.io/badge/node-%3E%3D18.17-339933)](https://nodejs.org/) [![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

![DSH Desktop with dsh-skin-kit](docs/images/workshop-current.png)

## What it does

- **Ten built-in wallpaper skins**, each pairing one packaged image with a complete UI palette.
- **Switching skins needs no restart.** Click a card, the UI changes.
- **Three live sliders**: main-UI panel opacity, wallpaper blur, wallpaper brightness. The entire Settings dialog stays fixed at 70%, while the UI outside Settings remains freely adjustable.
- **Turn your own image or video into a skin.** Every upload creates a new gallery card. mp4/webm keeps its original bytes, resolution, frame rate and colour; ffmpeg samples colours and only optimizes images or converts other video formats.
- **Share what you tuned.** Export a single `.dshskin` file carrying palette, parameters and wallpaper; whoever imports it gets exactly the same look.
- **Health check and clean uninstall.** DSH fails to boot when a profile lists a bundle it cannot resolve. `doctor` finds those — including dangling entries other tools left behind.

## Quick start

```sh
# Install into DSH (desktop profile by default, then web)
npx github:mysn777/dsh-skin-kit install

# Restart DSH once, then open Settings → 皮肤工坊 (Skin Workshop)
```

Prefer the terminal?

```sh
npx github:mysn777/dsh-skin-kit list
npx github:mysn777/dsh-skin-kit use fuji-night
npx github:mysn777/dsh-skin-kit set alpha=0.5 blur=12
```

Turn your own media into a skin:

```sh
dsh-skin-kit diy ./wallpaper.jpg --name "My skin"
dsh-skin-kit diy ./city-night.mp4 --name "Night drive"
```

For more static or animated wallpapers, see [哲风壁纸](https://haowallpaper.com/homeView). It is an independent third-party site with no affiliation, sponsorship or authorization relationship with this project. This project does not mirror or redistribute its assets; verify each asset's license and follow the site's terms and the original creator's rights.

> Requires Node.js ≥ 18.17. **No pnpm needed** — most DSH desktop users don't have it, so this tool wires the profile itself. ffmpeg is optional for colour sampling, image optimization and conversion of non-mp4/webm video; mp4/webm is not transcoded.

## Built-in skins

| id | Name | Style |
|---|---|---|
| `bikini-breeze` | Bikini Breeze | Bright ocean blue with coral accents |
| `chalk-cliffs` | Chalk Cliffs | Coastal grassland in a soft light palette |
| `cloud-orbit` | Cloud Orbit | Blue Earth against black space |
| `cold-anime` | Cold Anime | Snowy blue-grey with icy highlights |
| `fuji-night` | Fuji Night | Deep blue mountain and a warm-lit shop |
| `glacier-river` | Glacier River | Alpine river with cool teal accents |
| `ocean-avenue` | Ocean Avenue | Violet sunset and street signs |
| `seaside-study` | Seaside Study | Sunny sea, books and warm wood |
| `skyward-blue` | Skyward Blue | Blue sky and tree canopy |
| `twilight-lake` | Twilight Lake | Blue-hour water and warm lamps |

All ten built-ins and future image/video DIY skins default to 15% main-UI opacity, 0px blur and 100% wallpaper brightness. This leaves the media unblurred and at its original brightness while minimizing UI obstruction; manual values still override it.

## Commands

| Command | What it does |
|---|---|
| `install [--profile <name>]` | Wire the plugin into a DSH profile |
| `uninstall [--purge]` | Remove it; `--purge` also deletes skins and wallpapers |
| `doctor [--fix]` | Check every profile for entries that break DSH boot |
| `list` | List skins and current state |
| `use <id\|none>` | Switch skin, or turn skinning off |
| `set alpha=.. blur=.. brightness=..` | Adjust parameters |
| `diy <image or video>` | Generate a skin from your own media |
| `export [id] [--out file]` | Write a `.dshskin` bundle |
| `import <file>` | Load a `.dshskin` bundle |
| `prune` | Delete wallpapers nothing references |

Common flags: `--home <path>` (defaults to `$DSH_HOME` or `~/.dsh`), `--json`.

## How it works

```
dsh-skin-kit (one package, three roles)
├─ CLI           install / uninstall / doctor / diy / export / import
├─ DSH host half /api/skin-kit/* routes, config storage, wallpaper serving
└─ DSH client    applies the skin, renders the Skin Workshop settings section
```

Three decisions worth calling out:

**Skins override design tokens, not class names.** Every colour in the DSH frontend reads a `--dsw-*` CSS variable; this tool overrides all 80 of them. That survives DSH upgrades far better than targeting build-hashed class names like `.pI_x6G_frame`.

**Wallpapers travel over HTTP, not inside the JS bundle.** User media is served from `/api/skin-kit/wallpaper/<id>` and stored under `~/.dsh/skin-kit/wallpapers/`; packaged defaults are served from `/api/skin-kit/asset/<skinId>` and live under `skins/assets/` in the plugin copy.

**Each packaged asset is capped at 600 KB.** `npm test` fails when any file in `skins/assets/` crosses the limit. This keeps the first `npx github:` fetch fast instead of letting ten images turn a lightweight plugin into a multi-dozen-megabyte download.

**CSS is compiled in the browser.** The skin compiler is a pure function shipped in the client bundle, so switching skins and dragging sliders never wait on a round trip. The three live parameters go one step further and become CSS variables (`--dsk-alpha` / `--dsk-blur` / `--dsk-brightness`), so a slider only changes one variable — the stylesheet is never rewritten.

## Privacy and troubleshooting

Images, videos, colour sampling and optimization stay on the local machine; they are not uploaded to dsh-skin-kit or 哲风壁纸. See [Troubleshooting](docs/TROUBLESHOOTING.md) for install, profile, ffmpeg and video issues. Report security vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## Relationship with `@linxin666/dsh-skins`

[`@linxin666/dsh-skins`](https://github.com/zhu1090093659/dsh-web-ui) already provides a skin bundle plus an in-GUI skin center (Apache-2.0). This project does **not** reimplement that. It fills the gaps: that skin center only enumerates skins inside the `@linxin666/` scope, the desktop profile ships without it, and there is no path from "my own photo" to "a themed DSH". The two can coexist, but enable only one skin at a time.

## Development

```sh
npm test        # 58 cases: compiler, profile wiring, HTTP routes, client DOM behaviour
npm run build   # regenerate lib/client.js after editing src/
```

`lib/client.js` is generated but **committed** — users install straight from the repository and never run a build. A test asserts it stays in sync with `src/`.

See [CHANGELOG.md](CHANGELOG.md) for release history.

## License

The code is MIT-licensed. The ten packaged wallpapers are separate assets and are not automatically covered by MIT; see [`ASSET_LICENSE.md`](ASSET_LICENSE.md) and [`skins/assets/README.md`](skins/assets/README.md).
