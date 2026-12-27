# Toolkit Pro — Complete PDF Editor & Universal File Suite

A fast, colorful, **100% client-side** PDF editor, universal file converter, and everyday utility suite built by **Roshan Koirala**. Every operation runs directly inside your browser—**your files are never uploaded to any server**.

Works smoothly on **GitHub Pages, Netlify, any web host, or directly on your PC** (even by opening `index.html` locally with an internet connection for CDN engines).

---

## Features & All 26 Tools

### Organize PDF
- **Merge PDF** — Combine multiple PDFs and images (JPG, PNG, WEBP, GIF, BMP, SVG) in any order with drag-and-drop sorting, per-file rotation, page-size matching, margins, and metadata stripping.
- **Split PDF** — Split by custom ranges (`1-3, 5, 7-9`, `odd`, `even`, `last`), every `N` pages, burst every page into individual PDFs, or extract ranges into one PDF.
- **Rotate & Organize** — Visual thumbnail manager to rotate individual pages left/right (`±90°`), drag to reorder, duplicate, insert blank pages, reverse order, delete, and undo/redo (`Ctrl+Z / Y`). Properly preserves pre-existing PDF rotation metadata.
- **Extract Pages** — Select all, odd, even, or invert selection to keep or remove specific pages visually.

### Optimize PDF
- **Compress PDF** — Production vector-preserving compression engine:
  - **Smart Max Quality** — Surgically recompresses embedded PDF images (`DCTDecode`, `FlateDecode` with PNG predictors, raw bitmaps, and `/SMask` alpha preservation) while keeping 100% of vector text, fonts, and links crisp and selectable.
  - **Balanced / Lossless / Extreme / Target KB / Custom** — Garbage-collects dead objects into PDF 1.5 object streams, compares hybrid passes, solves exact KB upload limits, and never outputs a larger file than the original.
- **Repair & Flatten** — Rebuild corrupted object streams and flatten AcroForm fields losslessly, or apply full raster read-only lock.

> **Offline User Manual**: Download the complete 6-page PDF manual covering the working and uses of every tool via **Settings → User Manual (PDF)** or directly at [`assets/Toolkit-Pro-Guide.pdf`](assets/Toolkit-Pro-Guide.pdf).

### Edit & Sign PDF
- **Edit PDF (Live Layers)** — Interactive multi-page canvas editor with **Select/Move**, **Text**, **Freehand Draw**, **Highlighter**, **Rectangle**, **Circle**, **Arrow**, **Whiteout / Redact**, and **Image/Logo** layers. Manage every item in the **Layers panel** to live-edit text, font family (`Helvetica`, `Times`, `Courier`), bold, size, color, opacity, visibility, and z-order with Undo/Redo.
- **Sign PDF** — Draw on a smooth signature pad, type in handwriting fonts (with optional date line), or upload a PNG/JPG signature and position it on any page with layer controls.
- **Watermark (Live Multi-Layer)** — Create multiple independent **Text** and **Logo** watermark layers at once while seeing every edit (text, font, bold, size, color, opacity, angle, tiling/position, and page scope) live on the PDF preview, including direct drag-to-position on the canvas.
- **Page Numbers** — 6-position grid picker, custom format (`Page 1 of N`, `1 / N`, `Page 1`, `1`), starting number, margin, color, and cover-page skip.
- **Crop & Resize (Visual + Page Scope)** — Live visual PDF preview with a draggable 8-handle crop box, rule-of-thirds overlay, synced point margin inputs, and printer-style **Pages** selector (**All pages** default, **Current**, **Odd**, **Even**, or **Custom** like `2, 4-6` so only targeted pages are modified while others stay unchanged).
- **Metadata** — Inspect/edit Title, Author, Subject, Keywords, Creator, and Producer, or strip all hidden metadata in one click.

### Convert to PDF
- **Images to PDF** — Convert JPG, PNG, WEBP, GIF, BMP, SVG, and ICO into a print-ready PDF with layout, orientation, margin, and quality controls.
- **Word (`.docx`) to PDF** — Converts Word documents to clean, crisp, selectable vector PDFs using `mammoth.js`.
- **Excel & CSV to PDF** — Formats `.xlsx`, `.xls`, `.ods`, `.csv`, and `.tsv` worksheets into multi-page PDF grid tables.
- **Text / MD to PDF** — Paste or upload Markdown, HTML, plain text, or source code to generate crisp vector PDFs.

