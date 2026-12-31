#!/usr/bin/env node
/**
 * Toolkit Pro — Multi-Page Clean URL Static Generator
 * Generates root index.html + one dedicated <tool-id>/index.html page per catalog tool
 * so every tool has its own custom URL (e.g. /date-converter/, /watermark-pdf/)
 * and browser Back/Forward works natively across Netlify, GitHub Pages, and local servers.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');

// Load catalog directly from js/catalog.js so it stays the single source of truth
const catalogSrc = fs.readFileSync(path.join(ROOT, 'js/catalog.js'), 'utf8');
const sandbox = { window: {} };
vm.runInNewContext(catalogSrc, sandbox);
const { TOOLS, CATEGORIES } = sandbox.window.FCPro.catalog;

const FAVICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0%25' stop-color='%23ff4757'/%3E%3Cstop offset='55%25' stop-color='%23ff7f50'/%3E%3Cstop offset='100%25' stop-color='%23f59e0b'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='64' height='64' rx='16' fill='url(%23g)'/%3E%3Cg transform='translate(14 14) scale(1.5)' fill='none' stroke='%23fff' stroke-width='2.3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z'/%3E%3C/g%3E%3C/svg%3E";

const THEME_INIT_SCRIPT = `<script>try{var t=localStorage.getItem('fcpro_theme');if(t)document.documentElement.setAttribute('data-theme',t);if(localStorage.getItem('fcpro_reduce_motion')==='1')document.documentElement.setAttribute('data-reduce-motion','true');}catch(e){}</script>`;

const CDN = {
  pdfLib:   'https://unpkg.com/pdf-lib@1.17.1/dist/pdf-lib.min.js',
  pdfJs:    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
  jszip:    'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
  sortable: 'https://cdnjs.cloudflare.com/ajax/libs/Sortable/1.15.0/Sortable.min.js',
  mammoth:  'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.11.0/mammoth.browser.min.js',
  xlsx:     'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js',
  marked:   'https://cdnjs.cloudflare.com/ajax/libs/marked/4.3.0/marked.min.js',
  docx:     'https://cdn.jsdelivr.net/npm/docx@8.5.0/build/index.umd.js',
  chartJs:  'https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js',
  jsPdf:    'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  autoTbl:  'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.25/jspdf.plugin.autotable.min.js',
  zxing:    'https://cdn.jsdelivr.net/npm/zxing-wasm@3.1.9/dist/iife/reader/index.js',
  tess:     'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js'
};

const CONVERT_TOOL_IDS = new Set([
  'docx-to-pdf', 'excel-to-pdf', 'text-to-pdf',
  'image-converter', 'image-compressor', 'data-converter',
  'markdown-converter', 'zip-utility'
]);

function escapeAttr(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const usedScripts = new Set();

function getToolScripts(toolId, base) {
  const cdns = [];
  const locals = ['js/utils.js', 'js/catalog.js'];

  if (toolId === 'date-converter') {
    locals.push('js/tools-utilities.js', 'js/app.js');
  } else if (toolId === 'financial-calc') {
    cdns.push(CDN.chartJs, CDN.jsPdf, CDN.autoTbl);
    locals.push('js/tools-utilities.js', 'js/app.js');
  } else if (toolId === 'nepali-unicode') {
    cdns.push(CDN.jszip, CDN.docx);
    locals.push('js/ui-widgets.js', 'js/data/nepali-words.js', 'js/nepali-text.js', 'js/tools-nepali.js', 'js/app.js');
  } else if (toolId === 'qr-studio') {
    cdns.push(CDN.pdfLib, CDN.pdfJs, CDN.jszip, CDN.zxing);
    locals.push('js/pdf-engine.js', 'js/ui-widgets.js', 'js/vendor/qrcodegen.js', 'js/tools-qr.js', 'js/app.js');
  } else if (toolId === 'nepal-calculator') {
    cdns.push(CDN.jsPdf, CDN.autoTbl);
    locals.push('js/data/nepal-tax.js', 'js/tools-nepal-calc.js', 'js/app.js');
  } else if (toolId === 'background-remover') {
    cdns.push(CDN.pdfLib, CDN.pdfJs, CDN.jszip);
    locals.push('js/pdf-engine.js', 'js/ui-widgets.js', 'js/tools-cutout.js', 'js/app.js');
  } else if (toolId === 'ocr-text') {
    cdns.push(CDN.pdfLib, CDN.pdfJs, CDN.jszip, CDN.docx, CDN.tess);
    locals.push('js/pdf-engine.js', 'js/ui-widgets.js', 'js/tools-ocr.js', 'js/app.js');
  } else if (toolId === 'compare-pdf') {
    cdns.push(CDN.pdfLib, CDN.pdfJs, CDN.jszip);
    locals.push('js/pdf-engine.js', 'js/ui-widgets.js', 'js/tools-compare.js', 'js/app.js');
  } else if (toolId === 'write-pdf') {
    cdns.push(CDN.pdfLib, CDN.pdfJs, CDN.jszip, CDN.mammoth, CDN.marked, CDN.docx);
    locals.push('js/pdf-engine.js', 'js/ui-widgets.js', 'js/tools-writer.js', 'js/app.js');
  } else if (toolId === 'resize-image') {
    cdns.push(CDN.jszip);
    locals.push('js/pdf-engine.js', 'js/converters.js', 'js/ui-widgets.js', 'js/tools-convert.js', 'js/app.js');
  } else if (CONVERT_TOOL_IDS.has(toolId)) {
    cdns.push(CDN.pdfLib, CDN.pdfJs, CDN.jszip, CDN.sortable, CDN.mammoth, CDN.xlsx, CDN.marked, CDN.docx);
    locals.push('js/pdf-engine.js', 'js/converters.js', 'js/ui-widgets.js', 'js/tools-convert.js', 'js/app.js');
  } else if (toolId === 'pdf-to-docx') {
    cdns.push(CDN.pdfLib, CDN.pdfJs, CDN.jszip, CDN.docx);
    locals.push('js/pdf-engine.js', 'js/converters.js', 'js/visual-editor.js', 'js/ui-widgets.js', 'js/tools-pdf.js', 'js/app.js');
  } else {
    cdns.push(CDN.pdfLib, CDN.pdfJs, CDN.jszip, CDN.sortable);
    locals.push('js/pdf-engine.js', 'js/visual-editor.js', 'js/ui-widgets.js', 'js/tools-pdf.js', 'js/app.js');
  }

  locals.forEach(src => usedScripts.add(src));
  return [
    ...cdns.map(src => `  <script src="${src}" defer></script>`),
    ...(cdns.length ? [''] : []),
    ...locals.map(src => `  <script src="${base}${src}" defer></script>`)
  ].join('\n');
}

function renderHeader(base, isTool) {
  const homeHref = isTool ? '../' : './';
  return `  <header class="app-header">
    <div class="container header-inner">
      <a href="${homeHref}" class="brand" id="brand-home" aria-label="Toolkit Pro Home">
        <span class="brand-mark" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
            <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>
          </svg>
        </span>
        <span class="brand-text">
          <span class="brand-name">Toolkit Pro</span>
        </span>
      </a>

      <div class="header-search-wrap">
        <span class="header-search-icon" aria-hidden="true">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        </span>
        <input type="search" id="global-search" class="header-search" placeholder="Search tools…" autocomplete="off" aria-label="Search tools">
        <span class="search-kbd">Ctrl+K</span>
        <div id="search-dropdown" class="search-dropdown hidden" role="listbox"></div>
      </div>

      <div class="header-actions">
        <div class="settings-wrap" id="settings-wrap">
          <button type="button" class="settings-btn" id="settings-btn" aria-haspopup="true" aria-expanded="false" aria-label="Settings" title="Settings">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="3"/>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
            </svg>
            <span>Settings</span>
          </button>

          <div id="settings-popover" class="settings-popover hidden" role="menu" aria-label="Application Settings">
            <div class="settings-head">Settings</div>

            <button type="button" class="settings-row" id="settings-theme-toggle" role="menuitem">
              <span class="settings-row-left">
                <span class="settings-row-icon" id="settings-theme-icon"></span>
                <span>
                  <span class="settings-row-title">Appearance</span>
                  <span class="settings-row-sub" id="settings-theme-label">Day mode</span>
                </span>
              </span>
              <span class="settings-pill" id="settings-theme-pill">Light</span>
            </button>

            <a href="${base}assets/Toolkit-Pro-Guide.pdf" download="Toolkit-Pro-User-Guide.pdf" class="settings-row" id="settings-guide-link" role="menuitem">
              <span class="settings-row-left">
                <span class="settings-row-icon">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><polyline points="9 15 12 18 15 15"/></svg>
                </span>
                <span>
                  <span class="settings-row-title">User Manual (PDF)</span>
                  <span class="settings-row-sub">Guide for every tool</span>
                </span>
              </span>
              <span class="settings-pill">PDF</span>
            </a>

            <button type="button" class="settings-row" id="settings-motion-toggle" role="menuitem">
              <span class="settings-row-left">
                <span class="settings-row-icon">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/></svg>
                </span>
                <span>
                  <span class="settings-row-title">Animations</span>
                  <span class="settings-row-sub" id="settings-motion-label">Smooth motion on</span>
                </span>
              </span>
              <span class="settings-pill" id="settings-motion-pill">On</span>
            </button>

            <button type="button" class="settings-row" id="open-privacy-btn" role="menuitem">
              <span class="settings-row-left">
                <span class="settings-row-icon">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
                </span>
                <span>
                  <span class="settings-row-title">Privacy Policy</span>
                  <span class="settings-row-sub">Zero data collection</span>
                </span>
              </span>
              <span class="settings-pill">Info</span>
            </button>

            <button type="button" class="settings-row" id="open-suggestion-btn" role="menuitem">
              <span class="settings-row-left">
                <span class="settings-row-icon">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                </span>
                <span>
                  <span class="settings-row-title">Suggestion</span>
                  <span class="settings-row-sub">Send feedback via WhatsApp</span>
                </span>
              </span>
              <span class="settings-pill">Send</span>
            </button>

            <div class="settings-divider"></div>

            <button type="button" class="dev-trigger-btn" id="open-developer-btn" role="menuitem">
              <span>Developer</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  </header>`;
}

function renderSharedModals() {
  return `  <div id="preview-modal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="preview-modal-title">
    <div class="modal-box">
      <header class="modal-header">
        <h2 id="preview-modal-title" style="font-size:1rem;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Preview</h2>
        <button type="button" class="btn btn-secondary btn-xs" id="preview-modal-close">✕</button>
      </header>
      <div id="preview-modal-body" class="modal-body center"></div>
      <footer class="modal-footer">
        <button type="button" class="btn btn-success btn-sm" id="preview-modal-download">Download</button>
      </footer>
    </div>
  </div>

  <!-- Privacy Policy & Disclaimer Modal -->
  <div id="privacy-modal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="privacy-modal-title">
    <div class="modal-box policy-modal-box">
      <header class="modal-header">
        <h2 id="privacy-modal-title" style="font-size:1.05rem;font-weight:800;">Privacy Policy &amp; Disclaimer</h2>
        <button type="button" class="dev-close-btn" id="privacy-modal-close" aria-label="Close">✕</button>
      </header>
      <div class="modal-body policy-body">
        <div class="policy-highlight">
          <strong>100% Local &amp; Private:</strong> Your files, inputs, and calculations stay strictly on your device. Nothing is uploaded, tracked, or collected.
        </div>

        <div class="policy-section">
          <h3>No Data Collection</h3>
          <p>Toolkit Pro operates entirely inside your browser. Every PDF edit, compression, file conversion, date lookup, and financial calculation executes locally in device memory—no files, text, or personal information are ever transmitted to, stored on, or shared with any server.</p>
        </div>

        <div class="policy-section">
          <h3>Local Device Preferences</h3>
          <p>Only lightweight interface preferences (such as Day/Night theme, animation preference, and calculator slider limits) and short-lived tool handoff files are stored locally in your browser (<code>localStorage</code> and <code>IndexedDB</code>). You can clear them anytime from your browser settings.</p>
        </div>

        <div class="policy-section">
          <h3>Independent Utility &amp; Verification Notice</h3>
          <p>Toolkit Pro is an independent everyday productivity utility created to simplify document workflows, conversions, and routine calculations. It is <strong>not</strong> an official government, banking, tax, or legal service. Always verify important dates, financial schedules, or official filing positions with the relevant authority or a qualified professional.</p>
        </div>

        <div class="policy-section">
          <h3>Third-Party Open-Source Libraries</h3>
          <p>Open-source client-side libraries (PDF, spreadsheet, and charting engines) are loaded from public CDNs solely to run code locally inside your browser. No document contents or personal data are sent to third-party services.</p>
        </div>

        <div class="policy-section">
          <h3>No Warranty</h3>
          <p>All tools are provided "as is" for convenience and general productivity. Please retain backups of original documents before applying irreversible edits such as redactions or compression.</p>
        </div>
      </div>
    </div>
  </div>

  <!-- Suggestion Modal -->
  <div id="suggestion-modal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="suggestion-modal-title">
    <div class="modal-box dev-modal-box">
      <header class="modal-header">
        <h2 id="suggestion-modal-title" style="font-size:1.05rem;font-weight:800;">Suggestion</h2>
        <button type="button" class="dev-close-btn" id="suggestion-modal-close" aria-label="Close">✕</button>
      </header>
      <div class="modal-body">
        <div class="field" style="margin-bottom:14px;">
          <label class="field-label" for="suggestion-input">Your Message</label>
          <textarea id="suggestion-input" class="textarea suggestion-textarea" rows="5" placeholder="Write your suggestion, feature idea, or feedback…"></textarea>
        </div>
        <button type="button" class="btn btn-wa btn-lg btn-block" id="suggestion-send-btn">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
          <span>Send to Developer</span>
        </button>
      </div>
    </div>
  </div>

  <!-- Developer Popup Modal -->
  <div id="developer-modal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="developer-modal-title">
    <div class="modal-box dev-modal-box">
      <header class="modal-header">
        <h2 id="developer-modal-title" style="font-size:1.05rem;font-weight:800;">Developer</h2>
        <button type="button" class="dev-close-btn" id="developer-modal-close" aria-label="Close">✕</button>
      </header>
      <div class="modal-body">
        <div class="dev-hero">
          <div class="dev-avatar" aria-hidden="true">RK</div>
          <div>
            <div class="dev-credit">Designed &amp; engineered by <strong>RK</strong></div>
            <div class="dev-tagline">Toolkit Pro · Independent Client-Side Suite</div>
          </div>
        </div>

        <div class="dev-contact-title">Contact</div>
        <div class="dev-contact-list">
          <a href="https://wa.me/roshankoirala" target="_blank" rel="noopener noreferrer" class="dev-contact-link">
            <span class="dev-contact-icon wa">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
            </span>
            <span class="dev-contact-meta">
              <span class="dev-contact-v">WhatsApp</span>
            </span>
          </a>
        </div>
      </div>
    </div>
  </div>

  <div id="toast-stack" class="toast-stack" aria-live="polite"></div>`;
}

function buildHomeHtml() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Toolkit Pro — PDF &amp; File Studio</title>
  <meta name="description" content="Toolkit Pro by RK — fast, colorful, minimalist browser-based PDF editor, smart compressor, converters, AD/BS date converter, and financial calculator.">
  <meta name="theme-color" content="#ff4757">
  <link rel="icon" type="image/svg+xml" href="${FAVICON}">
  ${THEME_INIT_SCRIPT}

  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;700&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet">

  <link rel="stylesheet" href="css/tokens.css">
  <link rel="stylesheet" href="css/styles.css">

  <script src="js/utils.js" defer></script>
  <script src="js/catalog.js" defer></script>
  <script src="js/app.js" defer></script>
</head>
<body data-base="./">
  <div class="scroll-progress-bar" id="scroll-progress-bar" aria-hidden="true"></div>

${renderHeader('', false)}

  <main>
    <div id="home-view" class="container view-animate">
      <section class="home-hero">
        <div class="hero-backdrop" aria-hidden="true"></div>
        <h1 class="hero-title">PDF &amp; File Studio</h1>

        <label class="quick-drop-bar" id="home-quick-drop" for="home-quick-input">
          <div class="quick-drop-left">
            <span class="quick-drop-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                <polyline points="17 8 12 3 7 8"/>
                <line x1="12" y1="3" x2="12" y2="15"/>
              </svg>
            </span>
            <span class="quick-drop-title">Drop any file to open instantly</span>
          </div>
          <span class="btn btn-secondary btn-sm" style="pointer-events:none;border-radius:999px;">Browse</span>
          <input id="home-quick-input" type="file" class="sr-only" multiple>
        </label>
      </section>

      <nav class="category-tabs" id="category-tabs" aria-label="Categories"></nav>
      <div id="tools-directory"></div>
    </div>
  </main>

${renderSharedModals()}
</body>
</html>
`;
}

function buildToolHtml(tool) {
  const cat = CATEGORIES.find(c => c.id === tool.category) || CATEGORIES[0];
  const needsScriptFonts = tool.id === 'sign-pdf' || tool.id === 'write-pdf';
  const fontsUrl = needsScriptFonts
    ? 'https://fonts.googleapis.com/css2?family=Caveat:wght@600;700&family=Dancing+Script:wght@700&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;700&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap'
    : 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;700&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeAttr(tool.title)} — Toolkit Pro</title>
  <meta name="description" content="${escapeAttr(tool.title)} — ${escapeAttr(tool.desc)}. 100% private browser-based tool by Toolkit Pro.">
  <meta name="theme-color" content="${escapeAttr(cat.color)}">
  <link rel="icon" type="image/svg+xml" href="${FAVICON}">
  ${THEME_INIT_SCRIPT}

  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="${fontsUrl}" rel="stylesheet">

  <link rel="stylesheet" href="../css/tokens.css">
  <link rel="stylesheet" href="../css/styles.css">

${getToolScripts(tool.id, '../')}
</head>
<body data-base="../" data-tool="${escapeAttr(tool.id)}">
  <div class="scroll-progress-bar" id="scroll-progress-bar" aria-hidden="true"></div>

${renderHeader('../', true)}

  <main>
    <div id="workspace-view" class="workspace-view container cat-${escapeAttr(tool.category)} view-animate">
      <div class="workspace-header">
        <div class="workspace-header-left">
          <a href="../" class="back-btn" id="ws-back-btn">← Tools</a>
          <span class="ws-tool-icon" id="ws-icon" aria-hidden="true"></span>
          <div style="min-width:0;">
            <h1 class="ws-title" id="ws-title">${escapeAttr(tool.title)}</h1>
            <p class="ws-subtitle" id="ws-subtitle">${escapeAttr(tool.desc)}</p>
          </div>
        </div>
        <div class="workspace-header-right">
          <span class="tool-badge" id="ws-cat-badge">${escapeAttr(cat.label)}</span>
          <button type="button" class="start-new-btn" id="ws-start-new" title="Erase uploaded files &amp; start fresh">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><polyline points="3 3 3 8 8 8"/></svg>
            <span>Start New</span>
          </button>
        </div>
      </div>
      <div id="ws-mount"></div>
    </div>
  </main>

${renderSharedModals()}
</body>
</html>
`;
}

// Write Home page
fs.writeFileSync(path.join(ROOT, 'index.html'), buildHomeHtml(), 'utf8');

// Write dedicated HTML page for every single tool
for (const tool of TOOLS) {
  const dir = path.join(ROOT, tool.id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), buildToolHtml(tool), 'utf8');
}

// Offline support: the service worker keeps these files, so every tool opens without internet
const workers = fs.readdirSync(path.join(ROOT, 'js/workers')).filter(f => f.endsWith('.js')).sort().map(f => `js/workers/${f}`);
const ownFiles = ['./', 'css/tokens.css', 'css/styles.css', ...[...usedScripts].sort(), ...workers, ...TOOLS.map(t => `${t.id}/`)];
const libraries = [...Object.values(CDN), 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'];
const swSource = fs.readFileSync(path.join(__dirname, 'sw-template.js'), 'utf8');
const version = require('crypto').createHash('sha256').update(swSource + ownFiles + libraries).digest('hex').slice(0, 10);
fs.writeFileSync(path.join(ROOT, 'sw.js'), swSource
  .replace('__VERSION__', version)
  .replace('__OWN__', JSON.stringify(ownFiles, null, 2))
  .replace('__LIBRARIES__', JSON.stringify(libraries, null, 2)), 'utf8');

console.log(`Generated index.html + ${TOOLS.length} dedicated tool pages:`);
console.log(TOOLS.map(t => `  /${t.id}/index.html`).join('\n'));
