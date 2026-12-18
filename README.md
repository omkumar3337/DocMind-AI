# DocuMind AI

A lightweight, dark-themed AI document intelligence workspace built as an npm workspaces monorepo designed to run smoothly on modest hardware and zero-cost cloud free tiers.

> **Current Stage:** **Phase 4 — Cloudflare Worker API & Workers AI (Implemented)**  
> Authentication, PostgreSQL + RLS + `pgvector` schema, private Supabase Storage, browser-side PDF.js Web Worker text extraction, lazy-loaded `tesseract.js` OCR, page-bounded chunking, and the Cloudflare Worker AI API (`apps/worker`) for embeddings (`bge-small-en-v1.5`), summarization, structured JSON extraction, and grounded multi-document RAG chat are implemented.

## Stack

- **Monorepo:** npm workspaces (`apps/*`, `packages/*`)
- **Frontend (`apps/web`):** React 19, TypeScript, Vite, Tailwind CSS, React Router, Lucide Icons, `@supabase/supabase-js`, `pdfjs-dist` (Web Worker extraction), lazy-loaded `tesseract.js` (optional scanned-PDF OCR), Vitest + Testing Library
- **Data, Auth & Storage (`supabase`):** Supabase Auth, PostgreSQL + RLS migrations, private `documents` Storage bucket (`{user_id}/{document_id}/{filename}`)
- **Backend (`apps/worker`):** Cloudflare Workers + Workers AI (`@cf/meta/llama-3.1-8b-instruct-fast`, `@cf/meta/llama-3.2-1b-instruct`, `@cf/meta/llama-3.3-70b-instruct-fp8-fast`, `@cf/baai/bge-small-en-v1.5`)
- **Shared (`packages/shared`):** `@documind/shared` AI contracts, model IDs, and Neuron estimators

## Folder Structure

```text
DocMind AI/
├── apps/
│   ├── web/                  # React + Vite + Tailwind PWA frontend
│   │   ├── public/           # PWA manifest & SVG favicon
│   │   └── src/
│   │       ├── components/   # Reusable UI primitives, auth guards & layouts
│   │       ├── contexts/     # AuthContext (Supabase session & profile state)
│   │       ├── lib/          # Supabase client, PDF validation/extraction/OCR, chunker & documents service
│   │       ├── pages/        # Lazy-loaded public, auth & workspace pages
│   │       ├── test/         # Vitest setup, unit tests & optional RLS test suite
│   │       └── types/        # TypeScript domain types
│   └── worker/               # Cloudflare Worker API (Phase 4+)
├── packages/
│   └── shared/               # @documind/shared types & validators
├── supabase/
│   └── migrations/           # SQL schema, RLS policies & private storage bucket
├── docs/                     # Architecture, auth, database, security & free-tier docs
├── .env.example              # Template env vars (placeholders only)
├── package.json              # Root workspace scripts
├── PRIVACY.md
└── SECURITY.md
```

## Getting Started

### Prerequisites

- **Node.js** >= 20 (tested on Node v24.21.0)
- **npm** >= 10 (tested on npm 12.2.0)
- A free **Supabase** project for authentication, Postgres database, and private Storage features

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` into `apps/web/.env.local` (never commit `.env.local`) and fill in your Supabase project URL and **anon** key:

```bash
VITE_SUPABASE_URL="https://your-project-ref.supabase.co"
VITE_SUPABASE_ANON_KEY="your-supabase-anon-key"
VITE_API_BASE_URL="http://localhost:8787"
```

### 3. Apply Migrations & Configure Supabase Auth

1. Run the SQL migrations in `supabase/migrations/` in order (`202612170001` → `202612170002` → `202612170003` → `202612180001` → `202612180002` → `202612180003`) via the Supabase SQL Editor or CLI (see [docs/database.md](./docs/database.md)).
2. Configure **Authentication → URL Configuration** in the Supabase Dashboard (Site URL `http://127.0.0.1:5173`, Redirect URLs including `/dashboard` and `/reset-password`).
3. See [docs/authentication.md](./docs/authentication.md) and [docs/security.md](./docs/security.md) for full setup and security details.

### 4. Run Development Server

```bash
npm run dev
```

The Vite dev server binds to `http://127.0.0.1:5173`.

### 5. Typecheck, Test & Production Build

```bash
npm run typecheck
npm run test
npm run build
```

Optional live Supabase RLS integration tests (requires `SUPABASE_TEST_*` and `TEST_USER_*` env vars):

```bash
npm run test:rls
```

### Preview Production Build

```bash
npm run preview
```

## License

MIT — see [LICENSE](./LICENSE).
