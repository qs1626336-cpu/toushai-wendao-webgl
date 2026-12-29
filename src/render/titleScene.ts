import { Container, type DestroyOptions, type FederatedPointerEvent, Graphics, Sprite, Texture } from 'pixi.js';
import type { GameEngine } from '../core/engine';
import { ACHIEVEMENTS } from '../core/achievements';
import type { GameTextures, TitleTextures } from './assets';
import { STAGE_H, STAGE_W } from './layout';
import { PALETTE, createButton, drawStonePanel, makeText } from './theme';
import { renderTutorialOverlay } from './modals';
import { soundEngine } from '../audio/sound';

interface MapleLeaf {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  phase: number;
  col: number;
  sz: number;
}

interface WaveRibbon {
  src: CanvasImageSource;
  w: number;
  h: number;
  pad: number;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tex: Texture;
  sprite: Sprite;
  mode: 'bottomLeftRoot' | 'rightRoot';
}

interface GlowLight {
  sp: Sprite;
  baseAlpha: number;
  ampAlpha: number;
  baseSx: number;
  baseSy: number;
  ampScale: number;
  speed: number;
  phase: number;
}

interface DeviceOrientationEventWithPerm {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

/**
 * 1620 × 818 全屏动态主标题封面（精确 1:1 复原 9 层原画拆件）：
 * - 标题绝对固定不晃，叠真实 Alpha 遮罩流金扫光光泽
 * - 两缕仙气严格还原原画层次：仙气2（左下）置于道士与石灯笼之后，仙气1（右上）置于道士右袖之前，根部钉死、飘尾柔波微流
 * - 桌面鼠标 + 手机陀螺仪显著三层景深视差，无触发时完全静止不乱晃
 * - 远处魔宫殿宇灯火、魔尊紫星、幽冥传送门与明月分层呼吸光效
 * - 原画按钮带清晰「被摁下去」物理下沉压实手感
 */
export class TitleScene extends Container {
  private stageWrap = new Container();
  private bgWrap = new Container();
  private midWrap = new Container();
  private fgWrap = new Container();
  private uiLayer = new Container();
  private modalLayer = new Container();

  private fgFx = new Graphics();

  private glowLights: GlowLight[] = [];
  private logoSheenSp: Sprite | null = null;
  private logoCenterX = 464 + 706 * 0.5;
  private logoCenterY = 117 + 355 * 0.5;
  private logoW = 706;
  private logoH = 355;

  private mist1Wave: WaveRibbon | null = null;
  private mist2Wave: WaveRibbon | null = null;
  private mistTickAccum = 0;

  private leaves: MapleLeaf[] = [];

  private engine: GameEngine;
  private coreTextures: GameTextures | null = null;
  private onEnterHall: () => void;
  private onOpenTutorial: () => void;
  private loadingPillLayer = new Container();

  private elapsed = 0;
  private targetPx = 0;
  private targetPy = 0;
  private curPx = 0;
  private curPy = 0;

  // 手机陀螺仪视差状态（记录首次稳定握持姿态为中立原点）
  private gyroEnabled = false;
  private gyroBaseX: number | null = null;
  private gyroBaseY: number | null = null;
  private gyroListenerBound: ((ev: DeviceOrientationEvent) => void) | null = null;
  private gyroPermRequested = false;

  private activeModal: null | 'tutorial' | 'achievements' = null;
  private tutorialStep = 0;

