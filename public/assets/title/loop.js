// 视频完整预下载至内存后再起播。MSE 预追加两轮无感循环；不支持时走本地 Blob 原生循环。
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
    const stream = new AbortController();
    const options = { signal: stream.signal };
    const chunks = [];
    let buffer, loop, timer, blobUrl, fallback = false, appended = 0;
    const stop = () => {
      clearTimeout(timer);
      stream.abort();
      if (blobUrl) { URL.revokeObjectURL(blobUrl); blobUrl = ''; }
      video.hidden = true;
      video.style.visibility = 'hidden';
      video.dispatchEvent(new Event('coverfailed'));
      finish();
    };
    const decoded = () => {
      clearTimeout(timer);
      finish();
    };
    const watchdog = () => {
      clearTimeout(timer);
      timer = setTimeout(stop, 12000);
    };
    const nativeLoop = () => {
      if (fallback) return;
      fallback = true;
      clearTimeout(timer);
      if (!loop) { stop(); return; }
      report('video', 0.96);
      timer = setTimeout(stop, 6000);
      video.loop = true;
      video.onerror = stop;
      const onReady = () => { if (video.readyState >= 2) decoded(); };
      video.onloadeddata = onReady;
      video.oncanplay = onReady;
      blobUrl = URL.createObjectURL(new Blob([loop], { type: 'video/mp4' }));
      video.src = blobUrl;
      if (video.dataset.active) void video.play().catch(() => {});
    };
    const pump = () => {
      if (!buffer || buffer.updating || !loop || stream.signal.aborted) return;
      try {
        const ranges = buffer.buffered;
        const end = ranges.length ? ranges.end(ranges.length - 1) : 0;
        const now = video.currentTime;
        if (appended < 2) {
          buffer.appendBuffer(loop);
          appended++;
          report('video', appended === 1 ? 0.96 : 0.98);
          return;
        }
        if (stages.video < 1 && video.readyState >= 2) decoded();
        if (ranges.length) {
          if (now - ranges.start(0) > 24) buffer.remove(0, now - 10);
          else if (end - now < 5.5) buffer.appendBuffer(loop);
        }
      } catch { nativeLoop(); }
    };

    try {
      watchdog();
      const res = await fetch(url, { ...options, priority: 'high' });
      if (!res.ok) throw Error('cover ' + res.status);
      const total = Number(res.headers.get('content-length')) || 856202;
      if (res.body && window.ReadableStream) {
        const reader = res.body.getReader();
        let received = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          watchdog();
          chunks.push(value);
          received += value.byteLength;
          report('video', Math.min(0.94, (received / total) * 0.94));
        }
        loop = await new Blob(chunks).arrayBuffer();
        chunks.length = 0;
      } else {
        loop = await res.arrayBuffer();
        report('video', 0.94);
      }
    } catch {
      if (!stream.signal.aborted) stop();
      return;
    }

    report('video', 0.94);
    video.preload = 'auto';
    if (!window.MediaSource?.isTypeSupported(codec)) {
      nativeLoop();
      return;
    }
    clearTimeout(timer);
    timer = setTimeout(nativeLoop, 6000);
    const media = new MediaSource();
    video.addEventListener('error', nativeLoop, options);
    video.addEventListener('loadeddata', pump, options);
    video.addEventListener('canplay', pump, options);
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
  };
  if (!title) finish();
  window.openingPlayer = { report, ready, downloaded: title ? prepare() : Promise.resolve() };
})();
