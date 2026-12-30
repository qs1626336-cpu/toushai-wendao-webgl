import { Application, Container, Graphics } from 'pixi.js';
import { GameEngine } from './core/engine';
import { type GameTextures, loadCoreTextures, loadTitleTextures } from './render/assets';
import { STAGE_H, STAGE_W, computeStageViewport } from './render/layout';
import { TitleScene } from './render/titleScene';
import { HallScene } from './render/hallScene';
import { BattleScene } from './render/battleScene';
import { soundEngine } from './audio/sound';
import { platform } from './platform';

async function boot(): Promise<void> {
  const container = document.getElementById('app');
  const bootEl = document.getElementById('boot');
  const progEl = document.getElementById('bootProgress');
  if (!container) return;

  const qaMode = new URLSearchParams(window.location.search).get('qa');
  const isTitleEntry = !qaMode || qaMode === 'title' || qaMode === 'title_menu' || qaMode === 'title_ach';

  // 0ms 最高优先级预热 1.22MB faststart 动态封面视频，与 WebGL 初始化及封面贴图并行流式下载，确保揭幕第一眼即在播放
  let preloadedCoverVideo: HTMLVideoElement | null = null;
  if (isTitleEntry && typeof document !== 'undefined') {
    const v = document.createElement('video');
    v.src = './assets/title/cover.mp4';
    v.muted = true;
    v.defaultMuted = true;
    v.loop = false;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', '');
    v.preload = 'auto';
    v.crossOrigin = 'anonymous';
    v.load();
    void v.play().catch(() => {});
    preloadedCoverVideo = v;
  }

  const app = new Application();
  await app.init({
    resizeTo: container,
    backgroundColor: 0x091015,
    preference: 'webgl',
    antialias: false,
    roundPixels: true,
    resolution: Math.min(2, window.devicePixelRatio || 1),
    autoDensity: true,
  });
  container.appendChild(app.canvas);

  const engine = new GameEngine();
  soundEngine.setFlags(engine.profile.settings.musicOn, engine.profile.settings.soundOn);

  // 第一阶段极速首屏：仅拉取 5 张轻量封面 WebP（~250 KB），与 1.22MB 流式封面视频并行就绪
  const titleTex = await loadTitleTextures((pct) => {
    if (progEl) progEl.textContent = `正在开启山门（${pct}%）`;
  });

  window.addEventListener('pointerdown', () => soundEngine.unlock(), { passive: true });
  window.addEventListener('keydown', () => soundEngine.unlock());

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
      // 玩家要进游戏时若后台尚在拉资源，先暂歇封面视频把 100% 带宽让给核心资源
      if (!hallScene) titleScene.setVideoActive(false);
      void runWithCore(() => { void switchSceneAnimated('hall'); });
    },
    onOpenTutorial: () => {
      void runWithCore(() => {
        titleScene.openModal('tutorial');
      });
    },
    onMenuRevealed: () => {
      ensureCoreReady().catch(() => {});
    },
    preloadedVideo: preloadedCoverVideo,
    autoLoadVideo: isTitleEntry,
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
      await fadeVeil(0, 1, battleIntro ? 280 : 180);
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
      } else {
        await new Promise<void>((r) => window.setTimeout(r, 30));
      }
      await fadeVeil(1, 0, battleIntro ? 440 : 240);
    } finally {
      transitionVeil.alpha = 0;
      transitionVeil.visible = false;
      transitioning = false;
    }
  }

  let coreTexturesReady: GameTextures | null = null;
  let corePromise: Promise<{ textures: GameTextures; hall: HallScene }> | null = null;
  let battlePromise: Promise<BattleScene> | null = null;

  const ensureBattleReady = async (): Promise<BattleScene> => {
    if (battleScene) return battleScene;
    if (!battlePromise) {
      battlePromise = (async () => {
        const { textures } = await ensureCoreReady();
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
        const nextBattle = new BattleScene(engine, textures, {
          onBackHall: () => { void switchSceneAnimated('hall'); },
        });
        nextBattle.visible = false;
        battleScene = nextBattle;
        stageRoot.addChild(battleScene, transitionVeil);
        return battleScene;
      })();
    }
    return battlePromise;
  };

  const ensureCoreReady = () => {
    if (!corePromise) {
      corePromise = (async () => {
        let nextHall: HallScene | null = null;
        try {
          const textures = await loadCoreTextures(titleTex, (pct) => {
            coreLoadPct = pct;
            if (waitingForCore) {
              titleScene.setLoadingHint(`灵力凝聚中（${pct}%）`);
            }
          });
          coreTexturesReady = textures;
          titleScene.setCoreTextures(textures);

          // 仅需先建完选角大厅即可秒开进大厅，绝不让 BattleScene 阻塞从封面进游戏！
          await new Promise<void>((r) => requestAnimationFrame(() => r()));
          nextHall = new HallScene(engine, textures, {
            onStartRun: (charId, realm) => {
              void (async () => {
                await ensureBattleReady();
                await switchSceneAnimated('battle', {
                  battleIntro: true,
                  beforeSwitch: () => {
                    engine.startNewRun(charId, realm);
                  },
                });
              })();
            },
            onResumeRun: () => {
              void (async () => {
                await ensureBattleReady();
                await switchSceneAnimated('battle', {
                  battleIntro: true,
                  beforeSwitch: () => engine.resumeSavedRun(),
                });
              })();
            },
            onBackTitle: () => { void switchSceneAnimated('title'); },
          });
          nextHall.visible = false;

          hallScene = nextHall;
          stageRoot.addChild(hallScene, transitionVeil);

          // 空闲时在后台提前建好 BattleScene 与音频预载，玩家在选角大厅挑选期间 0 感知完成
          window.setTimeout(() => {
            ensureBattleReady().catch(() => {});
            soundEngine.prefetch();
          }, 220);

          return { textures, hall: hallScene };
        } catch (err) {
          nextHall?.destroy({ children: true });
          corePromise = null;
          coreLoadPct = 0;
          throw err;
        }
      })();
    }
    return corePromise;
  };

  async function runWithCore(action: () => void): Promise<void> {
    if (hallScene && coreTexturesReady) {
      action();
      return;
    }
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
      else if (mode === 'hall') void runWithCore(() => switchScene('hall'));
      else void runWithCore(() => { void ensureBattleReady().then(() => switchScene('battle')); });
    },
    getViewport: () => computeStageViewport(app.screen.width, app.screen.height, platform.getSafeArea()),
  };

  const dismissBoot = () => {
    if (bootEl) {
      bootEl.classList.add('fade');
      setTimeout(() => bootEl.remove(), 260);
    }
  };

  if (isTitleEntry) {
    if (qaMode === 'title_menu') titleScene.revealMenuInstant();
    if (qaMode === 'title_ach') titleScene.openModal('achievements');
    // 方案 1：最多等待 1.5s 让 1.22MB faststart 封面动画真正动起来再拉开山门帷幕，95%+ 玩家第一眼即见完整活封面！
    if (progEl) progEl.textContent = '山门初开，灵气汇聚中…';
    await titleScene.waitForCoverMotion(1500);
    dismissBoot();
    // 动态封面已起播后延迟 220ms 静默在后台拉取 ~1.5MB 核心素材：既不与首帧视频抢带宽，点击「开启问道」仍秒进大厅
    window.setTimeout(() => {
      ensureCoreReady().catch(() => {});
    }, 220);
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
    const initRealm = Math.max(0, Math.min(3, Number.isFinite(realmParam) ? realmParam : 0)) as 0 | 1 | 2 | 3;
    switchScene('hall');
    hallScene!.setSelectedRealm(initRealm);
    dismissBoot();
  } else {
    titleScene.setVideoActive(false);
    await ensureBattleReady();
    switchScene('battle');
    battleScene!.applyQaPreview(qaMode);
    dismissBoot();
  }
}

boot().catch((err) => {
  console.error('WebGL boot failed:', err);
  const prog = document.getElementById('bootProgress');
  if (prog) prog.textContent = `启动失败：${String(err)}`;
});
