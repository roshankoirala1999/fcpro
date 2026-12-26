/* ==========================================================================
   FileCraft Pro — PDF Tool Workspaces (Minimalist & Production-Ready)
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const {
    escapeHtml, formatBytes, detectFileType, isImageType, parsePageRanges,
    showToast, trackUrl, createHistoryStack, getBaseName, yieldToUI
  } = FCPro.utils;
  const pdf = FCPro.pdfEngine;
  const ui = FCPro.ui;

  function makeTwoCol(root) {
    root.innerHTML = `
      <div class="workspace-layout" id="ws-grid">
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

  /* ----------------------------------------------------------------------
     1. MERGE PDF & IMAGES TO PDF
     ---------------------------------------------------------------------- */
  function mountMergeOrImagesToPdf(root, { isImagesMode = false, initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let items = [];
    let sortable = null;

    const addFiles = async (files) => {
      for (const f of files) {
        const t = detectFileType(f);
        if (isImagesMode && !isImageType(t)) { showToast(`Images only: ${f.name}`, 'warning'); continue; }
        if (!isImagesMode && t !== 'pdf' && !isImageType(t)) { showToast(`Unsupported: ${f.name}`, 'warning'); continue; }
        const entry = { id: crypto.randomUUID(), file: f, type: t, rotation: 0, pageCount: null, thumbDataUrl: null };
        items.push(entry);
        if (t === 'pdf') {
          pdf.loadPdfJsDoc(f).then(async doc => {
            entry.pageCount = doc.numPages;
            const { canvas } = await pdf.renderPdfPageToCanvas(doc, 1, { scale: 0.4 });
            entry.thumbDataUrl = canvas.toDataURL('image/jpeg', 0.72);
            await doc.destroy?.();
            renderItems();
          }).catch(() => {});
        } else {
          entry.thumbUrl = trackUrl(f);
        }
      }
      renderItems();
      updateButton();
    };

    const renderItems = () => {
      if (!items.length) {
        ui.renderDropZone(main, {
          title: isImagesMode ? 'Drop images' : 'Drop PDFs & images',
          desc: isImagesMode ? 'JPG · PNG · WEBP · GIF · BMP · SVG' : 'PDF · JPG · PNG · WEBP',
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
            <span class="fmt-chip">${totalPages}p</span>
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
        card.innerHTML = `
          <span class="file-card-order">${idx + 1}</span>
          <div class="file-card-thumb">
            ${thumbSrc ? `<img src="${thumbSrc}" alt="${escapeHtml(it.file.name)}" style="transform:rotate(${it.rotation}deg);">` : `<div class="spinner dark"></div>`}
          </div>
          <div class="file-card-body">
            <div class="file-card-name" title="${escapeHtml(it.file.name)}">${escapeHtml(it.file.name)}</div>
            <div class="file-card-meta">${it.type.toUpperCase()} · ${formatBytes(it.file.size)}${it.pageCount ? ` · ${it.pageCount}p` : ''}</div>
            <div class="file-card-actions">
              <button type="button" class="btn btn-secondary btn-xs" data-act="rot" title="Rotate 90°">↻</button>
              <button type="button" class="btn btn-secondary btn-xs" data-act="prev">View</button>
              <button type="button" class="btn btn-danger btn-xs" data-act="del">✕</button>
            </div>
          </div>
        `;
        card.querySelector('[data-act="rot"]').addEventListener('click', e => { e.stopPropagation(); it.rotation = (it.rotation + 90) % 360; renderItems(); });
        card.querySelector('[data-act="prev"]').addEventListener('click', e => { e.stopPropagation(); ui.openPreviewModal(it.file, it.file.name, it.type); });
        card.querySelector('[data-act="del"]').addEventListener('click', e => { e.stopPropagation(); items = items.filter(x => x.id !== it.id); renderItems(); updateButton(); });
        gridEl.appendChild(card);
      });

      if (global.Sortable) {
        sortable = new global.Sortable(gridEl, {
          animation: 180,
          ghostClass: 'sortable-ghost',
          onEnd: () => {
            const ids = [...gridEl.children].map(el => el.dataset.id);
            items.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
            [...gridEl.children].forEach((el, i) => { const b = el.querySelector('.file-card-order'); if (b) b.textContent = i + 1; });
          }
        });
      }

      ui.renderDropZone(main.querySelector('#merge-add-more'), {
        title: 'Add more',
        desc: 'Drop or click',
        accept: isImagesMode ? '.jpg,.jpeg,.png,.webp,.gif,.bmp,.svg,.ico' : '.pdf,.jpg,.jpeg,.png,.webp,.gif,.bmp,.svg',
        multiple: true,
        compact: true,
        id: 'merge-add-input'
      }, addFiles);

      main.querySelector('#m-sort-az').addEventListener('click', () => { items.sort((a, b) => a.file.name.localeCompare(b.file.name, undefined, { numeric: true })); renderItems(); });
      main.querySelector('#m-reverse').addEventListener('click', () => { items.reverse(); renderItems(); });
      main.querySelector('#m-clear').addEventListener('click', () => { items = []; results.innerHTML = ''; renderItems(); updateButton(); });
    };

    panel.innerHTML = `
      <h3 class="panel-title">Layout</h3>
      <div class="field">
        <label class="field-label">Page Size</label>
        <select class="select" id="m-size">
          <option value="fit" ${!isImagesMode ? 'selected' : ''}>Original / Fit</option>
          <option value="a4" ${isImagesMode ? 'selected' : ''}>A4</option>
          <option value="letter">US Letter</option>
          <option value="legal">Legal</option>
          <option value="a3">A3</option>
          <option value="a5">A5</option>
        </select>
      </div>
      <div class="field">
        <label class="field-label">Orientation</label>
        <select class="select" id="m-orient">
          <option value="auto" selected>Auto</option>
          <option value="portrait">Portrait</option>
          <option value="landscape">Landscape</option>
        </select>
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
      <div class="divider"></div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="m-run" disabled>${isImagesMode ? 'Create PDF' : 'Merge PDF'}</button>
    `;

    const runBtn = panel.querySelector('#m-run');
    const updateButton = () => { runBtn.disabled = items.length === 0; };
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
          stripMetadata: panel.querySelector('#m-strip-meta').checked
        }, (c, t, msg) => tracker.update(c, t, msg));
        tracker.done('Done'); setTimeout(() => tracker.remove(), 700);
        ui.renderResultsCenter(results, {
          headline: isImagesMode ? 'PDF Ready' : 'Merged PDF Ready',
          outputs: [{ originalName: isImagesMode ? (items.length === 1 ? items[0].file.name : 'images.pdf') : 'merged.pdf', ext: 'pdf', blob, originalSize: items.reduce((s, x) => s + x.file.size, 0), note: `${items.length} file${items.length > 1 ? 's' : ''}` }],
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
     2. ORGANIZE, ROTATE & EXTRACT PAGES
     ---------------------------------------------------------------------- */
  function mountPageOrganizer(root, { mode = 'organize', initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null, pdfDoc = null, pages = [], sortable = null;
    const history = createHistoryStack(40);

    const pushHistory = () => {
      history.push(pages.map(p => ({ uid: p.uid, sourceIndex: p.sourceIndex, rotationDelta: p.rotationDelta, baseRotation: p.baseRotation, selected: p.selected, removed: p.removed })));
      updateUndoBtns();
    };
    const updateUndoBtns = () => {
      panel.querySelector('#org-undo').disabled = !history.canUndo();
      panel.querySelector('#org-redo').disabled = !history.canRedo();
    };

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') { showToast('PDF files only.', 'warning'); return; }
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
          if (box) box.innerHTML = `<img src="${pg.thumbDataUrl}" alt="Page ${pg.sourceIndex + 1}" style="transform:rotate(${pg.rotationDelta}deg);">`;
          if (i % 4 === 3) await yieldToUI();
        }
      } catch (err) { showToast(err.message, 'error'); renderEmpty(); }
    };

    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF', desc: 'Rotate · Reorder · Duplicate · Delete', accept: '.pdf', id: 'org-drop' }, f => loadFile(f[0]));

    const renderGrid = () => {
      if (!sourceFile) { renderEmpty(); return; }
      const activeCount = pages.filter(p => !p.removed).length;
      const selCount = pages.filter(p => p.selected).length;

      main.innerHTML = `
        <div class="toolbar-strip">
          <div class="toolbar-group">
            <strong>${escapeHtml(sourceFile.name)}</strong>
            <span class="fmt-chip">${activeCount}p</span>
            ${selCount ? `<span class="savings-badge">${selCount} selected</span>` : ''}
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-secondary btn-xs" id="org-sel-all">All</button>
            <button type="button" class="btn btn-secondary btn-xs" id="org-sel-odd">Odd</button>
            <button type="button" class="btn btn-secondary btn-xs" id="org-sel-even">Even</button>
            <button type="button" class="btn btn-secondary btn-xs" id="org-sel-inv">Invert</button>
            <button type="button" class="btn btn-secondary btn-xs" id="org-sel-none">None</button>
            <button type="button" class="btn btn-secondary btn-xs" id="org-change">Change</button>
          </div>
        </div>
        <div class="pages-grid" id="org-grid"></div>
      `;

      const gridEl = main.querySelector('#org-grid');
      pages.forEach((p, idx) => {
        const card = document.createElement('div');
        card.className = `page-card ${p.selected ? 'selected' : ''} ${p.removed ? 'removed' : ''}`;
        card.dataset.uid = p.uid;
        card.innerHTML = `
          <div class="page-check">✓</div>
          <div class="page-thumb-box">
            ${p.sourceIndex === null ? `<span class="fmt-chip">BLANK</span>` : p.thumbDataUrl ? `<img src="${p.thumbDataUrl}" alt="Page ${p.sourceIndex + 1}" style="transform:rotate(${p.rotationDelta}deg);">` : `<div class="spinner dark"></div>`}
          </div>
          <div class="page-label-row">
            <span>${p.sourceIndex === null ? `Blank` : `Page ${p.sourceIndex + 1}`}</span>
            ${p.rotationDelta ? `<span class="page-rot-badge">${pdf.normalizeAngle(p.rotationDelta)}°</span>` : ''}
          </div>
          <div class="page-actions">
            <button type="button" class="page-action-btn" data-act="rot-l" title="Rotate -90°">↺</button>
            <button type="button" class="page-action-btn" data-act="rot-r" title="Rotate +90°">↻</button>
            <button type="button" class="page-action-btn" data-act="dup" title="Duplicate">＋</button>
            <button type="button" class="page-action-btn danger" data-act="del" title="Remove">✕</button>
          </div>
        `;

        const toggleSel = (e) => { e.stopPropagation(); p.selected = !p.selected; renderGrid(); };
        card.querySelector('.page-check').addEventListener('click', toggleSel);
        card.querySelector('.page-thumb-box').addEventListener('click', toggleSel);
        card.querySelector('[data-act="rot-l"]').addEventListener('click', e => { e.stopPropagation(); p.rotationDelta = pdf.normalizeAngle(p.rotationDelta - 90); pushHistory(); renderGrid(); });
        card.querySelector('[data-act="rot-r"]').addEventListener('click', e => { e.stopPropagation(); p.rotationDelta = pdf.normalizeAngle(p.rotationDelta + 90); pushHistory(); renderGrid(); });
        card.querySelector('[data-act="dup"]').addEventListener('click', e => { e.stopPropagation(); pages.splice(idx + 1, 0, { ...p, uid: crypto.randomUUID(), selected: false, removed: false }); pushHistory(); renderGrid(); });
        card.querySelector('[data-act="del"]').addEventListener('click', e => { e.stopPropagation(); if (mode === 'extract') p.removed = !p.removed; else pages.splice(idx, 1); pushHistory(); renderGrid(); });
        gridEl.appendChild(card);
      });

      if (global.Sortable) {
        sortable = new global.Sortable(gridEl, {
          animation: 180,
          ghostClass: 'sortable-ghost',
          onEnd: () => {
            const order = [...gridEl.children].map(el => el.dataset.uid);
            pages.sort((a, b) => order.indexOf(a.uid) - order.indexOf(b.uid));
            pushHistory();
          }
        });
      }

      main.querySelector('#org-sel-all').addEventListener('click', () => { pages.forEach(p => p.selected = true); renderGrid(); });
      main.querySelector('#org-sel-none').addEventListener('click', () => { pages.forEach(p => p.selected = false); renderGrid(); });
      main.querySelector('#org-sel-odd').addEventListener('click', () => { pages.forEach((p, i) => p.selected = i % 2 === 0); renderGrid(); });
      main.querySelector('#org-sel-even').addEventListener('click', () => { pages.forEach((p, i) => p.selected = i % 2 === 1); renderGrid(); });
      main.querySelector('#org-sel-inv').addEventListener('click', () => { pages.forEach(p => p.selected = !p.selected); renderGrid(); });
      main.querySelector('#org-change').addEventListener('click', () => { sourceFile = null; pages = []; results.innerHTML = ''; renderEmpty(); panel.querySelector('#org-run').disabled = true; });
    };

    const restore = (snap) => {
      if (!snap) return;
      const thumbMap = new Map(pages.map(p => [p.sourceIndex, p.thumbDataUrl]));
      pages = snap.map(s => ({ ...s, thumbDataUrl: s.sourceIndex !== null ? (thumbMap.get(s.sourceIndex) || null) : null }));
      renderGrid();
      updateUndoBtns();
    };

    panel.innerHTML = `
      <h3 class="panel-title">Actions</h3>
      <div class="row-2" style="margin-bottom:10px;">
        <button type="button" class="btn btn-secondary btn-sm" id="org-undo" disabled>↩ Undo</button>
        <button type="button" class="btn btn-secondary btn-sm" id="org-redo" disabled>↪ Redo</button>
      </div>
      <div class="field">
        <label class="field-label">Rotate</label>
        <div class="row-2">
          <button type="button" class="btn btn-secondary btn-sm" id="org-rot-left">↺ -90°</button>
          <button type="button" class="btn btn-secondary btn-sm" id="org-rot-right">↻ +90°</button>
        </div>
      </div>
      <div class="row-2" style="margin-bottom:10px;">
        <button type="button" class="btn btn-secondary btn-sm" id="org-add-blank">+ Blank</button>
        <button type="button" class="btn btn-secondary btn-sm" id="org-reverse">Reverse</button>
      </div>
      <div class="field"><button type="button" class="btn btn-danger btn-sm btn-block" id="org-del-sel">Delete Selected</button></div>
      ${mode === 'extract' ? `
      <div class="field"><label class="field-label">Mode</label>
        <select class="select" id="org-extract-mode">
          <option value="keep-unremoved">Keep Active</option>
          <option value="keep-selected">Extract Selected Only</option>
          <option value="remove-selected">Remove Selected</option>
        </select>
      </div>` : ''}
      <div class="divider"></div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="org-run" disabled>Save PDF</button>
    `;

    const targets = () => { const s = pages.filter(p => p.selected); return s.length ? s : pages; };
    panel.querySelector('#org-undo').addEventListener('click', () => restore(history.undo()));
    panel.querySelector('#org-redo').addEventListener('click', () => restore(history.redo()));
    panel.querySelector('#org-rot-left').addEventListener('click', () => { if (!pages.length) return; targets().forEach(p => { p.rotationDelta = pdf.normalizeAngle(p.rotationDelta - 90); }); pushHistory(); renderGrid(); });
    panel.querySelector('#org-rot-right').addEventListener('click', () => { if (!pages.length) return; targets().forEach(p => { p.rotationDelta = pdf.normalizeAngle(p.rotationDelta + 90); }); pushHistory(); renderGrid(); });
    panel.querySelector('#org-add-blank').addEventListener('click', () => { if (!sourceFile) return; pages.push({ uid: crypto.randomUUID(), sourceIndex: null, rotationDelta: 0, baseRotation: 0, selected: false, removed: false, thumbDataUrl: null }); pushHistory(); renderGrid(); });
    panel.querySelector('#org-reverse').addEventListener('click', () => { if (!pages.length) return; pages.reverse(); pushHistory(); renderGrid(); });
    panel.querySelector('#org-del-sel').addEventListener('click', () => { if (!pages.some(p => p.selected)) return showToast('Select pages first.', 'warning'); pages = pages.filter(p => !p.selected); pushHistory(); renderGrid(); });

    panel.querySelector('#org-run').addEventListener('click', async () => {
      if (!sourceFile || !pages.length) return;
      let plan = pages.filter(p => !p.removed);
      if (mode === 'extract') {
        const em = panel.querySelector('#org-extract-mode').value;
        if (em === 'keep-selected') plan = pages.filter(p => p.selected);
        else if (em === 'remove-selected') plan = pages.filter(p => !p.selected);
      }
      if (!plan.length) { showToast('No pages selected.', 'error'); return; }
      const btn = panel.querySelector('#org-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const blob = await pdf.rebuildPdfFromPlan(sourceFile, plan, (c, t, m) => tracker.update(c, t, m));
        tracker.done('Saved'); setTimeout(() => tracker.remove(), 650);
        ui.renderResultsCenter(results, { headline: 'PDF Saved', defaultSuffix: '_edited', outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size, note: `${plan.length}p` }], onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
    return () => { sortable?.destroy?.(); pdfDoc?.destroy?.(); };
  }

  /* ----------------------------------------------------------------------
     3. SPLIT PDF
     ---------------------------------------------------------------------- */
  function mountSplitPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null, totalPages = 0, splitMode = 'ranges';

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') { showToast('PDF files only.', 'warning'); return; }
      sourceFile = file;
      const doc = await pdf.loadPdfJsDoc(file);
      totalPages = doc.numPages;
      main.innerHTML = `
        <div class="toolbar-strip">
          <div class="toolbar-group"><strong>${escapeHtml(file.name)}</strong><span class="fmt-chip">${totalPages}p · ${formatBytes(file.size)}</span></div>
          <button type="button" class="btn btn-secondary btn-xs" id="sp-change">Change</button>
        </div>
        <div class="pages-grid" id="sp-thumbs"></div>
      `;
      main.querySelector('#sp-change').addEventListener('click', () => { sourceFile = null; totalPages = 0; results.innerHTML = ''; renderEmpty(); panel.querySelector('#sp-run').disabled = true; });
      panel.querySelector('#sp-run').disabled = false;
      panel.querySelector('#sp-ranges').placeholder = `1-${Math.min(2, totalPages)}, ${totalPages}`;

      const grid = main.querySelector('#sp-thumbs');
      for (let i = 1; i <= Math.min(totalPages, 36); i++) {
        const card = document.createElement('div');
        card.className = 'page-card'; card.style.cursor = 'default';
        card.innerHTML = `<div class="page-thumb-box"><div class="spinner dark"></div></div><div class="page-label-row"><span>Page ${i}</span></div>`;
        grid.appendChild(card);
        const { canvas } = await pdf.renderPdfPageToCanvas(doc, i, { scale: 0.36 });
        card.querySelector('.page-thumb-box').innerHTML = `<img src="${canvas.toDataURL('image/jpeg', 0.68)}">`;
        if (i % 5 === 0) await yieldToUI();
      }
      await doc.destroy?.();
    };

    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF to split', desc: 'Ranges · Every N · Burst All', accept: '.pdf', id: 'sp-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <h3 class="panel-title">Split Mode</h3>
      <div class="preset-grid" id="sp-modes">
        <button type="button" class="preset-card active" data-mode="ranges"><div><div class="preset-card-title">Ranges</div><div class="preset-card-desc">1-3, 5, 7-9</div></div></button>
        <button type="button" class="preset-card" data-mode="every"><div><div class="preset-card-title">Every N Pages</div><div class="preset-card-desc">Fixed chunks</div></div></button>
        <button type="button" class="preset-card" data-mode="all"><div><div class="preset-card-title">Burst All</div><div class="preset-card-desc">1 PDF per page</div></div></button>
        <button type="button" class="preset-card" data-mode="extract"><div><div class="preset-card-title">Single Extract</div><div class="preset-card-desc">Merge ranges into 1 PDF</div></div></button>
      </div>
      <div id="sp-ranges-wrap" class="field"><label class="field-label">Pages</label><input type="text" class="input" id="sp-ranges" value="1"></div>
      <div id="sp-every-wrap" class="field hidden"><label class="field-label">Pages / File</label><input type="number" class="input" id="sp-every" min="1" value="2"></div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="sp-run" disabled>Split PDF</button>
    `;

    panel.querySelectorAll('#sp-modes .preset-card').forEach(card => card.addEventListener('click', () => {
      panel.querySelectorAll('#sp-modes .preset-card').forEach(c => c.classList.remove('active'));
      card.classList.add('active');
      splitMode = card.dataset.mode;
      panel.querySelector('#sp-ranges-wrap').classList.toggle('hidden', !(splitMode === 'ranges' || splitMode === 'extract'));
      panel.querySelector('#sp-every-wrap').classList.toggle('hidden', splitMode !== 'every');
    }));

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
          selectedIndices: splitMode === 'extract' ? parsePageRanges(rStr, totalPages) : []
        }, (c, t, m) => tracker.update(c, t, m));
        tracker.done('Split complete'); setTimeout(() => tracker.remove(), 650);
        const stem = getBaseName(sourceFile.name);
        ui.renderResultsCenter(results, {
          headline: `${parts.length} PDF${parts.length > 1 ? 's' : ''} Ready`,
          outputs: parts.map(p => ({ originalName: `${stem}_${p.label}.pdf`, ext: 'pdf', blob: p.blob, note: `${p.pageCount}p` })),
          zipName: `${stem}_split.zip`,
          onChainTool
        });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
  }

  /* ----------------------------------------------------------------------
     4. COMPRESS PDF (World-Class Surgical Vector + Adaptive + Target KB)
     ---------------------------------------------------------------------- */
  function mountCompressPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null, totalPages = 0, mode = 'smart';

    const PRESETS = [
      { k: 'smart',    title: 'Smart Max Quality', desc: 'Crisp vector text + surgical image optimization', tag: 'Best' },
      { k: 'balanced', title: 'Balanced',          desc: 'Strong shrink with high clarity', tag: 'Popular' },
      { k: 'lossless', title: 'Lossless',          desc: 'Stream packing & cleanup, 0% loss', tag: '0% Loss' },
      { k: 'extreme',  title: 'Extreme',           desc: 'Smallest possible file size', tag: 'Tiny' },
      { k: 'target',   title: 'Target KB',         desc: 'Auto-solve exact size limit', tag: 'Exact' },
      { k: 'custom',   title: 'Custom',            desc: 'Manual quality, resolution & vector toggle', tag: 'Pro' }
    ];

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') { showToast('PDF files only.', 'warning'); return; }
      sourceFile = file;
      const doc = await pdf.loadPdfJsDoc(file);
      totalPages = doc.numPages;
      const { canvas } = await pdf.renderPdfPageToCanvas(doc, 1, { scale: 0.72 });
      const previewUrl = canvas.toDataURL('image/jpeg', 0.82);
      await doc.destroy?.();

      main.innerHTML = `
        <div class="file-pill-bar">
          <div>
            <strong>${escapeHtml(file.name)}</strong>
            <div style="font-size:0.78rem;color:var(--text-tertiary);">${totalPages}p · ${formatBytes(file.size)}</div>
          </div>
          <button type="button" class="btn btn-secondary btn-xs" id="cmp-change">Change</button>
        </div>
        <div style="display:flex;justify-content:center;background:var(--bg-subtle);border-radius:var(--radius-md);padding:18px;border:1px solid var(--border-light);">
          <img src="${previewUrl}" alt="Page 1" style="max-height:400px;max-width:100%;border-radius:6px;box-shadow:var(--shadow-md);">
        </div>
      `;
      main.querySelector('#cmp-change').addEventListener('click', () => { sourceFile = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#cmp-run').disabled = true; });
      panel.querySelector('#cmp-run').disabled = false;
    };

    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF to compress', desc: 'Vector-safe optimization · Max quality', accept: '.pdf', id: 'cmp-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <h3 class="panel-title">Compression</h3>
      <div class="preset-grid" id="cmp-presets">
        ${PRESETS.map(p => `
          <button type="button" class="preset-card ${p.k === 'smart' ? 'active' : ''}" data-preset="${p.k}">
            <div><div class="preset-card-title">${p.title}</div><div class="preset-card-desc">${p.desc}</div></div>
            <span class="preset-tag">${p.tag}</span>
          </button>
        `).join('')}
      </div>
      <div id="cmp-target-wrap" class="field hidden">
        <label class="field-label">Target Max Size (KB)</label>
        <input type="number" class="input" id="cmp-kb" min="20" value="300">
      </div>
      <div id="cmp-custom-wrap" class="hidden">
        <label class="checkbox-row"><input type="checkbox" id="cmp-vec" checked><span>Keep vector text (surgical)</span></label>
        <div class="field"><label class="field-label"><span>Quality</span><span class="range-value" id="cmp-qv">80%</span></label><input type="range" class="range" id="cmp-q" min="25" max="98" value="80"></div>
        <div class="field"><label class="field-label"><span>Max Image / DPI</span><span class="range-value" id="cmp-dv">150 DPI</span></label><input type="range" class="range" id="cmp-dpi" min="72" max="300" step="12" value="150"></div>
      </div>
      <div class="row-2" style="margin-bottom:8px;">
        <label class="checkbox-row"><input type="checkbox" id="cmp-gray"><span>Grayscale</span></label>
        <label class="checkbox-row"><input type="checkbox" id="cmp-strip" checked><span>Strip meta</span></label>
      </div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="cmp-run" disabled>Compress PDF</button>
    `;

    panel.querySelectorAll('#cmp-presets .preset-card').forEach(c => c.addEventListener('click', () => {
      mode = c.dataset.preset;
      panel.querySelectorAll('#cmp-presets .preset-card').forEach(x => x.classList.toggle('active', x === c));
      panel.querySelector('#cmp-target-wrap').classList.toggle('hidden', mode !== 'target');
      panel.querySelector('#cmp-custom-wrap').classList.toggle('hidden', mode !== 'custom');
    }));
    panel.querySelector('#cmp-q').addEventListener('input', e => { panel.querySelector('#cmp-qv').textContent = `${e.target.value}%`; });
    panel.querySelector('#cmp-dpi').addEventListener('input', e => { panel.querySelector('#cmp-dv').textContent = `${e.target.value} DPI`; });

    panel.querySelector('#cmp-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const btn = panel.querySelector('#cmp-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const dpi = parseInt(panel.querySelector('#cmp-dpi').value, 10) || 150;
        const res = await pdf.compressPdf(sourceFile, {
          mode,
          dpi,
          maxImageDim: Math.round(dpi * 12),
          quality: (parseInt(panel.querySelector('#cmp-q').value, 10) || 80) / 100,
          preserveVector: panel.querySelector('#cmp-vec').checked,
          grayscale: panel.querySelector('#cmp-gray').checked,
          stripMetadata: panel.querySelector('#cmp-strip').checked,
          targetKB: parseFloat(panel.querySelector('#cmp-kb').value) || 300
        }, (c, t, m) => tracker.update(c, t, m));
        tracker.done('Optimized'); setTimeout(() => tracker.remove(), 650);
        const note = `${res.label}${res.imagesOptimized ? ` · ${res.imagesOptimized} img optimized` : ''}`;
        ui.renderResultsCenter(results, {
          headline: res.keptOriginal ? 'Already Optimized' : 'PDF Compressed',
          defaultSuffix: '_compressed',
          outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob: res.blob, originalSize: sourceFile.size, note }],
          onChainTool
        });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
  }

  /* ----------------------------------------------------------------------
     5. INTERACTIVE EDIT & SIGN PDF STUDIO
     ---------------------------------------------------------------------- */
  function mountVisualEditor(root, { isSignMode = false, initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let controller = null, sigPad = null, currentFile = null;

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') { showToast('PDF files only.', 'warning'); return; }
      currentFile = file;
      controller?.destroy?.();

      main.innerHTML = `
        <div class="editor-shell">
          <div class="editor-toolbar" id="ed-toolbar">
            <button type="button" class="ed-tool-btn active" data-tool="select">↖ Select</button>
            ${!isSignMode ? `
            <button type="button" class="ed-tool-btn" data-tool="text">T Text</button>
            <button type="button" class="ed-tool-btn" data-tool="draw">✎ Draw</button>
            <button type="button" class="ed-tool-btn" data-tool="highlight">▬ Highlight</button>
            <button type="button" class="ed-tool-btn" data-tool="rect">▭ Rect</button>
            <button type="button" class="ed-tool-btn" data-tool="circle">○ Circle</button>
            <button type="button" class="ed-tool-btn" data-tool="arrow">↗ Arrow</button>
            <button type="button" class="ed-tool-btn" data-tool="whiteout">■ Redact</button>
            <button type="button" class="ed-tool-btn" data-tool="stamp">★ Stamp</button>
            ` : `<button type="button" class="ed-tool-btn" data-tool="text">T Text / Date</button>`}
            <div class="tool-sep"></div>
            <button type="button" class="ed-tool-btn" id="ed-undo" title="Undo">↩</button>
            <button type="button" class="ed-tool-btn" id="ed-redo" title="Redo">↪</button>
            <button type="button" class="ed-tool-btn" id="ed-del" title="Delete">🗑</button>
            <button type="button" class="ed-tool-btn" id="ed-clear-page">Clear</button>
          </div>
          <div class="editor-stage-wrap">
            <div class="editor-canvas-stack" id="editor-stack">
              <canvas id="editor-base-canvas"></canvas>
              <canvas id="editor-overlay-canvas"></canvas>
            </div>
          </div>
          <div class="editor-pager">
            <div class="toolbar-group">
              <button type="button" class="btn btn-secondary btn-xs" id="ed-prev">← Prev</button>
              <span id="ed-page-label" style="font-size:0.84rem;font-weight:700;padding:0 6px;">1 / 1</span>
              <button type="button" class="btn btn-secondary btn-xs" id="ed-next">Next →</button>
            </div>
            <div class="toolbar-group">
              <button type="button" class="btn btn-secondary btn-xs" id="ed-zoom-out">−</button>
              <span id="ed-zoom-label" style="font-family:var(--font-mono);font-size:0.78rem;min-width:42px;text-align:center;">120%</span>
              <button type="button" class="btn btn-secondary btn-xs" id="ed-zoom-in">+</button>
              <button type="button" class="btn btn-secondary btn-xs" id="ed-change">Change</button>
            </div>
          </div>
        </div>
      `;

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
        onAnnotationsChange: (cnt) => {
          const b = panel.querySelector('#ed-count');
          if (b) b.textContent = `${cnt}`;
        }
      });

      await controller.init();
      panel.querySelector('#ed-save').disabled = false;

      const txtIn = panel.querySelector('#ed-text-input');
      if (txtIn) controller.state.textDraft = txtIn.value;
      if (!isSignMode) {
        controller.state.color = panel.querySelector('#ed-color').value;
        controller.state.lineWidth = parseInt(panel.querySelector('#ed-lw').value, 10) || 3;
        controller.state.fontSize = parseInt(panel.querySelector('#ed-fs').value, 10) || 18;
        controller.state.bold = panel.querySelector('#ed-bold').checked;
        controller.state.fillShape = panel.querySelector('#ed-fill').checked;
      }

      main.querySelectorAll('#ed-toolbar [data-tool]').forEach(btn => btn.addEventListener('click', () => {
        main.querySelectorAll('#ed-toolbar [data-tool]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        controller.setTool(btn.dataset.tool);
      }));
      main.querySelector('#ed-undo').addEventListener('click', () => controller.undo());
      main.querySelector('#ed-redo').addEventListener('click', () => controller.redo());
      main.querySelector('#ed-del').addEventListener('click', () => controller.deleteSelected());
      main.querySelector('#ed-clear-page').addEventListener('click', () => controller.clearPage());
      main.querySelector('#ed-prev').addEventListener('click', () => controller.goToPage(controller.state.currentPage - 1));
      main.querySelector('#ed-next').addEventListener('click', () => controller.goToPage(controller.state.currentPage + 1));
      main.querySelector('#ed-zoom-out').addEventListener('click', () => controller.setZoom(controller.state.zoom - 0.2));
      main.querySelector('#ed-zoom-in').addEventListener('click', () => controller.setZoom(controller.state.zoom + 0.2));
      main.querySelector('#ed-change').addEventListener('click', () => { controller?.destroy?.(); controller = null; currentFile = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#ed-save').disabled = true; });
      FCPro._activeEditor = controller;
    };

    const renderEmpty = () => ui.renderDropZone(main, {
      title: isSignMode ? 'Drop a PDF to sign' : 'Drop a PDF to edit',
      desc: isSignMode ? 'Draw · Type · Upload · Drag & Resize' : 'Text · Draw · Highlight · Shapes · Redact · Stamps',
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
        <div class="sig-pad-box"><canvas id="sig-draw-canvas"></canvas></div>
        <div class="toolbar-strip" style="margin-top:8px;margin-bottom:10px;">
          <input type="color" id="sig-ink-color" value="#0f172a" style="width:34px;height:28px;border:none;padding:0;background:none;cursor:pointer;">
          <button type="button" class="btn btn-secondary btn-xs" id="sig-clear">Clear</button>
        </div>
      </div>
      <div id="sig-tab-type" class="hidden">
        <div class="field"><input type="text" class="input" id="sig-type-text" value="Roshan Koirala" placeholder="Full name"></div>
        <div class="row-2" style="margin-bottom:10px;">
          <select class="select" id="sig-font"><option value="Dancing Script">Script</option><option value="Caveat">Hand</option></select>
          <input type="color" class="input" id="sig-type-color" value="#0f172a" style="padding:3px;height:38px;">
        </div>
        <label class="checkbox-row"><input type="checkbox" id="sig-add-date"><span>Include date</span></label>
      </div>
      <div id="sig-tab-upload" class="hidden">
        <div class="field"><input type="file" class="input" id="sig-upload-input" accept="image/*"></div>
      </div>
      <div class="field">
        <label class="field-label"><span>Size</span><span class="range-value" id="sig-w-val">26%</span></label>
        <input type="range" class="range" id="sig-width" min="10" max="60" value="26">
      </div>
      <button type="button" class="btn btn-secondary btn-block" id="sig-place" style="margin-bottom:11px;">+ Place Signature</button>
      <div class="field"><label class="field-label">Date / Text</label><input type="text" class="input" id="ed-text-input" value="${new Date().toLocaleDateString()}"></div>
      <div class="divider"></div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="ed-save" disabled>Save Signed PDF</button>
    ` : `
      <h3 class="panel-title">Style <span class="fmt-chip" id="ed-count">0</span></h3>
      <div class="field">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          ${['#ff4757','#2563eb','#059669','#f59e0b','#0f172a','#7c3aed','#facc15'].map(c =>
            `<button type="button" class="color-swatch" data-col="${c}" style="width:26px;height:26px;border-radius:8px;background:${c};border:2px solid var(--border-light);"></button>`
          ).join('')}
          <input type="color" id="ed-color" value="#2563eb" style="width:30px;height:28px;border:none;padding:0;background:none;cursor:pointer;">
        </div>
      </div>
      <div class="row-2">
        <div class="field"><label class="field-label">Stroke <span class="range-value" id="ed-lw-val">3</span></label><input type="range" class="range" id="ed-lw" min="1" max="16" value="3"></div>
        <div class="field"><label class="field-label">Font <span class="range-value" id="ed-fs-val">18</span></label><input type="range" class="range" id="ed-fs" min="10" max="64" value="18"></div>
      </div>
      <div class="field">
        <textarea class="textarea" id="ed-text-input" style="min-height:60px;font-family:var(--font-body);" placeholder="Text to place…">Approved</textarea>
        <div class="row-2" style="margin-top:7px;">
          <label class="checkbox-row"><input type="checkbox" id="ed-bold"><span>Bold</span></label>
          <label class="checkbox-row"><input type="checkbox" id="ed-fill"><span>Tint Fill</span></label>
        </div>
      </div>
      <div class="field">
        <label class="field-label">Stamps</label>
        <div class="stamp-grid">
          ${[['APPROVED','#059669'],['CONFIDENTIAL','#ef4444'],['DRAFT','#d97706'],['PAID','#2563eb'],['COPY','#475569'],['URGENT','#be123c']].map(([t, c]) =>
            `<button type="button" class="stamp-btn" data-stamp="${t}" data-scol="${c}" style="color:${c};">${t}</button>`
          ).join('')}
        </div>
      </div>
      <div class="field"><label class="field-label">Image / Logo</label><input type="file" class="input" id="ed-img-input" accept="image/*"></div>
      <div class="divider"></div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="ed-save" disabled>Export PDF</button>
    `;

    if (isSignMode) {
      let sigTab = 'draw', uploadedSigUrl = null;
      sigPad = FCPro.visualEditor.initSignaturePad(panel.querySelector('#sig-draw-canvas'));
      panel.querySelector('#sig-ink-color').addEventListener('input', e => sigPad.setColor(e.target.value));
      panel.querySelector('#sig-clear').addEventListener('click', () => sigPad.clear());
      panel.querySelector('#sig-width').addEventListener('input', e => { panel.querySelector('#sig-w-val').textContent = `${e.target.value}%`; });
      panel.querySelectorAll('[data-sigtab]').forEach(btn => btn.addEventListener('click', () => {
        panel.querySelectorAll('[data-sigtab]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active'); sigTab = btn.dataset.sigtab;
        panel.querySelector('#sig-tab-draw').classList.toggle('hidden', sigTab !== 'draw');
        panel.querySelector('#sig-tab-type').classList.toggle('hidden', sigTab !== 'type');
        panel.querySelector('#sig-tab-upload').classList.toggle('hidden', sigTab !== 'upload');
      }));
      panel.querySelector('#sig-upload-input').addEventListener('change', e => {
        const f = e.target.files?.[0]; if (!f) return;
        const r = new FileReader(); r.onload = () => { uploadedSigUrl = r.result; showToast('Image loaded', 'success', 1800); }; r.readAsDataURL(f);
      });
      panel.querySelector('#sig-place').addEventListener('click', () => {
        if (!controller) return showToast('Upload a PDF first.', 'warning');
        let url = null;
        if (sigTab === 'draw') { if (!sigPad.hasInk()) return showToast('Draw your signature.', 'warning'); url = sigPad.toDataUrl(); }
        else if (sigTab === 'type') url = FCPro.visualEditor.renderTypedSignatureDataUrl(panel.querySelector('#sig-type-text').value, { font: panel.querySelector('#sig-font').value, color: panel.querySelector('#sig-type-color').value, dateLine: panel.querySelector('#sig-add-date').checked ? new Date().toLocaleDateString() : '' });
        else url = uploadedSigUrl;
        if (!url) return showToast('Upload an image first.', 'warning');
        controller.placeImageCenter(url, (parseInt(panel.querySelector('#sig-width').value, 10) || 26) / 100);
      });
      panel.querySelector('#ed-text-input').addEventListener('input', e => { if (controller) controller.state.textDraft = e.target.value; });
    } else {
      panel.querySelectorAll('.color-swatch').forEach(sw => sw.addEventListener('click', () => { panel.querySelector('#ed-color').value = sw.dataset.col; if (controller) controller.state.color = sw.dataset.col; }));
      panel.querySelector('#ed-color').addEventListener('input', e => { if (controller) controller.state.color = e.target.value; });
      panel.querySelector('#ed-lw').addEventListener('input', e => { panel.querySelector('#ed-lw-val').textContent = e.target.value; if (controller) controller.state.lineWidth = parseInt(e.target.value, 10); });
      panel.querySelector('#ed-fs').addEventListener('input', e => { panel.querySelector('#ed-fs-val').textContent = e.target.value; if (controller) controller.state.fontSize = parseInt(e.target.value, 10); });
      panel.querySelector('#ed-text-input').addEventListener('input', e => { if (controller) controller.state.textDraft = e.target.value; });
      panel.querySelector('#ed-bold').addEventListener('change', e => { if (controller) controller.state.bold = e.target.checked; });
      panel.querySelector('#ed-fill').addEventListener('change', e => { if (controller) controller.state.fillShape = e.target.checked; });
      panel.querySelectorAll('[data-stamp]').forEach(btn => btn.addEventListener('click', () => {
        if (!controller) return showToast('Upload a PDF first.', 'warning');
        controller.state.stampText = btn.dataset.stamp; controller.state.stampColor = btn.dataset.scol; controller.setTool('stamp');
        main.querySelectorAll('#ed-toolbar [data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === 'stamp'));
      }));
      panel.querySelector('#ed-img-input').addEventListener('change', e => {
        const f = e.target.files?.[0]; if (!f || !controller) return;
        const r = new FileReader(); r.onload = () => controller.placeImageCenter(r.result, 0.25); r.readAsDataURL(f); e.target.value = '';
      });
    }

    panel.querySelector('#ed-save').addEventListener('click', async () => {
      if (!controller || !currentFile) return;
      const btn = panel.querySelector('#ed-save'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const blob = await controller.exportPdf((c, t, m) => tracker.update(c, t, m));
        tracker.done('Saved'); setTimeout(() => tracker.remove(), 650);
        ui.renderResultsCenter(results, { headline: isSignMode ? 'Signed PDF' : 'Edited PDF', defaultSuffix: isSignMode ? '_signed' : '_edited', outputs: [{ originalName: currentFile.name, ext: 'pdf', blob, originalSize: currentFile.size }], onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
    return () => { if (FCPro._activeEditor === controller) FCPro._activeEditor = null; controller?.destroy?.(); sigPad?.destroy?.(); };
  }

  /* ----------------------------------------------------------------------
     6–12. WATERMARK, PAGE NUMBERS, CROP/RESIZE, METADATA, FLATTEN, EXPORTS
     ---------------------------------------------------------------------- */
  function mountWatermarkPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null, wmImgFile = null, kind = 'text';

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') return showToast('PDF only.', 'warning');
      sourceFile = file;
      const doc = await pdf.loadPdfJsDoc(file);
      const { canvas } = await pdf.renderPdfPageToCanvas(doc, 1, { scale: 0.72 });
      const url = canvas.toDataURL('image/jpeg', 0.8);
      await doc.destroy?.();
      main.innerHTML = `<div class="file-pill-bar"><strong>${escapeHtml(file.name)} (${formatBytes(file.size)})</strong><button type="button" class="btn btn-secondary btn-xs" id="wm-ch">Change</button></div>
        <div style="display:flex;justify-content:center;background:var(--bg-subtle);padding:18px;border-radius:var(--radius-md);"><img src="${url}" style="max-height:400px;max-width:100%;border-radius:6px;box-shadow:var(--shadow-md);"></div>`;
      main.querySelector('#wm-ch').addEventListener('click', () => { sourceFile = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#wm-run').disabled = true; });
      panel.querySelector('#wm-run').disabled = false;
    };
    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF', desc: 'Text or Logo Watermark', accept: '.pdf', id: 'wm-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <h3 class="panel-title">Watermark</h3>
      <div class="seg-group" style="margin-bottom:12px;">
        <button type="button" class="seg-btn active" data-wmk="text">Text</button>
        <button type="button" class="seg-btn" data-wmk="image">Logo</button>
      </div>
      <div id="wm-t"><div class="field"><input type="text" class="input" id="wm-text" value="CONFIDENTIAL"></div>
        <div class="row-2"><div class="field"><label class="field-label">Size <span class="range-value" id="wm-fs-v">52</span></label><input type="range" class="range" id="wm-fs" min="16" max="120" value="52"></div>
        <div class="field"><label class="field-label">Color</label><input type="color" class="input" id="wm-col" value="#ef4444" style="padding:3px;height:38px;"></div></div>
      </div>
      <div id="wm-i" class="hidden"><div class="field"><input type="file" class="input" id="wm-img-file" accept="image/*"></div>
        <div class="field"><label class="field-label">Scale <span class="range-value" id="wm-sc-v">35%</span></label><input type="range" class="range" id="wm-sc" min="10" max="90" value="35"></div>
      </div>
      <div class="row-2">
        <div class="field"><label class="field-label">Opacity <span class="range-value" id="wm-op-v">25%</span></label><input type="range" class="range" id="wm-op" min="5" max="100" value="25"></div>
        <div class="field"><label class="field-label">Angle <span class="range-value" id="wm-ang-v">-45°</span></label><input type="range" class="range" id="wm-ang" min="-90" max="90" value="-45"></div>
      </div>
      <div class="row-2">
        <div class="field"><label class="field-label">Layout</label><select class="select" id="wm-layout"><option value="center">Center</option><option value="tile">Tiled</option><option value="top-left">Top Left</option><option value="top-right">Top Right</option><option value="bottom-left">Bottom Left</option><option value="bottom-right">Bottom Right</option></select></div>
        <div class="field"><label class="field-label">Pages</label><input class="input" id="wm-pages" value="all"></div>
      </div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="wm-run" disabled>Apply Watermark</button>
    `;

    panel.querySelectorAll('[data-wmk]').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('[data-wmk]').forEach(x => x.classList.remove('active')); b.classList.add('active'); kind = b.dataset.wmk;
      panel.querySelector('#wm-t').classList.toggle('hidden', kind !== 'text');
      panel.querySelector('#wm-i').classList.toggle('hidden', kind !== 'image');
    }));
    panel.querySelector('#wm-img-file').addEventListener('change', e => { wmImgFile = e.target.files?.[0] || null; });
    panel.querySelector('#wm-fs').addEventListener('input', e => panel.querySelector('#wm-fs-v').textContent = e.target.value);
    panel.querySelector('#wm-sc').addEventListener('input', e => panel.querySelector('#wm-sc-v').textContent = `${e.target.value}%`);
    panel.querySelector('#wm-op').addEventListener('input', e => panel.querySelector('#wm-op-v').textContent = `${e.target.value}%`);
    panel.querySelector('#wm-ang').addEventListener('input', e => panel.querySelector('#wm-ang-v').textContent = `${e.target.value}°`);
    panel.querySelector('#wm-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      if (kind === 'image' && !wmImgFile) return showToast('Select a logo image.', 'warning');
      const btn = panel.querySelector('#wm-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const blob = await pdf.addWatermark(sourceFile, { kind, text: panel.querySelector('#wm-text').value, imageFile: wmImgFile, fontSize: parseInt(panel.querySelector('#wm-fs').value, 10), color: panel.querySelector('#wm-col').value, opacity: parseInt(panel.querySelector('#wm-op').value, 10) / 100, rotation: parseInt(panel.querySelector('#wm-ang').value, 10), layout: panel.querySelector('#wm-layout').value, pageRange: panel.querySelector('#wm-pages').value, imageScale: parseInt(panel.querySelector('#wm-sc').value, 10) / 100 }, (c, t, m) => tracker.update(c, t, m));
        tracker.done('Done'); setTimeout(() => tracker.remove(), 650);
        ui.renderResultsCenter(results, { headline: 'Watermarked PDF', defaultSuffix: '_watermarked', outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size }], onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });
    renderEmpty(); if (initialFiles.length) loadFile(initialFiles[0]);
  }

  function mountPageNumbers(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null, position = 'bottom-center';
    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') return showToast('PDF only.', 'warning');
      sourceFile = file;
      const cnt = await pdf.getPdfPageCount(file);
      main.innerHTML = `<div class="file-pill-bar"><strong>${escapeHtml(file.name)} · ${cnt}p</strong><button type="button" class="btn btn-secondary btn-xs" id="pn-ch">Change</button></div>`;
      main.querySelector('#pn-ch').addEventListener('click', () => { sourceFile = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#pn-run').disabled = true; });
      panel.querySelector('#pn-run').disabled = false;
    };
    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF', desc: 'Headers & Footers', accept: '.pdf', id: 'pn-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <h3 class="panel-title">Page Numbers</h3>
      <div class="field"><label class="field-label">Position</label>
        <div class="pos-grid" id="pn-pos">
          <button type="button" class="pos-btn" data-p="top-left"></button><button type="button" class="pos-btn" data-p="top-center"></button><button type="button" class="pos-btn" data-p="top-right"></button>
          <button type="button" class="pos-btn" data-p="bottom-left"></button><button type="button" class="pos-btn active" data-p="bottom-center"></button><button type="button" class="pos-btn" data-p="bottom-right"></button>
        </div>
      </div>
      <div class="field"><label class="field-label">Format</label><select class="select" id="pn-fmt"><option value="page-of">Page 1 of N</option><option value="slash">1 / N</option><option value="page">Page 1</option><option value="num">1</option></select></div>
      <div class="row-2"><div class="field"><label class="field-label">Start</label><input type="number" class="input" id="pn-start" min="0" value="1"></div><div class="field"><label class="field-label">Size</label><input type="number" class="input" id="pn-size" min="7" max="32" value="11"></div></div>
      <div class="row-2"><div class="field"><label class="field-label">Margin</label><input type="number" class="input" id="pn-margin" min="8" max="90" value="28"></div><div class="field"><label class="field-label">Color</label><input type="color" class="input" id="pn-col" value="#334155" style="padding:3px;height:38px;"></div></div>
      <label class="checkbox-row"><input type="checkbox" id="pn-skip"><span>Skip cover page</span></label>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="pn-run" disabled>Add Numbers</button>
    `;
    panel.querySelectorAll('#pn-pos .pos-btn').forEach(b => b.addEventListener('click', () => { panel.querySelectorAll('#pn-pos .pos-btn').forEach(x => x.classList.remove('active')); b.classList.add('active'); position = b.dataset.p; }));
    panel.querySelector('#pn-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const btn = panel.querySelector('#pn-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const blob = await pdf.addPageNumbers(sourceFile, { position, format: panel.querySelector('#pn-fmt').value, startNumber: parseInt(panel.querySelector('#pn-start').value, 10) || 1, fontSize: parseInt(panel.querySelector('#pn-size').value, 10) || 11, margin: parseInt(panel.querySelector('#pn-margin').value, 10) || 28, color: panel.querySelector('#pn-col').value, skipFirst: panel.querySelector('#pn-skip').checked }, (c, t, m) => tracker.update(c, t, m));
        tracker.done('Done'); setTimeout(() => tracker.remove(), 650);
        ui.renderResultsCenter(results, { headline: 'Numbered PDF', defaultSuffix: '_numbered', outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size }], onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });
    renderEmpty(); if (initialFiles.length) loadFile(initialFiles[0]);
  }

  function mountCropResizePdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null, action = 'resize';
    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') return showToast('PDF only.', 'warning');
      sourceFile = file;
      const cnt = await pdf.getPdfPageCount(file);
      main.innerHTML = `<div class="file-pill-bar"><strong>${escapeHtml(file.name)} · ${cnt}p</strong><button type="button" class="btn btn-secondary btn-xs" id="cr-ch">Change</button></div>`;
      main.querySelector('#cr-ch').addEventListener('click', () => { sourceFile = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#cr-run').disabled = true; });
      panel.querySelector('#cr-run').disabled = false;
    };
    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF', desc: 'Resize or Trim Margins', accept: '.pdf', id: 'cr-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <h3 class="panel-title">Crop / Resize</h3>
      <div class="seg-group" style="margin-bottom:12px;">
        <button type="button" class="seg-btn active" data-cra="resize">Paper Size</button>
        <button type="button" class="seg-btn" data-cra="crop">Trim Margins</button>
      </div>
      <div id="cr-r"><div class="field"><label class="field-label">Size</label><select class="select" id="cr-size"><option value="a4">A4</option><option value="letter">US Letter</option><option value="legal">Legal</option><option value="a3">A3</option><option value="a5">A5</option></select></div>
        <div class="field"><label class="field-label">Orientation</label><select class="select" id="cr-orient"><option value="auto">Auto</option><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></div>
      </div>
      <div id="cr-c" class="hidden"><div class="row-2">
        <div class="field"><label class="field-label">Top (pt)</label><input type="number" class="input" id="cr-top" min="0" value="24"></div>
        <div class="field"><label class="field-label">Bottom (pt)</label><input type="number" class="input" id="cr-bot" min="0" value="24"></div>
        <div class="field"><label class="field-label">Left (pt)</label><input type="number" class="input" id="cr-left" min="0" value="24"></div>
        <div class="field"><label class="field-label">Right (pt)</label><input type="number" class="input" id="cr-right" min="0" value="24"></div>
      </div></div>
      <div class="field"><label class="field-label">Pages</label><input class="input" id="cr-pages" value="all"></div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="cr-run" disabled>Apply</button>
    `;
    panel.querySelectorAll('[data-cra]').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('[data-cra]').forEach(x => x.classList.remove('active')); b.classList.add('active'); action = b.dataset.cra;
      panel.querySelector('#cr-r').classList.toggle('hidden', action !== 'resize');
      panel.querySelector('#cr-c').classList.toggle('hidden', action !== 'crop');
    }));
    panel.querySelector('#cr-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const btn = panel.querySelector('#cr-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const blob = await pdf.cropAndResizePdf(sourceFile, { action, pageSize: panel.querySelector('#cr-size').value, orientation: panel.querySelector('#cr-orient').value, cropTop: parseFloat(panel.querySelector('#cr-top').value) || 0, cropBottom: parseFloat(panel.querySelector('#cr-bot').value) || 0, cropLeft: parseFloat(panel.querySelector('#cr-left').value) || 0, cropRight: parseFloat(panel.querySelector('#cr-right').value) || 0, pageRange: panel.querySelector('#cr-pages').value }, (c, t, m) => tracker.update(c, t, m));
        tracker.done('Done'); setTimeout(() => tracker.remove(), 650);
        ui.renderResultsCenter(results, { headline: action === 'crop' ? 'Cropped PDF' : 'Resized PDF', defaultSuffix: action === 'crop' ? '_cropped' : '_resized', outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size }], onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });
    renderEmpty(); if (initialFiles.length) loadFile(initialFiles[0]);
  }

  function mountMetadataPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, results } = makeTwoCol(root);
    let sourceFile = null;
    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') return showToast('PDF only.', 'warning');
      sourceFile = file;
      const meta = await pdf.readMetadata(file);
      main.innerHTML = `<div class="file-pill-bar"><strong>${escapeHtml(file.name)} · ${meta.pageCount}p</strong><button type="button" class="btn btn-secondary btn-xs" id="md-ch">Change</button></div>
        <div class="row-2">
          <div class="field"><label class="field-label">Title</label><input class="input" id="md-title" value="${escapeHtml(meta.title)}"></div>
          <div class="field"><label class="field-label">Author</label><input class="input" id="md-author" value="${escapeHtml(meta.author)}"></div>
          <div class="field"><label class="field-label">Subject</label><input class="input" id="md-subject" value="${escapeHtml(meta.subject)}"></div>
          <div class="field"><label class="field-label">Keywords</label><input class="input" id="md-keywords" value="${escapeHtml(meta.keywords)}"></div>
          <div class="field"><label class="field-label">Creator</label><input class="input" id="md-creator" value="${escapeHtml(meta.creator)}"></div>
          <div class="field"><label class="field-label">Producer</label><input class="input" id="md-producer" value="${escapeHtml(meta.producer)}"></div>
        </div>`;
      main.querySelector('#md-ch').addEventListener('click', () => { sourceFile = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#md-save').disabled = true; panel.querySelector('#md-strip').disabled = true; });
      panel.querySelector('#md-save').disabled = false; panel.querySelector('#md-strip').disabled = false;
    };
    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF', desc: 'Edit or Strip Properties', accept: '.pdf', id: 'md-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `<h3 class="panel-title">Properties</h3>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="md-save" style="margin-bottom:9px;" disabled>Save Metadata</button>
      <button type="button" class="btn btn-danger btn-block" id="md-strip" disabled>Strip All</button>`;
    panel.querySelector('#md-save').addEventListener('click', async () => {
      if (!sourceFile) return;
      const blob = await pdf.updateMetadata(sourceFile, { title: main.querySelector('#md-title').value, author: main.querySelector('#md-author').value, subject: main.querySelector('#md-subject').value, keywords: main.querySelector('#md-keywords').value, creator: main.querySelector('#md-creator').value, producer: main.querySelector('#md-producer').value });
      ui.renderResultsCenter(results, { headline: 'Metadata Saved', defaultSuffix: '_meta', outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size }], onChainTool });
    });
    panel.querySelector('#md-strip').addEventListener('click', async () => {
      if (!sourceFile) return;
      const blob = await pdf.updateMetadata(sourceFile, {}, { stripAll: true });
      ui.renderResultsCenter(results, { headline: 'Metadata Stripped', defaultSuffix: '_clean', outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size }], onChainTool });
    });
    renderEmpty(); if (initialFiles.length) loadFile(initialFiles[0]);
  }

  function mountFlattenPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null, mode = 'repair';
    const loadFile = (file) => {
      if (detectFileType(file) !== 'pdf') return showToast('PDF only.', 'warning');
      sourceFile = file;
      main.innerHTML = `<div class="file-pill-bar"><strong>${escapeHtml(file.name)} (${formatBytes(file.size)})</strong><button type="button" class="btn btn-secondary btn-xs" id="fl-ch">Change</button></div>`;
      main.querySelector('#fl-ch').addEventListener('click', () => { sourceFile = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#fl-run').disabled = true; });
      panel.querySelector('#fl-run').disabled = false;
    };
    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF', desc: 'Repair XRef · Flatten Forms · Lock', accept: '.pdf', id: 'fl-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `<h3 class="panel-title">Mode</h3>
      <div class="preset-grid">
        <button type="button" class="preset-card active" data-fm="repair"><div><div class="preset-card-title">Repair & Flatten Forms</div><div class="preset-card-desc">Lossless vector</div></div></button>
        <button type="button" class="preset-card" data-fm="raster-flatten"><div><div class="preset-card-title">Read-Only Lock</div><div class="preset-card-desc">Flat raster pages</div></div></button>
      </div>
      <div id="fl-dw" class="field hidden"><label class="field-label"><span>DPI</span><span class="range-value" id="fl-dv">180</span></label><input type="range" class="range" id="fl-dpi" min="100" max="300" step="20" value="180"></div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="fl-run" disabled>Process PDF</button>`;
    panel.querySelectorAll('[data-fm]').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('[data-fm]').forEach(x => x.classList.remove('active')); b.classList.add('active'); mode = b.dataset.fm;
      panel.querySelector('#fl-dw').classList.toggle('hidden', mode !== 'raster-flatten');
    }));
    panel.querySelector('#fl-dpi').addEventListener('input', e => panel.querySelector('#fl-dv').textContent = e.target.value);
    panel.querySelector('#fl-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const btn = panel.querySelector('#fl-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const blob = await pdf.repairOrFlattenPdf(sourceFile, { mode, dpi: parseInt(panel.querySelector('#fl-dpi').value, 10) }, (c, t, m) => tracker.update(c, t, m));
        tracker.done('Done'); setTimeout(() => tracker.remove(), 650);
        ui.renderResultsCenter(results, { headline: 'PDF Processed', defaultSuffix: mode === 'repair' ? '_repaired' : '_locked', outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size }], onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });
    renderEmpty(); if (initialFiles.length) loadFile(initialFiles[0]);
  }

  function mountPdfToImages(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null;
    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') return showToast('PDF only.', 'warning');
      sourceFile = file;
      const cnt = await pdf.getPdfPageCount(file);
      main.innerHTML = `<div class="file-pill-bar"><strong>${escapeHtml(file.name)} · ${cnt}p</strong><button type="button" class="btn btn-secondary btn-xs" id="pi-ch">Change</button></div>`;
      main.querySelector('#pi-ch').addEventListener('click', () => { sourceFile = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#pi-run').disabled = true; });
      panel.querySelector('#pi-run').disabled = false;
    };
    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF', desc: 'PNG · JPG · WEBP · Up to 300 DPI', accept: '.pdf', id: 'pi-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `<h3 class="panel-title">Export</h3>
      <div class="row-2">
        <div class="field"><label class="field-label">Format</label><select class="select" id="pi-fmt"><option value="png">PNG</option><option value="jpeg">JPG</option><option value="webp">WEBP</option></select></div>
        <div class="field"><label class="field-label">DPI</label><select class="select" id="pi-dpi"><option value="72">72</option><option value="150" selected>150</option><option value="200">200</option><option value="300">300</option></select></div>
      </div>
      <div class="field"><label class="field-label"><span>Quality</span><span class="range-value" id="pi-qv">92%</span></label><input type="range" class="range" id="pi-q" min="40" max="100" value="92"></div>
      <div class="field"><label class="field-label">Pages</label><input class="input" id="pi-pages" value="all"></div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="pi-run" disabled>Export Images</button>`;
    panel.querySelector('#pi-q').addEventListener('input', e => panel.querySelector('#pi-qv').textContent = `${e.target.value}%`);
    panel.querySelector('#pi-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const btn = panel.querySelector('#pi-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const imgs = await pdf.pdfToImages(sourceFile, { format: panel.querySelector('#pi-fmt').value, dpi: parseInt(panel.querySelector('#pi-dpi').value, 10), quality: parseInt(panel.querySelector('#pi-q').value, 10) / 100, pageRange: panel.querySelector('#pi-pages').value }, (c, t, m) => tracker.update(c, t, m));
        tracker.done('Done'); setTimeout(() => tracker.remove(), 650);
        const stem = getBaseName(sourceFile.name);
        ui.renderResultsCenter(results, { headline: `${imgs.length} Image${imgs.length > 1 ? 's' : ''}`, outputs: imgs.map(im => ({ originalName: `${stem}_p${String(im.pageNumber).padStart(3, '0')}.${im.ext}`, ext: im.ext, blob: im.blob, note: `Page ${im.pageNumber}` })), zipName: `${stem}_images.zip`, onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });
    renderEmpty(); if (initialFiles.length) loadFile(initialFiles[0]);
  }

  function mountPdfExtract(root, { isDocx = false, initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null;
    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') return showToast('PDF only.', 'warning');
      sourceFile = file;
      const cnt = await pdf.getPdfPageCount(file);
      main.innerHTML = `<div class="file-pill-bar"><strong>${escapeHtml(file.name)} · ${cnt}p</strong><button type="button" class="btn btn-secondary btn-xs" id="ex-ch">Change</button></div><div id="ex-preview"></div>`;
      main.querySelector('#ex-ch').addEventListener('click', () => { sourceFile = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#ex-run').disabled = true; });
      panel.querySelector('#ex-run').disabled = false;
    };
    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF', desc: isDocx ? 'Export to .DOCX' : 'TXT · MD · JSON · CSV', accept: '.pdf', id: 'ex-drop' }, f => loadFile(f[0]));

    panel.innerHTML = isDocx
      ? `<h3 class="panel-title">Word (.docx)</h3><label class="checkbox-row"><input type="checkbox" id="ex-hdrs"><span>Page headings</span></label><div class="field"><label class="field-label">Pages</label><input class="input" id="ex-pages" value="all"></div><button type="button" class="btn btn-primary btn-lg btn-block" id="ex-run" disabled>Convert to DOCX</button>`
      : `<h3 class="panel-title">Extract</h3><div class="field"><label class="field-label">Format</label><select class="select" id="ex-fmt"><option value="txt">TXT</option><option value="md">Markdown</option><option value="json">JSON</option><option value="csv">CSV</option></select></div><div class="field"><label class="field-label">Pages</label><input class="input" id="ex-pages" value="all"></div><button type="button" class="btn btn-primary btn-lg btn-block" id="ex-run" disabled>Extract</button>`;

    panel.querySelector('#ex-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const btn = panel.querySelector('#ex-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        if (isDocx) {
          const { blob, ext, pagesData } = await pdf.pdfToDocx(sourceFile, { pageRange: panel.querySelector('#ex-pages').value, includePageHeaders: panel.querySelector('#ex-hdrs').checked }, (c, t, m) => tracker.update(c, t, m));
          tracker.done('Done'); setTimeout(() => tracker.remove(), 650);
          ui.renderResultsCenter(results, { headline: 'Word Ready', outputs: [{ originalName: sourceFile.name, ext, blob, note: `${pagesData.length}p` }], onChainTool });
        } else {
          const pagesData = await pdf.extractTextFromPdf(sourceFile, { pageRange: panel.querySelector('#ex-pages').value }, (c, t, m) => tracker.update(c, t, m));
          const formatted = pdf.formatExtractedPages(pagesData, panel.querySelector('#ex-fmt').value);
          tracker.done('Done'); setTimeout(() => tracker.remove(), 650);
          const pb = main.querySelector('#ex-preview');
          if (pb) pb.innerHTML = `<textarea class="textarea" readonly style="min-height:240px;">${escapeHtml(formatted.content.slice(0, 60000))}</textarea>`;
          ui.renderResultsCenter(results, { headline: 'Extracted', outputs: [{ originalName: sourceFile.name, ext: formatted.ext, blob: new Blob([formatted.content], { type: formatted.mime }), note: `${pagesData.length}p`, textContent: formatted.content }], onChainTool });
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
