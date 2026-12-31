/* ==========================================================================
   FileCraft Pro — Multi-Page App Shell, Clean URLs, File Handoff & Motion
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const { ICONS, CATEGORIES, TOOLS, getToolById, getCategory } = FCPro.catalog;
  const { escapeHtml, detectFileType, isImageType, bindDropZone, showToast, revokeAllUrls } = FCPro.utils;

  let activeCategory = 'all';
  let activeToolId = null;
  let activeCleanup = null;
  let revealObserver = null;

  /* ---- Multi-Page URL Helpers (Netlify, GitHub Pages, Local HTTP & file://) ---- */
  function getBasePath() {
    return document.body?.dataset?.base || './';
  }

  function getPageToolId() {
    return document.body?.dataset?.tool || '';
  }

  function homeUrl() {
    const base = getBasePath();
    if (global.location.protocol === 'file:') {
      return base === '../' ? '../index.html' : './index.html';
    }
    return base;
  }

  function toolUrl(id) {
    const base = getBasePath();
    const prefix = base === '../' ? '../' : '';
    if (global.location.protocol === 'file:') {
      return `${prefix}${id}/index.html`;
    }
    return `${prefix}${id}/`;
  }

  /* ---- IndexedDB File Handoff Across Dedicated Tool HTML Pages ---- */
  const HANDOFF_DB = 'fcpro_handoff_db';
  const HANDOFF_STORE = 'handoff';

  function openHandoffDb() {
    return new Promise((resolve, reject) => {
      if (!global.indexedDB) return reject(new Error('IndexedDB unavailable'));
      const req = global.indexedDB.open(HANDOFF_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(HANDOFF_STORE)) {
          db.createObjectStore(HANDOFF_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function stashHandoffFiles(toolId, files) {
    if (!files?.length) return false;
    try {
      const db = await openHandoffDb();
      const payload = {
        toolId,
        ts: Date.now(),
        files: Array.from(files).map(f => ({
          name: f.name || 'file',
          type: f.type || 'application/octet-stream',
          lastModified: f.lastModified || Date.now(),
          blob: f
        }))
      };
      await new Promise((resolve, reject) => {
        const tx = db.transaction(HANDOFF_STORE, 'readwrite');
        tx.objectStore(HANDOFF_STORE).put(payload, 'pending');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
      return true;
    } catch (_) {
      return false;
    }
  }

  async function consumeHandoffFiles(expectedToolId) {
    try {
      const db = await openHandoffDb();
      const payload = await new Promise((resolve, reject) => {
        const tx = db.transaction(HANDOFF_STORE, 'readonly');
        const req = tx.objectStore(HANDOFF_STORE).get('pending');
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });

      if (!payload || payload.toolId !== expectedToolId || (Date.now() - payload.ts) > 120000) {
        db.close();
        return [];
      }

      await new Promise((resolve) => {
        const tx = db.transaction(HANDOFF_STORE, 'readwrite');
        tx.objectStore(HANDOFF_STORE).delete('pending');
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      db.close();

      return (payload.files || []).map(item =>
        new File([item.blob], item.name, { type: item.type, lastModified: item.lastModified })
      );
    } catch (_) {
      return [];
    }
  }

  async function clearHandoffFiles() {
    try {
      const db = await openHandoffDb();
      await new Promise((resolve) => {
        const tx = db.transaction(HANDOFF_STORE, 'readwrite');
        tx.objectStore(HANDOFF_STORE).delete('pending');
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      db.close();
    } catch (_) {}
  }

  /* ---- Theme, Motion & Settings ---- */
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('fcpro_theme', theme); } catch (_) {}
    const iconEl = document.getElementById('settings-theme-icon');
    const lblEl = document.getElementById('settings-theme-label');
    const pillEl = document.getElementById('settings-theme-pill');
    const isDark = theme === 'dark';
    if (iconEl) {
      iconEl.innerHTML = isDark
        ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>'
        : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
    }
    if (lblEl) lblEl.textContent = isDark ? 'Night mode' : 'Day mode';
    if (pillEl) pillEl.textContent = isDark ? 'Dark' : 'Light';
  }

  function applyReduceMotion(reduce) {
    if (reduce) document.documentElement.setAttribute('data-reduce-motion', 'true');
    else document.documentElement.removeAttribute('data-reduce-motion');
    try { localStorage.setItem('fcpro_reduce_motion', reduce ? '1' : '0'); } catch (_) {}
    const lbl = document.getElementById('settings-motion-label');
    const pill = document.getElementById('settings-motion-pill');
    if (lbl) lbl.textContent = reduce ? 'Reduced motion' : 'Smooth motion on';
    if (pill) pill.textContent = reduce ? 'Off' : 'On';
  }

  function closeSettings() {
    document.getElementById('settings-popover')?.classList.add('hidden');
    document.getElementById('settings-btn')?.setAttribute('aria-expanded', 'false');
  }

  function openDeveloperModal() {
    closeSettings();
    document.getElementById('developer-modal')?.classList.remove('hidden');
  }

  function closeDeveloperModal() {
    document.getElementById('developer-modal')?.classList.add('hidden');
  }

  function openPrivacyModal() {
    closeSettings();
    document.getElementById('privacy-modal')?.classList.remove('hidden');
  }

  function closePrivacyModal() {
    document.getElementById('privacy-modal')?.classList.add('hidden');
  }

  function openSuggestionModal() {
    closeSettings();
    const modal = document.getElementById('suggestion-modal');
    if (modal) {
      modal.classList.remove('hidden');
      setTimeout(() => document.getElementById('suggestion-input')?.focus(), 60);
    }
  }

  function closeSuggestionModal() {
    document.getElementById('suggestion-modal')?.classList.add('hidden');
  }

  function sendSuggestionToWhatsApp() {
    const input = document.getElementById('suggestion-input');
    const msg = (input?.value || '').trim();
    if (!msg) {
      showToast('Please write your suggestion first.', 'warning', 2200);
      input?.focus();
      return;
    }
    const url = `https://wa.me/roshankoirala?text=${encodeURIComponent(msg)}`;
    const win = global.open(url, '_blank', 'noopener,noreferrer');
    if (!win) global.location.href = url;
    if (input) input.value = '';
    closeSuggestionModal();
  }

  /* ---- Scroll Progress Ribbon & Staggered Reveals ---- */
  function setupScrollMotion() {
    const bar = document.getElementById('scroll-progress-bar');
    const header = document.querySelector('.app-header');
    let ticking = false;

    const updateScroll = () => {
      const scrollTop = global.scrollY || document.documentElement.scrollTop || 0;
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - global.innerHeight);
      const pct = Math.min(100, Math.max(0, (scrollTop / maxScroll) * 100));
      if (bar) bar.style.width = `${pct}%`;
      if (header) header.classList.toggle('scrolled', scrollTop > 8);
      ticking = false;
    };

    global.addEventListener('scroll', () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(updateScroll);
      }
    }, { passive: true });
    updateScroll();
  }

  function observeReveals(scope = document) {
    if (revealObserver) revealObserver.disconnect();
    const els = scope.querySelectorAll('.reveal-el');
    if (!('IntersectionObserver' in global)) {
      els.forEach(el => el.classList.add('is-visible'));
      return;
    }
    revealObserver = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          revealObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.06, rootMargin: '0px 0px -24px 0px' });

    els.forEach(el => revealObserver.observe(el));
  }

  /* ---- Navigation ---- */
  async function navigateToTool(toolId, files = []) {
    if (!getToolById(toolId)) return goHome();
    if (files?.length) {
      await stashHandoffFiles(toolId, files);
    }
    global.location.href = toolUrl(toolId);
  }

  function goHome() {
    if (typeof activeCleanup === 'function') { try { activeCleanup(); } catch (_) {} activeCleanup = null; }
    revokeAllUrls();
    global.location.href = homeUrl();
  }

  function routeSmartFiles(files) {
    if (!files?.length) return;
    if (files.length > 1) {
      const types = files.map(detectFileType);
      if (types.every(isImageType)) return navigateToTool('images-to-pdf', files);
      if (types.every(t => t === 'pdf' || isImageType(t))) return navigateToTool('merge-pdf', files);
      return navigateToTool('zip-utility', files);
    }
    const t = detectFileType(files[0]);
    if (t === 'pdf') return navigateToTool('organize-pdf', files);
    if (isImageType(t)) return navigateToTool('image-converter', files);
    if (t === 'docx') return navigateToTool('docx-to-pdf', files);
    if (t === 'xlsx') return navigateToTool('excel-to-pdf', files);
    if (t === 'csv' || t === 'json') return navigateToTool('data-converter', files);
    if (t === 'md' || t === 'html') return navigateToTool('markdown-converter', files);
    if (t === 'zip') return navigateToTool('zip-utility', files);
    if (t === 'text') return navigateToTool('text-to-pdf', files);
    return navigateToTool('zip-utility', files);
  }

  /* ---- Home Directory ---- */
  function renderCategoryTabs() {
    const wrap = document.getElementById('category-tabs');
    if (!wrap) return;
    wrap.innerHTML = [
      `<button type="button" class="cat-tab ${activeCategory === 'all' ? 'active' : ''}" data-cat="all">All</button>`,
      ...CATEGORIES.map(c =>
        `<button type="button" class="cat-tab ${activeCategory === c.id ? 'active' : ''}" data-cat="${c.id}"><span class="dot" style="background:${c.color};"></span>${escapeHtml(c.label)}</button>`
      )
    ].join('');
    wrap.querySelectorAll('.cat-tab').forEach(btn => btn.addEventListener('click', () => {
      activeCategory = btn.dataset.cat;
      renderCategoryTabs();
      renderToolDirectory();
    }));
  }

  function renderToolDirectory(filterText = '') {
    const container = document.getElementById('tools-directory');
    if (!container) return;
    const q = filterText.trim().toLowerCase();
    const catsToShow = activeCategory === 'all' ? CATEGORIES : CATEGORIES.filter(c => c.id === activeCategory);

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
          <div class="tool-section-header reveal-el" style="--stagger:0;">
            <span class="section-pill" style="background:${cat.grad};"></span>
            <h2 class="tool-section-title">${escapeHtml(cat.label)}</h2>
          </div>
          <div class="tools-grid">
            ${catTools.map((t, idx) => `
              <a class="tool-card cat-${t.category} reveal-el" style="--stagger:${idx % 4};" href="${toolUrl(t.id)}" data-tool-id="${t.id}">
                <div class="tool-card-top">
                  <div class="tool-icon">${ICONS[t.icon] || ICONS.organize}</div>
                  ${t.badge ? `<span class="tool-badge">${escapeHtml(t.badge)}</span>` : ''}
                </div>
                <div class="tool-title">${escapeHtml(t.title)}</div>
                <div class="tool-desc">${escapeHtml(t.desc)}</div>
                <div class="tool-formats">${t.formats.map(f => `<span class="fmt-chip">${escapeHtml(f)}</span>`).join('')}</div>
              </a>
            `).join('')}
          </div>
        </section>
      `);
    }

    container.innerHTML = totalRendered
      ? htmlParts.join('')
      : `<div style="text-align:center;padding:56px 20px;color:var(--text-tertiary);">No tools found for "${escapeHtml(filterText)}"</div>`;

    observeReveals(container);
  }

  /* ---- Dedicated Tool Page Mount ---- */
  function mountDedicatedTool(toolId, initialFiles = []) {
    const tool = getToolById(toolId);
    if (!tool) return;

    activeToolId = toolId;

    const wsView = document.getElementById('workspace-view');
    if (wsView) {
      wsView.className = `workspace-view container cat-${tool.category} view-animate`;
      wsView.classList.remove('hidden');
    }

    const iconEl = document.getElementById('ws-icon');
    if (iconEl) iconEl.innerHTML = ICONS[tool.icon] || ICONS.organize;
    const titleEl = document.getElementById('ws-title');
    if (titleEl) titleEl.textContent = tool.title;
    const subEl = document.getElementById('ws-subtitle');
    if (subEl) subEl.textContent = tool.desc;
    document.title = `${tool.title} — Toolkit Pro`;

    const badgeEl = document.getElementById('ws-cat-badge');
    if (badgeEl) {
      badgeEl.textContent = getCategory(tool.category).label;
      badgeEl.className = 'tool-badge';
    }

    const mount = document.getElementById('ws-mount');
    if (!mount) return;
    mount.innerHTML = '';

    const registry = { ...(FCPro.pdfTools || {}), ...(FCPro.convertTools || {}), ...(FCPro.utilityTools || {}), ...(FCPro.extraTools || {}) };
    const mounter = registry[toolId];
    if (mounter) {
      const cleanup = mounter(mount, {
        initialFiles,
        onChainTool: (nextId, fileObj) => {
          showToast(`Opening in ${getToolById(nextId)?.title || nextId}…`, 'info', 1600);
          navigateToTool(nextId, [fileObj]);
        }
      });
      if (typeof cleanup === 'function') activeCleanup = cleanup;
    }
  }

  /* ---- Global Search ---- */
  function setupSearch() {
    const input = document.getElementById('global-search');
    const dd = document.getElementById('search-dropdown');
    if (!input || !dd) return;

    const isHome = !getPageToolId();

    const renderDropdown = () => {
      const q = input.value.trim().toLowerCase();
      if (!q) {
        dd.classList.add('hidden');
        if (isHome) renderToolDirectory('');
        return;
      }
      const matches = TOOLS.filter(t => `${t.title} ${t.desc} ${t.keywords} ${t.formats.join(' ')}`.toLowerCase().includes(q)).slice(0, 8);
      if (isHome) renderToolDirectory(q);
      dd.innerHTML = matches.length ? matches.map(t => `
        <a class="search-item" href="${toolUrl(t.id)}" data-pick="${t.id}">
          <span class="search-item-icon" style="background:${getCategory(t.category).grad};">${ICONS[t.icon]}</span>
          <span class="search-item-meta">
            <div class="search-item-name">${escapeHtml(t.title)}</div>
            <div class="search-item-desc">${escapeHtml(t.desc)}</div>
          </span>
        </a>
      `).join('') : `<div style="padding:12px;font-size:0.84rem;color:var(--text-tertiary);">No matches</div>`;
      dd.classList.remove('hidden');
    };

    input.addEventListener('input', renderDropdown);
    input.addEventListener('focus', () => { if (input.value.trim()) renderDropdown(); });
    document.addEventListener('click', e => { if (!e.target.closest('.header-search-wrap')) dd.classList.add('hidden'); });
  }

  /* ---- Keyboard Shortcuts ---- */
  function setupShortcuts() {
    document.addEventListener('keydown', (e) => {
      const tag = e.target.tagName;
      const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); const s = document.getElementById('global-search'); s?.focus(); s?.select(); return; }
      if (!inField && e.key === '/') { e.preventDefault(); document.getElementById('global-search')?.focus(); return; }
      if (e.key === 'Escape') {
        document.getElementById('search-dropdown')?.classList.add('hidden');
        closeSettings();
        closeDeveloperModal();
        closePrivacyModal();
        closeSuggestionModal();
        if (FCPro.ui?.closePreviewModal) FCPro.ui.closePreviewModal();
        return;
      }

      const ed = FCPro._activeEditor;
      if (ed && !inField) {
        const mod = e.ctrlKey || e.metaKey;
        const key = e.key.toLowerCase();
        const sel = ed.getSelected?.();
        if (mod && key === 'z' && !e.shiftKey) { e.preventDefault(); ed.undo(); }
        else if (mod && (key === 'y' || (e.shiftKey && key === 'z'))) { e.preventDefault(); ed.redo(); }
        else if (mod && key === 'd') { e.preventDefault(); if (ed.state.selectedId) ed.duplicateById?.(ed.state.selectedId); }
        else if (mod && key === 'c' && sel) { e.preventDefault(); ed.copySelected?.(); }
        else if (mod && key === 'v') { e.preventDefault(); ed.pasteLayer?.(); }
        else if (mod && key === 'b' && sel?.type === 'text') { e.preventDefault(); ed.updateSelected?.({ bold: !sel.bold }, true); }
        else if (mod && key === 'i' && sel?.type === 'text') { e.preventDefault(); ed.updateSelected?.({ italic: !sel.italic }, true); }
        else if (mod && key === 'u' && sel?.type === 'text') { e.preventDefault(); ed.updateSelected?.({ underline: !sel.underline }, true); }
        else if (!mod && !e.altKey && key === 't') { e.preventDefault(); ed.addTextCenter?.(); }
        else if (!mod && e.key === '[' && sel) { e.preventDefault(); ed.moveLayer?.(sel.id, -1); }
        else if (!mod && e.key === ']' && sel) { e.preventDefault(); ed.moveLayer?.(sel.id, 1); }
        else if (e.key === 'Enter' && sel?.type === 'text') { e.preventDefault(); ed.startInlineEdit?.(sel.id, false); }
        else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); ed.deleteSelected(); }
        else if (sel && !sel.locked && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
          e.preventDefault();
          const step = e.shiftKey ? 10 : 2;
          const dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0;
          const dy = e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0;
          ed.nudgeSelected?.(dx, dy);
        }
        else if (e.key === 'ArrowRight') ed.goToPage(ed.state.currentPage + 1);
        else if (e.key === 'ArrowLeft') ed.goToPage(ed.state.currentPage - 1);
      }
    });
  }

  /* ---- Settings Menu, Privacy, Suggestion & Developer Modals ---- */
  function setupSettingsMenu() {
    const btn = document.getElementById('settings-btn');
    const pop = document.getElementById('settings-popover');
    if (!btn || !pop) return;

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = pop.classList.contains('hidden');
      pop.classList.toggle('hidden', !willOpen);
      btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('#settings-wrap')) closeSettings();
    });

    document.getElementById('settings-theme-toggle')?.addEventListener('click', () => {
      applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
    });

    document.getElementById('settings-motion-toggle')?.addEventListener('click', () => {
      const reduced = document.documentElement.getAttribute('data-reduce-motion') === 'true';
      applyReduceMotion(!reduced);
    });

    document.getElementById('settings-guide-link')?.addEventListener('click', () => {
      setTimeout(closeSettings, 120);
    });

    document.getElementById('open-privacy-btn')?.addEventListener('click', openPrivacyModal);
    document.getElementById('privacy-modal-close')?.addEventListener('click', closePrivacyModal);
    document.getElementById('privacy-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'privacy-modal') closePrivacyModal();
    });

    document.getElementById('open-suggestion-btn')?.addEventListener('click', openSuggestionModal);
    document.getElementById('suggestion-modal-close')?.addEventListener('click', closeSuggestionModal);
    document.getElementById('suggestion-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'suggestion-modal') closeSuggestionModal();
    });
    document.getElementById('suggestion-send-btn')?.addEventListener('click', sendSuggestionToWhatsApp);
    document.getElementById('suggestion-input')?.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        sendSuggestionToWhatsApp();
      }
    });

    document.getElementById('open-developer-btn')?.addEventListener('click', openDeveloperModal);
    document.getElementById('developer-modal-close')?.addEventListener('click', closeDeveloperModal);
    document.getElementById('developer-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'developer-modal') closeDeveloperModal();
    });
  }

  async function startNewTool() {
    const toolId = activeToolId || getPageToolId();
    if (!toolId || !getToolById(toolId)) return;

    if (typeof activeCleanup === 'function') {
      try { activeCleanup(); } catch (_) {}
      activeCleanup = null;
    }
    FCPro._activeEditor = null;
    revokeAllUrls();
    await clearHandoffFiles();
    if (FCPro.ui?.closePreviewModal) FCPro.ui.closePreviewModal();

    if (toolId === 'write-pdf') {
      try { localStorage.removeItem('tkp_writer_draft_v1'); } catch (_) {}
    }

    mountDedicatedTool(toolId, []);
    global.scrollTo({ top: 0, behavior: 'smooth' });
    showToast('Started fresh — all uploaded files cleared.', 'info', 2000);
  }

  /* ---- Bootstrap ---- */
  async function init() {
    let savedTheme = 'light';
    let savedReduce = false;
    try {
      savedTheme = localStorage.getItem('fcpro_theme') || (global.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      savedReduce = localStorage.getItem('fcpro_reduce_motion') === '1';
    } catch (_) {}
    applyTheme(savedTheme);
    applyReduceMotion(savedReduce);
    setupSettingsMenu();

    // Ensure home links work cleanly under file:// too
    const brandHome = document.getElementById('brand-home');
    if (brandHome && brandHome.tagName === 'A') brandHome.setAttribute('href', homeUrl());
    const wsBack = document.getElementById('ws-back-btn');
    if (wsBack && wsBack.tagName === 'A') wsBack.setAttribute('href', homeUrl());
    document.getElementById('ws-start-new')?.addEventListener('click', () => { startNewTool(); });

    const pdfjsLib = global['pdfjs-dist/build/pdf'];
    if (pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

    document.getElementById('preview-modal-close')?.addEventListener('click', () => FCPro.ui?.closePreviewModal());
    document.getElementById('preview-modal')?.addEventListener('click', e => {
      if (e.target.id === 'preview-modal') FCPro.ui?.closePreviewModal();
    });

    setupScrollMotion();
    setupSearch();
    setupShortcuts();

    const pageTool = getPageToolId();
    if (pageTool && getToolById(pageTool)) {
      const handoffFiles = await consumeHandoffFiles(pageTool);
      mountDedicatedTool(pageTool, handoffFiles);
    } else {
      // Redirect legacy /#<tool-id> links smoothly to dedicated /<tool-id>/ page
      const hashTool = (global.location.hash || '').replace(/^#/, '');
      if (hashTool && getToolById(hashTool)) {
        global.location.replace(toolUrl(hashTool));
        return;
      }

      bindDropZone(document.getElementById('home-quick-drop'), document.getElementById('home-quick-input'), routeSmartFiles);
      renderCategoryTabs();
      renderToolDirectory();
    }
  }

  // Offline support (not available when the site is opened as a local file)
  const siteRoot = document.currentScript?.src ? new URL('../', document.currentScript.src).href : null;
  if (siteRoot && 'serviceWorker' in navigator && global.isSecureContext && /^https?:$/.test(global.location.protocol)) {
    global.addEventListener('load', async () => {
      try {
        await navigator.serviceWorker.register(`${siteRoot}sw.js`);
        const ready = await navigator.serviceWorker.ready;
        if (!navigator.connection?.saveData) ready.active?.postMessage('save-libraries');
      } catch (_) {}
    });
  }

  FCPro.app = { openTool: navigateToTool, goHome, startNew: startNewTool, routeSmartFiles, toolUrl, homeUrl };
  document.addEventListener('DOMContentLoaded', init);
})(window);
