-- ============================================================================
-- DocuMind AI — Phase 2: Private Storage Bucket & Object RLS Policies
-- ============================================================================
-- Provisions the private `documents` bucket (25 MiB cap, PDF-only MIME type)
-- and enforces strict per-user folder isolation on `storage.objects`:
--   {user_id}/{document_id}/{filename}
-- Note: `storage.objects` already has RLS enabled by Supabase Storage.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Create / Update Private `documents` Bucket
-- ----------------------------------------------------------------------------

INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'documents',
  'documents',
  false,
  26214400, -- 25 MiB (25 * 1024 * 1024 bytes)
  ARRAY['application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET
  name = EXCLUDED.name,
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ----------------------------------------------------------------------------
-- 2. Storage Object RLS Policies (`storage.objects`, authenticated only)
-- ----------------------------------------------------------------------------
-- Path invariant: strictly `{user_id}/{document_id}/{filename}` (3 segments, 2 folders)
--   (storage.foldername(name))[1] = auth.uid()::text
--   array_length(storage.foldername(name), 1) = 2
--   array_length(string_to_array(name, '/'), 1) = 3
--   Rejects backslashes, `.` / `..` traversal segments, and blank segment/filename.

DROP POLICY IF EXISTS documents_storage_select_own ON storage.objects;
CREATE POLICY documents_storage_select_own
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'documents'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND array_length(storage.foldername(name), 1) = 2
    AND array_length(string_to_array(name, '/'), 1) = 3
    AND strpos(name, '\') = 0
    AND name !~ '(^|/)\.\.?(/|$)'
    AND (storage.foldername(name))[2] NOT IN ('.', '..')
    AND char_length(trim((storage.foldername(name))[2])) > 0
    AND char_length(trim((string_to_array(name, '/'))[3])) > 0
    AND (string_to_array(name, '/'))[3] NOT IN ('.', '..')
  );

DROP POLICY IF EXISTS documents_storage_insert_own ON storage.objects;
CREATE POLICY documents_storage_insert_own
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'documents'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND array_length(storage.foldername(name), 1) = 2
    AND array_length(string_to_array(name, '/'), 1) = 3
    AND strpos(name, '\') = 0
    AND name !~ '(^|/)\.\.?(/|$)'
    AND (storage.foldername(name))[2] NOT IN ('.', '..')
    AND char_length(trim((storage.foldername(name))[2])) > 0
    AND char_length(trim((string_to_array(name, '/'))[3])) > 0
    AND (string_to_array(name, '/'))[3] NOT IN ('.', '..')
  );

DROP POLICY IF EXISTS documents_storage_update_own ON storage.objects;
CREATE POLICY documents_storage_update_own
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'documents'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND array_length(storage.foldername(name), 1) = 2
    AND array_length(string_to_array(name, '/'), 1) = 3
    AND strpos(name, '\') = 0
    AND name !~ '(^|/)\.\.?(/|$)'
    AND (storage.foldername(name))[2] NOT IN ('.', '..')
    AND char_length(trim((storage.foldername(name))[2])) > 0
    AND char_length(trim((string_to_array(name, '/'))[3])) > 0
    AND (string_to_array(name, '/'))[3] NOT IN ('.', '..')
  )
  WITH CHECK (
    bucket_id = 'documents'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND array_length(storage.foldername(name), 1) = 2
    AND array_length(string_to_array(name, '/'), 1) = 3
    AND strpos(name, '\') = 0
    AND name !~ '(^|/)\.\.?(/|$)'
    AND (storage.foldername(name))[2] NOT IN ('.', '..')
    AND char_length(trim((storage.foldername(name))[2])) > 0
    AND char_length(trim((string_to_array(name, '/'))[3])) > 0
    AND (string_to_array(name, '/'))[3] NOT IN ('.', '..')
  );

DROP POLICY IF EXISTS documents_storage_delete_own ON storage.objects;
CREATE POLICY documents_storage_delete_own
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'documents'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND array_length(storage.foldername(name), 1) = 2
    AND array_length(string_to_array(name, '/'), 1) = 3
    AND strpos(name, '\') = 0
    AND name !~ '(^|/)\.\.?(/|$)'
    AND (storage.foldername(name))[2] NOT IN ('.', '..')
    AND char_length(trim((storage.foldername(name))[2])) > 0
    AND char_length(trim((string_to_array(name, '/'))[3])) > 0
    AND (string_to_array(name, '/'))[3] NOT IN ('.', '..')
  );
