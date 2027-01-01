import { isGeneralAdmin } from '../services/permissions';
import type { MembershipCheckStatus, PermissionAssignment, Profile } from '../types/domain';

export const REVALIDATION_THROTTLE_MS = 30_000;

export type RevalidationTrigger =
  | 'visibility'
  | 'online'
  | 'pageshow'
  | 'auth_event'
  | 'manual';

export type RevalidationErrorKind =
  | 'offline'
  | 'network'
  | 'session_invalid'
  | 'transient_server'
  | 'unknown';

export interface SessionSnapshotForPermissions {
  profile: Profile;
  membershipStatus: MembershipCheckStatus;
  permissions: PermissionAssignment[];
}

export interface PermissionChangeImpact {
  userChanged: boolean;
  membershipChanged: boolean;
  becameInactive: boolean;
  becameActive: boolean;
  lostAdmin: boolean;
  gainedAdmin: boolean;
  lostLeadership: boolean;
  gainedLeadership: boolean;
  permissionsChanged: boolean;
  cachePrefixesToRemove: string[];
  cachePrefixesToInvalidate: string[];
}

const ADMIN_CACHE_PREFIXES = [
  'supabase-admin-users',
  'supabase-audit-logs',
  'supabase-role-compatibility',
] as const;

const LEADERSHIP_CACHE_PREFIXES = [
  'supabase-leader-ops',
  'supabase-planning',
] as const;

const SCOPED_DATA_CACHE_PREFIXES = [
  'supabase-ministries',
  'supabase-events',
  'supabase-event-detail',
  'supabase-replacements',
] as const;

const ACTIVE_USER_CACHE_PREFIXES = [
  'supabase-ministries',
  'supabase-events',
  'supabase-event-detail',
  'supabase-my-calendar',
  'supabase-availability',
  'supabase-replacements',
  'supabase-notifications',
  'supabase-notifications-unread-count',
  'supabase-notifications-recent',
  'supabase-notification-stats',
] as const;

function extractErrorDetails(error: unknown): { code: string; message: string } {
  if (!error || typeof error !== 'object') {
    return { code: '', message: typeof error === 'string' ? error : '' };
  }
  const errObj = error as {
    code?: unknown;
    originalCode?: unknown;
    status?: unknown;
    message?: unknown;
    originalMessage?: unknown;
    cause?: unknown;
  };
  const cause =
    errObj.cause && typeof errObj.cause === 'object'
      ? (errObj.cause as { code?: unknown; message?: unknown; status?: unknown })
      : null;

  const codeParts = [
    errObj.code,
    errObj.originalCode,
    errObj.status,
    cause?.code,
    cause?.status,
  ]
    .filter((v) => v !== undefined && v !== null)
    .map((v) => String(v).toLowerCase());

  const msgParts = [errObj.message, errObj.originalMessage, cause?.message]
    .filter((v) => typeof v === 'string' && v.length > 0)
    .map((v) => String(v).toLowerCase());

  return {
    code: codeParts.join(' '),
    message: msgParts.join(' | '),
  };
}

/**
 * Clasifica errores ocurridos durante la revalidación de sesión para no cerrar
 * sesiones válidas por fallos temporales de red o indisponibilidad transitoria.
 */
export function classifyRevalidationError(
  error: unknown,
  isOnline: boolean = typeof navigator === 'undefined' ? true : navigator.onLine
): RevalidationErrorKind {
  if (!isOnline) return 'offline';

  const { code, message } = extractErrorDetails(error);
  const combined = `${code} ${message}`;

  // Sesión expirada, revocada o inválida (JWT / refresh token / usuario eliminado o bloqueado)
  if (
    code.includes('pgrst301') ||
    code.includes('401') ||
    combined.includes('jwt expired') ||
    combined.includes('invalid jwt') ||
    combined.includes('invalid_jwt') ||
    combined.includes('bad_jwt') ||
    combined.includes('refresh_token_not_found') ||
    combined.includes('invalid refresh token') ||
    combined.includes('refresh token not found') ||
    combined.includes('session_not_found') ||
    combined.includes('session not found') ||
    combined.includes('user from sub claim in jwt does not exist') ||
    combined.includes('user_banned') ||
    combined.includes('token has expired') ||
    combined.includes('auth session missing') ||
    combined.includes('sesión expirada') ||
    combined.includes('session expired') ||
    combined.includes('not authenticated')
  ) {
    return 'session_invalid';
  }

  // Pérdida temporal de conectividad / errores de fetch
  if (
    combined.includes('failed to fetch') ||
    combined.includes('networkerror') ||
    combined.includes('network request failed') ||
    combined.includes('fetch failed') ||
    combined.includes('load failed') ||
    combined.includes('err_internet_disconnected') ||
    combined.includes('err_network') ||
    combined.includes('econnreset') ||
    combined.includes('enotfound') ||
    combined.includes('etimedout') ||
    combined.includes('timeout') ||
    combined.includes('network')
  ) {
    return 'network';
  }

  // Indisponibilidad transitoria de Supabase / PostgREST / rate limit
  if (
    code.includes('pgrst00') ||
    code.includes('500') ||
    code.includes('502') ||
    code.includes('503') ||
    code.includes('504') ||
    code.includes('429') ||
    combined.includes('service unavailable') ||
    combined.includes('too many requests') ||
    combined.includes('rate limit') ||
    combined.includes('no fue posible consultar') ||
    combined.includes('no fue posible verificar')
  ) {
    return 'transient_server';
  }

  return 'unknown';
}

