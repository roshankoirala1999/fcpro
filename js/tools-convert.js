/* ==========================================================================
   Toolkit Pro — Minimalist Live-Preview Document, Image, Data & Archive Tools
   - Word/Excel/Text→PDF: live preview, row search, quick MD toolbar, font theme
   - Image Converter: live rotate/flip/filter preview + social/passport presets
   - Image Compressor: Squoosh live Before/After slider + TinyPNG batch ZIP + KB chips
   - Data Converter: TableConvert inline-editable cells + SQL/XML/JSON/XLSX/MD/HTML
   - MD ↔ HTML: StackEdit formatting bar + scroll sync + live word/read-time
   - ZIP Archive: create/extract + live search + in-browser file preview inside ZIP
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const {
    escapeHtml, sanitizeHtml, formatBytes, detectFileType, isImageType, downloadBlob,
    trackUrl, showToast, getBaseName, yieldToUI
  } = FCPro.utils;
  const conv = FCPro.converters;
  const ui = FCPro.ui;

  function makeTwoCol(root) {
    root.innerHTML = `
      <div class="workspace-layout">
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

  function insertMdSnippet(ta, snippet, wrapEnd = '') {
    const start = ta.selectionStart ?? ta.value.length;
    const end = ta.selectionEnd ?? ta.value.length;
    const sel = ta.value.slice(start, end);
    const inserted = wrapEnd ? `${snippet}${sel || 'text'}${wrapEnd}` : `${snippet}${sel}`;
    ta.value = ta.value.slice(0, start) + inserted + ta.value.slice(end);
    ta.focus();
    const pos = start + inserted.length;
    ta.setSelectionRange(pos, pos);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /* ----------------------------------------------------------------------
     1. WORD (.DOCX) TO PDF (Instant Live Document Preview + Word Count)
     ---------------------------------------------------------------------- */
  function mountDocxToPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null;

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'docx') return showToast('.docx files only.', 'warning');
      sourceFile = file;
      main.innerHTML = `
        <div class="file-pill-bar">
          <div class="toolbar-group"><strong>${escapeHtml(file.name)}</strong><span class="fmt-chip">${formatBytes(file.size)}</span><span class="fmt-chip" id="dx-words"></span></div>
          <button type="button" class="btn btn-secondary btn-xs" id="dx-ch">Change</button>
        </div>
        <div id="docx-preview" class="md-preview"><div style="display:flex;justify-content:center;padding:36px;"><div class="spinner dark"></div></div></div>
      `;
      main.querySelector('#dx-ch').addEventListener('click', () => { sourceFile = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#dx-run').disabled = true; });
      panel.querySelector('#dx-run').disabled = false;

      try {
        if (global.mammoth) {
          const r = await global.mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
          const pv = main.querySelector('#docx-preview');
          if (pv) {
            pv.innerHTML = r.value ? sanitizeHtml(r.value) : '<p style="color:var(--text-tertiary);">Empty document</p>';
            const txt = (pv.textContent || '').trim();
            const wc = txt ? txt.split(/\s+/).length : 0;
            const wb = main.querySelector('#dx-words');
            if (wb) wb.textContent = `${wc.toLocaleString()} words`;
          }
        }
      } catch (err) {
        const pv = main.querySelector('#docx-preview');
        if (pv) pv.innerHTML = `<p style="color:var(--danger);">${escapeHtml(err.message)}</p>`;
      }
    };

    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a .DOCX file', desc: '', accept: '.docx', id: 'dx-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <details class="tool-settings">
        <summary>⚙ Settings</summary>
        <div class="tool-settings-body">
          <div class="field"><label class="field-label">Page Size</label><select class="select" id="dx-size"><option value="a4">A4</option><option value="letter">Letter</option><option value="legal">Legal</option></select></div>
          <div class="row-2">
            <div class="field"><label class="field-label">Font (pt)</label><input type="number" class="input" id="dx-fs" min="7" max="18" step="0.5" value="10.5"></div>
            <div class="field"><label class="field-label">Margin (pt)</label><input type="number" class="input" id="dx-m" min="18" max="90" value="46"></div>
          </div>
        </div>
      </details>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="dx-run" disabled>Convert to PDF</button>
    `;

    panel.querySelector('#dx-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const btn = panel.querySelector('#dx-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress); tracker.update(1, 2, 'Converting…');
      try {
        const res = await conv.docxToPdf(sourceFile, { pageSize: panel.querySelector('#dx-size').value, fontSize: parseFloat(panel.querySelector('#dx-fs').value) || 10.5, margin: parseFloat(panel.querySelector('#dx-m').value) || 46 });
        tracker.done('Done'); setTimeout(() => tracker.remove(), 600);
        ui.renderResultsCenter(results, { headline: 'PDF Ready', outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob: res.pdfBlob, originalSize: sourceFile.size }], onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });
    renderEmpty(); if (initialFiles.length) loadFile(initialFiles[0]);
  }

  /* ----------------------------------------------------------------------
     2. EXCEL / CSV TO PDF (Live Multi-Sheet Table Preview + Row Search!)
     ---------------------------------------------------------------------- */
  function mountExcelToPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null, currentRows = [], filterQ = '';

    const renderTable = () => {
      const box = main.querySelector('#xl-preview');
      if (!box) return;
      if (!currentRows.length) { box.innerHTML = '<div class="layer-empty">Empty sheet</div>'; return; }
      const q = filterQ.trim().toLowerCase();
      const bodyRows = q ? currentRows.slice(1).filter(r => r.some(c => String(c).toLowerCase().includes(q))) : currentRows.slice(1);
      const stats = main.querySelector('#xl-stats');
      if (stats) stats.textContent = `${bodyRows.length} × ${currentRows[0].length}`;
      box.innerHTML = `<table class="data-table"><thead><tr>${currentRows[0].map(c => `<th>${escapeHtml(c)}</th>`).join('')}</tr></thead><tbody>${bodyRows.slice(0, 100).map(r => `<tr>${r.map(c => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    };

    const loadFile = async (file) => {
      sourceFile = file; filterQ = '';
      main.innerHTML = `
        <div class="file-pill-bar">
          <div class="toolbar-group"><strong>${escapeHtml(file.name)}</strong><span class="fmt-chip" id="xl-stats">${formatBytes(file.size)}</span></div>
          <div class="toolbar-group">
            <input type="search" class="input" id="xl-filter" placeholder="Filter rows…" style="width:155px;padding:5px 9px;font-size:0.78rem;">
            <button type="button" class="btn btn-secondary btn-xs" id="xl-ch">Change</button>
          </div>
        </div>
        <div id="xl-tabs" class="toolbar-group" style="margin-bottom:10px;"></div>
        <div id="xl-preview" class="table-preview-wrap"><div style="display:flex;justify-content:center;padding:36px;"><div class="spinner dark"></div></div></div>
      `;
      main.querySelector('#xl-filter').addEventListener('input', e => { filterQ = e.target.value; renderTable(); });
      main.querySelector('#xl-ch').addEventListener('click', () => { sourceFile = null; currentRows = []; results.innerHTML = ''; renderEmpty(); panel.querySelector('#xl-run').disabled = true; });
      panel.querySelector('#xl-run').disabled = false;

      try {
        const fext = (file.name.split('.').pop() || '').toLowerCase();
        if (fext === 'csv' || fext === 'tsv') {
          const parsed = await conv.parseDataInput(file, fext);
          currentRows = parsed.rows || [];
          renderTable();
        } else if (global.XLSX) {
          const wb = global.XLSX.read(await file.arrayBuffer(), { type: 'array' });
          const selectSheet = (name) => {
            currentRows = global.XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '', raw: false });
            renderTable();
          };
          const tabs = main.querySelector('#xl-tabs');
          if (wb.SheetNames.length > 1) {
            tabs.innerHTML = wb.SheetNames.map((n, i) => `<button type="button" class="btn ${i === 0 ? 'btn-primary' : 'btn-secondary'} btn-xs" data-sh="${escapeHtml(n)}">${escapeHtml(n)}</button>`).join('');
            tabs.querySelectorAll('[data-sh]').forEach(b => b.addEventListener('click', () => {
              tabs.querySelectorAll('[data-sh]').forEach(x => { x.classList.remove('btn-primary'); x.classList.add('btn-secondary'); });
              b.classList.remove('btn-secondary'); b.classList.add('btn-primary');
              selectSheet(b.dataset.sh);
            }));
          }
          selectSheet(wb.SheetNames[0]);
        }
      } catch (err) {
        const box = main.querySelector('#xl-preview');
        if (box) box.innerHTML = `<div class="layer-empty">${escapeHtml(err.message)}</div>`;
      }
    };

    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop Excel or CSV', desc: 'XLSX · XLS · CSV · ODS', accept: '.xlsx,.xls,.csv,.ods,.tsv', id: 'xl-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <details class="tool-settings">
        <summary>⚙ Settings</summary>
        <div class="tool-settings-body">
          <div class="row-2">
            <div class="field"><label class="field-label">Size</label><select class="select" id="xl-size"><option value="a4">A4</option><option value="letter">Letter</option><option value="a3">A3</option><option value="legal">Legal</option></select></div>
            <div class="field"><label class="field-label">Orientation</label><select class="select" id="xl-orient"><option value="landscape" selected>Landscape</option><option value="portrait">Portrait</option></select></div>
          </div>
          <div class="field"><label class="field-label">Font Size (pt)</label><input type="number" class="input" id="xl-fs" min="6" max="14" step="0.5" value="9"></div>
          <label class="checkbox-row"><input type="checkbox" id="xl-all" checked><span>All sheets</span></label>
        </div>
      </details>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="xl-run" disabled>Convert to PDF</button>
    `;

    panel.querySelector('#xl-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const btn = panel.querySelector('#xl-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress); tracker.update(1, 2, 'Converting…');
      try {
        const res = await conv.spreadsheetToPdf(sourceFile, { pageSize: panel.querySelector('#xl-size').value, orientation: panel.querySelector('#xl-orient').value, fontSize: parseFloat(panel.querySelector('#xl-fs').value) || 9, allSheets: panel.querySelector('#xl-all').checked });
        tracker.done('Done'); setTimeout(() => tracker.remove(), 600);
        ui.renderResultsCenter(results, { headline: 'PDF Ready', outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob: res.pdfBlob, note: `${res.sheetCount} sheet${res.sheetCount > 1 ? 's' : ''}` }], onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });
    renderEmpty(); if (initialFiles.length) loadFile(initialFiles[0]);
  }

  /* ----------------------------------------------------------------------
     3. TEXT / MD / HTML / CODE TO PDF (Quick MD Bar + Live Preview + Font Theme)
     ---------------------------------------------------------------------- */
  function mountTextToPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let currentName = 'document', mode = 'md';

    main.innerHTML = `
      <div class="toolbar-strip">
        <div class="toolbar-group" id="tx-md-bar">
          <button type="button" class="md-fmt-btn" data-sn="# " title="Heading">H1</button>
          <button type="button" class="md-fmt-btn" data-sn="**" data-end="**" title="Bold"><strong>B</strong></button>
          <button type="button" class="md-fmt-btn" data-sn="*" data-end="*" title="Italic"><em>I</em></button>
          <button type="button" class="md-fmt-btn" data-sn="- " title="Bullet List">• List</button>
          <button type="button" class="md-fmt-btn" data-sn="| Col 1 | Col 2 |\n| --- | --- |\n| Val 1 | Val 2 |\n" title="Table">⊞</button>
          <button type="button" class="md-fmt-btn" data-sn="\`\`\`\n" data-end="\n\`\`\`" title="Code">&lt;/&gt;</button>
          <button type="button" class="md-fmt-btn" data-sn="\n---\n" title="Divider">—</button>
        </div>
        <div class="toolbar-group">
          <span class="fmt-chip" id="tx-stats">0 words</span>
          <label class="btn btn-secondary btn-xs" style="cursor:pointer;">Open File
            <input type="file" class="sr-only" id="tx-file" accept=".txt,.md,.markdown,.html,.htm,.log,.json,.js,.py,.css,.xml,.yaml,.yml,.sql">
          </label>
        </div>
      </div>
      <textarea class="textarea" id="tx-input" style="min-height:200px;" placeholder="# Title&#10;&#10;Write or paste Markdown, HTML, text, or code…"></textarea>
      <div class="live-preview-wrap" style="margin-top:12px;">
        <div class="live-preview-bar">Live Preview</div>
        <div class="md-preview" id="tx-preview" style="min-height:140px;"></div>
      </div>
    `;

    panel.innerHTML = `
      <div class="field">
        <label class="field-label">Format</label>
        <div class="seg-group" id="tx-mode-pills">
          <button type="button" class="seg-btn active" data-txm="md">MD</button>
          <button type="button" class="seg-btn" data-txm="txt">Text</button>
          <button type="button" class="seg-btn" data-txm="html">HTML</button>
          <button type="button" class="seg-btn" data-txm="code">Code</button>
        </div>
      </div>
      <details class="tool-settings">
        <summary>⚙ Settings</summary>
        <div class="tool-settings-body">
          <div class="row-2">
            <div class="field"><label class="field-label">Filename</label><input class="input" id="tx-name" value="document"></div>
            <div class="field"><label class="field-label">Font</label><select class="select" id="tx-font"><option value="Helvetica">Clean Sans</option><option value="TimesRoman">Classic Serif</option><option value="Courier">Code Mono</option></select></div>
          </div>
          <div class="row-2">
            <div class="field"><label class="field-label">Size</label><select class="select" id="tx-size"><option value="a4">A4</option><option value="letter">Letter</option><option value="legal">Legal</option></select></div>
            <div class="field"><label class="field-label">Orientation</label><select class="select" id="tx-orient"><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></div>
          </div>
          <div class="row-2">
            <div class="field"><label class="field-label">Font (pt)</label><input type="number" class="input" id="tx-fs" min="7" max="20" value="10.5"></div>
            <div class="field"><label class="field-label">Margin</label><input type="number" class="input" id="tx-m" min="18" max="90" value="46"></div>
          </div>
        </div>
      </details>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="tx-run">Export PDF</button>
    `;

    const ta = main.querySelector('#tx-input');
    main.querySelectorAll('#tx-md-bar [data-sn]').forEach(b => b.addEventListener('click', () => {
      insertMdSnippet(ta, b.dataset.sn.replace(/\\n/g, '\n'), (b.dataset.end || '').replace(/\\n/g, '\n'));
    }));

    const refreshPreview = () => {
      const raw = ta.value;
      const pv = main.querySelector('#tx-preview');
      const wc = raw.trim() ? raw.trim().split(/\s+/).length : 0;
      main.querySelector('#tx-stats').textContent = `${wc.toLocaleString()} words`;
      if (!raw.trim()) {
        pv.innerHTML = '<span style="color:var(--text-tertiary);font-size:0.84rem;">Preview appears as you type…</span>';
        return;
      }
      if (mode === 'md' && global.marked) pv.innerHTML = sanitizeHtml(global.marked.parse(raw));
      else if (mode === 'html') pv.innerHTML = sanitizeHtml(raw);
      else if (mode === 'code') pv.innerHTML = `<pre style="margin:0;">${escapeHtml(raw)}</pre>`;
      else pv.innerHTML = `<div style="white-space:pre-wrap;">${escapeHtml(raw)}</div>`;
    };

    const setMode = (m) => {
      mode = m;
      panel.querySelectorAll('[data-txm]').forEach(b => b.classList.toggle('active', b.dataset.txm === m));
      main.querySelector('#tx-md-bar').style.visibility = m === 'md' ? 'visible' : 'hidden';
      refreshPreview();
    };
    panel.querySelectorAll('[data-txm]').forEach(b => b.addEventListener('click', () => setMode(b.dataset.txm)));
    ta.addEventListener('input', refreshPreview);

    const loadFile = async (f) => {
      currentName = getBaseName(f.name);
      panel.querySelector('#tx-name').value = currentName;
      ta.value = await f.text();
      const det = detectFileType(f);
      if (det === 'md') setMode('md');
      else if (det === 'html') setMode('html');
      else if (['js','py','json','css','xml','yaml','yml','sql'].includes(f.name.split('.').pop()?.toLowerCase())) setMode('code');
      else setMode('txt');
    };
    main.querySelector('#tx-file').addEventListener('change', e => { if (e.target.files?.[0]) loadFile(e.target.files[0]); e.target.value = ''; });
    panel.querySelector('#tx-run').addEventListener('click', async () => {
      const content = ta.value;
      if (!content.trim()) return showToast('Enter content first.', 'warning');
      const btn = panel.querySelector('#tx-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress); tracker.update(1, 2, 'Exporting…');
      try {
        const blob = await conv.textOrMarkupToPdf(content, mode, {
          pageSize: panel.querySelector('#tx-size').value,
          orientation: panel.querySelector('#tx-orient').value,
          fontFamily: panel.querySelector('#tx-font').value,
          fontSize: parseFloat(panel.querySelector('#tx-fs').value) || 10.5,
          margin: parseFloat(panel.querySelector('#tx-m').value) || 46,
          title: panel.querySelector('#tx-name').value || currentName
        });
        tracker.done('Done'); setTimeout(() => tracker.remove(), 600);
        ui.renderResultsCenter(results, { headline: 'PDF Exported', outputs: [{ originalName: `${panel.querySelector('#tx-name').value || currentName}.pdf`, ext: 'pdf', blob }], onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });
    refreshPreview();
    if (initialFiles.length) loadFile(initialFiles[0]);
  }

  /* ----------------------------------------------------------------------
     4. IMAGE CONVERTER (Live Filter/Rotate/Flip Preview + Social/Doc Presets)
     ---------------------------------------------------------------------- */
  function mountImageConverter(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let files = [], fmt = 'webp', uploadSeq = 0, sortable = null;

    const cssFilterFor = (f) => ({
      grayscale: 'grayscale(100%)', sepia: 'sepia(85%)',
      bright: 'brightness(1.18)', contrast: 'contrast(1.25)', invert: 'invert(100%)'
    }[f] || 'none');

    const applyLiveThumbTransforms = () => {
      const rot = parseInt(panel.querySelector('#ic-rot')?.value, 10) || 0;
      const fh = panel.querySelector('#ic-fh')?.checked ? -1 : 1;
      const fv = panel.querySelector('#ic-fv')?.checked ? -1 : 1;
      const flt = cssFilterFor(panel.querySelector('#ic-flt')?.value);
      main.querySelectorAll('#ic-grid .file-card-thumb img').forEach(img => {
        img.style.transform = `rotate(${rot}deg) scale(${fh}, ${fv})`;
        img.style.filter = flt;
      });
    };

    const syncCardBadges = (orderedEls, cloneInfo = null) => {
      const idMap = new Map(files.map(f => [f.id, f]));
      orderedEls.forEach((el, idx) => {
        const it = idMap.get(el.dataset.id);
        const orig = it ? it.origOrder : (idx + 1);
        const pos = idx + 1;
        const moved = pos !== orig;
        const applyTo = (cardEl) => {
          const badge = cardEl.querySelector('.file-card-order');
          if (badge) {
            badge.textContent = String(orig);
            badge.classList.toggle('is-moved', moved);
            badge.title = moved ? `Image #${orig} (now at position ${pos})` : `Image #${orig}`;
          }
        };
        applyTo(el);
        if (cloneInfo?.clone && cloneInfo.draggingEl === el) applyTo(cloneInfo.clone);
      });
    };

    const addFiles = (newFiles) => {
      for (const f of newFiles) {
        if (isImageType(detectFileType(f))) files.push({ id: crypto.randomUUID(), origOrder: ++uploadSeq, file: f, url: trackUrl(f) });
        else showToast(`Images only: ${f.name}`, 'warning');
      }
      renderList();
      panel.querySelector('#ic-run').disabled = files.length === 0;
    };

    const renderList = () => {
      sortable?.destroy?.();
      sortable = null;
      if (!files.length) {
        uploadSeq = 0;
        ui.renderDropZone(main, { title: 'Drop images', desc: 'WEBP · AVIF · PNG · JPG · ICO', accept: '.jpg,.jpeg,.png,.webp,.gif,.bmp,.svg,.ico', multiple: true, id: 'ic-drop' }, addFiles);
        return;
      }
      main.innerHTML = `<div class="toolbar-strip"><div class="toolbar-group"><strong>${files.length} image${files.length > 1 ? 's' : ''}</strong>${files.length > 1 ? `<span class="sort-hint-pill">⠿ Drag · Hold on mobile</span>` : ''}</div><button type="button" class="btn btn-danger btn-xs" id="ic-clr">Clear</button></div><div class="files-grid" id="ic-grid"></div><div id="ic-add"></div>`;
      const grid = main.querySelector('#ic-grid');
      files.forEach((item, idx) => {
        const card = document.createElement('div');
        card.className = 'file-card';
        card.dataset.id = item.id;
        const pos = idx + 1;
        const moved = pos !== item.origOrder;
        card.innerHTML = `<span class="file-card-order ${moved ? 'is-moved' : ''}" title="${moved ? `Image #${item.origOrder} (now at position ${pos})` : `Image #${item.origOrder}`}">${item.origOrder}</span><div class="file-card-thumb"><img src="${item.url}" alt="${escapeHtml(item.file.name)}" draggable="false"></div><div class="file-card-body"><div class="file-card-name" title="${escapeHtml(item.file.name)}">${escapeHtml(item.file.name)}</div><div class="file-card-meta">${detectFileType(item.file).toUpperCase()} · ${formatBytes(item.file.size)}</div><div class="file-card-actions"><button type="button" class="btn btn-danger btn-xs">✕</button></div></div>`;
        card.querySelector('button').addEventListener('click', e => { e.stopPropagation(); files = files.filter(x => x.id !== item.id); renderList(); panel.querySelector('#ic-run').disabled = !files.length; });
        grid.appendChild(card);
      });
      sortable = ui.enableSmoothSort(grid, {
        itemSelector: ':scope > .file-card',
        getId: el => el.dataset.id,
        onLiveReorder: (orderedEls, cloneInfo) => syncCardBadges(orderedEls, cloneInfo),
        onReorder: (orderedIds, orderedEls) => {
          files.sort((a, b) => orderedIds.indexOf(a.id) - orderedIds.indexOf(b.id));
          syncCardBadges(orderedEls);
        }
      });
      main.querySelector('#ic-clr').addEventListener('click', () => { files = []; uploadSeq = 0; results.innerHTML = ''; renderList(); panel.querySelector('#ic-run').disabled = true; });
      ui.renderDropZone(main.querySelector('#ic-add'), { title: '+ Add images', desc: '', accept: 'image/*', multiple: true, compact: true, id: 'ic-add-in' }, addFiles);
      applyLiveThumbTransforms();
    };

    panel.innerHTML = `
      <div class="field"><label class="field-label">Format</label>
        <div class="seg-group" id="ic-fmt-pills" style="margin-bottom:6px;">
          <button type="button" class="seg-btn active" data-icf="webp">WEBP</button>
          <button type="button" class="seg-btn" data-icf="png">PNG</button>
          <button type="button" class="seg-btn" data-icf="jpeg">JPG</button>
        </div>
        <div class="seg-group" id="ic-fmt-pills2">
          <button type="button" class="seg-btn" data-icf="avif">AVIF</button>
          <button type="button" class="seg-btn" data-icf="ico">ICO</button>
          <button type="button" class="seg-btn" data-icf="bmp">BMP</button>
        </div>
      </div>
      <details class="tool-settings">
        <summary>⚙ Settings (Resize · Rotate · Filter)</summary>
        <div class="tool-settings-body">
          <div class="field"><label class="field-label"><span>Quality</span><span class="range-value" id="ic-qv">92%</span></label><input type="range" class="range" id="ic-q" min="15" max="100" value="92"></div>
          <div class="field"><label class="field-label">Size Preset</label>
            <div class="quick-chips" style="margin-bottom:8px;">
              <button type="button" class="qchip" data-icp="orig">Original</button>
              <button type="button" class="qchip" data-icp="hd">HD 1920</button>
              <button type="button" class="qchip" data-icp="sq">1080×1080</button>
              <button type="button" class="qchip" data-icp="pp">Passport 600</button>
              <button type="button" class="qchip" data-icp="ico">64×64</button>
            </div>
            <select class="select" id="ic-rm"><option value="original">Original</option><option value="percent">Percent (%)</option><option value="maxWidth">Max Width</option><option value="exact">Exact W × H</option></select>
          </div>
          <div id="ic-pct-w" class="field hidden"><input type="number" class="input" id="ic-pct" min="5" max="400" value="50" placeholder="%"></div>
          <div id="ic-mw-w" class="field hidden"><input type="number" class="input" id="ic-mw" min="16" value="1280" placeholder="Max width px"></div>
          <div id="ic-ex-w" class="hidden"><div class="row-2"><div class="field"><input type="number" class="input" id="ic-w" placeholder="W"></div><div class="field"><input type="number" class="input" id="ic-h" placeholder="H"></div></div><label class="checkbox-row"><input type="checkbox" id="ic-aspect" checked><span>Keep aspect</span></label></div>
          <div class="row-2">
            <div class="field"><label class="field-label">Rotate</label><select class="select" id="ic-rot"><option value="0">0°</option><option value="90">90°</option><option value="180">180°</option><option value="270">270°</option></select></div>
            <div class="field"><label class="field-label">Filter</label><select class="select" id="ic-flt"><option value="none">None</option><option value="grayscale">Grayscale</option><option value="sepia">Sepia</option><option value="bright">Bright</option><option value="contrast">Contrast</option><option value="invert">Invert</option></select></div>
          </div>
          <div class="row-2">
            <label class="checkbox-row"><input type="checkbox" id="ic-fh"><span>Flip H</span></label>
            <label class="checkbox-row"><input type="checkbox" id="ic-fv"><span>Flip V</span></label>
          </div>
        </div>
      </details>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="ic-run" disabled>Convert Images</button>
    `;

    const syncResizeInputs = () => {
      const m = panel.querySelector('#ic-rm').value;
      panel.querySelector('#ic-pct-w').classList.toggle('hidden', m !== 'percent');
      panel.querySelector('#ic-mw-w').classList.toggle('hidden', m !== 'maxWidth');
      panel.querySelector('#ic-ex-w').classList.toggle('hidden', m !== 'exact');
    };
    panel.querySelectorAll('[data-icp]').forEach(b => b.addEventListener('click', () => {
      const p = b.dataset.icp;
      if (p === 'orig') panel.querySelector('#ic-rm').value = 'original';
      else if (p === 'hd') { panel.querySelector('#ic-rm').value = 'maxWidth'; panel.querySelector('#ic-mw').value = 1920; }
      else if (p === 'sq') { panel.querySelector('#ic-rm').value = 'exact'; panel.querySelector('#ic-w').value = 1080; panel.querySelector('#ic-h').value = 1080; }
      else if (p === 'pp') { panel.querySelector('#ic-rm').value = 'exact'; panel.querySelector('#ic-w').value = 600; panel.querySelector('#ic-h').value = 600; }
      else if (p === 'ico') { panel.querySelector('#ic-rm').value = 'exact'; panel.querySelector('#ic-w').value = 64; panel.querySelector('#ic-h').value = 64; }
      syncResizeInputs();
    }));

    panel.querySelectorAll('[data-icf]').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('[data-icf]').forEach(x => x.classList.remove('active'));
      b.classList.add('active'); fmt = b.dataset.icf;
    }));
    panel.querySelector('#ic-q').addEventListener('input', e => { panel.querySelector('#ic-qv').textContent = `${e.target.value}%`; });
    panel.querySelector('#ic-rm').addEventListener('change', syncResizeInputs);
    ['#ic-rot', '#ic-flt', '#ic-fh', '#ic-fv'].forEach(sel => panel.querySelector(sel).addEventListener('change', applyLiveThumbTransforms));

    panel.querySelector('#ic-run').addEventListener('click', async () => {
      if (!files.length) return;
      const btn = panel.querySelector('#ic-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      const outputs = [];
      try {
        for (let i = 0; i < files.length; i++) {
          const item = files[i];
          tracker.update(i + 1, files.length, item.file.name);
          await yieldToUI();
          const res = await conv.convertImage(item.file, { format: fmt, quality: parseInt(panel.querySelector('#ic-q').value, 10) / 100, resizeMode: panel.querySelector('#ic-rm').value, percent: parseFloat(panel.querySelector('#ic-pct').value) || 100, maxWidth: parseInt(panel.querySelector('#ic-mw').value, 10) || 0, width: parseInt(panel.querySelector('#ic-w').value, 10) || 0, height: parseInt(panel.querySelector('#ic-h').value, 10) || 0, maintainAspect: panel.querySelector('#ic-aspect').checked, rotate: parseInt(panel.querySelector('#ic-rot').value, 10) || 0, flipH: panel.querySelector('#ic-fh').checked, flipV: panel.querySelector('#ic-fv').checked, filter: panel.querySelector('#ic-flt').value });
          outputs.push({ originalName: item.file.name, ext: res.ext, blob: res.blob, originalSize: item.file.size, note: `${res.width}×${res.height}` });
        }
        tracker.done('Done'); setTimeout(() => tracker.remove(), 600);
        ui.renderResultsCenter(results, { headline: `${outputs.length} Image${outputs.length > 1 ? 's' : ''}`, outputs, zipName: 'converted_images.zip', onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });
    renderList(); if (initialFiles.length) addFiles(initialFiles);
    return () => sortable?.destroy?.();
  }

  /* ----------------------------------------------------------------------
     5. IMAGE COMPRESSOR (Squoosh Live Slider + TinyPNG Batch Multi-Image ZIP!)
     ---------------------------------------------------------------------- */
  function mountImageCompressor(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let queue = [], activeIdx = 0, timer = null, lastPreviewRes = null, uploadSeq = 0, stripSortable = null;

    const getOpts = () => ({
      format: panel.querySelector('#imc-fmt').value,
      quality: parseInt(panel.querySelector('#imc-q').value, 10) / 100,
      maxWidth: parseInt(panel.querySelector('#imc-mw').value, 10) || 0,
      targetKB: parseFloat(panel.querySelector('#imc-kb').value) || 0
    });

    const refreshPreview = () => {
      const cur = queue[activeIdx];
      if (!cur) return;
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const res = await conv.compressImageSmart(cur.file, getOpts());
        lastPreviewRes = res;
        const afterUrl = trackUrl(res.blob);
        const pct = Math.round((1 - res.blob.size / cur.file.size) * 100);
        const imgAfter = main.querySelector('#cmp-after-img');
        if (imgAfter) imgAfter.src = afterUrl;
        const meter = main.querySelector('#imc-meter');
        if (meter) {
          meter.innerHTML = `
            <div class="size-meter-row">
              <span>${formatBytes(cur.file.size)} → <strong>${formatBytes(res.blob.size)}</strong></span>
              <span class="savings-badge ${pct < 0 ? 'warn' : ''}">${pct >= 0 ? `-${pct}%` : `+${Math.abs(pct)}%`} · ${res.ext.toUpperCase()}</span>
            </div>
            <div class="size-bar-track"><div class="size-bar-fill ${pct < 0 ? 'larger' : ''}" style="width:${Math.min(100, Math.max(4, Math.round((res.blob.size / cur.file.size) * 100)))}%;"></div></div>
          `;
        }
      }, 160);
    };

    const syncStripNums = (orderedEls, cloneInfo = null) => {
      const idMap = new Map(queue.map(q => [q.id, q]));
      orderedEls.forEach((el, idx) => {
        const item = idMap.get(el.dataset.id);
        const orig = item ? item.origOrder : (idx + 1);
        const n = el.querySelector('.batch-thumb-num');
        if (n) n.textContent = String(orig);
        if (cloneInfo?.clone && cloneInfo.draggingEl === el) {
          const cn = cloneInfo.clone.querySelector('.batch-thumb-num');
          if (cn) cn.textContent = String(orig);
        }
      });
    };

    const renderWorkspace = () => {
      stripSortable?.destroy?.();
      stripSortable = null;
      if (!queue.length) {
        uploadSeq = 0;
        ui.renderDropZone(main, { title: 'Drop 1 or more images', desc: 'JPG · PNG · WEBP · AVIF', accept: '.jpg,.jpeg,.png,.webp,.bmp', multiple: true, id: 'imc-drop' }, addFiles);
        panel.querySelector('#imc-run').disabled = true;
        panel.querySelector('#imc-run').textContent = 'Save Image';
        return;
      }
      if (activeIdx >= queue.length) activeIdx = 0;
      const cur = queue[activeIdx];

      main.innerHTML = `
        <div class="file-pill-bar">
          <div class="toolbar-group"><strong>${escapeHtml(cur.file.name)}</strong>${queue.length > 1 ? `<span class="fmt-chip" id="imc-counter">${activeIdx + 1} / ${queue.length}</span>` : ''}</div>
          <div class="toolbar-group">
            <label class="btn btn-secondary btn-xs" style="cursor:pointer;">+ Add<input type="file" class="sr-only" id="imc-add" accept="image/*" multiple></label>
            <button type="button" class="btn btn-secondary btn-xs" id="imc-ch">Clear</button>
          </div>
        </div>
        ${queue.length > 1 ? `<div class="batch-strip" id="imc-strip"></div>` : ''}
        <div class="size-meter" id="imc-meter"><div class="spinner dark"></div></div>
        <div class="compare-box">
          <div class="compare-inner">
            <img src="${cur.url}" alt="Original">
            <div class="compare-after-wrap" id="cmp-after-wrap"><img id="cmp-after-img" src="${cur.url}" alt="Compressed"></div>
            <div class="compare-handle" id="cmp-handle"></div>
            <span class="compare-label left">Before</span><span class="compare-label right">After</span>
            <input type="range" class="compare-range" id="cmp-slider" min="0" max="100" value="50" aria-label="Compare">
          </div>
        </div>
      `;

      const strip = main.querySelector('#imc-strip');
      if (strip) {
        queue.forEach((item, idx) => {
          const pill = document.createElement('button');
          pill.type = 'button';
          pill.className = `batch-thumb ${idx === activeIdx ? 'active' : ''}`;
          pill.dataset.id = item.id;
          pill.innerHTML = `<span class="batch-thumb-num">${item.origOrder}</span><img src="${item.url}" alt="${escapeHtml(item.file.name)}" draggable="false"><span>${escapeHtml(item.file.name.slice(0, 12))}</span>`;
          pill.addEventListener('click', () => {
            const curPos = queue.findIndex(x => x.id === item.id);
            if (curPos >= 0) { activeIdx = curPos; renderWorkspace(); }
          });
          strip.appendChild(pill);
        });
        stripSortable = ui.enableSmoothSort(strip, {
          itemSelector: ':scope > .batch-thumb',
          axis: 'x',
          liftScale: 0.94,
          getId: el => el.dataset.id,
          onLiveReorder: (orderedEls, cloneInfo) => syncStripNums(orderedEls, cloneInfo),
          onReorder: (orderedIds, orderedEls) => {
            const activeId = queue[activeIdx]?.id;
            queue.sort((a, b) => orderedIds.indexOf(a.id) - orderedIds.indexOf(b.id));
            activeIdx = Math.max(0, queue.findIndex(x => x.id === activeId));
            syncStripNums(orderedEls);
            const ctr = main.querySelector('#imc-counter');
            if (ctr) ctr.textContent = `${activeIdx + 1} / ${queue.length}`;
          }
        });
      }

      main.querySelector('#imc-add').addEventListener('change', e => { if (e.target.files?.length) addFiles([...e.target.files]); e.target.value = ''; });
      main.querySelector('#imc-ch').addEventListener('click', () => { queue = []; uploadSeq = 0; results.innerHTML = ''; renderWorkspace(); });
      main.querySelector('#cmp-slider').addEventListener('input', e => {
        main.querySelector('#cmp-after-wrap').style.clipPath = `inset(0 0 0 ${e.target.value}%)`;
        main.querySelector('#cmp-handle').style.left = `${e.target.value}%`;
      });

      const runBtn = panel.querySelector('#imc-run');
      runBtn.disabled = false;
      runBtn.textContent = queue.length > 1 ? `Compress ${queue.length} Images` : 'Save Image';
      refreshPreview();
    };

    const addFiles = (newFiles) => {
      for (const f of newFiles) {
        if (isImageType(detectFileType(f))) queue.push({ id: crypto.randomUUID(), origOrder: ++uploadSeq, file: f, url: trackUrl(f) });
        else showToast(`Images only: ${f.name}`, 'warning');
      }
      renderWorkspace();
    };

    panel.innerHTML = `
      <div class="field"><label class="field-label"><span>Quality</span><span class="range-value" id="imc-qv">80%</span></label><input type="range" class="range" id="imc-q" min="10" max="98" value="80"></div>
      <div class="field">
        <label class="field-label">Target KB</label>
        <input type="number" class="input" id="imc-kb" min="0" placeholder="Auto" style="margin-bottom:7px;">
        <div class="quick-chips">
          <button type="button" class="qchip" data-ikb="">Auto</button>
          <button type="button" class="qchip" data-ikb="50">50 KB</button>
          <button type="button" class="qchip" data-ikb="100">100 KB</button>
          <button type="button" class="qchip" data-ikb="200">200 KB</button>
          <button type="button" class="qchip" data-ikb="500">500 KB</button>
        </div>
      </div>
      <details class="tool-settings">
        <summary>⚙ Settings</summary>
        <div class="tool-settings-body">
          <div class="field"><label class="field-label">Format</label>
            <select class="select" id="imc-fmt">
              <option value="auto" selected>Auto Best</option>
              <option value="webp">WEBP</option><option value="jpeg">JPG</option><option value="avif">AVIF</option><option value="png">PNG</option>
            </select>
          </div>
          <div class="field"><label class="field-label">Max Width (px)</label><input type="number" class="input" id="imc-mw" min="0" placeholder="Original"></div>
        </div>
      </details>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="imc-run" disabled>Save Image</button>
    `;

    panel.querySelectorAll('[data-ikb]').forEach(b => b.addEventListener('click', () => {
      panel.querySelector('#imc-kb').value = b.dataset.ikb;
      refreshPreview();
    }));
    ['#imc-fmt', '#imc-kb', '#imc-mw'].forEach(sel => panel.querySelector(sel).addEventListener('input', refreshPreview));
    panel.querySelector('#imc-q').addEventListener('input', e => { panel.querySelector('#imc-qv').textContent = `${e.target.value}%`; refreshPreview(); });

    panel.querySelector('#imc-run').addEventListener('click', async () => {
      if (!queue.length) return;
      const btn = panel.querySelector('#imc-run'); btn.disabled = true;
      const opts = getOpts();
      try {
        if (queue.length === 1 && lastPreviewRes) {
          const item = queue[0];
          ui.renderResultsCenter(results, {
            headline: 'Image Compressed', defaultSuffix: '_compressed',
            outputs: [{ originalName: item.file.name, ext: lastPreviewRes.ext, blob: lastPreviewRes.blob, originalSize: item.file.size, note: `${lastPreviewRes.width}×${lastPreviewRes.height}` }],
            onChainTool
          });
        } else {
          const tracker = ui.createProgressTracker(progress);
          const outputs = [];
          for (let i = 0; i < queue.length; i++) {
            const item = queue[i];
            tracker.update(i + 1, queue.length, item.file.name);
            await yieldToUI();
            const res = await conv.compressImageSmart(item.file, opts);
            outputs.push({ originalName: item.file.name, ext: res.ext, blob: res.blob, originalSize: item.file.size, note: `${res.width}×${res.height}` });
          }
          tracker.done('Done'); setTimeout(() => tracker.remove(), 600);
          ui.renderResultsCenter(results, { headline: `${outputs.length} Compressed`, defaultSuffix: '_compressed', outputs, zipName: 'compressed_images.zip', onChainTool });
        }
      } catch (err) { showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    renderWorkspace(); if (initialFiles.length) addFiles(initialFiles);
    return () => stripSortable?.destroy?.();
  }

  /* ----------------------------------------------------------------------
     6. DATA CONVERTER (TableConvert Inline-Editable Table + SQL/XML/JSON/XLSX!)
     ---------------------------------------------------------------------- */
  function mountDataConverter(root, { initialFiles = [] }) {
    const { main, panel, results } = makeTwoCol(root);
    let parsed = null, sourceName = 'data', targetFmt = 'json', lastOut = null, viewMode = 'table';

    main.innerHTML = `
      <div class="toolbar-strip">
        <div class="toolbar-group"><strong>Input</strong><span class="fmt-chip hidden" id="dc-dims"></span></div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-secondary btn-xs" id="dc-sample">Sample</button>
          <label class="btn btn-secondary btn-xs" style="cursor:pointer;">Open File<input type="file" class="sr-only" id="dc-file" accept=".csv,.tsv,.json,.xlsx,.xls,.ods"></label>
        </div>
      </div>
      <textarea class="textarea" id="dc-input" style="min-height:120px;" placeholder="Paste CSV, TSV, or JSON…"></textarea>
      <div class="toolbar-strip" style="margin-top:12px;margin-bottom:6px;">
        <div class="seg-group" id="dc-view-seg" style="max-width:220px;">
          <button type="button" class="seg-btn active" data-dcv="table">Table</button>
          <button type="button" class="seg-btn" data-dcv="output">Output</button>
        </div>
        <button type="button" class="btn btn-secondary btn-xs hidden" id="dc-copy">Copy</button>
      </div>
      <div class="table-preview-wrap" id="dc-preview"></div>
      <textarea class="textarea hidden" id="dc-out-preview" readonly style="min-height:190px;"></textarea>
    `;

    panel.innerHTML = `
      <div class="field"><label class="field-label">Convert To</label>
        <div class="seg-group" style="margin-bottom:6px;">
          <button type="button" class="seg-btn active" data-dcf="json">JSON</button>
          <button type="button" class="seg-btn" data-dcf="xlsx">XLSX</button>
          <button type="button" class="seg-btn" data-dcf="csv">CSV</button>
          <button type="button" class="seg-btn" data-dcf="tsv">TSV</button>
        </div>
        <div class="seg-group">
          <button type="button" class="seg-btn" data-dcf="md">MD</button>
          <button type="button" class="seg-btn" data-dcf="html">HTML</button>
          <button type="button" class="seg-btn" data-dcf="sql">SQL</button>
          <button type="button" class="seg-btn" data-dcf="xml">XML</button>
        </div>
      </div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="dc-run">Download</button>
    `;

    const rebuildJsonFromRows = () => {
      if (!parsed?.rows?.length) return;
      const headers = parsed.rows[0].map((h, i) => String(h || `col_${i + 1}`));
      parsed.json = parsed.rows.slice(1).map(r => {
        const obj = {};
        headers.forEach((h, i) => { obj[h] = r[i] ?? ''; });
        return obj;
      });
    };

    const refreshOutputOnly = () => {
      const outEl = main.querySelector('#dc-out-preview');
      const copyBtn = main.querySelector('#dc-copy');
      if (!parsed?.rows?.length) { outEl.value = ''; copyBtn.classList.add('hidden'); return; }
      try {
        lastOut = conv.convertDataRows(parsed.rows, parsed.json, targetFmt);
        outEl.value = lastOut.preview ?? `(${targetFmt.toUpperCase()} binary ready — ${parsed.rows.length} rows)`;
        copyBtn.classList.toggle('hidden', !lastOut.preview);
      } catch (_) {}
    };

    const renderViews = () => {
      const tbl = main.querySelector('#dc-preview');
      const outEl = main.querySelector('#dc-out-preview');
      const dims = main.querySelector('#dc-dims');
      if (!parsed?.rows?.length) {
        tbl.innerHTML = '<div class="layer-empty">Paste data or click Sample to edit &amp; convert</div>';
        dims.classList.add('hidden');
        refreshOutputOnly();
        return;
      }
      dims.textContent = `${parsed.rows.length - 1} rows × ${parsed.rows[0].length} cols`;
      dims.classList.remove('hidden');

      tbl.innerHTML = `<table class="data-table"><thead><tr>${parsed.rows[0].map((c, ci) => `<th contenteditable="true" data-r="0" data-c="${ci}">${escapeHtml(c)}</th>`).join('')}</tr></thead><tbody>${parsed.rows.slice(1, 51).map((r, ri) => `<tr>${r.map((c, ci) => `<td contenteditable="true" data-r="${ri + 1}" data-c="${ci}">${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      tbl.querySelectorAll('[contenteditable]').forEach(cell => {
        cell.addEventListener('input', () => {
          const ri = parseInt(cell.dataset.r, 10), ci = parseInt(cell.dataset.c, 10);
          if (parsed?.rows?.[ri]) {
            parsed.rows[ri][ci] = cell.textContent;
            rebuildJsonFromRows();
            refreshOutputOnly();
          }
        });
      });

      refreshOutputOnly();
      tbl.classList.toggle('hidden', viewMode !== 'table');
      outEl.classList.toggle('hidden', viewMode !== 'output');
    };

    const parseText = async () => {
      const raw = main.querySelector('#dc-input').value;
      if (!raw.trim()) { parsed = null; renderViews(); return; }
      try { parsed = await conv.parseDataInput(raw, 'auto'); renderViews(); } catch (_) {}
    };

    main.querySelector('#dc-sample').addEventListener('click', () => {
      main.querySelector('#dc-input').value = 'id,name,city,score\n1,Aarav,Kathmandu,94\n2,Priya,Pokhara,89\n3,Rohan,Lalitpur,97';
      parseText();
    });
    main.querySelectorAll('[data-dcv]').forEach(b => b.addEventListener('click', () => {
      main.querySelectorAll('[data-dcv]').forEach(x => x.classList.remove('active'));
      b.classList.add('active'); viewMode = b.dataset.dcv; renderViews();
    }));
    panel.querySelectorAll('[data-dcf]').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('[data-dcf]').forEach(x => x.classList.remove('active'));
      b.classList.add('active'); targetFmt = b.dataset.dcf; refreshOutputOnly();
    }));
    main.querySelector('#dc-copy').addEventListener('click', async () => {
      if (lastOut?.preview) { try { await navigator.clipboard.writeText(lastOut.preview); showToast('Copied', 'success', 1600); } catch (_) {} }
    });
    main.querySelector('#dc-input').addEventListener('input', parseText);
    main.querySelector('#dc-file').addEventListener('change', async e => {
      const f = e.target.files?.[0]; if (!f) return;
      try {
        sourceName = getBaseName(f.name); parsed = await conv.parseDataInput(f, 'auto');
        if (['json', 'csv'].includes(detectFileType(f))) main.querySelector('#dc-input').value = await f.text();
        renderViews();
      } catch (err) { showToast(err.message, 'error'); }
      e.target.value = '';
    });
    panel.querySelector('#dc-run').addEventListener('click', async () => {
      try {
        if (!parsed) {
          if (!main.querySelector('#dc-input').value.trim()) return showToast('Enter or open data first.', 'warning');
          parsed = await conv.parseDataInput(main.querySelector('#dc-input').value, 'auto');
        }
        const out = conv.convertDataRows(parsed.rows, parsed.json, targetFmt);
        ui.renderResultsCenter(results, { headline: 'Converted', outputs: [{ originalName: `${sourceName}.${out.ext}`, ext: out.ext, blob: out.blob, note: `${parsed.rows.length} rows`, textContent: out.preview ?? undefined }] });
      } catch (err) { showToast(err.message, 'error'); }
    });
    renderViews();
    if (initialFiles.length) { sourceName = getBaseName(initialFiles[0].name); conv.parseDataInput(initialFiles[0], 'auto').then(r => { parsed = r; renderViews(); }).catch(() => {}); }
  }

  /* ----------------------------------------------------------------------
     7. MARKDOWN ↔ HTML (StackEdit Formatting Bar + Scroll Sync + Read Time)
     ---------------------------------------------------------------------- */
  function mountMarkdownConverter(root, { initialFiles = [] }) {
    const { main, panel, results } = makeTwoCol(root);
    let sourceName = 'document', previewTab = 'render', lastOut = null;

    main.innerHTML = `
      <div class="toolbar-strip">
        <div class="toolbar-group" id="mk-bar">
          <button type="button" class="md-fmt-btn" data-sn="# ">H1</button>
          <button type="button" class="md-fmt-btn" data-sn="**" data-end="**"><strong>B</strong></button>
          <button type="button" class="md-fmt-btn" data-sn="*" data-end="*"><em>I</em></button>
          <button type="button" class="md-fmt-btn" data-sn="[" data-end="](https://)">🔗</button>
          <button type="button" class="md-fmt-btn" data-sn="> ">❝</button>
          <button type="button" class="md-fmt-btn" data-sn="- ">•</button>
          <button type="button" class="md-fmt-btn" data-sn="\`" data-end="\`">&lt;/&gt;</button>
        </div>
        <div class="toolbar-group">
          <span class="fmt-chip" id="mk-stats">0 words</span>
          <label class="btn btn-secondary btn-xs" style="cursor:pointer;">Open File<input type="file" class="sr-only" id="mk-file" accept=".md,.markdown,.html,.htm,.txt"></label>
        </div>
      </div>
      <textarea class="textarea" id="mk-input" style="min-height:175px;" placeholder="Write or paste Markdown, HTML, or text…"></textarea>
      <div class="toolbar-strip" style="margin-top:12px;margin-bottom:6px;">
        <div class="seg-group" style="max-width:220px;">
          <button type="button" class="seg-btn active" data-mkv="render">Preview</button>
          <button type="button" class="seg-btn" data-mkv="code">Output</button>
        </div>
        <button type="button" class="btn btn-secondary btn-xs" id="mk-copy">Copy</button>
      </div>
      <div class="md-preview" id="mk-preview" style="min-height:140px;"></div>
      <textarea class="textarea hidden" id="mk-code" readonly style="min-height:160px;"></textarea>
    `;
    panel.innerHTML = `
      <div class="row-2">
        <div class="field"><label class="field-label">From</label><select class="select" id="mk-from"><option value="md" selected>Markdown</option><option value="html">HTML</option><option value="text">Text</option></select></div>
        <div class="field"><label class="field-label">To</label><select class="select" id="mk-to"><option value="html" selected>HTML</option><option value="md">Markdown</option><option value="text">Text</option></select></div>
      </div>
      <button type="button" class="btn btn-secondary btn-sm btn-block" id="mk-swap" style="margin-bottom:10px;">⇄ Swap</button>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="mk-run">Download</button>
    `;

    const ta = main.querySelector('#mk-input');
    const pv = main.querySelector('#mk-preview');
    const cd = main.querySelector('#mk-code');

    main.querySelectorAll('#mk-bar [data-sn]').forEach(b => b.addEventListener('click', () => {
      insertMdSnippet(ta, b.dataset.sn, b.dataset.end || '');
    }));

    // Synchronized scroll from editor to preview
    ta.addEventListener('scroll', () => {
      const denom = Math.max(1, ta.scrollHeight - ta.clientHeight);
      const ratio = ta.scrollTop / denom;
      pv.scrollTop = ratio * Math.max(0, pv.scrollHeight - pv.clientHeight);
    }, { passive: true });

    const refresh = () => {
      const raw = ta.value;
      const wc = raw.trim() ? raw.trim().split(/\s+/).length : 0;
      const mins = Math.max(1, Math.ceil(wc / 200));
      main.querySelector('#mk-stats').textContent = wc ? `${wc}w · ~${mins}m` : '0 words';
      lastOut = conv.convertMarkup(raw, panel.querySelector('#mk-from').value, panel.querySelector('#mk-to').value);
      pv.innerHTML = raw.trim() ? (lastOut.rendered ? sanitizeHtml(lastOut.rendered) : `<div style="white-space:pre-wrap;">${escapeHtml(lastOut.text)}</div>`) : '<span style="color:var(--text-tertiary);font-size:0.84rem;">Live preview…</span>';
      cd.value = lastOut.text || '';
      pv.classList.toggle('hidden', previewTab !== 'render');
      cd.classList.toggle('hidden', previewTab !== 'code');
    };

    main.querySelectorAll('[data-mkv]').forEach(b => b.addEventListener('click', () => {
      main.querySelectorAll('[data-mkv]').forEach(x => x.classList.remove('active'));
      b.classList.add('active'); previewTab = b.dataset.mkv; refresh();
    }));
    main.querySelector('#mk-copy').addEventListener('click', async () => {
      if (lastOut?.text) { try { await navigator.clipboard.writeText(lastOut.text); showToast('Copied', 'success', 1600); } catch (_) {} }
    });
    ta.addEventListener('input', refresh);
    panel.querySelector('#mk-from').addEventListener('change', refresh);
    panel.querySelector('#mk-to').addEventListener('change', refresh);
    panel.querySelector('#mk-swap').addEventListener('click', () => {
      const f = panel.querySelector('#mk-from'), t = panel.querySelector('#mk-to');
      const tmp = f.value; f.value = t.value; t.value = tmp;
      if (lastOut?.text) ta.value = lastOut.text;
      refresh();
    });
    main.querySelector('#mk-file').addEventListener('change', async e => {
      const f = e.target.files?.[0]; if (!f) return;
      sourceName = getBaseName(f.name); ta.value = await f.text();
      const d = detectFileType(f); panel.querySelector('#mk-from').value = d === 'html' ? 'html' : d === 'md' ? 'md' : 'text';
      refresh(); e.target.value = '';
    });
    panel.querySelector('#mk-run').addEventListener('click', () => {
      if (!ta.value.trim()) return showToast('Enter content first.', 'warning');
      const out = conv.convertMarkup(ta.value, panel.querySelector('#mk-from').value, panel.querySelector('#mk-to').value);
      const mime = out.ext === 'html' ? 'text/html' : out.ext === 'md' ? 'text/markdown' : 'text/plain';
      ui.renderResultsCenter(results, { headline: 'Converted', outputs: [{ originalName: `${sourceName}.${out.ext}`, ext: out.ext, blob: new Blob([out.text], { type: mime }), textContent: out.text }] });
    });
    refresh();
    if (initialFiles.length) initialFiles[0].text().then(t => { sourceName = getBaseName(initialFiles[0].name); ta.value = t; refresh(); });
  }

  /* ----------------------------------------------------------------------
     8. ZIP ARCHIVE (Dual Mode + Live Search + In-Browser File Preview!)
     ---------------------------------------------------------------------- */
  function mountZipUtility(root, { initialFiles = [] }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let mode = 'create', filesToZip = [], currentZip = null, zipSearch = '', uploadSeq = 0, zipSortable = null;

    const pushZipFiles = (fs) => {
      for (const f of fs) filesToZip.push({ id: crypto.randomUUID(), origOrder: ++uploadSeq, file: f });
    };

    const syncZipNums = (orderedEls, cloneInfo = null) => {
      const idMap = new Map(filesToZip.map(x => [x.id, x]));
      orderedEls.forEach((el, idx) => {
        const entry = idMap.get(el.dataset.id);
        const orig = entry ? entry.origOrder : (idx + 1);
        const pos = idx + 1;
        const moved = pos !== orig;
        const applyTo = (rowEl) => {
          const badge = rowEl.querySelector('.zip-entry-order');
          if (badge) {
            badge.textContent = String(orig);
            badge.classList.toggle('is-moved', moved);
            badge.title = moved ? `File #${orig} (now at position ${pos})` : `File #${orig}`;
          }
        };
        applyTo(el);
        if (cloneInfo?.clone && cloneInfo.draggingEl === el) applyTo(cloneInfo.clone);
      });
    };

    const renderExtractList = () => {
      const list = main.querySelector('#uz-list');
      if (!list || !currentZip) return;
      const q = zipSearch.trim().toLowerCase();
      const filtered = q ? currentZip.entries.filter(en => en.name.toLowerCase().includes(q)) : currentZip.entries;
      list.innerHTML = '';
      if (!filtered.length) { list.innerHTML = '<div class="layer-empty">No matching files</div>'; return; }
      filtered.forEach(en => {
        const ext = (en.name.split('.').pop() || '').toLowerCase();
        const canPrev = ext === 'pdf' || isImageType(ext) || ['txt', 'md', 'json', 'csv', 'html', 'xml', 'sql', 'js', 'css'].includes(ext);
        const row = document.createElement('div'); row.className = 'zip-entry';
        row.innerHTML = `<span class="zip-entry-name">${escapeHtml(en.name)}</span><div style="display:flex;align-items:center;gap:6px;"><span class="zip-entry-size">${formatBytes(en.size)}</span>${canPrev ? `<button type="button" class="btn btn-secondary btn-xs" data-za="prev" title="Preview">👁</button>` : ''}<button type="button" class="btn btn-success btn-xs" data-za="save">Save</button></div>`;
        row.querySelector('[data-za="prev"]')?.addEventListener('click', async () => {
          const blob = await en.entry.async('blob');
          const txt = ['txt', 'md', 'json', 'csv', 'html', 'xml', 'sql', 'js', 'css'].includes(ext) ? await blob.text() : undefined;
          ui.openPreviewModal(blob, en.name.split('/').pop() || en.name, ext, txt);
        });
        row.querySelector('[data-za="save"]').addEventListener('click', async () => {
          downloadBlob(await en.entry.async('blob'), en.name.split('/').pop() || 'file');
        });
        list.appendChild(row);
      });
    };

    const render = () => {
      zipSortable?.destroy?.();
      zipSortable = null;
      if (mode === 'create') {
        if (!filesToZip.length) {
          uploadSeq = 0;
          ui.renderDropZone(main, { title: 'Drop files to zip', desc: '', accept: '*/*', multiple: true, id: 'zp-drop' }, fs => { pushZipFiles(fs); render(); panel.querySelector('#zp-run').disabled = false; });
        } else {
          const totalSz = filesToZip.reduce((s, it) => s + it.file.size, 0);
          main.innerHTML = `<div class="toolbar-strip"><div class="toolbar-group"><strong>${filesToZip.length} file${filesToZip.length > 1 ? 's' : ''} · ${formatBytes(totalSz)}</strong>${filesToZip.length > 1 ? `<span class="sort-hint-pill">⠿ Drag · Hold on mobile</span>` : ''}</div><button type="button" class="btn btn-danger btn-xs" id="zp-clr">Clear</button></div><div class="zip-entry-list" id="zp-list"></div><div id="zp-add" style="margin-top:11px;"></div>`;
          const list = main.querySelector('#zp-list');
          filesToZip.forEach((entry, idx) => {
            const pos = idx + 1;
            const moved = pos !== entry.origOrder;
            const row = document.createElement('div');
            row.className = 'zip-entry is-draggable';
            row.dataset.id = entry.id;
            row.innerHTML = `<div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;"><span class="drag-grip" title="Drag to reorder">⋮⋮</span><span class="zip-entry-order ${moved ? 'is-moved' : ''}" title="${moved ? `File #${entry.origOrder} (now at position ${pos})` : `File #${entry.origOrder}`}">${entry.origOrder}</span><span class="zip-entry-name">${escapeHtml(entry.file.name)}</span></div><div style="display:flex;align-items:center;gap:8px;"><span class="zip-entry-size">${formatBytes(entry.file.size)}</span><button type="button" class="btn btn-danger btn-xs">✕</button></div>`;
            row.querySelector('button').addEventListener('click', (e) => {
              e.stopPropagation();
              filesToZip = filesToZip.filter(x => x.id !== entry.id);
              render();
              panel.querySelector('#zp-run').disabled = !filesToZip.length;
            });
            list.appendChild(row);
          });
          if (filesToZip.length > 1) {
            zipSortable = ui.enableSmoothSort(list, {
              itemSelector: ':scope > .zip-entry',
              axis: 'y',
              liftScale: 0.96,
              getId: el => el.dataset.id,
              onLiveReorder: (orderedEls, cloneInfo) => syncZipNums(orderedEls, cloneInfo),
              onReorder: (orderedIds, orderedEls) => {
                filesToZip.sort((a, b) => orderedIds.indexOf(a.id) - orderedIds.indexOf(b.id));
                syncZipNums(orderedEls);
              }
            });
          }
          main.querySelector('#zp-clr').addEventListener('click', () => { filesToZip = []; uploadSeq = 0; render(); panel.querySelector('#zp-run').disabled = true; });
          ui.renderDropZone(main.querySelector('#zp-add'), { title: '+ Add files', desc: '', accept: '*/*', multiple: true, compact: true, id: 'zp-add-in' }, fs => { pushZipFiles(fs); render(); });
        }
      } else {
        if (!currentZip) {
          ui.renderDropZone(main, { title: 'Drop a .ZIP file', desc: '', accept: '.zip', id: 'uz-drop' }, async fs => {
            try { currentZip = await conv.inspectZip(fs[0]); currentZip.name = fs[0].name; zipSearch = ''; render(); }
            catch (err) { showToast(err.message, 'error'); }
          });
        } else {
          main.innerHTML = `
            <div class="toolbar-strip">
              <strong>${escapeHtml(currentZip.name)} · ${currentZip.entries.length} files</strong>
              <div class="toolbar-group">
                <input type="search" class="input" id="uz-search" placeholder="Search ZIP…" style="width:155px;padding:5px 9px;font-size:0.78rem;">
                <button type="button" class="btn btn-secondary btn-xs" id="uz-chg">Change</button>
              </div>
            </div>
            <div class="zip-entry-list" id="uz-list"></div>
          `;
          main.querySelector('#uz-search').addEventListener('input', e => { zipSearch = e.target.value; renderExtractList(); });
          main.querySelector('#uz-chg').addEventListener('click', () => { currentZip = null; render(); });
          renderExtractList();
        }
      }
    };

    panel.innerHTML = `
      <div class="seg-group" style="margin-bottom:13px;">
        <button type="button" class="seg-btn active" data-zm="create">Create</button>
        <button type="button" class="seg-btn" data-zm="extract">Extract</button>
      </div>
      <div id="zp-c">
        <details class="tool-settings">
          <summary>⚙ Settings</summary>
          <div class="tool-settings-body">
            <div class="field"><label class="field-label">Archive Name</label><input class="input" id="zp-name" value="archive"></div>
            <div class="field"><label class="field-label"><span>Compression</span><span class="range-value" id="zp-lvl-v">6</span></label><input type="range" class="range" id="zp-lvl" min="0" max="9" value="6"></div>
          </div>
        </details>
        <button type="button" class="btn btn-primary btn-lg btn-block" id="zp-run" disabled>Create ZIP</button>
      </div>
    `;

    panel.querySelectorAll('[data-zm]').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('[data-zm]').forEach(x => x.classList.remove('active'));
      b.classList.add('active'); mode = b.dataset.zm;
      panel.querySelector('#zp-c').classList.toggle('hidden', mode !== 'create');
      render();
    }));
    panel.querySelector('#zp-lvl').addEventListener('input', e => { panel.querySelector('#zp-lvl-v').textContent = e.target.value; });
    panel.querySelector('#zp-run').addEventListener('click', async () => {
      if (!filesToZip.length) return;
      const btn = panel.querySelector('#zp-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const rawFiles = filesToZip.map(x => x.file);
        const blob = await conv.createZipFromFiles(rawFiles, parseInt(panel.querySelector('#zp-lvl').value, 10) || 6, (c, t, m) => tracker.update(c, t, m));
        tracker.done('Done'); setTimeout(() => tracker.remove(), 600);
        ui.renderResultsCenter(results, { headline: 'ZIP Ready', outputs: [{ originalName: `${panel.querySelector('#zp-name').value || 'archive'}.zip`, ext: 'zip', blob, originalSize: rawFiles.reduce((s, f) => s + f.size, 0), note: `${rawFiles.length} files` }] });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });
    if (initialFiles.length) {
      if (detectFileType(initialFiles[0]) === 'zip') {
        mode = 'extract';
        panel.querySelectorAll('[data-zm]').forEach(x => x.classList.toggle('active', x.dataset.zm === 'extract'));
        panel.querySelector('#zp-c').classList.add('hidden');
        conv.inspectZip(initialFiles[0]).then(z => { currentZip = z; currentZip.name = initialFiles[0].name; render(); });
      } else { pushZipFiles(initialFiles); panel.querySelector('#zp-run').disabled = false; render(); }
    } else render();
    return () => zipSortable?.destroy?.();
  }

  /* ----------------------------------------------------------------------
     9. RESIZE IMAGE (Samsung-Style Crop/Rotate + %/KB Target + Max Quality)
     ---------------------------------------------------------------------- */
  function mountResizeImage(root, { initialFiles = [], onChainTool }) {
    const { main, panel, results } = makeTwoCol(root);

    const RATIO_PRESETS = [
      { id: 'free',  label: 'Free',     ratio: null },
      { id: '2x2',   label: '2×2"',     ratio: 1 },
      { id: '35x45', label: '35×45 mm', ratio: 35 / 45 },
      { id: '4x6',   label: '4×6"',     ratio: 4 / 6 },
      { id: '16x9',  label: '16:9',     ratio: 16 / 9 },
      { id: '4x5',   label: '4:5',      ratio: 4 / 5 }
    ];

    const FORMAT_OPTIONS = [
      { id: 'jpg',  label: 'JPG' },
      { id: 'jpeg', label: 'JPEG' },
      { id: 'png',  label: 'PNG' },
      { id: 'webp', label: 'WEBP' },
      { id: 'avif', label: 'AVIF' },
      { id: 'bmp',  label: 'BMP' }
    ];

    const defaultEdit = () => ({
      rot90: 0,
      straighten: 0,
      flipH: false,
      flipV: false,
      crop: { x: 0, y: 0, w: 1, h: 1 },
      ratioId: 'free',
      ratioFlipped: false
    });

    const cloneEdit = (e) => ({
      rot90: e.rot90,
      straighten: e.straighten,
      flipH: e.flipH,
      flipV: e.flipV,
      crop: { x: e.crop.x, y: e.crop.y, w: e.crop.w, h: e.crop.h },
      ratioId: e.ratioId,
      ratioFlipped: e.ratioFlipped
    });

    let sourceFile = null;
    let sourceImg = null;
    let uploadedFmt = 'jpg';
    let outputFmt = 'jpg';
    let activeTab = 'resize'; // 'crop' | 'resize' | 'filetype'
    let cropMode = false;
    let committed = defaultEdit();
    let draft = defaultEdit();

    // Resize settings
    let resizeKind = 'original'; // 'original' | 'percent' | 'target'
    let reducePct = 0;           // 0 | 25 | 50 | 75 | custom 1..95
    let targetVal = '';
    let targetUnit = 'KB';       // 'KB' | 'MB'

    // Live computation state
    let workingCanvas = null;
    let workingBaseBytes = 0;
    let lastResult = null;
    let lastPreviewUrl = null;
    let estSeq = 0;
    let estTimer = null;
    let cropCleanup = null;

    const detectUploadedFmt = (file) => {
      const ext = (file?.name?.split('.').pop() || '').toLowerCase();
      if (['jpg', 'jpeg', 'png', 'webp', 'avif', 'bmp'].includes(ext)) return ext;
      const t = detectFileType(file);
      if (t === 'jpeg') return 'jpg';
      if (['png', 'webp', 'bmp'].includes(t)) return t;
      return 'jpg';
    };

    const getLockedRatio = (cfg) => {
      const p = RATIO_PRESETS.find(r => r.id === cfg.ratioId);
      if (!p || !p.ratio) return null;
      return cfg.ratioFlipped && p.ratio !== 1 ? (1 / p.ratio) : p.ratio;
    };

    const isEdited = (cfg) =>
      cfg.rot90 !== 0 || cfg.straighten !== 0 || cfg.flipH || cfg.flipV ||
      cfg.crop.x > 0.002 || cfg.crop.y > 0.002 || cfg.crop.w < 0.998 || cfg.crop.h < 0.998;

    const buildOrientedCanvas = (cfg) => {
      const natW = sourceImg.naturalWidth || sourceImg.width;
      const natH = sourceImg.naturalHeight || sourceImg.height;
      const rot = ((cfg.rot90 % 360) + 360) % 360;
      const swap = rot === 90 || rot === 270;
      const baseW = swap ? natH : natW;
      const baseH = swap ? natW : natH;

      const c = document.createElement('canvas');
      c.width = baseW;
      c.height = baseH;
      const ctx = c.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      // Auto-zoom inscription when straightening so no empty corners ever appear (Samsung Gallery style)
      const radFine = (cfg.straighten * Math.PI) / 180;
      const absSin = Math.abs(Math.sin(radFine));
      const absCos = Math.abs(Math.cos(radFine));
      const autoZoom = cfg.straighten
        ? Math.max(absCos + (baseH / baseW) * absSin, absCos + (baseW / baseH) * absSin)
        : 1;

      ctx.save();
      ctx.translate(baseW / 2, baseH / 2);
      ctx.scale((cfg.flipH ? -1 : 1) * autoZoom, (cfg.flipV ? -1 : 1) * autoZoom);
      ctx.rotate(((rot + cfg.straighten) * Math.PI) / 180);
      ctx.drawImage(sourceImg, -natW / 2, -natH / 2, natW, natH);
      ctx.restore();
      return c;
    };

    const buildWorkingCanvas = (cfg) => {
      const oriented = buildOrientedCanvas(cfg);
      const sx = Math.max(0, Math.min(oriented.width - 1, Math.round(cfg.crop.x * oriented.width)));
      const sy = Math.max(0, Math.min(oriented.height - 1, Math.round(cfg.crop.y * oriented.height)));
      const sw = Math.max(1, Math.min(oriented.width - sx, Math.round(cfg.crop.w * oriented.width)));
      const sh = Math.max(1, Math.min(oriented.height - sy, Math.round(cfg.crop.h * oriented.height)));
      if (sx === 0 && sy === 0 && sw === oriented.width && sh === oriented.height) return oriented;
      const out = document.createElement('canvas');
      out.width = sw;
      out.height = sh;
      const octx = out.getContext('2d');
      octx.drawImage(oriented, sx, sy, sw, sh, 0, 0, sw, sh);
      return out;
    };

    const fitCenteredCropForRatio = (orientedW, orientedH, ratio) => {
      if (!ratio) return { x: 0, y: 0, w: 1, h: 1 };
      const imgAspect = orientedW / orientedH;
      let wNorm, hNorm;
      if (imgAspect > ratio) {
        hNorm = 0.92;
        wNorm = (hNorm * orientedH * ratio) / orientedW;
        if (wNorm > 0.96) { wNorm = 0.96; hNorm = (wNorm * orientedW / ratio) / orientedH; }
      } else {
        wNorm = 0.92;
        hNorm = (wNorm * orientedW / ratio) / orientedH;
        if (hNorm > 0.96) { hNorm = 0.96; wNorm = (hNorm * orientedH * ratio) / orientedW; }
      }
      return {
        x: Math.max(0, (1 - wNorm) / 2),
        y: Math.max(0, (1 - hNorm) / 2),
        w: Math.min(1, wNorm),
        h: Math.min(1, hNorm)
      };
    };

    const getTargetBytes = () => {
      if (resizeKind === 'percent' && reducePct > 0) {
        const refBytes = (!isEdited(committed) && outputFmt === uploadedFmt)
          ? sourceFile.size
          : (workingBaseBytes || sourceFile.size);
        return Math.max(4096, Math.round(refBytes * (1 - Math.min(95, Math.max(1, reducePct)) / 100)));
      }
      if (resizeKind === 'target') {
        const num = parseFloat(targetVal);
        if (Number.isFinite(num) && num > 0) {
          return Math.max(4096, Math.round(num * (targetUnit === 'MB' ? 1024 * 1024 : 1024)));
        }
      }
      return 0;
    };

    const renderEstimateStrip = (loading = false) => {
      const strip = main.querySelector('#ri-est-card');
      if (!strip || !sourceFile) return;

      if (loading || !lastResult) {
        strip.innerHTML = `
          <div class="ri-est-loading">
            <div class="spinner dark" style="width:16px;height:16px;border-width:2px;"></div>
            <span>Optimizing &amp; estimating max quality…</span>
          </div>
        `;
        return;
      }

      const refBytes = (!isEdited(committed) && outputFmt === uploadedFmt)
        ? sourceFile.size
        : (workingBaseBytes || sourceFile.size);
      const outBytes = lastResult.blob.size;
      const diffPct = refBytes > 0 ? Math.round((1 - outBytes / refBytes) * 100) : 0;
      const targetB = getTargetBytes();
      const underTarget = targetB > 0 && outBytes <= targetB;
      const qScore = lastResult.qualityScore;
      const qColor = qScore >= 85 ? '#059669' : qScore >= 68 ? '#2563eb' : '#d97706';

      strip.innerHTML = `
        <div class="ri-est-grid">
          <div class="ri-est-metric">
            <span class="ri-est-k">Estimated Size</span>
            <div class="ri-est-v-row">
              <strong class="ri-est-v" id="ri-out-size">${formatBytes(outBytes)}</strong>
              ${diffPct > 0
                ? `<span class="savings-badge">-${diffPct}%</span>`
                : diffPct < 0
                  ? `<span class="savings-badge warn">+${Math.abs(diffPct)}%</span>`
                  : `<span class="fmt-chip">Original</span>`}
              ${underTarget ? `<span class="ri-fit-badge">✓ Under limit</span>` : ''}
            </div>
          </div>
          <div class="ri-est-metric">
            <span class="ri-est-k">Output &amp; Format</span>
            <div class="ri-est-v-row">
              <strong class="ri-est-sub">${lastResult.width} × ${lastResult.height} px</strong>
              <span class="fmt-chip">${lastResult.ext.toUpperCase()}</span>
            </div>
          </div>
          <div class="ri-est-metric">
            <span class="ri-est-k">Estimated Quality</span>
            <div class="ri-est-v-row">
              <strong class="ri-est-sub" style="color:${qColor};">${qScore}% · ${escapeHtml(lastResult.qualityLabel)}</strong>
            </div>
            <div class="ri-q-track"><div class="ri-q-fill" style="width:${qScore}%;background:${qColor};"></div></div>
          </div>
        </div>
      `;

      // Also update subtle target hint inside Resize panel if visible
      const hint = panel.querySelector('#ri-resize-hint');
      if (hint) {
        if (resizeKind === 'percent' && reducePct > 0) {
          hint.textContent = `Target ≤ ${formatBytes(targetB)} (reduced by ${reducePct}%) · Result: ${formatBytes(outBytes)}`;
        } else if (resizeKind === 'target' && targetB > 0) {
          hint.textContent = outBytes <= targetB
            ? `✓ Fits under ${targetVal} ${targetUnit} · Output: ${formatBytes(outBytes)}`
            : `Closest smallest output: ${formatBytes(outBytes)}`;
        } else {
          hint.textContent = `Full quality · ${formatBytes(outBytes)} (${lastResult.width} × ${lastResult.height} px)`;
        }
      }
    };

    const scheduleEstimate = (immediate = false) => {
      if (!sourceImg) return;
      clearTimeout(estTimer);
      const run = async () => {
        const mySeq = ++estSeq;
        renderEstimateStrip(true);
        try {
          workingCanvas = buildWorkingCanvas(committed);
          const targetB = getTargetBytes();
          const untouchedOriginal = !isEdited(committed) && outputFmt === uploadedFmt && targetB === 0;
          let res;
          if (untouchedOriginal) {
            workingBaseBytes = sourceFile.size;
            res = {
              blob: sourceFile,
              ext: uploadedFmt,
              mime: sourceFile.type || 'image/jpeg',
              width: workingCanvas.width,
              height: workingCanvas.height,
              qualityUsed: 1,
              scaleUsed: 1,
              qualityScore: 100,
              qualityLabel: 'Original'
            };
          } else {
            // Measure full-quality base size of the cropped/rotated working canvas for accurate % reduction
            const baseRes = await conv.optimizeCanvasMaxQuality(workingCanvas, {
              format: outputFmt,
              targetBytes: 0
            });
            if (mySeq !== estSeq) return;
            workingBaseBytes = baseRes.blob.size;
            const effectiveTarget = getTargetBytes();
            res = effectiveTarget > 0
              ? await conv.optimizeCanvasMaxQuality(workingCanvas, { format: outputFmt, targetBytes: effectiveTarget })
              : baseRes;
          }
          if (mySeq !== estSeq) return;

          lastResult = res;
          if (lastPreviewUrl) { try { URL.revokeObjectURL(lastPreviewUrl); } catch (_) {} }
          lastPreviewUrl = URL.createObjectURL(res.blob);

          const previewImg = main.querySelector('#ri-preview-img');
          if (previewImg && !cropMode) previewImg.src = lastPreviewUrl;

          renderEstimateStrip(false);
          const dlBtn = panel.querySelector('#ri-download');
          if (dlBtn) dlBtn.disabled = false;
        } catch (err) {
          if (mySeq === estSeq) showToast(err.message || 'Optimization failed.', 'error');
        }
      };
      if (immediate) run();
      else estTimer = setTimeout(run, 140);
    };

    const enterCropMode = () => {
      if (!sourceImg) return;
      draft = cloneEdit(committed);
      cropMode = true;
      activeTab = 'crop';
      renderPanel();
      renderStage();
    };

    const commitCropMode = () => {
      committed = cloneEdit(draft);
      cropMode = false;
      activeTab = 'resize';
      cropCleanup?.();
      cropCleanup = null;
      renderPanel();
      renderStage();
      scheduleEstimate(true);
    };

    const cancelCropMode = () => {
      cropMode = false;
      activeTab = 'resize';
      cropCleanup?.();
      cropCleanup = null;
      renderPanel();
      renderStage();
    };

    const renderStage = () => {
      cropCleanup?.();
      cropCleanup = null;

      if (!sourceFile || !sourceImg) {
        ui.renderDropZone(main, {
          title: 'Drop an image to resize',
          desc: 'JPG · JPEG · PNG · WEBP · AVIF · BMP',
          accept: '.jpg,.jpeg,.png,.webp,.gif,.bmp,.avif',
          multiple: false,
          id: 'ri-drop'
        }, fs => loadFile(fs[0]));
        return;
      }

      const natW = sourceImg.naturalWidth || sourceImg.width;
      const natH = sourceImg.naturalHeight || sourceImg.height;
      const editedFlag = isEdited(committed);

      if (!cropMode) {
        main.innerHTML = `
          <div class="file-pill-bar">
            <div class="toolbar-group">
              <strong>${escapeHtml(sourceFile.name)}</strong>
              <span class="fmt-chip" id="ri-orig-meta">${formatBytes(sourceFile.size)} · ${natW} × ${natH} · ${uploadedFmt.toUpperCase()}</span>
              ${editedFlag ? `<span class="savings-badge">Edited</span>` : ''}
            </div>
            <div class="toolbar-group">
              <button type="button" class="btn btn-secondary btn-xs" id="ri-quick-crop">✂ Crop / Rotate</button>
              <button type="button" class="btn btn-secondary btn-xs" id="ri-change">Change</button>
            </div>
          </div>

          <div class="ri-preview-stage">
            <img id="ri-preview-img" src="${lastPreviewUrl || ''}" alt="${escapeHtml(sourceFile.name)}">
          </div>

          <div class="ri-est-card" id="ri-est-card"></div>
        `;
        main.querySelector('#ri-quick-crop').addEventListener('click', enterCropMode);
        main.querySelector('#ri-change').addEventListener('click', resetTool);
        renderEstimateStrip(!lastResult);
        return;
      }

      // ---- Samsung Gallery-Style Interactive Crop & Rotate Mode ----
      const activeRatio = getLockedRatio(draft);
      main.innerHTML = `
        <div class="file-pill-bar">
          <div class="toolbar-group">
            <strong>Crop &amp; Rotate</strong>
            <span class="fmt-chip" id="ri-crop-dims"></span>
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-secondary btn-xs" id="ri-crop-reset">Reset</button>
            <button type="button" class="btn btn-secondary btn-xs" id="ri-crop-cancel">Cancel</button>
            <button type="button" class="btn btn-success btn-xs" id="ri-crop-done-top">✓ Done</button>
          </div>
        </div>

        <div class="ri-crop-stage" id="ri-crop-stage">
          <div class="ri-crop-canvas-wrap" id="ri-crop-wrap">
            <canvas id="ri-crop-canvas"></canvas>
            <div class="ri-crop-scrim" id="ri-crop-scrim"></div>
            <div class="ri-crop-box" id="ri-crop-box">
              <div class="ri-crop-grid">
                <span class="ri-g-v1"></span><span class="ri-g-v2"></span>
                <span class="ri-g-h1"></span><span class="ri-g-h2"></span>
              </div>
              <span class="ri-crop-pill" id="ri-crop-pill"></span>
              <div class="ri-handle nw" data-h="nw"></div>
              <div class="ri-handle n"  data-h="n"></div>
              <div class="ri-handle ne" data-h="ne"></div>
              <div class="ri-handle e"  data-h="e"></div>
              <div class="ri-handle se" data-h="se"></div>
              <div class="ri-handle s"  data-h="s"></div>
              <div class="ri-handle sw" data-h="sw"></div>
              <div class="ri-handle w"  data-h="w"></div>
            </div>
          </div>
        </div>

        <div class="ri-crop-controls">
          <div class="ri-ratio-bar" id="ri-ratio-bar">
            ${RATIO_PRESETS.map(p => `
              <button type="button" class="ri-ratio-btn ${draft.ratioId === p.id ? 'active' : ''}" data-ratio="${p.id}">
                ${escapeHtml(p.label)}
              </button>
            `).join('')}
            <button type="button" class="ri-ratio-btn ${!activeRatio || activeRatio === 1 ? 'hidden' : ''}" id="ri-ratio-flip" title="Flip portrait / landscape">⇄</button>
          </div>

          <div class="ri-transform-bar">
            <div class="toolbar-group">
              <button type="button" class="btn btn-secondary btn-xs" id="ri-rot-l" title="Rotate Left 90°">↺ -90°</button>
              <button type="button" class="btn btn-secondary btn-xs" id="ri-rot-r" title="Rotate Right 90°">↻ +90°</button>
              <button type="button" class="btn btn-secondary btn-xs ${draft.flipH ? 'active' : ''}" id="ri-flip-h" title="Flip Horizontal">⇆ Flip H</button>
              <button type="button" class="btn btn-secondary btn-xs ${draft.flipV ? 'active' : ''}" id="ri-flip-v" title="Flip Vertical">⇅ Flip V</button>
            </div>
            <div class="ri-straighten-wrap">
              <span class="ri-str-label">Straighten</span>
              <input type="range" class="range ri-str-range" id="ri-straighten" min="-45" max="45" step="0.5" value="${draft.straighten}">
              <button type="button" class="ri-str-val" id="ri-str-reset" title="Reset angle to 0°">${draft.straighten > 0 ? `+${draft.straighten}` : draft.straighten}°</button>
            </div>
          </div>

          <div class="ri-crop-footer">
            <span class="ri-crop-lock-note" id="ri-crop-lock-note"></span>
            <button type="button" class="btn btn-success btn-sm" id="ri-crop-done">✓ Done</button>
          </div>
        </div>
      `;

      const canvas = main.querySelector('#ri-crop-canvas');
      const wrap = main.querySelector('#ri-crop-wrap');
      const box = main.querySelector('#ri-crop-box');
      const scrim = main.querySelector('#ri-crop-scrim');
      const pill = main.querySelector('#ri-crop-pill');
      const dimsChip = main.querySelector('#ri-crop-dims');
      const lockNote = main.querySelector('#ri-crop-lock-note');

      let orientedW = 1, orientedH = 1;

      const drawCropCanvas = () => {
        const oriented = buildOrientedCanvas(draft);
        orientedW = oriented.width;
        orientedH = oriented.height;
        const maxStageW = Math.max(260, (main.querySelector('#ri-crop-stage')?.clientWidth || 620) - 24);
        const maxStageH = 420;
        const dispScale = Math.min(1, maxStageW / orientedW, maxStageH / orientedH);
        const dw = Math.max(120, Math.round(orientedW * dispScale));
        const dh = Math.max(120, Math.round(orientedH * dispScale));
        canvas.width = dw;
        canvas.height = dh;
        canvas.style.width = `${dw}px`;
        canvas.style.height = `${dh}px`;
        wrap.style.width = `${dw}px`;
        wrap.style.height = `${dh}px`;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(oriented, 0, 0, dw, dh);
        syncCropOverlay();
      };

      const syncCropOverlay = () => {
        const dw = canvas.width;
        const dh = canvas.height;
        const left = draft.crop.x * dw;
        const top = draft.crop.y * dh;
        const width = draft.crop.w * dw;
        const height = draft.crop.h * dh;

        box.style.left = `${left}px`;
        box.style.top = `${top}px`;
        box.style.width = `${width}px`;
        box.style.height = `${height}px`;

        // Darkened scrim with crisp cutout over the crop box using clip-path polygon
        const r = left + width;
        const b = top + height;
        scrim.style.clipPath = `polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%, 0% ${top}px, ${left}px ${top}px, ${left}px ${b}px, ${r}px ${b}px, ${r}px ${top}px, 0% ${top}px)`;

        const pxW = Math.max(1, Math.round(draft.crop.w * orientedW));
        const pxH = Math.max(1, Math.round(draft.crop.h * orientedH));
        const preset = RATIO_PRESETS.find(p => p.id === draft.ratioId);
        const locked = getLockedRatio(draft) !== null;
        if (pill) pill.textContent = `${pxW} × ${pxH}`;
        if (dimsChip) dimsChip.textContent = `${pxW} × ${pxH} px`;
        if (lockNote) {
          lockNote.textContent = locked
            ? `Ratio locked (${preset.label}${draft.ratioFlipped ? ' Landscape' : ''}) — tap again to unlock`
            : 'Free crop — drag any corner or edge';
        }

        // Update side panel crop readout if present
        const pCropInfo = panel.querySelector('#ri-panel-crop-info');
        if (pCropInfo) {
          const totalDeg = (draft.rot90 + draft.straighten) % 360;
          pCropInfo.textContent = `${pxW} × ${pxH} px · ${locked ? preset.label : 'Free'}${totalDeg ? ` · ${totalDeg}°` : ''}`;
        }
      };

      // Interactive pointer dragging for crop box & 8 handles (desktop mouse + mobile touch)
      let drag = null;

      const onPointerDown = (e) => {
        if (e.button !== 0 && e.pointerType !== 'touch') return;
        const handleEl = e.target.closest('.ri-handle');
        const mode = handleEl ? handleEl.dataset.h : (e.target.closest('#ri-crop-box') ? 'move' : null);
        if (!mode) return;
        e.preventDefault();
        const dw = canvas.width;
        const dh = canvas.height;
        drag = {
          mode,
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          x: draft.crop.x * dw,
          y: draft.crop.y * dh,
          w: draft.crop.w * dw,
          h: draft.crop.h * dh,
          dw,
          dh
        };
        try { box.setPointerCapture(e.pointerId); } catch (_) {}
      };

      const onPointerMove = (e) => {
        if (!drag || e.pointerId !== drag.pointerId) return;
        e.preventDefault();
        const dx = e.clientX - drag.startX;
        const dy = e.clientY - drag.startY;
        const { dw, dh, mode } = drag;
        const minPx = 28;
        const ratio = getLockedRatio(draft);

        let nx = drag.x, ny = drag.y, nw = drag.w, nh = drag.h;

        if (mode === 'move') {
          nx = Math.max(0, Math.min(dw - nw, drag.x + dx));
          ny = Math.max(0, Math.min(dh - nh, drag.y + dy));
        } else if (!ratio) {
          // Free crop
          let left = drag.x;
          let top = drag.y;
          let right = drag.x + drag.w;
          let bottom = drag.y + drag.h;
          if (mode.includes('w')) left = Math.max(0, Math.min(right - minPx, drag.x + dx));
          if (mode.includes('e')) right = Math.min(dw, Math.max(left + minPx, drag.x + drag.w + dx));
          if (mode.includes('n')) top = Math.max(0, Math.min(bottom - minPx, drag.y + dy));
          if (mode.includes('s')) bottom = Math.min(dh, Math.max(top + minPx, drag.y + drag.h + dy));
          nx = left; ny = top; nw = right - left; nh = bottom - top;
        } else {
          // Strictly locked aspect ratio (nw / nh === ratio)
          const minW = Math.max(minPx, minPx * ratio);
          const minH = minW / ratio;
          const right0 = drag.x + drag.w;
          const bottom0 = drag.y + drag.h;

          if (mode === 'se' || mode === 'sw' || mode === 'ne' || mode === 'nw') {
            const anchorX = mode.includes('w') ? right0 : drag.x;
            const anchorY = mode.includes('n') ? bottom0 : drag.y;
            const signX = mode.includes('w') ? -1 : 1;
            const signY = mode.includes('n') ? -1 : 1;

            const rawW = drag.w + signX * dx;
            const rawH = drag.h + signY * dy;
            let propW = Math.abs(dx) >= Math.abs(dy * ratio) ? rawW : rawH * ratio;

            const maxWByX = signX > 0 ? (dw - anchorX) : anchorX;
            const maxHByY = signY > 0 ? (dh - anchorY) : anchorY;
            const maxW = Math.min(maxWByX, maxHByY * ratio);

            nw = Math.max(minW, Math.min(maxW, propW));
            nh = nw / ratio;
            if (nh < minH) { nh = minH; nw = nh * ratio; }
            nx = signX > 0 ? anchorX : anchorX - nw;
            ny = signY > 0 ? anchorY : anchorY - nh;
          } else if (mode === 'e' || mode === 'w') {
            const anchorX = mode === 'w' ? right0 : drag.x;
            const signX = mode === 'w' ? -1 : 1;
            const centerY = drag.y + drag.h / 2;
            const maxWByX = signX > 0 ? (dw - anchorX) : anchorX;
            const maxW = Math.min(maxWByX, dh * ratio);
            nw = Math.max(minW, Math.min(maxW, drag.w + signX * dx));
            nh = nw / ratio;
            nx = signX > 0 ? anchorX : anchorX - nw;
            ny = Math.max(0, Math.min(dh - nh, centerY - nh / 2));
          } else if (mode === 'n' || mode === 's') {
            const anchorY = mode === 'n' ? bottom0 : drag.y;
            const signY = mode === 'n' ? -1 : 1;
            const centerX = drag.x + drag.w / 2;
            const maxHByY = signY > 0 ? (dh - anchorY) : anchorY;
            const maxH = Math.min(maxHByY, dw / ratio);
            nh = Math.max(minH, Math.min(maxH, drag.h + signY * dy));
            nw = nh * ratio;
            ny = signY > 0 ? anchorY : anchorY - nh;
            nx = Math.max(0, Math.min(dw - nw, centerX - nw / 2));
          }
        }

        draft.crop = {
          x: Math.max(0, Math.min(1, nx / dw)),
          y: Math.max(0, Math.min(1, ny / dh)),
          w: Math.max(0.02, Math.min(1, nw / dw)),
          h: Math.max(0.02, Math.min(1, nh / dh))
        };
        syncCropOverlay();
      };

      const onPointerUp = (e) => {
        if (!drag || e.pointerId !== drag.pointerId) return;
        drag = null;
      };

      box.addEventListener('pointerdown', onPointerDown);
      global.addEventListener('pointermove', onPointerMove, { passive: false });
      global.addEventListener('pointerup', onPointerUp);
      global.addEventListener('pointercancel', onPointerUp);

      const onWinResize = () => drawCropCanvas();
      global.addEventListener('resize', onWinResize);
      cropCleanup = () => {
        box.removeEventListener('pointerdown', onPointerDown);
        global.removeEventListener('pointermove', onPointerMove);
        global.removeEventListener('pointerup', onPointerUp);
        global.removeEventListener('pointercancel', onPointerUp);
        global.removeEventListener('resize', onWinResize);
      };

      // Ratio preset buttons — clicking an active locked ratio UNCLICKS it back to Free!
      main.querySelectorAll('[data-ratio]').forEach(btn => btn.addEventListener('click', () => {
        const picked = btn.dataset.ratio;
        if (picked !== 'free' && draft.ratioId === picked) {
          draft.ratioId = 'free';
          draft.ratioFlipped = false;
        } else {
          draft.ratioId = picked;
          draft.ratioFlipped = false;
        }
        const r = getLockedRatio(draft);
        if (r) draft.crop = fitCenteredCropForRatio(orientedW, orientedH, r);
        main.querySelectorAll('[data-ratio]').forEach(b => b.classList.toggle('active', b.dataset.ratio === draft.ratioId));
        main.querySelector('#ri-ratio-flip')?.classList.toggle('hidden', !r || r === 1);
        syncCropOverlay();
      }));

      main.querySelector('#ri-ratio-flip')?.addEventListener('click', () => {
        draft.ratioFlipped = !draft.ratioFlipped;
        const r = getLockedRatio(draft);
        if (r) draft.crop = fitCenteredCropForRatio(orientedW, orientedH, r);
        syncCropOverlay();
      });

      const applyRotate90 = (delta) => {
        draft.rot90 = (draft.rot90 + delta + 360) % 360;
        drawCropCanvas();
        const r = getLockedRatio(draft);
        draft.crop = r ? fitCenteredCropForRatio(orientedW, orientedH, r) : { x: 0, y: 0, w: 1, h: 1 };
        syncCropOverlay();
      };

      main.querySelector('#ri-rot-l').addEventListener('click', () => applyRotate90(-90));
      main.querySelector('#ri-rot-r').addEventListener('click', () => applyRotate90(90));
      main.querySelector('#ri-flip-h').addEventListener('click', e => {
        draft.flipH = !draft.flipH;
        e.currentTarget.classList.toggle('active', draft.flipH);
        drawCropCanvas();
      });
      main.querySelector('#ri-flip-v').addEventListener('click', e => {
        draft.flipV = !draft.flipV;
        e.currentTarget.classList.toggle('active', draft.flipV);
        drawCropCanvas();
      });

      const strSlider = main.querySelector('#ri-straighten');
      const strValBtn = main.querySelector('#ri-str-reset');
      strSlider.addEventListener('input', e => {
        draft.straighten = parseFloat(e.target.value) || 0;
        strValBtn.textContent = `${draft.straighten > 0 ? `+${draft.straighten}` : draft.straighten}°`;
        drawCropCanvas();
      });
      strValBtn.addEventListener('click', () => {
        draft.straighten = 0;
        strSlider.value = '0';
        strValBtn.textContent = '0°';
        drawCropCanvas();
      });

      main.querySelector('#ri-crop-reset').addEventListener('click', () => {
        draft = defaultEdit();
        renderStage();
      });
      main.querySelector('#ri-crop-cancel').addEventListener('click', cancelCropMode);
      main.querySelector('#ri-crop-done').addEventListener('click', commitCropMode);
      main.querySelector('#ri-crop-done-top').addEventListener('click', commitCropMode);

      drawCropCanvas();
    };

    const renderPanel = () => {
      const hasFile = !!sourceFile;
      panel.innerHTML = `
        <div class="ri-mode-tabs" role="tablist" aria-label="Image edit sections">
          <button type="button" class="ri-mode-btn ${activeTab === 'crop' ? 'active' : ''}" data-ritab="crop" ${!hasFile ? 'disabled' : ''}>Crop / Rotate</button>
          <button type="button" class="ri-mode-btn ${activeTab === 'resize' ? 'active' : ''}" data-ritab="resize" ${!hasFile ? 'disabled' : ''}>Resize</button>
          <button type="button" class="ri-mode-btn ${activeTab === 'filetype' ? 'active' : ''}" data-ritab="filetype" ${!hasFile ? 'disabled' : ''}>File Type</button>
        </div>

        <div id="ri-tab-crop" class="${activeTab === 'crop' ? '' : 'hidden'}">
          <div class="ri-panel-card">
            <div class="ri-panel-title">Crop &amp; Rotate Active</div>
            <p class="ri-panel-desc" id="ri-panel-crop-info">Adjust the frame, ratio, or angle on the photo.</p>
            <div class="row-2" style="margin-top:10px;">
              <button type="button" class="btn btn-secondary btn-sm" id="ri-p-cancel">Cancel</button>
              <button type="button" class="btn btn-success btn-sm" id="ri-p-done">✓ Done</button>
            </div>
          </div>
        </div>

        <div id="ri-tab-resize" class="${activeTab === 'resize' ? '' : 'hidden'}">
          <div class="field">
            <label class="field-label">Reduce Size By (%)</label>
            <div class="seg-group" id="ri-pct-pills" style="margin-bottom:8px;">
              <button type="button" class="seg-btn ${resizeKind === 'original' ? 'active' : ''}" data-rpct="0">Original</button>
              <button type="button" class="seg-btn ${resizeKind === 'percent' && reducePct === 25 ? 'active' : ''}" data-rpct="25">25%</button>
              <button type="button" class="seg-btn ${resizeKind === 'percent' && reducePct === 50 ? 'active' : ''}" data-rpct="50">50%</button>
              <button type="button" class="seg-btn ${resizeKind === 'percent' && reducePct === 75 ? 'active' : ''}" data-rpct="75">75%</button>
            </div>
            <div class="ri-custom-pct-row">
              <span class="ri-inline-lbl">Custom %</span>
              <input type="number" class="input" id="ri-custom-pct" min="1" max="95" placeholder="e.g. 40" value="${resizeKind === 'percent' && ![25, 50, 75].includes(reducePct) && reducePct > 0 ? reducePct : ''}">
              <span class="ri-unit-tag">% smaller</span>
            </div>
          </div>

          <div class="ri-or-divider"><span>OR</span></div>

          <div class="field">
            <label class="field-label" for="ri-target-val">Desired Size (Less than)</label>
            <div class="ri-target-row">
              <span class="ri-inline-lbl">&lt;</span>
              <input type="number" class="input" id="ri-target-val" min="1" step="any" placeholder="e.g. 100" value="${resizeKind === 'target' ? escapeHtml(targetVal) : ''}">
              <select class="select ri-unit-select" id="ri-target-unit" aria-label="Size unit">
                <option value="KB" ${targetUnit === 'KB' ? 'selected' : ''}>KB</option>
                <option value="MB" ${targetUnit === 'MB' ? 'selected' : ''}>MB</option>
              </select>
            </div>
          </div>

          <div class="ri-resize-hint" id="ri-resize-hint"></div>
        </div>

        <div id="ri-tab-filetype" class="${activeTab === 'filetype' ? '' : 'hidden'}">
          <div class="field">
            <label class="field-label">
              <span>Output File Type</span>
              ${hasFile ? `<span class="fmt-chip">Uploaded: ${uploadedFmt.toUpperCase()}</span>` : ''}
            </label>
            <div class="ri-fmt-grid" id="ri-fmt-grid">
              ${FORMAT_OPTIONS.map(f => `
                <button type="button" class="ri-fmt-btn ${outputFmt === f.id ? 'active' : ''}" data-rfmt="${f.id}">
                  ${f.label}
                </button>
              `).join('')}
            </div>
          </div>
        </div>

        <button type="button" class="btn btn-primary btn-lg btn-block" id="ri-download" ${!hasFile || cropMode ? 'disabled' : ''}>
          Download Image
        </button>
      `;

      // Mode switch buttons
      panel.querySelectorAll('[data-ritab]').forEach(btn => btn.addEventListener('click', () => {
        if (!sourceFile) return;
        const next = btn.dataset.ritab;
        if (next === 'crop') {
          if (!cropMode) enterCropMode();
          return;
        }
        if (cropMode) {
          // Commit edits smoothly if user switches away after adjusting crop
          committed = cloneEdit(draft);
          cropMode = false;
          cropCleanup?.();
          cropCleanup = null;
          activeTab = next;
          renderPanel();
          renderStage();
          scheduleEstimate(true);
          return;
        }
        activeTab = next;
        renderPanel();
        if (lastResult) renderEstimateStrip(false);
      }));

      panel.querySelector('#ri-p-cancel')?.addEventListener('click', cancelCropMode);
      panel.querySelector('#ri-p-done')?.addEventListener('click', commitCropMode);

      // Percentage presets
      panel.querySelectorAll('[data-rpct]').forEach(btn => btn.addEventListener('click', () => {
        const val = parseInt(btn.dataset.rpct, 10) || 0;
        if (val === 0) {
          resizeKind = 'original';
          reducePct = 0;
        } else {
          resizeKind = 'percent';
          reducePct = val;
        }
        targetVal = '';
        panel.querySelector('#ri-custom-pct').value = '';
        panel.querySelector('#ri-target-val').value = '';
        panel.querySelectorAll('[data-rpct]').forEach(b => b.classList.toggle('active', parseInt(b.dataset.rpct, 10) === val));
        scheduleEstimate();
      }));

      // Custom % box
      panel.querySelector('#ri-custom-pct')?.addEventListener('input', e => {
        const raw = parseFloat(e.target.value);
        panel.querySelector('#ri-target-val').value = '';
        targetVal = '';
        if (Number.isFinite(raw) && raw > 0) {
          resizeKind = 'percent';
          reducePct = Math.min(95, Math.max(1, raw));
          panel.querySelectorAll('[data-rpct]').forEach(b => b.classList.remove('active'));
        } else {
          resizeKind = 'original';
          reducePct = 0;
          panel.querySelectorAll('[data-rpct]').forEach(b => b.classList.toggle('active', b.dataset.rpct === '0'));
        }
        scheduleEstimate();
      });

      // Target < KB/MB box
      const onTargetChange = () => {
        const v = panel.querySelector('#ri-target-val').value.trim();
        targetUnit = panel.querySelector('#ri-target-unit').value;
        targetVal = v;
        const num = parseFloat(v);
        if (Number.isFinite(num) && num > 0) {
          resizeKind = 'target';
          reducePct = 0;
          panel.querySelector('#ri-custom-pct').value = '';
          panel.querySelectorAll('[data-rpct]').forEach(b => b.classList.remove('active'));
        } else if (resizeKind === 'target') {
          resizeKind = 'original';
          panel.querySelectorAll('[data-rpct]').forEach(b => b.classList.toggle('active', b.dataset.rpct === '0'));
        }
        scheduleEstimate();
      };
      panel.querySelector('#ri-target-val')?.addEventListener('input', onTargetChange);
      panel.querySelector('#ri-target-unit')?.addEventListener('change', onTargetChange);

      // File type pills
      panel.querySelectorAll('[data-rfmt]').forEach(btn => btn.addEventListener('click', () => {
        outputFmt = btn.dataset.rfmt;
        panel.querySelectorAll('[data-rfmt]').forEach(b => b.classList.toggle('active', b.dataset.rfmt === outputFmt));
        scheduleEstimate(true);
      }));

      // Download button
      panel.querySelector('#ri-download')?.addEventListener('click', async () => {
        if (!sourceFile) return;
        const dlBtn = panel.querySelector('#ri-download');
        dlBtn.disabled = true;
        try {
          if (!lastResult) {
            workingCanvas = buildWorkingCanvas(committed);
            lastResult = await conv.optimizeCanvasMaxQuality(workingCanvas, {
              format: outputFmt,
              targetBytes: getTargetBytes()
            });
          }
          const outName = FCPro.utils.buildOutputName(sourceFile.name, lastResult.ext, { suffix: '_resized' });
          downloadBlob(lastResult.blob, outName);
          showToast(`Downloaded ${outName} (${formatBytes(lastResult.blob.size)})`, 'success', 2600);
          ui.renderResultsCenter(results, {
            headline: 'Image Ready',
            defaultSuffix: '_resized',
            outputs: [{
              originalName: sourceFile.name,
              ext: lastResult.ext,
              blob: lastResult.blob,
              originalSize: sourceFile.size,
              note: `${lastResult.width}×${lastResult.height} · ${lastResult.qualityScore}% ${lastResult.qualityLabel}`
            }],
            onChainTool
          });
        } catch (err) {
          showToast(err.message || 'Export failed.', 'error');
        } finally {
          dlBtn.disabled = false;
        }
      });
    };

    const resetTool = () => {
      estSeq++;
      clearTimeout(estTimer);
      cropCleanup?.(); cropCleanup = null;
      if (lastPreviewUrl) { try { URL.revokeObjectURL(lastPreviewUrl); } catch (_) {} lastPreviewUrl = null; }
      sourceFile = null;
      sourceImg = null;
      workingCanvas = null;
      workingBaseBytes = 0;
      lastResult = null;
      cropMode = false;
      activeTab = 'resize';
      committed = defaultEdit();
      draft = defaultEdit();
      resizeKind = 'original';
      reducePct = 0;
      targetVal = '';
      targetUnit = 'KB';
      results.innerHTML = '';
      renderPanel();
      renderStage();
    };

    const loadFile = async (file) => {
      if (!file || !isImageType(detectFileType(file))) {
        showToast('Please select an image file.', 'warning');
        return;
      }
      try {
        const img = await conv.loadImage(file);
        sourceFile = file;
        sourceImg = img;
        uploadedFmt = detectUploadedFmt(file);
        outputFmt = uploadedFmt;
        committed = defaultEdit();
        draft = defaultEdit();
        cropMode = false;
        activeTab = 'resize';
        resizeKind = 'original';
        reducePct = 0;
        targetVal = '';
        targetUnit = 'KB';
        lastResult = null;
        results.innerHTML = '';
        renderPanel();
        renderStage();
        scheduleEstimate(true);
      } catch (err) {
        showToast(err.message || 'Could not open image.', 'error');
      }
    };

    renderPanel();
    renderStage();
    if (initialFiles.length) loadFile(initialFiles[0]);

    return () => {
      estSeq++;
      clearTimeout(estTimer);
      cropCleanup?.();
      if (lastPreviewUrl) { try { URL.revokeObjectURL(lastPreviewUrl); } catch (_) {} }
    };
  }

  FCPro.convertTools = {
    'docx-to-pdf':        mountDocxToPdf,
    'excel-to-pdf':       mountExcelToPdf,
    'text-to-pdf':        mountTextToPdf,
    'image-converter':    mountImageConverter,
    'image-compressor':   mountImageCompressor,
    'resize-image':       mountResizeImage,
    'data-converter':     mountDataConverter,
    'markdown-converter': mountMarkdownConverter,
    'zip-utility':        mountZipUtility
  };
})(window);
