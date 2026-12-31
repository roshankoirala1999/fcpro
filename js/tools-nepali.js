/* ==========================================================================
   Toolkit Pro — Nepali Unicode (Preeti, Unicode & Romanized)
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const { escapeHtml, showToast, detectFileType } = FCPro.utils;
  const T = FCPro.nepaliText;
  const ui = FCPro.ui;

  const UNICODE_FONT = 'Nirmala UI';
  const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

  const MODES = {
    preeti: { label: 'Preeti → Unicode', from: 'Preeti', to: 'Unicode' },
    unicode: { label: 'Unicode → Preeti', from: 'Unicode', to: 'Preeti' },
    roman: { label: 'Romanized', from: 'Romanized', to: 'Unicode' }
  };

  /* ---- DOCX: convert only the runs set in Preeti, keep everything else ---- */
  const child = (el, name) => Array.from(el?.children || []).find(c => c.localName === name) || null;
  const attr = (el, name) => el?.getAttributeNS(W_NS, name) || el?.getAttribute(`w:${name}`) || '';
  const fontOf = rPr => { const f = child(rPr, 'rFonts'); return attr(f, 'ascii') || attr(f, 'hAnsi') || ''; };

  function readStyles(xml) {
    const styles = new Map();
    if (!xml) return { fontFor: () => '' };
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    let defaultParagraph = '';
    for (const st of doc.getElementsByTagNameNS(W_NS, 'style')) {
      const id = attr(st, 'styleId');
      styles.set(id, { font: fontOf(child(st, 'rPr')), base: attr(child(st, 'basedOn'), 'val') });
      if (attr(st, 'type') === 'paragraph' && attr(st, 'default') === '1') defaultParagraph = id;
    }
    const defaults = doc.getElementsByTagNameNS(W_NS, 'rPrDefault')[0];
    const base = fontOf(child(defaults, 'rPr'));
    const chain = id => {
      for (let hops = 0; id && hops < 12; hops++) {
        const st = styles.get(id);
        if (!st) return '';
        if (st.font) return st.font;
        id = st.base;
      }
      return '';
    };
    return { fontFor: (runStyle, paraStyle) => chain(runStyle) || chain(paraStyle || defaultParagraph) || base };
  }

  function convertXmlPart(xml, styles) {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    let converted = 0;
    for (const p of doc.getElementsByTagNameNS(W_NS, 'p')) {
      const paraStyle = attr(child(child(p, 'pPr'), 'pStyle'), 'val');
      let group = null; // neighbouring Preeti runs with the same look: a syllable may be split between them
      const flush = () => {
        if (!group) return;
        const text = T.preetiToUnicode(group.texts.map(t => t.textContent).join(''));
        group.texts.forEach((t, i) => { t.textContent = i ? '' : text; });
        group.texts[0].setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
        converted += text.length;
        group = null;
      };
      for (const r of Array.from(p.getElementsByTagNameNS(W_NS, 'r'))) {
        const texts = Array.from(r.children).filter(c => c.localName === 't');
        const simple = Array.from(r.children).every(c => c.localName === 't' || c.localName === 'rPr');
        let rPr = child(r, 'rPr');
        const font = fontOf(rPr) || styles.fontFor(attr(child(rPr, 'rStyle'), 'val'), paraStyle);
        if (!/preeti/i.test(font) || !texts.length) { if (texts.length || !simple) flush(); continue; }

        const look = rPr ? new XMLSerializer().serializeToString(rPr) : '';
        if (!group || !simple || group.look !== look || group.parent !== r.parentNode) { flush(); group = { look, parent: r.parentNode, texts: [] }; }
        group.texts.push(...texts);
        if (!rPr) { rPr = doc.createElementNS(W_NS, 'w:rPr'); r.insertBefore(rPr, r.firstChild); }
        let fonts = child(rPr, 'rFonts');
        if (!fonts) {
          fonts = doc.createElementNS(W_NS, 'w:rFonts');
          rPr.insertBefore(fonts, child(rPr, 'rStyle')?.nextSibling || rPr.firstChild);
        }
        for (const a of Array.from(fonts.attributes)) if (/theme$|^w:hint$/i.test(a.name)) fonts.removeAttributeNode(a);
        ['ascii', 'hAnsi', 'cs', 'eastAsia'].forEach(n => fonts.setAttributeNS(W_NS, `w:${n}`, UNICODE_FONT));
        // Word sizes and bolds Nepali letters with the "complex script" settings
        const size = child(rPr, 'sz');
        if (size && !child(rPr, 'szCs')) {
          const cs = doc.createElementNS(W_NS, 'w:szCs');
          cs.setAttributeNS(W_NS, 'w:val', attr(size, 'val'));
          size.after(cs);
        }
        const bold = child(rPr, 'b');
        if (bold && !child(rPr, 'bCs')) bold.after(doc.createElementNS(W_NS, 'w:bCs'));
        if (!simple) flush();
      }
      flush();
    }
    return { xml: new XMLSerializer().serializeToString(doc), converted, doc };
  }

  const paragraphs = doc => Array.from(doc.getElementsByTagNameNS(W_NS, 'p'), p =>
    Array.from(p.getElementsByTagNameNS(W_NS, '*')).map(n => (n.localName === 't' ? n.textContent : n.localName === 'tab' && n.parentNode.localName === 'r' ? '\t' : n.localName === 'br' ? '\n' : '')).join('')
  ).join('\n');

  async function convertDocx(file) {
    const zip = await global.JSZip.loadAsync(file);
    const main = zip.file('word/document.xml');
    if (!main) throw new Error('This is not a Word file.');
    const styles = readStyles(await zip.file('word/styles.xml')?.async('string'));
    const original = paragraphs(new DOMParser().parseFromString(await main.async('string'), 'application/xml'));
    let converted = 0, text = '';
    for (const name of Object.keys(zip.files).filter(n => /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(n))) {
      const part = convertXmlPart(await zip.file(name).async('string'), styles);
      converted += part.converted;
      if (name === 'word/document.xml') text = paragraphs(part.doc);
      if (part.converted) zip.file(name, part.xml);
    }
    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
    return { original, text, converted, blob };
  }

  async function textToDocx(text, font) {
    const { Document, Packer, Paragraph, TextRun } = global.docx;
    const doc = new Document({
      sections: [{ children: text.split('\n').map(line => new Paragraph({ children: [new TextRun({ text: line, size: 24, font: { ascii: font, hAnsi: font, cs: font, eastAsia: font } })] })) }]
    });
    return Packer.toBlob(doc);
  }

  /* ---- Screen --------------------------------------------------------------- */
  function mountNepaliUnicode(root, { initialFiles = [], onChainTool }) {
    let mode = 'preeti';
    let keepEnglish = true;
    let fileName = '';
    let docxResult = null;    // converted original, valid until the text is edited
    const picks = new Map();  // Romanized word -> the suggestion the user chose

    root.innerHTML = `
      <div class="fin-top-bar">
        <div class="fin-nav-pills tabs-3" role="tablist">
          ${Object.entries(MODES).map(([id, m], i) => `<button type="button" role="tab" class="fin-nav-item ${i ? '' : 'active'}" data-ntab="${id}">${m.label}</button>`).join('')}
        </div>
      </div>
      <div class="workspace-layout">
        <div class="ws-main-card">
          <div class="np-boxes">
            <div class="field">
              <label class="field-label" for="np-in" id="np-from"></label>
              <textarea id="np-in" class="textarea np-text" spellcheck="false" autocapitalize="off" autocomplete="off"></textarea>
              <div class="quick-chips np-suggest" id="np-suggest" aria-live="polite"></div>
            </div>
            <button type="button" class="btn btn-secondary np-swap" id="np-swap" aria-label="Swap">⇄</button>
            <div class="field">
              <label class="field-label" for="np-out" id="np-to"></label>
              <textarea id="np-out" class="textarea np-text" readonly spellcheck="false"></textarea>
            </div>
          </div>
        </div>
        <div class="ws-panel-card">
          <label class="btn btn-secondary btn-block" for="np-file">Open file</label>
          <input type="file" id="np-file" class="sr-only" accept=".txt,.docx">
          <label class="checkbox-row np-gap" id="np-keep-row"><input type="checkbox" id="np-keep" checked><span>Keep English</span></label>
          <div class="row-2 np-gap">
            <button type="button" class="btn btn-secondary" id="np-clear">Clear</button>
            <button type="button" class="btn btn-primary" id="np-copy">Copy</button>
          </div>
          <div class="field np-gap">
            <span class="field-label">Download</span>
            <div class="row-2">
              <button type="button" class="btn btn-secondary" data-ndl="txt">TXT</button>
              <button type="button" class="btn btn-secondary" data-ndl="docx">DOCX</button>
            </div>
          </div>
        </div>
      </div>
      <div id="np-results"></div>
    `;
    const q = sel => root.querySelector(sel);
    const input = q('#np-in'), output = q('#np-out'), results = q('#np-results');

    const convert = text => {
      if (mode === 'preeti') return T.preetiToUnicode(text, { keepEnglish });
      if (mode === 'unicode') return T.unicodeToPreeti(text);
      return T.romanizedToUnicode(text, picks);
    };

    const currentWord = () => {
      const before = input.value.slice(0, input.selectionStart);
      return (before.match(/[A-Za-z]+$/) || before.match(/([A-Za-z]+)\s$/)?.slice(1) || [''])[0];
    };

    const renderSuggestions = () => {
      const word = mode === 'roman' ? currentWord() : '';
      const list = word ? T.suggest(word, 5) : [];
      q('#np-suggest').classList.toggle('hidden', mode !== 'roman');
      const chosen = picks.get(word.toLowerCase()) || list[0];
      q('#np-suggest').innerHTML = list.map(w => `<button type="button" class="qchip np-pick ${w === chosen ? 'active' : ''}" data-word="${escapeHtml(w)}">${escapeHtml(w)}</button>`).join('');
      q('#np-suggest').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
        picks.set(word.toLowerCase(), b.dataset.word);
        const at = input.selectionStart;
        update();
        input.focus();
        input.setSelectionRange(at, at);
        renderSuggestions();
      }));
    };

    const update = () => { output.value = convert(input.value); };

    const setMode = next => {
      mode = next;
      root.querySelectorAll('[data-ntab]').forEach((b, i) => {
        b.classList.toggle('active', b.dataset.ntab === mode);
        b.setAttribute('aria-selected', String(b.dataset.ntab === mode));
        if (b.dataset.ntab === mode) q('.fin-nav-pills').style.setProperty('--tab', i);
      });
      q('#np-from').textContent = MODES[mode].from;
      q('#np-to').textContent = MODES[mode].to;
      q('#np-keep-row').classList.toggle('hidden', mode !== 'preeti');
      q('#np-swap').disabled = mode === 'roman';
      docxResult = null;
      update();
      renderSuggestions();
    };

    root.querySelectorAll('[data-ntab]').forEach(b => b.addEventListener('click', () => { if (b.dataset.ntab !== mode) setMode(b.dataset.ntab); }));
    input.addEventListener('input', () => { docxResult = null; update(); renderSuggestions(); });
    input.addEventListener('keyup', e => { if (/^(Arrow|Home|End)/.test(e.key)) renderSuggestions(); });
    input.addEventListener('click', renderSuggestions);
    q('#np-keep').addEventListener('change', e => { keepEnglish = e.target.checked; if (!docxResult) update(); });
    q('#np-swap').addEventListener('click', () => {
      input.value = output.value;
      setMode(mode === 'preeti' ? 'unicode' : 'preeti');
    });
    q('#np-clear').addEventListener('click', () => { input.value = ''; fileName = ''; docxResult = null; results.innerHTML = ''; update(); renderSuggestions(); input.focus(); });
    q('#np-copy').addEventListener('click', async () => {
      if (!output.value) return;
      try { await navigator.clipboard.writeText(output.value); }
      catch (_) { output.select(); document.execCommand('copy'); }
      showToast('Copied', 'success', 1600);
    });

    const loadFile = async file => {
      const type = detectFileType(file);
      if (type !== 'docx' && type !== 'text') return showToast('TXT or DOCX only.', 'warning');
      try {
        fileName = file.name;
        if (type === 'text') { input.value = await file.text(); docxResult = null; update(); return; }
        const res = await convertDocx(file);
        input.value = res.original;
        if (mode === 'preeti' && res.converted) { docxResult = res; output.value = res.text; }
        else update();
      } catch (err) { showToast(err.message || 'Could not open this file.', 'error'); }
    };
    q('#np-file').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) loadFile(f); });
    FCPro.utils.bindDropZone(q('.np-boxes'), null, files => loadFile(files[0]));

    root.querySelectorAll('[data-ndl]').forEach(b => b.addEventListener('click', async () => {
      const text = output.value;
      if (!text) return;
      try {
        const ext = b.dataset.ndl;
        const blob = ext === 'txt' ? new Blob([text], { type: 'text/plain;charset=utf-8' })
          : docxResult?.blob || await textToDocx(text, MODES[mode].to === 'Preeti' ? 'Preeti' : UNICODE_FONT);
        ui.renderResultsCenter(results, {
          headline: ext.toUpperCase(), defaultSuffix: `_${MODES[mode].to.toLowerCase()}`, onChainTool,
          outputs: [{ originalName: fileName || 'nepali.txt', ext, blob, ...(ext === 'txt' ? { textContent: text } : {}) }]
        });
      } catch (err) { showToast(err.message, 'error'); }
    }));

    setMode('preeti');
    if (initialFiles.length) loadFile(initialFiles[0]);
  }

  FCPro.extraTools = { ...(FCPro.extraTools || {}), 'nepali-unicode': mountNepaliUnicode };
})(window);
