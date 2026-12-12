class RegionGraphBuilder {
  static run(labelMap, lab) {
    const w = labelMap.width;
    const h = labelMap.height;
    const labels = labelMap.labels;
    const graph = new globalThis.RegionGraph(labelMap.count);

    const area = graph.area;
    const sumL = graph.sumL;
    const sumA = graph.sumA;
    const sumB = graph.sumB;
    const alive = graph.alive;
    const L = lab.L;
    const A = lab.a;
    const B = lab.b;

    for (let y = 0; y < h; y++) {
      const row = y * w;
      const hasDown = y + 1 < h;
      for (let x = 0; x < w; x++) {
        const i = row + x;
        const r = labels[i];
        if (r < 0) continue;

        area[r]++;
        sumL[r] += L[i];
        sumA[r] += A[i];
        sumB[r] += B[i];
        alive[r] = 1;

        if (x + 1 < w) {
          const rRight = labels[i + 1];
          if (rRight !== r && rRight >= 0) {
            graph.addEdge(r, rRight, 1);
          }
        }
        if (hasDown) {
          const rDown = labels[i + w];
          if (rDown !== r && rDown >= 0) {
            graph.addEdge(r, rDown, 1);
          }
        }
      }
    }
    return graph;
  }
}

globalThis.RegionGraphBuilder = RegionGraphBuilder;
if (typeof module !== 'undefined' && module.exports) module.exports = RegionGraphBuilder;