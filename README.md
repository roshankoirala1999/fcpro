# FileCraft Pro — Complete PDF Editor & Universal File Suite

A fast, colorful, **100% client-side** PDF editor and universal file converter built by **Roshan Koirala**. Every operation runs directly inside your browser—**your files are never uploaded to any server**.

Works smoothly on **GitHub Pages, any web host, or directly on your PC** (even by opening `index.html` locally with an internet connection for CDN engines).

---

## Features & All 24 Tools

### Organize PDF
- **Merge PDF** — Combine multiple PDFs and images (JPG, PNG, WEBP, GIF, BMP, SVG) in any order with drag-and-drop sorting, per-file rotation, page-size matching, margins, and metadata stripping.
- **Split PDF** — Split by custom ranges (`1-3, 5, 7-9`, `odd`, `even`, `last`), every `N` pages, burst every page into individual PDFs, or extract ranges into one PDF.
- **Organize & Rotate Pages** — Visual thumbnail manager to rotate individual pages left/right (`±90°`), drag to reorder, duplicate, insert blank pages, reverse order, delete, and undo/redo (`Ctrl+Z / Y`). Properly preserves pre-existing PDF rotation metadata.
- **Extract / Remove Pages** — Select all, odd, even, or invert selection to keep or remove specific pages visually.

### Optimize PDF
- **Compress PDF** — Production vector-preserving compression engine:
  - **Smart Max Quality** — Surgically recompresses embedded PDF images (`DCTDecode`, `FlateDecode` with PNG predictors, raw bitmaps, and `/SMask` alpha preservation) while keeping 100% of vector text, fonts, and links crisp and selectable.
  - **Balanced / Lossless / Extreme / Target KB / Custom** — Garbage-collects dead objects into PDF 1.5 object streams, compares hybrid passes, solves exact KB upload limits, and never outputs a larger file than the original.
- **Repair & Flatten PDF** — Rebuild corrupted object streams and flatten AcroForm fields losslessly, or apply full raster read-only lock.

> **Offline User Guide**: Download the complete multi-page PDF manual directly from the app header/footer or at [`assets/FileCraft-Pro-Guide.pdf`](assets/FileCraft-Pro-Guide.pdf).

### Edit & Sign PDF
- **Edit & Annotate PDF** — Interactive multi-page canvas editor with **Select/Move**, **Text**, **Freehand Draw**, **Highlighter**, **Rectangle**, **Circle**, **Arrow**, **Whiteout / Redact**, **Quick Stamps** (`APPROVED`, `CONFIDENTIAL`, `DRAFT`, `PAID`, `COPY`, `URGENT`), **Image/Logo placement**, zoom (50%–250%), and undo/redo.
- **Sign PDF** — Draw on a smooth signature pad, type in handwriting fonts (with optional date line), or upload a PNG/JPG signature and position it on any page.
- **Add Watermark** — Text or logo watermark with opacity, angle, tiled grid or corner layout, and page range.
- **Add Page Numbers** — 6-position grid picker, custom format (`Page 1 of N`, `1 / N`, `Page 1`, `1`), starting number, margin, color, and cover-page skip.
- **Crop & Resize PDF** — Trim page margins in points or standardize pages to A4, Letter, Legal, A3, or A5.
- **PDF Metadata & Privacy** — Inspect/edit Title, Author, Subject, Keywords, Creator, and Producer, or strip all hidden metadata in one click.

### Convert to PDF
- **Images to PDF** — Convert JPG, PNG, WEBP, GIF, BMP, SVG, and ICO into a print-ready PDF with layout, orientation, margin, and quality controls.
- **Word (`.docx`) to PDF** — Converts Word documents to clean, crisp, selectable vector PDFs using `mammoth.js`.
- **Excel & CSV to PDF** — Formats `.xlsx`, `.xls`, `.ods`, `.csv`, and `.tsv` worksheets into multi-page PDF grid tables.
- **Text / Markdown / HTML / Code to PDF** — Paste or upload markup/code to generate crisp vector PDFs.

### Convert from PDF
- **PDF to Images** — Export to PNG, JPG, or WEBP at 72 / 150 / 200 / 300 DPI with quality slider and page range.
- **PDF to Word (`.docx`)** — Extracts structured text into an editable `.docx` Word document using `docx.js`.
- **PDF to Text / Markdown / JSON / CSV** — Reading-order text extraction with live preview and clipboard copy.

### Image, Data & Archive
- **Image Converter & Resizer** — Batch convert JPG, PNG, WEBP, BMP, ICO, and SVG with resize modes (%, max width, exact px), rotate, flip, color filters, and custom background fill.
- **Image Compressor** — Live **Before/After split comparison slider** plus an automatic **Target KB binary-search solver** for passport/portal upload limits.
- **Data & Sheet Converter** — Convert between **CSV, TSV, JSON, XLSX, HTML Table, and Markdown Table** with live table preview.
- **Markdown ↔ HTML ↔ Text** — Transform markup with live rendered preview.
- **ZIP Creator & Extractor** — Create compressed ZIP archives from any files or inspect and extract individual files from a `.zip`.

---

## Download Center & Ergonomics
- **Live Rename Options** — Customize output prefix, suffix, or base filename dynamically before downloading.
- **Batch ZIP Download** — Download multi-file results in one click.
- **Built-in Preview Modal** — Inspect multi-page PDFs, images, and text before saving.
- **Workflow Chaining** — Send any finished PDF/image straight into another tool (e.g., Merge → Compress → Sign → Download).
- **Quick Drop & Search** — Drop any file on the homepage to jump directly to the matching tool, or press `Ctrl+K` / `/` to search tools instantly.
- **Light & Dark Mode** — Remembers your preference automatically.

---

## Project Structure

```text
fcpro/
├── index.html          # Main semantic app shell & CDN imports
├── css/
│   ├── tokens.css      # Vibrant HSL category color tokens & dark theme
│   └── styles.css      # Responsive layout, workspace, editors, modals
├── js/
│   ├── utils.js        # Escaping, page ranges, downloads, ZIP, drop zones
│   ├── catalog.js      # Registry & inline SVG icons for all 24 tools
│   ├── pdf-engine.js   # Core pdf-lib & PDF.js algorithms
│   ├── converters.js   # Image/ICO/BMP, Target-KB, DOCX/XLSX/MD/Data/ZIP
│   ├── visual-editor.js# Interactive canvas PDF editor & signature pad
│   ├── ui-widgets.js   # Reusable Drop Zone, Progress & Download Center
│   ├── tools-pdf.js    # PDF tool workspaces
│   ├── tools-convert.js# Document, Image, Data & Archive workspaces
│   └── app.js          # Router, Ctrl+K search, shortcuts & theming
└── README.md
```
