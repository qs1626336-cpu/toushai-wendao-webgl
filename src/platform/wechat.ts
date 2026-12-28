import type { PlatformAdapter, SafeAreaInsets } from './types';

declare const wx: undefined | {
  getStorageSync(key: string): string;
  setStorageSync(key: string, value: string): void;
  removeStorageSync(key: string): void;
  getWindowInfo?: () => {
    windowWidth: number;
    windowHeight: number;
    safeArea?: { top: number; right: number; bottom: number; left: number };
  };
  vibrateShort?: (opts: { type: 'light' | 'medium' | 'heavy' }) => void;
  setUserCloudStorage?: (opts: { KVDataList: Array<{ key: string; value: string }> }) => void;
};

export const wechatPlatform: PlatformAdapter = {
  name: 'wechat',
  getStorage(key: string): string | null {
    try {
      const v = wx?.getStorageSync(key);
      return v ? String(v) : null;
    } catch {
      return null;
    }
  },
  setStorage(key: string, value: string): void {
    try {
      wx?.setStorageSync(key, value);
    } catch {
      // ignore
    }
  },
  removeStorage(key: string): void {
    try {
      wx?.removeStorageSync(key);
    } catch {
      // ignore
    }
  },
  getSafeArea(): SafeAreaInsets {
    try {
      const info = wx?.getWindowInfo?.();
      if (info?.safeArea) {
        return {
          top: Math.max(0, info.safeArea.top),
          left: Math.max(0, info.safeArea.left),
          right: Math.max(0, info.windowWidth - info.safeArea.right),
          bottom: Math.max(0, info.windowHeight - info.safeArea.bottom),
        };
      }
    } catch {
      // ignore
    }
    return { top: 0, right: 0, bottom: 0, left: 0 };
  },
  vibrateLight(): void {
    try {
      wx?.vibrateShort?.({ type: 'light' });
    } catch {
      // ignore
    }
  },
  submitScore(board, value): void {
    try {
      wx?.setUserCloudStorage?.({
        KVDataList: [{ key: `toushai_${board}`, value: String(value) }],
      });
    } catch {
      // ignore
    }
  },
  isAdReady(): boolean {
    return false;
  },
  async showRewardedAd(): Promise<boolean> {
    return false;
  },
};
