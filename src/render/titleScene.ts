import {
  Container,
  type DestroyOptions,
  Graphics,
  Sprite,
  Texture,
  VideoSource,
} from 'pixi.js';
import type { GameEngine } from '../core/engine';
import { ACHIEVEMENTS } from '../core/achievements';
import type { GameTextures, TitleTextures } from './assets';
import { STAGE_H, STAGE_W } from './layout';
import { PALETTE, createButton, drawStonePanel, makeText } from './theme';
import { renderTutorialOverlay } from './modals';
import { soundEngine } from '../audio/sound';

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const easeInOutQuad = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * 1620 × 818 全屏动态视频封面主界面：
 * 1. 进入即全屏无遮挡循环播放像素动态封面视频（`./assets/title/cover.mp4`，硬件解码、单纹理低显存），底部仅展示克制的引导点击提示；
 * 2. 玩家轻点任意处（或按空格/回车）后，解锁音频并触发二段式仪式揭幕：
 *    - 阶段 A（0.00~0.85s）：黑色半透明遮罩缓缓浮现，压暗动态背景提升层次感；
 *    - 阶段 B（0.55~1.48s）：主标题「投骰问道」（附流金扫光）与三枚原画按钮依次柔和浮现；
 * 3. 离开封面进入仙府/对战时自动暂停视频，零后台性能开销；返回封面时平滑恢复循环播放。
 */
interface CoverVideoSlot {
  el: HTMLVideoElement;
  source: VideoSource | null;
  tex: Texture | null;
  sprite: Sprite | null;
  ready: boolean;
}

export class TitleScene extends Container {
  private bgLayer = new Container();
  private crtOverlay = new Container();
  private darkVeil = new Container();
  private promptWrap = new Container();
  private introHitZone = new Graphics();
  private logoWrap = new Container();
  private buttonsWrap = new Container();
  private loadingPillLayer = new Container();
  private modalLayer = new Container();

  private videoSlots: [CoverVideoSlot | null, CoverVideoSlot | null] = [null, null];
  private activeSlot: 0 | 1 = 0;
  private crossfading = false;
  private crossfadeT = 0;
  private initialFade = 0;
  private videoActive = true;
  private motionWaiters: Array<(playing: boolean) => void> = [];
  private autoplayBlocked = false;

  private crtGlitchBar: Graphics | null = null;
  private glitchCooldown = 3.6;
  private glitchActive = 0;

  private logoSheenSp: Sprite | null = null;
  private logoCenterX = 464 + 706 * 0.5;
  private logoCenterY = 117 + 355 * 0.5;
  private logoW = 706;

  private promptTextNode: ReturnType<typeof makeText> | null = null;

  private engine: GameEngine;
  private coreTextures: GameTextures | null = null;
  private onEnterHall: () => void;
  private onOpenTutorial: () => void;
  private onMenuRevealed?: () => void;

  private elapsed = 0;
  private coverPhase: 'intro' | 'revealing' | 'menu' = 'intro';
  private revealT = 0;
  private sheenBaseOffset = 0;
  private keyListenerBound: ((ev: KeyboardEvent) => void) | null = null;

  private activeModal: null | 'tutorial' | 'achievements' = null;
  private tutorialStep = 0;

