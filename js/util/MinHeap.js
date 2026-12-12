class MinHeap {
  constructor(initialCapacity = 1024) {
    const cap = Math.max(16, initialCapacity | 0);
    this.cost = new Float64Array(cap);
    this.a = new Int32Array(cap);
    this.b = new Int32Array(cap);
    this.verA = new Int32Array(cap);
    this.verB = new Int32Array(cap);
    this.size = 0;
  }

  push(cost, a, b, verA, verB) {
    if (this.size >= this.cost.length) {
      this._grow();
    }
    const i = this.size++;
    this.cost[i] = cost;
    this.a[i] = a;
    this.b[i] = b;
    this.verA[i] = verA;
    this.verB[i] = verB;
    this._siftUp(i);
  }

  pop(out) {
    if (this.size === 0) return null;
    const res = out || { cost: 0, a: 0, b: 0, verA: 0, verB: 0 };
    res.cost = this.cost[0];
    res.a = this.a[0];
    res.b = this.b[0];
    res.verA = this.verA[0];
    res.verB = this.verB[0];

    const last = --this.size;
    if (last > 0) {
      this.cost[0] = this.cost[last];
      this.a[0] = this.a[last];
      this.b[0] = this.b[last];
      this.verA[0] = this.verA[last];
      this.verB[0] = this.verB[last];
      this._siftDown(0);
    }
    return res;
  }

  peekCost() {
    return this.size > 0 ? this.cost[0] : Infinity;
  }

  clear() {
    this.size = 0;
  }

  _grow() {
    const nextCap = this.cost.length * 2;
    const nCost = new Float64Array(nextCap);
    const nA = new Int32Array(nextCap);
    const nB = new Int32Array(nextCap);
    const nVA = new Int32Array(nextCap);
    const nVB = new Int32Array(nextCap);
    nCost.set(this.cost);
    nA.set(this.a);
    nB.set(this.b);
    nVA.set(this.verA);
    nVB.set(this.verB);
    this.cost = nCost;
    this.a = nA;
    this.b = nB;
    this.verA = nVA;
    this.verB = nVB;
  }

  _siftUp(idx) {
    const cost = this.cost;
    const a = this.a;
    const b = this.b;
    const verA = this.verA;
    const verB = this.verB;

    const cVal = cost[idx];
    const aVal = a[idx];
    const bVal = b[idx];
    const vaVal = verA[idx];
    const vbVal = verB[idx];

    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (cost[parent] <= cVal) break;
      cost[idx] = cost[parent];
      a[idx] = a[parent];
      b[idx] = b[parent];
      verA[idx] = verA[parent];
      verB[idx] = verB[parent];
      idx = parent;
    }

    cost[idx] = cVal;
    a[idx] = aVal;
    b[idx] = bVal;
    verA[idx] = vaVal;
    verB[idx] = vbVal;
  }

  _siftDown(idx) {
    const n = this.size;
    const cost = this.cost;
    const a = this.a;
    const b = this.b;
    const verA = this.verA;
    const verB = this.verB;

    const cVal = cost[idx];
    const aVal = a[idx];
    const bVal = b[idx];
    const vaVal = verA[idx];
    const vbVal = verB[idx];

    const half = n >> 1;
    while (idx < half) {
      let child = (idx << 1) + 1;
      const right = child + 1;
      if (right < n && cost[right] < cost[child]) {
        child = right;
      }
      if (cVal <= cost[child]) break;
      cost[idx] = cost[child];
      a[idx] = a[child];
      b[idx] = b[child];
      verA[idx] = verA[child];
      verB[idx] = verB[child];
      idx = child;
    }

    cost[idx] = cVal;
    a[idx] = aVal;
    b[idx] = bVal;
    verA[idx] = vaVal;
    verB[idx] = vbVal;
  }
}

globalThis.MinHeap = MinHeap;
if (typeof module !== 'undefined' && module.exports) module.exports = MinHeap;