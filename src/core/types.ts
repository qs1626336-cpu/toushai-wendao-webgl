export type ElementType = '金' | '木' | '水' | '火' | '土';

export type SpiritMark = '术' | '强术' | '玄' | '仙';

export type CharacterId = 'xuanfu' | 'lingguang' | 'tianji' | 'fenlu' | 'duohuo';

/** 0: 炼气, 1: 筑基, 2: 元婴, 3: 化神 */
export type RealmTier = 0 | 1 | 2 | 3;

export interface Die {
  id: string;
  el: ElementType;
  n: number;
  mark?: SpiritMark;
  tempMark?: SpiritMark;
  altered?: boolean;
  origin?: string;
  /** 焚炉丹等角色赋予的永久额外点数 */
  bonusChips?: number;
  /** 堕火魔燃血赋予的当手万能业火属性 */
  wildEl?: boolean;
  /** BOSS 黑焰诅咒状态（pips=幽冥黑气隐点数留五行 / elem=墨煞吞行隐五行留点数），出手揭晓或重摇洗去 */
  blinded?: boolean;
  blindedMode?: 'pips' | 'elem';
  /** BOSS「锁存阴风」锁定状态：本回合不可选 */
  locked?: boolean;
}

export interface DieMod {
  el?: ElementType;
  n?: number;
  tempMark?: SpiritMark;
  wildEl?: boolean;
}

export interface CharmDef {
  id: number;
  name: string;
  tier: 0 | 1 | 2;
  cost: number;
  desc: string;
  /** 若为概率触发型符箓，标注基础分子/分母 */
  chance?: [number, number];
}

export interface ScrollDef {
  id: number;
  name: string;
  cost: number;
  boost: Record<string, [number, number]>;
  summary: string;
}

export interface RelicRefineSpec {
  n: number | number[];
  mark: SpiritMark;
  chooseEl: boolean;
  chooseN?: number[];
}

export interface RelicDef {
  id: number;
  name: string;
  tier: 0 | 1 | 2;
  cost: number;
  spell: string;
  refineDesc: string;
  refineSpec: RelicRefineSpec;
}

export type BossAffixId =
  | 'elem_suppress'
  | 'dark_mist'
  | 'ink_veil'
  | 'heavy_strike'
  | 'lock_hold'
  | 'no_repeat'
  | 'coin_thief'
  | 'seal_charm'
  | 'heavenly_phase2';

export interface BossAffixDef {
  id: BossAffixId;
  name: string;
  shortTag: string;
  desc: string;
  /** 若受概率与道心抗性影响，基础分子/分母（炼气） */
  baseChance?: [number, number];
  /** 指定压制的五行（仅 elem_suppress） */
  suppressedEl?: ElementType;
}

export interface StageInfo {
  index: number;
  stageNum: number;
  name: string;
  foeId: number;
  move: string;
  boss: boolean;
  finalBoss: boolean;
  endless: boolean;
  hp: number;
  sceneId: number;
  sceneName: string;
  chapter: number;
  affixes: BossAffixDef[];
}

export interface CharacterEvolution {
  tier: RealmTier;
  title: string;
  skillName: string;
  skillDesc: string;
  auraHex: number;
  accentHex: number;
}

export interface CharacterDef {
  id: CharacterId;
  index: number;
  name: string;
  epithet: string;
  styleTag: string;
  primaryHex: number;
  accentHex: number;
  /** 最大生命（以半格为单位：10 = 5.0 格） */
  baseMaxHpHalf: number;
  /** 基础气运加成（正向概率分子 +luck） */
  baseLuck: number;
  /** 基础道心抗性（0~0.75，降低 BOSS 负面触发率） */
  baseResist: number;
  /** 每局初始额外重摇 */
  extraRedraw: number;
  summary: string;
  evolutions: [CharacterEvolution, CharacterEvolution, CharacterEvolution, CharacterEvolution];
}

