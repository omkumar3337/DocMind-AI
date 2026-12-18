# Free-Tier Verification & Zero-Cost Constraints (₹0 Guardrails)

> **Purpose:** Verified platform limits, operational caveats, official documentation references, and architectural implications for **DocuMind AI** before implementing Phase 2+ backend persistence, authentication, and AI inference.  
> **Target Cost:** **₹0 / $0 per month** with **no credit card required** on any provider.

---

## 1. Executive Summary

DocuMind AI relies on two zero-cost cloud platforms:
1. **Cloudflare** (Workers + Static Assets or Pages, plus Workers AI)
2. **Supabase** (Postgres + `pgvector`, Auth, Storage)

Both providers offer **$0 Free tiers without requiring a credit card**, permit **portfolio and commercial MVP usage** within their Acceptable Use / Terms of Service, and hard-cap or pause rather than incurring surprise overage charges. However, each imposes tight resource ceilings (especially **10 ms Worker CPU time**, **10,000 Workers AI Neurons/day**, **500 MB Supabase DB**, **1 GB Storage**, and **7-day Supabase inactivity pausing**) that directly dictate DocuMind AI's architecture.

---

## 2. Cloudflare Workers, Static Assets & Pages (Free Plan)

### 2.1 Verified Quotas & Limits

| Resource | Workers Free (with Static Assets) | Cloudflare Pages (Free) | Notes / Caveats |
| :--- | :--- | :--- | :--- |
| **Price / Credit Card** | $0 / month (No credit card required) | $0 / month (No credit card required) | Self-serve signup; zero automatic billing on Free plan. |
| **Static Asset Requests** | **Unlimited & free** | **Unlimited & free** | Requests served directly as static files do **not** consume daily Worker/Function request quota. |
| **Dynamic Requests** | **100,000 requests / day** | **100,000 requests / day** (Pages Functions) | Shared pool across all Worker scripts & Pages Functions on the account; resets at **00:00 UTC**. |
| **CPU Time / Invocation** | **10 ms** | **10 ms** | Measures active JS/Wasm CPU execution only; network I/O wait (`fetch()` to Supabase or `env.AI.run()`) does **not** count toward the 10 ms limit. |
| **Memory / Invocation** | **128 MB** | **128 MB** | Exceeding memory terminates the invocation. |
| **Subrequests / Request** | **50 subrequests** | **50 subrequests** | Applies to `fetch()` calls, KV/D1/AI calls per incoming request. |
| **Worker Bundle Size** | **64 MiB** (uncompressed) | **64 MiB** (uncompressed) | Cloudflare replaced the legacy 3 MiB compressed (gzip) limit with a uniform 64 MiB uncompressed limit across Free & Paid plans. |
| **Static Files & Size** | Up to **20,000 files** / version; **25 MiB** max / file | Up to **20,000 files** / site; **25 MiB** max / file | More than sufficient for Vite + React SPA bundles. |
| **Scripts / Projects** | Up to **100 Worker scripts** / account | Up to **100 Pages projects** / account | — |
| **Builds (Free)** | **3,000 build minutes / month** (Workers Builds) | **500 builds / month** (1 concurrent, 20-min timeout) | Cloudflare recommends **Workers + Static Assets** as the primary path for new full-stack/SPA projects. |
| **SLA & Support** | No SLA; community forum support | No SLA; community forum support | — |

### 2.2 Commercial & Portfolio Eligibility & Terms Caveats

- **Commercial & Portfolio Use:** Permitted under Cloudflare's **Self-Serve Subscription Agreement** and **Service-Specific Terms**. The Free plan is not restricted to non-commercial or hobby-only use.
- **Compliance & CDN Cache Rule:** Must comply with Cloudflare's Acceptable Use Policy. Serving large non-HTML binary blobs (e.g., heavy raw media archives) purely as a free CDN is restricted under Self-Serve terms; DocuMind AI avoids this by storing user PDFs in **Supabase Storage** (and/or parsing locally in the browser) while serving only the lightweight SPA from Cloudflare.
- **Hard-Cap Behavior:** Exceeding 100,000 dynamic requests/day or 10 ms CPU time results in request errors/throttling until the next UTC reset (or code optimization) — never surprise charges.

### 2.3 Official Cloudflare Core References

- Workers Platform Limits: <https://developers.cloudflare.com/workers/platform/limits/>
- Workers Static Assets: <https://developers.cloudflare.com/workers/static-assets/>
- Cloudflare Pages Platform Limits: <https://developers.cloudflare.com/pages/platform/limits/>
- Cloudflare Service-Specific Terms & Self-Serve Agreement: <https://www.cloudflare.com/service-specific-terms-application-services/>

---

