class OutlineAssembler {

  static run(chainGraph, fittedInput, colors) {
      const fitted = Array.isArray(fittedInput) ? fittedInput : ((fittedInput && fittedInput.fitted) || []);
      const strokeFitted = (!Array.isArray(fittedInput) && fittedInput && fittedInput.strokeFitted) ? fittedInput.strokeFitted : null;
      const analysis = chainGraph.analysis || null;
      const kinds = analysis ? analysis.kinds : null;
      const regionCount = colors.L.length;
      const CC = globalThis.ColorConverter;

      const shapes = [];
      if (chainGraph.chains && chainGraph.chains.length > 0 && fitted.length > 0) {
        const byRegion = OutlineAssembler._indexHalfChainsByRegion(chainGraph, regionCount);
        for (let r = 0; r < regionCount; r++) {
          if (kinds && kinds[r] !== 'area') continue;
          const hcs = byRegion[r];
          if (!hcs || hcs.length === 0) continue;

          const loops = OutlineAssembler._loopsForRegion(hcs, chainGraph, fitted);
          if (loops.length === 0) continue;

          const outer = OutlineAssembler._pickOuter(loops);
          if (!outer || outer.segs.length === 0) continue;

          shapes.push({
            kind: 'fill',
            regionId: r,
            fill: CC.oklabToHex(colors.L[r], colors.a[r], colors.b[r]),
            area: outer.absArea,
            segs: outer.segs
          });
        }
        shapes.sort((a, b) => b.area - a.area);
      }

      if (chainGraph.strokeChains && strokeFitted) {
        const strokeShapes = [];
        for (let i = 0; i < chainGraph.strokeChains.length; i++) {
          const sc = chainGraph.strokeChains[i];
          const segs = strokeFitted[i];
          if (!segs || segs.length < 8) continue;
          const r = sc.regionId;
          const fill = (r >= 0 && r < regionCount) ? CC.oklabToHex(colors.L[r], colors.a[r], colors.b[r]) : '#000000';
          strokeShapes.push({
            kind: 'stroke',
            regionId: r,
            fill,
            closed: Boolean(sc.closed),
            strokeWidth: sc.strokeWidth || 1,
            area: 0,
            segs
          });
        }
        strokeShapes.sort((a, b) => b.strokeWidth - a.strokeWidth);
        for (let i = 0; i < strokeShapes.length; i++) {
          shapes.push(strokeShapes[i]);
        }
      }

      return shapes;
    }
  static _indexHalfChainsByRegion(chainGraph, regionCount) {
    const byRegion = Array.from({ length: regionCount }, () => []);
    const chains = chainGraph.chains;
    for (let i = 0; i < chains.length; i++) {
      const c = chains[i];
      if (c.left >= 0 && c.left < regionCount) {
        byRegion[c.left].push(c.id * 2);
      }
      if (c.right >= 0 && c.right < regionCount) {
        byRegion[c.right].push(c.id * 2 + 1);
      }
    }
    return byRegion;
  }

  static _nextHalfChain(slots, vertex, incomingDir) {
    const slot = slots.get(vertex);
    if (!slot) return -1;
    const backDir = (incomingDir + 2) & 3;
    // Clockwise starting just after reversed incoming direction keeps strict 4-connectivity
    for (let step = 1; step <= 4; step++) {
      const dir = (backDir + step) & 3;
      const hc = slot[dir];
      if (hc !== -1) return hc;
    }
    return -1;
  }

  static _loopsForRegion(regionHalfChains, chainGraph, fitted) {
    const chains = chainGraph.chains;
    const slots = chainGraph.slots;
    const visited = new Set();
    const loops = [];

    for (let i = 0; i < regionHalfChains.length; i++) {
      const startHc = regionHalfChains[i];
      if (visited.has(startHc)) continue;

      const startChain = chains[startHc >> 1];
      if (startChain.closed) {
        visited.add(startHc);
        const segs = OutlineAssembler._concatenate([startHc], fitted);
        loops.push({ segs, absArea: Math.abs(OutlineAssembler._signedArea(segs)) });
        continue;
      }

      const loopHcs = [];
      let curHc = startHc;
      let guard = 0;
      const maxSteps = chains.length * 2 + 4;

      while (curHc !== -1 && !visited.has(curHc) && guard++ < maxSteps) {
        visited.add(curHc);
        loopHcs.push(curHc);

        const c = chains[curHc >> 1];
        const fwd = (curHc & 1) === 0;
        const endV = fwd ? c.endV : c.startV;
        const endDir = fwd ? c.endDir : ((c.startDir + 2) & 3);
        const nextHc = OutlineAssembler._nextHalfChain(slots, endV, endDir);
        if (nextHc === startHc) break;
        curHc = nextHc;
      }

      if (loopHcs.length > 0) {
        const segs = OutlineAssembler._concatenate(loopHcs, fitted);
        loops.push({ segs, absArea: Math.abs(OutlineAssembler._signedArea(segs)) });
      }
    }

    return loops;
  }

  static _signedArea(segs) {
    let sum20 = 0;
    for (let i = 0; i < segs.length; i += 8) {
      const x0 = segs[i],     y0 = segs[i + 1];
      const x1 = segs[i + 2], y1 = segs[i + 3];
      const x2 = segs[i + 4], y2 = segs[i + 5];
      const x3 = segs[i + 6], y3 = segs[i + 7];

      sum20 +=
        6 * (x0 * y1 - x1 * y0) +
        3 * (x0 * y2 - x2 * y0) +
        (x0 * y3 - x3 * y0) +
        3 * (x1 * y2 - x2 * y1) +
        3 * (x1 * y3 - x3 * y1) +
        6 * (x2 * y3 - x3 * y2);
    }
    return sum20 / 20;
  }

  static _pickOuter(loops) {
    let best = loops[0];
    for (let i = 1; i < loops.length; i++) {
      if (loops[i].absArea > best.absArea) best = loops[i];
    }
    return best;
  }

  static _concatenate(loopHcs, fitted) {
    let total = 0;
    const chunks = new Array(loopHcs.length);
    for (let i = 0; i < loopHcs.length; i++) {
      const hc = loopHcs[i];
      const segs = fitted[hc >> 1];
      const oriented = (hc & 1) === 0 ? segs : globalThis.BezierFitter.reverse(segs);
      chunks[i] = oriented;
      total += oriented.length;
    }
    const out = new Float32Array(total);
    let off = 0;
    for (let i = 0; i < chunks.length; i++) {
      out.set(chunks[i], off);
      off += chunks[i].length;
    }
    return out;
  }
}

globalThis.OutlineAssembler = OutlineAssembler;
if (typeof module !== 'undefined' && module.exports) module.exports = OutlineAssembler;