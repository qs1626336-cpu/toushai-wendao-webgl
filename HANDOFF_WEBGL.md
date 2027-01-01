# 投骰问道 · 山门夜战（WebGL 跨端版 · V18.7.1）AI 接力与架构说明文档

> **给接力开发的 Antigravity / 开发者（如跨设备无缝接力）**
> **当前版本**：**V18.7.1**（`package.json` `18.7.1`，最后更新：2027-01-01）
> **源码仓库**：`qs1626336-cpu/toushai-wendao-webgl`（唯一活跃开发库）
> **线上 Pages 预览**：https://qs1626336-cpu.github.io/toushai-wendao/webgl/（部署在 `qs1626336-cpu/toushai-wendao` 仓库 `main` 分支的 `webgl/` 目录）
> **旧版架构声明（重要）**：`qs1626336-cpu/toushai-wendao` 根目录的旧版非 WebGL HTML/Canvas 架构已**正式停止更新并冻结**；后续所有迭代一律只在 `toushai-wendao-webgl` 进行，发布上线时**仅同步 `dist/` → `toushai-wendao/webgl/`**，严禁改动 `toushai-wendao` 根目录旧文件。

---

## 2027-01-01 战场边框与命盘定稿

- **素材**。[`battle.webp`](./public/assets/ui/battle.webp) 是战斗专用图集。[`assets.ts`](./src/render/assets.ts) 在战斗资源预载时生成 `battleArt`，按 `[x, y, 宽, 高]` 切出完整战场边框 `[0, 0, 1338, 374]`、命盘 `[0, 378, 460, 444]` 和圆钮 `[464, 378, 118, 118]`。旧石刻图集里的 `medal` 仍供弹窗使用。
- **遮挡关系**。[`battleScene.ts`](./src/render/battleScene.ts) 将完整边框放在战场画面及特效之上、操作台和血条之下。血条刷新时边框保持原位。命盘上护角压住战场下沿，右上护角遮住战场右下角的一部分。操作台顶部的重复横线已移除。
- **布局**。[`layout.ts`](./src/render/layout.ts) 以 1620×818 为逻辑舞台。战场下沿在 `y = 374`，命盘顶边在 `y = 360`，右边对齐 `x = 1620`。底图按 `455 / 444` 等比缩放，底部护角到操作台底线约 7 像素。盘心、圆钮、新骰落点和重摇横幅随命盘定位，重摇提示限宽 144 像素。
- **验收**。用 `/?qa=seed` 检查四边与两个上护角，连续两次点击「投骰」，先看三颗存骰归位，再检查五颗新骰、重摇按钮与横幅。已核对桌面浏览器投骰前后和横屏手机模拟画面。
- **真机进度**。新版 iOS 包已签名，包内网页资源与本次构建一致。安装时 iPhone 16 Pro Max 不可达，待重新连接后覆盖安装，再验证横屏边距、投骰与重摇、断网重启和存档恢复。

## iOS 离线版真机结果与后续美术流程

2027 年 1 月 1 日，开发者用 iPhone 16 Pro Max 实测了基于 `291a721` 的离线测试包。Mac 使用 Xcode 27.3，工程通过 Capacitor 9.2.1 将同一份 WebGL 构建和资源打包进 App。横屏运行，桌面图标采用封面白衣修士背影。

- **试玩范围**为开场到第一个商店之后。素材加载很快，操作响应流畅，未复现手机临时链接偶发的素材加载失败。
- **离线与恢复**通过。开启飞行模式并关闭 Wi‑Fi，彻底退出后从桌面重新打开，能恢复进度并继续战斗。切到后台再返回也能流畅接续。
- **验证范围**限于这台 iPhone 和上述流程。后续大批量美术的内存占用、长时间运行表现及 Windows 离线版仍待验证。

### 每批美术的验收步骤

1. 在 Mac 上运行 `npm run dev`，用电脑浏览器或开发工具预览新增素材，检查构图、动画、技能时序和交互。按需使用下文的 `?qa=` 入口。
2. 接上 iPhone，运行 `npm run build:ios`。该命令先构建 `dist/`，再执行 `cap sync ios`。核对新增文件在 `ios/App/App/public/` 中的路径、大小写及内容，尤其是手机专用图集。只在 Xcode 里重新运行会沿用上次同步的资源。
3. 在 Xcode 选中 iPhone，按 ⌘R 覆盖安装。检查新素材的首次加载、重复进出场景和触控响应。涉及开场、存档或资源加载的更新，再测断网重启和后台切回。
4. 日常验收跳过手机临时链接。电脑和 App 都正常时，偶发的临时链接缺图先记录。若同一素材反复失败或正式试玩也有问题，先查请求路径、部署文件和缓存。App 若反复缺图、黑屏、闪退或持续变卡，优先排查后再继续加美术。局部错位、动画偏差按具体问题修正。
5. 推送主分支时执行下文的发布流程，再用手机检查正式试玩地址。网页和 App 分别记录结果。

