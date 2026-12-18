# DocuMind AI — Phase 2 Authentication Setup

DocuMind AI uses **Supabase Auth** (`@supabase/supabase-js`) for email/password authentication, session persistence, email verification, and password recovery, paired with Row Level Security (RLS) on PostgreSQL tables and private Storage buckets.

## 1. Environment Variables (`apps/web/.env.local`)

Create `apps/web/.env.local` (ignored by Git via `.gitignore`) using the frontend variables from `.env.example`:

```bash
VITE_SUPABASE_URL="https://your-project-ref.supabase.co"
VITE_SUPABASE_ANON_KEY="your-supabase-anon-key"
VITE_API_BASE_URL="http://localhost:8787"
```

> **Security rule:** Never place `SUPABASE_SERVICE_ROLE_KEY` in `apps/web/.env.local` or any `VITE_*` variable. Vite embeds `VITE_*` variables into the public browser bundle.

If `VITE_SUPABASE_URL` or `VITE_SUPABASE_ANON_KEY` is missing or still uses template placeholders, `apps/web/src/lib/supabase.ts` exports `isSupabaseConfigured = false` and `supabase = null`, and auth pages display an honest setup notice instead of failing silently or faking login.

## 2. Supabase Dashboard Configuration

### A. Run Database & Storage Migrations

Apply the SQL migrations in order using the **Supabase SQL Editor** or Supabase CLI (see [docs/database.md](./database.md) for details):

1. `supabase/migrations/202612170001_initial_schema.sql`
2. `supabase/migrations/202612170002_rls_policies.sql`
3. `supabase/migrations/202612170003_storage_documents_bucket.sql`

These create `public.profiles` (with the `handle_new_user()` trigger on `auth.users`), `documents`, `document_chunks`, `conversations`, `messages`, `usage_records`, RLS policies, and the private `documents` storage bucket.

### B. Auth URL Configuration

In the Supabase Dashboard, go to **Authentication → URL Configuration**:

1. **Site URL:**
   - Local development: `http://127.0.0.1:5173` (or `http://localhost:5173`)
   - Production: your deployed Cloudflare Workers / Pages URL (e.g., `https://documind.example.com`)
2. **Redirect URLs** (add all that apply):
   - `http://127.0.0.1:5173/dashboard`
   - `http://127.0.0.1:5173/reset-password`
   - `http://localhost:5173/dashboard`
   - `http://localhost:5173/reset-password`
   - `https://<your-production-domain>/dashboard`
   - `https://<your-production-domain>/reset-password`

### C. Email Confirmation & Password Settings

In **Authentication → Providers → Email**:

- Keep **Confirm email** enabled in production so unverified accounts cannot sign in before clicking their verification email.
  - `RegisterPage` sends `emailRedirectTo: "<origin>/dashboard"` and displays a confirmation-pending state when `signUp()` returns no active session.
  - For fast local testing on a personal dev project, you may temporarily toggle **Confirm email** off; `RegisterPage` automatically navigates to `/dashboard` when Supabase returns an immediate session.
- Set minimum password length to **8 characters** (matching client-side validation in `RegisterPage` and `ResetPasswordPage`).

## 3. Frontend Architecture

| File | Responsibility |
| --- | --- |
| `apps/web/src/lib/supabase.ts` | Validates `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`, exports `supabase`, `isSupabaseConfigured`, and `getSupabaseConfigError()`. |
| `apps/web/src/lib/storage.ts` | Exports `DOCUMENTS_BUCKET = 'documents'` and `buildDocumentStoragePath(userId, documentId, filename)` enforcing `{user_id}/{document_id}/{filename}`. |
| `apps/web/src/contexts/AuthContext.tsx` | Restores session via `getSession()`, subscribes to `onAuthStateChange()`, loads `public.profiles`, tracks `isRecoveryMode`, and provides `signIn`, `signUp`, `signOut`, `requestPasswordReset`, `updatePassword`, and `updateProfileName`. |
| `apps/web/src/components/auth/ProtectedRoute.tsx` | Renders a dark-charcoal loading screen while restoring session; redirects unauthenticated visitors to `/login` with `state={{ from: location }}`. |
| `apps/web/src/components/auth/PublicOnlyRoute.tsx` | Redirects signed-in users away from `/login` and `/register` to `state.from` or `/dashboard`. |
| `apps/web/src/pages/ResetPasswordPage.tsx` | Handles Supabase recovery links (`PASSWORD_RECOVERY` event, URL hash, or `token_hash`) and calls `updateUser({ password })`. |
| `apps/web/vitest.config.ts` / `apps/web/vitest.rls.config.ts` | Unit test (`jsdom`) and optional live RLS test (`node`) configurations. |

## 4. Verification & Tests

```bash
npm run typecheck
npm run test
npm run build
```

For optional live RLS integration tests (`npm run test:rls`), copy the commented `SUPABASE_TEST_*` and `TEST_USER_*` variables from `.env.example` into your local environment (never `VITE_*`) and run:

```bash
npm run test:rls
```