export interface DifficultyDef {
  tier: RealmTier;
  name: string;
  badge: string;
  hpScale: number;
  /** 普通关过关基础购买点修正（如筑基 -1） */
  stageCoinDelta: number;
  /** 每局普通重摇次数修正（如元婴 -1） */
  redrawDelta: number;
  /** 胜利回血量（半格：炼气/筑基/元婴 +4 = 2.0 格，化神 +2 = 1.0 格） */
  winHealHalf: number;
  /** BOSS 负面概率触发加成（分子 +delta） */
  bossDebuffBonus: number;
  /** BOSS 额外词条数量 */
  extraBossAffixes: number;
  /** 黑市是否可能刷出修仙贴纸符（元婴起） */
  enableStickers: boolean;
  desc: string;
}

export interface CharmEffect {
  id: number;
  name?: string;
  addChips: number;
  addMult: number;
  xMult: number;
  label: string;
  kind?: 'charm' | 'character' | 'boss' | 'luck';
}

export interface DieMarkBonus {
  addChips: number;
  addMult: number;
  xMult: number;
  has: boolean;
}

export interface HandEval {
  pName: string;
  eName: string;
  pScore: number;
  pMult: number;
  eScore: number;
  eMult: number;
  pipScore: number;
  pipIndices: number[];
  bonus: number;
  chips: number;
  mult: number;
  xMult: number;
  total: number;
  combo: boolean;
}

export interface CalcHandResult extends HandEval {
  dieBonuses: Record<number, DieMarkBonus>;
  markChips: number;
  markMult: number;
  markXMult: number;
  spellMult: number;
  chain: number;
  nextShuangxiu: number;
  grewShuangxiu: boolean;
  effects: CharmEffect[];
  speedTier?: 0 | 1 | 2;
  bossReduced?: string;
}

export interface LuckReward {
  names: string;
  value: number;
  baseValue: number;
  charBonus: number;
  ids: string[];
  items: Array<[string, number]>;
}

export interface VictoryReceipt {
  base: number;
  bonus: number;
  bossBonus: number;
  nextHpHalf: number;
  healedHalf: number;
}

export interface ShopCurio {
  kind: 'scroll' | 'relic';
  id: number;
  sold: boolean;
}

export interface ShopCharmOffer {
  id: number;
  sold: boolean;
  /** 轨 B：黑市极低概率直出的伪升阶成品（伪紫 / 伪金 / 伪神红，售价 ×2.0，直接购得无需摇骰） */
  ascended?: boolean;
  /** 轨 A：同名重逢摇骰升阶指定的目标五行（锁定于该货架项，关窗不刷新） */
  ascendEl?: ElementType;
  /** 轨 A：同名重逢摇骰升品失败标记 */
  failedAscend?: boolean;
  /** 元婴/化神难度偶现修仙贴纸：eternal 不可出售 / fleeting 3 局消散（更便宜） */
  sticker?: 'eternal' | 'fleeting';
  price: number;
}

export interface AscendRitualSpec {
  tier: 0 | 1 | 2;
  diceCount: number;
  targetCount: number;
  targetEl: ElementType;
  baseRolls: number;
  luckBonusRolls: number;
  totalRolls: number;
}

export interface AscendRollStep {
  dice: Die[];
  matchedIndices: number[];
  newLockedCount: number;
  succeeded: boolean;
  isLuckRoll: boolean;
  rollsLeft: number;
}

export interface ShopState {
  charms: ShopCharmOffer[];
  curios: ShopCurio[];
  refreshes: number;
  refreshCost: number;
  healedThisShop: boolean;
  quenchUsed: boolean;
}

