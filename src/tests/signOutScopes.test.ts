import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import {
  THEME_STORAGE_KEY,
  executeSessionCleanup,
  type StorageLike,
} from '../lib/sessionCleanup';
import {
  attachSessionRevalidationListeners,
  createSessionRevalidationController,
  type RevalidationDocumentTarget,
  type RevalidationEventTarget,
} from '../lib/sessionRevalidation';
import * as supabaseClientModule from '../lib/supabaseClient';
import {
  performSupabaseSignOut,
  signOutSupabase,
  type SignOutScope,
} from '../services/supabase/supabaseAuthService';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  const removed: string[] = [];

  const storage: StorageLike & {
    setItem: (key: string, value: string) => void;
    dump: () => Record<string, string>;
    removed: string[];
  } = {
    getItem: (key) => (map.has(key) ? map.get(key)! : null),
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      removed.push(key);
      map.delete(key);
    },
    dump: () => Object.fromEntries(map.entries()),
    removed,
  };

  return storage;
}

function createFakeEventTarget(): RevalidationEventTarget & {
  emit: (event: string, payload?: Event) => void;
} {
  const listeners = new Map<string, Set<EventListener>>();
  return {
    addEventListener(event, handler) {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(handler);
    },
    removeEventListener(event, handler) {
      listeners.get(event)?.delete(handler);
    },
    emit(event, payload) {
      for (const fn of listeners.get(event) ?? []) {
        fn((payload ?? {}) as Event);
      }
    },
  };
}

function createFakeDocumentTarget(
  initialState: 'visible' | 'hidden' = 'visible'
): RevalidationDocumentTarget & { setVisibility: (next: 'visible' | 'hidden') => void } {
  const base = createFakeEventTarget();
  let state: 'visible' | 'hidden' = initialState;
  return {
    get visibilityState() {
      return state;
    },
    addEventListener: base.addEventListener,
    removeEventListener: base.removeEventListener,
    setVisibility(next) {
      state = next;
      base.emit('visibilitychange');
    },
  };
}

