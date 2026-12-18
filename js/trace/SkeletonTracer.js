class SkeletonTracer {
  static run(skeletons, opts = {}) {
    const strokeChains = [];
    const list = Array.isArray(skeletons) ? skeletons : [skeletons];
    for (let i = 0; i < list.length; i++) {
      const skel = list[i];
      if (!skel) continue;
      const chains = SkeletonTracer.traceRegion(skel, strokeChains.length, opts);
      for (let j = 0; j < chains.length; j++) {
        strokeChains.push(chains[j]);
      }
    }
    return strokeChains;
  }

  static traceRegion(skel, startId = 0, opts = {}) {
    const graph = SkeletonTracer._buildGraph(skel);
    if (graph.nodes.length === 0) return [];

    const elemChains = SkeletonTracer._extractElementaryChains(graph);
    if (elemChains.length === 0) return [];

    const mergeCos = opts.junctionMergeCos !== undefined ? Number(opts.junctionMergeCos) : -0.75;
    const pairs = SkeletonTracer._pairJunctionChains(graph, elemChains, skel, mergeCos);
    return SkeletonTracer._stitchChains(elemChains, pairs, skel, graph.nodes, startId);
  }

  static _buildGraph(skel) {
    const bw = skel.bw;
    const bh = skel.bh;
    const mask = skel.mask;
    const n = bw * bh;
    const nodeOfPixel = new Int32Array(n);
    nodeOfPixel.fill(-1);
    const nodes = [];

    for (let y = 1; y < bh - 1; y++) {
      const row = y * bw;
      for (let x = 1; x < bw - 1; x++) {
        const idx = row + x;
        if (mask[idx]) {
          nodeOfPixel[idx] = nodes.length;
          nodes.push(idx);
        }
      }
    }

    const adj = Array.from({ length: nodes.length }, () => []);
    for (let u = 0; u < nodes.length; u++) {
      const idx = nodes[u];
      const addNb = (nbIdx) => {
        const v = nodeOfPixel[nbIdx];
        if (v !== -1) adj[u].push(v);
      };

      const hasN = mask[idx - bw];
      const hasE = mask[idx + 1];
      const hasS = mask[idx + bw];
      const hasW = mask[idx - 1];
      if (hasN) addNb(idx - bw);
      if (hasE) addNb(idx + 1);
      if (hasS) addNb(idx + bw);
      if (hasW) addNb(idx - 1);

      if (!hasN && !hasE && mask[idx - bw + 1]) addNb(idx - bw + 1);
      if (!hasS && !hasE && mask[idx + bw + 1]) addNb(idx + bw + 1);
      if (!hasS && !hasW && mask[idx + bw - 1]) addNb(idx + bw - 1);
      if (!hasN && !hasW && mask[idx - bw - 1]) addNb(idx - bw - 1);
    }

    return { nodes, adj, nodeOfPixel };
  }

  static _extractElementaryChains(graph) {
    const { nodes, adj } = graph;
    const nodeCount = nodes.length;
    const visitedEdge = new Set();
    const edgeKey = (a, b) => (a < b ? a * nodeCount + b : b * nodeCount + a);
    const chains = [];

    const walkFrom = (startU, nextV, stopAtKey) => {
      const path = [startU];
      let prev = startU;
      let cur = nextV;
      visitedEdge.add(edgeKey(startU, nextV));

      while (true) {
        path.push(cur);
        const deg = adj[cur].length;
        if (stopAtKey && deg !== 2) {
          return { path, closed: false, startNode: startU, endNode: cur };
        }
        if (!stopAtKey && cur === startU) {
          path.pop();
          return { path, closed: true, startNode: startU, endNode: startU };
        }

        let nxt = -1;
        for (let i = 0; i < deg; i++) {
          const cand = adj[cur][i];
          if (cand !== prev) {
            nxt = cand;
            break;
          }
        }
        if (nxt === -1) {
          return { path, closed: false, startNode: startU, endNode: cur };
        }
        const ek = edgeKey(cur, nxt);
        if (visitedEdge.has(ek)) {
          if (!stopAtKey && nxt === startU) {
            return { path, closed: true, startNode: startU, endNode: startU };
          }
          return { path, closed: false, startNode: startU, endNode: cur };
        }
        visitedEdge.add(ek);
        prev = cur;
        cur = nxt;
      }
    };

    for (let u = 0; u < nodeCount; u++) {
      const deg = adj[u].length;
      if (deg === 0) {
        chains.push({ path: [u], closed: false, startNode: u, endNode: u, isDot: true });
        continue;
      }
      if (deg === 2) continue;
      for (let i = 0; i < deg; i++) {
        const v = adj[u][i];
        if (!visitedEdge.has(edgeKey(u, v))) {
          chains.push(walkFrom(u, v, true));
        }
      }
    }

    for (let u = 0; u < nodeCount; u++) {
      const deg = adj[u].length;
      if (deg !== 2) continue;
      for (let i = 0; i < deg; i++) {
        const v = adj[u][i];
        if (!visitedEdge.has(edgeKey(u, v))) {
          chains.push(walkFrom(u, v, false));
        }
      }
    }

    return chains;
  }

  static _pairJunctionChains(graph, elemChains, skel, mergeCos) {
    const { nodes, adj } = graph;
    const byNode = new Map();

    const addEnd = (nodeId, endCode) => {
      let arr = byNode.get(nodeId);
      if (!arr) {
        arr = [];
        byNode.set(nodeId, arr);
      }
      arr.push(endCode);
    };

    for (let i = 0; i < elemChains.length; i++) {
      const c = elemChains[i];
      if (c.closed || c.isDot) continue;
      addEnd(c.startNode, i * 2);
      addEnd(c.endNode, i * 2 + 1);
    }

    const pairs = new Int32Array(elemChains.length * 2);
    pairs.fill(-1);

    for (const [nodeId, ends] of byNode.entries()) {
      if (adj[nodeId].length < 3 || ends.length < 2) continue;

      const dirs = ends.map((ec) =>
        SkeletonTracer._endDirection(elemChains[ec >> 1], (ec & 1) === 0, nodes, skel)
      );
      const candidates = [];
      for (let i = 0; i < ends.length; i++) {
        for (let j = i + 1; j < ends.length; j++) {
          const ecA = ends[i];
          const ecB = ends[j];
          if ((ecA >> 1) === (ecB >> 1)) continue;
          const dot = dirs[i][0] * dirs[j][0] + dirs[i][1] * dirs[j][1];
          if (dot <= mergeCos) {
            candidates.push({ i, j, dot });
          }
        }
      }

      candidates.sort((a, b) => a.dot - b.dot);
      const used = new Uint8Array(ends.length);
      for (let k = 0; k < candidates.length; k++) {
        const { i, j } = candidates[k];
        if (used[i] || used[j]) continue;
        used[i] = 1;
        used[j] = 1;
        const ecA = ends[i];
        const ecB = ends[j];
        pairs[ecA] = ecB;
        pairs[ecB] = ecA;
      }
    }

    return pairs;
  }

  static _endDirection(chain, fromStart, nodes, skel) {
    const p = chain.path;
    const len = p.length;
    if (len < 2) return [1, 0];
    const step = Math.min(5, len - 1);
    const aPix = nodes[fromStart ? p[0] : p[len - 1]];
    const bPix = nodes[fromStart ? p[step] : p[len - 1 - step]];
    const dx = skel.posX[bPix] - skel.posX[aPix];
    const dy = skel.posY[bPix] - skel.posY[aPix];
    const d = Math.hypot(dx, dy);
    return d > 1e-9 ? [dx / d, dy / d] : [1, 0];
  }

  static _stitchChains(elemChains, pairs, skel, nodes, startId) {
    const m = elemChains.length;
    const used = new Uint8Array(m);
    const out = [];

    const appendPathCoords = (coords, path, rev, skipFirst) => {
      const start = skipFirst ? 1 : 0;
      const len = path.length;
      for (let k = start; k < len; k++) {
        const nid = path[rev ? len - 1 - k : k];
        const pix = nodes[nid];
        coords.push(skel.posX[pix], skel.posY[pix]);
      }
    };

    const emitStroke = (coords, closed) => {
      out.push({
        id: startId + out.length,
        pts: new Float32Array(coords),
        closed,
        regionId: skel.regionId,
        strokeWidth: skel.strokeWidth
      });
    };

    for (let i = 0; i < m; i++) {
      if (used[i]) continue;
      const c = elemChains[i];

      if (c.isDot) {
        used[i] = 1;
        const pix = nodes[c.path[0]];
        const x = skel.posX[pix];
        const y = skel.posY[pix];
        emitStroke([x - 0.01, y, x + 0.01, y], false);
        continue;
      }

      if (c.closed) {
        used[i] = 1;
        const coords = [];
        appendPathCoords(coords, c.path, false, false);
        emitStroke(coords, true);
        continue;
      }

      for (let endBit = 0; endBit < 2; endBit++) {
        const startEc = i * 2 + endBit;
        if (pairs[startEc] !== -1 || used[i]) continue;

        const coords = [];
        let curEc = startEc;
        let first = true;
        while (curEc !== -1) {
          const ci = curEc >> 1;
          if (used[ci]) break;
          used[ci] = 1;
          const rev = (curEc & 1) === 1;
          appendPathCoords(coords, elemChains[ci].path, rev, !first);
          first = false;
          const exitEc = curEc ^ 1;
          curEc = pairs[exitEc];
        }
        emitStroke(coords, false);
      }
    }

    for (let i = 0; i < m; i++) {
      if (used[i]) continue;
      const coords = [];
      let curEc = i * 2;
      let first = true;
      while (curEc !== -1) {
        const ci = curEc >> 1;
        if (used[ci]) break;
        used[ci] = 1;
        const rev = (curEc & 1) === 1;
        appendPathCoords(coords, elemChains[ci].path, rev, !first);
        first = false;
        const exitEc = curEc ^ 1;
        curEc = pairs[exitEc];
      }
      if (coords.length >= 4) {
        coords.pop();
        coords.pop();
      }
      emitStroke(coords, true);
    }

    return out;
  }
}

globalThis.SkeletonTracer = SkeletonTracer;
if (typeof module !== 'undefined' && module.exports) module.exports = SkeletonTracer;