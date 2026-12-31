import fs from 'node:fs';
import path from 'node:path';
import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEMO_ACTIVE_PROFILE_STORAGE_KEY,
  DEMO_QUERY_KEY,
  DEMO_STATE_STORAGE_KEY,
  THEME_STORAGE_KEY,
  cleanupQueryClientCaches,
  clearPrivateThemeStorage,
  executeSessionCleanup,
  isPrivateQueryKey,
  purgeHistoricalDemoStorage,
  type StorageLike,
} from '../lib/sessionCleanup';
import {
  attachSessionRevalidationListeners,
  createSessionRevalidationController,
  type RevalidationDocumentTarget,
  type RevalidationEventTarget,
} from '../lib/sessionRevalidation';
import * as supabaseAuthService from '../services/supabase/supabaseAuthService';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  const removed: string[] = [];

  const storage: StorageLike & { dump: () => Record<string, string>; removed: string[] } = {
    getItem: (key) => (map.has(key) ? map.get(key)! : null),
    removeItem: (key) => {
      removed.push(key);
      map.delete(key);
    },
    dump: () => Object.fromEntries(map.entries()),
    removed,
  };

  return storage;
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createFakeEventTarget() {
  const listeners = new Map<string, Set<EventListener>>();
  const target: RevalidationEventTarget = {
    addEventListener: (type, listener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener: (type, listener) => {
      listeners.get(type)?.delete(listener);
    },
  };
  const dispatch = (type: string, event: Partial<Event & PageTransitionEvent> = {}) => {
    for (const listener of listeners.get(type) ?? []) {
      listener(event as Event);
    }
  };
  return { target, dispatch };
}

function seedAdminCaches(queryClient: QueryClient) {
  const keys = [
    ['supabase-admin-users', 'org-1'],
    ['supabase-audit-logs', 'org-1'],
    ['supabase-planning', 'min-1'],
    ['supabase-leader-ops', 'org-1'],
    ['supabase-ministries', 'org-1'],
    ['supabase-events', 'org-1'],
    ['supabase-event-detail', 'evt-1'],
    ['supabase-my-calendar', 'org-1', 'admin-1'],
    ['supabase-availability', 'org-1', 'admin-1'],
    ['supabase-replacements', 'org-1'],
    ['supabase-notifications', 'org-1', 'admin-1'],
    ['supabase-notifications-unread-count', 'org-1', 'admin-1'],
    ['supabase-notifications-recent', 'org-1', 'admin-1'],
    ['supabase-notification-stats', 'org-1', 'admin-1'],
    ['supabase-org-settings', 'org-1'],
    ['supabase-organization', 'org-1'],
    ['supabase-role-compatibility', 'org-1'],
    [DEMO_QUERY_KEY, 'supabase'],
  ];

  for (const key of keys) {
    queryClient.setQueryData(key, { secretFrom: 'admin-1', key: key[0] });
  }
  queryClient.setQueryData(['public-institutional-info'], { church: 'Iglesia Viña Los Ángeles' });
}

describe('ETAPA 14.3B — Limpieza segura de sesiones, cachés y datos residuales (AUD-004)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('clasifica correctamente claves privadas vs públicas en React Query', () => {
    expect(isPrivateQueryKey(['supabase-admin-users', 'org-1'])).toBe(true);
    expect(isPrivateQueryKey(['supabase-audit-logs'])).toBe(true);
    expect(isPrivateQueryKey([DEMO_QUERY_KEY, 'supabase'], { includeDemoState: true })).toBe(true);
    expect(isPrivateQueryKey([DEMO_QUERY_KEY, 'demo'], { includeDemoState: false })).toBe(false);
    expect(isPrivateQueryKey(['public-institutional-info'], { includeDemoState: true })).toBe(
      false
    );
  });

  it('logout de administrador elimina todos los cachés privados y mutaciones, limpia vc-theme y conserva recursos públicos y tokens de terceros', () => {
    const queryClient = new QueryClient();
    seedAdminCaches(queryClient);

    // Registramos una mutación previa del administrador
    queryClient.getMutationCache().build(queryClient, {
      mutationKey: ['validate-user', 'admin-1'],
      mutationFn: async () => 'ok',
    });
    expect(queryClient.getMutationCache().getAll().length).toBe(1);

    const storage = createMemoryStorage({
      [THEME_STORAGE_KEY]: 'dark',
      [DEMO_STATE_STORAGE_KEY]: '{"schema_version":1}',
      [DEMO_ACTIVE_PROFILE_STORAGE_KEY]: 'demo-admin',
      'sb-xyz-auth-token': '{"access_token":"managed-by-sdk"}',
      'other-app-key': 'do-not-touch',
    });

    const resetRevalidation = vi.fn();
    const clearSessionState = vi.fn();
    const clearLastSavedAt = vi.fn();
    const resetTheme = vi.fn();

    const result = executeSessionCleanup({
      reason: 'logout',
      runtimeMode: 'modular_supabase',
      isSupabaseAuth: true,
      queryClient,
      storage,
      resetRevalidation,
      clearSessionState,
      clearLastSavedAt,
      resetTheme,
    });

    expect(result.ok).toBe(true);
    expect(result.clearedTheme).toBe(true);
    expect(result.removedDemoKeys).toEqual([
      DEMO_STATE_STORAGE_KEY,
      DEMO_ACTIVE_PROFILE_STORAGE_KEY,
    ]);

    // Callbacks de estado ejecutados
    expect(resetRevalidation).toHaveBeenCalledTimes(1);
    expect(clearSessionState).toHaveBeenCalledTimes(1);
    expect(clearLastSavedAt).toHaveBeenCalledTimes(1);
    expect(resetTheme).toHaveBeenCalledTimes(1);

    // Ningún dato privado ni demo residual en React Query
    expect(queryClient.getQueryData(['supabase-admin-users', 'org-1'])).toBeUndefined();
    expect(queryClient.getQueryData(['supabase-audit-logs', 'org-1'])).toBeUndefined();
    expect(queryClient.getQueryData(['supabase-planning', 'min-1'])).toBeUndefined();
    expect(queryClient.getQueryData([DEMO_QUERY_KEY, 'supabase'])).toBeUndefined();
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0);

    // Recurso público preservado
    expect(queryClient.getQueryData(['public-institutional-info'])).toEqual({
      church: 'Iglesia Viña Los Ángeles',
    });

    // No se borran tokens del SDK de Supabase ni claves de terceros
    expect(storage.dump()).toEqual({
      'sb-xyz-auth-token': '{"access_token":"managed-by-sdk"}',
      'other-app-key': 'do-not-touch',
    });
  });

  it('cambio de administrador a servidor común y cambio entre usuarios no deja información residual ni hereda tema', () => {
    const queryClient = new QueryClient();
    seedAdminCaches(queryClient);
    let currentUserState: { id: string; role: string } | null = {
      id: 'admin-1',
      role: 'general_admin',
    };
    let activeTheme = 'dark';

    const storage = createMemoryStorage({
      [THEME_STORAGE_KEY]: 'dark',
    });

    const cleanupRes = executeSessionCleanup({
      reason: 'user_switch',
      runtimeMode: 'modular_supabase',
      isSupabaseAuth: true,
      queryClient,
      storage,
      clearSessionState: () => {
        currentUserState = null;
      },
      resetTheme: () => {
        activeTheme = 'light';
      },
    });

    expect(cleanupRes.ok).toBe(true);
    expect(currentUserState).toBeNull();
    expect(activeTheme).toBe('light');
    expect(storage.getItem(THEME_STORAGE_KEY)).toBeNull();

    // Ninguna query privada del usuario A sigue visible para el servidor común B
    const remainingPrivate = queryClient
      .getQueryCache()
      .getAll()
      .filter((q) => String(q.queryKey[0] ?? '').startsWith('supabase-'));
    expect(remainingPrivate).toHaveLength(0);

    // Usuario B inicia sesión con sus propios datos
    currentUserState = { id: 'server-2', role: 'server' };
    queryClient.setQueryData(['supabase-my-calendar', 'org-1', 'server-2'], {
      owner: 'server-2',
    });
    expect(queryClient.getQueryData(['supabase-admin-users', 'org-1'])).toBeUndefined();
    expect(queryClient.getQueryData(['supabase-audit-logs', 'org-1'])).toBeUndefined();
    expect(queryClient.getQueryData(['supabase-my-calendar', 'org-1', 'server-2'])).toEqual({
      owner: 'server-2',
    });
  });

  it('purgeHistoricalDemoStorage elimina claves demo solo en modular_supabase y preserva intentional_demo', () => {
    const initial = {
      [DEMO_STATE_STORAGE_KEY]: '{"demo":true}',
      [DEMO_ACTIVE_PROFILE_STORAGE_KEY]: 'matias-id',
      [THEME_STORAGE_KEY]: 'dark',
      'sb-proj-auth-token': 'token',
      'app-externa': 'valor',
    };

    // En modo intentional_demo no elimina nada
    const demoStorage = createMemoryStorage(initial);
    const demoRes = purgeHistoricalDemoStorage('intentional_demo', demoStorage);
    expect(demoRes.executed).toBe(false);
    expect(demoRes.removedKeys).toEqual([]);
    expect(demoStorage.dump()).toEqual(initial);

    // En modo modular_supabase elimina exclusivamente las 2 claves históricas demo
    const realStorage = createMemoryStorage(initial);
    const realRes = purgeHistoricalDemoStorage('modular_supabase', realStorage);
    expect(realRes.executed).toBe(true);
    expect(realRes.removedKeys).toEqual([
      DEMO_STATE_STORAGE_KEY,
      DEMO_ACTIVE_PROFILE_STORAGE_KEY,
    ]);
    expect(realStorage.dump()).toEqual({
      [THEME_STORAGE_KEY]: 'dark',
      'sb-proj-auth-token': 'token',
      'app-externa': 'valor',
    });
  });

  it('en modo intentional_demo el cierre de sesión preserva platform-state', () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData([DEMO_QUERY_KEY, 'demo'], { seed: true });
    queryClient.setQueryData(['supabase-events', 'org-1'], { stale: true });

    executeSessionCleanup({
      reason: 'logout',
      runtimeMode: 'intentional_demo',
      isSupabaseAuth: false,
      queryClient,
      storage: createMemoryStorage({ [THEME_STORAGE_KEY]: 'dark' }),
    });

    expect(queryClient.getQueryData([DEMO_QUERY_KEY, 'demo'])).toEqual({ seed: true });
    expect(queryClient.getQueryData(['supabase-events', 'org-1'])).toBeUndefined();
  });

  it('cancela consultas pendientes evitando que una respuesta tardía reinyecte datos del usuario anterior', async () => {
    const queryClient = new QueryClient();
    const deferred = createDeferred<{ privateEmail: string }>();

    const queryPromise = queryClient
      .fetchQuery({
        queryKey: ['supabase-admin-users', 'org-1'],
        queryFn: () => deferred.promise,
      })
      .catch(() => null);

    // Mientras la consulta está en vuelo, el usuario A cierra sesión
    cleanupQueryClientCaches(queryClient, {
      includeDemoState: true,
      clearMutations: true,
    });

    // Ahora llega la respuesta tardía del servidor
    deferred.resolve({ privateEmail: 'admin-secreto@vinalosangeles.cl' });
    await queryPromise;

    // El caché debe permanecer vacío: la respuesta tardía no debe quedar almacenada
    expect(queryClient.getQueryData(['supabase-admin-users', 'org-1'])).toBeUndefined();
  });

  it('en pérdida de membresía limpia datos privados pero mantiene la preferencia visual del mismo usuario', () => {
    const queryClient = new QueryClient();
    seedAdminCaches(queryClient);
    const storage = createMemoryStorage({ [THEME_STORAGE_KEY]: 'dark' });
    const resetTheme = vi.fn();

    executeSessionCleanup({
      reason: 'membership_lost',
      runtimeMode: 'modular_supabase',
      isSupabaseAuth: true,
      queryClient,
      storage,
      resetTheme,
    });

    expect(queryClient.getQueryData(['supabase-admin-users', 'org-1'])).toBeUndefined();
    expect(queryClient.getQueryData(['supabase-events', 'org-1'])).toBeUndefined();
    expect(resetTheme).not.toHaveBeenCalled();
    expect(storage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });

  it('es idempotente y tolera errores de acceso a localStorage sin dejar estado privado en memoria', () => {
    const queryClient = new QueryClient();
    seedAdminCaches(queryClient);
    let inMemorySession: string | null = 'active-admin';

    const failingStorage: StorageLike = {
      getItem: () => 'value',
      removeItem: () => {
        throw new Error('SecurityError: storage blocked');
      },
    };

    const res1 = executeSessionCleanup({
      reason: 'signed_out',
      runtimeMode: 'modular_supabase',
      isSupabaseAuth: true,
      queryClient,
      storage: failingStorage,
      clearSessionState: () => {
        inMemorySession = null;
      },
    });

    expect(inMemorySession).toBeNull();
    expect(queryClient.getQueryData(['supabase-admin-users', 'org-1'])).toBeUndefined();
    expect(res1.ok).toBe(false);
    expect(res1.errors.length).toBeGreaterThan(0);

    // Segunda ejecución idempotente sobre estado ya limpio
    const res2 = executeSessionCleanup({
      reason: 'signed_out',
      runtimeMode: 'modular_supabase',
      isSupabaseAuth: true,
      queryClient,
      storage: createMemoryStorage(),
      clearSessionState: () => {
        inMemorySession = null;
      },
    });
    expect(res2.ok).toBe(true);
    expect(inMemorySession).toBeNull();
  });

  it('maneja bfcache (pageshow persisted) y retorno de pestaña simultánea integrados con revalidación 14.3A', async () => {
    const win = createFakeEventTarget();
    const docTarget = createFakeEventTarget();
    const doc: RevalidationDocumentTarget = {
      ...docTarget.target,
      visibilityState: 'hidden',
    };
    const queryClient = new QueryClient();
    seedAdminCaches(queryClient);

    let sessionActive = true;
    let activeUserId: string | null = 'admin-1';

    const controller = createSessionRevalidationController({
      isOnline: () => true,
      hasActiveSession: () => sessionActive,
      runCheck: async () => {
        // Simulamos que en otra pestaña cerró sesión el usuario
        sessionActive = false;
        executeSessionCleanup({
          reason: 'signed_out',
          runtimeMode: 'modular_supabase',
          isSupabaseAuth: true,
          queryClient,
          storage: createMemoryStorage({ [THEME_STORAGE_KEY]: 'dark' }),
          clearSessionState: () => {
            activeUserId = null;
          },
        });
        return null;
      },
    });

    const cleanupListeners = attachSessionRevalidationListeners(win.target, doc, controller);

    // Restauración desde bfcache
    win.dispatch('pageshow', { persisted: true });
    await Promise.resolve();
    await Promise.resolve();

    expect(activeUserId).toBeNull();
    expect(queryClient.getQueryData(['supabase-admin-users', 'org-1'])).toBeUndefined();

    // Retorno posterior a la pestaña ya sin sesión no vuelve a consultar
    const spy = vi.spyOn(controller, 'trigger');
    doc.visibilityState = 'visible';
    docTarget.dispatch('visibilitychange');
    expect(spy).toHaveBeenCalledWith('visibility');
    expect(activeUserId).toBeNull();

    cleanupListeners();
  });

  it('clearPrivateThemeStorage no falla si el almacenamiento no existe', () => {
    expect(clearPrivateThemeStorage(null)).toEqual({ cleared: false });
  });

  it('verifica en código fuente: sin clear() global, logout fail-closed ante error de red, sessionEpochRef, PWA NetworkOnly y alcance actual de signOutSupabase', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const platformSource = fs.readFileSync(
      path.join(srcRoot, 'contexts/PlatformContext.tsx'),
      'utf8'
    );
    const cleanupSource = fs.readFileSync(
      path.join(srcRoot, 'lib/sessionCleanup.ts'),
      'utf8'
    );
    const authServiceSource = fs.readFileSync(
      path.join(srcRoot, 'services/supabase/supabaseAuthService.ts'),
      'utf8'
    );
    const viteConfigSource = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf8');

    // Nunca se usa clear() indiscriminado sobre localStorage o sessionStorage
    expect(cleanupSource).not.toContain('localStorage.clear(');
    expect(cleanupSource).not.toContain('sessionStorage.clear(');
    expect(platformSource).not.toContain('localStorage.clear(');
    expect(platformSource).not.toContain('sessionStorage.clear(');

    // Logout en modo Supabase limpia localmente en finally incluso ante error de red
    expect(platformSource).toContain('await performSupabaseSignOut(scope);');
    expect(platformSource).toContain('no fue posible confirmar el cierre de sesión en este dispositivo');
    expect(platformSource).toContain("{ reason: 'logout' }");

    // sessionEpochRef protege actualizaciones de perfil y preferencias contra respuestas cruzadas
    expect(platformSource).toContain('sessionEpochRef.current !== startEpoch');

    // PWA mantiene NetworkOnly para Supabase y OAuth (no cachea respuestas privadas)
    expect(viteConfigSource).toContain("handler: 'NetworkOnly'");
    expect(viteConfigSource).toContain('supabase\\.co');
    expect(viteConfigSource).toContain('accounts\\.google\\.com');

    // Recuperación de contraseña preservada y signOutSupabase aplica alcance local por defecto (ETAPA 14.3C)
    expect(typeof supabaseAuthService.signOutSupabase).toBe('function');
    expect(typeof supabaseAuthService.performSupabaseSignOut).toBe('function');
    expect(authServiceSource).toContain("signOutSupabase(scope: SignOutScope = 'local')");
    expect(authServiceSource).toContain('client.auth.signOut({ scope })');
    expect(authServiceSource).toContain("client.auth.signOut({ scope: 'local' })");
    expect(authServiceSource).toContain("client.auth.signOut({ scope: 'global' })");
    expect(platformSource).toContain("event === 'PASSWORD_RECOVERY'");
  });
});
