class VectorizerTestSuite {
  static runAll() {
    const results = [];
    const assert = (name, cond, detail = '') => {
      results.push({ name, pass: Boolean(cond), detail });
      if (!cond) throw new Error(`FAIL [${name}]: ${detail}`);
    };

    VectorizerTestSuite._testPipelineCaching(assert);
    VectorizerTestSuite._testSyntheticCirclePipeline(assert);
    VectorizerTestSuite._testEvaluatorMetrics(assert);
    VectorizerTestSuite._testWorkerClassMessageLoop(assert);

    return {
      passed: results.length,
      allGreen: results.every(r => r.pass),
      results
    };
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
    const resMsg = messages.find(m => m.type === 'result');
    assert('VectorizerWorker posts result for run', Boolean(resMsg && resMsg.svg && resMsg.stats.regionCount === 2), `msgs=${messages.length}`);

    messages.length = 0;
    worker.handleMessage({ id: 2, type: 'update', options: { detail: 0.9 } });
    const updMsg = messages.find(m => m.type === 'result');
    assert('VectorizerWorker update re-cuts from cut stage', Boolean(updMsg && updMsg.stats.firstStageRun === 'cut'), `stage=${updMsg?.stats?.firstStageRun}`);
  }
}

globalThis.VectorizerTestSuite = VectorizerTestSuite;
if (typeof module !== 'undefined' && module.exports) module.exports = VectorizerTestSuite;