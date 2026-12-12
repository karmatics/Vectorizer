class Upscaler {
  static fitScale(w, h, scale, maxPixels = 4000000) {
    const req = Math.max(1, Number(scale) || 1);
    const pixels = Math.max(1, (w | 0) * (h | 0));
    if (pixels * req * req <= maxPixels) return req;
    const maxScale = Math.sqrt(maxPixels / pixels);
    if (maxScale <= 1) return 1;
    return Math.max(1, Math.floor(maxScale * 4) / 4);
  }

  static run(lab, scale) {
    const s = Math.max(1, Number(scale) || 1);
    if (Math.abs(s - 1) < 1e-6) {
      return lab.clone();
    }
    const w = lab.width;
    const h = lab.height;
    const outW = Math.max(1, Math.round(w * s));
    const outH = Math.max(1, Math.round(h * s));

    const outL = Upscaler._resamplePlane(lab.L, w, h, outW, outH, true);
    const outA = Upscaler._resamplePlane(lab.a, w, h, outW, outH, false);
    const outB = Upscaler._resamplePlane(lab.b, w, h, outW, outH, false);
    return new globalThis.LabImage(outW, outH, outL, outA, outB);
  }

  static _resamplePlane(src, w, h, outW, outH, clamp01) {
    const tmp = new Float32Array(outW * h);
    const xRatio = w / outW;
    const yRatio = h / outH;
    const wMax = w - 1;
    const hMax = h - 1;

    // Horizontal Catmull-Rom pass
    for (let y = 0; y < h; y++) {
      const srcRow = y * w;
      const dstRow = y * outW;
      for (let ox = 0; ox < outW; ox++) {
        const sx = (ox + 0.5) * xRatio - 0.5;
        const ix = Math.floor(sx);
        const t = sx - ix;

        const x0 = ix - 1 < 0 ? 0 : (ix - 1 > wMax ? wMax : ix - 1);
        const x1 = ix < 0 ? 0 : (ix > wMax ? wMax : ix);
        const x2 = ix + 1 < 0 ? 0 : (ix + 1 > wMax ? wMax : ix + 1);
        const x3 = ix + 2 < 0 ? 0 : (ix + 2 > wMax ? wMax : ix + 2);

        tmp[dstRow + ox] = Upscaler._catmullRom(
          src[srcRow + x0],
          src[srcRow + x1],
          src[srcRow + x2],
          src[srcRow + x3],
          t
        );
      }
    }

    // Vertical Catmull-Rom pass
    const out = new Float32Array(outW * outH);
    for (let oy = 0; oy < outH; oy++) {
      const sy = (oy + 0.5) * yRatio - 0.5;
      const iy = Math.floor(sy);
      const t = sy - iy;

      const y0 = (iy - 1 < 0 ? 0 : (iy - 1 > hMax ? hMax : iy - 1)) * outW;
      const y1 = (iy < 0 ? 0 : (iy > hMax ? hMax : iy)) * outW;
      const y2 = (iy + 1 < 0 ? 0 : (iy + 1 > hMax ? hMax : iy + 1)) * outW;
      const y3 = (iy + 2 < 0 ? 0 : (iy + 2 > hMax ? hMax : iy + 2)) * outW;
      const dstRow = oy * outW;

      for (let ox = 0; ox < outW; ox++) {
        let v = Upscaler._catmullRom(
          tmp[y0 + ox],
          tmp[y1 + ox],
          tmp[y2 + ox],
          tmp[y3 + ox],
          t
        );
        if (clamp01) {
          if (v < 0) v = 0;
          else if (v > 1) v = 1;
        }
        out[dstRow + ox] = v;
      }
    }
    return out;
  }

  static _catmullRom(p0, p1, p2, p3, t) {
      const t2 = t * t;
      const t3 = t2 * t;
      const v = 0.5 * (
        (2 * p1) +
        (-p0 + p2) * t +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * t3
      );
      // Clamp to the two nearest samples: removes overshoot halos at hard edges
      const lo = p1 < p2 ? p1 : p2;
      const hi = p1 < p2 ? p2 : p1;
      return v < lo ? lo : (v > hi ? hi : v);
    }
}

globalThis.Upscaler = Upscaler;
if (typeof module !== 'undefined' && module.exports) module.exports = Upscaler;