## 2027-01-01 石刻 UI 联调与 iOS 音频修复（`4a00faa` / `bc32000` / `1a62d74`）

- **PixiJS v8 `stonePlate` 命中铁律（`src/render/theme.ts`）**：`Graphics.texture()` 指令不含 `path`，`GraphicsContext.containsPoint()` 会直接跳过。`createButton` 已显式设置 `c.hitArea = new Rectangle(0, 0, opts.w, opts.h)`，并仅对非 `touch` 输入渲染悬停态、补齐 `pressed` 校验与 `pointerupoutside` / `pointercancel` 复位。后续新增任何仅用 `texture()` 绘制的可点击组件都必须显式设置 `hitArea` 或垫透明 `fill`。
- **`rivet` 图块去暗痕（`src/render/stoneArt.ts`）**：`installStoneArt()` 仅对 `rivet`（`[1658, 1504, 211, 96]`）的中央区域（`x: 30..189, y: 19..72`）做渐变填充去暗痕，保留四角铆钉、外框与斜角高光，无需重新有损压缩整张 `stone-ui.webp`。
- **流式背景音与 iOS 音频会话（`src/audio/sound.ts`、`src/main.ts`、`ios/App/App/AppDelegate.swift`）**：第一秘境 `mountain.mp3` 改为流式 `HTMLAudioElement`（`loop` / `preload="auto"` / `playsinline`），在 `unlock()` 同步手势栈内直接 `play()`；开关音乐、切后台、切秘境与 `duck()` 全部联动；`AudioContext` 增加 `onstatechange` 与 `interrupted` 恢复，音频拉取失败时清理 `cache` 允许重试；iOS 端设置 `AVAudioSession` 为 `.playback` + `.mixWithOthers`。
- **开局择符与战场装饰**。移除 `buildOpeningOffer` 多余的 `corners` 装饰及 `arenaHudLayer` 的重复描边与 `bracket` 角标。最新边框和命盘坐标见文首定稿。

## 玄符道四境待机与施法

- 玄符道四境使用 `public/assets/hero/motion/` 透明 WebP 图集。`src/render/xuanfuSheets.ts` 记录网格与脚底锚点，`xuanfuMotion.ts` 负责当前境界加载、任意待机帧起手与收招。各境界首帧用于加载占位。旧的分段骨骼与风轮叠加不再用于正式四境动画。
- 大厅、战场、黑市及结算共用每秒 24 帧的待机。攻击共 60 帧、2 秒，按从 0 计数的第 21 帧发射。元婴脑后飘带在攻击第 10–20、42–52 帧做局部渐变。
- 元婴专属脚阵在 `src/render/yuanyingHalo.ts` 中按场景时间旋转。先合成人物再将金阵绘在背后，受击时共用脚底锚点。化神保留图集自带的脚阵。
- 动作时钟从时停结束后开始。620 ms 启动 PixelFX 前奏，700 ms 出招，1080 ms 命中，怪物存活则 1780 ms 反击命中。2000 ms 收招完成。反击标记不再屏蔽玩家特效。
- 用 `?qa=hero&realm=2&spell=0` 看完整动作，或用 `?qa=fx_snap6&realm=3&at=810&counter=1` 定格。at 从动作起点计毫秒。下文 18.7.1 及更早的施法时间、图集路径只适用于历史版本。
- 本地通过 `npm test` 执行 9 项原有测试与 2 项图集、动作时序测试。

## 一、项目定位与 V18.7.1 最新上线核心成果

本项目采用 **TypeScript + PixiJS 8 (WebGL 2D) + Vite 6** 从零构建的跨端底座，面向 **一码四端**（网页试玩 / 微信小游戏优先 / Android / iOS），逻辑舞台固定 `1620 × 818`（约 `1.98:1`，自带移动端安全区适配）。

### V18.7.1（2026-12-31） 移动端开屏视频兼容与全端预缓冲、大厅去重影与圆形技能徽章

