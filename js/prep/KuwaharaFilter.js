class KuwaharaFilter {
  static run(lab, opts = {}) {
    const radius = Math.max(1, (opts.radius !== undefined ? opts.radius : 3) | 0);
    const passes = Math.max(0, (opts.passes !== undefined ? opts.passes : 1) | 0);
    if (passes === 0) return lab.clone();

    let cur = lab;
    for (let p = 0; p < passes; p++) {
      const sats = KuwaharaFilter._buildSATs(cur);
      cur = KuwaharaFilter._applyPass(cur, sats, radius);
    }
    return cur;
  }

  static _buildSATs(lab) {
    const w = lab.width;
    const h = lab.height;
    const stride = w + 1;
    const len = stride * (h + 1);
    const satL = new Float64Array(len);
    const satA = new Float64Array(len);
    const satB = new Float64Array(len);
    const satL2 = new Float64Array(len);

    const L = lab.L;
    const A = lab.a;
    const B = lab.b;

    for (let y = 0; y < h; y++) {
      const srcRow = y * w;
      const curRow = (y + 1) * stride;
      const prevRow = y * stride;
      let runL = 0;
      let runA = 0;
      let runB = 0;
      let runL2 = 0;

      for (let x = 0; x < w; x++) {
        const lVal = L[srcRow + x];
        runL += lVal;
        runA += A[srcRow + x];
        runB += B[srcRow + x];
        runL2 += lVal * lVal;

        const idx = curRow + x + 1;
        const up = prevRow + x + 1;
        satL[idx] = runL + satL[up];
        satA[idx] = runA + satA[up];
        satB[idx] = runB + satB[up];
        satL2[idx] = runL2 + satL2[up];
      }
    }

    return { satL, satA, satB, satL2, stride, w, h };
  }

  static _rectStats(sats, x0, y0, x1, y1, out) {
    const cx0 = x0 < 0 ? 0 : x0;
    const cy0 = y0 < 0 ? 0 : y0;
    const cx1 = x1 >= sats.w ? sats.w - 1 : x1;
    const cy1 = y1 >= sats.h ? sats.h - 1 : y1;

    const stride = sats.stride;
    const r0 = cy0 * stride;
    const r1 = (cy1 + 1) * stride;
    const i00 = r0 + cx0;
    const i01 = r0 + cx1 + 1;
    const i10 = r1 + cx0;
    const i11 = r1 + cx1 + 1;

    const count = (cx1 - cx0 + 1) * (cy1 - cy0 + 1);
    const inv = 1 / count;

    const meanL = (sats.satL[i11] - sats.satL[i01] - sats.satL[i10] + sats.satL[i00]) * inv;
    const meanA = (sats.satA[i11] - sats.satA[i01] - sats.satA[i10] + sats.satA[i00]) * inv;
    const meanB = (sats.satB[i11] - sats.satB[i01] - sats.satB[i10] + sats.satB[i00]) * inv;
    const meanL2 = (sats.satL2[i11] - sats.satL2[i01] - sats.satL2[i10] + sats.satL2[i00]) * inv;

    let varL = meanL2 - meanL * meanL;
    if (varL < 0) varL = 0;

    out[0] = varL;
    out[1] = meanL;
    out[2] = meanA;
    out[3] = meanB;
  }

  static _applyPass(lab, sats, radius) {
    const w = lab.width;
    const h = lab.height;
    const out = new globalThis.LabImage(w, h);
    const outL = out.L;
    const outA = out.a;
    const outB = out.b;
    const buf = new Float64Array(4);

    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        let bestVar = Infinity;
        let bestL = 0;
        let bestA = 0;
        let bestB = 0;

        KuwaharaFilter._rectStats(sats, x - radius, y - radius, x, y, buf);
        if (buf[0] < bestVar) { bestVar = buf[0]; bestL = buf[1]; bestA = buf[2]; bestB = buf[3]; }

        KuwaharaFilter._rectStats(sats, x, y - radius, x + radius, y, buf);
        if (buf[0] < bestVar) { bestVar = buf[0]; bestL = buf[1]; bestA = buf[2]; bestB = buf[3]; }

        KuwaharaFilter._rectStats(sats, x - radius, y, x, y + radius, buf);
        if (buf[0] < bestVar) { bestVar = buf[0]; bestL = buf[1]; bestA = buf[2]; bestB = buf[3]; }

        KuwaharaFilter._rectStats(sats, x, y, x + radius, y + radius, buf);
        if (buf[0] < bestVar) { bestVar = buf[0]; bestL = buf[1]; bestA = buf[2]; bestB = buf[3]; }

        const dst = row + x;
        outL[dst] = bestL;
        outA[dst] = bestA;
        outB[dst] = bestB;
      }
    }
    return out;
  }
}

globalThis.KuwaharaFilter = KuwaharaFilter;
if (typeof module !== 'undefined' && module.exports) module.exports = KuwaharaFilter;