export interface AiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

export interface WorkerEnv {
  AI?: AiBinding;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  ALLOWED_ORIGINS?: string;
  DAILY_USER_NEURONS_LIMIT?: string;
}

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function assertValidUuid(value: string, label = 'ID'): string {
  const trimmed = value.trim();
  if (!UUID_REGEX.test(trimmed)) {
    throw new HttpError(400, 'INVALID_ID', `Invalid ${label} format.`);
  }
  return trimmed;
}

export function getDailyNeuronsLimit(env: WorkerEnv, defaultLimit: number): number {
  const raw = env.DAILY_USER_NEURONS_LIMIT?.trim();
  if (!raw) return defaultLimit;
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed) || parsed <= 0) return defaultLimit;
  return parsed;
}