- **开屏视频全端流畅起播（[`public/assets/title/loop.js`](public/assets/title/loop.js)、[`index.html`](index.html)、[`src/render/titleScene.ts`](src/render/titleScene.ts)、[`src/main.ts`](src/main.ts)）**：
  - 支持 MSE 的设备（桌面 / 安卓）：先将 `cover.mp4`（856 KB）完整下载入内存再挂载 `MediaSource`，首轮追加后立即触发静音 `play()` 驱动硬件解码首帧，并预追加第二轮（~11.5 秒循环缓冲），彻底消除弱网边下边播卡顿；弱网超时或异常平滑降级至原生 HTTP 循环。
  - 不支持 MSE 的设备（如 iPhone Safari / 微信 iOS）：**绝不使用 `blob:` URL**（iOS `AVPlayer` 不支持 `blob:` MP4 字节范围请求），直接以 HTTP `url` 走原生缓冲循环，在加载幕布后主动触发静音起播，超时仅放行进入画面而不隐藏 `<video>`。
  - 封面阶段延后大厅与战斗后台预载（封面向下淡出 800ms 后再静默预热大厅，进入大厅后再后台预构战斗），避免抢占首屏带宽与主线程；`TitleScene` 监听 `playing`/`timeupdate` 同步撤去静态海报，并挂载原生 `touchstart`/`pointerdown` 兜底解锁移动端自动播放拦截；`<video id="cover">` 补齐 `webkit-playsinline` / `x5-playsinline` 且不套 `contain: strict`。
- **选角大厅去背景叠图 & 圆形技能徽章（[`src/render/hallScene.ts`](src/render/hallScene.ts)、[`src/render/hallBackdrop.ts`](src/render/hallBackdrop.ts)、[`src/render/realmHeroRenderer.ts`](src/render/realmHeroRenderer.ts)）**：
  - 移除 `renderHallShowcase()` 内重复绘制的第二层背景与圆形裁切遮罩，改为纯透明底动态主角层直接叠于全屏虚化底图之上，保留原版人物位置与大小（`position(256, 57)`、`450×470`），彻底消除四境界背景叠图重影；大厅背景改为按当前境界懒加载生成。
  - 选角大厅技能图标取消倾斜（`rotation: 0`）、按 `3:4` 原比例缩小至 `27×36` 并居中嵌入深底双圈鎏金圆形徽章框（圆心 `(728, 182)`、`r=26`，左边缘与「玄符道 / 试炼难度」`x=702` 严格对齐），右侧技能名与简介整体右移至 `x=770` 留出舒展间距。

### V18.6 高清封面与四境界预载

- 五骰百分比按实际视频缓冲、引擎与标题素材的加权进度显示，完成首帧渲染后到 100%。
- 沿用 V18.5 接缝，从原片重制 1440×728、24 fps、856 KB 的封面。浏览器在透明 WebGL 舞台下播放，框线和扫描线与首帧一起显现。点击后 1.8 秒内放大 3.5%。
- 音频设备初始化移至加载阶段，仍由手势解锁。骰子像素回读使用专门的 2D 上下文，减少阻塞。
- 炼气、筑基、元婴、化神的立绘及场景在开放大厅前完成解码，后三阶使用无损 WebP，按面部和脚底对齐。战斗坐标不变。

### V18.5 五骰加载与封面循环

- 首屏内联五行骰与播放器，黑底显示「问道路构筑中」。封面提前可点，加载完成后自动响应。
- 封面由 971 KB 减至 340 KB，保留 24 fps，按游戏画幅裁至 960×488。视频分片按网络情况预缓冲，循环复用已下载数据，不支持 MSE 时使用原生循环。
- 从 ceb5377 的原片取帧（从 0 计，右端不含），依次拼接 [78,156)、[156,192) 与 [18,54) 的 36 帧运动补偿渐变、[54,78)。文件末尾与开头为相邻帧。

### V18.4 五脉选角大厅

- 第四版大厅实装为 PixiJS 场景，沿用战斗分段气血、角色待机动画、原有存档及解锁状态。进入大厅首屏只需渡口和炼气人物。
- 选择任意境界查看难度、技能与外观，点「查看难度对照」比较四境界的基础数值。锁定境界可预览，开启「预览全境界」后可临时出战。
- 按《终极版规划草案》中的流派配色与机制，`src/render/hallIcons.ts` 绘制五脉各四阶技能符。当前仅开放玄符道，其他四脉保留锁定入口，未开放角色的图标仅供后续接入。

### V18.3.1 封面与入场修复

