class UnionFind {
  constructor(size) {
    const n = Math.max(0, size | 0);
    this.parent = new Int32Array(n);
    this.rank = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      this.parent[i] = i;
    }
  }

  find(x) {
    const parent = this.parent;
    let root = x;
    while (parent[root] !== root) {
      root = parent[root];
    }
    let cur = x;
    while (cur !== root) {
      const next = parent[cur];
      parent[cur] = root;
      cur = next;
    }
    return root;
  }

  union(a, b) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return ra;
    const rank = this.rank;
    if (rank[ra] < rank[rb]) {
      this.parent[ra] = rb;
      return rb;
    }
    if (rank[ra] > rank[rb]) {
      this.parent[rb] = ra;
      return ra;
    }
    this.parent[rb] = ra;
    rank[ra]++;
    return ra;
  }

  connected(a, b) {
    return this.find(a) === this.find(b);
  }
}

globalThis.UnionFind = UnionFind;
if (typeof module !== 'undefined' && module.exports) module.exports = UnionFind;