function createMockSignOutClient(
  impl?: (options?: { scope?: SignOutScope }) => Promise<{ error: { message: string } | null }>
) {
  const calls: Array<{ scope?: SignOutScope }> = [];
  const signOut = vi.fn(async (options?: { scope?: SignOutScope }) => {
    calls.push(options ?? {});
    if (impl) return impl(options);
    return { error: null };
  });
  return {
    client: { auth: { signOut } },
    signOut,
    calls,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ETAPA 14.3C — Cierre de sesión local y global', () => {
  it('1. signOutSupabase utiliza alcance local por defecto y admite alcance global explícito', async () => {
    const localMock = createMockSignOutClient();
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(
      localMock.client as never
    );

    await expect(signOutSupabase()).resolves.toBeUndefined();
    expect(localMock.calls).toEqual([{ scope: 'local' }]);

    const globalMock = createMockSignOutClient();
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(
      globalMock.client as never
    );

    await expect(signOutSupabase('global')).resolves.toBeUndefined();
    expect(globalMock.calls).toEqual([{ scope: 'global' }]);
  });

  it('2. performSupabaseSignOut("local") confirma cierre local sin afectar otros dispositivos', async () => {
    const mock = createMockSignOutClient();
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(mock.client as never);

    const result = await performSupabaseSignOut('local');
    expect(mock.calls).toEqual([{ scope: 'local' }]);
    expect(result).toEqual({
      requestedScope: 'local',
      remoteConfirmed: true,
      localSessionCleared: true,
    });
  });

  it('3. performSupabaseSignOut("global") ejecuta revocación global cuando el servidor responde correctamente', async () => {
    const mock = createMockSignOutClient();
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(mock.client as never);

    const result = await performSupabaseSignOut('global');
    expect(mock.calls).toEqual([{ scope: 'global' }]);
    expect(result).toEqual({
      requestedScope: 'global',
      remoteConfirmed: true,
      localSessionCleared: true,
    });
  });

  it('4. error de red en cierre local no afirma revocación remota y distingue limpieza local', async () => {
    const netErrMock = createMockSignOutClient(async () => ({
      error: { message: 'Failed to fetch' },
    }));
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(
      netErrMock.client as never
    );

    const result = await performSupabaseSignOut('local');
    expect(netErrMock.calls).toEqual([{ scope: 'local' }]);
    expect(result.requestedScope).toBe('local');
    expect(result.remoteConfirmed).toBe(false);
    expect(result.localSessionCleared).toBe(true);
    expect(result.warning).toContain('no fue posible confirmar la revocación remota');
    expect(result.warning).not.toContain('revocaron todas');

    // Error inesperado (excepción lanzada) no afirma retiro completo de la sesión persistida
    const thrownMock = createMockSignOutClient(async () => {
      throw new Error('boom');
    });
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(
      thrownMock.client as never
    );

    const thrownResult = await performSupabaseSignOut('local');
    expect(thrownResult.remoteConfirmed).toBe(false);
    expect(thrownResult.localSessionCleared).toBe(false);
    expect(thrownResult.warning).not.toContain('Se cerró tu sesión en este dispositivo');
  });

  it('5. fallo de cierre global ejecuta inmediatamente fallback a scope: "local" y nunca afirma revocación global', async () => {
    // Caso A: global falla por red, local responde correctamente
    const mockA = createMockSignOutClient(async (opts) => {
      if (opts?.scope === 'global') {
        return { error: { message: 'Failed to fetch' } };
      }
      return { error: null };
    });
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(mockA.client as never);

    const resA = await performSupabaseSignOut('global');
    expect(mockA.calls.map((c) => c.scope)).toEqual(['global', 'local']);
    expect(resA.requestedScope).toBe('global');
    expect(resA.remoteConfirmed).toBe(false);
    expect(resA.localSessionCleared).toBe(true);
    expect(resA.warning).toContain('no fue posible confirmar la revocación de tus demás sesiones');

    // Caso B: global lanza excepción, local también falla con error transitorio
    const mockB = createMockSignOutClient(async (opts) => {
      if (opts?.scope === 'global') {
        throw new TypeError('NetworkError when attempting to fetch resource');
      }
      return { error: { message: '503 Service Unavailable' } };
    });
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(mockB.client as never);

    const resB = await performSupabaseSignOut('global');
    expect(mockB.calls.map((c) => c.scope)).toEqual(['global', 'local']);
    expect(resB.remoteConfirmed).toBe(false);
    expect(resB.localSessionCleared).toBe(true);
    expect(resB.warning).toContain('no fue posible confirmar la revocación de tus demás sesiones');

    // Caso C: global falla y el fallback local lanza excepción
    const mockC = createMockSignOutClient(async () => {
      throw new Error('storage lock error');
    });
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(mockC.client as never);

    const resC = await performSupabaseSignOut('global');
    expect(mockC.calls.map((c) => c.scope)).toEqual(['global', 'local']);
    expect(resC.remoteConfirmed).toBe(false);
    expect(resC.localSessionCleared).toBe(false);
    expect(resC.warning).toContain('ni el retiro completo de la sesión persistida');
  });

  it('6. persistencia tras recarga: fallback local evita restaurar la sesión anterior cuando global falla sin red', async () => {
    // Simula el contrato real de @supabase/auth-js@2.120.0 (GoTrueClient._signOut):
    // - local: limpia almacenamiento del dispositivo antes del request (incluso sin red)
    // - global: NO limpia almacenamiento si el request falla por red o 5xx
    let persistedDeviceASession: string | null = 'session-device-A';
    let remoteDeviceBSessionActive = true;
    const isOffline = true;

    const mock = createMockSignOutClient(async (opts) => {
      if (opts?.scope === 'local') {
        persistedDeviceASession = null;
        if (isOffline) return { error: { message: 'Failed to fetch' } };
        return { error: null };
      }
      if (isOffline) {
        return { error: { message: 'Failed to fetch' } };
      }
      persistedDeviceASession = null;
      remoteDeviceBSessionActive = false;
      return { error: null };
    });

    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(mock.client as never);

    const result = await performSupabaseSignOut('global');
    expect(mock.calls.map((c) => c.scope)).toEqual(['global', 'local']);
    expect(result.remoteConfirmed).toBe(false);
    expect(result.localSessionCleared).toBe(true);
    // Tras recargar el dispositivo A no queda sesión persistida
    expect(persistedDeviceASession).toBeNull();
    // Y no se afirma que el dispositivo B haya sido revocado
    expect(remoteDeviceBSessionActive).toBe(true);
    expect(result.warning).not.toMatch(/se revocaron todas|otros dispositivos fueron cerrados/i);
  });

  it('7. limpieza de datos privados preserva claves ajenas y nunca usa clear() ni borra tokens Supabase', () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(['supabase-ministries'], [{ id: 'm1', name: 'Alabanza' }]);
    queryClient.setQueryData(['supabase-notifications', 'user-a'], [{ id: 'n1' }]);

    const storage = createMemoryStorage({
      [THEME_STORAGE_KEY]: 'dark',
      'sb-proj-auth-token': '{"access_token":"managed-by-sdk"}',
      'otra-app-config': 'keep-me',
    });

    let themeResetCount = 0;
    let sessionState = 'user-a';

    executeSessionCleanup({
      reason: 'logout',
      runtimeMode: 'modular_supabase',
      isSupabaseAuth: true,
      queryClient,
      storage,
      clearSessionState: () => {
        sessionState = '';
      },
      resetTheme: () => {
        themeResetCount += 1;
      },
    });

    expect(sessionState).toBe('');
    expect(themeResetCount).toBe(1);
    expect(queryClient.getQueryData(['supabase-ministries'])).toBeUndefined();
    expect(queryClient.getQueryData(['supabase-notifications', 'user-a'])).toBeUndefined();
    // No toca claves gestionadas por Supabase ni de otras aplicaciones
    expect(storage.dump()).toEqual({
      'sb-proj-auth-token': '{"access_token":"managed-by-sdk"}',
      'otra-app-config': 'keep-me',
    });
  });

  it('8. recuperación de conexión, pestañas simultáneas y cambio de identidad tras cerrar sesión', async () => {
    const tabAQueries = new QueryClient();
    const tabBQueries = new QueryClient();
    tabAQueries.setQueryData(['supabase-events'], [{ id: 'e1', title: 'Culto privado A' }]);
    tabBQueries.setQueryData(['supabase-events'], [{ id: 'e1', title: 'Culto privado A' }]);

    let currentSessionUser: string | null = 'user-a';
    const revalidateSpy = vi.fn(async () => undefined);
    const controller = createSessionRevalidationController({
      hasActiveSession: () => currentSessionUser !== null,
      isOnline: () => true,
      runCheck: revalidateSpy,
      throttleMs: 0,
    });

    const win = createFakeEventTarget();
    const doc = createFakeDocumentTarget('visible');
    const detach = attachSessionRevalidationListeners(win, doc, controller);

    // Pestaña A cierra sesión y emite limpieza local + propagación SIGNED_OUT a Pestaña B
    executeSessionCleanup({
      reason: 'logout',
      runtimeMode: 'modular_supabase',
      isSupabaseAuth: true,
      queryClient: tabAQueries,
      resetRevalidation: () => controller.reset(),
      clearSessionState: () => {
        currentSessionUser = null;
      },
    });
    executeSessionCleanup({
      reason: 'signed_out',
      runtimeMode: 'modular_supabase',
      isSupabaseAuth: true,
      queryClient: tabBQueries,
      resetRevalidation: () => controller.reset(),
      clearSessionState: () => {
        currentSessionUser = null;
      },
    });

    // Recuperar conexión no restaura la sesión ni ejecuta revalidación para usuario anterior
    win.emit('online');
    doc.setVisibility('visible');
    await Promise.resolve();

    expect(revalidateSpy).not.toHaveBeenCalled();
    expect(tabAQueries.getQueryData(['supabase-events'])).toBeUndefined();
    expect(tabBQueries.getQueryData(['supabase-events'])).toBeUndefined();

    // Cambio de identidad: entra usuario B y no encuentra rastros del usuario A
    currentSessionUser = 'user-b';
    tabAQueries.setQueryData(['supabase-events'], [{ id: 'e2', title: 'Culto B' }]);
    expect(tabAQueries.getQueryData(['supabase-events'])).toEqual([
      { id: 'e2', title: 'Culto B' },
    ]);

    detach();
  });

  it('9. diálogo de confirmación global usa exactamente los textos requeridos y permite cancelar sin cerrar sesión', () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();

    const html = renderToStaticMarkup(
      React.createElement(ConfirmDialog, {
        open: true,
        title: 'Cerrar sesión en todos los dispositivos',
        description:
          'Se cerrará tu sesión en este dispositivo y se revocarán tus demás sesiones de Viña Connect. Deberás volver a iniciar sesión para acceder.',
        confirmLabel: 'Cerrar todas las sesiones',
        cancelLabel: 'Cancelar',
        destructive: true,
        onCancel,
        onConfirm,
      })
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain(
      'Se cerrará tu sesión en este dispositivo y se revocarán tus demás sesiones de Viña Connect. Deberás volver a iniciar sesión para acceder.'
    );
    expect(html).toContain('Cancelar');
    expect(html).toContain('Cerrar todas las sesiones');
    expect(onConfirm).not.toHaveBeenCalled();

    // Al estar cerrado (tras cancelar), no renderiza diálogo ni invoca confirmación
    const closedHtml = renderToStaticMarkup(
      React.createElement(ConfirmDialog, {
        open: false,
        title: 'Cerrar sesión en todos los dispositivos',
        description:
          'Se cerrará tu sesión en este dispositivo y se revocarán tus demás sesiones de Viña Connect. Deberás volver a iniciar sesión para acceder.',
        confirmLabel: 'Cerrar todas las sesiones',
        cancelLabel: 'Cancelar',
        destructive: true,
        onCancel,
        onConfirm,
      })
    );
    expect(closedHtml).toBe('');
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('10. integración en código fuente: ProfilePage, AppShell, PlatformContext y ausencia de mensajes engañosos o clear()', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const profileSource = fs.readFileSync(
      path.join(srcRoot, 'features/settings/ProfilePage.tsx'),
      'utf8'
    );
    const appShellSource = fs.readFileSync(
      path.join(srcRoot, 'components/layout/AppShell.tsx'),
      'utf8'
    );
    const platformSource = fs.readFileSync(
      path.join(srcRoot, 'contexts/PlatformContext.tsx'),
      'utf8'
    );
    const authServiceSource = fs.readFileSync(
      path.join(srcRoot, 'services/supabase/supabaseAuthService.ts'),
      'utf8'
    );

    // Botón global en sección #seguridad solo en Supabase Auth
    expect(profileSource).toContain('id="seguridad"');
    expect(profileSource).toContain('Cerrar sesión en todos los dispositivos');
    expect(profileSource).toContain("logout({ scope: 'global' })");
    expect(profileSource).toContain(
      'Se cerrará tu sesión en este dispositivo y se revocarán tus demás sesiones de Viña Connect. Deberás volver a iniciar sesión para acceder.'
    );
    expect(profileSource).toContain('confirmLabel="Cerrar todas las sesiones"');
    expect(profileSource).toContain('cancelLabel="Cancelar"');
    expect(profileSource).toContain('if (!signingOutGlobal) setConfirmGlobalLogoutOpen(false);');

    // Cierre habitual permanece usando logout() (alcance local por defecto)
    expect(profileSource).toContain('await logout();');
    expect(appShellSource).toContain('await logout();');
    expect(platformSource).toContain("const scope: SignOutScope = options?.scope ?? 'local';");

    // Nunca promete invalidación inmediata de JWTs ya emitidos ni manipula tokens manualmente
    const combined = `${profileSource}\n${platformSource}\n${authServiceSource}`;
    expect(combined).not.toMatch(/JWT.*invalida.*inmediatamente|tokens?.*invalidados? inmediatamente/i);
    expect(combined).not.toContain('localStorage.clear(');
    expect(combined).not.toContain('sessionStorage.clear(');
    expect(authServiceSource).not.toContain('localStorage.removeItem(');
  });
});
