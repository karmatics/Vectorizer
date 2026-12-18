class VectorizerWorker {

  static SCRIPTS = [
      '../core/VectorizerOptions.js',
      '../util/MinHeap.js',
      '../util/UnionFind.js',
      '../color/ColorConverter.js',
      '../data/LabImage.js',
      '../data/LabelMap.js',
      '../data/RegionGraph.js',
      '../data/MergeTree.js',
      '../data/ChainGraph.js',
      '../prep/Upscaler.js',
      '../prep/KuwaharaFilter.js',
      '../segment/WatershedSegmenter.js',
      '../segment/RegionGraphBuilder.js',
      '../segment/RegionMerger.js',
      '../trace/StrokeSkeletonizer.js',
      '../trace/SkeletonTracer.js',
      '../trace/BoundaryTracer.js',
      '../trace/ChainSmoother.js',
      '../trace/CornerDetector.js',
      '../trace/BezierFitter.js',
      '../trace/ChainFitter.js',
      '../trace/OutlineAssembler.js',
      '../output/SvgWriter.js',
      '../core/VectorizerPipeline.js'
    ];
  constructor(scope) {
    this.scope = scope;
    this.pipeline = new globalThis.VectorizerPipeline();
    this.latestId = 0;
  }

  static attach(scope) {
    if (typeof scope.importScripts === 'function') {
      scope.importScripts.apply(scope, VectorizerWorker.SCRIPTS);
    }
    const inst = new VectorizerWorker(scope);
    scope.onmessage = (ev) => inst.handleMessage(ev && ev.data ? ev.data : ev);
    return inst;
  }

  handleMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    const id = msg.id | 0;
    if (id > this.latestId) this.latestId = id;

    try {
      if (msg.type === 'clear') {
        this.pipeline.clearCache();
        this.scope.postMessage({ id, type: 'cleared' });
        return;
      }

      const onProgress = (info) => {
        if (id !== this.latestId) return;
        this.scope.postMessage({ id, type: 'progress', ...info });
      };
      const shouldCancel = () => id !== this.latestId;

      let res = null;
      if (msg.type === 'run') {
        const data = new Uint8ClampedArray(msg.buffer);
        const imageData = { width: msg.width, height: msg.height, data };
        res = this.pipeline.run(imageData, msg.options || null, onProgress, shouldCancel);
      } else if (msg.type === 'update') {
        res = this.pipeline.rerun(msg.options || null, onProgress, shouldCancel);
      } else {
        return;
      }

      if (res && !res.cancelled && id === this.latestId) {
        this.scope.postMessage({ id, type: 'result', svg: res.svg, stats: res.stats });
      }
    } catch (err) {
      this.scope.postMessage({
        id,
        type: 'error',
        message: (err && err.message) ? err.message : String(err),
        stack: err && err.stack ? err.stack : ''
      });
    }
  }
}

globalThis.VectorizerWorker = VectorizerWorker;
if (typeof module !== 'undefined' && module.exports) module.exports = VectorizerWorker;
if (typeof self !== 'undefined' && typeof importScripts === 'function' && typeof document === 'undefined') {
  VectorizerWorker.attach(self);
}