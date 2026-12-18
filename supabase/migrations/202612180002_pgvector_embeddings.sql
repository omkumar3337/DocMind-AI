-- ============================================================================
-- DocuMind AI — Phase 4: pgvector Embeddings & Grounded Retrieval RPC
-- ============================================================================
-- Enables pgvector, adds 384-dimensional embeddings (@cf/baai/bge-small-en-v1.5)
-- to public.document_chunks, indexes with HNSW for instant cosine similarity
-- search without training lag, and exposes a tenant-safe match_document_chunks
-- RPC function.
-- ============================================================================

-- 1. Enable pgvector extension (Supabase installs extensions into `extensions` or `public`)
CREATE EXTENSION IF NOT EXISTS vector;

-- 2. Add 384-dim vector column for @cf/baai/bge-small-en-v1.5 (compact for 500 MB free DB)
ALTER TABLE public.document_chunks
  ADD COLUMN IF NOT EXISTS embedding vector(384);

-- 3. HNSW cosine-similarity index (works immediately on small/incremental datasets)
CREATE INDEX IF NOT EXISTS idx_document_chunks_embedding_hnsw
  ON public.document_chunks
  USING hnsw (embedding vector_cosine_ops);

-- 4. Allow 'ai_embed' alongside existing usage_records action types
DO $$
DECLARE
  v_constraint_name text;
BEGIN
  SELECT c.conname
    INTO v_constraint_name
  FROM pg_constraint c
  JOIN pg_class t ON t.oid = c.conrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  WHERE n.nspname = 'public'
    AND t.relname = 'usage_records'
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) ILIKE '%action_type%';

  IF v_constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.usage_records DROP CONSTRAINT %I', v_constraint_name);
  END IF;
END $$;

ALTER TABLE public.usage_records
  ADD CONSTRAINT usage_records_action_type_check CHECK (
    action_type IN (
      'document_upload',
      'ai_summary',
      'ai_chat',
      'ai_extract',
      'ai_embed',
      'ocr_page',
      'processing_failure'
    )
  );

-- 5. Tenant-scoped vector similarity search RPC
--    - When called by an authenticated client JWT, `auth.uid()` is enforced.
--    - When called by the Cloudflare Worker via `service_role`, `p_user_id` scopes
--      the query explicitly while rejecting mismatched caller UIDs.
CREATE OR REPLACE FUNCTION public.match_document_chunks(
  p_query_embedding vector(384),
  p_user_id uuid,
  p_document_ids uuid[] DEFAULT NULL,
  p_match_count integer DEFAULT 6,
  p_similarity_threshold double precision DEFAULT 0.25
)
RETURNS TABLE (
  id uuid,
  document_id uuid,
  document_name text,
  page_number integer,
  chunk_index integer,
  content text,
  similarity double precision
)
LANGUAGE plpgsql
STABLE
SET search_path = public, extensions
AS $$
DECLARE
  v_caller_uid uuid := auth.uid();
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_match_count, 6), 20));
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'p_user_id is required'
      USING ERRCODE = '42501';
  END IF;

  IF v_caller_uid IS NOT NULL AND v_caller_uid <> p_user_id THEN
    RAISE EXCEPTION 'Cross-tenant match_document_chunks access denied'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    dc.id,
    dc.document_id,
    d.name AS document_name,
    dc.page_number,
    dc.chunk_index,
    dc.content,
    (1 - (dc.embedding <=> p_query_embedding))::double precision AS similarity
  FROM public.document_chunks dc
  INNER JOIN public.documents d ON d.id = dc.document_id
  WHERE dc.user_id = p_user_id
    AND d.user_id = p_user_id
    AND dc.embedding IS NOT NULL
    AND (p_document_ids IS NULL OR dc.document_id = ANY(p_document_ids))
    AND (1 - (dc.embedding <=> p_query_embedding)) >= COALESCE(p_similarity_threshold, 0.25)
  ORDER BY dc.embedding <=> p_query_embedding ASC
  LIMIT v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.match_document_chunks(vector(384), uuid, uuid[], integer, double precision) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_document_chunks(vector(384), uuid, uuid[], integer, double precision) TO authenticated, service_role;
