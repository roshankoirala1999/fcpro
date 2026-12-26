/* ==========================================================================
   FileCraft Pro — App Shell & Router
   Vibrant home directory, smart quick-drop auto-routing, Ctrl+K instant
   tool search, dark mode persistence, keyboard shortcuts, and tool chaining.
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const { ICONS, CATEGORIES, TOOLS, getToolById, getCategory } = FCPro.catalog;
  const { escapeHtml, detectFileType, isImageType, bindDropZone, showToast, revokeAllUrls } = FCPro.utils;

  let activeCategory = 'all';
  let activeToolId = null;
  let activeCleanup = null;

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('fcpro_theme', theme); } catch (_) {}
    const btn = document.getElementById('theme-toggle');
    if (btn) {
      btn.title = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
      btn.innerHTML = theme === 'dark'
        ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>'
        : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
    }
  }

  function routeSmartFiles(files) {
    if (!files || !files.length) return;
    if (files.length > 1) {
      const types = files.map(detectFileType);
      if (types.every(isImageType)) return openTool('images-to-pdf', files);
      if (types.every(t => t === 'pdf' || isImageType(t))) return openTool('merge-pdf', files);
      return openTool('zip-utility', files);
    }
    const t = detectFileType(files[0]);
    if (t === 'pdf') return openTool('organize-pdf', files);
    if (isImageType(t)) return openTool('image-converter', files);
    if (t === 'docx') return openTool('docx-to-pdf', files);
    if (t === 'xlsx') return openTool('excel-to-pdf', files);
    if (t === 'csv' || t === 'json') return openTool('data-converter', files);
    if (t === 'md' || t === 'html') return openTool('markdown-converter', files);
    if (t === 'zip') return openTool('zip-utility', files);
    if (t === 'text') return openTool('text-to-pdf', files);
    return openTool('zip-utility', files);
  }

  function renderCategoryTabs() {
    const wrap = document.getElementById('category-tabs');
    if (!wrap) return;
    const html = [
      `<button type="button" class="cat-tab ${activeCategory === 'all' ? 'active' : ''}" data-cat="all">All Tools (${TOOLS.length})</button>`,
      ...CATEGORIES.map(c => {
        const cnt = TOOLS.filter(t => t.category === c.id).length;
        return `<button type="button" class="cat-tab ${activeCategory === c.id ? 'active' : ''}" data-cat="${c.id}"><span class="dot" style="background:${c.color};"></span>${escapeHtml(c.label)} (${cnt})</button>`;
      })
    ].join('');
    wrap.innerHTML = html;
    wrap.querySelectorAll('.cat-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        activeCategory = btn.dataset.cat;
        renderCategoryTabs();
        renderToolDirectory();
      });
    });
  }

  function renderToolDirectory(filterText = '') {
    const container = document.getElementById('tools-directory');
    if (!container) return;
    const q = filterText.trim().toLowerCase();

    const catsToShow = activeCategory === 'all'
      ? CATEGORIES
      : CATEGORIES.filter(c => c.id === activeCategory);

    let totalRendered = 0;
    const htmlParts = [];

    for (const cat of catsToShow) {
      const catTools = TOOLS.filter(t => {
        if (t.category !== cat.id) return false;
        if (!q) return true;
        return `${t.title} ${t.desc} ${t.keywords} ${t.formats.join(' ')}`.toLowerCase().includes(q);
      });
      if (!catTools.length) continue;
      totalRendered += catTools.length;

      htmlParts.push(`
        <section class="tool-section">
          <div class="tool-section-header">
            <span class="section-pill" style="background:${cat.grad};"></span>
            <h2 class="tool-section-title">${escapeHtml(cat.label)}</h2>
            <span class="tool-section-count">${catTools.length}</span>
          </div>
          <div class="tools-grid">
            ${catTools.map(t => `
              <button type="button" class="tool-card cat-${t.category}" data-tool-id="${t.id}">
                <div class="tool-card-top">
                  <div class="tool-icon">${ICONS[t.icon] || ICONS.organize}</div>
                  ${t.badge ? `<span class="tool-badge">${escapeHtml(t.badge)}</span>` : ''}
                </div>
                <div class="tool-title">${escapeHtml(t.title)}</div>
                <div class="tool-desc">${escapeHtml(t.desc)}</div>
                <div class="tool-formats">${t.formats.map(f => `<span class="fmt-chip">${escapeHtml(f)}</span>`).join('')}</div>
              </button>
            `).join('')}
          </div>
        </section>
      `);
    }

    container.innerHTML = totalRendered
      ? htmlParts.join('')
      : `<div style="text-align:center;padding:56px 20px;color:var(--text-tertiary);">No tools matched "<strong>${escapeHtml(filterText)}</strong>". Try clearing the search box.</div>`;

    container.querySelectorAll('[data-tool-id]').forEach(card => {
      card.addEventListener('click', () => openTool(card.dataset.toolId));
    });
  }

  function openTool(toolId, initialFiles = []) {
    const tool = getToolById(toolId);
    if (!tool) return goHome();

    if (typeof activeCleanup === 'function') {
      try { activeCleanup(); } catch (_) {}
      activeCleanup = null;
    }

    activeToolId = toolId;
    document.getElementById('home-view').classList.add('hidden');
    const wsView = document.getElementById('workspace-view');
    wsView.classList.remove('hidden');
    wsView.className = `workspace-view container cat-${tool.category}`;

    document.getElementById('ws-icon').innerHTML = ICONS[tool.icon] || ICONS.organize;
    document.getElementById('ws-title').textContent = tool.title;
    document.getElementById('ws-subtitle').textContent = tool.desc;
    document.title = `${tool.title} — FileCraft Pro`;

    // Quick sibling links in header
    const cat = getCategory(tool.category);
    const badgeEl = document.getElementById('ws-cat-badge');
    if (badgeEl) {
      badgeEl.textContent = cat.label;
      badgeEl.className = `tool-badge`;
    }

    const mount = document.getElementById('ws-mount');
    mount.innerHTML = '';

    const registry = { ...FCPro.pdfTools, ...FCPro.convertTools };
    const mounter = registry[toolId];
    if (mounter) {
      const cleanup = mounter(mount, {
        initialFiles,
        onChainTool: (nextId, fileObj) => {
          showToast(`Sent to ${getToolById(nextId)?.title || nextId}`, 'info', 2200);
          openTool(nextId, [fileObj]);
        }
      });
      if (typeof cleanup === 'function') activeCleanup = cleanup;
    } else {
      mount.innerHTML = `<div class="callout callout-danger">Tool handler not found for ${escapeHtml(toolId)}.</div>`;
    }

    if (global.location.hash !== `#${toolId}`) {
      history.replaceState(null, '', `#${toolId}`);
    }
    global.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function goHome() {
    if (typeof activeCleanup === 'function') {
      try { activeCleanup(); } catch (_) {}
      activeCleanup = null;
    }
    activeToolId = null;
    revokeAllUrls();
    document.getElementById('workspace-view').classList.add('hidden');
    document.getElementById('home-view').classList.remove('hidden');
    document.title = 'FileCraft Pro — Complete PDF Editor & Universal File Suite';
    history.replaceState(null, '', global.location.pathname + global.location.search);
    global.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function setupSearch() {
    const input = document.getElementById('global-search');
    const dd = document.getElementById('search-dropdown');
    if (!input || !dd) return;

    const renderDropdown = () => {
      const q = input.value.trim().toLowerCase();
      if (!q) {
        dd.classList.add('hidden');
        if (!activeToolId) renderToolDirectory('');
        return;
      }
      const matches = TOOLS.filter(t => `${t.title} ${t.desc} ${t.keywords} ${t.formats.join(' ')}`.toLowerCase().includes(q)).slice(0, 8);
      if (!activeToolId) renderToolDirectory(q);
      if (!matches.length) {
        dd.innerHTML = `<div style="padding:12px;font-size:0.84rem;color:var(--text-tertiary);">No matching tools</div>`;
      } else {
        dd.innerHTML = matches.map(t => {
          const cat = getCategory(t.category);
          return `
            <button type="button" class="search-item" data-pick="${t.id}">
              <span class="search-item-icon" style="background:${cat.grad};">${ICONS[t.icon]}</span>
              <span class="search-item-meta">
                <div class="search-item-name">${escapeHtml(t.title)}</div>
                <div class="search-item-desc">${escapeHtml(t.desc)}</div>
              </span>
            </button>
          `;
        }).join('');
        dd.querySelectorAll('[data-pick]').forEach(btn => {
          btn.addEventListener('click', () => {
            dd.classList.add('hidden');
            input.value = '';
            openTool(btn.dataset.pick);
          });
        });
      }
      dd.classList.remove('hidden');
    };

    input.addEventListener('input', renderDropdown);
    input.addEventListener('focus', () => { if (input.value.trim()) renderDropdown(); });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.header-search-wrap')) dd.classList.add('hidden');
    });
  }

  function setupShortcuts() {
    document.addEventListener('keydown', (e) => {
      const tag = e.target.tagName;
      const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const s = document.getElementById('global-search');
        s?.focus(); s?.select();
        return;
      }
      if (!inField && e.key === '/') {
        e.preventDefault();
        document.getElementById('global-search')?.focus();
        return;
      }
      if (e.key === 'Escape') {
        document.getElementById('search-dropdown')?.classList.add('hidden');
        FCPro.ui.closePreviewModal();
        return;
      }

      // Active visual PDF editor shortcuts
      const ed = FCPro._activeEditor;
      if (ed && !inField) {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
          e.preventDefault(); ed.undo();
        } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
          e.preventDefault(); ed.redo();
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
          ed.deleteSelected();
        } else if (e.key === 'ArrowRight') {
          ed.goToPage(ed.state.currentPage + 1);
        } else if (e.key === 'ArrowLeft') {
          ed.goToPage(ed.state.currentPage - 1);
        }
      }
    });
  }

  function init() {
    // Theme init
    let savedTheme = 'light';
    try { savedTheme = localStorage.getItem('fcpro_theme') || (global.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); } catch (_) {}
    applyTheme(savedTheme);
    document.getElementById('theme-toggle')?.addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(next);
    });

    // PDF.js worker config
    const pdfjsLib = global['pdfjs-dist/build/pdf'];
    if (pdfjsLib) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }

    // Navigation buttons
    document.getElementById('brand-home')?.addEventListener('click', goHome);
    document.getElementById('ws-back-btn')?.addEventListener('click', goHome);
    document.getElementById('preview-modal-close')?.addEventListener('click', FCPro.ui.closePreviewModal);
    document.getElementById('preview-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'preview-modal') FCPro.ui.closePreviewModal();
    });

    // Quick drop auto-router on homepage
    bindDropZone(
      document.getElementById('home-quick-drop'),
      document.getElementById('home-quick-input'),
      routeSmartFiles
    );

    renderCategoryTabs();
    renderToolDirectory();
    setupSearch();
    setupShortcuts();

    // Deep link via URL hash
    const hashTool = (global.location.hash || '').replace(/^#/, '');
    if (hashTool && getToolById(hashTool)) {
      openTool(hashTool);
    }
  }

  FCPro.app = { openTool, goHome, routeSmartFiles };
  document.addEventListener('DOMContentLoaded', init);
})(window);
