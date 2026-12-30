// 视频由浏览器独立合成。起播前留足缓存，下载结束后复用分片，循环不回跳。
(() => {
  const video = document.getElementById('cover');
  const percent = document.getElementById('bootPercent');
  const stages = { video: 0, engine: 0, title: 0 };
  const report = (key, value) => {
    if (stages[key] >= value) return;
    stages[key] = value;
    const { video, engine, title } = stages;
    percent.textContent = Math.floor(video * 65 + engine * 20 + title * 14) + '%';
  };
  const title = ['', 'title', 'title_menu', 'title_ach'].includes(new URLSearchParams(location.search).get('qa') || '');
  let resolveReady;
  const ready = new Promise(resolve => { resolveReady = resolve; });
  const finish = () => { report('video', 1); resolveReady(); };
  const prepare = async () => {
    const url = './assets/title/cover.mp4?v=186';
    const codec = 'video/mp4; codecs="avc1.640028"';
    const started = performance.now();
    const stream = new AbortController();
    const options = { signal: stream.signal };
    const chunks = [], queue = [];
    let buffer, loop, timer, fallback = false;
    const stop = () => {
      clearTimeout(timer);
      stream.abort();
      video.hidden = true;
      video.style.visibility = 'hidden';
      video.dispatchEvent(new Event('coverfailed'));
      finish();
    };
    const decoded = () => {
      clearTimeout(timer);
      finish();
    };
    const nativeLoop = () => {
      if (fallback) return;
      fallback = true;
      stream.abort();
      queue.length = 0;
      clearTimeout(timer);
      timer = setTimeout(stop, 5000);
      video.loop = true;
      video.onerror = stop;
      video.onloadeddata = decoded;
      video.src = loop ? URL.createObjectURL(new Blob([loop], { type: 'video/mp4' })) : url;
      if (video.dataset.active) void video.play().catch(() => {});
    };
    const pump = () => {
      if (!buffer || buffer.updating || stream.signal.aborted) return;
      try {
        const ranges = buffer.buffered;
        const end = ranges.length ? ranges.end(ranges.length - 1) : 0;
        // 根据下载吞吐保留约 2 至 3.2 秒余量，弱网下先缓冲大半轮。
        if (stages.video < 1) {
          const seconds = (performance.now() - started) / 1000;
          const target = seconds > 2.8 ? 3.2 : 2.1;
          report('video', Math.min(0.98, end / target));
          if (video.readyState >= 2 && end >= target) decoded();
        }
        if (queue.length) buffer.appendBuffer(queue.shift());
        else if (loop && ranges.length) {
          const now = video.currentTime;
          if (now - ranges.start(0) > 24) buffer.remove(0, now - 10);
          else if (end - now < 4) buffer.appendBuffer(loop);
        }
      } catch { nativeLoop(); }
    };
    video.preload = 'auto';
    if (!window.MediaSource?.isTypeSupported(codec) || !window.ReadableStream) {
      nativeLoop();
      return;
    }
    const media = new MediaSource();
    video.addEventListener('error', nativeLoop, options);
    video.addEventListener('loadeddata', pump, options);
    video.addEventListener('timeupdate', pump, options);
    media.addEventListener('sourceopen', () => {
      URL.revokeObjectURL(video.src);
      try {
        buffer = media.addSourceBuffer(codec);
        buffer.mode = 'sequence';
        buffer.addEventListener('updateend', pump, options);
        buffer.addEventListener('error', nativeLoop, options);
        pump();
      } catch { nativeLoop(); }
    }, { once: true, ...options });
    video.src = URL.createObjectURL(media);
    const watchdog = () => {
      clearTimeout(timer);
      timer = setTimeout(stop, 8000);
    };
    try {
      watchdog();
      const res = await fetch(url, { ...options, priority: 'high' });
      if (!res.ok || !res.body) throw Error('cover ' + res.status);
      const reader = res.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        watchdog();
        chunks.push(value);
        queue.push(value);
        pump();
      }
      loop = await new Blob(chunks).arrayBuffer();
      chunks.length = 0;
      if (stages.video === 1) clearTimeout(timer);
      pump();
    } catch { if (!stream.signal.aborted) stop(); }
  };
  if (!title) finish();
  window.openingPlayer = { report, ready, downloaded: title ? prepare() : Promise.resolve() };
})();
