# PDF Toolkit Repair Plan

## Goal

Every tool shown as ready must complete its advertised client-side task and produce a valid, useful output. Failures must be visible and must never be presented as successful output. Planned or unsupported features must remain clearly unavailable.

## Baseline

- The catalog contains 31 entries: 24 implemented tools and 7 planned tools.
- The worktree already has local modifications across the repository. Most source diffs are line-ending changes; preserve them and keep repair edits focused.
- Historical baseline: 27/27 browser checks passed after the first failure-propagation fixes. See the final verification below for current coverage.
- `npm run build` passes under Windows Node. The Linux shell cannot build this checkout because `node_modules` lacks Rollup's Linux native optional package.

## Tracked work

### P0 - Stop false success

- [x] Make PDF rendering failures reject instead of returning a white placeholder page.
- [x] Make OCR failures reject instead of returning an error string as recognized text.
- [x] Make encryption analysis use PDF permissions for detection and throw on unknown parse failures.
- [x] Add regression checks for invalid render, OCR, and encryption-analysis inputs.
- [x] Review ready worker paths for false success and make unsupported annotation and sanitizing requests fail explicitly.

### P1 - Make implemented tools real

- [x] Review the 24 ready tool paths and exercise their core operations in a browser.
- [x] Fix worker argument and serialization mismatches found during the audit.
- [x] Fix PDF.js worker setup so rendered pages work in the browser.
- [x] Load the packaged OCR worker and WASM engine and verify word recognition and coordinates.
- [x] Fix page-number style, location, margins, and page-range options; add end-to-end assertions.
- [x] Wire watermark page selection and store the output's real page count.
- [x] Replace compression estimates and unsupported controls with truthful, supported optimization.
- [x] Apply N-Up paper dimensions, spacing units, ordering, scaling, and booklet imposition.
- [x] Replace Smart Split estimates and placeholders with size, bookmark, and text analysis.
- [x] Implement the supported extraction methods and remove unsupported output options.
- [x] Reuse OCR results for searchable PDFs and stop reporting uncreated bookmarks.
- [x] Implement crop detection and interleave blank-page skipping, or remove those controls.
- [x] Correct output page counts where the audit found estimates or stale input counts.
- [x] Wire the enabled options found to be inert or conflicting, and disclose unsupported modes.
- [x] Check representative exports for readable files, page counts, content, or format.
- [x] Surface job status and failures in the tool workbench and upload errors at their entry points.

### P2 - Make tool status and UX trustworthy

- [x] Keep planned tools visibly unavailable and handle direct links to planned or unknown tools.
- [x] Show loading, validation, and recovery feedback in the repaired journeys.
- [x] Fix editor upload parsing and rejected-file feedback.
- [x] Add accessible labels and selected states to catalog search, categories, and updated tool and editor tabs.
- [x] Keep help content aligned with the tool catalog.
- [x] Refine the visual hierarchy around the primary upload and tool discovery flows while preserving a distinct product identity.

### P3 - Verify and close

- [x] Repair the browser tool-test harness so it reports a complete summary and exits after stopping the preview server.
- [x] Run browser checks for all 24 implemented tools and three failure cases (27/27 passed).
- [x] Run the standard production build and lint the changed source.
- [x] Review the source diff with line endings ignored. Existing CRLF changes and generated output were already present in the worktree.

## Repair progress (2026-11-24)

Implemented repairs (browser output checks passed 30/30 before the current rendering follow-up):

- [x] Wire watermark ranges, placement, fonts, and output page counts.
- [x] Replace compression estimates with actual file sizes.
- [x] Wire N-Up sizing, units, gutters, scaling, and booklet imposition.
- [x] Reuse OCR results for searchable PDFs and report failed pages.
- [x] Detect crop content bounds and support interleave blank-page skipping.
- [x] Split by measured output bytes instead of input-size estimates.
- [x] Replace Smart Split and extraction placeholder analysis with actual bookmarks and text.
- [x] Package PDF.js worker and standard fonts locally.
- [x] Fix booklet preview scope error found during build.
- [x] Complete latest production build and browser regressions: build passed; 30/30 browser checks passed.
- [x] Resolve remaining PDF.js fake-worker and standard-font loading warnings.
- [x] Lint the booklet component changed in this pass (passed).
- [x] Expand browser coverage to complete UI journeys; current checks primarily validate worker/output paths.
- [x] Review upload errors, stale analysis results, and tool feedback across the repaired paths.
- [x] Complete the designer-led upload and tool discovery UX pass.

## Previous pass

The first pass removes false-success behavior in PDF rendering, OCR, and encryption analysis. The page-number UI now maps its format, position, margins, and page range into the worker, with a browser assertion for Roman numbering on a selected page. The next pass targets watermark selection, compression reporting, export settings, and N-Up page sizing before the broader tool-by-tool output audit.

## Phase 1 active batch

