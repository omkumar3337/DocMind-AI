# DocuMind AI — Database Schema & Migration Guide

> **Scope:** PostgreSQL schema, indexes, triggers, private Storage bucket configuration, Phase 3 document/chunk persistence & quota semantics, and migration runbook for **DocuMind AI** on Supabase Free (`500 MB` Postgres, `1 GB` Storage).

---

## 1. Migration Files

All schema changes are versioned under `supabase/migrations/` and must be applied in strict timestamp order:

| Order | Migration File | Purpose |
| :--- | :--- | :--- |
| 1 | [202612170001_initial_schema.sql](../supabase/migrations/202612170001_initial_schema.sql) | Enables `pgcrypto`, creates 6 `public` tables, constraints, indexes, `set_updated_at()`, `handle_new_user()`, and ownership tampering triggers. |
| 2 | [202612170002_rls_policies.sql](../supabase/migrations/202612170002_rls_policies.sql) | Enables Row Level Security on all 6 tables, revokes default `PUBLIC`/`anon`/`authenticated` excess grants, and applies tenant + nested-ownership policies. |
| 3 | [202612170003_storage_documents_bucket.sql](../supabase/migrations/202612170003_storage_documents_bucket.sql) | Provisions private `documents` Storage bucket (`25 MiB` limit, PDF-only) and `storage.objects` per-user path policies. |
| 4 | [202612180001_fix_ownership_tampering_trigger.sql](../supabase/migrations/202612180001_fix_ownership_tampering_trigger.sql) | Splits `document_chunks.document_id` and `messages.conversation_id` immutability checks out of `prevent_ownership_tampering()` into table-specific triggers so `documents`/`conversations` updates succeed cleanly. |
| 5 | [202612180002_pgvector_embeddings.sql](../supabase/migrations/202612180002_pgvector_embeddings.sql) | Enables `pgvector`, adds `document_chunks.embedding vector(384)` + HNSW index, adds `'ai_embed'` usage action, and creates tenant-scoped `match_document_chunks` RPC. |
| 6 | [202612180003_grant_service_role.sql](../supabase/migrations/202612180003_grant_service_role.sql) | Grants explicit table/sequence privileges on `public.*` to `service_role` after the Phase 2 `REVOKE ALL ... FROM PUBLIC` hardening. |

---

## 2. Entity-Relationship Model

```mermaid
erDiagram
    AUTH_USERS ||--|| PROFILES : "1:1 via id (ON DELETE CASCADE)"
    AUTH_USERS ||--o{ DOCUMENTS : "owns via user_id"
    AUTH_USERS ||--o{ CONVERSATIONS : "owns via user_id"
    AUTH_USERS ||--o{ USAGE_RECORDS : "billed/tracked via user_id"
    DOCUMENTS ||--o{ DOCUMENT_CHUNKS : "contains (ON DELETE CASCADE)"
    DOCUMENTS o|--o{ CONVERSATIONS : "optional scope (ON DELETE CASCADE)"
    CONVERSATIONS ||--o{ MESSAGES : "contains (ON DELETE CASCADE)"

    PROFILES {
        uuid id PK,FK
        text full_name
        text email
        timestamptz created_at
        timestamptz updated_at
    }

    DOCUMENTS {
        uuid id PK
        uuid user_id FK
        text name
        text mime_type
        bigint size_bytes
        int page_count
        text storage_path UK
        text extracted_text
        text summary
        text processing_status
        timestamptz created_at
        timestamptz updated_at
    }

    DOCUMENT_CHUNKS {
        uuid id PK
        uuid document_id FK
        uuid user_id FK
        int page_number
        int chunk_index
        text content
        timestamptz created_at
    }

    CONVERSATIONS {
        uuid id PK
        uuid user_id FK
        uuid document_id FK
        text title
        timestamptz created_at
        timestamptz updated_at
    }

    MESSAGES {
        uuid id PK
        uuid conversation_id FK
        uuid user_id FK
        text role
        text content
        jsonb sources
        timestamptz created_at
    }

    USAGE_RECORDS {
        uuid id PK
        uuid user_id FK
        text action_type
        int quantity
        timestamptz created_at
    }
```

### Cascading Delete Behavior & Secure Deletion Flow

Deleting a user from `auth.users` cascades cleanly across `profiles`, `documents` (and in turn `document_chunks` and document-scoped `conversations`), `conversations` (and in turn `messages`), and `usage_records`. Deleting a single `documents` row cascades to its `document_chunks` and any `conversations` (and their `messages`) scoped to that `document_id`.

