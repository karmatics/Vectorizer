class RegionGraph {
  constructor(count) {
    const n = Math.max(0, count | 0);
    this.count = n;
    this.area = new Int32Array(n);
    this.sumL = new Float64Array(n);
    this.sumA = new Float64Array(n);
    this.sumB = new Float64Array(n);
    this.alive = new Uint8Array(n);
    this.version = new Int32Array(n);
    this.nodeId = new Int32Array(n);
    this.adj = new Array(n);

    for (let i = 0; i < n; i++) {
      this.nodeId[i] = i;
      this.adj[i] = new Map();
    }
  }

  addEdge(a, b, weight = 1) {
    if (a === b || a < 0 || b < 0) return;
    const mapA = this.adj[a];
    const mapB = this.adj[b];
    mapA.set(b, (mapA.get(b) || 0) + weight);
    mapB.set(a, (mapB.get(a) || 0) + weight);
  }

  mean(r, out) {
    const dst = out || new Float32Array(3);
    const n = this.area[r];
    if (n > 0) {
      const inv = 1 / n;
      dst[0] = this.sumL[r] * inv;
      dst[1] = this.sumA[r] * inv;
      dst[2] = this.sumB[r] * inv;
    } else {
      dst[0] = 0;
      dst[1] = 0;
      dst[2] = 0;
    }
    return dst;
  }

  neighbors(r) {
    return this.adj[r].keys();
  }

  deltaESq(a, b) {
    const na = this.area[a];
    const nb = this.area[b];
    if (na <= 0 || nb <= 0) return 0;
    const dL = (this.sumL[a] / na) - (this.sumL[b] / nb);
    const da = (this.sumA[a] / na) - (this.sumA[b] / nb);
    const db = (this.sumB[a] / na) - (this.sumB[b] / nb);
    return 10000 * (dL * dL + da * da + db * db);
  }

  wardCost(a, b, refArea, exponent = 1.0) {
    const na = this.area[a];
    const nb = this.area[b];
    if (na <= 0 || nb <= 0) return 0;
    const h = (na * nb) / (na + nb);
    const ratio = h / Math.max(1e-9, refArea);
    const factor = exponent === 1.0 ? ratio : Math.pow(ratio, exponent);
    return factor * this.deltaESq(a, b);
  }

  mergeInto(keep, drop) {
    if (keep === drop || !this.alive[keep] || !this.alive[drop]) return;

    this.area[keep] += this.area[drop];
    this.sumL[keep] += this.sumL[drop];
    this.sumA[keep] += this.sumA[drop];
    this.sumB[keep] += this.sumB[drop];
    this.alive[drop] = 0;
    this.version[keep]++;
    this.version[drop]++;

    const keepMap = this.adj[keep];
    const dropMap = this.adj[drop];
    keepMap.delete(drop);

    for (const [nb, w] of dropMap.entries()) {
      const nbMap = this.adj[nb];
      nbMap.delete(drop);
      if (nb === keep) continue;
      keepMap.set(nb, (keepMap.get(nb) || 0) + w);
      nbMap.set(keep, (nbMap.get(keep) || 0) + w);
    }
    dropMap.clear();
  }
}

globalThis.RegionGraph = RegionGraph;
if (typeof module !== 'undefined' && module.exports) module.exports = RegionGraph;