  constructor(
    engine: GameEngine,
    titleTex: TitleTextures,
    callbacks: {
      onEnterHall: () => void;
      onOpenTutorial: () => void;
      onMenuRevealed?: () => void;
      preloadedVideo?: HTMLVideoElement | null;
      autoLoadVideo?: boolean;
    },
  ) {
    super();
    this.engine = engine;
    this.onEnterHall = callbacks.onEnterHall;
    this.onOpenTutorial = callbacks.onOpenTutorial;
    this.onMenuRevealed = callbacks.onMenuRevealed;

    this.bgLayer.pivot.set(STAGE_W * 0.5, STAGE_H * 0.5);
    this.bgLayer.position.set(STAGE_W * 0.5, STAGE_H * 0.5);

    this.addChild(
      this.bgLayer,
      this.crtOverlay,
      this.darkVeil,
      this.promptWrap,
      this.logoWrap,
      this.buttonsWrap,
      this.introHitZone,
      this.loadingPillLayer,
      this.modalLayer,
    );

    // 1. 首帧同构图高清静态封面海报垫底（~70 KB，1 秒内必现身，彻底杜绝弱网/自动播放受限导致的封面黑屏！）
    const fallbackFill = new Graphics();
    fallbackFill.rect(0, 0, STAGE_W, STAGE_H).fill({ color: 0x070c12 });
    this.bgLayer.addChild(fallbackFill);

    const posterSp = new Sprite(titleTex.poster);
    posterSp.anchor.set(0.5);
    const pSc = Math.max(STAGE_W / Math.max(1, titleTex.poster.width), STAGE_H / Math.max(1, titleTex.poster.height));
    posterSp.width = titleTex.poster.width * pSc;
    posterSp.height = titleTex.poster.height * pSc;
    posterSp.position.set(STAGE_W * 0.5, STAGE_H * 0.5 + 4);
    this.bgLayer.addChild(posterSp);

    // 2. 0ms 最高优先级立即接管流式封面视频（1.22 MB faststart，首帧秒播；仅在非封面 QA 模式下跳过）
    if (callbacks.autoLoadVideo !== false) {
      this.initCoverVideo(callbacks.preloadedVideo ?? null);
    } else {
      this.videoActive = false;
    }

    // 2b. 极淡复古像素显像管扫描线 + 偶发微弱故障扫带（克制不破坏中式修仙意境）
    this.initSubtleCrtOverlay();

    // 3. 黑色半透明遮罩层（点击引导后缓慢浮现，初始 alpha = 0）
    const veilRect = new Graphics();
    veilRect.rect(0, 0, STAGE_W, STAGE_H).fill({ color: 0x04080f, alpha: 0.56 });
    const centerVignette = new Sprite(
      this.createRadialShadeTex('rgba(4,8,15,0.42)', 'rgba(4,8,15,0.18)', 'rgba(4,8,15,0)'),
    );
    centerVignette.anchor.set(0.5);
    centerVignette.position.set(STAGE_W * 0.5, STAGE_H * 0.48);
    centerVignette.width = 1320;
    centerVignette.height = 760;
    this.darkVeil.addChild(veilRect, centerVignette);
    this.darkVeil.alpha = 0;
    this.darkVeil.visible = false;

    // 4. 初入封面底部引导点击提示（柔和底部暗渐层托底，绝不套硬框）
    const bottomGradTex = this.createBottomFadeTex();
    const bottomGrad = new Sprite(bottomGradTex);
    bottomGrad.position.set(0, STAGE_H - 160);
    bottomGrad.width = STAGE_W;
    bottomGrad.height = 160;
    this.promptWrap.addChild(bottomGrad);

    const pTxt = makeText('✦   点击任意处 · 开启问道   ✦', 22, 0xfff0c2, {
      bold: true,
      stroke: 0x070d14,
    });
    pTxt.anchor.set(0.5);
    pTxt.position.set(STAGE_W * 0.5, STAGE_H - 64);
    this.promptTextNode = pTxt;
    this.promptWrap.addChild(pTxt);

    // 5. 主标题 Logo（「投骰问道」+ 柔边渐层流金光泽扫光）
    const logoSp = new Sprite(titleTex.logo);
    logoSp.anchor.set(0.5);
    logoSp.position.set(this.logoCenterX, this.logoCenterY);
    this.logoWrap.addChild(logoSp);

    const logoMaskSp = new Sprite(titleTex.logo);
    logoMaskSp.anchor.set(0.5);
    logoMaskSp.position.set(this.logoCenterX, this.logoCenterY);

    const sheenTex = this.createSheenBandTex();
    const sheenSp = new Sprite(sheenTex);
    sheenSp.anchor.set(0.5);
    sheenSp.rotation = 0.34;
    sheenSp.blendMode = 'add';
    sheenSp.alpha = 0;
    this.logoSheenSp = sheenSp;

    const sheenWrap = new Container();
    sheenWrap.addChild(sheenSp);
    sheenWrap.mask = logoMaskSp;
    this.logoWrap.addChild(logoMaskSp, sheenWrap);

    this.logoWrap.alpha = 0;
    this.logoWrap.visible = false;

    // 6. 三枚原画按钮（精准 1:1 复原坐标 + 物理按下手感，初始隐藏待揭幕）
    this.addPosterButton(titleTex.btnStart, 684 + 263 * 0.5, 473 + 80 * 0.5, 0xffcf60, () => {
      soundEngine.unlock();
      soundEngine.sample('charm', 0.55, 1.12);
      soundEngine.tick(4, true);
      this.onEnterHall();
    });

    this.addPosterButton(titleTex.btnGuide, 682 + 132 * 0.5, 556 + 73 * 0.5, 0xff7050, () => {
      soundEngine.unlock();
      soundEngine.tick(2, true);
      this.onOpenTutorial();
    });

    this.addPosterButton(titleTex.btnAch, 815 + 132 * 0.5, 556 + 73 * 0.5, 0xff7050, () => {
      soundEngine.unlock();
      soundEngine.tick(2, true);
      this.activeModal = 'achievements';
      this.rebuildModal();
    });

    this.buttonsWrap.alpha = 0;
    this.buttonsWrap.visible = false;
    this.buttonsWrap.interactiveChildren = false;

    // 7. 全屏首次点击捕获层（引导点击 → 触发慢显遮罩与标题按钮）
    this.introHitZone.rect(0, 0, STAGE_W, STAGE_H).fill({ color: 0xffffff, alpha: 0.001 });
    this.introHitZone.eventMode = 'static';
    this.introHitZone.cursor = 'pointer';
    this.introHitZone.on('pointerup', () => {
      this.triggerMenuReveal();
    });

    if (typeof window !== 'undefined') {
      this.keyListenerBound = (ev: KeyboardEvent) => {
        if (!this.visible || this.coverPhase !== 'intro') return;
        if (ev.code === 'Space' || ev.code === 'Enter') {
          ev.preventDefault();
          this.triggerMenuReveal();
        }
      };
      window.addEventListener('keydown', this.keyListenerBound);
    }
  }

