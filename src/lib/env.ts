export type AppMode = 'demo' | 'supabase';
export type AuthMode = 'demo' | 'supabase';
export type UsersMode = 'demo' | 'supabase';
export type MinistriesMode = 'demo' | 'supabase';
export type EventsMode = 'demo' | 'supabase';
export type PlanningMode = 'demo' | 'supabase';
export type ServicesMode = 'demo' | 'supabase';
export type SettingsMode = 'demo' | 'supabase';
export type NotificationsMode = 'demo' | 'supabase';

/**
 * Modo de ejecución efectivo resuelto a partir de VITE_APP_MODE y los 8 flags modulares:
 * - intentional_demo: todos los módulos y VITE_APP_MODE en modo demostración.
 * - modular_supabase: los 8 módulos operativos en supabase (independiente de VITE_APP_MODE).
 *   Nunca carga demoRepository, nunca escribe vc_demo_state_v1 y nunca invoca
 *   el loadState() global incompleto de supabaseRepository.
 * - mixed: combinación parcial de módulos demo y supabase (entorno de transición/desarrollo).
 */
export type PlatformRuntimeMode =
  | 'intentional_demo'
  | 'modular_supabase'
  | 'mixed';

export const MAIN_ORGANIZATION_ID = 'd305a995-0e4b-4b09-a095-7d02a2a17f01';
export const MAIN_ORGANIZATION_NAME = 'Iglesia Viña Los Ángeles';
export const INSTITUTIONAL_PRIMARY_COLOR = '#DC8541';

export type RawEnvLike = Record<string, string | boolean | undefined>;

export interface EnvConfig {
  mode: AppMode;
  authMode: AuthMode;
  usersMode: UsersMode;
  ministriesMode: MinistriesMode;
  eventsMode: EventsMode;
  planningMode: PlanningMode;
  servicesMode: ServicesMode;
  settingsMode: SettingsMode;
  notificationsMode: NotificationsMode;
  runtimeMode: PlatformRuntimeMode;
  allOperationalModulesSupabase: boolean;
  /**
   * Indica si se debe ejecutar demoRepository.loadState().
   * Siempre es false en modular_supabase y cuando VITE_APP_MODE=supabase.
   */
  shouldLoadDemoRepository: boolean;
  /**
   * Indica si se debe mostrar el distintivo «Modo demostración» en pantallas de autenticación.
   * Nunca se muestra cuando authMode='supabase' ni en modular_supabase.
   */
  shouldShowDemoIndicators: boolean;
  supabaseUrl: string;
  supabasePublishableKey: string;
  isSupabaseConfigured: boolean;
  configError: string | null;
}

function normalizeBinaryMode(value: string | boolean | undefined, fallback: AppMode): AppMode {
  if (value === undefined || value === null || String(value).trim() === '') {
    return fallback;
  }
  return String(value).trim().toLowerCase() === 'supabase' ? 'supabase' : 'demo';
}

