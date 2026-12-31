/* ==========================================================================
   Toolkit Pro — Compare PDF Studio (Word-Level Text Diff + Visual Diff)
   100% Client-Side: Side-by-Side, Overlay, Slider, Text Diff & PDF/CSV Export
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const { escapeHtml, formatBytes, detectFileType, showToast, yieldToUI, getBaseName } = FCPro.utils;
  const sanitizeWinAnsi = FCPro.utils.sanitizeWinAnsi || (s => String(s || '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2026]/g, '...').replace(/[\u2190\u2192]/g, m => m === '\u2190' ? '<-' : '->').replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF\u2013\u2014\u2022]/g, '?'));
  const pdf = FCPro.pdfEngine;
  const ui = FCPro.ui;

  /* ---- 1. Extract Positioned Words per PDF Page ---- */
  async function extractPageWords(pdfDoc, pageNum) {
    if (!pdfDoc || pageNum < 1 || pageNum > pdfDoc.numPages) {
      return { words: [], pageW: 595, pageH: 842, text: '' };
    }
    const page = await pdfDoc.getPage(pageNum);
    const vp = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const Util = global.pdfjsLib?.Util;
    const words = [];

    for (const item of content.items) {
      if (!item.str || !item.str.trim()) continue;
      const tx = Util ? Util.transform(vp.transform, item.transform) : [1, 0, 0, -1, item.transform[4], vp.height - item.transform[5]];
      const fontH = Math.max(6, Math.hypot(tx[2], tx[3]) || Math.abs(item.height) || 11);
      const baseX = tx[4];
      const baseY = tx[5] - fontH * 0.85;
      const totalW = Math.max(4, item.width || (item.str.length * fontH * 0.52));
      const str = item.str;
      const len = Math.max(1, str.length);

      const rx = /\S+/g;
      let m;
      while ((m = rx.exec(str)) !== null) {
        const wStr = m[0];
        const fracX = m.index / len;
        const fracW = wStr.length / len;
        const x = baseX + totalW * fracX;
        const w = Math.max(4, totalW * fracW);
        words.push({
          text: wStr,
          page: pageNum,
          x,
          y: baseY,
          w,
          h: fontH * 1.15,
          nx: Math.max(0, Math.min(1, x / vp.width)),
          ny: Math.max(0, Math.min(1, baseY / vp.height)),
          nw: Math.max(0.004, Math.min(1, w / vp.width)),
          nh: Math.max(0.008, Math.min(1, (fontH * 1.18) / vp.height))
        });
      }
    }

    // Reading order sort: group lines within ~6pt Y tolerance, then left-to-right
    words.sort((a, b) => {
      if (Math.abs(a.y - b.y) > Math.max(a.h, b.h) * 0.55) return a.y - b.y;
      return a.x - b.x;
    });

    return { words, pageW: vp.width, pageH: vp.height, text: words.map(w => w.text).join(' ') };
  }

  /* ---- 2. Word-Level LCS / Myers-Style Diff ---- */
  function diffWordArrays(wordsA, wordsB, { ignoreCase = false } = {}) {
    const norm = (s) => (ignoreCase ? s.toLowerCase() : s).trim();
    const a = wordsA.map(w => norm(w.text));
    const b = wordsB.map(w => norm(w.text));

    // Trim common prefix & suffix for instant performance
    let start = 0;
    const minLen = Math.min(a.length, b.length);
    while (start < minLen && a[start] === b[start]) start++;
    let endA = a.length - 1, endB = b.length - 1;
    while (endA >= start && endB >= start && a[endA] === b[endB]) { endA--; endB--; }

    const ops = [];
    for (let i = 0; i < start; i++) ops.push({ kind: 'eq', a: wordsA[i], b: wordsB[i] });

    const subA = a.slice(start, endA + 1);
    const subB = b.slice(start, endB + 1);
    const m = subA.length, n = subB.length;

    if (m === 0 && n > 0) {
      for (let j = 0; j < n; j++) ops.push({ kind: 'ins', b: wordsB[start + j] });
    } else if (n === 0 && m > 0) {
      for (let i = 0; i < m; i++) ops.push({ kind: 'del', a: wordsA[start + i] });
    } else if (m * n <= 280000) {
      // Exact LCS DP table (Uint32Array flat buffer — blazing fast in V8)
      const cols = n + 1;
      const dp = new Uint32Array((m + 1) * cols);
      for (let i = m - 1; i >= 0; i--) {
        const rowOff = i * cols;
        const nextRow = (i + 1) * cols;
        for (let j = n - 1; j >= 0; j--) {
          if (subA[i] === subB[j]) dp[rowOff + j] = dp[nextRow + j + 1] + 1;
          else dp[rowOff + j] = dp[nextRow + j] >= dp[rowOff + j + 1] ? dp[nextRow + j] : dp[rowOff + j + 1];
        }
      }
      let i = 0, j = 0;
      while (i < m && j < n) {
        if (subA[i] === subB[j]) {
          ops.push({ kind: 'eq', a: wordsA[start + i], b: wordsB[start + j] });
          i++; j++;
        } else if (dp[(i + 1) * cols + j] >= dp[i * cols + (j + 1)]) {
          ops.push({ kind: 'del', a: wordsA[start + i] });
          i++;
        } else {
          ops.push({ kind: 'ins', b: wordsB[start + j] });
          j++;
        }
      }
      while (i < m) { ops.push({ kind: 'del', a: wordsA[start + i] }); i++; }
      while (j < n) { ops.push({ kind: 'ins', b: wordsB[start + j] }); j++; }
    } else {
      // Greedy windowed lookahead for very large pages (>500×500 differing words)
      let i = 0, j = 0;
      const win = 45;
      while (i < m && j < n) {
        if (subA[i] === subB[j]) {
          ops.push({ kind: 'eq', a: wordsA[start + i], b: wordsB[start + j] });
          i++; j++;
        } else {
          let foundJ = -1, foundI = -1;
          for (let k = 1; k <= win && j + k < n; k++) if (subA[i] === subB[j + k]) { foundJ = j + k; break; }
          for (let k = 1; k <= win && i + k < m; k++) if (subA[i + k] === subB[j]) { foundI = i + k; break; }
          if (foundJ !== -1 && (foundI === -1 || (foundJ - j) <= (foundI - i))) {
            while (j < foundJ) { ops.push({ kind: 'ins', b: wordsB[start + j] }); j++; }
          } else if (foundI !== -1) {
            while (i < foundI) { ops.push({ kind: 'del', a: wordsA[start + i] }); i++; }
          } else {
            ops.push({ kind: 'del', a: wordsA[start + i] });
            ops.push({ kind: 'ins', b: wordsB[start + j] });
            i++; j++;
          }
        }
      }
      while (i < m) { ops.push({ kind: 'del', a: wordsA[start + i] }); i++; }
      while (j < n) { ops.push({ kind: 'ins', b: wordsB[start + j] }); j++; }
    }

    for (let i = endA + 1, j = endB + 1; i < a.length && j < b.length; i++, j++) {
      ops.push({ kind: 'eq', a: wordsA[i], b: wordsB[j] });
    }
    return ops;
  }

  /* ---- 3. Group Contiguous Diff Ops into Clean Changes + Merged Line Boxes ---- */
  function mergeWordBoxes(wordList) {
    if (!wordList.length) return [];
    const boxes = [];
    let cur = null;
    for (const w of wordList) {
      if (cur && Math.abs(w.ny - cur.ny) <= Math.max(cur.nh, w.nh) * 0.7 && (w.nx - (cur.nx + cur.nw)) <= 0.045 && w.nx >= cur.nx - 0.01) {
        const right = Math.max(cur.nx + cur.nw, w.nx + w.nw);
        const top = Math.min(cur.ny, w.ny);
        const bottom = Math.max(cur.ny + cur.nh, w.ny + w.nh);
        cur.nx = Math.min(cur.nx, w.nx);
        cur.ny = top;
        cur.nw = right - cur.nx;
        cur.nh = bottom - top;
      } else {
        cur = { nx: w.nx, ny: w.ny, nw: w.nw, nh: w.nh };
        boxes.push(cur);
      }
    }
    return boxes;
  }

  function groupPageOps(ops, pageNum) {
    const changes = [];
    let i = 0;
    while (i < ops.length) {
      if (ops[i].kind === 'eq') { i++; continue; }
      const dels = [], ins = [];
      while (i < ops.length && ops[i].kind !== 'eq') {
        if (ops[i].kind === 'del') dels.push(ops[i].a);
        else if (ops[i].kind === 'ins') ins.push(ops[i].b);
        i++;
      }
      if (dels.length && ins.length) {
        changes.push({
          id: `c-${pageNum}-${changes.length}`,
          page: pageNum,
          type: 'changed',
          oldText: dels.map(w => w.text).join(' '),
          newText: ins.map(w => w.text).join(' '),
          boxesA: mergeWordBoxes(dels),
          boxesB: mergeWordBoxes(ins)
        });
      } else if (dels.length) {
        changes.push({
          id: `c-${pageNum}-${changes.length}`,
          page: pageNum,
          type: 'removed',
          oldText: dels.map(w => w.text).join(' '),
          newText: '',
          boxesA: mergeWordBoxes(dels),
          boxesB: []
        });
      } else if (ins.length) {
        changes.push({
          id: `c-${pageNum}-${changes.length}`,
          page: pageNum,
          type: 'added',
          oldText: '',
          newText: ins.map(w => w.text).join(' '),
          boxesA: [],
          boxesB: mergeWordBoxes(ins)
        });
      }
    }
    return changes;
  }

  /* ---- 4. Pixel Visual Diff Canvas ---- */
  function buildVisualDiff(canvasA, canvasB, sensitivity = 28) {
    const w = Math.max(canvasA?.width || 1, canvasB?.width || 1);
    const h = Math.max(canvasA?.height || 1, canvasB?.height || 1);

    const drawNorm = (src) => {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      if (src) ctx.drawImage(src, 0, 0, src.width, src.height);
      return ctx.getImageData(0, 0, w, h);
    };

    const imgA = drawNorm(canvasA);
    const imgB = drawNorm(canvasB);
    const out = document.createElement('canvas');
    out.width = w; out.height = h;
    const octx = out.getContext('2d');
    const dst = octx.createImageData(w, h);
    const dA = imgA.data, dB = imgB.data, dO = dst.data;

    let diffPixels = 0;
    const totalPixels = w * h;
    const thr = Math.max(8, sensitivity);

    // Coarse grid (24×32) to summarize visual diff regions
    const gCols = 24, gRows = 32;
    const grid = new Uint8Array(gCols * gRows);

    for (let idx = 0; idx < dO.length; idx += 4) {
      const rA = dA[idx], gA = dA[idx + 1], bA = dA[idx + 2];
      const rB = dB[idx], gB = dB[idx + 1], bB = dB[idx + 2];
      const delta = Math.abs(rA - rB) + Math.abs(gA - gB) + Math.abs(bA - bB);

      if (delta > thr * 3) {
        diffPixels++;
        const lumA = (rA + gA + bA) / 3;
        const lumB = (rB + gB + bB) / 3;
        if (lumA < lumB - 12) {
          // Darker in Original -> Removed / Old ink (red tint)
          dO[idx] = 239; dO[idx + 1] = 68; dO[idx + 2] = 68; dO[idx + 3] = 235;
        } else if (lumB < lumA - 12) {
          // Darker in Revised -> Added / New ink (emerald/teal tint)
          dO[idx] = 16; dO[idx + 1] = 185; dO[idx + 2] = 129; dO[idx + 3] = 235;
        } else {
          // Color change -> Amber tint
          dO[idx] = 245; dO[idx + 1] = 158; dO[idx + 2] = 11; dO[idx + 3] = 235;
        }
        const pIdx = idx >> 2;
        const px = pIdx % w;
        const py = (pIdx / w) | 0;
        const gx = Math.min(gCols - 1, Math.floor((px / w) * gCols));
        const gy = Math.min(gRows - 1, Math.floor((py / h) * gRows));
        grid[gy * gCols + gx] = 1;
      } else {
        // Matching pixel: crisp muted grayscale background
        const gray = Math.round(((rB * 0.3 + gB * 0.59 + bB * 0.11) * 0.55) + 255 * 0.45);
        dO[idx] = gray; dO[idx + 1] = gray; dO[idx + 2] = gray; dO[idx + 3] = 255;
      }
    }
    octx.putImageData(dst, 0, 0);

    // Flood-fill coarse diff boxes for visual highlight overlay
    const visualBoxes = [];
    const seen = new Uint8Array(gCols * gRows);
    for (let r = 0; r < gRows; r++) {
      for (let c = 0; c < gCols; c++) {
        const k = r * gCols + c;
        if (!grid[k] || seen[k]) continue;
        let minC = c, maxC = c, minR = r, maxR = r;
        const q = [[c, r]];
        seen[k] = 1;
        while (q.length) {
          const [cc, rr] = q.pop();
          if (cc < minC) minC = cc; if (cc > maxC) maxC = cc;
          if (rr < minR) minR = rr; if (rr > maxR) maxR = rr;
          for (const [dc, dr] of [[1,0],[-1,0],[0,1],[0,-1]]) {
            const nc = cc + dc, nr = rr + dr;
            if (nc >= 0 && nc < gCols && nr >= 0 && nr < gRows) {
              const nk = nr * gCols + nc;
              if (grid[nk] && !seen[nk]) { seen[nk] = 1; q.push([nc, nr]); }
            }
          }
        }
        visualBoxes.push({
          nx: minC / gCols,
          ny: minR / gRows,
          nw: (maxC - minC + 1) / gCols,
          nh: (maxR - minR + 1) / gRows
        });
      }
    }

    return {
      canvas: out,
      diffPct: Number(((diffPixels / Math.max(1, totalPixels)) * 100).toFixed(2)),
      visualBoxes
    };
  }

  /* ---- 5. Draw Highlight Boxes Overlay ---- */
  function drawHighlights(ctx, w, h, changes, side, activeChangeId, visualBoxes, showText, showVisual) {
    ctx.clearRect(0, 0, w, h);
    if (showVisual && visualBoxes?.length) {
      ctx.save();
      ctx.fillStyle = 'rgba(59, 130, 246, 0.14)';
      ctx.strokeStyle = 'rgba(37, 99, 235, 0.65)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      for (const b of visualBoxes) {
        ctx.fillRect(b.nx * w, b.ny * h, b.nw * w, b.nh * h);
        ctx.strokeRect(b.nx * w, b.ny * h, b.nw * w, b.nh * h);
      }
      ctx.restore();
    }
    if (!showText) return;

    for (const ch of changes) {
      const boxes = side === 'A' ? ch.boxesA : ch.boxesB;
      if (!boxes?.length) continue;
      const isAct = ch.id === activeChangeId;
      const fill = ch.type === 'removed'
        ? (isAct ? 'rgba(239, 68, 68, 0.42)' : 'rgba(239, 68, 68, 0.24)')
        : ch.type === 'added'
          ? (isAct ? 'rgba(16, 185, 129, 0.42)' : 'rgba(16, 185, 129, 0.24)')
          : (isAct ? 'rgba(245, 158, 11, 0.45)' : 'rgba(245, 158, 11, 0.26)');
      const stroke = ch.type === 'removed' ? '#dc2626' : ch.type === 'added' ? '#059669' : '#d97706';

      ctx.save();
      for (const b of boxes) {
        const rx = Math.max(0, b.nx * w - 2);
        const ry = Math.max(0, b.ny * h - 1);
        const rw = Math.min(w - rx, b.nw * w + 4);
        const rh = Math.min(h - ry, b.nh * h + 2);
        ctx.fillStyle = fill;
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeStyle = isAct ? '#1e293b' : stroke;
        ctx.lineWidth = isAct ? 2.2 : 1;
        ctx.strokeRect(rx, ry, rw, rh);
      }
      ctx.restore();
    }
  }

  /* ---- 6. Exports: Annotated PDF, Side-by-Side PDF, CSV, TXT ---- */
  function buildSummaryPages(pdfDoc, fontReg, fontBold, rgb, fileA, fileB, allChanges) {
    const W = 595.28, H = 841.89, M = 40;
    let page = pdfDoc.addPage([W, H]);
    let y = H - 46;

    const added = allChanges.filter(c => c.type === 'added').length;
    const removed = allChanges.filter(c => c.type === 'removed').length;
    const changed = allChanges.filter(c => c.type === 'changed').length;

    page.drawRectangle({ x: 0, y: H - 82, width: W, height: 82, color: rgb(0.06, 0.09, 0.16) });
    page.drawText('PDF Comparison Summary', { x: M, y: H - 36, size: 17, font: fontBold, color: rgb(1, 1, 1) });
    page.drawText(sanitizeWinAnsi(`Original: ${fileA.name}   |   Revised: ${fileB.name}`), { x: M, y: H - 56, size: 9, font: fontReg, color: rgb(0.8, 0.84, 0.9) });
    page.drawText(`Total: ${allChanges.length} changes   (${changed} Changed, +${added} Added, -${removed} Removed)`, { x: M, y: H - 72, size: 9.5, font: fontBold, color: rgb(0.45, 0.85, 0.72) });
    y = H - 106;

    if (!allChanges.length) {
      page.drawText('No text differences were detected between the two documents.', { x: M, y, size: 11, font: fontReg, color: rgb(0.2, 0.25, 0.33) });
      return;
    }

    for (let idx = 0; idx < allChanges.length; idx++) {
      const ch = allChanges[idx];
      if (y < 60) { page = pdfDoc.addPage([W, H]); y = H - 46; }
      const badgeColor = ch.type === 'removed' ? rgb(0.86, 0.15, 0.15) : ch.type === 'added' ? rgb(0.02, 0.59, 0.41) : rgb(0.85, 0.47, 0.02);
      const tag = `P${ch.page} · ${ch.type.toUpperCase()}`;
      page.drawText(tag, { x: M, y, size: 8.5, font: fontBold, color: badgeColor });
      const desc = ch.type === 'changed'
        ? `"${ch.oldText.slice(0, 60)}" -> "${ch.newText.slice(0, 60)}"`
        : ch.type === 'removed'
          ? `- ${ch.oldText.slice(0, 120)}`
          : `+ ${ch.newText.slice(0, 120)}`;
      page.drawText(sanitizeWinAnsi(desc), { x: M + 84, y, size: 8.8, font: fontReg, color: rgb(0.12, 0.16, 0.24) });
      y -= 15;
    }
  }

  async function exportAnnotatedPdf(fileA, fileB, allChanges) {
    const { PDFDocument, StandardFonts, rgb } = global.PDFLib;
    const pdfDoc = await PDFDocument.load(new Uint8Array(await fileB.arrayBuffer()), { ignoreEncryption: true });
    const pages = pdfDoc.getPages();
    const fontReg = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    for (const ch of allChanges) {
      const p = pages[ch.page - 1];
      if (!p) continue;
      const { width, height } = p.getSize();
      const boxes = ch.boxesB.length ? ch.boxesB : ch.boxesA;
      const col = ch.type === 'removed' ? rgb(0.94, 0.27, 0.27) : ch.type === 'added' ? rgb(0.06, 0.72, 0.5) : rgb(0.96, 0.62, 0.04);
      for (const b of boxes) {
        const x = b.nx * width;
        const w = Math.max(4, b.nw * width);
        const h = Math.max(6, b.nh * height);
        const y = height - (b.ny * height) - h;
        p.drawRectangle({ x, y, width: w, height: h, color: col, opacity: 0.28, borderColor: col, borderWidth: 0.7, borderOpacity: 0.85 });
      }
    }

    buildSummaryPages(pdfDoc, fontReg, fontBold, rgb, fileA, fileB, allChanges);
    return new Blob([await pdfDoc.save({ useObjectStreams: true })], { type: 'application/pdf' });
  }

  async function exportSideBySideReport(fileA, fileB, docA, docB, pageDataMap, allChanges, onProgress) {
    const { PDFDocument, StandardFonts, rgb } = global.PDFLib;
    const outDoc = await PDFDocument.create();
    const fontReg = await outDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await outDoc.embedFont(StandardFonts.HelveticaBold);
    const total = Math.max(docA.numPages, docB.numPages);
    const W = 841.89, H = 595.28; // Landscape A4

    for (let p = 1; p <= total; p++) {
      if (onProgress) onProgress(p, total, `Rendering page ${p}/${total}…`);
      const page = outDoc.addPage([W, H]);
      const pInfo = pageDataMap.get(p) || { changes: [] };

      page.drawRectangle({ x: 0, y: H - 30, width: W, height: 30, color: rgb(0.95, 0.97, 0.99) });
      page.drawText(sanitizeWinAnsi(`Original: Page ${p <= docA.numPages ? p : '—'}   |   Revised: Page ${p <= docB.numPages ? p : '—'}   |   ${pInfo.changes.length} change${pInfo.changes.length === 1 ? '' : 's'}`), {
        x: 24, y: H - 20, size: 10, font: fontBold, color: rgb(0.1, 0.14, 0.22)
      });

      const renderMarked = async (doc, side) => {
        if (p > doc.numPages) return null;
        const { canvas } = await pdf.renderPdfPageToCanvas(doc, p, { scale: 1.25 });
        const ov = document.createElement('canvas');
        ov.width = canvas.width; ov.height = canvas.height;
        const octx = ov.getContext('2d');
        octx.drawImage(canvas, 0, 0);
        const markC = document.createElement('canvas');
        markC.width = canvas.width; markC.height = canvas.height;
        drawHighlights(markC.getContext('2d'), canvas.width, canvas.height, pInfo.changes, side, null, null, true, false);
        octx.drawImage(markC, 0, 0);
        const bytes = await new Promise(res => ov.toBlob(b => b.arrayBuffer().then(res), 'image/jpeg', 0.86));
        return outDoc.embedJpg(bytes);
      };

      const imgA = await renderMarked(docA, 'A');
      const imgB = await renderMarked(docB, 'B');
      const slotW = (W - 60) / 2, slotH = H - 56;

      const drawInSlot = (img, slotX) => {
        if (!img) {
          page.drawRectangle({ x: slotX, y: 18, width: slotW, height: slotH, borderColor: rgb(0.85, 0.88, 0.92), borderWidth: 1 });
          page.drawText('No matching page', { x: slotX + slotW / 2 - 42, y: 18 + slotH / 2, size: 10, font: fontReg, color: rgb(0.55, 0.6, 0.68) });
          return;
        }
        const sc = Math.min(slotW / img.width, slotH / img.height);
        const dw = img.width * sc, dh = img.height * sc;
        page.drawImage(img, { x: slotX + (slotW - dw) / 2, y: 18 + (slotH - dh) / 2, width: dw, height: dh });
      };

      drawInSlot(imgA, 22);
      drawInSlot(imgB, 38 + slotW);
      if (p % 2 === 0) await yieldToUI();
    }

    buildSummaryPages(outDoc, fontReg, fontBold, rgb, fileA, fileB, allChanges);
    return new Blob([await outDoc.save({ useObjectStreams: true })], { type: 'application/pdf' });
  }

  function buildChangesCsv(allChanges) {
    const q = (s) => `"${String(s || '').replace(/"/g, '""')}"`;
    const rows = ['Page,Type,Original,Revised'];
    for (const c of allChanges) rows.push([c.page, c.type, q(c.oldText), q(c.newText)].join(','));
    return rows.join('\r\n');
  }

  function buildChangesTxt(fileA, fileB, allChanges) {
    const lines = [
      `PDF Comparison Report`,
      `Original: ${fileA.name}`,
      `Revised:  ${fileB.name}`,
      `Changes:  ${allChanges.length}`,
      '------------------------------------------------------------'
    ];
    for (const c of allChanges) {
      if (c.type === 'changed') lines.push(`[Page ${c.page}] CHANGED: "${c.oldText}"  -->  "${c.newText}"`);
      else if (c.type === 'removed') lines.push(`[Page ${c.page}] REMOVED: "${c.oldText}"`);
      else lines.push(`[Page ${c.page}] ADDED:   "${c.newText}"`);
    }
    return lines.join('\n');
  }

  /* ---- 7. Main Compare PDF Workspace ---- */
  function mountComparePdf(root, { initialFiles = [], onChainTool }) {
    root.innerHTML = `
      <div id="cmp-upload-stage"></div>
      <div id="cmp-studio" class="hidden">
        <div class="workspace-layout cmp-layout">
          <div class="ws-main-card">
            <div class="toolbar-strip">
              <div class="toolbar-group">
                <div class="seg-group" id="cmp-view-modes">
                  <button type="button" class="seg-btn active" data-vm="side">Side by Side</button>
                  <button type="button" class="seg-btn" data-vm="overlay">Overlay</button>
                  <button type="button" class="seg-btn" data-vm="slider">Slider</button>
                  <button type="button" class="seg-btn" data-vm="text">Text Diff</button>
                </div>
              </div>
              <div class="toolbar-group">
                <button type="button" class="btn btn-secondary btn-xs" id="cmp-prev-pg">←</button>
                <span class="fmt-chip" id="cmp-pg-lbl">1 / 1</span>
                <button type="button" class="btn btn-secondary btn-xs" id="cmp-next-pg">→</button>
                <button type="button" class="btn btn-secondary btn-xs" id="cmp-swap" title="Swap Original & Revised">⇄ Swap</button>
                <button type="button" class="btn btn-secondary btn-xs" id="cmp-reset">Change Files</button>
              </div>
            </div>

            <div class="cmp-files-bar">
              <span class="cmp-file-tag orig"><span class="cmp-dot red"></span><strong id="cmp-name-a">Original</strong></span>
              <span class="cmp-file-tag rev"><span class="cmp-dot green"></span><strong id="cmp-name-b">Revised</strong></span>
              <span class="fmt-chip hidden" id="cmp-scan-badge">Visual diff active</span>
            </div>

            <div id="cmp-stage-body" class="cmp-stage-body"></div>
          </div>

          <div class="ws-panel-card">
            <div class="cmp-summary-row" id="cmp-filter-chips">
              <button type="button" class="qchip active" data-flt="all" id="cmp-cnt-all">All (0)</button>
              <button type="button" class="qchip" data-flt="changed" id="cmp-cnt-chg">Changed 0</button>
              <button type="button" class="qchip" data-flt="added" id="cmp-cnt-add">+0</button>
              <button type="button" class="qchip" data-flt="removed" id="cmp-cnt-rem">-0</button>
            </div>

            <div class="cmp-nav-bar">
              <button type="button" class="btn btn-secondary btn-xs" id="cmp-prev-chg">‹ Prev</button>
              <span class="fmt-chip" id="cmp-chg-idx">0 / 0</span>
              <button type="button" class="btn btn-secondary btn-xs" id="cmp-next-chg">Next ›</button>
            </div>

            <div class="cmp-changes-list" id="cmp-changes-list"></div>

            <details class="tool-settings" style="margin-top:12px;">
              <summary>⚙ Settings</summary>
              <div class="tool-settings-body">
                <label class="checkbox-row"><input type="checkbox" id="cmp-opt-text" checked><span>Show text highlights</span></label>
                <label class="checkbox-row"><input type="checkbox" id="cmp-opt-vis"><span>Show visual pixel diff</span></label>
                <label class="checkbox-row"><input type="checkbox" id="cmp-opt-case"><span>Ignore case</span></label>
                <div class="field" style="margin-top:8px;">
                  <label class="field-label"><span>Pixel Sensitivity</span><span class="range-value" id="cmp-sens-val">28</span></label>
                  <input type="range" class="range" id="cmp-sens" min="10" max="80" value="28">
                </div>
              </div>
            </details>

            <div class="field" style="margin-top:10px;">
              <label class="field-label">Export Format</label>
              <select class="select" id="cmp-export-fmt">
                <option value="annotated">Annotated PDF (Searchable)</option>
                <option value="side-by-side">Side-by-Side Report (PDF)</option>
                <option value="csv">Change List (CSV)</option>
                <option value="txt">Change List (TXT)</option>
                <option value="png">Current View (PNG)</option>
              </select>
            </div>
            <button type="button" class="btn btn-primary btn-lg btn-block" id="cmp-export-btn">Export Result</button>
          </div>
        </div>
      </div>
      <div id="cmp-progress" class="mt-2"></div>
      <div id="cmp-results"></div>
    `;

    const uploadStage = root.querySelector('#cmp-upload-stage');
    const studio = root.querySelector('#cmp-studio');
    const stageBody = root.querySelector('#cmp-stage-body');
    const listEl = root.querySelector('#cmp-changes-list');
    const progressEl = root.querySelector('#cmp-progress');
    const resultsEl = root.querySelector('#cmp-results');

    let fileA = null, fileB = null;
    let docA = null, docB = null;
    let totalPages = 0, currentPage = 1;
    let viewMode = 'side'; // 'side' | 'overlay' | 'slider' | 'text'
    let filterType = 'all';
    let allChanges = [];
    let pageDataMap = new Map(); // pageNum -> { ops, changes, wordsA, wordsB, isScan }
    let activeChangeId = null;
    let lastRendered = { canvasA: null, canvasB: null, diffCanvas: null, visualBoxes: [] };

    const renderDualUpload = () => {
      studio.classList.add('hidden');
      uploadStage.classList.remove('hidden');
      uploadStage.innerHTML = `
        <div class="ws-main-card">
          <div class="cmp-dual-drop">
            <div class="cmp-drop-slot">
              <div class="cmp-slot-head"><span class="cmp-dot red"></span><strong>Original PDF (First file)</strong></div>
              <div id="cmp-drop-a"></div>
            </div>
            <div class="cmp-drop-slot">
              <div class="cmp-slot-head"><span class="cmp-dot green"></span><strong>Revised PDF (Second file)</strong></div>
              <div id="cmp-drop-b"></div>
            </div>
          </div>
        </div>
      `;

      const mountSlot = (slotSel, fileRef, onPicked, id) => {
        const box = uploadStage.querySelector(slotSel);
        if (fileRef) {
          box.innerHTML = `
            <div class="file-pill-bar" style="margin:0;">
              <div class="toolbar-group"><strong>${escapeHtml(fileRef.name)}</strong><span class="fmt-chip">${formatBytes(fileRef.size)}</span></div>
              <button type="button" class="btn btn-secondary btn-xs" data-clr>✕</button>
            </div>
          `;
          box.querySelector('[data-clr]').addEventListener('click', () => {
            if (id === 'a') fileA = null; else fileB = null;
            renderDualUpload();
          });
        } else {
          ui.renderDropZone(box, { title: id === 'a' ? 'Drop Original PDF' : 'Drop Revised PDF', desc: '100% private in browser', accept: '.pdf', id: `cmp-in-${id}`, compact: false }, files => {
            const f = files[0];
            if (!f || detectFileType(f) !== 'pdf') return showToast('PDF files only.', 'warning');
            onPicked(f);
          });
        }
      };

      mountSlot('#cmp-drop-a', fileA, f => { fileA = f; if (fileA && fileB) runComparison(); else renderDualUpload(); }, 'a');
      mountSlot('#cmp-drop-b', fileB, f => { fileB = f; if (fileA && fileB) runComparison(); else renderDualUpload(); }, 'b');
    };

    const getFilteredChanges = () => filterType === 'all' ? allChanges : allChanges.filter(c => c.type === filterType);

    const updateSummaryAndList = () => {
      const chg = allChanges.filter(c => c.type === 'changed').length;
      const add = allChanges.filter(c => c.type === 'added').length;
      const rem = allChanges.filter(c => c.type === 'removed').length;
      root.querySelector('#cmp-cnt-all').textContent = `All (${allChanges.length})`;
      root.querySelector('#cmp-cnt-chg').textContent = `Changed ${chg}`;
      root.querySelector('#cmp-cnt-add').textContent = `+${add}`;
      root.querySelector('#cmp-cnt-rem').textContent = `-${rem}`;

      const filtered = getFilteredChanges();
      const idx = activeChangeId ? filtered.findIndex(c => c.id === activeChangeId) : -1;
      root.querySelector('#cmp-chg-idx').textContent = filtered.length ? `${idx >= 0 ? idx + 1 : 0} / ${filtered.length}` : '0 / 0';

      if (!filtered.length) {
        listEl.innerHTML = `<div class="layer-empty">${allChanges.length ? 'No changes in this filter' : 'No text differences found'}</div>`;
        return;
      }

      listEl.innerHTML = filtered.map(c => {
        const isAct = c.id === activeChangeId;
        const snippet = c.type === 'changed'
          ? `<span class="cmp-del-sn">${escapeHtml(c.oldText.slice(0, 46))}</span> → <span class="cmp-add-sn">${escapeHtml(c.newText.slice(0, 46))}</span>`
          : c.type === 'removed'
            ? `<span class="cmp-del-sn">− ${escapeHtml(c.oldText.slice(0, 88))}</span>`
            : `<span class="cmp-add-sn">+ ${escapeHtml(c.newText.slice(0, 88))}</span>`;
        return `
          <button type="button" class="cmp-change-item ${isAct ? 'active' : ''}" data-cid="${c.id}">
            <div class="cmp-ci-head">
              <span class="cmp-ci-badge ${c.type}">${c.type}</span>
              <span class="cmp-ci-pg">Page ${c.page}</span>
            </div>
            <div class="cmp-ci-body">${snippet}</div>
          </button>
        `;
      }).join('');

      listEl.querySelectorAll('[data-cid]').forEach(btn => btn.addEventListener('click', () => {
        selectChange(btn.dataset.cid);
      }));
    };

    const selectChange = async (cid) => {
      const target = allChanges.find(c => c.id === cid);
      if (!target) return;
      activeChangeId = cid;
      if (target.page !== currentPage) {
        currentPage = target.page;
        await renderCurrentView();
      } else {
        redrawCurrentOverlays();
      }
      updateSummaryAndList();
      listEl.querySelector(`[data-cid="${cid}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };

    const redrawCurrentOverlays = () => {
      const pInfo = pageDataMap.get(currentPage) || { changes: [] };
      const showText = root.querySelector('#cmp-opt-text').checked;
      const showVis = root.querySelector('#cmp-opt-vis').checked;
      const ovA = stageBody.querySelector('#cmp-ov-a');
      const ovB = stageBody.querySelector('#cmp-ov-b');
      if (ovA) drawHighlights(ovA.getContext('2d'), ovA.width, ovA.height, pInfo.changes, 'A', activeChangeId, lastRendered.visualBoxes, showText, showVis);
      if (ovB) drawHighlights(ovB.getContext('2d'), ovB.width, ovB.height, pInfo.changes, 'B', activeChangeId, lastRendered.visualBoxes, showText, showVis);
    };

    const renderCurrentView = async () => {
      if (!docA || !docB) return;
      const pInfo = pageDataMap.get(currentPage) || { ops: [], changes: [], isScan: false };
      root.querySelector('#cmp-pg-lbl').textContent = `${currentPage} / ${totalPages} · ${pInfo.changes.length} diff`;
      root.querySelector('#cmp-prev-pg').disabled = currentPage <= 1;
      root.querySelector('#cmp-next-pg').disabled = currentPage >= totalPages;
      root.querySelector('#cmp-scan-badge').classList.toggle('hidden', !pInfo.isScan);

      if (viewMode === 'text') {
        const html = pInfo.ops.length
          ? pInfo.ops.map(op => {
              if (op.kind === 'eq') return escapeHtml(op.a.text);
              if (op.kind === 'del') return `<del class="cmp-inline-del">${escapeHtml(op.a.text)}</del>`;
              return `<ins class="cmp-inline-ins">${escapeHtml(op.b.text)}</ins>`;
            }).join(' ')
          : '<div class="layer-empty">No extractable text on this page — switch to Overlay or Slider for visual diff.</div>';
        stageBody.innerHTML = `
          <div class="cmp-text-diff-box">
            <div class="toolbar-strip" style="margin-bottom:10px;">
              <span class="live-preview-bar" style="margin:0;">Page ${currentPage} Word-by-Word Redline</span>
              <button type="button" class="btn btn-secondary btn-xs" id="cmp-copy-txt">Copy Page Diff</button>
            </div>
            <div class="cmp-redline-body">${html}</div>
          </div>
        `;
        stageBody.querySelector('#cmp-copy-txt')?.addEventListener('click', async () => {
          const txt = pInfo.ops.map(op => op.kind === 'eq' ? op.a.text : op.kind === 'del' ? `[-${op.a.text}-]` : `[+${op.b.text}+]`).join(' ');
          try { await navigator.clipboard.writeText(txt); showToast('Copied page diff', 'success', 1500); } catch (_) {}
        });
        return;
      }

      stageBody.innerHTML = '<div style="display:flex;justify-content:center;padding:70px;"><div class="spinner dark" style="width:30px;height:30px;border-width:3px;"></div></div>';
      const scale = 1.25;
      const rA = currentPage <= docA.numPages ? await pdf.renderPdfPageToCanvas(docA, currentPage, { scale }) : null;
      const rB = currentPage <= docB.numPages ? await pdf.renderPdfPageToCanvas(docB, currentPage, { scale }) : null;
      const sens = parseInt(root.querySelector('#cmp-sens').value, 10) || 28;
      const vis = buildVisualDiff(rA?.canvas, rB?.canvas, sens);
      lastRendered = { canvasA: rA?.canvas || null, canvasB: rB?.canvas || null, diffCanvas: vis.canvas, visualBoxes: vis.visualBoxes };

      if (viewMode === 'side') {
        stageBody.innerHTML = `
          <div class="cmp-side-grid">
            <div class="cmp-pane">
              <div class="cmp-pane-head"><span class="cmp-dot red"></span>Original · Page ${currentPage <= docA.numPages ? currentPage : '—'}</div>
              <div class="cmp-canvas-shell" id="cmp-shell-a"></div>
            </div>
            <div class="cmp-pane">
              <div class="cmp-pane-head"><span class="cmp-dot green"></span>Revised · Page ${currentPage <= docB.numPages ? currentPage : '—'}</div>
              <div class="cmp-canvas-shell" id="cmp-shell-b"></div>
            </div>
          </div>
        `;
        const mountCanvas = (shellSel, baseCanvas, ovId, side) => {
          const sh = stageBody.querySelector(shellSel);
          if (!baseCanvas) { sh.innerHTML = '<div class="layer-empty">No page at this index</div>'; return; }
          const wrap = document.createElement('div');
          wrap.className = 'cmp-page-wrap';
          baseCanvas.className = 'cmp-base-canvas';
          const ov = document.createElement('canvas');
          ov.id = ovId;
          ov.className = 'cmp-ov-canvas';
          ov.width = baseCanvas.width;
          ov.height = baseCanvas.height;
          ov.addEventListener('click', e => {
            const rect = ov.getBoundingClientRect();
            const nx = (e.clientX - rect.left) / rect.width;
            const ny = (e.clientY - rect.top) / rect.height;
            const hit = pInfo.changes.find(ch => (side === 'A' ? ch.boxesA : ch.boxesB).some(b => nx >= b.nx - 0.01 && nx <= b.nx + b.nw + 0.01 && ny >= b.ny - 0.01 && ny <= b.ny + b.nh + 0.01));
            if (hit) selectChange(hit.id);
          });
          wrap.appendChild(baseCanvas);
          wrap.appendChild(ov);
          sh.appendChild(wrap);
        };
        mountCanvas('#cmp-shell-a', rA?.canvas, 'cmp-ov-a', 'A');
        mountCanvas('#cmp-shell-b', rB?.canvas, 'cmp-ov-b', 'B');
        redrawCurrentOverlays();
      } else if (viewMode === 'overlay') {
        stageBody.innerHTML = `
          <div class="cmp-overlay-wrap">
            <div class="toolbar-strip" style="margin-bottom:8px;">
              <span class="fmt-chip">Visual diff: ${vis.diffPct}% pixels changed</span>
              <span style="font-size:0.76rem;color:var(--text-secondary);"><span class="cmp-dot red"></span> Original only &nbsp; <span class="cmp-dot green"></span> Revised only &nbsp; <span class="cmp-dot amber"></span> Color shift</span>
            </div>
            <div class="cmp-canvas-shell" id="cmp-shell-ov"></div>
          </div>
        `;
        vis.canvas.className = 'cmp-base-canvas';
        stageBody.querySelector('#cmp-shell-ov').appendChild(vis.canvas);
      } else if (viewMode === 'slider') {
        const urlA = rA?.canvas ? rA.canvas.toDataURL('image/png') : '';
        const urlB = rB?.canvas ? rB.canvas.toDataURL('image/png') : '';
        stageBody.innerHTML = `
          <div class="compare-box" style="max-height:620px;background:#1e293b;padding:12px;">
            <div class="compare-inner" style="max-height:590px;">
              <img src="${urlA || urlB}" alt="Original" style="max-height:590px;">
              <div class="compare-after-wrap" id="cmp-sl-after"><img src="${urlB || urlA}" alt="Revised" style="max-height:590px;"></div>
              <div class="compare-handle" id="cmp-sl-handle"></div>
              <span class="compare-label left">Original</span>
              <span class="compare-label right">Revised</span>
              <input type="range" class="compare-range" id="cmp-sl-range" min="0" max="100" value="50" aria-label="Compare slider">
            </div>
          </div>
        `;
        stageBody.querySelector('#cmp-sl-range').addEventListener('input', e => {
          stageBody.querySelector('#cmp-sl-after').style.clipPath = `inset(0 0 0 ${e.target.value}%)`;
          stageBody.querySelector('#cmp-sl-handle').style.left = `${e.target.value}%`;
        });
      }
    };

    const runComparison = async () => {
      if (!fileA || !fileB) return;
      uploadStage.classList.add('hidden');
      studio.classList.remove('hidden');
      resultsEl.innerHTML = '';
      root.querySelector('#cmp-name-a').textContent = fileA.name;
      root.querySelector('#cmp-name-b').textContent = fileB.name;

      const tracker = ui.createProgressTracker(progressEl);
      tracker.update(1, 3, 'Loading PDFs…');

      try {
        docA?.destroy?.(); docB?.destroy?.();
        docA = await pdf.loadPdfJsDoc(fileA);
        docB = await pdf.loadPdfJsDoc(fileB);
        totalPages = Math.max(docA.numPages, docB.numPages);
        pageDataMap = new Map();
        allChanges = [];
        const ignoreCase = root.querySelector('#cmp-opt-case').checked;
        let anyScan = false;

        for (let p = 1; p <= totalPages; p++) {
          tracker.update(p, totalPages, `Comparing page ${p}/${totalPages}…`);
          const wA = await extractPageWords(docA, p);
          const wB = await extractPageWords(docB, p);
          const isScan = (wA.words.length === 0 && p <= docA.numPages) || (wB.words.length === 0 && p <= docB.numPages);
          if (isScan) anyScan = true;
          const ops = diffWordArrays(wA.words, wB.words, { ignoreCase });
          const changes = groupPageOps(ops, p);
          pageDataMap.set(p, { ops, changes, wordsA: wA.words, wordsB: wB.words, isScan });
          allChanges.push(...changes);
          if (p % 3 === 0) await yieldToUI();
        }

        if (anyScan && allChanges.length === 0) {
          root.querySelector('#cmp-opt-vis').checked = true;
        }
        currentPage = allChanges.length ? allChanges[0].page : 1;
        activeChangeId = allChanges.length ? allChanges[0].id : null;

        tracker.done(`Found ${allChanges.length} difference${allChanges.length === 1 ? '' : 's'}`);
        setTimeout(() => tracker.remove(), 700);
        updateSummaryAndList();
        await renderCurrentView();
      } catch (err) {
        tracker.remove();
        showToast(err.message || 'Could not compare PDFs', 'error');
        renderDualUpload();
      }
    };

    // Controls wiring
    root.querySelectorAll('#cmp-view-modes [data-vm]').forEach(btn => btn.addEventListener('click', () => {
      root.querySelectorAll('#cmp-view-modes [data-vm]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      viewMode = btn.dataset.vm;
      renderCurrentView();
    }));

    root.querySelectorAll('#cmp-filter-chips [data-flt]').forEach(btn => btn.addEventListener('click', () => {
      root.querySelectorAll('#cmp-filter-chips [data-flt]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      filterType = btn.dataset.flt;
      updateSummaryAndList();
    }));

    root.querySelector('#cmp-prev-pg').addEventListener('click', () => { if (currentPage > 1) { currentPage--; renderCurrentView(); } });
    root.querySelector('#cmp-next-pg').addEventListener('click', () => { if (currentPage < totalPages) { currentPage++; renderCurrentView(); } });

    const stepChange = (delta) => {
      const filtered = getFilteredChanges();
      if (!filtered.length) return;
      const curIdx = filtered.findIndex(c => c.id === activeChangeId);
      const nextIdx = curIdx < 0 ? 0 : (curIdx + delta + filtered.length) % filtered.length;
      selectChange(filtered[nextIdx].id);
    };
    root.querySelector('#cmp-prev-chg').addEventListener('click', () => stepChange(-1));
    root.querySelector('#cmp-next-chg').addEventListener('click', () => stepChange(1));

    root.querySelector('#cmp-swap').addEventListener('click', () => {
      if (!fileA || !fileB) return;
      const tmp = fileA; fileA = fileB; fileB = tmp;
      runComparison();
    });
    root.querySelector('#cmp-reset').addEventListener('click', () => {
      docA?.destroy?.(); docB?.destroy?.(); docA = null; docB = null;
      fileA = null; fileB = null; resultsEl.innerHTML = '';
      renderDualUpload();
    });

    root.querySelector('#cmp-opt-text').addEventListener('change', redrawCurrentOverlays);
    root.querySelector('#cmp-opt-vis').addEventListener('change', redrawCurrentOverlays);
    root.querySelector('#cmp-opt-case').addEventListener('change', () => { if (fileA && fileB) runComparison(); });
    root.querySelector('#cmp-sens').addEventListener('input', e => {
      root.querySelector('#cmp-sens-val').textContent = e.target.value;
      if (fileA && fileB && (viewMode === 'overlay' || root.querySelector('#cmp-opt-vis').checked)) renderCurrentView();
    });

    root.querySelector('#cmp-export-btn').addEventListener('click', async () => {
      if (!fileA || !fileB) return;
      const fmt = root.querySelector('#cmp-export-fmt').value;
      const btn = root.querySelector('#cmp-export-btn');
      btn.disabled = true;
      const tracker = ui.createProgressTracker(progressEl);
      tracker.update(1, 2, 'Generating export…');
      try {
        const base = getBaseName(fileB.name);
        if (fmt === 'annotated') {
          const blob = await exportAnnotatedPdf(fileA, fileB, allChanges);
          tracker.done('Done'); setTimeout(() => tracker.remove(), 500);
          ui.renderResultsCenter(resultsEl, {
            headline: 'Annotated Comparison PDF',
            outputs: [{ originalName: `${base}_compared.pdf`, ext: 'pdf', blob, note: `${allChanges.length} changes` }],
            onChainTool
          });
        } else if (fmt === 'side-by-side') {
          const blob = await exportSideBySideReport(fileA, fileB, docA, docB, pageDataMap, allChanges, (c, t, m) => tracker.update(c, t, m));
          tracker.done('Done'); setTimeout(() => tracker.remove(), 500);
          ui.renderResultsCenter(resultsEl, {
            headline: 'Side-by-Side Report PDF',
            outputs: [{ originalName: `${base}_report.pdf`, ext: 'pdf', blob, note: `${totalPages} ${totalPages === 1 ? 'page' : 'pages'} + summary` }],
            onChainTool
          });
        } else if (fmt === 'csv') {
          const csv = buildChangesCsv(allChanges);
          tracker.done('Done'); setTimeout(() => tracker.remove(), 500);
          ui.renderResultsCenter(resultsEl, {
            headline: 'Change List (CSV)',
            outputs: [{ originalName: `${base}_changes.csv`, ext: 'csv', blob: new Blob([csv], { type: 'text/csv;charset=utf-8' }), note: `${allChanges.length} rows`, textContent: csv }]
          });
        } else if (fmt === 'txt') {
          const txt = buildChangesTxt(fileA, fileB, allChanges);
          tracker.done('Done'); setTimeout(() => tracker.remove(), 500);
          ui.renderResultsCenter(resultsEl, {
            headline: 'Change List (TXT)',
            outputs: [{ originalName: `${base}_changes.txt`, ext: 'txt', blob: new Blob([txt], { type: 'text/plain;charset=utf-8' }), note: `${allChanges.length} changes`, textContent: txt }]
          });
        } else if (fmt === 'png') {
          let snapCanvas = lastRendered.diffCanvas;
          if (viewMode === 'side' && (lastRendered.canvasA || lastRendered.canvasB)) {
            const cA = lastRendered.canvasA, cB = lastRendered.canvasB;
            const gap = 16;
            const out = document.createElement('canvas');
            out.width = (cA?.width || 0) + (cB?.width || 0) + gap;
            out.height = Math.max(cA?.height || 1, cB?.height || 1);
            const ctx = out.getContext('2d');
            ctx.fillStyle = '#0f172a'; ctx.fillRect(0, 0, out.width, out.height);
            const pInfo = pageDataMap.get(currentPage) || { changes: [] };
            if (cA) {
              ctx.drawImage(cA, 0, 0);
              const ov = document.createElement('canvas'); ov.width = cA.width; ov.height = cA.height;
              drawHighlights(ov.getContext('2d'), cA.width, cA.height, pInfo.changes, 'A', activeChangeId, lastRendered.visualBoxes, root.querySelector('#cmp-opt-text').checked, root.querySelector('#cmp-opt-vis').checked);
              ctx.drawImage(ov, 0, 0);
            }
            if (cB) {
              const ox = (cA?.width || 0) + gap;
              ctx.drawImage(cB, ox, 0);
              const ov = document.createElement('canvas'); ov.width = cB.width; ov.height = cB.height;
              drawHighlights(ov.getContext('2d'), cB.width, cB.height, pInfo.changes, 'B', activeChangeId, lastRendered.visualBoxes, root.querySelector('#cmp-opt-text').checked, root.querySelector('#cmp-opt-vis').checked);
              ctx.drawImage(ov, ox, 0);
            }
            snapCanvas = out;
          }
          if (!snapCanvas) throw new Error('Switch to a visual view first to export PNG.');
          const blob = await new Promise(res => snapCanvas.toBlob(res, 'image/png'));
          tracker.done('Done'); setTimeout(() => tracker.remove(), 500);
          ui.renderResultsCenter(resultsEl, {
            headline: 'Comparison Snapshot (PNG)',
            outputs: [{ originalName: `${base}_page${currentPage}_diff.png`, ext: 'png', blob, note: `Page ${currentPage}` }]
          });
        }
      } catch (err) {
        tracker.remove();
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    // Support initial files (1 file populates Original, 2 files compare immediately!)
    const pdfInitial = initialFiles.filter(f => detectFileType(f) === 'pdf');
    if (pdfInitial.length >= 2) {
      fileA = pdfInitial[0];
      fileB = pdfInitial[1];
      runComparison();
    } else {
      if (pdfInitial.length === 1) fileA = pdfInitial[0];
      renderDualUpload();
    }

    return () => { docA?.destroy?.(); docB?.destroy?.(); };
  }

  FCPro.pdfTools = Object.assign(FCPro.pdfTools || {}, {
    'compare-pdf': mountComparePdf
  });
})(window);
