class WatershedSegmenter {
  static run(lab, opts = {}) {
    const threshold = Math.max(0, Number(opts.markerGradient !== undefined ? opts.markerGradient : 1.0));
    const maxDev = Math.max(0, Number(opts.seedDeviation !== undefined ? opts.seedDeviation : 3.0));
    const w = lab.width;
    const h = lab.height;
    const grad = WatershedSegmenter._gradient(lab);
    const seedInfo = WatershedSegmenter._seedFlatZones(grad, lab, w, h, threshold, maxDev);
    WatershedSegmenter._flood(lab, seedInfo.labels, seedInfo, w, h);

    if (WatershedSegmenter._reseedResiduals(grad, lab, seedInfo, w, h, maxDev)) {
      WatershedSegmenter._flood(lab, seedInfo.labels, seedInfo, w, h);
    }

    return new globalThis.LabelMap(w, h, seedInfo.labels, seedInfo.seedCount).compact();
  }

  // Min-sided OKLab gradient (in DeltaE units): zero right up to sharp step edges and along
  // the core of 1-2px upscaled lines, while staying high on antialiased transition ramps and speckles.
  static _gradient(lab) {
    const w = lab.width;
    const h = lab.height;
    const L = lab.L;
    const A = lab.a;
    const B = lab.b;
    const grad = new Float32Array(w * h);
    const prevRowDY = new Float32Array(w);

    for (let y = 0; y < h; y++) {
      const row = y * w;
      const hasDown = y + 1 < h;
      let prevDX = 0;

      for (let x = 0; x < w; x++) {
        const i = row + x;
        const l0 = L[i], a0 = A[i], b0 = B[i];

        let dR = 0;
        if (x + 1 < w) {
          const dl = L[i + 1] - l0, da = A[i + 1] - a0, db = B[i + 1] - b0;
          dR = 100 * Math.sqrt(dl * dl + da * da + db * db);
        }
        const dL = x > 0 ? prevDX : dR;
        const gx = x + 1 < w ? (dL < dR ? dL : dR) : dL;
        prevDX = dR;

        let dD = 0;
        if (hasDown) {
          const j = i + w;
          const dl = L[j] - l0, da = A[j] - a0, db = B[j] - b0;
          dD = 100 * Math.sqrt(dl * dl + da * da + db * db);
        }
        const dU = y > 0 ? prevRowDY[x] : dD;
        const gy = hasDown ? (dU < dD ? dU : dD) : dU;
        prevRowDY[x] = dD;

        grad[i] = Math.hypot(gx, gy);
      }
    }
    return grad;
  }

  static _seedFlatZones(grad, lab, w, h, threshold, maxDev) {
    const n = w * h;
    const labels = new Int32Array(n);
    labels.fill(-1);
    const isSeed = new Uint8Array(n);
    const queue = new Int32Array(n);
    const L = lab.L;
    const A = lab.a;
    const B = lab.b;

    const stepSq = (threshold / 100) * (threshold / 100);
    const devSq = maxDev > 0 ? (maxDev / 100) * (maxDev / 100) : Infinity;
    const meanL = [];
    const meanA = [];
    const meanB = [];
    let seedCount = 0;

    for (let i = 0; i < n; i++) {
      if (labels[i] !== -1 || grad[i] > threshold) continue;
      const id = seedCount++;
      labels[i] = id;
      isSeed[i] = 1;
      let sumL = L[i];
      let sumA = A[i];
      let sumB = B[i];
      let cnt = 1;
      let qHead = 0;
      let qTail = 0;
      queue[qTail++] = i;

      while (qHead < qTail) {
        const cur = queue[qHead++];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        const curL = L[cur], curA = A[cur], curB = B[cur];

        for (let d = 0; d < 4; d++) {
          let nb;
          if (d === 0) { if (cx <= 0) continue; nb = cur - 1; }
          else if (d === 1) { if (cx + 1 >= w) continue; nb = cur + 1; }
          else if (d === 2) { if (cy <= 0) continue; nb = cur - w; }
          else { if (cy + 1 >= h) continue; nb = cur + w; }

          if (labels[nb] !== -1 || grad[nb] > threshold) continue;

          // Step check prevents min-sided flat zones from ever jumping across a sharp edge
          const sL = L[nb] - curL, sA = A[nb] - curA, sB = B[nb] - curB;
          if (sL * sL + sA * sA + sB * sB > stepSq) continue;

          // Cap drift from the seed's running mean so slow shading ramps cannot chain into one seed
          const inv = 1 / cnt;
          const dL = L[nb] - sumL * inv;
          const dA = A[nb] - sumA * inv;
          const dB = B[nb] - sumB * inv;
          if (dL * dL + dA * dA + dB * dB > devSq) continue;

          labels[nb] = id;
          isSeed[nb] = 1;
          sumL += L[nb];
          sumA += A[nb];
          sumB += B[nb];
          cnt++;
          queue[qTail++] = nb;
        }
      }

      meanL.push(sumL / cnt);
      meanA.push(sumA / cnt);
      meanB.push(sumB / cnt);
    }

    // Fallback if no flat pixels fell under threshold: seed global minimum gradient pixel
    if (seedCount === 0 && n > 0) {
      let minIdx = 0;
      let minVal = grad[0];
      for (let i = 1; i < n; i++) {
        if (grad[i] < minVal) {
          minVal = grad[i];
          minIdx = i;
        }
      }
      labels[minIdx] = 0;
      isSeed[minIdx] = 1;
      meanL.push(L[minIdx]);
      meanA.push(A[minIdx]);
      meanB.push(B[minIdx]);
      seedCount = 1;
    }

    return { labels, isSeed, seedCount, meanL, meanA, meanB };
  }

