import { Assets, Texture, TextureSource } from 'pixi.js';
import { CHARMS, ELEMENTS } from '../core/rules';
import type { ElementType } from '../core/types';
import {
  type BaguaTextures,
  buildBaguaTextures,
  buildBlackFlameDiceTextures,
  buildDiceSpinFrames,
  buildDiceToneVariants,
  buildPipGlowTextures,
} from './pixelArt';

export interface TitleTextures {
  bg: Texture;
  mid: Texture;
  fg: Texture;
  mist1: Texture;
  mist2: Texture;
  logo: Texture;
  btnStart: Texture;
  btnGuide: Texture;
  btnAch: Texture;
}

export interface HeroFxSheetMeta {
  file: string;
  cols: number;
  rows: number;
  frames: number;
  frameW: number;
  frameH: number;
  fps: number;
}

export interface HeroFxSpriteSheet {
  img: HTMLImageElement;
  meta: HeroFxSheetMeta;
}

export interface GameTextures {
  tao: Texture;
  demon: Texture;
  cup: Texture;
  boat: Texture;
  foes: Texture[];
  scenes: Texture[];
  dice: Record<string, Texture>;
  /** 1:1 复刻 v14.2 去色素色骰面（牌型表左列点数牌型 & 仅看点数的演示用） */
  dicePlain: Record<string, Texture>;
  /** 1:1 复刻 v14.2 暗灰不参与骰面 */
  diceMuted: Record<string, Texture>;
  /** 1:1 复刻 v14.2 掷骰空中翻滚的 0..6 帧半截拼接贴图 */
  diceSpin: Record<string, Texture[]>;
  /** 五行同色高饱和点数高亮贴图（6× 基准分辨率 + 外发光晕，按 `火-6` 索引） */
  pipGlow: Record<string, Texture>;
  /** 墨煞吞行（隐五行留点数）：1..6 漆黑墨骰贴图 */
  diceInk: Record<number, Texture>;
  /** 幽冥黑气（隐点数留五行）：五行各 8 帧跳动马赛克骰贴图 */
  diceMosaic: Record<string, Texture[]>;
  /** 12 帧像素黑焰光环动画帧（mosaic / ink） */
  blackFlame: { mosaic: Texture[]; ink: Texture[] };
  lights: Record<number, Texture>;
  ui: Record<string, Texture>;
  charms: Record<number, Texture>;
  relics: Record<number, Texture>;
  scrolls: Record<number, Texture>;
  bagua: BaguaTextures;
  /** 动态主标题封面 9 层拆件贴图 */
  title: TitleTextures;
  /** 原生像素图对象，供 500×150 高精度动态像素战场与封面直绘 */
  rawImages: {
    tao: HTMLImageElement;
    taoCast: HTMLImageElement;
    /** 四阶玄符道实绘透明底精灵（炼气/筑基/元婴/化神）、独立悬浮金丹/仙山/敕令与纯视频光效 Additive 叠加层 */
    xuanfuRealms: {
      idle: HTMLImageElement[];
      cast: HTMLImageElement[];
      /** 筑基纯青风旋涡 & 化神背后千辐金轮万丈光芒（仅剥离纯发光像素，Additive 叠加零黑边） */
      fxWind?: HeroFxSpriteSheet;
      fxWheelBurst?: HeroFxSpriteSheet;
      orb: HTMLImageElement;
      island: HTMLImageElement;
      edict: HTMLImageElement;
    };
    demon: HTMLImageElement;
    boat: HTMLImageElement;
    foes: HTMLImageElement[];
    scenes: HTMLImageElement[];
    dice: Record<string, HTMLImageElement>;
  };
}

function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(img);
    img.src = url;
  });
}

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/**
 * 第一阶段极速首屏载入：仅拉取封面 9 层 WebP（总计约 540 KB），让标题封面毫秒级现身
 */
export async function loadTitleTextures(onProgress?: (pct: number) => void): Promise<TitleTextures> {
  TextureSource.defaultOptions.scaleMode = 'nearest';
  const manifest: Array<[keyof TitleTextures, string]> = [
    ['bg', './assets/title/bg.webp'],
    ['mid', './assets/title/mid.webp'],
    ['fg', './assets/title/fg.webp'],
    ['mist1', './assets/title/mist1.webp'],
    ['mist2', './assets/title/mist2.webp'],
    ['logo', './assets/title/logo.webp'],
    ['btnStart', './assets/title/btn_start.webp'],
    ['btnGuide', './assets/title/btn_guide.webp'],
    ['btnAch', './assets/title/btn_ach.webp'],
  ];
  let loaded = 0;
  const out = {} as TitleTextures;
  await Promise.all(
    manifest.map(async ([key, url]) => {
      const tex = await Assets.load<Texture>(url);
      tex.source.scaleMode = 'linear';
      out[key] = tex;
      loaded++;
      onProgress?.(Math.min(100, Math.round((loaded / manifest.length) * 100)));
    }),
  );
  return out;
}

