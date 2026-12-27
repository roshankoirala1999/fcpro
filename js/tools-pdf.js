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
     5. INTERACTIVE EDIT & SIGN PDF STUDIO (Layer-Based + Live Property Edit)
     ---------------------------------------------------------------------- */
  function mountVisualEditor(root, { isSignMode = false, initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let controller = null, sigPad = null, currentFile = null;

    const layerLabel = (a, idx) => {
      if (a.type === 'text') return `T  ${String(a.text || 'Text').split('\n')[0].slice(0, 22)}`;
      if (a.type === 'draw') return `✎  Drawing #${idx + 1}`;
      if (a.type === 'highlight') return `▬  Highlight #${idx + 1}`;
      if (a.type === 'rect') return `▭  Rectangle #${idx + 1}`;
      if (a.type === 'circle') return `○  Circle #${idx + 1}`;
      if (a.type === 'arrow') return `↗  Arrow #${idx + 1}`;
      if (a.type === 'whiteout') return `■  Redact #${idx + 1}`;
      if (a.type === 'image') return isSignMode ? `✍  Signature #${idx + 1}` : `🖼  Image #${idx + 1}`;
      return `Layer #${idx + 1}`;
    };

    const renderLayersPanel = (layers = [], selectedId = null) => {
      const box = panel.querySelector('#ed-layers-list');
      if (!box) return;
      if (!layers.length) {
        box.innerHTML = `<div class="layer-empty">No layers on this page</div>`;
        return;
      }
      box.innerHTML = '';
      // Display top-most layer first
      for (let i = layers.length - 1; i >= 0; i--) {
        const a = layers[i];
        const row = document.createElement('div');
        row.className = `layer-row ${a.id === selectedId ? 'active' : ''} ${a.visible === false ? 'is-hidden' : ''}`;
        row.innerHTML = `
          <span class="layer-swatch" style="background:${escapeHtml(a.color || '#2563eb')};"></span>
          <span class="layer-name" title="${escapeHtml(layerLabel(a, i))}">${escapeHtml(layerLabel(a, i))}</span>
          <div class="layer-btns">
            <button type="button" class="layer-icon-btn" data-la="vis" title="${a.visible === false ? 'Show' : 'Hide'}">${a.visible === false ? '◌' : '👁'}</button>
            <button type="button" class="layer-icon-btn" data-la="up" title="Bring Forward">↑</button>
            <button type="button" class="layer-icon-btn" data-la="down" title="Send Backward">↓</button>
            <button type="button" class="layer-icon-btn danger" data-la="del" title="Delete">✕</button>
          </div>
        `;
        row.addEventListener('click', (e) => {
          if (e.target.closest('button')) return;
          controller?.selectById(a.id);
          main.querySelectorAll('#ed-toolbar [data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === 'select'));
        });
        row.querySelector('[data-la="vis"]').addEventListener('click', () => controller?.toggleVisibility(a.id));
        row.querySelector('[data-la="up"]').addEventListener('click', () => controller?.moveLayer(a.id, 1));
        row.querySelector('[data-la="down"]').addEventListener('click', () => controller?.moveLayer(a.id, -1));
        row.querySelector('[data-la="del"]').addEventListener('click', () => controller?.deleteById(a.id));
        box.appendChild(row);
      }
    };

    const syncControlsFromSelection = (sel) => {
      if (isSignMode) return;
      const badge = panel.querySelector('#ed-sel-badge');
      if (badge) badge.textContent = sel ? `Editing: ${sel.type}` : 'New layer';
      if (!sel) return;
      if (sel.color) panel.querySelector('#ed-color').value = sel.color;
      if (sel.fontFamily) panel.querySelector('#ed-font-family').value = sel.fontFamily;
      if (sel.fontSize) {
        panel.querySelector('#ed-fs').value = sel.fontSize;
        panel.querySelector('#ed-fs-val').textContent = sel.fontSize;
      }
      if (sel.lineWidth) {
        panel.querySelector('#ed-lw').value = sel.lineWidth;
        panel.querySelector('#ed-lw-val').textContent = sel.lineWidth;
      }
      const opPct = Math.round((sel.opacity ?? 1) * 100);
      panel.querySelector('#ed-op').value = opPct;
      panel.querySelector('#ed-op-val').textContent = `${opPct}%`;
      panel.querySelector('#ed-bold').checked = !!sel.bold;
      panel.querySelector('#ed-fill').checked = !!sel.fill;
      if (sel.type === 'text' && document.activeElement !== panel.querySelector('#ed-text-input')) {
        panel.querySelector('#ed-text-input').value = sel.text || '';
      }
    };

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
        onAnnotationsChange: (cnt, pageLayers, selectedId) => {
          const b = panel.querySelector('#ed-count');
          if (b) b.textContent = `${cnt}`;
          renderLayersPanel(pageLayers, selectedId);
        },
        onSelectionChange: syncControlsFromSelection
      });

      await controller.init();
      panel.querySelector('#ed-save').disabled = false;

      const txtIn = panel.querySelector('#ed-text-input');
      if (txtIn) controller.state.textDraft = txtIn.value;
      if (!isSignMode) {
        controller.state.color = panel.querySelector('#ed-color').value;
        controller.state.fontFamily = panel.querySelector('#ed-font-family').value;
        controller.state.lineWidth = parseInt(panel.querySelector('#ed-lw').value, 10) || 3;
        controller.state.fontSize = parseInt(panel.querySelector('#ed-fs').value, 10) || 18;
        controller.state.opacity = (parseInt(panel.querySelector('#ed-op').value, 10) || 100) / 100;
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
      main.querySelector('#ed-change').addEventListener('click', () => { controller?.destroy?.(); controller = null; currentFile = null; results.innerHTML = ''; renderEmpty(); renderLayersPanel([], null); panel.querySelector('#ed-save').disabled = true; });
      FCPro._activeEditor = controller;
    };

    const renderEmpty = () => ui.renderDropZone(main, {
      title: isSignMode ? 'Drop a PDF to sign' : 'Drop a PDF to edit',
      desc: isSignMode ? 'Draw · Type · Upload · Drag & Resize' : 'Text · Draw · Highlight · Shapes · Redact · Layers',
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
        <div class="field"><input type="text" class="input" id="sig-type-text" placeholder="Your name"></div>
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
      <div class="field">
        <label class="field-label">Layers</label>
        <div class="layers-list" id="ed-layers-list"><div class="layer-empty">No layers on this page</div></div>
      </div>
      <div class="divider"></div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="ed-save" disabled>Save Signed PDF</button>
    ` : `
      <h3 class="panel-title">Properties <span class="fmt-chip" id="ed-sel-badge">New layer</span></h3>
      <div class="field">
        <textarea class="textarea" id="ed-text-input" style="min-height:56px;font-family:var(--font-body);" placeholder="Type text…"></textarea>
      </div>
      <div class="row-2">
        <div class="field"><label class="field-label">Font</label>
          <select class="select" id="ed-font-family">
            <option value="Helvetica">Sans (Helvetica)</option>
            <option value="TimesRoman">Serif (Times)</option>
            <option value="Courier">Mono (Courier)</option>
          </select>
        </div>
        <div class="field"><label class="field-label">Color</label>
          <input type="color" class="input" id="ed-color" value="#2563eb" style="padding:3px;height:38px;">
        </div>
      </div>
      <div class="field">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          ${['#ff4757','#2563eb','#059669','#f59e0b','#0f172a','#7c3aed','#facc15'].map(c =>
            `<button type="button" class="color-swatch" data-col="${c}" style="width:24px;height:24px;border-radius:7px;background:${c};border:2px solid var(--border-light);"></button>`
          ).join('')}
        </div>
      </div>
      <div class="row-2">
        <div class="field"><label class="field-label">Size <span class="range-value" id="ed-fs-val">18</span></label><input type="range" class="range" id="ed-fs" min="8" max="72" value="18"></div>
        <div class="field"><label class="field-label">Opacity <span class="range-value" id="ed-op-val">100%</span></label><input type="range" class="range" id="ed-op" min="10" max="100" value="100"></div>
      </div>
      <div class="row-2">
        <div class="field"><label class="field-label">Stroke <span class="range-value" id="ed-lw-val">3</span></label><input type="range" class="range" id="ed-lw" min="1" max="16" value="3"></div>
        <div class="field" style="padding-top:20px;">
          <div style="display:flex;gap:12px;">
            <label class="checkbox-row" style="margin:0;"><input type="checkbox" id="ed-bold"><span>Bold</span></label>
            <label class="checkbox-row" style="margin:0;"><input type="checkbox" id="ed-fill"><span>Fill</span></label>
          </div>
        </div>
      </div>
      <div class="field"><label class="field-label">Insert Image</label><input type="file" class="input" id="ed-img-input" accept="image/*"></div>
      <div class="divider"></div>
      <div class="field">
        <label class="field-label"><span>Layers (Current Page)</span><span class="fmt-chip" id="ed-count">0</span></label>
        <div class="layers-list" id="ed-layers-list"><div class="layer-empty">No layers on this page</div></div>
      </div>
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
        else if (sigTab === 'type') url = FCPro.visualEditor.renderTypedSignatureDataUrl(panel.querySelector('#sig-type-text').value || 'Signature', { font: panel.querySelector('#sig-font').value, color: panel.querySelector('#sig-type-color').value, dateLine: panel.querySelector('#sig-add-date').checked ? new Date().toLocaleDateString() : '' });
        else url = uploadedSigUrl;
        if (!url) return showToast('Upload an image first.', 'warning');
        controller.placeImageCenter(url, (parseInt(panel.querySelector('#sig-width').value, 10) || 26) / 100);
      });
      panel.querySelector('#ed-text-input').addEventListener('input', e => {
        if (!controller) return;
        controller.state.textDraft = e.target.value;
        if (controller.getSelected()?.type === 'text') controller.updateSelected({ text: e.target.value });
      });
    } else {
      const liveUpdate = (patch, save = false) => {
        if (!controller) return;
        Object.assign(controller.state, patch);
        if (controller.getSelected()) controller.updateSelected(patch, save);
      };
      panel.querySelectorAll('.color-swatch').forEach(sw => sw.addEventListener('click', () => {
        panel.querySelector('#ed-color').value = sw.dataset.col;
        liveUpdate({ color: sw.dataset.col }, true);
      }));
      panel.querySelector('#ed-color').addEventListener('input', e => liveUpdate({ color: e.target.value }));
      panel.querySelector('#ed-color').addEventListener('change', e => liveUpdate({ color: e.target.value }, true));
      panel.querySelector('#ed-font-family').addEventListener('change', e => liveUpdate({ fontFamily: e.target.value }, true));
      panel.querySelector('#ed-lw').addEventListener('input', e => {
        const v = parseInt(e.target.value, 10);
        panel.querySelector('#ed-lw-val').textContent = v;
        liveUpdate({ lineWidth: v });
      });
      panel.querySelector('#ed-lw').addEventListener('change', e => liveUpdate({ lineWidth: parseInt(e.target.value, 10) }, true));
      panel.querySelector('#ed-fs').addEventListener('input', e => {
        const v = parseInt(e.target.value, 10);
        panel.querySelector('#ed-fs-val').textContent = v;
        liveUpdate({ fontSize: v });
      });
      panel.querySelector('#ed-fs').addEventListener('change', e => liveUpdate({ fontSize: parseInt(e.target.value, 10) }, true));
      panel.querySelector('#ed-op').addEventListener('input', e => {
        const v = parseInt(e.target.value, 10);
        panel.querySelector('#ed-op-val').textContent = `${v}%`;
        liveUpdate({ opacity: v / 100 });
      });
      panel.querySelector('#ed-op').addEventListener('change', e => liveUpdate({ opacity: parseInt(e.target.value, 10) / 100 }, true));
      panel.querySelector('#ed-text-input').addEventListener('input', e => {
        if (!controller) return;
        controller.state.textDraft = e.target.value;
        if (controller.getSelected()?.type === 'text') controller.updateSelected({ text: e.target.value });
      });
      panel.querySelector('#ed-bold').addEventListener('change', e => liveUpdate({ bold: e.target.checked }, true));
      panel.querySelector('#ed-fill').addEventListener('change', e => liveUpdate({ fill: e.target.checked, fillShape: e.target.checked }, true));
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
     6. WATERMARK PDF (Live Simultaneous Preview + Multiple Layers)
     ---------------------------------------------------------------------- */
  function mountWatermarkPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null, pdfDoc = null, currentPage = 1, totalPages = 0;
    let basePageW = 595, basePageH = 842; // PDF points for 1:1 font scaling
    const imgCache = new Map();

    const makeTextLayer = (idx = 1) => ({
      id: crypto.randomUUID(),
      visible: true,
      kind: 'text',
      text: idx === 1 ? 'Watermark' : `Layer ${idx}`,
      fontFamily: 'Helvetica',
      bold: true,
      fontSize: 48,
      color: '#ef4444',
      opacity: 0.28,
      rotation: -45,
      layout: 'center',
      posX: 0.5,
      posY: 0.5,
      pageRange: 'all',
      imageFile: null,
      imageDataUrl: null,
      imageScale: 0.35
    });

    const makeImageLayer = () => ({
      id: crypto.randomUUID(),
      visible: true,
      kind: 'image',
      text: '',
      fontFamily: 'Helvetica',
      bold: true,
      fontSize: 48,
      color: '#ef4444',
      opacity: 0.35,
      rotation: 0,
      layout: 'center',
      posX: 0.5,
      posY: 0.5,
      pageRange: 'all',
      imageFile: null,
      imageDataUrl: null,
      imageScale: 0.32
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
      const fitScale = Math.min(1.25, 580 / Math.max(1, ptVp.width));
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

    const renderLayerList = () => {
      const box = panel.querySelector('#wm-layers-list');
      if (!box) return;
      box.innerHTML = '';
      layers.forEach((l, idx) => {
        const row = document.createElement('div');
        row.className = `layer-row ${l.id === selectedId ? 'active' : ''} ${!l.visible ? 'is-hidden' : ''}`;
        const label = l.kind === 'image' ? `🖼  ${l.imageFile ? l.imageFile.name : `Logo #${idx + 1}`}` : `T  ${(l.text || '(empty)').slice(0, 20)}`;
        row.innerHTML = `
          <span class="layer-swatch" style="background:${l.kind === 'image' ? '#2563eb' : escapeHtml(l.color)};"></span>
          <span class="layer-name" title="${escapeHtml(label)}">${escapeHtml(label)}</span>
          <div class="layer-btns">
            <button type="button" class="layer-icon-btn" data-a="vis">${l.visible ? '👁' : '◌'}</button>
            <button type="button" class="layer-icon-btn danger" data-a="del" ${layers.length <= 1 ? 'disabled' : ''}>✕</button>
          </div>
        `;
        row.addEventListener('click', (e) => {
          if (e.target.closest('button')) return;
          selectedId = l.id;
          syncPanelToLayer();
          renderLayerList();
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
    };

    const syncPanelToLayer = () => {
      const l = getSelected();
      if (!l) return;
      panel.querySelectorAll('[data-wmk]').forEach(b => b.classList.toggle('active', b.dataset.wmk === l.kind));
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

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') return showToast('PDF only.', 'warning');
      sourceFile = file;
      pdfDoc?.destroy?.();
      pdfDoc = await pdf.loadPdfJsDoc(file);
      totalPages = pdfDoc.numPages;
      currentPage = 1;

      main.innerHTML = `
        <div class="editor-shell">
          <div class="file-pill-bar" style="margin-bottom:0;">
            <strong>${escapeHtml(file.name)} · ${totalPages}p</strong>
            <button type="button" class="btn btn-secondary btn-xs" id="wm-ch">Change</button>
          </div>
          <div class="editor-stage-wrap" style="min-height:420px;">
            <div class="editor-canvas-stack" id="wm-stack">
              <canvas id="wm-base-canvas"></canvas>
              <canvas id="wm-overlay-canvas" style="position:absolute;inset:0;cursor:move;touch-action:none;"></canvas>
            </div>
          </div>
          <div class="editor-pager">
            <div class="toolbar-group">
              <button type="button" class="btn btn-secondary btn-xs" id="wm-prev">← Prev</button>
              <span id="wm-page-label" style="font-size:0.84rem;font-weight:700;padding:0 6px;">1 / ${totalPages}</span>
              <button type="button" class="btn btn-secondary btn-xs" id="wm-next">Next →</button>
            </div>
            <span style="font-size:0.76rem;color:var(--text-tertiary);">Drag preview to position layer</span>
          </div>
        </div>
      `;

      // Drag directly on preview canvas to move selected watermark smoothly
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
      main.querySelector('#wm-ch').addEventListener('click', () => { sourceFile = null; pdfDoc?.destroy?.(); pdfDoc = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#wm-run').disabled = true; });
      panel.querySelector('#wm-run').disabled = false;
      await renderPage(0);
    };

    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF', desc: 'Live multi-layer text & logo watermarks', accept: '.pdf', id: 'wm-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <h3 class="panel-title">
        <span>Layers</span>
        <div class="toolbar-group">
          <button type="button" class="btn btn-secondary btn-xs" id="wm-add-text">+ Text</button>
          <button type="button" class="btn btn-secondary btn-xs" id="wm-add-img">+ Logo</button>
        </div>
      </h3>
      <div class="layers-list" id="wm-layers-list" style="margin-bottom:13px;"></div>
      <div class="seg-group" style="margin-bottom:11px;">
        <button type="button" class="seg-btn active" data-wmk="text">Text</button>
        <button type="button" class="seg-btn" data-wmk="image">Logo</button>
      </div>
      <div id="wm-t">
        <div class="field"><input type="text" class="input" id="wm-text" placeholder="Watermark text…"></div>
        <div class="row-2">
          <div class="field"><label class="field-label">Font</label>
            <select class="select" id="wm-font"><option value="Helvetica">Sans</option><option value="TimesRoman">Serif</option><option value="Courier">Mono</option></select>
          </div>
          <div class="field"><label class="field-label">Color</label><input type="color" class="input" id="wm-col" value="#ef4444" style="padding:3px;height:38px;"></div>
        </div>
        <div class="row-2">
          <div class="field"><label class="field-label">Size <span class="range-value" id="wm-fs-v">48</span></label><input type="range" class="range" id="wm-fs" min="12" max="120" value="48"></div>
          <div class="field" style="padding-top:20px;"><label class="checkbox-row"><input type="checkbox" id="wm-bold" checked><span>Bold</span></label></div>
        </div>
      </div>
      <div id="wm-i" class="hidden">
        <div class="field"><input type="file" class="input" id="wm-img-file" accept="image/*"></div>
        <div class="field"><label class="field-label">Scale <span class="range-value" id="wm-sc-v">35%</span></label><input type="range" class="range" id="wm-sc" min="10" max="90" value="35"></div>
      </div>
      <div class="row-2">
        <div class="field"><label class="field-label">Opacity <span class="range-value" id="wm-op-v">28%</span></label><input type="range" class="range" id="wm-op" min="5" max="100" value="28"></div>
        <div class="field"><label class="field-label">Angle <span class="range-value" id="wm-ang-v">-45°</span></label><input type="range" class="range" id="wm-ang" min="-90" max="90" value="-45"></div>
      </div>
      <div class="row-2">
        <div class="field"><label class="field-label">Position</label>
          <select class="select" id="wm-layout">
            <option value="center">Center</option>
            <option value="tile">Tiled</option>
            <option value="custom">Custom (Drag)</option>
            <option value="top-left">Top Left</option>
            <option value="top-right">Top Right</option>
            <option value="bottom-left">Bottom Left</option>
            <option value="bottom-right">Bottom Right</option>
          </select>
        </div>
        <div class="field"><label class="field-label">Pages</label><input class="input" id="wm-pages" value="all"></div>
      </div>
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

    panel.querySelectorAll('[data-wmk]').forEach(b => b.addEventListener('click', () => {
      const l = getSelected(); if (!l) return;
      l.kind = b.dataset.wmk;
      syncPanelToLayer(); renderLayerList(); drawLiveOverlay();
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
      if (!sourceFile) return;
      const btn = panel.querySelector('#wm-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const blob = await pdf.addWatermark(sourceFile, { layers }, (c, t, m) => tracker.update(c, t, m));
        tracker.done('Done'); setTimeout(() => tracker.remove(), 650);
        ui.renderResultsCenter(results, { headline: 'Watermarked PDF', defaultSuffix: '_watermarked', outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size, note: `${layers.filter(l => l.visible).length} layer${layers.filter(l => l.visible).length > 1 ? 's' : ''}` }], onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    renderLayerList();
    syncPanelToLayer();
    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
    return () => pdfDoc?.destroy?.();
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
    let sourceFile = null, pdfDoc = null, currentPage = 1, totalPages = 0;
    let action = 'crop', pageMode = 'all';
    let pageWpt = 595.28, pageHpt = 841.89;
    // Normalized crop box [0..1] in display coordinates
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
        dimEl.textContent = action === 'crop' ? `Keep: ${kw} × ${kh} pt` : `Original: ${Math.round(pageWpt)} × ${Math.round(pageHpt)} pt`;
      }
    };

    const drawCropOverlay = () => {
      const ov = main.querySelector('#cr-overlay-canvas');
      if (!ov) return;
      const ctx = ov.getContext('2d');
      const w = ov.width, h = ov.height;
      ctx.clearRect(0, 0, w, h);

      // Check whether currentPage is affected by selected page mode
      const targetStr = resolvePageRangeString();
      const targets = new Set(parsePageRanges(targetStr, Math.max(1, totalPages)));
      const isAffected = targets.has(currentPage - 1);

      const statusBadge = main.querySelector('#cr-page-status');
      if (statusBadge) {
        statusBadge.textContent = isAffected ? 'Will be modified' : 'Unchanged (not in selection)';
        statusBadge.className = `savings-badge ${isAffected ? '' : 'warn'}`;
      }

      if (action !== 'crop') return;

      const x = crop.left * w;
      const y = crop.top * h;
      const cw = (1 - crop.left - crop.right) * w;
      const ch = (1 - crop.top - crop.bottom) * h;

      // Darken excluded margins outside crop box
      ctx.save();
      ctx.fillStyle = isAffected ? 'rgba(11, 18, 32, 0.52)' : 'rgba(100, 116, 139, 0.28)';
      ctx.fillRect(0, 0, w, y);
      ctx.fillRect(0, y + ch, w, h - (y + ch));
      ctx.fillRect(0, y, x, ch);
      ctx.fillRect(x + cw, y, w - (x + cw), ch);

      // Rule-of-thirds grid inside crop box
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = 1;
      for (let i = 1; i <= 2; i++) {
        ctx.beginPath(); ctx.moveTo(x + (cw * i) / 3, y); ctx.lineTo(x + (cw * i) / 3, y + ch); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x, y + (ch * i) / 3); ctx.lineTo(x + cw, y + (ch * i) / 3); ctx.stroke();
      }

      // Crisp border
      ctx.strokeStyle = isAffected ? '#2563eb' : '#94a3b8';
      ctx.lineWidth = 2.2;
      ctx.strokeRect(x, y, cw, ch);

      // 8 draggable handles (4 corners + 4 mid-edges)
      const handles = [
        [x, y], [x + cw / 2, y], [x + cw, y],
        [x + cw, y + ch / 2], [x + cw, y + ch],
        [x + cw / 2, y + ch], [x, y + ch], [x, y + ch / 2]
      ];
      handles.forEach(([hx, hy]) => {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = isAffected ? '#2563eb' : '#64748b';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(hx, hy, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
      ctx.restore();
    };

    const resolvePageRangeString = () => {
      if (pageMode === 'current') return String(currentPage);
      if (pageMode === 'odd') return 'odd';
      if (pageMode === 'even') return 'even';
      if (pageMode === 'custom') return panel.querySelector('#cr-custom-pages').value.trim() || 'all';
      return 'all';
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
      const fitScale = Math.min(1.25, 580 / Math.max(1, ptVp.width));
      const vp = page.getViewport({ scale: fitScale });
      baseCanvas.width = ovCanvas.width = Math.round(vp.width);
      baseCanvas.height = ovCanvas.height = Math.round(vp.height);

      const bctx = baseCanvas.getContext('2d');
      bctx.fillStyle = '#FFFFFF';
      bctx.fillRect(0, 0, baseCanvas.width, baseCanvas.height);
      await page.render({ canvasContext: bctx, viewport: vp }).promise;

      main.querySelector('#cr-page-label').textContent = `${currentPage} / ${totalPages}`;
      const curOpt = panel.querySelector('#cr-page-mode option[value="current"]');
      if (curOpt) curOpt.textContent = `Current page (${currentPage})`;
      syncInputsFromCrop();
      drawCropOverlay();

      if (stack && dir !== 0) {
        stack.classList.remove('page-anim-next', 'page-anim-prev');
        void stack.offsetWidth;
        stack.classList.add(dir > 0 ? 'page-anim-next' : 'page-anim-prev');
      }
    };

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') return showToast('PDF only.', 'warning');
      sourceFile = file;
      pdfDoc?.destroy?.();
      pdfDoc = await pdf.loadPdfJsDoc(file);
      totalPages = pdfDoc.numPages;
      currentPage = 1;
      crop = { left: 0.05, top: 0.05, right: 0.05, bottom: 0.05 };

      main.innerHTML = `
        <div class="editor-shell">
          <div class="file-pill-bar" style="margin-bottom:0;">
            <div class="toolbar-group">
              <strong>${escapeHtml(file.name)} · ${totalPages}p</strong>
              <span class="savings-badge" id="cr-page-status">Will be modified</span>
            </div>
            <div class="toolbar-group">
              <button type="button" class="btn btn-secondary btn-xs" id="cr-reset">Reset Crop</button>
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
              <button type="button" class="btn btn-secondary btn-xs" id="cr-prev">← Prev</button>
              <span id="cr-page-label" style="font-size:0.84rem;font-weight:700;padding:0 6px;">1 / ${totalPages}</span>
              <button type="button" class="btn btn-secondary btn-xs" id="cr-next">Next →</button>
            </div>
            <span id="cr-dim-label" style="font-family:var(--font-mono);font-size:0.78rem;color:var(--text-secondary);"></span>
          </div>
        </div>
      `;

      // Interactive drag-to-crop on overlay canvas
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
        if (nearL && nearT) return 'nw';
        if (nearR && nearT) return 'ne';
        if (nearR && nearB) return 'se';
        if (nearL && nearB) return 'sw';
        if (nearT && p.x > l && p.x < r) return 'n';
        if (nearB && p.x > l && p.x < r) return 's';
        if (nearL && p.y > t && p.y < b) return 'w';
        if (nearR && p.y > t && p.y < b) return 'e';
        if (p.x > l && p.x < r && p.y > t && p.y < b) return 'move';
        return null;
      };

      const cursorMap = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', move: 'move' };

      const onDown = (e) => {
        if (action !== 'crop') return;
        const p = getPos(e);
        const hdl = detectHandle(p);
        if (!hdl) return;
        e.preventDefault();
        dragHandle = hdl; startPos = p; origCrop = { ...crop };
      };
      const onMove = (e) => {
        const p = getPos(e);
        if (!dragHandle) {
          const hdl = detectHandle(p);
          ov.style.cursor = hdl ? cursorMap[hdl] : 'default';
          return;
        }
        e.preventDefault();
        const dx = p.x - startPos.x, dy = p.y - startPos.y;
        const minBox = 0.1;
        if (dragHandle === 'move') {
          const bw = 1 - origCrop.left - origCrop.right;
          const bh = 1 - origCrop.top - origCrop.bottom;
          const nl = Math.max(0, Math.min(1 - bw, origCrop.left + dx));
          const nt = Math.max(0, Math.min(1 - bh, origCrop.top + dy));
          crop.left = nl; crop.right = 1 - nl - bw;
          crop.top = nt; crop.bottom = 1 - nt - bh;
        } else {
          if (dragHandle.includes('w')) crop.left = Math.max(0, Math.min(1 - origCrop.right - minBox, origCrop.left + dx));
          if (dragHandle.includes('e')) crop.right = Math.max(0, Math.min(1 - origCrop.left - minBox, origCrop.right - dx));
          if (dragHandle.includes('n')) crop.top = Math.max(0, Math.min(1 - origCrop.bottom - minBox, origCrop.top + dy));
          if (dragHandle.includes('s')) crop.bottom = Math.max(0, Math.min(1 - origCrop.top - minBox, origCrop.bottom - dy));
        }
        syncInputsFromCrop();
        drawCropOverlay();
      };
      const onUp = () => { dragHandle = null; };

      ov.addEventListener('mousedown', onDown);
      global.addEventListener('mousemove', onMove);
      global.addEventListener('mouseup', onUp);
      ov.addEventListener('touchstart', onDown, { passive: false });
      ov.addEventListener('touchmove', onMove, { passive: false });
      ov.addEventListener('touchend', onUp);

      main.querySelector('#cr-prev').addEventListener('click', () => { if (currentPage > 1) { currentPage--; renderPage(-1); } });
      main.querySelector('#cr-next').addEventListener('click', () => { if (currentPage < totalPages) { currentPage++; renderPage(1); } });
      main.querySelector('#cr-reset').addEventListener('click', () => { crop = { left: 0, top: 0, right: 0, bottom: 0 }; syncInputsFromCrop(); drawCropOverlay(); });
      main.querySelector('#cr-ch').addEventListener('click', () => { sourceFile = null; pdfDoc?.destroy?.(); pdfDoc = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#cr-run').disabled = true; });
      panel.querySelector('#cr-run').disabled = false;
      await renderPage(0);
    };

    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF to crop', desc: 'Visual interactive crop & paper resize', accept: '.pdf', id: 'cr-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <h3 class="panel-title">Crop &amp; Resize</h3>
      <div class="seg-group" style="margin-bottom:13px;">
        <button type="button" class="seg-btn active" data-cra="crop">Crop Box</button>
        <button type="button" class="seg-btn" data-cra="resize">Paper Size</button>
      </div>
      <div id="cr-c">
        <div class="row-2">
          <div class="field"><label class="field-label">Top (pt)</label><input type="number" class="input" id="cr-top" min="0" value="42"></div>
          <div class="field"><label class="field-label">Bottom (pt)</label><input type="number" class="input" id="cr-bot" min="0" value="42"></div>
          <div class="field"><label class="field-label">Left (pt)</label><input type="number" class="input" id="cr-left" min="0" value="30"></div>
          <div class="field"><label class="field-label">Right (pt)</label><input type="number" class="input" id="cr-right" min="0" value="30"></div>
        </div>
      </div>
      <div id="cr-r" class="hidden">
        <div class="field"><label class="field-label">Size</label><select class="select" id="cr-size"><option value="a4">A4</option><option value="letter">US Letter</option><option value="legal">Legal</option><option value="a3">A3</option><option value="a5">A5</option></select></div>
        <div class="field"><label class="field-label">Orientation</label><select class="select" id="cr-orient"><option value="auto">Auto</option><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></div>
      </div>
      <div class="divider"></div>
      <div class="field">
        <label class="field-label">Pages</label>
        <select class="select" id="cr-page-mode">
          <option value="all" selected>All pages</option>
          <option value="current">Current page (1)</option>
          <option value="odd">Odd pages (1, 3, 5…)</option>
          <option value="even">Even pages (2, 4, 6…)</option>
          <option value="custom">Custom</option>
        </select>
      </div>
      <div id="cr-custom-wrap" class="field hidden">
        <input type="text" class="input" id="cr-custom-pages" placeholder="e.g. 2, 4-6">
      </div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="cr-run" disabled>Apply Crop</button>
    `;

    panel.querySelectorAll('[data-cra]').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('[data-cra]').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      action = b.dataset.cra;
      panel.querySelector('#cr-c').classList.toggle('hidden', action !== 'crop');
      panel.querySelector('#cr-r').classList.toggle('hidden', action !== 'resize');
      panel.querySelector('#cr-run').textContent = action === 'crop' ? 'Apply Crop' : 'Apply Paper Size';
      syncInputsFromCrop();
      drawCropOverlay();
    }));

    ['#cr-top', '#cr-bot', '#cr-left', '#cr-right'].forEach(sel => {
      panel.querySelector(sel).addEventListener('input', () => {
        crop.top = (parseFloat(panel.querySelector('#cr-top').value) || 0) / Math.max(1, pageHpt);
        crop.bottom = (parseFloat(panel.querySelector('#cr-bot').value) || 0) / Math.max(1, pageHpt);
        crop.left = (parseFloat(panel.querySelector('#cr-left').value) || 0) / Math.max(1, pageWpt);
        crop.right = (parseFloat(panel.querySelector('#cr-right').value) || 0) / Math.max(1, pageWpt);
        clampCrop();
        drawCropOverlay();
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
      if (pageMode === 'custom' && !parsePageRanges(pageRange, totalPages).length) {
        return showToast('Enter valid page numbers (e.g. 2, 4-6).', 'warning');
      }
      const btn = panel.querySelector('#cr-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const blob = await pdf.cropAndResizePdf(sourceFile, {
          action,
          pageSize: panel.querySelector('#cr-size').value,
          orientation: panel.querySelector('#cr-orient').value,
          cropTop: Math.round(crop.top * pageHpt),
          cropBottom: Math.round(crop.bottom * pageHpt),
          cropLeft: Math.round(crop.left * pageWpt),
          cropRight: Math.round(crop.right * pageWpt),
          pageRange
        }, (c, t, m) => tracker.update(c, t, m));
        tracker.done('Done'); setTimeout(() => tracker.remove(), 650);
        const affectedCnt = parsePageRanges(pageRange, totalPages).length;
        ui.renderResultsCenter(results, {
          headline: action === 'crop' ? 'Cropped PDF' : 'Resized PDF',
          defaultSuffix: action === 'crop' ? '_cropped' : '_resized',
          outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size, note: `${affectedCnt} of ${totalPages}p modified` }],
          onChainTool
        });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
    return () => pdfDoc?.destroy?.();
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