  // Catch unseeded smooth shading ramps and sub-2px diagonal strokes without seeding AA edge transitions.
  // An AA edge pixel has grad ~= residualDE, whereas ramps and thin line cores have grad << residualDE.
  static _reseedResiduals(grad, lab, seedInfo, w, h, maxDev) {
    const n = w * h;
    const labels = seedInfo.labels;
    const isSeed = seedInfo.isSeed;
    const L = lab.L;
    const A = lab.a;
    const B = lab.b;
    const mL = seedInfo.meanL;
    const mA = seedInfo.meanA;
    const mB = seedInfo.meanB;

    const resThresh = maxDev > 0 ? Math.max(maxDev * 1.6, 5.0) : 15.0;
    const eligible = new Uint8Array(n);
    let eligCount = 0;

    for (let i = 0; i < n; i++) {
      if (isSeed[i]) continue;
      const lbl = labels[i];
      if (lbl < 0) continue;
      const dl = L[i] - mL[lbl], da = A[i] - mA[lbl], db = B[i] - mB[lbl];
      const de = 100 * Math.sqrt(dl * dl + da * da + db * db);
      if (de > resThresh && grad[i] < de * 0.35) {
        eligible[i] = 1;
        eligCount++;
      }
    }
    if (eligCount === 0) return false;

    const devSq = maxDev > 0 ? (maxDev / 100) * (maxDev / 100) : (6 / 100) * (6 / 100);
    const stepCap = maxDev > 0 ? Math.max(maxDev, 3.0) : 6.0;
    const stepSq = (stepCap / 100) * (stepCap / 100);
    const queue = new Int32Array(eligCount);

    // Clear all non-seed labels so new residual seeds compete fairly on surrounding transition pixels
    for (let i = 0; i < n; i++) {
      if (!isSeed[i]) labels[i] = -1;
    }

    let added = 0;
    for (let i = 0; i < n; i++) {
      if (!eligible[i] || labels[i] !== -1) continue;
      const id = seedInfo.seedCount++;
      labels[i] = id;
      isSeed[i] = 1;
      let sumL = L[i], sumA = A[i], sumB = B[i], cnt = 1;
      let qHead = 0, qTail = 0;
      queue[qTail++] = i;

      while (qHead < qTail) {
        const cur = queue[qHead++];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        const curL = L[cur], curA = A[cur], curB = B[cur];

        for (let d = 0; d < 4; d++) {
          let nb;
          if (d === 0) { if (cx <= 0) continue; nb = cur - 1; }
          else if (d === 1) { if (cx + 1 >= w) continue; nb = cur + 1; }
          else if (d === 2) { if (cy <= 0) continue; nb = cur - w; }
          else { if (cy + 1 >= h) continue; nb = cur + w; }

          if (!eligible[nb] || labels[nb] !== -1) continue;
          const sL = L[nb] - curL, sA = A[nb] - curA, sB = B[nb] - curB;
          if (sL * sL + sA * sA + sB * sB > stepSq) continue;

          const inv = 1 / cnt;
          const dL = L[nb] - sumL * inv, dA = A[nb] - sumA * inv, dB = B[nb] - sumB * inv;
          if (dL * dL + dA * dA + dB * dB > devSq) continue;

          labels[nb] = id;
          isSeed[nb] = 1;
          sumL += L[nb];
          sumA += A[nb];
          sumB += B[nb];
          cnt++;
          queue[qTail++] = nb;
        }
      }

      mL.push(sumL / cnt);
      mA.push(sumA / cnt);
      mB.push(sumB / cnt);
      added++;
    }

    return added > 0;
  }

