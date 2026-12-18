class VectorizerPipeline {
  constructor(options = null) {
    this.options = globalThis.VectorizerOptions.merge(null, options);
    this._input = null;
    this._cache = [];
    this._keys = [];
    this._lastTimings = {};
  }

  run(imageData, optionsOverride = null, onProgress = null, shouldCancel = null) {
    if (!imageData || !imageData.data || !imageData.width || !imageData.height) {
      throw new Error('[VectorizerPipeline] run() requires valid ImageData { width, height, data }.');
    }
    const inputChanged = this._input !== imageData;
    this._input = imageData;
    const nextOpts = globalThis.VectorizerOptions.merge(this.options, optionsOverride);
    const startIdx = inputChanged ? 0 : this._firstDirtyStage(nextOpts);
    this.options = nextOpts;
    return this._runFrom(startIdx, onProgress, shouldCancel);
  }

  rerun(optionsOverride = null, onProgress = null, shouldCancel = null) {
    if (!this._input) {
      throw new Error('[VectorizerPipeline] rerun() called before run() has cached an input image.');
    }
    const nextOpts = globalThis.VectorizerOptions.merge(this.options, optionsOverride);
    const startIdx = this._firstDirtyStage(nextOpts);
    this.options = nextOpts;
    return this._runFrom(startIdx, onProgress, shouldCancel);
  }

  clearCache() {
    this._cache = [];
    this._keys = [];
    this._lastTimings = {};
  }

  _stages() {
        return [
          {
            name: 'prepare',
            optionPaths: ['scale', 'maxWorkingPixels', 'background'],
            fn: (opt) => {
              const origW = this._input.width;
              const origH = this._input.height;
              const baseLab = globalThis.ColorConverter.fromImageData(this._input, opt.background);
              const scale = globalThis.Upscaler.fitScale(origW, origH, opt.scale, opt.maxWorkingPixels);
              const lab = globalThis.Upscaler.run(baseLab, scale);
              const scaleX = lab.width / origW;
              const scaleY = lab.height / origH;
              return { lab, origW, origH, scale, scaleX, scaleY };
            }
          },
          {
            name: 'smooth',
            optionPaths: ['smooth.*'],
            fn: (opt) => {
              const prep = this._cache[0];
              return globalThis.KuwaharaFilter.run(prep.lab, opt.smooth);
            }
          },
          {
            name: 'segment',
            optionPaths: ['segment.*'],
            fn: (opt) => {
              const smoothLab = this._cache[1];
              return globalThis.WatershedSegmenter.run(smoothLab, opt.segment);
            }
          },
          {
            name: 'graph',
            optionPaths: [],
            fn: () => {
              const smoothLab = this._cache[1];
              const leafMap = this._cache[2];
              return globalThis.RegionGraphBuilder.run(leafMap, smoothLab);
            }
          },
          {
            name: 'tree',
            optionPaths: ['merge.*'],
            fn: (opt) => {
              const prep = this._cache[0];
              const graphCopy = VectorizerPipeline._cloneRegionGraph(this._cache[3]);
              return globalThis.RegionMerger.run(graphCopy, opt.merge, prep.scale);
            }
          },
          {
            name: 'cut',
            optionPaths: ['detail'],
            fn: (opt) => {
              const prep = this._cache[0];
              const leafMap = this._cache[2];
              const tree = this._cache[4];
              const threshold = globalThis.VectorizerOptions.thresholdFromDetail(opt.detail);
              const labelMap = tree.cut(threshold, leafMap);
              const colors = labelMap.computeColors(prep.lab);
              return { labelMap, colors, threshold };
            }
          },
          {
            name: 'trace',
            optionPaths: ['trace.mode', 'trace.maxStrokeWidth'],
            fn: (opt) => {
              const prep = this._cache[0];
              const cutRes = this._cache[5];
              const mode = (opt.trace && opt.trace.mode) || 'filled';
              if (mode === 'filled') {
                return globalThis.BoundaryTracer.run(cutRes.labelMap);
              }

              const analysis = globalThis.StrokeSkeletonizer.analyzeRegions(cutRes.labelMap, cutRes.colors, {
                mode,
                maxStrokeWidth: opt.trace.maxStrokeWidth,
                scale: prep.scale
              });

              const skeletons = [];
              for (let r = 0; r < cutRes.labelMap.count; r++) {
                if (analysis.kinds[r] === 'stroke') {
                  skeletons.push(globalThis.StrokeSkeletonizer.extractSkeleton(cutRes.labelMap, r, analysis.stats[r]));
                }
              }
              const strokeChains = globalThis.SkeletonTracer.run(skeletons);

              if (mode === 'centerline') {
                return new globalThis.ChainGraph(
                  cutRes.labelMap.width,
                  cutRes.labelMap.height,
                  [],
                  [],
                  new Map(),
                  strokeChains,
                  analysis
                );
              }

              const cg = globalThis.BoundaryTracer.run(cutRes.labelMap);
              cg.strokeChains = strokeChains;
              cg.analysis = analysis;
              return cg;
            }
          },
          {
            name: 'fit',
            optionPaths: ['trace.*'],
            fn: (opt) => {
              const chainGraph = this._cache[6];
              return globalThis.ChainFitter.run(chainGraph, opt.trace);
            }
          },
          {
            name: 'assemble',
            optionPaths: [],
            fn: () => {
              const cutRes = this._cache[5];
              const chainGraph = this._cache[6];
              const fitted = this._cache[7];
              return globalThis.OutlineAssembler.run(chainGraph, fitted, cutRes.colors);
            }
          },
          {
            name: 'write',
            optionPaths: ['output.*'],
            fn: (opt) => {
              const prep = this._cache[0];
              const cutRes = this._cache[5];
              const chainGraph = this._cache[6];
              const shapes = this._cache[8];

              let backgroundColor = opt.background;
              const bgIdx = chainGraph.analysis ? chainGraph.analysis.bgRegion : -1;
              if (bgIdx >= 0 && bgIdx < cutRes.colors.L.length) {
                backgroundColor = globalThis.ColorConverter.oklabToHex(
                  cutRes.colors.L[bgIdx],
                  cutRes.colors.a[bgIdx],
                  cutRes.colors.b[bgIdx]
                );
              }

              return globalThis.SvgWriter.run(shapes, {
                width: prep.origW,
                height: prep.origH,
                scale: prep.scale,
                scaleX: prep.scaleX,
                scaleY: prep.scaleY,
                precision: opt.output.precision,
                seamStroke: opt.output.seamStroke,
                backgroundRect: opt.output.backgroundRect,
                backgroundColor
              });
            }
          }
        ];
      }
  _firstDirtyStage(newOptions) {
    const stages = this._stages();
    const Opt = globalThis.VectorizerOptions;
    for (let i = 0; i < stages.length; i++) {
      if (this._cache[i] === undefined) return i;
      const key = Opt.stageKey(newOptions, stages[i].optionPaths);
      if (this._keys[i] !== key) return i;
    }
    return stages.length;
  }

  _runFrom(startIdx, onProgress, shouldCancel) {
        const stages = this._stages();
        const Opt = globalThis.VectorizerOptions;
        const now = typeof performance !== 'undefined' && performance.now ? () => performance.now() : () => Date.now();
        const tStartAll = now();
        const timings = Object.assign({}, this._lastTimings);

        const keep = Math.min(startIdx, stages.length);
        if (this._cache.length > keep) this._cache.length = keep;
        if (this._keys.length > keep) this._keys.length = keep;

        for (let i = startIdx; i < stages.length; i++) {
          if (shouldCancel && shouldCancel()) {
            return { cancelled: true, svg: null, stats: null };
          }
          const st = stages[i];
          if (onProgress) {
            onProgress({ stage: st.name, index: i, total: stages.length, fraction: i / stages.length });
          }
          const t0 = now();
          this._cache[i] = st.fn(this.options);
          this._keys[i] = Opt.stageKey(this.options, st.optionPaths);
          timings[st.name] = Number((now() - t0).toFixed(2));
        }

        this._lastTimings = timings;
        if (onProgress) {
          onProgress({ stage: 'done', index: stages.length, total: stages.length, fraction: 1 });
        }

        const prep = this._cache[0];
        const leafMap = this._cache[2];
        const cutRes = this._cache[5];
        const chainGraph = this._cache[6];
        const writeRes = this._cache[9];

        return {
          cancelled: false,
          svg: writeRes.svg,
          stats: {
            width: prep.origW,
            height: prep.origH,
            workingWidth: prep.lab.width,
            workingHeight: prep.lab.height,
            scale: prep.scale,
            leafRegionCount: leafMap.count,
            regionCount: cutRes.labelMap.count,
            chainCount: chainGraph.chains.length + (chainGraph.strokeChains ? chainGraph.strokeChains.length : 0),
            strokeChainCount: chainGraph.strokeChains ? chainGraph.strokeChains.length : 0,
            junctionCount: chainGraph.junctions.length,
            pathCount: writeRes.pathCount,
            segmentCount: writeRes.segmentCount,
            svgBytes: writeRes.svg.length,
            firstStageRun: startIdx < stages.length ? stages[startIdx].name : 'cached',
            totalMs: Number((now() - tStartAll).toFixed(2)),
            timings
          }
        };
      }
  static _cloneRegionGraph(src) {
    const g = new globalThis.RegionGraph(src.count);
    g.area.set(src.area);
    g.sumL.set(src.sumL);
    g.sumA.set(src.sumA);
    g.sumB.set(src.sumB);
    g.alive.set(src.alive);
    g.version.set(src.version);
    g.nodeId.set(src.nodeId);
    for (let i = 0; i < src.count; i++) {
      g.adj[i] = new Map(src.adj[i]);
    }
    return g;
  }
}

globalThis.VectorizerPipeline = VectorizerPipeline;
if (typeof module !== 'undefined' && module.exports) module.exports = VectorizerPipeline;