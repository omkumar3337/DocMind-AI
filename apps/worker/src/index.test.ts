import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMBEDDING_DIMENSIONS } from '@documind/shared';
import type { WorkerEnv } from './env';
import { handleRequest } from './index';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const DOC_ID = '22222222-2222-4222-8222-222222222222';
const CONV_ID = '33333333-3333-4333-8333-333333333333';

function createEnv(overrides: Partial<WorkerEnv> = {}): WorkerEnv {
  return {
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    ALLOWED_ORIGINS: 'http://localhost:5173,http://127.0.0.1:5173',
    DAILY_USER_NEURONS_LIMIT: '10000',
    AI: {
      run: vi.fn(),
    },
    ...overrides,
  };
}

describe('Phase 4 Cloudflare Worker API', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('responds to /api/health and enforces CORS allowlist on OPTIONS', async () => {
    const env = createEnv();

    const preflightAllowed = await handleRequest(
      new Request('https://api.documind.test/api/chat', {
        method: 'OPTIONS',
        headers: { Origin: 'http://127.0.0.1:5173' },
      }),
      env,
    );
    expect(preflightAllowed.status).toBe(204);
    expect(preflightAllowed.headers.get('Access-Control-Allow-Origin')).toBe(
      'http://127.0.0.1:5173',
    );

    const preflightBlocked = await handleRequest(
      new Request('https://api.documind.test/api/chat', {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil.example.com' },
      }),
      env,
    );
    expect(preflightBlocked.headers.get('Access-Control-Allow-Origin')).toBeNull();

    const health = await handleRequest(
      new Request('https://api.documind.test/api/health', { method: 'GET' }),
      env,
    );
    expect(health.status).toBe(200);
    const body = (await health.json()) as { ok: boolean; dailyNeuronsLimit: number };
    expect(body.ok).toBe(true);
    expect(body.dailyNeuronsLimit).toBe(10_000);
  });

  it('rejects unauthenticated requests with 401', async () => {
    const env = createEnv();
    const res = await handleRequest(
      new Request('https://api.documind.test/api/usage', { method: 'GET' }),
      env,
    );
    expect(res.status).toBe(401);
  });

  it('returns cached document summary with 0 Neurons when already saved in Postgres', async () => {
    const aiRun = vi.fn();
    const env = createEnv({ AI: { run: aiRun } });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/v1/user')) {
        return new Response(JSON.stringify({ id: USER_ID, email: 'u@test.dev' }), { status: 200 });
      }
      if (url.includes('/rest/v1/documents')) {
        return new Response(
          JSON.stringify([
            {
              id: DOC_ID,
              user_id: USER_ID,
              name: 'Policy.pdf',
              page_count: 3,
              summary: 'Cached executive summary from Postgres.',
              processing_status: 'ready',
            },
          ]),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    }) as typeof fetch;

    const res = await handleRequest(
      new Request(`https://api.documind.test/api/documents/${DOC_ID}/summarize`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer valid-jwt',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      }),
      env,
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      summary: string;
      cached: boolean;
      estimatedNeurons: number;
    };
    expect(data.cached).toBe(true);
    expect(data.estimatedNeurons).toBe(0);
    expect(data.summary).toBe('Cached executive summary from Postgres.');
    expect(aiRun).not.toHaveBeenCalled();
  });

  it('returns HTTP 429 QUOTA_EXCEEDED when daily Neuron cap is reached', async () => {
    const aiRun = vi.fn();
    const env = createEnv({ AI: { run: aiRun } });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/v1/user')) {
        return new Response(JSON.stringify({ id: USER_ID }), { status: 200 });
      }
      if (url.includes('/rest/v1/usage_records')) {
        return new Response(
          JSON.stringify([{ action_type: 'ai_chat', quantity: 10_000, created_at: new Date().toISOString() }]),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    }) as typeof fetch;

    const res = await handleRequest(
      new Request('https://api.documind.test/api/chat', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer valid-jwt',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ question: 'What is the deadline?' }),
      }),
      env,
    );

    expect(res.status).toBe(429);
    const data = (await res.json()) as { error: string };
    expect(data.error).toBe('QUOTA_EXCEEDED');
    expect(aiRun).not.toHaveBeenCalled();
  });

  it('runs grounded RAG chat: auto-embeds chunks, matches pgvector RPC, saves messages, and logs usage', async () => {
    const unitVector = Array.from({ length: EMBEDDING_DIMENSIONS }, (_, idx) =>
      idx === 0 ? 1 : 0,
    );

    const aiRun = vi.fn(async (model: string) => {
      if (model === '@cf/baai/bge-small-en-v1.5') {
        return { data: [unitVector] };
      }
      return { response: 'The renewal deadline is January 15 [Lease.pdf, p.2].' };
    });

    const env = createEnv({ AI: { run: aiRun } });
    const usageInserts: Array<Record<string, unknown>> = [];

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/auth/v1/user')) {
        return new Response(JSON.stringify({ id: USER_ID }), { status: 200 });
      }
      if (url.includes('/rest/v1/usage_records') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes('/rest/v1/usage_records') && init?.method === 'POST') {
        usageInserts.push(JSON.parse(String(init.body)));
        return new Response(null, { status: 201 });
      }
      if (url.includes('/rest/v1/documents')) {
        return new Response(
          JSON.stringify([
            {
              id: DOC_ID,
              user_id: USER_ID,
              name: 'Lease.pdf',
              page_count: 2,
              summary: null,
              processing_status: 'ready',
            },
          ]),
          { status: 200 },
        );
      }
      if (url.includes('/rest/v1/document_chunks') && url.includes('embedding=is.null')) {
        return new Response(
          JSON.stringify([
            {
              id: 'chunk-1',
              document_id: DOC_ID,
              user_id: USER_ID,
              page_number: 2,
              chunk_index: 1,
              content: 'Renewal deadline is January 15.',
            },
          ]),
          { status: 200 },
        );
      }
      if (url.includes('/rest/v1/document_chunks') && init?.method === 'PATCH') {
        return new Response(null, { status: 204 });
      }
      if (url.includes('/rest/v1/rpc/match_document_chunks')) {
        return new Response(
          JSON.stringify([
            {
              id: 'chunk-1',
              document_id: DOC_ID,
              document_name: 'Lease.pdf',
              page_number: 2,
              chunk_index: 1,
              content: 'Renewal deadline is January 15.',
              similarity: 0.91,
            },
          ]),
          { status: 200 },
        );
      }
      if (url.includes('/rest/v1/conversations') && init?.method === 'POST') {
        return new Response(JSON.stringify([{ id: CONV_ID }]), { status: 201 });
      }
      if (url.includes('/rest/v1/messages') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { role: string };
        return new Response(
          JSON.stringify([{ id: body.role === 'user' ? 'msg-u-1' : 'msg-a-1' }]),
          { status: 201 },
        );
      }
      throw new Error(`Unexpected fetch URL: ${init?.method ?? 'GET'} ${url}`);
    }) as typeof fetch;

    const res = await handleRequest(
      new Request('https://api.documind.test/api/chat', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer valid-jwt',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          question: 'When is the renewal deadline?',
          documentIds: [DOC_ID],
        }),
      }),
      env,
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      conversationId: string;
      answer: string;
      retrievalMode: string;
      autoEmbeddedChunks: number;
      sources: Array<{ documentName: string; pageNumber: number }>;
    };
    expect(data.conversationId).toBe(CONV_ID);
    expect(data.retrievalMode).toBe('vector');
    expect(data.autoEmbeddedChunks).toBe(1);
    expect(data.answer).toContain('January 15');
    expect(data.sources).toHaveLength(1);
    expect(data.sources[0]).toMatchObject({ documentName: 'Lease.pdf', pageNumber: 2 });
    expect(usageInserts).toHaveLength(1);
    expect(usageInserts[0].action_type).toBe('ai_chat');
  });

  it('extracts structured JSON fields via Llama JSON Mode', async () => {
    const aiRun = vi.fn(async () => ({
      response: JSON.stringify({
        documentType: 'Lease Agreement',
        dates: ['January 15, 2027'],
        monetaryAmounts: ['$1,500/month'],
        keyEntities: ['DocuMind Properties LLC'],
        actionItems: ['Sign renewal addendum 30 days prior'],
      }),
    }));

    const env = createEnv({ AI: { run: aiRun } });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/auth/v1/user')) {
        return new Response(JSON.stringify({ id: USER_ID }), { status: 200 });
      }
      if (url.includes('/rest/v1/usage_records') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes('/rest/v1/usage_records') && init?.method === 'POST') {
        return new Response(null, { status: 201 });
      }
      if (url.includes('/rest/v1/documents')) {
        return new Response(
          JSON.stringify([
            {
              id: DOC_ID,
              user_id: USER_ID,
              name: 'Lease.pdf',
              page_count: 1,
              summary: null,
              processing_status: 'ready',
            },
          ]),
          { status: 200 },
        );
      }
      if (url.includes('/rest/v1/document_chunks')) {
        return new Response(
          JSON.stringify([
            {
              id: 'chunk-1',
              document_id: DOC_ID,
              user_id: USER_ID,
              page_number: 1,
              chunk_index: 0,
              content: 'Lease with DocuMind Properties LLC for $1,500/month until January 15, 2027.',
            },
          ]),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    }) as typeof fetch;

    const res = await handleRequest(
      new Request(`https://api.documind.test/api/documents/${DOC_ID}/extract`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer valid-jwt',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      }),
      env,
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      extraction: { documentType: string; dates: string[]; monetaryAmounts: string[] };
    };
    expect(data.extraction.documentType).toBe('Lease Agreement');
    expect(data.extraction.dates).toEqual(['January 15, 2027']);
    expect(data.extraction.monetaryAmounts).toEqual(['$1,500/month']);
  });
});
