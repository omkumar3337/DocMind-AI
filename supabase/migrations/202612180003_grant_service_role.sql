-- ============================================================================
-- DocuMind AI — Grant Table Privileges to service_role
-- ============================================================================
-- Phase 2 revoked all privileges from PUBLIC, anon, and authenticated on every
-- public table. Because tables created via the SQL Editor do not grant
-- service_role explicit table rights outside PUBLIC, grant service_role
-- explicit table privileges so the Cloudflare Worker backend can read/write
-- usage_records, embeddings, summaries, and chat messages.
-- ============================================================================

GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL ON TABLE public.profiles TO service_role;
GRANT ALL ON TABLE public.documents TO service_role;
GRANT ALL ON TABLE public.document_chunks TO service_role;
GRANT ALL ON TABLE public.conversations TO service_role;
GRANT ALL ON TABLE public.messages TO service_role;
GRANT ALL ON TABLE public.usage_records TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;
