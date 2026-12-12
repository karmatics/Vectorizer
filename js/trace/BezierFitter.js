class BezierFitter {

  static fit(pts, tan0, tan1, tolerance = 0.7) {
      const n = pts.length >> 1;
      if (n < 2) return new Float32Array(0);

      // Straight-line shortcut: if every point sits within 0.75 * tolerance of the chord,
      // emit one flat segment (control points at the thirds) so SvgWriter outputs a clean L
      if (n > 2) {
        const x0 = pts[0];
        const y0 = pts[1];
        const x1 = pts[(n - 1) << 1];
        const y1 = pts[((n - 1) << 1) + 1];
        const dx = x1 - x0;
        const dy = y1 - y0;
        const len = Math.hypot(dx, dy);
        if (len > 1e-6) {
          const lineTol = tolerance * 0.75;
          const ux = dx / len;
          const uy = dy / len;
          let straight = true;
          for (let i = 1; i < n - 1; i++) {
            const px = pts[i << 1] - x0;
            const py = pts[(i << 1) + 1] - y0;
            const along = px * ux + py * uy;
            const off = Math.abs(px * uy - py * ux);
            if (off > lineTol || along < -lineTol || along > len + lineTol) {
              straight = false;
              break;
            }
          }
          if (straight) {
            return new Float32Array([
              x0, y0,
              x0 + dx / 3, y0 + dy / 3,
              x0 + (2 * dx) / 3, y0 + (2 * dy) / 3,
              x1, y1
            ]);
          }
        }
      }

      const errSq = Math.max(1e-4, tolerance * tolerance);
      const out = [];
      BezierFitter._fitCubic(pts, 0, n - 1, tan0, tan1, errSq, out, 0);
      return new Float32Array(out);
    }
  static reverse(segs) {
    const len = segs.length;
    const out = new Float32Array(len);
    const count = len >> 3;
    for (let i = 0; i < count; i++) {
      const s = (count - 1 - i) << 3;
      const d = i << 3;
      out[d] = segs[s + 6];
      out[d + 1] = segs[s + 7];
      out[d + 2] = segs[s + 4];
      out[d + 3] = segs[s + 5];
      out[d + 4] = segs[s + 2];
      out[d + 5] = segs[s + 3];
      out[d + 6] = segs[s];
      out[d + 7] = segs[s + 1];
    }
    return out;
  }

  static _fitCubic(pts, first, last, tHat1, tHat2, errorSq, out, depth) {
    const nPts = last - first + 1;
    const p0x = pts[first << 1], p0y = pts[(first << 1) + 1];
    const p3x = pts[last << 1], p3y = pts[(last << 1) + 1];

    if (nPts === 2) {
      const dist = Math.hypot(p3x - p0x, p3y - p0y) / 3;
      out.push(
        p0x, p0y,
        p0x + tHat1[0] * dist, p0y + tHat1[1] * dist,
        p3x + tHat2[0] * dist, p3y + tHat2[1] * dist,
        p3x, p3y
      );
      return;
    }

    let u = BezierFitter._chordParams(pts, first, last);
    let bez = BezierFitter._generateBezier(pts, first, last, u, tHat1, tHat2);
    let err = BezierFitter._maxError(pts, first, last, bez, u);

    if (err.maxDistSq < errorSq) {
      for (let i = 0; i < 8; i++) out.push(bez[i]);
      return;
    }

    const iterErrSq = errorSq * 4.0;
    if (err.maxDistSq < iterErrSq) {
      for (let it = 0; it < 4; it++) {
        u = BezierFitter._reparameterize(pts, first, last, u, bez);
        bez = BezierFitter._generateBezier(pts, first, last, u, tHat1, tHat2);
        err = BezierFitter._maxError(pts, first, last, bez, u);
        if (err.maxDistSq < errorSq) {
          for (let i = 0; i < 8; i++) out.push(bez[i]);
          return;
        }
      }
    }

    if (depth >= 24 || err.splitPoint <= first || err.splitPoint >= last) {
      for (let i = 0; i < 8; i++) out.push(bez[i]);
      return;
    }

    const split = err.splitPoint;
    const centerT = BezierFitter._centerTangent(pts, split);
    const negCenter = [-centerT[0], -centerT[1]];
    BezierFitter._fitCubic(pts, first, split, tHat1, negCenter, errorSq, out, depth + 1);
    BezierFitter._fitCubic(pts, split, last, centerT, tHat2, errorSq, out, depth + 1);
  }

  static _chordParams(pts, first, last) {
    const count = last - first + 1;
    const u = new Float64Array(count);
    u[0] = 0;
    for (let i = 1; i < count; i++) {
      const a = (first + i - 1) << 1;
      const b = (first + i) << 1;
      u[i] = u[i - 1] + Math.hypot(pts[b] - pts[a], pts[b + 1] - pts[a + 1]);
    }
    const total = u[count - 1];
    if (total > 1e-9) {
      const inv = 1 / total;
      for (let i = 1; i < count; i++) u[i] *= inv;
    } else {
      const inv = 1 / Math.max(1, count - 1);
      for (let i = 1; i < count; i++) u[i] = i * inv;
    }
    return u;
  }

  static _generateBezier(pts, first, last, u, tHat1, tHat2) {
    const count = last - first + 1;
    const p0x = pts[first << 1], p0y = pts[(first << 1) + 1];
    const p3x = pts[last << 1], p3y = pts[(last << 1) + 1];

    let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
    for (let i = 0; i < count; i++) {
      const t = u[i];
      const mt = 1 - t;
      const b0 = mt * mt * mt;
      const b1 = 3 * t * mt * mt;
      const b2 = 3 * t * t * mt;
      const b3 = t * t * t;

      const a1x = tHat1[0] * b1, a1y = tHat1[1] * b1;
      const a2x = tHat2[0] * b2, a2y = tHat2[1] * b2;

      c00 += a1x * a1x + a1y * a1y;
      c01 += a1x * a2x + a1y * a2y;
      c11 += a2x * a2x + a2y * a2y;

      const idx = (first + i) << 1;
      const tmpX = pts[idx] - (p0x * (b0 + b1) + p3x * (b2 + b3));
      const tmpY = pts[idx + 1] - (p0y * (b0 + b1) + p3y * (b2 + b3));

      x0 += a1x * tmpX + a1y * tmpY;
      x1 += a2x * tmpX + a2y * tmpY;
    }

    const det = c00 * c11 - c01 * c01;
    let alphaL = 0;
    let alphaR = 0;
    if (Math.abs(det) > 1e-12) {
      alphaL = (c11 * x0 - c01 * x1) / det;
      alphaR = (c00 * x1 - c01 * x0) / det;
    }

    const segLen = Math.hypot(p3x - p0x, p3y - p0y);
    const eps = 1e-6 * segLen;
    if (alphaL < eps || alphaR < eps || alphaL > segLen * 2.5 || alphaR > segLen * 2.5) {
      const fallback = segLen / 3;
      alphaL = fallback;
      alphaR = fallback;
    }

    return [
      p0x, p0y,
      p0x + tHat1[0] * alphaL, p0y + tHat1[1] * alphaL,
      p3x + tHat2[0] * alphaR, p3y + tHat2[1] * alphaR,
      p3x, p3y
    ];
  }

  static _reparameterize(pts, first, last, u, bez) {
      const count = last - first + 1;
      const out = new Float64Array(count);
      out[0] = 0;
      out[count - 1] = 1;

      const p0x = bez[0], p0y = bez[1];
      const p1x = bez[2], p1y = bez[3];
      const p2x = bez[4], p2y = bez[5];
      const p3x = bez[6], p3y = bez[7];

      for (let i = 1; i < count - 1; i++) {
        const t = u[i];
        const mt = 1 - t;
        const qx = mt * mt * mt * p0x + 3 * mt * mt * t * p1x + 3 * mt * t * t * p2x + t * t * t * p3x;
        const qy = mt * mt * mt * p0y + 3 * mt * mt * t * p1y + 3 * mt * t * t * p2y + t * t * t * p3y;

        const q1x = 3 * (mt * mt * (p1x - p0x) + 2 * mt * t * (p2x - p1x) + t * t * (p3x - p2x));
        const q1y = 3 * (mt * mt * (p1y - p0y) + 2 * mt * t * (p2y - p1y) + t * t * (p3y - p2y));

        const q2x = 6 * (mt * (p2x - 2 * p1x + p0x) + t * (p3x - 2 * p2x + p1x));
        const q2y = 6 * (mt * (p2y - 2 * p1y + p0y) + t * (p3y - 2 * p2y + p1y));

        const idx = (first + i) << 1;
        const dx = qx - pts[idx];
        const dy = qy - pts[idx + 1];
        const num = dx * q1x + dy * q1y;
        const den = q1x * q1x + q1y * q1y + dx * q2x + dy * q2y;
        let step = den > 1e-9 ? num / den : 0;
        if (step > 0.25) step = 0.25;
        else if (step < -0.25) step = -0.25;
        let nextT = t - step;
        if (nextT < 0) nextT = 0;
        else if (nextT > 1) nextT = 1;
        out[i] = nextT;
      }
      return out;
    }
  static _maxError(pts, first, last, bez, u) {
    let maxDistSq = 0;
    let splitPoint = Math.floor((first + last) / 2);
    const count = last - first + 1;

    const p0x = bez[0], p0y = bez[1];
    const p1x = bez[2], p1y = bez[3];
    const p2x = bez[4], p2y = bez[5];
    const p3x = bez[6], p3y = bez[7];

    for (let i = 1; i < count - 1; i++) {
      const t = u[i];
      const mt = 1 - t;
      const qx = mt * mt * mt * p0x + 3 * mt * mt * t * p1x + 3 * mt * t * t * p2x + t * t * t * p3x;
      const qy = mt * mt * mt * p0y + 3 * mt * mt * t * p1y + 3 * mt * t * t * p2y + t * t * t * p3y;
      const idx = (first + i) << 1;
      const dx = qx - pts[idx];
      const dy = qy - pts[idx + 1];
      const d2 = dx * dx + dy * dy;
      if (d2 >= maxDistSq) {
        maxDistSq = d2;
        splitPoint = first + i;
      }
    }
    return { maxDistSq, splitPoint };
  }

  static _centerTangent(pts, split) {
    const prev = (split - 1) << 1;
    const next = (split + 1) << 1;
    const dx = pts[next] - pts[prev];
    const dy = pts[next + 1] - pts[prev + 1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) return [1, 0];
    return [dx / len, dy / len];
  }
}

globalThis.BezierFitter = BezierFitter;
if (typeof module !== 'undefined' && module.exports) module.exports = BezierFitter;