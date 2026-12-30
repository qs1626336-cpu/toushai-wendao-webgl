# 投骰问道 · 山门夜战（WebGL 跨端版 · V17）AI 接力与架构说明文档

> **给接力开发的 Antigravity / 开发者（如跨设备无缝接力）**
> **当前版本**：**V17**（`package.json` `17.0.0`，最后更新：2026-12-30）
> **源码仓库**：`qs1626336-cpu/toushai-wendao-webgl`（唯一活跃开发库）
> **线上 Pages 预览**：https://qs1626336-cpu.github.io/toushai-wendao/webgl/（部署在 `qs1626336-cpu/toushai-wendao` 仓库 `main` 分支的 `webgl/` 目录）
> **旧版架构声明（重要）**：`qs1626336-cpu/toushai-wendao` 根目录的旧版非 WebGL HTML/Canvas 架构已**正式停止更新并冻结**；后续所有迭代一律只在 `toushai-wendao-webgl` 进行，发布上线时**仅同步 `dist/` → `toushai-wendao/webgl/`**，严禁改动 `toushai-wendao` 根目录旧文件。

---

## 一、项目定位与 V17 最新上线核心成果

本项目采用 **TypeScript + PixiJS 8 (WebGL 2D) + Vite 6** 从零构建的跨端底座，面向 **一码四端**（网页试玩 / 微信小游戏优先 / Android / iOS），逻辑舞台固定 `1620 × 818`（约 `1.98:1`，自带移动端安全区适配）。

### V17 新上线 4 大核心升级（2026-12-30 下午全量确认上线）

1. **PixelFX 双缓冲高精像素全 7 档 × 四境界进化技能体系**（[pixelfxUltRenderer.ts](src/render/pixelfxUltRenderer.ts)、`src/render/pixelfx/`、[arenaEngine.ts](src/render/arenaEngine.ts)）：
   - 完整引入 MIT 开源 `patch-gg/pixelfx` 核心与 20 套像素特效模块（`color + light` 双缓冲、Bayer 4×4 像素抖动、120Hz 确定性步进），在 `669×187` 内部画布渲染后精确 `2×` 整数最近邻缩放至 `1338×374` 对战区；
   - **全部 0~6 档技能统一 PixelFX 质感**，彻底移除旧版 5 档（九宫封魔阵）生硬直条符柱，改用翠绿/鎏金 `fire-tornado` + `holy-pillar` + `smite` + `ground-slam` + `sunburst`；
   - **自然动画时长拉长**：`0~1 档 1.25s`、`2~3 档 1.65s`、`4~5 档 1.95s`、`6 档 2.25s`；
   - **4~6 档时停平衡与居中招式名**：时停期间招式标题居中展示在对战区正中（同时自动隐藏右上 BOSS 词条徽标防重叠），时停蓄势克制有质感、攻击爆发更炸裂；
   - **四境界剧烈视觉拉开**：
     - **炼气（0 阶）**：清雅单点精准基准；
     - **筑基（1 阶）**：青玉御风双轨 + 连锁副爆 + 地面震波；
     - **元婴（2 阶）**：旋转「金丹法相」直飞阵眼亲自射光/引雷 + 三联光柱 / 三联火海 / 三联龙卷 / 四道狂雷；
     - **化神（3 阶）**：巨型像素「千辐金轮」+「悬浮仙山」压顶 + 焚天炎云 / 五道跨屏天劫雷 / 陨星雨 / 双波天尊核爆；
   - 可在 `/?qa=fx` 中实时一键对比新旧特效与 4 境界。

