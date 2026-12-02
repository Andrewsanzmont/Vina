export type AppMode = 'demo' | 'supabase';
export type AuthMode = 'demo' | 'supabase';
export type UsersMode = 'demo' | 'supabase';

export const MAIN_ORGANIZATION_ID = 'd305a995-0e4b-4b09-a095-7d02a2a17f01';
export const MAIN_ORGANIZATION_NAME = 'Iglesia Viña Los Ángeles';

export interface EnvConfig {
  mode: AppMode;
  authMode: AuthMode;
  usersMode: UsersMode;
  supabaseUrl: string;
  supabasePublishableKey: string;
  isSupabaseConfigured: boolean;
  configError: string | null;
}

export function getEnvConfig(): EnvConfig {
  const rawMode = (import.meta.env.VITE_APP_MODE ?? 'demo').toString().trim().toLowerCase();
  const mode: AppMode = rawMode === 'supabase' ? 'supabase' : 'demo';

  const rawAuthMode = (import.meta.env.VITE_AUTH_MODE ?? mode).toString().trim().toLowerCase();
  const authMode: AuthMode = rawAuthMode === 'supabase' ? 'supabase' : 'demo';

  const rawUsersMode = (import.meta.env.VITE_USERS_MODE ?? mode).toString().trim().toLowerCase();
  const usersMode: UsersMode = rawUsersMode === 'supabase' ? 'supabase' : 'demo';

  const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').toString().trim();
  const supabasePublishableKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '')
    .toString()
    .trim();

  const requiresSupabase =
    mode === 'supabase' || authMode === 'supabase' || usersMode === 'supabase';

  if (requiresSupabase) {
    if (!supabaseUrl || !supabasePublishableKey) {
      return {
        mode,
        authMode,
        usersMode,
        supabaseUrl,
        supabasePublishableKey,
        isSupabaseConfigured: false,
        configError:
          'Supabase está habilitado en el entorno (VITE_AUTH_MODE, VITE_USERS_MODE o VITE_APP_MODE), pero faltan VITE_SUPABASE_URL o VITE_SUPABASE_PUBLISHABLE_KEY.',
      };
    }
    try {
      const parsed = new URL(supabaseUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new Error('Protocolo inválido');
      }
    } catch {
      return {
        mode,
        authMode,
        usersMode,
        supabaseUrl,
        supabasePublishableKey,
        isSupabaseConfigured: false,
        configError: 'VITE_SUPABASE_URL no tiene un formato de URL válido.',
      };
    }
    return {
      mode,
      authMode,
      usersMode,
      supabaseUrl,
      supabasePublishableKey,
      isSupabaseConfigured: true,
      configError: null,
    };
  }

  return {
    mode: 'demo',
    authMode: 'demo',
    usersMode: 'demo',
    supabaseUrl,
    supabasePublishableKey,
    isSupabaseConfigured: false,
    configError: null,
  };
}
