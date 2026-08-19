# dsh-skin-kit

A skin toolbox for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH). **Install once, then everything happens in the UI.**

[中文](README.md) · [Make your own skin](docs/DIY指南.md)

![Skin workshop](docs/images/workshop-panel.png)

## What it does

- **Six built-in skins**, deliberately far apart in style: glass, aurora, cyber grid, deep space, rice paper, terminal green. All procedurally generated — no assets, no licensing worries, a few KB each.
- **Switching skins needs no restart.** Click a card, the UI changes.
- **Three live sliders**: panel opacity, wallpaper blur, wallpaper brightness. Instant feedback, saved automatically.
- **Turn your own image or video into a skin.** With ffmpeg present it compresses the media and samples the dominant colour, then derives a full palette — buttons, bubbles, sidebar and code blocks follow the wallpaper, not just the background.
- **Share what you tuned.** Export a single `.dshskin` file carrying palette, parameters and wallpaper; whoever imports it gets exactly the same look.
- **Health check and clean uninstall.** DSH fails to boot when a profile lists a bundle it cannot resolve. `doctor` finds those — including dangling entries other tools left behind.

## Quick start

```sh
# Install into DSH (desktop profile by default, then web)
npx github:your-account/dsh-skin-kit install

# Restart DSH once, then open Settings → 皮肤工坊 (Skin Workshop)
```

Prefer the terminal?

```sh
npx github:your-account/dsh-skin-kit list
npx github:your-account/dsh-skin-kit use neon-grid
npx github:your-account/dsh-skin-kit set alpha=0.5 blur=12
```

Turn your own media into a skin:

```sh
dsh-skin-kit diy ./wallpaper.jpg --name "My skin"
dsh-skin-kit diy ./city-night.mp4 --name "Night drive"
```

> Requires Node.js ≥ 18.17. **No pnpm needed** — most DSH desktop users don't have it, so this tool wires the profile itself. ffmpeg is optional: with it you get automatic compression and colour sampling.

## Built-in skins

| id | Name | Style |
|---|---|---|
| `midnight-glass` | Midnight Glass | Deep blue glass panels, 6px blur by default |
| `aurora-flow` | Aurora Flow | Teal and violet bands drifting slowly |
| `neon-grid` | Neon Grid | Cyberpunk horizon with a scrolling perspective grid |
| `deep-space` | Deep Space | Near-black starfield, easiest on eyes and GPU |
| `rice-paper` | Rice Paper | The one light skin, serif UI font |
| `terminal-green` | Terminal Green | Green on black, CRT scanlines, all monospace |

![Neon grid](docs/images/neon-grid.png)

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

**Wallpapers travel over HTTP, not inside the JS bundle.** DSH serves exactly one static route per plugin (`/plugins/<id>/client.js`), so inlining a 7 MB mp4 as base64 would produce a 10 MB script. The host half registers `/api/skin-kit/wallpaper/<id>` instead and keeps the original file in `~/.dsh/skin-kit/wallpapers/`.

**CSS is compiled in the browser.** The skin compiler is a pure function shipped in the client bundle, so switching skins and dragging sliders never wait on a round trip. The three live parameters go one step further and become CSS variables (`--dsk-alpha` / `--dsk-blur` / `--dsk-brightness`), so a slider only changes one variable — the stylesheet is never rewritten.

## Relationship with `@linxin666/dsh-skins`

[`@linxin666/dsh-skins`](https://github.com/zhu1090093659/dsh-web-ui) already provides a skin bundle plus an in-GUI skin center (Apache-2.0). This project does **not** reimplement that. It fills the gaps: that skin center only enumerates skins inside the `@linxin666/` scope, the desktop profile ships without it, and there is no path from "my own photo" to "a themed DSH". The two can coexist, but enable only one skin at a time.

## Development

```sh
npm test        # 42 cases: compiler, profile wiring, HTTP routes, client DOM behaviour
npm run build   # regenerate lib/client.js after editing src/
```

`lib/client.js` is generated but **committed** — users install straight from the repository and never run a build. A test asserts it stays in sync with `src/`.

## License

MIT. All built-in skins are original and procedurally generated; no third-party assets are bundled.
