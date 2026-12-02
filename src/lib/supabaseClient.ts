import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getEnvConfig } from './env';

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient {
  const env = getEnvConfig();
  if (!env.isSupabaseConfigured) {
    throw new Error(
      env.configError ??
        'Supabase no está configurado en el entorno actual.'
    );
  }
  if (!cachedClient) {
    cachedClient = createClient(env.supabaseUrl, env.supabasePublishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return cachedClient;
}
