// 视频全端兼容预缓冲：支持 MSE 时全量入内存并预追加两轮循环；不支持 MSE（如 iPhone Safari）直走原生 HTTP 缓冲循环，绝不使用 blob URL。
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
  let settled = false;
  const finish = () => {
    if (settled) return;
    settled = true;
    report('video', 1);
    resolveReady();
  };
  const prepare = async () => {
    const url = './assets/title/cover.mp4?v=186';
    const codec = 'video/mp4; codecs="avc1.640028"';
    const stream = new AbortController();
    const options = { signal: stream.signal };
    const chunks = [];
    let buffer, loop, timer, softTimer, fallback = false, appended = 0, playKicked = false;

    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.preload = 'auto';

    const clearTimers = () => {
      clearTimeout(timer);
      clearTimeout(softTimer);
    };
    const stop = () => {
      clearTimers();
      stream.abort();
      video.hidden = true;
      video.style.visibility = 'hidden';
      video.dispatchEvent(new Event('coverfailed'));
      finish();
    };
    const decoded = () => {
      clearTimers();
      finish();
    };
    const watchdog = () => {
      clearTimeout(timer);
      timer = setTimeout(nativeLoop, 12000);
    };
    const kickPlay = () => {
      if (playKicked) return;
      playKicked = true;
      video.muted = true;
      void video.play().catch(() => {});
    };

    const nativeLoop = () => {
      if (fallback) return;
      fallback = true;
      clearTimers();
      stream.abort();
      buffer = null;
      playKicked = false;

      const nativeCtrl = new AbortController();
      const nativeOpts = { signal: nativeCtrl.signal };
      const doneNative = () => {
        clearTimers();
        nativeCtrl.abort();
        finish();
      };
      const checkBuffered = () => {
        if (settled) return;
        const ranges = video.buffered;
        const end = ranges.length ? ranges.end(ranges.length - 1) : 0;
        if (end > 0) report('video', Math.min(0.95, Math.max(stages.video, (end / 3.6) * 0.95)));
        if (video.readyState >= 2) {
          kickPlay();
          if (!softTimer) {
            softTimer = setTimeout(doneNative, 2200);
          }
          if (video.readyState >= 4 || (video.readyState >= 3 && end >= 3.2)) {
            doneNative();
          }
        }
      };

      video.loop = true;
      video.autoplay = true;
      video.preload = 'auto';
      video.addEventListener('error', () => {
        nativeCtrl.abort();
        stop();
      }, { once: true, ...nativeOpts });
      video.addEventListener('progress', checkBuffered, nativeOpts);
      video.addEventListener('loadeddata', checkBuffered, nativeOpts);
      video.addEventListener('canplay', checkBuffered, nativeOpts);
      video.addEventListener('canplaythrough', doneNative, { once: true, ...nativeOpts });
      video.addEventListener('playing', checkBuffered, nativeOpts);
      video.addEventListener('timeupdate', checkBuffered, nativeOpts);

      // 超时仅放行进入画面、绝不隐藏 video（避免低电量模式或自动播放拦截时永久锁死静态图）
      timer = setTimeout(doneNative, 5000);
      video.src = url;
      video.load();
      kickPlay();
    };

    if (!window.MediaSource?.isTypeSupported(codec) || !window.ReadableStream) {
      nativeLoop();
      return;
    }

    const pump = () => {
      if (!buffer || buffer.updating || !loop || stream.signal.aborted) return;
      try {
        const ranges = buffer.buffered;
        const end = ranges.length ? ranges.end(ranges.length - 1) : 0;
        const now = video.currentTime;
        if (appended === 0) {
          buffer.appendBuffer(loop);
          appended = 1;
          report('video', 0.94);
          return;
        }
        if (!playKicked && ranges.length) {
          video.autoplay = true;
          kickPlay();
        }
        if (!settled && (video.readyState >= 2 || (!video.paused && now > 0))) {
          decoded();
        }
        if (appended === 1) {
          buffer.appendBuffer(loop);
          appended = 2;
          report('video', 0.98);
          return;
        }
        if (ranges.length) {
          if (now - ranges.start(0) > 24) buffer.remove(0, now - 10);
          else if (end - now < 5.5) buffer.appendBuffer(loop);
        }
      } catch { nativeLoop(); }
    };

    try {
      watchdog();
      const res = await fetch(url, { ...options, priority: 'high' });
      if (!res.ok || !res.body) throw Error('cover ' + res.status);
      const total = Number(res.headers.get('content-length')) || 856202;
      const reader = res.body.getReader();
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        watchdog();
        chunks.push(value);
        received += value.byteLength;
        report('video', Math.min(0.88, (received / total) * 0.88));
      }
      loop = await new Blob(chunks).arrayBuffer();
      chunks.length = 0;
    } catch {
      if (!stream.signal.aborted) nativeLoop();
      return;
    }

    report('video', 0.9);
    clearTimeout(timer);
    timer = setTimeout(nativeLoop, 5000);
    const media = new MediaSource();
    video.addEventListener('error', nativeLoop, options);
    video.addEventListener('loadeddata', pump, options);
    video.addEventListener('canplay', pump, options);
    video.addEventListener('playing', pump, options);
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