2. **全怪物 & BOSS 街机级两段式受击闪白→炽红频闪**（[arenaEngine.ts](src/render/arenaEngine.ts)）：
   - 通过独立离屏剪影缓冲 `foeFlash`（基于 `foeBaked` 做 `source-in`），100% 精准贴合全部 10 只怪物/BOSS 的实时骨骼轮廓，**零方框溢色**，完整兼容死亡淡出透明度；
   - **节奏**：命中瞬间（`0~85ms`）爆发纯白强闪（`#ffffff` + 轻度 additive 提亮，暗色怪物如黑鸦/鬼王同样惨白清晰）→ 立刻切炽红强闪（`#ff2436`）与明暗交替频闪 + 高频横向微震；4~6 档大招红闪余震延长至 `1.50s~1.70s`，烟尘散开后仍清晰可见；
   - 全角色（玄符道 / 剑修）、全境界、全怪物自动生效。

3. **黑市同名符箓「摇骰炼符 · 升阶仪式」全流程重做 + 轨 B 调优**（[rules.ts](src/core/rules.ts)、[engine.ts](src/core/engine.ts)、[modals.ts](src/render/modals.ts)、[charmAscendRitual.ts](src/render/charmAscendRitual.ts)、[sound.ts](src/audio/sound.ts)）：
   - **删去界面百分比概率文案**，改用「方案 B · 自动留目标骰重摇（仅判定五行、不计点数）」：
     - **凡品 → 伪紫**：5 颗五行骰，凑齐 3 颗指定五行，基础 **3 次**（理论 **47.75%**）；
     - **灵品 → 伪金**：6 颗五行骰，凑齐 3 颗指定五行，基础 **2 次**（理论 **37.32%**）；
     - **仙品 → 伪神**：5 颗五行骰，凑齐 3 颗指定五行，基础 **2 次**（理论 **25.09%**）；
     - 目标五行锁定于该货架项 `offer.ascendEl`，关窗重开不刷新；点击确认瞬间扣点并持久化防刷新悔棋。
   - **气运加赠**：`effectiveLuck(run) >= 1` 固定额外赠送 **+1 次**摇骰机会（不无限叠加），确认弹窗提前写明，真正进入该次摇骰时浮现金色专属提示 `✦ 气运加赠 · 额外天命重摇一次 ✦`；
   - **极简去框演出 + 符箓变色蜕变 + 飞回对应槽位**：
     - 黑市点击「升级」先弹确认窗（纯五行字块图示，绝不画点数，讲清锁骰与次数规则）→ 确认进入半透明黑幕全屏仪式（顶部极简标题 + 折叠 `(!)` 规则按钮 + 3 格纯素色五行空槽 + 居中静止像素骰盅 + 微亮金按钮与旁侧剩余次数）；
     - 1:1 复刻对战区摇盅（`clatter`）、揭盅 6 帧 3 弹跳（`dieLandSfx`）与 `payLuck` 亮金边弹跳结算，命中目标骰弧线飞入顶部锁定槽发金光；
     - **成功**：纯像素符箓本体自底至顶扫满伪阶新色 → 亮起贴身伪阶品阶边框与四角金饰 + 旁侧「升阶成功！」+ 五声金钟和弦音效（`ascendSuccessSfx`）；
     - **失败**：符箓本体染色至 58% 骤停震颤 → 彻底去色变灰（`ColorMatrixFilter.brightness(..., true)` 防覆盖饱和度）+ 灰烟飘散 + 旁侧「升阶失败」+ 熄火碎裂低音（`ascendFailSfx`）；
     - 点击「确认」后，符箓沿优美弧线精准缩小飞回左侧黑市对应已装符箓槽（`x=106, y=297+slotIdx*78`）并爆星归位！
   - **轨 B 稀世伪阶成品直出调优**：保持免摇骰直购稳升，但出现概率收紧为 **`4% / 2.5% / 1.5%`**，售价倍率提高至 **`×2.0`**（`32 / 42 / 52` 点）。

