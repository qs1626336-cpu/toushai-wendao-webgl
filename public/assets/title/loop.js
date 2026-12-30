// 让视频时间轴连续向前。复用首次下载的分片，提前排入下一轮，避免原生 loop 的回跳寻道。
(() => {
  const video = document.getElementById('cover');
  if (!video || !video.dataset.url) return;
  const url = video.dataset.url;
  const codec = 'video/mp4; codecs="avc1.64001f"';
  const play = () => {
    if (!video.dataset.inactive) video.play().catch(() => {});
  };
  const nativeLoop = () => {
    video.src = url;
    video.loop = true;
    play();
  };
  if (!window.MediaSource?.isTypeSupported(codec) || !window.ReadableStream) {
    nativeLoop();
    return;
  }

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
      const response = await fetch(url, options);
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
  play();
})();
