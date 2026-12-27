/* ==========================================================================
   Toolkit Pro — Minimalist Live-Preview Document, Image, Data & Archive Tools
   - Instant live previews on file load (DOCX, Excel/CSV, Text/MD, Images, Data)
   - Live visual filter/rotate/flip preview in Image Converter
   - Secondary controls neatly tucked inside collapsible ⚙ Settings drawers
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const {
    escapeHtml, formatBytes, detectFileType, isImageType, downloadBlob,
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

  /* ----------------------------------------------------------------------
     1. WORD (.DOCX) TO PDF (Instant Live Document Preview!)
     ---------------------------------------------------------------------- */
  function mountDocxToPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null;

    const loadFile = async (file) => {
      if (detectFileType(file) !== 'docx') return showToast('.docx files only.', 'warning');
      sourceFile = file;
      main.innerHTML = `
        <div class="file-pill-bar">
          <div class="toolbar-group"><strong>${escapeHtml(file.name)}</strong><span class="fmt-chip">${formatBytes(file.size)}</span></div>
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
          if (pv) pv.innerHTML = r.value || '<p style="color:var(--text-tertiary);">Empty document</p>';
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
     2. EXCEL / CSV TO PDF (Instant Live Multi-Sheet Table Preview!)
     ---------------------------------------------------------------------- */
  function mountExcelToPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null;

    const loadFile = async (file) => {
      sourceFile = file;
      main.innerHTML = `
        <div class="file-pill-bar">
          <div class="toolbar-group"><strong>${escapeHtml(file.name)}</strong><span class="fmt-chip">${formatBytes(file.size)}</span></div>
          <button type="button" class="btn btn-secondary btn-xs" id="xl-ch">Change</button>
        </div>
        <div id="xl-tabs" class="toolbar-group" style="margin-bottom:10px;"></div>
        <div id="xl-preview" class="table-preview-wrap"><div style="display:flex;justify-content:center;padding:36px;"><div class="spinner dark"></div></div></div>
      `;
      main.querySelector('#xl-ch').addEventListener('click', () => { sourceFile = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#xl-run').disabled = true; });
      panel.querySelector('#xl-run').disabled = false;

      try {
        if (global.XLSX) {
          const wb = global.XLSX.read(await file.arrayBuffer(), { type: 'array' });
          const renderSheet = (name) => {
            const rows = global.XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '' });
            const box = main.querySelector('#xl-preview');
            if (!rows.length) { box.innerHTML = '<div class="layer-empty">Empty sheet</div>'; return; }
            box.innerHTML = `<table class="data-table"><thead><tr>${rows[0].map(c => `<th>${escapeHtml(c)}</th>`).join('')}</tr></thead><tbody>${rows.slice(1, 80).map(r => `<tr>${r.map(c => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
          };
          const tabs = main.querySelector('#xl-tabs');
          if (wb.SheetNames.length > 1) {
            tabs.innerHTML = wb.SheetNames.map((n, i) => `<button type="button" class="btn ${i === 0 ? 'btn-primary' : 'btn-secondary'} btn-xs" data-sh="${escapeHtml(n)}">${escapeHtml(n)}</button>`).join('');
            tabs.querySelectorAll('[data-sh]').forEach(b => b.addEventListener('click', () => {
              tabs.querySelectorAll('[data-sh]').forEach(x => { x.classList.remove('btn-primary'); x.classList.add('btn-secondary'); });
              b.classList.remove('btn-secondary'); b.classList.add('btn-primary');
              renderSheet(b.dataset.sh);
            }));
          }
          renderSheet(wb.SheetNames[0]);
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
     3. TEXT / MD / HTML / CODE TO PDF (Live Rendered Preview!)
     ---------------------------------------------------------------------- */
  function mountTextToPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let currentName = 'document', mode = 'md';

    main.innerHTML = `
      <div class="toolbar-strip">
        <strong>Editor</strong>
        <label class="btn btn-secondary btn-xs" style="cursor:pointer;">Open File
          <input type="file" class="sr-only" id="tx-file" accept=".txt,.md,.markdown,.html,.htm,.log,.json,.js,.py,.css,.xml,.yaml,.yml,.sql">
        </label>
      </div>
      <textarea class="textarea" id="tx-input" style="min-height:210px;" placeholder="# Title&#10;&#10;Write or paste Markdown, HTML, text, or code…"></textarea>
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
          <div class="field"><label class="field-label">Filename</label><input class="input" id="tx-name" value="document"></div>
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

    const refreshPreview = () => {
      const raw = main.querySelector('#tx-input').value;
      const pv = main.querySelector('#tx-preview');
      if (!raw.trim()) {
        pv.innerHTML = '<span style="color:var(--text-tertiary);font-size:0.84rem;">Preview appears as you type…</span>';
        return;
      }
      if (mode === 'md' && global.marked) pv.innerHTML = global.marked.parse(raw);
      else if (mode === 'html') pv.innerHTML = raw;
      else if (mode === 'code') pv.innerHTML = `<pre style="margin:0;">${escapeHtml(raw)}</pre>`;
      else pv.innerHTML = `<div style="white-space:pre-wrap;">${escapeHtml(raw)}</div>`;
    };

    const setMode = (m) => {
      mode = m;
      panel.querySelectorAll('[data-txm]').forEach(b => b.classList.toggle('active', b.dataset.txm === m));
      refreshPreview();
    };
    panel.querySelectorAll('[data-txm]').forEach(b => b.addEventListener('click', () => setMode(b.dataset.txm)));
    main.querySelector('#tx-input').addEventListener('input', refreshPreview);

    const loadFile = async (f) => {
      currentName = getBaseName(f.name);
      panel.querySelector('#tx-name').value = currentName;
      main.querySelector('#tx-input').value = await f.text();
      const det = detectFileType(f);
      if (det === 'md') setMode('md');
      else if (det === 'html') setMode('html');
      else if (['js','py','json','css','xml','yaml','yml','sql'].includes(f.name.split('.').pop()?.toLowerCase())) setMode('code');
      else setMode('txt');
    };
    main.querySelector('#tx-file').addEventListener('change', e => { if (e.target.files?.[0]) loadFile(e.target.files[0]); e.target.value = ''; });
    panel.querySelector('#tx-run').addEventListener('click', async () => {
      const content = main.querySelector('#tx-input').value;
      if (!content.trim()) return showToast('Enter content first.', 'warning');
      const btn = panel.querySelector('#tx-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress); tracker.update(1, 2, 'Exporting…');
      try {
        const blob = await conv.textOrMarkupToPdf(content, mode, { pageSize: panel.querySelector('#tx-size').value, orientation: panel.querySelector('#tx-orient').value, fontSize: parseFloat(panel.querySelector('#tx-fs').value) || 10.5, margin: parseFloat(panel.querySelector('#tx-m').value) || 46, title: panel.querySelector('#tx-name').value || currentName });
        tracker.done('Done'); setTimeout(() => tracker.remove(), 600);
        ui.renderResultsCenter(results, { headline: 'PDF Exported', outputs: [{ originalName: `${panel.querySelector('#tx-name').value || currentName}.pdf`, ext: 'pdf', blob }], onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });
    refreshPreview();
    if (initialFiles.length) loadFile(initialFiles[0]);
  }

  /* ----------------------------------------------------------------------
     4. IMAGE CONVERTER (Live Visual Filter / Rotate / Flip Preview!)
     ---------------------------------------------------------------------- */
  function mountImageConverter(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let files = [], fmt = 'webp';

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

    const addFiles = (newFiles) => {
      for (const f of newFiles) {
        if (isImageType(detectFileType(f))) files.push({ id: crypto.randomUUID(), file: f, url: trackUrl(f) });
        else showToast(`Images only: ${f.name}`, 'warning');
      }
      renderList();
      panel.querySelector('#ic-run').disabled = files.length === 0;
    };

    const renderList = () => {
      if (!files.length) {
        ui.renderDropZone(main, { title: 'Drop images', desc: 'WEBP · AVIF · PNG · JPG · ICO', accept: '.jpg,.jpeg,.png,.webp,.gif,.bmp,.svg,.ico', multiple: true, id: 'ic-drop' }, addFiles);
        return;
      }
      main.innerHTML = `<div class="toolbar-strip"><strong>${files.length} image${files.length > 1 ? 's' : ''}</strong><button type="button" class="btn btn-danger btn-xs" id="ic-clr">Clear</button></div><div class="files-grid" id="ic-grid"></div><div id="ic-add"></div>`;
      const grid = main.querySelector('#ic-grid');
      files.forEach(item => {
        const card = document.createElement('div');
        card.className = 'file-card'; card.style.cursor = 'default';
        card.innerHTML = `<div class="file-card-thumb"><img src="${item.url}" alt="${escapeHtml(item.file.name)}"></div><div class="file-card-body"><div class="file-card-name" title="${escapeHtml(item.file.name)}">${escapeHtml(item.file.name)}</div><div class="file-card-meta">${detectFileType(item.file).toUpperCase()} · ${formatBytes(item.file.size)}</div><div class="file-card-actions"><button type="button" class="btn btn-danger btn-xs">✕</button></div></div>`;
        card.querySelector('button').addEventListener('click', () => { files = files.filter(x => x.id !== item.id); renderList(); panel.querySelector('#ic-run').disabled = !files.length; });
        grid.appendChild(card);
      });
      main.querySelector('#ic-clr').addEventListener('click', () => { files = []; results.innerHTML = ''; renderList(); panel.querySelector('#ic-run').disabled = true; });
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
          <div class="field"><label class="field-label">Resize</label>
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

    panel.querySelectorAll('[data-icf]').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('[data-icf]').forEach(x => x.classList.remove('active'));
      b.classList.add('active'); fmt = b.dataset.icf;
    }));
    panel.querySelector('#ic-q').addEventListener('input', e => { panel.querySelector('#ic-qv').textContent = `${e.target.value}%`; });
    panel.querySelector('#ic-rm').addEventListener('change', e => {
      const m = e.target.value;
      panel.querySelector('#ic-pct-w').classList.toggle('hidden', m !== 'percent');
      panel.querySelector('#ic-mw-w').classList.toggle('hidden', m !== 'maxWidth');
      panel.querySelector('#ic-ex-w').classList.toggle('hidden', m !== 'exact');
    });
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
  }

  /* ----------------------------------------------------------------------
     5. IMAGE COMPRESSOR (Live Before/After Slider + Clean Settings Drawer)
     ---------------------------------------------------------------------- */
  function mountImageCompressor(root, { initialFiles = [], onChainTool }) {
    const { main, panel, results } = makeTwoCol(root);
    let sourceFile = null, origUrl = null, timer = null;

    const refreshPreview = () => {
      if (!sourceFile) return;
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const res = await conv.compressImageSmart(sourceFile, {
          format: panel.querySelector('#imc-fmt').value,
          quality: parseInt(panel.querySelector('#imc-q').value, 10) / 100,
          maxWidth: parseInt(panel.querySelector('#imc-mw').value, 10) || 0,
          targetKB: parseFloat(panel.querySelector('#imc-kb').value) || 0
        });
        const afterUrl = trackUrl(res.blob);
        const pct = Math.round((1 - res.blob.size / sourceFile.size) * 100);
        const imgAfter = main.querySelector('#cmp-after-img');
        if (imgAfter) imgAfter.src = afterUrl;
        const meter = main.querySelector('#imc-meter');
        if (meter) {
          meter.innerHTML = `
            <div class="size-meter-row">
              <span>${formatBytes(sourceFile.size)} → <strong>${formatBytes(res.blob.size)}</strong></span>
              <span class="savings-badge ${pct < 0 ? 'warn' : ''}">${pct >= 0 ? `-${pct}%` : `+${Math.abs(pct)}%`} · ${res.ext.toUpperCase()}</span>
            </div>
            <div class="size-bar-track"><div class="size-bar-fill ${pct < 0 ? 'larger' : ''}" style="width:${Math.min(100, Math.max(4, Math.round((res.blob.size / sourceFile.size) * 100)))}%;"></div></div>
          `;
        }
        panel.querySelector('#imc-run').onclick = () => {
          ui.renderResultsCenter(results, { headline: 'Image Compressed', defaultSuffix: '_compressed', outputs: [{ originalName: sourceFile.name, ext: res.ext, blob: res.blob, originalSize: sourceFile.size, note: `${res.width}×${res.height}` }], onChainTool });
        };
      }, 180);
    };

    const loadFile = (file) => {
      if (!isImageType(detectFileType(file))) return showToast('Image files only.', 'warning');
      sourceFile = file; origUrl = trackUrl(file);
      main.innerHTML = `
        <div class="file-pill-bar"><strong>${escapeHtml(file.name)}</strong><button type="button" class="btn btn-secondary btn-xs" id="imc-ch">Change</button></div>
        <div class="size-meter" id="imc-meter"><div class="spinner dark"></div></div>
        <div class="compare-box">
          <div class="compare-inner">
            <img src="${origUrl}" alt="Original">
            <div class="compare-after-wrap" id="cmp-after-wrap"><img id="cmp-after-img" src="${origUrl}" alt="Compressed"></div>
            <div class="compare-handle" id="cmp-handle"></div>
            <span class="compare-label left">Before</span><span class="compare-label right">After</span>
            <input type="range" class="compare-range" id="cmp-slider" min="0" max="100" value="50" aria-label="Compare">
          </div>
        </div>
      `;
      main.querySelector('#imc-ch').addEventListener('click', () => { sourceFile = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#imc-run').disabled = true; });
      main.querySelector('#cmp-slider').addEventListener('input', e => {
        main.querySelector('#cmp-after-wrap').style.clipPath = `inset(0 0 0 ${e.target.value}%)`;
        main.querySelector('#cmp-handle').style.left = `${e.target.value}%`;
      });
      panel.querySelector('#imc-run').disabled = false;
      refreshPreview();
    };
    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop an image', desc: '', accept: '.jpg,.jpeg,.png,.webp,.bmp', id: 'imc-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <div class="field"><label class="field-label"><span>Quality</span><span class="range-value" id="imc-qv">80%</span></label><input type="range" class="range" id="imc-q" min="10" max="98" value="80"></div>
      <div class="field"><label class="field-label">Target KB</label><input type="number" class="input" id="imc-kb" min="0" placeholder="Auto"></div>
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

    ['#imc-fmt', '#imc-kb', '#imc-mw'].forEach(sel => panel.querySelector(sel).addEventListener('input', refreshPreview));
    panel.querySelector('#imc-q').addEventListener('input', e => { panel.querySelector('#imc-qv').textContent = `${e.target.value}%`; refreshPreview(); });
    renderEmpty(); if (initialFiles.length) loadFile(initialFiles[0]);
  }

  /* ----------------------------------------------------------------------
     6. DATA CONVERTER (Live Table + Live Output Preview + Copy!)
     ---------------------------------------------------------------------- */
  function mountDataConverter(root, { initialFiles = [] }) {
    const { main, panel, results } = makeTwoCol(root);
    let parsed = null, sourceName = 'data', targetFmt = 'json', lastOut = null;

    main.innerHTML = `
      <div class="toolbar-strip">
        <strong>Input</strong>
        <label class="btn btn-secondary btn-xs" style="cursor:pointer;">Open File<input type="file" class="sr-only" id="dc-file" accept=".csv,.tsv,.json,.xlsx,.xls,.ods"></label>
      </div>
      <textarea class="textarea" id="dc-input" style="min-height:130px;" placeholder="Paste CSV, TSV, or JSON…"></textarea>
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
        </div>
        <div class="seg-group">
          <button type="button" class="seg-btn" data-dcf="tsv">TSV</button>
          <button type="button" class="seg-btn" data-dcf="md">MD</button>
          <button type="button" class="seg-btn" data-dcf="html">HTML</button>
        </div>
      </div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="dc-run">Download</button>
    `;

    let viewMode = 'table';
    const renderViews = () => {
      const tbl = main.querySelector('#dc-preview');
      const outEl = main.querySelector('#dc-out-preview');
      const copyBtn = main.querySelector('#dc-copy');
      if (!parsed?.rows?.length) {
        tbl.innerHTML = '<div class="layer-empty">Paste data or open a file to preview</div>';
        outEl.value = ''; copyBtn.classList.add('hidden'); return;
      }
      tbl.innerHTML = `<table class="data-table"><thead><tr>${parsed.rows[0].map(c => `<th>${escapeHtml(c)}</th>`).join('')}</tr></thead><tbody>${parsed.rows.slice(1, 51).map(r => `<tr>${r.map(c => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      try {
        lastOut = conv.convertDataRows(parsed.rows, parsed.json, targetFmt);
        outEl.value = lastOut.preview ?? `(${targetFmt.toUpperCase()} binary ready — ${parsed.rows.length} rows)`;
        copyBtn.classList.toggle('hidden', !lastOut.preview);
      } catch (_) {}
      tbl.classList.toggle('hidden', viewMode !== 'table');
      outEl.classList.toggle('hidden', viewMode !== 'output');
    };

    const parseText = async () => {
      const raw = main.querySelector('#dc-input').value;
      if (!raw.trim()) { parsed = null; renderViews(); return; }
      try { parsed = await conv.parseDataInput(raw, 'auto'); renderViews(); } catch (_) {}
    };

    main.querySelectorAll('[data-dcv]').forEach(b => b.addEventListener('click', () => {
      main.querySelectorAll('[data-dcv]').forEach(x => x.classList.remove('active'));
      b.classList.add('active'); viewMode = b.dataset.dcv; renderViews();
    }));
    panel.querySelectorAll('[data-dcf]').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('[data-dcf]').forEach(x => x.classList.remove('active'));
      b.classList.add('active'); targetFmt = b.dataset.dcf; renderViews();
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
     7. MARKDOWN ↔ HTML (Live Rendered + Live Code Preview + Copy)
     ---------------------------------------------------------------------- */
  function mountMarkdownConverter(root, { initialFiles = [] }) {
    const { main, panel, results } = makeTwoCol(root);
    let sourceName = 'document', previewTab = 'render', lastOut = null;

    main.innerHTML = `
      <div class="toolbar-strip">
        <strong>Input</strong>
        <label class="btn btn-secondary btn-xs" style="cursor:pointer;">Open File<input type="file" class="sr-only" id="mk-file" accept=".md,.markdown,.html,.htm,.txt"></label>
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

    const refresh = () => {
      const raw = main.querySelector('#mk-input').value;
      lastOut = conv.convertMarkup(raw, panel.querySelector('#mk-from').value, panel.querySelector('#mk-to').value);
      const pv = main.querySelector('#mk-preview');
      const cd = main.querySelector('#mk-code');
      pv.innerHTML = raw.trim() ? (lastOut.rendered || `<div style="white-space:pre-wrap;">${escapeHtml(lastOut.text)}</div>`) : '<span style="color:var(--text-tertiary);font-size:0.84rem;">Live preview…</span>';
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
    main.querySelector('#mk-input').addEventListener('input', refresh);
    panel.querySelector('#mk-from').addEventListener('change', refresh);
    panel.querySelector('#mk-to').addEventListener('change', refresh);
    panel.querySelector('#mk-swap').addEventListener('click', () => {
      const f = panel.querySelector('#mk-from'), t = panel.querySelector('#mk-to');
      const tmp = f.value; f.value = t.value; t.value = tmp;
      if (lastOut?.text) main.querySelector('#mk-input').value = lastOut.text;
      refresh();
    });
    main.querySelector('#mk-file').addEventListener('change', async e => {
      const f = e.target.files?.[0]; if (!f) return;
      sourceName = getBaseName(f.name); main.querySelector('#mk-input').value = await f.text();
      const d = detectFileType(f); panel.querySelector('#mk-from').value = d === 'html' ? 'html' : d === 'md' ? 'md' : 'text';
      refresh(); e.target.value = '';
    });
    panel.querySelector('#mk-run').addEventListener('click', () => {
      if (!main.querySelector('#mk-input').value.trim()) return showToast('Enter content first.', 'warning');
      const out = conv.convertMarkup(main.querySelector('#mk-input').value, panel.querySelector('#mk-from').value, panel.querySelector('#mk-to').value);
      const mime = out.ext === 'html' ? 'text/html' : out.ext === 'md' ? 'text/markdown' : 'text/plain';
      ui.renderResultsCenter(results, { headline: 'Converted', outputs: [{ originalName: `${sourceName}.${out.ext}`, ext: out.ext, blob: new Blob([out.text], { type: mime }), textContent: out.text }] });
    });
    refresh();
    if (initialFiles.length) initialFiles[0].text().then(t => { sourceName = getBaseName(initialFiles[0].name); main.querySelector('#mk-input').value = t; refresh(); });
  }

  /* ----------------------------------------------------------------------
     8. ZIP ARCHIVE (Clean Dual Mode + Settings Drawer)
     ---------------------------------------------------------------------- */
  function mountZipUtility(root, { initialFiles = [] }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let mode = 'create', filesToZip = [], currentZip = null;

    const render = () => {
      if (mode === 'create') {
        if (!filesToZip.length) {
          ui.renderDropZone(main, { title: 'Drop files to zip', desc: '', accept: '*/*', multiple: true, id: 'zp-drop' }, fs => { filesToZip.push(...fs); render(); panel.querySelector('#zp-run').disabled = false; });
        } else {
          main.innerHTML = `<div class="toolbar-strip"><strong>${filesToZip.length} files · ${formatBytes(filesToZip.reduce((s, f) => s + f.size, 0))}</strong><button type="button" class="btn btn-danger btn-xs" id="zp-clr">Clear</button></div><div class="zip-entry-list" id="zp-list"></div><div id="zp-add" style="margin-top:11px;"></div>`;
          const list = main.querySelector('#zp-list');
          filesToZip.forEach((f, idx) => {
            const row = document.createElement('div'); row.className = 'zip-entry';
            row.innerHTML = `<span class="zip-entry-name">${escapeHtml(f.name)}</span><div style="display:flex;align-items:center;gap:8px;"><span class="zip-entry-size">${formatBytes(f.size)}</span><button class="btn btn-danger btn-xs">✕</button></div>`;
            row.querySelector('button').addEventListener('click', () => { filesToZip.splice(idx, 1); render(); panel.querySelector('#zp-run').disabled = !filesToZip.length; });
            list.appendChild(row);
          });
          main.querySelector('#zp-clr').addEventListener('click', () => { filesToZip = []; render(); panel.querySelector('#zp-run').disabled = true; });
          ui.renderDropZone(main.querySelector('#zp-add'), { title: '+ Add files', desc: '', accept: '*/*', multiple: true, compact: true, id: 'zp-add-in' }, fs => { filesToZip.push(...fs); render(); });
        }
      } else {
        if (!currentZip) {
          ui.renderDropZone(main, { title: 'Drop a .ZIP file', desc: '', accept: '.zip', id: 'uz-drop' }, async fs => {
            try { currentZip = await conv.inspectZip(fs[0]); currentZip.name = fs[0].name; render(); }
            catch (err) { showToast(err.message, 'error'); }
          });
        } else {
          main.innerHTML = `<div class="toolbar-strip"><strong>${escapeHtml(currentZip.name)} · ${currentZip.entries.length} files</strong><button type="button" class="btn btn-secondary btn-xs" id="uz-chg">Change</button></div><div class="zip-entry-list" id="uz-list"></div>`;
          const list = main.querySelector('#uz-list');
          currentZip.entries.forEach(en => {
            const row = document.createElement('div'); row.className = 'zip-entry';
            row.innerHTML = `<span class="zip-entry-name">${escapeHtml(en.name)}</span><div style="display:flex;align-items:center;gap:8px;"><span class="zip-entry-size">${formatBytes(en.size)}</span><button class="btn btn-success btn-xs">Save</button></div>`;
            row.querySelector('button').addEventListener('click', async () => { downloadBlob(await en.entry.async('blob'), en.name.split('/').pop() || 'file'); });
            list.appendChild(row);
          });
          main.querySelector('#uz-chg').addEventListener('click', () => { currentZip = null; render(); });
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
      panel.querySelectorAll('[data-zm]').forEach(x => x.classList.remove('active')); b.classList.add('active'); mode = b.dataset.zm;
      panel.querySelector('#zp-c').classList.toggle('hidden', mode !== 'create'); render();
    }));
    panel.querySelector('#zp-lvl').addEventListener('input', e => { panel.querySelector('#zp-lvl-v').textContent = e.target.value; });
    panel.querySelector('#zp-run').addEventListener('click', async () => {
      if (!filesToZip.length) return;
      const btn = panel.querySelector('#zp-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const blob = await conv.createZipFromFiles(filesToZip, parseInt(panel.querySelector('#zp-lvl').value, 10), (c, t, m) => tracker.update(c, t, m));
        tracker.done('Done'); setTimeout(() => tracker.remove(), 600);
        ui.renderResultsCenter(results, { headline: 'ZIP Ready', outputs: [{ originalName: `${panel.querySelector('#zp-name').value || 'archive'}.zip`, ext: 'zip', blob, originalSize: filesToZip.reduce((s, f) => s + f.size, 0) }] });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    if (initialFiles.length) {
      if (initialFiles.length === 1 && detectFileType(initialFiles[0]) === 'zip') {
        mode = 'extract'; panel.querySelector('[data-zm="extract"]').click();
        conv.inspectZip(initialFiles[0]).then(z => { currentZip = z; currentZip.name = initialFiles[0].name; render(); });
        return;
      }
      filesToZip = [...initialFiles]; panel.querySelector('#zp-run').disabled = false;
    }
    render();
  }

  FCPro.convertTools = {
    'docx-to-pdf': (r, c) => mountDocxToPdf(r, c),
    'excel-to-pdf': (r, c) => mountExcelToPdf(r, c),
    'text-to-pdf': (r, c) => mountTextToPdf(r, c),
    'image-converter': (r, c) => mountImageConverter(r, c),
    'image-compressor': (r, c) => mountImageCompressor(r, c),
    'data-converter': (r, c) => mountDataConverter(r, c),
    'markdown-converter': (r, c) => mountMarkdownConverter(r, c),
    'zip-utility': (r, c) => mountZipUtility(r, c)
  };
})(window);
