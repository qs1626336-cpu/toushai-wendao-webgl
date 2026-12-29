# 投骰问道 · 山门夜战（WebGL 跨端版 · V16）交接文档

> **给接力开发的 Antigravity / 开发者（如公司电脑接力）**
> **当前版本**：**V16**（`package.json` `16.0.0`，最后更新：2026-12-30）
> **源码仓库**：`qs1626336-cpu/toushai-wendao-webgl`（唯一活跃开发库）
> **线上 Pages 预览**：https://qs1626336-cpu.github.io/toushai-wendao/webgl/（部署在 `qs1626336-cpu/toushai-wendao` 仓库 `main` 分支的 `webgl/` 目录）
> **旧版架构声明（重要）**：`qs1626336-cpu/toushai-wendao` 根目录的旧版非 WebGL HTML/Canvas 架构已**正式停止更新并冻结**；后续所有迭代一律只在 `toushai-wendao-webgl` 进行，发布上线时**仅同步 `dist/` → `toushai-wendao/webgl/`**，严禁改动 `toushai-wendao` 根目录旧文件。

---

## 一、项目定位与 V16 当前状态

本项目采用 **TypeScript + PixiJS 8 (WebGL 2D) + Vite 6** 从零构建的跨端底座，面向 **一码四端**（网页试玩 / 微信小游戏优先 / Android / iOS），逻辑舞台固定 `1620 × 818`（约 `1.98:1`，自带移动端安全区适配）。

### V16 新上线核心成果（2026-12-30）

1. **玄符道四阶高清形态、进化技能与古法「敕令」全量默认上线**（[realmHeroRenderer.ts](src/render/realmHeroRenderer.ts)、[arenaEngine.ts](src/render/arenaEngine.ts)、`public/assets/hero/`）：
   - `PixelArenaEngine.useRealmHero = true` 已正式开启；
   - **炼气期（0 阶）**：完整保留原版 `tao.png` / `tao_cast.png` 6 部件动态拂尘/发带/衣摆像素骨骼不动；
   - **筑基 / 元婴 / 化神（1~3 阶）**：挂载原生 `1338×374` 独立高清透明叠加层（`scaleMode: 'linear'`），彻底避免在 `500×150` 画布拉伸产生马赛克；9 张透明底 PNG（`xuanfu_{1,2,3}_{idle,cast}.png` `480×360`、统一脚底锚点 `(200, 306)`、`xuanfu_2_orb.png`、`xuanfu_3_island.png`、`edict_talisman.png`）已接入 [assets.ts](src/render/assets.ts)；
   - **零黑条无缝骨骼**：采用全宽 `0..480` 连续水平分段（`sy: 202..292` 每 3px 分段 + `+2px` 纵向重叠、上身 `0..204` 整块呼吸、双靴 `290..360` 钉死地面），严禁再用竖向切条配横向位移（会引起黑条闪烁）；
   - **三阶命名铁律**：四境界名称固定为 **炼气 / 筑基 / 元婴 / 化神**（原参考图手误写成「结丹期」，用户已确认**以「元婴」为准，不可更改**）；
   - **7 档招式全阶独立进化 + 4~6 档华丽时停**：严格保留 `0~6` 档各自完全不同的招式骨架（`灵符破煞 / 三清符阵 / 离火焚符 / 五雷天心符 / 太虚镇符 / 九宫封魔阵 / 万符归墟`），按筑基 → 元婴 → 化神逐阶放大规模、数量与法相；4/5/6 档恢复 `lighter` 柔光、`{8/3}` 八芒星阵、60 刻度星盘、燃烧灵符与斜斩，时停时长 `[1150, 1360, 1580]`ms；
   - **古法「敕令」替换**：`public/assets/hero/edict_talisman.png`（暗黑内廓 + 鎏金双边锯齿古羊皮纸像素敕令）已全面替换 3 档五雷天心符与 6 档万符归墟中所有程序化红框「敕」字印（覆盖全部 4 境界）。

