import {
  EMBEDDING_DIMENSIONS,
  NEURONS_SOFT_FALLBACK_THRESHOLD,
  WORKERS_AI_MODELS,
  estimateNeurons,
  estimateTokenCount,
  type StructuredExtractionData,
} from '@documind/shared';
import { HttpError, type WorkerEnv } from './env';
import {
  STRUCTURED_EXTRACTION_JSON_SCHEMA,
  normalizeStructuredExtraction,
} from './prompts';

function requireAiBinding(env: WorkerEnv) {
  if (!env.AI) {
    throw new HttpError(
      503,
      'AI_BINDING_UNAVAILABLE',
      'Cloudflare Workers AI binding (`env.AI`) is not configured in this environment.',
    );
  }
  return env.AI;
}

export function selectChatModel(neuronsUsedToday: number) {
  return neuronsUsedToday >= NEURONS_SOFT_FALLBACK_THRESHOLD
    ? WORKERS_AI_MODELS.chatFallback
    : WORKERS_AI_MODELS.chatPrimary;
}

function extractTextResult(raw: unknown): string {
  if (typeof raw === 'string') return raw.trim();
  if (!raw || typeof raw !== 'object') return '';

  const record = raw as Record<string, unknown>;
  if (typeof record.response === 'string') {
    return record.response.trim();
  }
  if (Array.isArray(record.choices) && record.choices.length > 0) {
    const first = record.choices[0] as Record<string, unknown>;
    const message = first?.message as Record<string, unknown> | undefined;
    if (typeof message?.content === 'string') {
      return message.content.trim();
    }
  }
  return '';
}

export async function runEmbeddings(
  env: WorkerEnv,
  texts: string[],
): Promise<{ vectors: number[][]; estimatedNeurons: number }> {
  if (texts.length === 0) {
    return { vectors: [], estimatedNeurons: 0 };
  }

  const ai = requireAiBinding(env);
  const model = WORKERS_AI_MODELS.embeddings;
  const result = (await ai.run(model, { text: texts })) as {
    data?: number[][];
  };

  const vectors = Array.isArray(result?.data) ? result.data : [];
  if (vectors.length !== texts.length) {
    throw new HttpError(
      502,
      'AI_EMBEDDING_ERROR',
      `Expected ${texts.length} embeddings from Workers AI, received ${vectors.length}.`,
    );
  }

  for (const vec of vectors) {
    if (!Array.isArray(vec) || vec.length !== EMBEDDING_DIMENSIONS) {
      throw new HttpError(
        502,
        'AI_EMBEDDING_ERROR',
        `Expected ${EMBEDDING_DIMENSIONS}-dim embedding vector from ${model}.`,
      );
    }
  }

  const inputTokens = texts.reduce((sum, item) => sum + estimateTokenCount(item), 0);
  const estimatedNeurons = estimateNeurons(model, inputTokens, 0);
  return { vectors, estimatedNeurons };
}

export async function runTextGeneration(
  env: WorkerEnv,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  neuronsUsedToday: number,
  maxTokens = 450,
): Promise<{ text: string; model: string; estimatedNeurons: number }> {
  const ai = requireAiBinding(env);
  const model = selectChatModel(neuronsUsedToday);

  const raw = await ai.run(model, {
    messages,
    max_tokens: maxTokens,
    temperature: 0.2,
  });

  const text = extractTextResult(raw);
  if (!text) {
    throw new HttpError(
      502,
      'AI_GENERATION_EMPTY',
      'Cloudflare Workers AI returned an empty response.',
    );
  }

  const inputTokens = messages.reduce((sum, m) => sum + estimateTokenCount(m.content), 0);
  const outputTokens = estimateTokenCount(text);
  const estimatedNeurons = estimateNeurons(model, inputTokens, outputTokens);

  return { text, model, estimatedNeurons };
}

export async function runStructuredJsonExtraction(
  env: WorkerEnv,
  messages: Array<{ role: 'system' | 'user'; content: string }>,
): Promise<{
  extraction: StructuredExtractionData;
  model: string;
  estimatedNeurons: number;
}> {
  const ai = requireAiBinding(env);
  const model = WORKERS_AI_MODELS.structuredJson;

  const raw = await ai.run(model, {
    messages,
    max_tokens: 450,
    temperature: 0.1,
    response_format: {
      type: 'json_schema',
      json_schema: STRUCTURED_EXTRACTION_JSON_SCHEMA,
    },
  });

  const rawObj = raw as { response?: unknown };
  let parsed: unknown = rawObj?.response;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      parsed = null;
    }
  } else if (!parsed && typeof raw === 'object') {
    parsed = raw;
  }

  const extraction = normalizeStructuredExtraction(parsed);
  const inputTokens = messages.reduce((sum, m) => sum + estimateTokenCount(m.content), 0);
  const outputTokens = estimateTokenCount(JSON.stringify(extraction));
  const estimatedNeurons = estimateNeurons(model, inputTokens, outputTokens);

  return { extraction, model, estimatedNeurons };
}
