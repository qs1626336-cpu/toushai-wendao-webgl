export interface SafeAreaInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface PlatformAdapter {
  readonly name: 'web' | 'wechat' | 'capacitor';
  getStorage(key: string): string | null;
  setStorage(key: string, value: string): void;
  removeStorage(key: string): void;
  getSafeArea(): SafeAreaInsets;
  vibrateLight(): void;
  /** 预留：微信好友排行榜 / Game Center 分数上报（当前阶段空实现） */
  submitScore(board: 'endless' | 'bestHit' | 'godhood', value: number): void;
  /** 预留：激励视频广告入口（当前纯单机打磨期不开启，始终返回 false） */
  isAdReady(placement: string): boolean;
  showRewardedAd(placement: string): Promise<boolean>;
}