  private initSubtleCrtOverlay(): void {
    // 淡淡的复古像素 CRT 扫描线（3px 周期，极低透明度 0.08，强化像素统一感但不脏画面）
    const scanCanvas = document.createElement('canvas');
    scanCanvas.width = 4;
    scanCanvas.height = 4;
    const sctx = scanCanvas.getContext('2d')!;
    sctx.fillStyle = 'rgba(0,0,0,0.22)';
    sctx.fillRect(0, 0, 4, 1);
    sctx.fillStyle = 'rgba(210,235,255,0.04)';
    sctx.fillRect(0, 2, 4, 1);
    const scanTex = Texture.from(scanCanvas);
    scanTex.source.scaleMode = 'nearest';
    // 用平铺绘制到单张舞台尺寸离屏图，单次 draw call 零开销
    const fullCanvas = document.createElement('canvas');
    fullCanvas.width = 16;
    fullCanvas.height = STAGE_H;
    const fctx = fullCanvas.getContext('2d')!;
    for (let y = 0; y < STAGE_H; y += 3) {
      fctx.fillStyle = 'rgba(4,10,18,0.14)';
      fctx.fillRect(0, y, 16, 1);
    }
    const lineTex = Texture.from(fullCanvas);
    lineTex.source.scaleMode = 'nearest';
    const lineSp = new Sprite(lineTex);
    lineSp.width = STAGE_W;
    lineSp.height = STAGE_H;
    lineSp.alpha = 0.65;
    this.crtOverlay.addChild(lineSp);
    scanTex.destroy(true);

    // 偶发极淡电视信号微颤横带（每 3~5 秒闪过 0.12s，柔和低透明度不抢戏）
    const glitch = new Graphics();
    glitch.visible = false;
    this.crtGlitchBar = glitch;
    this.crtOverlay.addChild(glitch);
  }

