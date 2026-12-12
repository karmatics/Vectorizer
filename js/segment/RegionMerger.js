class RegionMerger {

  static run(graph, opts = {}, scale = 1) {
      const s = Math.max(1, Number(opts.scale !== undefined ? opts.scale : scale) || 1);
      const areaScale = s * s;
      const minAreaPx = Math.max(0, Number(opts.minArea !== undefined ? opts.minArea : 12)) * areaScale;
      const refAreaPx = Math.max(1, Number(opts.referenceArea !== undefined ? opts.referenceArea : 1000)) * areaScale;
      const exponent = opts.areaExponent !== undefined ? Number(opts.areaExponent) : 0.6;
      // Hard ceiling: regions whose mean colours differ by more than this DeltaE never merge (minArea absorption excepted)
      const maxDE = opts.maxDeltaE !== undefined ? Number(opts.maxDeltaE) : 20;
      const maxDE2 = maxDE > 0 ? maxDE * maxDE : Infinity;

      const tree = new globalThis.MergeTree(graph.count);
      if (minAreaPx > 0) {
        RegionMerger._absorbSmall(graph, tree, minAreaPx);
      }
      const heap = RegionMerger._buildHeap(graph, refAreaPx, exponent, maxDE2);
      RegionMerger._mergeLoop(graph, tree, heap, refAreaPx, exponent, maxDE2);
      return tree;
    }
  static _absorbSmall(graph, tree, minAreaPx) {
    let changed = true;
    let pass = 0;
    while (changed && pass < 32) {
      changed = false;
      pass++;
      const small = [];
      for (let r = 0; r < graph.count; r++) {
        if (graph.alive[r] && graph.area[r] < minAreaPx && graph.adj[r].size > 0) {
          small.push(r);
        }
      }
      if (small.length === 0) break;
      small.sort((a, b) => graph.area[a] - graph.area[b]);

      for (let i = 0; i < small.length; i++) {
        const r = small[i];
        if (!graph.alive[r] || graph.area[r] >= minAreaPx) continue;
        let bestNb = -1;
        let bestDE2 = Infinity;
        for (const nb of graph.neighbors(r)) {
          if (!graph.alive[nb]) continue;
          const d2 = graph.deltaESq(r, nb);
          if (d2 < bestDE2) {
            bestDE2 = d2;
            bestNb = nb;
          }
        }
        if (bestNb === -1) continue;
        let keep = bestNb;
        let drop = r;
        if (graph.adj[drop].size > graph.adj[keep].size) {
          keep = r;
          drop = bestNb;
        }
        const newNode = tree.record(graph.nodeId[keep], graph.nodeId[drop], 0);
        graph.mergeInto(keep, drop);
        graph.nodeId[keep] = newNode;
        changed = true;
      }
    }
  }

  static _buildHeap(graph, refAreaPx, exponent, maxDE2 = Infinity) {
      const heap = new globalThis.MinHeap(Math.max(64, graph.count * 3));
      for (let a = 0; a < graph.count; a++) {
        if (!graph.alive[a]) continue;
        for (const b of graph.neighbors(a)) {
          if (b <= a || !graph.alive[b]) continue;
          if (graph.deltaESq(a, b) > maxDE2) continue;
          const c = graph.wardCost(a, b, refAreaPx, exponent);
          heap.push(c, a, b, graph.version[a], graph.version[b]);
        }
      }
      return heap;
    }
  static _isStale(entry, graph) {
    return (
      !graph.alive[entry.a] ||
      !graph.alive[entry.b] ||
      graph.version[entry.a] !== entry.verA ||
      graph.version[entry.b] !== entry.verB
    );
  }

  static _mergeLoop(graph, tree, heap, refAreaPx, exponent, maxDE2 = Infinity) {
      const entry = { cost: 0, a: 0, b: 0, verA: 0, verB: 0 };
      while (heap.size > 0) {
        heap.pop(entry);
        if (RegionMerger._isStale(entry, graph)) continue;

        let keep = entry.a;
        let drop = entry.b;
        if (graph.adj[drop].size > graph.adj[keep].size) {
          keep = entry.b;
          drop = entry.a;
        }

        const newNode = tree.record(graph.nodeId[keep], graph.nodeId[drop], entry.cost);
        graph.mergeInto(keep, drop);
        graph.nodeId[keep] = newNode;

        const verKeep = graph.version[keep];
        for (const nb of graph.neighbors(keep)) {
          if (!graph.alive[nb]) continue;
          if (graph.deltaESq(keep, nb) > maxDE2) continue;
          const c = graph.wardCost(keep, nb, refAreaPx, exponent);
          heap.push(c, keep, nb, verKeep, graph.version[nb]);
        }
      }
    }
}

globalThis.RegionMerger = RegionMerger;
if (typeof module !== 'undefined' && module.exports) module.exports = RegionMerger;