2. **左侧行囊栏防溢出重排 & 主角血条精准居中**（[battleScene.ts](src/render/battleScene.ts)）：
   - 利用原「道具骰」下方空隙，将左上关卡卡由 `142px` 增高至 `188px`，移除流派被动行；BOSS 预告改入独立暗底内嵌框并配自动换行与高度兜底，40 关多词条零溢出；
   - 主角血条调整为 `pW = 346, pX = a.x + 76`（中心 `531px` 严丝合缝对齐主角头顶，与右侧 BOSS 血条 `346px` 完全对称），血条左上紧接主角名展示流派被动（`玄符道 · 翻骰多得购买点` 等 5 角色精简标签）。

3. **小关无弹窗流畅过幕 + 常驻石槽骰子化灰消散**（[battleScene.ts](src/render/battleScene.ts)）：
   - 非 BOSS 普通小关击杀后不再弹出「确定」弹窗：改为仅在上方对战区（`ZONES.arena`）降下黑幕（实时跳涨购买点、可点击立即跳过），同时下方盘面所有可见骰通过 `ColorMatrixFilter` 去色灰化、剥蚀裂纹并化作上升飞灰粒子（`ashParticles`）消散；结束后自动进入下一关（第 3 / 9 / 15… 关自动直开黑市）；
   - **出骰区 5 格 & 存骰区 3 格石槽底框常驻渲染**：骰子化灰消散时槽框全程稳稳留着，彻底消除槽框消失后突兀重现的问题。

4. **极简游戏美术风 BOSS / 战败结算页**（[modals.ts](src/render/modals.ts)、[realmHeroRenderer.ts](src/render/realmHeroRenderer.ts)）：
   - 仅 BOSS 关、第 40 关终极鬼王、战败时进入结算页；
   - 全屏 `0.82` 透明黑幕 + 极细金线，**无笨重石盒与数据图表框**；
   - **左侧**：通过 `RealmHeroHDRenderer.renderPortrait()` 60fps 实时驱动主角高清待机动画（炼气期同步使用原版 6 部件动态拂尘骨骼），下方直接展示剩余像素血格与携行符箓/法器像素实图；
   - **右侧**：直接复用战斗内 7 档厚重像素大数字（`getChunkyTexture`）展示巅峰一手伤害与累计总伤，下方实拍排开打出巅峰一手的 5 颗真实像素骰面、牌型名与像素铜钱 `+赏金`。

5. **选角大厅精简改版 + 2× 像素锻铁锁链 + 四阶实景动态待机**（[hallScene.ts](src/render/hallScene.ts)、[pixelArt.ts](src/render/pixelArt.ts)）：
   - 顶部五脉栏精简为纯名称签（去掉重复静止小人）；未启封四脉（灵光刃 / 天机卦 / 焚炉丹 / 堕火魔）覆以 `createForgedChainTexture()` 逐像素精绘的 2× 像素风「玄铁镇魔锁链」（四角锻铁铆钉 + 重力垂弧 + 3D 中空横环×穿孔竖环交叉重链 + 中心铜锁，上方 V 口清晰展示名称）；
   - 下方左右留白大幅舒展，右侧 `380×396` 动态展示窗（`608×634` 2× 超清）按所选境界分别叠入对应对战夜战实景（`炼气 → 忘川渡口`、`筑基 → 悬棺绝壁`、`元婴 → 倒悬天宫`、`化神 → 星陨剑墟`），四阶人物身高统一放大至 ~`375px`，横向对准战斗实景站台且纵向将原画真实地面（`134/150`）1:1 对齐双靴落地阴影，脚踏实地零悬浮。

6. **全链路黑屏渐显过渡**（[main.ts](src/main.ts)、[battleScene.ts](src/render/battleScene.ts)）：
   - 封面 ↔ 大厅 ↔ 战斗全部通过 `switchSceneAnimated()` 平滑渐黑渐显；
   - 点击「开始试炼 / 继续上次进度」时先全屏渐黑，切入战局后先淡开侧栏与盘面/开局择符，**上方对战区保留墨黑入场幕布与题字（`玄符道 · 化神试炼` / `第 X 关 · 秘境名` / `妖邪现身`）再缓缓褪黑渐显夜战战场**（点击对战区可加速揭幕）；
   - 小关切下一关保持对战区暗幕直连下一关 `triggerArenaFadeIn` / `triggerRealmCurtain`，新怪平滑浮现零闪切。