  constructor(
    engine: GameEngine,
    titleTex: TitleTextures,
    callbacks: { onEnterHall: () => void; onOpenTutorial: () => void },
  ) {
    super();
    this.engine = engine;
    this.onEnterHall = callbacks.onEnterHall;
    this.onOpenTutorial = callbacks.onOpenTutorial;

    this.addChild(this.stageWrap, this.uiLayer, this.loadingPillLayer, this.modalLayer);

    // 1.07× 过扫保护，支持更明显的三层景深视差而不露任何黑边
    const OVERSCAN = 1.07;
    const setupDepthWrap = (wrap: Container) => {
      wrap.pivot.set(STAGE_W * 0.5, STAGE_H * 0.5);
      wrap.position.set(STAGE_W * 0.5, STAGE_H * 0.5);
      wrap.scale.set(OVERSCAN);
      this.stageWrap.addChild(wrap);
    };
    setupDepthWrap(this.bgWrap);
    setupDepthWrap(this.midWrap);
    setupDepthWrap(this.fgWrap);

    const t = titleTex;

    // 柔和径向辉光贴图（平滑高斯衰减到 0，彻底消除硬边色环/塑料椭圆感）
    const moonGlowTex = this.createRadialGlowTex('rgba(232,248,255,1)', 'rgba(122,196,255,0.42)', 'rgba(64,132,224,0)');
    const goldGlowTex = this.createRadialGlowTex('rgba(255,244,196,1)', 'rgba(255,168,54,0.44)', 'rgba(255,112,24,0)');
    const purpleGlowTex = this.createRadialGlowTex('rgba(255,226,255,1)', 'rgba(176,78,255,0.46)', 'rgba(104,30,196,0)');
    const lampGlowTex = this.createRadialGlowTex('rgba(255,232,162,1)', 'rgba(255,136,42,0.48)', 'rgba(220,76,18,0)');

    const addGlow = (
      parent: Container,
      tex: Texture,
      x: number,
      y: number,
      rx: number,
      ry: number,
      baseAlpha: number,
      ampAlpha: number,
      ampScale: number,
      speed: number,
      phase: number,
    ) => {
      const sp = new Sprite(tex);
      sp.anchor.set(0.5);
      sp.position.set(x, y);
      sp.blendMode = 'add';
      const baseSx = (rx * 2) / tex.width;
      const baseSy = (ry * 2) / tex.height;
      sp.scale.set(baseSx, baseSy);
      sp.alpha = baseAlpha;
      parent.addChild(sp);
      this.glowLights.push({ sp, baseAlpha, ampAlpha, baseSx, baseSy, ampScale, speed, phase });
    };

    // 1. 远景层（背景.png：夜空明月群山）+ 柔和明月清辉呼吸
    const bgSp = new Sprite(t.bg);
    bgSp.position.set(0, -1.5);
    this.bgWrap.addChild(bgSp);
    // 明月居中清辉（外漫射 + 内冷月华）
    addGlow(this.bgWrap, moonGlowTex, 730, 96, 175, 175, 0.2, 0.16, 0.08, 1.15, 0);
    addGlow(this.bgWrap, moonGlowTex, 730, 96, 78, 78, 0.22, 0.18, 0.05, 1.15, 0.3);

    // 2. 中景层（中景.png：魔尊、古刹魔宫、瀑布、右下幽冥紫门）+ 魔宫/紫星/传送门柔光呼吸
    const midSp = new Sprite(t.mid);
    midSp.position.set(94, -1.5);
    this.midWrap.addChild(midSp);

    // 2a. 魔尊胸口紫星核心 + 头顶金环三处星芒（坐标精确对应原画高光点）
    addGlow(this.midWrap, purpleGlowTex, 1351, 234, 88, 88, 0.34, 0.26, 0.12, 2.0, 0);
    addGlow(this.midWrap, goldGlowTex, 1382, 32, 34, 34, 0.22, 0.24, 0.14, 2.5, 0.0);
    addGlow(this.midWrap, goldGlowTex, 1278, 174, 30, 30, 0.2, 0.22, 0.14, 2.5, 1.6);
    addGlow(this.midWrap, goldGlowTex, 1507, 153, 30, 30, 0.2, 0.22, 0.14, 2.5, 3.1);

    // 2b. 远处魔宫殿宇暖金灯火呼吸（精确对准各殿檐与亮窗）
    addGlow(this.midWrap, goldGlowTex, 1388, 350, 140, 64, 0.24, 0.22, 0.08, 1.55, 0.0); // 主魔宫金顶大殿
    addGlow(this.midWrap, goldGlowTex, 1468, 378, 82, 42, 0.18, 0.18, 0.08, 1.65, 1.0);  // 主殿右侧飞檐
    addGlow(this.midWrap, goldGlowTex, 1252, 384, 78, 38, 0.2, 0.18, 0.08, 1.6, 1.9);   // 左侧偏殿
    addGlow(this.midWrap, goldGlowTex, 1178, 412, 64, 32, 0.18, 0.16, 0.07, 1.7, 2.8);  // 瀑布左上方殿阁
    addGlow(this.midWrap, goldGlowTex, 1006, 558, 92, 42, 0.22, 0.2, 0.08, 1.5, 0.7);   // 中下山腰亮殿
    addGlow(this.midWrap, goldGlowTex, 1116, 580, 56, 28, 0.18, 0.16, 0.07, 1.75, 2.3); // 廊桥左侧小阁
    addGlow(this.midWrap, goldGlowTex, 1546, 362, 54, 38, 0.16, 0.15, 0.07, 1.65, 3.4); // 右侧高塔

    // 2c. 右下幽冥紫门呼吸流光
    addGlow(this.midWrap, purpleGlowTex, 1474, 686, 112, 112, 0.28, 0.24, 0.1, 1.9, 1.1);

    // 3. 前景层：严格按原画效果图前后遮挡——仙气2（左下）在道士与石灯笼之后，仙气1（右上）在道士右袖之前！
    this.mist2Wave = this.createWaveRibbon(t.mist2, 43, 447, 'rightRoot');
    if (this.mist2Wave) this.fgWrap.addChild(this.mist2Wave.sprite);

    const fgSp = new Sprite(t.fg);
    fgSp.position.set(0, 3);
    this.fgWrap.addChild(fgSp);

    this.mist1Wave = this.createWaveRibbon(t.mist1, 292, 272, 'bottomLeftRoot');
    if (this.mist1Wave) this.fgWrap.addChild(this.mist1Wave.sprite);

    // 前景石灯笼火光柔光呼吸
    addGlow(this.fgWrap, lampGlowTex, 39, 616, 74, 74, 0.28, 0.16, 0.07, 3.4, 0.4);
    this.fgWrap.addChild(this.fgFx);

    // 4. 飘落红枫叶粒子（左上枫树自然慢飘）
    const leafCols = [0xe84b2c, 0xff6e38, 0xc73022, 0xff9248];
    for (let i = 0; i < 12; i++) {
      this.leaves.push({
        x: (i * 97) % 600,
        y: (i * 67) % STAGE_H,
        vx: 13 + (i % 4) * 4.5,
        vy: 15 + (i % 5) * 3.5,
        rot: i * 0.7,
        vrot: 0.85 + (i % 3) * 0.35,
        phase: i * 1.1,
        col: leafCols[i % leafCols.length],
        sz: i % 3 === 0 ? 5 : 4,
      });
    }

    // 5. 主标题 Logo（「投骰问道」绝对固定不晃 + 柔边渐层流金光泽扫光）
    const logoSp = new Sprite(t.logo);
    logoSp.anchor.set(0.5);
    logoSp.position.set(this.logoCenterX, this.logoCenterY);
    this.uiLayer.addChild(logoSp);

    const logoMaskSp = new Sprite(t.logo);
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
    this.uiLayer.addChild(logoMaskSp, sheenWrap);

    // 6. 三枚原画按钮（精准 1:1 复原效果图坐标 + 物理按下效果）
    this.addPosterButton(t.btnStart, 684 + 263 * 0.5, 473 + 80 * 0.5, 0xffcf60, () => {
      soundEngine.unlock();
      soundEngine.sample('charm', 0.55, 1.12);
      soundEngine.tick(4, true);
      this.onEnterHall();
    });

    this.addPosterButton(t.btnGuide, 682 + 132 * 0.5, 556 + 73 * 0.5, 0xff7050, () => {
      soundEngine.unlock();
      soundEngine.tick(2, true);
      this.onOpenTutorial();
    });

    this.addPosterButton(t.btnAch, 815 + 132 * 0.5, 556 + 73 * 0.5, 0xff7050, () => {
      soundEngine.unlock();
      soundEngine.tick(2, true);
      this.activeModal = 'achievements';
      this.rebuildModal();
    });

    // 7. 桌面鼠标视差 + 手机陀螺仪视差（无输入时保持 0,0 绝对静止不乱晃）
    this.eventMode = 'static';
    this.on('pointermove', (e: FederatedPointerEvent) => {
      if (this.activeModal) return;
      if (e.pointerType === 'touch') return; // 触屏交由陀螺仪控制
      const local = this.toLocal(e.global);
      this.targetPx = Math.max(-1, Math.min(1, (local.x - STAGE_W * 0.5) / (STAGE_W * 0.5)));
      this.targetPy = Math.max(-1, Math.min(1, (local.y - STAGE_H * 0.5) / (STAGE_H * 0.5)));
    });
    this.on('pointerout', () => {
      if (!this.gyroEnabled) {
        this.targetPx = 0;
        this.targetPy = 0;
      }
    });
    this.on('pointerdown', () => {
      this.tryRequestGyroPermission();
    });

    this.initGyroscope();
  }

