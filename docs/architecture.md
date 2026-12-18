# DocuMind AI — System Architecture

> **Current Stage:** **Phase 4 — Cloudflare Worker API & Workers AI (Implemented)**  
> **Design Target:** Responsive AI document intelligence workspace engineered for modest hardware (`8 GB` RAM) and zero-cost cloud free tiers (Supabase Free + Cloudflare Workers Free).

---

## 1. High-Level Architecture

```mermaid
flowchart LR
    U[Browser PWA<br/>apps/web · React 19 + Vite] -->|Supabase Auth & PostgREST<br/>RLS-scoped JWT| SB[(Supabase PostgreSQL<br/>profiles, documents,<br/>document_chunks, usage_records)]
    U -->|Private Binary Upload &<br/>Short-Lived Signed URLs| ST[(Supabase Storage<br/>private bucket: documents)]
    U -->|Web Worker Text Extraction| PDFJS[pdfjs-dist<br/>pdf.worker.min.mjs]
    U -.->|Lazy Dynamic Import<br/>Only When Scanned + Enabled| OCR[tesseract.js<br/>Bounded Canvas <= 2048px]
    U -.->|Authenticated Bearer JWT<br/>CORS Allowlisted| WK[Cloudflare Worker<br/>apps/worker]
    WK -->|Service-Role RPC & Usage<br/>pgvector match_document_chunks| SB
    WK -->|env.AI.run<br/>bge-small / llama-3.1-8b-fast| WAI[Workers AI<br/>10,000 Neurons/day]
```

### Core Architectural Principles

1. **Client-Side PDF Processing for Zero Server Compute Cost:** Native PDF text extraction runs inside the browser via `pdfjs-dist` (`pdf.worker.min.mjs?url`) so uploading and indexing PDFs requires zero paid backend containers.
2. **Low-RAM Discipline (`8 GB` Target):**
   - `pdfDoc` and per-page PDF.js caches (`page.cleanup()`, `destroyPdfDocument()`) are released in `finally` blocks.
   - `tesseract.js` is **never** imported in the main bundle; it is loaded dynamically (`await import('tesseract.js')`) inside `runOcrOnPdf` only when a PDF appears scanned and the user explicitly enables Optional OCR.
   - OCR reuses a single `<canvas>` capped at `2048px` on the longest edge and terminates its Tesseract worker in `finally`.
   - `DocumentWorkspacePage` renders only the chunks for the active page, and `DocumentsPage` paginates (`10` rows per page) to keep DOM weight low.
3. **Strict Tenant Isolation & Private Storage:** All database queries and file transfers run through Supabase Auth JWTs, Postgres RLS policies, and the private `documents` Storage bucket.

---

## 2. Monorepo Layout

```text
DocMind AI/
├── apps/
│   ├── web/                          # React 19 + TypeScript + Vite + Tailwind PWA
│   │   └── src/
│   │       ├── components/           # Auth guards, AppShell/PublicLayout, UI primitives
│   │       ├── contexts/             # AuthContext (session, profile, password recovery)
│   │       ├── lib/
│   │       │   ├── supabase.ts       # Singleton Supabase client + config guard
│   │       │   ├── storage.ts        # Safe storage key builder ({user_id}/{document_id}/{filename})
│   │       │   ├── pdf-validation.ts # .pdf, MIME, 25 MiB cap, %PDF- header check
│   │       │   ├── pdf-extractor.ts  # PDF.js Web Worker extractor + AbortSignal + cleanup
│   │       │   ├── pdf-ocr.ts        # Lazy-loaded tesseract.js OCR for scanned PDFs
│   │       │   ├── chunker.ts        # Page-bounded chunking (never merges across pages)
│   │       │   └── documents-service.ts # Upload pipeline, quotas, signed URLs, secure delete
│   │       ├── pages/                # Lazy-loaded public & workspace pages
│   │       ├── test/                 # Vitest unit tests + optional live RLS integration tests
│   │       └── types/                # Domain types (documents.ts, phase1.ts)
│   └── worker/                       # Cloudflare Worker API (Phase 4+)
├── packages/
│   └── shared/                       # Shared contracts (Phase 4+)
├── supabase/
│   └── migrations/                   # Versioned SQL schema, RLS & storage bucket policies
└── docs/                             # Architecture, auth, database, security & free-tier docs
```

---

## 3. Phase 3 Document Processing Pipeline

