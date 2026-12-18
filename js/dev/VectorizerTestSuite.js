class VectorizerTestSuite {

  static async runAll() {
        const T = VectorizerTestSuite;
        const results = [];
        const assert = (name, cond, detail = '') => {
          results.push({ name, pass: Boolean(cond), detail: String(detail) });
        };

        const tests = [
          ['pipeline caching', T._testPipelineCaching],
          ['synthetic circle pipeline', T._testSyntheticCirclePipeline],
          ['evaluator metrics', T._testEvaluatorMetrics],
          ['worker message loop', T._testWorkerClassMessageLoop],
          ['two rectangles', T._testTwoRectangles],
          ['three regions', T._testThreeRegions],
          ['checkerboard', T._testCheckerboard],
          ['island painter order', T._testIslandPainterOrder],
          ['thin line', T._testThinLine],
          ['straight diagonal', T._testStraightDiagonal],
          ['circle fit', T._testCircleFit],
          ['upscaler no ringing', T._testUpscalerNoRinging],
          ['kuwahara colour edge', T._testKuwaharaColorEdge],
          ['watershed seed deviation', T._testWatershedSeedDeviation],
          ['watershed symmetric edge flood', T._testWatershedSymmetricEdge],
          ['flat preset gradient ramp', T._testFlatPresetGradientRamp],
          ['narrow bar corners', T._testNarrowBarCorners],
          ['merger ceiling', T._testMergerCeiling],
          ['svg adaptive seam', T._testSvgAdaptiveSeam],
          ['stale cache recovery', T._testStaleCacheRecovery],
          ['client coalescing', T._testClientCoalescing],
          ['centerline open lines', T._testCenterlineOpenLines],
          ['hybrid areas and lines', T._testHybridAreasAndLines],
          ['centerline curved ring', T._testCenterlineCurvedRing]
        ];

        for (const [label, fn] of tests) {
          try {
            await fn.call(T, assert);
          } catch (err) {
            assert(`${label} (threw)`, false, err && err.message ? err.message : String(err));
          }
        }

        const passed = results.filter((r) => r.pass).length;
        return { passed, total: results.length, allGreen: passed === results.length, results };
      }
  static _makeSyntheticImage(w, h, paintFn) {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const [r, g, b] = paintFn(x, y);
        const p = (y * w + x) * 4;
        data[p] = r; data[p + 1] = g; data[p + 2] = b; data[p + 3] = 255;
      }
    }
    return { width: w, height: h, data };
  }

  static _rowsFromFn(w, h, fn) {
    const rows = [];
    for (let y = 0; y < h; y++) {
      let s = '';
      for (let x = 0; x < w; x++) s += String(fn(x, y));
      rows.push(s);
    }
    return rows;
  }

  static _mapFromRows(rows) {
    const h = rows.length;
    const w = rows[0].length;
    const labels = new Int32Array(w * h);
    let max = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const v = rows[y].charCodeAt(x) - 48;
        labels[y * w + x] = v;
        if (v > max) max = v;
      }
    }
    return new globalThis.LabelMap(w, h, labels, max + 1);
  }

  static _traceToShapes(rows, traceOpts = null) {
    const lm = VectorizerTestSuite._mapFromRows(rows);
    const cg = globalThis.BoundaryTracer.run(lm);
    const opts = traceOpts || globalThis.VectorizerOptions.defaults().trace;
    const fitted = globalThis.ChainFitter.run(cg, opts);
    const n = lm.count;
    const colors = { L: new Float32Array(n), a: new Float32Array(n), b: new Float32Array(n), area: lm.areas() };
    for (let i = 0; i < n; i++) colors.L[i] = 0.2 + 0.1 * i;
    const shapes = globalThis.OutlineAssembler.run(cg, fitted, colors);
    return { lm, cg, fitted, shapes };
  }

  static _vid(w, vx, vy) {
    return vy * (w + 1) + vx;
  }

  static _slotDegree(cg, vid) {
    const s = cg.slots.get(vid);
    return s ? Array.from(s).filter((v) => v >= 0).length : 0;
  }

  static _rectSegs(x, y, w, h) {
    const pts = [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
    const out = [];
    for (let i = 0; i < 4; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      out.push(ax, ay, ax + (bx - ax) / 3, ay + (by - ay) / 3, ax + (2 * (bx - ax)) / 3, ay + (2 * (by - ay)) / 3, bx, by);
    }
    return new Float32Array(out);
  }

  static _testPipelineCaching(assert) {
    const img = VectorizerTestSuite._makeSyntheticImage(40, 40, (x, y) => {
      if (x >= 12 && x < 28 && y >= 12 && y < 28) return [190, 40, 50];
      return x < 20 ? [240, 240, 240] : [220, 224, 232];
    });

    const pipe = new globalThis.VectorizerPipeline({ preset: 'flat', scale: 2, detail: 0.7 });
    const r1 = pipe.run(img);
    assert('Full run starts at prepare', r1.stats.firstStageRun === 'prepare' && r1.svg.startsWith('<svg'), `paths=${r1.stats.pathCount}`);

    const r2 = pipe.rerun({ detail: 0.2 });
    assert('Changing detail re-runs only from cut', r2.stats.firstStageRun === 'cut', `firstStage=${r2.stats.firstStageRun}, regions=${r1.stats.regionCount}->${r2.stats.regionCount}`);

    const r3 = pipe.rerun({ output: { precision: 2, seamStroke: 0.4 } });
    assert('Changing output re-runs only write', r3.stats.firstStageRun === 'write', `firstStage=${r3.stats.firstStageRun}`);

    const r4 = pipe.rerun({ merge: { minArea: 10 } });
    assert('Changing merge re-runs from tree without corrupting cached graph', r4.stats.firstStageRun === 'tree' && r4.stats.pathCount >= 1, `firstStage=${r4.stats.firstStageRun}`);
  }

  static _testSyntheticCirclePipeline(assert) {
    const img = VectorizerTestSuite._makeSyntheticImage(60, 60, (x, y) => {
      const dx = x + 0.5 - 30, dy = y + 0.5 - 30;
      return dx * dx + dy * dy <= 18 * 18 ? [35, 130, 225] : [250, 250, 250];
    });
    const pipe = new globalThis.VectorizerPipeline({ preset: 'flat', scale: 2, detail: 0.65 });
    const res = pipe.run(img);
    assert('Circle pipeline produces clean 2-path SVG',
      res.stats.regionCount === 2 && res.stats.pathCount === 2 && res.stats.segmentCount <= 20,
      `regions=${res.stats.regionCount}, segs=${res.stats.segmentCount}, bytes=${res.stats.svgBytes}`);
  }

  static _testEvaluatorMetrics(assert) {
    const imgA = VectorizerTestSuite._makeSyntheticImage(16, 16, () => [120, 30, 40]);
    const imgB = VectorizerTestSuite._makeSyntheticImage(16, 16, () => [120, 30, 40]);
    const exact = globalThis.Evaluator.compareImageData(imgA, imgB);
    assert('Evaluator exact match -> meanDeltaE=0 & SSIM=1', exact.meanDeltaE === 0 && exact.ssim === 1, JSON.stringify(exact));

    const imgC = VectorizerTestSuite._makeSyntheticImage(16, 16, () => [220, 220, 220]);
    const diff = globalThis.Evaluator.diffImage(imgA, imgC);
    assert('Evaluator diffImage glows non-black on mismatch', diff.data[0] + diff.data[1] + diff.data[2] > 200, `rgb=${diff.data[0]},${diff.data[1]},${diff.data[2]}`);
  }

  static _testWorkerClassMessageLoop(assert) {
    const messages = [];
    const mockScope = { postMessage: (m) => messages.push(m) };
    const worker = globalThis.VectorizerWorker.attach(mockScope);
    const img = VectorizerTestSuite._makeSyntheticImage(24, 24, (x) => (x < 12 ? [20, 20, 20] : [240, 240, 240]));
    worker.handleMessage({ id: 1, type: 'run', width: 24, height: 24, buffer: img.data.buffer, options: { preset: 'flat', scale: 1 } });
    const resMsg = messages.find((m) => m.type === 'result');
    assert('VectorizerWorker posts result for run', Boolean(resMsg && resMsg.svg && resMsg.stats.regionCount === 2), `msgs=${messages.length}`);

    messages.length = 0;
    worker.handleMessage({ id: 2, type: 'update', options: { detail: 0.9 } });
    const updMsg = messages.find((m) => m.type === 'result');
    assert('VectorizerWorker update re-cuts from cut stage', Boolean(updMsg && updMsg.stats.firstStageRun === 'cut'), `stage=${updMsg && updMsg.stats && updMsg.stats.firstStageRun}`);
  }

  static _testTwoRectangles(assert) {
    const T = VectorizerTestSuite;
    const t = T._traceToShapes(T._rowsFromFn(16, 12, (x) => (x < 8 ? 0 : 1)));
    const shared = t.cg.chains.filter((c) => c.left >= 0 && c.right >= 0);
    assert('Two rects: exactly 2 junctions', t.cg.junctions.length === 2, `junctions=${t.cg.junctions.length}`);
    assert('Two rects: one shared chain and no interior cracks', shared.length === 1 && t.cg.chains.length === 3, `shared=${shared.length}, chains=${t.cg.chains.length}`);
    assert('Two rects: both shapes have area 96', t.shapes.length === 2 && t.shapes.every((s) => Math.abs(s.area - 96) < 2), JSON.stringify(t.shapes.map((s) => s.area)));
  }

  static _testThreeRegions(assert) {
    const T = VectorizerTestSuite;
    const t = T._traceToShapes(T._rowsFromFn(18, 18, (x, y) => (y < 9 ? 0 : (x < 9 ? 1 : 2))));
    const areas = t.shapes.map((s) => s.area);
    assert('Three regions: 4 junctions (1 interior + 3 on the border)', t.cg.junctions.length === 4, `junctions=${t.cg.junctions.length}`);
    assert('Three regions: interior vertex has degree 3', T._slotDegree(t.cg, T._vid(18, 9, 9)) === 3, `deg=${T._slotDegree(t.cg, T._vid(18, 9, 9))}`);
    assert('Three regions: loops close with areas 162/81/81',
      areas.length === 3 && Math.abs(areas[0] - 162) < 3 && Math.abs(areas[1] - 81) < 3 && Math.abs(areas[2] - 81) < 3,
      JSON.stringify(areas));
  }

  static _testCheckerboard(assert) {
    const T = VectorizerTestSuite;
    const t = T._traceToShapes(T._rowsFromFn(12, 12, (x, y) => (y < 6 ? (x < 6 ? 0 : 1) : (x < 6 ? 2 : 3))));
    assert('Checkerboard: centre vertex has degree 4', T._slotDegree(t.cg, T._vid(12, 6, 6)) === 4, `deg=${T._slotDegree(t.cg, T._vid(12, 6, 6))}`);
    assert('Checkerboard: 5 junctions', t.cg.junctions.length === 5, `junctions=${t.cg.junctions.length}`);
    assert('Checkerboard: each of the 4 regions links into its own loop (area 36)',
      t.shapes.length === 4 && t.shapes.every((s) => Math.abs(s.area - 36) < 1.5),
      JSON.stringify(t.shapes.map((s) => s.area)));
  }

  static _testIslandPainterOrder(assert) {
    const T = VectorizerTestSuite;
    const t = T._traceToShapes(T._rowsFromFn(24, 24, (x, y) => (x >= 8 && x < 16 && y >= 8 && y < 16 ? 1 : 0)));
    assert('Island: exactly 2 shapes', t.shapes.length === 2, `shapes=${t.shapes.length}`);
    assert('Island: outer region drawn first with full outer area (hole loop dropped)',
      t.shapes[0].regionId === 0 && Math.abs(t.shapes[0].area - 576) < 4,
      `region=${t.shapes[0].regionId}, area=${t.shapes[0].area}`);
    assert('Island: island drawn on top with area 64',
      t.shapes[1].regionId === 1 && Math.abs(t.shapes[1].area - 64) < 3,
      `region=${t.shapes[1].regionId}, area=${t.shapes[1].area}`);
  }

  static _testThinLine(assert) {
      // Both 1px and 2px lines must survive at 2x scale in flat preset without vanishing
      for (const px of [1, 2]) {
        const img = VectorizerTestSuite._makeSyntheticImage(64, 32, (x, y) => (
          y >= 15 && y < 15 + px && x >= 8 && x <= 55 ? [20, 20, 20] : [245, 245, 245]
        ));
        const pipe = new globalThis.VectorizerPipeline({ preset: 'flat', scale: 2, detail: 0.65 });
        const res = pipe.run(img);
        const shapes = pipe._cache[8] || [];
        const line = shapes.length ? shapes[shapes.length - 1] : null;
        const expectedArea = px * 48 * 4;
        assert(`Thin ${px}px line: survives as its own region`, res.stats.regionCount === 2 && res.stats.pathCount === 2, `regions=${res.stats.regionCount}, paths=${res.stats.pathCount}`);
        assert(`Thin ${px}px line: area stays close to true width`, Boolean(line) && line.area > 0.65 * expectedArea && line.area < 1.35 * expectedArea, `area=${line && line.area.toFixed(1)}, expected=${expectedArea}`);
      }
    }
  static _testStraightDiagonal(assert) {
    const T = VectorizerTestSuite;
    const t = T._traceToShapes(T._rowsFromFn(24, 24, (x, y) => (x > y ? 0 : 1)));
    const diag = t.cg.chains.filter((c) => c.left >= 0 && c.right >= 0);
    assert('Diagonal: exactly one shared chain', diag.length === 1, `shared=${diag.length}`);
    const segs = t.fitted[diag[0].id];
    const flat = segs.length === 8 && globalThis.SvgWriter._isFlat(segs[0], segs[1], segs[2], segs[3], segs[4], segs[5], segs[6], segs[7], 0.05);
    assert('Diagonal: staircase fits as a single flat segment (emits one L)', flat, `floats=${segs.length}`);
  }

  static _testCircleFit(assert) {
    const T = VectorizerTestSuite;
    const rows = T._rowsFromFn(36, 36, (x, y) => {
      const dx = x + 0.5 - 18;
      const dy = y + 0.5 - 18;
      return dx * dx + dy * dy <= 196 ? 1 : 0;
    });
    const t = T._traceToShapes(rows);
    const ring = t.cg.chains.find((c) => c.left >= 0 && c.right >= 0);
    const segCount = ring ? t.fitted[ring.id].length >> 3 : -1;
    const shape = t.shapes.find((s) => s.regionId === 1);
    const pix = t.lm.areas()[1];
    assert('Circle: fits with few cubic segments', segCount > 0 && segCount <= 16, `segs=${segCount}`);
    assert('Circle: area within 4% of pixel area (no shrinkage)', Boolean(shape) && Math.abs(shape.area - pix) / pix < 0.04, `area=${shape && shape.area}, pixels=${pix}`);
  }

  static _testUpscalerNoRinging(assert) {
      const lab = new globalThis.LabImage(8, 1);
      for (let x = 0; x < 8; x++) lab.L[x] = x < 4 ? 0 : 1;
      const up = globalThis.Upscaler.run(lab, 2);
      let min = Infinity;
      let max = -Infinity;
      let monotone = true;
      for (let y = 0; y < up.height; y++) {
        const row = y * up.width;
        for (let x = 0; x < up.width; x++) {
          const v = up.L[row + x];
          if (v < min) min = v;
          if (v > max) max = v;
          if (x > 0 && v < up.L[row + x - 1] - 1e-6) monotone = false;
        }
      }
      assert('Upscaler: no overshoot or undershoot at a hard edge', min >= -1e-6 && max <= 1 + 1e-6 && monotone, `min=${min}, max=${max}, monotone=${monotone}`);
    }
  static _testKuwaharaColorEdge(assert) {
    const w = 16;
    const h = 8;
    const lab = new globalThis.LabImage(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        lab.L[i] = 0.6;
        lab.a[i] = x < 8 ? 0.1 : -0.1;
        lab.b[i] = 0;
      }
    }
    const out = globalThis.KuwaharaFilter.run(lab, { radius: 3, passes: 1 });
    const left = out.a[4 * w + 7];
    const right = out.a[4 * w + 8];
    assert('Kuwahara: equal-luminance colour edge stays sharp', Math.abs(left - 0.1) < 0.02 && Math.abs(right + 0.1) < 0.02, `left=${left}, right=${right}`);
  }

  static _testWatershedSeedDeviation(assert) {
    const w = 64;
    const h = 4;
    const lab = new globalThis.LabImage(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) lab.L[y * w + x] = 0.5 + (0.1 * x) / 63;
    }
    const off = globalThis.WatershedSegmenter.run(lab, { markerGradient: 1.0, seedDeviation: 0 });
    const on = globalThis.WatershedSegmenter.run(lab, { markerGradient: 1.0, seedDeviation: 3 });
    assert('Watershed: deviation cap splits a shading ramp that would otherwise be one seed', off.count === 1 && on.count >= 2, `off=${off.count}, on=${on.count}`);
  }

  static _testMergerCeiling(assert) {
    const build = () => {
      const g = new globalThis.RegionGraph(2);
      g.area[0] = 10000;
      g.area[1] = 40;
      g.sumL[0] = 0.9 * 10000;
      g.sumL[1] = 0.6 * 40;
      g.alive[0] = 1;
      g.alive[1] = 1;
      g.addEdge(0, 1, 1);
      return g;
    };
    const base = { minArea: 0, referenceArea: 1000, areaExponent: 1.0 };
    const blocked = globalThis.RegionMerger.run(build(), Object.assign({ maxDeltaE: 20 }, base), 1);
    const allowed = globalThis.RegionMerger.run(build(), Object.assign({ maxDeltaE: 40 }, base), 1);
    assert('Merger: DeltaE 30 pair is blocked by a ceiling of 20', blocked.mergeCount === 0, `merges=${blocked.mergeCount}`);
    assert('Merger: same pair merges under a ceiling of 40 at the expected Ward cost',
      allowed.mergeCount === 1 && Math.abs(allowed.cost[0] - 35.86) < 1, `merges=${allowed.mergeCount}, cost=${allowed.cost[0]}`);
  }

  static _testSvgAdaptiveSeam(assert) {
    const shapes = [
      { regionId: 0, fill: '#336699', area: 10000, segs: VectorizerTestSuite._rectSegs(0, 0, 100, 100) },
      { regionId: 1, fill: '#ff0000', area: 40, segs: VectorizerTestSuite._rectSegs(10, 10, 40, 1) }
    ];
    const res = globalThis.SvgWriter.run(shapes, { width: 200, height: 100, scale: 1, precision: 1, seamStroke: 0.5, backgroundRect: true });
    const widths = [...res.svg.matchAll(/stroke-width="([\d.]+)"/g)].map((m) => Number(m[1]));
    assert('SvgWriter: thin shapes get a thinner seam stroke than large ones', widths.length === 2 && widths[0] === 0.5 && widths[1] < widths[0], JSON.stringify(widths));
    assert('SvgWriter: flat rectangles emit L commands only', !/ C[\d-]/.test(res.svg) && res.svg.includes('L'), 'checked path data');
  }

  static _testStaleCacheRecovery(assert) {
    const img = VectorizerTestSuite._makeSyntheticImage(40, 40, (x, y) => (
      x >= 12 && x < 28 && y >= 12 && y < 28 ? [190, 40, 50] : [240, 240, 240]
    ));
    const pipe = new globalThis.VectorizerPipeline({ preset: 'flat', scale: 1, detail: 0.7 });
    pipe.run(img);

    const original = globalThis.WatershedSegmenter.run;
    globalThis.WatershedSegmenter.run = () => { throw new Error('injected failure'); };
    let threw = false;
    try {
      pipe.rerun({ smooth: { passes: 1 } });
    } catch (_) {
      threw = true;
    } finally {
      globalThis.WatershedSegmenter.run = original;
    }
    assert('Stale cache: injected stage failure propagates', threw, `threw=${threw}`);

    const res = pipe.rerun();
    assert('Stale cache: next run recomputes from the failed stage instead of serving stale output',
      res.stats.firstStageRun === 'segment' && res.svg.startsWith('<svg'), `firstStage=${res.stats.firstStageRun}`);
  }

  static async _testClientCoalescing(assert) {
    const client = new globalThis.VectorizerClient({ useWorker: false });
    const img = VectorizerTestSuite._makeSyntheticImage(24, 24, (x) => (x < 12 ? [20, 20, 20] : [240, 240, 240]));
    const p1 = client.vectorize(img, { preset: 'flat', scale: 1 });
    const p2 = client.update({ detail: 0.2 });
    const p3 = client.update({ detail: 0.8 });
    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    client.dispose();
    assert('Client: first request completes normally', Boolean(r1.svg) && !r1.stale, `stale=${r1.stale}`);
    assert('Client: a superseded update resolves immediately as stale', r2.stale === true && !r2.svg, `stale=${r2.stale}`);
    assert('Client: only the newest update actually runs, re-cutting from cut', Boolean(r3.svg) && r3.stats.firstStageRun === 'cut', `stage=${r3.stats && r3.stats.firstStageRun}`);
  }

  static _testWatershedSymmetricEdge(assert) {
      // Antialiased 1px edge at x=8 (L=0.25, closer to black 0.0 than white 1.0): must join black regardless of left/right polarity
      const w = 16, h = 6;
      const labLR = new globalThis.LabImage(w, h);
      const labRL = new globalThis.LabImage(w, h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          labLR.L[i] = x < 8 ? 1.0 : (x === 8 ? 0.25 : 0.0);
          labRL.L[i] = x < 8 ? 0.0 : (x === 8 ? 0.25 : 1.0);
        }
      }
      const lmLR = globalThis.WatershedSegmenter.run(labLR, { markerGradient: 1.0, seedDeviation: 3.0 });
      const lmRL = globalThis.WatershedSegmenter.run(labRL, { markerGradient: 1.0, seedDeviation: 3.0 });
      const row = 3 * w;
      const okLR = lmLR.labels[row + 8] === lmLR.labels[row + 12];
      const okRL = lmRL.labels[row + 8] === lmRL.labels[row + 3];
      assert('Watershed: antialiased transition pixel assigns to perceptually closer seed symmetrically', okLR && okRL, `okLR=${okLR}, okRL=${okRL}`);
    }

  static _testFlatPresetGradientRamp(assert) {
      const img = VectorizerTestSuite._makeSyntheticImage(80, 40, (x) => {
        const v = Math.round(40 + (180 * x) / 79);
        return [v, v, v];
      });
      const res = new globalThis.VectorizerPipeline({ preset: 'flat', scale: 1, detail: 0.65 }).run(img);
      assert('Flat preset: smooth shading ramp segments into bands instead of collapsing to 1 region',
        res.stats.regionCount >= 3 && res.stats.regionCount <= 20,
        `leaf=${res.stats.leafRegionCount}, regions=${res.stats.regionCount}`);
    }

  static _testNarrowBarCorners(assert) {
      const T = VectorizerTestSuite;
      const flatTrace = globalThis.VectorizerOptions.preset('flat').trace;
      // 20x4 working-px bar and 2x2 working-px square must both retain all 4 corners and accurate area
      const bar = T._traceToShapes(T._rowsFromFn(28, 12, (x, y) => (x >= 4 && x < 24 && y >= 4 && y < 8 ? 1 : 0)), flatTrace);
      const barChain = bar.cg.chains.find((c) => c.left >= 0 && c.right >= 0);
      const barCorners = globalThis.CornerDetector.run(barChain.pts, barChain.closed, flatTrace);
      const barShape = bar.shapes.find((s) => s.regionId === 1);
      assert('CornerDetector: narrow 20x4 bar keeps all 4 corners and crisp area',
        barCorners.length === 4 && barShape && Math.abs(barShape.area - 80) < 1.5,
        `corners=${barCorners.length}, area=${barShape && barShape.area.toFixed(2)}`);

      const sq = T._traceToShapes(T._rowsFromFn(10, 10, (x, y) => (x >= 4 && x < 6 && y >= 4 && y < 6 ? 1 : 0)), flatTrace);
      const sqShape = sq.shapes.find((s) => s.regionId === 1);
      assert('CornerDetector: tiny 2x2 square preserves area without Taubin collapse',
        sqShape && Math.abs(sqShape.area - 4) < 0.5,
        `area=${sqShape && sqShape.area.toFixed(2)}`);
    }

  static _testCenterlineOpenLines(assert) {
      const img = VectorizerTestSuite._makeSyntheticImage(60, 60, (x, y) => {
        const onV = x >= 29 && x < 31 && y >= 8 && y < 52;
        const onH = y >= 29 && y < 31 && x >= 8 && x < 52;
        return (onV || onH) ? [15, 15, 15] : [250, 250, 250];
      });
      const pipe = new globalThis.VectorizerPipeline({ preset: 'flat', scale: 2, detail: 0.65, trace: { mode: 'centerline' } });
      const res = pipe.run(img);
      const strokePaths = res.svg.split('\n').filter((l) => l.includes('fill="none"'));
      const allOpenL = strokePaths.length === 2 && strokePaths.every((l) => /d="M[^"]*L[^"]*"/.test(l) && !/Z"/.test(l));
      assert('Centerline cross: stitches into 2 continuous open straight L paths (no Z)', allOpenL, `strokes=${strokePaths.length}`);
    }

  static _testHybridAreasAndLines(assert) {
      const img = VectorizerTestSuite._makeSyntheticImage(80, 60, (x, y) => {
        if (x >= 46 && x < 70 && y >= 15 && y < 45) return [210, 35, 45];
        if ((x >= 18 && x < 20 && y >= 8 && y < 52) || (y >= 29 && y < 31 && x >= 6 && x < 34)) return [15, 15, 15];
        return [250, 250, 250];
      });
      const pipe = new globalThis.VectorizerPipeline({ preset: 'flat', scale: 2, detail: 0.65, trace: { mode: 'filled' } });
      pipe.run(img);
      const res = pipe.rerun({ trace: { mode: 'hybrid', maxStrokeWidth: 8 } });
      const fillPaths = (res.svg.match(/<path [^>]*fill="#/g) || []).length;
      const strokePaths = (res.svg.match(/<path [^>]*fill="none"/g) || []).length;
      assert('Hybrid: switching from filled re-runs at trace and yields 2 fills + 2 open strokes',
        res.stats.firstStageRun === 'trace' && fillPaths === 2 && strokePaths === 2,
        `first=${res.stats.firstStageRun}, fills=${fillPaths}, strokes=${strokePaths}`);
    }

  static _testCenterlineCurvedRing(assert) {
      const img = VectorizerTestSuite._makeSyntheticImage(60, 60, (x, y) => {
        const d = Math.hypot(x + 0.5 - 30, y + 0.5 - 30);
        return d >= 16 && d <= 18 ? [20, 40, 180] : [250, 250, 250];
      });
      const pipe = new globalThis.VectorizerPipeline({ preset: 'flat', scale: 2, detail: 0.65, trace: { mode: 'centerline' } });
      const res = pipe.run(img);
      const strokeLine = res.svg.split('\n').find((l) => l.includes('fill="none"')) || '';
      assert('Centerline ring: emits 1 closed smooth C stroke path (not a double-sided fill)',
        res.stats.pathCount === 1 && /d="M[^"]*C[^"]*Z"/.test(strokeLine),
        strokeLine);
    }
}

globalThis.VectorizerTestSuite = VectorizerTestSuite;
if (typeof module !== 'undefined' && module.exports) module.exports = VectorizerTestSuite;