### 已完成的底层基线能力（V15 及之前已稳定运行）
- ✅ **9 层 WebP 全屏动态主标题封面 (`titleScene.ts`)**：544 KB 秒开首屏 + 两阶段错峰后台预载 + 加载失败可重试提示 + 柔光扫金 + 前后遮挡仙气柔波 + 鼠标/陀螺仪三层视差（销毁时自动清理监听）。
- ✅ **完整骰盅、拖拽、双焰计分与 10 妖反击**：盖盅摇盅 21 声哗啦声、6 帧 3D 翻滚落骰、点选与真实指针拖拽、顶部统一双焰撞击破框大数字、命中瞬间同步扣血 + 血条震动残影、`chunkyTexCache` LRU 防崩溃。
- ✅ **40 关终极架构 + BOSS 词条 + 黑市伪升阶**：5 角色无头核心规则、4 境界、全 40 关 BOSS 排班与 8 种词条（含 24 关墨煞吞行墨骰 / 40 关幽冥黑气马赛克骰、揭盅零穿帮、血条旁发光「！」随时重开图文说明）、黑市 4 格符架 + 轨 A/B 双轨伪升阶 + 8 张重做符箓 + 双修功方案 B，**8/8 单元测试（含 142,506 种 5 骰组合全量校验）全部通过**。
- ⚠️ **上线前约定复盘项（保持提醒用户）**：`缩地成寸(×2) + 七星剑(×1.4)` 顺子流常规爆发略高，后续准备正式发版前可与用户复盘确认是否微调。

---

## 二、目录结构速览

```text
toushai-wendao-webgl/
├── CHANGELOG.md               # V16 及历史版本更新日志
├── HANDOFF_WEBGL.md           # 本文档（跨机接力开发必读）
├── README.md                  # 项目总览与快速命令
├── docs/
│   └── 终极版规划草案.md      # 终极版 5 角色 / 4 境界 / 40 关 / 概率系统定稿蓝图
├── public/
│   ├── assets/
│   │   ├── hero/              # V16 新增：玄符道 1~3 阶 480×360 高清待机/施法、金丹、仙山、描金古法敕令（9 张 PNG）
│   │   ├── title/             # 9 层动态主标题封面 WebP 拆件
│   │   ├── tao_cast.png       # 炼气期玄符道实绘像素抬手施法帧
│   │   └── ...                # 8 大秘境、10 妖、五行骰、八卦盘、符箓、UI 像素图标
│   └── audio/                 # 4 段原版音频（charm / freeze / mountain / spellSound）
├── src/
│   ├── main.ts                # 入口、PixiJS 挂载、全局黑幕转场 switchSceneAnimated、?qa= 钩子
│   ├── audio/sound.ts         # WebAudio 合成音效、炉火与 7 轨古风配乐
│   ├── core/                  # 纯无头 TypeScript 核心引擎（0 DOM/Pixi 依赖，直接跑单测与跨端）
│   │   ├── types.ts / rng.ts / rules.ts / characters.ts / difficulties.ts / bosses.ts / achievements.ts / save.ts / engine.ts
│   ├── platform/              # 平台抽象层（web.ts 完整可用，wechat.ts 预留微信小游戏接口）
│   └── render/                # PixiJS WebGL 渲染层
│       ├── layout.ts          # 1620×818 逻辑舞台与各分区精确坐标
│       ├── theme.ts           # 玄铁石刻/冷银铆钉/锻金配色与通用控件
│       ├── pixelArt.ts        # 像素大数字、双焰画布、黑焰骰、八卦盘、2× 像素锻铁锁链 createForgedChainTexture
│       ├── assets.ts          # 两阶段资源加载器（含 hero/ 四阶高清精灵与敕令）
│       ├── realmHeroRenderer.ts # V16 核心：1338×374 高清四阶骨骼/进化招式/时停 + 结算页待机立绘 + 大厅实景动态展示窗
│       ├── arenaEngine.ts     # 500×150 像素战场（8 秘境动态特效、炼气期原版骨骼、10 妖与反击、挂载 hdRenderer）
│       ├── titleScene.ts      # 9 层动态主标题封面
│       ├── hallScene.ts       # 精简选角大厅（顶部名称签 + 像素玄铁锁链 + 下方四阶实景动态待机）
│       ├── battleScene.ts     # 战斗主舞台（防溢出侧栏、居中血条、小关黑幕+化灰消散、常驻石槽、进场渐显幕布）
│       └── modals.ts          # 全部弹窗与极简游戏美术风 BOSS/战败结算页
└── tests/
    └── core.test.ts           # 8 项核心单元测试（含 142,506 全手牌枚举）
```