function buildLeadershipKeySet(
  profileId: string,
  permissions: PermissionAssignment[]
): Set<string> {
  const keys = new Set<string>();
  for (const p of permissions) {
    if (
      p.profile_id === profileId &&
      (p.role === 'ministry_leader' || p.role === 'area_leader' || p.role === 'team_leader')
    ) {
      keys.add(
        `${p.role}:${p.ministry_id ?? '*'}:${p.area_id ?? '*'}:${p.team_id ?? '*'}:${p.can_publish ? '1' : '0'}`
      );
    }
  }
  return keys;
}

function buildPermissionKeySet(
  profileId: string,
  permissions: PermissionAssignment[]
): Set<string> {
  const keys = new Set<string>();
  for (const p of permissions) {
    if (p.profile_id === profileId) {
      keys.add(
        `${p.role}:${p.ministry_id ?? '*'}:${p.area_id ?? '*'}:${p.team_id ?? '*'}:${p.can_publish ? '1' : '0'}`
      );
    }
  }
  return keys;
}

function hasAnyMissing(source: Set<string>, target: Set<string>): boolean {
  for (const item of source) {
    if (!target.has(item)) return true;
  }
  return false;
}

/**
 * Determina qué cachés de React Query deben eliminarse inmediatamente o
 * invalidarse al cambiar el usuario, la membresía o los permisos efectivos.
 */
