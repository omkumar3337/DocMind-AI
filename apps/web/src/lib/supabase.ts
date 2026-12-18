import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const PLACEHOLDER_URL_FRAGMENTS = ['your-project-ref.supabase.co', 'example.supabase.co'];
const PLACEHOLDER_KEY_VALUES = new Set(['your-supabase-anon-key', 'your-anon-key', '']);

function readEnvString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function validateSupabaseConfig(): {
  url: string;
  anonKey: string;
  error: string | null;
} {
  const url = readEnvString(import.meta.env.VITE_SUPABASE_URL);
  const anonKey = readEnvString(import.meta.env.VITE_SUPABASE_ANON_KEY);

  if (!url || !anonKey) {
    return {
      url,
      anonKey,
      error:
        'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to apps/web/.env.local and restart the dev server.',
    };
  }

  const hasPlaceholderUrl = PLACEHOLDER_URL_FRAGMENTS.some((fragment) => url.includes(fragment));
  if (hasPlaceholderUrl || PLACEHOLDER_KEY_VALUES.has(anonKey)) {
    return {
      url,
      anonKey,
      error:
        'Supabase environment variables still contain template placeholders. Replace them with your project URL and anon key in apps/web/.env.local.',
    };
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return {
        url,
        anonKey,
        error: 'VITE_SUPABASE_URL must use http:// or https://.',
      };
    }
  } catch {
    return {
      url,
      anonKey,
      error: 'VITE_SUPABASE_URL is not a valid URL.',
    };
  }

  return { url, anonKey, error: null };
}

const config = validateSupabaseConfig();

export const isSupabaseConfigured = config.error === null;
export const supabaseConfigError = config.error;

export function getSupabaseConfigError(): string | null {
  return supabaseConfigError;
}

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(config.url, config.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
