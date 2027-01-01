/* ==========================================================================
   Toolkit Pro — Fill PDF Forms Tool (Interactive AcroForm Filler)
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const { escapeHtml, detectFileType, formatBytes, showToast, formatPdfError } = FCPro.utils;
  const pdf = FCPro.pdfEngine;
  const ui = FCPro.ui;

  function mountFillPdf(root, { initialFiles = [], onChainTool }) {
    root.innerHTML = `
      <div class="tool-grid">
        <div class="tool-main">
          <div id="ff-stage"></div>
          <div id="ff-progress"></div>
          <div id="ff-results"></div>
        </div>
        <aside class="tool-panel" id="ff-panel"></aside>
      </div>
    `;
    const main = root.querySelector('#ff-stage');
    const panel = root.querySelector('#ff-panel');
    const progress = root.querySelector('#ff-progress');
    const results = root.querySelector('#ff-results');

    let sourceFile = null;
    let pdfDoc = null;
    let fields = [];
    let values = {};
    let currentPage = 1;
    let totalPages = 1;

    const renderPage = async () => {
      if (!pdfDoc) return;
      const canvas = main.querySelector('#ff-canvas');
      if (!canvas) return;
      const page = await pdfDoc.getPage(currentPage);
      const vp1 = page.getViewport({ scale: 1 });
      const scale = Math.min(1.3, 620 / Math.max(1, vp1.width));
      const vp = page.getViewport({ scale });
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const lbl = main.querySelector('#ff-page-label');
      if (lbl) lbl.textContent = `${currentPage} / ${totalPages}`;
    };

    const renderFieldsPanel = () => {
      if (!sourceFile) {
        panel.innerHTML = `
          <h3 class="panel-title">Form Fields</h3>
          <p style="font-size:0.86rem;color:var(--text-secondary);line-height:1.55;">
            Upload a fillable PDF form to detect all text inputs, checkboxes, dropdowns, and radio groups automatically.
          </p>
        `;
        return;
      }

      if (!fields.length) {
        panel.innerHTML = `
          <h3 class="panel-title">No Interactive Fields</h3>
          <div class="card" style="padding:14px;background:var(--bg-subtle);border:1px solid var(--border-subtle);margin-bottom:14px;">
            <p style="font-size:0.86rem;color:var(--text-secondary);line-height:1.55;margin:0 0 10px;">
              This PDF does not contain embedded fillable form fields (AcroForm). You can still type answers anywhere on the page using <strong>Edit PDF</strong>.
            </p>
            <button type="button" class="btn btn-primary btn-sm btn-block" id="ff-open-edit">Open in Edit PDF</button>
          </div>
        `;
        panel.querySelector('#ff-open-edit')?.addEventListener('click', () => {
          if (onChainTool && sourceFile) onChainTool('edit-pdf', sourceFile);
        });
        return;
      }

      panel.innerHTML = `
        <h3 class="panel-title">
          <span>Form Fields (${fields.length})</span>
          <button type="button" class="btn btn-secondary btn-xs" id="ff-clear-all">Clear</button>
        </h3>
        <div class="field" style="margin-bottom:10px;">
          <input type="search" class="input" id="ff-filter" placeholder="Filter fields…" aria-label="Filter form fields">
        </div>
        <div id="ff-fields-list" style="max-height:420px;overflow-y:auto;padding-right:4px;margin-bottom:12px;"></div>
        <label class="checkbox-row" style="margin-bottom:12px;">
          <input type="checkbox" id="ff-flatten">
          <span>Lock fields after saving (flatten form)</span>
        </label>
        <button type="button" class="btn btn-primary btn-lg btn-block" id="ff-save">Save Filled PDF</button>
      `;

      const listEl = panel.querySelector('#ff-fields-list');
      const renderList = (query = '') => {
        const q = query.trim().toLowerCase();
        const visible = q ? fields.filter(f => f.name.toLowerCase().includes(q)) : fields;
        listEl.innerHTML = visible.map((f, i) => {
          const fid = `ff-inp-${i}`;
          const safeName = escapeHtml(f.name);
          const pageBadge = f.page ? `<span style="font-size:0.72rem;color:var(--text-tertiary);font-weight:500;">p.${f.page}</span>` : '';
          const dis = f.readOnly ? 'disabled' : '';

          if (f.type === 'checkbox') {
            return `
              <div class="field" data-ff-row="${safeName}" style="padding:8px 10px;border:1px solid var(--border-subtle);border-radius:10px;margin-bottom:8px;">
                <label class="checkbox-row" for="${fid}" style="justify-content:space-between;">
                  <span style="display:flex;align-items:center;gap:8px;">
                    <input type="checkbox" id="${fid}" data-fname="${safeName}" ${values[f.name] ? 'checked' : ''} ${dis}>
                    <span style="font-weight:600;font-size:0.86rem;">${safeName}</span>
                  </span>
                  ${pageBadge}
                </label>
              </div>
            `;
          }
          if (f.type === 'dropdown' || f.type === 'radio') {
            const opts = (f.options || []).map(opt =>
              `<option value="${escapeHtml(opt)}" ${values[f.name] === opt ? 'selected' : ''}>${escapeHtml(opt)}</option>`
            ).join('');
            return `
              <div class="field" style="margin-bottom:10px;">
                <label class="field-label" for="${fid}" style="display:flex;justify-content:space-between;">
                  <span>${safeName}</span>${pageBadge}
                </label>
                <select class="select" id="${fid}" data-fname="${safeName}" ${dis}>
                  <option value="">— Select —</option>
                  ${opts}
                </select>
              </div>
            `;
          }
          if (f.type === 'optionList') {
            const selSet = new Set(Array.isArray(values[f.name]) ? values[f.name] : [values[f.name]]);
            const opts = (f.options || []).map(opt =>
              `<option value="${escapeHtml(opt)}" ${selSet.has(opt) ? 'selected' : ''}>${escapeHtml(opt)}</option>`
            ).join('');
            return `
              <div class="field" style="margin-bottom:10px;">
                <label class="field-label" for="${fid}" style="display:flex;justify-content:space-between;">
                  <span>${safeName}</span>${pageBadge}
                </label>
                <select class="select" id="${fid}" data-fname="${safeName}" multiple size="3" ${dis}>${opts}</select>
              </div>
            `;
          }
          if (f.multiline) {
            return `
              <div class="field" style="margin-bottom:10px;">
                <label class="field-label" for="${fid}" style="display:flex;justify-content:space-between;">
                  <span>${safeName}</span>${pageBadge}
                </label>
                <textarea class="textarea" rows="3" id="${fid}" data-fname="${safeName}" ${dis}>${escapeHtml(values[f.name] || '')}</textarea>
              </div>
            `;
          }
          return `
            <div class="field" style="margin-bottom:10px;">
              <label class="field-label" for="${fid}" style="display:flex;justify-content:space-between;">
                <span>${safeName}</span>${pageBadge}
              </label>
              <input type="text" class="input" id="${fid}" data-fname="${safeName}" value="${escapeHtml(values[f.name] || '')}" ${dis}>
            </div>
          `;
        }).join('') || `<p style="font-size:0.84rem;color:var(--text-tertiary);text-align:center;padding:16px 0;">No matching fields</p>`;

        listEl.querySelectorAll('[data-fname]').forEach(el => {
          const name = el.dataset.fname;
          const ev = el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input';
          el.addEventListener(ev, () => {
            if (el.type === 'checkbox') values[name] = el.checked;
            else if (el.multiple) values[name] = Array.from(el.selectedOptions).map(o => o.value);
            else values[name] = el.value;
          });
          el.addEventListener('focus', () => {
            const fObj = fields.find(x => x.name === name);
            if (fObj?.page && fObj.page !== currentPage && fObj.page <= totalPages) {
              currentPage = fObj.page;
              renderPage();
            }
          });
        });
      };

      renderList('');
      panel.querySelector('#ff-filter').addEventListener('input', e => renderList(e.target.value));
      panel.querySelector('#ff-clear-all').addEventListener('click', () => {
        for (const f of fields) {
          if (f.readOnly) continue;
          values[f.name] = f.type === 'checkbox' ? false : f.type === 'optionList' ? [] : '';
        }
        renderList(panel.querySelector('#ff-filter').value);
      });

      panel.querySelector('#ff-save').addEventListener('click', async () => {
        const btn = panel.querySelector('#ff-save');
        btn.disabled = true;
        const tracker = ui.createProgressTracker(progress);
        try {
          tracker.update(35, 100, 'Saving filled form…');
          const flatten = !!panel.querySelector('#ff-flatten').checked;
          const blob = await pdf.fillPdfFormFields(sourceFile, values, { flatten });
          tracker.done('Saved'); setTimeout(() => tracker.remove(), 500);
          // Refresh live preview with the newly filled PDF
          try {
            pdfDoc?.destroy?.();
            pdfDoc = await pdf.loadPdfJsDoc(blob);
            totalPages = pdfDoc.numPages;
            await renderPage();
          } catch (_) {}
          ui.renderResultsCenter(results, {
            headline: flatten ? 'Filled & Flattened PDF' : 'Filled PDF Form',
            defaultSuffix: '_filled',
            outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size, note: `${fields.length} field${fields.length === 1 ? '' : 's'}${flatten ? ' · locked' : ''}` }],
            onChainTool
          });
        } catch (err) {
          tracker.remove();
          showToast(formatPdfError(err), 'error', 4200);
        } finally {
          btn.disabled = false;
        }
      });
    };

    const loadFile = async (file) => {
      if (!file || detectFileType(file) !== 'pdf') return showToast('Please choose a PDF file.', 'warning');
      try {
        const info = await pdf.inspectPdfProtection(file);
        if (info.needsPassword) {
          showToast('This PDF is locked with a password. Unlock it first in Unlock & Protect PDF.', 'error', 4500);
          return;
        }
      } catch (err) {
        showToast(formatPdfError(err), 'error', 4500);
        return;
      }

      sourceFile = file;
      results.innerHTML = '';
      try {
        const formInfo = await pdf.readPdfFormFields(file);
        fields = Array.isArray(formInfo) ? formInfo : (formInfo?.fields || []);
        values = {};
        for (const f of fields) values[f.name] = f.value;

        pdfDoc?.destroy?.();
        pdfDoc = await pdf.loadPdfJsDoc(file);
        totalPages = pdfDoc.numPages;
        currentPage = 1;

        main.innerHTML = `
          <div class="editor-shell">
            <div class="file-pill-bar" style="margin-bottom:0;">
              <strong>${escapeHtml(file.name)} · ${formatBytes(file.size)} · ${fields.length} field${fields.length === 1 ? '' : 's'}</strong>
              <button type="button" class="btn btn-secondary btn-xs" id="ff-change">Change</button>
            </div>
            <div class="editor-stage-wrap" style="min-height:420px;">
              <canvas id="ff-canvas" style="max-width:100%;height:auto;box-shadow:var(--shadow-md);border-radius:4px;"></canvas>
            </div>
            <div class="editor-pager">
              <div class="toolbar-group">
                <button type="button" class="btn btn-secondary btn-xs" id="ff-prev" aria-label="Previous page">←</button>
                <span id="ff-page-label" style="font-size:0.82rem;font-weight:700;padding:0 6px;">1 / ${totalPages}</span>
                <button type="button" class="btn btn-secondary btn-xs" id="ff-next" aria-label="Next page">→</button>
              </div>
            </div>
          </div>
        `;
        main.querySelector('#ff-prev').addEventListener('click', () => { if (currentPage > 1) { currentPage--; renderPage(); } });
        main.querySelector('#ff-next').addEventListener('click', () => { if (currentPage < totalPages) { currentPage++; renderPage(); } });
        main.querySelector('#ff-change').addEventListener('click', () => {
          sourceFile = null; fields = []; values = {}; pdfDoc?.destroy?.(); pdfDoc = null; results.innerHTML = '';
          renderEmpty(); renderFieldsPanel();
        });
        renderFieldsPanel();
        await renderPage();
      } catch (err) {
        showToast(formatPdfError(err), 'error', 4200);
      }
    };

    const renderEmpty = () => {
      ui.renderDropZone(main, {
        title: 'Drop a fillable PDF form',
        desc: 'Type into existing form fields, check boxes, and save or flatten locally',
        accept: '.pdf',
        id: 'ff-drop'
      }, f => loadFile(f[0]));
    };

    renderEmpty();
    renderFieldsPanel();
    if (initialFiles.length) loadFile(initialFiles[0]);
    return () => { pdfDoc?.destroy?.(); };
  }

  FCPro.extraTools = FCPro.extraTools || {};
  FCPro.extraTools['fill-pdf'] = mountFillPdf;
})(window);