export function resolveEnvConfig(rawEnv: RawEnvLike): EnvConfig {
  const mode = normalizeBinaryMode(rawEnv.VITE_APP_MODE, 'demo');
  const authMode: AuthMode = normalizeBinaryMode(rawEnv.VITE_AUTH_MODE, mode);
  const usersMode: UsersMode = normalizeBinaryMode(rawEnv.VITE_USERS_MODE, mode);
  const ministriesMode: MinistriesMode = normalizeBinaryMode(rawEnv.VITE_MINISTRIES_MODE, mode);
  const eventsMode: EventsMode = normalizeBinaryMode(rawEnv.VITE_EVENTS_MODE, mode);
  const planningMode: PlanningMode = normalizeBinaryMode(rawEnv.VITE_PLANNING_MODE, mode);
  const servicesMode: ServicesMode = normalizeBinaryMode(rawEnv.VITE_SERVICES_MODE, mode);
  const settingsMode: SettingsMode = normalizeBinaryMode(rawEnv.VITE_SETTINGS_MODE, mode);
  const notificationsMode: NotificationsMode = normalizeBinaryMode(
    rawEnv.VITE_NOTIFICATIONS_MODE,
    mode
  );

  const allOperationalModulesSupabase =
    authMode === 'supabase' &&
    usersMode === 'supabase' &&
    ministriesMode === 'supabase' &&
    eventsMode === 'supabase' &&
    planningMode === 'supabase' &&
    servicesMode === 'supabase' &&
    settingsMode === 'supabase' &&
    notificationsMode === 'supabase';

  const anyModuleSupabase =
    authMode === 'supabase' ||
    usersMode === 'supabase' ||
    ministriesMode === 'supabase' ||
    eventsMode === 'supabase' ||
    planningMode === 'supabase' ||
    servicesMode === 'supabase' ||
    settingsMode === 'supabase' ||
    notificationsMode === 'supabase';

  const runtimeMode: PlatformRuntimeMode = allOperationalModulesSupabase
    ? 'modular_supabase'
    : !anyModuleSupabase && mode === 'demo'
    ? 'intentional_demo'
    : 'mixed';

  // En modo real modular jamás se carga demoRepository ni se crea vc_demo_state_v1.
  // En modo mixto con VITE_APP_MODE=demo se preserva compatibilidad con módulos locales pendientes.
  // Con VITE_APP_MODE=supabase nunca se ejecuta demoRepository (ni el stub incompleto supabaseRepository).
  const shouldLoadDemoRepository =
    runtimeMode === 'intentional_demo' || (runtimeMode === 'mixed' && mode === 'demo');

  // En autenticación real o en modo real modular jamás se muestra el distintivo «Modo demostración».
  const shouldShowDemoIndicators =
    runtimeMode === 'intentional_demo' || (runtimeMode === 'mixed' && authMode === 'demo');

  const supabaseUrl = String(rawEnv.VITE_SUPABASE_URL ?? '').trim();
  const supabasePublishableKey = String(rawEnv.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim();
  const requiresSupabase = mode === 'supabase' || anyModuleSupabase;

  if (requiresSupabase) {
    if (!supabaseUrl || !supabasePublishableKey) {
      return {
        mode,
        authMode,
        usersMode,
        ministriesMode,
        eventsMode,
        planningMode,
        servicesMode,
        settingsMode,
        notificationsMode,
        runtimeMode,
        allOperationalModulesSupabase,
        shouldLoadDemoRepository,
        shouldShowDemoIndicators,
        supabaseUrl,
        supabasePublishableKey,
        isSupabaseConfigured: false,
        configError:
          'Supabase está habilitado en el entorno (VITE_AUTH_MODE, VITE_USERS_MODE, VITE_MINISTRIES_MODE, VITE_EVENTS_MODE, VITE_PLANNING_MODE, VITE_SERVICES_MODE, VITE_SETTINGS_MODE, VITE_NOTIFICATIONS_MODE o VITE_APP_MODE), pero faltan VITE_SUPABASE_URL o VITE_SUPABASE_PUBLISHABLE_KEY.',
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
        ministriesMode,
        eventsMode,
        planningMode,
        servicesMode,
        settingsMode,
        notificationsMode,
        runtimeMode,
        allOperationalModulesSupabase,
        shouldLoadDemoRepository,
        shouldShowDemoIndicators,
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
      ministriesMode,
      eventsMode,
      planningMode,
      servicesMode,
      settingsMode,
      notificationsMode,
      runtimeMode,
      allOperationalModulesSupabase,
      shouldLoadDemoRepository,
      shouldShowDemoIndicators,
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
    ministriesMode: 'demo',
    eventsMode: 'demo',
    planningMode: 'demo',
    servicesMode: 'demo',
    settingsMode: 'demo',
    notificationsMode: 'demo',
    runtimeMode: 'intentional_demo',
    allOperationalModulesSupabase: false,
    shouldLoadDemoRepository: true,
    shouldShowDemoIndicators: true,
    supabaseUrl,
    supabasePublishableKey,
    isSupabaseConfigured: false,
    configError: null,
  };
}

export function getEnvConfig(): EnvConfig {
  return resolveEnvConfig(import.meta.env as RawEnvLike);
}
