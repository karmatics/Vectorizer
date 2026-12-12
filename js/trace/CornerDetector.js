class CornerDetector {

  static run(pts, closed, opts = {}) {
      const n = pts.length >> 1;
      const window = Math.max(1, (opts.cornerWindow !== undefined ? opts.cornerWindow : (opts.window || 4)) | 0);
      const angleDeg = opts.cornerAngle !== undefined ? Number(opts.cornerAngle) : Number(opts.angle || 55);

      if (n < 3) return [];

      // Pre-smooth a copy so 1x/2x pixel staircases do not trigger false corners while real corners stay >65 deg
      const smoothed = globalThis.ChainSmoother.run(pts, 5, !closed, closed);
      const k = closed
        ? Math.min(window, Math.max(1, Math.floor(n / 4)))
        : Math.min(window, Math.max(1, Math.floor((n - 1) / 2)));

      const angles = new Float32Array(n);
      const start = closed ? 0 : 1;
      const end = closed ? n : n - 1;

      for (let i = start; i < end; i++) {
        angles[i] = CornerDetector._turnAngle(smoothed, n, i, k, closed);
      }

      return CornerDetector._suppressNonMax(angles, n, window, angleDeg, closed);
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