4. **全屏动态视频封面 + 二段式电影感揭幕演出**（`public/assets/title/cover.mp4`、[titleScene.ts](src/render/titleScene.ts)、[main.ts](src/main.ts)）：
   - **双视频轨乒乓预解码无感循环**：用 PixiJS v8 `VideoSource` 硬件解码（显存极低、离开封面自动暂停），备用轨预停在 `0.35s` 平稳无雷帧，主轨至 `6.15s` 时以 `1.60s` 柔和正弦 S 曲线长溶解无缝接棒；延后后台战局建场到点击揭幕之后，彻底消除看封面期间的主线程卡顿与首尾循环卡顿；
   - **二段式揭幕**：初入全屏无遮挡播循环封面 + 底部极简 `✦ 点击任意处 · 开启问道 ✦`；轻点任意处或按空格/回车后，解锁音频，背景 `1.05s` 丝滑微放大至 **`1.14×`** 自然推开左侧道士与右侧宝塔构图（绝不压人物）、缓慢拉起黑色半透明遮罩，随后「投骰问道」流金主标题与三枚原画按钮依次柔和浮现；叠有一层极淡复古像素 CRT 扫描线与柔和微闪横带（不抖动视频本体）。

---

### V16 及此前已稳定运行的基线能力
- ✅ **玄符道四阶高清形态与古法「敕令」**（`realmHeroRenderer.ts`、`public/assets/hero/`）：炼气期保留原版 6 部件动态拂尘骨骼，筑基/元婴/化神采用原生 `1338×374` 高清透明层 + 零黑条全宽水平分段骨骼；**四境界命名铁律：炼气 / 筑基 / 元婴 / 化神（严禁写“结丹”）**。
- ✅ **战斗 UI 防溢出重排、居中血条、小关黑幕+化灰消散、常驻石槽、极简 BOSS/战败结算页、精简选角大厅（2× 像素玄铁锁链 + 四阶实景动态待机）、全链路黑屏渐显过渡**。
- ✅ **40 关终极架构 + 8 种 BOSS 词条 + 黑焰诅咒骰（24 关墨煞吞行 / 40 关幽冥黑气）+ 8 张重做符箓 + 8/8 单元测试全绿（含 142,506 种 5 骰组合全量校验）**。
- ⚠️ **上线前约定复盘项（保持提醒用户）**：`缩地成寸(×2) + 七星剑(×1.4)` 顺子流常规爆发略高，正式发版前需与用户复盘确认是否微调；另外 `public/assets/title/cover.mp4` 当前为原片 `10.7 MB`（1920×1080 含 140kbps 音轨），后续在带 `ffmpeg` 的机器上可用 `ffmpeg -i cover.mp4 -an -c:v libx264 -crf 24 -vf scale=1280:-2 -movflags +faststart cover_opt.mp4` 瘦身至 ~2 MB 左右以进一步优化移动端首屏加载速度。

---

## 二、目录结构速览

