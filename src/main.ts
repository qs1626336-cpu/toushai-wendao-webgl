import { Application, Container, Graphics } from 'pixi.js';
import { GameEngine } from './core/engine';
import { loadAllTextures } from './render/assets';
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

  const textures = await loadAllTextures((pct) => {
    if (progEl) progEl.textContent = `正在载入 WebGL 像素引擎与素材（${pct}%）`;
  });

  soundEngine.prefetch();
  window.addEventListener('pointerdown', () => soundEngine.unlock(), { passive: true });
  window.addEventListener('keydown', () => soundEngine.unlock());

  // 约束比例舞台容器（1620 × 818，约 1.98:1）+ 外缘玄铁微框，避免桌面拉伸与 iPhone 边缘控件冲突
  const stageFrame = new Graphics();
  const stageRoot = new Container();
  const stageClip = new Graphics().rect(0, 0, STAGE_W, STAGE_H).fill(0xffffff);
  stageRoot.addChild(stageClip);
  stageRoot.mask = stageClip;

  let activeMode: 'title' | 'hall' | 'battle' = 'title';

  const battleScene = new BattleScene(engine, textures, {
    onBackHall: () => switchScene('hall'),
  });
  const hallScene = new HallScene(engine, textures, {
    onStartRun: (charId, realm) => {
      engine.startNewRun(charId, realm);
      switchScene('battle');
    },
    onResumeRun: () => {
      if (engine.resumeSavedRun()) {
        switchScene('battle');
      }
    },
    onBackTitle: () => switchScene('title'),
  });
  const titleScene = new TitleScene(engine, textures, {
    onEnterHall: () => switchScene('hall'),
  });

  hallScene.visible = false;
  battleScene.visible = false;
  stageRoot.addChild(titleScene, hallScene, battleScene);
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
    hallScene.visible = mode === 'hall';
    battleScene.visible = mode === 'battle';
    if (mode === 'title') {
      soundEngine.setScene(-1);
      titleScene.rebuild();
    } else if (mode === 'hall') {
      soundEngine.setScene(-1);
      hallScene.rebuild();
    } else {
      battleScene.enter();
    }
    syncViewport();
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
    else if (activeMode === 'hall') hallScene.update(dtSec);
    else battleScene.update(dtSec);
  });

  (window as unknown as { ToushaiWebGL?: unknown }).ToushaiWebGL = {
    engine,
    rendererType: app.renderer.name,
    switchScene,
    getViewport: () => computeStageViewport(app.screen.width, app.screen.height, platform.getSafeArea()),
  };

  if (bootEl) {
    bootEl.classList.add('fade');
    setTimeout(() => bootEl.remove(), 260);
  }

  const qaMode = new URLSearchParams(window.location.search).get('qa');
  if (qaMode === 'title') {
    switchScene('title');
  } else if (qaMode === 'title_guide') {
    switchScene('title');
    titleScene.openModal('tutorial');
  } else if (qaMode === 'title_ach') {
    switchScene('title');
    titleScene.openModal('achievements');
  } else if (qaMode === 'hall') {
    switchScene('hall');
  } else if (qaMode) {
    switchScene('battle');
    battleScene.applyQaPreview(qaMode);
  }
}

boot().catch((err) => {
  console.error('WebGL boot failed:', err);
  const prog = document.getElementById('bootProgress');
  if (prog) prog.textContent = `启动失败：${String(err)}`;
});
