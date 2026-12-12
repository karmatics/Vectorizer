class CornerDetector {

  static run(pts, closed, opts = {}) {
      const n = pts.length >> 1;
      const window = Math.max(1, (opts.cornerWindow !== undefined ? opts.cornerWindow : (opts.window || 4)) | 0);
      const angleDeg = opts.cornerAngle !== undefined ? Number(opts.cornerAngle) : Number(opts.angle || 55);

      if (n < 3) return [];
      if (closed && n <= 4) {
        const all = [];
        for (let i = 0; i < n; i++) all.push(i);
        return all;
      }

      // Tiny closed loops (<=10 verts, e.g. 2x2 or 3x1) stay unsmoothed with kShort=1 so exact corners win over edge midpoints.
      // Larger chains use 5 Taubin pre-passes to suppress 1x/2x pixel staircases on smooth curves while keeping true corners.
      const prePasses = (closed && n <= 10) ? 0 : (n <= 14 ? 2 : 5);
      const smoothed = prePasses > 0 ? globalThis.ChainSmoother.run(pts, prePasses, !closed, closed) : pts;

      const k = closed
        ? Math.min(window, Math.max(1, Math.floor(n / 4)))
        : Math.min(window, Math.max(1, Math.floor((n - 1) / 2)));
      const kShort = (closed && n <= 10) ? 1 : Math.max(1, Math.min(2, k));

      const angles = new Float32Array(n);
      const start = closed ? 0 : 1;
      const end = closed ? n : n - 1;

      for (let i = start; i < end; i++) {
        const aLong = CornerDetector._turnAngle(smoothed, n, i, k, closed);
        if (kShort < k) {
          const aShort = CornerDetector._turnAngle(smoothed, n, i, kShort, closed);
          // Taking min(long, short) rejects false midpoint peaks on narrow 3-5px bars
          angles[i] = aLong < aShort ? aLong : aShort;
        } else {
          angles[i] = aLong;
        }
      }

      const suppressRadius = (closed && n <= 10) ? 1 : Math.max(1, Math.min(window, k - 1, 2));
      return CornerDetector._suppressNonMax(angles, n, suppressRadius, angleDeg, closed);
    }
  static _turnAngle(pts, n, i, k, closed) {
    let iPrev = i - k;
    let iNext = i + k;
    if (closed) {
      iPrev = ((iPrev % n) + n) % n;
      iNext = ((iNext % n) + n) % n;
    } else {
      if (iPrev < 0) iPrev = 0;
      if (iNext >= n) iNext = n - 1;
    }

    const px = pts[i << 1];
    const py = pts[(i << 1) + 1];
    const v1x = px - pts[iPrev << 1];
    const v1y = py - pts[(iPrev << 1) + 1];
    const v2x = pts[iNext << 1] - px;
    const v2y = pts[(iNext << 1) + 1] - py;

    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    if (len1 < 1e-6 || len2 < 1e-6) return 0;

    let cosA = (v1x * v2x + v1y * v2y) / (len1 * len2);
    if (cosA > 1) cosA = 1;
    else if (cosA < -1) cosA = -1;
    return Math.acos(cosA) * (180 / Math.PI);
  }

  static _suppressNonMax(angles, n, window, thresholdDeg, closed) {
    const corners = [];
    const start = closed ? 0 : 1;
    const end = closed ? n : n - 1;

    for (let i = start; i < end; i++) {
      const a = angles[i];
      if (a < thresholdDeg) continue;

      let isMax = true;
      for (let d = -window; d <= window; d++) {
        if (d === 0) continue;
        let j = i + d;
        if (closed) {
          j = ((j % n) + n) % n;
        } else if (j < 0 || j >= n) {
          continue;
        }
        if (angles[j] > a || (angles[j] === a && j < i)) {
          isMax = false;
          break;
        }
      }
      if (isMax) corners.push(i);
    }

    return corners;
  }
}

globalThis.CornerDetector = CornerDetector;
if (typeof module !== 'undefined' && module.exports) module.exports = CornerDetector;