```text
toushai-wendao-webgl/
├── CHANGELOG.md                     # V17 及历史版本更新日志
├── HANDOFF_WEBGL.md                 # 本文档（跨机/AI 接力必读）
├── README.md                        # 项目总览与快速命令
├── docs/
│   └── 终极版规划草案.md            # 终极版 5 角色 / 4 境界 / 40 关 / 概率系统定稿蓝图
├── public/
│   ├── assets/
│   │   ├── hero/                    # 玄符道 1~3 阶 480×360 高清待机/施法、金丹、仙山、描金古法敕令（9 张 PNG）
│   │   ├── title/                   # 动态视频封面 cover.mp4 + 标题 Logo 与三枚原画按钮 WebP
│   │   ├── tao_cast.png             # 炼气期玄符道实绘像素抬手施法帧
│   │   └── ...                      # 8 大秘境、10 妖、五行骰、八卦盘、符箓、UI 像素图标
│   └── audio/                       # 4 段原版音频（charm / freeze / mountain / spellSound）
├── src/
│   ├── main.ts                      # 入口、PixiJS 挂载、全局黑幕转场 switchSceneAnimated、延后后台预载、?qa= 钩子
│   ├── audio/sound.ts               # WebAudio 合成音效、炉火、7 轨古风配乐 + V17 升阶蓄力/成功/失败专属音效
│   ├── core/                        # 纯无头 TypeScript 核心引擎（0 DOM/Pixi 依赖，直接跑单测与跨端）
│   │   ├── types.ts / rng.ts / rules.ts / characters.ts / difficulties.ts / bosses.ts / achievements.ts / save.ts / engine.ts
│   ├── platform/                    # 平台抽象层（web.ts 完整可用，wechat.ts 预留微信小游戏接口）
│   └── render/                      # PixiJS WebGL 渲染层
│       ├── pixelfx/                 # V17 引入：MIT 开源 PixelFX 双缓冲像素特效核心 + 20 套 FX 模块
│       ├── pixelfxUltRenderer.ts    # V17 核心：669×187→1338×374 2× 整数像素全 7 档 × 四境界进化大招 & 时停渲染器
│       ├── charmAscendRitual.ts     # V17 核心：全屏极简半黑幕摇骰炼符仪式 + 符箓本体变色蜕变 + 弧线飞回槽位
│       ├── realmHeroRenderer.ts     # 1338×374 高清四阶骨骼/进化招式/时停 + 结算页待机立绘 + 大厅实景动态展示窗
│       ├── arenaEngine.ts           # 500×150 像素战场（8 秘境特效、炼气骨骼、10 妖+V17 两段式受击闪白→红闪、挂载 hd/pfx）
│       ├── titleScene.ts            # V17 核心：双视频轨乒乓无感循环动态封面 + CRT 极淡扫描线 + 1.14× 推近二段式揭幕
│       ├── hallScene.ts             # 精简选角大厅（顶部名称签 + 像素玄铁锁链 + 下方四阶实景动态待机）
│       ├── battleScene.ts           # 战斗主舞台（防溢出侧栏、居中血条、小关黑幕+化灰消散、常驻石槽、挂载 ascendRitual）
│       ├── modals.ts                # 全部弹窗、极简结算页、V17 摇骰升阶确认弹窗（纯五行字块无点数）
│       ├── assets.ts / layout.ts / theme.ts / pixelArt.ts / fx.ts
└── tests/
    └── core.test.ts                 # 8 项核心单元测试（含 142,506 全手牌枚举 + V17 摇骰升阶概率与双轨校验）
```

---

## 三、本地开发、测试、预览与线上发布 SOP

```bash
# 1. 安装依赖 & 启动开发服
npm install
npm run dev

# 2. 类型检查 + 生产构建（输出到 dist/）
npm run build

# 3. 运行 8 项核心单元测试
npm test
# Windows PowerShell 备注：若无 rm 命令，可改用：
# npx.cmd esbuild tests/core.test.ts --bundle --platform=node --format=esm --outfile=dist/_core.test.mjs; node dist/_core.test.mjs; Remove-Item dist\_core.test.mjs

# 4. 本地预览生产包
npx vite preview --host 127.0.0.1 --port 4173 --strictPort
```

### 发布到线上 GitHub Pages 的标准步骤（严禁碰旧版根目录！）
- **方式 A（有 git 环境）**：构建 `dist/` → 推送 `toushai-wendao-webgl` → 清空并同步 `dist/` 到 `toushai-wendao/webgl/` → `git status` 核验仅变动 `webgl/` → 提交推送。
- **方式 B（无 `git.exe` 但已登录 `gh` CLI）**：通过 GitHub Git Data API（`blobs` + `trees` + `commits` + `git/refs/heads/main`）原子提交到两个仓库，同步 `dist/` 时仅更新 `webgl/` 路径前缀，保持 `toushai-wendao` 根目录原封不动。

### 内置 `?qa=` 视觉自检快捷入口（不影响正常游玩）
- **V17 动态封面**：
  - `/` 或 `/?qa=title` — 纯净循环视频封面 + 底部引导点击态
  - `/?qa=title_menu` — 点击揭幕完成态（1.14× 微放大让开道士 + 黑幕 + 标题 + 按钮）
  - `/?qa=title_guide` / `/?qa=title_ach`