## 3. Cloudflare Workers AI (Free Tier)

### 3.1 Verified Quotas & Overage Behavior

| Metric | Verified Limit / Behavior |
| :--- | :--- |
| **Daily Free Allocation** | **10,000 Neurons / day** across all Workers AI models |
| **Reset Schedule** | Daily at **00:00 UTC** |
| **Overage Behavior (Workers Free Plan)** | **Hard stop** — once 10,000 Neurons are consumed, subsequent AI requests fail with an error until the 00:00 UTC reset. No automatic billing occurs. |
| **Overage Behavior (Workers Paid Plan — reference only)** | $0.011 per 1,000 Neurons beyond the daily 10,000 free allocation (not used under our ₹0 constraint). |
| **Default Rate Limits (RPM)** | **300 requests/minute (RPM)** for standard Text Generation models (e.g., Llama 3.1 8B); **3,000 RPM** for small Text Embedding models (`@cf/baai/bge-small-en-v1.5`; `@cf/baai/bge-large-en-v1.5` is 1,500 RPM). |

### 3.2 Candidate Free-Tier Models for DocuMind AI

Neurons represent GPU compute consumption mapped per model to input/output tokens. Smaller, quantized models allow dramatically more requests per day inside the 10,000-Neuron budget:

| Model ID | Best Use Case | Verified Neuron / Token Cost | Key Features & Caveats |
| :--- | :--- | :--- | :--- |
| **`@cf/meta/llama-3.1-8b-instruct-fast`** (`fp8-fast`) | Primary RAG Q&A & Summarization | **4,119** neurons / M input tokens ($0.045/M)<br>**34,868** neurons / M output tokens ($0.384/M) | Best balance of quality, speed, and low Neuron burn (~20 Neurons per typical 1.5K-in / 400-out Q&A request ≈ **~495 requests/day**). |
| **`@cf/meta/llama-3.1-8b-instruct`** | Structured JSON Extraction & Tool Calling | Higher bfloat16 precision than `-fast` | Supports **JSON Mode** (`response_format: { type: "json_schema" }`), multilingual dialogue, and tool calling. **Caveat:** Streaming is unsupported when JSON Mode is active. |
| **`@cf/meta/llama-3.2-1b-instruct`** | Ultra-lightweight titles, tags, short summaries | **2,457** neurons / M input tokens ($0.027/M)<br>**18,252** neurons / M output tokens ($0.201/M) | Lowest Neuron burn (~11 Neurons per 1.5K-in / 400-out request ≈ **~900 requests/day**). Ideal fallback when approaching daily quota. |
| **`@cf/meta/llama-3.2-3b-instruct`** | Light chat & classification | **4,625** neurons / M input tokens ($0.051/M) | Compact multilingual dialogue & summarization model; check Workers AI dashboard for exact output-token rate before heavy rollout. |
| **`@cf/meta/llama-3.3-70b-instruct-fp8-fast`** | Optional complex reasoning (sparingly) | **26,668** neurons / M input tokens ($0.293/M)<br>**204,805** neurons / M output tokens ($2.253/M) | Supports JSON Mode, but consumes ~6× more Neurons than 8B-fast (~122 Neurons per 1.5K-in / 400-out request ≈ only ~82 requests/day). **Avoid as default.** |
| **`@cf/baai/bge-small-en-v1.5`** | Document Chunk Embeddings (384-dim) | **1,841** neurons / M input tokens ($0.020/M) | Produces **384-dimensional vectors** (saves Supabase `pgvector` storage vs 768/1536-dim). Supports `pooling: "cls"` or `"mean"`. ~5.4M input tokens per 10K Neurons. |
| **`@cf/baai/bge-base-en-v1.5`** | Higher-dim Embeddings (768-dim) | **6,058** neurons / M input tokens ($0.067/M) | Produces **768-dimensional vectors** (2× DB vector storage & ~3.3× Neuron cost vs `bge-small-en-v1.5`). |

*(Note: Qwen-family models such as `@cf/deepseek-ai/deepseek-r1-distill-qwen-32b` and coding variants like `qwen2.5-coder-32b-instruct` are also cataloged on Workers AI, though larger reasoning models consume significantly more Neurons per output token due to long chain-of-thought outputs.)*

### 3.3 Official Workers AI References

- Workers AI Pricing & Neurons: <https://developers.cloudflare.com/workers-ai/platform/pricing/>
- Workers AI Rate Limits: <https://developers.cloudflare.com/workers-ai/platform/limits/>
- Workers AI Models Catalog: <https://developers.cloudflare.com/workers-ai/models/>
- Workers AI JSON Mode: <https://developers.cloudflare.com/workers-ai/features/json-mode/>

---

## 4. Supabase (Free Plan)

