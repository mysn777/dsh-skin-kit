# dsh-skin-kit

给 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）换皮肤的工具箱。**装一次，之后全在界面里点。**

[English](README.en.md) · [功能规划与架构](docs/规划.md) · [做自己的皮肤](docs/DIY指南.md)

![皮肤工坊](docs/images/workshop-panel.png)

## 它能做什么

- **六套内置皮肤**，风格互相拉开：玻璃、极光、赛博网格、深空、宣纸、终端绿。全部程序化生成，零素材、无版权风险，一套只有几 KB。
- **换皮肤不用重启**。点一下卡片，界面立刻变。
- **三个滑杆实时调参**：面板不透明度、壁纸模糊、壁纸亮度。拖动即时反馈，松手自动保存。
- **自己的图片或视频一键变皮肤**。装了 ffmpeg 会自动压到合适体积，并从画面里采样出主色，配成整套面板配色——不是只换张壁纸，而是连按钮、气泡、侧栏、代码块一起换。
- **调好的皮肤能打包分享**。导出一个 `.dshskin` 文件，配色、参数、壁纸都在里面，别人导入就是一模一样的效果。
- **体检和安全卸载**。DSH 有个坑：profile 里列了却解析不到的插件会让它**直接启动不了**。`doctor` 专治这个，包括别人留下的悬空依赖。

## 快速开始

```sh
# 装进 DSH（默认桌面端 profile，其次 web）
npx github:你的账号/dsh-skin-kit install

# 重启一次 DSH，然后打开 设置 →「皮肤工坊」
```

不想开界面也行：

```sh
npx github:你的账号/dsh-skin-kit list                 # 看有哪些皮肤
npx github:你的账号/dsh-skin-kit use neon-grid        # 换皮肤
npx github:你的账号/dsh-skin-kit set alpha=0.5 blur=12
```

把自己的素材变成皮肤：

```sh
dsh-skin-kit diy ./我的壁纸.jpg --name "我的皮肤"
dsh-skin-kit diy ./城市夜景.mp4 --name "夜行"      # 视频动态壁纸也行
```

> 需要 Node.js ≥ 18.17。**不需要** pnpm，也不需要任何构建工具——绝大多数 DSH 桌面端用户机器上没有 pnpm，所以这个工具自己完成 profile 接线。
> ffmpeg 是可选的：装了就自动压缩和取色，没装也能用。

## 六套内置皮肤

| id | 名称 | 风格 |
|---|---|---|
| `midnight-glass` | 午夜玻璃 | 深蓝玻璃面板，默认带 6px 模糊 |
| `aurora-flow` | 极光流 | 青绿与紫的光带缓慢横移 |
| `neon-grid` | 霓虹网格 | 赛博朋克，透视网格向前滚 |
| `deep-space` | 深空 | 近黑星野，最省眼睛也最省 GPU |
| `rice-paper` | 宣纸 | 唯一的亮色皮肤，衬线字体 |
| `terminal-green` | 终端绿 | 黑底绿字，CRT 扫描线，全等宽 |

![霓虹网格](docs/images/neon-grid.png)

## 命令一览

| 命令 | 作用 |
|---|---|
| `install [--profile <名>]` | 装进 DSH profile |
| `uninstall [--purge]` | 卸载；`--purge` 连皮肤和壁纸数据一起删 |
| `doctor [--fix]` | 体检所有 profile，找出会让 DSH 起不来的条目 |
| `list` | 列出皮肤和当前状态 |
| `use <id\|none>` | 换皮肤 / 关掉皮肤 |
| `set alpha=.. blur=.. brightness=..` | 调参数 |
| `diy <图片或视频>` | 生成一套自己的皮肤 |
| `export [id] [--out 文件]` | 导出 `.dshskin` |
| `import <文件>` | 导入 `.dshskin` |
| `prune` | 清理没人引用的壁纸文件 |

通用参数：`--home <路径>` 指定 DSH home（默认 `$DSH_HOME` 或 `~/.dsh`），`--json` 输出机器可读结果。

## 它怎么工作

```
dsh-skin-kit（一个包，三重身份）
├─ CLI            装/卸/体检/DIY/导入导出
├─ DSH host 半    /api/skin-kit/* 路由 + 配置读写 + 壁纸伺服
└─ DSH client 半  套用皮肤 + 「皮肤工坊」设置分区
```

三个值得说的设计：

**皮肤改的是设计令牌，不是类名。** DSH 前端所有颜色都读 `--dsw-*` CSS 变量，本工具覆盖其中全部 80 个。相比去命中 `.pI_x6G_frame` 这种构建期哈希类名，DSH 升级后不容易碎。

**壁纸走 HTTP 路由，不塞进 JS。** DSH 只给插件一条 `/plugins/<id>/client.js` 静态路由，如果把视频 base64 内联，一个 7MB 的 mp4 会变成 10MB 的 JS。这里 host 半自己注册了 `/api/skin-kit/wallpaper/<id>`，壁纸原样躺在 `~/.dsh/skin-kit/wallpapers/`。

**CSS 在浏览器里现算。** 皮肤编译器是纯函数，客户端自带一份，所以换皮肤和拖滑杆都不用等服务端往返。三个实时参数还进一步做成 CSS 变量（`--dsk-alpha` / `--dsk-blur` / `--dsk-brightness`），拖滑杆连样式表都不用重写，只改一个变量。

数据都在 `~/.dsh/skin-kit/` 下：`config.json`（当前皮肤和参数）、`skins/*.json`（自建皮肤）、`wallpapers/`（壁纸原文件）。

## 和 `@linxin666/dsh-skins` 的关系

DSH 生态里已经有 [`@linxin666/dsh-skins`](https://github.com/zhu1090093659/dsh-web-ui)（皮肤全家桶 + 皮肤中心 + `dsh-skin use`，Apache-2.0）。本项目**不重做皮肤中心**，两者可以共存，只补它没覆盖的地方：它的皮肤中心只枚举 `@linxin666/` 作用域内的皮肤，桌面端 profile 默认也没装皮肤中心，而且没有"拿自己的素材生成皮肤"这条路。

如果两边的皮肤同时启用，画面会叠加。本工具会把对方铺的背景层藏起来，但仍然建议同一时刻只开一套。

## 开发

```sh
npm test              # 42 条用例：编译器、profile 接线、HTTP 路由、客户端 DOM 行为
npm run build         # 重新生成 lib/client.js（改了 src/ 就要跑）
```

`lib/client.js` 是构建产物但**要提交进仓库**——用户是直接从仓库装的，不会自己构建。有一条用例专门比对它和源码是否同步。

## 许可

MIT。内置皮肤全部原创、程序化生成，不含任何第三方素材。