### Convert from PDF
- **PDF to Images** — Export to PNG, JPG, or WEBP at 72 / 150 / 200 / 300 DPI with quality slider and page range.
- **PDF to Word (`.docx`)** — Extracts structured text into an editable `.docx` Word document using `docx.js`.
- **PDF to Text** — Reading-order text extraction to `.txt`, `.md`, `.json`, or `.csv` with live preview and clipboard copy.

### Media & Data
- **Image Converter** — Batch convert AVIF, WEBP, PNG, JPG, BMP, and ICO with resize modes (%, max width, exact px), rotate, flip, and color filters.
- **Image Compressor** — Live **Before/After split comparison slider** plus Auto-Best format picker and an automatic **Target KB binary-search solver**.
- **Data Converter** — Convert between **CSV, TSV, JSON, XLSX, HTML Table, and Markdown Table** with live table preview.
- **MD ↔ HTML** — Transform Markdown, HTML, and plain text with live rendered preview.
- **ZIP Archive** — Create compressed ZIP archives from any files or inspect and extract individual files from a `.zip`.

### Utilities
- **Date Converter (AD ↔ BS)** — Accurate Bikram Sambat (`2000–2090 BS`) ↔ Gregorian (`1943–2034 AD`) converter with Enter-key conversion, English & Nepali script output, weekday display, and exact **Days Passed / Remaining** counter with years/months/days breakdown.
- **Financial Calculator (EMI, SIP & RD)** — Dual-mode NPR calculator: **EMI Calculator** with 4-way target solver (`EMI`, `Principal`, `Rate %`, `Tenure`), interactive sliders, min-EMI validation, and **Breakdown PDF export** (Standard or Custom); plus **SIP / RD Calculator** with deposit frequency, compounding selector, live Chart.js doughnut chart, and Principal/Interest bar.

---

## Settings, Download Center & Ergonomics
- **Settings Menu (Top-Right)** — Unified gear menu housing **Day / Night Mode**, **User Manual (PDF)** download, **Animations** toggle, **Privacy Policy & Disclaimer**, **Suggestion** (sends your message directly to WhatsApp), and the **Developer** card (`Roshan Koirala` · WhatsApp `@roshankoirala`).
- **Live Rename & Batch ZIP** — Customize output prefix/suffix/filename dynamically or download multi-file batches as a ZIP.
- **Built-in Preview Modal** — Inspect multi-page PDFs, images, and text before saving.
- **Workflow Chaining** — Send any finished PDF/image straight into another tool without re-uploading.
- **Quick Drop & Search** — Drop any file on the homepage to jump directly to the matching tool, or press `Ctrl+K` / `/` to search tools instantly.

---

## Project Structure

Each of the 26 tools has its own dedicated HTML page at `/<tool-id>/index.html` (e.g., `/date-converter/`, `/financial-calc/`, `/watermark-pdf/`, `/crop-resize-pdf/`) for clean custom URLs, native browser Back/Forward navigation, and fast per-tool script loading. Run `node scripts/generate-pages.js` after editing `js/catalog.js` to regenerate all pages.

```text
fcpro/
├── index.html                   # Fast multi-page home shell (Settings menu & Developer modal)
├── <tool-id>/index.html         # 26 dedicated tool pages (/merge-pdf/, /date-converter/, /financial-calc/, ...)
├── scripts/
│   └── generate-pages.js        # Generates index.html + all 26 dedicated tool HTML pages
├── assets/
│   └── Toolkit-Pro-Guide.pdf    # Comprehensive 6-page PDF User Manual (all 26 tools)
├── css/
│   ├── tokens.css               # Vibrant HSL category color tokens & dark theme
│   └── styles.css               # Responsive layout, @view-transition, layers, crop & calculators
├── js/
│   ├── utils.js                 # Escaping, page ranges, downloads, ZIP, drop zones
│   ├── catalog.js               # Single source of truth for all 26 tools & SVG icons
│   ├── pdf-engine.js            # Core pdf-lib & PDF.js algorithms (multi-layer watermark, surgical compress)
│   ├── converters.js            # Image/ICO/BMP, Target-KB, DOCX/XLSX/MD/Data/ZIP
│   ├── visual-editor.js         # Interactive layered canvas PDF editor & signature pad
│   ├── ui-widgets.js            # Reusable Drop Zone, Progress & Download Center
│   ├── tools-pdf.js             # PDF workspaces (live layers, multi-layer watermark, visual crop)
│   ├── tools-convert.js         # Document, Image, Data & Archive workspaces
│   ├── tools-utilities.js       # Nepali Date Converter (AD ↔ BS) & Financial Calculator (EMI/SIP/RD)
│   └── app.js                   # Multi-page URL helpers, IndexedDB file handoff, search & Settings
└── README.md
```
