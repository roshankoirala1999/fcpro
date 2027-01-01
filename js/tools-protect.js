/* ==========================================================================
   Toolkit Pro — Unlock & Protect PDF Tool (100% Client-Side Encryption)
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const { escapeHtml, detectFileType, formatBytes, showToast, formatPdfError } = FCPro.utils;
  const pdf = FCPro.pdfEngine;
  const ui = FCPro.ui;

  function mountProtectPdf(root, { initialFiles = [], onChainTool }) {
    root.innerHTML = `
      <div class="tool-grid">
        <div class="tool-main">
          <div id="pp-stage"></div>
          <div id="pp-progress"></div>
          <div id="pp-results"></div>
        </div>
        <aside class="tool-panel" id="pp-panel"></aside>
      </div>
    `;
    const main = root.querySelector('#pp-stage');
    const panel = root.querySelector('#pp-panel');
    const progress = root.querySelector('#pp-progress');
    const results = root.querySelector('#pp-results');

    let sourceFile = null;
    let mode = 'protect'; // 'protect' | 'unlock'
    let status = null;

    panel.innerHTML = `
      <h3 class="panel-title">Unlock &amp; Protect</h3>
      <div class="segmented" style="margin-bottom:14px;">
        <button type="button" class="active" data-pp-mode="protect">Protect PDF</button>
        <button type="button" data-pp-mode="unlock">Unlock PDF</button>
      </div>

      <div id="pp-protect-fields">
        <div class="field">
          <label class="field-label" for="pp-user-pw">Open Password</label>
          <input type="password" class="input" id="pp-user-pw" placeholder="Password required to open PDF" autocomplete="new-password">
        </div>
        <div class="field">
          <label class="field-label" for="pp-user-pw2">Confirm Open Password</label>
          <input type="password" class="input" id="pp-user-pw2" placeholder="Re-type password" autocomplete="new-password">
        </div>
        <details class="tool-settings" style="margin-bottom:12px;">
          <summary>⚙ Permissions &amp; Owner Password</summary>
          <div class="tool-settings-body">
            <div class="field">
              <label class="field-label" for="pp-owner-pw">Owner Password (optional)</label>
              <input type="password" class="input" id="pp-owner-pw" placeholder="Leave blank for random owner key" autocomplete="new-password">
            </div>
            <label class="checkbox-row"><input type="checkbox" id="pp-perm-print" checked><span>Allow printing</span></label>
            <label class="checkbox-row"><input type="checkbox" id="pp-perm-copy" checked><span>Allow copying text &amp; images</span></label>
            <label class="checkbox-row"><input type="checkbox" id="pp-perm-modify"><span>Allow editing &amp; annotating</span></label>
          </div>
        </details>
      </div>

      <div id="pp-unlock-fields" class="hidden">
        <div class="field">
          <label class="field-label" for="pp-unlock-pw">PDF Password</label>
          <input type="password" class="input" id="pp-unlock-pw" placeholder="Enter password (leave blank for restrictions-only PDFs)" autocomplete="current-password">
        </div>
        <div id="pp-unlock-hint" style="font-size:0.8rem;color:var(--text-secondary);margin-bottom:12px;">
          Works for both password-locked PDFs and bank statements with editing/printing restrictions.
        </div>
      </div>

      <button type="button" class="btn btn-primary btn-lg btn-block" id="pp-run" disabled>Protect PDF</button>
    `;

    const setMode = (next) => {
      mode = next;
      panel.querySelectorAll('[data-pp-mode]').forEach(b => b.classList.toggle('active', b.dataset.ppMode === mode));
      panel.querySelector('#pp-protect-fields').classList.toggle('hidden', mode !== 'protect');
      panel.querySelector('#pp-unlock-fields').classList.toggle('hidden', mode !== 'unlock');
      panel.querySelector('#pp-run').textContent = mode === 'protect' ? 'Protect PDF' : 'Unlock PDF';
    };

    panel.querySelectorAll('[data-pp-mode]').forEach(b => b.addEventListener('click', () => setMode(b.dataset.ppMode)));

    const renderFileCard = () => {
      if (!sourceFile) return renderEmpty();
      const isRestricted = !!(status?.ownerOnly || status?.restricted);
      const badge = status?.needsPassword
        ? '<span class="tool-badge" style="background:rgba(239,68,68,0.14);color:#ef4444;">Password Locked</span>'
        : isRestricted
          ? '<span class="tool-badge" style="background:rgba(245,158,11,0.15);color:#d97706;">Editing Restricted</span>'
          : '<span class="tool-badge" style="background:rgba(16,185,129,0.14);color:#059669;">Unlocked</span>';

      const detail = status?.needsPassword
        ? 'This PDF requires an open password. Switch to <strong>Unlock PDF</strong> and enter the password to create an unlocked copy.'
        : isRestricted
          ? `This PDF opens without a password (${status.pageCount} page${status.pageCount === 1 ? '' : 's'}), but has editing/printing restrictions. Click <strong>Unlock PDF</strong> to remove restrictions.`
          : `Ready to protect (${status?.pageCount || '?'} page${status?.pageCount === 1 ? '' : 's'}). Add an open password or permissions lock on the right.`;

      main.innerHTML = `
        <div class="card" style="padding:20px;">
          <div class="file-pill-bar" style="margin-bottom:14px;">
            <div>
              <strong>${escapeHtml(sourceFile.name)}</strong>
              <span style="font-size:0.8rem;color:var(--text-tertiary);margin-left:8px;">${formatBytes(sourceFile.size)}</span>
            </div>
            <div style="display:flex;gap:8px;align-items:center;">
              ${badge}
              <button type="button" class="btn btn-secondary btn-xs" id="pp-change">Change</button>
            </div>
          </div>
          <p style="font-size:0.9rem;color:var(--text-secondary);line-height:1.55;margin:0;">${detail}</p>
        </div>
      `;
      main.querySelector('#pp-change').addEventListener('click', () => {
        sourceFile = null; status = null; results.innerHTML = '';
        panel.querySelector('#pp-run').disabled = true;
        renderEmpty();
      });
    };

    const loadFile = async (file) => {
      if (!file || detectFileType(file) !== 'pdf') return showToast('Please choose a PDF file.', 'warning');
      sourceFile = file;
      results.innerHTML = '';
      try {
        status = await pdf.inspectPdfProtection(file);
      } catch (err) {
        status = { encrypted: true, needsPassword: true, ownerOnly: false, pageCount: 0 };
      }
      if (status.needsPassword || status.ownerOnly) {
        setMode('unlock');
      } else {
        setMode('protect');
      }
      renderFileCard();
      panel.querySelector('#pp-run').disabled = false;
      if (status.needsPassword) {
        panel.querySelector('#pp-unlock-pw')?.focus();
      }
    };

    const renderEmpty = () => {
      ui.renderDropZone(main, {
        title: 'Drop a PDF to unlock or protect',
        desc: '100% local encryption & decryption — passwords never leave your device',
        accept: '.pdf',
        id: 'pp-drop'
      }, files => loadFile(files[0]));
    };

    panel.querySelector('#pp-run').addEventListener('click', async () => {
      if (!sourceFile) return;
      const btn = panel.querySelector('#pp-run');
      btn.disabled = true;
      const tracker = ui.createProgressTracker(progress);
      try {
        if (mode === 'unlock') {
          const pw = panel.querySelector('#pp-unlock-pw').value;
          tracker.update(30, 100, 'Unlocking PDF…');
          const res = await pdf.unlockPdf(sourceFile, pw);
          const blob = res?.blob || res;
          tracker.done('Unlocked'); setTimeout(() => tracker.remove(), 500);
          ui.renderResultsCenter(results, {
            headline: 'Unlocked PDF',
            defaultSuffix: '_unlocked',
            outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size, note: 'Unlocked & editable' }],
            onChainTool
          });
        } else {
          const pw = panel.querySelector('#pp-user-pw').value;
          const pw2 = panel.querySelector('#pp-user-pw2').value;
          const ownerPw = panel.querySelector('#pp-owner-pw').value;
          if (!pw && !ownerPw) {
            tracker.remove();
            showToast('Enter an open password or owner password.', 'warning');
            return;
          }
          if (pw !== pw2) {
            tracker.remove();
            showToast('Passwords do not match.', 'warning');
            return;
          }
          tracker.update(30, 100, 'Encrypting PDF…');
          const res = await pdf.protectPdf(sourceFile, {
            userPassword: pw,
            ownerPassword: ownerPw,
            permissions: {
              printing: panel.querySelector('#pp-perm-print').checked ? 'highResolution' : false,
              copying: panel.querySelector('#pp-perm-copy').checked,
              modifying: panel.querySelector('#pp-perm-modify').checked,
              annotating: panel.querySelector('#pp-perm-modify').checked,
              fillingForms: panel.querySelector('#pp-perm-modify').checked,
              contentAccessibility: true,
              documentAssembly: panel.querySelector('#pp-perm-modify').checked
            }
          });
          const blob = res?.blob || res;
          tracker.done('Protected'); setTimeout(() => tracker.remove(), 500);
          ui.renderResultsCenter(results, {
            headline: 'Password-Protected PDF',
            defaultSuffix: '_protected',
            outputs: [{ originalName: sourceFile.name, ext: 'pdf', blob, originalSize: sourceFile.size, note: pw ? 'Password locked' : 'Permissions locked' }],
            onChainTool
          });
        }
      } catch (err) {
        tracker.remove();
        showToast(formatPdfError(err), 'error', 4200);
      } finally {
        btn.disabled = false;
      }
    });

    renderEmpty();
    if (initialFiles.length) loadFile(initialFiles[0]);
    return () => {};
  }

  FCPro.extraTools = FCPro.extraTools || {};
  FCPro.extraTools['protect-pdf'] = mountProtectPdf;
})(window);
