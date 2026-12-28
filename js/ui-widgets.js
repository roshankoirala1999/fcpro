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
          <button class="btn btn-secondary btn-xs" data-chain="image-compressor">Compress</button>
          <button class="btn btn-secondary btn-xs" data-chain="images-to-pdf">To PDF</button>
          <button class="btn btn-secondary btn-xs" data-chain="image-converter">Resize / Convert</button>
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
    modal.classList.remove('hidden');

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
    document.getElementById('preview-modal')?.classList.add('hidden');
  }

  FCPro.ui = {
    renderDropZone,
    createProgressTracker,
    renderResultsCenter,
    openPreviewModal,
    closePreviewModal
  };
})(window);
