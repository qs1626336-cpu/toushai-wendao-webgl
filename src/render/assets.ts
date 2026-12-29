import { Assets, Texture, TextureSource } from 'pixi.js';
import { CHARMS, ELEMENTS } from '../core/rules';
import type { ElementType } from '../core/types';
import {
  type BaguaTextures,
  buildBaguaTextures,
  buildBlackFlameDiceTextures,
  buildDetailedIconTexture,
  buildDiceSpinFrames,
  buildDiceToneVariants,
  buildPipGlowTextures,
} from './pixelArt';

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
  title: {
    bg: Texture;
    mid: Texture;
    fg: Texture;
    mist1: Texture;
    mist2: Texture;
    logo: Texture;
    btnStart: Texture;
    btnGuide: Texture;
    btnAch: Texture;
  };
  /** 原生像素图对象，供 500×150 高精度动态像素战场与封面直绘 */
  rawImages: {
    tao: HTMLImageElement;
    taoCast: HTMLImageElement;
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
    img.onload = () => resolve(img);
    img.onerror = () => resolve(img);
    img.src = url;
  });
}

export async function loadAllTextures(onProgress?: (pct: number) => void): Promise<GameTextures> {
  TextureSource.defaultOptions.scaleMode = 'nearest';

  const manifest: Array<[string, string]> = [
    ['tao', './assets/tao.png'],
    ['demon', './assets/demon.png'],
    ['cup', './assets/cup.png'],
    ['boat', './assets/scenes/s0_boat.png'],
    ['title_bg', './assets/title/bg.jpg'],
    ['title_mid', './assets/title/mid.png'],
    ['title_fg', './assets/title/fg.png'],
    ['title_mist1', './assets/title/mist1.png'],
    ['title_mist2', './assets/title/mist2.png'],
    ['title_logo', './assets/title/logo.png'],
    ['title_btn_start', './assets/title/btn_start.png'],
    ['title_btn_guide', './assets/title/btn_guide.png'],
    ['title_btn_ach', './assets/title/btn_ach.png'],
  ];
  for (let i = 0; i < 10; i++) manifest.push([`foe_${i}`, `./assets/foes/f${i}.png`]);
  for (let i = 0; i < 8; i++) manifest.push([`scene_${i}`, `./assets/scenes/s${i}.webp`]);
  for (const el of ELEMENTS) {
    for (let n = 1; n <= 6; n++) {
      manifest.push([`dice_${el}-${n}`, `./assets/dice/${el}-${n}.png`]);
    }
  }
  for (let n = 1; n <= 6; n++) manifest.push([`light_${n}`, `./assets/light/${n}.png`]);
  for (const u of ['guide', 'menu', 'reset', 'sound-on', 'sound-off']) {
    manifest.push([`ui_${u}`, `./assets/ui/${u}.png`]);
  }

  let loaded = 0;
  const total = manifest.length + 21 + 30 + 6;
  const bump = () => {
    loaded++;
    onProgress?.(Math.min(100, Math.round((loaded / total) * 100)));
  };

  const map: Record<string, Texture> = {};
  const pixiPromise = Promise.all(
    manifest.map(async ([key, url]) => {
      const tex = await Assets.load<Texture>(url);
      tex.source.scaleMode = key.startsWith('title_') ? 'linear' : 'nearest';
      map[key] = tex;
      bump();
    }),
  );

  // 同步加载给 500×150 像素战场与 6 帧骰子翻滚贴图用的原生 Image（命中浏览器同 URL 缓存，零重复流量）
  const diceKeys: string[] = [];
  for (const el of ELEMENTS) for (let n = 1; n <= 6; n++) diceKeys.push(`${el}-${n}`);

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

  const [, rawAll] = await Promise.all([pixiPromise, rawPromise]);

  const dice: Record<string, Texture> = {};
  const rawDice: Record<string, HTMLImageElement> = {};
  diceKeys.forEach((k, idx) => {
    dice[k] = map[`dice_${k}`];
    rawDice[k] = rawAll[22 + idx];
  });
  const rawLights: Record<number, HTMLImageElement> = {};
  for (let n = 1; n <= 6; n++) rawLights[n] = rawAll[22 + diceKeys.length + (n - 1)];
  const diceSpin = buildDiceSpinFrames(rawDice, ELEMENTS);
  const { plain: dicePlain, muted: diceMuted } = buildDiceToneVariants(rawDice, ELEMENTS);
  const pipGlow = buildPipGlowTextures(rawLights, ELEMENTS);
  const { diceInk, diceMosaic, blackFlame } = buildBlackFlameDiceTextures(rawDice, rawLights, ELEMENTS);
  const lights: Record<number, Texture> = {};
  for (let n = 1; n <= 6; n++) lights[n] = map[`light_${n}`];

  const charms: Record<number, Texture> = {};
  for (const ch of CHARMS) charms[ch.id] = buildDetailedIconTexture('seal', ch.id);
  const relics: Record<number, Texture> = {};
  for (let i = 0; i < 6; i++) relics[i] = buildDetailedIconTexture('gem', i);
  const scrolls: Record<number, Texture> = {};
  for (let i = 0; i < 6; i++) scrolls[i] = buildDetailedIconTexture('scroll', i);

  const bagua = buildBaguaTextures();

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
    title: {
      bg: map.title_bg,
      mid: map.title_mid,
      fg: map.title_fg,
      mist1: map.title_mist1,
      mist2: map.title_mist2,
      logo: map.title_logo,
      btnStart: map.title_btn_start,
      btnGuide: map.title_btn_guide,
      btnAch: map.title_btn_ach,
    },
    rawImages: {
      tao: rawAll[0],
      taoCast: rawAll[1],
      demon: rawAll[2],
      boat: rawAll[3],
      foes: rawAll.slice(4, 14),
      scenes: rawAll.slice(14, 22),
      dice: rawDice,
    },
  };
}

export function dieKey(el: ElementType, n: number): string {
  return `${el}-${n}`;
}
