// 让视频时间轴连续向前。复用首次下载的分片，提前排入下一轮，避免原生 loop 的回跳寻道。
(() => {
  const video = document.getElementById('cover');
  if (!video || !video.dataset.url) return;
  const url = video.dataset.url;
  const startedAt = performance.now();
  // 在首帧可解码和可以连续播放之间留出余量，慢网时多攒一些分片。
  const begin = () => {
    delete video.dataset.buffering;
    if (!video.dataset.inactive) video.play().catch(() => {});
  };
  const codec = 'video/mp4; codecs="avc1.64001f"';
  const nativeLoop = () => {
    video.src = url;
    video.loop = true;
    begin();
  };
  if (!window.MediaSource?.isTypeSupported(codec) || !window.ReadableStream) {
    nativeLoop();
    return;
  }

  video.dataset.buffering = '1';
  const media = new MediaSource();
  const objectUrl = URL.createObjectURL(media);
  const controller = new AbortController();
  let queued = [], loop, buffer;
  function fallback() {
    if (controller.signal.aborted) return;
    controller.abort();
    queued = [];
    loop = null;
    URL.revokeObjectURL(objectUrl);
    nativeLoop();
  }
  function pump() {
    if (!buffer || buffer.updating || controller.signal.aborted) return;
    try {
      if (video.dataset.buffering && buffer.buffered.length) {
        const buffered = buffer.buffered.end(0);
        const target = performance.now() - startedAt > 600 ? 1.5 : 0.74;
        if (buffered >= target || loop) begin();
      }
      if (queued.length) {
        buffer.appendBuffer(queued.shift());
      } else if (loop && buffer.buffered.length) {
        const ranges = buffer.buffered;
        const now = video.currentTime;
        if (now - ranges.start(0) > 24) buffer.remove(0, now - 10);
        else if (ranges.end(ranges.length - 1) - now < 4) buffer.appendBuffer(loop);
      }
    } catch { fallback(); }
  }
  const options = { signal: controller.signal };
  video.addEventListener('error', fallback, options);
  video.addEventListener('timeupdate', pump, options);
  media.addEventListener('sourceopen', async () => {
    URL.revokeObjectURL(objectUrl);
    try {
      buffer = media.addSourceBuffer(codec);
      buffer.mode = 'sequence';
      buffer.addEventListener('updateend', pump, options);
      buffer.addEventListener('error', fallback, options);
      const response = await fetch(url, { ...options, priority: 'high' });
      if (!response.ok || !response.body) throw new Error('No stream');
      const reader = response.body.getReader();
      const chunks = [];
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        queued.push(value);
        pump();
      }
      loop = await new Blob(chunks).arrayBuffer();
      pump();
    } catch { fallback(); }
  }, { once: true, ...options });
  video.src = objectUrl;
})();