  // Assign-on-pop color-priority 4-connected bucket flood:
  // Each unlabeled neighbor is queued by its DeltaE to the offering seed's mean color,
  // eliminating raster-order bias and preventing low-gradient seeds from crossing color cliffs.
  static _flood(lab, labels, seedInfo, w, h) {
    const n = w * h;
    const BUCKETS = 1024;
    const L = lab.L;
    const A = lab.a;
    const B = lab.b;
    const mL = seedInfo.meanL;
    const mA = seedInfo.meanA;
    const mB = seedInfo.meanB;

    const head = new Int32Array(BUCKETS);
    const tail = new Int32Array(BUCKETS);
    head.fill(-1);
    tail.fill(-1);

    const bestBucket = new Uint16Array(n);
    bestBucket.fill(65535);

    let cap = Math.max(1024, (n >> 2) + 256);
    let pIdx = new Int32Array(cap);
    let pLbl = new Int32Array(cap);
    let pNext = new Int32Array(cap);
    let poolSize = 0;

    const offer = (nb, lbl, minB) => {
      const dl = L[nb] - mL[lbl];
      const da = A[nb] - mA[lbl];
      const db = B[nb] - mB[lbl];
      let b = (1023 * Math.sqrt(dl * dl + da * da + db * db)) | 0;
      if (b < minB) b = minB;
      else if (b >= BUCKETS) b = BUCKETS - 1;
      if (b >= bestBucket[nb]) return;
      bestBucket[nb] = b;

      if (poolSize >= cap) {
        const nextCap = cap * 2;
        const nIdx = new Int32Array(nextCap); nIdx.set(pIdx);
        const nLbl = new Int32Array(nextCap); nLbl.set(pLbl);
        const nNext = new Int32Array(nextCap); nNext.set(pNext);
        pIdx = nIdx; pLbl = nLbl; pNext = nNext; cap = nextCap;
      }
      const node = poolSize++;
      pIdx[node] = nb;
      pLbl[node] = lbl;
      pNext[node] = -1;
      if (head[b] === -1) {
        head[b] = node;
        tail[b] = node;
      } else {
        pNext[tail[b]] = node;
        tail[b] = node;
      }
    };

    // Seed initial frontier from all seeded pixels bordering unlabeled 4-neighbors
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const i = row + x;
        const lbl = labels[i];
        if (lbl === -1) continue;
        if (x > 0 && labels[i - 1] === -1) offer(i - 1, lbl, 0);
        if (x + 1 < w && labels[i + 1] === -1) offer(i + 1, lbl, 0);
        if (y > 0 && labels[i - w] === -1) offer(i - w, lbl, 0);
        if (y + 1 < h && labels[i + w] === -1) offer(i + w, lbl, 0);
      }
    }

    for (let b = 0; b < BUCKETS; b++) {
      while (head[b] !== -1) {
        const node = head[b];
        head[b] = pNext[node];
        if (head[b] === -1) tail[b] = -1;

        const cur = pIdx[node];
        if (labels[cur] !== -1) continue;
        const lbl = pLbl[node];
        labels[cur] = lbl;

        const cx = cur % w;
        const cy = (cur - cx) / w;
        if (cx > 0 && labels[cur - 1] === -1) offer(cur - 1, lbl, b);
        if (cx + 1 < w && labels[cur + 1] === -1) offer(cur + 1, lbl, b);
        if (cy > 0 && labels[cur - w] === -1) offer(cur - w, lbl, b);
        if (cy + 1 < h && labels[cur + w] === -1) offer(cur + w, lbl, b);
      }
    }
  }
}

globalThis.WatershedSegmenter = WatershedSegmenter;
if (typeof module !== 'undefined' && module.exports) module.exports = WatershedSegmenter;