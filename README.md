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
- **Edit PDF (Canva-Style Studio)** — Direct inline on-canvas text editing (`+ Text` → type right on the PDF, click or double-click anytime later to re-edit), move with magnetic page-center alignment guides, 4-corner proportional font/image scaling, side-pill text wrapping, bottom circular `↻` rotate handle with angle snap & live degree badge, contextual formatting bar (Font, Size, Bold, Italic, Alignment, Color, Opacity, Rotation), floating quick-action pill (`Edit`, `Duplicate`, `Lock`, `Delete`), plus Draw, Highlight, Rect, Circle, Arrow, Redact, Image, and a full **Layers** panel with Undo/Redo.
- **Sign PDF** — Draw on a smooth signature pad, type in handwriting fonts (with optional date line), or upload a PNG/JPG signature and move, resize, or rotate it live on any page with layer controls.
- **Watermark (Live Multi-Layer)** — Create multiple independent **Text** and **Logo** watermark layers at once while seeing every edit live on the PDF preview, with secondary options tucked cleanly inside **⚙ Settings**.
- **Page Numbers (Live Preview)** — 6-position grid picker with live header/footer overlay right on the PDF canvas, plus **⚙ Settings** for start number, size, margin, color, and skipping page 1.
- **Crop & Resize (Visual + Page Scope)** — Live visual PDF preview with a draggable 8-handle crop box, rule-of-thirds overlay, printer-style **Pages** selector (**All pages** default, **Current**, **Odd**, **Even**, or **Custom** like `2, 4-6`), and synced **⚙ Margins (pt)** drawer.
- **Metadata** — Live Page 1 thumbnail alongside Title, Author, Subject, and Keywords, with Creator/Producer tucked in **⚙ Technical** and one-click Strip All.

### Convert to PDF
- **Images to PDF** — Convert JPG, PNG, WEBP, GIF, BMP, SVG, and ICO into a print-ready PDF with Page Size pills and **⚙ Settings** for orientation, margin, quality, and metadata stripping.
- **Word (`.docx`) to PDF** — Instant live `.docx` document preview on load with crisp selectable vector PDF export and **⚙ Settings**.
- **Excel & CSV to PDF** — Instant live multi-sheet interactive table preview for `.xlsx`, `.xls`, `.ods`, `.csv`, and `.tsv` with vector PDF export and **⚙ Settings**.
- **Text / MD to PDF** — Split editor with instant **Live Preview** as you type Markdown, HTML, plain text, or source code, plus Format pills and **⚙ Settings**.

### Convert from PDF
- **PDF to Images** — Live multi-page PDF stage with live output pixel readout (`W × H px · FMT`) updating across PNG, JPG, WEBP and 72 / 150 / 200 / 300 DPI pills, plus **⚙ Settings**.
- **PDF to Word (`.docx`)** — Instant live extracted document preview on load with `.docx` export and **⚙ Settings**.
- **PDF to Text** — Instant live extracted preview switching smoothly across `TXT`, `MD`, `JSON`, and `CSV` with one-click Copy and **⚙ Settings**.

### Media & Data
- **Image Converter** — Batch convert AVIF, WEBP, PNG, JPG, BMP, and ICO with live CSS thumbnail preview for Rotate, Flip H/V, and Color Filters inside **⚙ Settings**.
- **Image Compressor** — Live **Before/After split comparison slider**, Quality + Target KB controls upfront, and Format/Max Width inside **⚙ Settings**.
- **Data Converter** — Live **Table** & **Output** preview tabs with one-click Copy across CSV, TSV, JSON, XLSX, HTML, and Markdown Table.
- **MD ↔ HTML** — Live **Preview** & **Output** tabs with one-click `⇄ Swap` and Copy.
- **ZIP Archive** — Clean Create / Extract toggle with Archive Name & Compression inside **⚙ Settings**.

### Utilities
- **Date Converter (AD ↔ BS)** — Instant live conversion as you type (`YYYY-MM-DD`) or pick dates across Bikram Sambat (`2000–2090 BS`) ↔ Gregorian (`1943–2034 AD`), showing English & Nepali script, weekday, and exact **Days Passed / Remaining**.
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