export function computePermissionChangeImpact(
  prev: SessionSnapshotForPermissions | null,
  next: SessionSnapshotForPermissions | null
): PermissionChangeImpact {
  const empty: PermissionChangeImpact = {
    userChanged: false,
    membershipChanged: false,
    becameInactive: false,
    becameActive: false,
    lostAdmin: false,
    gainedAdmin: false,
    lostLeadership: false,
    gainedLeadership: false,
    permissionsChanged: false,
    cachePrefixesToRemove: [],
    cachePrefixesToInvalidate: [],
  };

  if (!prev && !next) return empty;
  if (!prev && next) {
    return {
      ...empty,
      becameActive: next.membershipStatus === 'active',
    };
  }
  if (prev && !next) {
    return {
      ...empty,
      userChanged: true,
      becameInactive: prev.membershipStatus === 'active',
      cachePrefixesToRemove: ['*'],
    };
  }

  // Ambos existen
  const p = prev as SessionSnapshotForPermissions;
  const n = next as SessionSnapshotForPermissions;

  if (p.profile.id !== n.profile.id) {
    return {
      ...empty,
      userChanged: true,
      membershipChanged: p.membershipStatus !== n.membershipStatus,
      becameInactive: p.membershipStatus === 'active' && n.membershipStatus !== 'active',
      becameActive: p.membershipStatus !== 'active' && n.membershipStatus === 'active',
      cachePrefixesToRemove: ['*'],
    };
  }

  const membershipChanged = p.membershipStatus !== n.membershipStatus;
  const becameInactive = p.membershipStatus === 'active' && n.membershipStatus !== 'active';
  const becameActive = p.membershipStatus !== 'active' && n.membershipStatus === 'active';

  if (becameInactive || n.membershipStatus !== 'active') {
    return {
      ...empty,
      membershipChanged,
      becameInactive,
      permissionsChanged: p.permissions.length > 0 && n.permissions.length === 0,
      cachePrefixesToRemove: becameInactive ? ['*'] : [],
    };
  }

  const prevAdmin = isGeneralAdmin(p.profile, p.permissions);
  const nextAdmin = isGeneralAdmin(n.profile, n.permissions);
  const lostAdmin = prevAdmin && !nextAdmin;
  const gainedAdmin = !prevAdmin && nextAdmin;

  const prevLeadership = buildLeadershipKeySet(p.profile.id, p.permissions);
  const nextLeadership = buildLeadershipKeySet(n.profile.id, n.permissions);
  const lostLeadership = hasAnyMissing(prevLeadership, nextLeadership);
  const gainedLeadership = hasAnyMissing(nextLeadership, prevLeadership);

  const prevAll = buildPermissionKeySet(p.profile.id, p.permissions);
  const nextAll = buildPermissionKeySet(n.profile.id, n.permissions);
  const permissionsChanged =
    hasAnyMissing(prevAll, nextAll) || hasAnyMissing(nextAll, prevAll);

  const toRemove = new Set<string>();
  const toInvalidate = new Set<string>();

  if (becameActive) {
    for (const prefix of ACTIVE_USER_CACHE_PREFIXES) {
      toInvalidate.add(prefix);
    }
    if (nextAdmin) {
      for (const prefix of ADMIN_CACHE_PREFIXES) toInvalidate.add(prefix);
      toInvalidate.add('supabase-organization');
      toInvalidate.add('supabase-org-settings');
      for (const prefix of LEADERSHIP_CACHE_PREFIXES) toInvalidate.add(prefix);
    } else if (nextLeadership.size > 0) {
      for (const prefix of LEADERSHIP_CACHE_PREFIXES) toInvalidate.add(prefix);
    }
  } else {
    if (lostAdmin) {
      for (const prefix of ADMIN_CACHE_PREFIXES) toRemove.add(prefix);
      if (nextLeadership.size === 0) {
        for (const prefix of LEADERSHIP_CACHE_PREFIXES) toRemove.add(prefix);
      } else {
        for (const prefix of LEADERSHIP_CACHE_PREFIXES) toInvalidate.add(prefix);
      }
      for (const prefix of SCOPED_DATA_CACHE_PREFIXES) toInvalidate.add(prefix);
    }

    if (lostLeadership) {
      for (const prefix of LEADERSHIP_CACHE_PREFIXES) toRemove.add(prefix);
      for (const prefix of SCOPED_DATA_CACHE_PREFIXES) toInvalidate.add(prefix);
    }

    if (gainedAdmin) {
      for (const prefix of ADMIN_CACHE_PREFIXES) {
        if (!toRemove.has(prefix)) toInvalidate.add(prefix);
      }
      toInvalidate.add('supabase-organization');
      toInvalidate.add('supabase-org-settings');
      for (const prefix of LEADERSHIP_CACHE_PREFIXES) {
        if (!toRemove.has(prefix)) toInvalidate.add(prefix);
      }
      for (const prefix of SCOPED_DATA_CACHE_PREFIXES) toInvalidate.add(prefix);
    } else if (gainedLeadership) {
      for (const prefix of LEADERSHIP_CACHE_PREFIXES) {
        if (!toRemove.has(prefix)) toInvalidate.add(prefix);
      }
      for (const prefix of SCOPED_DATA_CACHE_PREFIXES) toInvalidate.add(prefix);
    }
  }

  return {
    userChanged: false,
    membershipChanged,
    becameInactive,
    becameActive,
    lostAdmin,
    gainedAdmin,
    lostLeadership,
    gainedLeadership,
    permissionsChanged,
    cachePrefixesToRemove: Array.from(toRemove),
    cachePrefixesToInvalidate: Array.from(toInvalidate),
  };
}

export interface SessionRevalidationControllerOptions<T> {
  throttleMs?: number;
  now?: () => number;
  isOnline?: () => boolean;
  hasActiveSession: () => boolean;
  runCheck: (trigger: RevalidationTrigger) => Promise<T | null>;
}

export interface SessionRevalidationController<T> {
  trigger: (reason: RevalidationTrigger) => Promise<T | null>;
  markOffline: () => void;
  markSynced: () => void;
  reset: () => void;
  getState: () => {
    lastAttemptAt: number | null;
    lastSuccessAt: number | null;
    pendingRetry: boolean;
    isRunning: boolean;
  };
}

/**
 * Controlador centralizado de revalidación de sesión:
 * - Throttle de 30 s para eventos ordinarios (visibilitychange / pageshow).
 * - Bypass de throttle al recuperar conexión (online) o ante trigger manual/auth_event.
 * - Deduplicación de solicitudes simultáneas.
 * - Sin polling ni intervalos permanentes.
 */
