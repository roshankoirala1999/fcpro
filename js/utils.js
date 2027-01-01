/* ==========================================================================
   FileCraft Pro — Shared Utilities & Download Helpers
   Safe escaping, filename formatting, drag-and-drop binding, ZIP export,
   toast notifications, page-range parsing, color helpers, Undo/Redo stack.
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const objectUrls = new Set();

  function trackUrl(blob) {
    const url = URL.createObjectURL(blob);
    objectUrls.add(url);
    return url;
  }

  function revokeUrl(url) {
    if (!url) return;
    try {
      URL.revokeObjectURL(url);
      objectUrls.delete(url);
    } catch (_) {}
  }

  function revokeAllUrls() {
    for (const url of objectUrls) {
      try { URL.revokeObjectURL(url); } catch (_) {}
    }
    objectUrls.clear();
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatBytes(bytes, decimals = 2) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(Math.max(0, decimals)))} ${sizes[i]}`;
  }

  function getExtension(filename) {
    const name = String(filename || '');
    const dot = name.lastIndexOf('.');
    return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  }

  function getBaseName(filename) {
    const name = String(filename || 'file');
    const dot = name.lastIndexOf('.');
    return dot > 0 ? name.slice(0, dot) : name;
  }

  function sanitizeFilename(name) {
    return String(name || 'file')
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
      .replace(/\s+/g, ' ')
      .trim() || 'file';
  }

  function buildOutputName(originalName, newExt, opts = {}) {
    const { prefix = '', suffix = '', customName = '', index = null, total = null } = opts;
    const cleanExt = String(newExt || '').replace(/^\./, '').toLowerCase();
    let stem = customName ? sanitizeFilename(getBaseName(customName + (customName.includes('.') ? '' : '.x')) === customName ? customName : customName) : sanitizeFilename(getBaseName(originalName));
    if (customName && total && total > 1 && index !== null) {
      const pad = String(total).length < 2 ? 2 : String(total).length;
      stem = `${stem}_${String(index + 1).padStart(pad, '0')}`;
    } else if (!customName && index !== null && total && total > 1 && suffix === '') {
      // Keep original stem clear when unique
    }
    const finalStem = sanitizeFilename(`${prefix}${stem}${suffix}`);
    return cleanExt ? `${finalStem}.${cleanExt}` : finalStem;
  }

  function detectFileType(file) {
    if (!file) return 'unknown';
    const ext = getExtension(file.name);
    const mime = String(file.type || '').toLowerCase();
    if (mime === 'application/pdf' || ext === 'pdf') return 'pdf';
    if (mime === 'image/jpeg' || ext === 'jpg' || ext === 'jpeg') return 'jpeg';
    if (mime === 'image/png' || ext === 'png') return 'png';
    if (mime === 'image/webp' || ext === 'webp') return 'webp';
    if (mime === 'image/avif' || ext === 'avif') return 'avif';
    if (mime === 'image/gif' || ext === 'gif') return 'gif';
    if (mime === 'image/bmp' || ext === 'bmp') return 'bmp';
    if (mime === 'image/svg+xml' || ext === 'svg') return 'svg';
    if (mime === 'image/x-icon' || ext === 'ico') return 'ico';
    if (ext === 'docx') return 'docx';
    if (ext === 'xlsx' || ext === 'xls' || ext === 'ods') return 'xlsx';
    if (ext === 'csv' || ext === 'tsv') return 'csv';
    if (ext === 'json' || mime === 'application/json') return 'json';
    if (ext === 'md' || ext === 'markdown') return 'md';
    if (ext === 'html' || ext === 'htm' || mime === 'text/html') return 'html';
    if (ext === 'zip' || mime === 'application/zip' || mime === 'application/x-zip-compressed') return 'zip';
    if (mime.startsWith('text/') || ['txt', 'log', 'xml', 'js', 'ts', 'py', 'java', 'c', 'cpp', 'css', 'yaml', 'yml', 'sql', 'sh'].includes(ext)) return 'text';
    return 'unknown';
  }

  function isImageType(t) {
    return ['jpeg', 'jpg', 'png', 'webp', 'avif', 'gif', 'bmp', 'svg', 'ico'].includes(t);
  }

  function hexToRgb01(hex) {
    const clean = String(hex || '#000000').replace('#', '');
    const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean.padEnd(6, '0');
    const num = parseInt(full.slice(0, 6), 16);
    return {
      r: ((num >> 16) & 255) / 255,
      g: ((num >> 8) & 255) / 255,
      b: (num & 255) / 255
    };
  }

  /**
   * Parse flexible page range string like "1-3, 5, 8-10" into array of 0-based indices.
   * Supports keywords "all", "odd", "even", "last".
   */
  function parsePageRanges(input, totalPages, { allowDuplicates = false, keepGroups = false } = {}) {
    const raw = String(input || '').trim().toLowerCase();
    if (!totalPages || totalPages < 1) return [];
    if (!raw || raw === 'all') {
      const all = Array.from({ length: totalPages }, (_, i) => i);
      return keepGroups ? [all] : all;
    }
    if (raw === 'odd') {
      const odds = Array.from({ length: totalPages }, (_, i) => i).filter(i => (i + 1) % 2 === 1);
      return keepGroups ? [odds] : odds;
    }
    if (raw === 'even') {
      const evens = Array.from({ length: totalPages }, (_, i) => i).filter(i => (i + 1) % 2 === 0);
      return keepGroups ? [evens] : evens;
    }
    if (raw === 'last') {
      return keepGroups ? [[totalPages - 1]] : [totalPages - 1];
    }

    const groups = [];
    const parts = raw.split(/[,;]+/).map(s => s.trim()).filter(Boolean);
    for (const part of parts) {
      const subTokens = part.split(/\s*\+\s*/).map(s => s.trim()).filter(Boolean);
      const g = [];
      for (const tok of subTokens) {
        const rangeMatch = tok.match(/^(\d+)\s*-\s*(\d+|last)$/);
        if (rangeMatch) {
          let start = Math.max(1, Math.min(totalPages, parseInt(rangeMatch[1], 10)));
          let end = rangeMatch[2] === 'last'
            ? totalPages
            : Math.max(1, Math.min(totalPages, parseInt(rangeMatch[2], 10)));
          if (start <= end) {
            for (let p = start; p <= end; p++) g.push(p - 1);
          } else {
            for (let p = start; p >= end; p--) g.push(p - 1);
          }
        } else if (/^\d+$/.test(tok)) {
          const p = parseInt(tok, 10);
          if (p >= 1 && p <= totalPages) g.push(p - 1);
        } else if (tok === 'last') {
          g.push(totalPages - 1);
        }
      }
      if (g.length) groups.push(g);
    }

    if (keepGroups) return groups;
    const flat = groups.flat();
    if (allowDuplicates) return flat;
    return Array.from(new Set(flat));
  }

  function downloadBlob(blob, filename) {
    if (!blob) return;
    const url = trackUrl(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = sanitizeFilename(filename);
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => revokeUrl(url), 10000);
  }

  async function downloadAllAsZip(outputs, zipFilename = 'Toolkit_Pro_Outputs.zip', onProgress) {
    const zip = new global.JSZip();
    const usedNames = new Map();
    for (let i = 0; i < outputs.length; i++) {
      const item = outputs[i];
      let name = sanitizeFilename(item.filename);
      if (usedNames.has(name)) {
        const count = usedNames.get(name) + 1;
        usedNames.set(name, count);
        const stem = getBaseName(name);
        const ext = getExtension(name);
        name = ext ? `${stem}_${count}.${ext}` : `${stem}_${count}`;
      } else {
        usedNames.set(name, 1);
      }
      zip.file(name, item.blob);
      if (onProgress) onProgress(i + 1, outputs.length);
    }
    const zipBlob = await zip.generateAsync({
      type: 'blob',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 }
    });
    downloadBlob(zipBlob, zipFilename);
    return zipBlob;
  }

  function bindDropZone(zoneEl, inputEl, onFiles) {
    if (!zoneEl) return;
    const prevent = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    ['dragenter', 'dragover'].forEach(evt => {
      zoneEl.addEventListener(evt, (e) => {
        prevent(e);
        zoneEl.classList.add('drag-over');
      });
    });
    ['dragleave', 'dragend'].forEach(evt => {
      zoneEl.addEventListener(evt, (e) => {
        prevent(e);
        if (!zoneEl.contains(e.relatedTarget)) {
          zoneEl.classList.remove('drag-over');
        }
      });
    });
    zoneEl.addEventListener('drop', (e) => {
      prevent(e);
      zoneEl.classList.remove('drag-over');
      const files = Array.from(e.dataTransfer?.files || []);
      if (files.length && onFiles) onFiles(files);
    });
    if (inputEl) {
      inputEl.addEventListener('change', (e) => {
        const files = Array.from(e.target.files || []);
        if (files.length && onFiles) onFiles(files);
        inputEl.value = ''; // Allows re-selecting same file after deletion
      });
    }
  }

  function showToast(message, type = 'info', duration = 3400) {
    let stack = document.getElementById('toast-stack');
    if (!stack) {
      stack = document.createElement('div');
      stack.id = 'toast-stack';
      stack.className = 'toast-stack';
      stack.setAttribute('aria-live', 'polite');
      document.body.appendChild(stack);
    }
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    stack.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(8px)';
      toast.style.transition = 'all 200ms ease';
      setTimeout(() => toast.remove(), 220);
    }, duration);
  }

  function yieldToUI() {
    return new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
  }

  function createHistoryStack(limit = 40) {
    let stack = [];
    let pointer = -1;
    return {
      push(state) {
        stack = stack.slice(0, pointer + 1);
        stack.push(JSON.parse(JSON.stringify(state)));
        if (stack.length > limit) stack.shift();
        pointer = stack.length - 1;
      },
      undo() {
        if (pointer <= 0) return null;
        pointer--;
        return JSON.parse(JSON.stringify(stack[pointer]));
      },
      redo() {
        if (pointer >= stack.length - 1) return null;
        pointer++;
        return JSON.parse(JSON.stringify(stack[pointer]));
      },
      canUndo() { return pointer > 0; },
      canRedo() { return pointer < stack.length - 1; },
      reset(initial) {
        stack = initial !== undefined ? [JSON.parse(JSON.stringify(initial))] : [];
        pointer = stack.length - 1;
      }
    };
  }

  function blobToFile(blob, filename) {
    return new File([blob], sanitizeFilename(filename), { type: blob.type || 'application/octet-stream' });
  }

  function formatBadgeColor(ext) {
    const e = String(ext || '').toLowerCase();
    if (e === 'pdf') return 'linear-gradient(135deg,#ef4444,#dc2626)';
    if (['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'ico'].includes(e)) return 'linear-gradient(135deg,#e11d48,#db2777)';
    if (['zip'].includes(e)) return 'linear-gradient(135deg,#d97706,#ea580c)';
    if (['docx', 'doc', 'rtf'].includes(e)) return 'linear-gradient(135deg,#2563eb,#1d4ed8)';
    if (['xlsx', 'csv', 'tsv'].includes(e)) return 'linear-gradient(135deg,#059669,#0d9488)';
    if (['json', 'md', 'html', 'txt'].includes(e)) return 'linear-gradient(135deg,#4f46e5,#0891b2)';
    return 'linear-gradient(135deg,#64748b,#475569)';
  }

  function colorFromPdfCanvas(canvas, quality, mimeType = 'image/jpeg') {
    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode canvas image.'));
      }, mimeType, quality);
    });
  }

  function sanitizeWinAnsi(str) {
    return String(str || '')
      .replace(/[\u2500-\u257F]+/g, '----------------------------------------')
      .replace(/[\u2190\u2192]/g, m => m === '\u2190' ? '<-' : '->')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2026]/g, '...')
      .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF\u2013\u2014\u2022]/g, '?');
  }

  function hasNonWinAnsi(str) {
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      const code = s.charCodeAt(i);
      if (code > 255 && code !== 0x2013 && code !== 0x2014 && code !== 0x2018 && code !== 0x2019 && code !== 0x201C && code !== 0x201D && code !== 0x2022 && code !== 0x2026) {
        return true;
      }
    }
    return false;
  }

  function localDateISO(date = new Date()) {
    const d = date instanceof Date ? date : new Date(date);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function sanitizeHtml(html) {
    const raw = String(html ?? '');
    if (!raw) return '';
    if (global.DOMPurify && typeof global.DOMPurify.sanitize === 'function') {
      return global.DOMPurify.sanitize(raw, {
        USE_PROFILES: { html: true },
        FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'base', 'meta', 'link', 'svg', 'math'],
        FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur', 'srcdoc'],
        ADD_ATTR: ['data-kind', 'data-borders', 'data-type', 'data-w-pct', 'data-align', 'data-frame', 'target'],
        ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel):|data:image\/(?:png|jpeg|jpg|gif|webp|bmp);base64,|#|\/)/i
      });
    }
    // Strict DOM-based fallback sanitizer when DOMPurify is unavailable
    if (typeof DOMParser === 'undefined') return escapeHtml(raw);
    const doc = new DOMParser().parseFromString(raw, 'text/html');
    const blockedTags = new Set(['script', 'style', 'iframe', 'object', 'embed', 'form', 'base', 'meta', 'link', 'svg', 'math', 'noscript', 'template']);
    const safeUri = /^(?:(?:https?|mailto|tel):|data:image\/(?:png|jpeg|jpg|gif|webp|bmp);base64,|#|\/)/i;
    const cleanNode = (root) => {
      for (const el of Array.from(root.querySelectorAll('*'))) {
        const tag = el.tagName.toLowerCase();
        if (blockedTags.has(tag)) { el.remove(); continue; }
        for (const attr of Array.from(el.attributes)) {
          const name = attr.name.toLowerCase();
          const val = (attr.value || '').trim();
          if (name.startsWith('on') || name === 'srcdoc') {
            el.removeAttribute(attr.name);
          } else if ((name === 'href' || name === 'src' || name === 'xlink:href' || name === 'action' || name === 'formaction') && val && !safeUri.test(val)) {
            el.removeAttribute(attr.name);
          } else if (name === 'style' && /expression\s*\(|javascript:|url\s*\(/i.test(val)) {
            el.removeAttribute(attr.name);
          }
        }
      }
    };
    cleanNode(doc.body);
    return doc.body.innerHTML;
  }

  function formatPdfError(err) {
    if (!err) return 'Could not process this PDF.';
    const msg = String(err.message || err);
    if (
      err.code === 'PDF_LOCKED' ||
      err.name === 'PasswordException' ||
      /password|encrypted|EncryptedPDFError/i.test(msg)
    ) {
      return 'This PDF is locked with a password. Unlock it first in Unlock & Protect PDF.';
    }
    return msg;
  }

  FCPro.utils = {
    trackUrl,
    revokeUrl,
    revokeAllUrls,
    escapeHtml,
    sanitizeHtml,
    localDateISO,
    hasNonWinAnsi,
    formatPdfError,
    formatBytes,
    getExtension,
    getBaseName,
    sanitizeFilename,
    sanitizeWinAnsi,
    buildOutputName,
    detectFileType,
    isImageType,
    hexToRgb01,
    parsePageRanges,
    downloadBlob,
    downloadAllAsZip,
    bindDropZone,
    showToast,
    yieldToUI,
    createHistoryStack,
    blobToFile,
    formatBadgeColor,
    colorFromPdfCanvas
  };
})(window);