- HTML 先显示封面并记录首次点击，视频与 WebGL 并行启动。封面菜单约 310 ms 后可操作。
- 封面 1280×720、24 fps、7.25 秒、971208 字节。暗场重叠 14 帧后接回连续画面。分片 MP4 由 `public/assets/title/loop.js` 通过 MediaSource 顺序追加，定期清理旧缓冲。不支持时走原生循环，禁止播放时保留同帧海报。
- 大厅首屏只依赖渡口、炼气人物和五颗装饰骰。战斗模块与完整贴图后台加载，开始试炼前检查就绪状态。大厅界面沿用原版。

### V18.3 历史版本（2026-12-30 晚全量实机验收上线）

1. **动态封面流式瘦身 88.1% + 0ms 最高优先级起播揭幕**（`public/assets/title/cover.mp4`、`index.html`、`src/main.ts`、`src/render/titleScene.ts`）：
   - 原 `10.21 MB`（`1920×1080`、含静音废音轨、`moov` 在文件末尾）封面视频重编为 **`1.22 MB`（`1280×720` Lanczos `libx264 CRF 24`，无音轨，`moov@32` `faststart`）**，缩小 88.1% 且像素细节与原片几乎无差异；同步清理 `index.html` 残留的 3 条旧封面图预载（省 421 KB 无效请求）；
   - `boot()` 启动 `0ms` 即创建并预热 `<video>` 与 WebGL 初始化并行流式拉流，山门揭幕前调用 `titleScene.waitForCoverMotion(1500)` 等视频真正起播再淡出 `#boot`（本地 ~0.3s、弱网最长 1.5s 优雅降级至 `cover_poster.webp` 绝不黑屏，移动端自动播放受限时立即降级不空等）；
   - 封面动起来后延迟 `220ms` 静默预载 ~1.5 MB 核心素材，兼顾「95%+ 玩家第一眼即见完整动态封面」与「点击开启问道秒进大厅」。

### V18.2 核心优化（同日上线）

1. **首屏加载提速 5 倍、封面零黑屏与消除二次长等待**（[assets.ts](src/render/assets.ts)、[titleScene.ts](src/render/titleScene.ts)、[main.ts](src/main.ts)）：
   - **封面零黑屏**：新增 `public/assets/title/cover_poster.webp`（164 KB，提取自 `cover.mp4` 0.35s 平稳帧）作为底层无缝垫图，删去首屏 5 张废弃旧图请求；改为单视频轨优先加载（主轨就绪起播后再延迟挂载备用轨），弱网/自动播放受限亦 100% 秒出高清封面绝不黑屏；
   - **核心资源暴瘦 & 去重请求**：33 张符箓/法器/悟道卷全部转为高画质透明 WebP（`3.25 MB → 509 KB`，瘦身 84.6%）；消灭 `Assets.load` 与 `Image` 对 57 张共用贴图的双倍重复下载（只下载一次 `Image` 再 0ms 生成 `Texture`）；
   - **消除进游戏二次卡顿**：封面现身 `160ms` 后立即后台静默预载，且进大厅仅需 `HallScene` 就绪即可秒开（`BattleScene` 与音频延后在大厅期间无感预构）；点击「开始问道」若仍在拉资源自动暂歇封面视频让出 100% 带宽。
2. **黑市商店全卡片防字体堆叠修复**（[modals.ts](src/render/modals.ts)）：
   - 奇珍货架精炼 `归元卷`（`三 / 四 / 五同属性`）、`聚星卷`（`三 / 四 / 五同点`）与法器短简介，所有名称/副标/简介统一改为**流式动态纵坐标 + 单行最大宽度自适应钳宽**；
   - 符箓货架 `[心魔]` / `[易逝]` 贴纸独立成行并动态顺延，简介超长自动微调字号，彻底根治一切长名与折行字体堆叠。

### V18.1 核心升级（同日上线）

1. **玄符道四阶人物「方案 C」纯光效 Additive 叠加与施法精准对帧**（[assets.ts](src/render/assets.ts)、[arenaEngine.ts](src/render/arenaEngine.ts)、[realmHeroRenderer.ts](src/render/realmHeroRenderer.ts)、`public/assets/hero/xuanfu_fx*`）：
   - **人物主体**：保持 100% 原生超清真透明底原画（`tao.png / tao_cast.png` 与 `xuanfu_1/2/3_idle/cast.png`），各阶待机↔施法头脚 `0.0px` 精确对齐，彻底杜绝黑底抠图导致的秃头、黑洞、糊边与体型跳变；
   - **视频纯光效 Additive 叠加层**：仅按高饱和色度从视频剥离 **筑基 16fps 纯青风旋涡（`xuanfu_fx_wind.webp`）** 与 **化神 12fps 背后千辐金轮万丈光芒（`xuanfu_fx_wheel_burst.webp`）**，总增量仅 ~504 KB，采用 `lighter` 混色叠在原画背后层，零黑边、零污染人物；
   - **施法动作 ↔ PixelFX 精准对帧**：重做 `slash` 施法动作曲线为 `0~65ms` 凌厉瞬间抬手剑指（赶在所有技能飞出前完成出指）→ 全程稳立御法（至 `78%` 时长，化神金轮同步绽放万丈光芒）→ `78%~94%` 随技能落幕从容收招。