  /** 生成平滑径向羽化辉光贴图，彻底避免硬边圆环 */
  private createRadialGlowTex(innerCol: string, midCol: string, outerCol: string): Texture {
    const size = 256;
    const half = size * 0.5;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, innerCol);
    grad.addColorStop(0.28, midCol);
    grad.addColorStop(0.65, outerCol);
    grad.addColorStop(1.0, outerCol);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = Texture.from(canvas);
    tex.source.scaleMode = 'linear';
    return tex;
  }

  /** 生成柔边羽化流金光带，供标题 Logo Alpha 遮罩光泽扫光使用 */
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

  /** 将仙气拆件构造成「根部钉死、飘尾逐条柔波变形」动态贴图，杜绝整图木板乱晃 */
  private createWaveRibbon(
    tex: Texture,
    x: number,
    y: number,
    mode: 'bottomLeftRoot' | 'rightRoot',
  ): WaveRibbon | null {
    const res = tex.source.resource as CanvasImageSource | undefined;
    const w = Math.max(1, Math.round(tex.width));
    const h = Math.max(1, Math.round(tex.height));
    if (!res) return null;
    const pad = 10;
    const canvas = document.createElement('canvas');
    canvas.width = w + pad * 2;
    canvas.height = h + pad * 2;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(res, pad, pad, w, h);
    const dynTex = Texture.from(canvas);
    dynTex.source.scaleMode = 'linear';
    const sprite = new Sprite(dynTex);
    sprite.position.set(x - pad, y - pad);
    return { src: res, w, h, pad, canvas, ctx, tex: dynTex, sprite, mode };
  }

