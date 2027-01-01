/* ==========================================================================
   FileCraft Pro — Universal Converters
   Image batch conversion/resize/filters/ICO/Target-KB binary-search compression,
   DOCX/XLSX/CSV/MD/HTML/TXT -> PDF, Data format matrix (CSV/JSON/XLSX/HTML/MD),
   Markdown <-> HTML <-> Text, and ZIP creator & extractor.
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const { escapeHtml, detectFileType, getBaseName } = FCPro.utils;

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error(`Could not load image: ${file.name}`));
      };
      img.src = url;
    });
  }

  /**
   * Build a valid single-image .ICO container wrapping a PNG payload (supported by all modern OS/browsers).
   */
  async function canvasToIcoBlob(canvas, size = 256) {
    const iconCanvas = document.createElement('canvas');
    iconCanvas.width = size;
    iconCanvas.height = size;
    const ctx = iconCanvas.getContext('2d');
    const ratio = Math.min(size / canvas.width, size / canvas.height);
    const dw = Math.round(canvas.width * ratio);
    const dh = Math.round(canvas.height * ratio);
    ctx.drawImage(canvas, Math.round((size - dw) / 2), Math.round((size - dh) / 2), dw, dh);

    const pngBlob = await new Promise(res => iconCanvas.toBlob(res, 'image/png'));
    const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
    const header = new Uint8Array(22 + pngBytes.length);
    const view = new DataView(header.buffer);
    view.setUint16(0, 0, true);       // reserved
    view.setUint16(2, 1, true);       // type: 1 = icon
    view.setUint16(4, 1, true);       // image count
    header[6] = size >= 256 ? 0 : size;
    header[7] = size >= 256 ? 0 : size;
    header[8] = 0;                    // color palette
    header[9] = 0;                    // reserved
    view.setUint16(10, 1, true);      // color planes
    view.setUint16(12, 32, true);     // bpp
    view.setUint32(14, pngBytes.length, true);
    view.setUint32(18, 22, true);     // offset
    header.set(pngBytes, 22);
    return new Blob([header], { type: 'image/x-icon' });
  }

  /**
   * Encode uncompressed 24-bit BMP blob from canvas
   */
  function canvasToBmpBlob(canvas) {
    const w = canvas.width;
    const h = canvas.height;
    const ctx = canvas.getContext('2d');
    const imgData = ctx.getImageData(0, 0, w, h).data;
    const rowSize = Math.floor((24 * w + 31) / 32) * 4;
    const pixelArraySize = rowSize * h;
    const buf = new ArrayBuffer(54 + pixelArraySize);
    const v = new DataView(buf);
    v.setUint8(0, 0x42); v.setUint8(1, 0x4D); // BM
    v.setUint32(2, 54 + pixelArraySize, true);
    v.setUint32(10, 54, true);
    v.setUint32(14, 40, true);
    v.setInt32(18, w, true);
    v.setInt32(22, h, true); // bottom-up
    v.setUint16(26, 1, true);
    v.setUint16(28, 24, true);
    v.setUint32(34, pixelArraySize, true);
    const out = new Uint8Array(buf);
    for (let y = 0; y < h; y++) {
      const srcY = h - 1 - y;
      const rowOff = 54 + y * rowSize;
      for (let x = 0; x < w; x++) {
        const si = (srcY * w + x) * 4;
        const di = rowOff + x * 3;
        out[di] = imgData[si + 2];     // B
        out[di + 1] = imgData[si + 1]; // G
        out[di + 2] = imgData[si];     // R
      }
    }
    return new Blob([buf], { type: 'image/bmp' });
  }

  let avifSupported = null;
  async function supportsAvif() {
    if (avifSupported !== null) return avifSupported;
    try {
      const c = document.createElement('canvas');
      c.width = c.height = 2;
      const b = await new Promise(res => c.toBlob(res, 'image/avif', 0.8));
      avifSupported = !!(b && b.type === 'image/avif');
    } catch (_) {
      avifSupported = false;
    }
    return avifSupported;
  }

  /**
   * Transform / convert / resize / rotate / flip / filter any image
   * Uses multi-step progressive downscaling for razor-sharp resizing with minimal loss.
   */
  async function convertImage(file, options = {}) {
    const {
      format = 'png',          // 'png' | 'jpeg' | 'webp' | 'avif' | 'bmp' | 'ico'
      quality = 0.92,
      resizeMode = 'original', // 'original' | 'percent' | 'exact' | 'maxWidth'
      percent = 100,
      width = 0,
      height = 0,
      maxWidth = 0,
      maintainAspect = true,
      rotate = 0,
      flipH = false,
      flipV = false,
      filter = 'none',
      bgColor = '#FFFFFF'
    } = options;

    const img = await loadImage(file);
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;

    const rot = FCPro.pdfEngine.normalizeAngle(rotate);
    const swap = rot === 90 || rot === 270;
    const baseW = swap ? natH : natW;
    const baseH = swap ? natW : natH;
    let targetW = baseW;
    let targetH = baseH;

    if (resizeMode === 'percent' && percent > 0) {
      const f = percent / 100;
      targetW = Math.max(1, Math.round(targetW * f));
      targetH = Math.max(1, Math.round(targetH * f));
    } else if (resizeMode === 'maxWidth' && maxWidth > 0 && targetW > maxWidth) {
      const f = maxWidth / targetW;
      targetW = Math.round(maxWidth);
      targetH = Math.max(1, Math.round(targetH * f));
    } else if (resizeMode === 'exact' && (width > 0 || height > 0)) {
      if (maintainAspect) {
        if (width > 0 && !height) {
          targetH = Math.max(1, Math.round((targetH * width) / targetW));
          targetW = Math.round(width);
        } else if (height > 0 && !width) {
          targetW = Math.max(1, Math.round((targetW * height) / targetH));
          targetH = Math.round(height);
        } else {
          const r = Math.min(width / targetW, height / targetH);
          targetW = Math.max(1, Math.round(targetW * r));
          targetH = Math.max(1, Math.round(targetH * r));
        }
      } else {
        targetW = Math.max(1, Math.round(width || targetW));
        targetH = Math.max(1, Math.round(height || targetH));
      }
    }

    // Step 1: Apply rotation / flip / filter at native resolution first
    const oriented = document.createElement('canvas');
    oriented.width = baseW;
    oriented.height = baseH;
    const octx = oriented.getContext('2d');
    const opaqueOut = format === 'jpeg' || format === 'jpg' || format === 'bmp';
    if (opaqueOut) {
      octx.fillStyle = bgColor || '#FFFFFF';
      octx.fillRect(0, 0, baseW, baseH);
    }
    const filterMap = {
      none: 'none',
      grayscale: 'grayscale(100%)',
      sepia: 'sepia(85%)',
      invert: 'invert(100%)',
      bright: 'brightness(118%) contrast(105%)',
      contrast: 'contrast(130%) saturate(110%)'
    };
    octx.filter = filterMap[filter] || 'none';
    octx.save();
    octx.translate(baseW / 2, baseH / 2);
    octx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    octx.rotate((rot * Math.PI) / 180);
    octx.drawImage(img, -natW / 2, -natH / 2, natW, natH);
    octx.restore();
    octx.filter = 'none';

    // Step 2: Multi-step progressive downscale when shrinking
    const canvas = (targetW === baseW && targetH === baseH)
      ? oriented
      : FCPro.pdfEngine.progressiveResizeCanvas(oriented, targetW, targetH, {
          background: opaqueOut ? (bgColor || '#FFFFFF') : 'transparent'
        });

    let blob;
    let outFormat = format;
    if (outFormat === 'avif' && !(await supportsAvif())) outFormat = 'webp';
    let ext = outFormat === 'jpeg' ? 'jpg' : outFormat;

    if (outFormat === 'ico') {
      blob = await canvasToIcoBlob(canvas, Math.min(256, Math.max(32, targetW)));
    } else if (outFormat === 'bmp') {
      blob = canvasToBmpBlob(canvas);
    } else {
      const mime = outFormat === 'jpg' ? 'image/jpeg' : `image/${outFormat}`;
      blob = await new Promise((resolve, reject) => {
        canvas.toBlob(b => b ? resolve(b) : reject(new Error('Image encoding failed.')), mime, quality);
      });
    }
    return { blob, ext, width: targetW, height: targetH };
  }

  /**
   * World-class Image Compressor:
   * - Supports 'auto' (compares WebP/AVIF vs JPEG at high perceptual quality & picks smallest; skips JPEG if transparent)
   * - Decodes image ONCE and reuses canvas during Target-KB binary search
   */
  function canvasHasTransparency(canvas) {
    try {
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const w = canvas.width, h = canvas.height;
      // Sample at most ~64k pixels for instant alpha detection even on huge photos
      const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 65536)));
      const data = ctx.getImageData(0, 0, w, h).data;
      for (let y = 0; y < h; y += step) {
        for (let x = 0; x < w; x += step) {
          if (data[((y * w + x) << 2) + 3] < 250) return true;
        }
      }
    } catch (_) {}
    return false;
  }

  async function compressImageSmart(file, options = {}) {
    const {
      format = 'auto',
      quality = 0.80,
      maxWidth = 0,
      targetKB = 0
    } = options;

    const img = await loadImage(file);
    const natW = img.naturalWidth || img.width || 1;
    const natH = img.naturalHeight || img.height || 1;
    const initW = (maxWidth > 0 && natW > maxWidth) ? maxWidth : natW;
    const initH = Math.max(1, Math.round(natH * (initW / natW)));

    const renderToCanvas = (w, h, opaque) => {
      if (w < natW * 0.6 && FCPro.pdfEngine?.progressiveResizeCanvas) {
        return FCPro.pdfEngine.progressiveResizeCanvas(img, w, h, { background: opaque ? '#FFFFFF' : 'transparent' });
      }
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      if (opaque) { ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, w, h); }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, h);
      return c;
    };

    const encodeFromCanvas = (canvas, fmt, q) => {
      const f = fmt === 'jpg' ? 'jpeg' : fmt;
      const mime = `image/${f}`;
      const ext = f === 'jpeg' ? 'jpg' : f;
      return new Promise((resolve, reject) => {
        canvas.toBlob(b => {
          if (!b) return reject(new Error(`Failed to encode ${f.toUpperCase()}`));
          resolve({ blob: b, ext, mime, width: canvas.width, height: canvas.height });
        }, mime, f === 'png' ? undefined : q);
      });
    };

    // Decode & draw ONCE onto an alpha-preserving canvas so we can test transparency accurately
    const alphaCanvas = renderToCanvas(initW, initH, false);
    const hasAlpha = canvasHasTransparency(alphaCanvas);

    if (format === 'auto' && (!targetKB || targetKB <= 0)) {
      const candidates = [];
      candidates.push(await encodeFromCanvas(alphaCanvas, 'webp', quality));
      if (!hasAlpha) {
        const opaqueCanvas = renderToCanvas(initW, initH, true);
        candidates.push(await encodeFromCanvas(opaqueCanvas, 'jpeg', quality));
      } else {
        candidates.push(await encodeFromCanvas(alphaCanvas, 'png', 1));
      }
      if (await supportsAvif()) {
        try {
          const avifRes = await encodeFromCanvas(alphaCanvas, 'avif', quality);
          if (avifRes.blob && avifRes.blob.size > 0) candidates.push(avifRes);
        } catch (_) {}
      }
      candidates.sort((a, b) => a.blob.size - b.blob.size);
      return candidates[0];
    }

    const activeFormat = format === 'auto' ? 'webp' : format;
    const isOpaque = activeFormat === 'jpeg' || activeFormat === 'jpg';
    const baseCanvas = isOpaque ? renderToCanvas(initW, initH, true) : alphaCanvas;

    if (!targetKB || targetKB <= 0 || activeFormat === 'png') {
      return encodeFromCanvas(baseCanvas, activeFormat, quality);
    }

    const targetBytes = targetKB * 1024;
    let lo = 0.08;
    let hi = 0.96;
    let best = null;

    // Binary search quality reusing the single decoded baseCanvas (zero re-decoding!)
    for (let iter = 0; iter < 8; iter++) {
      const mid = (lo + hi) / 2;
      const res = await encodeFromCanvas(baseCanvas, activeFormat, mid);
      if (res.blob.size <= targetBytes) {
        best = { ...res, qualityUsed: mid };
        lo = mid;
      } else {
        hi = mid;
      }
    }

    if (!best) {
      let curW = initW;
      for (let attempt = 0; attempt < 6; attempt++) {
        curW = Math.max(120, Math.round(curW * 0.78));
        const curH = Math.max(1, Math.round(natH * (curW / natW)));
        const scaled = renderToCanvas(curW, curH, isOpaque);
        const res = await encodeFromCanvas(scaled, activeFormat, 0.70);
        best = { ...res, qualityUsed: 0.70 };
        if (res.blob.size <= targetBytes) break;
      }
    }
    return best;
  }

  /**
   * Light perceptual color quantization on a canvas copy so lossless PNG DEFLATE
   * achieves dramatically smaller sizes while looking virtually identical.
   */
  function quantizeCanvasForPng(srcCanvas, levels = 48) {
    const c = document.createElement('canvas');
    c.width = srcCanvas.width;
    c.height = srcCanvas.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(srcCanvas, 0, 0);
    const imgData = ctx.getImageData(0, 0, c.width, c.height);
    const d = imgData.data;
    const step = 255 / Math.max(2, levels - 1);
    for (let i = 0; i < d.length; i += 4) {
      d[i]     = Math.round(Math.round(d[i] / step) * step);
      d[i + 1] = Math.round(Math.round(d[i + 1] / step) * step);
      d[i + 2] = Math.round(Math.round(d[i + 2] / step) * step);
    }
    ctx.putImageData(imgData, 0, 0);
    return c;
  }

  /**
   * High-precision Max-Quality Image Optimizer for Resize Image studio:
   * - Operates directly on a cropped/rotated source canvas so estimates & exports stay 100% identical.
   * - Uses progressive multi-step high-quality downscaling (no blurry single-pass shrinks).
   * - Stage 1: keeps 100% resolution and binary-searches the HIGHEST quality in [0.74, 0.95] that fits targetBytes.
   * - Stage 2: jointly optimizes resolution + high quality [0.80, 0.95] to maximize crispness & fill budget cleanly.
   * - Stage 3: ultra-compact fallback so strict portal limits (e.g. < 20 KB) are still reliably satisfied.
   * - PNG uses lossless first, then light perceptual quantization, then progressive downscaling.
   */
  async function optimizeCanvasMaxQuality(sourceCanvas, options = {}) {
    const {
      format = 'jpg',       // 'jpg' | 'jpeg' | 'png' | 'webp' | 'avif' | 'bmp'
      targetBytes = 0,      // 0 = full quality / no size cap
      bgColor = '#FFFFFF'
    } = options;

    const srcW = Math.max(1, sourceCanvas.width);
    const srcH = Math.max(1, sourceCanvas.height);

    const reqFmt = String(format || 'jpg').toLowerCase();
    let outFmt = reqFmt;
    if (outFmt === 'avif' && !(await supportsAvif())) outFmt = 'webp';
    const ext = reqFmt === 'jpeg' ? 'jpeg' : (outFmt === 'jpeg' ? 'jpg' : outFmt);
    const opaqueOut = outFmt === 'jpg' || outFmt === 'jpeg' || outFmt === 'bmp';
    const mime = (outFmt === 'jpg' || outFmt === 'jpeg') ? 'image/jpeg' : `image/${outFmt}`;

    const prepareCanvas = (scale = 1) => {
      const tw = Math.max(1, Math.round(srcW * scale));
      const th = Math.max(1, Math.round(srcH * scale));
      if (tw === srcW && th === srcH && !opaqueOut) return sourceCanvas;
      if (tw === srcW && th === srcH && opaqueOut) {
        const c = document.createElement('canvas');
        c.width = tw; c.height = th;
        const ctx = c.getContext('2d');
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, tw, th);
        ctx.drawImage(sourceCanvas, 0, 0);
        return c;
      }
      return FCPro.pdfEngine.progressiveResizeCanvas(sourceCanvas, tw, th, {
        background: opaqueOut ? bgColor : 'transparent'
      });
    };

    const encodeCanvas = async (canvas, quality = 0.94) => {
      if (outFmt === 'bmp') return canvasToBmpBlob(canvas);
      return new Promise((resolve, reject) => {
        canvas.toBlob(
          b => (b ? resolve(b) : reject(new Error('Image encoding failed.'))),
          mime,
          outFmt === 'png' ? undefined : quality
        );
      });
    };

    const qualityLabelFor = (score) => {
      if (score >= 92) return 'Max Quality';
      if (score >= 82) return 'High Quality';
      if (score >= 68) return 'Balanced';
      return 'Compact';
    };

    const makeResult = (blob, width, height, qualityUsed, scaleUsed, isLossless = false) => {
      const rawScore = isLossless
        ? Math.round(100 * (0.68 + 0.32 * Math.min(1, scaleUsed)))
        : Math.round(qualityUsed * 100 * (0.76 + 0.24 * Math.min(1, scaleUsed)));
      const qualityScore = Math.max(35, Math.min(100, rawScore));
      return {
        blob,
        ext,
        mime,
        width,
        height,
        qualityUsed,
        scaleUsed,
        qualityScore,
        qualityLabel: qualityLabelFor(qualityScore)
      };
    };

    const fullCanvas = prepareCanvas(1);

    // No byte limit: export full resolution at maximum crisp quality
    if (!targetBytes || targetBytes <= 0) {
      const q = outFmt === 'png' || outFmt === 'bmp' ? 1 : 0.94;
      const blob = await encodeCanvas(fullCanvas, q);
      return makeResult(blob, srcW, srcH, q, 1, outFmt === 'png' || outFmt === 'bmp');
    }

    // ---- BMP target-size solver ----
    if (outFmt === 'bmp') {
      const fullBlob = await encodeCanvas(fullCanvas, 1);
      if (fullBlob.size <= targetBytes) return makeResult(fullBlob, srcW, srcH, 1, 1, true);
      let lo = 0.08;
      let hi = Math.min(0.98, Math.sqrt(targetBytes / fullBlob.size) * 1.05);
      let best = null;
      for (let i = 0; i < 6; i++) {
        const mid = (lo + hi) / 2;
        const c = prepareCanvas(mid);
        const b = await encodeCanvas(c, 1);
        if (b.size <= targetBytes) { best = makeResult(b, c.width, c.height, 1, mid, true); lo = mid; }
        else hi = mid;
      }
      if (best) return best;
      const minC = prepareCanvas(lo);
      return makeResult(await encodeCanvas(minC, 1), minC.width, minC.height, 1, lo, true);
    }

    // ---- PNG target-size solver (lossless -> gentle quantization -> progressive scale) ----
    if (outFmt === 'png') {
      const fullBlob = await encodeCanvas(fullCanvas, 1);
      if (fullBlob.size <= targetBytes) return makeResult(fullBlob, srcW, srcH, 1, 1, true);

      for (const levels of [48, 32]) {
        const qCanvas = quantizeCanvasForPng(fullCanvas, levels);
        const qBlob = await encodeCanvas(qCanvas, 1);
        if (qBlob.size <= targetBytes) {
          return makeResult(qBlob, srcW, srcH, levels === 48 ? 0.94 : 0.88, 1, false);
        }
      }

      let lo = Math.max(0.08, 48 / Math.max(srcW, srcH));
      let hi = 0.95;
      let best = null;
      for (let i = 0; i < 7; i++) {
        const mid = (lo + hi) / 2;
        const c = prepareCanvas(mid);
        let b = await encodeCanvas(c, 1);
        let qEff = 0.96;
        if (b.size > targetBytes) {
          const qc = quantizeCanvasForPng(c, 40);
          const qb = await encodeCanvas(qc, 1);
          if (qb.size < b.size) { b = qb; qEff = 0.90; }
        }
        if (b.size <= targetBytes) {
          best = makeResult(b, c.width, c.height, qEff, mid, false);
          lo = mid;
        } else {
          hi = mid;
        }
      }
      if (best) return best;
      const minC = quantizeCanvasForPng(prepareCanvas(lo), 24);
      return makeResult(await encodeCanvas(minC, 1), minC.width, minC.height, 0.78, lo, false);
    }

    // ---- Lossy formats (JPG / JPEG / WEBP / AVIF): 2-Stage Perceptual Quality-First Search ----
    const maxQBlob = await encodeCanvas(fullCanvas, 0.95);
    if (maxQBlob.size <= targetBytes) {
      return makeResult(maxQBlob, srcW, srcH, 0.95, 1, false);
    }

    const highFloorBlob = await encodeCanvas(fullCanvas, 0.74);
    if (highFloorBlob.size <= targetBytes) {
      let lo = 0.74;
      let hi = 0.95;
      let best = makeResult(highFloorBlob, srcW, srcH, 0.74, 1, false);
      for (let i = 0; i < 7; i++) {
        const mid = (lo + hi) / 2;
        const b = await encodeCanvas(fullCanvas, mid);
        if (b.size <= targetBytes) {
          best = makeResult(b, srcW, srcH, mid, 1, false);
          lo = mid;
        } else {
          hi = mid;
        }
      }
      return best;
    }

    const minScale = Math.max(0.10, 48 / Math.max(srcW, srcH));
    let sLo = minScale;
    let sHi = 0.96;
    let bestScale = 0;
    let bestScaledCanvas = null;
    let bestScaledBlob = null;

    for (let i = 0; i < 7; i++) {
      const mid = (sLo + sHi) / 2;
      const c = prepareCanvas(mid);
      const b = await encodeCanvas(c, 0.80);
      if (b.size <= targetBytes) {
        bestScale = mid;
        bestScaledCanvas = c;
        bestScaledBlob = b;
        sLo = mid;
      } else {
        sHi = mid;
      }
    }

    if (bestScaledCanvas && bestScaledBlob) {
      let qLo = 0.80;
      let qHi = 0.95;
      let best = makeResult(bestScaledBlob, bestScaledCanvas.width, bestScaledCanvas.height, 0.80, bestScale, false);
      for (let i = 0; i < 5; i++) {
        const mid = (qLo + qHi) / 2;
        const b = await encodeCanvas(bestScaledCanvas, mid);
        if (b.size <= targetBytes) {
          best = makeResult(b, bestScaledCanvas.width, bestScaledCanvas.height, mid, bestScale, false);
          qLo = mid;
        } else {
          qHi = mid;
        }
      }
      return best;
    }

    const tinyCanvas = prepareCanvas(minScale);
    let qLo = 0.35;
    let qHi = 0.78;
    let best = null;
    for (let i = 0; i < 6; i++) {
      const mid = (qLo + qHi) / 2;
      const b = await encodeCanvas(tinyCanvas, mid);
      if (b.size <= targetBytes) {
        best = makeResult(b, tinyCanvas.width, tinyCanvas.height, mid, minScale, false);
        qLo = mid;
      } else {
        qHi = mid;
      }
    }
    if (best) return best;
    const floorBlob = await encodeCanvas(tinyCanvas, 0.35);
    return makeResult(floorBlob, tinyCanvas.width, tinyCanvas.height, 0.35, minScale, false);
  }

  /**
   * DOCX -> PDF (uses mammoth.js -> sanitized rich HTML -> high-fidelity PDF with images, bold, lists, tables & Nepali)
   */
  async function docxToPdf(file, options = {}) {
    if (!global.mammoth) throw new Error('Mammoth.js failed to load. Check your connection.');
    const arrayBuffer = await file.arrayBuffer();
    const result = await global.mammoth.convertToHtml({ arrayBuffer });
    const cleanHtml = FCPro.utils?.sanitizeHtml ? FCPro.utils.sanitizeHtml(result.value) : result.value;
    const pdfBlob = FCPro.pdfEngine.renderRichHtmlToPdf
      ? await FCPro.pdfEngine.renderRichHtmlToPdf(cleanHtml, { ...options, title: getBaseName(file.name) })
      : await FCPro.pdfEngine.createVectorTextPdf(FCPro.pdfEngine.htmlToPdfSections(cleanHtml), { ...options, title: getBaseName(file.name) });
    return { pdfBlob, html: cleanHtml, warnings: result.messages || [] };
  }

  /**
   * RFC-4180 compliant CSV / TSV parser that preserves EVERY cell as exact UTF-8 text
   * (never strips leading zeros, never turns ISO dates into Excel serial numbers, never rounds 20-digit IDs).
   */
  function parseDelimitedText(rawText, forceSep = '') {
    const text = String(rawText || '').replace(/^\uFEFF/, '');
    if (!text.trim()) return [];
    let sep = forceSep;
    if (!sep) {
      const firstLine = text.split(/\r?\n/, 1)[0] || '';
      const tabs = (firstLine.match(/\t/g) || []).length;
      const commas = (firstLine.match(/,/g) || []).length;
      sep = tabs > commas ? '\t' : ',';
    }
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === sep) {
          row.push(field);
          field = '';
        } else if (ch === '\r') {
          if (text[i + 1] === '\n') i++;
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
        } else if (ch === '\n') {
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
        } else {
          field += ch;
        }
      }
    }
    if (field.length > 0 || row.length > 0) {
      row.push(field);
      rows.push(row);
    }
    // Drop trailing completely empty line
    while (rows.length > 1 && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === '') {
      rows.pop();
    }
    return rows;
  }

  function rowsToObjects(rows) {
    if (!rows.length) return [];
    const headers = rows[0].map((h, i) => String(h || '').trim() || `col_${i + 1}`);
    return rows.slice(1).map(r => {
      const obj = {};
      for (let i = 0; i < headers.length; i++) obj[headers[i]] = r[i] ?? '';
      return obj;
    });
  }

  /**
   * Excel / CSV -> PDF (exports ALL rows, wraps long cells, repeats header on page break, supports Nepali)
   */
  async function spreadsheetToPdf(file, options = {}) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const sections = [];
    let sheetNames = [];

    if (ext === 'csv' || ext === 'tsv') {
      const txt = await file.text();
      const rows = parseDelimitedText(txt, ext === 'tsv' ? '\t' : ',');
      sheetNames = [getBaseName(file.name)];
      sections.push({ type: 'h2', text: sheetNames[0] });
      if (rows.length) sections.push({ type: 'table', rows, hasHeader: true });
    } else {
      if (!global.XLSX) throw new Error('SheetJS (XLSX) failed to load. Check your connection.');
      const buf = await file.arrayBuffer();
      const wb = global.XLSX.read(buf, { type: 'array' });
      sheetNames = options.allSheets ? wb.SheetNames : [wb.SheetNames[0]];
      for (let s = 0; s < sheetNames.length; s++) {
        const name = sheetNames[s];
        if (s > 0) sections.push({ type: 'pagebreak' });
        sections.push({ type: 'h2', text: name });
        const ws = wb.Sheets[name];
        const rows = global.XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false });
        if (rows.length) {
          sections.push({ type: 'table', rows, hasHeader: true });
        }
      }
    }

    const pdfBlob = await FCPro.pdfEngine.createVectorTextPdf(sections, {
      pageSize: options.pageSize || 'a4',
      orientation: options.orientation || 'landscape',
      fontSize: options.fontSize || 9.5,
      margin: 34,
      title: getBaseName(file.name)
    });
    return { pdfBlob, sheetCount: sheetNames.length, sheetNames };
  }

  /**
   * Text / Markdown / HTML / Code -> PDF (sanitized HTML, full rich formatting & Nepali support)
   */
  async function textOrMarkupToPdf(text, inputMode = 'md', options = {}) {
    if (inputMode === 'md') {
      const rawHtml = global.marked ? global.marked.parse(text || '') : `<p>${escapeHtml(text)}</p>`;
      const cleanHtml = FCPro.utils?.sanitizeHtml ? FCPro.utils.sanitizeHtml(rawHtml) : rawHtml;
      if (FCPro.pdfEngine.renderRichHtmlToPdf) {
        return FCPro.pdfEngine.renderRichHtmlToPdf(cleanHtml, options);
      }
      return FCPro.pdfEngine.createVectorTextPdf(FCPro.pdfEngine.htmlToPdfSections(cleanHtml), options);
    }
    if (inputMode === 'html') {
      const cleanHtml = FCPro.utils?.sanitizeHtml ? FCPro.utils.sanitizeHtml(text || '') : (text || '');
      if (FCPro.pdfEngine.renderRichHtmlToPdf) {
        return FCPro.pdfEngine.renderRichHtmlToPdf(cleanHtml, options);
      }
      return FCPro.pdfEngine.createVectorTextPdf(FCPro.pdfEngine.htmlToPdfSections(cleanHtml), options);
    }
    const sections = String(text || '').split(/\r?\n/).map(line => ({ type: 'p', text: line, gapAfter: 1.5 }));
    return FCPro.pdfEngine.createVectorTextPdf(sections.length ? sections : [{ type: 'p', text: '' }], {
      ...options,
      mono: inputMode === 'code' || options.mono
    });
  }

  /**
   * Data Format Matrix Converter: CSV / TSV / JSON / XLSX / HTML / Markdown Table
   * Preserves UTF-8 Nepali text and keeps CSV cells as exact strings (no silent leading-zero/date/BigInt corruption).
   */
  async function parseDataInput(fileOrText, inputType = 'auto') {
    let type = inputType;

    if (typeof fileOrText === 'string') {
      const trimmed = fileOrText.replace(/^\uFEFF/, '').trim();
      if (type === 'auto') {
        type = (trimmed.startsWith('[') || trimmed.startsWith('{')) ? 'json' : 'csv';
      }
      if (type === 'json') {
        const parsed = JSON.parse(trimmed);
        const arr = Array.isArray(parsed) ? parsed : [parsed];
        const headers = Array.from(new Set(arr.flatMap(o => (o && typeof o === 'object') ? Object.keys(o) : ['value'])));
        const rows = [headers, ...arr.map(o => headers.map(k => (o && typeof o === 'object' ? (o[k] ?? '') : o)))];
        return { rows, json: arr };
      }
      const rows = parseDelimitedText(trimmed, type === 'tsv' ? '\t' : '');
      return { rows, json: rowsToObjects(rows) };
    }

    const ext = (fileOrText.name?.split('.').pop() || '').toLowerCase();
    if (type === 'auto') {
      const det = detectFileType(fileOrText);
      type = det === 'json' ? 'json' : det === 'xlsx' ? 'xlsx' : (ext === 'tsv' ? 'tsv' : 'csv');
    }
    if (type === 'json') {
      const txt = (await fileOrText.text()).replace(/^\uFEFF/, '');
      const parsed = JSON.parse(txt);
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      const headers = Array.from(new Set(arr.flatMap(o => (o && typeof o === 'object') ? Object.keys(o) : ['value'])));
      const rows = [headers, ...arr.map(o => headers.map(k => (o && typeof o === 'object' ? (o[k] ?? '') : o)))];
      return { rows, json: arr };
    }
    if (type === 'csv' || type === 'tsv') {
      // Read CSV/TSV directly as UTF-8 text so Nepali script & exact cell strings stay untouched
      const txt = await fileOrText.text();
      const rows = parseDelimitedText(txt, type === 'tsv' ? '\t' : '');
      return { rows, json: rowsToObjects(rows) };
    }

    if (!global.XLSX) throw new Error('SheetJS (XLSX) failed to load.');
    const buf = await fileOrText.arrayBuffer();
    const wb = global.XLSX.read(buf, { type: 'array' });
    const firstSheet = wb.Sheets[wb.SheetNames[0]];
    const rows = global.XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: '', raw: false });
    const json = rowsToObjects(rows);
    return { rows, json, sheetNames: wb.SheetNames };
  }

  function convertDataRows(rows, json, targetFormat = 'csv') {
    if (targetFormat === 'json') {
      const content = JSON.stringify(json, null, 2);
      return { blob: new Blob([content], { type: 'application/json;charset=utf-8' }), ext: 'json', preview: content };
    }
    if (targetFormat === 'xlsx') {
      if (!global.XLSX) throw new Error('SheetJS (XLSX) failed to load.');
      const ws = global.XLSX.utils.aoa_to_sheet(rows);
      const wb = global.XLSX.utils.book_new();
      global.XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
      const out = global.XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      return { blob: new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), ext: 'xlsx', preview: null };
    }
    if (targetFormat === 'csv' || targetFormat === 'tsv') {
      const sep = targetFormat === 'tsv' ? '\t' : ',';
      const content = rows.map(r => r.map(v => {
        const s = String(v ?? '');
        return (s.includes(sep) || s.includes('"') || s.includes('\n') || s.includes('\r')) ? `"${s.replace(/"/g, '""')}"` : s;
      }).join(sep)).join('\n');
      // Prepend UTF-8 BOM to file download so Excel displays Nepali & Unicode cleanly
      const mime = targetFormat === 'tsv' ? 'text/tab-separated-values;charset=utf-8' : 'text/csv;charset=utf-8';
      return { blob: new Blob(['\uFEFF', content], { type: mime }), ext: targetFormat, preview: content };
    }
    if (targetFormat === 'md') {
      if (!rows.length) return { blob: new Blob([''], { type: 'text/markdown;charset=utf-8' }), ext: 'md', preview: '' };
      const header = rows[0].map(v => String(v ?? '').replace(/\|/g, '\\|'));
      const sep = header.map(() => '---');
      const body = rows.slice(1).map(r => r.map(v => String(v ?? '').replace(/\|/g, '\\|')));
      const lines = [
        `| ${header.join(' | ')} |`,
        `| ${sep.join(' | ')} |`,
        ...body.map(r => `| ${r.join(' | ')} |`)
      ];
      const content = lines.join('\n');
      return { blob: new Blob([content], { type: 'text/markdown;charset=utf-8' }), ext: 'md', preview: content };
    }
    if (targetFormat === 'html') {
      const head = rows[0] ? `<thead><tr>${rows[0].map(c => `<th>${escapeHtml(c)}</th>`).join('')}</tr></thead>` : '';
      const body = `<tbody>${rows.slice(1).map(r => `<tr>${r.map(c => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody>`;
      const content = `<table>\n${head}\n${body}\n</table>`;
      return { blob: new Blob([content], { type: 'text/html;charset=utf-8' }), ext: 'html', preview: content };
    }
    if (targetFormat === 'sql') {
      if (!rows.length) return { blob: new Blob([''], { type: 'text/sql;charset=utf-8' }), ext: 'sql', preview: '' };
      const cols = rows[0].map((c, idx) => String(c || `col_${idx + 1}`).trim().replace(/[^a-zA-Z0-9_]/g, '_') || `col_${idx + 1}`);
      const stmts = rows.slice(1).map(r => {
        const vals = cols.map((_, i) => {
          const v = r[i];
          if (v === '' || v === null || v === undefined) return 'NULL';
          const str = String(v).trim();
          // Preserve leading-zero strings (e.g. phone numbers) and very long IDs as quoted SQL text
          if (typeof v === 'number' || (/^-?(?:0|[1-9]\d{0,14})(\.\d+)?$/.test(str))) return str;
          return `'${String(v).replace(/'/g, "''")}'`;
        });
        return `INSERT INTO table_name (${cols.join(', ')}) VALUES (${vals.join(', ')});`;
      });
      const content = stmts.join('\n');
      return { blob: new Blob([content], { type: 'text/sql;charset=utf-8' }), ext: 'sql', preview: content };
    }
    if (targetFormat === 'xml') {
      if (!rows.length) return { blob: new Blob(['<rows/>'], { type: 'application/xml;charset=utf-8' }), ext: 'xml', preview: '<rows/>' };
      const cols = rows[0].map((c, idx) => String(c || `col_${idx + 1}`).trim().replace(/[^a-zA-Z0-9_-]/g, '_').replace(/^[^a-zA-Z_]/, 'c_$&') || `col_${idx + 1}`);
      const escXml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const items = rows.slice(1).map(r => `  <row>\n${cols.map((k, i) => `    <${k}>${escXml(r[i])}</${k}>`).join('\n')}\n  </row>`);
      const content = `<?xml version="1.0" encoding="UTF-8"?>\n<rows>\n${items.join('\n')}\n</rows>`;
      return { blob: new Blob([content], { type: 'application/xml;charset=utf-8' }), ext: 'xml', preview: content };
    }
    throw new Error(`Unsupported target format: ${targetFormat}`);
  }

  /**
   * Markdown <-> HTML <-> Text (sanitized preview + Turndown for full numbered lists, images & tables)
   */
  function htmlToPlainText(html) {
    const clean = FCPro.utils?.sanitizeHtml ? FCPro.utils.sanitizeHtml(html || '') : (html || '');
    const doc = new DOMParser().parseFromString(clean, 'text/html');
    return (doc.body.innerText || doc.body.textContent || '').trim();
  }

  function tableNodeToMd(tableEl) {
    const trs = Array.from(tableEl.querySelectorAll('tr'));
    if (!trs.length) return '';
    const rows = trs.map(tr => Array.from(tr.querySelectorAll('th, td')).map(c => c.textContent.replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|')));
    const colCount = Math.max(...rows.map(r => r.length), 1);
    const padRow = r => Array.from({ length: colCount }, (_, i) => r[i] || '');
    const head = padRow(rows[0]);
    const sep = head.map(() => '---');
    const body = rows.slice(1).map(padRow);
    return `\n\n| ${head.join(' | ')} |\n| ${sep.join(' | ')} |\n${body.map(r => `| ${r.join(' | ')} |`).join('\n')}\n\n`;
  }

  function htmlToMarkdown(html) {
    const clean = FCPro.utils?.sanitizeHtml ? FCPro.utils.sanitizeHtml(html || '') : (html || '');
    if (typeof global.TurndownService === 'function') {
      const td = new global.TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced' });
      td.addRule('gfmTables', {
        filter: 'table',
        replacement: (_content, node) => tableNodeToMd(node)
      });
      return td.turndown(clean).replace(/\n{3,}/g, '\n\n').trim();
    }
    const doc = new DOMParser().parseFromString(clean, 'text/html');
    function walk(node, listCtx = null) {
      if (node.nodeType === 3) return node.textContent;
      if (node.nodeType !== 1) return '';
      const tag = node.tagName.toLowerCase();
      if (tag === 'table') return tableNodeToMd(node);
      if (tag === 'img') {
        const alt = (node.getAttribute('alt') || '').replace(/[\[\]]/g, '');
        const src = node.getAttribute('src') || '';
        return src ? `![${alt}](${src})` : '';
      }
      if (tag === 'ol' || tag === 'ul') {
        const items = Array.from(node.children).filter(c => c.tagName.toLowerCase() === 'li');
        const start = parseInt(node.getAttribute('start') || '1', 10) || 1;
        return '\n' + items.map((li, i) => {
          const marker = tag === 'ol' ? `${start + i}. ` : '- ';
          const body = Array.from(li.childNodes).map(ch => walk(ch, tag)).join('').trim();
          return `${marker}${body}`;
        }).join('\n') + '\n\n';
      }
      const inner = Array.from(node.childNodes).map(ch => walk(ch, listCtx)).join('');
      switch (tag) {
        case 'h1': return `# ${inner.trim()}\n\n`;
        case 'h2': return `## ${inner.trim()}\n\n`;
        case 'h3': return `### ${inner.trim()}\n\n`;
        case 'h4': return `#### ${inner.trim()}\n\n`;
        case 'p': return `${inner.trim()}\n\n`;
        case 'br': return '\n';
        case 'strong': case 'b': return `**${inner}**`;
        case 'em': case 'i': return `*${inner}*`;
        case 'del': case 's': case 'strike': return `~~${inner}~~`;
        case 'code': return node.parentElement?.tagName.toLowerCase() === 'pre' ? inner : `\`${inner}\``;
        case 'pre': return `\`\`\`\n${inner.trim()}\n\`\`\`\n\n`;
        case 'blockquote': return inner.trim().split('\n').map(l => `> ${l}`).join('\n') + '\n\n';
        case 'li': return `- ${inner.trim()}\n`;
        case 'hr': return `---\n\n`;
        case 'a': return `[${inner}](${node.getAttribute('href') || ''})`;
        default: return inner;
      }
    }
    return walk(doc.body).replace(/\n{3,}/g, '\n\n').trim();
  }

  function convertMarkup(input, from = 'md', to = 'html') {
    const sanitize = FCPro.utils?.sanitizeHtml || (s => s);
    if (from === to) {
      const rendered = from === 'html' ? sanitize(input) : undefined;
      return { text: input, ext: to === 'text' ? 'txt' : to, rendered };
    }
    let html = input;
    if (from === 'md') {
      html = global.marked ? global.marked.parse(input || '') : `<pre>${escapeHtml(input)}</pre>`;
    } else if (from === 'text') {
      html = String(input || '').split(/\n{2,}/).map(p => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('\n');
    }
    const safeHtml = sanitize(html);

    if (to === 'html') return { text: html, ext: 'html', rendered: safeHtml };
    if (to === 'text') return { text: htmlToPlainText(safeHtml), ext: 'txt', rendered: safeHtml };
    if (to === 'md') return { text: htmlToMarkdown(safeHtml), ext: 'md', rendered: safeHtml };
    return { text: input, ext: 'txt', rendered: safeHtml };
  }

  /**
   * ZIP Archive utilities
   */
  async function createZipFromFiles(files, level = 6, onProgress) {
    const zip = new global.JSZip();
    const seen = new Map();
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      let name = f.name;
      if (seen.has(name)) {
        const n = seen.get(name) + 1;
        seen.set(name, n);
        const dot = name.lastIndexOf('.');
        name = dot > 0 ? `${name.slice(0, dot)}_${n}${name.slice(dot)}` : `${name}_${n}`;
      } else seen.set(name, 1);
      zip.file(name, f);
      if (onProgress) onProgress(i + 1, files.length, `Adding ${f.name}…`);
    }
    return zip.generateAsync({
      type: 'blob',
      compression: level > 0 ? 'DEFLATE' : 'STORE',
      compressionOptions: { level: Math.max(1, Math.min(9, level)) }
    });
  }

  async function inspectZip(file) {
    const buf = await file.arrayBuffer();
    const zip = await global.JSZip.loadAsync(buf);
    const entries = [];
    zip.forEach((relPath, entry) => {
      if (!entry.dir) {
        entries.push({
          name: relPath,
          size: entry._data?.uncompressedSize || 0,
          entry
        });
      }
    });
    return { zip, entries };
  }

  FCPro.converters = {
    loadImage,
    convertImage,
    compressImageSmart,
    optimizeCanvasMaxQuality,
    docxToPdf,
    spreadsheetToPdf,
    textOrMarkupToPdf,
    parseDataInput,
    convertDataRows,
    convertMarkup,
    createZipFromFiles,
    inspectZip
  };
})(window);