### V18 核心升级（同日全量验收上线）

1. **全套实绘像素道具资产全量替换（34 张高清透明底 PNG）**：
   - **21 张竖长古符**（`public/assets/charms/c0.png` ~ `c20.png`）：外围 Flood-Fill 精准抠透明底并保留内部太极/黑线/符耳，`#10 六阳真火` 锁定大火焰版本；
   - **6 件法器**（`public/assets/relics/r0.png` ~ `r5.png`）：与 `0~5`（双生骰/聚星骰/两仪骰/步罡骰/五行骰/归元骰）顺序与品阶框色 100% 对应；
   - **6 卷新版悟道卷**（`public/assets/scrolls/sc0.png` ~ `sc5.png`）：卷面点数/牌型图示与游戏牌型语义 100% 对齐（双生两对 / 步罡顺子 / 五行五珠 / 聚星五同点 / 两仪三带二 / 归元赤金五同）；
   - **透孔祥云金铜钱**（`public/assets/ui/coin.png`，`96×96` 20.6 KB）：覆盖全项目货币位并按容器留白分层定尺寸（结算大铜钱 `52px`、过关 `44px`、按钮 `21~24px`、黑市余额 `22px`、战斗侧栏 `19px`）；
   - 全部接入 [assets.ts](src/render/assets.ts)（采用 `linear` 清晰防断线缩放），并在 [theme.ts](src/render/theme.ts) 新增全局 `fitSprite()` 等比自适配工具，全项目（开局三选一、黑市、详情、教程、BOSS 词条、侧栏、触发飞入、升阶仪式、结算页）统一无变形呈现。

2. **黑市商店左图右文重构 + 二级详情 + 左栏大人物展窗**（[modals.ts](src/render/modals.ts)、[battleScene.ts](src/render/battleScene.ts)、[charmAscendRitual.ts](src/render/charmAscendRitual.ts)）：
   - **4 列符箓货架**：重构为 **左超大竖符直接悬浮（~98×184，去多余内框）+ 右极简必要信息（品阶/伪阶徽标、符名、1~2 行核心短简介 + `点看详情 ▸`）**；
   - **5 列奇珍货架（悟道卷 & 法器）**：重构为 **上半区超大原画主体悬浮（悟道卷 ~158×128 / 法器 ~126×126，彻底去除旧版深色小内框）+ 下半区精简简介与操作按钮**；
   - **二级详情菜单（`shop_info`）**：点击任意符箓/悟道卷/法器卡片进入大号清晰原画 + 完整数值 + 真实像素骰面演示 + 升级/购买/炼化快捷操作；
   - **黑市左栏大人物实时动态展窗**：吃掉法器下方多余留白，将左上主角展窗高度从 `114px` 扩大至 **`206px`**，并将静态小人升级为复用 `heroPortraitTexture` 的 **实时 60fps 四阶动态骨骼待机立绘**（炼气拂尘/筑基飘带/元婴金丹/化神仙山随当前境界同步）；同步更新摇骰升阶符箓飞回黑市左侧槽位的精确坐标（`dstX = 108, dstY = 389 + slotIdx * 74`）。

3. **全场景「仙品」卡面流光发光 + 品阶框统一 + 仪式与结算精修**（[theme.ts](src/render/theme.ts)、[battleScene.ts](src/render/battleScene.ts)、[charmAscendRitual.ts](src/render/charmAscendRitual.ts)、[modals.ts](src/render/modals.ts)）：
   - **全局 `attachImmortalSheen` 组件**：所有仙品符箓（含伪神红）与仙品法器（聚星骰 / 归元骰）在全游戏各界面自动挂载**贴轮廓双层呼吸外发光**（零方框溢色）+ **Sprite Alpha Mask 裁剪斜向卡面流光扫过** + **极细像素星芒**（已售出/被封印自动熄灭，自动跟随 hover 位移）；
   - **品阶色视觉统一**：战斗左侧符箓槽、道具骰槽与黑市左栏全部按 **凡品翠绿 / 灵品紫韵 / 仙品鎏金** 及 **伪紫 / 伪金 / 伪神红** 着框与底色；
   - **升阶成功贴身框补齐伪阶底色背板**：在 [charmAscendRitual.ts](src/render/charmAscendRitual.ts) 中新增底层伪阶深邃底色（伪紫/伪金/伪神红）+ 中心柔光晕，不再透出背后黑市杂底；
   - **BOSS 结算页左下携行法宝舒展重排**：血条略微上移，携行法宝横向步距由 `76` 拉宽至 **`94`**、名称下移留足 `10px+` 清晰间距，彻底告别拥挤压字。