  private renderWaveRibbon(rib: WaveRibbon, t: number): void {
    const { ctx, src, w, h, pad, mode } = rib;
    ctx.clearRect(0, 0, rib.canvas.width, rib.canvas.height);
    const slices = 30;
    if (mode === 'bottomLeftRoot') {
      // 仙气1（在道士右袖之前）：左下细烟根部钉死贴合右袖，按水平条从底到顶递增柔和横向拂动
      const sh = h / slices;
      for (let i = 0; i < slices; i++) {
        const sy = i * sh;
        const distFromRoot = Math.max(0, Math.min(1, 1 - sy / h)); // 0=根部(底), 1=尾尖(顶)
        const amp = distFromRoot * distFromRoot * 3.8;
        const dx = Math.sin(t * 2.0 - distFromRoot * 3.1) * amp;
        const dy = Math.cos(t * 1.5 - distFromRoot * 2.3) * (amp * 0.32);
        ctx.drawImage(src, 0, sy, w, sh + 0.8, pad + dx, pad + sy + dy, w, sh + 0.8);
      }
      rib.sprite.alpha = 0.9 + Math.sin(t * 1.5) * 0.08;
    } else {
      // 仙气2（在道士左袖与石灯笼之后）：右侧根部藏于衣袖后钉死，按竖条从右到左递增柔和纵向起伏
      const sw = w / slices;
      for (let i = 0; i < slices; i++) {
        const sx = i * sw;
        const distFromRoot = Math.max(0, Math.min(1, 1 - sx / w)); // 0=根部(右), 1=飘弧外缘(左)
        const amp = distFromRoot * distFromRoot * 3.8;
        const dy = Math.sin(t * 1.85 - distFromRoot * 3.0 + 1.2) * amp;
        const dx = Math.cos(t * 1.45 - distFromRoot * 2.2) * (amp * 0.28);
        ctx.drawImage(src, sx, 0, sw + 0.8, h, pad + sx + dx, pad + dy, sw + 0.8, h);
      }
      rib.sprite.alpha = 0.88 + Math.cos(t * 1.35) * 0.08;
    }
    rib.tex.source.update();
  }

