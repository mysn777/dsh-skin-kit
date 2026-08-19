# 做自己的皮肤

三条路，从省事到彻底自定义。

## 一、界面里选一张图（最省事）

设置 →「皮肤工坊」→ 壁纸，只留两个按钮：

- **「上传壁纸」** —— 图片和视频走同一条流程，每次都在皮肤库里新增一张卡，从画面采样整套颜色，并把壁纸绑到新皮肤。即使文件同名也不会覆盖旧卡。
- **「清除壁纸」** —— 清除当前皮肤的壁纸，皮肤卡仍保留并回到它的程序化兜底背景。

上传会自动取色（需要 ffmpeg）。图片会优化尺寸；mp4/webm 保留原始字节、分辨率、帧率和色彩；其他视频格式才转成 mp4。没有 ffmpeg 时仍会新增卡片，但使用原文件和中性配色。

支持 png / jpg / webp / gif / avif / mp4 / webm，单个文件上限 120MB。壁纸存在 `~/.dsh/skin-kit/wallpapers/`，走 HTTP 路由伺服，不会打进插件代码，所以大文件不会拖慢 DSH 启动。

需要更多静态或动态壁纸，可浏览[哲风壁纸](https://haowallpaper.com/homeView)。它是独立第三方网站，与本项目不存在隶属、合作或授权代理关系。本项目不会从该站自动抓取或上传用户素材；请按具体素材许可和网站用户协议使用。

> **壁纸属于皮肤，不是全局的。** 每次上传都生成独立皮肤配方；切换卡片时，壁纸和从它采样出的配色会一起回来。

## 二、命令行生成一整套（推荐）

```sh
dsh-skin-kit diy ./我的壁纸.jpg --name "我的皮肤"
```

它做四件事：

1. **保真处理**。图片缩到最宽 2560px；mp4/webm 视频不转码，保留原始分辨率、帧率和色彩；mov/mkv/avi/m4v 等浏览器不能稳定直放的格式才转成 mp4。
2. **采样配色**。把素材缩到 48×48 读原始像素：平均色当底色，最鲜艳的像素当强调色。视频会跨 6 帧采样，避免只看第一秒撞上一个灰镜头。
3. **兜底**。采到的强调色太灰会被自动提饱和度和亮度——强调色是按钮和链接的颜色，灰的等于没有重点。
4. **生成并启用**皮肤，写进 `~/.dsh/skin-kit/skins/<id>.json`，壁纸引用也写在这个配方里。
   连着 diy 六个素材就是六套独立皮肤，互不覆盖。

常用参数：

```sh
--name "中文名"        显示名
--id my-skin          英文 id（默认从文件名推）
--accent "#ff5522"    手动指定强调色，覆盖采样结果
--base "#101318"      手动指定面板底色
--mode dark|light     强制深色或浅色，默认按画面亮度判断
--alpha 0.6           设置之外的主界面面板不透明度 0.15–1（设置对话框固定 70%）
--blur 12             壁纸模糊 0–40 px
--brightness 0.85     壁纸亮度 0.2–1.6
--no-optimize         跳过压缩，用原文件
--no-activate         只生成不启用
```

不传三个实时参数时，内置皮肤和今后新建的图片/视频 DIY 皮肤统一默认 `alpha=0.15`、`blur=0`、`brightness=1`。其中 0px 不模糊，100% 不改变原片亮度；显式参数仍优先。

没装 ffmpeg 也能跑，只是跳过图片优化和采样，配色回落到一套中性深色——这时候建议自己给 `--accent`。

## 三、手写配方（完全控制）

皮肤就是一个 JSON。放进 `~/.dsh/skin-kit/skins/<id>.json` 即可被识别：

```json
{
  "id": "my-skin",
  "name": "我的皮肤",
  "tagline": "一句话介绍",
  "mode": "dark",
  "palette": {
    "base": "#0c1426",
    "accent": "#5aa9ff",
    "text": "#e9f1ff"
  },
  "backdrop": { "kind": "mesh", "duration": 28 },
  "defaults": { "alpha": 0.15, "blur": 0, "brightness": 1 }
}
```

`palette` 三个颜色会展开成 DSH 全部 80 个 `--dsw-*` 设计令牌，面板、按钮、气泡、侧栏、代码块、滚动条都跟着走。

### backdrop 可选类型

| kind | 说明 | 可调 |
|---|---|---|
| `mesh` | 几坨大范围径向渐变缓慢呼吸 | `duration` |
| `aurora` | 两层光带各自漂移 | `duration` |
| `grid` | 地平线光晕 + 透视网格滚动 | `duration`、`horizon`（0–100） |
| `stars` | 生成式 SVG 星野 | `density`、`seed`、`duration` |
| `gradient` | 静态渐变，最省电 | `layers`（CSS 渐变字符串数组） |
| `image` / `video` | 用壁纸，一般由配置里的 wallpaper 接管 | `fit`、`position`、`filter` |

`gradient` 的 `layers` 直接写 CSS，可以塞多层线性或径向渐变；可以照抄 [`skins/chalk-cliffs.json`](../skins/chalk-cliffs.json)、[`skins/seaside-study.json`](../skins/seaside-study.json) 里的程序化兜底背景。

### 壁纸字段

配方里的 `wallpaper` 指向 `~/.dsh/skin-kit/wallpapers/` 里的文件，一般由 `diy` 自动写入，手写时长这样：

```json
"wallpaper": { "id": "41c711cba67b8416", "ext": "png", "type": "image", "name": "我的图.png" }
```

`id` 是文件内容的 sha256 前 16 位（也就是文件名去掉扩展名）。同一张图重复导入不会占两份空间。

内置皮肤还可以用 `asset` 指向插件包里的 `skins/assets/`：

```json
"asset": "fuji-night.webp"
```

文件名只允许小写 ASCII 的 `webp` / `jpg` / `png`，不能带目录或 `..`。客户端实际取图时只请求 `/api/skin-kit/asset/<skinId>`，host 半再从经过校验的配方读取文件名，不会把 URL 段直接拼进磁盘路径。

实际解析顺序是：用户给这套皮肤设置的覆盖壁纸 → 配方 `wallpaper` → 配方 `asset` → 程序化 `backdrop`。覆盖表里显式存 `null` 会跳过所有壁纸，回到程序化背景。

### 可选字段

```json
"font": {
  "ui": "\"Songti SC\", serif",
  "code": "\"Cascadia Mono\", monospace"
}
```

改完保存，DSH 里几秒内生效（面板开着会立刻刷新）。配方有语法错误不会让 DSH 崩，只会在工坊面板底部列出"有问题的皮肤文件"。

## 四、分享出去

```sh
dsh-skin-kit export my-skin --out my-skin.dshskin
```

`.dshskin` 是单个 JSON 文件，配方、当前参数和壁纸（base64）都在里面。对方：

```sh
dsh-skin-kit import my-skin.dshskin
```

或者在工坊面板里点「导入 .dshskin」。

壁纸会显著撑大文件——视频现在保留原始字节，导出的 base64 还会再增加约 33%。想只分享配色，`--no-activate` 生成后手动删掉配置里的壁纸再导出即可。
