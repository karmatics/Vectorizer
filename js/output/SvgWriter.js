class SvgWriter {
  static run(shapes, opts = {}) {
    const width = Math.max(1, Math.round(Number(opts.width) || 100));
    const height = Math.max(1, Math.round(Number(opts.height) || 100));
    const scale = Math.max(1e-6, Number(opts.scale) || 1);
    const precision = opts.precision !== undefined ? opts.precision | 0 : 1;
    const seamStroke = opts.seamStroke !== undefined ? Number(opts.seamStroke) : 0.6;
    const backgroundRect = opts.backgroundRect !== false;

    const lines = [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`
    ];

    if (backgroundRect && shapes.length > 0) {
      lines.push(`  <rect width="${width}" height="${height}" fill="${shapes[0].fill}" />`);
    }

    const strokeAttr = seamStroke > 0
      ? ` stroke-width="${SvgWriter._fmt(seamStroke, 2)}" stroke-linejoin="round" stroke-linecap="round"`
      : '';

    let segmentCount = 0;
    for (let i = 0; i < shapes.length; i++) {
      const s = shapes[i];
      if (!s.segs || s.segs.length === 0) continue;
      const d = SvgWriter._pathData(s.segs, scale, precision);
      if (!d) continue;
      segmentCount += s.segs.length >> 3;
      const strokeColor = seamStroke > 0 ? ` stroke="${s.fill}"` : '';
      lines.push(`  <path d="${d}" fill="${s.fill}"${strokeColor}${strokeAttr} />`);
    }

    lines.push('</svg>');
    return {
      svg: lines.join('\n'),
      pathCount: shapes.length,
      segmentCount
    };
  }

  static _pathData(segs, scale, precision) {
    if (!segs || segs.length < 8) return '';
    const inv = 1 / scale;
    const fmt = (v) => SvgWriter._fmt(v * inv, precision);
    const parts = [`M${fmt(segs[0])} ${fmt(segs[1])}`];

    for (let i = 0; i < segs.length; i += 8) {
      const x0 = segs[i],     y0 = segs[i + 1];
      const c1x = segs[i + 2], c1y = segs[i + 3];
      const c2x = segs[i + 4], c2y = segs[i + 5];
      const x1 = segs[i + 6], y1 = segs[i + 7];

      if (SvgWriter._isFlat(x0, y0, c1x, c1y, c2x, c2y, x1, y1, 0.05)) {
        parts.push(`L${fmt(x1)} ${fmt(y1)}`);
      } else {
        parts.push(`C${fmt(c1x)} ${fmt(c1y)} ${fmt(c2x)} ${fmt(c2y)} ${fmt(x1)} ${fmt(y1)}`);
      }
    }

    parts.push('Z');
    return parts.join(' ');
  }

  static _isFlat(x0, y0, c1x, c1y, c2x, c2y, x1, y1, tol) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-9) {
      return Math.hypot(c1x - x0, c1y - y0) <= tol && Math.hypot(c2x - x0, c2y - y0) <= tol;
    }

    const cross1 = (c1x - x0) * dy - (c1y - y0) * dx;
    const cross2 = (c2x - x0) * dy - (c2y - y0) * dx;
    const tolSqLen = tol * tol * lenSq;
    if (cross1 * cross1 > tolSqLen || cross2 * cross2 > tolSqLen) return false;

    const proj1 = (c1x - x0) * dx + (c1y - y0) * dy;
    const proj2 = (c2x - x0) * dx + (c2y - y0) * dy;
    return proj1 >= -tol * Math.sqrt(lenSq) && proj1 <= lenSq + tol * Math.sqrt(lenSq) &&
           proj2 >= -tol * Math.sqrt(lenSq) && proj2 <= lenSq + tol * Math.sqrt(lenSq);
  }

  static _fmt(val, precision) {
    const fixed = val.toFixed(precision);
    if (precision <= 0) return fixed === '-0' ? '0' : fixed;
    const trimmed = fixed.replace(/\.?0+$/, '');
    return trimmed === '-0' || trimmed === '' ? '0' : trimmed;
  }
}

globalThis.SvgWriter = SvgWriter;
if (typeof module !== 'undefined' && module.exports) module.exports = SvgWriter;