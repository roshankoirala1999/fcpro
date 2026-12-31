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
      const items = tc.items
        .filter(it => typeof it.str === 'string' && it.str.length > 0)
        .map(it => ({
          str: it.str,
          x: Math.round(it.transform[4]),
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
        return line.items.map(it => it.str).join(' ').replace(/\s+/g, ' ').trim();
      }).filter(Boolean);

      pagesData.push({ pageNumber: pageNum, lines: textLines, text: textLines.join('\n') });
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

  async function pdfToDocx(file, options = {}, onProgress) {
    const pagesData = await extractTextFromPdf(file, options, onProgress);
    if (!global.docx) {
      const body = pagesData.map(p => `<h2>Page ${p.pageNumber}</h2>${p.lines.map(l => `<p>${FCPro.utils.escapeHtml(l)}</p>`).join('')}`).join('<hr>');
      return { blob: new Blob([`<html><head><meta charset="utf-8"></head><body>${body}</body></html>`], { type: 'application/msword' }), ext: 'doc', pagesData };
    }
    const { Document, Packer, Paragraph, TextRun, HeadingLevel, PageBreak } = global.docx;
    const children = [];
    pagesData.forEach((p, idx) => {
      if (idx > 0) children.push(new Paragraph({ children: [new PageBreak()] }));
      if (options.includePageHeaders) children.push(new Paragraph({ text: `Page ${p.pageNumber}`, heading: HeadingLevel.HEADING_3 }));
      if (!p.lines.length) children.push(new Paragraph({ text: '' }));
      else p.lines.forEach(line => children.push(new Paragraph({ children: [new TextRun({ text: line, size: 22 })], spacing: { after: 100 } })));
    });
    const doc = new Document({ sections: [{ properties: {}, children }] });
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
    formatExtractedPages,
    pdfToDocx,
    createVectorTextPdf,
    htmlToPdfSections,
    applyAnnotationsToPdf
  };
})(window);
