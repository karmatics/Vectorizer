class VectorizerClient {
  constructor(opts = {}) {
    this.workerUrl = opts.workerUrl || 'js/core/VectorizerWorker.js';
    this.useWorker = opts.useWorker !== false && typeof Worker !== 'undefined';
    this._worker = null;
    this._fallbackPipeline = null;
    this._fallbackHasInput = false;
    this._reqId = 0;
    this._epoch = 0;          // bumps on every new image; results from older epochs are flagged stale
    this._inflight = null;    // { id, type, epoch, waiters }
    this._queued = null;      // newest not-yet-started request; later requests overwrite it
    this._lastImageData = null;
    this._optionState = null; // cumulative options, lets the main-thread fallback rebuild after a worker crash
    this._disposed = false;
  }

  vectorize(imageData, options = null, onProgress = null) {
    if (this._disposed) return Promise.reject(new Error('VectorizerClient disposed'));
    this._epoch++;
    this._lastImageData = imageData;
    this._optionState = globalThis.VectorizerOptions.merge(this._optionState, options);
    return this._enqueue({ type: 'run', imageData, options, epoch: this._epoch }, onProgress);
  }

  update(options = null, onProgress = null) {
    if (this._disposed) return Promise.reject(new Error('VectorizerClient disposed'));
    if (!this._lastImageData) {
      return Promise.reject(new Error('VectorizerClient.update() called before vectorize()'));
    }
    this._optionState = globalThis.VectorizerOptions.merge(this._optionState, options);
    return this._enqueue({ type: 'update', options, epoch: this._epoch }, onProgress);
  }

  clear() {
    this._lastImageData = null;
    this._fallbackHasInput = false;
    if (this._worker) {
      this._worker.postMessage({ id: ++this._reqId, type: 'clear' });
    }
    if (this._fallbackPipeline) {
      this._fallbackPipeline.clearCache();
    }
  }

  dispose() {
    this._disposed = true;
    if (this._worker) {
      this._worker.terminate();
      this._worker = null;
    }
    if (this._inflight) {
      this._supersede(this._inflight.waiters);
      this._inflight = null;
    }
    if (this._queued) {
      this._supersede(this._queued.waiters);
      this._queued = null;
    }
    this._lastImageData = null;
  }

  _ensureWorker() {
    if (!this.useWorker || this._disposed) return null;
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

  // One request runs at a time. While it runs, only the newest follow-up is kept; every request it
  // replaces resolves immediately as stale. A worker cannot see new messages mid-run, so this is
  // what stops a fast slider drag from queueing dozens of full recomputes.
  _enqueue(req, onProgress) {
    return new Promise((resolve, reject) => {
      const waiter = { resolve, reject, onProgress };
      if (!this._inflight) {
        this._start(req, [waiter]);
        return;
      }
      this._coalesce(req, waiter);
    });
  }

  _coalesce(req, waiter) {
    const q = this._queued;
    if (!q) {
      this._queued = { type: req.type, imageData: req.imageData, options: req.options, epoch: req.epoch, waiters: [waiter] };
      return;
    }
    this._supersede(q.waiters);
    if (req.type === 'run') {
      this._queued = { type: 'run', imageData: req.imageData, options: req.options, epoch: req.epoch, waiters: [waiter] };
      return;
    }
    // An update patch folds into whatever is already queued (a run or an older update)
    const VO = globalThis.VectorizerOptions;
    q.options = VO._deepMerge(VO._clone(q.options || {}), VO._clone(req.options || {}));
    q.epoch = req.epoch;
    q.waiters = [waiter];
  }

  _supersede(waiters) {
    for (const w of waiters) {
      w.resolve({ svg: null, stats: null, stale: true });
    }
  }

  _start(req, waiters) {
    const id = ++this._reqId;
    this._inflight = { id, type: req.type, epoch: req.epoch, waiters };
    const worker = this._ensureWorker();
    if (worker) this._postToWorker(worker, id, req);
    else this._runFallback(id, req);
  }

  _postToWorker(worker, id, req) {
    if (req.type === 'run') {
      const src = req.imageData;
      const copy = new Uint8ClampedArray(src.data);
      worker.postMessage(
        { id, type: 'run', width: src.width, height: src.height, buffer: copy.buffer, options: req.options },
        [copy.buffer]
      );
    } else {
      worker.postMessage({ id, type: 'update', options: req.options });
    }
  }

  _runFallback(id, req) {
    Promise.resolve().then(() => {
      const cur = this._inflight;
      if (!cur || cur.id !== id) return;
      const onProgress = (p) => this._forwardProgress(cur, p);
      try {
        const pipe = this._ensureFallback();
        let res;
        if (req.type === 'run') {
          res = pipe.run(req.imageData, req.options, onProgress, null);
          this._fallbackHasInput = true;
        } else if (!this._fallbackHasInput) {
          // update arrived but only the (now dead) worker ever saw the image: rebuild from cached state
          res = pipe.run(this._lastImageData, this._optionState, onProgress, null);
          this._fallbackHasInput = true;
        } else {
          res = pipe.rerun(req.options, onProgress, null);
        }
        this._settle(cur, null, res);
      } catch (err) {
        this._settle(cur, err, null);
      }
    });
  }

  _settle(cur, err, res) {
    if (this._inflight !== cur) return;
    this._inflight = null;
    const stale = cur.epoch !== this._epoch;
    for (const w of cur.waiters) {
      if (err) w.reject(err);
      else w.resolve({ svg: res.svg, stats: res.stats, stale });
    }
    this._drain();
  }

  _drain() {
    if (this._inflight || !this._queued) return;
    const q = this._queued;
    this._queued = null;
    this._start(q, q.waiters);
  }

  _forwardProgress(cur, info) {
    for (const w of cur.waiters) {
      if (w.onProgress) w.onProgress(info);
    }
  }

  _onWorkerMessage(msg) {
    const cur = this._inflight;
    if (!msg || !cur || msg.id !== cur.id) return;
    if (msg.type === 'progress') {
      this._forwardProgress(cur, msg);
      return;
    }
    if (msg.type === 'error') {
      this._settle(cur, new Error(msg.message || 'Worker error'), null);
      return;
    }
    if (msg.type === 'result') {
      this._settle(cur, null, { svg: msg.svg, stats: msg.stats });
    }
  }

  _onWorkerError(err) {
    const msg = (err && err.message) ? err.message : 'Worker runtime failure';
    if (this._worker) {
      this._worker.terminate();
      this._worker = null;
    }
    this.useWorker = false;
    this._fallbackHasInput = false;

    const cur = this._inflight;
    if (!cur) {
      this._drain();
      return;
    }
    if (!this._lastImageData) {
      this._settle(cur, new Error(msg), null);
      return;
    }
    // Retry the lost request on the main thread, rebuilt from the cached image + cumulative options
    const retry = { type: 'run', imageData: this._lastImageData, options: this._optionState, epoch: cur.epoch };
    const id = ++this._reqId;
    this._inflight = { id, type: 'run', epoch: cur.epoch, waiters: cur.waiters };
    this._runFallback(id, retry);
  }
}

globalThis.VectorizerClient = VectorizerClient;
if (typeof module !== 'undefined' && module.exports) module.exports = VectorizerClient;