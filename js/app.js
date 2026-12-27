/* ==========================================================================
   FileCraft Pro — App Shell, Scroll Choreography & Router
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

  /* Smooth Scroll Progress Ribbon + Header Depth + Staggered Scroll Reveals */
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

  function routeSmartFiles(files) {
    if (!files?.length) return;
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
              <button type="button" class="tool-card cat-${t.category} reveal-el" style="--stagger:${idx % 4};" data-tool-id="${t.id}">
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
      : `<div style="text-align:center;padding:56px 20px;color:var(--text-tertiary);">No tools found for "${escapeHtml(filterText)}"</div>`;

    container.querySelectorAll('[data-tool-id]').forEach(card => card.addEventListener('click', () => openTool(card.dataset.toolId)));
    observeReveals(container);
  }

  function openTool(toolId, initialFiles = []) {
    const tool = getToolById(toolId);
    if (!tool) return goHome();

    if (typeof activeCleanup === 'function') { try { activeCleanup(); } catch (_) {} activeCleanup = null; }
    activeToolId = toolId;

    document.getElementById('home-view').classList.add('hidden');
    const wsView = document.getElementById('workspace-view');
    wsView.className = `workspace-view container cat-${tool.category} view-animate`;
    wsView.classList.remove('hidden');

    document.getElementById('ws-icon').innerHTML = ICONS[tool.icon] || ICONS.organize;
    document.getElementById('ws-title').textContent = tool.title;
    document.getElementById('ws-subtitle').textContent = tool.desc;
    document.title = `${tool.title} — FileCraft Pro`;

    const badgeEl = document.getElementById('ws-cat-badge');
    if (badgeEl) { badgeEl.textContent = getCategory(tool.category).label; badgeEl.className = 'tool-badge'; }

    const mount = document.getElementById('ws-mount');
    mount.innerHTML = '';

    const registry = { ...FCPro.pdfTools, ...FCPro.convertTools, ...(FCPro.utilityTools || {}) };
    const mounter = registry[toolId];
    if (mounter) {
      const cleanup = mounter(mount, {
        initialFiles,
        onChainTool: (nextId, fileObj) => {
          showToast(`Opened in ${getToolById(nextId)?.title || nextId}`, 'info', 2000);
          openTool(nextId, [fileObj]);
        }
      });
      if (typeof cleanup === 'function') activeCleanup = cleanup;
    }

    if (global.location.hash !== `#${toolId}`) history.replaceState(null, '', `#${toolId}`);
    global.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function goHome() {
    if (typeof activeCleanup === 'function') { try { activeCleanup(); } catch (_) {} activeCleanup = null; }
    activeToolId = null;
    revokeAllUrls();
    document.getElementById('workspace-view').classList.add('hidden');
    const home = document.getElementById('home-view');
    home.classList.remove('hidden');
    home.classList.remove('view-animate');
    void home.offsetWidth;
    home.classList.add('view-animate');
    document.title = 'FileCraft Pro';
    history.replaceState(null, '', global.location.pathname + global.location.search);
    global.scrollTo({ top: 0, behavior: 'smooth' });
    observeReveals(document.getElementById('tools-directory'));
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
      dd.innerHTML = matches.length ? matches.map(t => `
        <button type="button" class="search-item" data-pick="${t.id}">
          <span class="search-item-icon" style="background:${getCategory(t.category).grad};">${ICONS[t.icon]}</span>
          <span class="search-item-meta">
            <div class="search-item-name">${escapeHtml(t.title)}</div>
            <div class="search-item-desc">${escapeHtml(t.desc)}</div>
          </span>
        </button>
      `).join('') : `<div style="padding:12px;font-size:0.84rem;color:var(--text-tertiary);">No matches</div>`;
      dd.querySelectorAll('[data-pick]').forEach(btn => btn.addEventListener('click', () => { dd.classList.add('hidden'); input.value = ''; openTool(btn.dataset.pick); }));
      dd.classList.remove('hidden');
    };

    input.addEventListener('input', renderDropdown);
    input.addEventListener('focus', () => { if (input.value.trim()) renderDropdown(); });
    document.addEventListener('click', e => { if (!e.target.closest('.header-search-wrap')) dd.classList.add('hidden'); });
  }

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
        FCPro.ui.closePreviewModal();
        return;
      }

      const ed = FCPro._activeEditor;
      if (ed && !inField) {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); ed.undo(); }
        else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) { e.preventDefault(); ed.redo(); }
        else if (e.key === 'Delete' || e.key === 'Backspace') ed.deleteSelected();
        else if (e.key === 'ArrowRight') ed.goToPage(ed.state.currentPage + 1);
        else if (e.key === 'ArrowLeft') ed.goToPage(ed.state.currentPage - 1);
      }
    });
  }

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

    document.getElementById('open-developer-btn')?.addEventListener('click', openDeveloperModal);
    document.getElementById('developer-modal-close')?.addEventListener('click', closeDeveloperModal);
    document.getElementById('developer-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'developer-modal') closeDeveloperModal();
    });
  }

  function init() {
    let savedTheme = 'light';
    let savedReduce = false;
    try {
      savedTheme = localStorage.getItem('fcpro_theme') || (global.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      savedReduce = localStorage.getItem('fcpro_reduce_motion') === '1';
    } catch (_) {}
    applyTheme(savedTheme);
    applyReduceMotion(savedReduce);
    setupSettingsMenu();

    const pdfjsLib = global['pdfjs-dist/build/pdf'];
    if (pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

    document.getElementById('brand-home')?.addEventListener('click', goHome);
    document.getElementById('ws-back-btn')?.addEventListener('click', goHome);
    document.getElementById('preview-modal-close')?.addEventListener('click', FCPro.ui.closePreviewModal);
    document.getElementById('preview-modal')?.addEventListener('click', e => { if (e.target.id === 'preview-modal') FCPro.ui.closePreviewModal(); });

    bindDropZone(document.getElementById('home-quick-drop'), document.getElementById('home-quick-input'), routeSmartFiles);

    setupScrollMotion();
    renderCategoryTabs();
    renderToolDirectory();
    setupSearch();
    setupShortcuts();

    const syncFromHash = () => {
      const hashTool = (global.location.hash || '').replace(/^#/, '');
      if (hashTool && getToolById(hashTool)) {
        if (activeToolId !== hashTool) openTool(hashTool);
      } else if (activeToolId) {
        goHome();
      }
    };
    global.addEventListener('hashchange', syncFromHash);
    syncFromHash();
  }

  FCPro.app = { openTool, goHome, routeSmartFiles };
  document.addEventListener('DOMContentLoaded', init);
})(window);
