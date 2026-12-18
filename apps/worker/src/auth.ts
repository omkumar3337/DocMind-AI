import { HttpError, type WorkerEnv } from './env';

export interface AuthenticatedUser {
  id: string;
  email: string | null;
}

/**
 * Verifies a Supabase user JWT by calling Supabase Auth `/auth/v1/user`
 * with the project's anon key and the caller's Bearer token.
 */
export async function authenticateRequest(
  request: Request,
  env: WorkerEnv,
): Promise<AuthenticatedUser> {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new HttpError(
      500,
      'WORKER_MISCONFIGURED',
      'Worker Supabase environment variables are not configured.',
    );
  }

  const authHeader = request.headers.get('Authorization')?.trim() ?? '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Missing Bearer authorization token.');
  }

  const accessToken = authHeader.slice(7).trim();
  if (!accessToken) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Authorization Bearer token is empty.');
  }

  const baseUrl = env.SUPABASE_URL.replace(/\/+$/, '');
  const response = await fetch(`${baseUrl}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    throw new HttpError(401, 'INVALID_TOKEN', 'Invalid or expired Supabase session token.');
  }

  const payload = (await response.json()) as { id?: string; email?: string | null };
  if (!payload?.id) {
    throw new HttpError(401, 'INVALID_TOKEN', 'Authenticated user record is missing an ID.');
  }

  return {
    id: payload.id,
    email: payload.email ?? null,
  };
}
