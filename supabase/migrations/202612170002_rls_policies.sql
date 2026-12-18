-- ============================================================================
-- DocuMind AI — Phase 2: Row Level Security (RLS) & Least-Privilege Grants
-- ============================================================================
-- Enables RLS on all 6 public tables, revokes excessive default grants from
-- anon/authenticated, and enforces direct + nested ownership policies so
-- cross-tenant access and parent-reference spoofing are impossible.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Enable RLS on All Tables
-- ----------------------------------------------------------------------------

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_records ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 2. profiles (SELECT & UPDATE own row only; no direct INSERT/DELETE)
-- ----------------------------------------------------------------------------
-- Note: Direct INSERT and DELETE are revoked from anon/authenticated.
-- Profiles are provisioned exclusively by auth.users AFTER INSERT trigger.
-- Column-level UPDATE grant complements trg_profiles_prevent_tampering so
-- id, email, and created_at cannot be modified by clients.

REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT UPDATE (full_name, updated_at) ON TABLE public.profiles TO authenticated;

DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
CREATE POLICY profiles_select_own
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = id);

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- ----------------------------------------------------------------------------
-- 3. documents (Full CRUD scoped to auth.uid() = user_id)
-- ----------------------------------------------------------------------------

REVOKE ALL ON TABLE public.documents FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.documents TO authenticated;

DROP POLICY IF EXISTS documents_select_own ON public.documents;
CREATE POLICY documents_select_own
  ON public.documents
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS documents_insert_own ON public.documents;
CREATE POLICY documents_insert_own
  ON public.documents
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS documents_update_own ON public.documents;
CREATE POLICY documents_update_own
  ON public.documents
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS documents_delete_own ON public.documents;
CREATE POLICY documents_delete_own
  ON public.documents
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 4. document_chunks (Nested ownership check against parent documents)
-- ----------------------------------------------------------------------------
-- Prevents an authenticated user from inserting or querying chunks referencing
-- another tenant's document_id, even if they supply their own user_id.

REVOKE ALL ON TABLE public.document_chunks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.document_chunks TO authenticated;

DROP POLICY IF EXISTS document_chunks_select_own ON public.document_chunks;
CREATE POLICY document_chunks_select_own
  ON public.document_chunks
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.documents d
      WHERE d.id = document_chunks.document_id
        AND d.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS document_chunks_insert_own ON public.document_chunks;
CREATE POLICY document_chunks_insert_own
  ON public.document_chunks
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.documents d
      WHERE d.id = document_chunks.document_id
        AND d.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS document_chunks_update_own ON public.document_chunks;
CREATE POLICY document_chunks_update_own
  ON public.document_chunks
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.documents d
      WHERE d.id = document_chunks.document_id
        AND d.user_id = auth.uid()
    )
  )
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.documents d
      WHERE d.id = document_chunks.document_id
        AND d.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS document_chunks_delete_own ON public.document_chunks;
CREATE POLICY document_chunks_delete_own
  ON public.document_chunks
  FOR DELETE
  TO authenticated
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.documents d
      WHERE d.id = document_chunks.document_id
        AND d.user_id = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- 5. conversations (Own user_id + optional document_id must belong to user)
-- ----------------------------------------------------------------------------

REVOKE ALL ON TABLE public.conversations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.conversations TO authenticated;

DROP POLICY IF EXISTS conversations_select_own ON public.conversations;
CREATE POLICY conversations_select_own
  ON public.conversations
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    AND (
      document_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.documents d
        WHERE d.id = conversations.document_id
          AND d.user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS conversations_insert_own ON public.conversations;
CREATE POLICY conversations_insert_own
  ON public.conversations
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND (
      document_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.documents d
        WHERE d.id = conversations.document_id
          AND d.user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS conversations_update_own ON public.conversations;
CREATE POLICY conversations_update_own
  ON public.conversations
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = user_id
    AND (
      document_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.documents d
        WHERE d.id = conversations.document_id
          AND d.user_id = auth.uid()
      )
    )
  )
  WITH CHECK (
    auth.uid() = user_id
    AND (
      document_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.documents d
        WHERE d.id = conversations.document_id
          AND d.user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS conversations_delete_own ON public.conversations;
CREATE POLICY conversations_delete_own
  ON public.conversations
  FOR DELETE
  TO authenticated
  USING (
    auth.uid() = user_id
    AND (
      document_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.documents d
        WHERE d.id = conversations.document_id
          AND d.user_id = auth.uid()
      )
    )
  );

-- ----------------------------------------------------------------------------
-- 6. messages (Nested ownership check against parent conversations)
-- ----------------------------------------------------------------------------

REVOKE ALL ON TABLE public.messages FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.messages TO authenticated;

DROP POLICY IF EXISTS messages_select_own ON public.messages;
CREATE POLICY messages_select_own
  ON public.messages
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.conversations c
      WHERE c.id = messages.conversation_id
        AND c.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS messages_insert_own ON public.messages;
CREATE POLICY messages_insert_own
  ON public.messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.conversations c
      WHERE c.id = messages.conversation_id
        AND c.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS messages_update_own ON public.messages;
CREATE POLICY messages_update_own
  ON public.messages
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.conversations c
      WHERE c.id = messages.conversation_id
        AND c.user_id = auth.uid()
    )
  )
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.conversations c
      WHERE c.id = messages.conversation_id
        AND c.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS messages_delete_own ON public.messages;
CREATE POLICY messages_delete_own
  ON public.messages
  FOR DELETE
  TO authenticated
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.conversations c
      WHERE c.id = messages.conversation_id
        AND c.user_id = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- 7. usage_records (Read-only for clients; server service_role writes only)
-- ----------------------------------------------------------------------------

REVOKE ALL ON TABLE public.usage_records FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.usage_records TO authenticated;

DROP POLICY IF EXISTS usage_records_select_own ON public.usage_records;
CREATE POLICY usage_records_select_own
  ON public.usage_records
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);
