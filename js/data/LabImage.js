class LabImage {
  constructor(width, height, L = null, a = null, b = null) {
    this.width = width | 0;
    this.height = height | 0;
    const n = this.width * this.height;
    this.L = L || new Float32Array(n);
    this.a = a || new Float32Array(n);
    this.b = b || new Float32Array(n);
  }

  clone() {
    return new LabImage(
      this.width,
      this.height,
      new Float32Array(this.L),
      new Float32Array(this.a),
      new Float32Array(this.b)
    );
  }

  pixelCount() {
    return this.width * this.height;
  }

  toRgbaBytes() {
    const n = this.width * this.height;
    const out = new Uint8ClampedArray(n * 4);
    const rgb = [0, 0, 0];
    const CC = globalThis.ColorConverter;
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      CC.oklabToRgb(this.L[i], this.a[i], this.b[i], rgb);
      out[p] = rgb[0];
      out[p + 1] = rgb[1];
      out[p + 2] = rgb[2];
      out[p + 3] = 255;
    }
    return out;
  }
}

globalThis.LabImage = LabImage;
if (typeof module !== 'undefined' && module.exports) module.exports = LabImage;