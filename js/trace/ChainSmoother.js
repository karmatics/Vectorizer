class ChainSmoother {
  static LAMBDA = 0.5;
  static MU = -0.53;

  static run(pts, iterations = 12, pinEnds = true, closed = false) {
    const n = pts.length >> 1;
    if (n < 3 || iterations <= 0) {
      return new Float32Array(pts);
    }

    let cur = new Float32Array(pts);
    let tmp = new Float32Array(pts.length);

    for (let it = 0; it < iterations; it++) {
      ChainSmoother._pass(cur, tmp, ChainSmoother.LAMBDA, pinEnds, closed);
      ChainSmoother._pass(tmp, cur, ChainSmoother.MU, pinEnds, closed);
    }
    return cur;
  }

  static _pass(src, dst, factor, pinEnds, closed) {
    const n = src.length >> 1;
    if (closed) {
      for (let i = 0; i < n; i++) {
        const ip = (i === 0 ? n - 1 : i - 1) << 1;
        const ic = i << 1;
        const inx = (i === n - 1 ? 0 : i + 1) << 1;

        const avgX = 0.5 * (src[ip] + src[inx]);
        const avgY = 0.5 * (src[ip + 1] + src[inx + 1]);
        dst[ic] = src[ic] + factor * (avgX - src[ic]);
        dst[ic + 1] = src[ic + 1] + factor * (avgY - src[ic + 1]);
      }
      return;
    }

    if (pinEnds) {
      dst[0] = src[0];
      dst[1] = src[1];
      const last = (n - 1) << 1;
      dst[last] = src[last];
      dst[last + 1] = src[last + 1];
    } else {
      dst[0] = src[0] + factor * (src[2] - src[0]);
      dst[1] = src[1] + factor * (src[3] - src[1]);
      const last = (n - 1) << 1;
      dst[last] = src[last] + factor * (src[last - 2] - src[last]);
      dst[last + 1] = src[last + 1] + factor * (src[last - 1] - src[last + 1]);
    }

    for (let i = 1; i < n - 1; i++) {
      const ip = (i - 1) << 1;
      const ic = i << 1;
      const inx = (i + 1) << 1;

      const avgX = 0.5 * (src[ip] + src[inx]);
      const avgY = 0.5 * (src[ip + 1] + src[inx + 1]);
      dst[ic] = src[ic] + factor * (avgX - src[ic]);
      dst[ic + 1] = src[ic + 1] + factor * (avgY - src[ic + 1]);
    }
  }
}

globalThis.ChainSmoother = ChainSmoother;
if (typeof module !== 'undefined' && module.exports) module.exports = ChainSmoother;