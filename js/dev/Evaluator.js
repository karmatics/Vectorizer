class Evaluator {
  static async renderSvg(svg, width, height, bgHex = '#ffffff') {
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Failed to rasterize SVG'));
        el.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (bgHex) {
        ctx.fillStyle = bgHex;
        ctx.fillRect(0, 0, width, height);
      }
      ctx.drawImage(img, 0, 0, width, height);
      return ctx.getImageData(0, 0, width, height);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  static compareImageData(origImageData, svgImageData, stats = {}, bgHex = '#ffffff') {
    const CC = globalThis.ColorConverter;
    const labA = CC.fromImageData(origImageData, bgHex);
    const labB = CC.fromImageData(svgImageData, bgHex);
    const n = labA.L.length;

    const deltas = new Float32Array(n);
    let sumDE = 0;
    for (let i = 0; i < n; i++) {
      const de = CC.deltaE(labA.L[i], labA.a[i], labA.b[i], labB.L[i], labB.a[i], labB.b[i]);
      deltas[i] = de;
      sumDE += de;
    }

    const sorted = new Float32Array(deltas);
    sorted.sort();
    const p95Idx = Math.min(n - 1, Math.floor(n * 0.95));

    const ssim = Evaluator._computeLumaSsim(labA.L, labB.L, labA.width, labA.height);
    return {
      meanDeltaE: Number((sumDE / Math.max(1, n)).toFixed(2)),
      p95DeltaE: Number((sorted[p95Idx] || 0).toFixed(2)),
      ssim: Number(ssim.toFixed(4)),
      pathCount: stats.pathCount || 0,
      segmentCount: stats.segmentCount || 0,
      bytes: stats.svgBytes || 0,
      ms: stats.totalMs || 0
    };
  }

  static async compare(originalImageData, svg, stats = {}, bgHex = '#ffffff') {
    const rendered = await Evaluator.renderSvg(svg, originalImageData.width, originalImageData.height, bgHex);
    return Evaluator.compareImageData(originalImageData, rendered, stats, bgHex);
  }

  static diffImage(origImageData, svgImageData, opts = {}) {
    const CC = globalThis.ColorConverter;
    const bgHex = opts.bgHex || '#ffffff';
    const maxDE = Math.max(1, Number(opts.maxDeltaE || 28));
    const noiseFloor = typeof opts.noiseFloor === 'number' ? opts.noiseFloor : 1.5;

    const labA = CC.fromImageData(origImageData, bgHex);
    const labB = CC.fromImageData(svgImageData, bgHex);
    const w = labA.width;
    const h = labA.height;
    const n = w * h;
    const out = new Uint8ClampedArray(n * 4);

    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const de = CC.deltaE(labA.L[i], labA.a[i], labA.b[i], labB.L[i], labB.a[i], labB.b[i]);
      if (de <= noiseFloor) {
        out[p] = 0; out[p + 1] = 0; out[p + 2] = 0; out[p + 3] = 255;
        continue;
      }
      const t = Math.min(1, Math.pow((de - noiseFloor) / maxDE, 0.72));
      const rgb = Evaluator._heatRamp(t);
      out[p] = rgb[0];
      out[p + 1] = rgb[1];
      out[p + 2] = rgb[2];
      out[p + 3] = 255;
    }

    return { width: w, height: h, data: out };
  }

  static _heatRamp(t) {
    if (t < 0.33) {
      const k = t / 0.33;
      return [0, Math.round(k * 165), Math.round(90 + k * 165)];
    }
    if (t < 0.66) {
      const k = (t - 0.33) / 0.33;
      return [Math.round(k * 255), Math.round(165 + k * 75), Math.round(255 * (1 - k))];
    }
    const k = (t - 0.66) / 0.34;
    return [255, Math.round(240 * (1 - k * 0.82)), Math.round(k * 40)];
  }

  static _computeLumaSsim(L1, L2, w, h) {
    const blk = 8;
    const C1 = 0.01 * 0.01;
    const C2 = 0.03 * 0.03;
    let sumSsim = 0;
    let blocks = 0;

    for (let y0 = 0; y0 < h; y0 += blk) {
      const y1 = Math.min(h, y0 + blk);
      for (let x0 = 0; x0 < w; x0 += blk) {
        const x1 = Math.min(w, x0 + blk);
        const cnt = (x1 - x0) * (y1 - y0);
        if (cnt < 4) continue;

        let m1 = 0, m2 = 0;
        for (let y = y0; y < y1; y++) {
          const row = y * w;
          for (let x = x0; x < x1; x++) {
            m1 += L1[row + x];
            m2 += L2[row + x];
          }
        }
        m1 /= cnt;
        m2 /= cnt;

        let v1 = 0, v2 = 0, cov = 0;
        for (let y = y0; y < y1; y++) {
          const row = y * w;
          for (let x = x0; x < x1; x++) {
            const d1 = L1[row + x] - m1;
            const d2 = L2[row + x] - m2;
            v1 += d1 * d1;
            v2 += d2 * d2;
            cov += d1 * d2;
          }
        }
        v1 /= cnt;
        v2 /= cnt;
        cov /= cnt;

        const num = (2 * m1 * m2 + C1) * (2 * cov + C2);
        const den = (m1 * m1 + m2 * m2 + C1) * (v1 + v2 + C2);
        sumSsim += num / den;
        blocks++;
      }
    }
    return blocks > 0 ? sumSsim / blocks : 1;
  }
}

globalThis.Evaluator = Evaluator;
if (typeof module !== 'undefined' && module.exports) module.exports = Evaluator;