### 4.1 Verified Quotas & Limits

| Resource | Supabase Free Plan Limit | Notes / Caveats |
| :--- | :--- | :--- |
| **Price / Credit Card** | **$0 / month** (No credit card required) | Free signup without payment details. |
| **Active Projects** | **2 active projects** per organization | Paused projects do **not** count against the 2-project active limit. |
| **Database Size** | **500 MB** per project | Shared CPU, ~500 MB RAM. **`pgvector` is fully supported** on the Free plan. |
| **File Storage Size** | **1 GB** total across buckets | Individual file upload size is capped at **50 MB per file** on the Free plan. |
| **Auth MAUs** | **50,000 Monthly Active Users** | Standard email/password & OAuth providers supported. |
| **Egress (Bandwidth)** | **5 GB** standard egress + **5 GB** cached egress / month | Fetching raw PDFs repeatedly burns egress quickly — avoid unnecessary file re-downloads. |
| **API Requests** | **Unlimited** | Subject to fair-use / shared compute capacity (500 MB RAM). |

### 4.2 Inactivity Pausing, Restoration & Eligibility Caveats

- **7-Day Auto-Pause Policy:** Free plan projects are **automatically paused after 7 consecutive days (1 week) of low database activity**.
  - *Crucial Caveat:* Pinging static frontend pages or Cloudflare Worker routes that do **not** execute database queries against Postgres will **not** prevent pausing.
  - Supabase sends a **warning email ~1 week before pausing** and a confirmation email once paused.
- **Restoration Window:**
  - Paused projects preserve data safely on disk and can be resumed in the Supabase Dashboard (**Resume project**) for up to **1 year** after pausing.
  - Past the platform retention window, projects cannot be auto-resumed in-dashboard and require manual restoration from downloaded backups.
- **Commercial & Portfolio Eligibility:** Allowed under Supabase's Free plan terms for prototypes, portfolios, and early commercial MVPs, **provided** you accept the lack of an uptime SLA and the 7-day auto-pause behavior.

### 4.3 Official Supabase References

- Supabase Pricing & Plan Limits: <https://supabase.com/pricing>
- Supabase Pausing & Restoring Projects: <https://supabase.com/docs/guides/platform/pause-restore>
- Supabase Storage File Limits: <https://supabase.com/docs/guides/storage/uploads/file-limits>

---

## 5. Practical Architectural Implications for DocuMind AI

1. **Client-Side Parsing Is Mandatory (Not Optional):**
   - A Cloudflare Worker on the Free plan has only **10 ms of CPU time** and **128 MB RAM**. Parsing a multi-page PDF server-side inside a Worker would immediately exceed CPU/memory limits.
   - Extracting text inside `apps/web` using **PDF.js** (in a browser Web Worker) keeps Worker invocations well under **2–5 ms CPU** (JWT verification + prompt assembly + forwarding `fetch()` / `env.AI.run()`).
2. **Use 384-Dimensional Embeddings (`@cf/baai/bge-small-en-v1.5`):**
   - With a **500 MB** Supabase Postgres limit, `vector(384)` uses half the storage and RAM of `vector(768)` and a quarter of `vector(1536)`, while costing only **1,841 Neurons/M tokens**.
3. **Aggressive Neuron Conservation & Caching:**
   - Default to `@cf/meta/llama-3.1-8b-instruct-fast` (or `llama-3.2-1b-instruct` for lightweight tasks).
   - Cache generated document summaries and structured JSON extractions in Supabase Postgres so repeat views cost **0 Neurons**.
   - Enforce per-user daily request/token caps in `apps/worker` and surface live estimated Neuron usage in the `/usage` dashboard, returning graceful `429` / quota-exhausted states rather than opaque failures.
4. **Minimize Supabase Storage & Egress Consumption:**
   - Cap individual uploads conservatively (e.g., **≤ 10–15 MB** in app validation, well below Supabase's 50 MB Free ceiling) to protect the **1 GB** total storage pool and **5 GB** egress quota.
   - Store extracted text chunks in Postgres and render previews/text views from cached chunks rather than repeatedly downloading raw PDFs from Storage.
5. **Handle 7-Day Supabase Pause Gracefully:**
   - Document clearly in operational runbooks that inactive demo/portfolio environments auto-pause after 7 days and can be resumed via the Supabase Dashboard; handle temporary DB wake-up/unavailable errors gracefully in `apps/web` and `apps/worker`.
6. **Deploy Frontend on Cloudflare Workers Static Assets (or Pages):**
   - Deploy `apps/web` static build assets (`dist/`) via Cloudflare Workers Static Assets (recommended default) or Cloudflare Pages so SPA page views consume **0** of the 100,000/day dynamic Worker request quota.
