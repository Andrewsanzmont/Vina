import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  REVALIDATION_THROTTLE_MS,
  attachSessionRevalidationListeners,
  classifyRevalidationError,
  computePermissionChangeImpact,
  createSessionRevalidationController,
  type RevalidationDocumentTarget,
  type RevalidationEventTarget,
  type SessionSnapshotForPermissions,
} from '../lib/sessionRevalidation';
import type { PermissionAssignment, Profile } from '../types/domain';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeProfile(id: string, status: Profile['account_status'] = 'active'): Profile {
  return {
    id,
    full_name: `Usuario ${id}`,
    email: `${id}@vinalosangeles.cl`,
    account_status: status,
    theme_preference: 'light',
    notification_preferences: {
      in_app: true,
      email_summary: true,
      reminder_48h: true,
      email_enabled: true,
      reminders_enabled: true,
    },
    onboarding_completed: true,
    email_verified: true,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
  };
}

function makePerm(
  profileId: string,
  role: PermissionAssignment['role'],
  ministryId?: string | null,
  teamId?: string | null
): PermissionAssignment {
  return {
    id: `${profileId}-${role}-${ministryId ?? 'org'}-${teamId ?? 'all'}`,
    organization_id: 'org-1',
    profile_id: profileId,
    role,
    ministry_id: ministryId ?? null,
    team_id: teamId ?? null,
    created_at: '2026-12-01T00:00:00Z',
  };
}

function createFakeEventTarget() {
  const listeners = new Map<string, Set<EventListener>>();
  const addCount = new Map<string, number>();
  const removeCount = new Map<string, number>();

  const target: RevalidationEventTarget = {
    addEventListener: (type, listener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
      addCount.set(type, (addCount.get(type) ?? 0) + 1);
    },
    removeEventListener: (type, listener) => {
      listeners.get(type)?.delete(listener);
      removeCount.set(type, (removeCount.get(type) ?? 0) + 1);
    },
  };

  const dispatch = (type: string, event: Partial<Event & PageTransitionEvent> = {}) => {
    for (const listener of listeners.get(type) ?? []) {
      listener(event as Event);
    }
  };

  const countListeners = (type: string) => listeners.get(type)?.size ?? 0;

  return { target, dispatch, countListeners, addCount, removeCount };
}