- **V17 PixelFX 全 7 档 × 四境界 & 怪物受击闪白闪红**：
  - `/?qa=fx` — 互动试演台（支持一键切换 0~6 档、4 境界、PixelFX/旧版对比）
  - `/?qa=fx_snap0b&realm=0&at=485`（受击纯白剪影强闪）/ `at=565`（受击炽红强闪）
  - `/?qa=fx_snap5b&realm=0..3` / `/?qa=fx_still4..6` — 静态定格帧精确验收
- **V17 黑市摇骰升阶仪式**：
  - `/?qa=shop` / `/?qa=shop4` — 黑市双轨货架（轨 A 摇骰升级、轨 B ×2.0 稀世成品）
  - `/?qa=ascend_info` — 含气运加赠的规则确认弹窗（纯五行字块）
  - `/?qa=ascend_cup` / `/?qa=ascend_luck` — 半黑幕摇骰界面 & 气运加赠提示态
  - `/?qa=ascend_ok` / `/?qa=ascend_fail` — 符箓本体变色成功（带贴身伪阶边框 + 点击确认飞回槽位）/ 变灰失败态
- **大厅、角色与战斗其他验收态**：
  - `/?qa=hall&realm=0..3`、`/?qa=hero`、`/?qa=boss` / `boss6` / `boss24_brief`、`/?qa=clear_small`、`/?qa=result_boss` / `result_final` / `result_lost`、`/?qa=flames` / `final` / `cursed_dice`

---

## 四、后续待推进里程碑（下一棒接力方向）

1. **全项目美术资源重构对接**：用户正在自行统筹美术资源重构，后续会陆续提供新美术资产（动态视频、角色/怪物图、UI 控件等）逐项接入替换；`cover.mp4` 上线前建议用 `ffmpeg` 去掉音轨并压缩至 ~2 MB（或由视频生成端输出首尾帧一致的原生无缝循环版本）。
2. **选角大厅进一步美术定制**：按用户新设计稿升级选角大厅视觉结构。
3. **补齐剩余 4 脉角色实装与四阶外观/特效**：
   - 逐步启封 **灵光刃**（5s/3s 极速倒计时 UI 与已封存的 7 档剑阵特效）、**天机卦**（主动翻面与立卦 UI）、**焚炉丹**（丹炉焚骰 UI）、**堕火魔**（燃血与业火万能骰 UI），并同步接入 PixelFX 四阶技能进化。
4. **数值平衡复盘与微信小游戏打包**：正式发版前复盘 `缩地成寸 + 七星剑` 顺子流爆发数值；完善 `src/platform/wechat.ts` 适配分包、音频、存档与排行榜。

---

## 五、协作与开发铁律（务必遵守）

- **审美铁律**：用户是资深品牌/视觉设计师，极度反感“无脑套框、套外轮廓、套后台仪表盘式卡片”，追求**游戏内美术本体直接悬浮、留白克制呼吸、像素清晰锐利、锚点脚踏实地**；不要在纯五行判定图示里混入骰子点数避免误导。
- **四境界命名铁律**：永远为 **炼气 / 筑基 / 元婴 / 化神**（严禁写“结丹”）。
- **PixiJS v8 踩坑提示**：
  - `getChunkyTexture()` 仅支持 ASCII 数字与 `X/+/-`，**不可用于中文大字**；中文醒目大字统一使用 `makeText(..., { bold: true, stroke })`；
  - `ColorMatrixFilter` 叠加 `saturate()` 与 `brightness()` 时，第二个调用必须传 `multiply = true`，否则会清空前一个矩阵；
  - `<video>` 单轨循环回绕必有解码器寻道卡顿，双轨乒乓预解码交叉溶解（备用轨预停平稳帧 + 1.6s 正弦长淡入）可彻底根治。
- **实机视觉 QA 铁律**：每次修改视觉/UI/动效后必须构建并在真实浏览器（1280×720）截屏用 `read_file` 亲自肉眼核验零错位、零溢色、零报错后再交付。
- **仓库隔离铁律**：严禁修改 `toushai-wendao` 根目录旧版 v14.2 文件，线上 Pages 部署永远只覆盖 `toushai-wendao/webgl/`。