  private createVideoSlot(idx: 0 | 1, autoStart: boolean, preloaded?: HTMLVideoElement | null): CoverVideoSlot {
    const video = preloaded ?? document.createElement('video');
    if (!preloaded) {
      video.src = './assets/title/cover.mp4';
      video.muted = true;
      video.defaultMuted = true;
      video.loop = false;
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.setAttribute('webkit-playsinline', '');
      video.preload = 'auto';
      video.crossOrigin = 'anonymous';
    }

    const slot: CoverVideoSlot = {
      el: video,
      source: null,
      tex: null,
      sprite: null,
      ready: false,
    };

    const fitSprite = () => {
      if (!slot.sprite || !video.videoWidth || !video.videoHeight) return;
      const sc = Math.max(STAGE_W / video.videoWidth, STAGE_H / video.videoHeight);
      slot.sprite.width = video.videoWidth * sc;
      slot.sprite.height = video.videoHeight * sc;
      slot.sprite.position.set(STAGE_W * 0.5, STAGE_H * 0.5 + 4);
    };

    const checkLiveMotion = () => {
      if (idx !== 0 || !slot.ready || !slot.sprite) return;
      if (!video.paused && video.readyState >= 2 && video.currentTime > 0.01) {
        this.notifyMotionWaiters(true);
      }
    };

    const tryPlay = () => {
      const p = video.play();
      if (p && typeof p.catch === 'function') {
        p.catch((err: unknown) => {
          const name = (err as { name?: string } | null)?.name;
          if (idx === 0 && name === 'NotAllowedError') {
            this.autoplayBlocked = true;
            this.notifyMotionWaiters(false);
          }
        });
      }
    };

    const markReady = () => {
      if (slot.ready) {
        checkLiveMotion();
        return;
      }
      if (video.readyState < 2 || !video.videoWidth) return;
      slot.ready = true;

      const source = new VideoSource({
        resource: video,
        autoPlay: autoStart,
        autoUpdate: true,
        loop: false,
        muted: true,
        playsinline: true,
        scaleMode: 'linear',
      });
      const tex = new Texture({ source });
      const sp = new Sprite(tex);
      sp.anchor.set(0.5);
      sp.alpha = idx === 0 && this.initialFade >= 1 ? 1 : 0;
      sp.visible = idx === 0;
      slot.source = source;
      slot.tex = tex;
      slot.sprite = sp;
      fitSprite();
      this.bgLayer.addChild(sp);

      if (!autoStart) {
        // 备用轨预解码并静默停在 0.35s（避开 0.00s 突发强雷帧），接棒时过渡无比自然
        video.pause();
        video.currentTime = 0.35;
      } else if (this.videoActive) {
        tryPlay();
        checkLiveMotion();
        // 主轨已成功解码流畅起播后，延迟 1.8s 再静默加载备用轨（此时 1.22MB 已命中缓存，零带宽竞争！）
        if (!this.videoSlots[1]) {
          window.setTimeout(() => {
            if (!this.destroyed && this.videoActive && !this.videoSlots[1]) {
              this.videoSlots[1] = this.createVideoSlot(1, false);
            }
          }, 1800);
        }
      }
    };

    video.addEventListener('loadeddata', markReady);
    video.addEventListener('canplay', markReady);
    video.addEventListener('playing', markReady);
    video.addEventListener('timeupdate', checkLiveMotion);
    video.addEventListener('resize', fitSprite);

    if (preloaded) {
      if (video.readyState >= 2 && video.videoWidth > 0) {
        markReady();
      } else if (autoStart && video.paused) {
        tryPlay();
      }
    } else {
      video.load();
      if (autoStart) {
        tryPlay();
      }
    }
    return slot;
  }

  private notifyMotionWaiters(playing: boolean): void {
    if (this.motionWaiters.length === 0) return;
    if (playing) {
      this.initialFade = 1;
      const s0 = this.videoSlots[0];
      if (s0?.sprite) {
        s0.sprite.visible = true;
        s0.sprite.alpha = 1;
      }
      s0?.source?.update();
    }
    const list = this.motionWaiters.splice(0);
    for (const fn of list) fn(playing);
  }

