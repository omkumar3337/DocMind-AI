# Privacy Policy (Initial Phase 1 Policy)

**Effective Date:** December 2026  
**Project Status:** Phase 1 — Static Frontend Foundation

## 1. Current Data Collection (Phase 1)

In Phase 1, DocuMind AI runs solely as a static web application shell with local UI state and sample/mock placeholders.

- We do **not** collect, transmit, or store personal accounts, uploaded documents, or chat prompts on remote servers during Phase 1.
- Any UI preferences stored locally (such as sidebar state or demo settings) remain in your browser's local storage.

## 2. Planned Data Handling (Future Phases)

When backend features are introduced in later phases:

- **Authentication & Accounts:** Account sign-up and login will be handled via Supabase Auth (email/password or configured OAuth providers).
- **Documents & Extracted Text:** Uploaded documents and extracted text chunks will be stored per user in Supabase Storage and Postgres (with Row Level Security), scoped to the authenticated user's account.
- **AI Processing:** Document summarization and Q&A requests will be processed via Cloudflare Workers AI using only the text needed to fulfill your request.
- **No Sale of User Data:** User documents and prompts will never be sold or shared with third-party advertisers.

## 3. Compliance Notice

DocuMind AI is an open-source / portfolio project built on zero-cost free-tier infrastructure. It is not certified for HIPAA, GDPR-enterprise DPAs, or regulated data workloads. Avoid uploading confidential, financial, or sensitive personal records.

## 4. Your Rights & Controls

Once persistence is enabled in future phases, you will be able to delete individual documents, clear chat history, and request full account deletion directly from Settings.