---

### V17 / V16 已稳定运行的基线能力
- ✅ **PixelFX 双缓冲高精像素全 7 档 × 四境界进化技能**（`pixelfxUltRenderer.ts`、`src/render/pixelfx/`）：`669×187 → 2×` 整数最近邻缩放，四阶（炼气/筑基/元婴/化神）剧烈拉开，4~6 档居中招式名时停；
- ✅ **全怪物 & BOSS 街机级两段式受击闪白→炽红频闪**（`arenaEngine.ts` `foeFlash` 离屏剪影缓冲，零方框溢色）；
- ✅ **黑市同名符箓「摇骰炼符 · 升阶仪式」+ 轨 B 稀世成品调优（`4%/2.5%/1.5%`, `×2.0`）**：自动留目标骰重摇、气运加赠 `+1` 次、纯五行字块无点数、变色成功/变灰失败 + 弧线飞回槽位；
- ✅ **全屏动态视频封面 + 二段式电影感揭幕**（`public/assets/title/cover.mp4`、`titleScene.ts`）：双视频轨乒乓预解码无感循环 + `1.14×` 推近揭幕 + CRT 极淡扫描线；
- ✅ **玄符道四阶高清形态与古法「敕令」**、**40 关终极架构 + 8 种 BOSS 词条 + 黑焰诅咒骰 + 8 张重做符箓 + 8/8 单元测试全绿（含 142,506 种 5 骰组合全量校验）**。
- ⚠️ **上线前约定复盘项（保持提醒用户）**：`缩地成寸(×2) + 七星剑(×1.4)` 顺子流常规爆发略高，正式发版前需复盘确认。（`cover.mp4` 瘦身已于 V18.3 完成：`10.21 MB → 1.22 MB faststart`。）

---

## 二、目录结构速览

```text
toushai-wendao-webgl/
├── CHANGELOG.md                     # V18 及历史版本更新日志
├── HANDOFF_WEBGL.md                 # 本文档（跨机/AI 接力必读）
├── README.md                        # 项目总览与快速命令
├── docs/
│   └── 终极版规划草案.md            # 终极版 5 角色 / 4 境界 / 40 关 / 概率系统定稿蓝图
├── public/
│   ├── assets/
│   │   ├── charms/                  # V18.2 透明 WebP：21 张高清实绘竖符 (c0.webp ~ c20.webp)
│   │   ├── relics/                  # V18.2 透明 WebP：6 件高清实绘法器 (r0.webp ~ r5.webp)
│   │   ├── scrolls/                 # V18.2 透明 WebP：6 卷新版高清悟道卷 (sc0.webp ~ sc5.webp)
│   │   ├── ui/                      # UI 图标（含 96×96 透明方孔祥云金铜钱 coin.png）
│   │   ├── hero/                    # 玄符道 1~3 阶 480×360 高清待机/施法、金丹、仙山、敕令 + V18.1 纯青风/金轮万丈光 Additive 层
│   │   ├── title/                   # 动态视频封面 cover.mp4 + V18.2 首帧高清海报 cover_poster.webp + Logo 与三枚原画按钮 WebP
│   │   ├── tao_cast.png             # 炼气期玄符道实绘像素抬手施法帧
│   │   └── ...                      # 8 大秘境、10 妖、五行骰、八卦盘
│   └── audio/                       # 4 段原版音频（charm / freeze / mountain / spellSound）
├── src/
│   ├── main.ts                      # 入口、PixiJS 挂载、全局黑幕转场 switchSceneAnimated、延后后台预载、?qa= 钩子
│   ├── audio/sound.ts               # WebAudio 合成音效、炉火、7 轨古风配乐 + 升阶蓄力/成功/失败专属音效
│   ├── core/                        # 纯无头 TypeScript 核心引擎（0 DOM/Pixi 依赖，直接跑单测与跨端）
│   │   ├── types.ts / rng.ts / rules.ts / characters.ts / difficulties.ts / bosses.ts / achievements.ts / save.ts / engine.ts
│   ├── platform/                    # 平台抽象层（web.ts 完整可用，wechat.ts 预留微信小游戏接口）
│   └── render/                      # PixiJS WebGL 渲染层
│       ├── pixelfx/                 # MIT 开源 PixelFX 双缓冲像素特效核心 + 20 套 FX 模块
│       ├── pixelfxUltRenderer.ts    # 669×187→1338×374 2× 整数像素全 7 档 × 四境界进化大招 & 时停渲染器
│       ├── charmAscendRitual.ts     # 全屏极简半黑幕摇骰炼符仪式 + V18 伪阶底色背板 + 弧线飞回槽位
│       ├── realmHeroRenderer.ts     # 1338×374 高清四阶骨骼/进化招式/时停 + 结算页/黑市实时动态待机 + 大厅实景窗
│       ├── arenaEngine.ts           # 500×150 像素战场（8 秘境特效、炼气骨骼、10 妖两段受击闪白→红闪、挂载 hd/pfx）
│       ├── titleScene.ts            # 双视频轨乒乓无感循环动态封面 + CRT 极淡扫描线 + 1.14× 推近二段式揭幕
│       ├── hallScene.ts             # 精简选角大厅（顶部名称签 + 像素玄铁锁链 + 下方四阶实景动态待机）
│       ├── battleScene.ts           # 战斗主舞台（V18 侧栏品阶框与仙品流光、居中血条、小关黑幕+化灰消散、挂载 ascendRitual）
│       ├── modals.ts                # 全部弹窗、V18 黑市左图右文重构与大人物展窗、二级详情、极简结算页
│       ├── assets.ts / layout.ts / theme.ts (fitSprite & attachImmortalSheen) / pixelArt.ts / fx.ts
└── tests/
    └── core.test.ts                 # 8 项核心单元测试（含 142,506 全手牌枚举 + 摇骰升阶概率与双轨校验）
```

