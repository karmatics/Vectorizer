class ChainFitter {

  static run(chainGraph, traceOpts = {}) {
      const chains = chainGraph.chains || [];
      const fitted = new Array(chains.length);
      for (let i = 0; i < chains.length; i++) {
        fitted[chains[i].id] = ChainFitter._fitChain(chains[i], traceOpts);
      }
      if (chainGraph.strokeChains) {
        const strokeChains = chainGraph.strokeChains;
        const strokeFitted = new Array(strokeChains.length);
        for (let i = 0; i < strokeChains.length; i++) {
          strokeFitted[i] = ChainFitter._fitChain(strokeChains[i], traceOpts);
        }
        return { fitted, strokeFitted };
      }
      return fitted;
    }
  static _fitChain(chain, traceOpts) {
    const corners = globalThis.CornerDetector.run(chain.pts, chain.closed, traceOpts);
    const iters = traceOpts.smoothIterations !== undefined ? traceOpts.smoothIterations : 12;
    const tol = traceOpts.fitTolerance !== undefined ? traceOpts.fitTolerance : 0.7;

    if (chain.closed) {
      if (corners.length === 0) {
        return ChainFitter._fitClosedNoCorners(chain, iters, tol);
      }
      return ChainFitter._fitClosedWithCorners(chain, corners, iters, tol);
    }

    return ChainFitter._fitOpenChain(chain, corners, iters, tol);
  }

  static _fitOpenChain(chain, corners, iters, tol) {
    const n = chain.pts.length >> 1;
    const breaks = [0];
    for (let i = 0; i < corners.length; i++) {
      const c = corners[i];
      if (c > 0 && c < n - 1) breaks.push(c);
    }
    breaks.push(n - 1);

    const pieces = [];
    let totalFloats = 0;
    for (let b = 0; b < breaks.length - 1; b++) {
      const slice = ChainFitter._sliceOpen(chain.pts, breaks[b], breaks[b + 1]);
      const smooth = globalThis.ChainSmoother.run(slice, iters, true, false);
      const t0 = ChainFitter._endTangent(smooth, false, 3);
      const t1 = ChainFitter._endTangent(smooth, true, 3);
      const segs = globalThis.BezierFitter.fit(smooth, t0, t1, tol);
      pieces.push(segs);
      totalFloats += segs.length;
    }
    return ChainFitter._joinFloat32(pieces, totalFloats);
  }

  static _fitClosedWithCorners(chain, corners, iters, tol) {
    const pts = chain.pts;
    const n = pts.length >> 1;
    const pieces = [];
    let totalFloats = 0;

    for (let c = 0; c < corners.length; c++) {
      const a = corners[c];
      const b = corners[(c + 1) % corners.length];
      const slice = ChainFitter._sliceClosed(pts, n, a, b);
      const smooth = globalThis.ChainSmoother.run(slice, iters, true, false);
      const t0 = ChainFitter._endTangent(smooth, false, 3);
      const t1 = ChainFitter._endTangent(smooth, true, 3);
      const segs = globalThis.BezierFitter.fit(smooth, t0, t1, tol);
      pieces.push(segs);
      totalFloats += segs.length;
    }
    return ChainFitter._joinFloat32(pieces, totalFloats);
  }

  static _fitClosedNoCorners(chain, iters, tol) {
    const smooth = globalThis.ChainSmoother.run(chain.pts, iters, false, true);
    const n = smooth.length >> 1;
    if (n < 3) return new Float32Array(0);

    const mid = n >> 1;
    const tan0 = ChainFitter._cyclicTangent(smooth, n, 0, 2);
    const tanMid = ChainFitter._cyclicTangent(smooth, n, mid, 2);

    const half1 = ChainFitter._sliceClosed(smooth, n, 0, mid);
    const half2 = ChainFitter._sliceClosed(smooth, n, mid, 0);

    const seg1 = globalThis.BezierFitter.fit(half1, tan0, [-tanMid[0], -tanMid[1]], tol);
    const seg2 = globalThis.BezierFitter.fit(half2, tanMid, [-tan0[0], -tan0[1]], tol);
    return ChainFitter._joinFloat32([seg1, seg2], seg1.length + seg2.length);
  }

  static _sliceOpen(pts, i0, i1) {
    const count = i1 - i0 + 1;
    const out = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const s = (i0 + i) << 1;
      out[i << 1] = pts[s];
      out[(i << 1) + 1] = pts[s + 1];
    }
    return out;
  }

  static _sliceClosed(pts, n, start, end) {
    const steps = start === end ? n : ((end - start + n) % n);
    const out = new Float32Array((steps + 1) * 2);
    for (let i = 0; i <= steps; i++) {
      const idx = ((start + i) % n) << 1;
      out[i << 1] = pts[idx];
      out[(i << 1) + 1] = pts[idx + 1];
    }
    return out;
  }

  static _endTangent(pts, fromEnd, k = 3) {
    const n = pts.length >> 1;
    if (n < 2) return [1, 0];
    const step = Math.min(k, n - 1);
    let dx, dy;
    if (!fromEnd) {
      dx = pts[step << 1] - pts[0];
      dy = pts[(step << 1) + 1] - pts[1];
    } else {
      const last = (n - 1) << 1;
      const prev = (n - 1 - step) << 1;
      dx = pts[prev] - pts[last];
      dy = pts[prev + 1] - pts[last + 1];
    }
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) {
      if (!fromEnd) {
        dx = pts[2] - pts[0];
        dy = pts[3] - pts[1];
      } else {
        const last = (n - 1) << 1;
        dx = pts[last - 2] - pts[last];
        dy = pts[last - 1] - pts[last + 1];
      }
      const len2 = Math.hypot(dx, dy);
      return len2 > 1e-9 ? [dx / len2, dy / len2] : [1, 0];
    }
    return [dx / len, dy / len];
  }

  static _cyclicTangent(pts, n, idx, k = 2) {
    const step = Math.min(k, Math.max(1, (n - 1) >> 1));
    const ip = (((idx - step) % n) + n) % n;
    const inx = (idx + step) % n;
    const dx = pts[inx << 1] - pts[ip << 1];
    const dy = pts[(inx << 1) + 1] - pts[(ip << 1) + 1];
    const len = Math.hypot(dx, dy);
    return len > 1e-9 ? [dx / len, dy / len] : [1, 0];
  }

  static _joinFloat32(arrays, totalLen) {
    const out = new Float32Array(totalLen);
    let off = 0;
    for (let i = 0; i < arrays.length; i++) {
      out.set(arrays[i], off);
      off += arrays[i].length;
    }
    return out;
  }

  static fitStrokes(strokeChains, traceOpts = {}) {
      const out = new Array(strokeChains.length);
      for (let i = 0; i < strokeChains.length; i++) {
        out[i] = ChainFitter._fitChain(strokeChains[i], traceOpts);
      }
      return out;
    }
}

globalThis.ChainFitter = ChainFitter;
if (typeof module !== 'undefined' && module.exports) module.exports = ChainFitter;