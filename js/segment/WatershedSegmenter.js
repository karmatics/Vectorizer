class WatershedSegmenter {

  static run(lab, opts = {}) {
      const threshold = Math.max(0, Number(opts.markerGradient !== undefined ? opts.markerGradient : 1.0));
      const maxDev = Math.max(0, Number(opts.seedDeviation !== undefined ? opts.seedDeviation : 3.0));
      const w = lab.width;
      const h = lab.height;
      const grad = WatershedSegmenter._gradient(lab);
      const seedInfo = WatershedSegmenter._seedFlatZones(grad, lab, w, h, threshold, maxDev);
      WatershedSegmenter._flood(grad, seedInfo.labels, w, h);
      return new globalThis.LabelMap(w, h, seedInfo.labels, seedInfo.seedCount).compact();
    }
  static _gradient(lab) {
    const w = lab.width;
    const h = lab.height;
    const wMax = w - 1;
    const hMax = h - 1;
    const L = lab.L;
    const A = lab.a;
    const B = lab.b;
    const grad = new Float32Array(w * h);

    for (let y = 0; y < h; y++) {
      const ym = (y > 0 ? y - 1 : 0) * w;
      const y0 = y * w;
      const yp = (y < hMax ? y + 1 : hMax) * w;

      for (let x = 0; x < w; x++) {
        const xm = x > 0 ? x - 1 : 0;
        const xp = x < wMax ? x + 1 : wMax;

        const tl = ym + xm, tc = ym + x, tr = ym + xp;
        const ml = y0 + xm,              mr = y0 + xp;
        const bl = yp + xm, bc = yp + x, br = yp + xp;

        const gxL = (L[tr] + 2 * L[mr] + L[br]) - (L[tl] + 2 * L[ml] + L[bl]);
        const gyL = (L[bl] + 2 * L[bc] + L[br]) - (L[tl] + 2 * L[tc] + L[tr]);

        const gxA = (A[tr] + 2 * A[mr] + A[br]) - (A[tl] + 2 * A[ml] + A[bl]);
        const gyA = (A[bl] + 2 * A[bc] + A[br]) - (A[tl] + 2 * A[tc] + A[tr]);

        const gxB = (B[tr] + 2 * B[mr] + B[br]) - (B[tl] + 2 * B[ml] + B[bl]);
        const gyB = (B[bl] + 2 * B[bc] + B[br]) - (B[tl] + 2 * B[tc] + B[tr]);

        // Scale by 100 / 4 = 25 so a unit step of ΔE produces ~ΔE gradient
        grad[y0 + x] = 25 * Math.sqrt(
          gxL * gxL + gyL * gyL +
          gxA * gxA + gyA * gyA +
          gxB * gxB + gyB * gyB
        );
      }
    }
    return grad;
  }

  static _seedFlatZones(grad, lab, w, h, threshold, maxDev) {
      const n = w * h;
      const labels = new Int32Array(n);
      labels.fill(-1);
      const queue = new Int32Array(n);
      const L = lab.L;
      const A = lab.a;
      const B = lab.b;
      // maxDev is in DeltaE units (OKLab distance x 100); 0 disables the cap
      const devSq = maxDev > 0 ? (maxDev / 100) * (maxDev / 100) : Infinity;
      let seedCount = 0;

      for (let i = 0; i < n; i++) {
        if (labels[i] !== -1 || grad[i] > threshold) continue;
        const id = seedCount++;
        labels[i] = id;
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

          for (let d = 0; d < 4; d++) {
            let nb;
            if (d === 0) { if (cx <= 0) continue; nb = cur - 1; }
            else if (d === 1) { if (cx + 1 >= w) continue; nb = cur + 1; }
            else if (d === 2) { if (cy <= 0) continue; nb = cur - w; }
            else { if (cy + 1 >= h) continue; nb = cur + w; }

            if (labels[nb] !== -1 || grad[nb] > threshold) continue;

            // Cap drift from the seed's running mean so slow shading ramps cannot chain into one seed
            const inv = 1 / cnt;
            const dL = L[nb] - sumL * inv;
            const dA = A[nb] - sumA * inv;
            const dB = B[nb] - sumB * inv;
            if (dL * dL + dA * dA + dB * dB > devSq) continue;

            labels[nb] = id;
            sumL += L[nb];
            sumA += A[nb];
            sumB += B[nb];
            cnt++;
            queue[qTail++] = nb;
          }
        }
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
        seedCount = 1;
      }

      return { labels, seedCount };
    }

  static _flood(grad, labels, w, h) {
      const n = w * h;
      const BUCKETS = 1024;
      let maxGrad = 0;
      for (let i = 0; i < n; i++) {
        if (grad[i] > maxGrad) maxGrad = grad[i];
      }
      const invMax = maxGrad > 1e-6 ? (BUCKETS - 1) / maxGrad : 0;

      const head = new Int32Array(BUCKETS);
      const tail = new Int32Array(BUCKETS);
      head.fill(-1);
      tail.fill(-1);
      const next = new Int32Array(n);
      next.fill(-1);

      const pushBucket = (b, idx) => {
        if (head[b] === -1) {
          head[b] = idx;
          tail[b] = idx;
        } else {
          next[tail[b]] = idx;
          tail[b] = idx;
        }
      };

      // Enqueue only seeded frontier pixels (adjacent to at least one unlabeled 4-neighbor)
      for (let y = 0; y < h; y++) {
        const row = y * w;
        for (let x = 0; x < w; x++) {
          const i = row + x;
          if (labels[i] === -1) continue;
          const hasUnlabeled =
            (x > 0 && labels[i - 1] === -1) ||
            (x + 1 < w && labels[i + 1] === -1) ||
            (y > 0 && labels[i - w] === -1) ||
            (y + 1 < h && labels[i + w] === -1);
          if (hasUnlabeled) {
            let b = (grad[i] * invMax) | 0;
            if (b < 0) b = 0;
            else if (b >= BUCKETS) b = BUCKETS - 1;
            pushBucket(b, i);
          }
        }
      }

      // Priority FIFO bucket flood (strict 4-connectivity); neighbour claims are inlined, no per-pixel closures
      for (let b = 0; b < BUCKETS; b++) {
        while (head[b] !== -1) {
          const cur = head[b];
          head[b] = next[cur];
          if (head[b] === -1) tail[b] = -1;
          next[cur] = -1;

          const lbl = labels[cur];
          const cx = cur % w;
          const cy = (cur - cx) / w;

          for (let d = 0; d < 4; d++) {
            let nb;
            if (d === 0) { if (cx <= 0) continue; nb = cur - 1; }
            else if (d === 1) { if (cx + 1 >= w) continue; nb = cur + 1; }
            else if (d === 2) { if (cy <= 0) continue; nb = cur - w; }
            else { if (cy + 1 >= h) continue; nb = cur + w; }

            if (labels[nb] !== -1) continue;
            labels[nb] = lbl;
            let nbB = (grad[nb] * invMax) | 0;
            if (nbB < b) nbB = b;
            else if (nbB >= BUCKETS) nbB = BUCKETS - 1;
            pushBucket(nbB, nb);
          }
        }
      }
    }
}

globalThis.WatershedSegmenter = WatershedSegmenter;
if (typeof module !== 'undefined' && module.exports) module.exports = WatershedSegmenter;