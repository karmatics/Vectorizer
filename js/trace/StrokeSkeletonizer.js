class StrokeSkeletonizer {
  static INF = 1e12;

  static analyzeRegions(labelMap, colors, opts = {}) {
    const w = labelMap.width;
    const h = labelMap.height;
    const labels = labelMap.labels;
    const count = labelMap.count;
    const scale = Math.max(1, Number(opts.scale) || 1);
    const maxStrokeWorking = Math.max(1, Number(opts.maxStrokeWidth || 14) * scale);
    const mode = opts.mode || 'filled';

    const stats = StrokeSkeletonizer._collectRegionStats(labels, w, h, count);
    const bgRegion = StrokeSkeletonizer._findDominantBorderRegion(stats, count);
    const isBg = StrokeSkeletonizer._markBackgroundRegions(stats, colors, bgRegion, count);
    const kinds = new Array(count).fill('area');

    if (mode === 'filled') {
      return { kinds, stats, bgRegion, isBg };
    }

    for (let r = 0; r < count; r++) {
      if (stats[r].area === 0) {
        kinds[r] = 'empty';
        continue;
      }
      if (isBg[r]) {
        kinds[r] = mode === 'centerline' ? 'background' : 'area';
        continue;
      }
      if (mode === 'centerline') {
        kinds[r] = 'stroke';
        continue;
      }

      const st = stats[r];
      const edt = StrokeSkeletonizer.computeRegionEDT(labels, w, h, r, st);
      const maxWidth = Math.max(1, 2 * edt.maxDist - 1);
      const p90Width = Math.max(1, 2 * edt.p90Dist - 1);
      st.maxWidth = maxWidth;
      st.p90Width = p90Width;

      const isThin = p90Width <= maxStrokeWorking && maxWidth <= maxStrokeWorking * 1.4;
      const isElongated = (st.perimeter * st.perimeter) / Math.max(1, 4 * Math.PI * st.area) >= 2.2
        || p90Width <= 2.5 * scale;
      kinds[r] = (isThin && isElongated) ? 'stroke' : 'area';
    }

    return { kinds, stats, bgRegion, isBg };
  }

  static extractSkeleton(labelMap, regionId, regionStat, opts = {}) {
    const w = labelMap.width;
    const h = labelMap.height;
    const labels = labelMap.labels;
    const pad = 1;
    const x0 = regionStat.minX;
    const y0 = regionStat.minY;
    const rw = regionStat.maxX - x0 + 1;
    const rh = regionStat.maxY - y0 + 1;
    const bw = rw + 2 * pad;
    const bh = rh + 2 * pad;

    const origMask = new Uint8Array(bw * bh);
    for (let y = 0; y < rh; y++) {
      const srcRow = (y0 + y) * w + x0;
      const dstRow = (y + pad) * bw + pad;
      for (let x = 0; x < rw; x++) {
        if (labels[srcRow + x] === regionId) origMask[dstRow + x] = 1;
      }
    }

    const edt = StrokeSkeletonizer.computeRegionEDT(labels, w, h, regionId, regionStat);
    const skel = StrokeSkeletonizer._thinZhangSuen(origMask, bw, bh, edt.distSq);

    const spurLimit = Math.max(2, Math.round((opts.spurFactor !== undefined ? opts.spurFactor : 1.35) * edt.p90Dist));
    StrokeSkeletonizer._pruneSpurs(skel, bw, bh, edt.distSq, spurLimit);

    const centered = StrokeSkeletonizer._computeCenteredCoords(skel, origMask, bw, bh, x0 - pad, y0 - pad);
    const skelLen = StrokeSkeletonizer._skeletonArcLength(skel, bw, bh);
    const meanWidth = skelLen > 0 ? Math.max(1, regionStat.area / skelLen) : Math.max(1, 2 * edt.p90Dist - 1);

    return {
      regionId,
      bw,
      bh,
      offsetX: x0 - pad,
      offsetY: y0 - pad,
      mask: skel,
      origMask,
      posX: centered.posX,
      posY: centered.posY,
      distSq: edt.distSq,
      strokeWidth: Math.min(meanWidth, Math.max(1, 2 * edt.maxDist)),
      skelLength: skelLen
    };
  }

  static computeRegionEDT(labels, w, h, regionId, st) {
    const pad = 1;
    const x0 = st.minX;
    const y0 = st.minY;
    const rw = st.maxX - x0 + 1;
    const rh = st.maxY - y0 + 1;
    const bw = rw + 2 * pad;
    const bh = rh + 2 * pad;
    const n = bw * bh;
    const INF = StrokeSkeletonizer.INF;

    const f = new Float64Array(n);
    f.fill(INF);
    for (let by = 0; by < bh; by++) {
      const gy = y0 - pad + by;
      const row = by * bw;
      for (let bx = 0; bx < bw; bx++) {
        const gx = x0 - pad + bx;
        if (gx < 0 || gx >= w || gy < 0 || gy >= h) continue;
        if (labels[gy * w + gx] !== regionId) {
          f[row + bx] = 0;
        }
      }
    }

    const maxDim = Math.max(bw, bh);
    const scratchF = new Float64Array(maxDim);
    const scratchD = new Float64Array(maxDim);
    const v = new Int32Array(maxDim);
    const z = new Float64Array(maxDim + 1);
    const pass1 = new Float64Array(n);
    const distSq = new Float64Array(n);

    for (let bx = 0; bx < bw; bx++) {
      for (let by = 0; by < bh; by++) scratchF[by] = f[by * bw + bx];
      StrokeSkeletonizer._edt1d(scratchF, scratchD, v, z, bh);
      for (let by = 0; by < bh; by++) pass1[by * bw + bx] = scratchD[by];
    }

    for (let by = 0; by < bh; by++) {
      const row = by * bw;
      for (let bx = 0; bx < bw; bx++) scratchF[bx] = pass1[row + bx];
      StrokeSkeletonizer._edt1d(scratchF, scratchD, v, z, bw);
      for (let bx = 0; bx < bw; bx++) distSq[row + bx] = scratchD[bx];
    }

    const innerDists = [];
    let maxDist = 0;
    for (let y = 0; y < rh; y++) {
      const srcRow = (y0 + y) * w + x0;
      const dstRow = (y + pad) * bw + pad;
      for (let x = 0; x < rw; x++) {
        if (labels[srcRow + x] === regionId) {
          const d = Math.sqrt(Math.min(INF, distSq[dstRow + x]));
          if (d < 1e5) {
            innerDists.push(d);
            if (d > maxDist) maxDist = d;
          }
        }
      }
    }

    let p90Dist = 1;
    if (innerDists.length > 0) {
      innerDists.sort((a, b) => a - b);
      p90Dist = innerDists[Math.min(innerDists.length - 1, Math.floor(innerDists.length * 0.9))];
    } else if (maxDist === 0) {
      maxDist = 1;
    }

    return { distSq, bw, bh, maxDist, p90Dist };
  }

  static _edt1d(f, d, v, z, n) {
    const INF = StrokeSkeletonizer.INF;
    let k = 0;
    let hasFinite = f[0] < INF;
    v[0] = 0;
    z[0] = -1e18;
    z[1] = 1e18;

    for (let q = 1; q < n; q++) {
      if (f[q] >= INF) continue;
      if (!hasFinite) {
        v[0] = q;
        z[0] = -1e18;
        z[1] = 1e18;
        hasFinite = true;
        continue;
      }
      let s;
      while (true) {
        const r = v[k];
        s = ((f[q] + q * q) - (f[r] + r * r)) / (2 * q - 2 * r);
        if (s <= z[k] && k > 0) {
          k--;
        } else {
          break;
        }
      }
      if (s <= z[k]) {
        v[k] = q;
      } else {
        k++;
        v[k] = q;
        z[k] = s;
        z[k + 1] = 1e18;
      }
    }

    if (!hasFinite) {
      for (let q = 0; q < n; q++) d[q] = INF;
      return;
    }

    let idx = 0;
    for (let q = 0; q < n; q++) {
      while (z[idx + 1] < q) idx++;
      const r = v[idx];
      const dx = q - r;
      d[q] = dx * dx + f[r];
    }
  }

  static _thinZhangSuen(origMask, bw, bh, distSq) {
    const skel = new Uint8Array(origMask);
    const toRemove = [];
    let changed = true;
    let guard = 0;

    while (changed && guard++ < 512) {
      changed = false;
      for (let step = 0; step < 2; step++) {
        toRemove.length = 0;
        for (let y = 1; y < bh - 1; y++) {
          const rUp = (y - 1) * bw;
          const rCur = y * bw;
          const rDn = (y + 1) * bw;
          for (let x = 1; x < bw - 1; x++) {
            const idx = rCur + x;
            if (!skel[idx]) continue;

            const p2 = skel[rUp + x];
            const p3 = skel[rUp + x + 1];
            const p4 = skel[rCur + x + 1];
            const p5 = skel[rDn + x + 1];
            const p6 = skel[rDn + x];
            const p7 = skel[rDn + x - 1];
            const p8 = skel[rCur + x - 1];
            const p9 = skel[rUp + x - 1];

            const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
            if (B < 2 || B > 6) continue;

            let A = 0;
            if (!p2 && p3) A++;
            if (!p3 && p4) A++;
            if (!p4 && p5) A++;
            if (!p5 && p6) A++;
            if (!p6 && p7) A++;
            if (!p7 && p8) A++;
            if (!p8 && p9) A++;
            if (!p9 && p2) A++;
            if (A !== 1) continue;

            if (step === 0) {
              if (p2 * p4 * p6 !== 0 || p4 * p6 * p8 !== 0) continue;
            } else {
              if (p2 * p4 * p8 !== 0 || p2 * p6 * p8 !== 0) continue;
            }
            toRemove.push(idx);
          }
        }

        if (toRemove.length > 0) {
          let remain = 0;
          for (let i = 0; i < skel.length; i++) if (skel[i]) remain++;
          if (toRemove.length >= remain && remain > 0) {
            let bestIdx = toRemove[0];
            let bestD = distSq ? distSq[bestIdx] : 0;
            for (let i = 1; i < toRemove.length; i++) {
              const d = distSq ? distSq[toRemove[i]] : 0;
              if (d > bestD) { bestD = d; bestIdx = toRemove[i]; }
            }
            for (let i = 0; i < toRemove.length; i++) {
              if (toRemove[i] !== bestIdx) skel[toRemove[i]] = 0;
            }
            changed = false;
            break;
          }
          for (let i = 0; i < toRemove.length; i++) skel[toRemove[i]] = 0;
          changed = true;
        }
      }
    }

    return skel;
  }

  static _pruneSpurs(skel, bw, bh, distSq, maxLen) {
    if (maxLen <= 0) return;
    const dirs = [-bw, -bw + 1, 1, bw + 1, bw, bw - 1, -1, -bw - 1];
    const degOf = (idx) => {
      let d = 0;
      for (let k = 0; k < 8; k++) if (skel[idx + dirs[k]]) d++;
      return d;
    };

    for (let pass = 0; pass < 3; pass++) {
      let prunedAny = false;
      for (let y = 1; y < bh - 1; y++) {
        const row = y * bw;
        for (let x = 1; x < bw - 1; x++) {
          const tip = row + x;
          if (!skel[tip] || degOf(tip) !== 1) continue;

          const branch = [tip];
          let prev = -1;
          let cur = tip;
          let hitJunction = false;

          while (branch.length <= maxLen + 1) {
            let next = -1;
            let deg = 0;
            for (let k = 0; k < 8; k++) {
              const nb = cur + dirs[k];
              if (!skel[nb]) continue;
              deg++;
              if (nb !== prev) next = nb;
            }
            if (cur !== tip && deg >= 3) {
              hitJunction = true;
              break;
            }
            if (cur !== tip && deg <= 1) break;
            if (next === -1) break;
            branch.push(next);
            prev = cur;
            cur = next;
          }

          if (hitJunction) {
            const jDist = distSq ? Math.sqrt(Math.min(StrokeSkeletonizer.INF, distSq[cur])) : 1;
            const localLimit = Math.min(maxLen, Math.max(2, Math.round(jDist * 1.4)));
            if (branch.length - 1 <= localLimit) {
              for (let i = 0; i < branch.length - 1; i++) skel[branch[i]] = 0;
              prunedAny = true;
            }
          }
        }
      }
      if (!prunedAny) break;
    }
  }

  static _computeCenteredCoords(skel, origMask, bw, bh, originX, originY) {
      const n = bw * bh;
      const posX = new Float32Array(n);
      const posY = new Float32Array(n);
      const dirs = [-bw, -bw + 1, 1, bw + 1, bw, bw - 1, -1, -bw - 1];

      for (let y = 1; y < bh - 1; y++) {
        const row = y * bw;
        for (let x = 1; x < bw - 1; x++) {
          const idx = row + x;
          if (!skel[idx]) continue;

          let cx = originX + x + 0.5;
          let cy = originY + y + 0.5;

          let deg = 0;
          let n1 = -1;
          let n2 = -1;
          for (let k = 0; k < 8; k++) {
            const nb = idx + dirs[k];
            if (skel[nb]) {
              deg++;
              if (n1 === -1) n1 = nb;
              else n2 = nb;
            }
          }

          let dx = 0;
          let dy = 0;
          if (deg === 2 && n1 !== -1 && n2 !== -1) {
            dx = (n2 % bw) - (n1 % bw);
            dy = ((n2 / bw) | 0) - ((n1 / bw) | 0);
          } else if (deg === 1 && n1 !== -1) {
            dx = x - (n1 % bw);
            dy = y - ((n1 / bw) | 0);
          }

          if (Math.abs(dx) > Math.abs(dy)) {
            let yMin = y;
            let yMax = y;
            while (yMin > 0 && origMask[(yMin - 1) * bw + x] && y - yMin < 16) yMin--;
            while (yMax + 1 < bh && origMask[(yMax + 1) * bw + x] && yMax - y < 16) yMax++;
            if (yMax - yMin < 31) cy = originY + (yMin + yMax + 1) * 0.5;
          } else if (Math.abs(dy) > Math.abs(dx)) {
            let xMin = x;
            let xMax = x;
            while (xMin > 0 && origMask[row + xMin - 1] && x - xMin < 16) xMin--;
            while (xMax + 1 < bw && origMask[row + xMax + 1] && xMax - x < 16) xMax++;
            if (xMax - xMin < 31) cx = originX + (xMin + xMax + 1) * 0.5;
          }

          posX[idx] = cx;
          posY[idx] = cy;
        }
      }
      return { posX, posY };
    }
  static _skeletonArcLength(skel, bw, bh) {
    let total = 0;
    let pixels = 0;
    for (let y = 1; y < bh - 1; y++) {
      const row = y * bw;
      for (let x = 1; x < bw - 1; x++) {
        const idx = row + x;
        if (!skel[idx]) continue;
        pixels++;
        if (skel[idx + 1]) total += 1;
        if (skel[idx + bw]) total += 1;
        if (skel[idx + bw + 1]) total += Math.SQRT2;
        if (skel[idx + bw - 1]) total += Math.SQRT2;
      }
    }
    return Math.max(pixels > 0 ? 1 : 0, total);
  }

  static _collectRegionStats(labels, w, h, count) {
    const stats = new Array(count);
    for (let i = 0; i < count; i++) {
      stats[i] = {
        area: 0,
        borderPixels: 0,
        perimeter: 0,
        minX: w,
        minY: h,
        maxX: -1,
        maxY: -1,
        maxWidth: 0,
        p90Width: 0
      };
    }

    for (let y = 0; y < h; y++) {
      const row = y * w;
      const isEdgeY = y === 0 || y === h - 1;
      for (let x = 0; x < w; x++) {
        const i = row + x;
        const r = labels[i];
        if (r < 0 || r >= count) continue;
        const st = stats[r];
        st.area++;
        if (x < st.minX) st.minX = x;
        if (x > st.maxX) st.maxX = x;
        if (y < st.minY) st.minY = y;
        if (y > st.maxY) st.maxY = y;
        if (isEdgeY || x === 0 || x === w - 1) st.borderPixels++;

        let perim = 0;
        if (x === 0 || labels[i - 1] !== r) perim++;
        if (x === w - 1 || labels[i + 1] !== r) perim++;
        if (y === 0 || labels[i - w] !== r) perim++;
        if (y === h - 1 || labels[i + w] !== r) perim++;
        st.perimeter += perim;
      }
    }
    return stats;
  }

  static _findDominantBorderRegion(stats, count) {
    let best = -1;
    let bestScore = -1;
    for (let r = 0; r < count; r++) {
      if (stats[r].area === 0) continue;
      const score = stats[r].borderPixels * 4 + Math.sqrt(stats[r].area);
      if (score > bestScore) {
        bestScore = score;
        best = r;
      }
    }
    return best;
  }

  static _markBackgroundRegions(stats, colors, bgRegion, count) {
    const isBg = new Uint8Array(count);
    if (bgRegion < 0 || !colors || !colors.L) return isBg;
    if (stats[bgRegion].borderPixels === 0) return isBg;
    const CC = globalThis.ColorConverter;
    const bgL = colors.L[bgRegion];
    const bgA = colors.a[bgRegion];
    const bgB = colors.b[bgRegion];

    for (let r = 0; r < count; r++) {
      if (stats[r].area === 0) continue;
      if (r === bgRegion) {
        isBg[r] = 1;
        continue;
      }
      const de = CC.deltaE(colors.L[r], colors.a[r], colors.b[r], bgL, bgA, bgB);
      if (de <= 5.0) isBg[r] = 1;
    }
    return isBg;
  }
}

globalThis.StrokeSkeletonizer = StrokeSkeletonizer;
if (typeof module !== 'undefined' && module.exports) module.exports = StrokeSkeletonizer;