  private initGyroscope(): void {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) return;
    const ctor = window.DeviceOrientationEvent as unknown as DeviceOrientationEventWithPerm;
    // 非 iOS 需权限环境可直接挂监听；iOS 13+ 在首次轻触时再申请权限
    if (typeof ctor.requestPermission !== 'function') {
      this.attachGyroListener();
    }
  }

  private tryRequestGyroPermission(): void {
    if (this.gyroPermRequested || this.gyroEnabled) return;
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) return;
    const ctor = window.DeviceOrientationEvent as unknown as DeviceOrientationEventWithPerm;
    if (typeof ctor.requestPermission === 'function') {
      this.gyroPermRequested = true;
      ctor.requestPermission()
        .then((res) => {
          if (res === 'granted') this.attachGyroListener();
        })
        .catch(() => { /* 用户拒绝或非安全上下文，静默回退静止 */ });
    }
  }

  private attachGyroListener(): void {
    if (this.gyroListenerBound) return;
    this.gyroListenerBound = (ev: DeviceOrientationEvent) => {
      if (this.activeModal || !this.visible) return;
      if (ev.beta === null || ev.gamma === null) return;
      // 适配手机横屏（90° / -90° / 270°）与竖屏坐标映射
      const angle = (window.screen?.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 0) as number;
      let gx = 0;
      let gy = 0;
      if (angle === 90) {
        gx = ev.beta;
        gy = -ev.gamma;
      } else if (angle === 270 || angle === -90) {
        gx = -ev.beta;
        gy = ev.gamma;
      } else {
        gx = ev.gamma;
        gy = ev.beta;
      }
      if (this.gyroBaseX === null || this.gyroBaseY === null) {
        this.gyroBaseX = gx;
        this.gyroBaseY = gy;
      }
      // 极慢漂移校准中立角，防止换手势后一直偏在一边
      this.gyroBaseX += (gx - this.gyroBaseX) * 0.008;
      this.gyroBaseY += (gy - this.gyroBaseY) * 0.008;

      const dx = gx - this.gyroBaseX;
      const dy = gy - this.gyroBaseY;
      // 微小死区（±1.2°），平放或静止时不瞎晃
      const deadX = Math.abs(dx) < 1.2 ? 0 : dx - Math.sign(dx) * 1.2;
      const deadY = Math.abs(dy) < 1.2 ? 0 : dy - Math.sign(dy) * 1.2;
      this.gyroEnabled = true;
      this.targetPx = Math.max(-1, Math.min(1, deadX / 16));
      this.targetPy = Math.max(-1, Math.min(1, deadY / 14));
    };
    window.addEventListener('deviceorientation', this.gyroListenerBound, { passive: true });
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

    // 底部柔和落地投影（按下时缩扁收紧，做出真实物理按键被摁进底座的触感）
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
        // 明显「被摁下去」效果：下沉 6px、轻微压扁、按钮面微压暗、投影紧贴收缩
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
      this.tryRequestGyroPermission();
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

    this.uiLayer.addChild(wrap);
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
    this.elapsed += dtSec;
    const t = this.elapsed;

    // 1. 仅由桌面鼠标 / 手机陀螺仪驱动的明显三层视差（无触发时完全静止固定，不自动瞎晃）
    const ease = Math.min(1, dtSec * 5.2);
    this.curPx += (this.targetPx - this.curPx) * ease;
    this.curPy += (this.targetPy - this.curPy) * ease;

    this.bgWrap.position.set(STAGE_W * 0.5 - this.curPx * 10, STAGE_H * 0.5 - this.curPy * 5);
    this.midWrap.position.set(STAGE_W * 0.5 - this.curPx * 26, STAGE_H * 0.5 - this.curPy * 13);
    this.fgWrap.position.set(STAGE_W * 0.5 - this.curPx * 44, STAGE_H * 0.5 - this.curPy * 21);

    // 2. 仙气逐条柔波变形（约 24fps 节流更新，根部钉死藏在道士之后）
    this.mistTickAccum += dtSec;
    if (this.mistTickAccum >= 0.04) {
      this.mistTickAccum = 0;
      if (this.mist1Wave) this.renderWaveRibbon(this.mist1Wave, t);
      if (this.mist2Wave) this.renderWaveRibbon(this.mist2Wave, t);
    }

    // 3. 「投骰问道」标题固定不晃 + 周期性斜向柔边流金光泽扫光（严格 Alpha 遮罩在文字轮廓内）
    if (this.logoSheenSp) {
      const cycle = 4.6;
      const phase = (t % cycle) / 1.5; // 前 1.5 秒柔和扫过，后 3.1 秒沉静
      if (phase <= 1) {
        const left = this.logoCenterX - this.logoW * 0.58;
        const span = this.logoW * 1.16;
        const env = Math.sin(phase * Math.PI);
        this.logoSheenSp.position.set(left + phase * span, this.logoCenterY);
        this.logoSheenSp.alpha = 0.72 * env;
      } else {
        this.logoSheenSp.alpha = 0;
      }
    }

    // 4. 明月 / 远处魔宫 / 魔尊紫星 / 幽冥紫门 / 石灯笼 柔光呼吸
    for (const g of this.glowLights) {
      const w = 0.5 + 0.5 * Math.sin(t * g.speed + g.phase);
      const s = 1 + (w - 0.5) * 2 * g.ampScale;
      g.sp.alpha = g.baseAlpha + w * g.ampAlpha;
      g.sp.scale.set(g.baseSx * s, g.baseSy * s);
    }

    // 5. 左上红枫叶慢飘
    this.fgFx.clear();
    for (const lf of this.leaves) {
      lf.x += (lf.vx + Math.sin(t * 1.6 + lf.phase) * 10) * dtSec;
      lf.y += lf.vy * dtSec;
      lf.rot += lf.vrot * dtSec;
      if (lf.y > STAGE_H + 16 || lf.x > 740) {
        lf.x = -12 + ((lf.phase * 173) % 420);
        lf.y = -12 - ((lf.phase * 41) % 60);
      }
      const w = lf.sz;
      const h = Math.max(2, Math.round(lf.sz * (0.55 + Math.abs(Math.cos(lf.rot)) * 0.45)));
      this.fgFx.rect(Math.round(lf.x), Math.round(lf.y), w, h).fill({ color: lf.col, alpha: 0.82 });
    }
  }

  override destroy(options?: DestroyOptions): void {
    if (this.gyroListenerBound && typeof window !== 'undefined') {
      window.removeEventListener('deviceorientation', this.gyroListenerBound);
      this.gyroListenerBound = null;
    }
    super.destroy(options);
  }
}