  /**
   * 方案 1 核心：等待流式封面视频真正起播（最多等 timeoutMs 毫秒，默认 1500ms）。
   * - 正常网络下（1.22 MB faststart + 0ms 预热）通常 0~500ms 即返回 true，揭幕第一眼就是活生生的完整封面动画；
   * - 极端弱网或手机浏览器禁止自动播放时，最多 1.5s 优雅超时返回 false，自动露出高清首帧图防黑屏，绝不卡死。
   */
  waitForCoverMotion(timeoutMs = 1500): Promise<boolean> {
    const s0 = this.videoSlots[0];
    if (s0?.ready && !s0.el.paused && s0.el.readyState >= 2 && s0.el.currentTime > 0.01) {
      this.initialFade = 1;
      if (s0.sprite) {
        s0.sprite.visible = true;
        s0.sprite.alpha = 1;
      }
      s0.source?.update();
      return Promise.resolve(true);
    }
    if (this.autoplayBlocked || !this.videoActive || !s0) {
      return Promise.resolve(false);
    }
    return new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        window.clearInterval(poll);
        const idx = this.motionWaiters.indexOf(done);
        if (idx >= 0) this.motionWaiters.splice(idx, 1);
        resolve(ok);
      };
      this.motionWaiters.push(done);
      const poll = window.setInterval(() => {
        const cur = this.videoSlots[0];
        if (cur?.ready && !cur.el.paused && cur.el.readyState >= 2 && cur.el.currentTime > 0.01) {
          this.notifyMotionWaiters(true);
        }
      }, 45);
      const timer = window.setTimeout(() => done(false), timeoutMs);
    });
  }

  /** 0ms 单轨最高优先级启动（1.22 MB faststart），彻底避免双轨抢带宽与首帧停滞 */
  private initCoverVideo(preloaded?: HTMLVideoElement | null): void {
    if (typeof document === 'undefined' || this.videoSlots[0]) return;
    this.videoSlots[0] = this.createVideoSlot(0, true, preloaded);
  }

  /** 控制视频启停：离开封面进入仙府/战斗时自动暂停以节省 GPU/电量 */
  setVideoActive(active: boolean): void {
    this.videoActive = active;
    if (active && !this.videoSlots[0]) {
      this.initCoverVideo();
    }
    const cur = this.videoSlots[this.activeSlot];
    const alt = this.videoSlots[1 - this.activeSlot];
    if (active) {
      if (cur && cur.el.paused) void cur.el.play().catch(() => {});
      if (this.crossfading && alt && alt.el.paused) void alt.el.play().catch(() => {});
    } else {
      if (cur && !cur.el.paused) cur.el.pause();
      if (alt && !alt.el.paused) alt.el.pause();
    }
  }

  /** 点击引导后：先缓慢拉起黑色半透明遮罩，再依次浮现主标题与三枚按钮 */
  triggerMenuReveal(): void {
    if (this.coverPhase !== 'intro') return;
    this.coverPhase = 'revealing';
    this.revealT = 0;
    this.introHitZone.visible = false;
    this.introHitZone.eventMode = 'none';

    soundEngine.unlock();
    soundEngine.setScene(-1);
    soundEngine.tick(3, true);
    soundEngine.sample('charm', 0.42, 1.06);

    const curSlot = this.videoSlots[this.activeSlot];
    if (curSlot && curSlot.el.paused) {
      void curSlot.el.play().catch(() => {});
    }

    this.darkVeil.visible = true;
    this.darkVeil.alpha = 0;
    this.logoWrap.visible = true;
    this.logoWrap.alpha = 0;
    this.logoWrap.y = 22;
    this.buttonsWrap.visible = true;
    this.buttonsWrap.alpha = 0;
    this.buttonsWrap.y = 18;
    this.buttonsWrap.interactiveChildren = false;
    this.onMenuRevealed?.();
  }

  /** 跳过引导直接呈现黑幕 + 微放大构图 + 标题 + 按钮态（供从仙府返回或 QA 验收使用） */
  revealMenuInstant(): void {
    this.coverPhase = 'menu';
    this.revealT = 2;
    this.sheenBaseOffset = this.elapsed;
    this.introHitZone.visible = false;
    this.introHitZone.eventMode = 'none';
    this.promptWrap.visible = false;
    this.promptWrap.alpha = 0;
    this.bgLayer.scale.set(1.14);
    this.bgLayer.position.set(STAGE_W * 0.5, STAGE_H * 0.5 + 14);
    this.darkVeil.visible = true;
    this.darkVeil.alpha = 1;
    this.logoWrap.visible = true;
    this.logoWrap.alpha = 1;
    this.logoWrap.y = 0;
    this.buttonsWrap.visible = true;
    this.buttonsWrap.alpha = 1;
    this.buttonsWrap.y = 0;
    this.buttonsWrap.interactiveChildren = true;
  }

  private createRadialShadeTex(innerCol: string, midCol: string, outerCol: string): Texture {
    const size = 256;
    const half = size * 0.5;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, innerCol);
    grad.addColorStop(0.45, midCol);
    grad.addColorStop(1.0, outerCol);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = Texture.from(canvas);
    tex.source.scaleMode = 'linear';
    return tex;
  }

  private createBottomFadeTex(): Texture {
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0.0, 'rgba(4,8,14,0)');
    grad.addColorStop(0.55, 'rgba(4,8,14,0.42)');
    grad.addColorStop(1.0, 'rgba(4,8,14,0.72)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 16, 128);
    const tex = Texture.from(canvas);
    tex.source.scaleMode = 'linear';
    return tex;
  }

  private createSheenBandTex(): Texture {
    const w = 220;
    const h = 520;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0.0, 'rgba(255,232,150,0)');
    grad.addColorStop(0.26, 'rgba(255,230,148,0.18)');
    grad.addColorStop(0.46, 'rgba(255,248,214,0.52)');
    grad.addColorStop(0.5, 'rgba(255,255,245,0.72)');
    grad.addColorStop(0.54, 'rgba(255,248,214,0.52)');
    grad.addColorStop(0.74, 'rgba(255,230,148,0.18)');
    grad.addColorStop(1.0, 'rgba(255,232,150,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    const tex = Texture.from(canvas);
    tex.source.scaleMode = 'linear';
    return tex;
  }

  private addPosterButton(
    tex: Texture,
    cx: number,
    cy: number,
    glowHex: number,
    onClick: () => void,
  ): void {
    const wrap = new Container();
    wrap.position.set(cx, cy);

    const glow = new Graphics();
    glow.roundRect(-tex.width * 0.52, -tex.height * 0.54, tex.width * 1.04, tex.height * 1.08, 10)
      .fill({ color: glowHex, alpha: 0.26 });
    glow.visible = false;

    const shadow = new Graphics();
    shadow.roundRect(-tex.width * 0.47, tex.height * 0.38, tex.width * 0.94, 10, 4)
      .fill({ color: 0x05090e, alpha: 0.55 });

    const sp = new Sprite(tex);
    sp.anchor.set(0.5);
    wrap.addChild(shadow, glow, sp);

    let isDown = false;
    let isOver = false;

    const applyVisual = () => {
      if (isDown) {
        wrap.y = cy + 6;
        sp.scale.set(0.97, 0.91);
        sp.tint = 0xd6c9b8;
        shadow.scale.set(0.96, 0.35);
        shadow.y = -4;
        glow.visible = false;
      } else if (isOver) {
        wrap.y = cy - 1;
        sp.scale.set(1.03, 1.03);
        sp.tint = 0xffffff;
        shadow.scale.set(1.02, 1.05);
        shadow.y = 1;
        glow.visible = true;
      } else {
        wrap.y = cy;
        sp.scale.set(1, 1);
        sp.tint = 0xffffff;
        shadow.scale.set(1, 1);
        shadow.y = 0;
        glow.visible = false;
      }
    };

    wrap.eventMode = 'static';
    wrap.cursor = 'pointer';
    wrap.on('pointerover', () => {
      isOver = true;
      applyVisual();
      soundEngine.tick(0);
    });
    wrap.on('pointerout', () => {
      isOver = false;
      isDown = false;
      applyVisual();
    });
    wrap.on('pointerdown', (e) => {
      e.stopPropagation();
      isDown = true;
      applyVisual();
    });
    wrap.on('pointerup', (e) => {
      e.stopPropagation();
      const wasDown = isDown;
      isDown = false;
      applyVisual();
      if (wasDown) onClick();
    });
    wrap.on('pointerupoutside', () => {
      isDown = false;
      applyVisual();
    });

    this.buttonsWrap.addChild(wrap);
  }

  setCoreTextures(textures: GameTextures): void {
    this.coreTextures = textures;
    if (this.activeModal === 'tutorial') this.rebuildModal();
  }

  setLoadingHint(text: string | null, isError = false): void {
    this.loadingPillLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    if (!text) return;
    const label = makeText(text, 15, isError ? 0xff9299 : PALETTE.goldBright, { bold: true });
    const w = Math.max(260, Math.ceil(label.width) + 44);
    const h = 42;
    const x = (STAGE_W - w) * 0.5;
    const y = 648;
    const g = new Graphics();
    drawStonePanel(g, x, y, w, h, {
      fill: isError ? 0x2b1218 : 0x0c161c,
      border: isError ? 0xff5a66 : PALETTE.goldMid,
      rivets: false,
    });
    label.anchor.set(0.5);
    label.position.set(x + w * 0.5, y + h * 0.5);
    this.loadingPillLayer.addChild(g, label);
  }

  openModal(kind: null | 'tutorial' | 'achievements'): void {
    if (kind && this.coverPhase !== 'menu') {
      this.revealMenuInstant();
    }
    this.activeModal = kind;
    if (kind === 'tutorial') this.tutorialStep = 0;
    this.rebuildModal();
  }

  rebuild(): void {
    this.rebuildModal();
  }

  private rebuildModal(): void {
    this.modalLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    if (!this.activeModal) return;

    const mask = new Graphics();
    mask.rect(0, 0, STAGE_W, STAGE_H).fill({ color: 0x05090d, alpha: 0.8 });
    mask.eventMode = 'static';
    mask.on('pointerup', () => {
      this.activeModal = null;
      this.rebuildModal();
    });
    this.modalLayer.addChild(mask);

    if (this.activeModal === 'tutorial') {
      if (!this.coreTextures) return;
      renderTutorialOverlay(this.modalLayer, {
        textures: this.coreTextures,
        step: this.tutorialStep,
        setStep: (s) => {
          this.tutorialStep = s;
          this.rebuildModal();
        },
        onDone: () => {
          this.activeModal = null;
          this.rebuildModal();
        },
      });
      return;
    }

    const mw = 960;
    const mh = 580;
    const mx = (STAGE_W - mw) * 0.5;
    const my = (STAGE_H - mh) * 0.5;

    const box = new Graphics();
    drawStonePanel(box, mx, my, mw, mh, { fill: PALETTE.ironPanel, border: PALETTE.goldMid });
    box.eventMode = 'static';
    this.modalLayer.addChild(box);

    const prof = this.engine.profile;
    const title = makeText(
      `问道成就殿堂（${prof.achievements.length} / ${ACHIEVEMENTS.length}）  ·  最高关 ${prof.records.maxStage}  ·  最高单手 ${prof.records.bestHit}`,
      20,
      PALETTE.goldBright,
      { bold: true },
    );
    title.position.set(mx + 24, my + 20);
    this.modalLayer.addChild(title);

    const closeBtn = createButton({
      w: 84,
      h: 36,
      label: '关闭',
      fontSize: 15,
      onClick: () => {
        soundEngine.tick(0);
        this.activeModal = null;
        this.rebuildModal();
      },
    });
    closeBtn.position.set(mx + mw - 104, my + 14);
    this.modalLayer.addChild(closeBtn);

    const cellW = (mw - 64) * 0.5;
    const cellH = 74;
    ACHIEVEMENTS.forEach((ach, i) => {
      const done = prof.achievements.includes(ach.id);
      const col = i % 2;
      const row = Math.floor(i / 2);
      const ax = mx + 24 + col * (cellW + 16);
      const ay = my + 68 + row * (cellH + 10);

      const cg = new Graphics();
      drawStonePanel(cg, ax, ay, cellW, cellH, {
        fill: done ? 0x192d2c : 0x11191f,
        border: done ? PALETTE.jade : 0x3b4c54,
        rivets: false,
      });
      this.modalLayer.addChild(cg);

      const t1 = makeText(`${ach.icon} ${ach.name}${done ? ' ✓' : ''}`, 16, done ? PALETTE.goldBright : 0x869aa2, { bold: true });
      t1.position.set(ax + 14, ay + 10);
      const t2 = makeText(ach.desc, 13.5, done ? PALETTE.textCream : 0x6f828a, { wordWrapWidth: cellW - 28 });
      t2.position.set(ax + 14, ay + 38);
      this.modalLayer.addChild(t1, t2);
    });
  }

  update(dtSec: number): void {
    const dt = Math.min(0.05, dtSec);
    this.elapsed += dt;

    // 1. 双视频乒乓无缝接力（0 卡顿、0 黑帧、0 跳帧；视频缓冲完成前由同构图高清海报托底绝不黑屏）
    const cur = this.videoSlots[this.activeSlot];
    const nxt = this.videoSlots[1 - this.activeSlot];
    if (cur?.sprite && cur.ready && !cur.el.paused && cur.el.currentTime > 0.02 && this.initialFade < 1) {
      this.initialFade = clamp01(this.initialFade + dt / 0.35);
      cur.sprite.alpha = this.initialFade;
    }
    if (this.videoActive && cur?.ready && cur.el.duration > 2.4) {
      // 在片尾前 1.85s（约 6.15s 处天空转暗平稳段）启动备用轨，从 0.35s 平稳段切入并用 1.60s 柔和正弦长淡入自然融合
      if (!this.crossfading && cur.el.currentTime >= cur.el.duration - 1.85) {
        if (nxt?.ready && nxt.sprite) {
          this.crossfading = true;
          this.crossfadeT = 0;
          if (Math.abs(nxt.el.currentTime - 0.35) > 0.12) nxt.el.currentTime = 0.35;
          nxt.sprite.visible = true;
          nxt.sprite.alpha = 0;
          this.bgLayer.addChild(nxt.sprite); // 置顶缓慢柔和融合盖过旧轨
          void nxt.el.play().catch(() => {});
        } else {
          cur.el.currentTime = 0.35;
          void cur.el.play().catch(() => {});
        }
      } else if (this.crossfading && nxt?.sprite) {
        // 等新轨确认已向前推进帧再开始 1.60s 柔和正弦长淡入，杜绝生硬切感
        if (nxt.el.readyState >= 2 && nxt.el.currentTime > 0.37) {
          this.crossfadeT = clamp01(this.crossfadeT + dt / 1.6);
          const smooth = 0.5 - 0.5 * Math.cos(Math.PI * this.crossfadeT);
          nxt.sprite.alpha = smooth;
          if (this.crossfadeT >= 1) {
            nxt.sprite.alpha = 1;
            if (cur.sprite) {
              cur.sprite.visible = false;
              cur.sprite.alpha = 0;
            }
            cur.el.pause();
            cur.el.currentTime = 0.35; // 后台不可见时静默停回 0.35s 平稳帧预解码
            this.activeSlot = (1 - this.activeSlot) as 0 | 1;
            this.crossfading = false;
            this.crossfadeT = 0;
          }
        }
      }
    }

    // 1b. 极淡复古电视微弱扫带（绝不抖动视频本体坐标，消除任何误以为卡顿的视觉跳动）
    if (this.crtGlitchBar) {
      if (this.glitchActive > 0) {
        this.glitchActive -= dt;
        const g = this.crtGlitchBar;
        g.clear();
        if (this.glitchActive > 0) {
          g.visible = true;
          const bandY = ((this.elapsed * 320) % (STAGE_H - 80)) + 40;
          const bandH = 6 + Math.round(Math.abs(Math.sin(this.elapsed * 36)) * 8);
          g.rect(0, bandY, STAGE_W, bandH).fill({ color: 0xb0d8ff, alpha: 0.055 });
          g.rect(0, bandY + bandH + 2, STAGE_W, 2).fill({ color: 0xd08aff, alpha: 0.07 });
        } else {
          g.visible = false;
        }
      } else {
        this.glitchCooldown -= dt;
        if (this.glitchCooldown <= 0) {
          this.glitchActive = 0.14;
          this.glitchCooldown = 3.8 + (Math.sin(this.elapsed * 3.7) * 0.5 + 0.5) * 2.6;
        }
      }
    }

    // 2. 初入封面引导点击柔和呼吸
    if (this.coverPhase === 'intro' && this.promptTextNode) {
      this.promptTextNode.alpha = 0.56 + (Math.sin(this.elapsed * 2.6) * 0.5 + 0.5) * 0.42;
    }

    // 3. 点击后的二段式揭幕演出：微微放大背景让开中央人物构图 + 缓慢拉起黑色半透明遮罩 → 浮现标题与按钮
    if (this.coverPhase === 'revealing') {
      this.revealT += dt;
      const t = this.revealT;

      // 引导文字淡出（0.00~0.28s）
      const promptQ = clamp01(t / 0.28);
      this.promptWrap.alpha = 1 - promptQ;
      this.promptWrap.y = promptQ * 10;
      if (promptQ >= 1) this.promptWrap.visible = false;

      // 背景视频丝滑推进微放大（1.00 → 1.14，0.00~1.05s），将左侧道士与右侧宝塔自然向外推开，绝不挡人物！
      const zoomQ = easeInOutQuad(clamp01(t / 1.05));
      this.bgLayer.scale.set(1 + zoomQ * 0.14);
      this.bgLayer.position.set(STAGE_W * 0.5, STAGE_H * 0.5 + zoomQ * 14);

      // 黑色半透明遮罩缓慢浮现（0.00~0.85s）
      const veilQ = clamp01(t / 0.85);
      this.darkVeil.alpha = easeInOutQuad(veilQ);

      // 主标题缓缓浮现（0.52~1.20s）
      const logoQ = clamp01((t - 0.52) / 0.68);
      const logoE = easeOutCubic(logoQ);
      this.logoWrap.alpha = logoE;
      this.logoWrap.y = (1 - logoE) * 22;

      // 三枚按钮紧随其后浮现（0.88~1.44s）
      const btnQ = clamp01((t - 0.88) / 0.56);
      const btnE = easeOutCubic(btnQ);
      this.buttonsWrap.alpha = btnE;
      this.buttonsWrap.y = (1 - btnE) * 18;
      if (btnQ >= 0.65) {
        this.buttonsWrap.interactiveChildren = true;
      }

      if (t >= 1.48) {
        this.coverPhase = 'menu';
        this.sheenBaseOffset = this.elapsed;
        this.bgLayer.scale.set(1.14);
        this.bgLayer.position.set(STAGE_W * 0.5, STAGE_H * 0.5 + 14);
        this.darkVeil.alpha = 1;
        this.logoWrap.alpha = 1;
        this.logoWrap.y = 0;
        this.buttonsWrap.alpha = 1;
        this.buttonsWrap.y = 0;
        this.buttonsWrap.interactiveChildren = true;
      }
    }

    // 4. 标题显现后，周期性柔边流金光泽扫光（严格 Alpha 遮罩在文字轮廓内）
    if (this.logoSheenSp && this.coverPhase === 'menu') {
      const cycle = 4.6;
      const phase = ((this.elapsed - this.sheenBaseOffset) % cycle) / 1.5;
      if (phase >= 0 && phase <= 1) {
        const left = this.logoCenterX - this.logoW * 0.58;
        const span = this.logoW * 1.16;
        const env = Math.sin(phase * Math.PI);
        this.logoSheenSp.position.set(left + phase * span, this.logoCenterY);
        this.logoSheenSp.alpha = 0.72 * env;
      } else {
        this.logoSheenSp.alpha = 0;
      }
    }
  }

  override destroy(options?: DestroyOptions): void {
    this.notifyMotionWaiters(false);
    if (this.keyListenerBound && typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.keyListenerBound);
      this.keyListenerBound = null;
    }
    for (const slot of this.videoSlots) {
      if (!slot) continue;
      slot.el.pause();
      slot.el.removeAttribute('src');
      slot.el.load();
      slot.tex?.destroy(false);
      slot.source?.destroy();
    }
    this.videoSlots = [null, null];
    super.destroy(options);
  }
}