describe('ETAPA 14.3A — Revalidación automática de sesiones, membresías y permisos (AUD-003)', () => {
  it('dispara revalidación al volver la pestaña visible, ignora hidden y respeta pageshow persisted', async () => {
    const win = createFakeEventTarget();
    const docTarget = createFakeEventTarget();
    const doc: RevalidationDocumentTarget = {
      ...docTarget.target,
      visibilityState: 'hidden',
    };

    let clock = 1_000;
    const runCheck = vi.fn().mockResolvedValue('ok');
    const controller = createSessionRevalidationController({
      throttleMs: REVALIDATION_THROTTLE_MS,
      now: () => clock,
      isOnline: () => true,
      hasActiveSession: () => true,
      runCheck,
    });

    const cleanup = attachSessionRevalidationListeners(win.target, doc, controller);

    // hidden no debe disparar consulta
    doc.visibilityState = 'hidden';
    docTarget.dispatch('visibilitychange');
    expect(runCheck).not.toHaveBeenCalled();

    // visible sí dispara consulta
    doc.visibilityState = 'visible';
    docTarget.dispatch('visibilitychange');
    await Promise.resolve();
    expect(runCheck).toHaveBeenCalledTimes(1);
    expect(runCheck).toHaveBeenLastCalledWith('visibility');

    // pageshow sin persisted no debe disparar
    clock += REVALIDATION_THROTTLE_MS + 1;
    win.dispatch('pageshow', { persisted: false });
    expect(runCheck).toHaveBeenCalledTimes(1);

    // pageshow con persisted sí dispara
    win.dispatch('pageshow', { persisted: true });
    await Promise.resolve();
    expect(runCheck).toHaveBeenCalledTimes(2);
    expect(runCheck).toHaveBeenLastCalledWith('pageshow');

    cleanup();
  });

  it('aplica throttle de 30 s en eventos ordinarios y permite bypass al recuperar conexión (online)', async () => {
    let clock = 10_000;
    let online = true;
    const runCheck = vi.fn().mockResolvedValue('synced');

    const controller = createSessionRevalidationController({
      throttleMs: REVALIDATION_THROTTLE_MS,
      now: () => clock,
      isOnline: () => online,
      hasActiveSession: () => true,
      runCheck,
    });

    await controller.trigger('visibility');
    expect(runCheck).toHaveBeenCalledTimes(1);

    // Dentro de 30 s: visibility se omite
    clock += 10_000;
    await controller.trigger('visibility');
    expect(runCheck).toHaveBeenCalledTimes(1);

    // Dentro de 30 s: pageshow también se omite
    clock += 5_000;
    await controller.trigger('pageshow');
    expect(runCheck).toHaveBeenCalledTimes(1);

    // Recuperación de conexión (online) SÍ omite el throttle ordinario
    online = false;
    controller.markOffline();
    expect(controller.getState().pendingRetry).toBe(true);

    online = true;
    await controller.trigger('online');
    expect(runCheck).toHaveBeenCalledTimes(2);
    expect(runCheck).toHaveBeenLastCalledWith('online');
    expect(controller.getState().pendingRetry).toBe(false);

    // Pasados 30 s vuelve a ejecutarse visibility
    clock += REVALIDATION_THROTTLE_MS;
    await controller.trigger('visibility');
    expect(runCheck).toHaveBeenCalledTimes(3);
  });

  it('no realiza revalidaciones automáticas cuando no existe sesión autenticada', async () => {
    const runCheck = vi.fn().mockResolvedValue('ok');
    const controller = createSessionRevalidationController({
      isOnline: () => true,
      hasActiveSession: () => false,
      runCheck,
    });

    expect(await controller.trigger('visibility')).toBeNull();
    expect(await controller.trigger('online')).toBeNull();
    expect(await controller.trigger('pageshow')).toBeNull();
    expect(runCheck).not.toHaveBeenCalled();
  });

  it('deduplica solicitudes simultáneas para evitar consultas redundantes', async () => {
    const deferred = createDeferred<string>();
    const runCheck = vi.fn().mockReturnValue(deferred.promise);
    const controller = createSessionRevalidationController({
      isOnline: () => true,
      hasActiveSession: () => true,
      runCheck,
    });

    const p1 = controller.trigger('visibility');
    const p2 = controller.trigger('online');
    const p3 = controller.trigger('manual');

    expect(runCheck).toHaveBeenCalledTimes(1);
    expect(controller.getState().isRunning).toBe(true);

    deferred.resolve('fresh-payload');
    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    expect([r1, r2, r3]).toEqual(['fresh-payload', 'fresh-payload', 'fresh-payload']);
    expect(controller.getState().isRunning).toBe(false);
  });

  it('no permite que una solicitud previa completada tras reset() pise el estado de una sesión nueva', async () => {
    const first = createDeferred<string>();
    const second = createDeferred<string>();
    const runCheck = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const controller = createSessionRevalidationController({
      isOnline: () => true,
      hasActiveSession: () => true,
      runCheck,
    });

    const p1 = controller.trigger('visibility');
    // Simulamos cierre de sesión / cambio de usuario antes de que termine p1
    controller.reset();

    const p2 = controller.trigger('auth_event');
    expect(controller.getState().isRunning).toBe(true);

    // p1 falla tarde después de reset(): no debe marcar pendingRetry ni limpiar isRunning de p2
    first.reject(new Error('Failed to fetch'));
    await expect(p1).rejects.toThrow('Failed to fetch');
    expect(controller.getState().isRunning).toBe(true);
    expect(controller.getState().pendingRetry).toBe(false);

    second.resolve('user-b-payload');
    expect(await p2).toBe('user-b-payload');
    expect(controller.getState().isRunning).toBe(false);
  });

  it('clasifica correctamente errores de red, indisponibilidad transitoria y sesión expirada/revocada', () => {
    expect(classifyRevalidationError(new Error('any'), false)).toBe('offline');
    expect(classifyRevalidationError(new Error('Failed to fetch'), true)).toBe('network');
    expect(classifyRevalidationError(new Error('NetworkError when attempting to fetch'), true)).toBe('network');
    expect(classifyRevalidationError(new Error('Request timeout'), true)).toBe('network');

    expect(
      classifyRevalidationError(
        { originalCode: 'PGRST301', message: 'No fue posible consultar tu perfil' },
        true
      )
    ).toBe('session_invalid');
    expect(classifyRevalidationError(new Error('JWT expired'), true)).toBe('session_invalid');
    expect(classifyRevalidationError(new Error('refresh_token_not_found'), true)).toBe(
      'session_invalid'
    );
    expect(classifyRevalidationError(new Error('user_banned'), true)).toBe('session_invalid');

    expect(classifyRevalidationError({ status: 503, message: 'Service Unavailable' }, true)).toBe(
      'transient_server'
    );
    expect(
      classifyRevalidationError(
        { message: 'No fue posible consultar tus permisos ministeriales. Intenta nuevamente.' },
        true
      )
    ).toBe('transient_server');
  });

  it('marca pendingRetry en error temporal de red sin perder la capacidad de reintentar al volver online', async () => {
    const runCheck = vi
      .fn()
      .mockRejectedValueOnce(new Error('Failed to fetch'))
      .mockResolvedValueOnce('recovered');

    const controller = createSessionRevalidationController({
      isOnline: () => true,
      hasActiveSession: () => true,
      runCheck,
    });

    await expect(controller.trigger('visibility')).rejects.toThrow('Failed to fetch');
    expect(controller.getState().pendingRetry).toBe(true);

    // Reintento inmediato por recuperación de conexión
    const res = await controller.trigger('online');
    expect(res).toBe('recovered');
    expect(controller.getState().pendingRetry).toBe(false);
    expect(runCheck).toHaveBeenCalledTimes(2);
  });

  it('no deja listeners duplicados y limpia todos los listeners de forma idempotente al desmontar', () => {
    const win = createFakeEventTarget();
    const docTarget = createFakeEventTarget();
    const doc: RevalidationDocumentTarget = {
      ...docTarget.target,
      visibilityState: 'visible',
    };
    const controller = createSessionRevalidationController({
      hasActiveSession: () => true,
      runCheck: vi.fn().mockResolvedValue('ok'),
    });

    const cleanup = attachSessionRevalidationListeners(win.target, doc, controller);
    expect(docTarget.countListeners('visibilitychange')).toBe(1);
    expect(win.countListeners('online')).toBe(1);
    expect(win.countListeners('offline')).toBe(1);
    expect(win.countListeners('pageshow')).toBe(1);

    cleanup();
    cleanup(); // idempotente
    expect(docTarget.countListeners('visibilitychange')).toBe(0);
    expect(win.countListeners('online')).toBe(0);
    expect(win.countListeners('offline')).toBe(0);
    expect(win.countListeners('pageshow')).toBe(0);
  });

  it('calcula correctamente el impacto de usuario suspendido, usuario aprobado y cambio de usuario', () => {
    const activeAdmin: SessionSnapshotForPermissions = {
      profile: makeProfile('u-1', 'active'),
      membershipStatus: 'active',
      permissions: [makePerm('u-1', 'general_admin')],
    };

    // Usuario suspendido
    const suspended: SessionSnapshotForPermissions = {
      profile: makeProfile('u-1', 'suspended'),
      membershipStatus: 'suspended',
      permissions: [],
    };
    const suspendImpact = computePermissionChangeImpact(activeAdmin, suspended);
    expect(suspendImpact.becameInactive).toBe(true);
    expect(suspendImpact.cachePrefixesToRemove).toEqual(['*']);

    // Usuario aprobado (pending -> active)
    const pending: SessionSnapshotForPermissions = {
      profile: makeProfile('u-2', 'pending'),
      membershipStatus: 'pending',
      permissions: [],
    };
    const approved: SessionSnapshotForPermissions = {
      profile: makeProfile('u-2', 'active'),
      membershipStatus: 'active',
      permissions: [makePerm('u-2', 'server')],
    };
    const approveImpact = computePermissionChangeImpact(pending, approved);
    expect(approveImpact.becameActive).toBe(true);
    expect(approveImpact.cachePrefixesToRemove).toEqual([]);
    expect(approveImpact.cachePrefixesToInvalidate).toContain('supabase-ministries');
    expect(approveImpact.cachePrefixesToInvalidate).toContain('supabase-my-calendar');

    // Cambio de usuario durante solicitud
    const otherUser: SessionSnapshotForPermissions = {
      profile: makeProfile('u-other', 'active'),
      membershipStatus: 'active',
      permissions: [makePerm('u-other', 'server')],
    };
    const switchImpact = computePermissionChangeImpact(activeAdmin, otherUser);
    expect(switchImpact.userChanged).toBe(true);
    expect(switchImpact.cachePrefixesToRemove).toEqual(['*']);
  });

  it('elimina cachés privilegiados al revocar admin o liderazgo e invalida al incorporar nuevos permisos', () => {
    const adminSnapshot: SessionSnapshotForPermissions = {
      profile: makeProfile('u-1', 'active'),
      membershipStatus: 'active',
      permissions: [makePerm('u-1', 'general_admin')],
    };
    const serverSnapshot: SessionSnapshotForPermissions = {
      profile: makeProfile('u-1', 'active'),
      membershipStatus: 'active',
      permissions: [makePerm('u-1', 'server')],
    };

    // Pérdida de admin general
    const lostAdminImpact = computePermissionChangeImpact(adminSnapshot, serverSnapshot);
    expect(lostAdminImpact.lostAdmin).toBe(true);
    expect(lostAdminImpact.cachePrefixesToRemove).toContain('supabase-admin-users');
    expect(lostAdminImpact.cachePrefixesToRemove).toContain('supabase-audit-logs');
    expect(lostAdminImpact.cachePrefixesToRemove).toContain('supabase-leader-ops');
    expect(lostAdminImpact.cachePrefixesToRemove).toContain('supabase-planning');

    // Pérdida de liderazgo de ministerio
    const leaderSnapshot: SessionSnapshotForPermissions = {
      profile: makeProfile('u-1', 'active'),
      membershipStatus: 'active',
      permissions: [makePerm('u-1', 'ministry_leader', 'min-1')],
    };
    const lostLeaderImpact = computePermissionChangeImpact(leaderSnapshot, serverSnapshot);
    expect(lostLeaderImpact.lostLeadership).toBe(true);
    expect(lostLeaderImpact.cachePrefixesToRemove).toContain('supabase-leader-ops');
    expect(lostLeaderImpact.cachePrefixesToRemove).toContain('supabase-planning');
    expect(lostLeaderImpact.cachePrefixesToInvalidate).toContain('supabase-ministries');

    // Incorporación de nuevos permisos (server -> admin)
    const gainedAdminImpact = computePermissionChangeImpact(serverSnapshot, adminSnapshot);
    expect(gainedAdminImpact.gainedAdmin).toBe(true);
    expect(gainedAdminImpact.cachePrefixesToRemove).toEqual([]);
    expect(gainedAdminImpact.cachePrefixesToInvalidate).toContain('supabase-admin-users');
    expect(gainedAdminImpact.cachePrefixesToInvalidate).toContain('supabase-audit-logs');
    expect(gainedAdminImpact.cachePrefixesToInvalidate).toContain('supabase-leader-ops');

    // Sin cambios: cero invalidaciones ni eliminaciones
    const unchangedImpact = computePermissionChangeImpact(leaderSnapshot, leaderSnapshot);
    expect(unchangedImpact.permissionsChanged).toBe(false);
    expect(unchangedImpact.cachePrefixesToRemove).toEqual([]);
    expect(unchangedImpact.cachePrefixesToInvalidate).toEqual([]);
  });

  it('verifica en PlatformContext y sessionRevalidation ausencia de polling, limpieza de timers, protección de preferencias y compatibilidad con PASSWORD_RECOVERY', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const platformSource = fs.readFileSync(
      path.join(srcRoot, 'contexts/PlatformContext.tsx'),
      'utf8'
    );
    const revalSource = fs.readFileSync(
      path.join(srcRoot, 'lib/sessionRevalidation.ts'),
      'utf8'
    );

    // Sin intervalos permanentes ni polling
    expect(platformSource).not.toContain('setInterval(');
    expect(revalSource).not.toContain('setInterval(');

    // Limpieza de listeners y timers en unmount
    expect(platformSource).toContain('cleanupLifecycleListeners();');
    expect(platformSource).toContain('clearTimeout(timerId);');
    expect(platformSource).toContain('subscription.unsubscribe();');

    // Desbloqueo garantizado de isAuthLoading incluso si una llamada silenciosa supera a una bloqueante
    expect(platformSource).toMatch(/finally\s*\{[\s\S]*if\s*\(reqId === authRequestSeqRef\.current\)\s*\{\s*setIsAuthLoading\(false\);/);

    // Protección de preferencias recién guardadas ante revalidación en curso
    expect(platformSource).toContain('themePrefSeqRef.current !== startThemeSeq');
    expect(platformSource).toContain('notifPrefSeqRef.current !== startNotifSeq');

    // Compatibilidad con PASSWORD_RECOVERY (no lo limpia en revalidación silenciosa)
    expect(platformSource).toContain("if (event === 'PASSWORD_RECOVERY')");
    expect(platformSource).toContain('setIsPasswordRecovery(true)');
    const syncStart = platformSource.indexOf('const syncSupabaseUser = useCallback');
    const syncEnd = platformSource.indexOf('const refreshAuthSession = useCallback');
    const syncBody = platformSource.slice(syncStart, syncEnd);
    expect(syncBody).not.toContain('setIsPasswordRecovery(false)');

    // PendingValidationPage auto-redirige en todos los cambios de membresía
    const authStatusSource = fs.readFileSync(
      path.join(srcRoot, 'features/auth/AuthStatusPages.tsx'),
      'utf8'
    );
    const pendingStart = authStatusSource.indexOf('export const PendingValidationPage');
    const pendingEnd = authStatusSource.indexOf('export const RejectedAccountPage');
    const pendingBody = authStatusSource.slice(pendingStart, pendingEnd);
    expect(pendingBody).toContain("to=\"/inicio\"");
    expect(pendingBody).toContain("to=\"/rejected\"");
    expect(pendingBody).toContain("to=\"/suspended\"");
    expect(pendingBody).toContain("to=\"/no-membership\"");
  });
});
