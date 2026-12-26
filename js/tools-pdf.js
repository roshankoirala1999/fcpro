/* ==========================================================================
   FileCraft Pro — PDF Tool Workspaces
   Merge, Split, Organize/Rotate, Extract/Remove, Compress, Repair/Flatten,
   Edit & Annotate Studio, Sign PDF, Watermark, Page Numbers, Crop/Resize,
   Metadata & Privacy, PDF to Images, PDF to Word, PDF to Text/MD/JSON/CSV.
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
      grid: root.querySelector('#ws-grid'),
      main: root.querySelector('#ws-main'),
      panel: root.querySelector('#ws-panel'),
      progress: root.querySelector('#ws-progress'),
      results: root.querySelector('#ws-results')
    };
  }

  function makeSingleCol(root) {
    root.innerHTML = `
      <div class="workspace-layout single-col">
        <div class="ws-main-card" id="ws-main"></div>
      </div>
      <div id="ws-progress"></div>
      <div id="ws-results"></div>
    `;
    return {
      main: root.querySelector('#ws-main'),
      progress: root.querySelector('#ws-progress'),
      results: root.querySelector('#ws-results')
    };
  }

  /* ----------------------------------------------------------------------
     1. MERGE PDF & IMAGES TO PDF (shared rich multi-file uploader + Sortable)
     ---------------------------------------------------------------------- */
  function mountMergeOrImagesToPdf(root, { isImagesMode = false, initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let items = []; // { id, file, type, rotation, pageCount, thumbUrl }
    let sortable = null;

    const addFiles = async (files) => {
      for (const f of files) {
        const t = detectFileType(f);
        if (isImagesMode && !isImageType(t)) {
          showToast(`Skipped ${f.name} (images only).`, 'warning');
          continue;
        }
        if (!isImagesMode && t !== 'pdf' && !isImageType(t)) {
          showToast(`Skipped unsupported file: ${f.name}`, 'warning');
          continue;
        }
        const entry = { id: crypto.randomUUID(), file: f, type: t, rotation: 0, pageCount: null, thumbDataUrl: null };
        items.push(entry);
        // Generate thumbnail asynchronously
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
          title: isImagesMode ? 'Drop images to build your PDF' : 'Drop PDFs & images to merge',
          desc: isImagesMode ? 'JPG, PNG, WEBP, GIF, BMP, SVG — reorder freely before converting' : 'Combine PDF documents and photos in any order (drag & drop supported)',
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
            <strong style="font-size:0.95rem;">${items.length} file${items.length > 1 ? 's' : ''}</strong>
            <span class="fmt-chip">${totalPages}+ page${totalPages > 1 ? 's' : ''}</span>
            <span style="font-size:0.8rem;color:var(--text-tertiary);">Drag cards to reorder</span>
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-secondary btn-xs" id="m-sort-az">Sort A–Z</button>
            <button type="button" class="btn btn-secondary btn-xs" id="m-reverse">Reverse</button>
            <button type="button" class="btn btn-danger btn-xs" id="m-clear">Clear All</button>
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
            ${thumbSrc
              ? `<img src="${thumbSrc}" alt="${escapeHtml(it.file.name)}" style="transform:rotate(${it.rotation}deg);">`
              : `<div class="spinner dark"></div>`}
          </div>
          <div class="file-card-body">
            <div class="file-card-name" title="${escapeHtml(it.file.name)}">${escapeHtml(it.file.name)}</div>
            <div class="file-card-meta">${it.type.toUpperCase()} · ${formatBytes(it.file.size)}${it.pageCount ? ` · ${it.pageCount}p` : ''}</div>
            <div class="file-card-actions">
              <button type="button" class="btn btn-secondary btn-xs" data-act="rot" title="Rotate 90°">↻</button>
              <button type="button" class="btn btn-secondary btn-xs" data-act="prev" title="Preview">View</button>
              <button type="button" class="btn btn-danger btn-xs" data-act="del" title="Remove">✕</button>
            </div>
          </div>
        `;
        card.querySelector('[data-act="rot"]').addEventListener('click', (e) => {
          e.stopPropagation();
          it.rotation = (it.rotation + 90) % 360;
          renderItems();
        });
        card.querySelector('[data-act="prev"]').addEventListener('click', (e) => {
          e.stopPropagation();
          ui.openPreviewModal(it.file, it.file.name, it.type);
        });
        card.querySelector('[data-act="del"]').addEventListener('click', (e) => {
          e.stopPropagation();
          items = items.filter(x => x.id !== it.id);
          renderItems();
          updateButton();
        });
        gridEl.appendChild(card);
      });

      if (global.Sortable) {
        sortable = new global.Sortable(gridEl, {
          animation: 150,
          ghostClass: 'sortable-ghost',
          onEnd: () => {
            const ids = [...gridEl.children].map(el => el.dataset.id);
            items.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
            [...gridEl.children].forEach((el, i) => {
              const badge = el.querySelector('.file-card-order');
              if (badge) badge.textContent = i + 1;
            });
          }
        });
      }

      ui.renderDropZone(main.querySelector('#merge-add-more'), {
        title: 'Add more files',
        desc: 'Drop or click to append',
        accept: isImagesMode ? '.jpg,.jpeg,.png,.webp,.gif,.bmp,.svg,.ico' : '.pdf,.jpg,.jpeg,.png,.webp,.gif,.bmp,.svg',
        multiple: true,
        compact: true,
        id: 'merge-add-input'
      }, addFiles);

      main.querySelector('#m-sort-az').addEventListener('click', () => {
        items.sort((a, b) => a.file.name.localeCompare(b.file.name, undefined, { numeric: true }));
        renderItems();
      });
      main.querySelector('#m-reverse').addEventListener('click', () => {
        items.reverse();
        renderItems();
      });
      main.querySelector('#m-clear').addEventListener('click', () => {
        items = [];
        results.innerHTML = '';
        renderItems();
        updateButton();
      });
    };

    panel.innerHTML = `
      <h3 class="panel-title">${isImagesMode ? 'PDF Layout Options' : 'Merge Options'}</h3>
      <div class="field">
        <label class="field-label">Page Size</label>
        <select class="select" id="m-size">
          <option value="fit" ${!isImagesMode ? 'selected' : ''}>Original / Fit to Content</option>
          <option value="a4" ${isImagesMode ? 'selected' : ''}>A4 (210 × 297 mm)</option>
          <option value="letter">US Letter (8.5 × 11 in)</option>
          <option value="legal">Legal</option>
          <option value="a3">A3</option>
          <option value="a5">A5</option>
        </select>
      </div>
      <div class="field">
        <label class="field-label">Orientation</label>
        <select class="select" id="m-orient">
          <option value="auto" selected>Auto-match each page</option>
          <option value="portrait">Portrait</option>
          <option value="landscape">Landscape</option>
        </select>
      </div>
      <div class="field">
        <label class="field-label"><span>Margin</span><span class="range-value" id="m-margin-val">${isImagesMode ? 24 : 0} pt</span></label>
        <input type="range" class="range" id="m-margin" min="0" max="72" step="4" value="${isImagesMode ? 24 : 0}">
      </div>
      <div class="field">
        <label class="field-label"><span>Image Quality</span><span class="range-value" id="m-qual-val">92%</span></label>
        <input type="range" class="range" id="m-qual" min="40" max="100" value="92">
      </div>
      <label class="checkbox-row">
        <input type="checkbox" id="m-strip-meta">
        <span>Strip document metadata for privacy</span>
      </label>
      <div class="divider"></div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="m-run" disabled>
        ${isImagesMode ? 'Create PDF' : 'Merge PDF'}
      </button>
    `;

    const runBtn = panel.querySelector('#m-run');
    const updateButton = () => {
      runBtn.disabled = items.length === 0;
    };

    panel.querySelector('#m-margin').addEventListener('input', e => {
      panel.querySelector('#m-margin-val').textContent = `${e.target.value} pt`;
    });
    panel.querySelector('#m-qual').addEventListener('input', e => {
      panel.querySelector('#m-qual-val').textContent = `${e.target.value}%`;
    });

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
        tracker.done('Done!');
        setTimeout(() => tracker.remove(), 900);
        const origSum = items.reduce((s, x) => s + x.file.size, 0);
        ui.renderResultsCenter(results, {
          headline: isImagesMode ? 'PDF Created from Images' : 'PDFs Merged Successfully',
          outputs: [{
            originalName: isImagesMode ? (items.length === 1 ? items[0].file.name : 'images_bundle.pdf') : 'merged_document.pdf',
            ext: 'pdf',
            blob,
            originalSize: origSum,
            note: `${items.length} file${items.length > 1 ? 's' : ''} combined`
          }],
          zipName: 'merged_pdf.zip',
          onChainTool
        });
      } catch (err) {
        tracker.remove();
        showToast(err.message, 'error');
      } finally {
        updateButton();
      }
    });

    renderItems();
    if (initialFiles.length) addFiles(initialFiles);
    return () => sortable?.destroy?.();
  }

  /* ----------------------------------------------------------------------
     2. ORGANIZE, ROTATE & EXTRACT/REMOVE PAGES
     ---------------------------------------------------------------------- */
  function mountPageOrganizer(root, { mode = 'organize', initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null;
    let pdfDoc = null;
    let pages = []; // { uid, sourceIndex (null=blank), rotationDelta, baseRotation, selected, thumbDataUrl }
    let history = createHistoryStack(40);
    let sortable = null;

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

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') {
        showToast('Please select a PDF file.', 'warning');
        return;
      }
      sourceFile = file;
      main.innerHTML = '<div style="display:flex;flex-direction:column;align-items:center;padding:60px 20px;gap:12px;"><div class="spinner dark" style="width:32px;height:32px;border-width:3px;"></div><p style="color:var(--text-secondary);">Rendering page thumbnails…</p></div>';
      try {
        pdfDoc = await pdf.loadPdfJsDoc(file);
        pages = [];
        for (let i = 0; i < pdfDoc.numPages; i++) {
          const p = await pdfDoc.getPage(i + 1);
          pages.push({
            uid: crypto.randomUUID(),
            sourceIndex: i,
            rotationDelta: 0,
            baseRotation: p.rotate || 0,
            selected: mode === 'extract' ? false : false,
            removed: false,
            thumbDataUrl: null
          });
        }
        history.reset(pages.map(p => ({ uid: p.uid, sourceIndex: p.sourceIndex, rotationDelta: 0, baseRotation: p.baseRotation, selected: false, removed: false })));
        renderGrid();
        updateUndoBtns();
        panel.querySelector('#org-run').disabled = false;

        // Lazy progressive thumbnail rendering so UI stays silky smooth
        for (let i = 0; i < pages.length; i++) {
          const pg = pages[i];
          const { canvas } = await pdf.renderPdfPageToCanvas(pdfDoc, pg.sourceIndex + 1, { scale: 0.42 });
          pg.thumbDataUrl = canvas.toDataURL('image/jpeg', 0.72);
          const box = main.querySelector(`[data-uid="${pg.uid}"] .page-thumb-box`);
          if (box) {
            box.innerHTML = `<img src="${pg.thumbDataUrl}" alt="Page ${pg.sourceIndex + 1}" style="max-width:96%;max-height:96%;object-fit:contain;transform:rotate(${pg.rotationDelta}deg);transition:transform 200ms var(--ease-out);">`;
          }
          if (i % 4 === 3) await yieldToUI();
        }
      } catch (err) {
        showToast(err.message, 'error');
        renderEmpty();
      }
    };

    const renderEmpty = () => {
      ui.renderDropZone(main, {
        title: mode === 'extract' ? 'Drop a PDF to extract or remove pages' : 'Drop a PDF to rotate, reorder & organize',
        desc: 'Click individual pages to rotate, duplicate, drag to reorder, insert blank pages, or delete',
        accept: '.pdf',
        multiple: false,
        id: 'org-drop'
      }, files => loadFile(files[0]));
    };

    const renderGrid = () => {
      if (!sourceFile) { renderEmpty(); return; }
      const activeCount = pages.filter(p => !p.removed).length;
      const selCount = pages.filter(p => p.selected).length;

      main.innerHTML = `
        <div class="toolbar-strip">
          <div class="toolbar-group">
            <strong style="font-size:0.95rem;">${escapeHtml(sourceFile.name)}</strong>
            <span class="fmt-chip">${activeCount} active / ${pages.length} total</span>
            ${selCount ? `<span class="savings-badge">${selCount} selected</span>` : ''}
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-secondary btn-xs" id="org-sel-all">All</button>
            <button type="button" class="btn btn-secondary btn-xs" id="org-sel-odd">Odd</button>
            <button type="button" class="btn btn-secondary btn-xs" id="org-sel-even">Even</button>
            <button type="button" class="btn btn-secondary btn-xs" id="org-sel-inv">Invert</button>
            <button type="button" class="btn btn-secondary btn-xs" id="org-sel-none">None</button>
            <button type="button" class="btn btn-secondary btn-xs" id="org-change-file">Change File</button>
          </div>
        </div>
        <div class="pages-grid" id="org-grid"></div>
      `;

      const gridEl = main.querySelector('#org-grid');
      pages.forEach((p, idx) => {
        const card = document.createElement('div');
        card.className = `page-card ${p.selected ? 'selected' : ''} ${p.removed ? 'removed' : ''}`;
        card.dataset.uid = p.uid;
        const rotLabel = p.rotationDelta ? `${pdf.normalizeAngle(p.rotationDelta)}°` : '';
        card.innerHTML = `
          <div class="page-check" title="Select page">✓</div>
          <div class="page-thumb-box">
            ${p.sourceIndex === null
              ? `<div style="color:var(--text-tertiary);font-size:0.78rem;font-weight:600;">BLANK PAGE</div>`
              : p.thumbDataUrl
                ? `<img src="${p.thumbDataUrl}" alt="Page ${p.sourceIndex + 1}" style="max-width:96%;max-height:96%;object-fit:contain;transform:rotate(${p.rotationDelta}deg);transition:transform 200ms var(--ease-out);">`
                : `<div class="spinner dark"></div>`}
          </div>
          <div class="page-label-row">
            <span>${p.sourceIndex === null ? `Blank (#${idx + 1})` : `Page ${p.sourceIndex + 1}`}</span>
            ${rotLabel ? `<span class="page-rot-badge">${rotLabel}</span>` : ''}
          </div>
          <div class="page-actions">
            <button type="button" class="page-action-btn" data-act="rot-l" title="Rotate Left (-90°)">↺</button>
            <button type="button" class="page-action-btn" data-act="rot-r" title="Rotate Right (+90°)">↻</button>
            <button type="button" class="page-action-btn" data-act="dup" title="Duplicate Page">＋</button>
            <button type="button" class="page-action-btn danger" data-act="del" title="Remove Page">✕</button>
          </div>
        `;

        card.querySelector('.page-check').addEventListener('click', (e) => {
          e.stopPropagation();
          p.selected = !p.selected;
          card.classList.toggle('selected', p.selected);
          renderGridCount();
        });
        card.querySelector('.page-thumb-box').addEventListener('click', () => {
          p.selected = !p.selected;
          card.classList.toggle('selected', p.selected);
          renderGridCount();
        });
        card.querySelector('[data-act="rot-l"]').addEventListener('click', (e) => {
          e.stopPropagation();
          p.rotationDelta = pdf.normalizeAngle(p.rotationDelta - 90);
          pushHistory();
          renderGrid();
        });
        card.querySelector('[data-act="rot-r"]').addEventListener('click', (e) => {
          e.stopPropagation();
          p.rotationDelta = pdf.normalizeAngle(p.rotationDelta + 90);
          pushHistory();
          renderGrid();
        });
        card.querySelector('[data-act="dup"]').addEventListener('click', (e) => {
          e.stopPropagation();
          pages.splice(idx + 1, 0, { ...p, uid: crypto.randomUUID(), selected: false, removed: false });
          pushHistory();
          renderGrid();
        });
        card.querySelector('[data-act="del"]').addEventListener('click', (e) => {
          e.stopPropagation();
          if (mode === 'extract') {
            p.removed = !p.removed;
          } else {
            pages.splice(idx, 1);
          }
          pushHistory();
          renderGrid();
        });
        gridEl.appendChild(card);
      });

      const renderGridCount = () => {
        // lightweight refresh without losing thumbnails
        renderGrid();
      };

      if (global.Sortable) {
        sortable = new global.Sortable(gridEl, {
          animation: 150,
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
      main.querySelector('#org-change-file').addEventListener('click', () => {
        sourceFile = null; pages = []; results.innerHTML = ''; renderEmpty();
        panel.querySelector('#org-run').disabled = true;
      });
    };

    const restoreFromHistory = (snap) => {
      if (!snap) return;
      const thumbMap = new Map(pages.map(p => [p.sourceIndex, p.thumbDataUrl]));
      pages = snap.map(s => ({ ...s, thumbDataUrl: s.sourceIndex !== null ? (thumbMap.get(s.sourceIndex) || null) : null }));
      renderGrid();
      updateUndoBtns();
    };

    panel.innerHTML = `
      <h3 class="panel-title">Page Actions</h3>
      <div class="row-2" style="margin-bottom:10px;">
        <button type="button" class="btn btn-secondary btn-sm" id="org-undo" disabled>↩ Undo</button>
        <button type="button" class="btn btn-secondary btn-sm" id="org-redo" disabled>↪ Redo</button>
      </div>
      <div class="field">
        <label class="field-label">Rotate Selected (or All if none)</label>
        <div class="row-2">
          <button type="button" class="btn btn-secondary btn-sm" id="org-rot-left">↺ Left 90°</button>
          <button type="button" class="btn btn-secondary btn-sm" id="org-rot-right">↻ Right 90°</button>
        </div>
      </div>
      <div class="row-2" style="margin-bottom:12px;">
        <button type="button" class="btn btn-secondary btn-sm" id="org-add-blank">+ Blank Page</button>
        <button type="button" class="btn btn-secondary btn-sm" id="org-reverse">Reverse Order</button>
      </div>
      <div class="field">
        <button type="button" class="btn btn-danger btn-sm btn-block" id="org-del-sel">Remove Selected Pages</button>
      </div>
      ${mode === 'extract' ? `
      <div class="divider"></div>
      <div class="field">
        <label class="field-label">Output Mode</label>
        <select class="select" id="org-extract-mode">
          <option value="keep-unremoved">Keep non-removed pages</option>
          <option value="keep-selected">Extract ONLY selected pages</option>
          <option value="remove-selected">Remove selected pages</option>
        </select>
      </div>` : ''}
      <div class="callout callout-info">
        Original page rotation metadata is preserved accurately — rotating a page always adds cleanly without double-rotating on reopen.
      </div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="org-run" disabled>Save Organized PDF</button>
    `;

    const targets = () => {
      const sel = pages.filter(p => p.selected);
      return sel.length ? sel : pages;
    };

    panel.querySelector('#org-undo').addEventListener('click', () => restoreFromHistory(history.undo()));
    panel.querySelector('#org-redo').addEventListener('click', () => restoreFromHistory(history.redo()));
    panel.querySelector('#org-rot-left').addEventListener('click', () => {
      if (!pages.length) return;
      targets().forEach(p => { p.rotationDelta = pdf.normalizeAngle(p.rotationDelta - 90); });
      pushHistory(); renderGrid();
    });
    panel.querySelector('#org-rot-right').addEventListener('click', () => {
      if (!pages.length) return;
      targets().forEach(p => { p.rotationDelta = pdf.normalizeAngle(p.rotationDelta + 90); });
      pushHistory(); renderGrid();
    });
    panel.querySelector('#org-add-blank').addEventListener('click', () => {
      if (!sourceFile) return;
      pages.push({ uid: crypto.randomUUID(), sourceIndex: null, rotationDelta: 0, baseRotation: 0, selected: false, removed: false, thumbDataUrl: null });
      pushHistory(); renderGrid();
    });
    panel.querySelector('#org-reverse').addEventListener('click', () => {
      if (!pages.length) return;
      pages.reverse();
      pushHistory(); renderGrid();
    });
    panel.querySelector('#org-del-sel').addEventListener('click', () => {
      const sel = pages.filter(p => p.selected);
      if (!sel.length) { showToast('Select one or more pages first.', 'warning'); return; }
      pages = pages.filter(p => !p.selected);
      pushHistory(); renderGrid();
    });

    panel.querySelector('#org-run').addEventListener('click', async () => {
      if (!sourceFile || !pages.length) return;
      let plan = pages;
      if (mode === 'extract') {
        const em = panel.querySelector('#org-extract-mode').value;
        if (em === 'keep-selected') plan = pages.filter(p => p.selected);
        else if (em === 'remove-selected') plan = pages.filter(p => !p.selected);
        else plan = pages.filter(p => !p.removed);
      } else {
        plan = pages.filter(p => !p.removed);
      }
      if (!plan.length) { showToast('No pages left to save!', 'error'); return; }

      const btn = panel.querySelector('#org-run');
      btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const blob = await pdf.rebuildPdfFromPlan(sourceFile, plan, (c, t, m) => tracker.update(c, t, m));
        tracker.done('Saved!');
        setTimeout(() => tracker.remove(), 800);
        ui.renderResultsCenter(results, {
          headline: 'Organized PDF Ready',
          defaultSuffix: '_organized',
          outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size, note: `${plan.length} page${plan.length > 1 ? 's' : ''}` }],
          onChainTool
        });
      } catch (err) {
        tracker.remove();
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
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
    let sourceFile = null;
    let totalPages = 0;

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') { showToast('Please upload a PDF file.', 'warning'); return; }
      sourceFile = file;
      const doc = await pdf.loadPdfJsDoc(file);
      totalPages = doc.numPages;
      main.innerHTML = `
        <div class="toolbar-strip">
          <div>
            <strong>${escapeHtml(file.name)}</strong>
            <div style="font-size:0.8rem;color:var(--text-tertiary);">${totalPages} pages · ${formatBytes(file.size)}</div>
          </div>
          <button type="button" class="btn btn-secondary btn-xs" id="sp-change">Change File</button>
        </div>
        <div class="pages-grid" id="sp-thumbs"></div>
      `;
      main.querySelector('#sp-change').addEventListener('click', () => {
        sourceFile = null; totalPages = 0; results.innerHTML = ''; renderEmpty();
        panel.querySelector('#sp-run').disabled = true;
      });
      panel.querySelector('#sp-run').disabled = false;
      panel.querySelector('#sp-hint').textContent = `Document has ${totalPages} pages. Example: 1-3, 5, 7-${totalPages}`;

      const grid = main.querySelector('#sp-thumbs');
      for (let i = 1; i <= Math.min(totalPages, 40); i++) {
        const card = document.createElement('div');
        card.className = 'page-card';
        card.style.cursor = 'default';
        card.innerHTML = `<div class="page-thumb-box"><div class="spinner dark"></div></div><div class="page-label-row"><span>Page ${i}</span></div>`;
        grid.appendChild(card);
        const { canvas } = await pdf.renderPdfPageToCanvas(doc, i, { scale: 0.36 });
        card.querySelector('.page-thumb-box').innerHTML = `<img src="${canvas.toDataURL('image/jpeg', 0.68)}" style="max-width:96%;max-height:96%;object-fit:contain;">`;
        if (i % 5 === 0) await yieldToUI();
      }
      if (totalPages > 40) {
        const more = document.createElement('div');
        more.className = 'callout callout-info';
        more.style.gridColumn = '1 / -1';
        more.textContent = `Showing first 40 thumbnails out of ${totalPages} pages. Splitting still processes all ${totalPages} pages.`;
        grid.appendChild(more);
      }
      await doc.destroy?.();
    };

    const renderEmpty = () => {
      ui.renderDropZone(main, {
        title: 'Drop a PDF to split',
        desc: 'Split by custom ranges, fixed chunks (every N pages), or burst every page separately',
        accept: '.pdf',
        id: 'sp-drop'
      }, files => loadFile(files[0]));
    };

    panel.innerHTML = `
      <h3 class="panel-title">Split Mode</h3>
      <div class="preset-grid" id="sp-modes">
        <button type="button" class="preset-card active" data-mode="ranges">
          <div><div class="preset-card-title">Custom Ranges</div><div class="preset-card-desc">Separate PDF per range (e.g. 1-3, 5, 7-9)</div></div>
        </button>
        <button type="button" class="preset-card" data-mode="every">
          <div><div class="preset-card-title">Every N Pages</div><div class="preset-card-desc">Equal-sized PDF chunks automatically</div></div>
        </button>
        <button type="button" class="preset-card" data-mode="all">
          <div><div class="preset-card-title">Burst All Pages</div><div class="preset-card-desc">1 PDF file for every single page</div></div>
        </button>
        <button type="button" class="preset-card" data-mode="extract">
          <div><div class="preset-card-title">Merge Ranges into One</div><div class="preset-card-desc">Pull listed pages into a single PDF</div></div>
        </button>
      </div>
      <div id="sp-ranges-wrap" class="field">
        <label class="field-label">Page Ranges</label>
        <input type="text" class="input" id="sp-ranges" placeholder="e.g. 1-2, 4, 6-8" value="1">
        <p class="field-hint" id="sp-hint">Supports odd, even, last, and ranges like 1-3, 5.</p>
      </div>
      <div id="sp-every-wrap" class="field hidden">
        <label class="field-label">Pages per split file</label>
        <input type="number" class="input" id="sp-every" min="1" value="2">
      </div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="sp-run" disabled>Split PDF</button>
    `;

    let splitMode = 'ranges';
    panel.querySelectorAll('#sp-modes .preset-card').forEach(card => {
      card.addEventListener('click', () => {
        panel.querySelectorAll('#sp-modes .preset-card').forEach(c => c.classList.remove('active'));
        card.classList.add('active');
        splitMode = card.dataset.mode;
        panel.querySelector('#sp-ranges-wrap').classList.toggle('hidden', !(splitMode === 'ranges' || splitMode === 'extract'));
        panel.querySelector('#sp-every-wrap').classList.toggle('hidden', splitMode !== 'every');
      });
    });

    panel.querySelector('#sp-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const btn = panel.querySelector('#sp-run');
      btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const rangeStr = panel.querySelector('#sp-ranges').value;
        const parts = await pdf.splitPdf(sourceFile, {
          mode: splitMode,
          ranges: rangeStr,
          everyN: parseInt(panel.querySelector('#sp-every').value, 10) || 1,
          selectedIndices: splitMode === 'extract' ? parsePageRanges(rangeStr, totalPages) : []
        }, (c, t, m) => tracker.update(c, t, m));
        tracker.done(`Created ${parts.length} PDF file${parts.length > 1 ? 's' : ''}!`);
        setTimeout(() => tracker.remove(), 800);
        const stem = getBaseName(sourceFile.name);
        ui.renderResultsCenter(results, {
          headline: `Split into ${parts.length} File${parts.length > 1 ? 's' : ''}`,
          outputs: parts.map(p => ({
            originalName: `${stem}_${p.label}.pdf`,
            ext: 'pdf',
            blob: p.blob,
            note: `${p.pageCount} page${p.pageCount > 1 ? 's' : ''}`
          })),
          zipName: `${stem}_split.zip`,
          onChainTool
        });
      } catch (err) {
        tracker.remove();
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
  }

  /* ----------------------------------------------------------------------
     4. COMPRESS PDF (iLovePDF-style smart presets + Lossless + Multi-page projection)
     ---------------------------------------------------------------------- */
  function mountCompressPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null;
    let totalPages = 0;
    let mode = 'balanced';
    let projTimer = null;

    const PRESETS = {
      lossless: { dpi: 150, quality: 100, label: 'Lossless Cleanup', desc: 'Rebuilds object streams & strips metadata. Text stays 100% vector & selectable.', tag: 'Zero Loss' },
      high:     { dpi: 200, quality: 86,  label: 'Less Compression', desc: 'High quality, sharp 200 DPI pages for printing & archiving.', tag: 'Sharp' },
      balanced: { dpi: 150, quality: 72,  label: 'Recommended', desc: 'Best balance of small file size and crisp readability.', tag: 'Best' },
      extreme:  { dpi: 96,  quality: 48,  label: 'Extreme Compression', desc: 'Smallest possible file for portals, email & mobile.', tag: 'Tiny' },
      custom:   { dpi: 140, quality: 75,  label: 'Custom Settings', desc: 'Dial in exact DPI, JPEG quality & grayscale below.', tag: 'Manual' }
    };

    const refreshProjection = () => {
      if (!sourceFile) return;
      clearTimeout(projTimer);
      const projEl = main.querySelector('#cmp-proj');
      const barEl = main.querySelector('#cmp-bar');
      const badgeEl = main.querySelector('#cmp-badge');
      if (projEl) projEl.textContent = 'Estimating…';
      projTimer = setTimeout(async () => {
        try {
          const dpi = parseInt(panel.querySelector('#cmp-dpi').value, 10);
          const quality = parseInt(panel.querySelector('#cmp-qual').value, 10) / 100;
          const grayscale = panel.querySelector('#cmp-gray').checked;
          const stripMetadata = panel.querySelector('#cmp-strip').checked;
          const est = await pdf.estimateCompressedPdfSize(sourceFile, { mode, dpi, quality, grayscale, stripMetadata });
          const pct = Math.round((1 - est / sourceFile.size) * 100);
          if (projEl) projEl.textContent = `~${formatBytes(est)}`;
          if (barEl) {
            barEl.style.width = `${Math.min(100, Math.max(4, Math.round((est / sourceFile.size) * 100)))}%`;
            barEl.classList.toggle('larger', est > sourceFile.size);
          }
          if (badgeEl) {
            badgeEl.textContent = pct >= 0 ? `~${pct}% smaller` : `~${Math.abs(pct)}% larger (try Lossless or lower DPI)`;
            badgeEl.className = `savings-badge ${pct >= 0 ? '' : 'warn'}`;
          }
        } catch (_) {
          if (projEl) projEl.textContent = '—';
        }
      }, 320);
    };

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') { showToast('Please upload a PDF file.', 'warning'); return; }
      sourceFile = file;
      const doc = await pdf.loadPdfJsDoc(file);
      totalPages = doc.numPages;
      const { canvas } = await pdf.renderPdfPageToCanvas(doc, 1, { scale: 0.75 });
      const previewUrl = canvas.toDataURL('image/jpeg', 0.8);
      await doc.destroy?.();

      main.innerHTML = `
        <div class="toolbar-strip">
          <div>
            <strong>${escapeHtml(file.name)}</strong>
            <div style="font-size:0.8rem;color:var(--text-tertiary);">${totalPages} page${totalPages > 1 ? 's' : ''} · Original: ${formatBytes(file.size)}</div>
          </div>
          <button type="button" class="btn btn-secondary btn-xs" id="cmp-change">Change File</button>
        </div>
        <div class="size-meter">
          <div class="size-meter-row">
            <span>Original: <strong>${formatBytes(file.size)}</strong></span>
            <span>Projected: <strong id="cmp-proj">Estimating…</strong></span>
          </div>
          <div class="size-bar-track"><div class="size-bar-fill" id="cmp-bar" style="width:65%;"></div></div>
          <div style="margin-top:8px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
            <span class="savings-badge" id="cmp-badge">Sampling pages…</span>
            <span style="font-size:0.74rem;color:var(--text-tertiary);">Samples up to 3 pages for accurate estimate</span>
          </div>
        </div>
        <div style="display:flex;justify-content:center;background:var(--bg-subtle);border-radius:var(--radius-md);padding:18px;border:1px solid var(--border-light);">
          <img src="${previewUrl}" alt="First page preview" style="max-height:360px;max-width:100%;border-radius:6px;box-shadow:var(--shadow-md);">
        </div>
      `;
      main.querySelector('#cmp-change').addEventListener('click', () => {
        sourceFile = null; results.innerHTML = ''; renderEmpty();
        panel.querySelector('#cmp-run').disabled = true;
      });
      panel.querySelector('#cmp-run').disabled = false;
      refreshProjection();
    };

    const renderEmpty = () => {
      ui.renderDropZone(main, {
        title: 'Drop a PDF to compress',
        desc: 'Choose Lossless structural optimization (keeps selectable text!) or smart DPI compression',
        accept: '.pdf',
        id: 'cmp-drop'
      }, files => loadFile(files[0]));
    };

    panel.innerHTML = `
      <h3 class="panel-title">Compression Level</h3>
      <div class="preset-grid" id="cmp-presets">
        ${Object.entries(PRESETS).map(([k, p]) => `
          <button type="button" class="preset-card ${k === 'balanced' ? 'active' : ''}" data-preset="${k}">
            <div>
              <div class="preset-card-title">${escapeHtml(p.label)}</div>
              <div class="preset-card-desc">${escapeHtml(p.desc)}</div>
            </div>
            <span class="preset-tag">${escapeHtml(p.tag)}</span>
          </button>
        `).join('')}
      </div>
      <div id="cmp-sliders">
        <div class="field">
          <label class="field-label"><span>Resolution (DPI)</span><span class="range-value" id="cmp-dpi-val">150 DPI</span></label>
          <input type="range" class="range" id="cmp-dpi" min="72" max="300" step="12" value="150">
        </div>
        <div class="field">
          <label class="field-label"><span>Image Quality</span><span class="range-value" id="cmp-qual-val">72%</span></label>
          <input type="range" class="range" id="cmp-qual" min="20" max="98" value="72">
        </div>
        <label class="checkbox-row">
          <input type="checkbox" id="cmp-gray">
          <span>Convert to Grayscale (extra ~30% savings)</span>
        </label>
      </div>
      <label class="checkbox-row">
        <input type="checkbox" id="cmp-strip" checked>
        <span>Strip hidden metadata</span>
      </label>
      <div class="callout callout-warning" id="cmp-raster-note">
        DPI/Quality modes rasterize pages to compact JPEGs (selectable text becomes images). Use <strong>Lossless Cleanup</strong> to keep crisp vector text!
      </div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="cmp-run" disabled>Compress PDF</button>
    `;

    const applyPreset = (k) => {
      mode = k;
      panel.querySelectorAll('#cmp-presets .preset-card').forEach(c => c.classList.toggle('active', c.dataset.preset === k));
      const p = PRESETS[k];
      const sliders = panel.querySelector('#cmp-sliders');
      sliders.classList.toggle('hidden', k === 'lossless');
      panel.querySelector('#cmp-raster-note').classList.toggle('hidden', k === 'lossless');
      if (k !== 'custom' && k !== 'lossless') {
        panel.querySelector('#cmp-dpi').value = p.dpi;
        panel.querySelector('#cmp-dpi-val').textContent = `${p.dpi} DPI`;
        panel.querySelector('#cmp-qual').value = p.quality;
        panel.querySelector('#cmp-qual-val').textContent = `${p.quality}%`;
      }
      refreshProjection();
    };

    panel.querySelectorAll('#cmp-presets .preset-card').forEach(c => {
      c.addEventListener('click', () => applyPreset(c.dataset.preset));
    });
    panel.querySelector('#cmp-dpi').addEventListener('input', e => {
      panel.querySelector('#cmp-dpi-val').textContent = `${e.target.value} DPI`;
      if (mode !== 'custom' && mode !== 'lossless') applyPreset('custom');
      else refreshProjection();
    });
    panel.querySelector('#cmp-qual').addEventListener('input', e => {
      panel.querySelector('#cmp-qual-val').textContent = `${e.target.value}%`;
      if (mode !== 'custom' && mode !== 'lossless') applyPreset('custom');
      else refreshProjection();
    });
    panel.querySelector('#cmp-gray').addEventListener('change', refreshProjection);
    panel.querySelector('#cmp-strip').addEventListener('change', refreshProjection);

    panel.querySelector('#cmp-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const btn = panel.querySelector('#cmp-run');
      btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const res = await pdf.compressPdf(sourceFile, {
          mode,
          dpi: parseInt(panel.querySelector('#cmp-dpi').value, 10),
          quality: parseInt(panel.querySelector('#cmp-qual').value, 10) / 100,
          grayscale: panel.querySelector('#cmp-gray').checked,
          stripMetadata: panel.querySelector('#cmp-strip').checked
        }, (c, t, m) => tracker.update(c, t, m));
        tracker.done('Compression Complete!');
        setTimeout(() => tracker.remove(), 800);

        const outputs = [{
          originalName: sourceFile.name,
          ext: 'pdf',
          blob: res.blob,
          originalSize: sourceFile.size,
          note: res.rasterized ? `${panel.querySelector('#cmp-dpi').value} DPI · ${panel.querySelector('#cmp-qual').value}% quality` : 'Lossless vector optimization'
        }];
        if (res.largerThanOriginal) {
          showToast('Compressed output was larger — original file included too!', 'warning', 4500);
          outputs.push({
            originalName: sourceFile.name,
            ext: 'pdf',
            blob: sourceFile,
            originalSize: sourceFile.size,
            note: 'Original (already well optimized)'
          });
        }
        ui.renderResultsCenter(results, {
          headline: res.largerThanOriginal ? 'Original Was Already Smaller' : 'PDF Compressed Successfully',
          defaultSuffix: '_compressed',
          outputs,
          onChainTool
        });
      } catch (err) {
        tracker.remove();
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
  }

  /* ----------------------------------------------------------------------
     5. INTERACTIVE EDIT & ANNOTATE PDF + SIGN PDF STUDIO
     ---------------------------------------------------------------------- */
  function mountVisualEditor(root, { isSignMode = false, initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let controller = null;
    let sigPad = null;
    let currentFile = null;

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') { showToast('Please upload a PDF file.', 'warning'); return; }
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
            ` : `
            <button type="button" class="ed-tool-btn" data-tool="text">T Date / Name</button>
            `}
            <div class="tool-sep"></div>
            <button type="button" class="ed-tool-btn" id="ed-undo" title="Undo (Ctrl+Z)">↩</button>
            <button type="button" class="ed-tool-btn" id="ed-redo" title="Redo (Ctrl+Y)">↪</button>
            <button type="button" class="ed-tool-btn" id="ed-del" title="Delete Selected (Del)">🗑</button>
            <button type="button" class="ed-tool-btn" id="ed-clear-page">Clear Page</button>
          </div>
          <div class="editor-stage-wrap">
            <div class="editor-canvas-stack">
              <canvas id="editor-base-canvas"></canvas>
              <canvas id="editor-overlay-canvas"></canvas>
            </div>
          </div>
          <div class="editor-pager">
            <div class="toolbar-group">
              <button type="button" class="btn btn-secondary btn-xs" id="ed-prev">← Prev</button>
              <span id="ed-page-label" style="font-size:0.86rem;font-weight:700;padding:0 6px;">Page 1 / 1</span>
              <button type="button" class="btn btn-secondary btn-xs" id="ed-next">Next →</button>
            </div>
            <div class="toolbar-group">
              <button type="button" class="btn btn-secondary btn-xs" id="ed-zoom-out">−</button>
              <span id="ed-zoom-label" style="font-family:var(--font-mono);font-size:0.8rem;min-width:44px;text-align:center;">120%</span>
              <button type="button" class="btn btn-secondary btn-xs" id="ed-zoom-in">+</button>
              <button type="button" class="btn btn-secondary btn-xs" id="ed-change-file">Change PDF</button>
            </div>
          </div>
        </div>
      `;

      controller = FCPro.visualEditor.createEditorController({
        baseCanvas: main.querySelector('#editor-base-canvas'),
        overlayCanvas: main.querySelector('#editor-overlay-canvas'),
        file,
        initialTool: isSignMode ? 'select' : 'select',
        onPageChange: (p, t, z) => {
          main.querySelector('#ed-page-label').textContent = `Page ${p} / ${t}`;
          main.querySelector('#ed-zoom-label').textContent = `${Math.round(z * 100)}%`;
        },
        onAnnotationsChange: (cnt) => {
          const badge = panel.querySelector('#ed-count');
          if (badge) badge.textContent = `${cnt} edit${cnt === 1 ? '' : 's'} placed`;
        }
      });

      await controller.init();
      panel.querySelector('#ed-save').disabled = false;

      // Sync initial panel property values into controller state
      const txtIn = panel.querySelector('#ed-text-input');
      if (txtIn) controller.state.textDraft = txtIn.value;
      if (!isSignMode) {
        controller.state.color = panel.querySelector('#ed-color').value;
        controller.state.lineWidth = parseInt(panel.querySelector('#ed-lw').value, 10) || 3;
        controller.state.fontSize = parseInt(panel.querySelector('#ed-fs').value, 10) || 18;
        controller.state.bold = panel.querySelector('#ed-bold').checked;
        controller.state.fillShape = panel.querySelector('#ed-fill').checked;
      }

      main.querySelectorAll('#ed-toolbar [data-tool]').forEach(btn => {
        btn.addEventListener('click', () => {
          main.querySelectorAll('#ed-toolbar [data-tool]').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          controller.setTool(btn.dataset.tool);
        });
      });

      main.querySelector('#ed-undo').addEventListener('click', () => controller.undo());
      main.querySelector('#ed-redo').addEventListener('click', () => controller.redo());
      main.querySelector('#ed-del').addEventListener('click', () => controller.deleteSelected());
      main.querySelector('#ed-clear-page').addEventListener('click', () => controller.clearPage());
      main.querySelector('#ed-prev').addEventListener('click', () => controller.goToPage(controller.state.currentPage - 1));
      main.querySelector('#ed-next').addEventListener('click', () => controller.goToPage(controller.state.currentPage + 1));
      main.querySelector('#ed-zoom-out').addEventListener('click', () => controller.setZoom(controller.state.zoom - 0.2));
      main.querySelector('#ed-zoom-in').addEventListener('click', () => controller.setZoom(controller.state.zoom + 0.2));
      main.querySelector('#ed-change-file').addEventListener('click', () => {
        controller?.destroy?.(); controller = null; currentFile = null; results.innerHTML = ''; renderEmpty();
        panel.querySelector('#ed-save').disabled = true;
      });

      // Hook global controller for keyboard shortcuts
      FCPro._activeEditor = controller;
    };

    const renderEmpty = () => {
      ui.renderDropZone(main, {
        title: isSignMode ? 'Drop a PDF to sign' : 'Drop a PDF to edit & annotate',
        desc: isSignMode ? 'Draw, type, or upload your signature and drag it anywhere on the document' : 'Click to place text, highlight, draw, redact/whiteout, add stamps or images — original PDF text stays razor sharp!',
        accept: '.pdf',
        id: 'ed-drop'
      }, files => loadFile(files[0]));
    };

    panel.innerHTML = isSignMode ? `
      <h3 class="panel-title">Signature Studio <span class="fmt-chip" id="ed-count">0 placed</span></h3>
      <div class="seg-group" style="margin-bottom:12px;">
        <button type="button" class="seg-btn active" data-sigtab="draw">Draw</button>
        <button type="button" class="seg-btn" data-sigtab="type">Type</button>
        <button type="button" class="seg-btn" data-sigtab="upload">Upload</button>
      </div>
      <div id="sig-tab-draw">
        <div class="sig-pad-box"><canvas id="sig-draw-canvas"></canvas></div>
        <div class="toolbar-strip" style="margin-top:8px;margin-bottom:10px;">
          <input type="color" id="sig-ink-color" value="#0f172a" title="Ink color" style="width:36px;height:30px;border:none;padding:0;background:none;cursor:pointer;">
          <button type="button" class="btn btn-secondary btn-xs" id="sig-clear">Clear Pad</button>
        </div>
      </div>
      <div id="sig-tab-type" class="hidden">
        <div class="field">
          <label class="field-label">Your Name</label>
          <input type="text" class="input" id="sig-type-text" value="Roshan Koirala">
        </div>
        <div class="row-2" style="margin-bottom:10px;">
          <select class="select" id="sig-font">
            <option value="Dancing Script">Elegant Script</option>
            <option value="Caveat">Casual Hand</option>
          </select>
          <input type="color" class="input" id="sig-type-color" value="#0f172a" style="padding:3px;height:38px;">
        </div>
        <label class="checkbox-row"><input type="checkbox" id="sig-add-date"><span>Include today's date underneath</span></label>
      </div>
      <div id="sig-tab-upload" class="hidden">
        <div class="field">
          <label class="field-label">Upload PNG/JPG signature</label>
          <input type="file" class="input" id="sig-upload-input" accept="image/*">
        </div>
      </div>
      <div class="field">
        <label class="field-label"><span>Signature Width</span><span class="range-value" id="sig-w-val">26%</span></label>
        <input type="range" class="range" id="sig-width" min="10" max="60" value="26">
      </div>
      <button type="button" class="btn btn-secondary btn-block" id="sig-place" style="margin-bottom:12px;">+ Place Signature on Page</button>
      <div class="field">
        <label class="field-label">Quick Text (Date / Name tool)</label>
        <input type="text" class="input" id="ed-text-input" value="${new Date().toLocaleDateString()}">
      </div>
      <div class="divider"></div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="ed-save" disabled>Save Signed PDF</button>
    ` : `
      <h3 class="panel-title">Tool Properties <span class="fmt-chip" id="ed-count">0 edits</span></h3>
      <div class="field">
        <label class="field-label">Color</label>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          ${['#ef4444','#2563eb','#059669','#f59e0b','#0f172a','#7c3aed','#facc15'].map(c =>
            `<button type="button" class="color-swatch" data-col="${c}" style="width:26px;height:26px;border-radius:7px;background:${c};border:2px solid var(--border-light);"></button>`
          ).join('')}
          <input type="color" id="ed-color" value="#2563eb" style="width:32px;height:28px;border:none;padding:0;background:none;cursor:pointer;">
        </div>
      </div>
      <div class="row-2">
        <div class="field">
          <label class="field-label">Stroke <span class="range-value" id="ed-lw-val">3</span></label>
          <input type="range" class="range" id="ed-lw" min="1" max="16" value="3">
        </div>
        <div class="field">
          <label class="field-label">Text Size <span class="range-value" id="ed-fs-val">18</span></label>
          <input type="range" class="range" id="ed-fs" min="10" max="64" value="18">
        </div>
      </div>
      <div class="field">
        <label class="field-label">Text to Place (select Text tool, then click page)</label>
        <textarea class="textarea" id="ed-text-input" style="min-height:68px;font-family:var(--font-body);">Approved by RK</textarea>
        <label class="checkbox-row" style="margin-top:6px;"><input type="checkbox" id="ed-bold"><span>Bold text</span></label>
        <label class="checkbox-row"><input type="checkbox" id="ed-fill"><span>Tint fill inside rectangles</span></label>
      </div>
      <div class="field">
        <label class="field-label">Quick Stamps</label>
        <div class="stamp-grid">
          ${[
            ['APPROVED','#059669'],['CONFIDENTIAL','#ef4444'],
            ['DRAFT','#d97706'],['PAID','#2563eb'],
            ['COPY','#475569'],['URGENT','#be123c']
          ].map(([txt, col]) => `<button type="button" class="stamp-btn" data-stamp="${txt}" data-scol="${col}" style="color:${col};">${txt}</button>`).join('')}
        </div>
      </div>
      <div class="field">
        <label class="field-label">Insert Image / Logo</label>
        <input type="file" class="input" id="ed-img-input" accept="image/*">
      </div>
      <div class="divider"></div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="ed-save" disabled>Apply Edits & Export PDF</button>
    `;

    if (isSignMode) {
      let sigTab = 'draw';
      let uploadedSigUrl = null;
      sigPad = FCPro.visualEditor.initSignaturePad(panel.querySelector('#sig-draw-canvas'));
      panel.querySelector('#sig-ink-color').addEventListener('input', e => sigPad.setColor(e.target.value));
      panel.querySelector('#sig-clear').addEventListener('click', () => sigPad.clear());
      panel.querySelector('#sig-width').addEventListener('input', e => {
        panel.querySelector('#sig-w-val').textContent = `${e.target.value}%`;
      });
      panel.querySelectorAll('[data-sigtab]').forEach(btn => {
        btn.addEventListener('click', () => {
          panel.querySelectorAll('[data-sigtab]').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          sigTab = btn.dataset.sigtab;
          panel.querySelector('#sig-tab-draw').classList.toggle('hidden', sigTab !== 'draw');
          panel.querySelector('#sig-tab-type').classList.toggle('hidden', sigTab !== 'type');
          panel.querySelector('#sig-tab-upload').classList.toggle('hidden', sigTab !== 'upload');
        });
      });
      panel.querySelector('#sig-upload-input').addEventListener('change', e => {
        const f = e.target.files?.[0];
        if (!f) return;
        const r = new FileReader();
        r.onload = () => { uploadedSigUrl = r.result; showToast('Signature image loaded!', 'success', 2000); };
        r.readAsDataURL(f);
      });
      panel.querySelector('#sig-place').addEventListener('click', () => {
        if (!controller) { showToast('Upload a PDF first.', 'warning'); return; }
        let dataUrl = null;
        if (sigTab === 'draw') {
          if (!sigPad.hasInk()) { showToast('Draw your signature first.', 'warning'); return; }
          dataUrl = sigPad.toDataUrl();
        } else if (sigTab === 'type') {
          dataUrl = FCPro.visualEditor.renderTypedSignatureDataUrl(
            panel.querySelector('#sig-type-text').value,
            {
              font: panel.querySelector('#sig-font').value,
              color: panel.querySelector('#sig-type-color').value,
              dateLine: panel.querySelector('#sig-add-date').checked ? new Date().toLocaleDateString() : ''
            }
          );
        } else {
          dataUrl = uploadedSigUrl;
        }
        if (!dataUrl) { showToast('Upload a signature image first.', 'warning'); return; }
        const wNorm = (parseInt(panel.querySelector('#sig-width').value, 10) || 26) / 100;
        controller.placeImageCenter(dataUrl, wNorm);
        showToast('Signature placed — drag it anywhere on the page!', 'success', 2500);
      });
      panel.querySelector('#ed-text-input').addEventListener('input', e => {
        if (controller) controller.state.textDraft = e.target.value;
      });
    } else {
      panel.querySelectorAll('.color-swatch').forEach(sw => {
        sw.addEventListener('click', () => {
          panel.querySelector('#ed-color').value = sw.dataset.col;
          if (controller) controller.state.color = sw.dataset.col;
        });
      });
      panel.querySelector('#ed-color').addEventListener('input', e => { if (controller) controller.state.color = e.target.value; });
      panel.querySelector('#ed-lw').addEventListener('input', e => {
        panel.querySelector('#ed-lw-val').textContent = e.target.value;
        if (controller) controller.state.lineWidth = parseInt(e.target.value, 10);
      });
      panel.querySelector('#ed-fs').addEventListener('input', e => {
        panel.querySelector('#ed-fs-val').textContent = e.target.value;
        if (controller) controller.state.fontSize = parseInt(e.target.value, 10);
      });
      panel.querySelector('#ed-text-input').addEventListener('input', e => { if (controller) controller.state.textDraft = e.target.value; });
      panel.querySelector('#ed-bold').addEventListener('change', e => { if (controller) controller.state.bold = e.target.checked; });
      panel.querySelector('#ed-fill').addEventListener('change', e => { if (controller) controller.state.fillShape = e.target.checked; });
      panel.querySelectorAll('[data-stamp]').forEach(btn => {
        btn.addEventListener('click', () => {
          if (!controller) { showToast('Upload a PDF first.', 'warning'); return; }
          controller.state.stampText = btn.dataset.stamp;
          controller.state.stampColor = btn.dataset.scol;
          controller.setTool('stamp');
          main.querySelectorAll('#ed-toolbar [data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === 'stamp'));
          showToast(`Click on the page to stamp "${btn.dataset.stamp}"`, 'info', 2200);
        });
      });
      panel.querySelector('#ed-img-input').addEventListener('change', e => {
        const f = e.target.files?.[0];
        if (!f || !controller) return;
        const r = new FileReader();
        r.onload = () => controller.placeImageCenter(r.result, 0.25);
        r.readAsDataURL(f);
        e.target.value = '';
      });
    }

    panel.querySelector('#ed-save').addEventListener('click', async () => {
      if (!controller || !currentFile) return;
      const btn = panel.querySelector('#ed-save');
      btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        // sync draft properties if user typed before placing
        const blob = await controller.exportPdf((c, t, m) => tracker.update(c, t, m));
        tracker.done('Saved!');
        setTimeout(() => tracker.remove(), 800);
        ui.renderResultsCenter(results, {
          headline: isSignMode ? 'Signed PDF Ready' : 'Edited PDF Ready',
          defaultSuffix: isSignMode ? '_signed' : '_edited',
          outputs: [{
            originalName: currentFile.name,
            ext: 'pdf',
            blob,
            originalSize: currentFile.size,
            note: `${controller.getTotalCount()} annotation${controller.getTotalCount() === 1 ? '' : 's'} applied`
          }],
          onChainTool
        });
      } catch (err) {
        tracker.remove();
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
    return () => {
      if (FCPro._activeEditor === controller) FCPro._activeEditor = null;
      controller?.destroy?.();
      sigPad?.destroy?.();
    };
  }

  /* ----------------------------------------------------------------------
     6. WATERMARK PDF
     ---------------------------------------------------------------------- */
  function mountWatermarkPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null;
    let wmImgFile = null;
    let wmLayout = 'center';

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') { showToast('Upload a PDF file.', 'warning'); return; }
      sourceFile = file;
      const doc = await pdf.loadPdfJsDoc(file);
      const { canvas } = await pdf.renderPdfPageToCanvas(doc, 1, { scale: 0.72 });
      const url = canvas.toDataURL('image/jpeg', 0.8);
      await doc.destroy?.();
      main.innerHTML = `
        <div class="toolbar-strip">
          <strong>${escapeHtml(file.name)} (${formatBytes(file.size)})</strong>
          <button type="button" class="btn btn-secondary btn-xs" id="wm-change">Change File</button>
        </div>
        <div style="display:flex;justify-content:center;background:var(--bg-subtle);padding:20px;border-radius:var(--radius-md);">
          <img src="${url}" style="max-height:420px;max-width:100%;border-radius:6px;box-shadow:var(--shadow-md);">
        </div>
      `;
      main.querySelector('#wm-change').addEventListener('click', () => { sourceFile = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#wm-run').disabled = true; });
      panel.querySelector('#wm-run').disabled = false;
    };

    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF to add watermark', desc: 'Overlay text or logo image watermarks on all or selected pages', accept: '.pdf', id: 'wm-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <h3 class="panel-title">Watermark Options</h3>
      <div class="seg-group" style="margin-bottom:12px;">
        <button type="button" class="seg-btn active" data-wmk="text">Text</button>
        <button type="button" class="seg-btn" data-wmk="image">Image / Logo</button>
      </div>
      <div id="wm-text-wrap">
        <div class="field"><label class="field-label">Text</label><input type="text" class="input" id="wm-text" value="CONFIDENTIAL"></div>
        <div class="row-2">
          <div class="field"><label class="field-label">Font Size <span class="range-value" id="wm-fs-v">52</span></label><input type="range" class="range" id="wm-fs" min="16" max="120" value="52"></div>
          <div class="field"><label class="field-label">Color</label><input type="color" class="input" id="wm-col" value="#ef4444" style="padding:3px;height:38px;"></div>
        </div>
      </div>
      <div id="wm-img-wrap" class="hidden">
        <div class="field"><label class="field-label">Logo / Image File</label><input type="file" class="input" id="wm-img-file" accept="image/*"></div>
        <div class="field"><label class="field-label">Scale <span class="range-value" id="wm-sc-v">35%</span></label><input type="range" class="range" id="wm-sc" min="10" max="90" value="35"></div>
      </div>
      <div class="row-2">
        <div class="field"><label class="field-label">Opacity <span class="range-value" id="wm-op-v">25%</span></label><input type="range" class="range" id="wm-op" min="5" max="100" value="25"></div>
        <div class="field"><label class="field-label">Angle <span class="range-value" id="wm-ang-v">-45°</span></label><input type="range" class="range" id="wm-ang" min="-90" max="90" value="-45"></div>
      </div>
      <div class="field">
        <label class="field-label">Layout</label>
        <select class="select" id="wm-layout">
          <option value="center">Center</option>
          <option value="tile">Tiled Grid (All Over)</option>
          <option value="top-left">Top Left</option>
          <option value="top-right">Top Right</option>
          <option value="bottom-left">Bottom Left</option>
          <option value="bottom-right">Bottom Right</option>
        </select>
      </div>
      <div class="field"><label class="field-label">Pages (all, odd, even, or 1-3)</label><input type="text" class="input" id="wm-pages" value="all"></div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="wm-run" disabled>Apply Watermark</button>
    `;

    let kind = 'text';
    panel.querySelectorAll('[data-wmk]').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('[data-wmk]').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      kind = b.dataset.wmk;
      panel.querySelector('#wm-text-wrap').classList.toggle('hidden', kind !== 'text');
      panel.querySelector('#wm-img-wrap').classList.toggle('hidden', kind !== 'image');
    }));
    panel.querySelector('#wm-img-file').addEventListener('change', e => { wmImgFile = e.target.files?.[0] || null; });
    panel.querySelector('#wm-fs').addEventListener('input', e => panel.querySelector('#wm-fs-v').textContent = e.target.value);
    panel.querySelector('#wm-sc').addEventListener('input', e => panel.querySelector('#wm-sc-v').textContent = `${e.target.value}%`);
    panel.querySelector('#wm-op').addEventListener('input', e => panel.querySelector('#wm-op-v').textContent = `${e.target.value}%`);
    panel.querySelector('#wm-ang').addEventListener('input', e => panel.querySelector('#wm-ang-v').textContent = `${e.target.value}°`);
    panel.querySelector('#wm-layout').addEventListener('change', e => { wmLayout = e.target.value; });

    panel.querySelector('#wm-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      if (kind === 'image' && !wmImgFile) { showToast('Upload a watermark image first.', 'warning'); return; }
      const btn = panel.querySelector('#wm-run');
      btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const blob = await pdf.addWatermark(sourceFile, {
          kind,
          text: panel.querySelector('#wm-text').value,
          imageFile: wmImgFile,
          fontSize: parseInt(panel.querySelector('#wm-fs').value, 10),
          color: panel.querySelector('#wm-col').value,
          opacity: parseInt(panel.querySelector('#wm-op').value, 10) / 100,
          rotation: parseInt(panel.querySelector('#wm-ang').value, 10),
          layout: wmLayout,
          pageRange: panel.querySelector('#wm-pages').value,
          imageScale: parseInt(panel.querySelector('#wm-sc').value, 10) / 100
        }, (c, t, m) => tracker.update(c, t, m));
        tracker.done('Watermarked!');
        setTimeout(() => tracker.remove(), 800);
        ui.renderResultsCenter(results, { headline: 'Watermark Applied', defaultSuffix: '_watermarked', outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size }], onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
  }

  /* ----------------------------------------------------------------------
     7. ADD PAGE NUMBERS
     ---------------------------------------------------------------------- */
  function mountPageNumbers(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null;
    let position = 'bottom-center';

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') { showToast('Upload a PDF file.', 'warning'); return; }
      sourceFile = file;
      const count = await pdf.getPdfPageCount(file);
      main.innerHTML = `<div class="callout callout-success">Loaded <strong>${escapeHtml(file.name)}</strong> — ${count} pages (${formatBytes(file.size)})</div>
        <button type="button" class="btn btn-secondary btn-sm" id="pn-change">Change File</button>`;
      main.querySelector('#pn-change').addEventListener('click', () => { sourceFile = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#pn-run').disabled = true; });
      panel.querySelector('#pn-run').disabled = false;
    };
    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF to add page numbers', desc: 'Crisp vector numbering with position grid, format, cover-page skip, and custom start', accept: '.pdf', id: 'pn-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <h3 class="panel-title">Numbering Options</h3>
      <div class="field">
        <label class="field-label">Position</label>
        <div class="pos-grid" id="pn-pos">
          <button type="button" class="pos-btn" data-p="top-left" title="Top Left"></button>
          <button type="button" class="pos-btn" data-p="top-center" title="Top Center"></button>
          <button type="button" class="pos-btn" data-p="top-right" title="Top Right"></button>
          <button type="button" class="pos-btn" data-p="bottom-left" title="Bottom Left"></button>
          <button type="button" class="pos-btn active" data-p="bottom-center" title="Bottom Center"></button>
          <button type="button" class="pos-btn" data-p="bottom-right" title="Bottom Right"></button>
        </div>
      </div>
      <div class="field">
        <label class="field-label">Format</label>
        <select class="select" id="pn-fmt">
          <option value="page-of">Page 1 of N</option>
          <option value="slash">1 / N</option>
          <option value="page">Page 1</option>
          <option value="num">1</option>
        </select>
      </div>
      <div class="row-2">
        <div class="field"><label class="field-label">Start Number</label><input type="number" class="input" id="pn-start" min="0" value="1"></div>
        <div class="field"><label class="field-label">Font Size</label><input type="number" class="input" id="pn-size" min="7" max="32" value="11"></div>
      </div>
      <div class="row-2">
        <div class="field"><label class="field-label">Margin (pt)</label><input type="number" class="input" id="pn-margin" min="8" max="90" value="28"></div>
        <div class="field"><label class="field-label">Color</label><input type="color" class="input" id="pn-col" value="#334155" style="padding:3px;height:38px;"></div>
      </div>
      <label class="checkbox-row"><input type="checkbox" id="pn-skip"><span>Skip first page (cover page)</span></label>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="pn-run" disabled>Add Page Numbers</button>
    `;

    panel.querySelectorAll('#pn-pos .pos-btn').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('#pn-pos .pos-btn').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      position = b.dataset.p;
    }));
    panel.querySelector('#pn-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const btn = panel.querySelector('#pn-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const blob = await pdf.addPageNumbers(sourceFile, {
          position,
          format: panel.querySelector('#pn-fmt').value,
          startNumber: parseInt(panel.querySelector('#pn-start').value, 10) || 1,
          fontSize: parseInt(panel.querySelector('#pn-size').value, 10) || 11,
          margin: parseInt(panel.querySelector('#pn-margin').value, 10) || 28,
          color: panel.querySelector('#pn-col').value,
          skipFirst: panel.querySelector('#pn-skip').checked
        }, (c, t, m) => tracker.update(c, t, m));
        tracker.done('Numbered!'); setTimeout(() => tracker.remove(), 700);
        ui.renderResultsCenter(results, { headline: 'Page Numbers Added', defaultSuffix: '_numbered', outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size }], onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
  }

  /* ----------------------------------------------------------------------
     8. CROP & RESIZE PDF
     ---------------------------------------------------------------------- */
  function mountCropResizePdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null;
    let action = 'resize';

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') { showToast('Upload a PDF file.', 'warning'); return; }
      sourceFile = file;
      const count = await pdf.getPdfPageCount(file);
      main.innerHTML = `<div class="callout callout-success">Loaded <strong>${escapeHtml(file.name)}</strong> — ${count} pages (${formatBytes(file.size)})</div>
        <button type="button" class="btn btn-secondary btn-xs" id="cr-change">Change File</button>`;
      main.querySelector('#cr-change').addEventListener('click', () => { sourceFile = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#cr-run').disabled = true; });
      panel.querySelector('#cr-run').disabled = false;
    };
    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF to crop or resize', desc: 'Trim margins or standardize all pages to A4, Letter, Legal, A3, or A5', accept: '.pdf', id: 'cr-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <h3 class="panel-title">Crop / Resize</h3>
      <div class="seg-group" style="margin-bottom:12px;">
        <button type="button" class="seg-btn active" data-cra="resize">Standardize Size</button>
        <button type="button" class="seg-btn" data-cra="crop">Trim Margins</button>
      </div>
      <div id="cr-resize-opts">
        <div class="field"><label class="field-label">Target Paper Size</label>
          <select class="select" id="cr-size">
            <option value="a4">A4 (210 × 297 mm)</option>
            <option value="letter">US Letter (8.5 × 11 in)</option>
            <option value="legal">Legal</option>
            <option value="a3">A3</option>
            <option value="a5">A5</option>
          </select>
        </div>
        <div class="field"><label class="field-label">Orientation</label>
          <select class="select" id="cr-orient">
            <option value="auto">Auto match</option>
            <option value="portrait">Portrait</option>
            <option value="landscape">Landscape</option>
          </select>
        </div>
      </div>
      <div id="cr-crop-opts" class="hidden">
        <p class="field-hint" style="margin-bottom:10px;">Enter trim amount in points (72 pt = 1 inch ≈ 25.4 mm).</p>
        <div class="row-2">
          <div class="field"><label class="field-label">Top (pt)</label><input type="number" class="input" id="cr-top" min="0" value="24"></div>
          <div class="field"><label class="field-label">Bottom (pt)</label><input type="number" class="input" id="cr-bot" min="0" value="24"></div>
          <div class="field"><label class="field-label">Left (pt)</label><input type="number" class="input" id="cr-left" min="0" value="24"></div>
          <div class="field"><label class="field-label">Right (pt)</label><input type="number" class="input" id="cr-right" min="0" value="24"></div>
        </div>
      </div>
      <div class="field"><label class="field-label">Page Range</label><input type="text" class="input" id="cr-pages" value="all"></div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="cr-run" disabled>Apply Changes</button>
    `;

    panel.querySelectorAll('[data-cra]').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('[data-cra]').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      action = b.dataset.cra;
      panel.querySelector('#cr-resize-opts').classList.toggle('hidden', action !== 'resize');
      panel.querySelector('#cr-crop-opts').classList.toggle('hidden', action !== 'crop');
    }));
    panel.querySelector('#cr-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const btn = panel.querySelector('#cr-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const blob = await pdf.cropAndResizePdf(sourceFile, {
          action,
          pageSize: panel.querySelector('#cr-size').value,
          orientation: panel.querySelector('#cr-orient').value,
          cropTop: parseFloat(panel.querySelector('#cr-top').value) || 0,
          cropBottom: parseFloat(panel.querySelector('#cr-bot').value) || 0,
          cropLeft: parseFloat(panel.querySelector('#cr-left').value) || 0,
          cropRight: parseFloat(panel.querySelector('#cr-right').value) || 0,
          pageRange: panel.querySelector('#cr-pages').value
        }, (c, t, m) => tracker.update(c, t, m));
        tracker.done('Done!'); setTimeout(() => tracker.remove(), 700);
        ui.renderResultsCenter(results, { headline: action === 'crop' ? 'PDF Cropped' : 'PDF Resized', defaultSuffix: action === 'crop' ? '_cropped' : '_resized', outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size }], onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
  }

  /* ----------------------------------------------------------------------
     9. METADATA & PRIVACY
     ---------------------------------------------------------------------- */
  function mountMetadataPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, results } = makeTwoCol(root);
    let sourceFile = null;

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') { showToast('Upload a PDF file.', 'warning'); return; }
      sourceFile = file;
      const meta = await pdf.readMetadata(file);
      main.innerHTML = `
        <div class="toolbar-strip">
          <strong>${escapeHtml(file.name)} · ${meta.pageCount} pages</strong>
          <button type="button" class="btn btn-secondary btn-xs" id="md-change">Change File</button>
        </div>
        <div class="row-2">
          <div class="field"><label class="field-label">Title</label><input class="input" id="md-title" value="${escapeHtml(meta.title)}"></div>
          <div class="field"><label class="field-label">Author</label><input class="input" id="md-author" value="${escapeHtml(meta.author)}"></div>
          <div class="field"><label class="field-label">Subject</label><input class="input" id="md-subject" value="${escapeHtml(meta.subject)}"></div>
          <div class="field"><label class="field-label">Keywords (comma-separated)</label><input class="input" id="md-keywords" value="${escapeHtml(meta.keywords)}"></div>
          <div class="field"><label class="field-label">Creator</label><input class="input" id="md-creator" value="${escapeHtml(meta.creator)}"></div>
          <div class="field"><label class="field-label">Producer</label><input class="input" id="md-producer" value="${escapeHtml(meta.producer)}"></div>
        </div>
      `;
      main.querySelector('#md-change').addEventListener('click', () => { sourceFile = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#md-save').disabled = true; panel.querySelector('#md-strip').disabled = true; });
      panel.querySelector('#md-save').disabled = false;
      panel.querySelector('#md-strip').disabled = false;
    };
    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF to inspect or edit metadata', desc: 'View Title, Author, Subject & Keywords, or wipe all hidden properties for privacy', accept: '.pdf', id: 'md-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <h3 class="panel-title">Actions</h3>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="md-save" style="margin-bottom:10px;" disabled>Save Updated Metadata</button>
      <button type="button" class="btn btn-danger btn-block" id="md-strip" disabled>Strip All Metadata (Privacy)</button>
      <div class="callout callout-info" style="margin-top:14px;">Useful before sharing documents publicly so your username, software version, or author tags aren't leaked.</div>
    `;

    panel.querySelector('#md-save').addEventListener('click', async () => {
      if (!sourceFile) return;
      const blob = await pdf.updateMetadata(sourceFile, {
        title: main.querySelector('#md-title').value,
        author: main.querySelector('#md-author').value,
        subject: main.querySelector('#md-subject').value,
        keywords: main.querySelector('#md-keywords').value,
        creator: main.querySelector('#md-creator').value,
        producer: main.querySelector('#md-producer').value
      });
      ui.renderResultsCenter(results, { headline: 'Metadata Updated', defaultSuffix: '_meta', outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size }], onChainTool });
    });
    panel.querySelector('#md-strip').addEventListener('click', async () => {
      if (!sourceFile) return;
      const blob = await pdf.updateMetadata(sourceFile, {}, { stripAll: true });
      ui.renderResultsCenter(results, { headline: 'All Metadata Stripped', defaultSuffix: '_clean', outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size }], onChainTool });
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
  }

  /* ----------------------------------------------------------------------
     10. REPAIR & FLATTEN PDF
     ---------------------------------------------------------------------- */
  function mountFlattenPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null;
    let mode = 'repair';

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') { showToast('Upload a PDF file.', 'warning'); return; }
      sourceFile = file;
      main.innerHTML = `<div class="callout callout-success">Loaded <strong>${escapeHtml(file.name)}</strong> (${formatBytes(file.size)})</div>
        <button type="button" class="btn btn-secondary btn-xs" id="fl-change">Change File</button>`;
      main.querySelector('#fl-change').addEventListener('click', () => { sourceFile = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#fl-run').disabled = true; });
      panel.querySelector('#fl-run').disabled = false;
    };
    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF to repair or flatten', desc: 'Rebuild PDF structure losslessly or flatten pages so annotations and forms are permanently locked', accept: '.pdf', id: 'fl-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <h3 class="panel-title">Mode</h3>
      <div class="preset-grid">
        <button type="button" class="preset-card active" data-fm="repair">
          <div><div class="preset-card-title">Lossless Repair & Flatten Forms</div><div class="preset-card-desc">Flattens AcroForm fields, rebuilds clean xref object streams, preserves crisp vector text.</div></div>
        </button>
        <button type="button" class="preset-card" data-fm="raster-flatten">
          <div><div class="preset-card-title">Full Raster Lock (Read-only)</div><div class="preset-card-desc">Converts each page to flat image so text/layers/annotations cannot be edited easily.</div></div>
        </button>
      </div>
      <div id="fl-dpi-wrap" class="field hidden">
        <label class="field-label"><span>Lock Resolution</span><span class="range-value" id="fl-dpi-v">180 DPI</span></label>
        <input type="range" class="range" id="fl-dpi" min="100" max="300" step="20" value="180">
      </div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="fl-run" disabled>Process PDF</button>
    `;

    panel.querySelectorAll('[data-fm]').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('[data-fm]').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      mode = b.dataset.fm;
      panel.querySelector('#fl-dpi-wrap').classList.toggle('hidden', mode !== 'raster-flatten');
    }));
    panel.querySelector('#fl-dpi').addEventListener('input', e => panel.querySelector('#fl-dpi-v').textContent = `${e.target.value} DPI`);
    panel.querySelector('#fl-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const btn = panel.querySelector('#fl-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const blob = await pdf.repairOrFlattenPdf(sourceFile, { mode, dpi: parseInt(panel.querySelector('#fl-dpi').value, 10) }, (c, t, m) => tracker.update(c, t, m));
        tracker.done('Done!'); setTimeout(() => tracker.remove(), 700);
        ui.renderResultsCenter(results, { headline: mode === 'repair' ? 'PDF Repaired & Flattened' : 'PDF Flattened & Locked', defaultSuffix: mode === 'repair' ? '_repaired' : '_locked', outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size }], onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
  }

  /* ----------------------------------------------------------------------
     11. PDF TO IMAGES
     ---------------------------------------------------------------------- */
  function mountPdfToImages(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null;
    let totalPages = 0;

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') { showToast('Upload a PDF file.', 'warning'); return; }
      sourceFile = file;
      totalPages = await pdf.getPdfPageCount(file);
      main.innerHTML = `<div class="callout callout-success">Loaded <strong>${escapeHtml(file.name)}</strong> — ${totalPages} pages (${formatBytes(file.size)})</div>
        <button type="button" class="btn btn-secondary btn-xs" id="pi-change">Change File</button>`;
      main.querySelector('#pi-change').addEventListener('click', () => { sourceFile = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#pi-run').disabled = true; });
      panel.querySelector('#pi-run').disabled = false;
    };
    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a PDF to export as images', desc: 'Crisp PNG, JPG, or WEBP rendering up to 300 DPI — download individually or as ZIP', accept: '.pdf', id: 'pi-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <h3 class="panel-title">Export Settings</h3>
      <div class="field"><label class="field-label">Format</label>
        <select class="select" id="pi-fmt">
          <option value="png">PNG (Lossless / Crisp Text)</option>
          <option value="jpeg">JPG (Compact Photos)</option>
          <option value="webp">WEBP (Modern Smallest)</option>
        </select>
      </div>
      <div class="field"><label class="field-label">DPI Quality</label>
        <select class="select" id="pi-dpi">
          <option value="72">72 DPI — Web / Screen</option>
          <option value="150" selected>150 DPI — Balanced (Recommended)</option>
          <option value="200">200 DPI — Sharp</option>
          <option value="300">300 DPI — Print Ready</option>
        </select>
      </div>
      <div class="field"><label class="field-label"><span>Quality (JPG/WEBP)</span><span class="range-value" id="pi-qv">92%</span></label><input type="range" class="range" id="pi-q" min="40" max="100" value="92"></div>
      <div class="field"><label class="field-label">Pages (all, odd, even, or 1-3)</label><input type="text" class="input" id="pi-pages" value="all"></div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="pi-run" disabled>Convert to Images</button>
    `;

    panel.querySelector('#pi-q').addEventListener('input', e => panel.querySelector('#pi-qv').textContent = `${e.target.value}%`);
    panel.querySelector('#pi-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const btn = panel.querySelector('#pi-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const imgs = await pdf.pdfToImages(sourceFile, {
          format: panel.querySelector('#pi-fmt').value,
          dpi: parseInt(panel.querySelector('#pi-dpi').value, 10),
          quality: parseInt(panel.querySelector('#pi-q').value, 10) / 100,
          pageRange: panel.querySelector('#pi-pages').value
        }, (c, t, m) => tracker.update(c, t, m));
        tracker.done(`Exported ${imgs.length} image${imgs.length > 1 ? 's' : ''}!`); setTimeout(() => tracker.remove(), 800);
        const stem = getBaseName(sourceFile.name);
        ui.renderResultsCenter(results, {
          headline: `Converted ${imgs.length} Page${imgs.length > 1 ? 's' : ''} to Images`,
          outputs: imgs.map(im => ({
            originalName: `${stem}_page_${String(im.pageNumber).padStart(3, '0')}.${im.ext}`,
            ext: im.ext,
            blob: im.blob,
            note: `Page ${im.pageNumber} · ${panel.querySelector('#pi-dpi').value} DPI`
          })),
          zipName: `${stem}_images.zip`,
          onChainTool
        });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
  }

  /* ----------------------------------------------------------------------
     12. PDF TO WORD (DOCX) & PDF TO TEXT / MD / JSON / CSV
     ---------------------------------------------------------------------- */
  function mountPdfExtract(root, { isDocx = false, initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null;

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'pdf') { showToast('Upload a PDF file.', 'warning'); return; }
      sourceFile = file;
      const count = await pdf.getPdfPageCount(file);
      main.innerHTML = `<div class="callout callout-success">Loaded <strong>${escapeHtml(file.name)}</strong> — ${count} pages (${formatBytes(file.size)})</div>
        <div id="ex-preview-box"></div>
        <button type="button" class="btn btn-secondary btn-xs" id="ex-change" style="margin-top:10px;">Change File</button>`;
      main.querySelector('#ex-change').addEventListener('click', () => { sourceFile = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#ex-run').disabled = true; });
      panel.querySelector('#ex-run').disabled = false;
    };
    const renderEmpty = () => ui.renderDropZone(main, {
      title: isDocx ? 'Drop a PDF to convert to Word (.docx)' : 'Drop a PDF to extract text or data',
      desc: isDocx ? 'Creates a genuine editable Microsoft Word .docx file with page breaks' : 'Extracts structured text preserving reading order as TXT, Markdown, JSON, or CSV',
      accept: '.pdf',
      id: 'ex-drop'
    }, f => loadFile(f[0]));

    panel.innerHTML = isDocx ? `
      <h3 class="panel-title">Word Export Options</h3>
      <label class="checkbox-row"><input type="checkbox" id="ex-hdrs"><span>Include "Page N" headings</span></label>
      <div class="field"><label class="field-label">Page Range</label><input type="text" class="input" id="ex-pages" value="all"></div>
      <div class="callout callout-info">Works best on digital/text-based PDFs. Scanned image-only PDFs contain no embedded text layer.</div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="ex-run" disabled>Convert to Word (.docx)</button>
    ` : `
      <h3 class="panel-title">Output Format</h3>
      <div class="field"><label class="field-label">Format</label>
        <select class="select" id="ex-fmt">
          <option value="txt">Plain Text (.txt)</option>
          <option value="md">Markdown (.md)</option>
          <option value="json">Structured JSON (.json)</option>
          <option value="csv">Spreadsheet CSV (.csv)</option>
        </select>
      </div>
      <div class="field"><label class="field-label">Page Range</label><input type="text" class="input" id="ex-pages" value="all"></div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="ex-run" disabled>Extract Text</button>
    `;

    panel.querySelector('#ex-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const btn = panel.querySelector('#ex-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        if (isDocx) {
          const { blob, ext, pagesData } = await pdf.pdfToDocx(sourceFile, {
            pageRange: panel.querySelector('#ex-pages').value,
            includePageHeaders: panel.querySelector('#ex-hdrs').checked
          }, (c, t, m) => tracker.update(c, t, m));
          tracker.done('Converted!'); setTimeout(() => tracker.remove(), 700);
          const totalChars = pagesData.reduce((s, p) => s + p.text.length, 0);
          if (totalChars === 0) showToast('No selectable text found (this may be a scanned PDF).', 'warning', 4500);
          ui.renderResultsCenter(results, { headline: 'Word Document Ready', outputs: [{ originalName: sourceFile.name, ext, blob, note: `${pagesData.length} page${pagesData.length > 1 ? 's' : ''} · ${totalChars} chars` }], onChainTool });
        } else {
          const pagesData = await pdf.extractTextFromPdf(sourceFile, { pageRange: panel.querySelector('#ex-pages').value }, (c, t, m) => tracker.update(c, t, m));
          const formatted = pdf.formatExtractedPages(pagesData, panel.querySelector('#ex-fmt').value);
          tracker.done('Extracted!'); setTimeout(() => tracker.remove(), 700);
          const blob = new Blob([formatted.content], { type: formatted.mime });
          const pb = main.querySelector('#ex-preview-box');
          if (pb) pb.innerHTML = `<textarea class="textarea" readonly style="min-height:240px;">${escapeHtml(formatted.content.slice(0, 60000))}</textarea>`;
          ui.renderResultsCenter(results, {
            headline: 'Text Extracted',
            outputs: [{ originalName: sourceFile.name, ext: formatted.ext, blob, note: `${pagesData.length} pages`, textContent: formatted.content }],
            onChainTool
          });
        }
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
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