/**
 * 第二阶段后台静默预载：载入战斗/大厅素材并分帧烘焙程序化贴图，避免阻塞封面 60fps 动画
 */
export async function loadCoreTextures(
  title: TitleTextures,
  onProgress?: (pct: number) => void,
): Promise<GameTextures> {
  TextureSource.defaultOptions.scaleMode = 'nearest';

  const manifest: Array<[string, string]> = [
    ['tao', './assets/tao.png'],
    ['demon', './assets/demon.png'],
    ['cup', './assets/cup.png'],
    ['boat', './assets/scenes/s0_boat.png'],
  ];
  for (let i = 0; i < 10; i++) manifest.push([`foe_${i}`, `./assets/foes/f${i}.png`]);
  for (let i = 0; i < 8; i++) manifest.push([`scene_${i}`, `./assets/scenes/s${i}.webp`]);
  for (const el of ELEMENTS) {
    for (let n = 1; n <= 6; n++) {
      manifest.push([`dice_${el}-${n}`, `./assets/dice/${el}-${n}.png`]);
    }
  }
  for (let n = 1; n <= 6; n++) manifest.push([`light_${n}`, `./assets/light/${n}.png`]);
  for (const u of ['guide', 'menu', 'reset', 'sound-on', 'sound-off', 'coin']) {
    manifest.push([`ui_${u}`, `./assets/ui/${u}.png`]);
  }
  for (const ch of CHARMS) manifest.push([`charm_${ch.id}`, `./assets/charms/c${ch.id}.png`]);
  for (let i = 0; i < 6; i++) manifest.push([`relic_${i}`, `./assets/relics/r${i}.png`]);
  for (let i = 0; i < 6; i++) manifest.push([`scroll_${i}`, `./assets/scrolls/sc${i}.png`]);

  const diceKeys: string[] = [];
  for (const el of ELEMENTS) for (let n = 1; n <= 6; n++) diceKeys.push(`${el}-${n}`);

  let loaded = 0;
  const bakeSteps = 5;
  const total = manifest.length + 22 + 12 + diceKeys.length + 6 + bakeSteps;
  const bump = () => {
    loaded++;
    onProgress?.(Math.min(100, Math.round((loaded / total) * 100)));
  };

  const map: Record<string, Texture> = {};
  const pixiPromise = Promise.all(
    manifest.map(async ([key, url]) => {
      const tex = await Assets.load<Texture>(url);
      const isHiResIcon = key.startsWith('charm_') || key.startsWith('relic_') || key.startsWith('scroll_') || key === 'ui_coin';
      tex.source.scaleMode = isHiResIcon ? 'linear' : 'nearest';
      map[key] = tex;
      bump();
    }),
  );

  // 同步加载给 500×150 像素战场与 6 帧骰子翻滚贴图用的原生 Image（命中浏览器同 URL 缓存，异步解码不卡帧）
  const rawPromise = Promise.all([
    loadHtmlImage('./assets/tao.png').then((img) => { bump(); return img; }),
    loadHtmlImage('./assets/tao_cast.png').then((img) => { bump(); return img; }),
    loadHtmlImage('./assets/demon.png').then((img) => { bump(); return img; }),
    loadHtmlImage('./assets/scenes/s0_boat.png').then((img) => { bump(); return img; }),
    ...Array.from({ length: 10 }, (_, i) => loadHtmlImage(`./assets/foes/f${i}.png`).then((img) => { bump(); return img; })),
    ...Array.from({ length: 8 }, (_, i) => loadHtmlImage(`./assets/scenes/s${i}.webp`).then((img) => { bump(); return img; })),
    ...diceKeys.map((k) => loadHtmlImage(`./assets/dice/${k}.png`).then((img) => { bump(); return img; })),
    ...Array.from({ length: 6 }, (_, i) => loadHtmlImage(`./assets/light/${i + 1}.png`).then((img) => { bump(); return img; })),
  ]);

  // 玄符道四阶超清真透明底原画（0.0px 精确对齐）+ 视频纯发光叠加层（青风旋涡 / 化神金轮万丈光）
  const heroRealmsPromise = Promise.all([
    ...Array.from({ length: 3 }, (_, i) => loadHtmlImage(`./assets/hero/xuanfu_${i + 1}_idle.png`).then((img) => { bump(); return img; })),
    ...Array.from({ length: 3 }, (_, i) => loadHtmlImage(`./assets/hero/xuanfu_${i + 1}_cast.png`).then((img) => { bump(); return img; })),
    loadHtmlImage('./assets/hero/xuanfu_2_orb.png').then((img) => { bump(); return img; }),
    loadHtmlImage('./assets/hero/xuanfu_3_island.png').then((img) => { bump(); return img; }),
    loadHtmlImage('./assets/hero/edict_talisman.png').then((img) => { bump(); return img; }),
  ]);

  const heroFxPromise = (async (): Promise<{ fxWind?: HeroFxSpriteSheet; fxWheelBurst?: HeroFxSpriteSheet }> => {
    try {
      const res = await fetch('./assets/hero/xuanfu_fx.json');
      const data = (await res.json()) as { wind?: HeroFxSheetMeta; wheelBurst?: HeroFxSheetMeta };
      bump();
      const [windImg, wheelImg] = await Promise.all([
        data.wind ? loadHtmlImage(`./assets/hero/${data.wind.file}`).then((img) => { bump(); return img; }) : Promise.resolve(undefined),
        data.wheelBurst ? loadHtmlImage(`./assets/hero/${data.wheelBurst.file}`).then((img) => { bump(); return img; }) : Promise.resolve(undefined),
      ]);
      return {
        fxWind: data.wind && windImg ? { img: windImg, meta: data.wind } : undefined,
        fxWheelBurst: data.wheelBurst && wheelImg ? { img: wheelImg, meta: data.wheelBurst } : undefined,
      };
    } catch {
      for (let i = 0; i < 3; i++) bump();
      return {};
    }
  })();

  const [, rawAll, heroRealms, heroFx] = await Promise.all([pixiPromise, rawPromise, heroRealmsPromise, heroFxPromise]);

  const dice: Record<string, Texture> = {};
  const rawDice: Record<string, HTMLImageElement> = {};
  diceKeys.forEach((k, idx) => {
    dice[k] = map[`dice_${k}`];
    rawDice[k] = rawAll[22 + idx];
  });
  const rawLights: Record<number, HTMLImageElement> = {};
  for (let n = 1; n <= 6; n++) rawLights[n] = rawAll[22 + diceKeys.length + (n - 1)];

  // 分帧错峰烘焙程序化贴图，每批之间交还渲染帧，确保封面丝滑 60fps 绝不卡顿
  await yieldFrame();
  const diceSpin = buildDiceSpinFrames(rawDice, ELEMENTS);
  bump();

  await yieldFrame();
  const { plain: dicePlain, muted: diceMuted } = buildDiceToneVariants(rawDice, ELEMENTS);
  bump();

  await yieldFrame();
  const pipGlow = buildPipGlowTextures(rawLights, ELEMENTS);
  bump();

  await yieldFrame();
  const { diceInk, diceMosaic, blackFlame } = buildBlackFlameDiceTextures(rawDice, rawLights, ELEMENTS);
  bump();

  const lights: Record<number, Texture> = {};
  for (let n = 1; n <= 6; n++) lights[n] = map[`light_${n}`];

  const charms: Record<number, Texture> = {};
  for (const ch of CHARMS) charms[ch.id] = map[`charm_${ch.id}`];
  const relics: Record<number, Texture> = {};
  for (let i = 0; i < 6; i++) relics[i] = map[`relic_${i}`];
  const scrolls: Record<number, Texture> = {};
  for (let i = 0; i < 6; i++) scrolls[i] = map[`scroll_${i}`];

  await yieldFrame();
  const bagua = buildBaguaTextures();
  if (map.ui_coin) bagua.coin = map.ui_coin;
  bump();

  return {
    tao: map.tao,
    demon: map.demon,
    cup: map.cup,
    boat: map.boat,
    foes: Array.from({ length: 10 }, (_, i) => map[`foe_${i}`]),
    scenes: Array.from({ length: 8 }, (_, i) => map[`scene_${i}`]),
    dice,
    dicePlain,
    diceMuted,
    diceSpin,
    pipGlow,
    diceInk,
    diceMosaic,
    blackFlame,
    lights,
    ui: {
      guide: map.ui_guide,
      menu: map.ui_menu,
      reset: map.ui_reset,
      soundOn: map['ui_sound-on'],
      soundOff: map['ui_sound-off'],
    },
    charms,
    relics,
    scrolls,
    bagua,
    title,
    rawImages: {
      tao: rawAll[0],
      taoCast: rawAll[1],
      xuanfuRealms: {
        idle: [rawAll[0], heroRealms[0], heroRealms[1], heroRealms[2]],
        cast: [rawAll[1], heroRealms[3], heroRealms[4], heroRealms[5]],
        fxWind: heroFx.fxWind,
        fxWheelBurst: heroFx.fxWheelBurst,
        orb: heroRealms[6],
        island: heroRealms[7],
        edict: heroRealms[8],
      },
      demon: rawAll[2],
      boat: rawAll[3],
      foes: rawAll.slice(4, 14),
      scenes: rawAll.slice(14, 22),
      dice: rawDice,
    },
  };
}

export async function loadAllTextures(onProgress?: (pct: number) => void): Promise<GameTextures> {
  const title = await loadTitleTextures((p) => onProgress?.(Math.round(p * 0.3)));
  return loadCoreTextures(title, (p) => onProgress?.(30 + Math.round(p * 0.7)));
}

export function dieKey(el: ElementType, n: number): string {
  return `${el}-${n}`;
}
