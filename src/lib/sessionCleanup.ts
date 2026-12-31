import type { QueryClient, QueryKey } from '@tanstack/react-query';
import type { PlatformRuntimeMode } from './env';

export const DEMO_STATE_STORAGE_KEY = 'vc_demo_state_v1' as const;
export const DEMO_ACTIVE_PROFILE_STORAGE_KEY = 'vc_demo_active_profile_id' as const;
export const THEME_STORAGE_KEY = 'vc-theme' as const;

export const HISTORICAL_DEMO_STORAGE_KEYS = [
  DEMO_STATE_STORAGE_KEY,
  DEMO_ACTIVE_PROFILE_STORAGE_KEY,
] as const;

export const PRIVATE_QUERY_KEY_PREFIX = 'supabase-' as const;
export const DEMO_QUERY_KEY = 'platform-state' as const;

export type SessionCleanupReason =
  | 'logout'
  | 'signed_out'
  | 'user_switch'
  | 'session_invalid'
  | 'membership_lost';

export interface StorageLike {
  getItem: (key: string) => string | null;
  removeItem: (key: string) => void;
}

export interface HistoricalDemoPurgeResult {
  executed: boolean;
  removedKeys: string[];
  errors: string[];
}

export interface SessionCleanupResult {
  ok: boolean;
  reason: SessionCleanupReason;
  removedDemoKeys: string[];
  clearedTheme: boolean;
  errors: string[];
}

export function getDefaultLocalStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Elimina exclusivamente las claves históricas de demostración pertenecientes
 * a Viña Connect cuando la aplicación se ejecuta en modo modular_supabase.
 * Nunca afecta al modo intentional_demo, ni a tokens de Supabase ni a claves de terceros.
 */
