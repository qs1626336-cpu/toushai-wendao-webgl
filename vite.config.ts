import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

// 加载动画和播放器随 HTML 返回，首屏不依赖额外的图片或脚本请求。
export default defineConfig({
  base: './',
  plugins: [{
    name: 'inline-opening',
    transformIndexHtml(html) {
      const dice = ['金-5', '木-3', '水-1', '火-4', '土-2'].map((key, i) => {
        const png = readFileSync('public/assets/dice/' + key + '.png').toString('base64');
        return '<img alt="" style="--i:' + i + '" src="data:image/png;base64,' + png + '">';
      });
      return html.replace('<!-- opening-dice -->', dice.join(''))
        .replace('/* opening-player */', () => readFileSync('public/assets/title/loop.js', 'utf8'));
    },
  }],
  build: {
    target: 'es2020',
    outDir: 'dist',
    assetsInlineLimit: 4096,
    sourcemap: false,
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
});
