-- ============================================================================
-- DocuMind AI — Phase 2: Initial Relational Schema, Indexes, and Triggers
-- ============================================================================
-- Creates core tenant-scoped tables, integrity constraints, performance
-- indexes, updated_at triggers, auth.users profile provisioning trigger, and
-- ownership/immutable-column tampering guards.
-- ============================================================================

-- Ensure pgcrypto is available for gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Tables
-- ----------------------------------------------------------------------------

-- Minimal user profile synced from auth.users (no unnecessary PII or roles)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL DEFAULT '',
  email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Uploaded PDF document metadata and processing state
CREATE TABLE IF NOT EXISTS public.documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) > 0),
  mime_type text NOT NULL CHECK (mime_type = 'application/pdf'),
  size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 52428800),
  page_count integer NOT NULL DEFAULT 0 CHECK (page_count >= 0),
  storage_path text NOT NULL UNIQUE CHECK (char_length(trim(storage_path)) > 0),
  extracted_text text,
  summary text,
  processing_status text NOT NULL DEFAULT 'queued' CHECK (
    processing_status IN ('queued', 'processing', 'ready', 'error')
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Page-bounded text chunks extracted from documents
CREATE TABLE IF NOT EXISTS public.document_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  page_number integer NOT NULL CHECK (page_number >= 1),
  chunk_index integer NOT NULL CHECK (chunk_index >= 0),
  content text NOT NULL CHECK (char_length(content) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_document_chunks_doc_chunk_idx UNIQUE (document_id, chunk_index)
);

-- AI chat conversations (scoped to a single document or workspace-wide when NULL)
CREATE TABLE IF NOT EXISTS public.conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  document_id uuid REFERENCES public.documents(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'New conversation' CHECK (char_length(trim(title)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Individual chat messages with grounded source citations
CREATE TABLE IF NOT EXISTS public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content text NOT NULL CHECK (char_length(content) > 0),
  sources jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(sources) = 'array'),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Server-written usage telemetry for free-beta quota enforcement
CREATE TABLE IF NOT EXISTS public.usage_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action_type text NOT NULL CHECK (
    action_type IN (
      'document_upload',
      'ai_summary',
      'ai_chat',
      'ai_extract',
      'ocr_page',
      'processing_failure'
    )
  ),
  quantity integer NOT NULL CHECK (quantity > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 2. Indexes (FK, Filter, and Sort Columns)
-- ----------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_documents_user_created_at
  ON public.documents (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_documents_user_status
  ON public.documents (user_id, processing_status);

CREATE INDEX IF NOT EXISTS idx_documents_user_name
  ON public.documents (user_id, name);

CREATE INDEX IF NOT EXISTS idx_document_chunks_doc_page_chunk
  ON public.document_chunks (document_id, page_number, chunk_index);

CREATE INDEX IF NOT EXISTS idx_document_chunks_user_id
  ON public.document_chunks (user_id);

CREATE INDEX IF NOT EXISTS idx_conversations_user_updated_at
  ON public.conversations (user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_conversations_document_id
  ON public.conversations (document_id);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_created_at
  ON public.messages (conversation_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_messages_user_id
  ON public.messages (user_id);

CREATE INDEX IF NOT EXISTS idx_usage_records_user_created_at
  ON public.usage_records (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_usage_records_user_action_created_at
  ON public.usage_records (user_id, action_type, created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. Timestamp Maintenance Trigger
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_set_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_set_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_documents_set_updated_at ON public.documents;
CREATE TRIGGER trg_documents_set_updated_at
  BEFORE UPDATE ON public.documents
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_conversations_set_updated_at ON public.conversations;
CREATE TRIGGER trg_conversations_set_updated_at
  BEFORE UPDATE ON public.conversations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. Automatic Profile Provisioning on Auth Signup
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, email)
  VALUES (
    NEW.id,
    COALESCE(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    COALESCE(NEW.email, '')
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 5. Ownership & Immutable Identifier Tampering Guards
-- ----------------------------------------------------------------------------

-- Protect profiles.id, profiles.created_at, and (for client roles) profiles.email
CREATE OR REPLACE FUNCTION public.prevent_profile_immutable_tampering()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'profiles.id is immutable'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'profiles.created_at is immutable'
      USING ERRCODE = '42501';
  END IF;

  IF current_user IN ('anon', 'authenticated')
     AND NEW.email IS DISTINCT FROM OLD.email THEN
    RAISE EXCEPTION 'profiles.email cannot be modified directly by client roles'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_prevent_tampering ON public.profiles;
CREATE TRIGGER trg_profiles_prevent_tampering
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_profile_immutable_tampering();

-- Prevent changing id, user_id, or created_at on user-owned entities
CREATE OR REPLACE FUNCTION public.prevent_ownership_tampering()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Record id is immutable'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'Ownership column user_id is immutable'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Timestamp created_at is immutable'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_document_chunks_parent_tampering()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.document_id IS DISTINCT FROM OLD.document_id THEN
    RAISE EXCEPTION 'Parent reference document_chunks.document_id is immutable'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_messages_parent_tampering()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.conversation_id IS DISTINCT FROM OLD.conversation_id THEN
    RAISE EXCEPTION 'Parent reference messages.conversation_id is immutable'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_documents_prevent_tampering ON public.documents;
CREATE TRIGGER trg_documents_prevent_tampering
  BEFORE UPDATE ON public.documents
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_ownership_tampering();

DROP TRIGGER IF EXISTS trg_document_chunks_prevent_tampering ON public.document_chunks;
CREATE TRIGGER trg_document_chunks_prevent_tampering
  BEFORE UPDATE ON public.document_chunks
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_ownership_tampering();

DROP TRIGGER IF EXISTS trg_document_chunks_prevent_parent_tampering ON public.document_chunks;
CREATE TRIGGER trg_document_chunks_prevent_parent_tampering
  BEFORE UPDATE ON public.document_chunks
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_document_chunks_parent_tampering();

DROP TRIGGER IF EXISTS trg_conversations_prevent_tampering ON public.conversations;
CREATE TRIGGER trg_conversations_prevent_tampering
  BEFORE UPDATE ON public.conversations
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_ownership_tampering();

DROP TRIGGER IF EXISTS trg_messages_prevent_tampering ON public.messages;
CREATE TRIGGER trg_messages_prevent_tampering
  BEFORE UPDATE ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_ownership_tampering();

DROP TRIGGER IF EXISTS trg_messages_prevent_parent_tampering ON public.messages;
CREATE TRIGGER trg_messages_prevent_parent_tampering
  BEFORE UPDATE ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_messages_parent_tampering();
