# Security Policy

## Project Status

DocuMind AI is currently in **Phase 1 (Foundation & UI Shell)**. Authentication, database persistence, file uploads, and AI inference endpoints are not yet enabled in this phase.

## Planned Security Architecture

As DocuMind AI progresses through subsequent phases, the security posture is designed around the following principles:

- **No Secrets in Client Bundles:** Only public Supabase configuration (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`) will be included in frontend builds. Privileged credentials (`SUPABASE_SERVICE_ROLE_KEY`) and AI bindings will remain strictly inside Cloudflare Workers.
- **Row Level Security (RLS):** All user-owned tables and storage buckets in Supabase will enforce strict `auth.uid()` isolation policies before user data is persisted.
- **Client-Side Parsing Isolation:** Document text extraction (PDF/TXT/MD) is planned to run in the user's browser so heavy parsing does not exhaust edge worker CPU limits or expose raw files unnecessarily before upload.
- **Strict Grounding & Prompt Boundaries:** AI responses in later phases will be scoped to the user's retrieved document chunks with clear citations and no cross-tenant data access.

## Certifications & Compliance Note

DocuMind AI does **not** hold SOC 2, ISO 27001, HIPAA, or other formal third-party compliance certifications. Please do not upload regulated, classified, or highly sensitive personal/medical/financial documents.

## Reporting a Vulnerability

If you discover a security issue in this repository:

1. **Do not** open a public GitHub issue with exploit details or exposed credentials.
2. Report the finding privately to the repository maintainers via your private security contact channel or GitHub Security Advisories once hosted.
3. Include clear reproduction steps, affected file paths, and potential impact so the issue can be investigated and patched promptly.