---

## 三、本地开发、测试、预览与线上发布 SOP

```bash
# 1. 安装依赖 & 启动开发服
npm install
npm run dev

# 2. 类型检查 + 生产构建（输出到 dist/）
npm run build

# 3. 运行 9 项核心测试和 2 项四境动画测试
npm test
# Windows PowerShell 若禁用了 npm.ps1，可运行 npm.cmd test

# 4. 本地预览生产包
npx vite preview --host 127.0.0.1 --port 4173 --strictPort
```

### 在新 Mac 上运行 iOS 离线版

1. 安装完整 Xcode 和 iOS SDK，使用 Node.js 24 执行 `npm ci` 和 `npm run build:ios`。打开 `ios/App/App.xcodeproj`。工程已包含图标，构建资源和本地依赖链接由同步命令生成。
2. 在 Xcode 的 **App → Signing & Capabilities** 勾选自动签名，选择自己的团队。用数据线连接并解锁 iPhone，按提示信任电脑，在「设置 → 隐私与安全性」开启开发者模式，重启后再次确认。
3. 选择真机，按 ⌘R。首次打开若提示开发者未受信任，保持联网，在「设置 → 通用 → VPN 与设备管理」中信任自己的开发者账户。个人免费签名过期后需重新构建安装。

### 发布到线上 GitHub Pages 的标准步骤（严禁碰旧版根目录！）
每次更新源码仓库的 `main` 后，同步发布到[原试玩地址](https://qs1626336-cpu.github.io/toushai-wendao/webgl/)，并检查公网实际加载的版本。

1. 核对源码提交，使用该提交的干净工作目录运行 `npm test`、`npm run build`。若本地还有其他改动，使用独立目录构建。
2. 比对 `dist/` 和部署仓库 `main` 的 `webgl/`，按文件内容增删改。用 Git 或 GitHub Git Data API 以当前部署提交为基础生成一次提交，核对 `webgl/` 以外的所有文件均未变化。产物相同则跳过重复提交。
3. 部署提交末尾记录 `WebGL-Source: <源码提交完整 SHA>`。推送前复核两个仓库的分支，远端有变动时重新比对，禁止强推。
4. 等待 Pages 部署成功。比对公网 `webgl/index.html` 所引用的入口脚本与本地构建结果，再检查关键素材和游戏画面。若仍返回旧版，检查部署状态与缓存，区分源码已推送、部署已提交和试玩已生效。

### 内置 `?qa=` 视觉自检快捷入口（不影响正常游玩）
  - `/?qa=seed` — 首局战场、命盘护角、投骰与重摇
- **V18 新美术、黑市重构、仙品流光 & 升阶底色**：
  - `/?qa=shop` / `/?qa=shop4` — 黑市 4 格（左图右文符箓 + 去框奇珍大图 + 206px 动态主角大展窗 + 仙品流光 + 新金铜钱）
  - `/?qa=ascend_info` / `/?qa=ascend_cup` / `/?qa=ascend_luck` / `/?qa=ascend_ok` / `/?qa=ascend_fail`
  - `/?qa=result_boss` / `/?qa=result_final` / `/?qa=result_lost`（含 52px 大金铜钱与舒展携行法宝）
- **动态封面、大厅、人物与 PixelFX 全 7 档 × 四境界**：
  - `/` 或 `/?qa=title` / `/?qa=title_menu` / `/?qa=title_guide` / `/?qa=title_ach`
  - `/?qa=hall&realm=0..3`、`/?qa=hero&realm=0..3`、`/?qa=fx`
  - `/?qa=fx_snap0b&realm=0&at=120` / `at=485` / `at=565`、`/?qa=fx_snap2b&realm=3&at=180`、`/?qa=fx_still4..6`
  - `/?qa=boss` / `boss6` / `boss24_brief`、`/?qa=clear_small`、`/?qa=flames` / `final` / `cursed_dice`

---

## 四、后续待推进里程碑（下一棒接力方向）

1. **剩余美术资源重构对接**：后续接入 **BOSS 负面词条图标（9 个）**、**成就徽章（11 个）** 以及其他角色/怪物/UI 新资产（`cover.mp4` 已瘦身至 856 KB 并完成手机双端验收）。
2. **补齐剩余 4 脉角色实装与四阶外观/特效**：逐步启封 **灵光刃**、**天机卦**、**焚炉丹**、**堕火魔** 并接入 PixelFX 四阶技能进化。
3. **数值平衡复盘与微信小游戏打包**：正式发版前复盘 `缩地成寸 + 七星剑` 顺子流爆发数值；完善 `src/platform/wechat.ts` 适配分包、音频、存档与排行榜。

---

## 五、协作与开发铁律（务必遵守）

- **审美铁律**：用户是资深品牌/视觉设计师，极度反感“无脑套框、套外轮廓、套后台仪表盘式卡片”，追求**游戏内美术本体直接悬浮、留白克制呼吸、像素清晰锐利、锚点脚踏实地**；不要在纯五行判定图示里混入骰子点数避免误导；人物主体严禁使用模糊黑底抠图破坏发丝与像素轮廓。
- **四境界命名铁律**：永远为 **炼气 / 筑基 / 元婴 / 化神**（严禁写“结丹”）。
- **PixiJS v8 与移动端踩坑提示**：
  - `getChunkyTexture()` 仅支持 ASCII 数字与 `X/+/-`，**不可用于中文大字**；中文醒目大字统一使用 `makeText(..., { bold: true, stroke })`；
  - `ColorMatrixFilter` 叠加 `saturate()` 与 `brightness()` 时，第二个调用必须传 `multiply = true`，否则会清空前一个矩阵；
  - **移动端开屏视频铁律**：原生 `<video>` 回退**严禁使用 `blob:` URL**（iOS `AVPlayer` 缺字节范围支持会直接报错锁死静态图），必须直走 HTTP `url`；严禁对 `#opening` 加 `contain: strict`；MSE 与原生缓冲均须在幕布后主动触发静音 `play()` 驱动首帧解码，且超时不可设置 `video.hidden = true`，保留给 `TitleScene` 原生 `touchstart`/`pointerdown` 手势解锁；替换封面需保留分片 MP4、连续接缝和匹配的 AVC 编码标识。
  - **大厅图层铁律**：`hallBackdrop` 已提供全屏虚化底图，`renderHallShowcase()` 必须保持纯透明底渲染主角，严禁再叠绘第二层场景底图导致重影。
  - 仙品卡面流光统一通过 `attachImmortalSheen(parent, sp, opts)` 挂载（Sprite Alpha Mask 严格裁剪在像素轮廓内，零方框溢色）。
- **实机视觉 QA 铁律**：每次修改视觉/UI/动效后必须构建并在真实浏览器（1280×720）截屏，关键人物/图标需做局部放大核验零秃头、零黑洞、零错位、零报错后再交付。
- **仓库隔离铁律**：严禁修改 `toushai-wendao` 根目录旧版 v14.2 文件，线上 Pages 部署永远只覆盖 `toushai-wendao/webgl/`。
