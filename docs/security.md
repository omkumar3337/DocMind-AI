# DocuMind AI — Database & Storage Security Architecture

> **Scope:** Phase 2 tenant isolation, Row Level Security (RLS) threat model, nested ownership enforcement, and private Supabase Storage rules.  
> **Honest Disclosure:** As stated in [SECURITY.md](../SECURITY.md) and [PRIVACY.md](../PRIVACY.md), DocuMind AI is a zero-cost MVP/portfolio application and does **not** hold SOC 2, ISO 27001, or HIPAA certifications. Users should not upload regulated, classified, or highly sensitive documents.

---

## 1. Security Boundaries

| Trust Zone | Exposed Keys / Credentials | Allowed Capabilities |
| :--- | :--- | :--- |
| **Browser (`apps/web`)** | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (public) | User authentication (`supabase.auth`), reading/updating own `profiles.full_name`, CRUD on own `documents`/`document_chunks`/`conversations`/`messages`, reading own `usage_records`, and managing own files in private `documents` bucket. |
| **Supabase Auth + Postgres RLS** | User JWT (`auth.uid()`, `authenticated` role) | Evaluates every query against RLS policies, table/column grants, `CHECK` constraints, and `BEFORE UPDATE` immutability triggers. |
| **Backend Worker (`apps/worker`, Phase 3+)** | `SUPABASE_SERVICE_ROLE_KEY` (secret via `wrangler secret put` / `.dev.vars`) | Server-only operations such as inserting authoritative `usage_records` and running quota-checked Cloudflare Workers AI calls. **Never** shipped to `apps/web` or `VITE_*` variables. |

---

## 2. Threat Model & Mitigations

