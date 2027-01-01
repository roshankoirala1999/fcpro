/* ==========================================================================
   Toolkit Pro — Minimalist Live-Preview PDF Workspaces (All 16 PDF Tools)
   - Canva-style Edit & Sign Studio (inline text, 8-handle resize, rotate, layers)
   - Live visual previews across Split, Compress, Watermark, Page Numbers,
     Crop & Resize, Metadata, Flatten, PDF to Images, PDF to Word, PDF to Text
   - Secondary options neatly tucked inside per-tool ⚙ Settings drawers
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const {
    escapeHtml, formatBytes, detectFileType, isImageType, parsePageRanges,
    showToast, trackUrl, createHistoryStack, getBaseName, yieldToUI, formatPdfError
  } = FCPro.utils;
  const pdf = FCPro.pdfEngine;
  const ui = FCPro.ui;

  const SPLIT_COLORS = ['#ff4757', '#2563eb', '#059669', '#f59e0b', '#7c3aed', '#0ea5e9', '#ec4899', '#0d9488'];
  const fmtPages = (n) => `${n} ${n === 1 ? 'page' : 'pages'}`;

  async function ensureUnlockedPdf(file) {
    try {
      if (pdf.inspectPdfProtection) {
        const info = await pdf.inspectPdfProtection(file);
        if (info.needsPassword) {
          showToast(`"${file.name}" is locked with a password. Unlock it first in Unlock & Protect PDF.`, 'error', 5200);
          return false;
        }
      }
      return true;
    } catch (err) {
      showToast(formatPdfError ? formatPdfError(err) : (err.message || 'Could not open PDF.'), 'error', 5000);
      return false;
    }
  }

  function makeTwoCol(root, layoutClass = '') {
    root.innerHTML = `
      <div class="workspace-layout ${layoutClass}" id="ws-grid">
        <div class="ws-main-card" id="ws-main"></div>
        <div class="ws-panel-card" id="ws-panel"></div>
      </div>
      <div id="ws-progress"></div>
      <div id="ws-results"></div>
    `;
    return {
      main: root.querySelector('#ws-main'),
      panel: root.querySelector('#ws-panel'),
      progress: root.querySelector('#ws-progress'),
      results: root.querySelector('#ws-results')
    };
  }

  /**
   * Reusable live multi-page PDF viewer with optional live overlay renderer.
   */
  async function mountLivePdfStage(container, file, { onOverlay, onChange, onPageInfo, footerRightHtml = '' } = {}) {
    let doc;
    try {
      doc = await pdf.loadPdfJsDoc(file);
    } catch (err) {
      showToast(formatPdfError ? formatPdfError(err) : err.message, 'error', 5000);
      throw err;
    }
    let currentPage = 1;
    const totalPages = doc.numPages;
    let pageWpt = 595.28, pageHpt = 841.89;

    container.innerHTML = `
      <div class="editor-shell">
        <div class="file-pill-bar" style="margin-bottom:0;">
          <div class="toolbar-group">
            <strong>${escapeHtml(file.name)}</strong>
            <span class="fmt-chip">${fmtPages(totalPages)} · ${formatBytes(file.size)}</span>
          </div>
          <button type="button" class="btn btn-secondary btn-xs" data-stage-ch>Change</button>
        </div>
        <div class="editor-stage-wrap" style="min-height:380px;">
          <div class="editor-canvas-stack" data-stage-stack>
            <canvas data-stage-base></canvas>
            ${onOverlay ? '<canvas data-stage-ov style="position:absolute;inset:0;pointer-events:none;"></canvas>' : ''}
          </div>
        </div>
        <div class="editor-pager">
          <div class="toolbar-group">
            <button type="button" class="btn btn-secondary btn-xs" data-stage-prev>←</button>
            <span data-stage-lbl style="font-size:0.82rem;font-weight:700;padding:0 6px;">1 / ${totalPages}</span>
            <button type="button" class="btn btn-secondary btn-xs" data-stage-next>→</button>
          </div>
          <span data-stage-right style="font-family:var(--font-mono);font-size:0.76rem;color:var(--text-secondary);">${footerRightHtml}</span>
        </div>
      </div>
    `;

    const baseCanvas = container.querySelector('[data-stage-base]');
    const ovCanvas = container.querySelector('[data-stage-ov]');
    const stack = container.querySelector('[data-stage-stack]');
    const lbl = container.querySelector('[data-stage-lbl]');
    const rightEl = container.querySelector('[data-stage-right]');

    const redrawOverlay = () => {
      if (!ovCanvas || !onOverlay) return;
      onOverlay(ovCanvas.getContext('2d'), {
        w: ovCanvas.width, h: ovCanvas.height,
        pageWpt, pageHpt, currentPage, totalPages
      });
    };

    const renderPage = async (dir = 0) => {
      const page = await doc.getPage(currentPage);
      const ptVp = page.getViewport({ scale: 1.0 });
      pageWpt = ptVp.width; pageHpt = ptVp.height;
      const scale = Math.min(1.15, 560 / Math.max(1, ptVp.width));
      const vp = page.getViewport({ scale });
      baseCanvas.width = Math.round(vp.width);
      baseCanvas.height = Math.round(vp.height);
      if (ovCanvas) { ovCanvas.width = baseCanvas.width; ovCanvas.height = baseCanvas.height; }
      const bctx = baseCanvas.getContext('2d');
      bctx.fillStyle = '#FFFFFF';
      bctx.fillRect(0, 0, baseCanvas.width, baseCanvas.height);
      await page.render({ canvasContext: bctx, viewport: vp }).promise;
      lbl.textContent = `${currentPage} / ${totalPages}`;
      onPageInfo?.({ currentPage, totalPages, pageWpt, pageHpt, rightEl });
      redrawOverlay();
      if (stack && dir !== 0) {
        stack.classList.remove('page-anim-next', 'page-anim-prev');
        void stack.offsetWidth;
        stack.classList.add(dir > 0 ? 'page-anim-next' : 'page-anim-prev');
      }
    };

    container.querySelector('[data-stage-prev]').addEventListener('click', () => { if (currentPage > 1) { currentPage--; renderPage(-1); } });
    container.querySelector('[data-stage-next]').addEventListener('click', () => { if (currentPage < totalPages) { currentPage++; renderPage(1); } });
    container.querySelector('[data-stage-ch]').addEventListener('click', () => { doc.destroy?.(); onChange?.(); });

    await renderPage(0);
    return {
      totalPages,
      getPageInfo: () => ({ currentPage, totalPages, pageWpt, pageHpt, rightEl }),
      redrawOverlay,
      setFooterRight: (html) => { if (rightEl) rightEl.innerHTML = html; },
      destroy: () => doc.destroy?.()
    };
  }

  /* ----------------------------------------------------------------------
     1. MERGE PDF & IMAGES TO PDF
     ---------------------------------------------------------------------- */
  function mountMergeOrImagesToPdf(root, { isImagesMode = false, initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let items = [];
    let uploadSeq = 0;
    let sortable = null;

    const syncCardBadges = (orderedEls, cloneInfo = null) => {
      const idToItem = new Map(items.map(it => [it.id, it]));
      orderedEls.forEach((el, idx) => {
        const it = idToItem.get(el.dataset.id);
        const orig = it ? it.origOrder : (idx + 1);
        const pos = idx + 1;
        const moved = pos !== orig;
        const applyTo = (cardEl) => {
          const badge = cardEl.querySelector('.file-card-order');
          if (badge) {
            badge.textContent = String(orig);
            badge.classList.toggle('is-moved', moved);
            badge.title = moved ? `Doc #${orig} (now at position ${pos})` : `Doc #${orig}`;
          }
        };
        applyTo(el);
        if (cloneInfo?.clone && cloneInfo.draggingEl === el) {
          applyTo(cloneInfo.clone);
        }
      });
    };

    const addFiles = async (files) => {
      for (const f of files) {
        const t = detectFileType(f);
        if (isImagesMode && !isImageType(t)) { showToast(`Images only: ${f.name}`, 'warning'); continue; }
        if (!isImagesMode && t !== 'pdf' && !isImageType(t)) { showToast(`Unsupported: ${f.name}`, 'warning'); continue; }
        if (t === 'pdf' && !(await ensureUnlockedPdf(f))) continue;
        const entry = { id: crypto.randomUUID(), origOrder: ++uploadSeq, file: f, type: t, rotation: 0, pageCount: null, thumbDataUrl: null };
        items.push(entry);
        if (t === 'pdf') {
          pdf.loadPdfJsDoc(f).then(async doc => {
            entry.pageCount = doc.numPages;
            const { canvas } = await pdf.renderPdfPageToCanvas(doc, 1, { scale: 0.4 });
            entry.thumbDataUrl = canvas.toDataURL('image/jpeg', 0.72);
            await doc.destroy?.();
            // Update card in place so any active drag isn't interrupted
            const card = main.querySelector(`#merge-grid .file-card[data-id="${entry.id}"]`);
            if (card) {
              const thumb = card.querySelector('.file-card-thumb');
              if (thumb) thumb.innerHTML = `<img src="${entry.thumbDataUrl}" alt="${escapeHtml(entry.file.name)}" draggable="false" style="transform:rotate(${entry.rotation}deg);">`;
              const meta = card.querySelector('.file-card-meta');
              if (meta) meta.textContent = `${formatBytes(entry.file.size)} · ${fmtPages(entry.pageCount)}`;
              const tp = main.querySelector('#m-total-pages');
              if (tp) tp.textContent = `${fmtPages(items.reduce((s, it) => s + (it.pageCount || 1), 0))}`;
            }
          }).catch(() => {});
        } else {
          entry.thumbUrl = trackUrl(f);
        }
      }
      renderItems();
      updateButton();
    };

    const renderItems = () => {
      sortable?.destroy?.();
      sortable = null;

      if (!items.length) {
        uploadSeq = 0;
        ui.renderDropZone(main, {
          title: isImagesMode ? 'Drop images' : 'Drop PDFs or images',
          desc: isImagesMode ? 'JPG · PNG · WEBP · SVG' : 'PDF · JPG · PNG · WEBP',
          accept: isImagesMode ? '.jpg,.jpeg,.png,.webp,.gif,.bmp,.svg,.ico' : '.pdf,.jpg,.jpeg,.png,.webp,.gif,.bmp,.svg',
          multiple: true,
          id: 'merge-drop'
        }, addFiles);
        return;
      }

      const totalPages = items.reduce((s, it) => s + (it.pageCount || 1), 0);
      main.innerHTML = `
        <div class="toolbar-strip">
          <div class="toolbar-group">
            <strong>${items.length} file${items.length > 1 ? 's' : ''}</strong>
            <span class="fmt-chip" id="m-total-pages">${fmtPages(totalPages)}</span>
            ${items.length > 1 ? `<span class="sort-hint-pill">⠿ Drag · Hold on mobile</span>` : ''}
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-secondary btn-xs" id="m-sort-az">A–Z</button>
            <button type="button" class="btn btn-secondary btn-xs" id="m-reverse">Reverse</button>
            <button type="button" class="btn btn-danger btn-xs" id="m-clear">Clear</button>
          </div>
        </div>
        <div class="files-grid" id="merge-grid"></div>
        <div id="merge-add-more"></div>
      `;

      const gridEl = main.querySelector('#merge-grid');
      items.forEach((it, idx) => {
        const card = document.createElement('div');
        card.className = 'file-card';
        card.dataset.id = it.id;
        const thumbSrc = it.thumbDataUrl || it.thumbUrl || '';
        const moved = (idx + 1) !== it.origOrder;
        card.innerHTML = `
          <span class="file-card-order ${moved ? 'is-moved' : ''}" title="${moved ? `Doc #${it.origOrder} (now at position ${idx + 1})` : `Doc #${it.origOrder}`}">${it.origOrder}</span>
          <div class="file-card-thumb">
            ${thumbSrc ? `<img src="${thumbSrc}" alt="${escapeHtml(it.file.name)}" draggable="false" style="transform:rotate(${it.rotation}deg);">` : `<div class="spinner dark"></div>`}
          </div>
          <div class="file-card-body">
            <div class="file-card-name" title="${escapeHtml(it.file.name)}">${escapeHtml(it.file.name)}</div>
            <div class="file-card-meta">${formatBytes(it.file.size)}${it.pageCount ? ` · ${fmtPages(it.pageCount)}` : ''}</div>
            <div class="file-card-actions">
              <button type="button" class="btn btn-secondary btn-xs" data-act="rot" title="Rotate">↻</button>
              <button type="button" class="btn btn-secondary btn-xs" data-act="prev" title="Preview">👁</button>
              <button type="button" class="btn btn-danger btn-xs" data-act="del" title="Remove">✕</button>
            </div>
          </div>
        `;
        card.querySelector('[data-act="rot"]').addEventListener('click', e => {
          e.stopPropagation();
          it.rotation = (it.rotation + 90) % 360;
          const img = card.querySelector('.file-card-thumb img');
          if (img) img.style.transform = `rotate(${it.rotation}deg)`;
        });
        card.querySelector('[data-act="prev"]').addEventListener('click', e => { e.stopPropagation(); ui.openPreviewModal(it.file, it.file.name, it.type); });
        card.querySelector('[data-act="del"]').addEventListener('click', e => { e.stopPropagation(); items = items.filter(x => x.id !== it.id); renderItems(); updateButton(); });
        gridEl.appendChild(card);
      });

      sortable = ui.enableSmoothSort(gridEl, {
        itemSelector: ':scope > .file-card',
        getId: el => el.dataset.id,
        onLiveReorder: (orderedEls, cloneInfo) => syncCardBadges(orderedEls, cloneInfo),
        onReorder: (orderedIds, orderedEls) => {
          items.sort((a, b) => orderedIds.indexOf(a.id) - orderedIds.indexOf(b.id));
          syncCardBadges(orderedEls);
        }
      });

      ui.renderDropZone(main.querySelector('#merge-add-more'), {
        title: '+ Add files',
        desc: '',
        accept: isImagesMode ? '.jpg,.jpeg,.png,.webp,.gif,.bmp,.svg,.ico' : '.pdf,.jpg,.jpeg,.png,.webp,.gif,.bmp,.svg',
        multiple: true,
        compact: true,
        id: 'merge-add-input'
      }, addFiles);

      main.querySelector('#m-sort-az').addEventListener('click', () => { items.sort((a, b) => a.file.name.localeCompare(b.file.name, undefined, { numeric: true })); renderItems(); });
      main.querySelector('#m-reverse').addEventListener('click', () => { items.reverse(); renderItems(); });
      main.querySelector('#m-clear').addEventListener('click', () => { items = []; uploadSeq = 0; results.innerHTML = ''; renderItems(); updateButton(); });
    };

    panel.innerHTML = `
      ${isImagesMode ? `
      <div class="field">
        <label class="field-label">Page Size</label>
        <div class="seg-group" id="m-size-pills">
          <button type="button" class="seg-btn active" data-msz="a4">A4</button>
          <button type="button" class="seg-btn" data-msz="letter">Letter</button>
          <button type="button" class="seg-btn" data-msz="fit">Fit</button>
        </div>
      </div>` : ''}
      <details class="tool-settings">
        <summary>⚙ Settings</summary>
        <div class="tool-settings-body">
          ${isImagesMode ? `
          <div class="field">
            <label class="field-label">Images per Page (N-up)</label>
            <div class="seg-group" id="m-nup-pills">
              <button type="button" class="seg-btn active" data-nup="1">1-up</button>
              <button type="button" class="seg-btn" data-nup="2">2-up</button>
              <button type="button" class="seg-btn" data-nup="4">4-up</button>
            </div>
          </div>` : `
          <label class="checkbox-row"><input type="checkbox" id="m-interleave"><span>Alternate &amp; Mix (Interleave scans)</span></label>
          <label class="checkbox-row hidden" id="m-rev2-wrap"><input type="checkbox" id="m-rev2"><span>Reverse 2nd file pages</span></label>`}
          <div class="row-2">
            <div class="field"><label class="field-label">Size</label>
              <select class="select" id="m-size">
                <option value="fit" ${!isImagesMode ? 'selected' : ''}>Original</option>
                <option value="a4" ${isImagesMode ? 'selected' : ''}>A4</option>
                <option value="letter">Letter</option>
                <option value="legal">Legal</option>
                <option value="a3">A3</option>
                <option value="a5">A5</option>
              </select>
            </div>
            <div class="field"><label class="field-label">Orientation</label>
              <select class="select" id="m-orient"><option value="auto" selected>Auto</option><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select>
            </div>
          </div>
          <div class="field">
            <label class="field-label"><span>Margin</span><span class="range-value" id="m-margin-val">${isImagesMode ? 24 : 0} pt</span></label>
            <input type="range" class="range" id="m-margin" min="0" max="72" step="4" value="${isImagesMode ? 24 : 0}">
          </div>
          <div class="field">
            <label class="field-label"><span>Quality</span><span class="range-value" id="m-qual-val">92%</span></label>
            <input type="range" class="range" id="m-qual" min="40" max="100" value="92">
          </div>
          <label class="checkbox-row"><input type="checkbox" id="m-strip-meta"><span>Strip metadata</span></label>
        </div>
      </details>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="m-run" disabled>${isImagesMode ? 'Create PDF' : 'Merge PDF'}</button>
    `;

    let nUp = 1;
    const runBtn = panel.querySelector('#m-run');
    const updateButton = () => { runBtn.disabled = items.length === 0; };
    panel.querySelectorAll('[data-msz]').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('[data-msz]').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      panel.querySelector('#m-size').value = b.dataset.msz;
    }));
    panel.querySelectorAll('[data-nup]').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('[data-nup]').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      nUp = parseInt(b.dataset.nup, 10) || 1;
    }));
    panel.querySelector('#m-interleave')?.addEventListener('change', e => {
      panel.querySelector('#m-rev2-wrap')?.classList.toggle('hidden', !e.target.checked);
    });
    panel.querySelector('#m-margin').addEventListener('input', e => { panel.querySelector('#m-margin-val').textContent = `${e.target.value} pt`; });
    panel.querySelector('#m-qual').addEventListener('input', e => { panel.querySelector('#m-qual-val').textContent = `${e.target.value}%`; });

    runBtn.addEventListener('click', async () => {
      if (!items.length) return;
      runBtn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const blob = await pdf.mergeFilesToPdf(items, {
          pageSize: panel.querySelector('#m-size').value,
          orientation: panel.querySelector('#m-orient').value,
          margin: parseInt(panel.querySelector('#m-margin').value, 10) || 0,
          jpegQuality: (parseInt(panel.querySelector('#m-qual').value, 10) || 92) / 100,
          stripMetadata: panel.querySelector('#m-strip-meta').checked,
          interleave: !!panel.querySelector('#m-interleave')?.checked,
          reverseSecond: !!panel.querySelector('#m-rev2')?.checked,
          nUp
        }, (c, t, msg) => tracker.update(c, t, msg));
        tracker.done('Done'); setTimeout(() => tracker.remove(), 600);
        ui.renderResultsCenter(results, {
          headline: isImagesMode ? 'PDF Ready' : 'Merged PDF',
          outputs: [{ originalName: isImagesMode ? (items.length === 1 ? items[0].file.name : 'images.pdf') : 'merged.pdf', ext: 'pdf', blob, originalSize: items.reduce((s, x) => s + x.file.size, 0), note: `${items.length} file${items.length > 1 ? 's' : ''}${nUp > 1 ? ` · ${nUp}-up` : ''}` }],
          onChainTool
        });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { updateButton(); }
    });

    renderItems();
    if (initialFiles.length) addFiles(initialFiles);
    return () => sortable?.destroy?.();
  }

  /* ----------------------------------------------------------------------
     2. ROTATE & ORGANIZE / EXTRACT PAGES
     ---------------------------------------------------------------------- */
  function mountPageOrganizer(root, { mode = 'organize', initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null, pdfDoc = null, pages = [], sortable = null, gridSize = 'md';
    const history = createHistoryStack(40);

    const pushHistory = () => {
      history.push(pages.map(p => ({ uid: p.uid, sourceIndex: p.sourceIndex, rotationDelta: p.rotationDelta, baseRotation: p.baseRotation, selected: p.selected, removed: p.removed })));
      updateUndoBtns();
    };
    const updateUndoBtns = () => {
      const u = panel.querySelector('#org-undo');
      const r = panel.querySelector('#org-redo');
      if (u) u.disabled = !history.canUndo();
      if (r) r.disabled = !history.canRedo();
    };

    const syncPageOrderBadges = (orderedEls, cloneInfo = null) => {
      const uidToPage = new Map(pages.map(p => [p.uid, p]));
      orderedEls.forEach((el, idx) => {
        const p = uidToPage.get(el.dataset.uid);
        const pos = idx + 1;
        const origLabel = p && p.sourceIndex !== null ? String(p.sourceIndex + 1) : 'B';
        const moved = p && p.sourceIndex !== null && (p.sourceIndex + 1) !== pos;
        const applyTo = (cardEl) => {
          const badge = cardEl.querySelector('.page-order-badge');
          if (badge) {
            badge.textContent = origLabel;
            badge.classList.toggle('is-moved', !!moved);
            badge.title = moved ? `Original Page ${origLabel} (now at position ${pos})` : `Page ${origLabel}`;
          }
          const tag = cardEl.querySelector('.page-moved-tag');
          if (tag) tag.classList.toggle('hidden', !moved);
        };
        applyTo(el);
        if (cloneInfo?.clone && cloneInfo.draggingEl === el) {
          applyTo(cloneInfo.clone);
        }
      });
    };

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') { showToast('PDF files only.', 'warning'); return; }
      if (!(await ensureUnlockedPdf(file))) return;
      sourceFile = file;
      pdfDoc?.destroy?.();
      main.innerHTML = '<div style="display:flex;justify-content:center;padding:70px;"><div class="spinner dark" style="width:32px;height:32px;border-width:3px;"></div></div>';
      try {
        pdfDoc = await pdf.loadPdfJsDoc(file);
        pages = [];
        for (let i = 0; i < pdfDoc.numPages; i++) {
          const p = await pdfDoc.getPage(i + 1);
          pages.push({ uid: crypto.randomUUID(), sourceIndex: i, rotationDelta: 0, baseRotation: p.rotate || 0, selected: false, removed: false, thumbDataUrl: null });
        }
        history.reset(pages.map(p => ({ uid: p.uid, sourceIndex: p.sourceIndex, rotationDelta: 0, baseRotation: p.baseRotation, selected: false, removed: false })));
        renderGrid();
        updateUndoBtns();
        panel.querySelector('#org-run').disabled = false;

        for (let i = 0; i < pages.length; i++) {
          const pg = pages[i];
          const { canvas } = await pdf.renderPdfPageToCanvas(pdfDoc, pg.sourceIndex + 1, { scale: 0.42 });
          pg.thumbDataUrl = canvas.toDataURL('image/jpeg', 0.74);
          const box = main.querySelector(`[data-uid="${pg.uid}"] .page-thumb-box`);
          if (box) box.innerHTML = `<img src="${pg.thumbDataUrl}" alt="Page ${pg.sourceIndex + 1}" draggable="false" style="transform:rotate(${pg.rotationDelta}deg);">`;
          if (i % 4 === 3) await yieldToUI();
        }
      } catch (err) { showToast(err.message, 'error'); renderEmpty(); }
    };

    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF', desc: '', accept: '.pdf', id: 'org-drop' }, f => loadFile(f[0]));

    const renderGrid = () => {
      sortable?.destroy?.();
      sortable = null;
      if (!sourceFile) { renderEmpty(); return; }
      const activeCount = pages.filter(p => !p.removed).length;
      const selCount = pages.filter(p => p.selected).length;

      main.innerHTML = `
        <div class="toolbar-strip">
          <div class="toolbar-group">
            <strong>${escapeHtml(sourceFile.name)}</strong>
            <span class="fmt-chip">${fmtPages(activeCount)}</span>
            ${selCount ? `<span class="savings-badge">${selCount} selected</span>` : ''}
            ${pages.length > 1 ? `<span class="sort-hint-pill">⠿ Drag · Hold on mobile</span>` : ''}
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-secondary btn-xs" id="org-sel-all">All</button>
            <button type="button" class="btn btn-secondary btn-xs" id="org-sel-odd">Odd</button>
            <button type="button" class="btn btn-secondary btn-xs" id="org-sel-even">Even</button>
            <button type="button" class="btn btn-secondary btn-xs" id="org-sel-none">None</button>
            <button type="button" class="btn btn-secondary btn-xs" id="org-zoom-toggle" title="Thumbnail Size">${gridSize === 'sm' ? '⊞ S' : gridSize === 'lg' ? '⊞ L' : '⊞ M'}</button>
            <button type="button" class="btn btn-secondary btn-xs" id="org-change">Change</button>
          </div>
        </div>
        <div class="pages-grid grid-${gridSize}" id="org-grid"></div>
      `;

      const gridEl = main.querySelector('#org-grid');
      pages.forEach((p, idx) => {
        const card = document.createElement('div');
        card.className = `page-card ${p.selected ? 'selected' : ''} ${p.removed ? 'removed' : ''}`;
        card.dataset.uid = p.uid;
        const pos = idx + 1;
        const origLabel = p.sourceIndex !== null ? String(p.sourceIndex + 1) : 'B';
        const moved = p.sourceIndex !== null && (p.sourceIndex + 1) !== pos;
        card.innerHTML = `
          <span class="page-order-badge ${moved ? 'is-moved' : ''}" title="${moved ? `Original Page ${origLabel} (now at position ${pos})` : `Page ${origLabel}`}">${origLabel}</span>
          <div class="page-check" data-no-drag>✓</div>
          <div class="page-thumb-box">
            ${p.sourceIndex === null ? `<span class="fmt-chip">BLANK</span>` : p.thumbDataUrl ? `<img src="${p.thumbDataUrl}" alt="Page ${p.sourceIndex + 1}" draggable="false" style="transform:rotate(${p.rotationDelta}deg);">` : `<div class="spinner dark"></div>`}
          </div>
          <div class="page-label-row">
            <span>${p.sourceIndex === null ? 'Blank' : `Page ${p.sourceIndex + 1}`}</span>
            <span style="display:inline-flex;align-items:center;gap:4px;">
              <span class="page-moved-tag ${moved ? '' : 'hidden'}">moved</span>
              ${p.rotationDelta ? `<span class="page-rot-badge">${pdf.normalizeAngle(p.rotationDelta)}°</span>` : ''}
            </span>
          </div>
          <div class="page-actions">
            <button type="button" class="page-action-btn" data-act="rot-l" title="Rotate Left">↺</button>
            <button type="button" class="page-action-btn" data-act="rot-r" title="Rotate Right">↻</button>
            <button type="button" class="page-action-btn" data-act="dup" title="Duplicate">＋</button>
            <button type="button" class="page-action-btn danger" data-act="del" title="Remove">✕</button>
          </div>
        `;

        const toggleSel = (e) => { e.stopPropagation(); p.selected = !p.selected; renderGrid(); };
        card.querySelector('.page-check').addEventListener('click', toggleSel);
        card.querySelector('.page-thumb-box').addEventListener('click', toggleSel);
        card.querySelector('[data-act="rot-l"]').addEventListener('click', e => { e.stopPropagation(); p.rotationDelta = pdf.normalizeAngle(p.rotationDelta - 90); pushHistory(); renderGrid(); });
        card.querySelector('[data-act="rot-r"]').addEventListener('click', e => { e.stopPropagation(); p.rotationDelta = pdf.normalizeAngle(p.rotationDelta + 90); pushHistory(); renderGrid(); });
        card.querySelector('[data-act="dup"]').addEventListener('click', e => {
          e.stopPropagation();
          const curIdx = pages.findIndex(x => x.uid === p.uid);
          pages.splice(curIdx + 1, 0, { ...p, uid: crypto.randomUUID(), selected: false, removed: false });
          pushHistory(); renderGrid();
        });
        card.querySelector('[data-act="del"]').addEventListener('click', e => {
          e.stopPropagation();
          const curIdx = pages.findIndex(x => x.uid === p.uid);
          if (mode === 'extract') p.removed = !p.removed;
          else if (curIdx >= 0) pages.splice(curIdx, 1);
          pushHistory(); renderGrid();
        });
        gridEl.appendChild(card);
      });

      sortable = ui.enableSmoothSort(gridEl, {
        itemSelector: ':scope > .page-card',
        getId: el => el.dataset.uid,
        onLiveReorder: (orderedEls, cloneInfo) => syncPageOrderBadges(orderedEls, cloneInfo),
        onReorder: (orderedIds, orderedEls) => {
          pages.sort((a, b) => orderedIds.indexOf(a.uid) - orderedIds.indexOf(b.uid));
          syncPageOrderBadges(orderedEls);
          pushHistory();
        }
      });

      main.querySelector('#org-sel-all').addEventListener('click', () => { pages.forEach(p => p.selected = true); renderGrid(); });
      main.querySelector('#org-sel-none').addEventListener('click', () => { pages.forEach(p => p.selected = false); renderGrid(); });
      main.querySelector('#org-sel-odd').addEventListener('click', () => { pages.forEach((p, i) => p.selected = i % 2 === 0); renderGrid(); });
      main.querySelector('#org-sel-even').addEventListener('click', () => { pages.forEach((p, i) => p.selected = i % 2 === 1); renderGrid(); });
      main.querySelector('#org-zoom-toggle').addEventListener('click', () => { gridSize = gridSize === 'md' ? 'lg' : gridSize === 'lg' ? 'sm' : 'md'; renderGrid(); });
      main.querySelector('#org-change').addEventListener('click', () => { sourceFile = null; pages = []; results.innerHTML = ''; renderEmpty(); panel.querySelector('#org-run').disabled = true; });
    };

    const restore = (snap) => {
      if (!snap) return;
      const thumbMap = new Map(pages.map(p => [p.sourceIndex, p.thumbDataUrl]));
      pages = snap.map(s => ({ ...s, thumbDataUrl: s.sourceIndex !== null ? (thumbMap.get(s.sourceIndex) || null) : null }));
      renderGrid();
      updateUndoBtns();
    };

    panel.innerHTML = mode === 'extract' ? `
      <div class="field">
        <label class="field-label">Action</label>
        <div class="seg-group" id="org-ex-seg">
          <button type="button" class="seg-btn active" data-em="keep-selected">Keep Selected</button>
          <button type="button" class="seg-btn" data-em="remove-selected">Remove Selected</button>
        </div>
      </div>
      <details class="tool-settings">
        <summary>⚙ Tools</summary>
        <div class="tool-settings-body">
          <div class="row-2" style="margin-bottom:8px;">
            <button type="button" class="btn btn-secondary btn-sm" id="org-undo" disabled>↩ Undo</button>
            <button type="button" class="btn btn-secondary btn-sm" id="org-redo" disabled>↪ Redo</button>
          </div>
          <button type="button" class="btn btn-secondary btn-sm btn-block" id="org-sel-inv">Invert Selection</button>
        </div>
      </details>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="org-run" disabled>Save PDF</button>
    ` : `
      <div class="row-2" style="margin-bottom:10px;">
        <button type="button" class="btn btn-secondary btn-sm" id="org-rot-left">↺ -90°</button>
        <button type="button" class="btn btn-secondary btn-sm" id="org-rot-right">↻ +90°</button>
      </div>
      <div class="row-2" style="margin-bottom:10px;">
        <button type="button" class="btn btn-secondary btn-sm" id="org-undo" disabled>↩ Undo</button>
        <button type="button" class="btn btn-secondary btn-sm" id="org-redo" disabled>↪ Redo</button>
      </div>
      <details class="tool-settings">
        <summary>⚙ More</summary>
        <div class="tool-settings-body">
          <div class="row-2" style="margin-bottom:8px;">
            <button type="button" class="btn btn-secondary btn-sm" id="org-rot-odd">↻ Odd +90°</button>
            <button type="button" class="btn btn-secondary btn-sm" id="org-rot-even">↻ Even +90°</button>
          </div>
          <div class="row-2" style="margin-bottom:8px;">
            <button type="button" class="btn btn-secondary btn-sm" id="org-add-blank">+ Blank</button>
            <button type="button" class="btn btn-secondary btn-sm" id="org-reverse">Reverse</button>
          </div>
          <button type="button" class="btn btn-danger btn-sm btn-block" id="org-del-sel">Delete Selected</button>
        </div>
      </details>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="org-run" disabled>Save PDF</button>
    `;

    let extractMode = 'keep-selected';
    panel.querySelectorAll('[data-em]').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('[data-em]').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      extractMode = b.dataset.em;
    }));

    const targets = () => { const s = pages.filter(p => p.selected); return s.length ? s : pages; };
    panel.querySelector('#org-undo')?.addEventListener('click', () => restore(history.undo()));
    panel.querySelector('#org-redo')?.addEventListener('click', () => restore(history.redo()));
    panel.querySelector('#org-rot-left')?.addEventListener('click', () => { if (!pages.length) return; targets().forEach(p => { p.rotationDelta = pdf.normalizeAngle(p.rotationDelta - 90); }); pushHistory(); renderGrid(); });
    panel.querySelector('#org-rot-right')?.addEventListener('click', () => { if (!pages.length) return; targets().forEach(p => { p.rotationDelta = pdf.normalizeAngle(p.rotationDelta + 90); }); pushHistory(); renderGrid(); });
    panel.querySelector('#org-rot-odd')?.addEventListener('click', () => { if (!pages.length) return; pages.forEach((p, i) => { if (i % 2 === 0) p.rotationDelta = pdf.normalizeAngle(p.rotationDelta + 90); }); pushHistory(); renderGrid(); });
    panel.querySelector('#org-rot-even')?.addEventListener('click', () => { if (!pages.length) return; pages.forEach((p, i) => { if (i % 2 === 1) p.rotationDelta = pdf.normalizeAngle(p.rotationDelta + 90); }); pushHistory(); renderGrid(); });
    panel.querySelector('#org-add-blank')?.addEventListener('click', () => { if (!sourceFile) return; pages.push({ uid: crypto.randomUUID(), sourceIndex: null, rotationDelta: 0, baseRotation: 0, selected: false, removed: false, thumbDataUrl: null }); pushHistory(); renderGrid(); });
    panel.querySelector('#org-reverse')?.addEventListener('click', () => { if (!pages.length) return; pages.reverse(); pushHistory(); renderGrid(); });
    panel.querySelector('#org-del-sel')?.addEventListener('click', () => { if (!pages.some(p => p.selected)) return showToast('Select pages first.', 'warning'); pages = pages.filter(p => !p.selected); pushHistory(); renderGrid(); });
    panel.querySelector('#org-sel-inv')?.addEventListener('click', () => { pages.forEach(p => p.selected = !p.selected); renderGrid(); });

    panel.querySelector('#org-run').addEventListener('click', async () => {
      if (!sourceFile || !pages.length) return;
      let plan = pages.filter(p => !p.removed);
      if (mode === 'extract') {
        const hasSel = pages.some(p => p.selected);
        if (hasSel) {
          plan = extractMode === 'keep-selected' ? pages.filter(p => p.selected) : pages.filter(p => !p.selected);
        }
      }
      if (!plan.length) { showToast('Select at least one page.', 'error'); return; }
      const btn = panel.querySelector('#org-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const blob = await pdf.rebuildPdfFromPlan(sourceFile, plan, (c, t, m) => tracker.update(c, t, m));
        tracker.done('Saved'); setTimeout(() => tracker.remove(), 600);
        ui.renderResultsCenter(results, { headline: 'PDF Saved', defaultSuffix: mode === 'extract' ? '_extracted' : '_organized', outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size, note: fmtPages(plan.length) }], onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
    return () => { sortable?.destroy?.(); pdfDoc?.destroy?.(); };
  }

  /* ----------------------------------------------------------------------
     3. SPLIT PDF (Live Color-Coded Split + Drag Reorder + Scissors + Half)
     ---------------------------------------------------------------------- */
  function mountSplitPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null, totalPages = 0, splitMode = 'ranges', halfDir = 'vertical';
    let pageOrder = []; // 0-based original page indices in current visual slot order
    let visualCuts = new Set(); // 1-based visual slot numbers after which a split cut occurs
    let sortable = null;
    let loadSeq = 0;

    const isOrderMixed = (orderArr = pageOrder) =>
      orderArr.some((origIdx, slotIdx) => origIdx !== slotIdx);

    const formatGroupCompact = (indices0Based) => {
      if (!indices0Based.length) return '';
      const chunks = [];
      let i = 0;
      while (i < indices0Based.length) {
        let j = i;
        while (j + 1 < indices0Based.length && indices0Based[j + 1] === indices0Based[j] + 1) j++;
        if (j > i) chunks.push(`${indices0Based[i] + 1}-${indices0Based[j] + 1}`);
        else chunks.push(`${indices0Based[i] + 1}`);
        i = j + 1;
      }
      return chunks.join('+');
    };

    const getSlotGroupsFromCuts = (orderArr = pageOrder) => {
      const len = orderArr.length;
      if (!len) return [];
      const sorted = [...visualCuts].filter(n => n >= 1 && n < len).sort((a, b) => a - b);
      const groups = [];
      let start = 0;
      for (const cut of sorted) {
        groups.push(orderArr.slice(start, cut));
        start = cut;
      }
      groups.push(orderArr.slice(start));
      return groups.filter(g => g.length);
    };

    const syncRangeFromCuts = (orderArr = pageOrder) => {
      if (!orderArr.length) return;
      const groups = getSlotGroupsFromCuts(orderArr);
      panel.querySelector('#sp-ranges').value = groups.map(formatGroupCompact).join(', ');
    };

    const syncCutsFromRange = () => {
      visualCuts.clear();
      if (splitMode !== 'ranges' || !totalPages) return;
      const groups = parsePageRanges(panel.querySelector('#sp-ranges').value, totalPages, { keepGroups: true });
      const origToSlot = new Map(pageOrder.map((origIdx, slotIdx) => [origIdx, slotIdx]));
      groups.forEach((g, gi) => {
        if (gi < groups.length - 1 && g.length) {
          const lastSlot = origToSlot.get(g[g.length - 1]);
          if (lastSlot !== undefined && lastSlot < totalPages - 1) visualCuts.add(lastSlot + 1);
        }
      });
    };

    const updateSplitHighlights = (liveCards = null, cloneInfo = null) => {
      if (!totalPages) return;
      const cards = liveCards || Array.from(main.querySelectorAll('#sp-thumbs .page-card'));
      const currentOrder = cards.length ? cards.map(c => parseInt(c.dataset.pidx, 10)) : pageOrder;
      const slotToGroup = new Map();
      const origToGroup = new Map();
      let groupCount = 0;

      if (splitMode === 'half') {
        for (let s = 0; s < currentOrder.length; s++) slotToGroup.set(s, 0);
        groupCount = totalPages * 2;
      } else if (splitMode === 'all') {
        for (let s = 0; s < currentOrder.length; s++) slotToGroup.set(s, s);
        groupCount = totalPages;
      } else if (splitMode === 'every') {
        const n = Math.max(1, parseInt(panel.querySelector('#sp-every').value, 10) || 1);
        for (let s = 0; s < currentOrder.length; s++) slotToGroup.set(s, Math.floor(s / n));
        groupCount = Math.ceil(totalPages / n);
      } else if (liveCards) {
        // Live drag preview: assign parts by current visual slots & cuts
        const groups = getSlotGroupsFromCuts(currentOrder);
        let slotCursor = 0;
        groups.forEach((g, gi) => {
          g.forEach(() => { slotToGroup.set(slotCursor++, gi); });
        });
        groupCount = groups.length;
      } else {
        const groups = parsePageRanges(panel.querySelector('#sp-ranges').value, totalPages, { keepGroups: true });
        groups.forEach((g, gi) => g.forEach(origIdx => { if (!origToGroup.has(origIdx)) origToGroup.set(origIdx, gi); }));
        groupCount = groups.length;
      }

      const sumEl = main.querySelector('#sp-live-summary');
      if (sumEl) sumEl.textContent = splitMode === 'half' ? `→ ${groupCount} halved pages` : (groupCount ? `→ ${groupCount} PDF${groupCount > 1 ? 's' : ''}` : 'No pages matched');

      const resetBtn = main.querySelector('#sp-reset-order');
      if (resetBtn) resetBtn.classList.toggle('hidden', !isOrderMixed(currentOrder));

      cards.forEach((card, slotIdx) => {
        const origIdx = parseInt(card.dataset.pidx, 10);
        const pos = slotIdx + 1;
        const moved = pos !== (origIdx + 1);
        const isCut = visualCuts.has(pos);
        const groupIdx = splitMode === 'ranges' && !liveCards ? origToGroup.get(origIdx) : slotToGroup.get(slotIdx);

        const applyToCard = (targetCard) => {
          const badge = targetCard.querySelector('.split-part-badge');
          const orderBadge = targetCard.querySelector('.page-order-badge');
          const movedTag = targetCard.querySelector('.page-moved-tag');
          const cutBtn = targetCard.querySelector('.split-cut-btn');
          const halfLine = targetCard.querySelector('.split-half-line');

          if (orderBadge) {
            orderBadge.textContent = String(origIdx + 1);
            orderBadge.classList.toggle('is-moved', moved);
            orderBadge.title = moved ? `Original Page ${origIdx + 1} (now in slot #${pos})` : `Page ${origIdx + 1}`;
          }
          if (movedTag) movedTag.classList.toggle('hidden', !moved);
          if (cutBtn) {
            cutBtn.classList.toggle('hidden', splitMode !== 'ranges' || slotIdx >= cards.length - 1);
            cutBtn.classList.toggle('active', isCut);
            cutBtn.title = `Split after slot #${pos}`;
          }
          if (halfLine) {
            halfLine.classList.toggle('hidden', splitMode !== 'half');
            halfLine.classList.toggle('horiz', halfDir === 'horizontal');
          }
          if (splitMode === 'half') {
            targetCard.style.borderColor = '#2563eb';
            targetCard.style.opacity = '1';
            if (badge) { badge.textContent = `2×`; badge.style.background = '#2563eb'; badge.classList.remove('hidden'); }
          } else if (groupIdx !== undefined) {
            const col = SPLIT_COLORS[groupIdx % SPLIT_COLORS.length];
            targetCard.style.borderColor = col;
            targetCard.style.opacity = '1';
            if (badge) { badge.textContent = `Part ${groupIdx + 1}`; badge.style.background = col; badge.classList.remove('hidden'); }
          } else {
            targetCard.style.borderColor = 'var(--border-light)';
            targetCard.style.opacity = '0.45';
            if (badge) badge.classList.add('hidden');
          }
        };

        applyToCard(card);
        if (cloneInfo?.clone && cloneInfo.draggingEl === card) {
          applyToCard(cloneInfo.clone);
        }
      });
    };

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') { showToast('PDF files only.', 'warning'); return; }
      if (!(await ensureUnlockedPdf(file))) return;
      const mySeq = ++loadSeq;
      sortable?.destroy?.();
      sortable = null;
      sourceFile = file;
      const doc = await pdf.loadPdfJsDoc(file);
      if (mySeq !== loadSeq) { await doc.destroy?.(); return; }
      totalPages = doc.numPages;
      pageOrder = Array.from({ length: totalPages }, (_, i) => i);
      visualCuts.clear();
      if (totalPages > 1) visualCuts.add(Math.ceil(totalPages / 2));

      main.innerHTML = `
        <div class="toolbar-strip">
          <div class="toolbar-group">
            <strong>${escapeHtml(file.name)}</strong>
            <span class="fmt-chip">${fmtPages(totalPages)}</span>
            <span class="savings-badge" id="sp-live-summary"></span>
            ${totalPages > 1 ? `<span class="sort-hint-pill">⠿ Drag · Hold on mobile</span>` : ''}
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-secondary btn-xs hidden" id="sp-reset-order">Reset Order</button>
            <button type="button" class="btn btn-secondary btn-xs" id="sp-change">Change</button>
          </div>
        </div>
        <div class="pages-grid" id="sp-thumbs"></div>
      `;

      const grid = main.querySelector('#sp-thumbs');
      main.querySelector('#sp-change').addEventListener('click', () => {
        loadSeq++;
        sortable?.destroy?.(); sortable = null;
        sourceFile = null; totalPages = 0; pageOrder = []; results.innerHTML = '';
        renderEmpty();
        panel.querySelector('#sp-run').disabled = true;
      });
      main.querySelector('#sp-reset-order').addEventListener('click', () => {
        pageOrder = Array.from({ length: totalPages }, (_, i) => i);
        const byOrig = new Map(Array.from(grid.children).map(c => [parseInt(c.dataset.pidx, 10), c]));
        pageOrder.forEach(idx => { const c = byOrig.get(idx); if (c) grid.appendChild(c); });
        syncRangeFromCuts();
        updateSplitHighlights();
      });

      panel.querySelector('#sp-run').disabled = false;
      syncRangeFromCuts();

      // Mount all cards immediately so drag-and-drop works right away while thumbnails stream in
      for (let i = 0; i < totalPages; i++) {
        const card = document.createElement('div');
        card.className = 'page-card';
        card.dataset.pidx = String(i);
        card.innerHTML = `
          <span class="split-part-badge hidden"></span>
          <span class="page-order-badge right">${i + 1}</span>
          <div class="page-thumb-box" style="position:relative;">
            <div class="spinner dark"></div>
            <div class="split-half-line hidden"></div>
          </div>
          <div class="page-label-row">
            <span style="display:inline-flex;align-items:center;gap:4px;">
              <span>Page ${i + 1}</span>
              <span class="page-moved-tag hidden">moved</span>
            </span>
            <button type="button" class="split-cut-btn" title="Split after slot #${i + 1}">✂</button>
          </div>
        `;
        card.querySelector('.split-cut-btn')?.addEventListener('click', (e) => {
          e.stopPropagation();
          const currentSlot = Array.from(grid.children).indexOf(card) + 1;
          if (currentSlot < 1 || currentSlot >= totalPages) return;
          if (visualCuts.has(currentSlot)) visualCuts.delete(currentSlot);
          else visualCuts.add(currentSlot);
          syncRangeFromCuts();
          updateSplitHighlights();
        });
        grid.appendChild(card);
      }

      sortable = ui.enableSmoothSort(grid, {
        itemSelector: ':scope > .page-card',
        getId: el => el.dataset.pidx,
        onLiveReorder: (orderedEls, cloneInfo) => {
          updateSplitHighlights(orderedEls, cloneInfo);
        },
        onReorder: (orderedIds, orderedEls) => {
          pageOrder = orderedIds.map(id => parseInt(id, 10));
          if (splitMode === 'ranges') syncRangeFromCuts(pageOrder);
          updateSplitHighlights();
        }
      });

      updateSplitHighlights();

      // Render thumbnails progressively without blocking drag interactions
      for (let i = 1; i <= totalPages; i++) {
        if (mySeq !== loadSeq) break;
        const { canvas } = await pdf.renderPdfPageToCanvas(doc, i, { scale: 0.36 });
        if (mySeq !== loadSeq) break;
        const card = grid.querySelector(`.page-card[data-pidx="${i - 1}"]`);
        const box = card?.querySelector('.page-thumb-box');
        if (box) {
          box.innerHTML = `<img src="${canvas.toDataURL('image/jpeg', 0.68)}" alt="Page ${i}" draggable="false"><div class="split-half-line ${splitMode === 'half' ? '' : 'hidden'} ${halfDir === 'horizontal' ? 'horiz' : ''}"></div>`;
        }
        if (i % 4 === 0) await yieldToUI();
      }
      await doc.destroy?.();
    };

    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF to split', desc: '', accept: '.pdf', id: 'sp-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <div class="field">
        <div class="seg-group" id="sp-modes">
          <button type="button" class="seg-btn active" data-mode="ranges">Ranges</button>
          <button type="button" class="seg-btn" data-mode="every">Every N</button>
          <button type="button" class="seg-btn" data-mode="all">Burst</button>
          <button type="button" class="seg-btn" data-mode="half">Half</button>
        </div>
      </div>
      <div id="sp-ranges-wrap" class="field">
        <label class="field-label">Pages</label>
        <input type="text" class="input" id="sp-ranges" value="1" placeholder="1-3, 4-6 or 1+5+2, 3-4">
      </div>
      <div id="sp-every-wrap" class="field hidden">
        <label class="field-label">Pages per file</label>
        <input type="number" class="input" id="sp-every" min="1" value="2">
      </div>
      <div id="sp-half-wrap" class="field hidden">
        <label class="field-label">Cut Direction</label>
        <div class="seg-group">
          <button type="button" class="seg-btn active" data-hdir="vertical">Left / Right</button>
          <button type="button" class="seg-btn" data-hdir="horizontal">Top / Bottom</button>
        </div>
      </div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="sp-run" disabled>Split PDF</button>
    `;

    panel.querySelectorAll('#sp-modes [data-mode]').forEach(btn => btn.addEventListener('click', () => {
      panel.querySelectorAll('#sp-modes [data-mode]').forEach(c => c.classList.remove('active'));
      btn.classList.add('active');
      splitMode = btn.dataset.mode;
      panel.querySelector('#sp-ranges-wrap').classList.toggle('hidden', splitMode !== 'ranges');
      panel.querySelector('#sp-every-wrap').classList.toggle('hidden', splitMode !== 'every');
      panel.querySelector('#sp-half-wrap').classList.toggle('hidden', splitMode !== 'half');
      if (splitMode === 'ranges' && totalPages) syncRangeFromCuts();
      updateSplitHighlights();
    }));
    panel.querySelectorAll('[data-hdir]').forEach(btn => btn.addEventListener('click', () => {
      panel.querySelectorAll('[data-hdir]').forEach(c => c.classList.remove('active'));
      btn.classList.add('active');
      halfDir = btn.dataset.hdir;
      updateSplitHighlights();
    }));
    panel.querySelector('#sp-ranges').addEventListener('input', () => { syncCutsFromRange(); updateSplitHighlights(); });
    panel.querySelector('#sp-every').addEventListener('input', updateSplitHighlights);

    panel.querySelector('#sp-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const btn = panel.querySelector('#sp-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const rStr = panel.querySelector('#sp-ranges').value;
        const parts = await pdf.splitPdf(sourceFile, {
          mode: splitMode,
          ranges: rStr,
          everyN: parseInt(panel.querySelector('#sp-every').value, 10) || 1,
          halfDirection: halfDir,
          pageOrder
        }, (c, t, m) => tracker.update(c, t, m));
        tracker.done('Done'); setTimeout(() => tracker.remove(), 600);
        const stem = getBaseName(sourceFile.name);
        ui.renderResultsCenter(results, {
          headline: `${parts.length} PDF${parts.length > 1 ? 's' : ''} Ready`,
          outputs: parts.map(p => ({ originalName: `${stem}_${p.label}.pdf`, ext: 'pdf', blob: p.blob, note: fmtPages(p.pageCount) })),
          zipName: `${stem}_split.zip`,
          onChainTool
        });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
    return () => { loadSeq++; sortable?.destroy?.(); };
  }

  /* ----------------------------------------------------------------------
     4. COMPRESS PDF (Clean UI + Live Multi-Page Preview + Quick KB Chips)
     ---------------------------------------------------------------------- */
  function mountCompressPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let queue = [], stage = null, mode = 'smart', hasFormFields = false;

    const updateFormNotice = () => {
      const box = panel.querySelector('#cmp-form-note');
      if (!box) return;
      if (!hasFormFields) { box.classList.add('hidden'); return; }
      const mayFlatten = mode === 'extreme' || mode === 'target' || mode === 'balanced' || (mode === 'custom' && !panel.querySelector('#cmp-vec')?.checked);
      box.textContent = mayFlatten
        ? 'Fillable form fields detected. Max Quality and Lossless keep fields editable; raster fallback may flatten them.'
        : 'Fillable form fields detected — preserved in this mode.';
      box.classList.remove('hidden');
    };

    const renderQueueBar = () => {
      const bar = main.querySelector('#cmp-batch-bar');
      if (!bar) return;
      if (queue.length <= 1) {
        bar.innerHTML = `<label class="btn btn-secondary btn-xs" style="cursor:pointer;">+ Add PDFs (Batch)<input type="file" id="cmp-add-more" class="sr-only" accept=".pdf" multiple></label>`;
      } else {
        bar.innerHTML = `
          <div class="toolbar-group" style="flex-wrap:wrap;gap:6px;">
            <span class="savings-badge">${queue.length} PDFs in batch</span>
            ${queue.map((f, idx) => `<span class="fmt-chip">${escapeHtml(f.name)} <button type="button" data-rm-q="${idx}" aria-label="Remove ${escapeHtml(f.name)}" style="background:none;border:none;color:inherit;cursor:pointer;padding:0 2px;font-weight:800;">×</button></span>`).join('')}
            <label class="btn btn-secondary btn-xs" style="cursor:pointer;">+ Add PDFs<input type="file" id="cmp-add-more" class="sr-only" accept=".pdf" multiple></label>
          </div>
        `;
      }
      bar.querySelector('#cmp-add-more')?.addEventListener('change', e => {
        if (e.target.files?.length) addFiles(Array.from(e.target.files));
        e.target.value = '';
      });
      bar.querySelectorAll('[data-rm-q]').forEach(b => b.addEventListener('click', () => {
        const idx = parseInt(b.dataset.rmQ, 10);
        queue.splice(idx, 1);
        if (!queue.length) {
          stage?.destroy?.(); stage = null; hasFormFields = false; results.innerHTML = ''; renderEmpty();
          panel.querySelector('#cmp-run').disabled = true; updateFormNotice();
        } else {
          renderBatchView();
        }
      }));
      const runBtn = panel.querySelector('#cmp-run');
      if (runBtn) runBtn.textContent = queue.length > 1 ? `Compress ${queue.length} PDFs` : 'Compress PDF';
    };

    const renderBatchView = async () => {
      if (!queue.length) return;
      const first = queue[0];
      stage?.destroy?.();
      main.innerHTML = `<div id="cmp-stage-host"></div><div id="cmp-batch-bar" style="margin-top:10px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;"></div>`;
      stage = await mountLivePdfStage(main.querySelector('#cmp-stage-host'), first, {
        onChange: () => {
          queue = []; stage?.destroy?.(); stage = null; hasFormFields = false; results.innerHTML = '';
          renderEmpty(); panel.querySelector('#cmp-run').disabled = true; updateFormNotice();
        }
      });
      renderQueueBar();
      panel.querySelector('#cmp-run').disabled = false;
      hasFormFields = false;
      for (const f of queue) {
        if (await pdf.hasPdfFormFields?.(f)) { hasFormFields = true; break; }
      }
      updateFormNotice();
    };

    const addFiles = async (files) => {
      const added = [];
      for (const file of files) {
        if (detectFileType(file) !== 'pdf') { showToast(`PDF files only: ${file.name}`, 'warning'); continue; }
        if (!(await ensureUnlockedPdf(file))) continue;
        added.push(file);
      }
      if (!added.length) return;
      const wasEmpty = queue.length === 0;
      queue.push(...added);
      if (wasEmpty) await renderBatchView();
      else {
        renderQueueBar();
        for (const f of added) {
          if (await pdf.hasPdfFormFields?.(f)) { hasFormFields = true; break; }
        }
        updateFormNotice();
      }
    };

    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop 1 or more PDFs to compress', desc: 'Single file or batch', accept: '.pdf', multiple: true, id: 'cmp-drop' }, f => addFiles(f));

    panel.innerHTML = `
      <div class="preset-grid" id="cmp-presets">
        <button type="button" class="preset-card active" data-preset="smart"><div><div class="preset-card-title">Max Quality</div><div class="preset-card-desc">Crisp vector text</div></div><span class="preset-tag">Best</span></button>
        <button type="button" class="preset-card" data-preset="balanced"><div><div class="preset-card-title">Balanced</div><div class="preset-card-desc">Smaller size</div></div><span class="preset-tag">Auto</span></button>
        <button type="button" class="preset-card" data-preset="target"><div><div class="preset-card-title">Target KB</div><div class="preset-card-desc">Exact file limit</div></div><span class="preset-tag">KB</span></button>
      </div>
      <div id="cmp-form-note" class="hidden" role="status" style="margin:0 0 12px;padding:8px 10px;border-radius:8px;background:var(--bg-subtle);border:1px solid var(--border-light);font-size:0.78rem;color:var(--text-secondary);"></div>
      <div id="cmp-target-wrap" class="field hidden">
        <label class="field-label" for="cmp-kb">Max Size (KB)</label>
        <input type="number" class="input" id="cmp-kb" min="20" value="300" style="margin-bottom:7px;">
        <div class="quick-chips">
          <button type="button" class="qchip" data-kb="100">100 KB</button>
          <button type="button" class="qchip" data-kb="250">250 KB</button>
          <button type="button" class="qchip" data-kb="500">500 KB</button>
          <button type="button" class="qchip" data-kb="1024">1 MB</button>
          <button type="button" class="qchip" data-kb="2048">2 MB</button>
        </div>
      </div>
      <details class="tool-settings">
        <summary>⚙ Settings</summary>
        <div class="tool-settings-body">
          <div class="field">
            <label class="field-label">Extra Modes</label>
            <div class="seg-group" id="cmp-extra-modes">
              <button type="button" class="seg-btn" data-preset="lossless">Lossless</button>
              <button type="button" class="seg-btn" data-preset="extreme">Extreme</button>
              <button type="button" class="seg-btn" data-preset="custom">Custom</button>
            </div>
          </div>
          <div id="cmp-custom-wrap" class="hidden">
            <label class="checkbox-row"><input type="checkbox" id="cmp-vec" checked><span>Preserve vector text</span></label>
            <div class="field"><label class="field-label" for="cmp-q"><span>Quality</span><span class="range-value" id="cmp-qv">80%</span></label><input type="range" class="range" id="cmp-q" min="25" max="98" value="80"></div>
            <div class="field"><label class="field-label" for="cmp-dpi"><span>DPI</span><span class="range-value" id="cmp-dv">150</span></label><input type="range" class="range" id="cmp-dpi" min="72" max="300" step="12" value="150"></div>
          </div>
          <div class="row-2">
            <label class="checkbox-row"><input type="checkbox" id="cmp-gray"><span>Grayscale</span></label>
            <label class="checkbox-row"><input type="checkbox" id="cmp-strip" checked><span>Strip meta</span></label>
          </div>
        </div>
      </details>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="cmp-run" disabled>Compress PDF</button>
    `;

    const selectPreset = (val) => {
      mode = val;
      panel.querySelectorAll('[data-preset]').forEach(x => x.classList.toggle('active', x.dataset.preset === mode));
      panel.querySelector('#cmp-target-wrap').classList.toggle('hidden', mode !== 'target');
      panel.querySelector('#cmp-custom-wrap').classList.toggle('hidden', mode !== 'custom');
      updateFormNotice();
    };
    panel.querySelectorAll('[data-preset]').forEach(c => c.addEventListener('click', () => selectPreset(c.dataset.preset)));
    panel.querySelector('#cmp-vec').addEventListener('change', updateFormNotice);
    panel.querySelectorAll('[data-kb]').forEach(c => c.addEventListener('click', () => { panel.querySelector('#cmp-kb').value = c.dataset.kb; }));
    panel.querySelector('#cmp-q').addEventListener('input', e => { panel.querySelector('#cmp-qv').textContent = `${e.target.value}%`; });
    panel.querySelector('#cmp-dpi').addEventListener('input', e => { panel.querySelector('#cmp-dv').textContent = e.target.value; });

    panel.querySelector('#cmp-run').addEventListener('click', async () => {
      if (!queue.length) return;
      const btn = panel.querySelector('#cmp-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const dpi = parseInt(panel.querySelector('#cmp-dpi').value, 10) || 150;
        const opts = {
          mode, dpi, maxImageDim: Math.round(dpi * 12),
          quality: (parseInt(panel.querySelector('#cmp-q').value, 10) || 80) / 100,
          preserveVector: panel.querySelector('#cmp-vec').checked,
          grayscale: panel.querySelector('#cmp-gray').checked,
          stripMetadata: panel.querySelector('#cmp-strip').checked,
          targetKB: parseFloat(panel.querySelector('#cmp-kb').value) || 300
        };
        const outputs = [];
        for (let i = 0; i < queue.length; i++) {
          const f = queue[i];
          const prefix = queue.length > 1 ? `[${i + 1}/${queue.length}] ` : '';
          const res = await pdf.compressPdf(f, opts, (c, t, m) => tracker.update(i * 100 + Math.round((c / Math.max(1, t)) * 100), queue.length * 100, `${prefix}${m}`));
          outputs.push({ originalName: f.name, ext: 'pdf', blob: res.blob, originalSize: f.size, note: res.label });
        }
        tracker.done('Done'); setTimeout(() => tracker.remove(), 600);
        ui.renderResultsCenter(results, {
          headline: outputs.length > 1 ? `${outputs.length} PDFs Compressed` : (outputs[0].note.includes('Already Optimal') ? 'Already Optimal' : 'PDF Compressed'),
          defaultSuffix: '_compressed',
          outputs,
          zipName: outputs.length > 1 ? 'compressed_pdfs.zip' : undefined,
          onChainTool
        });
      } catch (err) { tracker.remove(); showToast(formatPdfError ? formatPdfError(err) : err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    renderEmpty();
    if (initialFiles.length) addFiles(initialFiles);
    return () => stage?.destroy?.();
  }

  /* ----------------------------------------------------------------------
     5. CANVA-STYLE EDIT PDF & SIGN PDF STUDIO
     - Click "+ Text" → adds box & types directly ON the PDF canvas
     - Move, Resize (corners + side wrap), Rotate (circular bottom handle)
     - Contextual top formatting bar (only shows controls for active selection)
     - Clean Canva Layers stack on the right
     ---------------------------------------------------------------------- */
  function mountVisualEditor(root, { isSignMode = false, initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root, 'studio-layout');
    let controller = null, sigPad = null, currentFile = null;

    const layerLabel = (a, idx) => {
      if (a.type === 'text') return String(a.text || 'Text').split('\n')[0].slice(0, 22);
      if (a.type === 'draw') return `Drawing ${idx + 1}`;
      if (a.type === 'highlight') return `Highlight ${idx + 1}`;
      if (a.type === 'rect') return `Rectangle ${idx + 1}`;
      if (a.type === 'circle') return `Circle ${idx + 1}`;
      if (a.type === 'arrow') return `Arrow ${idx + 1}`;
      if (a.type === 'whiteout') return `Redact ${idx + 1}`;
      if (a.type === 'image') return isSignMode ? `Signature ${idx + 1}` : `Image ${idx + 1}`;
      return `Layer ${idx + 1}`;
    };

    const layerBadge = (a) => ({
      text: 'T', draw: '✎', highlight: '▬', rect: '▭', circle: '○', arrow: '↗', whiteout: '■', image: isSignMode ? '✍' : '🖼'
    }[a.type] || '•');

    const renderLayersPanel = (layers = [], selectedId = null) => {
      const box = panel.querySelector('#ed-layers-list');
      if (!box) return;
      if (!layers.length) {
        box.innerHTML = `<div class="layer-empty">No layers yet</div>`;
        return;
      }
      box.innerHTML = '';
      for (let i = layers.length - 1; i >= 0; i--) {
        const a = layers[i];
        const row = document.createElement('div');
        row.className = `layer-row ${a.id === selectedId ? 'active' : ''} ${a.visible === false ? 'is-hidden' : ''}`;
        row.innerHTML = `
          <span class="layer-type-tag" style="color:${escapeHtml(a.color || '#2563eb')};">${layerBadge(a)}</span>
          <span class="layer-name" title="${escapeHtml(layerLabel(a, i))}">${escapeHtml(layerLabel(a, i))}</span>
          <div class="layer-btns">
            <button type="button" class="layer-icon-btn" data-la="vis" title="Show / Hide">${a.visible === false ? '◌' : '👁'}</button>
            <button type="button" class="layer-icon-btn" data-la="lock" title="Lock">${a.locked ? '🔒' : '🔓'}</button>
            <button type="button" class="layer-icon-btn" data-la="up" title="Up">↑</button>
            <button type="button" class="layer-icon-btn" data-la="down" title="Down">↓</button>
            <button type="button" class="layer-icon-btn danger" data-la="del" title="Delete">✕</button>
          </div>
        `;
        row.addEventListener('click', (e) => {
          if (e.target.closest('button')) return;
          controller?.selectById(a.id);
        });
        row.addEventListener('dblclick', (e) => {
          if (e.target.closest('button')) return;
          if (a.type === 'text') controller?.startInlineEdit(a.id, false);
        });
        row.querySelector('[data-la="vis"]').addEventListener('click', () => controller?.toggleVisibility(a.id));
        row.querySelector('[data-la="lock"]').addEventListener('click', () => controller?.toggleLock(a.id));
        row.querySelector('[data-la="up"]').addEventListener('click', () => controller?.moveLayer(a.id, 1));
        row.querySelector('[data-la="down"]').addEventListener('click', () => controller?.moveLayer(a.id, -1));
        row.querySelector('[data-la="del"]').addEventListener('click', () => controller?.deleteById(a.id));
        box.appendChild(row);
      }
    };

    const syncContextBar = (sel) => {
      const bar = main.querySelector('#canva-ctx-bar');
      if (!bar || !controller) return;
      const tool = controller.state.tool;
      const isDrawTool = ['draw', 'highlight', 'rect', 'circle', 'arrow', 'whiteout'].includes(tool);

      if (!sel && !isDrawTool) {
        bar.classList.add('hidden');
        return;
      }
      bar.classList.remove('hidden');

      const kind = sel ? sel.type : tool;
      const isText = kind === 'text';
      const isImage = kind === 'image';
      const isShape = ['rect', 'circle', 'arrow', 'line', 'draw', 'highlight', 'whiteout'].includes(kind);

      bar.querySelector('#ctx-text-grp').classList.toggle('hidden', !isText);
      bar.querySelector('#ctx-shape-grp').classList.toggle('hidden', !isShape);
      bar.querySelector('#ctx-img-grp').classList.toggle('hidden', !isImage);
      bar.querySelector('#ctx-color-wrap').classList.toggle('hidden', isImage || kind === 'whiteout');
      bar.querySelector('#ctx-fill-btn').classList.toggle('hidden', !(kind === 'rect' || kind === 'circle'));
      bar.querySelector('#ctx-rot-wrap').classList.toggle('hidden', !sel);

      const src = sel || controller.state;
      bar.querySelector('#ctx-color').value = src.color || '#0f172a';
      bar.querySelector('#ctx-font').value = src.fontFamily || 'Helvetica';
      bar.querySelector('#ctx-fs').value = src.fontSize || 22;
      bar.querySelector('#ctx-bold').classList.toggle('active', !!src.bold);
      bar.querySelector('#ctx-italic').classList.toggle('active', !!src.italic);
      bar.querySelector('#ctx-underline').classList.toggle('active', !!src.underline);
      const hasBg = !!src.bgColor;
      bar.querySelector('#ctx-bg-toggle').classList.toggle('active', hasBg);
      bar.querySelector('#ctx-bg-color').classList.toggle('hidden', !hasBg);
      if (hasBg) bar.querySelector('#ctx-bg-color').value = src.bgColor;
      bar.querySelectorAll('[data-align]').forEach(b => b.classList.toggle('active', b.dataset.align === (src.align || 'left')));
      bar.querySelector('#ctx-lw').value = src.lineWidth || 3;
      bar.querySelector('#ctx-fill-btn').classList.toggle('active', !!(sel ? sel.fill : controller.state.fillShape));
      bar.querySelector('#ctx-flip-btn').classList.toggle('active', !!(sel && sel.flipH));
      const opPct = Math.round((src.opacity ?? 1) * 100);
      bar.querySelector('#ctx-op').value = opPct;
      bar.querySelector('#ctx-op-v').textContent = `${opPct}%`;
      if (sel) {
        const ang = Math.round(sel.rotation || 0);
        bar.querySelector('#ctx-rot').value = ang;
        bar.querySelector('#ctx-rot-v').textContent = `${ang}°`;
      }
    };

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') { showToast('PDF files only.', 'warning'); return; }
      if (!(await ensureUnlockedPdf(file))) return;
      currentFile = file;
      controller?.destroy?.();

      main.innerHTML = `
        <div class="editor-shell">
          <div class="editor-toolbar" id="ed-toolbar">
            <button type="button" class="ed-tool-btn active" data-tool="select" title="Select & Move">↖ Select</button>
            <button type="button" class="ed-tool-btn canva-add-text-btn" id="ed-add-text" title="Add Text (T)">+ Text</button>
            ${!isSignMode ? `
            <button type="button" class="ed-tool-btn" data-tool="draw">✎ Draw</button>
            <button type="button" class="ed-tool-btn" data-tool="highlight">▬ Highlight</button>
            <button type="button" class="ed-tool-btn" data-tool="rect">▭ Rect</button>
            <button type="button" class="ed-tool-btn" data-tool="circle">○ Circle</button>
            <button type="button" class="ed-tool-btn" data-tool="arrow">↗ Arrow</button>
            <button type="button" class="ed-tool-btn" data-tool="whiteout">■ Redact</button>
            <label class="ed-tool-btn" style="cursor:pointer;">🖼 Image<input type="file" id="ed-img-input" class="sr-only" accept="image/*"></label>
            ` : ''}
            <div class="tool-sep"></div>
            <button type="button" class="ed-tool-btn" id="ed-undo" title="Undo (Ctrl+Z)">↩</button>
            <button type="button" class="ed-tool-btn" id="ed-redo" title="Redo (Ctrl+Y)">↪</button>
          </div>

          <!-- Canva Contextual Formatting Bar (appears only for selected layer or draw tool) -->
          <div class="canva-context-bar hidden" id="canva-ctx-bar">
            <div class="ctx-group" id="ctx-text-grp">
              <select class="ctx-select" id="ctx-font" aria-label="Font">
                <option value="Helvetica">Sans</option>
                <option value="TimesRoman">Serif</option>
                <option value="Courier">Mono</option>
              </select>
              <div class="ctx-stepper">
                <button type="button" class="ctx-btn" id="ctx-fs-dec">−</button>
                <input type="number" class="ctx-num" id="ctx-fs" min="8" max="120" value="22" aria-label="Font Size">
                <button type="button" class="ctx-btn" id="ctx-fs-inc">+</button>
              </div>
              <button type="button" class="ctx-btn" id="ctx-bold" title="Bold (Ctrl+B)"><strong>B</strong></button>
              <button type="button" class="ctx-btn" id="ctx-italic" title="Italic (Ctrl+I)"><em>I</em></button>
              <button type="button" class="ctx-btn" id="ctx-underline" title="Underline (Ctrl+U)"><u>U</u></button>
              <button type="button" class="ctx-btn" id="ctx-bg-toggle" title="Text Background / Cover">BG</button>
              <input type="color" class="ctx-color hidden" id="ctx-bg-color" value="#ffffff" title="Background Color">
              <button type="button" class="ctx-btn active" data-align="left" title="Left">≡</button>
              <button type="button" class="ctx-btn" data-align="center" title="Center">≣</button>
              <button type="button" class="ctx-btn" data-align="right" title="Right">≡</button>
            </div>

            <div class="ctx-group" id="ctx-color-wrap">
              <input type="color" class="ctx-color" id="ctx-color" value="#0f172a" title="Color">
            </div>

            <div class="ctx-group hidden" id="ctx-shape-grp">
              <label class="ctx-mini-lbl">Size <input type="range" class="ctx-range" id="ctx-lw" min="1" max="14" value="3"></label>
              <button type="button" class="ctx-btn" id="ctx-fill-btn">Fill</button>
            </div>

            <div class="ctx-group hidden" id="ctx-img-grp">
              <button type="button" class="ctx-btn" id="ctx-flip-btn" title="Flip Horizontal">⇆ Flip</button>
            </div>

            <div class="ctx-group">
              <label class="ctx-mini-lbl">Opacity <input type="range" class="ctx-range" id="ctx-op" min="10" max="100" value="100"> <span id="ctx-op-v">100%</span></label>
            </div>

            <div class="ctx-group" id="ctx-rot-wrap">
              <label class="ctx-mini-lbl">↻ <input type="range" class="ctx-range" id="ctx-rot" min="-180" max="180" value="0"> <span id="ctx-rot-v">0°</span></label>
            </div>
          </div>

          <div class="editor-stage-wrap">
            <div class="editor-canvas-stack" id="editor-stack">
              <canvas id="editor-base-canvas"></canvas>
              <canvas id="editor-overlay-canvas"></canvas>
            </div>
          </div>

          <div class="editor-pager">
            <div class="toolbar-group">
              <button type="button" class="btn btn-secondary btn-xs" id="ed-prev">←</button>
              <span id="ed-page-label" style="font-size:0.82rem;font-weight:700;padding:0 6px;">1 / 1</span>
              <button type="button" class="btn btn-secondary btn-xs" id="ed-next">→</button>
            </div>
            <div class="toolbar-group">
              <button type="button" class="btn btn-secondary btn-xs" id="ed-zoom-out">−</button>
              <span id="ed-zoom-label" style="font-family:var(--font-mono);font-size:0.78rem;min-width:40px;text-align:center;">115%</span>
              <button type="button" class="btn btn-secondary btn-xs" id="ed-zoom-in">+</button>
              <button type="button" class="btn btn-secondary btn-xs" id="ed-change">Change</button>
            </div>
          </div>
        </div>
      `;

      const syncToolbarActive = (activeTool) => {
        main.querySelectorAll('#ed-toolbar [data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === activeTool));
        syncContextBar(controller?.getSelected());
      };

      controller = FCPro.visualEditor.createEditorController({
        baseCanvas: main.querySelector('#editor-base-canvas'),
        overlayCanvas: main.querySelector('#editor-overlay-canvas'),
        stackEl: main.querySelector('#editor-stack'),
        file,
        initialTool: 'select',
        onPageChange: (p, t, z) => {
          main.querySelector('#ed-page-label').textContent = `${p} / ${t}`;
          main.querySelector('#ed-zoom-label').textContent = `${Math.round(z * 100)}%`;
        },
        onAnnotationsChange: (cnt, pageLayers, selectedId) => {
          const b = panel.querySelector('#ed-count');
          if (b) b.textContent = `${cnt}`;
          renderLayersPanel(pageLayers, selectedId);
        },
        onSelectionChange: (sel) => syncContextBar(sel),
        onToolChange: syncToolbarActive
      });

      await controller.init();
      panel.querySelector('#ed-save').disabled = false;

      // Toolbar actions
      main.querySelectorAll('#ed-toolbar [data-tool]').forEach(btn => btn.addEventListener('click', () => controller.setTool(btn.dataset.tool)));
      main.querySelector('#ed-add-text').addEventListener('click', () => controller.addTextCenter());
      main.querySelector('#ed-img-input')?.addEventListener('change', e => {
        const f = e.target.files?.[0]; if (!f) return;
        const r = new FileReader(); r.onload = () => controller.placeImageCenter(r.result, 0.28); r.readAsDataURL(f); e.target.value = '';
      });
      main.querySelector('#ed-undo').addEventListener('click', () => controller.undo());
      main.querySelector('#ed-redo').addEventListener('click', () => controller.redo());
      main.querySelector('#ed-prev').addEventListener('click', () => controller.goToPage(controller.state.currentPage - 1));
      main.querySelector('#ed-next').addEventListener('click', () => controller.goToPage(controller.state.currentPage + 1));
      main.querySelector('#ed-zoom-out').addEventListener('click', () => controller.setZoom(controller.state.zoom - 0.15));
      main.querySelector('#ed-zoom-in').addEventListener('click', () => controller.setZoom(controller.state.zoom + 0.15));
      main.querySelector('#ed-change').addEventListener('click', () => {
        controller?.destroy?.(); controller = null; currentFile = null; results.innerHTML = '';
        renderEmpty(); renderLayersPanel([], null); panel.querySelector('#ed-save').disabled = true;
      });

      // Contextual Formatting Bar Live Bindings
      const livePatch = (patch, save = false) => {
        if (!controller) return;
        Object.assign(controller.state, patch);
        if (controller.getSelected()) controller.updateSelected(patch, save);
        syncContextBar(controller.getSelected());
      };

      const bar = main.querySelector('#canva-ctx-bar');
      bar.addEventListener('mousedown', (e) => {
        if (e.target.tagName !== 'INPUT' && e.target.tagName !== 'SELECT') e.preventDefault();
      });
      bar.querySelector('#ctx-font').addEventListener('change', e => { livePatch({ fontFamily: e.target.value }, true); controller.refocusInlineIfEditing?.(); });
      bar.querySelector('#ctx-fs').addEventListener('input', e => livePatch({ fontSize: Math.max(8, Math.min(120, parseInt(e.target.value, 10) || 22)) }));
      bar.querySelector('#ctx-fs').addEventListener('change', e => livePatch({ fontSize: Math.max(8, Math.min(120, parseInt(e.target.value, 10) || 22)) }, true));
      bar.querySelector('#ctx-fs-dec').addEventListener('click', () => {
        const cur = parseInt(bar.querySelector('#ctx-fs').value, 10) || 22;
        livePatch({ fontSize: Math.max(8, cur - 2) }, true);
        controller.refocusInlineIfEditing?.();
      });
      bar.querySelector('#ctx-fs-inc').addEventListener('click', () => {
        const cur = parseInt(bar.querySelector('#ctx-fs').value, 10) || 22;
        livePatch({ fontSize: Math.min(120, cur + 2) }, true);
        controller.refocusInlineIfEditing?.();
      });
      bar.querySelector('#ctx-bold').addEventListener('click', () => {
        const cur = controller.getSelected() ? !!controller.getSelected().bold : !!controller.state.bold;
        livePatch({ bold: !cur }, true);
        controller.refocusInlineIfEditing?.();
      });
      bar.querySelector('#ctx-italic').addEventListener('click', () => {
        const cur = controller.getSelected() ? !!controller.getSelected().italic : !!controller.state.italic;
        livePatch({ italic: !cur }, true);
        controller.refocusInlineIfEditing?.();
      });
      bar.querySelector('#ctx-underline').addEventListener('click', () => {
        const cur = controller.getSelected() ? !!controller.getSelected().underline : !!controller.state.underline;
        livePatch({ underline: !cur }, true);
        controller.refocusInlineIfEditing?.();
      });
      bar.querySelector('#ctx-bg-toggle').addEventListener('click', () => {
        const cur = controller.getSelected() ? controller.getSelected().bgColor : controller.state.bgColor;
        livePatch({ bgColor: cur ? '' : (bar.querySelector('#ctx-bg-color').value || '#ffffff') }, true);
        controller.refocusInlineIfEditing?.();
      });
      bar.querySelector('#ctx-bg-color').addEventListener('input', e => livePatch({ bgColor: e.target.value }));
      bar.querySelector('#ctx-bg-color').addEventListener('change', e => livePatch({ bgColor: e.target.value }, true));
      bar.querySelectorAll('[data-align]').forEach(b => b.addEventListener('click', () => { livePatch({ align: b.dataset.align }, true); controller.refocusInlineIfEditing?.(); }));
      bar.querySelector('#ctx-color').addEventListener('input', e => livePatch({ color: e.target.value }));
      bar.querySelector('#ctx-color').addEventListener('change', e => livePatch({ color: e.target.value }, true));
      bar.querySelector('#ctx-lw').addEventListener('input', e => livePatch({ lineWidth: parseInt(e.target.value, 10) || 3 }));
      bar.querySelector('#ctx-lw').addEventListener('change', e => livePatch({ lineWidth: parseInt(e.target.value, 10) || 3 }, true));
      bar.querySelector('#ctx-fill-btn').addEventListener('click', () => {
        const cur = controller.getSelected() ? !!controller.getSelected().fill : !!controller.state.fillShape;
        livePatch({ fill: !cur, fillShape: !cur }, true);
      });
      bar.querySelector('#ctx-flip-btn').addEventListener('click', () => {
        const sel = controller.getSelected();
        if (sel?.type === 'image') controller.updateSelected({ flipH: !sel.flipH }, true);
      });
      bar.querySelector('#ctx-op').addEventListener('input', e => livePatch({ opacity: (parseInt(e.target.value, 10) || 100) / 100 }));
      bar.querySelector('#ctx-op').addEventListener('change', e => livePatch({ opacity: (parseInt(e.target.value, 10) || 100) / 100 }, true));
      bar.querySelector('#ctx-rot').addEventListener('input', e => livePatch({ rotation: parseInt(e.target.value, 10) || 0 }));
      bar.querySelector('#ctx-rot').addEventListener('change', e => livePatch({ rotation: parseInt(e.target.value, 10) || 0 }, true));

      FCPro._activeEditor = controller;
    };

    const renderEmpty = () => ui.renderDropZone(main, {
      title: isSignMode ? 'Drop a PDF to sign' : 'Drop a PDF to edit',
      desc: '',
      accept: '.pdf',
      id: 'ed-drop'
    }, f => loadFile(f[0]));

    panel.innerHTML = isSignMode ? `
      <h3 class="panel-title">Signature <span class="fmt-chip" id="ed-count">0</span></h3>
      <div class="seg-group" style="margin-bottom:11px;">
        <button type="button" class="seg-btn active" data-sigtab="draw">Draw</button>
        <button type="button" class="seg-btn" data-sigtab="type">Type</button>
        <button type="button" class="seg-btn" data-sigtab="upload">Upload</button>
      </div>
      <div id="sig-tab-draw">
        <div class="sig-pad-box" style="margin-bottom:8px;"><canvas id="sig-draw-canvas"></canvas></div>
        <div class="toolbar-strip" style="margin-bottom:10px;">
          <input type="color" id="sig-ink-color" value="#0f172a" style="width:34px;height:28px;border:1px solid var(--border-light);border-radius:6px;padding:2px;">
          <button type="button" class="btn btn-secondary btn-xs" id="sig-clear">Clear</button>
        </div>
      </div>
      <div id="sig-tab-type" class="hidden">
        <div class="field"><input type="text" class="input" id="sig-type-text" placeholder="Your name"></div>
        <div class="sig-type-preview-box" id="sig-type-preview-wrap" style="margin-bottom:8px;"><img id="sig-type-preview" alt="Signature preview"></div>
        <div class="row-2" style="margin-bottom:10px;">
          <select class="select" id="sig-font"><option value="Dancing Script">Script</option><option value="Caveat">Hand</option></select>
          <input type="color" class="input" id="sig-type-color" value="#0f172a" style="padding:3px;height:38px;">
        </div>
        <label class="checkbox-row"><input type="checkbox" id="sig-add-date"><span>Include date</span></label>
      </div>
      <div id="sig-tab-upload" class="hidden">
        <div class="field"><input type="file" class="input" id="sig-upload-input" accept="image/*"></div>
      </div>
      <button type="button" class="btn btn-secondary btn-block" id="sig-place" style="margin-bottom:10px;">+ Place Signature</button>
      <div id="sig-saved-wrap" class="field hidden">
        <label class="field-label">Saved Signatures</label>
        <div class="sig-saved-grid" id="sig-saved-grid"></div>
      </div>
      <div class="field">
        <label class="field-label">Layers</label>
        <div class="layers-list" id="ed-layers-list"><div class="layer-empty">No layers yet</div></div>
      </div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="ed-save" disabled>Save Signed PDF</button>
    ` : `
      <h3 class="panel-title"><span>Layers</span><span class="fmt-chip" id="ed-count">0</span></h3>
      <div class="layers-list canva-layers-list" id="ed-layers-list"><div class="layer-empty">No layers yet</div></div>
      <div class="row-2" style="margin-bottom:12px;">
        <button type="button" class="btn btn-secondary btn-sm" id="ed-quick-text">+ Text</button>
        <button type="button" class="btn btn-secondary btn-sm" id="ed-clear-page">Clear Page</button>
      </div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="ed-save" disabled>Export PDF</button>
    `;

    if (isSignMode) {
      let sigTab = 'draw', uploadedSigUrl = null;
      const SIG_STORE = 'tkp_saved_sigs_v1';
      const loadSavedSigs = () => { try { return JSON.parse(localStorage.getItem(SIG_STORE) || '[]'); } catch (_) { return []; } };
      const saveSigToLibrary = (dataUrl) => {
        try {
          const list = loadSavedSigs().filter(x => x !== dataUrl);
          list.unshift(dataUrl);
          localStorage.setItem(SIG_STORE, JSON.stringify(list.slice(0, 3)));
          renderSavedSigs();
        } catch (_) {}
      };
      const renderSavedSigs = () => {
        const list = loadSavedSigs();
        const wrap = panel.querySelector('#sig-saved-wrap');
        const grid = panel.querySelector('#sig-saved-grid');
        wrap.classList.toggle('hidden', !list.length);
        grid.innerHTML = '';
        list.forEach((url, idx) => {
          const item = document.createElement('div');
          item.className = 'sig-saved-item';
          item.innerHTML = `<img src="${url}" alt="Saved signature"><button type="button" class="sig-saved-del" title="Remove">✕</button>`;
          item.addEventListener('click', (e) => {
            if (e.target.closest('.sig-saved-del')) return;
            if (!controller) return showToast('Upload a PDF first.', 'warning');
            controller.placeImageCenter(url, 0.28);
          });
          item.querySelector('.sig-saved-del').addEventListener('click', () => {
            const next = loadSavedSigs().filter((_, i) => i !== idx);
            try { localStorage.setItem(SIG_STORE, JSON.stringify(next)); } catch (_) {}
            renderSavedSigs();
          });
          grid.appendChild(item);
        });
      };

      const updateTypedPreview = () => {
        const img = panel.querySelector('#sig-type-preview');
        if (!img) return;
        img.src = FCPro.visualEditor.renderTypedSignatureDataUrl(
          panel.querySelector('#sig-type-text').value || 'Your Name',
          {
            font: panel.querySelector('#sig-font').value,
            color: panel.querySelector('#sig-type-color').value,
            dateLine: panel.querySelector('#sig-add-date').checked ? new Date().toLocaleDateString() : ''
          }
        );
      };

      sigPad = FCPro.visualEditor.initSignaturePad(panel.querySelector('#sig-draw-canvas'));
      panel.querySelector('#sig-ink-color').addEventListener('input', e => sigPad.setColor(e.target.value));
      panel.querySelector('#sig-clear').addEventListener('click', () => sigPad.clear());
      ['#sig-type-text', '#sig-font', '#sig-type-color', '#sig-add-date'].forEach(sel => {
        panel.querySelector(sel).addEventListener('input', updateTypedPreview);
        panel.querySelector(sel).addEventListener('change', updateTypedPreview);
      });
      panel.querySelectorAll('[data-sigtab]').forEach(btn => btn.addEventListener('click', () => {
        panel.querySelectorAll('[data-sigtab]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active'); sigTab = btn.dataset.sigtab;
        panel.querySelector('#sig-tab-draw').classList.toggle('hidden', sigTab !== 'draw');
        panel.querySelector('#sig-tab-type').classList.toggle('hidden', sigTab !== 'type');
        panel.querySelector('#sig-tab-upload').classList.toggle('hidden', sigTab !== 'upload');
        if (sigTab === 'type') updateTypedPreview();
      }));
      panel.querySelector('#sig-upload-input').addEventListener('change', e => {
        const f = e.target.files?.[0]; if (!f) return;
        const r = new FileReader(); r.onload = () => { uploadedSigUrl = r.result; showToast('Image loaded', 'success', 1600); }; r.readAsDataURL(f);
      });
      panel.querySelector('#sig-place').addEventListener('click', () => {
        if (!controller) return showToast('Upload a PDF first.', 'warning');
        let url = null;
        if (sigTab === 'draw') { if (!sigPad.hasInk()) return showToast('Draw your signature.', 'warning'); url = sigPad.toDataUrl(); }
        else if (sigTab === 'type') url = FCPro.visualEditor.renderTypedSignatureDataUrl(panel.querySelector('#sig-type-text').value || 'Signature', { font: panel.querySelector('#sig-font').value, color: panel.querySelector('#sig-type-color').value, dateLine: panel.querySelector('#sig-add-date').checked ? new Date().toLocaleDateString() : '' });
        else url = uploadedSigUrl;
        if (!url) return showToast('Upload an image first.', 'warning');
        saveSigToLibrary(url);
        controller.placeImageCenter(url, 0.28);
      });
      updateTypedPreview();
      renderSavedSigs();
    } else {
      panel.querySelector('#ed-quick-text').addEventListener('click', () => {
        if (!controller) return showToast('Upload a PDF first.', 'warning');
        controller.addTextCenter();
      });
      panel.querySelector('#ed-clear-page').addEventListener('click', () => controller?.clearPage());
    }

    panel.querySelector('#ed-save').addEventListener('click', async () => {
      if (!controller || !currentFile) return;
      const btn = panel.querySelector('#ed-save'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const blob = await controller.exportPdf((c, t, m) => tracker.update(c, t, m));
        tracker.done('Saved'); setTimeout(() => tracker.remove(), 600);
        ui.renderResultsCenter(results, { headline: isSignMode ? 'Signed PDF' : 'Edited PDF', defaultSuffix: isSignMode ? '_signed' : '_edited', outputs: [{ originalName: currentFile.name, ext: 'pdf', blob, originalSize: currentFile.size }], onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
    return () => { if (FCPro._activeEditor === controller) FCPro._activeEditor = null; controller?.destroy?.(); sigPad?.destroy?.(); };
  }

  /* ----------------------------------------------------------------------
     6. WATERMARK PDF (Live Multi-Layer Studio + Clean Settings Drawer)
     ---------------------------------------------------------------------- */
  function mountWatermarkPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null, pdfDoc = null, currentPage = 1, totalPages = 0;
    let basePageW = 595, basePageH = 842;
    const imgCache = new Map();

    const makeTextLayer = (idx = 1) => ({
      id: crypto.randomUUID(), visible: true, kind: 'text',
      text: idx === 1 ? 'Watermark' : `Layer ${idx}`,
      fontFamily: 'Helvetica', bold: true, fontSize: 48,
      color: '#ef4444', opacity: 0.28, rotation: -45,
      layout: 'center', posX: 0.5, posY: 0.5, pageRange: 'all',
      imageFile: null, imageDataUrl: null, imageScale: 0.35
    });

    const makeImageLayer = () => ({
      id: crypto.randomUUID(), visible: true, kind: 'image',
      text: '', fontFamily: 'Helvetica', bold: true, fontSize: 48,
      color: '#ef4444', opacity: 0.35, rotation: 0,
      layout: 'center', posX: 0.5, posY: 0.5, pageRange: 'all',
      imageFile: null, imageDataUrl: null, imageScale: 0.32
    });

    let layers = [makeTextLayer(1)];
    let selectedId = layers[0].id;
    const getSelected = () => layers.find(l => l.id === selectedId) || layers[0];
    const cssFont = (fam) => fam === 'TimesRoman' ? 'Georgia, serif' : fam === 'Courier' ? '"JetBrains Mono", monospace' : 'Inter, Helvetica, sans-serif';

    const drawLiveOverlay = () => {
      const ov = main.querySelector('#wm-overlay-canvas');
      if (!ov) return;
      const ctx = ov.getContext('2d');
      const w = ov.width, h = ov.height;
      const ptScale = w / Math.max(1, basePageW);
      ctx.clearRect(0, 0, w, h);

      for (const layer of layers) {
        if (!layer.visible) continue;
        const targets = new Set(parsePageRanges(layer.pageRange || 'all', Math.max(1, totalPages)));
        if (!targets.has(currentPage - 1)) continue;

        ctx.save();
        ctx.globalAlpha = layer.opacity ?? 0.28;
        const rad = ((layer.rotation ?? -45) * Math.PI) / 180;
        const layout = layer.layout || 'center';

        if (layer.kind === 'image' && layer.imageDataUrl) {
          const img = imgCache.get(layer.imageDataUrl);
          if (img) {
            const iw = w * Math.max(0.05, Math.min(1, layer.imageScale ?? 0.35));
            const ih = iw * (img.naturalHeight / Math.max(1, img.naturalWidth));
            if (layout === 'tile') {
              for (let x = 20 * ptScale; x < w; x += iw * 1.45) {
                for (let y = 20 * ptScale; y < h; y += ih * 1.55) {
                  ctx.save(); ctx.translate(x + iw / 2, y + ih / 2); ctx.rotate(-rad); ctx.drawImage(img, -iw / 2, -ih / 2, iw, ih); ctx.restore();
                }
              }
            } else {
              let cx = w / 2, cy = h / 2;
              const pad = 32 * ptScale;
              if (layout === 'custom') { cx = (layer.posX ?? 0.5) * w; cy = (layer.posY ?? 0.5) * h; }
              else if (layout === 'top-left') { cx = pad + iw / 2; cy = pad + ih / 2; }
              else if (layout === 'top-right') { cx = w - pad - iw / 2; cy = pad + ih / 2; }
              else if (layout === 'bottom-left') { cx = pad + iw / 2; cy = h - pad - ih / 2; }
              else if (layout === 'bottom-right') { cx = w - pad - iw / 2; cy = h - pad - ih / 2; }
              ctx.translate(cx, cy);
              if (layout === 'center' || layout === 'custom') ctx.rotate(-rad);
              ctx.drawImage(img, -iw / 2, -ih / 2, iw, ih);
            }
          }
        } else if (layer.kind === 'text' && layer.text) {
          const pxSize = Math.max(8, (layer.fontSize || 48) * ptScale);
          ctx.font = `${layer.bold !== false ? '700' : '400'} ${pxSize}px ${cssFont(layer.fontFamily)}`;
          ctx.fillStyle = layer.color || '#ef4444';
          ctx.textBaseline = 'middle';
          ctx.textAlign = 'center';
          const tw = ctx.measureText(layer.text).width;
          if (layout === 'tile') {
            const stepX = Math.max(160 * ptScale, tw + 80 * ptScale);
            const stepY = Math.max(120 * ptScale, pxSize + 100 * ptScale);
            for (let x = 0; x < w + stepX; x += stepX) {
              for (let y = 0; y < h + stepY; y += stepY) {
                ctx.save(); ctx.translate(x, y); ctx.rotate(-rad); ctx.fillText(layer.text, 0, 0); ctx.restore();
              }
            }
          } else {
            let cx = w / 2, cy = h / 2;
            const pad = 36 * ptScale;
            if (layout === 'custom') { cx = (layer.posX ?? 0.5) * w; cy = (layer.posY ?? 0.5) * h; }
            else if (layout === 'top-left') { cx = pad + tw / 2; cy = pad + pxSize / 2; }
            else if (layout === 'top-right') { cx = w - pad - tw / 2; cy = pad + pxSize / 2; }
            else if (layout === 'bottom-left') { cx = pad + tw / 2; cy = h - pad - pxSize / 2; }
            else if (layout === 'bottom-right') { cx = w - pad - tw / 2; cy = h - pad - pxSize / 2; }
            ctx.translate(cx, cy);
            if (layout === 'center' || layout === 'custom') ctx.rotate(-rad);
            ctx.fillText(layer.text, 0, 0);
          }
        }
        ctx.restore();
      }
    };

    const renderPage = async (dir = 0) => {
      if (!pdfDoc) return;
      const baseCanvas = main.querySelector('#wm-base-canvas');
      const ovCanvas = main.querySelector('#wm-overlay-canvas');
      const stack = main.querySelector('#wm-stack');
      if (!baseCanvas || !ovCanvas) return;

      const page = await pdfDoc.getPage(currentPage);
      const ptVp = page.getViewport({ scale: 1.0 });
      basePageW = ptVp.width; basePageH = ptVp.height;
      const fitScale = Math.min(1.2, 580 / Math.max(1, ptVp.width));
      const vp = page.getViewport({ scale: fitScale });
      baseCanvas.width = ovCanvas.width = Math.round(vp.width);
      baseCanvas.height = ovCanvas.height = Math.round(vp.height);
      const bctx = baseCanvas.getContext('2d');
      bctx.fillStyle = '#FFFFFF';
      bctx.fillRect(0, 0, baseCanvas.width, baseCanvas.height);
      await page.render({ canvasContext: bctx, viewport: vp }).promise;

      main.querySelector('#wm-page-label').textContent = `${currentPage} / ${totalPages}`;
      drawLiveOverlay();
      if (stack && dir !== 0) {
        stack.classList.remove('page-anim-next', 'page-anim-prev');
        void stack.offsetWidth;
        stack.classList.add(dir > 0 ? 'page-anim-next' : 'page-anim-prev');
      }
    };

    let wmSortable = null;
    const renderLayerList = () => {
      const box = panel.querySelector('#wm-layers-list');
      if (!box) return;
      wmSortable?.destroy?.();
      wmSortable = null;
      box.innerHTML = '';
      layers.forEach((l, idx) => {
        const row = document.createElement('div');
        row.className = `layer-row ${l.id === selectedId ? 'active' : ''} ${!l.visible ? 'is-hidden' : ''}`;
        row.dataset.id = l.id;
        const label = l.kind === 'image' ? (l.imageFile ? l.imageFile.name : `Logo ${idx + 1}`) : ((l.text || '(empty)').slice(0, 20));
        row.innerHTML = `
          ${layers.length > 1 ? `<span class="drag-grip" title="Drag to reorder">⋮⋮</span>` : ''}
          <span class="layer-swatch" style="background:${l.kind === 'image' ? '#2563eb' : escapeHtml(l.color)};"></span>
          <span class="layer-name" title="${escapeHtml(label)}">${escapeHtml(label)}</span>
          <div class="layer-btns">
            <button type="button" class="layer-icon-btn" data-a="vis">${l.visible ? '👁' : '◌'}</button>
            <button type="button" class="layer-icon-btn danger" data-a="del" ${layers.length <= 1 ? 'disabled' : ''}>✕</button>
          </div>
        `;
        row.addEventListener('click', (e) => {
          if (e.target.closest('button')) return;
          selectedId = l.id; syncPanelToLayer(); renderLayerList();
        });
        row.querySelector('[data-a="vis"]').addEventListener('click', () => { l.visible = !l.visible; renderLayerList(); drawLiveOverlay(); });
        row.querySelector('[data-a="del"]').addEventListener('click', () => {
          if (layers.length <= 1) return;
          layers = layers.filter(x => x.id !== l.id);
          if (selectedId === l.id) selectedId = layers[0].id;
          renderLayerList(); syncPanelToLayer(); drawLiveOverlay();
        });
        box.appendChild(row);
      });
      if (layers.length > 1) {
        wmSortable = ui.enableSmoothSort(box, {
          itemSelector: ':scope > .layer-row',
          axis: 'y',
          liftScale: 0.96,
          getId: el => el.dataset.id,
          onReorder: (orderedIds) => {
            layers.sort((a, b) => orderedIds.indexOf(a.id) - orderedIds.indexOf(b.id));
            drawLiveOverlay();
          }
        });
      }
    };

    const syncPanelToLayer = () => {
      const l = getSelected();
      if (!l) return;
      panel.querySelector('#wm-t').classList.toggle('hidden', l.kind !== 'text');
      panel.querySelector('#wm-i').classList.toggle('hidden', l.kind !== 'image');
      panel.querySelector('#wm-text').value = l.text || '';
      panel.querySelector('#wm-font').value = l.fontFamily || 'Helvetica';
      panel.querySelector('#wm-bold').checked = l.bold !== false;
      panel.querySelector('#wm-fs').value = l.fontSize || 48;
      panel.querySelector('#wm-fs-v').textContent = l.fontSize || 48;
      panel.querySelector('#wm-col').value = l.color || '#ef4444';
      panel.querySelector('#wm-sc').value = Math.round((l.imageScale ?? 0.35) * 100);
      panel.querySelector('#wm-sc-v').textContent = `${Math.round((l.imageScale ?? 0.35) * 100)}%`;
      panel.querySelector('#wm-op').value = Math.round((l.opacity ?? 0.28) * 100);
      panel.querySelector('#wm-op-v').textContent = `${Math.round((l.opacity ?? 0.28) * 100)}%`;
      panel.querySelector('#wm-ang').value = l.rotation ?? -45;
      panel.querySelector('#wm-ang-v').textContent = `${l.rotation ?? -45}°`;
      panel.querySelector('#wm-layout').value = l.layout || 'center';
      panel.querySelector('#wm-pages').value = l.pageRange || 'all';
    };

    let queuedFiles = [];
    let activeFileIdx = 0;

    const renderPreviewFor = async (idx) => {
      if (!queuedFiles.length) return;
      activeFileIdx = Math.max(0, Math.min(queuedFiles.length - 1, idx));
      sourceFile = queuedFiles[activeFileIdx];
      pdfDoc?.destroy?.();
      pdfDoc = await pdf.loadPdfJsDoc(sourceFile);
      totalPages = pdfDoc.numPages;
      currentPage = 1;

      const batchChips = queuedFiles.length > 1 ? `
        <div class="wm-batch-bar" style="display:flex;flex-wrap:wrap;gap:6px;padding:8px 12px;border-bottom:1px solid var(--border-subtle);background:var(--bg-subtle);">
          ${queuedFiles.map((f, i) => `
            <span class="batch-chip ${i === activeFileIdx ? 'active' : ''}" data-bi="${i}" style="display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font-size:0.78rem;font-weight:600;cursor:pointer;border:1px solid ${i === activeFileIdx ? 'var(--accent)' : 'var(--border-subtle)'};background:${i === activeFileIdx ? 'var(--accent-soft,rgba(255,71,87,0.12))' : 'var(--bg-surface)'};color:var(--text-primary);">
              <span>${escapeHtml(f.name)}</span>
              <button type="button" data-bdel="${i}" aria-label="Remove ${escapeHtml(f.name)}" style="border:none;background:none;color:var(--text-tertiary);cursor:pointer;padding:0 2px;font-size:0.8rem;">✕</button>
            </span>
          `).join('')}
        </div>
      ` : '';

      main.innerHTML = `
        <div class="editor-shell">
          <div class="file-pill-bar" style="margin-bottom:0;">
            <strong>${queuedFiles.length > 1 ? `${queuedFiles.length} PDFs · Previewing ${escapeHtml(sourceFile.name)} (${fmtPages(totalPages)})` : `${escapeHtml(sourceFile.name)} · ${fmtPages(totalPages)}`}</strong>
            <div style="display:flex;gap:6px;align-items:center;">
              <button type="button" class="btn btn-secondary btn-xs" id="wm-add-more">+ Add PDFs</button>
              <button type="button" class="btn btn-secondary btn-xs" id="wm-ch">Clear</button>
              <input type="file" id="wm-more-input" accept=".pdf" multiple class="sr-only">
            </div>
          </div>
          ${batchChips}
          <div class="editor-stage-wrap" style="min-height:420px;">
            <div class="editor-canvas-stack" id="wm-stack">
              <canvas id="wm-base-canvas"></canvas>
              <canvas id="wm-overlay-canvas" style="position:absolute;inset:0;cursor:move;touch-action:none;"></canvas>
            </div>
          </div>
          <div class="editor-pager">
            <div class="toolbar-group">
              <button type="button" class="btn btn-secondary btn-xs" id="wm-prev">←</button>
              <span id="wm-page-label" style="font-size:0.82rem;font-weight:700;padding:0 6px;">1 / ${totalPages}</span>
              <button type="button" class="btn btn-secondary btn-xs" id="wm-next">→</button>
            </div>
          </div>
        </div>
      `;

      main.querySelectorAll('.batch-chip').forEach(ch => ch.addEventListener('click', (e) => {
        if (e.target.closest('[data-bdel]')) return;
        renderPreviewFor(parseInt(ch.dataset.bi, 10));
      }));
      main.querySelectorAll('[data-bdel]').forEach(btn => btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const delIdx = parseInt(btn.dataset.bdel, 10);
        queuedFiles.splice(delIdx, 1);
        if (!queuedFiles.length) {
          sourceFile = null; pdfDoc?.destroy?.(); pdfDoc = null; results.innerHTML = ''; renderEmpty();
          panel.querySelector('#wm-run').disabled = true;
          panel.querySelector('#wm-run').textContent = 'Apply Watermarks';
        } else {
          renderPreviewFor(Math.min(activeFileIdx, queuedFiles.length - 1));
        }
      }));
      main.querySelector('#wm-add-more').addEventListener('click', () => main.querySelector('#wm-more-input').click());
      main.querySelector('#wm-more-input').addEventListener('change', async (e) => {
        if (e.target.files?.length) await addFiles(Array.from(e.target.files));
        e.target.value = '';
      });

      const ov = main.querySelector('#wm-overlay-canvas');
      let dragging = false;
      const moveTo = (e) => {
        const rect = ov.getBoundingClientRect();
        const cx = e.touches ? e.touches[0].clientX : e.clientX;
        const cy = e.touches ? e.touches[0].clientY : e.clientY;
        const l = getSelected();
        if (!l) return;
        l.layout = 'custom';
        l.posX = Math.max(0.05, Math.min(0.95, (cx - rect.left) / rect.width));
        l.posY = Math.max(0.05, Math.min(0.95, (cy - rect.top) / rect.height));
        panel.querySelector('#wm-layout').value = 'custom';
        drawLiveOverlay();
      };
      ov.addEventListener('mousedown', e => { dragging = true; moveTo(e); });
      ov.addEventListener('mousemove', e => { if (dragging) moveTo(e); });
      global.addEventListener('mouseup', () => { dragging = false; });
      ov.addEventListener('touchstart', e => { e.preventDefault(); dragging = true; moveTo(e); }, { passive: false });
      ov.addEventListener('touchmove', e => { if (dragging) { e.preventDefault(); moveTo(e); } }, { passive: false });
      ov.addEventListener('touchend', () => { dragging = false; });

      main.querySelector('#wm-prev').addEventListener('click', () => { if (currentPage > 1) { currentPage--; renderPage(-1); } });
      main.querySelector('#wm-next').addEventListener('click', () => { if (currentPage < totalPages) { currentPage++; renderPage(1); } });
      main.querySelector('#wm-ch').addEventListener('click', () => {
        queuedFiles = []; sourceFile = null; pdfDoc?.destroy?.(); pdfDoc = null; results.innerHTML = ''; renderEmpty();
        const runBtn = panel.querySelector('#wm-run');
        runBtn.disabled = true; runBtn.textContent = 'Apply Watermarks';
      });
      const runBtn = panel.querySelector('#wm-run');
      runBtn.disabled = false;
      runBtn.textContent = queuedFiles.length > 1 ? `Apply to ${queuedFiles.length} PDFs` : 'Apply Watermarks';
      await renderPage(0);
    };

    const addFiles = async (fileList) => {
      const pdfs = Array.from(fileList || []).filter(f => detectFileType(f) === 'pdf');
      if (!pdfs.length) return showToast('PDF only.', 'warning');
      const added = [];
      for (const f of pdfs) {
        if (await ensureUnlockedPdf(f)) added.push(f);
      }
      if (!added.length) return;
      const wasEmpty = !queuedFiles.length;
      queuedFiles.push(...added);
      await renderPreviewFor(wasEmpty ? 0 : activeFileIdx);
    };

    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop one or more PDFs', desc: 'Supports single PDF or batch watermarking', accept: '.pdf', multiple: true, id: 'wm-drop' }, f => addFiles(f));

    panel.innerHTML = `
      <h3 class="panel-title">
        <span>Layers</span>
        <div class="toolbar-group">
          <button type="button" class="btn btn-secondary btn-xs" id="wm-add-text">+ Text</button>
          <button type="button" class="btn btn-secondary btn-xs" id="wm-add-img">+ Logo</button>
        </div>
      </h3>
      <div class="layers-list" id="wm-layers-list" style="margin-bottom:12px;"></div>
      <div id="wm-t">
        <div class="field" style="margin-bottom:7px;"><input type="text" class="input" id="wm-text" placeholder="Watermark text…" aria-label="Watermark text"></div>
        <div class="quick-chips" style="margin-bottom:10px;">
          <button type="button" class="qchip" data-wmp="CONFIDENTIAL">CONFIDENTIAL</button>
          <button type="button" class="qchip" data-wmp="DRAFT">DRAFT</button>
          <button type="button" class="qchip" data-wmp="COPY">COPY</button>
          <button type="button" class="qchip" data-wmp="PAID">PAID</button>
        </div>
        <div class="row-2">
          <div class="field"><label class="field-label" for="wm-fs">Size <span class="range-value" id="wm-fs-v">48</span></label><input type="range" class="range" id="wm-fs" min="12" max="120" value="48"></div>
          <div class="field"><label class="field-label" for="wm-col">Color</label><input type="color" class="input" id="wm-col" value="#ef4444" style="padding:3px;height:36px;"></div>
        </div>
      </div>
      <div id="wm-i" class="hidden">
        <div class="field"><input type="file" class="input" id="wm-img-file" accept="image/*" aria-label="Watermark logo image"></div>
        <div class="field"><label class="field-label" for="wm-sc">Scale <span class="range-value" id="wm-sc-v">35%</span></label><input type="range" class="range" id="wm-sc" min="10" max="90" value="35"></div>
      </div>
      <div class="row-2">
        <div class="field"><label class="field-label" for="wm-op">Opacity <span class="range-value" id="wm-op-v">28%</span></label><input type="range" class="range" id="wm-op" min="5" max="100" value="28"></div>
        <div class="field"><label class="field-label" for="wm-ang">Angle <span class="range-value" id="wm-ang-v">-45°</span></label><input type="range" class="range" id="wm-ang" min="-90" max="90" value="-45"></div>
      </div>
      <details class="tool-settings">
        <summary>⚙ Settings</summary>
        <div class="tool-settings-body">
          <div class="row-2">
            <div class="field"><label class="field-label" for="wm-font">Font</label><select class="select" id="wm-font"><option value="Helvetica">Sans</option><option value="TimesRoman">Serif</option><option value="Courier">Mono</option></select></div>
            <div class="field" style="padding-top:22px;"><label class="checkbox-row"><input type="checkbox" id="wm-bold" checked><span>Bold</span></label></div>
          </div>
          <div class="row-2">
            <div class="field"><label class="field-label" for="wm-layout">Position</label>
              <select class="select" id="wm-layout">
                <option value="center">Center</option><option value="tile">Tiled</option><option value="custom">Custom</option>
                <option value="top-left">Top Left</option><option value="top-right">Top Right</option>
                <option value="bottom-left">Bottom Left</option><option value="bottom-right">Bottom Right</option>
              </select>
            </div>
            <div class="field"><label class="field-label" for="wm-pages">Pages</label><input class="input" id="wm-pages" value="all"></div>
          </div>
        </div>
      </details>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="wm-run" disabled>Apply Watermarks</button>
    `;

    panel.querySelector('#wm-add-text').addEventListener('click', () => {
      const nl = makeTextLayer(layers.length + 1);
      nl.posY = Math.min(0.85, 0.25 + (layers.length % 4) * 0.18);
      nl.layout = 'custom';
      layers.push(nl); selectedId = nl.id;
      renderLayerList(); syncPanelToLayer(); drawLiveOverlay();
    });
    panel.querySelector('#wm-add-img').addEventListener('click', () => {
      const nl = makeImageLayer();
      layers.push(nl); selectedId = nl.id;
      renderLayerList(); syncPanelToLayer(); drawLiveOverlay();
    });
    panel.querySelectorAll('[data-wmp]').forEach(b => b.addEventListener('click', () => {
      const l = getSelected();
      if (l && l.kind === 'text') {
        l.text = b.dataset.wmp;
        panel.querySelector('#wm-text').value = l.text;
        renderLayerList(); drawLiveOverlay();
      }
    }));
    panel.querySelector('#wm-text').addEventListener('input', e => { const l = getSelected(); if (l) { l.text = e.target.value; renderLayerList(); drawLiveOverlay(); } });
    panel.querySelector('#wm-font').addEventListener('change', e => { const l = getSelected(); if (l) { l.fontFamily = e.target.value; drawLiveOverlay(); } });
    panel.querySelector('#wm-bold').addEventListener('change', e => { const l = getSelected(); if (l) { l.bold = e.target.checked; drawLiveOverlay(); } });
    panel.querySelector('#wm-col').addEventListener('input', e => { const l = getSelected(); if (l) { l.color = e.target.value; renderLayerList(); drawLiveOverlay(); } });
    panel.querySelector('#wm-fs').addEventListener('input', e => { const l = getSelected(); const v = parseInt(e.target.value, 10); panel.querySelector('#wm-fs-v').textContent = v; if (l) { l.fontSize = v; drawLiveOverlay(); } });
    panel.querySelector('#wm-sc').addEventListener('input', e => { const l = getSelected(); const v = parseInt(e.target.value, 10); panel.querySelector('#wm-sc-v').textContent = `${v}%`; if (l) { l.imageScale = v / 100; drawLiveOverlay(); } });
    panel.querySelector('#wm-op').addEventListener('input', e => { const l = getSelected(); const v = parseInt(e.target.value, 10); panel.querySelector('#wm-op-v').textContent = `${v}%`; if (l) { l.opacity = v / 100; drawLiveOverlay(); } });
    panel.querySelector('#wm-ang').addEventListener('input', e => { const l = getSelected(); const v = parseInt(e.target.value, 10); panel.querySelector('#wm-ang-v').textContent = `${v}°`; if (l) { l.rotation = v; drawLiveOverlay(); } });
    panel.querySelector('#wm-layout').addEventListener('change', e => { const l = getSelected(); if (l) { l.layout = e.target.value; drawLiveOverlay(); } });
    panel.querySelector('#wm-pages').addEventListener('input', e => { const l = getSelected(); if (l) { l.pageRange = e.target.value; drawLiveOverlay(); } });
    panel.querySelector('#wm-img-file').addEventListener('change', e => {
      const f = e.target.files?.[0]; const l = getSelected();
      if (!f || !l) return;
      l.imageFile = f;
      const r = new FileReader();
      r.onload = () => {
        l.imageDataUrl = r.result;
        const img = new Image();
        img.onload = () => { imgCache.set(l.imageDataUrl, img); renderLayerList(); drawLiveOverlay(); };
        img.src = l.imageDataUrl;
      };
      r.readAsDataURL(f);
      e.target.value = '';
    });

    panel.querySelector('#wm-run').addEventListener('click', async () => {
      if (!queuedFiles.length) return;
      const btn = panel.querySelector('#wm-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const activeLayers = layers.filter(l => l.visible).length;
        const note = `${activeLayers} layer${activeLayers === 1 ? '' : 's'}`;
        const outputs = [];
        for (let i = 0; i < queuedFiles.length; i++) {
          const f = queuedFiles[i];
          const blob = await pdf.addWatermark(f, { layers }, (c, t, m) => {
            const prefix = queuedFiles.length > 1 ? `[${i + 1}/${queuedFiles.length}] ` : '';
            tracker.update(i * 100 + Math.round((c / Math.max(1, t)) * 100), queuedFiles.length * 100, prefix + (m || f.name));
          });
          outputs.push({ originalName: f.name, ext: 'pdf', blob, originalSize: f.size, note });
        }
        tracker.done('Done'); setTimeout(() => tracker.remove(), 600);
        ui.renderResultsCenter(results, {
          headline: outputs.length > 1 ? `Watermarked ${outputs.length} PDFs` : 'Watermarked PDF',
          defaultSuffix: '_watermarked',
          outputs,
          onChainTool
        });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    renderLayerList();
    syncPanelToLayer();
    renderEmpty();
    if (initialFiles.length) addFiles(initialFiles);
    return () => { wmSortable?.destroy?.(); pdfDoc?.destroy?.(); };
  }

  /* ----------------------------------------------------------------------
     7. PAGE NUMBERS (Live Visual PDF Overlay + Bates + Facing-Page Mirror!)
     ---------------------------------------------------------------------- */
  function mountPageNumbers(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null, stage = null, position = 'bottom-center';

    const mirrorPos = (p) => p.endsWith('-left') ? p.replace('-left', '-right') : p.endsWith('-right') ? p.replace('-right', '-left') : p;

    const getNumberingOpts = () => {
      const rawFrom = panel.querySelector('#pn-from-page').value.trim();
      const rawStart = panel.querySelector('#pn-start').value.trim();
      const startFromPage = rawFrom === '' ? 1 : Math.max(1, parseInt(rawFrom, 10) || 1);
      const parsedStart = rawStart === '' ? 1 : parseInt(rawStart, 10);
      const startNumber = Number.isFinite(parsedStart) ? parsedStart : 1;
      return {
        position,
        format: panel.querySelector('#pn-fmt').value,
        customTemplate: panel.querySelector('#pn-tpl').value,
        startFromPage,
        startNumber,
        fontSize: parseInt(panel.querySelector('#pn-size').value, 10) || 11,
        margin: parseInt(panel.querySelector('#pn-margin').value, 10) || 28,
        color: panel.querySelector('#pn-col').value || '#000000',
        facingPages: panel.querySelector('#pn-facing').checked
      };
    };

    const drawOverlay = (ctx, { w, h, pageWpt, currentPage, totalPages }) => {
      ctx.clearRect(0, 0, w, h);
      const opts = getNumberingOpts();
      if (currentPage < opts.startFromPage) return;

      const numberedCount = Math.max(0, totalPages - (opts.startFromPage - 1));
      const totalDisplay = opts.startNumber + Math.max(0, numberedCount - 1);
      const num = (currentPage - opts.startFromPage) + opts.startNumber;
      const customTpl = opts.customTemplate.trim();

      let text = String(num);
      if (customTpl) text = customTpl.replace(/\{n\}/g, String(num)).replace(/\{total\}/g, String(totalDisplay)).replace(/\{bates\}/g, String(num).padStart(4, '0'));
      else if (opts.format === 'bates') text = String(num).padStart(4, '0');
      else if (opts.format === 'slash') text = `${num} / ${totalDisplay}`;
      else if (opts.format === 'page') text = `Page ${num}`;
      else if (opts.format === 'page-of') text = `Page ${num} of ${totalDisplay}`;

      const effPos = (opts.facingPages && currentPage % 2 === 0) ? mirrorPos(opts.position) : opts.position;
      const scale = w / Math.max(1, pageWpt);
      const px = Math.max(9, opts.fontSize * scale);
      const pad = opts.margin * scale;

      ctx.save();
      ctx.font = `500 ${px}px Inter, Helvetica, sans-serif`;
      ctx.fillStyle = opts.color;
      ctx.textBaseline = effPos.startsWith('top') ? 'top' : 'bottom';
      ctx.textAlign = effPos.endsWith('left') ? 'left' : effPos.endsWith('right') ? 'right' : 'center';
      const x = effPos.endsWith('left') ? pad : effPos.endsWith('right') ? w - pad : w / 2;
      const y = effPos.startsWith('top') ? pad : h - pad;
      ctx.fillText(text, x, y);
      ctx.restore();
    };

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') return showToast('PDF only.', 'warning');
      if (!(await ensureUnlockedPdf(file))) return;
      sourceFile = file;
      stage?.destroy?.();
      stage = await mountLivePdfStage(main, file, {
        onOverlay: drawOverlay,
        onChange: () => { sourceFile = null; stage = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#pn-run').disabled = true; }
      });
      panel.querySelector('#pn-run').disabled = false;
    };

    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF', desc: '', accept: '.pdf', id: 'pn-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <div class="field"><label class="field-label">Position</label>
        <div class="pos-grid" id="pn-pos">
          <button type="button" class="pos-btn" data-p="top-left"></button><button type="button" class="pos-btn" data-p="top-center"></button><button type="button" class="pos-btn" data-p="top-right"></button>
          <button type="button" class="pos-btn" data-p="bottom-left"></button><button type="button" class="pos-btn active" data-p="bottom-center"></button><button type="button" class="pos-btn" data-p="bottom-right"></button>
        </div>
      </div>
      <div class="field"><label class="field-label">Format</label>
        <select class="select" id="pn-fmt"><option value="page-of">Page 1 of N</option><option value="slash">1 / N</option><option value="page">Page 1</option><option value="num">1</option><option value="bates">0001 (Bates)</option></select>
      </div>
      <div class="field"><label class="field-label">Custom Template</label>
        <input class="input soft-placeholder" id="pn-tpl" placeholder="e.g. Page {n} of {total} or {bates}">
      </div>
      <details class="tool-settings">
        <summary>⚙ Settings</summary>
        <div class="tool-settings-body">
          <div class="field"><label class="field-label">Numbering start from page</label><input type="number" class="input soft-placeholder" id="pn-from-page" min="1" value="" placeholder="PDF Page no 1"></div>
          <div class="field"><label class="field-label">Counter start from</label><input type="number" class="input soft-placeholder" id="pn-start" min="0" value="" placeholder="1"></div>
          <div class="row-2">
            <div class="field"><label class="field-label">Size</label><input type="number" class="input" id="pn-size" min="7" max="32" value="11"></div>
            <div class="field"><label class="field-label">Margin</label><input type="number" class="input" id="pn-margin" min="8" max="90" value="28"></div>
          </div>
          <div class="field"><label class="field-label">Color</label><input type="color" class="input" id="pn-col" value="#000000" style="padding:3px;height:38px;"></div>
          <label class="checkbox-row"><input type="checkbox" id="pn-facing"><span>Facing pages (mirror even)</span></label>
        </div>
      </details>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="pn-run" disabled>Add Numbers</button>
    `;

    const refresh = () => stage?.redrawOverlay?.();
    panel.querySelectorAll('#pn-pos .pos-btn').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('#pn-pos .pos-btn').forEach(x => x.classList.remove('active'));
      b.classList.add('active'); position = b.dataset.p; refresh();
    }));
    ['#pn-fmt', '#pn-tpl', '#pn-from-page', '#pn-start', '#pn-size', '#pn-margin', '#pn-col', '#pn-facing'].forEach(sel => {
      panel.querySelector(sel).addEventListener('input', refresh);
      panel.querySelector(sel).addEventListener('change', refresh);
    });

    panel.querySelector('#pn-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const btn = panel.querySelector('#pn-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const blob = await pdf.addPageNumbers(sourceFile, getNumberingOpts(), (c, t, m) => tracker.update(c, t, m));
        tracker.done('Done'); setTimeout(() => tracker.remove(), 600);
        ui.renderResultsCenter(results, { headline: 'Numbered PDF', defaultSuffix: '_numbered', outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size }], onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
    return () => stage?.destroy?.();
  }

  /* ----------------------------------------------------------------------
     8. CROP & RESIZE PDF (Live Visual Crop + 1-Click Auto-Trim White Margins!)
     ---------------------------------------------------------------------- */
  function mountCropResizePdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null, pdfDoc = null, currentPage = 1, totalPages = 0;
    let action = 'crop', pageMode = 'all';
    let pageWpt = 595.28, pageHpt = 841.89;
    let crop = { left: 0.05, top: 0.05, right: 0.05, bottom: 0.05 };

    const clampCrop = () => {
      crop.left = Math.max(0, Math.min(0.85, crop.left));
      crop.right = Math.max(0, Math.min(0.85 - crop.left, crop.right));
      crop.top = Math.max(0, Math.min(0.85, crop.top));
      crop.bottom = Math.max(0, Math.min(0.85 - crop.top, crop.bottom));
    };

    const syncInputsFromCrop = () => {
      panel.querySelector('#cr-top').value = Math.round(crop.top * pageHpt);
      panel.querySelector('#cr-bot').value = Math.round(crop.bottom * pageHpt);
      panel.querySelector('#cr-left').value = Math.round(crop.left * pageWpt);
      panel.querySelector('#cr-right').value = Math.round(crop.right * pageWpt);
      const dimEl = main.querySelector('#cr-dim-label');
      if (dimEl) {
        const kw = Math.max(1, Math.round((1 - crop.left - crop.right) * pageWpt));
        const kh = Math.max(1, Math.round((1 - crop.top - crop.bottom) * pageHpt));
        dimEl.textContent = action === 'crop' ? `${kw} × ${kh} pt` : `${Math.round(pageWpt)} × ${Math.round(pageHpt)} pt`;
      }
    };

    const autoTrimMargins = () => {
      const base = main.querySelector('#cr-base-canvas');
      if (!base || !base.width || !base.height) return;
      const w = base.width, h = base.height;
      const data = base.getContext('2d').getImageData(0, 0, w, h).data;
      let minX = w, minY = h, maxX = 0, maxY = 0, found = false;
      const step = 2;
      for (let y = 0; y < h; y += step) {
        for (let x = 0; x < w; x += step) {
          const idx = (y * w + x) * 4;
          if (data[idx] < 245 || data[idx + 1] < 245 || data[idx + 2] < 245) {
            if (x < minX) minX = x; if (x > maxX) maxX = x;
            if (y < minY) minY = y; if (y > maxY) maxY = y;
            found = true;
          }
        }
      }
      if (!found || maxX <= minX || maxY <= minY) return showToast('No dark content margins detected.', 'warning');
      const padPx = Math.round(Math.min(w, h) * 0.02);
      crop.left = Math.max(0, (minX - padPx) / w);
      crop.right = Math.max(0, (w - (maxX + padPx)) / w);
      crop.top = Math.max(0, (minY - padPx) / h);
      crop.bottom = Math.max(0, (h - (maxY + padPx)) / h);
      clampCrop();
      syncInputsFromCrop();
      drawCropOverlay();
      showToast('Margins auto-trimmed', 'success', 1400);
    };

    const resolvePageRangeString = () => {
      if (pageMode === 'current') return String(currentPage);
      if (pageMode === 'odd') return 'odd';
      if (pageMode === 'even') return 'even';
      if (pageMode === 'custom') return panel.querySelector('#cr-custom-pages').value.trim() || 'all';
      return 'all';
    };

    const drawCropOverlay = () => {
      const ov = main.querySelector('#cr-overlay-canvas');
      if (!ov) return;
      const ctx = ov.getContext('2d');
      const w = ov.width, h = ov.height;
      ctx.clearRect(0, 0, w, h);

      const targets = new Set(parsePageRanges(resolvePageRangeString(), Math.max(1, totalPages)));
      const isAffected = targets.has(currentPage - 1);

      const statusBadge = main.querySelector('#cr-page-status');
      if (statusBadge) {
        statusBadge.textContent = isAffected ? 'Selected' : 'Unchanged';
        statusBadge.className = `savings-badge ${isAffected ? '' : 'warn'}`;
      }
      if (action !== 'crop') return;

      const x = crop.left * w, y = crop.top * h;
      const cw = (1 - crop.left - crop.right) * w, ch = (1 - crop.top - crop.bottom) * h;

      ctx.save();
      ctx.fillStyle = isAffected ? 'rgba(11, 18, 32, 0.52)' : 'rgba(100, 116, 139, 0.28)';
      ctx.fillRect(0, 0, w, y);
      ctx.fillRect(0, y + ch, w, h - (y + ch));
      ctx.fillRect(0, y, x, ch);
      ctx.fillRect(x + cw, y, w - (x + cw), ch);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.lineWidth = 1;
      for (let i = 1; i <= 2; i++) {
        ctx.beginPath(); ctx.moveTo(x + (cw * i) / 3, y); ctx.lineTo(x + (cw * i) / 3, y + ch); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x, y + (ch * i) / 3); ctx.lineTo(x + cw, y + (ch * i) / 3); ctx.stroke();
      }

      ctx.strokeStyle = isAffected ? '#2563eb' : '#94a3b8';
      ctx.lineWidth = 2.2;
      ctx.strokeRect(x, y, cw, ch);

      const handles = [
        [x, y], [x + cw / 2, y], [x + cw, y], [x + cw, y + ch / 2],
        [x + cw, y + ch], [x + cw / 2, y + ch], [x, y + ch], [x, y + ch / 2]
      ];
      handles.forEach(([hx, hy]) => {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = isAffected ? '#2563eb' : '#64748b';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(hx, hy, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      });
      ctx.restore();
    };

    const renderPage = async (dir = 0) => {
      if (!pdfDoc) return;
      const baseCanvas = main.querySelector('#cr-base-canvas');
      const ovCanvas = main.querySelector('#cr-overlay-canvas');
      const stack = main.querySelector('#cr-stack');
      if (!baseCanvas || !ovCanvas) return;

      const page = await pdfDoc.getPage(currentPage);
      const ptVp = page.getViewport({ scale: 1.0 });
      pageWpt = ptVp.width; pageHpt = ptVp.height;
      const fitScale = Math.min(1.2, 580 / Math.max(1, ptVp.width));
      const vp = page.getViewport({ scale: fitScale });
      baseCanvas.width = ovCanvas.width = Math.round(vp.width);
      baseCanvas.height = ovCanvas.height = Math.round(vp.height);

      const bctx = baseCanvas.getContext('2d');
      bctx.fillStyle = '#FFFFFF';
      bctx.fillRect(0, 0, baseCanvas.width, baseCanvas.height);
      await page.render({ canvasContext: bctx, viewport: vp }).promise;

      main.querySelector('#cr-page-label').textContent = `${currentPage} / ${totalPages}`;
      const curOpt = panel.querySelector('#cr-page-mode option[value="current"]');
      if (curOpt) curOpt.textContent = `Current (${currentPage})`;
      syncInputsFromCrop();
      drawCropOverlay();

      if (stack && dir !== 0) {
        stack.classList.remove('page-anim-next', 'page-anim-prev');
        void stack.offsetWidth;
        stack.classList.add(dir > 0 ? 'page-anim-next' : 'page-anim-prev');
      }
    };

    let cropCleanup = null;

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') return showToast('PDF only.', 'warning');
      if (!(await ensureUnlockedPdf(file))) return;
      sourceFile = file;
      cropCleanup?.(); cropCleanup = null;
      pdfDoc?.destroy?.();
      pdfDoc = await pdf.loadPdfJsDoc(file);
      totalPages = pdfDoc.numPages;
      currentPage = 1;
      crop = { left: 0.05, top: 0.05, right: 0.05, bottom: 0.05 };

      main.innerHTML = `
        <div class="editor-shell">
          <div class="file-pill-bar" style="margin-bottom:0;">
            <div class="toolbar-group">
              <strong>${escapeHtml(file.name)} · ${fmtPages(totalPages)}</strong>
              <span class="savings-badge" id="cr-page-status">Selected</span>
            </div>
            <div class="toolbar-group">
              <button type="button" class="btn btn-secondary btn-xs" id="cr-auto-trim" title="Auto-detect white margins">✨ Auto-Trim</button>
              <button type="button" class="btn btn-secondary btn-xs" id="cr-reset">Reset</button>
              <button type="button" class="btn btn-secondary btn-xs" id="cr-ch">Change</button>
            </div>
          </div>
          <div class="editor-stage-wrap" style="min-height:420px;">
            <div class="editor-canvas-stack" id="cr-stack">
              <canvas id="cr-base-canvas"></canvas>
              <canvas id="cr-overlay-canvas" style="position:absolute;inset:0;touch-action:none;"></canvas>
            </div>
          </div>
          <div class="editor-pager">
            <div class="toolbar-group">
              <button type="button" class="btn btn-secondary btn-xs" id="cr-prev">←</button>
              <span id="cr-page-label" style="font-size:0.82rem;font-weight:700;padding:0 6px;">1 / ${totalPages}</span>
              <button type="button" class="btn btn-secondary btn-xs" id="cr-next">→</button>
            </div>
            <span id="cr-dim-label" style="font-family:var(--font-mono);font-size:0.78rem;color:var(--text-secondary);"></span>
          </div>
        </div>
      `;

      const ov = main.querySelector('#cr-overlay-canvas');
      let dragHandle = null, startPos = null, origCrop = null;
      const getPos = (e) => {
        const r = ov.getBoundingClientRect();
        const cx = e.touches ? e.touches[0].clientX : e.clientX;
        const cy = e.touches ? e.touches[0].clientY : e.clientY;
        return { x: Math.max(0, Math.min(1, (cx - r.left) / r.width)), y: Math.max(0, Math.min(1, (cy - r.top) / r.height)) };
      };
      const detectHandle = (p) => {
        if (action !== 'crop') return null;
        const tol = 0.035;
        const l = crop.left, r = 1 - crop.right, t = crop.top, b = 1 - crop.bottom;
        const nearL = Math.abs(p.x - l) < tol, nearR = Math.abs(p.x - r) < tol;
        const nearT = Math.abs(p.y - t) < tol, nearB = Math.abs(p.y - b) < tol;
        if (nearL && nearT) return 'nw'; if (nearR && nearT) return 'ne';
        if (nearR && nearB) return 'se'; if (nearL && nearB) return 'sw';
        if (nearT && p.x > l && p.x < r) return 'n'; if (nearB && p.x > l && p.x < r) return 's';
        if (nearL && p.y > t && p.y < b) return 'w'; if (nearR && p.y > t && p.y < b) return 'e';
        if (p.x > l && p.x < r && p.y > t && p.y < b) return 'move';
        return null;
      };
      const cursorMap = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', move: 'move' };
      const onDown = (e) => { if (action !== 'crop') return; const p = getPos(e); const hdl = detectHandle(p); if (!hdl) return; e.preventDefault(); dragHandle = hdl; startPos = p; origCrop = { ...crop }; };
      const onMove = (e) => {
        const p = getPos(e);
        if (!dragHandle) { const hdl = detectHandle(p); ov.style.cursor = hdl ? cursorMap[hdl] : 'default'; return; }
        e.preventDefault();
        const dx = p.x - startPos.x, dy = p.y - startPos.y, minBox = 0.1;
        if (dragHandle === 'move') {
          const bw = 1 - origCrop.left - origCrop.right, bh = 1 - origCrop.top - origCrop.bottom;
          const nl = Math.max(0, Math.min(1 - bw, origCrop.left + dx));
          const nt = Math.max(0, Math.min(1 - bh, origCrop.top + dy));
          crop.left = nl; crop.right = 1 - nl - bw; crop.top = nt; crop.bottom = 1 - nt - bh;
        } else {
          if (dragHandle.includes('w')) crop.left = Math.max(0, Math.min(1 - origCrop.right - minBox, origCrop.left + dx));
          if (dragHandle.includes('e')) crop.right = Math.max(0, Math.min(1 - origCrop.left - minBox, origCrop.right - dx));
          if (dragHandle.includes('n')) crop.top = Math.max(0, Math.min(1 - origCrop.bottom - minBox, origCrop.top + dy));
          if (dragHandle.includes('s')) crop.bottom = Math.max(0, Math.min(1 - origCrop.top - minBox, origCrop.bottom - dy));
        }
        syncInputsFromCrop(); drawCropOverlay();
      };
      const onUp = () => { dragHandle = null; };

      ov.addEventListener('mousedown', onDown); global.addEventListener('mousemove', onMove); global.addEventListener('mouseup', onUp);
      ov.addEventListener('touchstart', onDown, { passive: false }); ov.addEventListener('touchmove', onMove, { passive: false }); ov.addEventListener('touchend', onUp);
      cropCleanup = () => {
        global.removeEventListener('mousemove', onMove);
        global.removeEventListener('mouseup', onUp);
      };

      main.querySelector('#cr-prev').addEventListener('click', () => { if (currentPage > 1) { currentPage--; renderPage(-1); } });
      main.querySelector('#cr-next').addEventListener('click', () => { if (currentPage < totalPages) { currentPage++; renderPage(1); } });
      main.querySelector('#cr-auto-trim').addEventListener('click', autoTrimMargins);
      main.querySelector('#cr-reset').addEventListener('click', () => { crop = { left: 0, top: 0, right: 0, bottom: 0 }; syncInputsFromCrop(); drawCropOverlay(); });
      main.querySelector('#cr-ch').addEventListener('click', () => { sourceFile = null; cropCleanup?.(); cropCleanup = null; pdfDoc?.destroy?.(); pdfDoc = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#cr-run').disabled = true; });
      panel.querySelector('#cr-run').disabled = false;
      await renderPage(0);
    };

    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF to crop', desc: '', accept: '.pdf', id: 'cr-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <div class="seg-group" style="margin-bottom:13px;">
        <button type="button" class="seg-btn active" data-cra="crop">Crop</button>
        <button type="button" class="seg-btn" data-cra="resize">Paper Size</button>
      </div>
      <div id="cr-r" class="hidden">
        <div class="row-2">
          <div class="field"><label class="field-label">Size</label><select class="select" id="cr-size"><option value="a4">A4</option><option value="letter">Letter</option><option value="legal">Legal</option><option value="a3">A3</option><option value="a5">A5</option></select></div>
          <div class="field"><label class="field-label">Orientation</label><select class="select" id="cr-orient"><option value="auto">Auto</option><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></div>
        </div>
      </div>
      <div class="field">
        <label class="field-label">Pages</label>
        <select class="select" id="cr-page-mode">
          <option value="all" selected>All pages</option>
          <option value="current">Current (1)</option>
          <option value="odd">Odd</option>
          <option value="even">Even</option>
          <option value="custom">Custom</option>
        </select>
      </div>
      <div id="cr-custom-wrap" class="field hidden">
        <input type="text" class="input" id="cr-custom-pages" placeholder="2, 4-6">
      </div>
      <details class="tool-settings" id="cr-c">
        <summary>⚙ Margins (pt)</summary>
        <div class="tool-settings-body">
          <div class="row-2">
            <div class="field"><label class="field-label">Top</label><input type="number" class="input" id="cr-top" min="0" value="42"></div>
            <div class="field"><label class="field-label">Bottom</label><input type="number" class="input" id="cr-bot" min="0" value="42"></div>
            <div class="field"><label class="field-label">Left</label><input type="number" class="input" id="cr-left" min="0" value="30"></div>
            <div class="field"><label class="field-label">Right</label><input type="number" class="input" id="cr-right" min="0" value="30"></div>
          </div>
        </div>
      </details>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="cr-run" disabled>Apply Crop</button>
    `;

    panel.querySelectorAll('[data-cra]').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('[data-cra]').forEach(x => x.classList.remove('active'));
      b.classList.add('active'); action = b.dataset.cra;
      panel.querySelector('#cr-c').classList.toggle('hidden', action !== 'crop');
      panel.querySelector('#cr-r').classList.toggle('hidden', action !== 'resize');
      panel.querySelector('#cr-run').textContent = action === 'crop' ? 'Apply Crop' : 'Apply Paper Size';
      syncInputsFromCrop(); drawCropOverlay();
    }));

    ['#cr-top', '#cr-bot', '#cr-left', '#cr-right'].forEach(sel => {
      panel.querySelector(sel).addEventListener('input', () => {
        crop.top = (parseFloat(panel.querySelector('#cr-top').value) || 0) / Math.max(1, pageHpt);
        crop.bottom = (parseFloat(panel.querySelector('#cr-bot').value) || 0) / Math.max(1, pageHpt);
        crop.left = (parseFloat(panel.querySelector('#cr-left').value) || 0) / Math.max(1, pageWpt);
        crop.right = (parseFloat(panel.querySelector('#cr-right').value) || 0) / Math.max(1, pageWpt);
        clampCrop(); drawCropOverlay();
      });
    });

    panel.querySelector('#cr-page-mode').addEventListener('change', e => {
      pageMode = e.target.value;
      panel.querySelector('#cr-custom-wrap').classList.toggle('hidden', pageMode !== 'custom');
      drawCropOverlay();
    });
    panel.querySelector('#cr-custom-pages').addEventListener('input', drawCropOverlay);

    panel.querySelector('#cr-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const pageRange = resolvePageRangeString();
      if (pageMode === 'custom' && !parsePageRanges(pageRange, totalPages).length) return showToast('Enter valid pages (e.g. 2, 4-6).', 'warning');
      const btn = panel.querySelector('#cr-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const blob = await pdf.cropAndResizePdf(sourceFile, {
          action, pageSize: panel.querySelector('#cr-size').value, orientation: panel.querySelector('#cr-orient').value,
          cropTop: Math.round(crop.top * pageHpt), cropBottom: Math.round(crop.bottom * pageHpt),
          cropLeft: Math.round(crop.left * pageWpt), cropRight: Math.round(crop.right * pageWpt), pageRange
        }, (c, t, m) => tracker.update(c, t, m));
        tracker.done('Done'); setTimeout(() => tracker.remove(), 600);
        const affectedCnt = parsePageRanges(pageRange, totalPages).length;
        ui.renderResultsCenter(results, { headline: action === 'crop' ? 'Cropped PDF' : 'Resized PDF', defaultSuffix: action === 'crop' ? '_cropped' : '_resized', outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size, note: `${affectedCnt} of ${fmtPages(totalPages)}` }], onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
    return () => { cropCleanup?.(); pdfDoc?.destroy?.(); };
  }

  /* ----------------------------------------------------------------------
     9. METADATA (Live Thumbnail + Page Spec Info + Clean Properties)
     ---------------------------------------------------------------------- */
  function mountMetadataPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, results } = makeTwoCol(root);
    let sourceFile = null;

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') return showToast('PDF only.', 'warning');
      if (!(await ensureUnlockedPdf(file))) return;
      sourceFile = file;
      const [meta, doc] = await Promise.all([pdf.readMetadata(file), pdf.loadPdfJsDoc(file)]);
      const { canvas } = await pdf.renderPdfPageToCanvas(doc, 1, { scale: 0.45 });
      const thumbUrl = canvas.toDataURL('image/jpeg', 0.8);
      await doc.destroy?.();
      const mmW = Math.round((meta.pageWidthPt || 0) * 0.352778);
      const mmH = Math.round((meta.pageHeightPt || 0) * 0.352778);

      main.innerHTML = `
        <div class="file-pill-bar">
          <div class="toolbar-group"><strong>${escapeHtml(file.name)}</strong><span class="fmt-chip">${fmtPages(meta.pageCount)} · ${formatBytes(file.size)}</span></div>
          <button type="button" class="btn btn-secondary btn-xs" id="md-ch">Change</button>
        </div>
        <div class="meta-edit-grid">
          <div>
            <div class="meta-thumb-wrap"><img src="${thumbUrl}" alt="Page 1"></div>
            <div style="margin-top:8px;text-align:center;font-family:var(--font-mono);font-size:0.72rem;color:var(--text-tertiary);">${meta.pageWidthPt} × ${meta.pageHeightPt} pt (${mmW} × ${mmH} mm)</div>
          </div>
          <div>
            <div class="field"><label class="field-label">Title</label><input class="input" id="md-title" value="${escapeHtml(meta.title)}"></div>
            <div class="field"><label class="field-label">Author</label><input class="input" id="md-author" value="${escapeHtml(meta.author)}"></div>
            <div class="field"><label class="field-label">Subject</label><input class="input" id="md-subject" value="${escapeHtml(meta.subject)}"></div>
            <div class="field"><label class="field-label">Keywords</label><input class="input" id="md-keywords" value="${escapeHtml(meta.keywords)}"></div>
            <details class="tool-settings" style="margin-bottom:0;">
              <summary>⚙ Technical</summary>
              <div class="tool-settings-body">
                <div class="row-2">
                  <div class="field"><label class="field-label">Creator</label><input class="input" id="md-creator" value="${escapeHtml(meta.creator)}"></div>
                  <div class="field"><label class="field-label">Producer</label><input class="input" id="md-producer" value="${escapeHtml(meta.producer)}"></div>
                </div>
              </div>
            </details>
          </div>
        </div>
      `;
      main.querySelector('#md-ch').addEventListener('click', () => { sourceFile = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#md-save').disabled = true; panel.querySelector('#md-strip').disabled = true; });
      panel.querySelector('#md-save').disabled = false; panel.querySelector('#md-strip').disabled = false;
    };

    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF', desc: '', accept: '.pdf', id: 'md-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <button type="button" class="btn btn-primary btn-lg btn-block" id="md-save" style="margin-bottom:9px;" disabled>Save Metadata</button>
      <button type="button" class="btn btn-danger btn-block" id="md-strip" disabled>Strip All</button>
    `;
    panel.querySelector('#md-save').addEventListener('click', async () => {
      if (!sourceFile) return;
      const blob = await pdf.updateMetadata(sourceFile, {
        title: main.querySelector('#md-title').value, author: main.querySelector('#md-author').value,
        subject: main.querySelector('#md-subject').value, keywords: main.querySelector('#md-keywords').value,
        creator: main.querySelector('#md-creator').value, producer: main.querySelector('#md-producer').value
      });
      ui.renderResultsCenter(results, { headline: 'Metadata Saved', defaultSuffix: '_meta', outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size }], onChainTool });
    });
    panel.querySelector('#md-strip').addEventListener('click', async () => {
      if (!sourceFile) return;
      const blob = await pdf.updateMetadata(sourceFile, {}, { stripAll: true });
      ui.renderResultsCenter(results, { headline: 'Metadata Stripped', defaultSuffix: '_clean', outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size }], onChainTool });
    });
    renderEmpty(); if (initialFiles.length) loadFile(initialFiles[0]);
  }

  /* ----------------------------------------------------------------------
     10. REPAIR & FLATTEN PDF (Live Preview + Grayscale B&W Print Option)
     ---------------------------------------------------------------------- */
  function mountFlattenPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null, stage = null, mode = 'repair';

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') return showToast('PDF only.', 'warning');
      if (!(await ensureUnlockedPdf(file))) return;
      sourceFile = file;
      stage?.destroy?.();
      stage = await mountLivePdfStage(main, file, {
        onChange: () => { sourceFile = null; stage = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#fl-run').disabled = true; }
      });
      panel.querySelector('#fl-run').disabled = false;
    };
    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF', desc: '', accept: '.pdf', id: 'fl-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <div class="preset-grid">
        <button type="button" class="preset-card active" data-fm="repair"><div><div class="preset-card-title">Repair &amp; Flatten</div><div class="preset-card-desc">Lossless vector</div></div></button>
        <button type="button" class="preset-card" data-fm="raster-flatten"><div><div class="preset-card-title">Read-Only Lock</div><div class="preset-card-desc">Flat pages</div></div></button>
      </div>
      <details class="tool-settings" id="fl-dw">
        <summary>⚙ Settings</summary>
        <div class="tool-settings-body">
          <div class="field" id="fl-dpi-wrap"><label class="field-label"><span>DPI</span><span class="range-value" id="fl-dv">180</span></label><input type="range" class="range" id="fl-dpi" min="100" max="300" step="20" value="180"></div>
          <label class="checkbox-row"><input type="checkbox" id="fl-gray"><span>Grayscale (B&amp;W Print)</span></label>
        </div>
      </details>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="fl-run" disabled>Process PDF</button>
    `;

    panel.querySelectorAll('[data-fm]').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('[data-fm]').forEach(x => x.classList.remove('active'));
      b.classList.add('active'); mode = b.dataset.fm;
    }));
    panel.querySelector('#fl-dpi').addEventListener('input', e => { panel.querySelector('#fl-dv').textContent = e.target.value; });
    panel.querySelector('#fl-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const btn = panel.querySelector('#fl-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const grayscale = panel.querySelector('#fl-gray').checked;
        const blob = await pdf.repairOrFlattenPdf(sourceFile, { mode, dpi: parseInt(panel.querySelector('#fl-dpi').value, 10), grayscale }, (c, t, m) => tracker.update(c, t, m));
        tracker.done('Done'); setTimeout(() => tracker.remove(), 600);
        ui.renderResultsCenter(results, { headline: 'PDF Processed', defaultSuffix: grayscale ? '_bw' : (mode === 'repair' ? '_repaired' : '_locked'), outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size }], onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });
    renderEmpty(); if (initialFiles.length) loadFile(initialFiles[0]);
    return () => stage?.destroy?.();
  }

  /* ----------------------------------------------------------------------
     11. PDF TO IMAGES (Live Page Preview + Pixel Readout + Long Image Stitch!)
     ---------------------------------------------------------------------- */
  function mountPdfToImages(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null, stage = null, fmt = 'png', dpi = 150;

    const updateResBadge = () => {
      if (!stage) return;
      const { pageWpt, pageHpt } = stage.getPageInfo();
      const pxW = Math.round((pageWpt / 72) * dpi);
      const pxH = Math.round((pageHpt / 72) * dpi);
      const stitch = panel.querySelector('#pi-stitch')?.checked;
      stage.setFooterRight(`${pxW} × ${pxH} px · ${fmt.toUpperCase()}${stitch ? ' · Long' : ''}`);
    };

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') return showToast('PDF only.', 'warning');
      if (!(await ensureUnlockedPdf(file))) return;
      sourceFile = file;
      stage?.destroy?.();
      stage = await mountLivePdfStage(main, file, {
        onPageInfo: () => updateResBadge(),
        onChange: () => { sourceFile = null; stage = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#pi-run').disabled = true; }
      });
      updateResBadge();
      panel.querySelector('#pi-run').disabled = false;
    };
    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF', desc: 'PNG · JPG · WEBP', accept: '.pdf', id: 'pi-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <div class="field"><label class="field-label">Format</label>
        <div class="seg-group" id="pi-fmt-pills">
          <button type="button" class="seg-btn active" data-pifmt="png">PNG</button>
          <button type="button" class="seg-btn" data-pifmt="jpeg">JPG</button>
          <button type="button" class="seg-btn" data-pifmt="webp">WEBP</button>
        </div>
      </div>
      <div class="field"><label class="field-label">DPI</label>
        <div class="seg-group" id="pi-dpi-pills">
          <button type="button" class="seg-btn" data-pidpi="72">72</button>
          <button type="button" class="seg-btn active" data-pidpi="150">150</button>
          <button type="button" class="seg-btn" data-pidpi="200">200</button>
          <button type="button" class="seg-btn" data-pidpi="300">300</button>
        </div>
      </div>
      <details class="tool-settings">
        <summary>⚙ Settings</summary>
        <div class="tool-settings-body">
          <div class="field"><label class="field-label"><span>Quality</span><span class="range-value" id="pi-qv">92%</span></label><input type="range" class="range" id="pi-q" min="40" max="100" value="92"></div>
          <div class="field"><label class="field-label">Pages</label><input class="input" id="pi-pages" value="all" placeholder="all or 1-3, 5"></div>
          <label class="checkbox-row"><input type="checkbox" id="pi-stitch"><span>Merge all into 1 long image</span></label>
        </div>
      </details>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="pi-run" disabled>Export Images</button>
    `;

    panel.querySelectorAll('[data-pifmt]').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('[data-pifmt]').forEach(x => x.classList.remove('active'));
      b.classList.add('active'); fmt = b.dataset.pifmt; updateResBadge();
    }));
    panel.querySelectorAll('[data-pidpi]').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('[data-pidpi]').forEach(x => x.classList.remove('active'));
      b.classList.add('active'); dpi = parseInt(b.dataset.pidpi, 10); updateResBadge();
    }));
    panel.querySelector('#pi-q').addEventListener('input', e => { panel.querySelector('#pi-qv').textContent = `${e.target.value}%`; });
    panel.querySelector('#pi-stitch').addEventListener('change', updateResBadge);
    panel.querySelector('#pi-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const btn = panel.querySelector('#pi-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const stitchLong = panel.querySelector('#pi-stitch').checked;
        const imgs = await pdf.pdfToImages(sourceFile, { format: fmt, dpi, quality: parseInt(panel.querySelector('#pi-q').value, 10) / 100, pageRange: panel.querySelector('#pi-pages').value, stitchLong }, (c, t, m) => tracker.update(c, t, m));
        tracker.done('Done'); setTimeout(() => tracker.remove(), 600);
        const stem = getBaseName(sourceFile.name);
        ui.renderResultsCenter(results, {
          headline: stitchLong ? 'Long Image Ready' : `${imgs.length} Image${imgs.length > 1 ? 's' : ''}`,
          outputs: imgs.map(im => ({
            originalName: im.stitchedPages ? `${stem}_long.${im.ext}` : `${stem}_p${String(im.pageNumber).padStart(3, '0')}.${im.ext}`,
            ext: im.ext, blob: im.blob,
            note: im.stitchedPages ? `${fmtPages(im.stitchedPages)} stitched` : `Page ${im.pageNumber}`
          })),
          zipName: `${stem}_images.zip`,
          onChainTool
        });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });
    renderEmpty(); if (initialFiles.length) loadFile(initialFiles[0]);
    return () => stage?.destroy?.();
  }

  /* ----------------------------------------------------------------------
     12. PDF TO WORD & PDF TO TEXT (Layout-Preserving Preview + Live Search!)
     ---------------------------------------------------------------------- */
  function mountPdfExtract(root, { isDocx = false, initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null, cachedPages = null, fmt = 'txt', docxMode = 'hybrid', searchQuery = '';

    const highlightMatches = (str, q) => {
      const esc = escapeHtml(str);
      if (!q) return esc;
      const re = new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
      return esc.replace(re, '<mark class="ex-mark">$1</mark>');
    };

    const renderRunsHtml = (runs, q) => {
      if (!runs || !runs.length) return '';
      return runs.map(r => {
        let html = highlightMatches(r.text, q);
        if (r.bold) html = `<strong>${html}</strong>`;
        if (r.italic) html = `<em>${html}</em>`;
        if (r.color) html = `<span style="color:#${escapeHtml(r.color)};">${html}</span>`;
        return html;
      }).join('');
    };

    const renderRichPageHtml = (p, q, includeHdr) => {
      const parts = [];
      if (includeHdr) parts.push(`<div class="docx-pv-page-hdr">Page ${p.pageNumber}</div>`);
      const blocks = p.blocks || [];
      if (!blocks.length) {
        parts.push('<p style="color:var(--text-tertiary);font-style:italic;">(Empty page)</p>');
        return parts.join('');
      }
      for (const blk of blocks) {
        if (blk.type === 'paragraph') {
          const alignStyle = blk.align && blk.align !== 'left' ? `text-align:${blk.align};` : '';
          const inner = renderRunsHtml(blk.runs, q);
          if (blk.heading === 1) parts.push(`<h2 class="docx-pv-h1" style="${alignStyle}">${inner}</h2>`);
          else if (blk.heading === 2) parts.push(`<h3 class="docx-pv-h2" style="${alignStyle}">${inner}</h3>`);
          else parts.push(`<p class="docx-pv-p" style="${alignStyle}">${inner}</p>`);
        } else if (blk.type === 'image') {
          const alignStyle = blk.align === 'center' ? 'text-align:center;' : '';
          parts.push(`<p class="docx-pv-p" style="${alignStyle}"><img src="${blk.dataUrl}" alt="${escapeHtml(blk.alt)}" style="width:${Math.round(blk.w * 96 / 72)}px;max-width:100%;height:auto;"></p>`);
        } else if (blk.type === 'table') {
          const rowsHtml = blk.rows.map((row, rIdx) => {
            const isHdr = rIdx === 0 && row.cells.some(c => c.bgHex || (c.lines.length && c.lines.every(l => l.allBold)));
            const tag = isHdr ? 'th' : 'td';
            const cellsHtml = row.cells.map(cell => {
              const spanAttr = cell.colSpan > 1 ? ` colspan="${cell.colSpan}"` : '';
              const rowSpanAttr = cell.rowSpan > 1 ? ` rowspan="${cell.rowSpan}"` : '';
              const bgStyle = cell.bgHex ? `background:#${escapeHtml(cell.bgHex)};color:#0f172a;` : '';
              let bodyHtml = '';
              if (docxMode === 'hybrid' && cell.formulaDataUrl) {
                bodyHtml = `<img class="docx-pv-formula-img" src="${cell.formulaDataUrl}" alt="Formula">`;
              } else if (cell.lines && cell.lines.length) {
                bodyHtml = cell.lines.map(l => `<div>${renderRunsHtml(l.runs, q)}</div>`).join('');
              }
              return `<${tag}${spanAttr}${rowSpanAttr} style="${bgStyle}">${bodyHtml}</${tag}>`;
            }).join('');
            return `<tr>${cellsHtml}</tr>`;
          }).join('');
          parts.push(`<div class="docx-pv-tbl-wrap"><table class="docx-pv-table"><tbody>${rowsHtml}</tbody></table></div>`);
        }
      }
      return parts.join('');
    };

    /* Tells the user when part of the PDF could not become editable text. */
    const extractionNotes = () => {
      const notes = [];
      const scans = cachedPages.filter(p => p.isScan || (!isDocx && !p.text.trim())).map(p => p.pageNumber);
      if (scans.length) {
        const which = `${scans.length === 1 ? 'Page' : 'Pages'} ${scans.length > 8 ? `${scans.slice(0, 8).join(', ')}…` : scans.join(', ')}`;
        const has = scans.length === 1 ? 'has' : 'have';
        notes.push(isDocx && docxMode === 'hybrid'
          ? `${which} ${has} no readable text, so the Word file will hold a picture of the page.`
          : `${which} ${has} no readable text. ${scans.length === 1 ? 'It' : 'They'} may be scanned or blank.`);
      }
      const unreadable = cachedPages.reduce((s, p) => s + (p.unreadableCount || 0), 0);
      if (unreadable) notes.push(`${unreadable} letter${unreadable === 1 ? '' : 's'} could not be read because of the font inside this PDF. ${unreadable === 1 ? 'It is' : 'They are'} shown as □. Please check the text.`);
      return notes.map(n => `<div class="ex-note" role="status">${escapeHtml(n)}</div>`).join('');
    };

    const renderLiveOutput = () => {
      const box = main.querySelector('#ex-preview');
      if (!box || !cachedPages) return;
      const fullText = cachedPages.map(p => p.text).join('\n');
      const wordCount = fullText.trim() ? fullText.trim().split(/\s+/).length : 0;
      const q = searchQuery.trim();
      const matchCount = q ? (fullText.match(new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')) || []).length : 0;
      const totalTables = cachedPages.reduce((s, p) => s + (p.tableCount || 0), 0);
      const totalFormulas = cachedPages.reduce((s, p) => s + (p.formulaCellCount || 0), 0);

      const statsEl = main.querySelector('#ex-stats');
      if (statsEl) {
        const extra = [];
        if (isDocx && docxMode !== 'text' && totalTables > 0) extra.push(`${totalTables} table${totalTables > 1 ? 's' : ''}`);
        if (isDocx && docxMode === 'hybrid' && totalFormulas > 0) extra.push(`${totalFormulas} formula${totalFormulas > 1 ? 's' : ''}`);
        if (q) extra.push(`${matchCount} match${matchCount === 1 ? '' : 'es'}`);
        statsEl.textContent = `${wordCount.toLocaleString()} words${extra.length ? ' · ' + extra.join(' · ') : ''}`;
      }

      if (isDocx) {
        const hdrs = panel.querySelector('#ex-hdrs')?.checked;
        box.innerHTML = `${extractionNotes()}<div class="md-preview docx-pv-sheet">${cachedPages.map(p => renderRichPageHtml(p, q, hdrs)).join('<hr class="docx-pv-sep">')}</div>`;
      } else {
        const formatted = pdf.formatExtractedPages(cachedPages, fmt);
        const filtered = q ? formatted.content.split('\n').filter(ln => ln.toLowerCase().includes(q.toLowerCase())).join('\n') : formatted.content;
        box.innerHTML = `${extractionNotes()}
          <div class="toolbar-strip" style="margin-bottom:8px;">
            <span class="fmt-chip">${formatted.ext.toUpperCase()} · ${formatted.content.length.toLocaleString()} chars</span>
            <button type="button" class="btn btn-secondary btn-xs" id="ex-copy">Copy</button>
          </div>
          <textarea class="textarea" readonly style="min-height:310px;">${escapeHtml((filtered || '(No matching lines)').slice(0, 80000))}</textarea>
        `;
        box.querySelector('#ex-copy').addEventListener('click', async () => {
          try { await navigator.clipboard.writeText(formatted.content); showToast('Copied', 'success', 1600); } catch (_) {}
        });
      }
    };

    const extractLive = async () => {
      if (!sourceFile) return;
      const box = main.querySelector('#ex-preview');
      if (box) box.innerHTML = '<div style="display:flex;justify-content:center;padding:48px;"><div class="spinner dark"></div></div>';
      try {
        const pageRange = panel.querySelector('#ex-pages').value || 'all';
        cachedPages = isDocx
          ? await pdf.extractStructuredPdfPages(sourceFile, { pageRange, mode: docxMode })
          : await pdf.extractTextFromPdf(sourceFile, { pageRange });
        renderLiveOutput();
      } catch (err) {
        if (box) box.innerHTML = `<div class="layer-empty">${escapeHtml(err.message)}</div>`;
      }
    };

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') return showToast('PDF only.', 'warning');
      if (!(await ensureUnlockedPdf(file))) return;
      sourceFile = file; searchQuery = '';
      const cnt = await pdf.getPdfPageCount(file);
      main.innerHTML = `
        <div class="file-pill-bar">
          <div class="toolbar-group"><strong>${escapeHtml(file.name)}</strong><span class="fmt-chip">${fmtPages(cnt)}</span><span class="fmt-chip" id="ex-stats"></span></div>
          <div class="toolbar-group">
            <input type="search" class="input" id="ex-search" placeholder="Search text…" style="width:165px;padding:5px 9px;font-size:0.78rem;">
            <button type="button" class="btn btn-secondary btn-xs" id="ex-ch">Change</button>
          </div>
        </div>
        <div id="ex-preview"></div>
      `;
      main.querySelector('#ex-search').addEventListener('input', e => { searchQuery = e.target.value; renderLiveOutput(); });
      main.querySelector('#ex-ch').addEventListener('click', () => { sourceFile = null; cachedPages = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#ex-run').disabled = true; });
      panel.querySelector('#ex-run').disabled = false;
      await extractLive();
    };
    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF', desc: isDocx ? 'DOCX' : 'TXT · MD · JSON · CSV', accept: '.pdf', id: 'ex-drop' }, f => loadFile(f[0]));

    panel.innerHTML = isDocx ? `
      <div class="field">
        <label class="field-label">Conversion Mode</label>
        <div class="seg-group" id="ex-docx-modes">
          <button type="button" class="seg-btn active" data-dmode="hybrid">Convert with formats</button>
          <button type="button" class="seg-btn" data-dmode="text">Plain text only</button>
        </div>
      </div>
      <details class="tool-settings">
        <summary>⚙ Settings</summary>
        <div class="tool-settings-body">
          <label class="checkbox-row"><input type="checkbox" id="ex-hdrs"><span>Page headings</span></label>
          <div class="field"><label class="field-label">Pages</label><input class="input" id="ex-pages" value="all"></div>
        </div>
      </details>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="ex-run" disabled>Download DOCX</button>
    ` : `
      <div class="field"><label class="field-label">Format</label>
        <div class="seg-group" id="ex-fmt-pills">
          <button type="button" class="seg-btn active" data-exf="txt">TXT</button>
          <button type="button" class="seg-btn" data-exf="md">MD</button>
          <button type="button" class="seg-btn" data-exf="json">JSON</button>
          <button type="button" class="seg-btn" data-exf="csv">CSV</button>
        </div>
      </div>
      <details class="tool-settings">
        <summary>⚙ Settings</summary>
        <div class="tool-settings-body">
          <div class="field"><label class="field-label">Pages</label><input class="input" id="ex-pages" value="all"></div>
        </div>
      </details>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="ex-run" disabled>Download File</button>
    `;

    panel.querySelectorAll('[data-dmode]').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('[data-dmode]').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      docxMode = b.dataset.dmode;
      if (sourceFile) extractLive();
    }));
    panel.querySelectorAll('[data-exf]').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('[data-exf]').forEach(x => x.classList.remove('active'));
      b.classList.add('active'); fmt = b.dataset.exf; renderLiveOutput();
    }));
    panel.querySelector('#ex-hdrs')?.addEventListener('change', renderLiveOutput);
    panel.querySelector('#ex-pages').addEventListener('change', extractLive);

    panel.querySelector('#ex-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const btn = panel.querySelector('#ex-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        if (isDocx) {
          const { blob, ext, pagesData } = await pdf.pdfToDocx(sourceFile, {
            pageRange: panel.querySelector('#ex-pages').value,
            includePageHeaders: panel.querySelector('#ex-hdrs').checked,
            mode: docxMode,
            precomputedPages: cachedPages
          }, (c, t, m) => tracker.update(c, t, m));
          tracker.done('Done'); setTimeout(() => tracker.remove(), 600);
          const totalTables = pagesData.reduce((s, p) => s + (p.tableCount || 0), 0);
          const modeLbl = docxMode === 'text' ? 'Plain text only' : 'With formats';
          ui.renderResultsCenter(results, {
            headline: 'Word Ready',
            outputs: [{ originalName: sourceFile.name, ext, blob, note: `${fmtPages(pagesData.length)} · ${modeLbl}${totalTables ? ` · ${totalTables} table${totalTables > 1 ? 's' : ''}` : ''}` }],
            onChainTool
          });
        } else {
          const pagesData = cachedPages || await pdf.extractTextFromPdf(sourceFile, { pageRange: panel.querySelector('#ex-pages').value }, (c, t, m) => tracker.update(c, t, m));
          const formatted = pdf.formatExtractedPages(pagesData, fmt);
          tracker.done('Done'); setTimeout(() => tracker.remove(), 600);
          ui.renderResultsCenter(results, { headline: 'File Ready', outputs: [{ originalName: sourceFile.name, ext: formatted.ext, blob: new Blob([formatted.content], { type: formatted.mime }), note: fmtPages(pagesData.length), textContent: formatted.content }], onChainTool });
        }
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });
    renderEmpty(); if (initialFiles.length) loadFile(initialFiles[0]);
  }

  FCPro.pdfTools = {
    'merge-pdf':      (root, ctx) => mountMergeOrImagesToPdf(root, { isImagesMode: false, ...ctx }),
    'images-to-pdf':  (root, ctx) => mountMergeOrImagesToPdf(root, { isImagesMode: true, ...ctx }),
    'organize-pdf':   (root, ctx) => mountPageOrganizer(root, { mode: 'organize', ...ctx }),
    'extract-pages':  (root, ctx) => mountPageOrganizer(root, { mode: 'extract', ...ctx }),
    'split-pdf':      (root, ctx) => mountSplitPdf(root, ctx),
    'compress-pdf':   (root, ctx) => mountCompressPdf(root, ctx),
    'edit-pdf':       (root, ctx) => mountVisualEditor(root, { isSignMode: false, ...ctx }),
    'sign-pdf':       (root, ctx) => mountVisualEditor(root, { isSignMode: true, ...ctx }),
    'watermark-pdf':  (root, ctx) => mountWatermarkPdf(root, ctx),
    'page-numbers':   (root, ctx) => mountPageNumbers(root, ctx),
    'crop-resize-pdf':(root, ctx) => mountCropResizePdf(root, ctx),
    'metadata-pdf':   (root, ctx) => mountMetadataPdf(root, ctx),
    'flatten-pdf':    (root, ctx) => mountFlattenPdf(root, ctx),
    'pdf-to-images':  (root, ctx) => mountPdfToImages(root, ctx),
    'pdf-to-docx':    (root, ctx) => mountPdfExtract(root, { isDocx: true, ...ctx }),
    'pdf-to-text':    (root, ctx) => mountPdfExtract(root, { isDocx: false, ...ctx })
  };
})(window);
