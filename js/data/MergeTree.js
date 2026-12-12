class MergeTree {
  constructor(leafCount) {
    const n = Math.max(0, leafCount | 0);
    const maxMerges = n > 0 ? n - 1 : 0;
    this.leafCount = n;
    this.mergeCount = 0;
    this.childA = new Int32Array(maxMerges);
    this.childB = new Int32Array(maxMerges);
    this.cost = new Float64Array(maxMerges);
    this._maxCost = 0;
  }

  record(a, b, rawCost) {
    const idx = this.mergeCount++;
    const eff = rawCost > this._maxCost ? rawCost : this._maxCost;
    this._maxCost = eff;
    this.childA[idx] = a;
    this.childB[idx] = b;
    this.cost[idx] = eff;
    return this.leafCount + idx;
  }

  mergeCountAt(threshold) {
    let lo = 0;
    let hi = this.mergeCount;
    const costs = this.cost;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (costs[mid] <= threshold) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    return lo;
  }

  cut(threshold, leafMap) {
    const k = this.mergeCountAt(threshold);
    const leaves = this.leafCount;
    const uf = new globalThis.UnionFind(leaves + k);
    const childA = this.childA;
    const childB = this.childB;

    for (let i = 0; i < k; i++) {
      const parent = leaves + i;
      uf.union(parent, childA[i]);
      uf.union(parent, childB[i]);
    }

    const rootToId = new Int32Array(leaves + k);
    rootToId.fill(-1);
    const leafTable = new Int32Array(leaves);
    let nextId = 0;

    for (let r = 0; r < leaves; r++) {
      const root = uf.find(r);
      let mapped = rootToId[root];
      if (mapped === -1) {
        mapped = nextId++;
        rootToId[root] = mapped;
      }
      leafTable[r] = mapped;
    }

    const remapped = leafMap.remap(leafTable);
    remapped.count = nextId;
    return remapped;
  }
}

globalThis.MergeTree = MergeTree;
if (typeof module !== 'undefined' && module.exports) module.exports = MergeTree;