Because PostgreSQL `ON DELETE CASCADE` on `public.documents` does not delete binary objects in `storage.objects`, `deleteUserDocument(documentId, storagePath)` in [apps/web/src/lib/documents-service.ts](../apps/web/src/lib/documents-service.ts) removes the private Storage object (`{user_id}/{document_id}/{filename}` in the `documents` bucket) first and then deletes the `public.documents` row (triggering the DB cascade). During cancelled uploads (`AbortSignal`), `uploadAndProcessDocument` similarly cleans up any already-uploaded Storage object and partially inserted `documents` row.

---

## 3. Table Specifications

### 3.1 `public.profiles`

Minimal profile record provisioned automatically when a user signs up in `auth.users`. Keeps PII minimal (no roles, billing fields, or unnecessary attributes).

| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE` | Matches `auth.users.id`; immutable. |
| `full_name` | `text` | `NOT NULL DEFAULT ''` | Editable by the authenticated owner (`SettingsPage`). |
| `email` | `text` | `NOT NULL` | Populated from `auth.users.email`; protected from client modification. |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Immutable. |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Auto-updated via `trg_profiles_set_updated_at`. |

### 3.2 `public.documents`

Tracks PDF metadata, storage location, extracted text, cached AI summary, and pipeline state.

| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | Immutable. |
| `user_id` | `uuid` | `NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE` | Owner ID; immutable. |
| `name` | `text` | `NOT NULL CHECK (char_length(trim(name)) > 0)` | Display/file name; rejects blank strings. |
| `mime_type` | `text` | `NOT NULL CHECK (mime_type = 'application/pdf')` | Enforces PDF-only uploads at the schema layer. |
| `size_bytes` | `bigint` | `NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 52428800)` | Non-empty up to 50 MiB (`52,428,800` B, Supabase Free max object ceiling). Storage bucket and Phase 3 client validation (`validatePdfFile` / `MAX_FILE_SIZE_BYTES`) enforce a stricter `25 MiB` (`26,214,400` B) cap. |
| `page_count` | `integer` | `NOT NULL DEFAULT 0 CHECK (page_count >= 0)` | Populated from PDF.js extraction (`1..150` pages enforced in `extractPdfPages` via `MAX_PDF_PAGES`). |
| `storage_path` | `text` | `NOT NULL UNIQUE CHECK (char_length(trim(storage_path)) > 0)` | Canonical object key `{user_id}/{document_id}/{filename}` built by `buildDocumentStoragePath` and enforced by `storage.objects` RLS. |
| `extracted_text` | `text` | `NULL` | Full extracted text joined across non-empty pages (populated in Phase 3 after PDF.js / optional OCR). |
| `summary` | `text` | `NULL` | Cached AI summary to avoid re-burning daily Neurons (populated in Phase 4+ by Cloudflare Workers AI). |
| `processing_status` | `text` | `NOT NULL DEFAULT 'queued' CHECK (processing_status IN ('queued', 'processing', 'ready', 'error'))` | Matches `DocumentProcessingStatus` (`processing` during chunk batch insert, `ready` once chunks succeed, `error` on failure). |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Immutable. |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Auto-updated via `trg_documents_set_updated_at`. |

### 3.3 `public.document_chunks`

Stores strict page-bounded text segments generated by `chunkExtractedPages` ([apps/web/src/lib/chunker.ts](../apps/web/src/lib/chunker.ts)) and inserted in batches of 100 rows by `uploadAndProcessDocument`. Empty pages are skipped and adjacent pages are never merged into a single chunk, enabling accurate page-level citations and future `pgvector` retrieval.

| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | Immutable. |
| `document_id` | `uuid` | `NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE` | Parent document; immutable after insert. |
| `user_id` | `uuid` | `NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE` | Denormalized owner for fast RLS + index filtering; immutable. |
| `page_number` | `integer` | `NOT NULL CHECK (page_number >= 1)` | 1-based PDF page reference for citations. |
| `chunk_index` | `integer` | `NOT NULL CHECK (chunk_index >= 0)` | 0-based ordering within the document; `UNIQUE (document_id, chunk_index)`. |
| `content` | `text` | `NOT NULL CHECK (char_length(content) > 0)` | Non-empty chunk text. |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Immutable. |

### 3.4 `public.conversations`

Groups chat turns either for a specific document (`document_id` set) or across the user's workspace (`document_id IS NULL`).

| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | Immutable. |
| `user_id` | `uuid` | `NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE` | Owner ID; immutable. |
| `document_id` | `uuid` | `NULL REFERENCES public.documents(id) ON DELETE CASCADE` | Optional document scope; validated by RLS when non-null. |
| `title` | `text` | `NOT NULL DEFAULT 'New conversation' CHECK (char_length(trim(title)) > 0)` | Thread title. |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Immutable. |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Auto-updated via `trg_conversations_set_updated_at`. |

### 3.5 `public.messages`

Individual chat messages inside a conversation, with structured citation payloads in `sources`.

| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | Immutable. |
| `conversation_id` | `uuid` | `NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE` | Parent thread; immutable after insert. |
| `user_id` | `uuid` | `NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE` | Owner ID; immutable. |
| `role` | `text` | `NOT NULL CHECK (role IN ('user', 'assistant', 'system'))` | Matches `ChatRole`. |
| `content` | `text` | `NOT NULL CHECK (char_length(content) > 0)` | Non-empty message text. |
| `sources` | `jsonb` | `NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(sources) = 'array')` | JSON array of citation objects (`document_id`, `page_number`, `chunk_index`, excerpt). |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Immutable. |

### 3.6 `public.usage_records`

Append-only telemetry table written exclusively by trusted backend logic (`service_role`) to track free-beta usage and enforce daily limits.

| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | Primary key. |
| `user_id` | `uuid` | `NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` | Account charged for the action. |
| `action_type` | `text` | `NOT NULL CHECK (action_type IN ('document_upload', 'ai_summary', 'ai_chat', 'ai_extract', 'ocr_page', 'processing_failure'))` | Enumerated usage event type. |
| `quantity` | `integer` | `NOT NULL CHECK (quantity > 0)` | Positive count (requests, pages, or Neuron units). |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | UTC timestamp used for `00:00 UTC` daily quota windows. |

---

## 4. Indexes & Query Patterns

| Index Name | Table & Columns | Primary Query Pattern |
| :--- | :--- | :--- |
| `idx_documents_user_created_at` | `documents (user_id, created_at DESC)` | Dashboard & library recent-first document list. |
| `idx_documents_user_status` | `documents (user_id, processing_status)` | Status filter pills (`queued`, `processing`, `ready`, `error`). |
| `idx_documents_user_name` | `documents (user_id, name)` | Alphabetical sorting / lookup per user. |
| `idx_document_chunks_doc_page_chunk` | `document_chunks (document_id, page_number, chunk_index)` | Sequential page/chunk loading in Document Workspace. |
| `idx_document_chunks_user_id` | `document_chunks (user_id)` | User FK deletes and RLS owner filtering. |
| `idx_conversations_user_updated_at` | `conversations (user_id, updated_at DESC)` | Chat sidebar thread list ordered by recent activity. |
| `idx_conversations_document_id` | `conversations (document_id)` | Document-scoped chat lookup & `ON DELETE CASCADE` on `documents`. |
| `idx_messages_conversation_created_at` | `messages (conversation_id, created_at ASC)` | Chronological message rendering inside a thread. |
| `idx_messages_user_id` | `messages (user_id)` | User FK deletes and RLS owner filtering. |
| `idx_usage_records_user_created_at` | `usage_records (user_id, created_at DESC)` | User quota dashboard summaries by time window. |
| `idx_usage_records_user_action_created_at` | `usage_records (user_id, action_type, created_at DESC)` | Per-action quota aggregation (`ai_chat`, `ai_summary`, etc.). |

*(Note: `documents.storage_path` and `document_chunks (document_id, chunk_index)` also have automatic B-tree unique indexes backing their `UNIQUE` constraints.)*

---

## 5. Functions & Triggers

All trigger functions explicitly set `SET search_path = ''` and use fully qualified `public.*` table references to eliminate search-path hijacking risks:

1. **`public.set_updated_at()`** (`BEFORE UPDATE` on `profiles`, `documents`, `conversations`): refreshes `NEW.updated_at = now()`.
2. **`public.handle_new_user()`** (`AFTER INSERT` on `auth.users`, `SECURITY DEFINER`, execute revoked from `PUBLIC`, `anon`, `authenticated`): inserts `(NEW.id, COALESCE(trim(NEW.raw_user_meta_data ->> 'full_name'), ''), COALESCE(NEW.email, ''))` into `public.profiles` with `ON CONFLICT (id) DO NOTHING`.
3. **`public.prevent_profile_immutable_tampering()`** (`BEFORE UPDATE` on `profiles`): blocks changes to `id` and `created_at` unconditionally, and blocks changes to `email` when `current_user IN ('anon', 'authenticated')` (SQLSTATE `42501`).
4. **`public.prevent_ownership_tampering()`** (`BEFORE UPDATE` on `documents`, `document_chunks`, `conversations`, `messages`): blocks changes to `id`, `user_id`, and `created_at`, plus `document_id` on `document_chunks` and `conversation_id` on `messages` (SQLSTATE `42501`).

---

## 6. How to Run Migrations

### Option A: Supabase Dashboard SQL Editor (Recommended for Free-Tier / No Docker Setup)

This requires zero local Docker containers and works directly on modest hardware:

1. Open your Supabase project dashboard and navigate to **SQL Editor** -> **New query**.
2. Open [supabase/migrations/202612170001_initial_schema.sql](../supabase/migrations/202612170001_initial_schema.sql), paste its full contents, and click **Run**. Verify it completes with no errors.
3. Open **New query**, paste [supabase/migrations/202612170002_rls_policies.sql](../supabase/migrations/202612170002_rls_policies.sql), and click **Run**.
4. Open **New query**, paste [supabase/migrations/202612170003_storage_documents_bucket.sql](../supabase/migrations/202612170003_storage_documents_bucket.sql), and click **Run**.

### Option B: Supabase CLI (Remote Push — No Local Docker Required)

If you use the Supabase CLI against your hosted Supabase Free project:

1. Install or run the Supabase CLI (e.g., `npx supabase --version`).
2. Authenticate and link to your remote project:
   ```bash
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   ```
3. Preview and push all migrations in `supabase/migrations/`:
   ```bash
   npx supabase db push --dry-run
   npx supabase db push
   ```
4. Verify applied migration history:
   ```bash
   npx supabase migration list
   ```

*(Avoid `supabase start` on low-RAM / HDD machines unless Docker is explicitly required, as local Supabase containers consume significant RAM and disk I/O.)*

---

## 7. Post-Migration Verification Queries

Run these read-only checks in the **SQL Editor** after applying all three migrations:

```sql
-- 1. Confirm all 6 tables exist and have RLS enabled
SELECT schemaname, tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN (
    'profiles',
    'documents',
    'document_chunks',
    'conversations',
    'messages',
    'usage_records'
  )
