import { Application, Container, Graphics } from 'pixi.js';
import { GameEngine } from './core/engine';
import { type GameTextures, loadCoreTextures, loadHallTextures, loadTitleTextures } from './render/assets';
import { STAGE_H, STAGE_W, computeStageViewport } from './render/layout';
import { TitleScene } from './render/titleScene';
import { HallScene } from './render/hallScene';
import type { BattleScene } from './render/battleScene';
import { soundEngine } from './audio/sound';
import { platform } from './platform';

declare global {
  interface Window {
    openingPlayer: { report: (stage: string, value: number) => void; ready: Promise<void>; downloaded: Promise<void> };
  }
}

async function boot(): Promise<void> {
  const container = document.getElementById('app');
  const bootEl = document.getElementById('boot');
  const progEl = document.getElementById('bootProgress');
  if (!container) return;

  const qaMode = new URLSearchParams(window.location.search).get('qa');
  const isTitleEntry = !qaMode || qaMode === 'title' || qaMode === 'title_menu' || qaMode === 'title_ach';

  const preloadedCoverVideo = isTitleEntry ? document.querySelector<HTMLVideoElement>('#cover') : null;
  const opening = window.openingPlayer;
  opening.report('engine', 0.5);
  const titleReady = loadTitleTextures(pct => opening.report('title', pct / 100));
  let hallAssets: ReturnType<typeof loadHallTextures> | undefined = isTitleEntry ? undefined : loadHallTextures();
  // 预载失败时点击可重试。
  void hallAssets?.catch(() => {});
  const app = new Application();
  const rendererReady = app.init({
    resizeTo: container,
    backgroundAlpha: 0,
    preference: 'webgl',
    antialias: false,
    roundPixels: true,
    resolution: Math.min(2, window.devicePixelRatio || 1),
    autoDensity: true,
  });
  if (isTitleEntry) soundEngine.prepareContext();
  await Promise.all([titleReady, rendererReady]);
  opening.report('engine', 1);
  container.appendChild(app.canvas);

  const engine = new GameEngine();
  soundEngine.setFlags(engine.profile.settings.musicOn, engine.profile.settings.soundOn);

  const titleTex = await titleReady;

  const unlockAudio = () => soundEngine.unlock();
  window.addEventListener('pointerdown', unlockAudio, { passive: true });
  window.addEventListener('touchend', unlockAudio, { passive: true });
  window.addEventListener('click', unlockAudio, { passive: true });
  window.addEventListener('keydown', unlockAudio);

  // 约束比例舞台容器（1620 × 818，约 1.98:1）+ 外缘玄铁微框，避免桌面拉伸与 iPhone 边缘控件冲突
  const stageFrame = new Graphics();
  const stageRoot = new Container();
  const stageClip = new Graphics().rect(0, 0, STAGE_W, STAGE_H).fill(0xffffff);
  stageRoot.addChild(stageClip);
  stageRoot.mask = stageClip;

  let activeMode: 'title' | 'hall' | 'battle' = 'title';
  let hallScene: HallScene | null = null;
  let battleScene: BattleScene | null = null;
  let coreLoadPct = 0;
  let waitingForCore = false;
  let transitioning = false;

  // 全局场景切换黑幕覆层（位于所有场景之上，提供丝滑的「渐黑 → 切场 → 渐显」过渡，彻底消除生硬跳切）
  const transitionVeil = new Graphics();
  transitionVeil.rect(0, 0, STAGE_W, STAGE_H).fill({ color: 0x04080d });
  transitionVeil.alpha = 0;
  transitionVeil.visible = false;
  transitionVeil.eventMode = 'static';

  const fadeVeil = (from: number, to: number, durMs: number) =>
    new Promise<void>((resolve) => {
      const t0 = performance.now();
      transitionVeil.alpha = from;
      const step = (now: number) => {
        const q = Math.max(0, Math.min(1, (now - t0) / Math.max(1, durMs)));
        const ease = q < 0.5 ? 2 * q * q : 1 - Math.pow(-2 * q + 2, 2) / 2;
        transitionVeil.alpha = from + (to - from) * ease;
        if (q < 1) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });

  const titleScene = new TitleScene(engine, titleTex, {
    onEnterHall: () => {
      void enterHall();
    },
    onOpenTutorial: () => {
      void runWithCore(() => titleScene.openModal('tutorial'));
    },
    onMenuRevealed: () => { void ensureHallReady().catch(() => {}); },
    preloadedVideo: preloadedCoverVideo,
  });

  stageRoot.addChild(titleScene, transitionVeil);
  app.stage.addChild(stageFrame, stageRoot);

  const syncViewport = () => {
    app.resize();
    const vp = computeStageViewport(app.screen.width, app.screen.height, platform.getSafeArea());
    stageRoot.scale.set(vp.scale);
    stageRoot.position.set(Math.round(vp.offsetX), Math.round(vp.offsetY));

    // 在舞台四周绘制极克制的玄铁细框（桌面宽屏/iPad 下如精致游戏窗口，iPhone 下留出安全呼吸空间）
    stageFrame.clear();
    const w = Math.round(STAGE_W * vp.scale);
    const h = Math.round(STAGE_H * vp.scale);
    const openingLayer = document.getElementById('opening');
    if (openingLayer) Object.assign(openingLayer.style, {
      left: stageRoot.x + 'px', top: stageRoot.y + 'px', width: w + 'px', height: h + 'px',
    });
    stageFrame.rect(Math.round(vp.offsetX) - 2, Math.round(vp.offsetY) - 2, w + 4, h + 4).stroke({
      color: 0x3b4d56,
      width: 2,
      alpha: 0.75,
    });
  };

  function switchScene(mode: 'title' | 'hall' | 'battle'): void {
    activeMode = mode;
    titleScene.visible = mode === 'title';
    titleScene.setVideoActive(mode === 'title');
    if (hallScene) hallScene.visible = mode === 'hall';
    if (battleScene) battleScene.visible = mode === 'battle';
    if (mode === 'title') {
      soundEngine.setScene(-1);
      titleScene.rebuild();
    } else if (mode === 'hall' && hallScene) {
      soundEngine.setScene(-1);
      hallScene.rebuild();
      performance.mark('hall-visible');
      void ensureBattleReady().then(() => soundEngine.prefetch()).catch(() => {});
    } else if (mode === 'battle' && battleScene) {
      battleScene.enter();
    }
    syncViewport();
  }

  async function switchSceneAnimated(
    mode: 'title' | 'hall' | 'battle',
    opts?: { battleIntro?: boolean; beforeSwitch?: () => boolean | void },
  ): Promise<void> {
    if (transitioning) return;
    transitioning = true;
    // 确保黑幕始终置顶于所有场景之上
    stageRoot.addChild(transitionVeil);
    transitionVeil.visible = true;
    transitionVeil.alpha = 0;
    try {
      const battleIntro = Boolean(opts?.battleIntro && mode === 'battle');
      const enteringHall = activeMode === 'title' && mode === 'hall';
      await fadeVeil(0, 1, battleIntro ? 280 : enteringHall ? 75 : 180);
      if (opts?.beforeSwitch) {
        const ok = opts.beforeSwitch();
        if (ok === false) {
          await fadeVeil(1, 0, 180);
          return;
        }
      }
      switchScene(mode);
      if (battleIntro && battleScene) {
        // 黑屏峰值瞬间挂载对战区渐显幕布：全屏先淡开显现下方操作台与侧栏，上方夜战对战区随后缓缓揭幕！
        battleScene.playEntryReveal();
        await new Promise<void>((r) => window.setTimeout(r, 90));
      } else if (!enteringHall) {
        await new Promise<void>((r) => window.setTimeout(r, 30));
      }
      await fadeVeil(1, 0, battleIntro ? 440 : enteringHall ? 125 : 240);
    } finally {
      transitionVeil.alpha = 0;
      transitionVeil.visible = false;
      transitioning = false;
    }
  }

  let hallPromise: Promise<HallScene> | undefined;
  let corePromise: Promise<GameTextures> | undefined;
  let battlePromise: Promise<BattleScene> | undefined;
  let startingRun = false;
  let entering = false;

  function ensureHallReady(): Promise<HallScene> {
    if (hallPromise) return hallPromise;
    hallAssets ??= loadHallTextures();
    hallPromise = hallAssets.then((assets) => {
      const hall = new HallScene(engine, assets, {
        onStartRun: (charId, realm) => void startBattle(() => { engine.startNewRun(charId, realm); }),
        onResumeRun: () => void startBattle(() => engine.resumeSavedRun()),
        onBackTitle: () => { if (!startingRun) void switchSceneAnimated('title'); },
      });
      hall.visible = false;
      hallScene = hall;
      stageRoot.addChild(hall, transitionVeil);
      performance.mark('hall-ready');
      return hall;
    }).catch(err => {
      hallPromise = undefined;
      hallAssets = undefined;
      throw err;
    });
    return hallPromise;
  }

  async function enterHall() {
    if (transitioning || waitingForCore || entering) return;
    entering = true;
    const hint = window.setTimeout(() => titleScene.setLoadingHint('正在进入山门…'), 180);
    try {
      await ensureHallReady();
      titleScene.setLoadingHint(null);
      void switchSceneAnimated('hall');
    } catch (err) {
      console.error(err);
      titleScene.setLoadingHint('资源载入失败，请再点重试', true);
    } finally {
      clearTimeout(hint);
      entering = false;
    }
  }

  function ensureCoreReady(): Promise<GameTextures> {
    return corePromise ??= ensureHallReady().then(async () => {
      const assets = await hallAssets!;
      const textures = await loadCoreTextures(titleTex, pct => {
        coreLoadPct = pct;
        if (waitingForCore) titleScene.setLoadingHint('灵力凝聚中（' + pct + '%）');
        if (startingRun && progEl) progEl.textContent = '准备试炼（' + pct + '%）';
      });
      // 将完整四境界素材补入大厅持有的同一对象。
      Object.assign(assets.rawImages, textures.rawImages);
      titleScene.setCoreTextures(textures);
      return textures;
    }).catch(err => {
      corePromise = undefined;
      coreLoadPct = 0;
      throw err;
    });
  }

  function ensureBattleReady(): Promise<BattleScene> {
    return battlePromise ??= Promise.all([ensureCoreReady(), import('./render/battleScene')])
      .then(([textures, { BattleScene }]) => {
        const battle = new BattleScene(engine, textures, {
          onBackHall: () => { void switchSceneAnimated('hall'); },
        });
        battle.visible = false;
        battleScene = battle;
        stageRoot.addChild(battle, transitionVeil);
        return battle;
      }).catch(err => {
        battlePromise = undefined;
        throw err;
      });
  }

  async function startBattle(beforeSwitch: () => boolean | void) {
    if (startingRun || transitioning) return;
    startingRun = true;
    const hint = window.setTimeout(() => {
      if (progEl) progEl.textContent = '准备试炼（' + coreLoadPct + '%）';
      if (bootEl) {
        bootEl.className = '';
        document.getElementById('bootPercent')?.remove();
      }
    }, 200);
    try {
      await ensureBattleReady();
      clearTimeout(hint);
      bootEl?.classList.add('fade');
      await switchSceneAnimated('battle', { battleIntro: true, beforeSwitch });
    } catch (err) {
      console.error(err);
      bootEl?.classList.add('fade');
      window.alert('试炼资源载入失败，请重试');
    } finally {
      clearTimeout(hint);
      startingRun = false;
    }
  }

  async function runWithCore(action: () => void): Promise<void> {
    if (waitingForCore || entering) return;
    waitingForCore = true;
    titleScene.setLoadingHint(`灵力凝聚中（${coreLoadPct}%）`);
    try {
      await ensureCoreReady();
    } catch (err) {
      console.error('Core preload failed:', err);
      waitingForCore = false;
      titleScene.setVideoActive(activeMode === 'title');
      titleScene.setLoadingHint('资源载入失败，请再点重试', true);
      return;
    }
    waitingForCore = false;
    titleScene.setLoadingHint(null);
    action();
  }

  titleScene.rebuild();
  new ResizeObserver(() => syncViewport()).observe(container);
  window.addEventListener('resize', () => {
    syncViewport();
    requestAnimationFrame(syncViewport);
  });
  window.addEventListener('orientationchange', () => {
    setTimeout(syncViewport, 120);
  });
  syncViewport();

  app.ticker.add((ticker) => {
    const dtSec = ticker.deltaMS / 1000;
    if (activeMode === 'title') titleScene.update(dtSec);
    else if (activeMode === 'hall' && hallScene) hallScene.update(dtSec);
    else if (activeMode === 'battle' && battleScene) battleScene.update(dtSec);
  });

  (window as unknown as { ToushaiWebGL?: unknown }).ToushaiWebGL = {
    engine,
    rendererType: app.renderer.name,
    switchScene: (mode: 'title' | 'hall' | 'battle') => {
      if (mode === 'title') switchScene('title');
      else if (mode === 'hall') void ensureHallReady().then(() => switchScene('hall'));
      else void runWithCore(() => { void ensureBattleReady().then(() => switchScene('battle')); });
    },
    getViewport: () => computeStageViewport(app.screen.width, app.screen.height, platform.getSafeArea()),
  };

  const dismissBoot = () => {
    if (bootEl) {
      const percent = document.getElementById('bootPercent');
      if (percent) percent.textContent = '100%';
      bootEl.classList.add('fade');
    }
  };

  if (isTitleEntry) {
    if (qaMode === 'title_menu') titleScene.revealMenuInstant();
    if (qaMode === 'title_ach') titleScene.openModal('achievements');
    app.render();
    await opening.ready;
    titleScene.setVideoActive(true);
    app.render();
    dismissBoot();
    window.setTimeout(() => {
      if (activeMode === 'title') void ensureHallReady().catch(() => {});
    }, 800);
  } else if (qaMode === 'title_guide') {
    titleScene.setVideoActive(false);
    await ensureCoreReady();
    switchScene('title');
    titleScene.openModal('tutorial');
    dismissBoot();
  } else if (qaMode === 'hall') {
    titleScene.setVideoActive(false);
    await ensureCoreReady();
    const realmParam = Number(new URLSearchParams(window.location.search).get('realm') ?? 0);
    const initRealm = Math.max(0, Math.min(3, Number.isFinite(realmParam) ? Math.trunc(realmParam) : 0)) as 0 | 1 | 2 | 3;
    switchScene('hall');
    hallScene!.setSelectedRealm(initRealm);
    dismissBoot();
  } else {
    titleScene.setVideoActive(false);
    await ensureBattleReady();
    // 审核时先确定境界，避免先解码炼气的大图集再切换到指定角色。
    const requested = new URLSearchParams(location.search).get('realm');
    const initial = requested === null && qaMode.startsWith('fx') ? 2 : Math.trunc(Number(requested)) || 0;
    engine.run.realm = Math.max(0, Math.min(3, initial)) as 0 | 1 | 2 | 3;
    switchScene('battle');
    battleScene!.applyQaPreview(qaMode);
    dismissBoot();
  }
}

boot().catch((err) => {
  console.error('WebGL boot failed:', err);
  const prog = document.getElementById('bootProgress');
  document.getElementById('bootPercent')?.remove();
  if (prog) prog.textContent = `启动失败：${String(err)}`;
});
