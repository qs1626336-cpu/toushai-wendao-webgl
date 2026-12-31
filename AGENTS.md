# 投骰问道 WebGL 发布

每次把本项目的改动推送到 GitHub 源码仓库的 `main` 分支，都在同一次任务里同步更新并验证[线上试玩](https://qs1626336-cpu.github.io/toushai-wendao/webgl/)。仅在本地修改或预览时不发布。用户单独指定发布范围时按当次要求执行。

1. 核对 `qs1626336-cpu/toushai-wendao-webgl` 的 `main` 提交。对该版本运行 `npm test` 和 `npm run build`，避免把本地未提交的修改带到线上。
2. 按 [HANDOFF_WEBGL.md](./HANDOFF_WEBGL.md) 的发布步骤，将 `dist/` 同步到 `qs1626336-cpu/toushai-wendao` 的 `main` 分支。只更新 `webgl/`，保留旧站和目录外的所有文件。
3. 确认线上入口、主脚本和本次变更的关键资源已生效。若发布失败，保留现有可用版本并说明失败环节。交付时附试玩链接。
