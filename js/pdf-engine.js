/* ==========================================================================
   FileCraft Pro — Core PDF Engine
   High-quality, non-destructive, client-side PDF algorithms built on pdf-lib
   and PDF.js. Preserves physical page sizes (pt), original rotation metadata,
   and crisp vector text whenever possible.
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const { hexToRgb01, parsePageRanges, yieldToUI } = FCPro.utils;

  const PAGE_SIZES = {
    a3:     [841.89, 1190.55],
    a4:     [595.28, 841.89],
    a5:     [419.53, 595.28],
    letter: [612.0,  792.0],
    legal:  [612.0,  1008.0]
  };

  function getPdfLib() {
    if (!global.PDFLib) throw new Error('pdf-lib failed to load. Please check your internet connection.');
    return global.PDFLib;
  }

  function getPdfJs() {
    const lib = global['pdfjs-dist/build/pdf'] || global.pdfjsLib;
    if (!lib) throw new Error('PDF.js failed to load. Please check your internet connection.');
    return lib;
  }

  function normalizeAngle(deg) {
    return ((Math.round(deg) % 360) + 360) % 360;
  }

  async function loadPdfJsDoc(fileOrBytes) {
    const pdfjsLib = getPdfJs();
    let data;
    if (fileOrBytes instanceof ArrayBuffer) data = new Uint8Array(fileOrBytes.slice(0));
    else if (fileOrBytes instanceof Uint8Array) data = fileOrBytes.slice(0);
    else data = new Uint8Array(await fileOrBytes.arrayBuffer());
    return pdfjsLib.getDocument({ data }).promise;
  }

  async function getPdfPageCount(file) {
    const doc = await loadPdfJsDoc(file);
    const numPages = doc.numPages;
    await doc.destroy?.();
    return numPages;
  }

  async function renderPdfPageToCanvas(pdfDoc, pageNumber1Based, { scale = 1.0, rotation = 0, background = '#FFFFFF', grayscale = false } = {}) {
    const page = await pdfDoc.getPage(pageNumber1Based);
    const baseRot = page.rotate || 0;
    const totalRot = normalizeAngle(baseRot + rotation);
    const viewport = page.getViewport({ scale, rotation: totalRot });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d', { alpha: background === 'transparent' });

    if (background && background !== 'transparent') {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    await page.render({ canvasContext: ctx, viewport }).promise;

    if (grayscale) {
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        const lum = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
        d[i] = d[i + 1] = d[i + 2] = lum;
      }
      ctx.putImageData(imgData, 0, 0);
    }

    return { canvas, width: canvas.width, height: canvas.height, page };
  }

  /**
   * Decode any browser-supported image Blob/File and return bytes ready for pdf-lib embedPng/embedJpg.
   */
  async function loadImageElement(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Could not decode image file.'));
      };
      img.src = url;
    });
  }

  async function embedImageBlobInPdf(pdfDoc, blob, { rotateDeg = 0, jpegQuality = 0.92, preserveTransparency = true, forceJpeg = false } = {}) {
    const mime = String(blob.type || '').toLowerCase();
    const needsRotation = normalizeAngle(rotateDeg) !== 0;

    // Fast path: untouched JPEG or PNG can be embedded verbatim (zero quality loss!)
    if (!needsRotation && !forceJpeg && (mime === 'image/jpeg' || mime === 'image/jpg')) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      return pdfDoc.embedJpg(bytes);
    }
    if (!needsRotation && !forceJpeg && mime === 'image/png' && preserveTransparency) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      return pdfDoc.embedPng(bytes);
    }

    // Conversion / rotation path via high-quality offscreen canvas
    const img = await loadImageElement(blob);
    const natW = img.naturalWidth || img.width || 800;
    const natH = img.naturalHeight || img.height || 600;
    const angle = normalizeAngle(rotateDeg);
    const swap = angle === 90 || angle === 270;

    const canvas = document.createElement('canvas');
    canvas.width = swap ? natH : natW;
    canvas.height = swap ? natW : natH;
    const ctx = canvas.getContext('2d');

    const outputAsPng = !forceJpeg && preserveTransparency && (mime === 'image/png' || mime === 'image/webp' || mime === 'image/svg+xml' || mime === 'image/gif' || mime === 'image/x-icon');
    if (!outputAsPng) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((angle * Math.PI) / 180);
    ctx.drawImage(img, -natW / 2, -natH / 2, natW, natH);

    const outMime = outputAsPng ? 'image/png' : 'image/jpeg';
    const encodedBlob = await new Promise((resolve, reject) => {
      canvas.toBlob(b => b ? resolve(b) : reject(new Error('Image conversion failed.')), outMime, jpegQuality);
    });
    const outBytes = new Uint8Array(await encodedBlob.arrayBuffer());
    return outputAsPng ? pdfDoc.embedPng(outBytes) : pdfDoc.embedJpg(outBytes);
  }

  function resolveTargetPageSize(pageSizeKey, orientation, naturalW, naturalH) {
    if (!pageSizeKey || pageSizeKey === 'fit') {
      return [naturalW, naturalH];
    }
    const base = PAGE_SIZES[pageSizeKey] || PAGE_SIZES.a4;
    let [pw, ph] = base;
    if (orientation === 'landscape') {
      [pw, ph] = [Math.max(pw, ph), Math.min(pw, ph)];
    } else if (orientation === 'portrait') {
      [pw, ph] = [Math.min(pw, ph), Math.max(pw, ph)];
    } else {
      // Auto match image aspect ratio
      if (naturalW > naturalH) [pw, ph] = [Math.max(pw, ph), Math.min(pw, ph)];
      else [pw, ph] = [Math.min(pw, ph), Math.max(pw, ph)];
    }
    return [pw, ph];
  }

  function drawEmbeddedFit(page, embedded, pageW, pageH, marginPt = 0, isPdfPage = false) {
    const availW = Math.max(10, pageW - marginPt * 2);
    const availH = Math.max(10, pageH - marginPt * 2);
    const srcW = embedded.width;
    const srcH = embedded.height;
    const scale = Math.min(availW / srcW, availH / srcH);
    const drawW = srcW * scale;
    const drawH = srcH * scale;
    const x = marginPt + (availW - drawW) / 2;
    const y = marginPt + (availH - drawH) / 2;
    if (isPdfPage) {
      page.drawPage(embedded, { x, y, width: drawW, height: drawH });
    } else {
      page.drawImage(embedded, { x, y, width: drawW, height: drawH });
    }
  }

  /**
   * 1. Merge mixed PDFs & Images into one PDF
   */
  async function mergeFilesToPdf(items, options = {}, onProgress) {
    const { PDFDocument } = getPdfLib();
    const {
      pageSize = 'fit',      // 'fit' | 'a4' | 'letter' | 'legal' | 'a3' | 'a5'
      orientation = 'auto',  // 'auto' | 'portrait' | 'landscape'
      margin = 0,            // pt
      jpegQuality = 0.92,
      stripMetadata = false
    } = options;

    const merged = await PDFDocument.create();

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (onProgress) onProgress(i + 1, items.length, `Adding ${item.file.name}…`);
      await yieldToUI();

      if (item.type === 'pdf') {
        const srcBytes = new Uint8Array(await item.file.arrayBuffer());
        const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
        if (pageSize === 'fit' && margin === 0) {
          const copied = await merged.copyPages(srcDoc, srcDoc.getPageIndices());
          copied.forEach(p => {
            if (item.rotation) {
              const cur = p.getRotation().angle;
              p.setRotation(getPdfLib().degrees(normalizeAngle(cur + item.rotation)));
            }
            merged.addPage(p);
          });
        } else {
          const embeddedPages = await merged.embedPages(srcDoc.getPages());
          for (const ep of embeddedPages) {
            const [pw, ph] = resolveTargetPageSize(pageSize, orientation, ep.width, ep.height);
            const page = merged.addPage([pw, ph]);
            drawEmbeddedFit(page, ep, pw, ph, margin, true);
          }
        }
      } else {
        const embedded = await embedImageBlobInPdf(merged, item.file, {
          rotateDeg: item.rotation || 0,
          jpegQuality,
          preserveTransparency: true
        });
        const [pw, ph] = resolveTargetPageSize(pageSize, orientation, embedded.width, embedded.height);
        const page = merged.addPage([pw, ph]);
        drawEmbeddedFit(page, embedded, pw, ph, margin, false);
      }
    }

    if (stripMetadata) clearDocMetadata(merged);
    const bytes = await merged.save({ useObjectStreams: true });
    return new Blob([bytes], { type: 'application/pdf' });
  }

  /**
   * 2. Split PDF (ranges, everyN, allPages, extract)
   */
  async function splitPdf(file, options = {}, onProgress) {
    const { PDFDocument } = getPdfLib();
    const { mode = 'ranges', ranges = '1', everyN = 1, selectedIndices = [] } = options;
    const srcBytes = new Uint8Array(await file.arrayBuffer());
    const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
    const totalPages = srcDoc.getPageCount();

    let groups = [];
    if (mode === 'all') {
      groups = Array.from({ length: totalPages }, (_, i) => ({
        label: `page_${i + 1}`,
        indices: [i]
      }));
    } else if (mode === 'every') {
      const n = Math.max(1, parseInt(everyN, 10) || 1);
      for (let i = 0; i < totalPages; i += n) {
        const end = Math.min(totalPages, i + n);
        const indices = [];
        for (let p = i; p < end; p++) indices.push(p);
        groups.push({ label: end - i === 1 ? `page_${i + 1}` : `pages_${i + 1}-${end}`, indices });
      }
    } else if (mode === 'extract') {
      const clean = selectedIndices.filter(i => i >= 0 && i < totalPages);
      if (!clean.length) throw new Error('Select at least one page to extract.');
      groups = [{ label: `extracted_${clean.length}p`, indices: clean }];
    } else {
      const parsedGroups = parsePageRanges(ranges, totalPages, { keepGroups: true });
      if (!parsedGroups.length) throw new Error('Enter a valid page range (e.g., 1-3, 5, 7-9).');
      groups = parsedGroups.map((g, idx) => {
        const label = g.length === 1 ? `page_${g[0] + 1}` : `part_${idx + 1}_p${g[0] + 1}-${g[g.length - 1] + 1}`;
        return { label, indices: g };
      });
    }

    const results = [];
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i];
      if (onProgress) onProgress(i + 1, groups.length, `Creating ${g.label}…`);
      await yieldToUI();
      const outDoc = await PDFDocument.create();
      const copied = await outDoc.copyPages(srcDoc, g.indices);
      copied.forEach(p => outDoc.addPage(p));
      const outBytes = await outDoc.save({ useObjectStreams: true });
      results.push({
        label: g.label,
        pageCount: g.indices.length,
        blob: new Blob([outBytes], { type: 'application/pdf' })
      });
    }
    return results;
  }

  /**
   * 3. Organize PDF from page plan
   * Each entry in plan: { sourceIndex: number|null (null = blank page), rotationDelta: number, width?: number, height?: number }
   */
  async function rebuildPdfFromPlan(file, plan, onProgress) {
    const { PDFDocument, degrees } = getPdfLib();
    if (!plan || !plan.length) throw new Error('Document must contain at least one page.');

    const srcBytes = new Uint8Array(await file.arrayBuffer());
    const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
    const outDoc = await PDFDocument.create();

    const firstSize = srcDoc.getPageCount() > 0 ? srcDoc.getPage(0).getSize() : { width: 595.28, height: 841.89 };

    for (let i = 0; i < plan.length; i++) {
      const item = plan[i];
      if (onProgress) onProgress(i + 1, plan.length, `Building page ${i + 1}/${plan.length}…`);
      if (i % 6 === 0) await yieldToUI();

      if (item.sourceIndex === null || item.sourceIndex === undefined) {
        const blank = outDoc.addPage([item.width || firstSize.width, item.height || firstSize.height]);
        if (item.rotationDelta) blank.setRotation(degrees(normalizeAngle(item.rotationDelta)));
      } else {
        const [copied] = await outDoc.copyPages(srcDoc, [item.sourceIndex]);
        const baseAngle = copied.getRotation().angle || 0;
        const newAngle = normalizeAngle(baseAngle + (item.rotationDelta || 0));
        copied.setRotation(degrees(newAngle));
        outDoc.addPage(copied);
      }
    }

    const bytes = await outDoc.save({ useObjectStreams: true });
    return new Blob([bytes], { type: 'application/pdf' });
  }

  /**
   * 4. Estimate compressed PDF size by sampling up to 3 representative pages
   */
  async function estimateCompressedPdfSize(file, options = {}) {
    const { mode = 'balanced', dpi = 150, quality = 0.72, grayscale = false } = options;
    if (mode === 'lossless') {
      const blob = await compressPdfLossless(file, { stripMetadata: options.stripMetadata });
      return blob.size;
    }

    const pdfDoc = await loadPdfJsDoc(file);
    const total = pdfDoc.numPages;
    const sampleIndices = total <= 3
      ? Array.from({ length: total }, (_, i) => i + 1)
      : [1, Math.ceil(total / 2), total];
    const scale = Math.max(0.5, dpi / 72);

    let sampleSum = 0;
    for (const pNum of sampleIndices) {
      const { canvas } = await renderPdfPageToCanvas(pdfDoc, pNum, { scale, background: '#FFFFFF', grayscale });
      const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', quality));
      sampleSum += blob ? blob.size : 0;
    }
    await pdfDoc.destroy?.();

    const avgPerPage = sampleSum / sampleIndices.length;
    const overhead = 2048 + total * 512;
    return Math.round(avgPerPage * total + overhead);
  }

  async function compressPdfLossless(file, { stripMetadata = true } = {}) {
    const { PDFDocument } = getPdfLib();
    const srcBytes = new Uint8Array(await file.arrayBuffer());
    const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
    const outDoc = await PDFDocument.create();
    const copied = await outDoc.copyPages(srcDoc, srcDoc.getPageIndices());
    copied.forEach(p => outDoc.addPage(p));
    if (stripMetadata) clearDocMetadata(outDoc);
    const bytes = await outDoc.save({ useObjectStreams: true, addDefaultPage: false });
    return new Blob([bytes], { type: 'application/pdf' });
  }

  async function compressPdf(file, options = {}, onProgress) {
    const {
      mode = 'balanced',    // 'lossless' | 'high' | 'balanced' | 'extreme' | 'custom'
      dpi = 150,
      quality = 0.72,
      grayscale = false,
      stripMetadata = true
    } = options;

    if (mode === 'lossless') {
      if (onProgress) onProgress(1, 1, 'Optimizing PDF object streams losslessly…');
      const blob = await compressPdfLossless(file, { stripMetadata });
      return { blob, mode: 'lossless', keptOriginal: false, rasterized: false };
    }

    const { PDFDocument } = getPdfLib();
    const pdfDoc = await loadPdfJsDoc(file);
    const total = pdfDoc.numPages;
    const outDoc = await PDFDocument.create();
    const scale = Math.max(0.5, dpi / 72);

    for (let i = 1; i <= total; i++) {
      if (onProgress) onProgress(i, total, `Compressing page ${i} of ${total} (${dpi} DPI)…`);
      await yieldToUI();

      // Physical page dimensions in points (scale=1) so printed size stays identical!
      const page = await pdfDoc.getPage(i);
      const ptViewport = page.getViewport({ scale: 1.0 });
      const { canvas } = await renderPdfPageToCanvas(pdfDoc, i, { scale, background: '#FFFFFF', grayscale });

      const jpgBlob = await new Promise((resolve, reject) => {
        canvas.toBlob(b => b ? resolve(b) : reject(new Error(`Failed encoding page ${i}.`)), 'image/jpeg', quality);
      });
      const jpgBytes = new Uint8Array(await jpgBlob.arrayBuffer());
      const embedded = await outDoc.embedJpg(jpgBytes);

      const outPage = outDoc.addPage([ptViewport.width, ptViewport.height]);
      outPage.drawImage(embedded, { x: 0, y: 0, width: ptViewport.width, height: ptViewport.height });
    }

    await pdfDoc.destroy?.();
    if (stripMetadata) clearDocMetadata(outDoc);
    const outBytes = await outDoc.save({ useObjectStreams: true });
    const blob = new Blob([outBytes], { type: 'application/pdf' });
    return {
      blob,
      mode,
      keptOriginal: false,
      rasterized: true,
      largerThanOriginal: blob.size > file.size
    };
  }

  /**
   * 5. Add Watermark (text or image)
   */
  async function addWatermark(file, options = {}, onProgress) {
    const { PDFDocument, StandardFonts, rgb, degrees } = getPdfLib();
    const {
      kind = 'text',
      text = 'CONFIDENTIAL',
      imageFile = null,
      fontSize = 48,
      opacity = 0.25,
      color = '#ef4444',
      rotation = -45,
      layout = 'center',     // 'center' | 'tile' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
      pageRange = 'all',
      imageScale = 0.35
    } = options;

    const srcBytes = new Uint8Array(await file.arrayBuffer());
    const pdfDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
    const pages = pdfDoc.getPages();
    const targets = new Set(parsePageRanges(pageRange, pages.length));
    const c = hexToRgb01(color);
    const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    let embeddedImg = null;
    if (kind === 'image' && imageFile) {
      embeddedImg = await embedImageBlobInPdf(pdfDoc, imageFile, { preserveTransparency: true });
    }

    for (let i = 0; i < pages.length; i++) {
      if (!targets.has(i)) continue;
      if (onProgress) onProgress(i + 1, pages.length, `Watermarking page ${i + 1}…`);
      if (i % 5 === 0) await yieldToUI();
      const page = pages[i];
      const { width, height } = page.getSize();

      if (kind === 'image' && embeddedImg) {
        const iw = width * Math.max(0.05, Math.min(1, imageScale));
        const ih = iw * (embeddedImg.height / embeddedImg.width);
        if (layout === 'tile') {
          const stepX = iw * 1.45;
          const stepY = ih * 1.55;
          for (let x = 20; x < width; x += stepX) {
            for (let y = 20; y < height; y += stepY) {
              page.drawImage(embeddedImg, { x, y, width: iw, height: ih, opacity, rotate: degrees(rotation) });
            }
          }
        } else {
          const pos = computeAnchor(layout, width, height, iw, ih, 32);
          page.drawImage(embeddedImg, { x: pos.x, y: pos.y, width: iw, height: ih, opacity, rotate: degrees(rotation) });
        }
      } else {
        const txt = text || 'WATERMARK';
        const tw = font.widthOfTextAtSize(txt, fontSize);
        const th = font.heightAtSize(fontSize);
        if (layout === 'tile') {
          const stepX = Math.max(160, tw + 80);
          const stepY = Math.max(120, th + 100);
          for (let x = -40; x < width + 80; x += stepX) {
            for (let y = -40; y < height + 80; y += stepY) {
              page.drawText(txt, { x, y, size: fontSize, font, color: rgb(c.r, c.g, c.b), opacity, rotate: degrees(rotation) });
            }
          }
        } else if (layout === 'center') {
          const rad = (rotation * Math.PI) / 180;
          const x = width / 2 - (tw / 2) * Math.cos(rad) + (th / 2) * Math.sin(rad);
          const y = height / 2 - (tw / 2) * Math.sin(rad) - (th / 2) * Math.cos(rad);
          page.drawText(txt, { x, y, size: fontSize, font, color: rgb(c.r, c.g, c.b), opacity, rotate: degrees(rotation) });
        } else {
          const pos = computeAnchor(layout, width, height, tw, th, 36);
          page.drawText(txt, { x: pos.x, y: pos.y, size: fontSize, font, color: rgb(c.r, c.g, c.b), opacity });
        }
      }
    }

    const bytes = await pdfDoc.save({ useObjectStreams: true });
    return new Blob([bytes], { type: 'application/pdf' });
  }

  function computeAnchor(layout, pageW, pageH, w, h, pad) {
    switch (layout) {
      case 'top-left':      return { x: pad, y: pageH - h - pad };
      case 'top-center':    return { x: (pageW - w) / 2, y: pageH - h - pad };
      case 'top-right':     return { x: pageW - w - pad, y: pageH - h - pad };
      case 'bottom-left':   return { x: pad, y: pad };
      case 'bottom-center': return { x: (pageW - w) / 2, y: pad };
      case 'bottom-right':  return { x: pageW - w - pad, y: pad };
      default:              return { x: (pageW - w) / 2, y: (pageH - h) / 2 };
    }
  }

  /**
   * 6. Add Page Numbers
   */
  async function addPageNumbers(file, options = {}, onProgress) {
    const { PDFDocument, StandardFonts, rgb } = getPdfLib();
    const {
      position = 'bottom-center',
      format = 'page-of',   // 'num' | 'slash' | 'page' | 'page-of'
      startNumber = 1,
      skipFirst = false,
      fontSize = 11,
      margin = 28,
      color = '#334155',
      prefix = ''
    } = options;

    const srcBytes = new Uint8Array(await file.arrayBuffer());
    const pdfDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
    const pages = pdfDoc.getPages();
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const c = hexToRgb01(color);
    const totalDisplay = pages.length - (skipFirst ? 1 : 0) + (startNumber - 1);

    for (let i = 0; i < pages.length; i++) {
      if (skipFirst && i === 0) continue;
      if (onProgress) onProgress(i + 1, pages.length, `Numbering page ${i + 1}…`);
      const num = i - (skipFirst ? 1 : 0) + startNumber;
      let text = String(num);
      if (format === 'slash') text = `${num} / ${totalDisplay}`;
      else if (format === 'page') text = `Page ${num}`;
      else if (format === 'page-of') text = `Page ${num} of ${totalDisplay}`;
      if (prefix) text = `${prefix}${text}`;

      const page = pages[i];
      const { width, height } = page.getSize();
      const tw = font.widthOfTextAtSize(text, fontSize);
      const th = font.heightAtSize(fontSize);
      const pos = computeAnchor(position, width, height, tw, th, margin);
      page.drawText(text, { x: pos.x, y: pos.y, size: fontSize, font, color: rgb(c.r, c.g, c.b) });
    }

    const bytes = await pdfDoc.save({ useObjectStreams: true });
    return new Blob([bytes], { type: 'application/pdf' });
  }

  /**
   * 7. Crop margins or standardize page sizes
   */
  async function cropAndResizePdf(file, options = {}, onProgress) {
    const { PDFDocument } = getPdfLib();
    const {
      action = 'resize',   // 'resize' | 'crop'
      pageSize = 'a4',
      orientation = 'auto',
      cropTop = 0, cropRight = 0, cropBottom = 0, cropLeft = 0, // in pt
      pageRange = 'all'
    } = options;

    const srcBytes = new Uint8Array(await file.arrayBuffer());
    const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
    const srcPages = srcDoc.getPages();
    const targets = new Set(parsePageRanges(pageRange, srcPages.length));

    if (action === 'crop') {
      for (let i = 0; i < srcPages.length; i++) {
        if (!targets.has(i)) continue;
        if (onProgress) onProgress(i + 1, srcPages.length, `Cropping page ${i + 1}…`);
        const p = srcPages[i];
        const box = p.getMediaBox();
        const newW = Math.max(36, box.width - cropLeft - cropRight);
        const newH = Math.max(36, box.height - cropBottom - cropTop);
        p.setCropBox(box.x + cropLeft, box.y + cropBottom, newW, newH);
        p.setMediaBox(box.x + cropLeft, box.y + cropBottom, newW, newH);
      }
      const bytes = await srcDoc.save({ useObjectStreams: true });
      return new Blob([bytes], { type: 'application/pdf' });
    } else {
      const outDoc = await PDFDocument.create();
      const embeddedPages = await outDoc.embedPages(srcPages);
      for (let i = 0; i < embeddedPages.length; i++) {
        if (onProgress) onProgress(i + 1, embeddedPages.length, `Resizing page ${i + 1}…`);
        const ep = embeddedPages[i];
        const [pw, ph] = targets.has(i)
          ? resolveTargetPageSize(pageSize, orientation, ep.width, ep.height)
          : [ep.width, ep.height];
        const page = outDoc.addPage([pw, ph]);
        drawEmbeddedFit(page, ep, pw, ph, 0, true);
      }
      const bytes = await outDoc.save({ useObjectStreams: true });
      return new Blob([bytes], { type: 'application/pdf' });
    }
  }

  /**
   * 8. Metadata Read & Update / Strip
   */
  async function readMetadata(file) {
    const { PDFDocument } = getPdfLib();
    const bytes = new Uint8Array(await file.arrayBuffer());
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    return {
      pageCount: doc.getPageCount(),
      title: doc.getTitle() || '',
      author: doc.getAuthor() || '',
      subject: doc.getSubject() || '',
      keywords: (doc.getKeywords() || '').toString(),
      creator: doc.getCreator() || '',
      producer: doc.getProducer() || ''
    };
  }

  function clearDocMetadata(doc) {
    doc.setTitle('');
    doc.setAuthor('');
    doc.setSubject('');
    doc.setKeywords([]);
    doc.setCreator('');
    doc.setProducer('');
  }

  async function updateMetadata(file, meta = {}, { stripAll = false } = {}) {
    const { PDFDocument } = getPdfLib();
    const bytes = new Uint8Array(await file.arrayBuffer());
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    if (stripAll) {
      clearDocMetadata(doc);
    } else {
      doc.setTitle(meta.title || '');
      doc.setAuthor(meta.author || '');
      doc.setSubject(meta.subject || '');
      const kw = String(meta.keywords || '').split(/[,;]+/).map(s => s.trim()).filter(Boolean);
      doc.setKeywords(kw);
      doc.setCreator(meta.creator || '');
      doc.setProducer(meta.producer || '');
    }
    const out = await doc.save({ useObjectStreams: true });
    return new Blob([out], { type: 'application/pdf' });
  }

  /**
   * 9. Flatten / Repair PDF
   */
  async function repairOrFlattenPdf(file, options = {}, onProgress) {
    const { mode = 'repair', dpi = 150, quality = 0.88 } = options;
    if (mode === 'raster-flatten') {
      return (await compressPdf(file, { mode: 'custom', dpi, quality, stripMetadata: false }, onProgress)).blob;
    }
    const { PDFDocument } = getPdfLib();
    const srcBytes = new Uint8Array(await file.arrayBuffer());
    const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
    if (onProgress) onProgress(1, 2, 'Flattening forms & rebuilding xref streams…');
    try { srcDoc.getForm().flatten(); } catch (_) {}
    const outDoc = await PDFDocument.create();
    const copied = await outDoc.copyPages(srcDoc, srcDoc.getPageIndices());
    copied.forEach(p => outDoc.addPage(p));
    if (onProgress) onProgress(2, 2, 'Saving clean PDF…');
    const bytes = await outDoc.save({ useObjectStreams: true });
    return new Blob([bytes], { type: 'application/pdf' });
  }

  /**
   * 10. PDF to Images
   */
  async function pdfToImages(file, options = {}, onProgress) {
    const {
      format = 'png',    // 'png' | 'jpeg' | 'webp'
      dpi = 150,
      quality = 0.92,
      pageRange = 'all',
      background = '#FFFFFF'
    } = options;
    const pdfDoc = await loadPdfJsDoc(file);
    const indices = parsePageRanges(pageRange, pdfDoc.numPages);
    if (!indices.length) throw new Error('No pages matched the specified range.');

    const scale = Math.max(0.5, dpi / 72);
    const mime = `image/${format === 'jpg' ? 'jpeg' : format}`;
    const ext = format === 'jpeg' ? 'jpg' : format;
    const outputs = [];

    for (let i = 0; i < indices.length; i++) {
      const pageNum = indices[i] + 1;
      if (onProgress) onProgress(i + 1, indices.length, `Rendering page ${pageNum} at ${dpi} DPI…`);
      await yieldToUI();
      const { canvas } = await renderPdfPageToCanvas(pdfDoc, pageNum, {
        scale,
        background: format === 'png' && background === 'transparent' ? 'transparent' : background
      });
      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob(b => b ? resolve(b) : reject(new Error(`Encoding failed on page ${pageNum}.`)), mime, quality);
      });
      outputs.push({ pageNumber: pageNum, ext, blob });
    }
    await pdfDoc.destroy?.();
    return outputs;
  }

  /**
   * 11. Extract structured text per page from PDF
   */
  async function extractTextFromPdf(file, options = {}, onProgress) {
    const { pageRange = 'all' } = options;
    const pdfDoc = await loadPdfJsDoc(file);
    const indices = parsePageRanges(pageRange, pdfDoc.numPages);
    const pagesData = [];

    for (let i = 0; i < indices.length; i++) {
      const pageNum = indices[i] + 1;
      if (onProgress) onProgress(i + 1, indices.length, `Extracting text from page ${pageNum}…`);
      if (i % 4 === 0) await yieldToUI();

      const page = await pdfDoc.getPage(pageNum);
      const tc = await page.getTextContent();
      const items = tc.items
        .filter(it => typeof it.str === 'string' && it.str.length > 0)
        .map(it => ({
          str: it.str,
          x: Math.round(it.transform[4]),
          y: Math.round(it.transform[5]),
          h: Math.abs(it.transform[3]) || Math.abs(it.height) || 10
        }));

      // Group items into visual lines by Y-coordinate tolerance
      items.sort((a, b) => (b.y - a.y) || (a.x - b.x));
      const lines = [];
      for (const it of items) {
        const prev = lines[lines.length - 1];
        if (prev && Math.abs(prev.y - it.y) <= Math.max(4, it.h * 0.45)) {
          prev.items.push(it);
        } else {
          lines.push({ y: it.y, h: it.h, items: [it] });
        }
      }

      const textLines = lines.map(line => {
        line.items.sort((a, b) => a.x - b.x);
        return line.items.map(it => it.str).join(' ').replace(/\s+/g, ' ').trim();
      }).filter(Boolean);

      pagesData.push({
        pageNumber: pageNum,
        lines: textLines,
        text: textLines.join('\n')
      });
    }

    await pdfDoc.destroy?.();
    return pagesData;
  }

  function formatExtractedPages(pagesData, format = 'txt') {
    if (format === 'json') {
      return {
        ext: 'json',
        mime: 'application/json',
        content: JSON.stringify({ pageCount: pagesData.length, pages: pagesData }, null, 2)
      };
    }
    if (format === 'csv') {
      const rows = ['page,line,text'];
      pagesData.forEach(p => {
        p.lines.forEach((line, idx) => {
          rows.push(`${p.pageNumber},${idx + 1},"${line.replace(/"/g, '""')}"`);
        });
      });
      return { ext: 'csv', mime: 'text/csv', content: rows.join('\n') };
    }
    if (format === 'md') {
      const md = pagesData.map(p => `## Page ${p.pageNumber}\n\n${p.lines.join('\n\n')}`).join('\n\n---\n\n');
      return { ext: 'md', mime: 'text/markdown', content: md };
    }
    const txt = pagesData.map(p => `===== Page ${p.pageNumber} =====\n${p.text}`).join('\n\n');
    return { ext: 'txt', mime: 'text/plain', content: txt };
  }

  /**
   * 12. PDF to Word (.docx) using window.docx
   */
  async function pdfToDocx(file, options = {}, onProgress) {
    const pagesData = await extractTextFromPdf(file, options, onProgress);
    if (!global.docx) {
      // Fallback HTML-based .doc download only if docx CDN failed
      const body = pagesData.map(p => `<h2>Page ${p.pageNumber}</h2>${p.lines.map(l => `<p>${FCPro.utils.escapeHtml(l)}</p>`).join('')}`).join('<hr>');
      return {
        blob: new Blob([`<html><head><meta charset="utf-8"></head><body>${body}</body></html>`], { type: 'application/msword' }),
        ext: 'doc',
        pagesData
      };
    }

    const { Document, Packer, Paragraph, TextRun, HeadingLevel, PageBreak } = global.docx;
    const children = [];
    pagesData.forEach((p, idx) => {
      if (idx > 0) children.push(new Paragraph({ children: [new PageBreak()] }));
      if (options.includePageHeaders) {
        children.push(new Paragraph({
          text: `Page ${p.pageNumber}`,
          heading: HeadingLevel.HEADING_3
        }));
      }
      if (!p.lines.length) {
        children.push(new Paragraph({ text: '' }));
      } else {
        p.lines.forEach(line => {
          children.push(new Paragraph({
            children: [new TextRun({ text: line, size: 22 })],
            spacing: { after: 100 }
          }));
        });
      }
    });

    const doc = new Document({
      sections: [{ properties: {}, children }]
    });
    const blob = await Packer.toBlob(doc);
    return { blob, ext: 'docx', pagesData };
  }

  /**
   * Shared helper: generate crisp multi-page vector PDF from plain text lines
   * Used by TXT/MD/HTML/DOCX/XLSX -> PDF converters so text stays selectable & tiny!
   */
  async function createVectorTextPdf(sections, options = {}) {
    const { PDFDocument, StandardFonts, rgb } = getPdfLib();
    const {
      pageSize = 'a4',
      orientation = 'portrait',
      fontSize = 10.5,
      margin = 46,
      mono = false,
      title = ''
    } = options;

    const pdfDoc = await PDFDocument.create();
    if (title) pdfDoc.setTitle(title);

    const fontRegular = await pdfDoc.embedFont(mono ? StandardFonts.Courier : StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(mono ? StandardFonts.CourierBold : StandardFonts.HelveticaBold);
    const base = PAGE_SIZES[pageSize] || PAGE_SIZES.a4;
    const [pageW, pageH] = orientation === 'landscape'
      ? [Math.max(base[0], base[1]), Math.min(base[0], base[1])]
      : [Math.min(base[0], base[1]), Math.max(base[0], base[1])];
    const maxW = pageW - margin * 2;

    let page = pdfDoc.addPage([pageW, pageH]);
    let y = pageH - margin;

    const ensureSpace = (needed) => {
      if (y - needed < margin) {
        page = pdfDoc.addPage([pageW, pageH]);
        y = pageH - margin;
      }
    };

    const sanitizeWinAnsi = (str) => String(str || '')
      .replace(/[\u2500-\u257F]+/g, '----------------------------------------')
      .replace(/[\u2190\u2192]/g, m => m === '\u2190' ? '<-' : '->')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2026]/g, '...')
      .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF\u2013\u2014\u2022]/g, '?');

    const wrapLine = (text, font, size) => {
      const safe = sanitizeWinAnsi(text).replace(/\t/g, '    ');
      if (!safe.trim()) return [''];
      const words = safe.split(' ');
      const out = [];
      let cur = '';
      for (const word of words) {
        const test = cur ? `${cur} ${word}` : word;
        if (font.widthOfTextAtSize(test, size) <= maxW) {
          cur = test;
        } else {
          if (cur) out.push(cur);
          // Break very long single word if wider than page
          if (font.widthOfTextAtSize(word, size) > maxW) {
            let chunk = '';
            for (const ch of word) {
              if (font.widthOfTextAtSize(chunk + ch, size) > maxW) {
                out.push(chunk);
                chunk = ch;
              } else chunk += ch;
            }
            cur = chunk;
          } else {
            cur = word;
          }
        }
      }
      if (cur) out.push(cur);
      return out;
    };

    for (const block of sections) {
      if (block.type === 'pagebreak') {
        page = pdfDoc.addPage([pageW, pageH]);
        y = pageH - margin;
        continue;
      }
      if (block.type === 'table' && Array.isArray(block.rows) && block.rows.length) {
        const rows = block.rows;
        const colCount = Math.max(...rows.map(r => r.length), 1);
        const colW = maxW / colCount;
        const cellSize = Math.max(6.5, Math.min(fontSize - 1, 9.5));
        const rowH = cellSize + 8;

        for (let r = 0; r < rows.length; r++) {
          ensureSpace(rowH + 2);
          const isHeader = r === 0 && block.hasHeader !== false;
          if (isHeader) {
            page.drawRectangle({ x: margin, y: y - rowH, width: maxW, height: rowH, color: rgb(0.92, 0.94, 0.98) });
          } else if (r % 2 === 0) {
            page.drawRectangle({ x: margin, y: y - rowH, width: maxW, height: rowH, color: rgb(0.97, 0.98, 0.99) });
          }
          for (let c = 0; c < colCount; c++) {
            const rawVal = sanitizeWinAnsi(rows[r][c] ?? '');
            const fnt = isHeader ? fontBold : fontRegular;
            let txt = rawVal;
            const avail = colW - 6;
            while (txt.length > 0 && fnt.widthOfTextAtSize(txt, cellSize) > avail) {
              txt = txt.slice(0, -1);
            }
            page.drawText(txt, {
              x: margin + c * colW + 3,
              y: y - rowH + 5,
              size: cellSize,
              font: fnt,
              color: rgb(0.08, 0.12, 0.2)
            });
            page.drawRectangle({
              x: margin + c * colW,
              y: y - rowH,
              width: colW,
              height: rowH,
              borderColor: rgb(0.82, 0.85, 0.9),
              borderWidth: 0.4
            });
          }
          y -= rowH;
        }
        y -= 10;
        continue;
      }

      const isHeading = block.type === 'h1' || block.type === 'h2' || block.type === 'h3';
      const size = block.type === 'h1' ? fontSize + 9
        : block.type === 'h2' ? fontSize + 5
        : block.type === 'h3' ? fontSize + 2
        : fontSize;
      const font = isHeading || block.bold ? fontBold : fontRegular;
      const lineHeight = size * (block.lineHeight || 1.42);
      const color = isHeading ? rgb(0.06, 0.09, 0.16) : rgb(0.14, 0.18, 0.26);

      if (isHeading) y -= 6;
      const lines = wrapLine(block.text || '', font, size);
      for (const ln of lines) {
        ensureSpace(lineHeight);
        if (ln) {
          page.drawText(ln, { x: margin, y: y - size, size, font, color });
        }
        y -= lineHeight;
      }
      if (isHeading) {
        y -= 3;
        page.drawLine({
          start: { x: margin, y: y + 2 },
          end: { x: pageW - margin, y: y + 2 },
          thickness: block.type === 'h1' ? 0.9 : 0.4,
          color: rgb(0.8, 0.84, 0.9)
        });
        y -= 5;
      } else {
        y -= block.gapAfter ?? 3;
      }
    }

    const bytes = await pdfDoc.save({ useObjectStreams: true });
    return new Blob([bytes], { type: 'application/pdf' });
  }

  /**
   * Convert an HTML DOM element or string into vector blocks (h1/h2/h3/p/table/list)
   */
  function htmlToPdfSections(htmlString) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(htmlString || '', 'text/html');
    const sections = [];

    function walk(node) {
      if (!node) return;
      if (node.nodeType === 3) {
        const t = node.textContent.trim();
        if (t) sections.push({ type: 'p', text: t });
        return;
      }
      if (node.nodeType !== 1) return;
      const tag = node.tagName.toLowerCase();
      if (['script', 'style', 'noscript'].includes(tag)) return;
      if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
        const txt = node.textContent.trim();
        if (txt) sections.push({ type: tag === 'h4' ? 'h3' : tag, text: txt });
      } else if (tag === 'p' || tag === 'blockquote' || tag === 'pre') {
        const txt = node.textContent;
        if (txt.trim()) {
          txt.split(/\r?\n/).forEach(line => sections.push({ type: 'p', text: line }));
          sections.push({ type: 'p', text: '', gapAfter: 2 });
        }
      } else if (tag === 'li') {
        const txt = node.textContent.trim();
        if (txt) sections.push({ type: 'p', text: `•  ${txt}`, gapAfter: 2 });
      } else if (tag === 'table') {
        const rows = [];
        node.querySelectorAll('tr').forEach(tr => {
          const cols = Array.from(tr.querySelectorAll('th, td')).map(cell => cell.textContent.trim());
          if (cols.length) rows.push(cols);
        });
        if (rows.length) sections.push({ type: 'table', rows, hasHeader: true });
      } else if (tag === 'hr') {
        sections.push({ type: 'p', text: '────────────────────────────────────────', gapAfter: 4 });
      } else {
        Array.from(node.childNodes).forEach(walk);
      }
    }

    Array.from(doc.body.childNodes).forEach(walk);
    return sections;
  }

  /**
   * Apply visual editor annotations (per-page overlay items) cleanly onto the original PDF
   */
  async function applyAnnotationsToPdf(file, annotationsByPage, onProgress) {
    const { PDFDocument, StandardFonts, rgb } = getPdfLib();
    const srcBytes = new Uint8Array(await file.arrayBuffer());
    const pdfDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
    const pages = pdfDoc.getPages();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    const pageKeys = Object.keys(annotationsByPage || {});
    for (let k = 0; k < pageKeys.length; k++) {
      const pNum = parseInt(pageKeys[k], 10);
      const list = annotationsByPage[pNum];
      if (!list || !list.length || pNum < 1 || pNum > pages.length) continue;
      if (onProgress) onProgress(k + 1, pageKeys.length, `Applying edits on page ${pNum}…`);

      const page = pages[pNum - 1];
      const { width: pW, height: pH } = page.getSize();
      const rot = normalizeAngle(page.getRotation().angle || 0);

      // Coordinates stored normalized [0..1] in displayed (rotation-adjusted) viewport space.
      // For robustness across rotated pages, render overlays onto a high-res transparent PNG matching displayed page aspect,
      // OR draw directly as crisp vector when page rotation === 0!
      if (rot === 0) {
        for (const a of list) {
          const c = hexToRgb01(a.color || '#0f172a');
          const opacity = a.opacity ?? 1;
          if (a.type === 'rect' || a.type === 'whiteout') {
            const x = a.x * pW;
            const y = pH - (a.y + a.h) * pH;
            const w = a.w * pW;
            const h = a.h * pH;
            if (a.type === 'whiteout') {
              page.drawRectangle({ x, y, width: w, height: h, color: rgb(1, 1, 1), opacity: 1 });
            } else {
              page.drawRectangle({
                x, y, width: w, height: h,
                color: a.fill ? rgb(c.r, c.g, c.b) : undefined,
                borderColor: rgb(c.r, c.g, c.b),
                borderWidth: a.lineWidth || 2,
                opacity: a.fill ? opacity * 0.25 : opacity,
                borderOpacity: opacity
              });
            }
          } else if (a.type === 'highlight') {
            const x = a.x * pW;
            const y = pH - (a.y + a.h) * pH;
            page.drawRectangle({
              x, y, width: a.w * pW, height: a.h * pH,
              color: rgb(c.r, c.g, c.b), opacity: a.opacity ?? 0.35
            });
          } else if (a.type === 'circle') {
            page.drawEllipse({
              x: (a.x + a.w / 2) * pW,
              y: pH - (a.y + a.h / 2) * pH,
              xScale: Math.abs(a.w * pW) / 2,
              yScale: Math.abs(a.h * pH) / 2,
              borderColor: rgb(c.r, c.g, c.b),
              borderWidth: a.lineWidth || 2,
              opacity
            });
          } else if (a.type === 'line' || a.type === 'arrow') {
            const x1 = a.x1 * pW, y1 = pH - a.y1 * pH;
            const x2 = a.x2 * pW, y2 = pH - a.y2 * pH;
            page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: a.lineWidth || 2, color: rgb(c.r, c.g, c.b), opacity });
            if (a.type === 'arrow') {
              const ang = Math.atan2(y2 - y1, x2 - x1);
              const len = 10 + (a.lineWidth || 2);
              page.drawLine({ start: { x: x2, y: y2 }, end: { x: x2 - len * Math.cos(ang - 0.45), y: y2 - len * Math.sin(ang - 0.45) }, thickness: a.lineWidth || 2, color: rgb(c.r, c.g, c.b), opacity });
              page.drawLine({ start: { x: x2, y: y2 }, end: { x: x2 - len * Math.cos(ang + 0.45), y: y2 - len * Math.sin(ang + 0.45) }, thickness: a.lineWidth || 2, color: rgb(c.r, c.g, c.b), opacity });
            }
          } else if (a.type === 'draw' && a.points && a.points.length > 1) {
            for (let i = 1; i < a.points.length; i++) {
              page.drawLine({
                start: { x: a.points[i - 1].x * pW, y: pH - a.points[i - 1].y * pH },
                end:   { x: a.points[i].x * pW,     y: pH - a.points[i].y * pH },
                thickness: a.lineWidth || 2.5,
                color: rgb(c.r, c.g, c.b),
                opacity
              });
            }
          } else if (a.type === 'text') {
            const size = (a.fontSize || 18) * (pW / (a.refWidth || 600));
            const font = a.bold ? fontBold : fontRegular;
            const lines = String(a.text || '').split('\n');
            lines.forEach((ln, idx) => {
              const safe = ln.replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
              page.drawText(safe, {
                x: a.x * pW,
                y: pH - a.y * pH - size * (idx + 0.9),
                size, font, color: rgb(c.r, c.g, c.b), opacity
              });
            });
          } else if (a.type === 'stamp') {
            const size = (a.fontSize || 18) * (pW / (a.refWidth || 600));
            const txt = String(a.text || 'APPROVED').toUpperCase();
            const tw = fontBold.widthOfTextAtSize(txt, size);
            const padX = 10, padY = 6;
            const bx = a.x * pW;
            const by = pH - a.y * pH - size - padY * 2;
            page.drawRectangle({
              x: bx, y: by, width: tw + padX * 2, height: size + padY * 2,
              borderColor: rgb(c.r, c.g, c.b), borderWidth: 2.2, opacity: 0.92
            });
            page.drawText(txt, { x: bx + padX, y: by + padY + 1, size, font: fontBold, color: rgb(c.r, c.g, c.b), opacity: 0.92 });
          } else if (a.type === 'image' && a.dataUrl) {
            const res = await fetch(a.dataUrl);
            const blob = await res.blob();
            const embedded = await embedImageBlobInPdf(pdfDoc, blob, { preserveTransparency: true });
            page.drawImage(embedded, {
              x: a.x * pW,
              y: pH - (a.y + a.h) * pH,
              width: a.w * pW,
              height: a.h * pH,
              opacity
            });
          }
        }
      } else {
        // Rotated page: rasterize annotation layer cleanly onto transparent PNG matching display box
        const swap = rot === 90 || rot === 270;
        const dispW = swap ? pH : pW;
        const dispH = swap ? pW : pH;
        const canvas = document.createElement('canvas');
        const scale = 2;
        canvas.width = Math.round(dispW * scale);
        canvas.height = Math.round(dispH * scale);
        const ctx = canvas.getContext('2d');
        ctx.scale(scale, scale);
        FCPro.visualEditor?.renderAnnotationsToCtx?.(ctx, list, dispW, dispH);
        const pngBlob = await new Promise(res => canvas.toBlob(res, 'image/png'));
        const embedded = await pdfDoc.embedPng(new Uint8Array(await pngBlob.arrayBuffer()));
        // Rotate & translate overlay back into the PDF page's unrotated coordinate space
        const { degrees } = getPdfLib();
        if (rot === 90) {
          page.drawImage(embedded, { x: pW, y: 0, width: pH, height: pW, rotate: degrees(90) });
        } else if (rot === 180) {
          page.drawImage(embedded, { x: pW, y: pH, width: pW, height: pH, rotate: degrees(180) });
        } else if (rot === 270) {
          page.drawImage(embedded, { x: 0, y: pH, width: pH, height: pW, rotate: degrees(270) });
        }
      }
    }

    const bytes = await pdfDoc.save({ useObjectStreams: true });
    return new Blob([bytes], { type: 'application/pdf' });
  }

  FCPro.pdfEngine = {
    PAGE_SIZES,
    normalizeAngle,
    loadPdfJsDoc,
    getPdfPageCount,
    renderPdfPageToCanvas,
    embedImageBlobInPdf,
    mergeFilesToPdf,
    splitPdf,
    rebuildPdfFromPlan,
    estimateCompressedPdfSize,
    compressPdfLossless,
    compressPdf,
    addWatermark,
    addPageNumbers,
    cropAndResizePdf,
    readMetadata,
    updateMetadata,
    repairOrFlattenPdf,
    pdfToImages,
    extractTextFromPdf,
    formatExtractedPages,
    pdfToDocx,
    createVectorTextPdf,
    htmlToPdfSections,
    applyAnnotationsToPdf
  };
})(window);
