class SvgWriter {

  static run(shapes, opts = {}) {
      const width = Math.max(1, Math.round(Number(opts.width) || 100));
      const height = Math.max(1, Math.round(Number(opts.height) || 100));
      const scale = Math.max(1e-6, Number(opts.scale) || 1);
      const sx = Math.max(1e-6, Number(opts.scaleX) || scale);
      const sy = Math.max(1e-6, Number(opts.scaleY) || scale);
      const avgScale = 0.5 * (sx + sy);
      const precision = opts.precision !== undefined ? opts.precision | 0 : 1;
      const seamStroke = opts.seamStroke !== undefined ? Number(opts.seamStroke) : 0.5;
      const backgroundRect = opts.backgroundRect !== false;

      const lines = [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`
      ];

      const firstFill = shapes.find((s) => s.kind !== 'stroke');
      const bgColor = firstFill ? firstFill.fill : (opts.backgroundColor || null);
      if (backgroundRect && bgColor) {
        lines.push(`  <rect width="${width}" height="${height}" fill="${bgColor}" />`);
      }

      let segmentCount = 0;
      let pathCount = 0;
      for (let i = 0; i < shapes.length; i++) {
        const s = shapes[i];
        if (!s.segs || s.segs.length === 0) continue;
        const isStroke = s.kind === 'stroke';
        const closed = isStroke ? Boolean(s.closed) : true;
        const d = SvgWriter._pathData(s.segs, sx, sy, precision, closed);
        if (!d) continue;
        segmentCount += s.segs.length >> 3;
        pathCount++;

        if (isStroke) {
          const sw = Math.max(0.25, (s.strokeWidth || 1) / avgScale);
          lines.push(
            `  <path d="${d}" fill="none" stroke="${s.fill}" stroke-width="${SvgWriter._fmt(sw, 2)}" stroke-linecap="round" stroke-linejoin="round" />`
          );
          continue;
        }

        let strokeAttr = '';
        if (seamStroke > 0) {
          const sw = SvgWriter._strokeWidth(s, sx, sy, seamStroke);
          if (sw >= 0.02) {
            strokeAttr = ` stroke="${s.fill}" stroke-width="${SvgWriter._fmt(sw, 2)}" stroke-linejoin="round" stroke-linecap="round"`;
          }
        }
        lines.push(`  <path d="${d}" fill="${s.fill}"${strokeAttr} />`);
      }

      lines.push('</svg>');
      return {
        svg: lines.join('\n'),
        pathCount,
        segmentCount
      };
    }
  // Seam stroke grows a shape by half its width on every side, so thin shapes get a thinner stroke:
  // never more than a quarter of the shape's estimated thickness (2 * area / perimeter).
  static _strokeWidth(shape, sx, sy, seamStroke) {
    const areaOrig = Math.abs(shape.area || 0) / (sx * sy);
    const perim = SvgWriter._perimeter(shape.segs, sx, sy);
    if (perim <= 1e-6 || areaOrig <= 0) return seamStroke;
    const thickness = (2 * areaOrig) / perim;
    return Math.min(seamStroke, 0.25 * thickness);
  }

  static _perimeter(segs, sx, sy) {
    let total = 0;
    for (let i = 0; i < segs.length; i += 8) {
      const ax = segs[i] / sx;
      const ay = segs[i + 1] / sy;
      const c1x = segs[i + 2] / sx;
      const c1y = segs[i + 3] / sy;
      const c2x = segs[i + 4] / sx;
      const c2y = segs[i + 5] / sy;
      const bx = segs[i + 6] / sx;
      const by = segs[i + 7] / sy;
      const chord = Math.hypot(bx - ax, by - ay);
      const poly = Math.hypot(c1x - ax, c1y - ay) + Math.hypot(c2x - c1x, c2y - c1y) + Math.hypot(bx - c2x, by - c2y);
      total += 0.5 * (chord + poly);
    }
    return total;
  }

  static _pathData(segs, sx, sy, precision, closed = true) {
      if (!segs || segs.length < 8) return '';
      const ix = 1 / sx;
      const iy = 1 / sy;
      const fx = (v) => SvgWriter._fmt(v * ix, precision);
      const fy = (v) => SvgWriter._fmt(v * iy, precision);
      const parts = [`M${fx(segs[0])} ${fy(segs[1])}`];

      for (let i = 0; i < segs.length; i += 8) {
        const x0 = segs[i],     y0 = segs[i + 1];
        const c1x = segs[i + 2], c1y = segs[i + 3];
        const c2x = segs[i + 4], c2y = segs[i + 5];
        const x1 = segs[i + 6], y1 = segs[i + 7];

        if (SvgWriter._isFlat(x0, y0, c1x, c1y, c2x, c2y, x1, y1, 0.05)) {
          parts.push(`L${fx(x1)} ${fy(y1)}`);
        } else {
          parts.push(`C${fx(c1x)} ${fy(c1y)} ${fx(c2x)} ${fy(c2y)} ${fx(x1)} ${fy(y1)}`);
        }
      }

      if (closed) parts.push('Z');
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