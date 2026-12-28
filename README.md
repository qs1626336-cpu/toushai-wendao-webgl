# 投骰问道 · 山门夜战（WebGL 跨端版）

基于 **TypeScript + PixiJS 8 (WebGL 2D) + Vite 6** 构建的跨端重制工程，面向网页试玩、微信小游戏、Android 与 iOS（一码四端）。

- **在线手机试玩预览**：https://qs1626336-cpu.github.io/toushai-wendao/webgl/
- **接力开发必读交接文档**：[`HANDOFF_WEBGL.md`](./HANDOFF_WEBGL.md)
- **终极版策划蓝图**：[`docs/终极版规划草案.md`](./docs/%E7%BB%88%E6%9E%81%E7%89%88%E8%A7%84%E5%88%92%E8%8D%89%E6%A1%88.md)

## 快速启动

```bash
npm install
npm run dev
```

## 构建与核心测试

```bash
npx tsc --noEmit
npm run build
npx esbuild tests/core.test.ts --bundle --platform=node --format=esm --outfile=dist/_core.test.mjs
node dist/_core.test.mjs
```