Every PDF upload executes through `uploadAndProcessDocument` in [apps/web/src/lib/documents-service.ts](../apps/web/src/lib/documents-service.ts) with `AbortSignal` cancellation support and staged progress events (`UploadProgressStage`):

1. **Client Validation (`validatePdfFile` in [pdf-validation.ts](../apps/web/src/lib/pdf-validation.ts)):**
   - Filename ends with `.pdf`.
   - MIME type equals `application/pdf`.
   - File size is non-empty (`> 0` bytes) and `<= 25 MiB` (`MAX_FILE_SIZE_BYTES = 26,214,400`).
   - First `5` bytes match the `%PDF-` magic header (`0x25 0x50 0x44 0x46 0x2d`).
2. **Free Beta Quota Check (`getUserDocumentUsage`):**
   - Queries live `public.documents` and `public.usage_records` for the authenticated user.
   - Enforces configurable `FREE_BETA_LIMITS`:
     - `MAX_DOCUMENTS_PER_USER = 20`
     - `MAX_USER_STORAGE_BYTES = 100 MiB` (`104,857,600` bytes)
     - `MAX_PDF_PAGES = 150`
3. **Web Worker Text Extraction (`extractPdfPages` in [pdf-extractor.ts](../apps/web/src/lib/pdf-extractor.ts)):**
   - Configures `GlobalWorkerOptions.workerSrc` with Vite's `pdfjs-dist/build/pdf.worker.min.mjs?url`.
   - Enforces `MAX_PDF_PAGES` (`150`).
   - Extracts text page-by-page, calling `page.cleanup()` per page and `destroyPdfDocument(pdfDoc)` in `finally`.
   - Marks `isLikelyScanned` when `totalChars < 40` or average chars per page `< 15`.
4. **Optional Lazy-Loaded OCR (`runOcrOnPdf` in [pdf-ocr.ts](../apps/web/src/lib/pdf-ocr.ts)):**
   - Off by default. If a PDF is detected as scanned and `enableOcr` is `false`, upload fails early with an actionable prompt to retry with Optional OCR enabled.
   - When `enableOcr` is `true`, dynamically imports `tesseract.js` (`await import('tesseract.js')`), renders pages needing OCR (`< 15` chars) onto a bounded canvas (`<= 2048px`), merges stronger OCR text per page, and terminates the worker in `finally`.
5. **Page-Bounded Chunking (`chunkExtractedPages` in [chunker.ts](../apps/web/src/lib/chunker.ts)):**
   - Default window `1200` chars with `150` chars overlap on paragraph/line/sentence/word boundaries.
   - Strictly preserves page boundaries (never merges two different `page_number` values into one chunk), skips empty pages, and assigns sequential `chunk_index` starting at `0`.
6. **Private Storage Upload & Postgres Persistence:**
   - Builds sanitized key via `buildDocumentStoragePath(userId, documentId, file.name)` (`{user_id}/{document_id}/{filename}`).
   - Uploads binary PDF to private bucket `documents` (`upsert: false`, `contentType: 'application/pdf'`).
   - Inserts `public.documents` row (`processing_status: 'processing'`), batch-inserts `public.document_chunks` (`100` rows per batch), and promotes `processing_status` to `'ready'`.
   - On `AbortSignal` cancellation, removes any already-uploaded Storage object and deletes any partially created `documents` row.
7. **Short-Lived Signed Previews & Secure Deletion:**
   - `createSignedDocumentUrl(storagePath, 300)` lazily requests a 5-minute signed URL only when the user opens **PDF Preview** in `DocumentWorkspacePage`.
   - `deleteUserDocument(documentId, storagePath)` removes the private Storage object first and then deletes the `public.documents` row (cascading `document_chunks`, `conversations`, and `messages`).

---

## 4. Phase Roadmap

| Phase | Scope | Status |
| :--- | :--- | :--- |
| **Phase 1** | Monorepo, Vite + React 19 + Tailwind CSS, dark-charcoal/mint design system, lazy routes | Complete |
| **Phase 2** | Supabase Auth, PostgreSQL schema, nested RLS policies, private `documents` Storage bucket | Complete |
| **Phase 3** | PDF validation, Web Worker extraction, lazy Tesseract OCR, page-bounded chunking, full library & workspace UI | Complete |
| **Phase 4** | Cloudflare Worker API (`apps/worker`), `pgvector` embeddings (`bge-small-en-v1.5`), Workers AI summarization, structured JSON extraction & grounded RAG chat | Implemented |
