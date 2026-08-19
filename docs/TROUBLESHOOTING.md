# Troubleshooting

## 更新后界面没有变化

`install` 会把插件复制到 DSH home。源码更新后请重新安装，并完全退出 DSH Desktop 后再重开：

```sh
npx github:mysn777/dsh-skin-kit install --profile desktop
```

皮肤工坊底部的版本号应与发布版本一致。

## DSH 启动失败

先运行体检：

```sh
dsh-skin-kit doctor --fix
```

不要手动把失效的 `link:` 依赖写回 profile；profile 中列出但无法解析的 bundle 会让 DSH 直接启动失败。

## 上传后没有取到颜色

图片优化、视频取色和非 mp4/webm 格式转换需要 ffmpeg。没有 ffmpeg 时仍会创建皮肤卡，但会使用中性配色；安装 ffmpeg 后重新上传即可。

## 视频画面看起来不像原片

当前 mp4/webm 上传会保留原始字节、分辨率、帧率和亮度。检查：

1. 当前皮肤是否真的引用了 `wallpaper`，而不是配置覆盖表里的 `null`；
2. DSH 是否已完全退出后重开；
3. 影片是否是浏览器可直接播放的 mp4/webm；
4. 亮度是否保持 100%、模糊是否为 0px。

## 壁纸资源推荐

需要更多静态或动态壁纸，可浏览 [哲风壁纸](https://haowallpaper.com/homeView)。它是独立第三方网站，与本项目不存在隶属、合作或授权代理关系。本项目不镜像或再分发该站素材。请遵守网站用户协议和原作者权利；“网站可下载”不等于“可以重新打包进 GitHub 仓库”。