export function createSessionRevalidationController<T>(
  options: SessionRevalidationControllerOptions<T>
): SessionRevalidationController<T> {
  const throttleMs = options.throttleMs ?? REVALIDATION_THROTTLE_MS;
  const now = options.now ?? (() => Date.now());
  const isOnline =
    options.isOnline ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine));

  let currentRunId = 0;
  let lastAttemptAt: number | null = null;
  let lastSuccessAt: number | null = null;
  let pendingRetry = false;
  let inFlightPromise: Promise<T | null> | null = null;

  const trigger = async (reason: RevalidationTrigger): Promise<T | null> => {
    const isAutomatic = reason === 'visibility' || reason === 'pageshow' || reason === 'online';

    if (isAutomatic && !options.hasActiveSession()) {
      return null;
    }

    // Deduplicación de solicitudes simultáneas
    if (inFlightPromise) {
      return inFlightPromise;
    }

    const currentTime = now();

    if (reason === 'visibility' || reason === 'pageshow') {
      if (!isOnline()) {
        pendingRetry = true;
        return null;
      }
      if (lastAttemptAt !== null && currentTime - lastAttemptAt < throttleMs) {
        return null;
      }
    }

    if (reason === 'online') {
      if (!isOnline()) {
        pendingRetry = true;
        return null;
      }
      // La recuperación de conexión omite el throttle ordinario para revalidar cambios pendientes
    }

    const runId = ++currentRunId;
    lastAttemptAt = currentTime;

    const promise = (async () => {
      try {
        const result = await options.runCheck(reason);
        if (runId === currentRunId) {
          lastSuccessAt = now();
          pendingRetry = false;
        }
        return result;
      } catch (err) {
        if (runId === currentRunId) {
          const kind = classifyRevalidationError(err, isOnline());
          if (kind === 'session_invalid') {
            pendingRetry = false;
          } else {
            pendingRetry = true;
          }
        }
        throw err;
      } finally {
        if (runId === currentRunId) {
          inFlightPromise = null;
        }
      }
    })();

    inFlightPromise = promise;
    return promise;
  };

  return {
    trigger,
    markOffline: () => {
      if (options.hasActiveSession()) {
        pendingRetry = true;
      }
    },
    markSynced: () => {
      const ts = now();
      lastAttemptAt = ts;
      lastSuccessAt = ts;
      pendingRetry = false;
    },
    reset: () => {
      currentRunId += 1;
      lastAttemptAt = null;
      lastSuccessAt = null;
      pendingRetry = false;
      inFlightPromise = null;
    },
    getState: () => ({
      lastAttemptAt,
      lastSuccessAt,
      pendingRetry,
      isRunning: inFlightPromise !== null,
    }),
  };
}

export interface RevalidationEventTarget {
  addEventListener: (type: string, listener: EventListener) => void;
  removeEventListener: (type: string, listener: EventListener) => void;
}

export interface RevalidationDocumentTarget extends RevalidationEventTarget {
  visibilityState: DocumentVisibilityState | string;
}

/**
 * Registra una sola vez los listeners de ciclo de vida (visibilitychange, online,
 * offline, pageshow) y devuelve una función de limpieza idempotente.
 */
export function attachSessionRevalidationListeners<T>(
  win: RevalidationEventTarget,
  doc: RevalidationDocumentTarget,
  controller: SessionRevalidationController<T>,
  onUnhandledError?: (err: unknown) => void
): () => void {
  let cleaned = false;

  const safeTrigger = (reason: RevalidationTrigger) => {
    void controller.trigger(reason).catch((err) => {
      onUnhandledError?.(err);
    });
  };

  const handleVisibilityChange: EventListener = () => {
    if (doc.visibilityState === 'visible') {
      safeTrigger('visibility');
    }
  };

  const handleOnline: EventListener = () => {
    safeTrigger('online');
  };

  const handleOffline: EventListener = () => {
    controller.markOffline();
  };

  const handlePageShow: EventListener = (event) => {
    if ((event as PageTransitionEvent).persisted) {
      safeTrigger('pageshow');
    }
  };

  doc.addEventListener('visibilitychange', handleVisibilityChange);
  win.addEventListener('online', handleOnline);
  win.addEventListener('offline', handleOffline);
  win.addEventListener('pageshow', handlePageShow);

  return () => {
    if (cleaned) return;
    cleaned = true;
    doc.removeEventListener('visibilitychange', handleVisibilityChange);
    win.removeEventListener('online', handleOnline);
    win.removeEventListener('offline', handleOffline);
    win.removeEventListener('pageshow', handlePageShow);
  };
}
