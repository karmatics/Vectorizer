class VectorizerOptions {

  static defaults() {
        return {
          scale: 2,
          maxWorkingPixels: 4000000,
          background: '#ffffff',
          smooth: { radius: 3, passes: 1 },
          segment: { markerGradient: 1.0, seedDeviation: 3.0 },
          merge: { minArea: 12, referenceArea: 1000, areaExponent: 0.6, maxDeltaE: 26 },
          detail: 0.5,
          trace: {
            mode: 'filled',
            maxStrokeWidth: 14,
            cornerWindow: 4,
            cornerAngle: 55,
            smoothIterations: 12,
            fitTolerance: 0.7
          },
          output: { precision: 1, seamStroke: 0.5, backgroundRect: true }
        };
      }
  static preset(name) {
      const base = VectorizerOptions.defaults();
      const key = String(name || '').toLowerCase();
      if (key === 'flat') {
        return VectorizerOptions.merge(base, {
          smooth: { radius: 2, passes: 0 },
          segment: { markerGradient: 0.6, seedDeviation: 2.5 },
          merge: { minArea: 8, referenceArea: 1000, areaExponent: 0.5, maxDeltaE: 26 },
          detail: 0.65,
          trace: { cornerWindow: 4, cornerAngle: 55, smoothIterations: 16, fitTolerance: 0.9 }
        });
      }
      if (key === 'photo') {
        return VectorizerOptions.merge(base, {
          smooth: { radius: 4, passes: 2 },
          segment: { markerGradient: 1.4, seedDeviation: 3.5 },
          merge: { minArea: 20, referenceArea: 1200, areaExponent: 0.6, maxDeltaE: 28 },
          detail: 0.45,
          trace: { cornerWindow: 5, cornerAngle: 60, smoothIterations: 14, fitTolerance: 0.85 }
        });
      }
      return base;
    }
  static merge(base, overrides) {
    const src = base ? VectorizerOptions._clone(base) : VectorizerOptions.defaults();
    let merged = src;
    if (overrides && typeof overrides === 'object') {
      if (overrides.preset) {
        merged = VectorizerOptions._deepMerge(merged, VectorizerOptions.preset(overrides.preset));
      }
      merged = VectorizerOptions._deepMerge(merged, overrides);
      delete merged.preset;
    }
    return VectorizerOptions._validate(merged);
  }

  static thresholdFromDetail(detail) {
    const d = VectorizerOptions._clamp(Number(detail), 0, 1, 0.5);
    const deltaE = 24 * Math.pow(1.5 / 24, d);
    return deltaE * deltaE;
  }

  static stageKey(options, paths) {
    const parts = [];
    const list = Array.isArray(paths) ? paths : [];
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      parts.push(p + '=' + JSON.stringify(VectorizerOptions._getPath(options, p)));
    }
    return parts.join('|');
  }

  static _validate(opt) {
        const clamp = VectorizerOptions._clamp;
        opt.scale = clamp(Number(opt.scale), 1, 4, 2);
        opt.maxWorkingPixels = Math.round(clamp(Number(opt.maxWorkingPixels), 10000, 32000000, 4000000));
        opt.background = typeof opt.background === 'string' && opt.background.trim() ? opt.background.trim() : '#ffffff';
        opt.detail = clamp(Number(opt.detail), 0, 1, 0.5);

        opt.smooth = opt.smooth || {};
        opt.smooth.radius = Math.round(clamp(Number(opt.smooth.radius), 1, 12, 3));
        opt.smooth.passes = Math.round(clamp(Number(opt.smooth.passes), 0, 6, 1));

        opt.segment = opt.segment || {};
        opt.segment.markerGradient = clamp(Number(opt.segment.markerGradient), 0, 50, 1.0);
        opt.segment.seedDeviation = clamp(Number(opt.segment.seedDeviation), 0, 50, 3.0);

        opt.merge = opt.merge || {};
        opt.merge.minArea = clamp(Number(opt.merge.minArea), 0, 100000, 12);
        opt.merge.referenceArea = clamp(Number(opt.merge.referenceArea), 1, 1000000, 1000);
        opt.merge.areaExponent = clamp(Number(opt.merge.areaExponent), 0, 3, 0.6);
        opt.merge.maxDeltaE = clamp(Number(opt.merge.maxDeltaE), 1, 150, 26);

        opt.trace = opt.trace || {};
        const m = String(opt.trace.mode || 'filled').toLowerCase();
        opt.trace.mode = (m === 'centerline' || m === 'hybrid' || m === 'filled') ? m : 'filled';
        opt.trace.maxStrokeWidth = clamp(Number(opt.trace.maxStrokeWidth), 1, 100, 14);
        opt.trace.cornerWindow = Math.round(clamp(Number(opt.trace.cornerWindow), 1, 20, 4));
        opt.trace.cornerAngle = clamp(Number(opt.trace.cornerAngle), 5, 175, 55);
        opt.trace.smoothIterations = Math.round(clamp(Number(opt.trace.smoothIterations), 0, 60, 12));
        opt.trace.fitTolerance = clamp(Number(opt.trace.fitTolerance), 0.05, 20, 0.7);

        opt.output = opt.output || {};
        opt.output.precision = Math.round(clamp(Number(opt.output.precision), 0, 4, 1));
        opt.output.seamStroke = clamp(Number(opt.output.seamStroke), 0, 5, 0.5);
        opt.output.backgroundRect = opt.output.backgroundRect !== false;

        return opt;
      }
  static _clamp(val, min, max, fallback) {
    if (!Number.isFinite(val)) return fallback;
    if (val < min) return min;
    if (val > max) return max;
    return val;
  }

  static _clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  static _deepMerge(target, source) {
    if (!source || typeof source !== 'object') return target;
    const keys = Object.keys(source);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const sv = source[k];
      if (sv === undefined) continue;
      if (sv && typeof sv === 'object' && !Array.isArray(sv)) {
        const tv = target[k] && typeof target[k] === 'object' && !Array.isArray(target[k]) ? target[k] : {};
        target[k] = VectorizerOptions._deepMerge(tv, sv);
      } else {
        target[k] = sv;
      }
    }
    return target;
  }

  static _getPath(obj, pathStr) {
    const clean = String(pathStr || '').replace(/\.\*$/, '');
    const segs = clean.split('.');
    let cur = obj;
    for (let i = 0; i < segs.length; i++) {
      if (cur === null || cur === undefined) return undefined;
      cur = cur[segs[i]];
    }
    return cur;
  }
}

globalThis.VectorizerOptions = VectorizerOptions;
if (typeof module !== 'undefined' && module.exports) module.exports = VectorizerOptions;