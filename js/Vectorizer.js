class Vectorizer {

  async run(env) {
      if (!env || !env.container) {
        throw new Error('[Vectorizer] run() requires an environment object with a valid container.');
      }
      this.env = env;
      this.container = env.container;
      this.client = new globalThis.VectorizerClient({ workerUrl: 'js/core/VectorizerWorker.js' });
      this.options = globalThis.VectorizerOptions.preset('flat');
      this.activePreset = 'flat';
      this.viewMode = 'split';
      this.splitPct = 50;
      this.showAdvanced = false;
      this.isPoppedOut = false;
      this._popoutDialog = null;
      this._stageRO = null;
      this._popoutRO = null;
      this._splitDragFn = null;

      this.sourceName = 'image';
      this.sourceDataUrl = null;
      this.sourceImageData = null;
      this.lastSvg = '';
      this.lastStats = null;
      this.lastEval = null;
      this.lastSvgUrl = null;
      this._updateTimer = null;
      this._evalSeq = 0;

      this._injectStyles();
      this._buildUI();
      this._bindEvents();
      await this._checkHandoff();
    }

  _injectStyles() {
      applyCss(
        `
        .vz-root {
          display: flex; flex-direction: column; width: 100%; height: 100vh;
          background: #0b0f17; color: #e2e8f0;
          font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          overflow: hidden; box-sizing: border-box;
        }
        .vz-root.popped-out { height: auto; min-height: 0; }
        .vz-bar {
          display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
          padding: 7px 10px; background: #141a24; border-bottom: 1px solid #243044; flex-shrink: 0;
        }
        .vz-bar.sub { background: #10151f; padding: 6px 10px; }
        .vz-grp {
          display: inline-flex; flex-wrap: wrap; align-items: center; gap: 5px;
          padding: 3px 7px; background: #0b0f17; border: 1px solid #222d3f; border-radius: 7px;
        }
        .vz-title {
          font-weight: 800; font-size: 13px; color: #38bdf8;
          font-family: ui-monospace, monospace; letter-spacing: 0.03em; padding: 0 4px;
        }
        .vz-pill {
          font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px;
          background: #1e293b; color: #7dd3fc; border: 1px solid #334155;
          font-family: ui-monospace, monospace;
        }
        .vz-btn {
          appearance: none; border: 1px solid #334155; background: #1e293b; color: #e2e8f0;
          font-size: 11px; font-weight: 600; padding: 5px 9px; border-radius: 5px;
          cursor: pointer; white-space: nowrap; font-family: ui-monospace, monospace;
          transition: background 0.12s, border-color 0.12s;
        }
        .vz-btn:hover { background: #2c3c55; border-color: #475569; }
        .vz-btn.active { background: #0284c7; border-color: #38bdf8; color: #fff; }
        .vz-btn.primary { background: #0f766e; border-color: #14b8a6; color: #fff; }
        .vz-btn.primary:hover { background: #0d9488; }
        .vz-btn.accent { background: #6d28d9; border-color: #a78bfa; color: #fff; }
        .vz-btn.accent:hover { background: #7c3aed; }
        .vz-lbl {
          font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em;
          color: #94a3b8; font-family: ui-monospace, monospace;
        }
        .vz-detail-wrap {
          display: inline-flex; align-items: center; gap: 7px;
          padding: 3px 10px; background: #0d1626; border: 1px solid #0284c7; border-radius: 7px;
          font-family: ui-monospace, monospace; font-size: 11px; color: #f8fafc;
        }
        .vz-detail-wrap input[type="range"] { width: 170px; accent-color: #38bdf8; cursor: pointer; }
        .vz-main {
          flex: 1; min-height: 0; display: flex; overflow: hidden; position: relative;
        }
        .vz-root.popped-out .vz-main { flex: 0 0 auto; }
        .vz-stage-wrap {
          flex: 1; min-width: 0; min-height: 0; display: flex; align-items: center; justify-content: center;
          padding: 6px; background: #070a10; position: relative; overflow: hidden;
        }
        .vz-stage-wrap.dragover { outline: 2px dashed #38bdf8; outline-offset: -6px; }
        .vz-stage-wrap.collapsed { display: none; }
        .vz-popout-host {
          width: 100%; height: 100%; display: flex; align-items: center; justify-content: center;
          padding: 6px; box-sizing: border-box; background: #070a10; overflow: hidden;
        }
        .vz-drop {
          max-width: 480px; padding: 26px; border: 2px dashed #334155; border-radius: 12px;
          background: #101622; text-align: center; display: flex; flex-direction: column;
          align-items: center; gap: 10px;
        }
        .vz-drop.hidden { display: none; }
        .vz-viewer {
          position: relative; display: flex; align-items: center; justify-content: center;
          border: 1px solid #243044; border-radius: 6px; overflow: hidden;
          background: repeating-conic-gradient(#1a2230 0% 25%, #121822 0% 50%) 50% / 16px 16px;
          user-select: none; box-sizing: border-box;
        }
        .vz-viewer.hidden { display: none; }
        .vz-viewer > img, .vz-viewer > canvas {
          display: block; width: 100%; height: 100%; object-fit: contain; pointer-events: none;
        }
        .vz-split-box {
          position: relative; width: 100%; height: 100%; line-height: 0; cursor: ew-resize;
        }
        .vz-split-box img {
          display: block; width: 100%; height: 100%; object-fit: fill; pointer-events: none;
        }
        .vz-split-top {
          position: absolute; inset: 0; overflow: hidden; pointer-events: none;
        }
        .vz-split-handle {
          position: absolute; top: 0; bottom: 0; width: 2px; background: #38bdf8;
          box-shadow: 0 0 10px rgba(56, 189, 248, 0.9); pointer-events: none;
        }
        .vz-split-tag {
          position: absolute; top: 8px; padding: 2px 7px; border-radius: 4px;
          background: rgba(10, 15, 26, 0.85); border: 1px solid #334155;
          font-family: ui-monospace, monospace; font-size: 10px; font-weight: 700; color: #7dd3fc;
          pointer-events: none;
        }
        .vz-sbs {
          display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 4px;
          width: 100%; height: 100%; box-sizing: border-box; background: #0d121c;
        }
        .vz-sbs-cell {
          display: flex; flex-direction: column; gap: 3px; min-width: 0; min-height: 0; align-items: center;
        }
        .vz-sbs-cell img {
          flex: 1; min-height: 0; width: 100%; height: 100%; object-fit: contain;
          border: 1px solid #243044; background: #fff; pointer-events: none;
        }
        .vz-adv {
          width: 265px; flex-shrink: 0; background: #111622; border-left: 1px solid #243044;
          padding: 10px; overflow-y: auto; display: flex; flex-direction: column; gap: 8px;
          font-family: ui-monospace, monospace; font-size: 11px;
        }
        .vz-adv.hidden { display: none; }
        .vz-field {
          display: flex; flex-direction: column; gap: 3px; padding: 6px 8px;
          background: #0b0f17; border: 1px solid #1e293b; border-radius: 6px;
        }
        .vz-field-top { display: flex; justify-content: space-between; color: #cbd5e1; }
        .vz-field input[type="range"] { width: 100%; accent-color: #38bdf8; }
        .vz-status {
          display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px;
          padding: 5px 10px; background: #0d121c; border-top: 1px solid #243044;
          font-family: ui-monospace, monospace; font-size: 11px; color: #94a3b8; flex-shrink: 0;
        }
        `,
        'vectorizer-studio-styles'
      );
    }

  _buildUI() {
        this.container.innerHTML = '';
        this.rootEl = makeElement('div', { className: 'vz-root' });

        this.fileInput = makeElement('input', {
          type: 'file',
          accept: 'image/*',
          style: { display: 'none' },
          onchange: (e) => {
            const f = e.target.files && e.target.files[0];
            if (f) this._loadFile(f);
            e.target.value = '';
          }
        });

        this.progressPill = makeElement('span', { className: 'vz-pill' }, 'Ready');

        this.popoutBtn = makeElement('button', {
          className: 'vz-btn',
          title: 'Pop image preview out into a freely resizable dialog box (closes inline preview until dialog closes)',
          onclick: () => this._togglePopout()
        }, '🪟 Pop Out');

        const topBar = makeElement('div', { className: 'vz-bar' },
          makeElement('span', { className: 'vz-title' }, '⚡ VECTORIZER'),
          this.progressPill,
          makeElement('div', { className: 'vz-grp' },
            this.fileInput,
            makeElement('button', { className: 'vz-btn primary', onclick: () => this.fileInput.click() }, '🖼️ Open Image'),
            makeElement('button', { className: 'vz-btn', onclick: () => this._pasteFromClipboard() }, '📥 Paste'),
            makeElement('button', { className: 'vz-btn', onclick: () => this._loadDemoImage() }, '🎯 Demo')
          ),
          makeElement('div', { className: 'vz-grp' },
            makeElement('button', { className: 'vz-btn primary', onclick: () => this._copySvg() }, '📋 Copy SVG'),
            makeElement('button', { className: 'vz-btn', onclick: () => this._downloadSvg() }, '💾 Save .svg'),
            makeElement('button', {
              className: 'vz-btn accent',
              title: 'Send original image + vectorized SVG directly into Luno SVG Lab for live Focus Quad refinement',
              onclick: () => this._sendToSvgLab()
            }, '🎨 Send to SVG Lab')
          ),
          makeElement('div', { className: 'vz-grp' },
            this.popoutBtn,
            makeElement('button', {
              className: 'vz-btn',
              onclick: () => {
                this._toggleAdvanced();
                setTimeout(() => this._fitViewerToHost(), 20);
              }
            }, '⚙️ Advanced'),
            makeElement('button', {
              className: 'vz-btn',
              onclick: () => this._runSelfTests()
            }, '🧪 Tests')
          )
        );

        this._presetBtns = {};
        const presetGrp = makeElement('div', { className: 'vz-grp' },
          makeElement('span', { className: 'vz-lbl' }, 'Preset:')
        );
        for (const [id, label] of [['flat', 'Flat / AI'], ['photo', 'Photo'], ['default', 'Balanced']]) {
          const btn = makeElement('button', {
            className: `vz-btn${this.activePreset === id ? ' active' : ''}`,
            onclick: () => this._applyPreset(id)
          }, label);
          this._presetBtns[id] = btn;
          presetGrp.appendChild(btn);
        }

        this._modeBtns = {};
        const modeGrp = makeElement('div', { className: 'vz-grp' },
          makeElement('span', { className: 'vz-lbl' }, 'Trace:')
        );
        const modeDefs = [
          ['filled', 'Areas', 'Closed filled paths (traces outer shape boundaries)'],
          ['centerline', 'Lines', 'Single open centerline paths down the middle of strokes'],
          ['hybrid', 'Auto', 'Closed filled areas + open single-line centerlines where thin']
        ];
        for (const [id, label, tip] of modeDefs) {
          const btn = makeElement('button', {
            className: `vz-btn${this.options.trace.mode === id ? ' active' : ''}`,
            title: tip,
            onclick: () => {
              this.options = globalThis.VectorizerOptions.merge(this.options, { trace: { mode: id } });
              Object.entries(this._modeBtns).forEach(([k, el]) => el.classList.toggle('active', k === id));
              if (this.sourceImageData) this._scheduleUpdate({ trace: { mode: id } }, 15);
            }
          }, label);
          this._modeBtns[id] = btn;
          modeGrp.appendChild(btn);
        }

        this.detailValEl = makeElement('span', { style: { color: '#38bdf8', fontWeight: '700', minWidth: '88px' } }, this._formatDetailLabel(this.options.detail));
        this.detailSlider = makeElement('input', {
          type: 'range',
          min: 0,
          max: 1,
          step: 0.02,
          value: this.options.detail,
          oninput: (e) => {
            const d = Number(e.target.value);
            this.options.detail = d;
            this.detailValEl.textContent = this._formatDetailLabel(d);
            this._scheduleUpdate({ detail: d }, 45);
          }
        });
        const detailWrap = makeElement('div', { className: 'vz-detail-wrap' },
          makeElement('span', { style: { fontWeight: '700' } }, 'Detail:'),
          this.detailSlider,
          this.detailValEl
        );

        this._viewBtns = {};
        const viewGrp = makeElement('div', { className: 'vz-grp' },
          makeElement('span', { className: 'vz-lbl' }, 'View:')
        );
        for (const [id, label] of [['split', 'Split'], ['sbs', 'Side-by-Side'], ['svg', 'SVG'], ['ref', 'Ref'], ['diff', 'ΔE Diff']]) {
          const btn = makeElement('button', {
            className: `vz-btn${this.viewMode === id ? ' active' : ''}`,
            onclick: () => {
              this.viewMode = id;
              Object.entries(this._viewBtns).forEach(([k, el]) => el.classList.toggle('active', k === id));
              this._renderPreview();
            }
          }, label);
          this._viewBtns[id] = btn;
          viewGrp.appendChild(btn);
        }

        const subBar = makeElement('div', { className: 'vz-bar sub' }, presetGrp, modeGrp, detailWrap, viewGrp);

        this.dropZone = makeElement('div', { className: 'vz-drop' },
          makeElement('div', { style: { fontSize: '18px', fontWeight: '800', color: '#f8fafc' } }, 'Drop or Paste an Image to Vectorize'),
          makeElement('div', { style: { fontSize: '12px', color: '#94a3b8', lineHeight: '1.5' } },
            'Pure-JS OKLab planar & centerline vectorizer: Catmull-Rom upscale, Float64 Kuwahara, 4-connected watershed, Ward MergeTree detail slider, and closed Areas or open Lines tracing. Drag Detail live, pop out to resize freely, or click 🎨 Send to SVG Lab.'
          ),
          makeElement('div', { style: { display: 'flex', gap: '8px', marginTop: '6px' } },
            makeElement('button', { className: 'vz-btn primary', onclick: () => this._pasteFromClipboard() }, '📥 Paste (Ctrl+V)'),
            makeElement('button', { className: 'vz-btn', onclick: () => this.fileInput.click() }, '🖼️ Choose File'),
            makeElement('button', { className: 'vz-btn', onclick: () => this._loadDemoImage() }, '🎯 Load Demo')
          )
        );

        this.viewerEl = makeElement('div', { className: 'vz-viewer hidden' });
        this.stageWrap = makeElement('div', { className: 'vz-stage-wrap' }, this.dropZone, this.viewerEl);

        this.advPanel = this._buildAdvancedPanel();
        const main = makeElement('div', { className: 'vz-main' }, this.stageWrap, this.advPanel);

        this.statusLeft = makeElement('span', {}, 'Ready — drop or Ctrl+V your image (e.g. Mustang reference).');
        this.statusRight = makeElement('span', {}, 'No image loaded');
        const statusBar = makeElement('div', { className: 'vz-status' }, this.statusLeft, this.statusRight);

        this.rootEl.append(topBar, subBar, main, statusBar);
        this.container.appendChild(this.rootEl);

        if (typeof ResizeObserver !== 'undefined') {
          this._stageRO = new ResizeObserver(() => this._fitViewerToHost());
          this._stageRO.observe(this.stageWrap);
        }
      }

  _buildAdvancedPanel() {
        this._advInputs = {};
        const panel = makeElement('div', { className: 'vz-adv hidden' },
          makeElement('div', { style: { color: '#38bdf8', fontWeight: '700', fontSize: '12px', borderBottom: '1px solid #243044', paddingBottom: '6px' } }, '⚙️ Pipeline Parameters')
        );

        const addRange = (key, label, min, max, step, getVal, setPatch) => {
          const valSpan = makeElement('span', { style: { color: '#7dd3fc' } }, String(getVal()));
          const inp = makeElement('input', {
            type: 'range',
            min,
            max,
            step,
            value: getVal(),
            oninput: (e) => {
              const v = Number(e.target.value);
              valSpan.textContent = String(v);
              const patch = setPatch(v);
              this.options = globalThis.VectorizerOptions.merge(this.options, patch);
              this._scheduleUpdate(patch, 90);
            }
          });
          this._advInputs[key] = { inp, valSpan, getVal };
          panel.appendChild(
            makeElement('div', { className: 'vz-field' },
              makeElement('div', { className: 'vz-field-top' }, makeElement('span', {}, label), valSpan),
              inp
            )
          );
        };

        addRange('scale', 'Working Scale', 1, 3, 1, () => this.options.scale, (v) => ({ scale: v }));
        addRange('passes', 'Kuwahara Passes', 0, 4, 1, () => this.options.smooth.passes, (v) => ({ smooth: { passes: v } }));
        addRange('radius', 'Kuwahara Radius', 1, 8, 1, () => this.options.smooth.radius, (v) => ({ smooth: { radius: v } }));
        addRange('markerGrad', 'Seed Gradient ΔE', 0.2, 4.0, 0.2, () => this.options.segment.markerGradient, (v) => ({ segment: { markerGradient: v } }));
        addRange('seedDev', 'Seed Deviation ΔE (0=off)', 0, 8, 0.5, () => this.options.segment.seedDeviation, (v) => ({ segment: { seedDeviation: v } }));
        addRange('minArea', 'Min Area (px)', 0, 80, 2, () => this.options.merge.minArea, (v) => ({ merge: { minArea: v } }));
        addRange('areaExp', 'Area Exponent', 0.2, 1.5, 0.1, () => this.options.merge.areaExponent, (v) => ({ merge: { areaExponent: v } }));
        addRange('maxDE', 'Merge Ceiling ΔE', 4, 60, 1, () => this.options.merge.maxDeltaE, (v) => ({ merge: { maxDeltaE: v } }));
        addRange('maxStrokeW', 'Max Line Width (px)', 1, 60, 1, () => this.options.trace.maxStrokeWidth, (v) => ({ trace: { maxStrokeWidth: v } }));
        addRange('cornerAngle', 'Corner Angle (°)', 25, 110, 5, () => this.options.trace.cornerAngle, (v) => ({ trace: { cornerAngle: v } }));
        addRange('smoothIter', 'Taubin Smooth', 0, 24, 1, () => this.options.trace.smoothIterations, (v) => ({ trace: { smoothIterations: v } }));
        addRange('fitTol', 'Fit Tolerance', 0.2, 2.5, 0.1, () => this.options.trace.fitTolerance, (v) => ({ trace: { fitTolerance: v } }));
        addRange('seamStroke', 'Seam Stroke', 0, 2.0, 0.1, () => this.options.output.seamStroke, (v) => ({ output: { seamStroke: v } }));
        addRange('precision', 'Coord Precision', 0, 3, 1, () => this.options.output.precision, (v) => ({ output: { precision: v } }));

        return panel;
      }

  _syncAdvancedUI() {
      if (this._advInputs) {
        for (const entry of Object.values(this._advInputs)) {
          const v = entry.getVal();
          entry.inp.value = v;
          entry.valSpan.textContent = String(v);
        }
      }
      if (this._modeBtns && this.options?.trace?.mode) {
        Object.entries(this._modeBtns).forEach(([k, el]) => el.classList.toggle('active', k === this.options.trace.mode));
      }
      if (this.detailSlider) {
        this.detailSlider.value = this.options.detail;
        this.detailValEl.textContent = this._formatDetailLabel(this.options.detail);
      }
    }
  _toggleAdvanced() {
    this.showAdvanced = !this.showAdvanced;
    this.advPanel.classList.toggle('hidden', !this.showAdvanced);
  }

  _formatDetailLabel(d) {
    const de = Math.sqrt(globalThis.VectorizerOptions.thresholdFromDetail(d));
    return `${Math.round(d * 100)}% (ΔE ${de.toFixed(1)})`;
  }

  _bindEvents() {
      this._onPasteBound = (e) => {
        const items = e.clipboardData && e.clipboardData.items;
        if (!items) return;
        for (const item of items) {
          if (item.type && item.type.startsWith('image/')) {
            const blob = item.getAsFile();
            if (blob) {
              e.preventDefault();
              this._loadBlob(blob, 'pasted_image');
              break;
            }
          }
        }
      };
      window.addEventListener('paste', this._onPasteBound);

      this._onWindowMoveBound = (e) => {
        if (this._splitDragFn) this._splitDragFn(e.clientX);
      };
      this._onWindowUpBound = () => {
        this._splitDragFn = null;
      };
      window.addEventListener('mousemove', this._onWindowMoveBound);
      window.addEventListener('mouseup', this._onWindowUpBound);

      this.stageWrap.addEventListener('dragover', (e) => {
        e.preventDefault();
        this.stageWrap.classList.add('dragover');
      });
      this.stageWrap.addEventListener('dragleave', () => {
        this.stageWrap.classList.remove('dragover');
      });
      this.stageWrap.addEventListener('drop', (e) => {
        e.preventDefault();
        this.stageWrap.classList.remove('dragover');
        const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (f) this._loadFile(f);
      });
    }
  async _pasteFromClipboard() {
    try {
      if (!navigator.clipboard || !navigator.clipboard.read) {
        this._setStatus('Press Ctrl+V directly to paste an image.', '#fbbf24');
        return;
      }
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find(t => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          await this._loadBlob(blob, 'clipboard_image');
          return;
        }
      }
      this._setStatus('No image found in clipboard.', '#f87171');
    } catch (_) {
      this._setStatus('Clipboard read blocked — press Ctrl+V directly.', '#fbbf24');
    }
  }

  async _loadFile(file) {
    if (!file || !file.type.startsWith('image/')) {
      this._setStatus('Please drop a PNG, JPG, or WebP image.', '#f87171');
      return;
    }
    const slug = (file.name || 'image').replace(/\.[^.]+$/, '');
    await this._loadBlob(file, slug);
  }

  async _loadBlob(blob, name) {
    const dataUrl = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
    await this._loadImageDataUrl(dataUrl, name);
  }

  async _loadImageDataUrl(dataUrl, name = 'image') {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image'));
      el.src = dataUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = this.options.background || '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);

    this.sourceName = name;
    this.sourceDataUrl = dataUrl;
    this.sourceImageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    this.dropZone.classList.add('hidden');
    this.viewerEl.classList.remove('hidden');
    this._runVectorizeFull();
  }

  _loadDemoImage() {
    const w = 400, h = 260;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#f6f5f0';
    ctx.fillRect(0, 0, w, h);

    // Red rounded body
    ctx.fillStyle = '#7b1626';
    ctx.beginPath();
    ctx.moveTo(45, 165); ctx.lineTo(95, 110); ctx.lineTo(245, 85); ctx.lineTo(350, 125);
    ctx.lineTo(355, 185); ctx.lineTo(45, 185); ctx.closePath();
    ctx.fill();

    // Window
    ctx.fillStyle = '#38464d';
    ctx.beginPath();
    ctx.moveTo(135, 115); ctx.lineTo(235, 98); ctx.lineTo(288, 125); ctx.lineTo(130, 130); ctx.closePath();
    ctx.fill();

    // Wheels (circles with inner chrome rings)
    for (const cx of [115, 295]) {
      ctx.fillStyle = '#181d24';
      ctx.beginPath(); ctx.arc(cx, 185, 36, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#d8e0e8';
      ctx.beginPath(); ctx.arc(cx, 185, 21, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#181d24';
      ctx.beginPath(); ctx.arc(cx, 185, 10, 0, Math.PI * 2); ctx.fill();
    }

    // Accent stripe
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(72, 146, 260, 8);

    this._loadImageDataUrl(c.toDataURL('image/png'), 'demo_car');
  }

  _applyPreset(id) {
      this.activePreset = id;
      Object.entries(this._presetBtns).forEach(([k, el]) => el.classList.toggle('active', k === id));
      const prevMode = this.options?.trace?.mode || 'filled';
      const prevMaxW = this.options?.trace?.maxStrokeWidth;
      const base = id === 'default'
        ? globalThis.VectorizerOptions.defaults()
        : globalThis.VectorizerOptions.preset(id);
      this.options = globalThis.VectorizerOptions.merge(base, {
        trace: {
          mode: prevMode,
          ...(prevMaxW !== undefined ? { maxStrokeWidth: prevMaxW } : {})
        }
      });
      this._syncAdvancedUI();
      if (this.sourceImageData) {
        this._scheduleUpdate(this.options, 20);
      }
    }
  async _runVectorizeFull() {
      if (!this.sourceImageData) return;
      clearTimeout(this._updateTimer);
      this._setStatus('Vectorizing image...', '#38bdf8');
      try {
        const res = await this.client.vectorize(this.sourceImageData, this.options, (p) => {
          this.progressPill.textContent = p.stage === 'done' ? 'Done' : `${p.stage} (${Math.round(p.fraction * 100)}%)`;
        });
        if (!res || res.stale) return;
        this._applyResult(res.svg, res.stats);
      } catch (err) {
        this.progressPill.textContent = 'Error';
        this._setStatus(`Vectorize failed: ${err.message}`, '#f87171');
      }
    }
  _scheduleUpdate(patch, delayMs = 45) {
    if (!this.sourceImageData) return;
    clearTimeout(this._updateTimer);
    this._updateTimer = setTimeout(async () => {
      try {
        const res = await this.client.update(patch, (p) => {
          this.progressPill.textContent = p.stage === 'done' ? 'Done' : `${p.stage}...`;
        });
        if (!res || res.stale) return;
        this._applyResult(res.svg, res.stats);
      } catch (err) {
        this._setStatus(`Update failed: ${err.message}`, '#f87171');
      }
    }, delayMs);
  }

  _applyResult(svg, stats) {
    this.lastSvg = svg || '';
    this.lastStats = stats || null;
    this.lastEval = null;
    if (this.lastSvgUrl) {
      URL.revokeObjectURL(this.lastSvgUrl);
      this.lastSvgUrl = null;
    }
    if (this.lastSvg) {
      this.lastSvgUrl = URL.createObjectURL(new Blob([this.lastSvg], { type: 'image/svg+xml;charset=utf-8' }));
    }

    if (stats) {
      const kb = (stats.svgBytes / 1024).toFixed(1);
      this.progressPill.textContent = `${stats.totalMs}ms (${stats.firstStageRun})`;
      this.statusRight.textContent = `${stats.width}×${stats.height} @${stats.scale}x • ${stats.pathCount} paths • ${stats.segmentCount} segs • ${kb} KB • ${stats.regionCount}/${stats.leafRegionCount} regions`;
      this._setStatus(`Vectorized in ${stats.totalMs}ms (re-ran from "${stats.firstStageRun}"). Drag Detail to re-cut instantly.`, '#34d399');
    }
    this._renderPreview();
  }

  async _renderPreview() {
      if (!this.sourceImageData || !this.lastSvgUrl) return;
      this._splitDragFn = null;
      this.viewerEl.innerHTML = '';
      const bgStyle = this.options.background || '#ffffff';

      if (this.viewMode === 'svg') {
        this.viewerEl.appendChild(makeElement('img', { src: this.lastSvgUrl, style: { background: bgStyle } }));
        this._fitViewerToHost();
        return;
      }
      if (this.viewMode === 'ref') {
        this.viewerEl.appendChild(makeElement('img', { src: this.sourceDataUrl, style: { background: bgStyle } }));
        this._fitViewerToHost();
        return;
      }
      if (this.viewMode === 'sbs') {
        const sbs = makeElement('div', { className: 'vz-sbs' },
          makeElement('div', { className: 'vz-sbs-cell' },
            makeElement('span', { className: 'vz-lbl' }, 'ORIGINAL REFERENCE'),
            makeElement('img', { src: this.sourceDataUrl, style: { background: bgStyle } })
          ),
          makeElement('div', { className: 'vz-sbs-cell' },
            makeElement('span', { className: 'vz-lbl' }, `VECTOR SVG (${this.lastStats?.pathCount || 0} paths)`),
            makeElement('img', { src: this.lastSvgUrl, style: { background: bgStyle } })
          )
        );
        this.viewerEl.appendChild(sbs);
        this._fitViewerToHost();
        return;
      }
      if (this.viewMode === 'diff') {
        this._fitViewerToHost();
        await this._renderDiffView();
        return;
      }

      // Default: full-bleed interactive Split Wipe (Ref left / Vector SVG right)
      const box = makeElement('div', { className: 'vz-split-box' });
      const baseImg = makeElement('img', { src: this.lastSvgUrl, style: { background: bgStyle } });
      const topImg = makeElement('img', { src: this.sourceDataUrl, style: { background: bgStyle } });
      const topWrap = makeElement('div', { className: 'vz-split-top', style: { clipPath: `inset(0 ${100 - this.splitPct}% 0 0)` } }, topImg);
      const handle = makeElement('div', { className: 'vz-split-handle', style: { left: `${this.splitPct}%` } });
      const tagL = makeElement('span', { className: 'vz-split-tag', style: { left: '8px' } }, 'REF');
      const tagR = makeElement('span', { className: 'vz-split-tag', style: { right: '8px' } }, `SVG (${this.lastStats?.pathCount || 0}p)`);

      const updateSplit = (clientX) => {
        const rect = box.getBoundingClientRect();
        if (!rect.width) return;
        const pct = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
        this.splitPct = pct;
        topWrap.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
        handle.style.left = `${pct}%`;
      };

      box.addEventListener('mousedown', (e) => {
        e.preventDefault();
        this._splitDragFn = updateSplit;
        updateSplit(e.clientX);
      });
      box.addEventListener('click', (e) => updateSplit(e.clientX));

      box.append(baseImg, topWrap, handle, tagL, tagR);
      this.viewerEl.appendChild(box);
      this._fitViewerToHost();
    }
  async _renderDiffView() {
    const seq = ++this._evalSeq;
    const holder = makeElement('div', { style: { padding: '16px', fontFamily: 'ui-monospace, monospace', color: '#38bdf8' } }, 'Computing OKLab ΔE heatmap & SSIM...');
    this.viewerEl.appendChild(holder);

    try {
      const rendered = await globalThis.Evaluator.renderSvg(
        this.lastSvg,
        this.sourceImageData.width,
        this.sourceImageData.height,
        this.options.background
      );
      if (seq !== this._evalSeq || this.viewMode !== 'diff') return;

      const metrics = globalThis.Evaluator.compareImageData(
        this.sourceImageData,
        rendered,
        this.lastStats || {},
        this.options.background
      );
      this.lastEval = metrics;

      const diff = globalThis.Evaluator.diffImage(this.sourceImageData, rendered, {
        bgHex: this.options.background
      });
      const canvas = document.createElement('canvas');
      canvas.width = diff.width;
      canvas.height = diff.height;
      const ctx = canvas.getContext('2d');
      ctx.putImageData(new ImageData(diff.data, diff.width, diff.height), 0, 0);

      this.viewerEl.innerHTML = '';
      this.viewerEl.appendChild(canvas);
      this._setStatus(
        `ΔE Heatmap (Black=match) • Mean ΔE: ${metrics.meanDeltaE} • P95 ΔE: ${metrics.p95DeltaE} • SSIM: ${metrics.ssim}`,
        metrics.meanDeltaE <= 3.5 ? '#34d399' : '#fbbf24'
      );
    } catch (err) {
      if (seq === this._evalSeq) {
        this._setStatus(`Diff evaluation failed: ${err.message}`, '#f87171');
      }
    }
  }

  async _copySvg() {
    if (!this.lastSvg) return this._setStatus('No SVG generated yet.', '#fbbf24');
    try {
      await navigator.clipboard.writeText(this.lastSvg);
      this._setStatus(`Copied SVG (${(this.lastSvg.length / 1024).toFixed(1)} KB) to clipboard!`, '#34d399');
    } catch (err) {
      this._setStatus(`Clipboard copy failed: ${err.message}`, '#f87171');
    }
  }

  _downloadSvg() {
    if (!this.lastSvg) return this._setStatus('No SVG generated yet.', '#fbbf24');
    const url = URL.createObjectURL(new Blob([this.lastSvg], { type: 'image/svg+xml;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${this.sourceName || 'vectorized'}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this._setStatus(`Downloaded ${a.download}`, '#34d399');
  }

  async _sendToSvgLab() {
      if (!this.lastSvg) return this._setStatus('Vectorize an image first before sending to SVG Lab.', '#fbbf24');
      try {
        this._setStatus('Sending reference + vectorized SVG to Luno SVG Lab...', '#a78bfa');

        if (typeof globalThis.SvgLabModel === 'undefined') {
          await new Promise((resolve, reject) => {
            const s = document.createElement('script');
            const host = (window.location && window.location.hostname) || '';
            s.src = host.endsWith('.github.io')
              ? `https://${host.split('.')[0]}.github.io/Library/SvgLabModel.js`
              : '/Library/SvgLabModel.js';
            s.onload = resolve;
            s.onerror = reject;
            document.head.appendChild(s);
          });
        }

        const model = new globalThis.SvgLabModel();
        model.importSvgString(this.lastSvg, { recordUndo: false, silent: true });
        model.applyPatch({
          stage: {
            name: this.sourceName || 'Vectorized SVG',
            stageLabel: `Vectorized (${this.lastStats?.pathCount || 0} paths)`
          }
        }, { recordUndo: false, silent: true });

        const docJson = model.toJSON();
        await this._writeSvgLabIdb('activeDocJson', docJson);
        if (this.sourceDataUrl) {
          await this._writeSvgLabIdb('refImageDataUrl', this.sourceDataUrl);
        }

        let liveSynced = false;
        if (typeof BroadcastChannel !== 'undefined') {
          try {
            const ch = new BroadcastChannel('luno_svg_lab_sync');
            const replyId = 'vec_' + Date.now();
            const acked = new Promise((resolve) => {
              const timer = setTimeout(() => resolve(false), 260);
              ch.onmessage = (ev) => {
                if (ev?.data?.type === 'ACK_VECTORIZER' && ev.data.replyId === replyId) {
                  clearTimeout(timer);
                  resolve(true);
                }
              };
            });
            ch.postMessage({ type: 'LOAD_FROM_VECTORIZER', replyId, doc: docJson, refDataUrl: this.sourceDataUrl, name: this.sourceName });
            liveSynced = await acked;
            ch.close();
          } catch (_) {}
        }

        if (!liveSynced && typeof globalThis.LunoSvgLab !== 'undefined' && typeof globalThis.LunoSvgLab.open === 'function') {
          const lab = await globalThis.LunoSvgLab.open();
          lab.model.reset(docJson);
          if (this.sourceDataUrl) await lab._setRefDataUrl(this.sourceDataUrl, 'Vectorizer');
          liveSynced = true;
        }

        try { await navigator.clipboard.writeText(this.lastSvg); } catch (_) {}
        this._setStatus(
          liveSynced
            ? '🎨 Synced live straight into your open Luno SVG Lab window!'
            : '🎨 Saved Reference + SVG to Luno SVG Lab cache — open SVG Lab in Luno to load it immediately!',
          '#34d399'
        );
      } catch (err) {
        this._setStatus(`SVG Lab handoff failed: ${err.message}`, '#f87171');
      }
    }
  _writeSvgLabIdb(key, val) {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('LunoSvgLabDB', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('kv')) req.result.createObjectStore('kv');
      };
      req.onsuccess = () => {
        const tx = req.result.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(val, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async _runSelfTests() {
      this._setStatus('🧪 Running self-test suite...', '#38bdf8');
      try {
        const res = await globalThis.VectorizerTestSuite.runAll();
        if (res.allGreen) {
          this._setStatus(`🧪 Self-Test Suite: ${res.passed}/${res.total} PASSED!`, '#34d399');
        } else {
          const failed = res.results.filter((r) => !r.pass);
          console.warn('[Vectorizer] Self-test failures:', failed);
          this._setStatus(`🧪 ${res.passed}/${res.total} passed. FAILED: ${failed.map((f) => f.name).join(' | ')}`, '#f87171');
        }
      } catch (err) {
        this._setStatus(`🧪 Self-Test crashed: ${err.message}`, '#f87171');
      }
    }
  _setStatus(msg, color = '#94a3b8') {
    if (!this.statusLeft) return;
    this.statusLeft.textContent = msg;
    this.statusLeft.style.color = color;
  }

  destroy() {
      clearTimeout(this._updateTimer);
      if (this._stageRO) {
        this._stageRO.disconnect();
        this._stageRO = null;
      }
      this._closePopoutDialog();
      if (this._onPasteBound) {
        window.removeEventListener('paste', this._onPasteBound);
        this._onPasteBound = null;
      }
      if (this._onWindowMoveBound) {
        window.removeEventListener('mousemove', this._onWindowMoveBound);
        this._onWindowMoveBound = null;
      }
      if (this._onWindowUpBound) {
        window.removeEventListener('mouseup', this._onWindowUpBound);
        this._onWindowUpBound = null;
      }
      if (this.lastSvgUrl) {
        URL.revokeObjectURL(this.lastSvgUrl);
        this.lastSvgUrl = null;
      }
      if (this.client) {
        this.client.dispose();
        this.client = null;
      }
    }
  async _checkHandoff() {
      try {
        const params = new URLSearchParams(window.location.search || '');
        if (params.get('handoff') !== '1') return;
        const item = await new Promise((resolve) => {
          const req = indexedDB.open('LunoImageHandoffDB', 1);
          req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains('kv')) req.result.createObjectStore('kv');
          };
          req.onsuccess = () => {
            const tx = req.result.transaction('kv', 'readonly');
            const g = tx.objectStore('kv').get('pendingVectorizerImage');
            g.onsuccess = () => resolve(g.result || null);
            g.onerror = () => resolve(null);
          };
          req.onerror = () => resolve(null);
        });
        if (item && item.dataUrl) {
          await this._loadImageDataUrl(item.dataUrl, item.name || 'handoff_image');
        }
      } catch (_) {}
    }

  _fitViewerToHost() {
      if (!this.viewerEl || !this.sourceImageData) return;
      const host = (this.isPoppedOut && this._popoutHostEl) ? this._popoutHostEl : this.stageWrap;
      if (!host) return;
      const rect = host.getBoundingClientRect();
      const pad = 12;
      const availW = Math.max(80, rect.width - pad);
      const availH = Math.max(80, rect.height - pad);
      if (!availW || !availH) return;

      const imgW = this.sourceImageData.width || 1;
      const imgH = this.sourceImageData.height || 1;
      const aspect = this.viewMode === 'sbs' ? ((imgW * 2) / imgH) : (imgW / imgH);

      let targetW = availW;
      let targetH = targetW / aspect;
      if (targetH > availH) {
        targetH = availH;
        targetW = targetH * aspect;
      }

      this.viewerEl.style.width = `${Math.max(40, Math.floor(targetW))}px`;
      this.viewerEl.style.height = `${Math.max(40, Math.floor(targetH))}px`;
    }

  _togglePopout() {
        if (this.isPoppedOut) {
          this._closePopoutDialog();
          return;
        }
        if (!this.sourceImageData) {
          this._setStatus('Load or paste an image first before popping out the preview.', '#fbbf24');
          return;
        }
        if (typeof UITools === 'undefined' || typeof UITools.makeDialog !== 'function') {
          this._setStatus('UITools.makeDialog is unavailable in this environment.', '#f87171');
          return;
        }

        this.isPoppedOut = true;
        this.stageWrap.classList.add('collapsed');
        this.rootEl.classList.add('popped-out');
        this.popoutBtn.textContent = '📥 Dock';
        this.popoutBtn.classList.add('active');

        // UITools strips every attribute (class and style included) from the element it receives as
        // contentElement, so the centering host lives in a child and the dialog gets a plain outer div.
        this._popoutHostEl = makeElement('div', {
          className: 'vz-popout-host',
          style: { position: 'absolute', top: '0', left: '0', right: '0', bottom: '0' }
        });
        this._popoutHostEl.appendChild(this.viewerEl);
        const dialogContent = makeElement('div', {}, this._popoutHostEl);

        const dlgW = Math.min(window.innerWidth - 40, Math.max(640, Math.round(window.innerWidth * 0.86)));
        const dlgH = Math.min(window.innerHeight - 130, Math.max(420, Math.round(window.innerHeight * 0.74)));

        this._popoutDialog = UITools.makeDialog({
          env: this.env,
          title: `⚡ Vectorizer Preview — ${this.sourceName || 'Image'}`,
          size: [dlgW, dlgH],
          position: [Math.max(12, Math.round((window.innerWidth - dlgW) / 2)), 112],
          noPadding: true,
          contentElement: dialogContent,
          onResize: () => this._fitViewerToHost(),
          onGeometryChange: () => this._fitViewerToHost(),
          onClose: () => this._dockBackInline()
        });

        if (typeof ResizeObserver !== 'undefined') {
          this._popoutRO = new ResizeObserver(() => this._fitViewerToHost());
          this._popoutRO.observe(this._popoutHostEl);
        }

        setTimeout(() => this._fitViewerToHost(), 30);
        this._setStatus('Popped preview out into a resizable dialog — drag any edge/corner to scale, or close to dock back.', '#38bdf8');
      }
  _closePopoutDialog() {
      if (this._popoutDialog && typeof this._popoutDialog.close === 'function') {
        const dlg = this._popoutDialog;
        this._popoutDialog = null;
        dlg.close();
      }
      this._dockBackInline();
    }

  _dockBackInline() {
      if (this._popoutRO) {
        this._popoutRO.disconnect();
        this._popoutRO = null;
      }
      this._popoutDialog = null;
      this._popoutHostEl = null;
      if (!this.isPoppedOut) return;

      this.isPoppedOut = false;
      this.rootEl.classList.remove('popped-out');
      this.stageWrap.classList.remove('collapsed');
      if (this.viewerEl && this.viewerEl.parentNode !== this.stageWrap) {
        this.stageWrap.appendChild(this.viewerEl);
      }
      if (this.popoutBtn) {
        this.popoutBtn.textContent = '🪟 Pop Out';
        this.popoutBtn.classList.remove('active');
      }
      setTimeout(() => this._fitViewerToHost(), 20);
    }
}

globalThis.Vectorizer = Vectorizer;
if (typeof module !== 'undefined' && module.exports) module.exports = Vectorizer;