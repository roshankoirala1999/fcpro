/* ==========================================================================
   FileCraft Pro — Document, Image, Data & Archive Tool Workspaces
   DOCX→PDF, Excel/CSV→PDF, Text/MD/HTML→PDF, Batch Image Converter/Resizer,
   Image Compressor (with live Before/After slider & Target KB solver),
   Data Matrix Converter (CSV/TSV/JSON/XLSX/HTML/MD), Markup Converter, ZIP.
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
     1. DOCX TO PDF
     ---------------------------------------------------------------------- */
  function mountDocxToPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null;

    const loadFile = (file) => {
      if (detectFileType(file) !== 'docx') { showToast('Please upload a .docx Word document.', 'warning'); return; }
      sourceFile = file;
      main.innerHTML = `<div class="callout callout-success">Loaded <strong>${escapeHtml(file.name)}</strong> (${formatBytes(file.size)})</div>
        <div id="docx-preview" class="md-preview hidden"></div>
        <button type="button" class="btn btn-secondary btn-xs" id="dx-change" style="margin-top:10px;">Change File</button>`;
      main.querySelector('#dx-change').addEventListener('click', () => { sourceFile = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#dx-run').disabled = true; });
      panel.querySelector('#dx-run').disabled = false;
    };
    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop a Word (.docx) file', desc: 'Extracts headings, paragraphs, lists, and tables into a crisp selectable PDF', accept: '.docx', id: 'dx-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <h3 class="panel-title">PDF Layout</h3>
      <div class="field"><label class="field-label">Page Size</label>
        <select class="select" id="dx-size"><option value="a4">A4</option><option value="letter">Letter</option><option value="legal">Legal</option></select>
      </div>
      <div class="field"><label class="field-label">Font Size (pt)</label><input type="number" class="input" id="dx-fs" min="7" max="18" step="0.5" value="10.5"></div>
      <div class="field"><label class="field-label">Margin (pt)</label><input type="number" class="input" id="dx-m" min="18" max="90" value="46"></div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="dx-run" disabled>Convert DOCX to PDF</button>
    `;

    panel.querySelector('#dx-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const btn = panel.querySelector('#dx-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      tracker.update(1, 2, 'Reading Word document…');
      try {
        const res = await conv.docxToPdf(sourceFile, {
          pageSize: panel.querySelector('#dx-size').value,
          fontSize: parseFloat(panel.querySelector('#dx-fs').value) || 10.5,
          margin: parseFloat(panel.querySelector('#dx-m').value) || 46
        });
        tracker.done('Converted!'); setTimeout(() => tracker.remove(), 700);
        const pv = main.querySelector('#docx-preview');
        if (pv) { pv.innerHTML = res.html; pv.classList.remove('hidden'); }
        ui.renderResultsCenter(results, { headline: 'Word Converted to PDF', outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob: res.pdfBlob, originalSize: sourceFile.size, note: 'Crisp vector text PDF' }], onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
  }

  /* ----------------------------------------------------------------------
     2. EXCEL / CSV TO PDF
     ---------------------------------------------------------------------- */
  function mountExcelToPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let sourceFile = null;

    const loadFile = (file) => {
      sourceFile = file;
      main.innerHTML = `<div class="callout callout-success">Loaded <strong>${escapeHtml(file.name)}</strong> (${formatBytes(file.size)})</div>
        <button type="button" class="btn btn-secondary btn-xs" id="xl-change">Change File</button>`;
      main.querySelector('#xl-change').addEventListener('click', () => { sourceFile = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#xl-run').disabled = true; });
      panel.querySelector('#xl-run').disabled = false;
    };
    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop an Excel or CSV file', desc: 'Supports .xlsx, .xls, .ods, .csv, .tsv — formats clean grid tables in PDF', accept: '.xlsx,.xls,.csv,.ods,.tsv', id: 'xl-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <h3 class="panel-title">Table PDF Options</h3>
      <div class="field"><label class="field-label">Page Size</label>
        <select class="select" id="xl-size"><option value="a4">A4</option><option value="letter">Letter</option><option value="a3">A3 (Wide Tables)</option><option value="legal">Legal</option></select>
      </div>
      <div class="field"><label class="field-label">Orientation</label>
        <select class="select" id="xl-orient"><option value="landscape" selected>Landscape (Recommended)</option><option value="portrait">Portrait</option></select>
      </div>
      <div class="field"><label class="field-label">Font Size (pt)</label><input type="number" class="input" id="xl-fs" min="6" max="14" step="0.5" value="9"></div>
      <label class="checkbox-row"><input type="checkbox" id="xl-all" checked><span>Include all worksheet tabs</span></label>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="xl-run" disabled>Convert to PDF</button>
    `;

    panel.querySelector('#xl-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const btn = panel.querySelector('#xl-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      tracker.update(1, 2, 'Building PDF table layout…');
      try {
        const res = await conv.spreadsheetToPdf(sourceFile, {
          pageSize: panel.querySelector('#xl-size').value,
          orientation: panel.querySelector('#xl-orient').value,
          fontSize: parseFloat(panel.querySelector('#xl-fs').value) || 9,
          allSheets: panel.querySelector('#xl-all').checked
        });
        tracker.done('Done!'); setTimeout(() => tracker.remove(), 700);
        ui.renderResultsCenter(results, { headline: 'Spreadsheet Converted to PDF', outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob: res.pdfBlob, note: `${res.sheetCount} sheet${res.sheetCount > 1 ? 's' : ''}` }], onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
  }

  /* ----------------------------------------------------------------------
     3. TEXT / MARKDOWN / HTML / CODE TO PDF
     ---------------------------------------------------------------------- */
  function mountTextToPdf(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let currentName = 'document';

    main.innerHTML = `
      <div class="toolbar-strip">
        <strong style="font-size:0.95rem;">Write, paste, or upload a text file</strong>
        <label class="btn btn-secondary btn-xs" style="cursor:pointer;">
          Upload File
          <input type="file" class="sr-only" id="tx-file" accept=".txt,.md,.markdown,.html,.htm,.log,.json,.js,.py,.css,.xml,.yaml,.yml,.sql">
        </label>
      </div>
      <textarea class="textarea" id="tx-input" style="min-height:360px;" placeholder="# Project Summary&#10;&#10;Paste Markdown, HTML, plain text, or source code here…"># Welcome to FileCraft Pro

Write clean **Markdown**, **HTML**, plain text, or **code** and export a crisp, tiny, selectable vector PDF instantly.

- Zero uploads — runs 100% in your browser
- Crisp typography with automatic page breaks
- Works smoothly on Web and PC</textarea>
    `;

    panel.innerHTML = `
      <h3 class="panel-title">PDF Settings</h3>
      <div class="field"><label class="field-label">Input Format</label>
        <select class="select" id="tx-mode">
          <option value="md" selected>Markdown (.md)</option>
          <option value="txt">Plain Text (.txt)</option>
          <option value="html">HTML (.html)</option>
          <option value="code">Source Code (Monospace)</option>
        </select>
      </div>
      <div class="field"><label class="field-label">Filename</label><input class="input" id="tx-name" value="document"></div>
      <div class="row-2">
        <div class="field"><label class="field-label">Page Size</label>
          <select class="select" id="tx-size"><option value="a4">A4</option><option value="letter">Letter</option><option value="legal">Legal</option></select>
        </div>
        <div class="field"><label class="field-label">Orientation</label>
          <select class="select" id="tx-orient"><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select>
        </div>
      </div>
      <div class="row-2">
        <div class="field"><label class="field-label">Font Size (pt)</label><input type="number" class="input" id="tx-fs" min="7" max="20" value="10.5"></div>
        <div class="field"><label class="field-label">Margin (pt)</label><input type="number" class="input" id="tx-m" min="18" max="90" value="46"></div>
      </div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="tx-run">Export Vector PDF</button>
    `;

    const loadFile = async (f) => {
      currentName = getBaseName(f.name);
      panel.querySelector('#tx-name').value = currentName;
      main.querySelector('#tx-input').value = await f.text();
      const det = detectFileType(f);
      if (det === 'md') panel.querySelector('#tx-mode').value = 'md';
      else if (det === 'html') panel.querySelector('#tx-mode').value = 'html';
      else if (['js','py','json','css','xml','yaml','yml','sql'].includes(f.name.split('.').pop()?.toLowerCase())) panel.querySelector('#tx-mode').value = 'code';
      else panel.querySelector('#tx-mode').value = 'txt';
      showToast(`Loaded ${f.name}`, 'success', 2000);
    };

    main.querySelector('#tx-file').addEventListener('change', e => {
      if (e.target.files?.[0]) loadFile(e.target.files[0]);
      e.target.value = '';
    });

    panel.querySelector('#tx-run').addEventListener('click', async () => {
      const btn = panel.querySelector('#tx-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      tracker.update(1, 2, 'Generating vector PDF…');
      try {
        const blob = await conv.textOrMarkupToPdf(main.querySelector('#tx-input').value, panel.querySelector('#tx-mode').value, {
          pageSize: panel.querySelector('#tx-size').value,
          orientation: panel.querySelector('#tx-orient').value,
          fontSize: parseFloat(panel.querySelector('#tx-fs').value) || 10.5,
          margin: parseFloat(panel.querySelector('#tx-m').value) || 46,
          title: panel.querySelector('#tx-name').value || currentName
        });
        tracker.done('Ready!'); setTimeout(() => tracker.remove(), 600);
        ui.renderResultsCenter(results, { headline: 'PDF Exported', outputs: [{ originalName: `${panel.querySelector('#tx-name').value || currentName}.pdf`, ext: 'pdf', blob, note: 'Crisp vector text' }], onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    if (initialFiles.length) loadFile(initialFiles[0]);
  }

  /* ----------------------------------------------------------------------
     4. BATCH IMAGE CONVERTER, RESIZER & FILTERS
     ---------------------------------------------------------------------- */
  function mountImageConverter(root, { initialFiles = [], onChainTool }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let files = [];

    const addFiles = (newFiles) => {
      for (const f of newFiles) {
        if (isImageType(detectFileType(f))) files.push({ id: crypto.randomUUID(), file: f, url: trackUrl(f) });
        else showToast(`Skipped ${f.name} (images only).`, 'warning');
      }
      renderList();
      panel.querySelector('#ic-run').disabled = files.length === 0;
    };

    const renderList = () => {
      if (!files.length) {
        ui.renderDropZone(main, { title: 'Drop images to convert & resize', desc: 'JPG, PNG, WEBP, GIF, BMP, SVG, ICO — batch convert all at once', accept: '.jpg,.jpeg,.png,.webp,.gif,.bmp,.svg,.ico', multiple: true, id: 'ic-drop' }, addFiles);
        return;
      }
      main.innerHTML = `
        <div class="toolbar-strip">
          <strong>${files.length} image${files.length > 1 ? 's' : ''} queued</strong>
          <button type="button" class="btn btn-danger btn-xs" id="ic-clear">Clear All</button>
        </div>
        <div class="files-grid" id="ic-grid"></div>
        <div id="ic-add"></div>
      `;
      const grid = main.querySelector('#ic-grid');
      files.forEach(item => {
        const card = document.createElement('div');
        card.className = 'file-card';
        card.style.cursor = 'default';
        card.innerHTML = `
          <div class="file-card-thumb"><img src="${item.url}" alt="${escapeHtml(item.file.name)}"></div>
          <div class="file-card-body">
            <div class="file-card-name" title="${escapeHtml(item.file.name)}">${escapeHtml(item.file.name)}</div>
            <div class="file-card-meta">${detectFileType(item.file).toUpperCase()} · ${formatBytes(item.file.size)}</div>
            <div class="file-card-actions"><button type="button" class="btn btn-danger btn-xs">Remove</button></div>
          </div>
        `;
        card.querySelector('button').addEventListener('click', () => {
          files = files.filter(x => x.id !== item.id);
          renderList();
          panel.querySelector('#ic-run').disabled = files.length === 0;
        });
        grid.appendChild(card);
      });
      main.querySelector('#ic-clear').addEventListener('click', () => { files = []; results.innerHTML = ''; renderList(); panel.querySelector('#ic-run').disabled = true; });
      ui.renderDropZone(main.querySelector('#ic-add'), { title: 'Add more images', desc: 'Drop or click', accept: 'image/*', multiple: true, compact: true, id: 'ic-add-in' }, addFiles);
    };

    panel.innerHTML = `
      <h3 class="panel-title">Conversion Options</h3>
      <div class="field"><label class="field-label">Output Format</label>
        <select class="select" id="ic-fmt">
          <option value="webp">WEBP (Modern Smallest)</option>
          <option value="png">PNG (Lossless + Transparency)</option>
          <option value="jpeg">JPG (Universal Photo)</option>
          <option value="bmp">BMP (24-bit Uncompressed)</option>
          <option value="ico">ICO (Windows / Favicon)</option>
        </select>
      </div>
      <div class="field"><label class="field-label"><span>Quality</span><span class="range-value" id="ic-qv">92%</span></label><input type="range" class="range" id="ic-q" min="15" max="100" value="92"></div>
      <div class="field"><label class="field-label">Resize Mode</label>
        <select class="select" id="ic-rm">
          <option value="original">Keep Original Size</option>
          <option value="percent">Scale by Percentage (%)</option>
          <option value="maxWidth">Max Width (px)</option>
          <option value="exact">Exact Width × Height</option>
        </select>
      </div>
      <div id="ic-pct-w" class="field hidden"><label class="field-label">Scale (%)</label><input type="number" class="input" id="ic-pct" min="5" max="400" value="50"></div>
      <div id="ic-mw-w" class="field hidden"><label class="field-label">Max Width (px)</label><input type="number" class="input" id="ic-mw" min="16" value="1280"></div>
      <div id="ic-ex-w" class="hidden">
        <div class="row-2">
          <div class="field"><label class="field-label">Width (px)</label><input type="number" class="input" id="ic-w" placeholder="Auto"></div>
          <div class="field"><label class="field-label">Height (px)</label><input type="number" class="input" id="ic-h" placeholder="Auto"></div>
        </div>
        <label class="checkbox-row"><input type="checkbox" id="ic-aspect" checked><span>Keep aspect ratio</span></label>
      </div>
      <div class="row-2">
        <div class="field"><label class="field-label">Rotate</label>
          <select class="select" id="ic-rot"><option value="0">0°</option><option value="90">90° CW</option><option value="180">180°</option><option value="270">90° CCW</option></select>
        </div>
        <div class="field"><label class="field-label">Filter</label>
          <select class="select" id="ic-flt"><option value="none">None</option><option value="grayscale">Grayscale</option><option value="sepia">Sepia</option><option value="bright">Brighten</option><option value="contrast">High Contrast</option><option value="invert">Invert</option></select>
        </div>
      </div>
      <div class="row-2" style="margin-bottom:10px;">
        <label class="checkbox-row"><input type="checkbox" id="ic-fh"><span>Flip Horizontal</span></label>
        <label class="checkbox-row"><input type="checkbox" id="ic-fv"><span>Flip Vertical</span></label>
      </div>
      <div class="field"><label class="field-label">Background Fill (JPG/BMP)</label><input type="color" class="input" id="ic-bg" value="#FFFFFF" style="padding:3px;height:36px;"></div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="ic-run" disabled>Convert Images</button>
    `;

    panel.querySelector('#ic-q').addEventListener('input', e => panel.querySelector('#ic-qv').textContent = `${e.target.value}%`);
    panel.querySelector('#ic-rm').addEventListener('change', e => {
      const m = e.target.value;
      panel.querySelector('#ic-pct-w').classList.toggle('hidden', m !== 'percent');
      panel.querySelector('#ic-mw-w').classList.toggle('hidden', m !== 'maxWidth');
      panel.querySelector('#ic-ex-w').classList.toggle('hidden', m !== 'exact');
    });

    panel.querySelector('#ic-run').addEventListener('click', async () => {
      if (!files.length) return;
      const btn = panel.querySelector('#ic-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      const outputs = [];
      try {
        for (let i = 0; i < files.length; i++) {
          const item = files[i];
          tracker.update(i + 1, files.length, `Converting ${item.file.name}…`);
          await yieldToUI();
          const res = await conv.convertImage(item.file, {
            format: panel.querySelector('#ic-fmt').value,
            quality: parseInt(panel.querySelector('#ic-q').value, 10) / 100,
            resizeMode: panel.querySelector('#ic-rm').value,
            percent: parseFloat(panel.querySelector('#ic-pct').value) || 100,
            maxWidth: parseInt(panel.querySelector('#ic-mw').value, 10) || 0,
            width: parseInt(panel.querySelector('#ic-w').value, 10) || 0,
            height: parseInt(panel.querySelector('#ic-h').value, 10) || 0,
            maintainAspect: panel.querySelector('#ic-aspect').checked,
            rotate: parseInt(panel.querySelector('#ic-rot').value, 10) || 0,
            flipH: panel.querySelector('#ic-fh').checked,
            flipV: panel.querySelector('#ic-fv').checked,
            filter: panel.querySelector('#ic-flt').value,
            bgColor: panel.querySelector('#ic-bg').value
          });
          outputs.push({ originalName: item.file.name, ext: res.ext, blob: res.blob, originalSize: item.file.size, note: `${res.width}×${res.height}px` });
        }
        tracker.done('Converted!'); setTimeout(() => tracker.remove(), 700);
        ui.renderResultsCenter(results, { headline: `Converted ${outputs.length} Image${outputs.length > 1 ? 's' : ''}`, outputs, zipName: 'converted_images.zip', onChainTool });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    renderList();
    if (initialFiles.length) addFiles(initialFiles);
  }

  /* ----------------------------------------------------------------------
     5. IMAGE COMPRESSOR (Before/After Slider + Target KB Binary Search!)
     ---------------------------------------------------------------------- */
  function mountImageCompressor(root, { initialFiles = [], onChainTool }) {
    const { main, panel, results } = makeTwoCol(root);
    let sourceFile = null;
    let origUrl = null;
    let afterUrl = null;
    let timer = null;

    const refreshPreview = () => {
      if (!sourceFile) return;
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const format = panel.querySelector('#imc-fmt').value;
        const quality = parseInt(panel.querySelector('#imc-q').value, 10) / 100;
        const maxWidth = parseInt(panel.querySelector('#imc-mw').value, 10) || 0;
        const targetKB = parseFloat(panel.querySelector('#imc-kb').value) || 0;
        const res = await conv.compressImageSmart(sourceFile, { format, quality, maxWidth, targetKB });
        afterUrl = trackUrl(res.blob);
        const pct = Math.round((1 - res.blob.size / sourceFile.size) * 100);
        const imgAfter = main.querySelector('#cmp-after-img');
        if (imgAfter) imgAfter.src = afterUrl;
        const meter = main.querySelector('#imc-meter');
        if (meter) {
          meter.innerHTML = `
            <div class="size-meter-row">
              <span>Original: <strong>${formatBytes(sourceFile.size)}</strong></span>
              <span>Compressed: <strong>${formatBytes(res.blob.size)}</strong> (${res.width}×${res.height})</span>
            </div>
            <div class="size-bar-track"><div class="size-bar-fill ${pct < 0 ? 'larger' : ''}" style="width:${Math.min(100, Math.max(4, Math.round((res.blob.size / sourceFile.size) * 100)))}%;"></div></div>
            <div style="margin-top:6px;display:flex;justify-content:space-between;align-items:center;">
              <span class="savings-badge ${pct < 0 ? 'warn' : ''}">${pct >= 0 ? `-${pct}% saved` : `+${Math.abs(pct)}% larger`}</span>
              ${targetKB > 0 && res.qualityUsed ? `<span style="font-size:0.74rem;color:var(--text-tertiary);">Auto-tuned quality: ${Math.round(res.qualityUsed * 100)}%</span>` : ''}
            </div>
          `;
        }
        panel.querySelector('#imc-run').onclick = () => {
          ui.renderResultsCenter(results, {
            headline: 'Image Compressed',
            defaultSuffix: '_compressed',
            outputs: [{ originalName: sourceFile.name, ext: res.ext, blob: res.blob, originalSize: sourceFile.size, note: `${res.width}×${res.height}px` }],
            onChainTool
          });
        };
      }, 220);
    };

    const loadFile = (file) => {
      if (!isImageType(detectFileType(file))) { showToast('Upload an image file.', 'warning'); return; }
      sourceFile = file;
      origUrl = trackUrl(file);
      main.innerHTML = `
        <div class="toolbar-strip">
          <strong>${escapeHtml(file.name)}</strong>
          <button type="button" class="btn btn-secondary btn-xs" id="imc-change">Change Image</button>
        </div>
        <div class="size-meter" id="imc-meter"><span style="font-size:0.84rem;color:var(--text-tertiary);">Computing preview…</span></div>
        <div class="compare-box">
          <div class="compare-inner">
            <img src="${origUrl}" alt="Original">
            <div class="compare-after-wrap" id="cmp-after-wrap">
              <img id="cmp-after-img" src="${origUrl}" alt="Compressed">
            </div>
            <div class="compare-handle" id="cmp-handle"></div>
            <span class="compare-label left">Original</span>
            <span class="compare-label right">Compressed</span>
            <input type="range" class="compare-range" id="cmp-slider" min="0" max="100" value="50" aria-label="Compare before and after">
          </div>
        </div>
        <p class="field-hint" style="text-align:center;margin-top:8px;">Drag the center slider left/right to inspect visual sharpness.</p>
      `;
      main.querySelector('#imc-change').addEventListener('click', () => { sourceFile = null; results.innerHTML = ''; renderEmpty(); panel.querySelector('#imc-run').disabled = true; });
      main.querySelector('#cmp-slider').addEventListener('input', e => {
        const v = e.target.value;
        main.querySelector('#cmp-after-wrap').style.clipPath = `inset(0 0 0 ${v}%)`;
        main.querySelector('#cmp-handle').style.left = `${v}%`;
      });
      panel.querySelector('#imc-run').disabled = false;
      refreshPreview();
    };

    const renderEmpty = () => ui.renderDropZone(main, { title: 'Drop an image to compress', desc: 'Live side-by-side quality slider plus automatic Target KB mode for portals & passport uploads', accept: '.jpg,.jpeg,.png,.webp,.bmp', id: 'imc-drop' }, f => loadFile(f[0]));

    panel.innerHTML = `
      <h3 class="panel-title">Smart Compression</h3>
      <div class="field"><label class="field-label">Output Format</label>
        <select class="select" id="imc-fmt"><option value="jpeg">JPG (Universal)</option><option value="webp">WEBP (Smallest)</option><option value="png">PNG (Lossless)</option></select>
      </div>
      <div class="field"><label class="field-label"><span>Quality</span><span class="range-value" id="imc-qv">78%</span></label><input type="range" class="range" id="imc-q" min="10" max="98" value="78"></div>
      <div class="field"><label class="field-label">Target Size (KB) — Optional</label><input type="number" class="input" id="imc-kb" min="0" placeholder="e.g. 100 (binary-search auto)">
        <p class="field-hint">Auto-finds the highest quality that stays under your KB limit.</p>
      </div>
      <div class="field"><label class="field-label">Max Width (px) — Optional</label><input type="number" class="input" id="imc-mw" min="0" placeholder="Keep original width"></div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="imc-run" disabled>Save Compressed Image</button>
    `;

    ['#imc-fmt', '#imc-kb', '#imc-mw'].forEach(sel => panel.querySelector(sel).addEventListener('input', refreshPreview));
    panel.querySelector('#imc-q').addEventListener('input', e => {
      panel.querySelector('#imc-qv').textContent = `${e.target.value}%`;
      refreshPreview();
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
  }

  /* ----------------------------------------------------------------------
     6. DATA & SPREADSHEET CONVERTER (CSV ↔ TSV ↔ JSON ↔ XLSX ↔ HTML ↔ MD)
     ---------------------------------------------------------------------- */
  function mountDataConverter(root, { initialFiles = [] }) {
    const { main, panel, results } = makeTwoCol(root);
    let parsed = null;
    let sourceName = 'data';

    main.innerHTML = `
      <div class="toolbar-strip">
        <strong style="font-size:0.95rem;">Upload a file or paste CSV / JSON</strong>
        <label class="btn btn-secondary btn-xs" style="cursor:pointer;">Upload CSV / JSON / XLSX
          <input type="file" class="sr-only" id="dc-file" accept=".csv,.tsv,.json,.xlsx,.xls,.ods">
        </label>
      </div>
      <textarea class="textarea" id="dc-input" style="min-height:170px;" placeholder="name,role,city&#10;Roshan,Engineer,Kathmandu&#10;Sita,Designer,Pokhara">name,role,city
Roshan,Engineer,Kathmandu
Sita,Designer,Pokhara
Aarav,Analyst,Lalitpur</textarea>
      <div style="margin-top:14px;">
        <div class="field-label">Live Table Preview</div>
        <div class="table-preview-wrap" id="dc-preview"></div>
      </div>
    `;

    panel.innerHTML = `
      <h3 class="panel-title">Convert Data</h3>
      <div class="field"><label class="field-label">Convert To</label>
        <select class="select" id="dc-fmt">
          <option value="json">JSON (.json)</option>
          <option value="xlsx">Excel Workbook (.xlsx)</option>
          <option value="csv">CSV (.csv)</option>
          <option value="tsv">TSV (.tsv)</option>
          <option value="md">Markdown Table (.md)</option>
          <option value="html">HTML Table (.html)</option>
        </select>
      </div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="dc-run">Convert & Download</button>
    `;

    const renderTable = (rows) => {
      const box = main.querySelector('#dc-preview');
      if (!rows || !rows.length) { box.innerHTML = '<div style="padding:16px;color:var(--text-tertiary);font-size:0.84rem;">No rows parsed yet.</div>'; return; }
      const head = `<thead><tr>${rows[0].map(c => `<th>${escapeHtml(c)}</th>`).join('')}</tr></thead>`;
      const body = `<tbody>${rows.slice(1, 51).map(r => `<tr>${r.map(c => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody>`;
      box.innerHTML = `<table class="data-table">${head}${body}</table>`;
    };

    const parseText = async () => {
      try {
        parsed = await conv.parseDataInput(main.querySelector('#dc-input').value, 'auto');
        renderTable(parsed.rows);
      } catch (_) {}
    };

    main.querySelector('#dc-input').addEventListener('input', parseText);
    main.querySelector('#dc-file').addEventListener('change', async e => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        sourceName = getBaseName(f.name);
        parsed = await conv.parseDataInput(f, 'auto');
        renderTable(parsed.rows);
        if (detectFileType(f) === 'json' || detectFileType(f) === 'csv') {
          main.querySelector('#dc-input').value = await f.text();
        }
        showToast(`Loaded ${f.name} (${parsed.rows.length} rows)`, 'success', 2200);
      } catch (err) { showToast(err.message, 'error'); }
      e.target.value = '';
    });

    panel.querySelector('#dc-run').addEventListener('click', async () => {
      try {
        if (!parsed) parsed = await conv.parseDataInput(main.querySelector('#dc-input').value, 'auto');
        const out = conv.convertDataRows(parsed.rows, parsed.json, panel.querySelector('#dc-fmt').value);
        ui.renderResultsCenter(results, {
          headline: 'Data Converted',
          outputs: [{ originalName: `${sourceName}.${out.ext}`, ext: out.ext, blob: out.blob, note: `${parsed.rows.length} rows`, textContent: out.preview ?? undefined }]
        });
      } catch (err) { showToast(`Conversion error: ${err.message}`, 'error'); }
    });

    parseText();
    if (initialFiles.length) {
      const f = initialFiles[0];
      sourceName = getBaseName(f.name);
      conv.parseDataInput(f, 'auto').then(res => { parsed = res; renderTable(res.rows); }).catch(() => {});
    }
  }

  /* ----------------------------------------------------------------------
     7. MARKDOWN ↔ HTML ↔ TEXT
     ---------------------------------------------------------------------- */
  function mountMarkdownConverter(root, { initialFiles = [] }) {
    const { main, panel, results } = makeTwoCol(root);
    let sourceName = 'document';

    main.innerHTML = `
      <div class="toolbar-strip">
        <strong style="font-size:0.95rem;">Source Input</strong>
        <label class="btn btn-secondary btn-xs" style="cursor:pointer;">Upload .md / .html / .txt
          <input type="file" class="sr-only" id="mk-file" accept=".md,.markdown,.html,.htm,.txt">
        </label>
      </div>
      <textarea class="textarea" id="mk-input" style="min-height:190px;"># Hello World

Write **Markdown**, *HTML*, or plain text and convert between formats with a live preview.

- Fast & offline-ready
- Clean output</textarea>
      <div style="margin-top:14px;">
        <div class="field-label">Live Rendered Preview</div>
        <div class="md-preview" id="mk-preview"></div>
      </div>
    `;

    panel.innerHTML = `
      <h3 class="panel-title">Markup Transform</h3>
      <div class="field"><label class="field-label">From</label>
        <select class="select" id="mk-from"><option value="md" selected>Markdown</option><option value="html">HTML</option><option value="text">Plain Text</option></select>
      </div>
      <div class="field"><label class="field-label">To</label>
        <select class="select" id="mk-to"><option value="html" selected>HTML (.html)</option><option value="md">Markdown (.md)</option><option value="text">Plain Text (.txt)</option></select>
      </div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="mk-run">Convert & Download</button>
    `;

    const refresh = () => {
      const from = panel.querySelector('#mk-from').value;
      const to = panel.querySelector('#mk-to').value;
      const out = conv.convertMarkup(main.querySelector('#mk-input').value, from, to);
      main.querySelector('#mk-preview').innerHTML = out.rendered || escapeHtml(out.text);
    };

    main.querySelector('#mk-input').addEventListener('input', refresh);
    panel.querySelector('#mk-from').addEventListener('change', refresh);
    panel.querySelector('#mk-to').addEventListener('change', refresh);
    main.querySelector('#mk-file').addEventListener('change', async e => {
      const f = e.target.files?.[0];
      if (!f) return;
      sourceName = getBaseName(f.name);
      main.querySelector('#mk-input').value = await f.text();
      const d = detectFileType(f);
      panel.querySelector('#mk-from').value = d === 'html' ? 'html' : d === 'md' ? 'md' : 'text';
      refresh();
      e.target.value = '';
    });
    panel.querySelector('#mk-run').addEventListener('click', () => {
      const out = conv.convertMarkup(main.querySelector('#mk-input').value, panel.querySelector('#mk-from').value, panel.querySelector('#mk-to').value);
      const mime = out.ext === 'html' ? 'text/html' : out.ext === 'md' ? 'text/markdown' : 'text/plain';
      const blob = new Blob([out.text], { type: mime });
      ui.renderResultsCenter(results, { headline: 'Markup Converted', outputs: [{ originalName: `${sourceName}.${out.ext}`, ext: out.ext, blob, textContent: out.text }] });
    });

    refresh();
    if (initialFiles.length) initialFiles[0].text().then(t => { sourceName = getBaseName(initialFiles[0].name); main.querySelector('#mk-input').value = t; refresh(); });
  }

  /* ----------------------------------------------------------------------
     8. ZIP CREATOR & EXTRACTOR
     ---------------------------------------------------------------------- */
  function mountZipUtility(root, { initialFiles = [] }) {
    const { main, panel, progress, results } = makeTwoCol(root);
    let mode = 'create';
    let filesToZip = [];
    let currentZip = null;

    const render = () => {
      if (mode === 'create') {
        if (!filesToZip.length) {
          ui.renderDropZone(main, { title: 'Drop any files to create a ZIP archive', desc: 'Combine documents, photos, folders, or mixed files with DEFLATE compression', accept: '*/*', multiple: true, id: 'zp-drop' }, fs => { filesToZip.push(...fs); render(); panel.querySelector('#zp-run').disabled = false; });
        } else {
          main.innerHTML = `
            <div class="toolbar-strip">
              <strong>${filesToZip.length} file${filesToZip.length > 1 ? 's' : ''} (${formatBytes(filesToZip.reduce((s, f) => s + f.size, 0))})</strong>
              <button type="button" class="btn btn-danger btn-xs" id="zp-clr">Clear</button>
            </div>
            <div class="zip-entry-list" id="zp-list"></div>
            <div id="zp-add" style="margin-top:12px;"></div>
          `;
          const list = main.querySelector('#zp-list');
          filesToZip.forEach((f, idx) => {
            const row = document.createElement('div');
            row.className = 'zip-entry';
            row.innerHTML = `<span class="zip-entry-name">${escapeHtml(f.name)}</span><div style="display:flex;align-items:center;gap:8px;"><span class="zip-entry-size">${formatBytes(f.size)}</span><button class="btn btn-danger btn-xs">✕</button></div>`;
            row.querySelector('button').addEventListener('click', () => { filesToZip.splice(idx, 1); render(); panel.querySelector('#zp-run').disabled = !filesToZip.length; });
            list.appendChild(row);
          });
          main.querySelector('#zp-clr').addEventListener('click', () => { filesToZip = []; render(); panel.querySelector('#zp-run').disabled = true; });
          ui.renderDropZone(main.querySelector('#zp-add'), { title: 'Add more files', desc: 'Drop or click', accept: '*/*', multiple: true, compact: true, id: 'zp-add-in' }, fs => { filesToZip.push(...fs); render(); });
        }
      } else {
        if (!currentZip) {
          ui.renderDropZone(main, { title: 'Drop a .ZIP file to inspect & extract', desc: 'Browse all contents and download individual files or extract all', accept: '.zip', id: 'uz-drop' }, async fs => {
            try {
              currentZip = await conv.inspectZip(fs[0]);
              currentZip.name = fs[0].name;
              render();
            } catch (err) { showToast('Invalid ZIP archive: ' + err.message, 'error'); }
          });
        } else {
          main.innerHTML = `
            <div class="toolbar-strip">
              <strong>${escapeHtml(currentZip.name)} · ${currentZip.entries.length} files</strong>
              <button type="button" class="btn btn-secondary btn-xs" id="uz-chg">Open Another ZIP</button>
            </div>
            <div class="zip-entry-list" id="uz-list"></div>
          `;
          const list = main.querySelector('#uz-list');
          currentZip.entries.forEach(en => {
            const row = document.createElement('div');
            row.className = 'zip-entry';
            row.innerHTML = `<span class="zip-entry-name">${escapeHtml(en.name)}</span><div style="display:flex;align-items:center;gap:8px;"><span class="zip-entry-size">${formatBytes(en.size)}</span><button class="btn btn-success btn-xs">Download</button></div>`;
            row.querySelector('button').addEventListener('click', async () => {
              const blob = await en.entry.async('blob');
              downloadBlob(blob, en.name.split('/').pop() || 'file');
              showToast(`Extracted ${en.name}`, 'success', 2000);
            });
            list.appendChild(row);
          });
          main.querySelector('#uz-chg').addEventListener('click', () => { currentZip = null; render(); });
        }
      }
    };

    panel.innerHTML = `
      <h3 class="panel-title">Archive Mode</h3>
      <div class="seg-group" style="margin-bottom:14px;">
        <button type="button" class="seg-btn active" data-zm="create">Create ZIP</button>
        <button type="button" class="seg-btn" data-zm="extract">Extract ZIP</button>
      </div>
      <div id="zp-create-opts">
        <div class="field"><label class="field-label">Archive Name</label><input class="input" id="zp-name" value="archive"></div>
        <div class="field"><label class="field-label"><span>Compression Level</span><span class="range-value" id="zp-lvl-v">6 (Balanced)</span></label><input type="range" class="range" id="zp-lvl" min="0" max="9" value="6"></div>
        <button type="button" class="btn btn-primary btn-lg btn-block" id="zp-run" disabled>Create ZIP Archive</button>
      </div>
      <div id="zp-extract-opts" class="hidden">
        <div class="callout callout-info">Click Download beside any file in the list to extract it directly to your device.</div>
      </div>
    `;

    panel.querySelectorAll('[data-zm]').forEach(b => b.addEventListener('click', () => {
      panel.querySelectorAll('[data-zm]').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      mode = b.dataset.zm;
      panel.querySelector('#zp-create-opts').classList.toggle('hidden', mode !== 'create');
      panel.querySelector('#zp-extract-opts').classList.toggle('hidden', mode !== 'extract');
      render();
    }));
    panel.querySelector('#zp-lvl').addEventListener('input', e => {
      const v = parseInt(e.target.value, 10);
      panel.querySelector('#zp-lvl-v').textContent = v === 0 ? '0 (Store only)' : v >= 8 ? `${v} (Maximum)` : `${v} (Balanced)`;
    });
    panel.querySelector('#zp-run').addEventListener('click', async () => {
      if (!filesToZip.length) return;
      const btn = panel.querySelector('#zp-run'); btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        const blob = await conv.createZipFromFiles(filesToZip, parseInt(panel.querySelector('#zp-lvl').value, 10), (c, t, m) => tracker.update(c, t, m));
        tracker.done('ZIP Ready!'); setTimeout(() => tracker.remove(), 700);
        const origSum = filesToZip.reduce((s, f) => s + f.size, 0);
        ui.renderResultsCenter(results, { headline: 'ZIP Archive Created', outputs: [{ originalName: `${panel.querySelector('#zp-name').value || 'archive'}.zip`, ext: 'zip', blob, originalSize: origSum, note: `${filesToZip.length} files` }] });
      } catch (err) { tracker.remove(); showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    if (initialFiles.length) {
      if (initialFiles.length === 1 && detectFileType(initialFiles[0]) === 'zip') {
        mode = 'extract';
        panel.querySelector('[data-zm="extract"]').click();
        conv.inspectZip(initialFiles[0]).then(z => { currentZip = z; currentZip.name = initialFiles[0].name; render(); });
        return;
      }
      filesToZip = [...initialFiles];
      panel.querySelector('#zp-run').disabled = false;
    }
    render();
  }

  FCPro.convertTools = {
    'docx-to-pdf':        (root, ctx) => mountDocxToPdf(root, ctx),
    'excel-to-pdf':       (root, ctx) => mountExcelToPdf(root, ctx),
    'text-to-pdf':        (root, ctx) => mountTextToPdf(root, ctx),
    'image-converter':    (root, ctx) => mountImageConverter(root, ctx),
    'image-compressor':   (root, ctx) => mountImageCompressor(root, ctx),
    'data-converter':     (root, ctx) => mountDataConverter(root, ctx),
    'markdown-converter': (root, ctx) => mountMarkdownConverter(root, ctx),
    'zip-utility':        (root, ctx) => mountZipUtility(root, ctx)
  };
})(window);