| Threat | Attack Vector | Mitigation Implemented |
| :--- | :--- | :--- |
| **Cross-tenant data read/write** | Authenticated User A queries or mutates User B's rows by guessing UUIDs via PostgREST. | RLS enabled on all 6 `public` tables; all policies require `auth.uid() = user_id` (or `auth.uid() = id` on `profiles`) scoped `TO authenticated`. |
| **Anonymous (`anon`) data access** | Unauthenticated caller queries `public.*` tables using the public `VITE_SUPABASE_ANON_KEY`. | `REVOKE ALL ON TABLE ... FROM PUBLIC, anon, authenticated;` plus policies restricted strictly `TO authenticated` ensure `anon` has zero table access. |
| **Nested parent-reference spoofing** | Attacker inserts a `document_chunks` row with their own `user_id` (`auth.uid()`) but points `document_id` at User B's document UUID (or inserts a `messages` row into User B's `conversation_id`, or attaches a `conversations` row to User B's `document_id`). | `document_chunks`, `conversations`, and `messages` RLS policies enforce `EXISTS (...)` ownership checks against the parent table (`documents` or `conversations`) in both `USING` and `WITH CHECK`. |
| **Ownership hijacking on `UPDATE`** | Attacker updates one of their own rows to change `user_id`, `id`, `created_at`, `document_chunks.document_id`, or `messages.conversation_id`. | `BEFORE UPDATE` triggers (`prevent_ownership_tampering()` and `prevent_profile_immutable_tampering()`) reject any mutation to immutable identifiers with SQLSTATE `42501`. |
| **Profile privilege / email tampering** | Client calls `.insert()`, `.delete()`, or `.update({ id, email, created_at })` on `public.profiles`. | Direct `INSERT`/`DELETE` on `profiles` are revoked from `anon` and `authenticated` (provisioned only by `handle_new_user()` on `auth.users`). `UPDATE` is granted only on `(full_name, updated_at)`, backed by `trg_profiles_prevent_tampering`. |
| **Client-side quota manipulation** | Attacker deletes or falsifies `usage_records` via browser console to bypass daily free-beta limits. | `INSERT`, `UPDATE`, and `DELETE` on `usage_records` are revoked from `anon` and `authenticated`, and no write RLS policies exist. Only `SELECT` (`auth.uid() = user_id`) is permitted to clients; writes require `service_role`. |
| **Storage path traversal & public leaks** | User guesses another user's file URL, uploads executable/HTML payloads, or writes to another user's prefix in `storage.objects`. | `documents` bucket is private (`public = false`), limited to `26214400` bytes (`25 MiB`) and `application/pdf` MIME type. Storage policies enforce `bucket_id = 'documents'`, `(storage.foldername(name))[1] = auth.uid()::text`, strict 2-folder / 3-segment depth (`{user_id}/{document_id}/{filename}`), and reject `.` / `..` segments, backslashes (`\`), and empty/whitespace segments. |
| **`SECURITY DEFINER` search-path hijack** | Malicious object shadowed in `public` or caller's `search_path` executed by a privileged trigger. | `handle_new_user()`, `set_updated_at()`, and tampering triggers set `SET search_path = ''` and reference `public.*` explicitly. `EXECUTE` on `handle_new_user()` is revoked from `PUBLIC, anon, authenticated`. |

---

## 3. Privilege & RLS Matrix

| Table / Resource | `anon` | `authenticated` | `service_role` |
| :--- | :--- | :--- | :--- |
| `public.profiles` | None | `SELECT`, `UPDATE (full_name, updated_at)` where `auth.uid() = id` | Full (`BYPASSRLS`) |
| `public.documents` | None | `SELECT, INSERT, UPDATE, DELETE` where `auth.uid() = user_id` | Full (`BYPASSRLS`) |
| `public.document_chunks` | None | `SELECT, INSERT, UPDATE, DELETE` where `auth.uid() = user_id` **and** parent `documents.user_id = auth.uid()` | Full (`BYPASSRLS`) |
| `public.conversations` | None | `SELECT, INSERT, UPDATE, DELETE` where `auth.uid() = user_id` **and** (`document_id IS NULL` or parent `documents.user_id = auth.uid()`) | Full (`BYPASSRLS`) |
| `public.messages` | None | `SELECT, INSERT, UPDATE, DELETE` where `auth.uid() = user_id` **and** parent `conversations.user_id = auth.uid()` | Full (`BYPASSRLS`) |
| `public.usage_records` | None | `SELECT` only where `auth.uid() = user_id` (no client writes) | Full (`BYPASSRLS`) |
| `storage.objects` (`documents` bucket) | None | `SELECT, INSERT, UPDATE, DELETE` where `bucket_id = 'documents'`, folder `[1] = auth.uid()::text`, strict 2-folder / 3-segment depth, no traversal/backslashes | Full (`BYPASSRLS`) |

---

## 4. Nested Ownership Enforcement

Denormalized `user_id` columns on child tables (`document_chunks`, `conversations`, `messages`) make top-level RLS filters fast, **but `user_id` alone is not sufficient**: without checking the parent foreign key, a malicious client could set `user_id = auth.uid()` and attach a child record to another user's `document_id` or `conversation_id`.

To close that gap, [202612170002_rls_policies.sql](../supabase/migrations/202612170002_rls_policies.sql) combines `auth.uid() = user_id` with parent-table `EXISTS` predicates on **all** operations (`SELECT`, `INSERT`, `UPDATE`, `DELETE`):

- **`document_chunks`:** Requires `EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_chunks.document_id AND d.user_id = auth.uid())`.
- **`conversations`:** Requires `document_id IS NULL OR EXISTS (SELECT 1 FROM public.documents d WHERE d.id = conversations.document_id AND d.user_id = auth.uid())`.
- **`messages`:** Requires `EXISTS (SELECT 1 FROM public.conversations c WHERE c.id = messages.conversation_id AND c.user_id = auth.uid())`.

Combined with the `BEFORE UPDATE` triggers in [202612170001_initial_schema.sql](../supabase/migrations/202612170001_initial_schema.sql), parent foreign keys (`document_chunks.document_id`, `messages.conversation_id`) and `user_id` cannot be reassigned after creation.

---

## 5. Private Storage Path Structure

The `documents` bucket configured in [202612170003_storage_documents_bucket.sql](../supabase/migrations/202612170003_storage_documents_bucket.sql) enforces:

- **Visibility:** `public = false` (files are never publicly readable; access requires authenticated RLS checks or short-lived signed URLs).
- **Object Size Limit:** `26214400` bytes (**25 MiB**), matching client-side PDF upload validation and preserving Supabase Free's `1 GB` total storage pool.
- **MIME Allowlist:** `ARRAY['application/pdf']`. (Client uploads additionally verify the `%PDF-` 5-byte magic header before uploading.)
- **Canonical Object Path:**

```text
{user_id}/{document_id}/{filename}
```

Example: `550e8400-e29b-41d4-a716-446655440000/9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d/contract.pdf`

Because `storage.foldername(name)` returns the array of folder segments excluding the filename, the Storage RLS policies enforce:
1. `(storage.foldername(name))[1] = auth.uid()::text` — first folder must strictly match the authenticated user's UUID (preventing cross-tenant access and leading-slash tricks).
2. `array_length(storage.foldername(name), 1) = 2` and `array_length(string_to_array(name, '/'), 1) = 3` — locks strictly to `{user_id}/{document_id}/{filename}` with no deeper nesting or missing segments.
3. `strpos(name, '\') = 0`, `name !~ '(^|/)\.\.?(/|$)'`, `(storage.foldername(name))[2] NOT IN ('.', '..')`, `(string_to_array(name, '/'))[3] NOT IN ('.', '..')`, and `char_length(trim(...)) > 0` on both `{document_id}` and `{filename}` — prevents `.`/`..` path traversal, backslash tricks, and empty/whitespace segments.

---

## 6. Verifying RLS Isolation

You can verify tenant isolation directly in the Supabase SQL Editor inside a rolled-back transaction (no test data left behind):

```sql
BEGIN;

-- Simulate two distinct authenticated users via Supabase JWT claims
SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}',
  true
);

-- Should return 0 rows belonging to any other user
SELECT count(*) FROM public.documents;

-- Attempting to insert into usage_records as authenticated must fail with 42501
-- INSERT INTO public.usage_records (user_id, action_type, quantity)
-- VALUES ('11111111-1111-1111-1111-111111111111', 'ai_chat', 1);

ROLLBACK;
```

---

## 7. Operational & Future-Phase Notes

- **Untrusted Document Content (Phase 3–4):** Text stored in `documents.extracted_text` and `document_chunks.content` comes from user-uploaded PDFs and must be treated as untrusted input. Render safely as text in React (no `dangerouslySetInnerHTML`) and wrap inside explicit prompt delimiters when passed to Cloudflare Workers AI.
- **Supabase Free 7-Day Pause:** Inactive free-tier projects auto-pause after 7 days of low DB activity. Data and RLS rules remain intact on disk and resume via the Supabase Dashboard within the retention window.
- **Environment Hygiene:** Keep `.env.local` and `.dev.vars` out of Git (see `.gitignore` and `.env.example`). Rotate keys immediately in **Project Settings -> API** if a privileged credential is ever exposed.