export interface RunState {
  characterId: CharacterId;
  realm: RealmTier;
  /** 当前生命（半格单位：10 = 5.0 格） */
  hpHalf: number;
  maxHpHalf: number;
  coins: number;
  charms: number[];
  /** 记录带特殊贴纸的符箓状态 */
  charmMeta: Record<number, { sticker?: 'eternal' | 'fleeting'; ttl?: number; level?: number }>;
  bag: number | null;
  levels: number[];
  heals: number;
  shuangxiu: number;
  /** 乘胜追击：连续触发必杀（≥1,800）层数，未触发必杀或击败 BOSS 后重置 */
  chengsheng: number;
  /** 黑市奇珍货架已开槽位（3..5） */
  shopSlots: number;
  /** 黑市符箓货架已开槽位（3..4，15 点解锁第 4 格） */
  shopCharmSlots: number;
  extraDice: Die[];
  /** 焚炉丹已永久焚毁的骰子 ID */
  burnedDieIds: string[];
  /** 焚炉丹给各五行累加的永久额外点数 */
  elemBonusChips: Record<ElementType, number>;
  nextDieId: number;
  bestHit: number;
  /** 炼器淬炼失败累积的保底火候（每次失败 +1 分子） */
  quenchPity: number;
  /** 全局气运额外加成 */
  bonusLuck: number;
  /** 全局道心抗性额外加成 */
  bonusResist: number;
  /** 灵光刃连斩计数 */
  speedStreak: number;
  /** 累计触发免疫 / 气运连爆次数（成就统计） */
  immuneCount: number;
  luckHitStreak: number;
  maxLuckHitStreak: number;
  damageTakenTotal: number;
  /** 当前所处局下标（0-based） */
  stageIndex: number;
  /** 本局商店状态（若正在黑市） */
  shop: ShopState | null;
  /** 是否已完成开局三选一择符 */
  pickedOpening: boolean;
  /** 开局择符候选 */
  openingChoices: number[];
  /** 是否已通关 40 关并进入无尽 */
  clearedMain: boolean;
}

export type BattlePhase = 'seed' | 'ready' | 'choose' | 'cleared' | 'lost';

export interface BattleState {
  index: number;
  redraw: number;
  maxDraw: number;
  pool: Die[];
  keep: Die[];
  fresh: Die[];
  selected: string[];
  phase: BattlePhase;
  hpHalf: number;
  maxHpHalf: number;
  enemyHP: number;
  enemyMaxHP: number;
  damage: number;
  used: number;
  mods: Record<string, DieMod>;
  chain: number;
  pair: boolean;
  prev: string;
  rolled: Die[];
  receipt: VictoryReceipt | null;
  bagUsed: boolean;
  /** 本局角色主动技是否已用（如焚炉丹烧骰、天机卦翻面、堕火魔燃血） */
  charSkillUsesLeft: number;
  /** 堕火魔本手是否已燃血 */
  bloodBurnedThisHand: boolean;
  /** 堕火魔本手累积的负面数 */
  activeDebuffs: number;
  /** 天机卦本手押注的目标牌型 */
  divinationBet: string | null;
  /** 灵光刃摇骰落定时间戳（ms） */
  turnReadyAt: number;
  /** BOSS 40 关天劫二阶段是否已触发 */
  phase2Triggered: boolean;
  /** BOSS 偷走的购买点（击杀后双倍返还） */
  stolenCoins: number;
  /** 本局当前被 BOSS 压制的五行 */
  suppressedEl: ElementType | null;
  /** 本回合被 BOSS 封印的符箓索引 */
  sealedCharmIndex: number | null;
  /** 本局是否触发过抗性免疫事件（供 UI 播报） */
  lastEvents: string[];
}

export interface SaveProfile {
  version: number;
  /** 每个角色已解锁的最高境界（-1 表示未解锁角色，0..3 表示已解锁炼气..化神） */
  unlockedRealms: Record<CharacterId, number>;
  /** 每个角色已通关的最高境界（-1 表示尚未通关） */
  clearedRealms: Record<CharacterId, number>;
  /** 已解锁成就 ID */
  achievements: string[];
  /** 历史记录 */
  records: {
    maxStage: number;
    bestHit: number;
    totalClears: number;
  };
  /** 音频与偏好设置 */
  settings: {
    musicOn: boolean;
    soundOn: boolean;
    devUnlockAll: boolean;
  };
}

export interface AchievementDef {
  id: string;
  name: string;
  desc: string;
  icon: string;
}
