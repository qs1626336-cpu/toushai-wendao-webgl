import type { PlatformAdapter } from './types';
import { webPlatform } from './web';
import { wechatPlatform } from './wechat';

export type { PlatformAdapter, SafeAreaInsets } from './types';

function detectPlatform(): PlatformAdapter {
  const g = globalThis as { wx?: { getSystemInfoSync?: unknown } };
  if (typeof g.wx !== 'undefined' && typeof g.wx.getSystemInfoSync === 'function') {
    return wechatPlatform;
  }
  return webPlatform;
}

export const platform: PlatformAdapter = detectPlatform();
