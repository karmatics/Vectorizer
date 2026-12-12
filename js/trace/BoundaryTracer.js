class BoundaryTracer {
  static DX = [0, 1, 0, -1];
  static DY = [-1, 0, 1, 0];

  static run(labelMap) {
    const w = labelMap.width;
    const h = labelMap.height;
    const labels = labelMap.labels;

    const { hEdges, vEdges } = BoundaryTracer._collectEdges(labels, w, h);
    const { isJunction, junctions } = BoundaryTracer._findJunctions(hEdges, vEdges, w, h);
    const chains = BoundaryTracer._walkChains(labels, w, h, hEdges, vEdges, isJunction, junctions);
    const slots = BoundaryTracer._buildSlots(chains);

    return new globalThis.ChainGraph(w, h, junctions, chains, slots);
  }

  static _labelAt(labels, w, h, px, py) {
    if (px < 0 || px >= w || py < 0 || py >= h) return -1;
    return labels[py * w + px];
  }

  static _collectEdges(labels, w, h) {
    const hEdges = new Uint8Array(w * (h + 1));
    const vEdges = new Uint8Array((w + 1) * h);

    // Horizontal crack edges at (vx, vy) -> (vx+1, vy)
    for (let vy = 0; vy <= h; vy++) {
      const row = vy * w;
      for (let vx = 0; vx < w; vx++) {
        const top = vy > 0 ? labels[(vy - 1) * w + vx] : -1;
        const bot = vy < h ? labels[vy * w + vx] : -1;
        if (top !== bot) hEdges[row + vx] = 1;
      }
    }

    // Vertical crack edges at (vx, vy) -> (vx, vy+1)
    const vStride = w + 1;
    for (let vy = 0; vy < h; vy++) {
      const row = vy * vStride;
      const pRow = vy * w;
      for (let vx = 0; vx <= w; vx++) {
        const left = vx > 0 ? labels[pRow + vx - 1] : -1;
        const right = vx < w ? labels[pRow + vx] : -1;
        if (left !== right) vEdges[row + vx] = 1;
      }
    }

    return { hEdges, vEdges };
  }

  static _findJunctions(hEdges, vEdges, w, h) {
    const stride = w + 1;
    const isJunction = new Uint8Array(stride * (h + 1));
    const junctions = [];

    for (let vy = 0; vy <= h; vy++) {
      const hRow = vy * w;
      const vRow = vy * stride;
      const vPrev = (vy - 1) * stride;
      for (let vx = 0; vx <= w; vx++) {
        let deg = 0;
        if (vx > 0 && hEdges[hRow + vx - 1]) deg++;
        if (vx < w && hEdges[hRow + vx]) deg++;
        if (vy > 0 && vEdges[vPrev + vx]) deg++;
        if (vy < h && vEdges[vRow + vx]) deg++;
        if (deg >= 3) {
          const vid = vRow + vx;
          isJunction[vid] = 1;
          junctions.push(vid);
        }
      }
    }

    return { isJunction, junctions };
  }

  static _edgeState(vx, vy, dir, w, h, hEdges, vEdges) {
    if (dir === 0) return vy > 0 ? vEdges[(vy - 1) * (w + 1) + vx] : 0;
    if (dir === 1) return vx < w ? hEdges[vy * w + vx] : 0;
    if (dir === 2) return vy < h ? vEdges[vy * (w + 1) + vx] : 0;
    return vx > 0 ? hEdges[vy * w + vx - 1] : 0;
  }

  static _markEdgeVisited(vx, vy, dir, w, hEdges, vEdges) {
    if (dir === 0) vEdges[(vy - 1) * (w + 1) + vx] |= 2;
    else if (dir === 1) hEdges[vy * w + vx] |= 2;
    else if (dir === 2) vEdges[vy * (w + 1) + vx] |= 2;
    else hEdges[vy * w + vx - 1] |= 2;
  }

  static _sideLabels(labels, w, h, vx, vy, dir) {
    if (dir === 0) {
      return {
        left: BoundaryTracer._labelAt(labels, w, h, vx - 1, vy - 1),
        right: BoundaryTracer._labelAt(labels, w, h, vx, vy - 1)
      };
    }
    if (dir === 1) {
      return {
        left: BoundaryTracer._labelAt(labels, w, h, vx, vy - 1),
        right: BoundaryTracer._labelAt(labels, w, h, vx, vy)
      };
    }
    if (dir === 2) {
      return {
        left: BoundaryTracer._labelAt(labels, w, h, vx, vy),
        right: BoundaryTracer._labelAt(labels, w, h, vx - 1, vy)
      };
    }
    return {
      left: BoundaryTracer._labelAt(labels, w, h, vx - 1, vy),
      right: BoundaryTracer._labelAt(labels, w, h, vx - 1, vy - 1)
    };
  }

  static _walkSingleChain(labels, w, h, hEdges, vEdges, isJunction, startVx, startVy, startDir, stopAtJunction, id) {
    const stride = w + 1;
    const DX = BoundaryTracer.DX;
    const DY = BoundaryTracer.DY;
    const startV = startVy * stride + startVx;
    const sides = BoundaryTracer._sideLabels(labels, w, h, startVx, startVy, startDir);

    const coords = [startVx, startVy];
    let vx = startVx;
    let vy = startVy;
    let dir = startDir;

    while (true) {
      BoundaryTracer._markEdgeVisited(vx, vy, dir, w, hEdges, vEdges);
      vx += DX[dir];
      vy += DY[dir];
      const curV = vy * stride + vx;

      if (stopAtJunction) {
        coords.push(vx, vy);
        if (isJunction[curV]) {
          return {
            id,
            pts: new Float32Array(coords),
            closed: false,
            startV,
            endV: curV,
            startDir,
            endDir: dir,
            left: sides.left,
            right: sides.right
          };
        }
      } else {
        if (curV === startV) {
          return {
            id,
            pts: new Float32Array(coords),
            closed: true,
            startV,
            endV: curV,
            startDir,
            endDir: dir,
            left: sides.left,
            right: sides.right
          };
        }
        coords.push(vx, vy);
      }

      // Degree-2 vertex: pick the unique outgoing edge other than the reverse direction
      const backDir = (dir + 2) & 3;
      let nextDir = -1;
      for (let d = 0; d < 4; d++) {
        if (d === backDir) continue;
        if (BoundaryTracer._edgeState(vx, vy, d, w, h, hEdges, vEdges) === 1) {
          nextDir = d;
          break;
        }
      }
      if (nextDir === -1) break;
      dir = nextDir;
    }

    return {
      id,
      pts: new Float32Array(coords),
      closed: !stopAtJunction,
      startV,
      endV: vy * stride + vx,
      startDir,
      endDir: dir,
      left: sides.left,
      right: sides.right
    };
  }

  static _walkChains(labels, w, h, hEdges, vEdges, isJunction, junctions) {
    const stride = w + 1;
    const chains = [];

    // Pass 1: Walk every chain starting at a junction (degree >= 3)
    for (let i = 0; i < junctions.length; i++) {
      const vid = junctions[i];
      const vx = vid % stride;
      const vy = (vid - vx) / stride;
      for (let d = 0; d < 4; d++) {
        if (BoundaryTracer._edgeState(vx, vy, d, w, h, hEdges, vEdges) === 1) {
          const chain = BoundaryTracer._walkSingleChain(
            labels, w, h, hEdges, vEdges, isJunction, vx, vy, d, true, chains.length
          );
          chains.push(chain);
        }
      }
    }

    // Pass 2: Pick up closed loops containing no junctions
    for (let vy = 0; vy <= h; vy++) {
      const row = vy * w;
      for (let vx = 0; vx < w; vx++) {
        if (hEdges[row + vx] === 1) {
          const chain = BoundaryTracer._walkSingleChain(
            labels, w, h, hEdges, vEdges, isJunction, vx, vy, 1, false, chains.length
          );
          chains.push(chain);
        }
      }
    }

    return chains;
  }

  static _buildSlots(chains) {
    const slots = new Map();
    const getSlot = (vid) => {
      let arr = slots.get(vid);
      if (!arr) {
        arr = new Int32Array(4);
        arr.fill(-1);
        slots.set(vid, arr);
      }
      return arr;
    };

    for (let i = 0; i < chains.length; i++) {
      const c = chains[i];
      if (c.closed) continue;
      getSlot(c.startV)[c.startDir] = c.id * 2;
      getSlot(c.endV)[(c.endDir + 2) & 3] = c.id * 2 + 1;
    }
    return slots;
  }
}

globalThis.BoundaryTracer = BoundaryTracer;
if (typeof module !== 'undefined' && module.exports) module.exports = BoundaryTracer;