---

## 三、本地开发、测试、预览与线上发布 SOP

```bash
# 1. 安装依赖 & 启动开发服
npm install
npm run dev

# 2. 类型检查 + 生产构建（输出到 dist/）
npm run build

# 3. 运行 8 项核心单元测试（自动打包执行并清理临时文件）
npm test

# 4. 本地预览生产包
npx vite preview --host 127.0.0.1 --port 4173 --strictPort
```

### 发布到线上 GitHub Pages 的标准步骤（切记不碰旧版根目录！）
```bash
# 在 toushai-wendao-webgl 构建并提交推送后：
rm -rf ../toushai-wendao/webgl/*
cp -R dist/. ../toushai-wendao/webgl/
cd ../toushai-wendao
git status   # 确认仅有 webgl/ 目录变动，严禁改动根目录旧版文件！
git add webgl/
git commit -m "deploy(webgl): V16 ..."
git push origin main
```

### 内置 `?qa=` 视觉自检快捷入口（不影响正常游玩）
- **封面与大厅**：
  - `/?qa=title` / `?qa=title_guide` / `?qa=title_ach`
  - `/?qa=hall&realm=0` / `1` / `2` / `3` — 选角大厅四阶实景背景、像素玄铁锁链与动态待机验收
- **角色与招式独立审核台**：
  - `/?qa=hero`（支持 `&realm=0..3&pose=idle|cast|hurt&spell=0..6&scene=0..7&ghost=1&snap=1`）
  - `/?qa=fx`（0~6 档符箓/剑阵对比）
- **战斗界面、过关黑幕与结算页**：
  - `/?qa=boss` / `?qa=boss6` / `?qa=boss_brief` / `?qa=boss6_brief` / `?qa=boss24_brief` — 40/6 关 BOSS 侧栏防溢出、居中血条与进场弹窗
  - `/?qa=clear_small` — 小关对战区黑幕 + 常驻石槽骰子化灰消散定格
  - `/?qa=result_boss` / `?qa=result_final` / `?qa=result_lost` — 极简游戏美术风 BOSS / 化神飞升 / 战败结算页（主角实时待机 + 像素大数字 + 5 颗真实像素骰面）
  - `/?qa=flames` / `?qa=final` / `?qa=cursed_dice` / `?qa=shop` / `?qa=shop4` / `?qa=shop_hands` / `?qa=shop_pool`

---

## 四、后续待推进里程碑（公司电脑接力方向）

1. **选角大厅进一步美术定制**：用户提到当前大厅精简版作为过渡，后续计划对选角大厅视觉结构做进一步定制设计。
2. **补齐剩余 4 脉角色实装与四阶外观/特效**：
   - 逐步启封 **灵光刃**（5s/3s 极速倒计时 UI 与已封存的 7 档剑阵特效）、**天机卦**（主动翻面与立卦 UI）、**焚炉丹**（丹炉焚骰 UI）、**堕火魔**（燃血与业火万能骰 UI）；
   - 同步为其余 4 脉补齐四阶立绘与技能进化。
3. **黑市符箓淬炼与平衡复盘**：待多角色体系完备后统一加回符箓淬炼与教学；上线前与用户复盘 `缩地成寸 + 七星剑` 顺子流数值。
4. **微信小游戏 & 移动端打包**：完善 `src/platform/wechat.ts` 适配分包、音频、存档与排行榜；商业化广告保持延后至游戏品质打磨完毕后再接入。

---

## 五、协作注意事项（请务必遵守）

- 用户是资深品牌/视觉设计师，对像素清晰度、锚点接地感、留白呼吸感、动效节奏要求极高；结算与 UI 偏好**直接运用游戏内美术资产**，避免堆砌后台仪表盘式框框与图表。
- **每次修改视觉/UI 后必须自行在真实浏览器截屏验收**（覆盖 `1280×720` 等尺寸），亲自看图核验零错位、零裁切、零闪烁、0 控制台/网络报错后再交付。
- **严禁修改 `toushai-wendao` 根目录旧版 v14.2 文件**，上线部署永远只覆盖 `toushai-wendao/webgl/`。
