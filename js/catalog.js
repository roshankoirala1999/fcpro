/* ==========================================================================
   FileCraft Pro — Tool Catalog & SVG Icons
   24 client-side tools organized into 6 colorful categories.
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});

  const ICONS = {
    merge: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m8 6 4-4 4 4"/><path d="M12 2v10.3a4 4 0 0 1-1.172 2.872L4 22"/><path d="m20 22-5-5"/></svg>',
    split: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/></svg>',
    organize: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/></svg>',
    rotate: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>',
    extract: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M9 15h6"/></svg>',
    compress: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>',
    flatten: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/></svg>',
    edit: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    sign: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17c3.333-3.333 5-6 5-8 0-3-1-3-2-3s-2.032 1.085-2 3c.034 2.048 1.658 4.877 2.5 6C8 17 10 17 11 15c.7-1.4 1.5-2 2.5-2 .8 0 1.5 1 2 2 .4.8 1.5 1 2.5 0l3-3"/><path d="M2 20h20"/></svg>',
    watermark: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>',
    numbers: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/></svg>',
    crop: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/></svg>',
    meta: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z"/><path d="M7 7h.01"/></svg>',
    imageToPdf: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>',
    docToPdf: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><line x1="10" y1="9" x2="8" y2="9"/></svg>',
    sheetToPdf: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M9 3v18"/></svg>',
    codeToPdf: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>',
    pdfToImg: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
    pdfToDoc: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 22h14a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v4"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M2 15h10"/><path d="m9 18 3-3-3-3"/></svg>',
    pdfToText: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 6.1H3"/><path d="M21 12.1H3"/><path d="M15.1 18H3"/></svg>',
    imgConvert: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m16 3 4 4-4 4"/><path d="M20 7H4"/><path d="m8 21-4-4 4-4"/><path d="M4 17h16"/></svg>',
    imgCompress: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m9 12 2 2 4-4"/></svg>',
    dataConvert: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/><path d="M3 12c0 1.66 4 3 9 3s9-1.34 9-3"/></svg>',
    archive: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/></svg>',
    md: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 15V9l2.5 3L11 9v6"/><path d="m15 12 2 3 2-3"/><path d="M17 9v6"/></svg>'
  };

  const CATEGORIES = [
    { id: 'organize', label: 'Organize PDF', color: '#ef4444', grad: 'linear-gradient(135deg,#ef4444,#f97316)' },
    { id: 'optimize', label: 'Optimize PDF', color: '#059669', grad: 'linear-gradient(135deg,#059669,#0d9488)' },
    { id: 'edit',     label: 'Edit & Sign PDF', color: '#2563eb', grad: 'linear-gradient(135deg,#2563eb,#0ea5e9)' },
    { id: 'to-pdf',   label: 'Convert to PDF', color: '#d97706', grad: 'linear-gradient(135deg,#d97706,#ea580c)' },
    { id: 'from-pdf', label: 'Convert from PDF', color: '#4f46e5', grad: 'linear-gradient(135deg,#4f46e5,#0891b2)' },
    { id: 'media',    label: 'Image, Data & Archive', color: '#e11d48', grad: 'linear-gradient(135deg,#e11d48,#db2777)' }
  ];

  const TOOLS = [
    // --- ORGANIZE PDF ---
    {
      id: 'merge-pdf',
      title: 'Merge PDF',
      category: 'organize',
      icon: 'merge',
      badge: 'Popular',
      desc: 'Combine multiple PDFs and images into one crisp document in your exact order.',
      accept: '.pdf,.jpg,.jpeg,.png,.webp,.bmp,.gif',
      multiple: true,
      formats: ['PDF', 'JPG', 'PNG', 'WEBP'],
      keywords: 'combine join append concat binder'
    },
    {
      id: 'split-pdf',
      title: 'Split PDF',
      category: 'organize',
      icon: 'split',
      badge: 'Popular',
      desc: 'Split by custom page ranges, every N pages, or burst every page into its own PDF.',
      accept: '.pdf',
      multiple: false,
      formats: ['PDF', 'ZIP'],
      keywords: 'cut divide separate burst range extract'
    },
    {
      id: 'organize-pdf',
      title: 'Organize & Rotate Pages',
      category: 'organize',
      icon: 'organize',
      badge: 'Visual',
      desc: 'Drag to reorder, rotate individual pages, duplicate, insert blank pages, or delete pages.',
      accept: '.pdf',
      multiple: false,
      formats: ['PDF'],
      keywords: 'rotate turn flip reorder sort rearrange duplicate delete page manager'
    },
    {
      id: 'extract-pages',
      title: 'Extract / Remove Pages',
      category: 'organize',
      icon: 'extract',
      desc: 'Visually pick odd, even, or specific pages to keep or strip out cleanly.',
      accept: '.pdf',
      multiple: false,
      formats: ['PDF'],
      keywords: 'delete remove keep subset odd even'
    },

    // --- OPTIMIZE PDF ---
    {
      id: 'compress-pdf',
      title: 'Compress PDF',
      category: 'optimize',
      icon: 'compress',
      badge: 'Smart',
      desc: 'Shrink PDF size with minimal quality loss: lossless cleanup, balanced, extreme, or target DPI.',
      accept: '.pdf',
      multiple: false,
      formats: ['PDF'],
      keywords: 'reduce shrink optimize size smaller lossless dpi quality'
    },
    {
      id: 'flatten-pdf',
      title: 'Repair & Flatten PDF',
      category: 'optimize',
      icon: 'flatten',
      desc: 'Rebuild corrupted xref streams losslessly, or flatten pages to lock forms and annotations.',
      accept: '.pdf',
      multiple: false,
      formats: ['PDF'],
      keywords: 'fix repair rebuild lock flatten forms readonly'
    },

    // --- EDIT & SIGN PDF ---
    {
      id: 'edit-pdf',
      title: 'Edit & Annotate PDF',
      category: 'edit',
      icon: 'edit',
      badge: 'Studio',
      desc: 'Add text, draw, highlight, shapes, whiteout/redact, stamps, and images directly on pages.',
      accept: '.pdf',
      multiple: false,
      formats: ['PDF'],
      keywords: 'annotate draw highlight redact whiteout stamp text box markup'
    },
    {
      id: 'sign-pdf',
      title: 'Sign PDF',
      category: 'edit',
      icon: 'sign',
      badge: 'Pro',
      desc: 'Draw, type, or upload your signature and stamp it anywhere on your PDF with date.',
      accept: '.pdf',
      multiple: false,
      formats: ['PDF'],
      keywords: 'signature esign autograph initials date'
    },
    {
      id: 'watermark-pdf',
      title: 'Add Watermark',
      category: 'edit',
      icon: 'watermark',
      desc: 'Overlay custom text or logo watermarks with opacity, angle, tiled grid, and page range.',
      accept: '.pdf',
      multiple: false,
      formats: ['PDF'],
      keywords: 'brand confidential draft stamp tile logo'
    },
    {
      id: 'page-numbers',
      title: 'Add Page Numbers',
      category: 'edit',
      icon: 'numbers',
      desc: 'Insert crisp numbering with position picker, custom format, starting number, and cover skip.',
      accept: '.pdf',
      multiple: false,
      formats: ['PDF'],
      keywords: 'numbering pagination footer header Bates'
    },
    {
      id: 'crop-resize-pdf',
      title: 'Crop & Resize PDF',
      category: 'edit',
      icon: 'crop',
      desc: 'Trim page margins or standardize every page to A4, Letter, Legal, A3, or A5.',
      accept: '.pdf',
      multiple: false,
      formats: ['PDF'],
      keywords: 'trim margins scale paper size a4 letter'
    },
    {
      id: 'metadata-pdf',
      title: 'PDF Metadata & Privacy',
      category: 'edit',
      icon: 'meta',
      desc: 'Inspect and edit Title, Author, Subject, Keywords—or strip hidden metadata in one click.',
      accept: '.pdf',
      multiple: false,
      formats: ['PDF'],
      keywords: 'properties author title privacy clean strip'
    },

    // --- CONVERT TO PDF ---
    {
      id: 'images-to-pdf',
      title: 'Images to PDF',
      category: 'to-pdf',
      icon: 'imageToPdf',
      badge: 'Popular',
      desc: 'Turn JPG, PNG, WEBP, GIF, BMP, or SVG photos into a print-ready PDF with custom margins.',
      accept: '.jpg,.jpeg,.png,.webp,.gif,.bmp,.svg,.ico',
      multiple: true,
      formats: ['JPG', 'PNG', 'WEBP', 'SVG'],
      keywords: 'photo picture scan album pdf'
    },
    {
      id: 'docx-to-pdf',
      title: 'Word (DOCX) to PDF',
      category: 'to-pdf',
      icon: 'docToPdf',
      desc: 'Convert Word .docx documents into clean, crisp, selectable PDF files right in your browser.',
      accept: '.docx',
      multiple: false,
      formats: ['DOCX', 'PDF'],
      keywords: 'word doc document writer'
    },
    {
      id: 'excel-to-pdf',
      title: 'Excel & CSV to PDF',
      category: 'to-pdf',
      icon: 'sheetToPdf',
      desc: 'Turn .xlsx, .xls, or .csv spreadsheets into neatly formatted multi-page PDF tables.',
      accept: '.xlsx,.xls,.csv,.ods,.tsv',
      multiple: false,
      formats: ['XLSX', 'CSV', 'PDF'],
      keywords: 'spreadsheet table sheet xls'
    },
    {
      id: 'text-to-pdf',
      title: 'Text / Markdown / HTML to PDF',
      category: 'to-pdf',
      icon: 'codeToPdf',
      desc: 'Paste or upload Markdown, TXT, HTML, or source code to produce a crisp vector PDF.',
      accept: '.txt,.md,.markdown,.html,.htm,.log,.json,.js,.py,.css,.xml,.yaml,.yml,.sql',
      multiple: false,
      formats: ['TXT', 'MD', 'HTML', 'CODE'],
      keywords: 'markdown html code note document'
    },

    // --- CONVERT FROM PDF ---
    {
      id: 'pdf-to-images',
      title: 'PDF to Images',
      category: 'from-pdf',
      icon: 'pdfToImg',
      badge: 'High-DPI',
      desc: 'Export PDF pages to sharp PNG, JPG, or WEBP up to 300 DPI, individually or as a ZIP.',
      accept: '.pdf',
      multiple: false,
      formats: ['PNG', 'JPG', 'WEBP', 'ZIP'],
      keywords: 'render rasterize export picture photo 300dpi'
    },
    {
      id: 'pdf-to-docx',
      title: 'PDF to Word (DOCX)',
      category: 'from-pdf',
      icon: 'pdfToDoc',
      desc: 'Extract PDF text and structure into an editable Microsoft Word (.docx) document.',
      accept: '.pdf',
      multiple: false,
      formats: ['PDF', 'DOCX'],
      keywords: 'word editable doc convert'
    },
    {
      id: 'pdf-to-text',
      title: 'PDF to Text / Markdown / JSON',
      category: 'from-pdf',
      icon: 'pdfToText',
      desc: 'Extract selectable text page-by-page as clean TXT, Markdown, JSON, or CSV.',
      accept: '.pdf',
      multiple: false,
      formats: ['TXT', 'MD', 'JSON', 'CSV'],
      keywords: 'extract copy parse scrape text'
    },

    // --- IMAGE, DATA & ARCHIVE ---
    {
      id: 'image-converter',
      title: 'Image Converter & Resizer',
      category: 'media',
      icon: 'imgConvert',
      badge: 'Batch',
      desc: 'Batch convert JPG, PNG, WEBP, BMP, ICO, SVG with resize, rotate, flip, and color filters.',
      accept: '.jpg,.jpeg,.png,.webp,.gif,.bmp,.svg,.ico',
      multiple: true,
      formats: ['JPG', 'PNG', 'WEBP', 'BMP', 'ICO'],
      keywords: 'resize crop filter flip rotate batch webp png jpg'
    },
    {
      id: 'image-compressor',
      title: 'Image Compressor',
      category: 'media',
      icon: 'imgCompress',
      badge: 'Target KB',
      desc: 'Compress images with a live before/after slider or hit an exact target KB size automatically.',
      accept: '.jpg,.jpeg,.png,.webp,.bmp',
      multiple: false,
      formats: ['JPG', 'WEBP', 'PNG'],
      keywords: 'shrink passport kb optimize quality compare'
    },
    {
      id: 'data-converter',
      title: 'Data & Sheet Converter',
      category: 'media',
      icon: 'dataConvert',
      desc: 'Convert between CSV, JSON, Excel (XLSX), HTML Table, and Markdown Table with live preview.',
      accept: '.csv,.tsv,.json,.xlsx,.xls,.ods',
      multiple: false,
      formats: ['CSV', 'JSON', 'XLSX', 'HTML', 'MD'],
      keywords: 'excel spreadsheet json csv tsv table'
    },
    {
      id: 'markdown-converter',
      title: 'Markdown ↔ HTML ↔ Text',
      category: 'media',
      icon: 'md',
      desc: 'Transform Markdown, HTML, and plain text with a live rendered preview pane.',
      accept: '.md,.markdown,.html,.htm,.txt',
      multiple: false,
      formats: ['MD', 'HTML', 'TXT'],
      keywords: 'markdown html preview convert'
    },
    {
      id: 'zip-utility',
      title: 'ZIP Creator & Extractor',
      category: 'media',
      icon: 'archive',
      desc: 'Bundle any files into a compressed ZIP archive, or browse and extract files from a ZIP.',
      accept: '*/*',
      multiple: true,
      formats: ['ZIP', 'ANY'],
      keywords: 'archive compress unzip extract bundle folder'
    }
  ];

  function getToolById(id) {
    return TOOLS.find(t => t.id === id) || null;
  }

  function getCategory(id) {
    return CATEGORIES.find(c => c.id === id) || CATEGORIES[0];
  }

  FCPro.catalog = { ICONS, CATEGORIES, TOOLS, getToolById, getCategory };
})(window);