- [x] Trace PDF.js worker fallback to window access inside the application worker.
- [x] Use an explicit PDF.js worker port and absolute font URL with worker fetching.
- [x] Add a browser-runner guard against worker fallback and font-loading warnings.
- [x] Lint the changed PDF worker and browser runner.
- [x] Verify the current rendering changes: production build, lint, and 30/30 browser checks passed; no worker/font warnings.
- [x] Review Split, Advanced Extraction, and N-Up and verify the repaired behaviors.
- [x] Fix N-Up Fill scaling: preserve proportions and clip overflow instead of stretching the source page.
- [x] Combine enabled bookmark, chapter, and blank-page separators in Advanced Extraction.
- [x] Review worker lifecycle; initialize on demand, report startup errors, and destroy document tasks in finally.

## Phase 1 layout and extraction batch

- [x] Preserve proportions in N-Up Fill and clip content to each cell.
- [x] Combine enabled bookmark, chapter, and blank-page extraction separators.
- [x] Add a rendered-output regression for Fill proportions and margin clipping.
- [x] Complete build, lint, browser checks, and focused review for this batch (31/31 browser checks; the extraction UI interaction is verified below).

## Phase 1 Split validation

- [x] Validate page counts and custom ranges before enabling export.
- [x] Use the validated ranges for both preview and downloaded PDFs.
- [x] Show unreadable PDF errors and discard stale upload results.
- [x] Verify the Split upload, validation, and download journey in the browser.
- [x] Verify Advanced Extraction with a PDF that uses multiple separator types.
- [x] Pass build, targeted lint, 31 browser harness checks, and both UI checks.

## Phase 1 N-Up placement

- [x] Use one traversal setting and one start corner for regular layouts.
- [x] Share cell placement between the preview and the PDF worker.
- [x] Keep booklet imposition independent of regular arrangement settings.
- [x] Accept zero margins and gutters and keep custom grids within 1 to 10 rows and columns.
- [x] Verify placement in exported PDFs. Build, targeted lint, all 31 browser harness checks, and both UI checks passed.

## Phase 1 crop geometry

- [x] Map preview selections through the PDF viewport to honor original rotation and crop box offsets.
- [x] Keep the image and selection aligned during zoom, and report preview/export errors.
- [x] Verify the rotated, offset crop export. Build, targeted lint, all 32 harness checks, and both browser UI checks passed.
- [x] Replace percentage approximations in paper size and aspect ratio presets with actual page dimensions. The build, targeted lint, 33 harness checks, and both UI checks passed.

## Integrated repair pass

- [x] Make form types and options stable after bundling and reject invalid field updates.
- [x] Read and save actual PDF metadata, clear editable fields, and preserve dates by default.
- [x] Apply rotation relative to the existing angle and stamp header/footer settings and variables into the selected pages.
- [x] Package the OCR worker and engine, read recognition blocks, and place searchable text in rotated and cropped PDF coordinates.
- [x] Preserve unselected grayscale pages as PDF pages and disclose rasterization on selected pages.
- [x] Base poster tiling on the printable area, overlap, and orientation, and use the same layout in the preview.
- [x] Validate document and page inputs, remove unused merge and text extraction controls, and return actual outputs.
- [x] Validate PDF-to-image ranges and filenames, implement image Fill clipping and text decoding, and expose local downloads.
- [x] Parse uploads and persist real Editor page changes, with browser evidence from the downloaded PDF.
- [x] Make Home upload primary, expose job status, simplify catalog filtering, and align Help with supported tools.
- [x] Run the final production build, lint, and browser suite across the combined repairs.

## Supported scope

The original 24 ready tools process files in the browser. The remaining catalog work is tracked below. Searchable PDF export supports the Latin-script languages listed in the tool. Other scripts can use OCR Text Recognition for text export. OCR language data may require internet access on first use. Rebuilding pages (for example, merge, page organization, or selected grayscale conversion) can omit document-level features such as bookmarks and interactive forms.

## Final verification

- [x] 35 browser harness checks passed, including representative coverage of all 24 ready tools and negative cases.
- [x] Six browser UI checks passed: Split/download, Advanced Extraction, Editor/page edits/download, mobile Home/catalog, grayscale/download, and PNG range export.
- [x] Project lint passed with the generated dev-dist directory excluded. Browser runner syntax check passed.
- [x] Verify the normal production build with PWA generation.

Browser coverage uses Microsoft Edge and representative fixtures. It does not enumerate every option combination, document structure, or browser.

## Complete the planned catalog

- [x] Verify annotation removal and preservation of interactive form fields.
- [x] Verify reviewed blank-page removal and preservation of nonblank pages.
- [x] Verify batch operations on mixed valid and invalid inputs.
- [x] Verify local project snapshot save and restore without replacing open PDFs.
- [x] Add Encrypt PDF with actual AES-256 protection.
- [x] Add Decrypt PDF with validation of the supplied password.
- [x] Add owner-authorized Security Permissions editing and verify permission flags.

The security tools use @soulehshaikh99/qpdf-wasm@0.4.1 in a dedicated browser worker. Verified AES-256, wrong-password rejection, preserved text and interactive form values after decryption, and owner-only permission changes.

Catalog verification: all 31 catalog tools are available. The complete browser run passed 38 harness checks and nine UI flows, including the security round trip through the tool screens.

- [x] Standard production build and PWA generation passed after all catalog additions.
- [x] Final project lint passed with generated dev-dist excluded.

The npm runtime audit reported seven findings in existing dependencies and none against the added qpdf WASM package.
