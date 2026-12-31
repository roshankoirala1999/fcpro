/* ==========================================================================
   FileCraft Pro — Core PDF Engine (Production)
   World-class client-side PDF algorithms:
   - Surgical Vector-Preserving XObject Image Recompression (DCTDecode +
     FlateDecode with PNG predictor & /SMask alpha preservation)
   - Object-stream garbage collection & lossless structural optimization
   - Adaptive multi-step progressive downscaling + Target-KB binary solver
   - Non-destructive Merge, Split, Organize/Rotate, Watermark, Page Numbers,
     Crop/Resize, Metadata, Repair/Flatten, High-DPI Image/Text/DOCX export,
     and Rotation-Aware Annotation Baking.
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
    if (!global.PDFLib) throw new Error('pdf-lib failed to load. Check internet connection.');
    return global.PDFLib;
  }

  function getPdfJs() {
    const lib = global['pdfjs-dist/build/pdf'] || global.pdfjsLib;
    if (!lib) throw new Error('PDF.js failed to load. Check internet connection.');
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

  /**
   * Multi-step progressive downscaling on canvas for razor-sharp high-quality resizing
   * (prevents aliasing/blur when shrinking > 1.8x in a single step).
   */
  function progressiveResizeCanvas(srcCanvasOrImg, targetW, targetH, { background = '#FFFFFF', grayscale = false } = {}) {
    let curW = srcCanvasOrImg.naturalWidth || srcCanvasOrImg.width;
    let curH = srcCanvasOrImg.naturalHeight || srcCanvasOrImg.height;
    let cur = srcCanvasOrImg;

    while (curW * 0.55 > targetW && curH * 0.55 > targetH) {
      const nextW = Math.max(targetW, Math.round(curW * 0.5));
      const nextH = Math.max(targetH, Math.round(curH * 0.5));
      const step = document.createElement('canvas');
      step.width = nextW;
      step.height = nextH;
      const sctx = step.getContext('2d');
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = 'high';
      sctx.drawImage(cur, 0, 0, nextW, nextH);
      cur = step;
      curW = nextW;
      curH = nextH;
    }

    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(targetW));
    out.height = Math.max(1, Math.round(targetH));
    const ctx = out.getContext('2d');
    if (background && background !== 'transparent') {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, out.width, out.height);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (grayscale) ctx.filter = 'grayscale(100%)';
    ctx.drawImage(cur, 0, 0, out.width, out.height);
    ctx.filter = 'none';
    return out;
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
        const lum = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
        d[i] = d[i + 1] = d[i + 2] = lum;
      }
      ctx.putImageData(imgData, 0, 0);
    }

    return { canvas, width: canvas.width, height: canvas.height, page };
  }

  async function loadImageElement(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not decode image.')); };
      img.src = url;
    });
  }

  async function embedImageBlobInPdf(pdfDoc, blob, { rotateDeg = 0, jpegQuality = 0.92, preserveTransparency = true, forceJpeg = false } = {}) {
    const mime = String(blob.type || '').toLowerCase();
    const needsRotation = normalizeAngle(rotateDeg) !== 0;

    if (!needsRotation && !forceJpeg && (mime === 'image/jpeg' || mime === 'image/jpg')) {
      return pdfDoc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
    }
    if (!needsRotation && !forceJpeg && mime === 'image/png' && preserveTransparency) {
      return pdfDoc.embedPng(new Uint8Array(await blob.arrayBuffer()));
    }

    const img = await loadImageElement(blob);
    const natW = img.naturalWidth || img.width || 800;
    const natH = img.naturalHeight || img.height || 600;
    const angle = normalizeAngle(rotateDeg);
    const swap = angle === 90 || angle === 270;

    const canvas = document.createElement('canvas');
    canvas.width = swap ? natH : natW;
    canvas.height = swap ? natW : natH;
    const ctx = canvas.getContext('2d');

    const outputAsPng = !forceJpeg && preserveTransparency &&
      ['image/png', 'image/webp', 'image/svg+xml', 'image/gif', 'image/x-icon'].includes(mime);
    if (!outputAsPng) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((angle * Math.PI) / 180);
    ctx.drawImage(img, -natW / 2, -natH / 2, natW, natH);

    const outMime = outputAsPng ? 'image/png' : 'image/jpeg';
    const encodedBlob = await new Promise((resolve, reject) => {
      canvas.toBlob(b => b ? resolve(b) : reject(new Error('Image encoding failed.')), outMime, jpegQuality);
    });
    const outBytes = new Uint8Array(await encodedBlob.arrayBuffer());
    return outputAsPng ? pdfDoc.embedPng(outBytes) : pdfDoc.embedJpg(outBytes);
  }

  function resolveTargetPageSize(pageSizeKey, orientation, naturalW, naturalH) {
    if (!pageSizeKey || pageSizeKey === 'fit') return [naturalW, naturalH];
    const base = PAGE_SIZES[pageSizeKey] || PAGE_SIZES.a4;
    let [pw, ph] = base;
    if (orientation === 'landscape') [pw, ph] = [Math.max(pw, ph), Math.min(pw, ph)];
    else if (orientation === 'portrait') [pw, ph] = [Math.min(pw, ph), Math.max(pw, ph)];
    else if (naturalW > naturalH) [pw, ph] = [Math.max(pw, ph), Math.min(pw, ph)];
    else [pw, ph] = [Math.min(pw, ph), Math.max(pw, ph)];
    return [pw, ph];
  }

  function drawEmbeddedFit(page, embedded, pageW, pageH, marginPt = 0, isPdfPage = false) {
    const availW = Math.max(10, pageW - marginPt * 2);
    const availH = Math.max(10, pageH - marginPt * 2);
    const scale = Math.min(availW / embedded.width, availH / embedded.height);
    const drawW = embedded.width * scale;
    const drawH = embedded.height * scale;
    const x = marginPt + (availW - drawW) / 2;
    const y = marginPt + (availH - drawH) / 2;
    if (isPdfPage) page.drawPage(embedded, { x, y, width: drawW, height: drawH });
    else page.drawImage(embedded, { x, y, width: drawW, height: drawH });
  }

  /* ========================================================================
     WORLD-CLASS PDF COMPRESSION ENGINE
     Stage 1: Garbage-collect dead objects & pack into compressed object streams
     Stage 2: Surgical XObject Image Recompression (DCTDecode & FlateDecode)
              preserving 100% vector text, fonts, links, and /SMask alpha!
     Stage 3: Adaptive progressive raster fallback (for Extreme / Target KB)
     Stage 4: Strict size-guard guaranteeing maximum quality & zero bloat
     ======================================================================== */

  async function inflateZlib(uint8) {
    if (typeof DecompressionStream === 'undefined') return null;
    try {
      const ds = new DecompressionStream('deflate');
      const writer = ds.writable.getWriter();
      writer.write(uint8);
      writer.close();
      const buf = await new Response(ds.readable).arrayBuffer();
      return new Uint8Array(buf);
    } catch (_) {
      return null;
    }
  }

  function paethPredictor(a, b, c) {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
  }

  function unfilterPngPredictor(raw, width, height, channels) {
    const bpp = channels;
    const rowBytes = width * bpp;
    const stride = rowBytes + 1;
    if (raw.length < stride * height) return null;
    const out = new Uint8Array(rowBytes * height);

    for (let y = 0; y < height; y++) {
      const filterType = raw[y * stride];
      const srcOff = y * stride + 1;
      const dstOff = y * rowBytes;
      const prevOff = (y - 1) * rowBytes;

      for (let x = 0; x < rowBytes; x++) {
        const val = raw[srcOff + x];
        const a = x >= bpp ? out[dstOff + x - bpp] : 0;
        const b = y > 0 ? out[prevOff + x] : 0;
        const c = (x >= bpp && y > 0) ? out[prevOff + x - bpp] : 0;

        let recon = val;
        if (filterType === 1) recon = (val + a) & 0xFF;
        else if (filterType === 2) recon = (val + b) & 0xFF;
        else if (filterType === 3) recon = (val + ((a + b) >> 1)) & 0xFF;
        else if (filterType === 4) recon = (val + paethPredictor(a, b, c)) & 0xFF;
        else if (filterType !== 0) return null;
        out[dstOff + x] = recon;
      }
    }
    return out;
  }

  function resolveColorChannels(dict, context) {
    const { PDFName, PDFArray, PDFDict, PDFRawStream } = getPdfLib();
    let cs = dict.get(PDFName.of('ColorSpace'));
    if (cs) cs = context.lookup(cs);
    if (!cs) return null;
    if (cs === PDFName.of('DeviceRGB')) return 3;
    if (cs === PDFName.of('DeviceGray')) return 1;
    if (cs === PDFName.of('DeviceCMYK')) return -1; // Skip CMYK safely
    if (cs instanceof PDFArray && cs.size() >= 2) {
      const tag = cs.get(0);
      if (tag === PDFName.of('ICCBased')) {
        const prof = context.lookup(cs.get(1));
        if (prof instanceof PDFRawStream || prof instanceof PDFDict) {
          const d = prof.dict || prof;
          const n = d.get(PDFName.of('N'))?.asNumber?.();
          if (n === 3) return 3;
          if (n === 1) return 1;
        }
      }
    }
    return null;
  }

  function getSingleFilterName(dict, context) {
    const { PDFName, PDFArray } = getPdfLib();
    let flt = dict.get(PDFName.of('Filter'));
    if (flt) flt = context.lookup(flt);
    if (!flt) return 'None';
    if (flt instanceof PDFName) return flt.decodeText();
    if (flt instanceof PDFArray && flt.size() === 1) {
      const first = context.lookup(flt.get(0));
      if (first instanceof PDFName) return first.decodeText();
    }
    return 'Multi';
  }

  /**
   * Surgically recompress embedded PDF image XObjects while keeping 100% of
   * vector text, fonts, annotations, bookmarks, and alpha /SMasks intact.
   */
  async function compressPdfSurgicalVector(file, {
    quality = 0.80,
    maxImageDim = 1800,
    grayscale = false,
    stripMetadata = true
  } = {}, onProgress) {
    const { PDFDocument, PDFName, PDFRawStream, PDFNumber } = getPdfLib();
    const srcBytes = new Uint8Array(await file.arrayBuffer());
    const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });

    // Step 1: Copy live pages into clean document (garbage-collects dead objects & incremental history)
    const outDoc = await PDFDocument.create();
    const copied = await outDoc.copyPages(srcDoc, srcDoc.getPageIndices());
    copied.forEach(p => outDoc.addPage(p));

    // Step 2: Find live embedded Image XObjects (skipping /SMask targets themselves so alpha masks remain lossless!)
    const smaskRefs = new Set();
    const imageObjects = [];
    for (const [ref, obj] of outDoc.context.enumerateIndirectObjects()) {
      if (!(obj instanceof PDFRawStream)) continue;
      const sub = obj.dict.get(PDFName.of('Subtype'));
      if (sub !== PDFName.of('Image')) continue;
      const smask = obj.dict.get(PDFName.of('SMask'));
      if (smask) smaskRefs.add(smask.toString());
      imageObjects.push([ref, obj]);
    }

    let imagesOptimized = 0;
    let bytesSavedOnImages = 0;

    for (let i = 0; i < imageObjects.length; i++) {
      const [ref, stream] = imageObjects[i];
      if (onProgress) onProgress(i + 1, Math.max(1, imageObjects.length), `Optimizing image ${i + 1}/${imageObjects.length}…`);
      if (i % 3 === 0) await yieldToUI();

      // Never touch soft-mask alpha channels or 1-bit stencil image masks
      if (smaskRefs.has(ref.toString())) continue;
      const isMask = stream.dict.get(PDFName.of('ImageMask'));
      if (isMask && isMask.toString() === 'true') continue;

      const w = stream.dict.get(PDFName.of('Width'))?.asNumber?.() || 0;
      const h = stream.dict.get(PDFName.of('Height'))?.asNumber?.() || 0;
      if (w < 64 || h < 64 || (w * h < 8192)) continue; // Skip tiny icons/sprites

      const bpc = stream.dict.get(PDFName.of('BitsPerComponent'))?.asNumber?.() || 8;
      if (bpc !== 8) continue;

      const channels = resolveColorChannels(stream.dict, outDoc.context);
      if (!channels || channels < 1) continue; // Skip CMYK / Indexed / unknown safely

      const filterName = getSingleFilterName(stream.dict, outDoc.context);
      const hasSMask = !!stream.dict.get(PDFName.of('SMask'));
      const origLen = stream.contents.length;
      if (origLen < 4096) continue;

      try {
        let sourceCanvas = null;

        if (filterName === 'DCTDecode') {
          const blob = new Blob([stream.contents], { type: 'image/jpeg' });
          const img = await loadImageElement(blob);
          sourceCanvas = img;
        } else if (filterName === 'FlateDecode' || filterName === 'None') {
          const inflated = filterName === 'FlateDecode' ? await inflateZlib(stream.contents) : stream.contents;
          if (!inflated) continue;
          let pixels = inflated;
          const dp = filterName === 'FlateDecode' ? outDoc.context.lookup(stream.dict.get(PDFName.of('DecodeParms'))) : null;
          const predictor = dp?.get?.(PDFName.of('Predictor'))?.asNumber?.() || 1;
          if (predictor >= 10 && predictor <= 15) {
            pixels = unfilterPngPredictor(inflated, w, h, channels);
            if (!pixels) continue;
          } else if (predictor !== 1) {
            continue; // Skip TIFF predictor safely
          }
          if (pixels.length < w * h * channels) continue;

          const tmp = document.createElement('canvas');
          tmp.width = w;
          tmp.height = h;
          const tctx = tmp.getContext('2d');
          const imgData = tctx.createImageData(w, h);
          const dst = imgData.data;
          if (channels === 3) {
            for (let p = 0, j = 0; p < w * h; p++, j += 3) {
              const d = p << 2;
              dst[d] = pixels[j]; dst[d + 1] = pixels[j + 1]; dst[d + 2] = pixels[j + 2]; dst[d + 3] = 255;
            }
          } else if (channels === 1) {
            for (let p = 0; p < w * h; p++) {
              const d = p << 2;
              dst[d] = dst[d + 1] = dst[d + 2] = pixels[p]; dst[d + 3] = 255;
            }
          }
          tctx.putImageData(imgData, 0, 0);
          sourceCanvas = tmp;
        } else {
          continue;
        }

        // Compute target dimensions: if /SMask is attached, preserve exact W×H so alpha stays 100% aligned!
        let targetW = w;
        let targetH = h;
        if (!hasSMask && maxImageDim > 0 && Math.max(w, h) > maxImageDim) {
          const ratio = maxImageDim / Math.max(w, h);
          targetW = Math.max(32, Math.round(w * ratio));
          targetH = Math.max(32, Math.round(h * ratio));
        }

        const outCanvas = progressiveResizeCanvas(sourceCanvas, targetW, targetH, { background: '#FFFFFF', grayscale });
        const jpgBlob = await new Promise(res => outCanvas.toBlob(res, 'image/jpeg', quality));
        if (!jpgBlob) continue;
        const newBytes = new Uint8Array(await jpgBlob.arrayBuffer());

        // Strict guard: only replace if meaningfully smaller (at least 4% reduction)
        if (newBytes.length < origLen * 0.96) {
          const newDict = stream.dict.clone(outDoc.context);
          newDict.set(PDFName.of('Width'), PDFNumber.of(targetW));
          newDict.set(PDFName.of('Height'), PDFNumber.of(targetH));
          newDict.set(PDFName.of('Length'), PDFNumber.of(newBytes.length));
          newDict.set(PDFName.of('Filter'), PDFName.of('DCTDecode'));
          newDict.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8));
          newDict.set(PDFName.of('ColorSpace'), PDFName.of('DeviceRGB'));
          newDict.delete(PDFName.of('DecodeParms'));
          newDict.delete(PDFName.of('Decode'));
          outDoc.context.assign(ref, PDFRawStream.of(newDict, newBytes));
          imagesOptimized++;
          bytesSavedOnImages += (origLen - newBytes.length);
        }
      } catch (_) {
        // Safely leave any unusual image stream untouched
      }
    }

    if (stripMetadata) clearDocMetadata(outDoc);
    const bytes = await outDoc.save({ useObjectStreams: true, addDefaultPage: false });
    return {
      blob: new Blob([bytes], { type: 'application/pdf' }),
      imagesOptimized,
      totalImages: imageObjects.length,
      bytesSavedOnImages,
      vectorPreserved: true
    };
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
    return {
      blob: new Blob([bytes], { type: 'application/pdf' }),
      imagesOptimized: 0,
      vectorPreserved: true
    };
  }

  async function compressPdfRaster(file, { dpi = 144, quality = 0.72, grayscale = false, stripMetadata = true } = {}, onProgress) {
    const { PDFDocument } = getPdfLib();
    const pdfDoc = await loadPdfJsDoc(file);
    const total = pdfDoc.numPages;
    const outDoc = await PDFDocument.create();
    const scale = Math.max(0.5, dpi / 72);

    for (let i = 1; i <= total; i++) {
      if (onProgress) onProgress(i, total, `Optimizing page ${i}/${total} (${dpi} DPI)…`);
      await yieldToUI();
      const page = await pdfDoc.getPage(i);
      const ptViewport = page.getViewport({ scale: 1.0 });
      const { canvas } = await renderPdfPageToCanvas(pdfDoc, i, { scale, background: '#FFFFFF', grayscale });
      const jpgBlob = await new Promise((resolve, reject) => {
        canvas.toBlob(b => b ? resolve(b) : reject(new Error(`Encoding failed on page ${i}`)), 'image/jpeg', quality);
      });
      const embedded = await outDoc.embedJpg(new Uint8Array(await jpgBlob.arrayBuffer()));
      const outPage = outDoc.addPage([ptViewport.width, ptViewport.height]);
      outPage.drawImage(embedded, { x: 0, y: 0, width: ptViewport.width, height: ptViewport.height });
    }
    await pdfDoc.destroy?.();
    if (stripMetadata) clearDocMetadata(outDoc);
    const bytes = await outDoc.save({ useObjectStreams: true });
    return {
      blob: new Blob([bytes], { type: 'application/pdf' }),
      imagesOptimized: total,
      vectorPreserved: false
    };
  }

  /**
   * Master Smart PDF Compressor:
   * - 'smart'    : Surgical Vector-Preserving (100% crisp text + recompressed embedded images)
   * - 'lossless' : Pure lossless stream & object cleanup
   * - 'balanced' : Surgical Vector first; if scanned/heavy-vector >75% original, compares 150 DPI pass & picks best
   * - 'extreme'  : Compares Surgical Extreme vs 108 DPI raster and picks smallest
   * - 'target'   : Hits targetKB with maximum quality via binary search (vector-first!)
   */
  async function compressPdf(file, options = {}, onProgress) {
    const {
      mode = 'smart',
      dpi = 150,
      quality = 0.78,
      maxImageDim = 1800,
      grayscale = false,
      stripMetadata = true,
      targetKB = 0
    } = options;

    if (mode === 'lossless') {
      if (onProgress) onProgress(1, 1, 'Packing object streams losslessly…');
      const res = await compressPdfLossless(file, { stripMetadata });
      return finalizeCompressionResult(file, res, 'Lossless Vector');
    }

    if (mode === 'smart') {
      const res = await compressPdfSurgicalVector(file, { quality, maxImageDim, grayscale, stripMetadata }, onProgress);
      return finalizeCompressionResult(file, res, `Smart Max Quality · Vector Text Preserved`);
    }

    if (mode === 'balanced') {
      const vec = await compressPdfSurgicalVector(file, { quality: 0.72, maxImageDim: 1450, grayscale, stripMetadata }, (c, t, m) => onProgress?.(c, t * 2, m));
      // If vector pass already saved >= 22% OR file is already tiny (<120KB), keep razor-sharp vector!
      if (vec.blob.size <= file.size * 0.78 || file.size < 120 * 1024) {
        return finalizeCompressionResult(file, vec, 'Balanced · Vector Text Preserved');
      }
      const rast = await compressPdfRaster(file, { dpi: 144, quality: 0.74, grayscale, stripMetadata }, (c, t, m) => onProgress?.(t + c, t * 2, m));
      const best = rast.blob.size < vec.blob.size * 0.88 ? rast : vec;
      return finalizeCompressionResult(file, best, best.vectorPreserved ? 'Balanced · Vector Preserved' : 'Balanced · 144 DPI Compact');
    }

    if (mode === 'extreme') {
      const vec = await compressPdfSurgicalVector(file, { quality: 0.56, maxImageDim: 1100, grayscale, stripMetadata }, (c, t, m) => onProgress?.(c, t * 2, m));
      const rast = await compressPdfRaster(file, { dpi: 108, quality: 0.56, grayscale, stripMetadata }, (c, t, m) => onProgress?.(t + c, t * 2, m));
      const best = rast.blob.size < vec.blob.size ? rast : vec;
      return finalizeCompressionResult(file, best, best.vectorPreserved ? 'Extreme · Vector Preserved' : 'Extreme · 108 DPI');
    }

    if (mode === 'target' && targetKB > 0) {
      const targetBytes = targetKB * 1024;
      if (onProgress) onProgress(1, 5, `Targeting ≤ ${targetKB} KB (vector pass)…`);
      // Try vector pass first at high quality
      const vecHigh = await compressPdfSurgicalVector(file, { quality: 0.82, maxImageDim: 1800, grayscale, stripMetadata });
      if (vecHigh.blob.size <= targetBytes) {
        return finalizeCompressionResult(file, vecHigh, `Target ≤ ${targetKB} KB · Vector Preserved`);
      }
      if (onProgress) onProgress(2, 5, `Tuning vector image compression…`);
      const vecTight = await compressPdfSurgicalVector(file, { quality: 0.58, maxImageDim: 1150, grayscale, stripMetadata });
      if (vecTight.blob.size <= targetBytes) {
        return finalizeCompressionResult(file, vecTight, `Target ≤ ${targetKB} KB · Vector Preserved`);
      }
      // Binary search adaptive raster DPI + quality to maximize sharpness under targetBytes
      const ladders = [
        { dpi: 150, q: 0.78 },
        { dpi: 132, q: 0.68 },
        { dpi: 116, q: 0.58 },
        { dpi: 96,  q: 0.50 },
        { dpi: 80,  q: 0.42 },
        { dpi: 72,  q: 0.32 }
      ];
      let best = vecTight;
      for (let i = 0; i < ladders.length; i++) {
        if (onProgress) onProgress(2 + i, 2 + ladders.length, `Solving target size (${ladders[i].dpi} DPI)…`);
        const cand = await compressPdfRaster(file, { dpi: ladders[i].dpi, quality: ladders[i].q, grayscale, stripMetadata });
        if (cand.blob.size < best.blob.size) best = cand;
        if (cand.blob.size <= targetBytes) {
          return finalizeCompressionResult(file, cand, `Target ≤ ${targetKB} KB · ${ladders[i].dpi} DPI`);
        }
      }
      return finalizeCompressionResult(file, best, `Closest to ${targetKB} KB`);
    }

    // Custom manual pass
    const customRes = options.preserveVector
      ? await compressPdfSurgicalVector(file, { quality, maxImageDim, grayscale, stripMetadata }, onProgress)
      : await compressPdfRaster(file, { dpi, quality, grayscale, stripMetadata }, onProgress);
    return finalizeCompressionResult(file, customRes, customRes.vectorPreserved ? 'Custom · Vector Preserved' : `Custom · ${dpi} DPI`);
  }

  function finalizeCompressionResult(originalFile, res, label) {
    const largerThanOriginal = res.blob.size >= originalFile.size;
    return {
      blob: largerThanOriginal ? originalFile : res.blob,
      rawBlob: res.blob,
      keptOriginal: largerThanOriginal,
      vectorPreserved: largerThanOriginal ? true : res.vectorPreserved,
      imagesOptimized: res.imagesOptimized || 0,
      label: largerThanOriginal ? 'Already Optimal (Kept Original)' : label
    };
  }

  /* ========================================================================
     MERGE, SPLIT, ORGANIZE, WATERMARK, PAGE NUMBERS, CROP, META, FLATTEN
     ======================================================================== */

  async function mergeFilesToPdf(items, options = {}, onProgress) {
    const {
      pageSize = 'fit', orientation = 'auto', margin = 0, jpegQuality = 0.92,
      stripMetadata = false, interleave = false, reverseSecond = false, nUp = 1
    } = options;
    const { PDFDocument, degrees } = getPdfLib();
    const merged = await PDFDocument.create();

    // Alternate & Mix mode (Sejda-inspired interleaving for duplex scans!)
    if (interleave && items.length >= 2 && items.every(it => it.type === 'pdf')) {
      const docs = [];
      for (let i = 0; i < items.length; i++) {
        const d = await PDFDocument.load(new Uint8Array(await items[i].file.arrayBuffer()), { ignoreEncryption: true });
        let idxs = d.getPageIndices();
        if (reverseSecond && i % 2 === 1) idxs = [...idxs].reverse();
        docs.push({ doc: d, idxs, rot: items[i].rotation || 0 });
      }
      const maxLen = Math.max(...docs.map(x => x.idxs.length));
      for (let p = 0; p < maxLen; p++) {
        if (onProgress) onProgress(p + 1, maxLen, `Interleaving page ${p + 1}/${maxLen}…`);
        if (p % 4 === 0) await yieldToUI();
        for (const d of docs) {
          if (p < d.idxs.length) {
            const [copied] = await merged.copyPages(d.doc, [d.idxs[p]]);
            if (d.rot) copied.setRotation(degrees(normalizeAngle((copied.getRotation().angle || 0) + d.rot)));
            merged.addPage(copied);
          }
        }
      }
      if (stripMetadata) clearDocMetadata(merged);
      return new Blob([await merged.save({ useObjectStreams: true })], { type: 'application/pdf' });
    }

    // N-up grid mode (Images to PDF: 2-up or 4-up sheets)
    if ((nUp === 2 || nUp === 4) && items.every(it => it.type !== 'pdf')) {
      const cols = nUp === 4 ? 2 : 1;
      const rows = 2;
      const [pw, ph] = resolveTargetPageSize(pageSize === 'fit' ? 'a4' : pageSize, orientation, 595.28, 841.89);
      const gap = Math.max(8, margin || 14);
      const cellW = (pw - gap * (cols + 1)) / cols;
      const cellH = (ph - gap * (rows + 1)) / rows;
      let page = null;
      for (let i = 0; i < items.length; i++) {
        if (onProgress) onProgress(i + 1, items.length, `Placing ${items[i].file.name}…`);
        await yieldToUI();
        const slot = i % nUp;
        if (slot === 0) page = merged.addPage([pw, ph]);
        const embedded = await embedImageBlobInPdf(merged, items[i].file, { rotateDeg: items[i].rotation || 0, jpegQuality, preserveTransparency: true });
        const col = slot % cols;
        const row = Math.floor(slot / cols);
        const boxX = gap + col * (cellW + gap);
        const boxY = ph - gap - (row + 1) * cellH - row * gap;
        const scale = Math.min(cellW / embedded.width, cellH / embedded.height);
        const dw = embedded.width * scale;
        const dh = embedded.height * scale;
        page.drawImage(embedded, { x: boxX + (cellW - dw) / 2, y: boxY + (cellH - dh) / 2, width: dw, height: dh });
      }
      if (stripMetadata) clearDocMetadata(merged);
      return new Blob([await merged.save({ useObjectStreams: true })], { type: 'application/pdf' });
    }

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (onProgress) onProgress(i + 1, items.length, `Merging ${item.file.name}…`);
      await yieldToUI();

      if (item.type === 'pdf') {
        const srcDoc = await PDFDocument.load(new Uint8Array(await item.file.arrayBuffer()), { ignoreEncryption: true });
        const pageIdxs = item.pageRange && item.pageRange.trim() && item.pageRange.trim().toLowerCase() !== 'all'
          ? parsePageRanges(item.pageRange, srcDoc.getPageCount())
          : srcDoc.getPageIndices();
        if (!pageIdxs.length) continue;
        if (pageSize === 'fit' && margin === 0) {
          const copied = await merged.copyPages(srcDoc, pageIdxs);
          copied.forEach(p => {
            if (item.rotation) p.setRotation(degrees(normalizeAngle((p.getRotation().angle || 0) + item.rotation)));
            merged.addPage(p);
          });
        } else {
          const targetPages = pageIdxs.map(idx => srcDoc.getPage(idx));
          const embeddedPages = await merged.embedPages(targetPages);
          for (const ep of embeddedPages) {
            const [pw, ph] = resolveTargetPageSize(pageSize, orientation, ep.width, ep.height);
            const page = merged.addPage([pw, ph]);
            drawEmbeddedFit(page, ep, pw, ph, margin, true);
          }
        }
      } else {
        const embedded = await embedImageBlobInPdf(merged, item.file, { rotateDeg: item.rotation || 0, jpegQuality, preserveTransparency: true });
        const [pw, ph] = resolveTargetPageSize(pageSize, orientation, embedded.width, embedded.height);
        const page = merged.addPage([pw, ph]);
        drawEmbeddedFit(page, embedded, pw, ph, margin, false);
      }
    }

    if (stripMetadata) clearDocMetadata(merged);
    const bytes = await merged.save({ useObjectStreams: true });
    return new Blob([bytes], { type: 'application/pdf' });
  }

  async function splitPdf(file, options = {}, onProgress) {
    const { PDFDocument } = getPdfLib();
    const { mode = 'ranges', ranges = '1', everyN = 1, selectedIndices = [], halfDirection = 'vertical', pageOrder = null } = options;
    const srcDoc = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()), { ignoreEncryption: true });
    const totalPages = srcDoc.getPageCount();
    const ordered = Array.isArray(pageOrder) && pageOrder.length
      ? pageOrder.filter(i => i >= 0 && i < totalPages)
      : Array.from({ length: totalPages }, (_, i) => i);
    const isReordered = ordered.length !== totalPages || ordered.some((p, i) => p !== i);

    // Sejda-inspired Split in Half (splits 2-page scanned spreads vertically or horizontally losslessly)
    if (mode === 'half') {
      const outDoc = await PDFDocument.create();
      for (let k = 0; k < ordered.length; k++) {
        const i = ordered[k];
        if (onProgress) onProgress(k + 1, ordered.length, `Splitting spread ${k + 1}/${ordered.length}…`);
        if (k % 4 === 0) await yieldToUI();
        const [p1, p2] = await outDoc.copyPages(srcDoc, [i, i]);
        const b = p1.getMediaBox();
        if (halfDirection === 'horizontal') {
          const halfH = b.height / 2;
          p1.setCropBox(b.x, b.y + halfH, b.width, halfH);
          p1.setMediaBox(b.x, b.y + halfH, b.width, halfH);
          p2.setCropBox(b.x, b.y, b.width, halfH);
          p2.setMediaBox(b.x, b.y, b.width, halfH);
        } else {
          const halfW = b.width / 2;
          p1.setCropBox(b.x, b.y, halfW, b.height);
          p1.setMediaBox(b.x, b.y, halfW, b.height);
          p2.setCropBox(b.x + halfW, b.y, halfW, b.height);
          p2.setMediaBox(b.x + halfW, b.y, halfW, b.height);
        }
        outDoc.addPage(p1);
        outDoc.addPage(p2);
      }
      const bytes = await outDoc.save({ useObjectStreams: true });
      return [{ label: `split_halves_${ordered.length * 2}p`, pageCount: ordered.length * 2, blob: new Blob([bytes], { type: 'application/pdf' }) }];
    }

    const formatGroupLabel = (indices, partIdx) => {
      if (indices.length === 1) return `page_${indices[0] + 1}`;
      const isContiguousAsc = indices.every((p, idx) => idx === 0 || p === indices[idx - 1] + 1);
      if (isContiguousAsc) return `part_${partIdx + 1}_p${indices[0] + 1}-${indices[indices.length - 1] + 1}`;
      const tag = indices.slice(0, 4).map(p => p + 1).join('_') + (indices.length > 4 ? '_etc' : '');
      return `part_${partIdx + 1}_p${tag}`;
    };

    let groups = [];
    if (mode === 'all') {
      const pad = String(ordered.length).length < 2 ? 2 : String(ordered.length).length;
      groups = ordered.map((pageIdx, slotIdx) => ({
        label: isReordered ? `${String(slotIdx + 1).padStart(pad, '0')}_page_${pageIdx + 1}` : `page_${pageIdx + 1}`,
        indices: [pageIdx]
      }));
    } else if (mode === 'every') {
      const n = Math.max(1, parseInt(everyN, 10) || 1);
      for (let i = 0; i < ordered.length; i += n) {
        const indices = ordered.slice(i, i + n);
        groups.push({ label: formatGroupLabel(indices, groups.length), indices });
      }
    } else if (mode === 'extract') {
      const clean = selectedIndices.filter(i => i >= 0 && i < totalPages);
      if (!clean.length) throw new Error('Enter at least one valid page.');
      groups = [{ label: `extracted_${clean.length}p`, indices: clean }];
    } else {
      const parsed = parsePageRanges(ranges, totalPages, { keepGroups: true });
      if (!parsed.length) throw new Error('Enter a valid range (e.g. 1-3, 5).');
      groups = parsed.map((g, idx) => ({
        label: formatGroupLabel(g, idx),
        indices: g
      }));
    }

    const results = [];
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i];
      if (onProgress) onProgress(i + 1, groups.length, `Creating ${g.label}…`);
      await yieldToUI();
      const outDoc = await PDFDocument.create();
      const copied = await outDoc.copyPages(srcDoc, g.indices);
      copied.forEach(p => outDoc.addPage(p));
      const bytes = await outDoc.save({ useObjectStreams: true });
      results.push({ label: g.label, pageCount: g.indices.length, blob: new Blob([bytes], { type: 'application/pdf' }) });
    }
    return results;
  }

  async function rebuildPdfFromPlan(file, plan, onProgress) {
    const { PDFDocument, degrees } = getPdfLib();
    if (!plan || !plan.length) throw new Error('Add at least one page.');
    const srcDoc = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()), { ignoreEncryption: true });
    const outDoc = await PDFDocument.create();
    const firstSize = srcDoc.getPageCount() > 0 ? srcDoc.getPage(0).getSize() : { width: 595.28, height: 841.89 };

    for (let i = 0; i < plan.length; i++) {
      const item = plan[i];
      if (onProgress) onProgress(i + 1, plan.length, `Page ${i + 1}/${plan.length}…`);
      if (i % 6 === 0) await yieldToUI();

      if (item.sourceIndex === null || item.sourceIndex === undefined) {
        const blank = outDoc.addPage([item.width || firstSize.width, item.height || firstSize.height]);
        if (item.rotationDelta) blank.setRotation(degrees(normalizeAngle(item.rotationDelta)));
      } else {
        const [copied] = await outDoc.copyPages(srcDoc, [item.sourceIndex]);
        copied.setRotation(degrees(normalizeAngle((copied.getRotation().angle || 0) + (item.rotationDelta || 0))));
        outDoc.addPage(copied);
      }
    }

    const bytes = await outDoc.save({ useObjectStreams: true });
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

  async function addWatermark(file, options = {}, onProgress) {
    const { PDFDocument, StandardFonts, rgb, degrees } = getPdfLib();
    const layers = Array.isArray(options.layers) ? options.layers : [options];
    const activeLayers = layers.filter(l => l && l.visible !== false);
    if (!activeLayers.length) throw new Error('Add at least one visible watermark layer.');

    const pdfDoc = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()), { ignoreEncryption: true });
    const pages = pdfDoc.getPages();

    const fontCache = {};
    const getFont = async (family = 'Helvetica', bold = true) => {
      const key = `${family}_${bold ? 'B' : 'R'}`;
      if (fontCache[key]) return fontCache[key];
      let std = StandardFonts.HelveticaBold;
      if (family === 'TimesRoman') std = bold ? StandardFonts.TimesRomanBold : StandardFonts.TimesRoman;
      else if (family === 'Courier') std = bold ? StandardFonts.CourierBold : StandardFonts.Courier;
      else std = bold ? StandardFonts.HelveticaBold : StandardFonts.Helvetica;
      fontCache[key] = await pdfDoc.embedFont(std);
      return fontCache[key];
    };

    // Pre-embed images & resolve page targets for every active layer
    const prepared = [];
    for (const layer of activeLayers) {
      const targets = new Set(parsePageRanges(layer.pageRange || 'all', pages.length));
      let embeddedImg = null;
      if (layer.kind === 'image') {
        if (layer.imageFile) {
          embeddedImg = await embedImageBlobInPdf(pdfDoc, layer.imageFile, { preserveTransparency: true });
        } else if (layer.imageDataUrl) {
          const blob = await (await fetch(layer.imageDataUrl)).blob();
          embeddedImg = await embedImageBlobInPdf(pdfDoc, blob, { preserveTransparency: true });
        }
      }
      const font = layer.kind === 'text' ? await getFont(layer.fontFamily || 'Helvetica', layer.bold !== false) : null;
      prepared.push({ layer, targets, embeddedImg, font });
    }

    for (let i = 0; i < pages.length; i++) {
      if (onProgress) onProgress(i + 1, pages.length, `Page ${i + 1}/${pages.length}…`);
      if (i % 5 === 0) await yieldToUI();
      const page = pages[i];
      const { width, height } = page.getSize();

      for (const { layer, targets, embeddedImg, font } of prepared) {
        if (!targets.has(i)) continue;
        const opacity = layer.opacity ?? 0.25;
        const rotation = layer.rotation ?? -45;
        const layout = layer.layout || 'center';

        if (layer.kind === 'image' && embeddedImg) {
          const iw = width * Math.max(0.05, Math.min(1, layer.imageScale ?? 0.35));
          const ih = iw * (embeddedImg.height / embeddedImg.width);
          if (layout === 'tile') {
            for (let x = 20; x < width; x += iw * 1.45) {
              for (let y = 20; y < height; y += ih * 1.55) {
                page.drawImage(embeddedImg, { x, y, width: iw, height: ih, opacity, rotate: degrees(rotation) });
              }
            }
          } else if (layout === 'custom') {
            const cx = (layer.posX ?? 0.5) * width;
            const cy = height - (layer.posY ?? 0.5) * height;
            const rad = (rotation * Math.PI) / 180;
            const x = cx - (iw / 2) * Math.cos(rad) + (ih / 2) * Math.sin(rad);
            const y = cy - (iw / 2) * Math.sin(rad) - (ih / 2) * Math.cos(rad);
            page.drawImage(embeddedImg, { x, y, width: iw, height: ih, opacity, rotate: degrees(rotation) });
          } else if (layout === 'center') {
            const rad = (rotation * Math.PI) / 180;
            const x = width / 2 - (iw / 2) * Math.cos(rad) + (ih / 2) * Math.sin(rad);
            const y = height / 2 - (iw / 2) * Math.sin(rad) - (ih / 2) * Math.cos(rad);
            page.drawImage(embeddedImg, { x, y, width: iw, height: ih, opacity, rotate: degrees(rotation) });
          } else {
            const pos = computeAnchor(layout, width, height, iw, ih, 32);
            page.drawImage(embeddedImg, { x: pos.x, y: pos.y, width: iw, height: ih, opacity, rotate: degrees(rotation) });
          }
        } else if (layer.kind !== 'image') {
          const txt = sanitizeWinAnsi(layer.text || '');
          if (!txt) continue;
          const fontSize = layer.fontSize || 48;
          const c = hexToRgb01(layer.color || '#ef4444');
          const tw = font.widthOfTextAtSize(txt, fontSize);
          const th = font.heightAtSize(fontSize);
          if (layout === 'tile') {
            for (let x = -40; x < width + 80; x += Math.max(160, tw + 80)) {
              for (let y = -40; y < height + 80; y += Math.max(120, th + 100)) {
                page.drawText(txt, { x, y, size: fontSize, font, color: rgb(c.r, c.g, c.b), opacity, rotate: degrees(rotation) });
              }
            }
          } else if (layout === 'custom') {
            const cx = (layer.posX ?? 0.5) * width;
            const cy = height - (layer.posY ?? 0.5) * height;
            const rad = (rotation * Math.PI) / 180;
            const x = cx - (tw / 2) * Math.cos(rad) + (th / 2) * Math.sin(rad);
            const y = cy - (tw / 2) * Math.sin(rad) - (th / 2) * Math.cos(rad);
            page.drawText(txt, { x, y, size: fontSize, font, color: rgb(c.r, c.g, c.b), opacity, rotate: degrees(rotation) });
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
    }
    return new Blob([await pdfDoc.save({ useObjectStreams: true })], { type: 'application/pdf' });
  }

  async function addPageNumbers(file, options = {}, onProgress) {
    const { PDFDocument, StandardFonts, rgb } = getPdfLib();
    const {
      position = 'bottom-center', format = 'page-of', startNumber = 1,
      startFromPage = 1, skipFirst = false, fontSize = 11, margin = 28, color = '#000000',
      prefix = '', facingPages = false, customTemplate = ''
    } = options;
    const pdfDoc = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()), { ignoreEncryption: true });
    const pages = pdfDoc.getPages();
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const c = hexToRgb01(color || '#000000');

    const parsedFrom = parseInt(startFromPage, 10);
    const firstPage = Math.max(1, skipFirst ? Math.max(2, parsedFrom || 2) : (Number.isFinite(parsedFrom) ? parsedFrom : 1));
    const parsedCounter = parseInt(startNumber, 10);
    const counterStart = Number.isFinite(parsedCounter) ? parsedCounter : 1;
    const numberedCount = Math.max(0, pages.length - (firstPage - 1));
    const totalDisplay = counterStart + Math.max(0, numberedCount - 1);

    const mirrorPosition = (pos) => {
      if (pos.endsWith('-left')) return pos.replace('-left', '-right');
      if (pos.endsWith('-right')) return pos.replace('-right', '-left');
      return pos;
    };

    for (let i = 0; i < pages.length; i++) {
      const pdfPageNo = i + 1;
      if (pdfPageNo < firstPage) continue;
      if (onProgress) onProgress(pdfPageNo, pages.length, `Page ${pdfPageNo}/${pages.length}…`);
      const num = (pdfPageNo - firstPage) + counterStart;
      let text = String(num);
      if (customTemplate && customTemplate.trim()) {
        text = sanitizeWinAnsi(customTemplate.replace(/\{n\}/g, String(num)).replace(/\{total\}/g, String(totalDisplay)).replace(/\{bates\}/g, String(num).padStart(4, '0')));
      } else if (format === 'bates') {
        text = String(num).padStart(4, '0');
      } else if (format === 'slash') {
        text = `${num} / ${totalDisplay}`;
      } else if (format === 'page') {
        text = `Page ${num}`;
      } else if (format === 'page-of') {
        text = `Page ${num} of ${totalDisplay}`;
      }
      if (prefix) text = `${sanitizeWinAnsi(prefix)}${text}`;

      const page = pages[i];
      const { width, height } = page.getSize();
      const effectivePos = (facingPages && pdfPageNo % 2 === 0) ? mirrorPosition(position) : position;
      const pos = computeAnchor(effectivePos, width, height, font.widthOfTextAtSize(text, fontSize), font.heightAtSize(fontSize), margin);
      page.drawText(text, { x: pos.x, y: pos.y, size: fontSize, font, color: rgb(c.r, c.g, c.b) });
    }
    return new Blob([await pdfDoc.save({ useObjectStreams: true })], { type: 'application/pdf' });
  }

  async function cropAndResizePdf(file, options = {}, onProgress) {
    const { PDFDocument } = getPdfLib();
    const { action = 'resize', pageSize = 'a4', orientation = 'auto', cropTop = 0, cropRight = 0, cropBottom = 0, cropLeft = 0, pageRange = 'all' } = options;
    const srcDoc = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()), { ignoreEncryption: true });
    const srcPages = srcDoc.getPages();
    const targets = new Set(parsePageRanges(pageRange, srcPages.length));

    if (action === 'crop') {
      for (let i = 0; i < srcPages.length; i++) {
        if (!targets.has(i)) continue;
        if (onProgress) onProgress(i + 1, srcPages.length, `Page ${i + 1}/${srcPages.length}…`);
        const p = srcPages[i];
        const box = p.getMediaBox();
        const newW = Math.max(36, box.width - cropLeft - cropRight);
        const newH = Math.max(36, box.height - cropBottom - cropTop);
        p.setCropBox(box.x + cropLeft, box.y + cropBottom, newW, newH);
        p.setMediaBox(box.x + cropLeft, box.y + cropBottom, newW, newH);
      }
      return new Blob([await srcDoc.save({ useObjectStreams: true })], { type: 'application/pdf' });
    }

    const outDoc = await PDFDocument.create();
    const embeddedPages = await outDoc.embedPages(srcPages);
    for (let i = 0; i < embeddedPages.length; i++) {
      if (onProgress) onProgress(i + 1, embeddedPages.length, `Page ${i + 1}/${embeddedPages.length}…`);
      const ep = embeddedPages[i];
      const [pw, ph] = targets.has(i) ? resolveTargetPageSize(pageSize, orientation, ep.width, ep.height) : [ep.width, ep.height];
      const page = outDoc.addPage([pw, ph]);
      drawEmbeddedFit(page, ep, pw, ph, 0, true);
    }
    return new Blob([await outDoc.save({ useObjectStreams: true })], { type: 'application/pdf' });
  }

  async function readMetadata(file) {
    const { PDFDocument } = getPdfLib();
    const doc = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()), { ignoreEncryption: true, updateMetadata: false });
    const firstSize = doc.getPageCount() > 0 ? doc.getPage(0).getSize() : { width: 0, height: 0 };
    return {
      pageCount: doc.getPageCount(),
      pageWidthPt: Math.round(firstSize.width),
      pageHeightPt: Math.round(firstSize.height),
      title: doc.getTitle() || '',
      author: doc.getAuthor() || '',
      subject: doc.getSubject() || '',
      keywords: (doc.getKeywords() || '').toString(),
      creator: doc.getCreator() || '',
      producer: doc.getProducer() || ''
    };
  }

  function clearDocMetadata(doc) {
    doc.setTitle(''); doc.setAuthor(''); doc.setSubject('');
    doc.setKeywords([]); doc.setCreator(''); doc.setProducer('');
  }

  async function updateMetadata(file, meta = {}, { stripAll = false } = {}) {
    const { PDFDocument } = getPdfLib();
    const doc = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()), { ignoreEncryption: true, updateMetadata: false });
    if (stripAll) {
      clearDocMetadata(doc);
    } else {
      doc.setTitle(meta.title || '');
      doc.setAuthor(meta.author || '');
      doc.setSubject(meta.subject || '');
      doc.setKeywords(String(meta.keywords || '').split(/[,;]+/).map(s => s.trim()).filter(Boolean));
      doc.setCreator(meta.creator || '');
      doc.setProducer(meta.producer || '');
    }
    return new Blob([await doc.save({ useObjectStreams: true })], { type: 'application/pdf' });
  }

  async function repairOrFlattenPdf(file, options = {}, onProgress) {
    const { mode = 'repair', dpi = 160, quality = 0.88, grayscale = false } = options;
    if (mode === 'raster-flatten' || grayscale) {
      return (await compressPdfRaster(file, { dpi, quality, grayscale, stripMetadata: false }, onProgress)).blob;
    }
    const { PDFDocument } = getPdfLib();
    const srcDoc = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()), { ignoreEncryption: true });
    if (onProgress) onProgress(1, 2, 'Flattening forms & rebuilding xref…');
    try { srcDoc.getForm().flatten(); } catch (_) {}
    const outDoc = await PDFDocument.create();
    const copied = await outDoc.copyPages(srcDoc, srcDoc.getPageIndices());
    copied.forEach(p => outDoc.addPage(p));
    if (onProgress) onProgress(2, 2, 'Saving…');
    return new Blob([await outDoc.save({ useObjectStreams: true })], { type: 'application/pdf' });
  }

  async function pdfToImages(file, options = {}, onProgress) {
    const { format = 'png', dpi = 150, quality = 0.92, pageRange = 'all', background = '#FFFFFF', stitchLong = false } = options;
    const pdfDoc = await loadPdfJsDoc(file);
    const indices = parsePageRanges(pageRange, pdfDoc.numPages);
    if (!indices.length) throw new Error('No pages matched range.');

    const scale = Math.max(0.5, dpi / 72);
    const mime = `image/${format === 'jpg' ? 'jpeg' : format}`;
    const ext = format === 'jpeg' ? 'jpg' : format;

    if (stitchLong && indices.length > 1) {
      const canvases = [];
      let totalH = 0, maxW = 0;
      const gap = 12;
      for (let i = 0; i < indices.length; i++) {
        const pageNum = indices[i] + 1;
        if (onProgress) onProgress(i + 1, indices.length + 1, `Rendering page ${pageNum}…`);
        await yieldToUI();
        const { canvas } = await renderPdfPageToCanvas(pdfDoc, pageNum, { scale, background });
        canvases.push(canvas);
        maxW = Math.max(maxW, canvas.width);
        totalH += canvas.height + (i > 0 ? gap : 0);
      }
      // Keep within browser canvas height limit (16384px)
      const ratio = totalH > 16000 ? 16000 / totalH : 1;
      const stitched = document.createElement('canvas');
      stitched.width = Math.max(1, Math.round(maxW * ratio));
      stitched.height = Math.max(1, Math.round(totalH * ratio));
      const sctx = stitched.getContext('2d');
      sctx.fillStyle = background === 'transparent' ? '#FFFFFF' : background;
      sctx.fillRect(0, 0, stitched.width, stitched.height);
      let curY = 0;
      for (const c of canvases) {
        const dw = Math.round(c.width * ratio);
        const dh = Math.round(c.height * ratio);
        sctx.drawImage(c, Math.round((stitched.width - dw) / 2), curY, dw, dh);
        curY += dh + Math.round(gap * ratio);
      }
      if (onProgress) onProgress(indices.length + 1, indices.length + 1, 'Encoding stitched image…');
      const blob = await new Promise((resolve, reject) => {
        stitched.toBlob(b => b ? resolve(b) : reject(new Error('Long image encoding failed.')), mime, quality);
      });
      await pdfDoc.destroy?.();
      return [{ pageNumber: 1, ext, blob, stitchedPages: indices.length }];
    }

    const outputs = [];
    for (let i = 0; i < indices.length; i++) {
      const pageNum = indices[i] + 1;
      if (onProgress) onProgress(i + 1, indices.length, `Page ${pageNum} · ${dpi} DPI…`);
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

  /* Some fonts (common with Nepali text) don't say which letter a glyph is, and PDF.js
     then returns control characters. Those are illegal inside a .docx and make Word refuse
     the file, so show each unreadable glyph as a visible box instead. */
  const UNREADABLE_MARK = '\u25A1';
  function cleanPdfText(str) {
    return String(str || '')
      .replace(/[\t\n\r]/g, ' ')
      .replace(/[\u0000-\u001F\u007F-\u009F\uFFFD\uFFFE\uFFFF]/g, UNREADABLE_MARK)
      .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/g, `$1${UNREADABLE_MARK}`);
  }
  const countUnreadable = (str) => String(str || '').split(UNREADABLE_MARK).length - 1;

  /* PDF.js reports some joined Nepali letters (न् in न्य) as zero-width and then adds a space
     that is not in the document. Drops those spaces; items must still be in document order. */
  function dropFalseGaps(items) {
    return items.filter((it, i) => {
      const prev = items[i - 1];
      return !(prev && !prev.width && !String(it.str).trim() && /[\u0900-\u097F]/.test(prev.str));
    });
  }

  async function extractTextFromPdf(file, options = {}, onProgress) {
    const { pageRange = 'all' } = options;
    const pdfDoc = await loadPdfJsDoc(file);
    const indices = parsePageRanges(pageRange, pdfDoc.numPages);
    const pagesData = [];

    for (let i = 0; i < indices.length; i++) {
      const pageNum = indices[i] + 1;
      if (onProgress) onProgress(i + 1, indices.length, `Page ${pageNum}…`);
      if (i % 4 === 0) await yieldToUI();

      const page = await pdfDoc.getPage(pageNum);
      const tc = await page.getTextContent();
      const items = dropFalseGaps(tc.items.filter(it => typeof it.str === 'string' && it.str.length > 0))
        .map(it => ({
          str: cleanPdfText(it.str),
          x: it.transform[4],
          w: it.width || 0,
          y: Math.round(it.transform[5]),
          h: Math.abs(it.transform[3]) || Math.abs(it.height) || 10
        }));

      items.sort((a, b) => (b.y - a.y) || (a.x - b.x));
      const lines = [];
      for (const it of items) {
        const prev = lines[lines.length - 1];
        if (prev && Math.abs(prev.y - it.y) <= Math.max(4, it.h * 0.45)) prev.items.push(it);
        else lines.push({ y: it.y, h: it.h, items: [it] });
      }
      const textLines = lines.map(line => {
        line.items.sort((a, b) => a.x - b.x);
        // Pieces that touch belong to one word (Nepali words often arrive letter by letter)
        return line.items.map((it, k) => {
          const prev = line.items[k - 1];
          const touching = prev && it.x - (prev.x + prev.w) <= (prev.w ? it.h * 0.17 : it.h);
          return (touching || !prev ? '' : ' ') + it.str;
        }).join('').replace(/\s+/g, ' ').trim();
      }).filter(Boolean);

      const text = textLines.join('\n');
      pagesData.push({ pageNumber: pageNum, lines: textLines, text, unreadableCount: countUnreadable(text) });
    }
    await pdfDoc.destroy?.();
    return pagesData;
  }

  function formatExtractedPages(pagesData, format = 'txt') {
    if (format === 'json') return { ext: 'json', mime: 'application/json', content: JSON.stringify({ pageCount: pagesData.length, pages: pagesData }, null, 2) };
    if (format === 'csv') {
      const rows = ['page,line,text'];
      pagesData.forEach(p => p.lines.forEach((l, idx) => rows.push(`${p.pageNumber},${idx + 1},"${l.replace(/"/g, '""')}"`)));
      return { ext: 'csv', mime: 'text/csv', content: rows.join('\n') };
    }
    if (format === 'md') return { ext: 'md', mime: 'text/markdown', content: pagesData.map(p => `## Page ${p.pageNumber}\n\n${p.lines.join('\n\n')}`).join('\n\n---\n\n') };
    return { ext: 'txt', mime: 'text/plain', content: pagesData.map(p => `===== Page ${p.pageNumber} =====\n${p.text}`).join('\n\n') };
  }

  /* ------------------------------------------------------------------------
     Structured PDF Layout Extractor (Tables, Borders, Shading, Styles, Math)
     Powers both live rich preview and layout-preserving PDF -> DOCX export.
     ------------------------------------------------------------------------ */
  function rgb01ToHex(r, g, b) {
    const clamp = (v) => Math.max(0, Math.min(255, Math.round((v > 1 ? v : v * 255))));
    return [clamp(r), clamp(g), clamp(b)].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  function parseOpColor(args) {
    if (!args || !args.length) return null;
    if (typeof args[0] === 'string') {
      const s = args[0].trim();
      if (s.startsWith('#')) {
        const raw = s.slice(1);
        return (raw.length === 3 ? raw.split('').map(c => c + c).join('') : raw.slice(0, 6)).toUpperCase();
      }
      const m = s.match(/(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
      if (m) return rgb01ToHex(parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10));
      return null;
    }
    if (args.length >= 3 && typeof args[0] === 'number') {
      return rgb01ToHex(args[0], args[1], args[2]);
    }
    return null;
  }

  function mulMat2d(m1, m2) {
    return [
      m1[0] * m2[0] + m1[2] * m2[1],
      m1[1] * m2[0] + m1[3] * m2[1],
      m1[0] * m2[2] + m1[2] * m2[3],
      m1[1] * m2[2] + m1[3] * m2[3],
      m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
      m1[1] * m2[4] + m1[3] * m2[5] + m1[5]
    ];
  }

  function applyMatPt(m, x, y) {
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  }

  function extractVectorPrimitives(opList, pdfjsLib, pageW, pageH, baseMatrix) {
    const OPS = pdfjsLib.OPS || {};
    const hLines = [];
    const vLines = [];
    const fills = [];
    const shortBars = []; // rules too short for a table, e.g. the bar of a small fraction
    let imageArea = 0;
    const stack = [];
    let ctm = baseMatrix.slice(); // maps PDF units straight to upright, top-down page units
    let fillHex = '000000';
    let strokeHex = '000000';
    let curPath = [];
    let curPt = [0, 0];

    const toTopDown = (x, y) => applyMatPt(ctm, x, y);

    const pushSeg = (x1, y1, x2, y2, color) => {
      const dx = Math.abs(x2 - x1);
      const dy = Math.abs(y2 - y1);
      if (dy <= 2.5 && dx >= 14) {
        hLines.push({ y: (y1 + y2) / 2, x1: Math.min(x1, x2), x2: Math.max(x1, x2), color });
      } else if (dy <= 1 && dx >= 4) {
        shortBars.push({ y: (y1 + y2) / 2, x1: Math.min(x1, x2), x2: Math.max(x1, x2) });
      } else if (dx <= 2.5 && dy >= 12) {
        vLines.push({ x: (x1 + x2) / 2, y1: Math.min(y1, y2), y2: Math.max(y1, y2), color });
      }
    };

    const addRect = (rx, ry, rw, rh, doStroke, doFill) => {
      const p1 = toTopDown(rx, ry);
      const p2 = toTopDown(rx + rw, ry + rh);
      const x1 = Math.min(p1[0], p2[0]);
      const x2 = Math.max(p1[0], p2[0]);
      const y1 = Math.min(p1[1], p2[1]);
      const y2 = Math.max(p1[1], p2[1]);
      const w = x2 - x1;
      const h = y2 - y1;
      if (w < 0.5 && h < 0.5) return;

      if (doFill && h <= 1.5 && w >= 4 && w < 14) {
        shortBars.push({ y: (y1 + y2) / 2, x1, x2 });
        return;
      }
      // Thin filled rectangles are often drawn as table rules/borders
      if (doFill && h <= 3.5 && w >= 14) {
        hLines.push({ y: (y1 + y2) / 2, x1, x2, color: fillHex });
        return;
      }
      if (doFill && w <= 3.5 && h >= 12) {
        vLines.push({ x: (x1 + x2) / 2, y1, y2, color: fillHex });
        return;
      }
      if (doFill && w >= 18 && h >= 9 && fillHex !== 'FFFFFF' && w < pageW * 0.98 && h < pageH * 0.95) {
        fills.push({ x1, y1, x2, y2, hex: fillHex });
      }
      if (doStroke && w >= 14 && h >= 10) {
        hLines.push({ y: y1, x1, x2, color: strokeHex });
        hLines.push({ y: y2, x1, x2, color: strokeHex });
        vLines.push({ x: x1, y1, y2, color: strokeHex });
        vLines.push({ x: x2, y1, y2, color: strokeHex });
      }
    };

    const flushPath = (doStroke, doFill) => {
      for (const cmd of curPath) {
        if (cmd.kind === 'rect') {
          addRect(cmd.x, cmd.y, cmd.w, cmd.h, doStroke, doFill);
        } else if (cmd.kind === 'seg' && doStroke) {
          pushSeg(cmd.x1, cmd.y1, cmd.x2, cmd.y2, strokeHex);
        }
      }
      curPath = [];
    };

    const fns = opList.fnArray || [];
    const argsArr = opList.argsArray || [];
    for (let i = 0; i < fns.length; i++) {
      const fn = fns[i];
      const args = argsArr[i];
      if (fn === OPS.save) {
        stack.push({ ctm: ctm.slice(), fillHex, strokeHex });
      } else if (fn === OPS.restore) {
        const prev = stack.pop();
        if (prev) { ctm = prev.ctm; fillHex = prev.fillHex; strokeHex = prev.strokeHex; }
      } else if (fn === OPS.transform && args && args.length >= 6) {
        ctm = mulMat2d(ctm, args);
      } else if (fn === OPS.setFillRGBColor) {
        const hx = parseOpColor(args);
        if (hx) fillHex = hx;
      } else if (fn === OPS.setFillGray && args && args.length >= 1) {
        fillHex = rgb01ToHex(args[0], args[0], args[0]);
      } else if (fn === OPS.setFillCMYKColor && args && args.length >= 4) {
        const [c, m, y, k] = args;
        fillHex = rgb01ToHex((1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k));
      } else if (fn === OPS.setStrokeRGBColor) {
        const hx = parseOpColor(args);
        if (hx) strokeHex = hx;
      } else if (fn === OPS.setStrokeGray && args && args.length >= 1) {
        strokeHex = rgb01ToHex(args[0], args[0], args[0]);
      } else if (fn === OPS.constructPath && args && args.length >= 2) {
        const subOps = args[0] || [];
        const coords = args[1] || [];
        let ci = 0;
        let startPt = [0, 0];
        for (let s = 0; s < subOps.length; s++) {
          const op = subOps[s];
          if (op === OPS.moveTo) {
            curPt = toTopDown(coords[ci], coords[ci + 1]);
            startPt = curPt;
            ci += 2;
          } else if (op === OPS.lineTo) {
            const np = toTopDown(coords[ci], coords[ci + 1]);
            curPath.push({ kind: 'seg', x1: curPt[0], y1: curPt[1], x2: np[0], y2: np[1] });
            curPt = np;
            ci += 2;
          } else if (op === OPS.curveTo) {
            curPt = toTopDown(coords[ci + 4], coords[ci + 5]);
            ci += 6;
          } else if (op === OPS.curveTo2 || op === OPS.curveTo3) {
            curPt = toTopDown(coords[ci + 2], coords[ci + 3]);
            ci += 4;
          } else if (op === OPS.closePath) {
            curPath.push({ kind: 'seg', x1: curPt[0], y1: curPt[1], x2: startPt[0], y2: startPt[1] });
            curPt = startPt;
          } else if (op === OPS.rectangle) {
            curPath.push({ kind: 'rect', x: coords[ci], y: coords[ci + 1], w: coords[ci + 2], h: coords[ci + 3] });
            ci += 4;
          }
        }
      } else if (fn === OPS.stroke || fn === OPS.closeStroke) {
        flushPath(true, false);
      } else if (fn === OPS.fill || fn === OPS.eoFill) {
        flushPath(false, true);
      } else if (fn === OPS.fillStroke || fn === OPS.eoFillStroke || fn === OPS.closeFillStroke || fn === OPS.closeEOFillStroke) {
        flushPath(true, true);
      } else if (fn === OPS.endPath) {
        curPath = [];
      } else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintImageMaskXObject) {
        // Images are painted into the unit square of the current matrix
        const a = toTopDown(0, 0), b = toTopDown(1, 1);
        const w = Math.min(pageW, Math.max(a[0], b[0])) - Math.max(0, Math.min(a[0], b[0]));
        const h = Math.min(pageH, Math.max(a[1], b[1])) - Math.max(0, Math.min(a[1], b[1]));
        if (w > 0 && h > 0) imageArea += w * h;
      }
    }

    return { hLines, vLines, fills, shortBars, imageShare: imageArea / Math.max(1, pageW * pageH) };
  }

  function merge1DSegments(segs, axis) {
    // axis === 'h' -> cluster by y, merge [x1,x2]; axis === 'v' -> cluster by x, merge [y1,y2]
    const posKey = axis === 'h' ? 'y' : 'x';
    const aKey = axis === 'h' ? 'x1' : 'y1';
    const bKey = axis === 'h' ? 'x2' : 'y2';
    const sorted = segs.slice().sort((a, b) => a[posKey] - b[posKey] || a[aKey] - b[aKey]);
    const clusters = [];
    for (const s of sorted) {
      const last = clusters[clusters.length - 1];
      if (last && Math.abs(last.pos - s[posKey]) <= 3.5) {
        last.segs.push(s);
        last.pos = (last.pos * (last.segs.length - 1) + s[posKey]) / last.segs.length;
      } else {
        clusters.push({ pos: s[posKey], segs: [s] });
      }
    }
    const merged = [];
    for (const cl of clusters) {
      cl.segs.sort((a, b) => a[aKey] - b[aKey]);
      let cur = { pos: cl.pos, a: cl.segs[0][aKey], b: cl.segs[0][bKey] };
      for (let i = 1; i < cl.segs.length; i++) {
        const s = cl.segs[i];
        if (s[aKey] <= cur.b + 5) {
          cur.b = Math.max(cur.b, s[bKey]);
        } else {
          merged.push(axis === 'h' ? { y: cur.pos, x1: cur.a, x2: cur.b } : { x: cur.pos, y1: cur.a, y2: cur.b });
          cur = { pos: cl.pos, a: s[aKey], b: s[bKey] };
        }
      }
      merged.push(axis === 'h' ? { y: cur.pos, x1: cur.a, x2: cur.b } : { x: cur.pos, y1: cur.a, y2: cur.b });
    }
    return merged;
  }

  function detectBorderedTables(rawH, rawV, fills, pageW) {
    const hLines = merge1DSegments(rawH, 'h').filter(l => (l.x2 - l.x1) >= 40);
    const vLines = merge1DSegments(rawV, 'v').filter(l => (l.y2 - l.y1) >= 24);
    if (hLines.length < 2 || vLines.length < 2) return [];

    const tol = 5;
    const intersects = (h, v) =>
      v.x >= h.x1 - tol && v.x <= h.x2 + tol && h.y >= v.y1 - tol && h.y <= v.y2 + tol;

    // Connected components of intersecting H and V lines -> individual tables
    const hVisited = new Array(hLines.length).fill(false);
    const vVisited = new Array(vLines.length).fill(false);
    const tables = [];

    for (let hi = 0; hi < hLines.length; hi++) {
      if (hVisited[hi]) continue;
      const compH = [];
      const compV = [];
      const q = [{ type: 'h', idx: hi }];
      hVisited[hi] = true;

      while (q.length) {
        const cur = q.shift();
        if (cur.type === 'h') {
          const h = hLines[cur.idx];
          compH.push(h);
          for (let vi = 0; vi < vLines.length; vi++) {
            if (!vVisited[vi] && intersects(h, vLines[vi])) {
              vVisited[vi] = true;
              q.push({ type: 'v', idx: vi });
            }
          }
        } else {
          const v = vLines[cur.idx];
          compV.push(v);
          for (let hj = 0; hj < hLines.length; hj++) {
            if (!hVisited[hj] && intersects(hLines[hj], v)) {
              hVisited[hj] = true;
              q.push({ type: 'h', idx: hj });
            }
          }
        }
      }

      if (compH.length < 2 || compV.length < 2) continue;

      const clusterCoords = (vals, eps = 5) => {
        const s = vals.slice().sort((a, b) => a - b);
        const out = [];
        for (const v of s) {
          if (!out.length || Math.abs(out[out.length - 1] - v) > eps) out.push(v);
          else out[out.length - 1] = (out[out.length - 1] + v) / 2;
        }
        return out;
      };

      const x1 = Math.min(...compV.map(v => v.x), ...compH.map(h => h.x1));
      const x2 = Math.max(...compV.map(v => v.x), ...compH.map(h => h.x2));
      const y1 = Math.min(...compH.map(h => h.y), ...compV.map(v => v.y1));
      const y2 = Math.max(...compH.map(h => h.y), ...compV.map(v => v.y2));
      const tableW = x2 - x1;
      const tableH = y2 - y1;
      if (tableW < 80 || tableH < 24) continue;

      // Keep only table-spanning or grid-forming row & column lines (ignore tiny fraction bars inside cells!)
      const gridH = compH.filter(h => (h.x2 - h.x1) >= tableW * 0.45);
      const gridV = compV.filter(v => (v.y2 - v.y1) >= Math.min(24, tableH * 0.25));
      const rowYs = clusterCoords([y1, y2, ...gridH.map(h => h.y)], 5);
      const colXs = clusterCoords([x1, x2, ...gridV.map(v => v.x)], 5);
      if (rowYs.length < 3 || colXs.length < 3) continue; // at least 2 rows x 2 cols

      const numRows = rowYs.length - 1;
      const numCols = colXs.length - 1;

      const hasVBorder = (colIdx, ry1, ry2) => {
        const cx = colXs[colIdx];
        const midY = (ry1 + ry2) / 2;
        return compV.some(v => Math.abs(v.x - cx) <= 5 && v.y1 <= midY + 4 && v.y2 >= midY - 4);
      };

      const rows = [];
      for (let r = 0; r < numRows; r++) {
        const ry1 = rowYs[r], ry2 = rowYs[r + 1];
        const cells = [];
        let c = 0;
        while (c < numCols) {
          let span = 1;
          while (c + span < numCols && !hasVBorder(c + span, ry1, ry2)) span++;
          const cx1 = colXs[c], cx2 = colXs[c + span];
          const midX = (cx1 + cx2) / 2;
          const midY = (ry1 + ry2) / 2;
          const bg = fills.find(f => f.x1 <= midX && f.x2 >= midX && f.y1 <= midY && f.y2 >= midY);
          // Count short horizontal bars strictly inside this cell (strong signal for stacked math fractions)
          const innerBars = rawH.filter(h =>
            h.y > ry1 + 3 && h.y < ry2 - 3 &&
            h.x1 >= cx1 - 2 && h.x2 <= cx2 + 2 &&
            (h.x2 - h.x1) < (cx2 - cx1) * 0.88 &&
            (h.x2 - h.x1) >= 8
          ).length;

          cells.push({
            col: c,
            colSpan: span,
            x1: cx1, y1: ry1, x2: cx2, y2: ry2,
            bgHex: bg ? bg.hex : null,
            innerBars,
            items: []
          });
          c += span;
        }
        rows.push({ y1: ry1, y2: ry2, cells });
      }

      // Cells merged downwards: no rule is drawn between two stacked cells of the same width
      const hasHBorder = (y, cx1, cx2) => {
        const midX = (cx1 + cx2) / 2;
        return compH.some(h => Math.abs(h.y - y) <= 5 && h.x1 <= midX && h.x2 >= midX);
      };
      for (let r = 0; r < rows.length; r++) {
        for (const cell of rows[r].cells) {
          cell.rowSpan = 1;
          for (let n = r + 1; n < rows.length; n++) {
            const below = rows[n].cells.find(c => c.col === cell.col && c.colSpan === cell.colSpan);
            if (!below || hasHBorder(rows[n].y1, cell.x1, cell.x2)) break;
            rows[n].cells.splice(rows[n].cells.indexOf(below), 1);
            cell.rowSpan++;
            cell.y2 = rows[n].y2;
            cell.innerBars += below.innerBars;
            cell.bgHex = cell.bgHex || below.bgHex;
          }
        }
      }
      // A row swallowed whole by the cells above it is not a row of its own
      for (let r = rows.length - 1; r > 0; r--) {
        if (rows[r].cells.length) continue;
        for (let up = 0; up < r; up++) {
          for (const cell of rows[up].cells) if (up + cell.rowSpan > r) cell.rowSpan--;
        }
        rows[r - 1].y2 = rows[r].y2;
        rows.splice(r, 1);
      }

      tables.push({
        type: 'table',
        x1, y1, x2, y2,
        colXs,
        colWidthsPct: Array.from({ length: numCols }, (_, i) => Math.max(5, Math.round(((colXs[i + 1] - colXs[i]) / tableW) * 100))),
        rows
      });
    }

    return tables.sort((a, b) => a.y1 - b.y1);
  }

  function groupItemsIntoStyledLines(items) {
    if (!items.length) return [];
    const sorted = items.slice().sort((a, b) => a.y - b.y || a.x - b.x);
    const lines = [];
    for (const it of sorted) {
      const prev = lines[lines.length - 1];
      if (prev && Math.abs(prev.y - it.y) <= Math.max(3.5, Math.min(prev.fontSize, it.fontSize) * 0.48)) {
        prev.items.push(it);
        prev.y = (prev.y * (prev.items.length - 1) + it.y) / prev.items.length;
        prev.maxSize = Math.max(prev.maxSize, it.fontSize);
      } else {
        lines.push({ y: it.y, fontSize: it.fontSize, maxSize: it.fontSize, items: [it] });
      }
    }

    return lines.map(line => {
      line.items.sort((a, b) => a.x - b.x);
      const runs = [];
      let prevRight = null;
      for (const it of line.items) {
        const text = it.str;
        if (!text) continue;
        const needSpace = prevRight !== null &&
          (it.x - prevRight) > Math.max(1.5, it.fontSize * 0.17) &&
          !text.startsWith(' ') &&
          !(runs.length && runs[runs.length - 1].text.endsWith(' '));
        const chunk = (needSpace ? ' ' : '') + text;
        const last = runs[runs.length - 1];
        if (last && last.bold === it.bold && last.italic === it.italic && Math.abs(last.fontSize - it.fontSize) < 0.8 && last.color === it.color) {
          last.text += chunk;
        } else {
          runs.push({ text: chunk, bold: it.bold, italic: it.italic, fontSize: it.fontSize, color: it.color });
        }
        prevRight = Math.max(prevRight ?? 0, it.x + it.w);
      }
      const x1 = Math.min(...line.items.map(it => it.x));
      const x2 = Math.max(...line.items.map(it => it.x + it.w));
      const plain = runs.map(r => r.text).join('').replace(/\s+/g, ' ').trim();
      const allBold = runs.length > 0 && runs.every(r => !r.text.trim() || r.bold);
      return { y: line.y, x1, x2, fontSize: line.maxSize, allBold, runs, text: plain };
    }).filter(l => l.text.length > 0);
  }

  function detectComplexFormulaCell(cell) {
    if (!cell.items.length) return false;
    const joined = cell.items.map(it => it.str).join('');
    const hasMathSym = /[∑∫√±×÷≤≥≠∞σμΔ¯∂∏∈∉⊂⊃∪∩]/.test(joined);
    if (cell.innerBars >= 1 && cell.items.length >= 2) return true;
    // Detect stacked fraction / radical / multi-level subscript layout via tight overlapping Y levels
    if (hasMathSym && cell.items.length >= 3) {
      const ys = cell.items.map(it => Math.round(it.y / 3) * 3);
      const uniqueYs = new Set(ys).size;
      if (uniqueYs >= 2) return true;
    }
    return false;
  }

  /* Formulas in running text: a short bar with text sitting just above and just below it is a
     fraction. Returns the area of each one, grown over the symbols that belong to it. */
  function findFormulaRegions(bars, items, pageW) {
    const visible = items.filter(it => it.str.trim());
    const box = it => ({ x1: it.x, x2: it.x + it.w, y1: it.y - it.fontSize * 0.95, y2: it.y + it.fontSize * 0.3 });
    const regions = [];
    for (const bar of bars) {
      if (bar.x2 - bar.x1 > pageW * 0.6) continue;
      const inside = it => it.x >= bar.x1 - 3 && it.x + it.w <= bar.x2 + 3;
      // An underline hugs its text (gap under ~0.2em); a numerator sits clear of the bar
      const above = visible.filter(it => inside(it) && bar.y - it.y >= it.fontSize * 0.2 && bar.y - it.y <= it.fontSize * 1.1);
      const below = visible.filter(it => inside(it) && it.y - bar.y >= it.fontSize * 0.6 && it.y - bar.y <= it.fontSize * 1.5);
      if (!above.length || !below.length) continue;

      const reg = { x1: bar.x1, x2: bar.x2, y1: bar.y - 1, y2: bar.y + 1, items: new Set() };
      const take = it => {
        const b = box(it);
        reg.items.add(it);
        reg.x1 = Math.min(reg.x1, b.x1); reg.x2 = Math.max(reg.x2, b.x2);
        reg.y1 = Math.min(reg.y1, b.y1); reg.y2 = Math.max(reg.y2, b.y2);
      };
      [...above, ...below].forEach(take);
      for (let grew = true; grew;) {
        grew = false;
        for (const it of visible) {
          if (reg.items.has(it)) continue;
          const b = box(it);
          const midY = (b.y1 + b.y2) / 2;
          if (midY > reg.y1 && midY < reg.y2 && b.x1 <= reg.x2 + it.fontSize * 1.5 && b.x2 >= reg.x1 - it.fontSize * 1.5) {
            take(it);
            grew = true;
          }
        }
      }
      regions.push(reg);
    }

    // Two fractions in one equation give two overlapping areas; keep one
    regions.sort((a, b) => a.y1 - b.y1);
    const merged = [];
    for (const reg of regions) {
      const hit = merged.find(m => reg.x1 <= m.x2 && reg.x2 >= m.x1 && reg.y1 <= m.y2 && reg.y2 >= m.y1);
      if (!hit) { merged.push(reg); continue; }
      hit.x1 = Math.min(hit.x1, reg.x1); hit.x2 = Math.max(hit.x2, reg.x2);
      hit.y1 = Math.min(hit.y1, reg.y1); hit.y2 = Math.max(hit.y2, reg.y2);
      reg.items.forEach(it => hit.items.add(it));
    }
    return merged;
  }

  /* Rotation that makes most of the text on a page read left to right. */
  function uprightRotation(page, textItems, pdfjsLib) {
    const vp = page.getViewport({ scale: 1 });
    const votes = [0, 0, 0, 0];
    for (const it of textItems) {
      if (typeof it.str !== 'string' || !it.str.trim()) continue;
      const m = pdfjsLib.Util.transform(vp.transform, it.transform);
      const quarter = Math.round(Math.atan2(m[1], m[0]) / (Math.PI / 2));
      votes[(quarter + 4) % 4] += it.str.length;
    }
    return normalizeAngle(-90 * votes.indexOf(Math.max(...votes)));
  }

  async function canvasToImage(canvas, type, quality) {
    const blob = await new Promise(res => canvas.toBlob(res, type, quality));
    if (!blob) throw new Error('Could not create a page picture.');
    return { bytes: new Uint8Array(await blob.arrayBuffer()), dataUrl: canvas.toDataURL(type, quality) };
  }

  async function extractStructuredPdfPages(file, options = {}, onProgress) {
    const { pageRange = 'all', mode = 'layout' } = options; // 'layout' | 'hybrid' | 'text'
    const pdfjsLib = getPdfJs();
    const pdfDoc = await loadPdfJsDoc(file);
    const indices = parsePageRanges(pageRange, pdfDoc.numPages);
    const pagesData = [];

    for (let i = 0; i < indices.length; i++) {
      const pageNum = indices[i] + 1;
      if (onProgress) onProgress(i + 1, indices.length, `Analyzing page ${pageNum}/${indices.length}…`);
      if (i % 2 === 0) await yieldToUI();

      const page = await pdfDoc.getPage(pageNum);
      const tc = await page.getTextContent();
      const textLength = tc.items.reduce((s, it) => s + (it.str || '').trim().length, 0);
      // Plain text needs the drawing commands only to tell a scan from a blank page
      const opList = mode === 'text' && textLength >= 25 ? { fnArray: [], argsArray: [] } : await page.getOperatorList();
      const extraRotation = uprightRotation(page, tc.items, pdfjsLib);
      const vp = page.getViewport({ scale: 1.0, rotation: normalizeAngle((page.rotate || 0) + extraRotation) });
      const pageW = vp.width;
      const pageH = vp.height;
      const renderPage = async (scale) => (await renderPdfPageToCanvas(pdfDoc, pageNum, { scale, rotation: extraRotation, background: '#FFFFFF' })).canvas;

      // Build rich text items with real embedded font bold/italic detection
      const rawItems = [];
      for (const it of dropFalseGaps(tc.items.filter(t => typeof t.str === 'string' && t.str.length))) {
        const m = pdfjsLib.Util.transform(vp.transform, it.transform);
        const tx = m[4];
        const ty = m[5];
        const fontSize = Math.hypot(m[2], m[3]) || Math.abs(it.height) || 10;
        const w = Math.abs(it.width) || (it.str.length * fontSize * 0.5);
        let realFontName = it.fontName || '';
        try {
          const fObj = page.commonObjs?.get(it.fontName);
          if (fObj?.name) realFontName += ' ' + fObj.name;
        } catch (_) {}
        const styleFam = tc.styles?.[it.fontName]?.fontFamily || '';
        const fontTag = `${realFontName} ${styleFam}`;
        const bold = /bold|black|heavy|demi|semi|medi|cmbx|bx\d|\bbd\b/i.test(fontTag);
        const italic = /italic|oblique|slant|cmmi|cmti|\bit\b/i.test(fontTag);
        rawItems.push({ str: cleanPdfText(it.str), x: tx, y: ty, w, fontSize, bold, italic, color: null });
      }

      const { hLines, vLines, fills, shortBars, imageShare } = extractVectorPrimitives(opList, pdfjsLib, pageW, pageH, vp.transform);
      const unreadableCount = rawItems.reduce((s, it) => s + countUnreadable(it.str), 0);
      // A scan is a picture with no text behind it, or only a stray stamp or page number
      const isScan = imageShare > 0 && (textLength === 0 || (imageShare >= 0.6 && textLength < 25));

      if (isScan && mode === 'hybrid') {
        const shot = await canvasToImage(await renderPage(2), 'image/jpeg', 0.85);
        const text = groupItemsIntoStyledLines(rawItems).map(l => l.text).join('\n');
        pagesData.push({
          pageNumber: pageNum, pageW, pageH,
          blocks: [{ type: 'image', y: 0, ...shot, w: pageW, h: pageH, alt: `Scanned page ${pageNum}` }],
          lines: text ? text.split('\n') : [], text, tableCount: 0, formulaCellCount: 0, unreadableCount, isScan
        });
        continue;
      }

      if (mode === 'text') {
        const lines = groupItemsIntoStyledLines(rawItems);
        const textLines = lines.map(l => l.text);
        pagesData.push({
          pageNumber: pageNum,
          pageW,
          pageH,
          blocks: lines.map(l => ({ type: 'paragraph', y: l.y, align: 'left', heading: 0, runs: [{ text: l.text, bold: false, italic: false, fontSize: 11, color: null }], text: l.text })),
          lines: textLines,
          text: textLines.join('\n'),
          tableCount: 0,
          formulaCellCount: 0,
          unreadableCount,
          isScan
        });
        continue;
      }

      const tables = detectBorderedTables(hLines, vLines, fills, pageW);

      // Partition text items into table cells vs flowing body items
      let freeItems = [];
      for (const it of rawItems) {
        const cx = it.x + it.w / 2;
        const cy = it.y - it.fontSize * 0.35;
        const cellAt = (slack) => {
          for (const tbl of tables) {
            for (const row of tbl.rows) {
              for (const cell of row.cells) {
                if (cx >= cell.x1 - slack && cx <= cell.x2 + slack && cy >= cell.y1 - slack && cy <= cell.y2 + slack) return cell;
              }
            }
          }
          return null;
        };
        const cell = cellAt(0) || cellAt(3);
        if (cell) cell.items.push(it);
        else freeItems.push(it);
      }

      // Render high-DPI page canvas ONLY if hybrid mode actually detects complex formula cells
      let formulaCellCount = 0;
      for (const tbl of tables) {
        for (const row of tbl.rows) {
          for (const cell of row.cells) {
            cell.lines = groupItemsIntoStyledLines(cell.items);
            cell.text = cell.lines.map(l => l.text).join('\n');
            cell.isFormula = detectComplexFormulaCell(cell);
            if (cell.isFormula) formulaCellCount++;
          }
        }
      }

      const inTable = b => tables.some(t => b.y >= t.y1 - 3 && b.y <= t.y2 + 3 && b.x2 >= t.x1 && b.x1 <= t.x2);
      const formulaRegions = mode === 'hybrid'
        ? findFormulaRegions([...hLines, ...shortBars].filter(b => !inTable(b)), freeItems, pageW)
        : [];
      const formulaBlocks = [];

      if (mode === 'hybrid' && (formulaCellCount > 0 || formulaRegions.length > 0)) {
        const snapScale = 2.5;
        const pageCanvas = await renderPage(snapScale);

        for (const reg of formulaRegions) {
          const pad = 3;
          const x = Math.max(0, reg.x1 - pad), y = Math.max(0, reg.y1 - pad);
          const w = Math.min(pageW, reg.x2 + pad) - x, h = Math.min(pageH, reg.y2 + pad) - y;
          const crop = document.createElement('canvas');
          crop.width = Math.max(8, Math.round(w * snapScale));
          crop.height = Math.max(8, Math.round(h * snapScale));
          crop.getContext('2d').drawImage(pageCanvas, x * snapScale, y * snapScale, w * snapScale, h * snapScale, 0, 0, crop.width, crop.height);
          const text = groupItemsIntoStyledLines([...reg.items]).map(l => l.text).join(' ');
          const centred = Math.abs((reg.x1 + reg.x2) / 2 - pageW / 2) <= 22;
          formulaBlocks.push({ type: 'image', y: reg.y1, ...(await canvasToImage(crop, 'image/png')), w, h, align: centred ? 'center' : 'left', alt: `Formula: ${text}`, text });
          freeItems = freeItems.filter(it => !reg.items.has(it));
        }
        for (const tbl of tables) {
          for (const row of tbl.rows) {
            for (const cell of row.cells) {
              if (!cell.isFormula) continue;
              const pad = 2;
              const sx = Math.max(0, Math.round((cell.x1 + pad) * snapScale));
              const sy = Math.max(0, Math.round((cell.y1 + pad) * snapScale));
              const sw = Math.max(8, Math.min(pageCanvas.width - sx, Math.round((cell.x2 - cell.x1 - pad * 2) * snapScale)));
              const sh = Math.max(8, Math.min(pageCanvas.height - sy, Math.round((cell.y2 - cell.y1 - pad * 2) * snapScale)));
              const crop = document.createElement('canvas');
              crop.width = sw;
              crop.height = sh;
              const cctx = crop.getContext('2d');
              cctx.fillStyle = cell.bgHex ? `#${cell.bgHex}` : '#FFFFFF';
              cctx.fillRect(0, 0, sw, sh);
              cctx.drawImage(pageCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
              const pngBlob = await new Promise(res => crop.toBlob(res, 'image/png'));
              if (pngBlob) {
                cell.formulaPngBytes = new Uint8Array(await pngBlob.arrayBuffer());
                cell.formulaDataUrl = crop.toDataURL('image/png');
                cell.formulaDisplayW = Math.round((cell.x2 - cell.x1 - pad * 2) * 1.15);
                cell.formulaDisplayH = Math.round((cell.y2 - cell.y1 - pad * 2) * 1.15);
              }
            }
          }
        }
      }

      // Compute dominant body font size across ALL text on the page (so pages with headings + tables detect H1/H2 accurately)
      const freeLines = groupItemsIntoStyledLines(freeItems);
      const sizeCounts = new Map();
      const sizeSource = rawItems.length ? rawItems : freeItems;
      for (const it of sizeSource) {
        const s = Math.round(it.fontSize);
        sizeCounts.set(s, (sizeCounts.get(s) || 0) + (it.str || '').trim().length);
      }
      let bodySize = 11;
      let bestWeight = 0;
      for (const [sz, wt] of sizeCounts.entries()) {
        if (wt > bestWeight) { bestWeight = wt; bodySize = sz; }
      }
      bodySize = Math.max(9, Math.min(13, bodySize));

      const leftMargin = freeLines.length ? Math.min(...freeLines.map(l => l.x1)) : 50;
      const rightEdge = freeLines.length ? Math.max(...freeLines.map(l => l.x2)) : (pageW - 50);

      // Build flowing paragraph/heading blocks
      const flowBlocks = [];
      for (let li = 0; li < freeLines.length; li++) {
        const l = freeLines[li];
        const lineCenter = (l.x1 + l.x2) / 2;
        const pageCenter = pageW / 2;
        let align = 'left';
        if ((l.x2 - l.x1) < (rightEdge - leftMargin) * 0.72) {
          if (Math.abs(lineCenter - pageCenter) <= 22 && l.x1 > leftMargin + 24) align = 'center';
          else if (l.x1 > pageCenter && Math.abs(l.x2 - rightEdge) <= 18) align = 'right';
        }

        let heading = 0;
        if (l.fontSize >= bodySize * 1.45 && l.text.length <= 120) heading = 1;
        else if ((l.fontSize >= bodySize * 1.18 || (l.allBold && l.fontSize >= bodySize * 1.04)) && l.text.length <= 110) heading = 2;

        const isListLike = /^([•\-–*▪◦]|\d+[\.\)]|[a-zA-Z][\.\)])\s+/.test(l.text);
        const prev = flowBlocks[flowBlocks.length - 1];
        const canMerge = prev &&
          prev.type === 'paragraph' &&
          prev.heading === 0 &&
          heading === 0 &&
          !isListLike &&
          prev.align === align &&
          align === 'left' &&
          (l.y - prev.lastY) <= Math.max(l.fontSize * 1.65, 18) &&
          (prev.lastX2 >= rightEdge - 48) &&
          Math.abs(l.x1 - prev.firstX1) <= 18;

        if (canMerge) {
          prev.runs.push({ text: ' ', bold: false, italic: false, fontSize: l.fontSize, color: null }, ...l.runs);
          prev.text = `${prev.text} ${l.text}`;
          prev.lastY = l.y;
          prev.lastX2 = l.x2;
        } else {
          flowBlocks.push({
            type: 'paragraph',
            y: l.y,
            lastY: l.y,
            firstX1: l.x1,
            lastX2: l.x2,
            align,
            heading,
            runs: l.runs.slice(),
            text: l.text
          });
        }
      }

      const blocks = [...flowBlocks, ...formulaBlocks, ...tables].sort((a, b) => (a.y ?? a.y1) - (b.y ?? b.y1));
      const allTextLines = [];
      for (const b of blocks) {
        if (b.type === 'paragraph' || b.type === 'image') allTextLines.push(b.text);
        else if (b.type === 'table') {
          for (const row of b.rows) {
            allTextLines.push(row.cells.map(c => c.text.replace(/\n/g, ' ')).join(' | '));
          }
        }
      }

      pagesData.push({
        pageNumber: pageNum,
        pageW,
        pageH,
        blocks,
        lines: allTextLines,
        text: allTextLines.join('\n'),
        tableCount: tables.length,
        formulaCellCount: formulaCellCount + formulaRegions.length,
        unreadableCount,
        isScan
      });
    }

    await pdfDoc.destroy?.();
    return pagesData;
  }

  async function pdfToDocx(file, options = {}, onProgress) {
    const mode = options.mode || 'layout'; // 'layout' | 'hybrid' | 'text'
    const pagesData = options.precomputedPages || await extractStructuredPdfPages(file, { ...options, mode }, onProgress);

    if (!global.docx) {
      const body = pagesData.map(p => `<h2>Page ${p.pageNumber}</h2>${p.lines.map(l => `<p>${FCPro.utils.escapeHtml(l)}</p>`).join('')}`).join('<hr>');
      return { blob: new Blob([`<html><head><meta charset="utf-8"></head><body>${body}</body></html>`], { type: 'application/msword' }), ext: 'doc', pagesData };
    }

    const {
      Document, Packer, Paragraph, TextRun, HeadingLevel, PageBreak,
      Table, TableRow, TableCell, WidthType, BorderStyle, ShadingType,
      AlignmentType, VerticalAlign, ImageRun
    } = global.docx;

    const mapAlign = (a) => a === 'center' ? AlignmentType.CENTER : a === 'right' ? AlignmentType.RIGHT : AlignmentType.LEFT;
    const cellBorder = { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' };
    const tableBorders = {
      top: cellBorder, bottom: cellBorder, left: cellBorder, right: cellBorder,
      insideHorizontal: cellBorder, insideVertical: cellBorder
    };

    const makeRuns = (runs, fallbackSize = 11) => {
      if (!runs || !runs.length) return [new TextRun({ text: '' })];
      return runs.map(r => new TextRun({
        text: r.text,
        bold: !!r.bold,
        italics: !!r.italic,
        size: Math.max(14, Math.min(72, Math.round((r.fontSize || fallbackSize) * 2))),
        color: r.color || undefined,
        // Word picks the "cs" font for Devanagari; Calibri has no Nepali letters
        font: { ascii: 'Calibri', hAnsi: 'Calibri', eastAsia: 'Calibri', cs: 'Nirmala UI' }
      }));
    };

    const children = [];
    pagesData.forEach((p, idx) => {
      if (idx > 0) children.push(new Paragraph({ children: [new PageBreak()] }));
      if (options.includePageHeaders) {
        children.push(new Paragraph({ text: `Page ${p.pageNumber}`, heading: HeadingLevel.HEADING_3, spacing: { after: 120 } }));
      }
      if (!p.blocks || !p.blocks.length) {
        children.push(new Paragraph({ text: '' }));
        return;
      }

      for (const blk of p.blocks) {
        if (blk.type === 'paragraph') {
          const headingProp = blk.heading === 1 ? HeadingLevel.HEADING_1 : blk.heading === 2 ? HeadingLevel.HEADING_2 : undefined;
          children.push(new Paragraph({
            heading: headingProp,
            alignment: mapAlign(blk.align),
            spacing: {
              before: blk.heading === 1 ? 200 : blk.heading === 2 ? 150 : 0,
              after: blk.heading ? 100 : 110
            },
            children: makeRuns(blk.runs)
          }));
        } else if (blk.type === 'image') {
          // Page units are points and Word pictures are sized in pixels (96 per inch).
          // Keep inside the printable area so a scanned page stays on one page.
          const fit = Math.min(96 / 72, 660 / blk.w, 940 / blk.h);
          children.push(new Paragraph({
            alignment: mapAlign(blk.align),
            spacing: { before: 0, after: 0 },
            children: [new ImageRun({
              data: blk.bytes,
              transformation: { width: Math.round(blk.w * fit), height: Math.round(blk.h * fit) },
              altText: { title: blk.alt, description: blk.alt, name: blk.alt }
            })]
          }));
        } else if (blk.type === 'table') {
          const docxRows = blk.rows.map((row, rIdx) => {
            const isHeader = rIdx === 0 && row.cells.some(c => c.bgHex || (c.lines.length && c.lines.every(l => l.allBold)));
            return new TableRow({
              tableHeader: isHeader,
              children: row.cells.map(cell => {
                const spanPct = blk.colWidthsPct
                  .slice(cell.col, cell.col + cell.colSpan)
                  .reduce((s, v) => s + v, 0);

                let cellChildren;
                if (mode === 'hybrid' && cell.formulaPngBytes && ImageRun) {
                  const maxW = Math.min(340, Math.max(60, cell.formulaDisplayW || 180));
                  const ratio = (cell.formulaDisplayH || 40) / Math.max(1, cell.formulaDisplayW || 180);
                  cellChildren = [
                    new Paragraph({
                      alignment: AlignmentType.LEFT,
                      spacing: { before: 20, after: 20 },
                      children: [new ImageRun({
                        data: cell.formulaPngBytes,
                        transformation: { width: maxW, height: Math.max(20, Math.round(maxW * ratio)) },
                        type: 'png'
                      })]
                    })
                  ];
                } else if (cell.lines && cell.lines.length) {
                  cellChildren = cell.lines.map(l => new Paragraph({
                    spacing: { before: 20, after: 40 },
                    children: makeRuns(l.runs, 10)
                  }));
                } else {
                  cellChildren = [new Paragraph({ text: '' })];
                }

                return new TableCell({
                  columnSpan: cell.colSpan > 1 ? cell.colSpan : undefined,
                  rowSpan: cell.rowSpan > 1 ? cell.rowSpan : undefined,
                  width: { size: Math.max(5, Math.min(100, spanPct)), type: WidthType.PERCENTAGE },
                  shading: cell.bgHex ? { type: ShadingType.CLEAR, fill: cell.bgHex, color: 'auto' } : undefined,
                  verticalAlign: VerticalAlign.CENTER,
                  margins: { top: 80, bottom: 80, left: 110, right: 110 },
                  children: cellChildren
                });
              })
            });
          });

          children.push(new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: tableBorders,
            rows: docxRows
          }));
          children.push(new Paragraph({ text: '', spacing: { after: 120 } }));
        }
      }
    });

    const doc = new Document({
      sections: [{
        properties: { page: { margin: { top: 900, right: 900, bottom: 900, left: 900 } } },
        children
      }]
    });
    return { blob: await Packer.toBlob(doc), ext: 'docx', pagesData };
  }

  function sanitizeWinAnsi(str) {
    return String(str || '')
      .replace(/[\u2500-\u257F]+/g, '----------------------------------------')
      .replace(/[\u2190\u2192]/g, m => m === '\u2190' ? '<-' : '->')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2026]/g, '...')
      .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF\u2013\u2014\u2022]/g, '?');
  }

  async function createVectorTextPdf(sections, options = {}) {
    const { PDFDocument, StandardFonts, rgb } = getPdfLib();
    const { pageSize = 'a4', orientation = 'portrait', fontSize = 10.5, margin = 46, mono = false, fontFamily = '', title = '' } = options;

    const pdfDoc = await PDFDocument.create();
    if (title) pdfDoc.setTitle(title);

    const fam = mono ? 'Courier' : (fontFamily || 'Helvetica');
    const regStd = fam === 'TimesRoman' ? StandardFonts.TimesRoman : fam === 'Courier' ? StandardFonts.Courier : StandardFonts.Helvetica;
    const boldStd = fam === 'TimesRoman' ? StandardFonts.TimesRomanBold : fam === 'Courier' ? StandardFonts.CourierBold : StandardFonts.HelveticaBold;
    const fontRegular = await pdfDoc.embedFont(regStd);
    const fontBold = await pdfDoc.embedFont(boldStd);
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
          if (font.widthOfTextAtSize(word, size) > maxW) {
            let chunk = '';
            for (const ch of word) {
              if (font.widthOfTextAtSize(chunk + ch, size) > maxW) { out.push(chunk); chunk = ch; }
              else chunk += ch;
            }
            cur = chunk;
          } else cur = word;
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
          if (isHeader) page.drawRectangle({ x: margin, y: y - rowH, width: maxW, height: rowH, color: rgb(0.92, 0.94, 0.98) });
          else if (r % 2 === 0) page.drawRectangle({ x: margin, y: y - rowH, width: maxW, height: rowH, color: rgb(0.97, 0.98, 0.99) });
          for (let c = 0; c < colCount; c++) {
            const fnt = isHeader ? fontBold : fontRegular;
            let txt = sanitizeWinAnsi(rows[r][c] ?? '');
            while (txt.length > 0 && fnt.widthOfTextAtSize(txt, cellSize) > colW - 6) txt = txt.slice(0, -1);
            page.drawText(txt, { x: margin + c * colW + 3, y: y - rowH + 5, size: cellSize, font: fnt, color: rgb(0.08, 0.12, 0.2) });
            page.drawRectangle({ x: margin + c * colW, y: y - rowH, width: colW, height: rowH, borderColor: rgb(0.82, 0.85, 0.9), borderWidth: 0.4 });
          }
          y -= rowH;
        }
        y -= 10;
        continue;
      }

      const isHeading = block.type === 'h1' || block.type === 'h2' || block.type === 'h3';
      const size = block.type === 'h1' ? fontSize + 9 : block.type === 'h2' ? fontSize + 5 : block.type === 'h3' ? fontSize + 2 : fontSize;
      const font = isHeading || block.bold ? fontBold : fontRegular;
      const lineHeight = size * (block.lineHeight || 1.42);
      const color = isHeading ? rgb(0.06, 0.09, 0.16) : rgb(0.14, 0.18, 0.26);

      if (isHeading) y -= 6;
      for (const ln of wrapLine(block.text || '', font, size)) {
        ensureSpace(lineHeight);
        if (ln) page.drawText(ln, { x: margin, y: y - size, size, font, color });
        y -= lineHeight;
      }
      if (isHeading) {
        y -= 3;
        page.drawLine({ start: { x: margin, y: y + 2 }, end: { x: pageW - margin, y: y + 2 }, thickness: block.type === 'h1' ? 0.9 : 0.4, color: rgb(0.8, 0.84, 0.9) });
        y -= 5;
      } else {
        y -= block.gapAfter ?? 3;
      }
    }

    return new Blob([await pdfDoc.save({ useObjectStreams: true })], { type: 'application/pdf' });
  }

  function htmlToPdfSections(htmlString) {
    const doc = new DOMParser().parseFromString(htmlString || '', 'text/html');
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
        sections.push({ type: 'p', text: '----------------------------------------', gapAfter: 4 });
      } else {
        Array.from(node.childNodes).forEach(walk);
      }
    }
    Array.from(doc.body.childNodes).forEach(walk);
    return sections;
  }

  async function applyAnnotationsToPdf(file, annotationsByPage, onProgress) {
    const { PDFDocument, StandardFonts, rgb, degrees } = getPdfLib();
    const pdfDoc = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()), { ignoreEncryption: true });
    const pages = pdfDoc.getPages();
    const fontCache = {};
    const getFont = async (family = 'Helvetica', bold = false, italic = false) => {
      const key = `${family}_${bold ? 'B' : ''}${italic ? 'I' : 'R'}`;
      if (fontCache[key]) return fontCache[key];
      let std = StandardFonts.Helvetica;
      if (family === 'TimesRoman') {
        std = bold && italic ? StandardFonts.TimesRomanBoldItalic
          : bold ? StandardFonts.TimesRomanBold
          : italic ? StandardFonts.TimesRomanItalic
          : StandardFonts.TimesRoman;
      } else if (family === 'Courier') {
        std = bold && italic ? StandardFonts.CourierBoldOblique
          : bold ? StandardFonts.CourierBold
          : italic ? StandardFonts.CourierOblique
          : StandardFonts.Courier;
      } else {
        std = bold && italic ? StandardFonts.HelveticaBoldOblique
          : bold ? StandardFonts.HelveticaBold
          : italic ? StandardFonts.HelveticaOblique
          : StandardFonts.Helvetica;
      }
      fontCache[key] = await pdfDoc.embedFont(std);
      return fontCache[key];
    };

    const rotateLocal = (cx, cy, lx, ly, rotDeg) => {
      const theta = (-(rotDeg || 0) * Math.PI) / 180;
      const cos = Math.cos(theta), sin = Math.sin(theta);
      return { x: cx + lx * cos - ly * sin, y: cy + lx * sin + ly * cos };
    };

    const wrapPdfLines = (rawText, font, size, maxW) => {
      const paragraphs = String(rawText || '').split('\n');
      const out = [];
      for (const para of paragraphs) {
        const safe = sanitizeWinAnsi(para);
        if (!safe) { out.push(''); continue; }
        if (!maxW || maxW < size * 1.5) { out.push(safe); continue; }
        const words = safe.split(' ');
        let cur = '';
        for (const w of words) {
          const test = cur ? `${cur} ${w}` : w;
          if (font.widthOfTextAtSize(test, size) <= maxW) {
            cur = test;
          } else {
            if (cur) out.push(cur);
            if (font.widthOfTextAtSize(w, size) > maxW) {
              let chunk = '';
              for (const ch of w) {
                if (font.widthOfTextAtSize(chunk + ch, size) > maxW) { if (chunk) out.push(chunk); chunk = ch; }
                else chunk += ch;
              }
              cur = chunk;
            } else cur = w;
          }
        }
        out.push(cur);
      }
      return out.length ? out : [''];
    };

    const pageKeys = Object.keys(annotationsByPage || {});
    for (let k = 0; k < pageKeys.length; k++) {
      const pNum = parseInt(pageKeys[k], 10);
      const rawList = annotationsByPage[pNum];
      const list = (rawList || []).filter(a => a && a.visible !== false);
      if (!list.length || pNum < 1 || pNum > pages.length) continue;
      if (onProgress) onProgress(k + 1, pageKeys.length, `Page ${pNum}…`);

      const page = pages[pNum - 1];
      const { width: pW, height: pH } = page.getSize();
      const pageRot = normalizeAngle(page.getRotation().angle || 0);

      if (pageRot === 0) {
        for (const a of list) {
          const c = hexToRgb01(a.color || '#0f172a');
          const opacity = a.opacity ?? 1;
          const rotDeg = a.rotation || 0;

          if (a.type === 'rect' || a.type === 'whiteout') {
            const bw = a.w * pW, bh = a.h * pH;
            const cx = (a.x + a.w / 2) * pW, cy = pH - (a.y + a.h / 2) * pH;
            const o = rotateLocal(cx, cy, -bw / 2, -bh / 2, rotDeg);
            if (a.type === 'whiteout') {
              page.drawRectangle({ x: o.x, y: o.y, width: bw, height: bh, color: rgb(1, 1, 1), opacity: 1, rotate: degrees(-rotDeg) });
            } else {
              page.drawRectangle({
                x: o.x, y: o.y, width: bw, height: bh,
                color: a.fill ? rgb(c.r, c.g, c.b) : undefined,
                borderColor: rgb(c.r, c.g, c.b),
                borderWidth: a.lineWidth || 2,
                opacity: a.fill ? opacity * 0.25 : opacity,
                borderOpacity: opacity,
                rotate: degrees(-rotDeg)
              });
            }
          } else if (a.type === 'highlight') {
            const bw = a.w * pW, bh = a.h * pH;
            const cx = (a.x + a.w / 2) * pW, cy = pH - (a.y + a.h / 2) * pH;
            const o = rotateLocal(cx, cy, -bw / 2, -bh / 2, rotDeg);
            page.drawRectangle({ x: o.x, y: o.y, width: bw, height: bh, color: rgb(c.r, c.g, c.b), opacity: a.opacity ?? 0.35, rotate: degrees(-rotDeg) });
          } else if (a.type === 'circle') {
            const rx = Math.abs(a.w * pW) / 2, ry = Math.abs(a.h * pH) / 2;
            const cx = (a.x + a.w / 2) * pW, cy = pH - (a.y + a.h / 2) * pH;
            if (Math.abs(rotDeg) < 0.01) {
              page.drawEllipse({
                x: cx, y: cy, xScale: rx, yScale: ry,
                color: a.fill ? rgb(c.r, c.g, c.b) : undefined,
                borderColor: rgb(c.r, c.g, c.b),
                borderWidth: a.lineWidth || 2,
                opacity: a.fill ? opacity * 0.25 : opacity,
                borderOpacity: opacity
              });
            } else {
              const segs = 48;
              let prev = rotateLocal(cx, cy, rx, 0, rotDeg);
              for (let s = 1; s <= segs; s++) {
                const ang = (s / segs) * Math.PI * 2;
                const pt = rotateLocal(cx, cy, Math.cos(ang) * rx, Math.sin(ang) * ry, rotDeg);
                page.drawLine({ start: prev, end: pt, thickness: a.lineWidth || 2, color: rgb(c.r, c.g, c.b), opacity });
                prev = pt;
              }
            }
          } else if (a.type === 'line' || a.type === 'arrow') {
            let x1 = a.x1 * pW, y1 = pH - a.y1 * pH, x2 = a.x2 * pW, y2 = pH - a.y2 * pH;
            if (Math.abs(rotDeg) >= 0.01) {
              const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
              const p1 = rotateLocal(cx, cy, x1 - cx, y1 - cy, rotDeg);
              const p2 = rotateLocal(cx, cy, x2 - cx, y2 - cy, rotDeg);
              x1 = p1.x; y1 = p1.y; x2 = p2.x; y2 = p2.y;
            }
            page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: a.lineWidth || 2, color: rgb(c.r, c.g, c.b), opacity });
            if (a.type === 'arrow') {
              const ang = Math.atan2(y2 - y1, x2 - x1);
              const len = 10 + (a.lineWidth || 2);
              page.drawLine({ start: { x: x2, y: y2 }, end: { x: x2 - len * Math.cos(ang - 0.45), y: y2 - len * Math.sin(ang - 0.45) }, thickness: a.lineWidth || 2, color: rgb(c.r, c.g, c.b), opacity });
              page.drawLine({ start: { x: x2, y: y2 }, end: { x: x2 - len * Math.cos(ang + 0.45), y: y2 - len * Math.sin(ang + 0.45) }, thickness: a.lineWidth || 2, color: rgb(c.r, c.g, c.b), opacity });
            }
          } else if (a.type === 'draw' && a.points?.length > 1) {
            const pts = a.points.map(p => ({ x: p.x * pW, y: pH - p.y * pH }));
            if (Math.abs(rotDeg) >= 0.01) {
              const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
              const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
              const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
              for (let i = 0; i < pts.length; i++) pts[i] = rotateLocal(cx, cy, pts[i].x - cx, pts[i].y - cy, rotDeg);
            }
            for (let i = 1; i < pts.length; i++) {
              page.drawLine({ start: pts[i - 1], end: pts[i], thickness: a.lineWidth || 2.5, color: rgb(c.r, c.g, c.b), opacity });
            }
          } else if (a.type === 'text') {
            const scaleRef = pW / (a.refWidth || 600);
            const size = (a.fontSize || 18) * scaleRef;
            const font = await getFont(a.fontFamily || 'Helvetica', !!a.bold, !!a.italic);
            const pad = 4 * scaleRef;
            const bw = (a.w || 0.36) * pW;
            const lines = wrapPdfLines(a.text || '', font, size, bw - pad * 2);
            const lineH = size * 1.28;
            const bh = Math.max((a.h || 0) * pH, lines.length * lineH + pad * 2);
            const cx = (a.x + (a.w || 0.36) / 2) * pW;
            const cy = pH - a.y * pH - bh / 2;
            const align = a.align || 'left';

            if (a.bgColor) {
              const bg = hexToRgb01(a.bgColor);
              const bo = rotateLocal(cx, cy, -bw / 2, -bh / 2, rotDeg);
              page.drawRectangle({ x: bo.x, y: bo.y, width: bw, height: bh, color: rgb(bg.r, bg.g, bg.b), opacity, rotate: degrees(-rotDeg) });
            }

            lines.forEach((ln, idx) => {
              if (!ln) return;
              const lw = font.widthOfTextAtSize(ln, size);
              let lx = -bw / 2 + pad;
              if (align === 'center') lx = -lw / 2;
              else if (align === 'right') lx = bw / 2 - lw - pad;
              const ly = bh / 2 - pad - (idx + 0.85) * lineH;
              const pt = rotateLocal(cx, cy, lx, ly, rotDeg);
              page.drawText(ln, { x: pt.x, y: pt.y, size, font, color: rgb(c.r, c.g, c.b), opacity, rotate: degrees(-rotDeg) });
              if (a.underline && ln.trim()) {
                const uLy = ly - size * 0.14;
                const u1 = rotateLocal(cx, cy, lx, uLy, rotDeg);
                const u2 = rotateLocal(cx, cy, lx + lw, uLy, rotDeg);
                page.drawLine({ start: u1, end: u2, thickness: Math.max(0.8, size * 0.06), color: rgb(c.r, c.g, c.b), opacity });
              }
            });
          } else if (a.type === 'image' && a.dataUrl) {
            let blob = await (await fetch(a.dataUrl)).blob();
            if (a.flipH) {
              const bmp = await createImageBitmap(blob);
              const fc = document.createElement('canvas');
              fc.width = bmp.width; fc.height = bmp.height;
              const fctx = fc.getContext('2d');
              fctx.translate(fc.width, 0); fctx.scale(-1, 1); fctx.drawImage(bmp, 0, 0);
              bmp.close?.();
              blob = await new Promise(res => fc.toBlob(res, 'image/png'));
            }
            const embedded = await embedImageBlobInPdf(pdfDoc, blob, { preserveTransparency: true });
            const bw = a.w * pW, bh = a.h * pH;
            const cx = (a.x + a.w / 2) * pW, cy = pH - (a.y + a.h / 2) * pH;
            const o = rotateLocal(cx, cy, -bw / 2, -bh / 2, rotDeg);
            page.drawImage(embedded, { x: o.x, y: o.y, width: bw, height: bh, opacity, rotate: degrees(-rotDeg) });
          }
        }
      } else {
        const swap = pageRot === 90 || pageRot === 270;
        const dispW = swap ? pH : pW, dispH = swap ? pW : pH;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(dispW * 2); canvas.height = Math.round(dispH * 2);
        const ctx = canvas.getContext('2d');
        ctx.scale(2, 2);
        FCPro.visualEditor?.renderAnnotationsToCtx?.(ctx, list, dispW, dispH);
        const pngBlob = await new Promise(res => canvas.toBlob(res, 'image/png'));
        const embedded = await pdfDoc.embedPng(new Uint8Array(await pngBlob.arrayBuffer()));
        if (pageRot === 90) page.drawImage(embedded, { x: pW, y: 0, width: pH, height: pW, rotate: degrees(90) });
        else if (pageRot === 180) page.drawImage(embedded, { x: pW, y: pH, width: pW, height: pH, rotate: degrees(180) });
        else if (pageRot === 270) page.drawImage(embedded, { x: 0, y: pH, width: pH, height: pW, rotate: degrees(270) });
      }
    }
    return new Blob([await pdfDoc.save({ useObjectStreams: true })], { type: 'application/pdf' });
  }

  FCPro.pdfEngine = {
    PAGE_SIZES,
    normalizeAngle,
    loadPdfJsDoc,
    getPdfPageCount,
    progressiveResizeCanvas,
    renderPdfPageToCanvas,
    embedImageBlobInPdf,
    mergeFilesToPdf,
    splitPdf,
    rebuildPdfFromPlan,
    compressPdfSurgicalVector,
    compressPdfLossless,
    compressPdfRaster,
    compressPdf,
    addWatermark,
    addPageNumbers,
    cropAndResizePdf,
    readMetadata,
    updateMetadata,
    repairOrFlattenPdf,
    pdfToImages,
    extractTextFromPdf,
    extractStructuredPdfPages,
    formatExtractedPages,
    pdfToDocx,
    createVectorTextPdf,
    htmlToPdfSections,
    applyAnnotationsToPdf
  };
})(window);
