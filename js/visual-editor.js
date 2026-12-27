/* ==========================================================================
   FileCraft Pro — Interactive Visual PDF Editor & Signer (Layer-Based)
   - True Layer system: Text, Draw, Highlight, Rect, Circle, Arrow, Redact, Image
   - Live property editing for selected layer (text, font, size, color, opacity, bold, stroke)
   - Drag to move, corner handle to resize, z-order reorder, visibility toggle
   - Directional page-turn animations & tactile ripple feedback
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const { createHistoryStack, showToast } = FCPro.utils;

  const imgCache = new Map();

  function loadCachedImage(dataUrl) {
    if (imgCache.has(dataUrl)) return Promise.resolve(imgCache.get(dataUrl));
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => { imgCache.set(dataUrl, img); resolve(img); };
      img.onerror = reject;
      img.src = dataUrl;
    });
  }

  function cssFontFor(family) {
    if (family === 'TimesRoman') return 'Georgia, "Times New Roman", serif';
    if (family === 'Courier') return '"JetBrains Mono", "Courier New", monospace';
    return 'Inter, Helvetica, Arial, sans-serif';
  }

  function isResizable(a) {
    return a && ['rect', 'whiteout', 'highlight', 'circle', 'image'].includes(a.type);
  }

  function getAnnotBounds(a, w, h) {
    if (['rect', 'whiteout', 'highlight', 'circle', 'image'].includes(a.type)) {
      return { x: a.x * w, y: a.y * h, w: a.w * w, h: a.h * h };
    }
    if (a.type === 'line' || a.type === 'arrow') {
      const x1 = a.x1 * w, y1 = a.y1 * h, x2 = a.x2 * w, y2 = a.y2 * h;
      return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.max(12, Math.abs(x2 - x1)), h: Math.max(12, Math.abs(y2 - y1)) };
    }
    if (a.type === 'draw' && a.points?.length) {
      const xs = a.points.map(p => p.x * w);
      const ys = a.points.map(p => p.y * h);
      const minX = Math.min(...xs), maxX = Math.max(...xs);
      const minY = Math.min(...ys), maxY = Math.max(...ys);
      return { x: minX, y: minY, w: Math.max(12, maxX - minX), h: Math.max(12, maxY - minY) };
    }
    if (a.type === 'text') {
      const size = (a.fontSize || 18) * (w / (a.refWidth || 600));
      const lines = String(a.text || '').split('\n');
      const maxLen = Math.max(...lines.map(l => l.length), 3);
      return { x: a.x * w, y: a.y * h, w: maxLen * size * 0.62, h: lines.length * size * 1.25 };
    }
    return null;
  }

  function renderAnnotationsToCtx(ctx, list, w, h, selectedId = null, ripple = null) {
    if (list && list.length) {
      for (const a of list) {
        if (!a || a.visible === false) continue;
        ctx.save();
        ctx.globalAlpha = a.opacity ?? 1;
        const color = a.color || '#0f172a';
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = a.lineWidth || 2.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        if (a.type === 'whiteout') {
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(a.x * w, a.y * h, a.w * w, a.h * h);
        } else if (a.type === 'highlight') {
          ctx.globalAlpha = a.opacity ?? 0.35;
          ctx.fillRect(a.x * w, a.y * h, a.w * w, a.h * h);
        } else if (a.type === 'rect') {
          if (a.fill) {
            ctx.save();
            ctx.globalAlpha = (a.opacity ?? 1) * 0.22;
            ctx.fillRect(a.x * w, a.y * h, a.w * w, a.h * h);
            ctx.restore();
          }
          ctx.strokeRect(a.x * w, a.y * h, a.w * w, a.h * h);
        } else if (a.type === 'circle') {
          ctx.beginPath();
          ctx.ellipse((a.x + a.w / 2) * w, (a.y + a.h / 2) * h, Math.abs(a.w * w) / 2, Math.abs(a.h * h) / 2, 0, 0, Math.PI * 2);
          ctx.stroke();
        } else if (a.type === 'line' || a.type === 'arrow') {
          const x1 = a.x1 * w, y1 = a.y1 * h, x2 = a.x2 * w, y2 = a.y2 * h;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          if (a.type === 'arrow') {
            const ang = Math.atan2(y2 - y1, x2 - x1);
            const len = 10 + (a.lineWidth || 2.5) * 1.4;
            ctx.beginPath();
            ctx.moveTo(x2, y2);
            ctx.lineTo(x2 - len * Math.cos(ang - 0.45), y2 - len * Math.sin(ang - 0.45));
            ctx.moveTo(x2, y2);
            ctx.lineTo(x2 - len * Math.cos(ang + 0.45), y2 - len * Math.sin(ang + 0.45));
            ctx.stroke();
          }
        } else if (a.type === 'draw' && a.points?.length > 1) {
          ctx.beginPath();
          ctx.moveTo(a.points[0].x * w, a.points[0].y * h);
          for (let i = 1; i < a.points.length; i++) ctx.lineTo(a.points[i].x * w, a.points[i].y * h);
          ctx.stroke();
        } else if (a.type === 'text') {
          const size = (a.fontSize || 18) * (w / (a.refWidth || 600));
          ctx.font = `${a.bold ? '700' : '400'} ${size}px ${cssFontFor(a.fontFamily)}`;
          ctx.textBaseline = 'top';
          String(a.text || '').split('\n').forEach((line, idx) => ctx.fillText(line, a.x * w, a.y * h + idx * size * 1.25));
        } else if (a.type === 'image' && a.dataUrl) {
          const img = imgCache.get(a.dataUrl);
          if (img) ctx.drawImage(img, a.x * w, a.y * h, a.w * w, a.h * h);
        }

        if (selectedId && a.id === selectedId) {
          const b = getAnnotBounds(a, w, h);
          if (b) {
            ctx.globalAlpha = 1;
            ctx.strokeStyle = '#2563eb';
            ctx.lineWidth = 1.6;
            ctx.setLineDash([5, 4]);
            ctx.strokeRect(b.x - 4, b.y - 4, b.w + 8, b.h + 8);
            ctx.setLineDash([]);
            if (isResizable(a)) {
              const hx = b.x + b.w + 4;
              const hy = b.y + b.h + 4;
              ctx.fillStyle = '#2563eb';
              ctx.beginPath();
              ctx.arc(hx, hy, 6.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = 2;
              ctx.stroke();
            }
          }
        }
        ctx.restore();
      }
    }

    if (ripple && ripple.progress < 1) {
      ctx.save();
      const radius = 8 + ripple.progress * 34;
      ctx.globalAlpha = (1 - ripple.progress) * 0.55;
      ctx.strokeStyle = ripple.color || '#2563eb';
      ctx.lineWidth = 2.5 * (1 - ripple.progress * 0.6);
      ctx.beginPath();
      ctx.arc(ripple.x * w, ripple.y * h, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function createEditorController(options = {}) {
    const {
      baseCanvas,
      overlayCanvas,
      stackEl,
      file,
      initialTool = 'select',
      onPageChange,
      onAnnotationsChange,
      onSelectionChange
    } = options;

    const state = {
      pdfDoc: null,
      totalPages: 0,
      currentPage: 1,
      zoom: 1.2,
      tool: initialTool,
      color: '#2563eb',
      fontFamily: 'Helvetica',
      lineWidth: 3,
      fontSize: 18,
      opacity: 1,
      bold: false,
      fillShape: false,
      textDraft: '',
      pendingImageDataUrl: null,
      pendingImageAspect: 0.35,
      annotations: {},
      selectedId: null,
      dragMode: null,
      dragStart: null,
      draftAnnot: null,
      dragMoveOffset: null,
      ripple: null,
      history: createHistoryStack(50)
    };

    const baseCtx = baseCanvas.getContext('2d');
    const ovCtx = overlayCanvas.getContext('2d');

    function getPageAnnots() {
      if (!state.annotations[state.currentPage]) state.annotations[state.currentPage] = [];
      return state.annotations[state.currentPage];
    }

    function getSelectedAnnot() {
      if (!state.selectedId) return null;
      return getPageAnnots().find(a => a.id === state.selectedId) || null;
    }

    function getTotalAnnotationCount() {
      return Object.values(state.annotations).reduce((sum, arr) => sum + (arr?.length || 0), 0);
    }

    function notifyLayers() {
      onAnnotationsChange?.(getTotalAnnotationCount(), getPageAnnots(), state.selectedId);
      onSelectionChange?.(getSelectedAnnot());
    }

    function commitHistory() {
      state.history.push(state.annotations);
      notifyLayers();
    }

    function triggerRipple(x, y, color) {
      const start = performance.now();
      const duration = 340;
      const tick = (now) => {
        const p = Math.min(1, (now - start) / duration);
        state.ripple = p < 1 ? { x, y, color, progress: p } : null;
        redrawOverlay();
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }

    function redrawOverlay() {
      const w = overlayCanvas.width;
      const h = overlayCanvas.height;
      ovCtx.clearRect(0, 0, w, h);
      const list = [...getPageAnnots()];
      if (state.draftAnnot) list.push(state.draftAnnot);
      renderAnnotationsToCtx(ovCtx, list, w, h, state.selectedId, state.ripple);
    }

    async function renderCurrentPage(direction = 0) {
      if (!state.pdfDoc) return;
      const page = await state.pdfDoc.getPage(state.currentPage);
      const viewport = page.getViewport({ scale: state.zoom });
      const w = Math.round(viewport.width);
      const h = Math.round(viewport.height);
      baseCanvas.width = w;
      baseCanvas.height = h;
      overlayCanvas.width = w;
      overlayCanvas.height = h;
      baseCtx.fillStyle = '#FFFFFF';
      baseCtx.fillRect(0, 0, w, h);
      await page.render({ canvasContext: baseCtx, viewport }).promise;

      for (const a of getPageAnnots()) {
        if (a.type === 'image' && a.dataUrl) {
          try { await loadCachedImage(a.dataUrl); } catch (_) {}
        }
      }
      redrawOverlay();

      if (stackEl && direction !== 0) {
        stackEl.classList.remove('page-anim-next', 'page-anim-prev');
        void stackEl.offsetWidth;
        stackEl.classList.add(direction > 0 ? 'page-anim-next' : 'page-anim-prev');
      }
      onPageChange?.(state.currentPage, state.totalPages, state.zoom);
      notifyLayers();
    }

    function getNormPos(e) {
      const rect = overlayCanvas.getBoundingClientRect();
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      return {
        x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
        y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height))
      };
    }

    function hitResizeHandle(pos) {
      const sel = getSelectedAnnot();
      if (!sel || sel.visible === false || !isResizable(sel)) return null;
      const w = overlayCanvas.width, h = overlayCanvas.height;
      const b = getAnnotBounds(sel, w, h);
      if (!b) return null;
      const dx = pos.x * w - (b.x + b.w + 4);
      const dy = pos.y * h - (b.y + b.h + 4);
      return Math.hypot(dx, dy) <= 13 ? sel : null;
    }

    function hitTest(pos) {
      const w = overlayCanvas.width, h = overlayCanvas.height;
      const list = getPageAnnots();
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].visible === false) continue;
        const b = getAnnotBounds(list[i], w, h);
        if (!b) continue;
        const px = pos.x * w, py = pos.y * h;
        if (px >= b.x - 6 && px <= b.x + b.w + 6 && py >= b.y - 6 && py <= b.y + b.h + 6) return list[i];
      }
      return null;
    }

    function onPointerDown(e) {
      if (e.button === 2) return;
      e.preventDefault();
      const pos = getNormPos(e);

      if (state.tool === 'select') {
        const handleHit = hitResizeHandle(pos);
        if (handleHit) {
          state.dragMode = 'resize';
          state.dragStart = pos;
          state.dragMoveOffset = { orig: JSON.parse(JSON.stringify(handleHit)) };
          return;
        }
        const hit = hitTest(pos);
        state.selectedId = hit ? hit.id : null;
        if (hit) {
          state.dragMode = 'move';
          state.dragStart = pos;
          state.dragMoveOffset = { orig: JSON.parse(JSON.stringify(hit)) };
        }
        redrawOverlay();
        notifyLayers();
        return;
      }

      if (state.tool === 'text') {
        const annot = {
          id: crypto.randomUUID(),
          type: 'text',
          visible: true,
          x: pos.x, y: pos.y,
          text: state.textDraft?.trim() || 'Text',
          fontFamily: state.fontFamily,
          fontSize: state.fontSize,
          bold: state.bold,
          color: state.color,
          opacity: state.opacity,
          refWidth: overlayCanvas.width
        };
        getPageAnnots().push(annot);
        state.selectedId = annot.id;
        commitHistory();
        triggerRipple(pos.x, pos.y, state.color);
        return;
      }

      if (state.tool === 'image') {
        if (!state.pendingImageDataUrl) { showToast('Choose an image first.', 'warning'); return; }
        const imgW = state.pendingImageWidthNorm || 0.28;
        const imgH = imgW * state.pendingImageAspect * (overlayCanvas.width / overlayCanvas.height);
        const annot = {
          id: crypto.randomUUID(),
          type: 'image',
          visible: true,
          x: Math.max(0, Math.min(1 - imgW, pos.x - imgW / 2)),
          y: Math.max(0, Math.min(1 - imgH, pos.y - imgH / 2)),
          w: imgW, h: imgH,
          dataUrl: state.pendingImageDataUrl,
          opacity: state.opacity
        };
        loadCachedImage(annot.dataUrl).then(() => {
          getPageAnnots().push(annot);
          state.selectedId = annot.id;
          commitHistory();
          triggerRipple(pos.x, pos.y, '#2563eb');
        });
        return;
      }

      state.dragMode = 'draw';
      state.dragStart = pos;
      if (state.tool === 'draw') {
        state.draftAnnot = { id: crypto.randomUUID(), type: 'draw', visible: true, points: [pos], color: state.color, lineWidth: state.lineWidth, opacity: state.opacity };
      } else if (state.tool === 'line' || state.tool === 'arrow') {
        state.draftAnnot = { id: crypto.randomUUID(), type: state.tool, visible: true, x1: pos.x, y1: pos.y, x2: pos.x, y2: pos.y, color: state.color, lineWidth: state.lineWidth, opacity: state.opacity };
      } else {
        state.draftAnnot = {
          id: crypto.randomUUID(),
          type: state.tool,
          visible: true,
          x: pos.x, y: pos.y, w: 0, h: 0,
          color: state.tool === 'highlight' ? '#facc15' : state.color,
          fill: state.fillShape,
          lineWidth: state.lineWidth,
          opacity: state.tool === 'highlight' ? 0.35 : state.opacity
        };
      }
      redrawOverlay();
    }

    function onPointerMove(e) {
      const pos = getNormPos(e);
      if (!state.dragMode) {
        if (state.tool === 'select') {
          if (hitResizeHandle(pos)) overlayCanvas.style.cursor = 'nwse-resize';
          else if (hitTest(pos)) overlayCanvas.style.cursor = 'move';
          else overlayCanvas.style.cursor = 'default';
        }
        return;
      }
      e.preventDefault();

      if (state.dragMode === 'resize' && state.selectedId) {
        const target = getSelectedAnnot();
        const orig = state.dragMoveOffset?.orig;
        if (!target || !orig) return;
        const newW = Math.max(0.03, orig.w + (pos.x - state.dragStart.x));
        if (target.type === 'image') {
          const ratio = orig.h / Math.max(0.001, orig.w);
          target.w = newW;
          target.h = newW * ratio;
        } else {
          target.w = newW;
          target.h = Math.max(0.02, orig.h + (pos.y - state.dragStart.y));
        }
        redrawOverlay();
        return;
      }

      if (state.dragMode === 'move' && state.selectedId) {
        const dx = pos.x - state.dragStart.x;
        const dy = pos.y - state.dragStart.y;
        const target = getSelectedAnnot();
        const orig = state.dragMoveOffset?.orig;
        if (!target || !orig) return;
        if (target.type === 'line' || target.type === 'arrow') {
          target.x1 = orig.x1 + dx; target.y1 = orig.y1 + dy;
          target.x2 = orig.x2 + dx; target.y2 = orig.y2 + dy;
        } else if (target.type === 'draw') {
          target.points = orig.points.map(p => ({ x: p.x + dx, y: p.y + dy }));
        } else {
          target.x = orig.x + dx; target.y = orig.y + dy;
        }
        redrawOverlay();
        return;
      }

      if (state.dragMode === 'draw' && state.draftAnnot) {
        const d = state.draftAnnot;
        if (d.type === 'draw') d.points.push(pos);
        else if (d.type === 'line' || d.type === 'arrow') { d.x2 = pos.x; d.y2 = pos.y; }
        else {
          d.x = Math.min(state.dragStart.x, pos.x);
          d.y = Math.min(state.dragStart.y, pos.y);
          d.w = Math.abs(pos.x - state.dragStart.x);
          d.h = Math.abs(pos.y - state.dragStart.y);
        }
        redrawOverlay();
      }
    }

    function onPointerUp() {
      if (!state.dragMode) return;
      if (state.dragMode === 'move' || state.dragMode === 'resize') {
        commitHistory();
      } else if (state.dragMode === 'draw' && state.draftAnnot) {
        const d = state.draftAnnot;
        const valid =
          (d.type === 'draw' && d.points.length > 1) ||
          ((d.type === 'line' || d.type === 'arrow') && (Math.abs(d.x2 - d.x1) > 0.005 || Math.abs(d.y2 - d.y1) > 0.005)) ||
          (d.w > 0.008 && d.h > 0.008);
        if (valid) {
          getPageAnnots().push(d);
          state.selectedId = d.id;
          commitHistory();
        }
      }
      state.dragMode = null;
      state.draftAnnot = null;
      state.dragMoveOffset = null;
      redrawOverlay();
    }

    overlayCanvas.addEventListener('mousedown', onPointerDown);
    global.addEventListener('mousemove', onPointerMove);
    global.addEventListener('mouseup', onPointerUp);
    overlayCanvas.addEventListener('touchstart', onPointerDown, { passive: false });
    overlayCanvas.addEventListener('touchmove', onPointerMove, { passive: false });
    overlayCanvas.addEventListener('touchend', onPointerUp);

    return {
      state,
      async init() {
        state.pdfDoc = await FCPro.pdfEngine.loadPdfJsDoc(file);
        state.totalPages = state.pdfDoc.numPages;
        state.currentPage = 1;
        state.history.reset(state.annotations);
        await renderCurrentPage(0);
      },
      setTool(tool) {
        state.tool = tool;
        overlayCanvas.style.cursor = tool === 'select' ? 'default' : tool === 'text' ? 'text' : 'crosshair';
      },
      async goToPage(num) {
        const clamped = Math.max(1, Math.min(state.totalPages, num));
        if (clamped === state.currentPage) return;
        const dir = clamped > state.currentPage ? 1 : -1;
        state.currentPage = clamped;
        state.selectedId = null;
        await renderCurrentPage(dir);
      },
      async setZoom(z) {
        state.zoom = Math.max(0.5, Math.min(2.5, z));
        await renderCurrentPage(0);
      },
      getPageLayers() { return getPageAnnots(); },
      getSelected: getSelectedAnnot,
      selectById(id) {
        state.selectedId = id;
        state.tool = 'select';
        redrawOverlay();
        notifyLayers();
      },
      updateSelected(patch, saveHistory = false) {
        const sel = getSelectedAnnot();
        if (!sel) return;
        Object.assign(sel, patch);
        redrawOverlay();
        if (saveHistory) commitHistory();
        else onAnnotationsChange?.(getTotalAnnotationCount(), getPageAnnots(), state.selectedId);
      },
      toggleVisibility(id) {
        const item = getPageAnnots().find(a => a.id === id);
        if (!item) return;
        item.visible = item.visible === false ? true : false;
        commitHistory();
        redrawOverlay();
      },
      moveLayer(id, delta) {
        const arr = getPageAnnots();
        const idx = arr.findIndex(a => a.id === id);
        const nextIdx = idx + delta;
        if (idx < 0 || nextIdx < 0 || nextIdx >= arr.length) return;
        const [item] = arr.splice(idx, 1);
        arr.splice(nextIdx, 0, item);
        commitHistory();
        redrawOverlay();
      },
      deleteById(id) {
        const arr = getPageAnnots();
        const idx = arr.findIndex(a => a.id === id);
        if (idx > -1) {
          arr.splice(idx, 1);
          if (state.selectedId === id) state.selectedId = null;
          commitHistory();
          redrawOverlay();
        }
      },
      undo() {
        const prev = state.history.undo();
        if (prev !== null) {
          state.annotations = prev;
          state.selectedId = null;
          redrawOverlay();
          notifyLayers();
        }
      },
      redo() {
        const next = state.history.redo();
        if (next !== null) {
          state.annotations = next;
          state.selectedId = null;
          redrawOverlay();
          notifyLayers();
        }
      },
      deleteSelected() {
        if (state.selectedId) this.deleteById(state.selectedId);
      },
      clearPage() {
        if (!getPageAnnots().length) return;
        state.annotations[state.currentPage] = [];
        state.selectedId = null;
        commitHistory();
        redrawOverlay();
      },
      placeImageCenter(dataUrl, widthNorm = 0.28) {
        loadCachedImage(dataUrl).then(img => {
          const aspect = (img.naturalHeight || 100) / (img.naturalWidth || 200);
          state.pendingImageDataUrl = dataUrl;
          state.pendingImageAspect = aspect;
          state.pendingImageWidthNorm = widthNorm;
          const imgH = widthNorm * aspect * (overlayCanvas.width / overlayCanvas.height);
          const annot = {
            id: crypto.randomUUID(),
            type: 'image',
            visible: true,
            x: 0.5 - widthNorm / 2,
            y: Math.max(0.05, 0.5 - imgH / 2),
            w: widthNorm, h: imgH,
            dataUrl,
            opacity: state.opacity
          };
          getPageAnnots().push(annot);
          state.selectedId = annot.id;
          state.tool = 'select';
          commitHistory();
          triggerRipple(0.5, 0.5, '#2563eb');
        });
      },
      getAnnotations() { return state.annotations; },
      getTotalCount: getTotalAnnotationCount,
      async exportPdf(onProgress) { return FCPro.pdfEngine.applyAnnotationsToPdf(file, state.annotations, onProgress); },
      destroy() {
        overlayCanvas.removeEventListener('mousedown', onPointerDown);
        global.removeEventListener('mousemove', onPointerMove);
        global.removeEventListener('mouseup', onPointerUp);
        overlayCanvas.removeEventListener('touchstart', onPointerDown);
        overlayCanvas.removeEventListener('touchmove', onPointerMove);
        overlayCanvas.removeEventListener('touchend', onPointerUp);
        state.pdfDoc?.destroy?.();
      }
    };
  }

  function initSignaturePad(canvas, { color = '#0f172a', lineWidth = 2.8 } = {}) {
    const ctx = canvas.getContext('2d');
    const ratio = Math.max(1, global.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(260, Math.round(rect.width || 300));
    const h = 165;
    canvas.width = w * ratio;
    canvas.height = h * ratio;
    canvas.style.height = `${h}px`;
    ctx.scale(ratio, ratio);

    let drawing = false, hasInk = false, penColor = color, penWidth = lineWidth;

    const getPos = (e) => {
      const r = canvas.getBoundingClientRect();
      const cx = e.touches ? e.touches[0].clientX : e.clientX;
      const cy = e.touches ? e.touches[0].clientY : e.clientY;
      return { x: cx - r.left, y: cy - r.top };
    };

    const start = (e) => {
      e.preventDefault(); drawing = true; const p = getPos(e);
      ctx.beginPath(); ctx.moveTo(p.x, p.y);
      ctx.strokeStyle = penColor; ctx.lineWidth = penWidth; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    };
    const move = (e) => { if (!drawing) return; e.preventDefault(); const p = getPos(e); ctx.lineTo(p.x, p.y); ctx.stroke(); hasInk = true; };
    const end = () => { drawing = false; };

    canvas.addEventListener('mousedown', start);
    canvas.addEventListener('mousemove', move);
    global.addEventListener('mouseup', end);
    canvas.addEventListener('touchstart', start, { passive: false });
    canvas.addEventListener('touchmove', move, { passive: false });
    global.addEventListener('touchend', end);

    return {
      setColor(c) { penColor = c; },
      clear() { ctx.clearRect(0, 0, w, h); hasInk = false; },
      hasInk() { return hasInk; },
      toDataUrl() { return canvas.toDataURL('image/png'); },
      destroy() {
        canvas.removeEventListener('mousedown', start);
        canvas.removeEventListener('mousemove', move);
        global.removeEventListener('mouseup', end);
        canvas.removeEventListener('touchstart', start);
        canvas.removeEventListener('touchmove', move);
        global.removeEventListener('touchend', end);
      }
    };
  }

  function renderTypedSignatureDataUrl(text, { font = 'Dancing Script', color = '#0f172a', dateLine = '' } = {}) {
    const c = document.createElement('canvas');
    c.width = 520; c.height = dateLine ? 180 : 140;
    const ctx = c.getContext('2d');
    ctx.fillStyle = color; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    ctx.font = `700 68px "${font}", cursive`;
    ctx.fillText(text || 'Signature', c.width / 2, dateLine ? 70 : 72);
    if (dateLine) {
      ctx.font = '500 20px Inter, sans-serif'; ctx.fillStyle = '#475569';
      ctx.fillText(dateLine, c.width / 2, 138);
    }
    return c.toDataURL('image/png');
  }

  FCPro.visualEditor = {
    createEditorController,
    renderAnnotationsToCtx,
    initSignaturePad,
    renderTypedSignatureDataUrl
  };
})(window);
