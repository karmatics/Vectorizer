class VectorizerClient {
  constructor(opts = {}) {
    this.workerUrl = opts.workerUrl || 'js/core/VectorizerWorker.js';
    this.useWorker = opts.useWorker !== false && typeof Worker !== 'undefined';
    this._worker = null;
    this._fallbackPipeline = null;
    this._reqId = 0;
    this._latestId = 0;
    this._pending = new Map();
  }

  _ensureWorker() {
    if (!this.useWorker) return null;
    if (this._worker) return this._worker;
    try {
      const w = new Worker(this.workerUrl);
      w.onmessage = (ev) => this._onWorkerMessage(ev.data);
      w.onerror = (err) => this._onWorkerError(err);
      this._worker = w;
      return w;
    } catch (_) {
      this.useWorker = false;
      return null;
    }
  }

  _ensureFallback() {
    if (!this._fallbackPipeline) {
      this._fallbackPipeline = new globalThis.VectorizerPipeline();
    }
    return this._fallbackPipeline;
  }

  vectorize(imageData, options = null, onProgress = null) {
    const id = ++this._reqId;
    this._latestId = id;
    const worker = this._ensureWorker();

    if (!worker) {
      return Promise.resolve().then(() => {
        const pipe = this._ensureFallback();
        const res = pipe.run(imageData, options, onProgress, () => id !== this._latestId);
        return { svg: res.svg, stats: res.stats, stale: Boolean(res.cancelled || id !== this._latestId) };
      });
    }

    const copy = new Uint8ClampedArray(imageData.data);
    return new Promise((resolve, reject) => {
      this._pending.set(id, { resolve, reject, onProgress });
      worker.postMessage(
        { id, type: 'run', width: imageData.width, height: imageData.height, buffer: copy.buffer, options },
        [copy.buffer]
      );
    });
  }

  update(options = null, onProgress = null) {
    const id = ++this._reqId;
    this._latestId = id;
    const worker = this._ensureWorker();

    if (!worker) {
      return Promise.resolve().then(() => {
        const pipe = this._ensureFallback();
        const res = pipe.rerun(options, onProgress, () => id !== this._latestId);
        return { svg: res.svg, stats: res.stats, stale: Boolean(res.cancelled || id !== this._latestId) };
      });
    }

    return new Promise((resolve, reject) => {
      this._pending.set(id, { resolve, reject, onProgress });
      worker.postMessage({ id, type: 'update', options });
    });
  }

  clear() {
    if (this._worker) {
      this._worker.postMessage({ id: ++this._reqId, type: 'clear' });
    }
    if (this._fallbackPipeline) {
      this._fallbackPipeline.clearCache();
    }
  }

  dispose() {
    if (this._worker) {
      this._worker.terminate();
      this._worker = null;
    }
    for (const [, p] of this._pending) {
      p.reject(new Error('VectorizerClient disposed'));
    }
    this._pending.clear();
  }

  _onWorkerMessage(msg) {
    if (!msg) return;
    const entry = this._pending.get(msg.id);
    if (!entry) return;

    if (msg.type === 'progress') {
      if (msg.id === this._latestId && entry.onProgress) {
        entry.onProgress(msg);
      }
      return;
    }

    this._pending.delete(msg.id);
    if (msg.type === 'error') {
      entry.reject(new Error(msg.message || 'Worker error'));
      return;
    }
    if (msg.type === 'result') {
      entry.resolve({
        svg: msg.svg,
        stats: msg.stats,
        stale: msg.id !== this._latestId
      });
    }
  }

  _onWorkerError(err) {
    const msg = (err && err.message) ? err.message : 'Worker runtime failure';
    for (const [, p] of this._pending) {
      p.reject(new Error(msg));
    }
    this._pending.clear();
    if (this._worker) {
      this._worker.terminate();
      this._worker = null;
    }
    this.useWorker = false;
  }
}

globalThis.VectorizerClient = VectorizerClient;
if (typeof module !== 'undefined' && module.exports) module.exports = VectorizerClient;