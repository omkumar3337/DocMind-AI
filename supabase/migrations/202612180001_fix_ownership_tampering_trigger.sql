-- ============================================================================
-- DocuMind AI - Fix Ownership Tampering Trigger on Tables Without document_id
-- ============================================================================
-- In PL/pgSQL, `IF TG_TABLE_NAME = 'document_chunks' AND NEW.document_id ...`
-- compiles the entire boolean expression against the triggering table's NEW
-- record, causing `record "new" has no field "document_id"` when updating
-- `public.documents` or `public.conversations`.
--
-- Splitting parent-FK immutability checks into dedicated table-specific
-- trigger functions ensures each trigger function only references columns that
-- exist on the table it is attached to.
-- ============================================================================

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

DROP TRIGGER IF EXISTS trg_document_chunks_prevent_parent_tampering ON public.document_chunks;
CREATE TRIGGER trg_document_chunks_prevent_parent_tampering
  BEFORE UPDATE ON public.document_chunks
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_document_chunks_parent_tampering();

DROP TRIGGER IF EXISTS trg_messages_prevent_parent_tampering ON public.messages;
CREATE TRIGGER trg_messages_prevent_parent_tampering
  BEFORE UPDATE ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_messages_parent_tampering();
