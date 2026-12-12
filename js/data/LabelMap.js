class LabelMap {
  constructor(width, height, labels = null, count = 0) {
    this.width = width | 0;
    this.height = height | 0;
    this.labels = labels || new Int32Array(this.width * this.height);
    this.count = count | 0;
  }

  compact() {
    const labels = this.labels;
    const n = labels.length;
    let maxLabel = -1;
    for (let i = 0; i < n; i++) {
      if (labels[i] > maxLabel) maxLabel = labels[i];
    }
    if (maxLabel < 0) {
      this.count = 0;
      return this;
    }

    const map = new Int32Array(maxLabel + 1);
    map.fill(-1);
    let nextId = 0;
    for (let i = 0; i < n; i++) {
      const v = labels[i];
      if (v < 0) continue;
      let mapped = map[v];
      if (mapped === -1) {
        mapped = nextId++;
        map[v] = mapped;
      }
      labels[i] = mapped;
    }
    this.count = nextId;
    return this;
  }

  remap(table) {
    const src = this.labels;
    const n = src.length;
    const dst = new Int32Array(n);
    let maxId = -1;
    for (let i = 0; i < n; i++) {
      const v = src[i];
      const m = v >= 0 ? table[v] : v;
      dst[i] = m;
      if (m > maxId) maxId = m;
    }
    return new LabelMap(this.width, this.height, dst, maxId + 1);
  }

  areas() {
    const out = new Int32Array(this.count);
    const labels = this.labels;
    for (let i = 0; i < labels.length; i++) {
      const id = labels[i];
      if (id >= 0 && id < this.count) out[id]++;
    }
    return out;
  }

  computeColors(lab) {
    const count = this.count;
    const sumL = new Float64Array(count);
    const sumA = new Float64Array(count);
    const sumB = new Float64Array(count);
    const area = new Int32Array(count);

    const labels = this.labels;
    const L = lab.L;
    const A = lab.a;
    const B = lab.b;

    for (let i = 0; i < labels.length; i++) {
      const id = labels[i];
      if (id < 0 || id >= count) continue;
      area[id]++;
      sumL[id] += L[i];
      sumA[id] += A[i];
      sumB[id] += B[i];
    }

    const outL = new Float32Array(count);
    const outA = new Float32Array(count);
    const outB = new Float32Array(count);
    for (let r = 0; r < count; r++) {
      const cnt = area[r];
      if (cnt > 0) {
        outL[r] = sumL[r] / cnt;
        outA[r] = sumA[r] / cnt;
        outB[r] = sumB[r] / cnt;
      }
    }
    return { L: outL, a: outA, b: outB, area };
  }
}

globalThis.LabelMap = LabelMap;
if (typeof module !== 'undefined' && module.exports) module.exports = LabelMap;