ORDER BY tablename;

-- 2. Inspect active RLS policies across public and storage.objects
SELECT schemaname, tablename, policyname, cmd, roles
FROM pg_policies
WHERE (schemaname = 'public')
   OR (schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'documents_storage_%')
ORDER BY schemaname, tablename, policyname;

-- 3. Confirm private documents bucket settings
SELECT id, name, public, file_size_limit, allowed_mime_types
FROM storage.buckets
WHERE id = 'documents';
```

---

## 8. Phase 3 Storage, Signed URLs & Free Beta Quotas

- **Private Storage Bucket & Path Invariant:** The `documents` bucket is private (`public = false`, `file_size_limit = 26214400` / 25 MiB, `allowed_mime_types = ['application/pdf']`). `buildDocumentStoragePath(userId, documentId, filename)` in [apps/web/src/lib/storage.ts](../apps/web/src/lib/storage.ts) sanitizes filenames and produces `{user_id}/{document_id}/{filename}`, matching the 3-segment `storage.objects` RLS policies (`auth.uid()::text = (storage.foldername(name))[1]`).
- **Short-Lived Signed URLs:** `createSignedDocumentUrl(storagePath, expiresInSeconds = 300)` issues a 5-minute signed URL for on-demand PDF preview or download without making the bucket public.
- **Configurable Free Beta Limits (`FREE_BETA_LIMITS`):** Defined in [apps/web/src/types/documents.ts](../apps/web/src/types/documents.ts) and enforced before upload in `getUserDocumentUsage` / `uploadAndProcessDocument` (overridable via `limits?: FreeBetaLimits`):
  - `MAX_FILE_SIZE_BYTES`: `25 MiB` (`26,214,400` bytes)
  - `MAX_PDF_PAGES`: `150` pages (`1..150`)
  - `MAX_DOCUMENTS_PER_USER`: `20` documents
  - `MAX_USER_STORAGE_BYTES`: `100 MiB` (`104,857,600` bytes) per user (within the shared 1 GB Supabase Free pool)
