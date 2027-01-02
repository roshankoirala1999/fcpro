/* ==========================================================================
   Toolkit Pro — Canva-Grade Visual PDF Editor & Signer Engine
   - Direct inline on-canvas text editing (Add Text → type directly in box,
     click/double-click anytime later to edit)
   - Canva-style transform handles: 4 corners (scale text font / proportional
     images / shapes), side pills (wrap text width), bottom circular ↻ rotate
     handle with angle snap & live degree badge
   - Magnetic page-center alignment guides
   - Floating Canva quick-action bar (Edit, Duplicate, Lock, Delete)
   - True Layer system: visibility, lock, duplicate, z-order, Undo/Redo
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const { createHistoryStack, showToast } = FCPro.utils;

  const imgCache = new Map();
  const ROTATE_HANDLE_OFFSET = 30;
  const SNAP_ANGLES = [0, 45, 90, 135, 180, -180, -135, -90, -45];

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

  function wrapCanvasLines(ctx, rawText, maxW) {
    const paragraphs = String(rawText || '').split('\n');
    const out = [];
    for (const para of paragraphs) {
      if (!para) { out.push(''); continue; }
      if (!maxW || maxW < 24) { out.push(para); continue; }
      const words = para.split(' ');
      let cur = '';
      for (const word of words) {
        const test = cur ? `${cur} ${word}` : word;
        if (ctx.measureText(test).width <= maxW) {
          cur = test;
        } else {
          if (cur) out.push(cur);
          if (ctx.measureText(word).width > maxW) {
            let chunk = '';
            for (const ch of word) {
              if (ctx.measureText(chunk + ch).width > maxW) { if (chunk) out.push(chunk); chunk = ch; }
              else chunk += ch;
            }
            cur = chunk;
          } else {
            cur = word;
          }
        }
      }
      out.push(cur);
    }
    return out.length ? out : [''];
  }

  function measureTextBox(ctx, a, w, h) {
    const size = (a.fontSize || 20) * (w / (a.refWidth || 600));
    const fontStr = `${a.italic ? 'italic ' : ''}${a.bold ? '700' : '400'} ${size}px ${cssFontFor(a.fontFamily)}`;
    ctx.save();
    ctx.font = fontStr;
    const bw = Math.max(44, (a.w || 0.36) * w);
    const lines = wrapCanvasLines(ctx, a.text || '', bw - 8);
    ctx.restore();
    const lineH = size * 1.28;
    const minH = Math.max(lineH + 8, lines.length * lineH + 8);
    const bh = Math.max(minH, (a.h || 0) * h);
    return { size, fontStr, bw, bh, lines, lineH, minH };
  }

  function getBoxGeometry(a, w, h, ctx) {
    const rot = a.rotation || 0;
    if (['rect', 'whiteout', 'highlight', 'circle', 'image'].includes(a.type)) {
      const bw = Math.max(10, a.w * w);
      const bh = Math.max(10, a.h * h);
      return { cx: a.x * w + bw / 2, cy: a.y * h + bh / 2, bw, bh, rot };
    }
    if (a.type === 'text') {
      const m = ctx ? measureTextBox(ctx, a, w, h) : {
        bw: Math.max(44, (a.w || 0.36) * w),
        bh: Math.max(28, (a.h || 0.06) * h)
      };
      return { cx: a.x * w + m.bw / 2, cy: a.y * h + m.bh / 2, bw: m.bw, bh: m.bh, rot };
    }
    if (a.type === 'line' || a.type === 'arrow') {
      const x1 = a.x1 * w, y1 = a.y1 * h, x2 = a.x2 * w, y2 = a.y2 * h;
      const minX = Math.min(x1, x2), minY = Math.min(y1, y2);
      const bw = Math.max(18, Math.abs(x2 - x1));
      const bh = Math.max(18, Math.abs(y2 - y1));
      return { cx: (x1 + x2) / 2, cy: (y1 + y2) / 2, bw, bh, rot, x: minX, y: minY };
    }
    if (a.type === 'draw' && a.points?.length) {
      const xs = a.points.map(p => p.x * w);
      const ys = a.points.map(p => p.y * h);
      const minX = Math.min(...xs), maxX = Math.max(...xs);
      const minY = Math.min(...ys), maxY = Math.max(...ys);
      const bw = Math.max(18, maxX - minX);
      const bh = Math.max(18, maxY - minY);
      return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, bw, bh, rot };
    }
    return null;
  }

  function screenToLocal(px, py, cx, cy, rotDeg) {
    const rad = (-(rotDeg || 0) * Math.PI) / 180;
    const dx = px - cx, dy = py - cy;
    return {
      lx: dx * Math.cos(rad) - dy * Math.sin(rad),
      ly: dx * Math.sin(rad) + dy * Math.cos(rad)
    };
  }

  function localToScreen(lx, ly, cx, cy, rotDeg) {
    const rad = ((rotDeg || 0) * Math.PI) / 180;
    return {
      x: cx + lx * Math.cos(rad) - ly * Math.sin(rad),
      y: cy + lx * Math.sin(rad) + ly * Math.cos(rad)
    };
  }

  function getHandleDefs(a, bw, bh, flipRotateTop = false) {
    const hw = bw / 2, hh = bh / 2;
    const handles = [];
    if (a.locked) return handles;

    if (a.type === 'text') {
      handles.push(
        { id: 'nw', lx: -hw, ly: -hh, shape: 'circle', cursor: 'nwse-resize' },
        { id: 'ne', lx: hw,  ly: -hh, shape: 'circle', cursor: 'nesw-resize' },
        { id: 'se', lx: hw,  ly: hh,  shape: 'circle', cursor: 'nwse-resize' },
        { id: 'sw', lx: -hw, ly: hh,  shape: 'circle', cursor: 'nesw-resize' },
        { id: 'w',  lx: -hw, ly: 0,   shape: 'pill-v', cursor: 'ew-resize' },
        { id: 'e',  lx: hw,  ly: 0,   shape: 'pill-v', cursor: 'ew-resize' }
      );
    } else if (['rect', 'whiteout', 'highlight', 'circle', 'image'].includes(a.type)) {
      handles.push(
        { id: 'nw', lx: -hw, ly: -hh, shape: 'circle', cursor: 'nwse-resize' },
        { id: 'ne', lx: hw,  ly: -hh, shape: 'circle', cursor: 'nesw-resize' },
        { id: 'se', lx: hw,  ly: hh,  shape: 'circle', cursor: 'nwse-resize' },
        { id: 'sw', lx: -hw, ly: hh,  shape: 'circle', cursor: 'nesw-resize' }
      );
      if (a.type !== 'image') {
        handles.push(
          { id: 'n', lx: 0,   ly: -hh, shape: 'pill-h', cursor: 'ns-resize' },
          { id: 's', lx: 0,   ly: hh,  shape: 'pill-h', cursor: 'ns-resize' },
          { id: 'w', lx: -hw, ly: 0,   shape: 'pill-v', cursor: 'ew-resize' },
          { id: 'e', lx: hw,  ly: 0,   shape: 'pill-v', cursor: 'ew-resize' }
        );
      }
    }
    const rotLy = flipRotateTop ? -(hh + ROTATE_HANDLE_OFFSET) : (hh + ROTATE_HANDLE_OFFSET);
    handles.push({ id: 'rot', lx: 0, ly: rotLy, flipped: flipRotateTop, shape: 'rotate', cursor: 'grab' });
    return handles;
  }

  let clipboardLayer = null;

  function renderAnnotationsToCtx(ctx, list, w, h, selectedId = null, opts = {}) {
    const { ripple = null, editingId = null, snapGuides = null, rotatingAngle = null } = opts || {};

    // Magnetic alignment guides (page center + layer-to-layer smart guides)
    if (snapGuides) {
      ctx.save();
      ctx.strokeStyle = '#7c3aed';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 4]);
      const xs = Array.isArray(snapGuides.xLines) ? snapGuides.xLines : (snapGuides.cx ? [w / 2] : []);
      const ys = Array.isArray(snapGuides.yLines) ? snapGuides.yLines : (snapGuides.cy ? [h / 2] : []);
      for (const gx of xs) {
        ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
      }
      for (const gy of ys) {
        ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
      }
      ctx.restore();
    }

    if (list && list.length) {
      for (const a of list) {
        if (!a || a.visible === false) continue;
        const geom = getBoxGeometry(a, w, h, ctx);
        if (!geom) continue;

        ctx.save();
        ctx.translate(geom.cx, geom.cy);
        if (geom.rot) ctx.rotate((geom.rot * Math.PI) / 180);

        ctx.globalAlpha = a.opacity ?? 1;
        const color = a.color || '#0f172a';
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = a.lineWidth || 2.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        const hw = geom.bw / 2, hh = geom.bh / 2;

        if (a.type === 'whiteout') {
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(-hw, -hh, geom.bw, geom.bh);
        } else if (a.type === 'highlight') {
          ctx.globalAlpha = a.opacity ?? 0.35;
          ctx.fillRect(-hw, -hh, geom.bw, geom.bh);
        } else if (a.type === 'rect') {
          if (a.fill) {
            ctx.save();
            ctx.globalAlpha = (a.opacity ?? 1) * 0.22;
            ctx.fillRect(-hw, -hh, geom.bw, geom.bh);
            ctx.restore();
          }
          ctx.strokeRect(-hw, -hh, geom.bw, geom.bh);
        } else if (a.type === 'circle') {
          ctx.beginPath();
          ctx.ellipse(0, 0, Math.abs(hw), Math.abs(hh), 0, 0, Math.PI * 2);
          if (a.fill) {
            ctx.save();
            ctx.globalAlpha = (a.opacity ?? 1) * 0.22;
            ctx.fill();
            ctx.restore();
          }
          ctx.stroke();
        } else if (a.type === 'line' || a.type === 'arrow') {
          const x1 = a.x1 * w - geom.cx, y1 = a.y1 * h - geom.cy;
          const x2 = a.x2 * w - geom.cx, y2 = a.y2 * h - geom.cy;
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
          ctx.moveTo(a.points[0].x * w - geom.cx, a.points[0].y * h - geom.cy);
          for (let i = 1; i < a.points.length; i++) {
            ctx.lineTo(a.points[i].x * w - geom.cx, a.points[i].y * h - geom.cy);
          }
          ctx.stroke();
        } else if (a.type === 'text') {
          if (editingId !== a.id) {
            if (a.bgColor) {
              ctx.save();
              ctx.fillStyle = a.bgColor;
              ctx.beginPath();
              ctx.roundRect(-hw, -hh, geom.bw, geom.bh, 4);
              ctx.fill();
              ctx.restore();
            }
            const m = measureTextBox(ctx, a, w, h);
            ctx.font = m.fontStr;
            ctx.fillStyle = color;
            ctx.textBaseline = 'top';
            const align = a.align || 'left';
            ctx.textAlign = align;
            const drawX = align === 'center' ? 0 : align === 'right' ? hw - 4 : -hw + 4;
            const isBlank = !String(a.text || '').trim();
            if (isBlank) {
              ctx.globalAlpha = 0.4;
              ctx.fillText('Type here…', drawX, -hh + 4);
            } else {
              m.lines.forEach((line, idx) => {
                const ly = -hh + 4 + idx * m.lineH;
                ctx.fillText(line, drawX, ly);
                if (a.underline && line.trim()) {
                  const lw = ctx.measureText(line).width;
                  const ux = align === 'center' ? -lw / 2 : align === 'right' ? drawX - lw : drawX;
                  const uy = ly + m.size * 1.08;
                  ctx.save();
                  ctx.strokeStyle = color;
                  ctx.lineWidth = Math.max(1.2, m.size * 0.065);
                  ctx.beginPath();
                  ctx.moveTo(ux, uy);
                  ctx.lineTo(ux + lw, uy);
                  ctx.stroke();
                  ctx.restore();
                }
              });
            }
          }
        } else if (a.type === 'image' && a.dataUrl) {
          const img = imgCache.get(a.dataUrl);
          if (img) {
            ctx.save();
            if (a.flipH) ctx.scale(-1, 1);
            ctx.drawImage(img, -hw, -hh, geom.bw, geom.bh);
            ctx.restore();
          }
        }

        // Canva-style selection frame & handles
        if (selectedId && a.id === selectedId) {
          const accent = a.locked ? '#94a3b8' : '#7c3aed';
          ctx.globalAlpha = 1;
          ctx.strokeStyle = accent;
          ctx.lineWidth = 1.8;
          ctx.setLineDash(a.locked ? [4, 4] : []);
          ctx.strokeRect(-hw - 2, -hh - 2, geom.bw + 4, geom.bh + 4);
          ctx.setLineDash([]);

          if (editingId !== a.id) {
            const flipRotTop = geom.cy + hh + ROTATE_HANDLE_OFFSET + 14 > h && Math.abs(geom.rot || 0) < 45;
            const handles = getHandleDefs(a, geom.bw + 4, geom.bh + 4, flipRotTop);
            for (const hdl of handles) {
              if (hdl.shape === 'rotate') {
                // Stem + circular rotate badge
                ctx.strokeStyle = accent;
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                if (hdl.flipped) {
                  ctx.moveTo(0, -hh - 2);
                  ctx.lineTo(0, hdl.ly + 11);
                } else {
                  ctx.moveTo(0, hh + 2);
                  ctx.lineTo(0, hdl.ly - 11);
                }
                ctx.stroke();

                ctx.fillStyle = '#ffffff';
                ctx.shadowColor = 'rgba(15, 23, 42, 0.22)';
                ctx.shadowBlur = 6;
                ctx.shadowOffsetY = 2;
                ctx.beginPath();
                ctx.arc(hdl.lx, hdl.ly, 11, 0, Math.PI * 2);
                ctx.fill();
                ctx.shadowColor = 'transparent';
                ctx.strokeStyle = accent;
                ctx.lineWidth = 1.6;
                ctx.stroke();

                // Crisp ↻ arrow inside circle
                ctx.beginPath();
                ctx.arc(hdl.lx, hdl.ly, 4.8, -Math.PI * 0.75, Math.PI * 0.65);
                ctx.strokeStyle = '#1e293b';
                ctx.lineWidth = 1.6;
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(hdl.lx + 3.5, hdl.ly - 5.2);
                ctx.lineTo(hdl.lx + 6.2, hdl.ly - 1.8);
                ctx.lineTo(hdl.lx + 2.2, hdl.ly - 1.5);
                ctx.closePath();
                ctx.fillStyle = '#1e293b';
                ctx.fill();

                if (rotatingAngle !== null) {
                  ctx.save();
                  ctx.translate(hdl.lx, hdl.ly + (hdl.flipped ? -24 : 24));
                  ctx.rotate(-(geom.rot * Math.PI) / 180);
                  const txt = `${Math.round(rotatingAngle)}°`;
                  ctx.font = '700 11px Inter, sans-serif';
                  const tw = ctx.measureText(txt).width + 14;
                  ctx.fillStyle = '#0f172a';
                  ctx.beginPath();
                  ctx.roundRect(-tw / 2, -10, tw, 20, 6);
                  ctx.fill();
                  ctx.fillStyle = '#ffffff';
                  ctx.textAlign = 'center';
                  ctx.textBaseline = 'middle';
                  ctx.fillText(txt, 0, 0);
                  ctx.restore();
                }
              } else if (hdl.shape === 'pill-v') {
                ctx.fillStyle = '#ffffff';
                ctx.strokeStyle = accent;
                ctx.lineWidth = 1.8;
                ctx.beginPath();
                ctx.roundRect(hdl.lx - 3.5, hdl.ly - 10, 7, 20, 4);
                ctx.fill();
                ctx.stroke();
              } else if (hdl.shape === 'pill-h') {
                ctx.fillStyle = '#ffffff';
                ctx.strokeStyle = accent;
                ctx.lineWidth = 1.8;
                ctx.beginPath();
                ctx.roundRect(hdl.lx - 10, hdl.ly - 3.5, 20, 7, 4);
                ctx.fill();
                ctx.stroke();
              } else {
                ctx.fillStyle = '#ffffff';
                ctx.strokeStyle = accent;
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(hdl.lx, hdl.ly, 5.8, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
              }
            }
          }
        }
        ctx.restore();
      }
    }

    if (ripple && ripple.progress < 1) {
      ctx.save();
      const radius = 8 + ripple.progress * 32;
      ctx.globalAlpha = (1 - ripple.progress) * 0.5;
      ctx.strokeStyle = ripple.color || '#7c3aed';
      ctx.lineWidth = 2.2 * (1 - ripple.progress * 0.6);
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
      onSelectionChange,
      onToolChange,
      onTextChange
    } = options;

    const state = {
      pdfDoc: null,
      totalPages: 0,
      currentPage: 1,
      zoom: 1.15,
      tool: initialTool,
      color: '#0f172a',
      fontFamily: 'Helvetica',
      lineWidth: 3,
      fontSize: 22,
      opacity: 1,
      bold: false,
      italic: false,
      underline: false,
      bgColor: '',
      align: 'left',
      fillShape: false,
      annotations: {},
      selectedId: null,
      editingId: null,
      dragMode: null,
      dragHandle: null,
      dragStart: null,
      dragMoved: false,
      dragOrig: null,
      wasAlreadySelected: false,
      snapGuides: null,
      rotatingAngle: null,
      draftAnnot: null,
      ripple: null,
      edits: {},
      history: createHistoryStack(60)
    };

    const baseCtx = baseCanvas.getContext('2d');
    const ovCtx = overlayCanvas.getContext('2d');

    // Floating Canva Quick-Action Pill inside stackEl
    const floatBar = document.createElement('div');
    floatBar.className = 'canva-float-bar hidden';
    floatBar.innerHTML = `
      <button type="button" class="cfb-btn" data-fa="edit" title="Edit Text">Edit</button>
      <button type="button" class="cfb-btn" data-fa="dup" title="Duplicate">⧉</button>
      <button type="button" class="cfb-btn" data-fa="lock" title="Lock / Unlock">🔓</button>
      <button type="button" class="cfb-btn danger" data-fa="del" title="Delete">✕</button>
    `;
    stackEl.appendChild(floatBar);

    // Inline On-Canvas Textarea Editor inside stackEl
    const inlineEditor = document.createElement('textarea');
    inlineEditor.className = 'canva-inline-textarea hidden';
    inlineEditor.spellcheck = false;
    inlineEditor.setAttribute('aria-label', 'Edit text layer');
    stackEl.appendChild(inlineEditor);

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

    const stageWrap = stackEl.closest('.editor-stage-wrap');

    function positionFloatBar() {
      const sel = getSelectedAnnot();
      if (!sel || sel.visible === false || state.editingId || state.dragMode) {
        floatBar.classList.add('hidden');
        return;
      }
      const w = overlayCanvas.width, h = overlayCanvas.height;
      const geom = getBoxGeometry(sel, w, h, ovCtx);
      if (!geom) { floatBar.classList.add('hidden'); return; }

      const rect = overlayCanvas.getBoundingClientRect();
      const scaleX = rect.width / Math.max(1, w);
      const scaleY = rect.height / Math.max(1, h);

      // Compute highest & lowest screen points among all 4 rotated corners
      const hw = geom.bw / 2, hh = geom.bh / 2;
      const corners = [
        localToScreen(-hw, -hh, geom.cx, geom.cy, geom.rot),
        localToScreen(hw, -hh, geom.cx, geom.cy, geom.rot),
        localToScreen(hw, hh, geom.cx, geom.cy, geom.rot),
        localToScreen(-hw, hh, geom.cx, geom.cy, geom.rot)
      ];
      const topY = Math.min(...corners.map(c => c.y)) * scaleY;
      const botY = Math.max(...corners.map(c => c.y)) * scaleY;

      // Account for scrollable .editor-stage-wrap visible viewport top so pill never clips behind toolbars
      let visibleTop = 6;
      if (stageWrap) {
        const wrapRect = stageWrap.getBoundingClientRect();
        visibleTop = Math.max(6, wrapRect.top - rect.top + 8);
      }

      const leftPx = Math.max(70, Math.min(rect.width - 70, geom.cx * scaleX));
      let topPx = topY - 40;
      if (topPx < visibleTop) {
        // Flip cleanly below the element (and clear of the bottom rotate handle)
        topPx = Math.min(rect.height - 38, botY + 46);
      }

      floatBar.style.left = `${leftPx}px`;
      floatBar.style.top = `${topPx}px`;
      floatBar.querySelector('[data-fa="edit"]').classList.toggle('hidden', sel.type !== 'text' || !!sel.locked);
      floatBar.querySelector('[data-fa="lock"]').textContent = sel.locked ? '🔒' : '🔓';
      floatBar.classList.remove('hidden');
    }

    function positionInlineEditor() {
      const a = state.editingId ? getPageAnnots().find(x => x.id === state.editingId) : null;
      if (!a || a.type !== 'text') {
        inlineEditor.classList.add('hidden');
        return;
      }
      const w = overlayCanvas.width, h = overlayCanvas.height;
      const m = measureTextBox(ovCtx, a, w, h);
      a.h = m.minH / Math.max(1, h);
      const geom = getBoxGeometry(a, w, h, ovCtx);
      const rect = overlayCanvas.getBoundingClientRect();
      const sx = rect.width / Math.max(1, w);
      const sy = rect.height / Math.max(1, h);

      inlineEditor.style.left = `${(geom.cx - geom.bw / 2) * sx}px`;
      inlineEditor.style.top = `${(geom.cy - geom.bh / 2) * sy}px`;
      inlineEditor.style.width = `${geom.bw * sx}px`;
      const baseH = geom.bh * sy;
      inlineEditor.style.minHeight = `${baseH}px`;
      inlineEditor.style.height = `${baseH}px`;
      inlineEditor.style.fontFamily = cssFontFor(a.fontFamily);
      inlineEditor.style.fontSize = `${m.size * sx}px`;
      inlineEditor.style.fontWeight = a.bold ? '700' : '400';
      inlineEditor.style.fontStyle = a.italic ? 'italic' : 'normal';
      inlineEditor.style.textDecoration = a.underline ? 'underline' : 'none';
      inlineEditor.style.background = a.bgColor || 'rgba(255, 255, 255, 0.78)';
      inlineEditor.style.lineHeight = '1.28';
      inlineEditor.style.color = a.color || '#0f172a';
      inlineEditor.style.textAlign = a.align || 'left';
      inlineEditor.style.opacity = String(a.opacity ?? 1);
      inlineEditor.style.transform = `rotate(${a.rotation || 0}deg)`;
      inlineEditor.style.transformOrigin = 'center center';
      inlineEditor.classList.remove('hidden');
      if (inlineEditor.scrollHeight > baseH) {
        inlineEditor.style.height = `${inlineEditor.scrollHeight}px`;
      }
    }

    function startInlineEdit(id, selectAll = false) {
      const a = getPageAnnots().find(x => x.id === id);
      if (!a || a.type !== 'text' || a.locked) return;
      state.selectedId = a.id;
      state.editingId = a.id;
      state.tool = 'select';
      onToolChange?.('select');
      inlineEditor.value = a.isPlaceholder ? '' : (a.text || '');
      inlineEditor.placeholder = 'Type here…';
      redrawOverlay();
      positionInlineEditor();
      floatBar.classList.add('hidden');
      notifyLayers();
      requestAnimationFrame(() => {
        inlineEditor.focus();
        if (selectAll) inlineEditor.select();
        else inlineEditor.setSelectionRange(inlineEditor.value.length, inlineEditor.value.length);
      });
    }

    function commitInlineEdit() {
      if (!state.editingId) return;
      const a = getPageAnnots().find(x => x.id === state.editingId);
      const val = inlineEditor.value;
      state.editingId = null;
      inlineEditor.classList.add('hidden');
      if (a) {
        if (!val.trim()) {
          // Remove empty untouched text box cleanly just like Canva
          const arr = getPageAnnots();
          const idx = arr.findIndex(x => x.id === a.id);
          if (idx > -1) arr.splice(idx, 1);
          if (state.selectedId === a.id) state.selectedId = null;
        } else {
          a.text = val;
          a.isPlaceholder = false;
          const m = measureTextBox(ovCtx, a, overlayCanvas.width, overlayCanvas.height);
          a.h = m.minH / Math.max(1, overlayCanvas.height);
        }
        commitHistory();
      }
      redrawOverlay();
      positionFloatBar();
    }

    inlineEditor.addEventListener('input', () => {
      const a = state.editingId ? getPageAnnots().find(x => x.id === state.editingId) : null;
      if (!a) return;
      a.text = inlineEditor.value;
      a.isPlaceholder = false;
      const m = measureTextBox(ovCtx, a, overlayCanvas.width, overlayCanvas.height);
      a.h = m.minH / Math.max(1, overlayCanvas.height);
      positionInlineEditor();
      redrawOverlay();
      onAnnotationsChange?.(getTotalAnnotationCount(), getPageAnnots(), state.selectedId);
    });

    inlineEditor.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        commitInlineEdit();
      }
    });

    inlineEditor.addEventListener('blur', (e) => {
      // Allow clicking contextual formatting toolbar buttons without dropping inline edit prematurely
      if (e.relatedTarget && e.relatedTarget.closest?.('.canva-context-bar')) return;
      setTimeout(() => {
        if (state.editingId && document.activeElement !== inlineEditor && !document.activeElement?.closest?.('.canva-context-bar')) {
          commitInlineEdit();
        }
      }, 40);
    });

    floatBar.addEventListener('mousedown', (e) => e.stopPropagation());
    floatBar.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-fa]');
      if (!btn || !state.selectedId) return;
      const act = btn.dataset.fa;
      if (act === 'edit') startInlineEdit(state.selectedId, false);
      else if (act === 'dup') api.duplicateById(state.selectedId);
      else if (act === 'lock') api.toggleLock(state.selectedId);
      else if (act === 'del') api.deleteById(state.selectedId);
    });

    function notifyLayers() {
      onAnnotationsChange?.(getTotalAnnotationCount(), getPageAnnots(), state.selectedId);
      onSelectionChange?.(getSelectedAnnot());
      positionFloatBar();
    }

    function commitHistory() {
      state.history.push({ annotations: state.annotations, edits: state.edits });
      notifyLayers();
    }

    function triggerRipple(x, y, color) {
      const start = performance.now();
      const tick = (now) => {
        const p = Math.min(1, (now - start) / 300);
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
      renderAnnotationsToCtx(ovCtx, list, w, h, state.selectedId, {
        ripple: state.ripple,
        editingId: state.editingId,
        snapGuides: state.snapGuides,
        rotatingAngle: state.rotatingAngle
      });
      text?.outline(ovCtx, w);
      positionFloatBar();
    }

    /* The page itself. Drawn at the screen's own sharpness, then swapped in, so edits never flicker. */
    let painting = null, paintAgain = false;
    function paintBase() {
      if (painting) { paintAgain = true; return painting; }
      painting = (async () => {
        do {
          paintAgain = false;
          const number = state.currentPage, page = await state.pdfDoc.getPage(number), size = page.getViewport({ scale: state.zoom });
          const sharp = Math.max(1, Math.min(2.5, global.devicePixelRatio || 1, Math.sqrt(2.4e7 / (size.width * size.height)))), k = state.zoom * sharp;
          const viewport = page.getViewport({ scale: k }), buffer = document.createElement('canvas');
          buffer.width = Math.round(viewport.width); buffer.height = Math.round(viewport.height);
          const ctx = buffer.getContext('2d', { willReadFrequently: Boolean(text?.active()) });
          const draw = async () => { ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, buffer.width, buffer.height); await page.render({ canvasContext: ctx, viewport }).promise; };
          if (text) await text.draw(page, number, draw, ctx, k); else await draw();
          if (paintAgain || number !== state.currentPage) { paintAgain = true; continue; }
          baseCanvas.width = buffer.width; baseCanvas.height = buffer.height;
          baseCanvas.style.width = `${Math.round(size.width)}px`; baseCanvas.style.height = `${Math.round(size.height)}px`;
          baseCtx.drawImage(buffer, 0, 0);
        } while (paintAgain);
      })().finally(() => { painting = null; });
      return painting;
    }

    async function renderCurrentPage(direction = 0) {
      if (!state.pdfDoc) return;
      commitInlineEdit();
      const page = await state.pdfDoc.getPage(state.currentPage);
      const viewport = page.getViewport({ scale: state.zoom });
      const w = Math.round(viewport.width);
      const h = Math.round(viewport.height);
      await text?.beforePage();
      await paintBase(page);
      overlayCanvas.width = w;
      overlayCanvas.height = h;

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
      await text?.afterPage();
    }

    function getCanvasPx(e) {
      const rect = overlayCanvas.getBoundingClientRect();
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      const sx = overlayCanvas.width / Math.max(1, rect.width);
      const sy = overlayCanvas.height / Math.max(1, rect.height);
      const px = (clientX - rect.left) * sx;
      const py = (clientY - rect.top) * sy;
      return {
        px,
        py,
        x: Math.max(0, Math.min(1, px / Math.max(1, overlayCanvas.width))),
        y: Math.max(0, Math.min(1, py / Math.max(1, overlayCanvas.height)))
      };
    }

    function hitHandle(pt) {
      const sel = getSelectedAnnot();
      if (!sel || sel.visible === false || sel.locked) return null;
      const w = overlayCanvas.width, h = overlayCanvas.height;
      const geom = getBoxGeometry(sel, w, h, ovCtx);
      if (!geom) return null;
      const loc = screenToLocal(pt.px, pt.py, geom.cx, geom.cy, geom.rot);
      const flipRotTop = geom.cy + geom.bh / 2 + ROTATE_HANDLE_OFFSET + 14 > h && Math.abs(geom.rot || 0) < 45;
      const handles = getHandleDefs(sel, geom.bw + 4, geom.bh + 4, flipRotTop);
      for (const hdl of handles) {
        const radius = hdl.shape === 'rotate' ? 15 : 12;
        if (Math.hypot(loc.lx - hdl.lx, loc.ly - hdl.ly) <= radius) {
          return { annot: sel, handle: hdl, geom };
        }
      }
      return null;
    }

    function hitTestLayer(pt) {
      const w = overlayCanvas.width, h = overlayCanvas.height;
      const list = getPageAnnots();
      for (let i = list.length - 1; i >= 0; i--) {
        const a = list[i];
        if (a.visible === false) continue;
        const geom = getBoxGeometry(a, w, h, ovCtx);
        if (!geom) continue;
        const loc = screenToLocal(pt.px, pt.py, geom.cx, geom.cy, geom.rot);
        if (Math.abs(loc.lx) <= geom.bw / 2 + 8 && Math.abs(loc.ly) <= geom.bh / 2 + 8) {
          return a;
        }
      }
      return null;
    }

    function createTextAt(normX, normY, autoEdit = true) {
      const w = overlayCanvas.width || 600;
      const h = overlayCanvas.height || 800;
      const boxW = 0.36;
      const initH = Math.max(0.055, ((state.fontSize || 22) * 1.6) / Math.max(1, h));
      const annot = {
        id: crypto.randomUUID(),
        type: 'text',
        visible: true,
        locked: false,
        x: Math.max(0.03, Math.min(1 - boxW - 0.03, normX - boxW / 2)),
        y: Math.max(0.03, Math.min(1 - initH - 0.03, normY - initH / 2)),
        w: boxW,
        h: initH,
        rotation: 0,
        text: 'Add your text',
        isPlaceholder: true,
        fontFamily: state.fontFamily,
        fontSize: state.fontSize,
        bold: state.bold,
        italic: state.italic,
        underline: state.underline,
        bgColor: state.bgColor,
        align: state.align,
        color: state.color,
        opacity: state.opacity,
        refWidth: w
      };
      getPageAnnots().push(annot);
      state.selectedId = annot.id;
      state.tool = 'select';
      onToolChange?.('select');
      commitHistory();
      if (autoEdit) startInlineEdit(annot.id, true);
      else redrawOverlay();
      return annot;
    }

    function onPointerDown(e) {
      if (e.button === 2) return;
      if (state.editingId) commitInlineEdit();
      e.preventDefault();
      const pt = getCanvasPx(e);
      if (text?.press(pt, e)) return;

      if (state.tool === 'select') {
        const hh = hitHandle(pt);
        if (hh) {
          state.dragMode = hh.handle.id === 'rot' ? 'rotate' : 'resize';
          state.dragHandle = hh.handle.id;
          state.dragStart = pt;
          state.dragMoved = false;
          state.dragOrig = {
            annot: JSON.parse(JSON.stringify(hh.annot)),
            geom: { ...hh.geom },
            rotFlipped: !!hh.handle.flipped
          };
          floatBar.classList.add('hidden');
          return;
        }

        const hit = hitTestLayer(pt);
        state.wasAlreadySelected = !!(hit && hit.id === state.selectedId);
        state.selectedId = hit ? hit.id : null;
        if (hit && !hit.locked) {
          state.dragMode = 'move';
          state.dragStart = pt;
          state.dragMoved = false;
          state.dragOrig = {
            annot: JSON.parse(JSON.stringify(hit)),
            geom: getBoxGeometry(hit, overlayCanvas.width, overlayCanvas.height, ovCtx)
          };
        }
        redrawOverlay();
        notifyLayers();
        return;
      }

      if (state.tool === 'text') {
        createTextAt(pt.x, pt.y, true);
        return;
      }

      // Freehand / shapes / highlight / redact / arrow
      state.dragMode = 'draw';
      state.dragStart = pt;
      state.dragMoved = false;
      if (state.tool === 'draw') {
        state.draftAnnot = {
          id: crypto.randomUUID(), type: 'draw', visible: true, locked: false, rotation: 0,
          points: [{ x: pt.x, y: pt.y }], color: state.color, lineWidth: state.lineWidth, opacity: state.opacity
        };
      } else if (state.tool === 'line' || state.tool === 'arrow') {
        state.draftAnnot = {
          id: crypto.randomUUID(), type: state.tool, visible: true, locked: false, rotation: 0,
          x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y, color: state.color, lineWidth: state.lineWidth, opacity: state.opacity
        };
      } else {
        state.draftAnnot = {
          id: crypto.randomUUID(), type: state.tool, visible: true, locked: false, rotation: 0,
          x: pt.x, y: pt.y, w: 0, h: 0,
          color: state.tool === 'highlight' ? '#facc15' : state.color,
          fill: state.fillShape,
          lineWidth: state.lineWidth,
          opacity: state.tool === 'highlight' ? 0.38 : state.opacity
        };
      }
      redrawOverlay();
    }

    function onPointerMove(e) {
      const pt = getCanvasPx(e);
      const w = overlayCanvas.width, h = overlayCanvas.height;

      if (!state.dragMode) {
        if (text?.hover(pt, e)) return;
        if (state.tool === 'select') {
          const hh = hitHandle(pt);
          if (hh) overlayCanvas.style.cursor = hh.handle.cursor;
          else {
            const hit = hitTestLayer(pt);
            overlayCanvas.style.cursor = hit ? (hit.locked ? 'not-allowed' : 'move') : 'default';
          }
        }
        return;
      }
      e.preventDefault();

      if (Math.hypot(pt.px - state.dragStart.px, pt.py - state.dragStart.py) > 3) {
        state.dragMoved = true;
      }

      if (state.dragMode === 'rotate' && state.selectedId) {
        const target = getSelectedAnnot();
        const geom = state.dragOrig?.geom;
        if (!target || !geom) return;
        const baseOffset = state.dragOrig.rotFlipped ? 90 : -90;
        let deg = (Math.atan2(pt.py - geom.cy, pt.px - geom.cx) * 180) / Math.PI + baseOffset;
        while (deg > 180) deg -= 360;
        while (deg < -180) deg += 360;
        for (const snap of SNAP_ANGLES) {
          if (Math.abs(deg - snap) <= 3.5) { deg = snap === -180 ? 180 : snap; break; }
        }
        target.rotation = Math.round(deg);
        state.rotatingAngle = target.rotation;
        redrawOverlay();
        return;
      }

      if (state.dragMode === 'resize' && state.selectedId) {
        const target = getSelectedAnnot();
        const orig = state.dragOrig?.annot;
        const oGeom = state.dragOrig?.geom;
        if (!target || !orig || !oGeom) return;

        const hdl = state.dragHandle;
        const startLoc = screenToLocal(state.dragStart.px, state.dragStart.py, oGeom.cx, oGeom.cy, oGeom.rot);
        const curLoc = screenToLocal(pt.px, pt.py, oGeom.cx, oGeom.cy, oGeom.rot);
        const dlx = curLoc.lx - startLoc.lx;
        const dly = curLoc.ly - startLoc.ly;

        if (target.type === 'text' && (hdl === 'e' || hdl === 'w')) {
          // Canva side-pill drag: change width & auto-wrap text anchored to top edge without changing font size
          const signX = hdl === 'e' ? 1 : -1;
          const newBw = Math.max(60, oGeom.bw + signX * dlx);
          target.w = newBw / w;
          const m = measureTextBox(ovCtx, target, w, h);
          target.h = m.minH / h;
          const shiftLx = (signX * (newBw - oGeom.bw)) / 2;
          const shiftLy = (m.minH - oGeom.bh) / 2;
          const newCenter = localToScreen(shiftLx, shiftLy, oGeom.cx, oGeom.cy, oGeom.rot);
          target.x = (newCenter.x - newBw / 2) / w;
          target.y = (newCenter.y - m.minH / 2) / h;
          redrawOverlay();
          return;
        }

        if (target.type === 'text' && ['nw', 'ne', 'se', 'sw'].includes(hdl)) {
          // Canva diagonal-projection corner drag: smoothly scale BOTH fontSize & box width proportionally!
          const signX = hdl.includes('e') ? 1 : -1;
          const signY = hdl.includes('s') ? 1 : -1;
          const oppX = -signX * (oGeom.bw / 2);
          const oppY = -signY * (oGeom.bh / 2);
          const diagLen = Math.max(20, Math.hypot(oGeom.bw, oGeom.bh));
          const ux = (signX * oGeom.bw) / diagLen;
          const uy = (signY * oGeom.bh) / diagLen;
          const projLen = (curLoc.lx - oppX) * ux + (curLoc.ly - oppY) * uy;
          const scaleRatio = Math.max(0.35, Math.min(4.5, projLen / diagLen));
          const newFs = Math.max(8, Math.min(120, Math.round((orig.fontSize || 22) * scaleRatio)));
          target.fontSize = newFs;
          target.w = Math.max(60, oGeom.bw * (newFs / Math.max(8, orig.fontSize || 22))) / w;
          const m = measureTextBox(ovCtx, target, w, h);
          target.h = m.minH / h;
          const shiftLx = (signX * (target.w * w - oGeom.bw)) / 2;
          const shiftLy = (signY * (m.minH - oGeom.bh)) / 2;
          const newCenter = localToScreen(shiftLx, shiftLy, oGeom.cx, oGeom.cy, oGeom.rot);
          target.x = (newCenter.x - (target.w * w) / 2) / w;
          target.y = (newCenter.y - m.minH / 2) / h;
          redrawOverlay();
          onSelectionChange?.(target);
          return;
        }

        // Image (aspect-locked diagonal corners) or Shape/Highlight/Redact (free corners + edges)
        const hasE = hdl.includes('e'), hasW = hdl.includes('w');
        const hasS = hdl.includes('s'), hasN = hdl.includes('n');
        let newBw = oGeom.bw + (hasE ? dlx : hasW ? -dlx : 0);
        let newBh = oGeom.bh + (hasS ? dly : hasN ? -dly : 0);

        if (target.type === 'image') {
          const signX = hasE ? 1 : -1;
          const signY = hasS ? 1 : -1;
          const oppX = -signX * (oGeom.bw / 2);
          const oppY = -signY * (oGeom.bh / 2);
          const diagLen = Math.max(20, Math.hypot(oGeom.bw, oGeom.bh));
          const projLen = ((curLoc.lx - oppX) * signX * oGeom.bw + (curLoc.ly - oppY) * signY * oGeom.bh) / diagLen;
          const ratio = Math.max(0.15, Math.min(6, projLen / diagLen));
          newBw = Math.max(24, oGeom.bw * ratio);
          newBh = Math.max(16, oGeom.bh * ratio);
        } else {
          newBw = Math.max(20, newBw);
          newBh = Math.max(16, newBh);
        }

        const shiftLx = hasE ? (newBw - oGeom.bw) / 2 : hasW ? -(newBw - oGeom.bw) / 2 : 0;
        const shiftLy = hasS ? (newBh - oGeom.bh) / 2 : hasN ? -(newBh - oGeom.bh) / 2 : 0;
        const newCenter = localToScreen(shiftLx, shiftLy, oGeom.cx, oGeom.cy, oGeom.rot);
        target.w = newBw / w;
        target.h = newBh / h;
        target.x = (newCenter.x - newBw / 2) / w;
        target.y = (newCenter.y - newBh / 2) / h;
        redrawOverlay();
        return;
      }

      if (state.dragMode === 'move' && state.selectedId) {
        const target = getSelectedAnnot();
        const orig = state.dragOrig?.annot;
        const oGeom = state.dragOrig?.geom;
        if (!target || !orig || !oGeom) return;
        let dx = (pt.px - state.dragStart.px) / w;
        let dy = (pt.py - state.dragStart.py) / h;

        // Smart Magnetic Snap: page center + other visible layers' centers & edges (Figma / Canva style)
        const nextCx = oGeom.cx + dx * w;
        const nextCy = oGeom.cy + dy * h;
        const hw = oGeom.bw / 2, hh = oGeom.bh / 2;
        const xTargets = [w / 2];
        const yTargets = [h / 2];
        for (const other of getPageAnnots()) {
          if (other.id === target.id || other.visible === false) continue;
          const og = getBoxGeometry(other, w, h, ovCtx);
          if (!og) continue;
          xTargets.push(og.cx, og.cx - og.bw / 2, og.cx + og.bw / 2);
          yTargets.push(og.cy, og.cy - og.bh / 2, og.cy + og.bh / 2);
        }

        const xLines = [], yLines = [];
        let bestDxPx = null, bestSnapX = null;
        for (const tx of xTargets) {
          for (const candidate of [nextCx, nextCx - hw, nextCx + hw]) {
            const diff = tx - candidate;
            if (Math.abs(diff) < 5.5 && (bestDxPx === null || Math.abs(diff) < Math.abs(bestDxPx))) {
              bestDxPx = diff; bestSnapX = tx;
            }
          }
        }
        if (bestDxPx !== null) { dx += bestDxPx / w; xLines.push(bestSnapX); }

        let bestDyPx = null, bestSnapY = null;
        for (const ty of yTargets) {
          for (const candidate of [nextCy, nextCy - hh, nextCy + hh]) {
            const diff = ty - candidate;
            if (Math.abs(diff) < 5.5 && (bestDyPx === null || Math.abs(diff) < Math.abs(bestDyPx))) {
              bestDyPx = diff; bestSnapY = ty;
            }
          }
        }
        if (bestDyPx !== null) { dy += bestDyPx / h; yLines.push(bestSnapY); }
        state.snapGuides = (xLines.length || yLines.length) ? { xLines, yLines } : null;

        if (target.type === 'line' || target.type === 'arrow') {
          target.x1 = orig.x1 + dx; target.y1 = orig.y1 + dy;
          target.x2 = orig.x2 + dx; target.y2 = orig.y2 + dy;
        } else if (target.type === 'draw') {
          target.points = orig.points.map(p => ({ x: p.x + dx, y: p.y + dy }));
        } else {
          target.x = orig.x + dx;
          target.y = orig.y + dy;
        }
        redrawOverlay();
        return;
      }

      if (state.dragMode === 'draw' && state.draftAnnot) {
        const d = state.draftAnnot;
        if (d.type === 'draw') d.points.push({ x: pt.x, y: pt.y });
        else if (d.type === 'line' || d.type === 'arrow') { d.x2 = pt.x; d.y2 = pt.y; }
        else {
          d.x = Math.min(state.dragStart.x, pt.x);
          d.y = Math.min(state.dragStart.y, pt.y);
          d.w = Math.abs(pt.x - state.dragStart.x);
          d.h = Math.abs(pt.y - state.dragStart.y);
        }
        redrawOverlay();
      }
    }

    function onPointerUp() {
      if (!state.dragMode) return;
      const mode = state.dragMode;
      const moved = state.dragMoved;
      const sel = getSelectedAnnot();

      state.dragMode = null;
      state.dragHandle = null;
      state.snapGuides = null;
      state.rotatingAngle = null;

      if (mode === 'move' || mode === 'resize' || mode === 'rotate') {
        if (moved) {
          commitHistory();
        } else if (mode === 'move' && state.wasAlreadySelected && sel?.type === 'text' && !sel.locked) {
          // Single-click on an already-selected text box opens inline editor smoothly (Canva style!)
          startInlineEdit(sel.id, false);
          return;
        }
      } else if (mode === 'draw' && state.draftAnnot) {
        const d = state.draftAnnot;
        const valid =
          (d.type === 'draw' && d.points.length > 1) ||
          ((d.type === 'line' || d.type === 'arrow') && (Math.abs(d.x2 - d.x1) > 0.006 || Math.abs(d.y2 - d.y1) > 0.006)) ||
          (d.w > 0.01 && d.h > 0.01);
        if (valid) {
          getPageAnnots().push(d);
          state.selectedId = d.id;
          if (d.type !== 'draw') {
            state.tool = 'select';
            onToolChange?.('select');
          }
          commitHistory();
        }
      }
      state.draftAnnot = null;
      state.dragOrig = null;
      redrawOverlay();
      notifyLayers();
    }

    function onDoubleClick(e) {
      const pt = getCanvasPx(e);
      const hit = hitTestLayer(pt);
      if (hit && hit.type === 'text' && !hit.locked) {
        e.preventDefault();
        startInlineEdit(hit.id, false);
      }
    }

    function onStageWheel(e) {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        api.setZoom(state.zoom + (e.deltaY < 0 ? 0.12 : -0.12));
      }
    }

    overlayCanvas.addEventListener('mousedown', onPointerDown);
    overlayCanvas.addEventListener('dblclick', onDoubleClick);
    global.addEventListener('mousemove', onPointerMove);
    global.addEventListener('mouseup', onPointerUp);
    overlayCanvas.addEventListener('touchstart', onPointerDown, { passive: false });
    overlayCanvas.addEventListener('touchmove', onPointerMove, { passive: false });
    overlayCanvas.addEventListener('touchend', onPointerUp);
    stageWrap?.addEventListener('scroll', positionFloatBar, { passive: true });
    stageWrap?.addEventListener('wheel', onStageWheel, { passive: false });

    // Editing the PDF's own text (Edit PDF only)
    const text = FCPro.textEditor?.create({
      state, stackEl, baseCanvas, overlayCanvas, paintBase, redrawOverlay, commitHistory,
      setTool: tool => api.setTool(tool),
      notify: info => onTextChange?.(info)
    }) || null;

    const api = {
      state,
      async init() {
        state.pdfDoc = await FCPro.pdfEngine.loadPdfJsDoc(file);
        state.totalPages = state.pdfDoc.numPages;
        state.currentPage = 1;
        state.history.reset({ annotations: state.annotations, edits: state.edits });
        await renderCurrentPage(0);
      },
      text,
      paintBase,
      setTool(tool) {
        commitInlineEdit();
        if (tool !== 'edittext') text?.stop();
        state.tool = tool;
        overlayCanvas.style.cursor = tool === 'select' || tool === 'edittext' ? 'default' : tool === 'text' ? 'text' : 'crosshair';
        onToolChange?.(tool);
      },
      addTextCenter() {
        commitInlineEdit();
        text?.stop();
        const offset = (getPageAnnots().filter(a => a.type === 'text').length % 5) * 0.03;
        return createTextAt(0.5 + offset, 0.38 + offset, true);
      },
      addShapeCenter(type = 'rect') {
        commitInlineEdit();
        text?.stop();
        const w = type === 'highlight' ? 0.34 : 0.24;
        const h = type === 'highlight' ? 0.045 : type === 'whiteout' ? 0.06 : 0.14;
        let annot;
        if (type === 'arrow' || type === 'line') {
          annot = {
            id: crypto.randomUUID(), type, visible: true, locked: false, rotation: 0,
            x1: 0.35, y1: 0.5, x2: 0.65, y2: 0.5,
            color: state.color, lineWidth: state.lineWidth, opacity: state.opacity
          };
        } else {
          annot = {
            id: crypto.randomUUID(), type, visible: true, locked: false, rotation: 0,
            x: 0.5 - w / 2, y: 0.5 - h / 2, w, h,
            color: type === 'highlight' ? '#facc15' : state.color,
            fill: state.fillShape,
            lineWidth: state.lineWidth,
            opacity: type === 'highlight' ? 0.38 : state.opacity
          };
        }
        getPageAnnots().push(annot);
        state.selectedId = annot.id;
        state.tool = 'select';
        onToolChange?.('select');
        commitHistory();
        triggerRipple(0.5, 0.5, annot.color);
        return annot;
      },
      startInlineEdit,
      commitInlineEdit,
      refocusInlineIfEditing() {
        if (state.editingId) {
          positionInlineEditor();
          requestAnimationFrame(() => inlineEditor.focus());
        }
      },
      nudgeSelected(dxPx, dyPx) {
        const sel = getSelectedAnnot();
        if (!sel || sel.locked) return;
        const dx = dxPx / Math.max(1, overlayCanvas.width);
        const dy = dyPx / Math.max(1, overlayCanvas.height);
        if (sel.type === 'line' || sel.type === 'arrow') {
          sel.x1 += dx; sel.y1 += dy; sel.x2 += dx; sel.y2 += dy;
        } else if (sel.type === 'draw') {
          sel.points = sel.points.map(p => ({ x: p.x + dx, y: p.y + dy }));
        } else {
          sel.x += dx; sel.y += dy;
        }
        commitHistory();
        redrawOverlay();
      },
      copySelected() {
        const sel = getSelectedAnnot();
        if (!sel) return;
        clipboardLayer = JSON.parse(JSON.stringify(sel));
        showToast('Layer copied', 'success', 1200);
      },
      pasteLayer() {
        if (!clipboardLayer) return;
        commitInlineEdit();
        const copy = JSON.parse(JSON.stringify(clipboardLayer));
        copy.id = crypto.randomUUID();
        copy.locked = false;
        if (copy.type === 'line' || copy.type === 'arrow') {
          copy.x1 += 0.025; copy.y1 += 0.025; copy.x2 += 0.025; copy.y2 += 0.025;
        } else if (copy.type === 'draw') {
          copy.points = copy.points.map(p => ({ x: p.x + 0.025, y: p.y + 0.025 }));
        } else {
          copy.x = Math.min(0.88, copy.x + 0.025);
          copy.y = Math.min(0.88, copy.y + 0.025);
        }
        getPageAnnots().push(copy);
        state.selectedId = copy.id;
        commitHistory();
        redrawOverlay();
      },
      async goToPage(num) {
        const clamped = Math.max(1, Math.min(state.totalPages, num));
        if (clamped === state.currentPage) return;
        text?.close();
        const dir = clamped > state.currentPage ? 1 : -1;
        state.currentPage = clamped;
        state.selectedId = null;
        await renderCurrentPage(dir);
      },
      async setZoom(z) {
        text?.close();
        state.zoom = Math.max(0.5, Math.min(2.4, z));
        await renderCurrentPage(0);
      },
      getPageLayers() { return getPageAnnots(); },
      getSelected: getSelectedAnnot,
      selectById(id) {
        if (state.editingId && state.editingId !== id) commitInlineEdit();
        text?.stop();
        state.selectedId = id;
        state.tool = 'select';
        onToolChange?.('select');
        redrawOverlay();
        notifyLayers();
      },
      updateSelected(patch, saveHistory = false) {
        const sel = getSelectedAnnot();
        if (!sel || sel.locked) return;
        Object.assign(sel, patch);
        if (sel.type === 'text') {
          const m = measureTextBox(ovCtx, sel, overlayCanvas.width, overlayCanvas.height);
          sel.h = m.minH / Math.max(1, overlayCanvas.height);
          if (state.editingId === sel.id) positionInlineEditor();
        }
        redrawOverlay();
        if (saveHistory) commitHistory();
        else onAnnotationsChange?.(getTotalAnnotationCount(), getPageAnnots(), state.selectedId);
      },
      duplicateById(id) {
        commitInlineEdit();
        const arr = getPageAnnots();
        const src = arr.find(a => a.id === id);
        if (!src) return;
        const copy = JSON.parse(JSON.stringify(src));
        copy.id = crypto.randomUUID();
        copy.locked = false;
        if (copy.type === 'line' || copy.type === 'arrow') {
          copy.x1 += 0.025; copy.y1 += 0.025; copy.x2 += 0.025; copy.y2 += 0.025;
        } else if (copy.type === 'draw') {
          copy.points = copy.points.map(p => ({ x: p.x + 0.025, y: p.y + 0.025 }));
        } else {
          copy.x = Math.min(0.9, copy.x + 0.025);
          copy.y = Math.min(0.9, copy.y + 0.025);
        }
        arr.push(copy);
        state.selectedId = copy.id;
        commitHistory();
        redrawOverlay();
      },
      toggleLock(id) {
        const item = getPageAnnots().find(a => a.id === id);
        if (!item) return;
        if (state.editingId === id) commitInlineEdit();
        item.locked = !item.locked;
        commitHistory();
        redrawOverlay();
      },
      toggleVisibility(id) {
        const item = getPageAnnots().find(a => a.id === id);
        if (!item) return;
        if (state.editingId === id) commitInlineEdit();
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
        if (state.editingId === id) {
          state.editingId = null;
          inlineEditor.classList.add('hidden');
        }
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
        commitInlineEdit();
        text?.close();
        const prev = state.history.undo();
        if (prev !== null) {
          const edits = JSON.stringify(state.edits);
          state.annotations = prev.annotations;
          state.edits = prev.edits;
          if (edits !== JSON.stringify(state.edits)) { paintBase(); text?.changed(); }
          state.selectedId = null;
          redrawOverlay();
          notifyLayers();
        }
      },
      redo() {
        commitInlineEdit();
        text?.close();
        const next = state.history.redo();
        if (next !== null) {
          const edits = JSON.stringify(state.edits);
          state.annotations = next.annotations;
          state.edits = next.edits;
          if (edits !== JSON.stringify(state.edits)) { paintBase(); text?.changed(); }
          state.selectedId = null;
          redrawOverlay();
          notifyLayers();
        }
      },
      deleteSelected() {
        const sel = getSelectedAnnot();
        if (sel && !sel.locked) this.deleteById(sel.id);
      },
      clearPage() {
        commitInlineEdit();
        if (!getPageAnnots().length) return;
        state.annotations[state.currentPage] = [];
        state.selectedId = null;
        commitHistory();
        redrawOverlay();
      },
      placeImageCenter(dataUrl, widthNorm = 0.28, extra = {}) {
        commitInlineEdit();
        text?.stop();
        return loadCachedImage(dataUrl).then(img => {
          const aspect = (img.naturalHeight || 100) / (img.naturalWidth || 200);
          const imgH = widthNorm * aspect * (overlayCanvas.width / Math.max(1, overlayCanvas.height));
          const annot = {
            id: crypto.randomUUID(),
            type: 'image',
            visible: true,
            locked: false,
            rotation: 0,
            x: 0.5 - widthNorm / 2,
            y: Math.max(0.05, 0.5 - imgH / 2),
            w: widthNorm,
            h: imgH,
            dataUrl,
            opacity: state.opacity,
            ...extra
          };
          getPageAnnots().push(annot);
          state.selectedId = annot.id;
          state.tool = 'select';
          onToolChange?.('select');
          commitHistory();
          triggerRipple(0.5, 0.5, '#7c3aed');
          return annot.id;
        });
      },
      /** Swaps a layer's picture where it stands. */
      async replaceImage(id, dataUrl, patch = {}, saveHistory = true) {
        const img = await loadCachedImage(dataUrl), a = getPageAnnots().find(x => x.id === id);
        if (!a || a.locked) return;
        const middle = a.y + a.h / 2;
        a.h = a.w * (img.naturalHeight / Math.max(1, img.naturalWidth)) * overlayCanvas.width / Math.max(1, overlayCanvas.height);
        a.y = middle - a.h / 2;
        Object.assign(a, patch, { dataUrl });
        if (saveHistory) commitHistory();
        redrawOverlay();
      },
      getAnnotations() { commitInlineEdit(); return state.annotations; },
      getTotalCount: getTotalAnnotationCount,
      async exportPdf(onProgress) {
        commitInlineEdit();
        const source = text ? await text.save(file, onProgress) : file;
        if (source !== file && !getTotalAnnotationCount()) return source;
        return FCPro.pdfEngine.applyAnnotationsToPdf(source, state.annotations, onProgress);
      },
      destroy() {
        overlayCanvas.removeEventListener('mousedown', onPointerDown);
        overlayCanvas.removeEventListener('dblclick', onDoubleClick);
        global.removeEventListener('mousemove', onPointerMove);
        global.removeEventListener('mouseup', onPointerUp);
        overlayCanvas.removeEventListener('touchstart', onPointerDown);
        overlayCanvas.removeEventListener('touchmove', onPointerMove);
        overlayCanvas.removeEventListener('touchend', onPointerUp);
        stageWrap?.removeEventListener('scroll', positionFloatBar);
        stageWrap?.removeEventListener('wheel', onStageWheel);
        text?.destroy();
        floatBar.remove();
        inlineEditor.remove();
        state.pdfDoc?.destroy?.();
      }
    };

    return api;
  }

  function initSignaturePad(canvas, { color = '#0f172a', lineWidth = 2.8 } = {}) {
    const ctx = canvas.getContext('2d');
    const ratio = Math.max(1, global.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(260, Math.round(rect.width || 300));
    const h = 155;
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
