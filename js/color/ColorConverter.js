class ColorConverter {
  static _srgbToLinearLut = null;

  static _getLut() {
    if (!ColorConverter._srgbToLinearLut) {
      const lut = new Float32Array(256);
      for (let i = 0; i < 256; i++) {
        const c = i / 255;
        lut[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
      }
      ColorConverter._srgbToLinearLut = lut;
    }
    return ColorConverter._srgbToLinearLut;
  }

  static parseHex(hex) {
    const clean = String(hex || '#ffffff').trim().replace(/^#/, '');
    if (clean.length === 3) {
      return {
        r: parseInt(clean[0] + clean[0], 16) || 0,
        g: parseInt(clean[1] + clean[1], 16) || 0,
        b: parseInt(clean[2] + clean[2], 16) || 0
      };
    }
    if (clean.length >= 6) {
      return {
        r: parseInt(clean.slice(0, 2), 16) || 0,
        g: parseInt(clean.slice(2, 4), 16) || 0,
        b: parseInt(clean.slice(4, 6), 16) || 0
      };
    }
    return { r: 255, g: 255, b: 255 };
  }

  static _srgbByteToLinear(v, lut) {
    const idx = v <= 0 ? 0 : (v >= 255 ? 255 : (v + 0.5) | 0);
    return lut[idx];
  }

  static _linearToSrgbByte(c) {
    if (c <= 0) return 0;
    if (c >= 1) return 255;
    const s = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
    const v = Math.round(s * 255);
    return v < 0 ? 0 : (v > 255 ? 255 : v);
  }

  static rgbToOklab(r, g, b, out, off = 0) {
    const lut = ColorConverter._getLut();
    const lr = ColorConverter._srgbByteToLinear(r, lut);
    const lg = ColorConverter._srgbByteToLinear(g, lut);
    const lb = ColorConverter._srgbByteToLinear(b, lut);

    const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
    const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
    const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);

    const dst = out || new Float32Array(3);
    dst[off] = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
    dst[off + 1] = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
    dst[off + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
    return dst;
  }

  static oklabToRgb(L, a, b, out) {
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;

    const l = l_ * l_ * l_;
    const m = m_ * m_ * m_;
    const s = s_ * s_ * s_;

    const lr = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    const lg = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    const lb = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;

    const dst = out || [0, 0, 0];
    dst[0] = ColorConverter._linearToSrgbByte(lr);
    dst[1] = ColorConverter._linearToSrgbByte(lg);
    dst[2] = ColorConverter._linearToSrgbByte(lb);
    return dst;
  }

  static oklabToHex(L, a, b) {
    const rgb = ColorConverter.oklabToRgb(L, a, b);
    return (
      '#' +
      rgb[0].toString(16).padStart(2, '0') +
      rgb[1].toString(16).padStart(2, '0') +
      rgb[2].toString(16).padStart(2, '0')
    );
  }

  static fromImageData(imageData, bgHex = '#ffffff') {
    const w = imageData.width;
    const h = imageData.height;
    const data = imageData.data;
    const n = w * h;
    const lab = new globalThis.LabImage(w, h);
    const L = lab.L;
    const A = lab.a;
    const B = lab.b;
    const lut = ColorConverter._getLut();
    const bg = ColorConverter.parseHex(bgHex);
    const bgR = bg.r;
    const bgG = bg.g;
    const bgB = bg.b;

    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const alpha = data[p + 3];
      let r = data[p];
      let g = data[p + 1];
      let b = data[p + 2];
      if (alpha < 255) {
        const inv = 255 - alpha;
        r = ((r * alpha + bgR * inv + 127) / 255) | 0;
        g = ((g * alpha + bgG * inv + 127) / 255) | 0;
        b = ((b * alpha + bgB * inv + 127) / 255) | 0;
      }
      const lr = lut[r];
      const lg = lut[g];
      const lb = lut[b];

      const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
      const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
      const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);

      L[i] = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
      A[i] = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
      B[i] = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
    }
    return lab;
  }

  static deltaESq(L1, a1, b1, L2, a2, b2) {
    const dL = L1 - L2;
    const da = a1 - a2;
    const db = b1 - b2;
    return 10000 * (dL * dL + da * da + db * db);
  }

  static deltaE(L1, a1, b1, L2, a2, b2) {
    return Math.sqrt(ColorConverter.deltaESq(L1, a1, b1, L2, a2, b2));
  }
}

globalThis.ColorConverter = ColorConverter;
if (typeof module !== 'undefined' && module.exports) module.exports = ColorConverter;