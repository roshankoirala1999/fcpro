/* ==========================================================================
   Toolkit Pro — the "Edit text" window of Edit PDF
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});

  const HTML = `
    <h3 class="panel-title"><span>Edit text</span><span class="te-langs" id="te-langs"></span></h3>
    <button type="button" class="btn btn-secondary btn-block te-start" id="te-start" aria-pressed="false" disabled>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2M8 9h8M12 9v7"/></svg>
      <span id="te-start-label">Edit PDF text</span>
    </button>
    <div class="te-tools hidden" id="te-tools">
      <div class="te-row">
        <select class="ctx-select te-grow" id="te-font" aria-label="Font"><option value="">Original font</option><option value="sans">Sans</option><option value="serif">Serif</option><option value="mono">Mono</option></select>
        <div class="ctx-stepper">
          <button type="button" class="ctx-btn" data-tsize="-1" aria-label="Smaller">−</button>
          <input type="number" class="ctx-num" id="te-size" min="2" max="200" step="0.5" aria-label="Font size">
          <button type="button" class="ctx-btn" data-tsize="1" aria-label="Larger">+</button>
        </div>
      </div>
      <div class="te-row">
        <button type="button" class="ctx-btn" data-tstyle="b" title="Bold (Ctrl+B)"><strong>B</strong></button>
        <button type="button" class="ctx-btn" data-tstyle="i" title="Italic (Ctrl+I)"><em>I</em></button>
        <button type="button" class="ctx-btn" data-tstyle="u" title="Underline (Ctrl+U)"><u>U</u></button>
        <span class="te-grow"></span>
        <input type="color" class="ctx-color" id="te-color" aria-label="Text color" title="Color">
        <button type="button" class="ctx-btn" id="te-pick" title="Pick a color from the page" aria-label="Pick a color from the page">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2 22 1-1h3l9-9M3 21v-3l9-9M15 6l3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3L15 6"/></svg>
        </button>
      </div>
      <label class="te-row ctx-mini-lbl">Opacity <input type="range" class="ctx-range te-grow" id="te-op" min="10" max="100" value="100"><span id="te-op-v">100%</span></label>
      <button type="button" class="btn btn-secondary btn-xs" id="te-reset">Undo changes here</button>
    </div>
    <label class="checkbox-row te-roman hidden" id="te-roman-row"><input type="checkbox" id="te-roman" checked><span>namaste → नमस्ते</span></label>`;

  function mount(box, getText) {
    const q = s => box.querySelector(s);
    box.innerHTML = HTML;
    let info = { on: false };
    const edit = patch => getText()?.restyle(patch);

    q('#te-start').addEventListener('click', () => { const t = getText(); if (!t) return; if (info.on) t.stop(), FCPro._activeEditor?.setTool('select'); else t.begin(); });
    // Buttons must not take the cursor out of the text
    q('#te-tools').addEventListener('mousedown', e => { if (!/INPUT|SELECT/.test(e.target.tagName)) e.preventDefault(); });
    q('#te-font').addEventListener('change', e => { edit({ fam: e.target.value }); getText()?.focus(); });
    const size = v => { v = Number(v); if (v >= 2 && v <= 200) edit({ size: v }); };
    q('#te-size').addEventListener('change', e => size(e.target.value));
    box.querySelectorAll('[data-tsize]').forEach(b => b.addEventListener('click', () => size(Math.round((info.style.size + Number(b.dataset.tsize)) * 2) / 2)));
    box.querySelectorAll('[data-tstyle]').forEach(b => b.addEventListener('click', () => edit({ [b.dataset.tstyle]: !info.style[b.dataset.tstyle] })));
    q('#te-color').addEventListener('input', e => edit({ color: e.target.value }));
    q('#te-pick').addEventListener('click', () => getText()?.pick(color => edit({ color })));
    q('#te-op').addEventListener('input', e => edit({ op: Number(e.target.value) / 100 }));
    q('#te-reset').addEventListener('click', () => getText()?.reset());
    q('#te-roman').addEventListener('change', e => getText()?.setRomanized(e.target.checked));

    return {
      ready(yes) { q('#te-start').disabled = !yes; if (!yes) this.update({ on: false }); },
      update(next) {
        info = next;
        const button = q('#te-start');
        button.classList.toggle('active', info.on);
        button.setAttribute('aria-pressed', String(info.on));
        q('#te-start-label').textContent = info.busy ? `${info.busy}…` : info.on ? 'Done' : 'Edit PDF text';
        q('#te-langs').replaceChildren(...(info.languages || []).slice(0, 3).map(l => { const s = document.createElement('span'); s.className = 'fmt-chip'; s.textContent = l; return s; }));
        q('#te-tools').classList.toggle('hidden', !info.open);
        q('#te-roman-row').classList.toggle('hidden', !(info.on && info.nepali));
        if (!info.open) return;
        const s = info.style;
        q('#te-font').value = s.fam || '';
        if (document.activeElement !== q('#te-size')) q('#te-size').value = Math.round(s.size * 10) / 10;
        q('#te-color').value = s.color;
        q('#te-op').value = Math.round(s.op * 100);
        q('#te-op-v').textContent = `${Math.round(s.op * 100)}%`;
        box.querySelectorAll('[data-tstyle]').forEach(b => b.classList.toggle('active', Boolean(s[b.dataset.tstyle])));
        q('#te-pick').classList.toggle('active', Boolean(info.picking));
        q('#te-reset').disabled = !info.canReset;
      }
    };
  }

  FCPro.textEditPanel = { mount };
})(window);
