/* ==========================================================================
   FileCraft Pro — Reusable UI Widgets
   Drop Zone, Progress Tracker, Unified Download Center (naming options,
   ZIP export, live preview, Open in New Tab, and Tool Chaining), Preview Modal.
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const {
    escapeHtml, formatBytes, buildOutputName, downloadBlob, downloadAllAsZip,
    bindDropZone, trackUrl, showToast, formatBadgeColor, blobToFile
  } = FCPro.utils;

  function renderDropZone(container, { title, desc, accept, multiple = false, compact = false, id = 'ws-drop-input' }, onFiles) {
    const html = `
      <label class="drop-zone ${compact ? 'compact' : ''}" for="${escapeHtml(id)}">
        <div class="drop-icon-circle">
          <svg width="${compact ? 20 : 30}" height="${compact ? 20 : 30}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="17 8 12 3 7 8"/>
            <line x1="12" y1="3" x2="12" y2="15"/>
          </svg>
        </div>
        <div>
          <div class="drop-title">${escapeHtml(title)}</div>
          ${desc ? `<div class="drop-desc">${escapeHtml(desc)}</div>` : ''}
        </div>
        ${!compact ? `<span class="btn btn-primary btn-lg" style="pointer-events:none;margin-top:6px;">Select File${multiple ? 's' : ''}</span>` : ''}
        <input id="${escapeHtml(id)}" type="file" class="sr-only" ${multiple ? 'multiple' : ''} ${accept && accept !== '*/*' ? `accept="${escapeHtml(accept)}"` : ''}>
      </label>
    `;
    container.innerHTML = html;
    const zone = container.querySelector('.drop-zone');
    const input = container.querySelector('input[type="file"]');
    bindDropZone(zone, input, onFiles);
    return { zone, input };
  }

  function createProgressTracker(hostEl) {
    const card = document.createElement('div');
    card.className = 'progress-card';
    card.innerHTML = `
      <div class="progress-head">
        <span class="p-label">Processing…</span>
        <span class="p-pct" style="font-family:var(--font-mono);">0%</span>
      </div>
      <div class="progress-track"><div class="progress-fill"></div></div>
    `;
    hostEl.innerHTML = '';
    hostEl.appendChild(card);

    const label = card.querySelector('.p-label');
    const pct = card.querySelector('.p-pct');
    const fill = card.querySelector('.progress-fill');

    return {
      update(current, total, text) {
        const percent = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 50;
        if (text) label.textContent = text;
        pct.textContent = `${percent}%`;
        fill.style.width = `${percent}%`;
      },
      done(text = 'Complete!') {
        label.textContent = text;
        pct.textContent = '100%';
        fill.style.width = '100%';
      },
      remove() {
        card.remove();
      }
    };
  }

  /**
   * Render Unified Download Center with:
   * - Custom filename prefix / suffix / base override
   * - Before/After savings badge
   * - Individual Download, Preview, Open Tab, Copy Text (for text outputs)
   * - Download All as ZIP (when 2+ items)
   * - Send to another tool (true iLovePDF workflow chaining!)
   */
  function renderResultsCenter(hostEl, {
    outputs = [],            // [{ originalName, ext, blob, originalSize?, note?, textContent? }]
    defaultSuffix = '',
    zipName = 'Toolkit_Pro_Outputs.zip',
    headline = 'Ready to Download',
    onChainTool = null
  }) {
    if (!outputs.length) { hostEl.innerHTML = ''; return; }

    let prefix = '';
    let suffix = defaultSuffix;
    let customName = '';

    const section = document.createElement('section');
    section.className = 'results-section';

    const computeName = (item, idx) => {
      if (item.exactName && !prefix && !customName && suffix === defaultSuffix) {
        return item.exactName;
      }
      return buildOutputName(item.originalName, item.ext, {
        prefix,
        suffix,
        customName,
        index: idx,
        total: outputs.length
      });
    };

    const totalSize = outputs.reduce((s, o) => s + (o.blob?.size || 0), 0);
    const firstOrig = outputs.length === 1 ? outputs[0].originalSize : null;
    const isSinglePdf = outputs.length === 1 && outputs[0].ext === 'pdf';
    const isSingleImg = outputs.length === 1 && FCPro.utils.isImageType(outputs[0].ext);

    section.innerHTML = `
      <div class="results-header">
        <div class="results-title-wrap">
          <div class="results-check">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
          </div>
          <div>
            <h3 style="font-size:1.15rem;font-weight:800;">${escapeHtml(headline)}</h3>
            <p style="font-size:0.82rem;color:var(--text-secondary);">
              ${outputs.length} file${outputs.length > 1 ? 's' : ''} · Total size: <strong>${formatBytes(totalSize)}</strong>
              ${firstOrig ? ` (was ${formatBytes(firstOrig)})` : ''}
            </p>
          </div>
        </div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-secondary btn-sm" id="res-toggle-naming">Rename Options</button>
          ${outputs.length > 1 ? `<button type="button" class="btn btn-success btn-sm" id="res-download-zip">Download All (ZIP)</button>` : ''}
        </div>
      </div>

      <div id="res-naming-panel" class="hidden" style="background:var(--bg-subtle);border:1px solid var(--border-light);border-radius:var(--radius-md);padding:12px;margin-bottom:13px;">
        <div class="row-3">
          <div>
            <label class="field-label">Prefix</label>
            <input type="text" class="input" id="res-prefix" placeholder="final_" value="${escapeHtml(prefix)}">
          </div>
          <div>
            <label class="field-label">Name</label>
            <input type="text" class="input" id="res-custom" placeholder="Original" value="${escapeHtml(customName)}">
          </div>
          <div>
            <label class="field-label">Suffix</label>
            <input type="text" class="input" id="res-suffix" placeholder="_out" value="${escapeHtml(suffix)}">
          </div>
        </div>
      </div>

      <div class="results-list" id="res-list"></div>

      ${(isSinglePdf || isSingleImg) && onChainTool ? `
      <div class="chain-strip">
        <span class="chain-label">Continue editing in:</span>
        ${isSinglePdf ? `
          <button class="btn btn-secondary btn-xs" data-chain="compress-pdf">Compress</button>
          <button class="btn btn-secondary btn-xs" data-chain="edit-pdf">Edit</button>
          <button class="btn btn-secondary btn-xs" data-chain="sign-pdf">Sign</button>
          <button class="btn btn-secondary btn-xs" data-chain="split-pdf">Split</button>
          <button class="btn btn-secondary btn-xs" data-chain="organize-pdf">Organize</button>
          <button class="btn btn-secondary btn-xs" data-chain="watermark-pdf">Watermark</button>
          <button class="btn btn-secondary btn-xs" data-chain="crop-resize-pdf">Crop</button>
          <button class="btn btn-secondary btn-xs" data-chain="page-numbers">Numbers</button>
          <button class="btn btn-secondary btn-xs" data-chain="compare-pdf">Compare</button>
          <button class="btn btn-secondary btn-xs" data-chain="pdf-to-images">To Images</button>
          <button class="btn btn-secondary btn-xs" data-chain="pdf-to-text">To Text</button>
        ` : `
          <button class="btn btn-secondary btn-xs" data-chain="resize-image">Resize &amp; Crop</button>
          <button class="btn btn-secondary btn-xs" data-chain="image-compressor">Compress</button>
          <button class="btn btn-secondary btn-xs" data-chain="images-to-pdf">To PDF</button>
          <button class="btn btn-secondary btn-xs" data-chain="image-converter">Convert</button>
        `}
      </div>
      ` : ''}
    `;

    hostEl.innerHTML = '';
    hostEl.appendChild(section);

    const listEl = section.querySelector('#res-list');
    const namingPanel = section.querySelector('#res-naming-panel');
    section.querySelector('#res-toggle-naming').addEventListener('click', () => {
      namingPanel.classList.toggle('hidden');
    });

    const renderList = () => {
      listEl.innerHTML = '';
      outputs.forEach((item, idx) => {
        const fname = computeName(item, idx);
        const row = document.createElement('div');
        row.className = 'result-item';

        let savingsHtml = '';
        if (item.originalSize && item.originalSize > 0) {
          const diff = item.originalSize - item.blob.size;
          const pct = Math.round((diff / item.originalSize) * 100);
          if (diff > 0) {
            savingsHtml = `<span class="savings-badge">-${pct}% (${formatBytes(diff)} saved)</span>`;
          } else if (diff < 0) {
            savingsHtml = `<span class="savings-badge warn">+${Math.abs(pct)}% larger</span>`;
          }
        }

        const canPreview = item.ext === 'pdf' || FCPro.utils.isImageType(item.ext) || ['txt', 'md', 'json', 'csv', 'html', 'tsv'].includes(item.ext);

        row.innerHTML = `
          <div class="result-icon" style="background:${formatBadgeColor(item.ext)};">${escapeHtml(item.ext || 'FILE')}</div>
          <div class="result-info">
            <div class="result-name" title="${escapeHtml(fname)}">${escapeHtml(fname)}</div>
            <div class="result-meta">
              <span><strong>${formatBytes(item.blob.size)}</strong></span>
              ${item.note ? `<span>· ${escapeHtml(item.note)}</span>` : ''}
              ${savingsHtml}
            </div>
          </div>
          <div class="result-actions">
            ${canPreview ? `<button type="button" class="btn btn-secondary btn-sm" data-act="preview">Preview</button>` : ''}
            ${item.textContent !== undefined ? `<button type="button" class="btn btn-secondary btn-sm" data-act="copy">Copy</button>` : ''}
            <button type="button" class="btn btn-secondary btn-sm" data-act="open" title="Open in new tab">Open</button>
            <button type="button" class="btn btn-success btn-sm" data-act="download">Download</button>
          </div>
        `;

        row.querySelector('[data-act="download"]').addEventListener('click', () => {
          downloadBlob(item.blob, fname);
          showToast(`Downloaded ${fname}`, 'success', 2200);
        });
        row.querySelector('[data-act="open"]').addEventListener('click', () => {
          const url = trackUrl(item.blob);
          global.open(url, '_blank', 'noopener');
        });
        row.querySelector('[data-act="preview"]')?.addEventListener('click', () => {
          openPreviewModal(item.blob, fname, item.ext, item.textContent);
        });
        row.querySelector('[data-act="copy"]')?.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(item.textContent);
            showToast('Copied text to clipboard!', 'success', 2200);
          } catch (_) {
            showToast('Copy failed — use Preview to select text.', 'warning');
          }
        });
        listEl.appendChild(row);
      });
    };

    ['#res-prefix', '#res-custom', '#res-suffix'].forEach(sel => {
      section.querySelector(sel).addEventListener('input', () => {
        prefix = section.querySelector('#res-prefix').value;
        customName = section.querySelector('#res-custom').value;
        suffix = section.querySelector('#res-suffix').value;
        renderList();
      });
    });

    section.querySelector('#res-download-zip')?.addEventListener('click', async () => {
      const packed = outputs.map((item, idx) => ({
        filename: computeName(item, idx),
        blob: item.blob
      }));
      await downloadAllAsZip(packed, zipName);
      showToast(`Downloaded ZIP with ${packed.length} files!`, 'success');
    });

    section.querySelectorAll('[data-chain]').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetTool = btn.dataset.chain;
        const item = outputs[0];
        const fname = computeName(item, 0);
        if (onChainTool) onChainTool(targetTool, blobToFile(item.blob, fname));
      });
    });

    renderList();
    section.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  /**
   * Shared Preview Modal (PDF multi-page viewer, Image viewer, Text/Markup viewer)
   */
  async function openPreviewModal(blob, title = 'Preview', ext = '', textContent = undefined) {
    const modal = document.getElementById('preview-modal');
    const titleEl = document.getElementById('preview-modal-title');
    const bodyEl = document.getElementById('preview-modal-body');
    const dlBtn = document.getElementById('preview-modal-download');
    if (!modal || !bodyEl) return;

    titleEl.textContent = title;
    bodyEl.innerHTML = '<div class="spinner dark" style="width:32px;height:32px;border-width:3px;"></div>';
    if (FCPro.app?.openModal) FCPro.app.openModal(modal, '#preview-modal-close');
    else modal.classList.remove('hidden');

    dlBtn.onclick = () => downloadBlob(blob, title);

    try {
      const lowerExt = String(ext || '').toLowerCase();
      if (lowerExt === 'pdf') {
        const pdfDoc = await FCPro.pdfEngine.loadPdfJsDoc(blob);
        const total = pdfDoc.numPages;
        let curPage = 1;
        bodyEl.innerHTML = `
          <div style="width:100%;display:flex;flex-direction:column;align-items:center;gap:12px;">
            <div class="toolbar-group" style="background:var(--bg-subtle);padding:6px 12px;border-radius:var(--radius-full);">
              <button class="btn btn-secondary btn-xs" id="pv-prev">Prev</button>
              <span id="pv-info" style="font-size:0.84rem;font-weight:600;padding:0 8px;">Page 1 / ${total}</span>
              <button class="btn btn-secondary btn-xs" id="pv-next">Next</button>
            </div>
            <div id="pv-stage" style="background:#334155;padding:14px;border-radius:10px;max-width:100%;overflow:auto;display:flex;justify-content:center;"></div>
          </div>
        `;
        const stage = bodyEl.querySelector('#pv-stage');
        const info = bodyEl.querySelector('#pv-info');
        const render = async () => {
          info.textContent = `Page ${curPage} / ${total}`;
          const { canvas } = await FCPro.pdfEngine.renderPdfPageToCanvas(pdfDoc, curPage, { scale: 1.4 });
          canvas.style.maxWidth = '100%';
          canvas.style.maxHeight = '62vh';
          canvas.style.width = 'auto';
          canvas.style.height = 'auto';
          canvas.style.boxShadow = '0 8px 24px rgba(0,0,0,0.35)';
          stage.innerHTML = '';
          stage.appendChild(canvas);
        };
        bodyEl.querySelector('#pv-prev').addEventListener('click', () => { if (curPage > 1) { curPage--; render(); } });
        bodyEl.querySelector('#pv-next').addEventListener('click', () => { if (curPage < total) { curPage++; render(); } });
        await render();
      } else if (FCPro.utils.isImageType(lowerExt)) {
        const url = trackUrl(blob);
        bodyEl.innerHTML = `<img src="${url}" alt="${escapeHtml(title)}" style="max-width:100%;max-height:70vh;border-radius:8px;box-shadow:var(--shadow-md);">`;
      } else {
        const txt = textContent !== undefined ? textContent : await blob.text();
        bodyEl.innerHTML = `<pre style="width:100%;max-height:68vh;overflow:auto;background:var(--bg-subtle);padding:16px;border-radius:10px;font-family:var(--font-mono);font-size:0.82rem;white-space:pre-wrap;margin:0;">${escapeHtml(txt.slice(0, 120000))}</pre>`;
      }
    } catch (e) {
      bodyEl.innerHTML = `<div class="callout callout-danger">Could not preview file: ${escapeHtml(e.message)}</div>`;
    }
  }

  function closePreviewModal() {
    const modal = document.getElementById('preview-modal');
    if (FCPro.app?.closeModal) FCPro.app.closeModal(modal);
    else modal?.classList.add('hidden');
  }

  /**
   * iOS / Android home-screen-style smooth FLIP drag-and-reorder engine.
   * - Desktop (mouse/pen): drag immediately past a small movement threshold (clicks still work).
   * - Mobile (touch): press-and-hold (~220ms) with press feedback & haptic pulse, then drag;
   *   moving during the hold cancels drag so native page scrolling stays completely smooth.
   * - Smooth FLIP spring gliding as sibling cards make room in real time.
   * - Live callback (`onLiveReorder`) updates visible numbers/badges while dragging.
   */
  function enableSmoothSort(container, opts = {}) {
    if (!container) return { destroy() {} };

    const {
      itemSelector = ':scope > *',
      ignoreSelector = 'button, a, input, select, textarea, label, [data-no-drag]',
      touchHoldMs = 220,
      mouseThreshold = 5,
      touchCancelMove = 10,
      axis = 'both', // 'both' | 'y' | 'x'
      liftScale = 0.92,
      getId = (el) => el.dataset.id || el.dataset.uid || el.dataset.pidx || '',
      onStart = null,
      onLiveReorder = null,
      onReorder = null
    } = opts;

    const getItems = () => Array.from(container.querySelectorAll(itemSelector));
    const isReducedMotion = () =>
      document.documentElement.getAttribute('data-reduce-motion') === 'true' ||
      global.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    container.classList.add('smooth-sort-container');
    if (axis === 'x') container.classList.add('smooth-sort-x');
    if (axis === 'y') container.classList.add('smooth-sort-y');

    let state = null;
    let suppressClickUntil = 0;

    const captureRestingRects = () => {
      const map = new Map();
      getItems().forEach(el => {
        const r = el.getBoundingClientRect();
        map.set(el, {
          left: r.left, top: r.top, right: r.right, bottom: r.bottom,
          width: r.width, height: r.height
        });
      });
      if (state) {
        state.restingRects = map;
        state.snapScrollX = global.scrollX;
        state.snapScrollY = global.scrollY;
        state.snapContainerScrollLeft = container.scrollLeft;
        state.snapContainerScrollTop = container.scrollTop;
      }
      return map;
    };

    const getAdjustedRect = (el) => {
      if (!state || !state.restingRects) return el.getBoundingClientRect();
      const base = state.restingRects.get(el);
      if (!base) return el.getBoundingClientRect();
      const dsx = (global.scrollX - state.snapScrollX) + (container.scrollLeft - state.snapContainerScrollLeft);
      const dsy = (global.scrollY - state.snapScrollY) + (container.scrollTop - state.snapContainerScrollTop);
      return {
        left: base.left - dsx,
        right: base.right - dsx,
        top: base.top - dsy,
        bottom: base.bottom - dsy,
        width: base.width,
        height: base.height
      };
    };

    const performFlipSwap = (targetEl) => {
      if (!state || !targetEl || targetEl === state.item) return;
      const items = getItems();
      const fromIdx = items.indexOf(state.item);
      const toIdx = items.indexOf(targetEl);
      if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;

      const siblings = items.filter(el => el !== state.item);

      // FIRST: snapshot current visual positions of all siblings (including mid-animation)
      const firstRects = new Map();
      siblings.forEach(el => firstRects.set(el, el.getBoundingClientRect()));

      // Clear active inline transforms before mutating DOM so LAST measures true resting grid slots
      siblings.forEach(el => {
        el.style.transition = 'none';
        el.style.transform = '';
      });

      // DOM MOVE: place placeholder into target slot
      if (fromIdx < toIdx) {
        container.insertBefore(state.item, targetEl.nextSibling);
      } else {
        container.insertBefore(state.item, targetEl);
      }

      // Pulse placeholder slot so user sees the landing spot open up
      state.item.classList.remove('sort-slot-pulse');
      void state.item.offsetWidth;
      state.item.classList.add('sort-slot-pulse');

      // LAST: measure new resting layout slots (also refreshes hit-test map!)
      const lastRects = captureRestingRects();
      const reduced = isReducedMotion();

      // INVERT: place moved siblings back at their previous visual coordinates
      const moved = [];
      siblings.forEach(el => {
        const first = firstRects.get(el);
        const last = lastRects.get(el);
        if (!first || !last) return;
        const dx = first.left - last.left;
        const dy = first.top - last.top;
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
          el.style.transition = 'none';
          el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
          moved.push(el);
        }
      });

      if (moved.length) {
        // Single reflow for entire batch
        void container.offsetWidth;
        // PLAY: rich visible spring glide into new slots (across columns & rows)
        const trans = reduced ? 'none' : 'transform 380ms cubic-bezier(0.22, 1.12, 0.36, 1), box-shadow 220ms ease';
        moved.forEach(el => {
          if (el._slideTimer) clearTimeout(el._slideTimer);
          el.classList.add('sort-sliding');
          el.style.transition = trans;
          el.style.transform = 'translate3d(0, 0, 0)';
          el._slideTimer = setTimeout(() => {
            el.classList.remove('sort-sliding');
            el._slideTimer = null;
          }, reduced ? 0 : 390);
        });
      }

      state.lastSwappedEl = targetEl;
      state.lastSwapTs = performance.now();
      state.orderChanged = true;

      if (state.isTouch) {
        try { navigator.vibrate?.(8); } catch (_) {}
      }

      if (onLiveReorder) {
        onLiveReorder(getItems(), { draggingEl: state.item, clone: state.clone });
      }
    };

    const hitTestAndSwap = () => {
      if (!state || !state.dragging) return;
      const cx = state.curTx + state.startRect.width / 2;
      const cy = state.curTy + state.startRect.height / 2;

      const phRect = getAdjustedRect(state.item);
      if (cx >= phRect.left && cx <= phRect.right && cy >= phRect.top && cy <= phRect.bottom) {
        return;
      }

      const items = getItems();
      const now = performance.now();
      let candidate = null;
      let bestDist = Infinity;

      for (const el of items) {
        if (el === state.item) continue;
        const r = getAdjustedRect(el);
        const padX = axis === 'y' ? 24 : 4;
        const padY = axis === 'x' ? 24 : 4;
        if (cx >= r.left - padX && cx <= r.right + padX && cy >= r.top - padY && cy <= r.bottom + padY) {
          const ex = r.left + r.width / 2;
          const ey = r.top + r.height / 2;
          const dist = Math.hypot(cx - ex, cy - ey);
          if (dist < bestDist) {
            bestDist = dist;
            candidate = el;
          }
        }
      }

      if (candidate) {
        if (candidate === state.lastSwappedEl && (now - state.lastSwapTs) < 160) return;
        performFlipSwap(candidate);
      }
    };

    const updateClonePosition = (clientX, clientY) => {
      if (!state || !state.clone) return;
      const dx = clientX - state.lastClientX;
      state.lastClientX = clientX;
      state.lastClientY = clientY;

      const tx = axis === 'y' ? state.startRect.left : (clientX - state.offsetX);
      const ty = axis === 'x' ? state.startRect.top : (clientY - state.offsetY);
      state.curTx = tx;
      state.curTy = ty;

      const reduced = isReducedMotion();
      const scale = reduced ? 0.96 : liftScale;
      const targetTilt = (reduced || axis === 'y') ? 0 : Math.max(-3.2, Math.min(3.2, dx * 0.24));
      state.tilt = state.tilt * 0.65 + targetTilt * 0.35;

      state.clone.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${scale}) rotate(${state.tilt.toFixed(2)}deg)`;
    };

    const autoScrollLoop = () => {
      if (!state || !state.dragging) return;
      const edge = 64;
      const maxSpeed = 14;
      let scrolled = false;

      if (axis !== 'x') {
        const vh = global.innerHeight;
        if (state.lastClientY < edge) {
          const ratio = (edge - state.lastClientY) / edge;
          global.scrollBy(0, -Math.ceil(ratio * maxSpeed));
          scrolled = true;
        } else if (state.lastClientY > vh - edge) {
          const ratio = (state.lastClientY - (vh - edge)) / edge;
          global.scrollBy(0, Math.ceil(ratio * maxSpeed));
          scrolled = true;
        }
      }

      if (axis === 'x' && container.scrollWidth > container.clientWidth) {
        const cr = container.getBoundingClientRect();
        const xEdge = 48;
        if (state.lastClientX < cr.left + xEdge) {
          const ratio = ((cr.left + xEdge) - state.lastClientX) / xEdge;
          container.scrollLeft -= Math.ceil(ratio * 12);
          scrolled = true;
        } else if (state.lastClientX > cr.right - xEdge) {
          const ratio = (state.lastClientX - (cr.right - xEdge)) / xEdge;
          container.scrollLeft += Math.ceil(ratio * 12);
          scrolled = true;
        }
      }

      if (scrolled) {
        hitTestAndSwap();
      }
      state.rafId = requestAnimationFrame(autoScrollLoop);
    };

    const startDrag = (clientX, clientY) => {
      if (!state || state.dragging) return;
      state.dragging = true;
      state.holding = false;
      state.item.classList.remove('sort-holding');

      const rect = state.item.getBoundingClientRect();
      state.startRect = rect;
      state.offsetX = clientX - rect.left;
      state.offsetY = clientY - rect.top;
      state.lastClientX = clientX;
      state.lastClientY = clientY;
      state.curTx = rect.left;
      state.curTy = rect.top;
      state.tilt = 0;
      state.initialIds = getItems().map(getId);

      // Build compact, semi-transparent floating clone
      const clone = state.item.cloneNode(true);
      clone.removeAttribute('id');
      clone.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
      clone.classList.remove('sort-holding', 'sort-placeholder', 'sort-sliding');
      clone.classList.add('sort-floating-clone');
      clone.style.position = 'fixed';
      clone.style.left = '0';
      clone.style.top = '0';
      clone.style.width = `${rect.width}px`;
      clone.style.height = `${rect.height}px`;
      clone.style.margin = '0';
      clone.style.zIndex = '9999';
      clone.style.pointerEvents = 'none';
      clone.style.animation = 'none';
      clone.style.transformOrigin = 'center center';
      clone.style.opacity = '1';
      clone.style.transform = `translate3d(${rect.left}px, ${rect.top}px, 0) scale(1)`;
      document.body.appendChild(clone);
      state.clone = clone;

      container.classList.add('is-sorting');
      document.body.classList.add('fc-is-sorting');
      state.item.classList.add('sort-placeholder');

      captureRestingRects();

      if (state.isTouch) {
        try { navigator.vibrate?.(20); } catch (_) {}
      }

      // Smooth shrink + slight fade on pickup
      const reduced = isReducedMotion();
      void clone.offsetWidth;
      if (!reduced) {
        clone.style.transition = 'opacity 180ms ease, box-shadow 180ms ease, transform 180ms cubic-bezier(0.22, 1, 0.36, 1)';
      }
      clone.style.opacity = '0.80';
      updateClonePosition(clientX, clientY);
      if (!reduced) {
        setTimeout(() => {
          if (state && state.clone === clone && state.dragging) {
            clone.style.transition = 'opacity 180ms ease, box-shadow 180ms ease';
          }
        }, 185);
      }

      if (onStart) onStart({ item: state.item, clone });
      state.rafId = requestAnimationFrame(autoScrollLoop);
    };

    const cleanupTimers = () => {
      if (!state) return;
      if (state.holdPreTimer) { clearTimeout(state.holdPreTimer); state.holdPreTimer = null; }
      if (state.holdTimer) { clearTimeout(state.holdTimer); state.holdTimer = null; }
      if (state.rafId) { cancelAnimationFrame(state.rafId); state.rafId = null; }
    };

    const detachWindowListeners = () => {
      global.removeEventListener('pointermove', onPointerMove);
      global.removeEventListener('pointerup', onPointerUp);
      global.removeEventListener('pointercancel', onPointerCancel);
      global.removeEventListener('touchmove', onTouchMoveGuard);
    };

    const cancelPending = () => {
      if (!state) return;
      cleanupTimers();
      state.item?.classList.remove('sort-holding');
      detachWindowListeners();
      state = null;
    };

    const finishDrag = () => {
      if (!state) return;
      const s = state;
      cleanupTimers();
      detachWindowListeners();
      state = null;

      if (!s.dragging) {
        s.item?.classList.remove('sort-holding');
        return;
      }

      suppressClickUntil = performance.now() + 140;
      const reduced = isReducedMotion();
      const targetRect = s.item.getBoundingClientRect();

      const finalize = () => {
        s.clone?.remove();
        s.item?.classList.remove('sort-placeholder', 'sort-holding', 'sort-slot-pulse');
        container.classList.remove('is-sorting');
        document.body.classList.remove('fc-is-sorting');
        getItems().forEach(el => {
          if (el._slideTimer) { clearTimeout(el._slideTimer); el._slideTimer = null; }
          el.classList.remove('sort-sliding', 'sort-slot-pulse');
          el.style.transition = '';
          el.style.transform = '';
        });

        const finalEls = getItems();
        const finalIds = finalEls.map(getId);
        const changed = finalIds.length !== s.initialIds.length || finalIds.some((id, i) => id !== s.initialIds[i]);
        if (changed && onReorder) {
          onReorder(finalIds, finalEls);
        }
      };

      if (reduced || !s.clone) {
        finalize();
      } else {
        s.clone.classList.add('sort-settling');
        s.clone.style.transition = 'transform 240ms cubic-bezier(0.22, 1.1, 0.36, 1), box-shadow 220ms ease, opacity 220ms ease';
        s.clone.style.opacity = '1';
        s.clone.style.transform = `translate3d(${targetRect.left}px, ${targetRect.top}px, 0) scale(1) rotate(0deg)`;
        setTimeout(finalize, 245);
      }
    };

    const onTouchMoveGuard = (e) => {
      if (state && state.dragging) {
        e.preventDefault();
      }
    };

    const onPointerMove = (e) => {
      if (!state || e.pointerId !== state.pointerId) return;

      if (!state.dragging) {
        const dist = Math.hypot(e.clientX - state.startX, e.clientY - state.startY);
        if (state.isTouch) {
          state.lastClientX = e.clientX;
          state.lastClientY = e.clientY;
          if (dist > touchCancelMove) {
            cancelPending();
          }
        } else if (dist >= mouseThreshold) {
          startDrag(e.clientX, e.clientY);
        }
        return;
      }

      updateClonePosition(e.clientX, e.clientY);
      hitTestAndSwap();
    };

    const onPointerUp = (e) => {
      if (!state || e.pointerId !== state.pointerId) return;
      finishDrag();
    };

    const onPointerCancel = (e) => {
      if (!state || e.pointerId !== state.pointerId) return;
      if (state.dragging) finishDrag();
      else cancelPending();
    };

    const onPointerDown = (e) => {
      if (state) return;
      if (e.pointerType !== 'touch' && e.button !== 0) return;

      const items = getItems();
      if (items.length < 2) return;
      const item = items.find(el => el === e.target || el.contains(e.target));
      if (!item) return;

      if (ignoreSelector) {
        const ignored = e.target.closest(ignoreSelector);
        if (ignored && ignored !== item) return;
      }

      const isTouch = e.pointerType === 'touch';
      state = {
        item,
        isTouch,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        lastClientX: e.clientX,
        lastClientY: e.clientY,
        dragging: false,
        holding: isTouch,
        clone: null,
        restingRects: null,
        lastSwappedEl: null,
        lastSwapTs: 0,
        orderChanged: false,
        holdPreTimer: null,
        holdTimer: null,
        rafId: null
      };

      global.addEventListener('pointermove', onPointerMove, { passive: true });
      global.addEventListener('pointerup', onPointerUp, { passive: true });
      global.addEventListener('pointercancel', onPointerCancel, { passive: true });
      if (isTouch) {
        global.addEventListener('touchmove', onTouchMoveGuard, { passive: false });
        state.holdPreTimer = setTimeout(() => {
          if (state && !state.dragging) state.item.classList.add('sort-holding');
        }, 65);
        state.holdTimer = setTimeout(() => {
          if (state && !state.dragging) {
            startDrag(state.lastClientX, state.lastClientY);
          }
        }, touchHoldMs);
      }
    };

    const onClickCapture = (e) => {
      if (performance.now() < suppressClickUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const onContextMenu = (e) => {
      if (state && (state.holding || state.dragging)) {
        e.preventDefault();
      }
    };

    const onDragStart = (e) => {
      if (e.target.closest(itemSelector)) {
        e.preventDefault();
      }
    };

    container.addEventListener('pointerdown', onPointerDown);
    container.addEventListener('click', onClickCapture, true);
    container.addEventListener('contextmenu', onContextMenu);
    container.addEventListener('dragstart', onDragStart);

    return {
      destroy() {
        if (state?.dragging) {
          state.clone?.remove();
          state.item?.classList.remove('sort-placeholder', 'sort-holding');
          container.classList.remove('is-sorting');
          document.body.classList.remove('fc-is-sorting');
        }
        cancelPending();
        container.removeEventListener('pointerdown', onPointerDown);
        container.removeEventListener('click', onClickCapture, true);
        container.removeEventListener('contextmenu', onContextMenu);
        container.removeEventListener('dragstart', onDragStart);
      }
    };
  }

  FCPro.ui = {
    renderDropZone,
    createProgressTracker,
    renderResultsCenter,
    openPreviewModal,
    closePreviewModal,
    enableSmoothSort
  };
})(window);
