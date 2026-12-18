# apps/worker (`@documind/worker`)

Cloudflare Worker API for **DocuMind AI** (Phase 4 — Workers AI, `pgvector` RAG & Free-Tier Quota Enforcement).

## Endpoints

- `GET /api/health` — Service health and active Workers AI model IDs.
- `GET /api/usage` — Live daily Neuron consumption and remaining Free-Beta budget (`10,000` Neurons/day, resets 00:00 UTC).
- `POST /api/documents/:id/embed` — Generates `384`-dim embeddings via `@cf/baai/bge-small-en-v1.5` for unembedded chunks.
- `POST /api/documents/:id/summarize` — Returns cached `documents.summary` (`0` Neurons) or summarizes with `@cf/meta/llama-3.1-8b-instruct-fast`.
- `POST /api/documents/:id/extract` — Extracts structured JSON fields (`documentType`, `dates`, `monetaryAmounts`, `keyEntities`, `actionItems`) using `@cf/meta/llama-3.3-70b-instruct-fp8-fast` JSON Mode.
- `POST /api/chat` — Embeds question, runs `match_document_chunks` (`pgvector`) with lexical fallback, calls Workers AI with strict inline citation rules, persists `conversations`/`messages`, and records Neuron usage.

## Local Development

1. Copy `.dev.vars.example` to `apps/worker/.dev.vars` and fill in `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.
2. Ensure migration `supabase/migrations/202612180002_pgvector_embeddings.sql` has been applied to your Supabase database.
3. Run:

```bash
npm run dev --workspace=apps/worker
```

Note: Cloudflare Workers AI (`[ai]` binding in `wrangler.toml`) runs against your Cloudflare account (`wrangler login`). Unit tests run fully offline via `npm run test --workspace=apps/worker`.