export function purgeHistoricalDemoStorage(
  runtimeMode: PlatformRuntimeMode,
  storage: StorageLike | null = getDefaultLocalStorage()
): HistoricalDemoPurgeResult {
  if (runtimeMode !== 'modular_supabase') {
    return { executed: false, removedKeys: [], errors: [] };
  }
  if (!storage) {
    return { executed: true, removedKeys: [], errors: [] };
  }

  const removedKeys: string[] = [];
  const errors: string[] = [];

  for (const key of HISTORICAL_DEMO_STORAGE_KEYS) {
    try {
      if (storage.getItem(key) !== null) {
        storage.removeItem(key);
        removedKeys.push(key);
      }
    } catch (err) {
      errors.push(
        `No se pudo eliminar la clave histórica ${key}: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
  }

  return { executed: true, removedKeys, errors };
}

/**
 * Retira la preferencia visual privada guardada en el navegador para evitar
 * que el siguiente usuario en un dispositivo compartido herede el tema anterior.
 * No modifica las preferencias almacenadas en Supabase.
 */
export function clearPrivateThemeStorage(
  storage: StorageLike | null = getDefaultLocalStorage()
): { cleared: boolean; error?: string } {
  if (!storage) return { cleared: false };
  try {
    if (storage.getItem(THEME_STORAGE_KEY) !== null) {
      storage.removeItem(THEME_STORAGE_KEY);
    }
    return { cleared: true };
  } catch (err) {
    return {
      cleared: false,
      error: `No se pudo limpiar la preferencia local de apariencia: ${
        err instanceof Error ? err.message : String(err)
      }`,
    };
  }
}

export function isPrivateQueryKey(
  queryKey: QueryKey,
  options?: { includeDemoState?: boolean }
): boolean {
  const head = String(queryKey[0] ?? '');
  if (head.startsWith(PRIVATE_QUERY_KEY_PREFIX)) {
    return true;
  }
  if (options?.includeDemoState && head === DEMO_QUERY_KEY) {
    return true;
  }
  return false;
}

/**
 * Cancela consultas en curso, elimina datos privados en caché de React Query y
 * limpia la caché de mutaciones para impedir que respuestas tardías o mutaciones
 * del usuario anterior afecten la siguiente sesión. Preserva cachés públicas.
 */
export function cleanupQueryClientCaches(
  queryClient: Pick<QueryClient, 'cancelQueries' | 'removeQueries' | 'getMutationCache'>,
  options?: {
    includeDemoState?: boolean;
    prefixesToRemove?: readonly string[];
    clearMutations?: boolean;
  }
): void {
  const includeDemoState = options?.includeDemoState ?? false;
  const prefixes = options?.prefixesToRemove;

  const predicate = (query: { queryKey: QueryKey }) => {
    if (prefixes && prefixes.length > 0 && !prefixes.includes('*')) {
      return prefixes.includes(String(query.queryKey[0] ?? ''));
    }
    return isPrivateQueryKey(query.queryKey, { includeDemoState });
  };

  void queryClient.cancelQueries({ predicate });
  queryClient.removeQueries({ predicate });

  if (options?.clearMutations !== false) {
    try {
      queryClient.getMutationCache().clear();
    } catch {
      // ignore if test double omits mutation cache
    }
  }
}

export interface ExecuteSessionCleanupOptions {
  reason: SessionCleanupReason;
  runtimeMode: PlatformRuntimeMode;
  isSupabaseAuth: boolean;
  queryClient: Pick<QueryClient, 'cancelQueries' | 'removeQueries' | 'getMutationCache'>;
  storage?: StorageLike | null;
  resetRevalidation?: () => void;
  clearSessionState?: () => void;
  clearLastSavedAt?: () => void;
  resetTheme?: () => void;
}

/**
 * Limpieza centralizada, reutilizable e idempotente de sesiones, cachés y
 * datos residuales en memoria y almacenamiento local de Viña Connect.
 * No ejecuta borrados globales del almacenamiento del navegador y nunca
 * elimina manualmente tokens administrados por el SDK oficial de Supabase.
 */
export function executeSessionCleanup(
  options: ExecuteSessionCleanupOptions
): SessionCleanupResult {
  const {
    reason,
    runtimeMode,
    isSupabaseAuth,
    queryClient,
    storage = getDefaultLocalStorage(),
    resetRevalidation,
    clearSessionState,
    clearLastSavedAt,
    resetTheme,
  } = options;

  const errors: string[] = [];

  // 1. Detener/resetear revalidación en curso antes de retirar datos
  try {
    resetRevalidation?.();
  } catch (err) {
    errors.push(
      `No se pudo reiniciar el controlador de revalidación: ${
        err instanceof Error ? err.message : String(err)
      }`
    );
  }

  // 2. Retirar estado privado en memoria inmediatamente (cero fotogramas residuales)
  clearSessionState?.();
  clearLastSavedAt?.();

  // 3. Cancelar consultas activas, eliminar cachés privadas y limpiar mutaciones
  try {
    cleanupQueryClientCaches(queryClient, {
      includeDemoState: runtimeMode === 'modular_supabase',
      clearMutations: true,
    });
  } catch (err) {
    errors.push(
      `No se pudieron limpiar los cachés de consultas: ${
        err instanceof Error ? err.message : String(err)
      }`
    );
  }

  // 4. Limpiar apariencia privada solo cuando cambia/termina la identidad autenticada
  // (en pérdida de membresía el mismo usuario sigue viendo su página de estado)
  let clearedTheme = false;
  const shouldResetTheme =
    isSupabaseAuth &&
    (reason === 'logout' ||
      reason === 'signed_out' ||
      reason === 'user_switch' ||
      reason === 'session_invalid');

  if (shouldResetTheme) {
    const themeRes = clearPrivateThemeStorage(storage);
    clearedTheme = themeRes.cleared;
    if (themeRes.error) {
      errors.push(themeRes.error);
    }
    try {
      resetTheme?.();
    } catch {
      // ignore UI callback errors during cleanup
    }
  }

  // 5. En modo real modular garantizar la ausencia de claves históricas demo
  const purgeRes = purgeHistoricalDemoStorage(runtimeMode, storage);
  if (purgeRes.errors.length > 0) {
    errors.push(...purgeRes.errors);
  }

  return {
    ok: errors.length === 0,
    reason,
    removedDemoKeys: purgeRes.removedKeys,
    clearedTheme,
    errors,
  };
}
