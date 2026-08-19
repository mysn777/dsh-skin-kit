# Security policy

## Reporting a vulnerability

请不要在公开 Issue 中发布可利用的安全漏洞、路径信息、令牌或个人数据。

公开仓库启用后，请通过 GitHub 仓库的 **Security → Advisories → Report a vulnerability** 私密提交报告，并提供：

- 受影响版本和 DSH profile；
- 最小复现步骤；
- 影响范围和可能的利用方式；
- 必要的日志或截图（先删除路径、令牌和个人数据）。

如果私密安全渠道不可用，请先开一个不含敏感细节的 Issue，说明需要私下沟通。

## Scope

本项目是本地单用户 DSH 插件。重点关注：

- HTTP 路由的跨站和路径穿越；
- profile 接线导致 DSH 无法启动；
- 上传内容造成的资源耗尽；
- 用户壁纸或配置的意外外泄。
