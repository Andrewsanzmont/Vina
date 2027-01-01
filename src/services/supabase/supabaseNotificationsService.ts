import { MAIN_ORGANIZATION_ID } from '../../lib/env';
import { getSupabaseClient } from '../../lib/supabaseClient';
import {
  canCreateEvent,
  canCreateMinistry,
  canManageAnyArea,
  canManageMinistry,
  getManageableMinistryIds,
  isGeneralAdmin,
} from '../permissions';
import type {
  PermissionAssignment,
  Profile,
  SupabaseNotificationRow,
  SupabaseNotificationStatsResult,
  UUID,
} from '../../types/domain';
import { translateSupabaseServiceError } from './supabasePersonalCalendarService';

export const NOTIFICATIONS_PAGE_SIZE = 20;

export const NOTIFICATION_SELECT_COLUMNS =
  'id, organization_id, user_id, type, title, message, action_url, event_id, assignment_id, ministry_id, metadata, is_read, read_at, deduplication_key, created_at';

export interface NotificationDestinationResult {
  allowed: boolean;
  path: string | null;
  reason?: string;
}

/**
 * Valida que action_url corresponda estrictamente a una ruta interna segura de Viña Connect
 * y verifica si el usuario autenticado posee permisos vigentes para esa ruta.
 */
export function resolveSafeNotificationDestination(input: {
  actionUrl: string | null | undefined;
  currentUser: Profile | null;
  permissions: PermissionAssignment[];
  activeMinistryIds: UUID[];
}): NotificationDestinationResult {
  const raw = input.actionUrl?.trim() ?? '';
  if (!raw) {
    return { allowed: false, path: null };
  }

  // Bloquea esquemas externos, protocolos javascript:/data:, doble slash y caracteres de control
  if (
    !raw.startsWith('/') ||
    raw.startsWith('//') ||
    /[\u0000-\u001F\u007F]/.test(raw) ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)
  ) {
    return {
      allowed: false,
      path: null,
      reason: 'El enlace de la notificación no corresponde a una ruta interna válida.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(raw, 'https://vina-connect.local');
  } catch {
    return {
      allowed: false,
      path: null,
      reason: 'El enlace de la notificación tiene un formato inválido.',
    };
  }

  if (parsed.origin !== 'https://vina-connect.local') {
    return {
      allowed: false,
      path: null,
      reason: 'Por seguridad no se permiten redirecciones automáticas a sitios externos.',
    };
  }

  const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
  const normalizedFull = `${pathname}${parsed.search}${parsed.hash}`;

  const isAdmin = isGeneralAdmin(input.currentUser, input.permissions);
  const manageableIds = getManageableMinistryIds(
    input.currentUser,
    input.permissions,
    input.activeMinistryIds
  );

  const uuidSegment = '[a-zA-Z0-9-]+';

  // Rutas administrativas exclusivas
  if (
    pathname === '/admin' ||
    pathname === '/admin/usuarios' ||
    new RegExp(`^/admin/usuarios/${uuidSegment}$`).test(pathname) ||
    pathname === '/admin/validaciones' ||
    pathname === '/admin/permisos' ||
    pathname === '/admin/configuracion' ||
    pathname === '/admin/auditoria'
  ) {
    if (!isAdmin) {
      return {
        allowed: false,
        path: null,
        reason: 'Ya no cuentas con permisos de administrador general para abrir esta sección.',
      };
    }
    return { allowed: true, path: normalizedFull };
  }

  if (pathname === '/ministerios/nuevo') {
    if (!canCreateMinistry(input.currentUser, input.permissions)) {
      return {
        allowed: false,
        path: null,
        reason: 'Solo un administrador general puede acceder a la creación de ministerios.',
      };
    }
    return { allowed: true, path: normalizedFull };
  }

  if (pathname === '/eventos/nuevo' || pathname === '/eventos/recurrentes') {
    if (!canCreateEvent(input.currentUser, input.permissions)) {
      return {
        allowed: false,
        path: null,
        reason: 'Ya no cuentas con permisos para administrar la creación de reuniones.',
      };
    }
    return { allowed: true, path: normalizedFull };
  }

  if (
    pathname === '/lider' ||
    pathname === '/planificacion' ||
    new RegExp(`^/planificacion/${uuidSegment}$`).test(pathname)
  ) {
    if (!isAdmin && manageableIds.length === 0) {
      return {
        allowed: false,
        path: null,
        reason: 'Esta vista requiere permisos vigentes de liderazgo o planificación.',
      };
    }
    return { allowed: true, path: normalizedFull };
  }

  const ministryManageMatch = pathname.match(
    new RegExp(`^/ministerios/(${uuidSegment})/(servidores|subareas|equipos|funciones)$`)
  );
  if (ministryManageMatch) {
    const ministryId = ministryManageMatch[1];
    const allowed =
      canManageMinistry(input.currentUser, input.permissions, ministryId) ||
      canManageAnyArea(input.currentUser, input.permissions, ministryId);
    if (!allowed) {
      return {
        allowed: false,
        path: null,
        reason: 'Ya no cuentas con permisos para administrar este ministerio o subárea.',
      };
    }
    return { allowed: true, path: normalizedFull };
  }

  const exactAllowed = new Set([
    '/inicio',
    '/calendario',
    '/mi-calendario',
    '/mis-turnos',
    '/disponibilidad',
    '/reemplazos',
    '/notificaciones',
    '/perfil',
    '/ministerios',
    '/eventos',
  ]);

  if (
    exactAllowed.has(pathname) ||
    new RegExp(`^/ministerios/${uuidSegment}$`).test(pathname) ||
    new RegExp(`^/eventos/${uuidSegment}$`).test(pathname)
  ) {
    return { allowed: true, path: normalizedFull };
  }

  return {
    allowed: false,
    path: null,
    reason: 'El destino indicado por esta notificación ya no existe en la plataforma.',
  };
}

export function formatNotificationTypeLabel(type: string): string {
  switch (type) {
    case 'planning_published':
      return 'Planificación publicada';
    case 'assignment_confirmed':
      return 'Turno confirmado';
    case 'assignment_rejected':
      return 'Turno rechazado';
    case 'assignment_updated':
      return 'Turno actualizado';
    case 'replacement_requested':
      return 'Reemplazo solicitado';
    case 'replacement_approved':
      return 'Reemplazo aprobado';
    case 'replacement_rejected':
      return 'Reemplazo rechazado';
    case 'replacement_assigned':
      return 'Reemplazo asignado';
    case 'availability_conflict':
      return 'Conflicto de disponibilidad';
    case 'event_cancelled':
      return 'Reunión cancelada';
    case 'ministry_join_result':
      return 'Solicitud de ministerio';
    case 'service_reminder':
      return 'Recordatorio de servicio';
    default:
      return 'Aviso del sistema';
  }
}

export interface FetchNotificationsPageResult {
  items: SupabaseNotificationRow[];
  totalCount: number;
  page: number;
  pageSize: number;
}

export async function fetchSupabaseNotificationsPage(input: {
  organizationId?: UUID;
  userId: UUID;
  page: number;
  pageSize?: number;
  onlyUnread?: boolean;
}): Promise<FetchNotificationsPageResult> {
  const client = getSupabaseClient();
  const orgId = input.organizationId ?? MAIN_ORGANIZATION_ID;
  const pageSize = input.pageSize ?? NOTIFICATIONS_PAGE_SIZE;
  const safePage = Math.max(1, Math.trunc(input.page));
  const from = (safePage - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = client
    .from('notifications')
    .select(NOTIFICATION_SELECT_COLUMNS, { count: 'exact' })
    .eq('organization_id', orgId)
    .eq('user_id', input.userId);

  if (input.onlyUnread) {
    query = query.eq('is_read', false);
  }

  const { data, count, error } = await query
    .order('created_at', { ascending: false })
    .range(from, to);

  if (error) {
    throw new Error(translateSupabaseServiceError(error.message));
  }

  return {
    items: (data ?? []) as SupabaseNotificationRow[],
    totalCount: count ?? 0,
    page: safePage,
    pageSize,
  };
}

export async function fetchSupabaseRecentNotifications(input: {
  organizationId?: UUID;
  userId: UUID;
  limit?: number;
}): Promise<SupabaseNotificationRow[]> {
  const client = getSupabaseClient();
  const orgId = input.organizationId ?? MAIN_ORGANIZATION_ID;
  const limit = Math.max(1, Math.min(20, input.limit ?? 5));

  const { data, error } = await client
    .from('notifications')
    .select(NOTIFICATION_SELECT_COLUMNS)
    .eq('organization_id', orgId)
    .eq('user_id', input.userId)
    .order('created_at', { ascending: false })
    .range(0, limit - 1);

  if (error) {
    throw new Error(translateSupabaseServiceError(error.message));
  }

  return (data ?? []) as SupabaseNotificationRow[];
}

export async function fetchSupabaseUnreadNotificationsCount(input: {
  organizationId?: UUID;
  userId: UUID;
}): Promise<number> {
  const client = getSupabaseClient();
  const orgId = input.organizationId ?? MAIN_ORGANIZATION_ID;

  const { count, error } = await client
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('organization_id', orgId)
    .eq('user_id', input.userId)
    .eq('is_read', false);

  if (error) {
    throw new Error(translateSupabaseServiceError(error.message));
  }

  return count ?? 0;
}

export async function fetchSupabaseUnreadAvailabilityConflictNotices(input: {
  organizationId?: UUID;
  userId: UUID;
  limit?: number;
}): Promise<SupabaseNotificationRow[]> {
  const client = getSupabaseClient();
  const orgId = input.organizationId ?? MAIN_ORGANIZATION_ID;
  const limit = Math.max(1, Math.min(10, input.limit ?? 5));

  const { data, error } = await client
    .from('notifications')
    .select(NOTIFICATION_SELECT_COLUMNS)
    .eq('organization_id', orgId)
    .eq('user_id', input.userId)
    .eq('type', 'availability_conflict')
    .order('created_at', { ascending: false })
    .range(0, limit - 1);

  if (error) {
    throw new Error(translateSupabaseServiceError(error.message));
  }

  return (data ?? []) as SupabaseNotificationRow[];
}

export async function markSupabaseNotificationAsRead(input: {
  notificationId: UUID;
  userId: UUID;
  organizationId?: UUID;
}): Promise<void> {
  const client = getSupabaseClient();
  const orgId = input.organizationId ?? MAIN_ORGANIZATION_ID;
  const { error } = await client
    .from('notifications')
    .update({
      is_read: true,
      read_at: new Date().toISOString(),
    })
    .eq('id', input.notificationId)
    .eq('user_id', input.userId)
    .eq('organization_id', orgId);

  if (error) {
    throw new Error(translateSupabaseServiceError(error.message));
  }
}

export async function markAllSupabaseNotificationsAsRead(input: {
  userId: UUID;
  organizationId?: UUID;
}): Promise<void> {
  const client = getSupabaseClient();
  const orgId = input.organizationId ?? MAIN_ORGANIZATION_ID;
  const { error } = await client
    .from('notifications')
    .update({
      is_read: true,
      read_at: new Date().toISOString(),
    })
    .eq('user_id', input.userId)
    .eq('organization_id', orgId)
    .eq('is_read', false);

  if (error) {
    throw new Error(translateSupabaseServiceError(error.message));
  }
}

export function buildGetNotificationStatsRpcParams(organizationId = MAIN_ORGANIZATION_ID) {
  return {
    p_organization_id: organizationId,
  };
}

export function normalizeNotificationStatsResult(
  raw: unknown
): SupabaseNotificationStatsResult {
  const row = (Array.isArray(raw) ? raw[0] : raw) as
    | Partial<SupabaseNotificationStatsResult>
    | null
    | undefined;
  return {
    pending: Number(row?.pending ?? 0),
    processing: Number(row?.processing ?? 0),
    sent: Number(row?.sent ?? 0),
    failed: Number(row?.failed ?? 0),
    cancelled: Number(row?.cancelled ?? 0),
    emails_sent: Number(row?.emails_sent ?? 0),
    internal_sent: Number(row?.internal_sent ?? 0),
  };
}

export async function fetchSupabaseNotificationStats(
  organizationId = MAIN_ORGANIZATION_ID
): Promise<SupabaseNotificationStatsResult> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc(
    'vc_get_notification_stats',
    buildGetNotificationStatsRpcParams(organizationId)
  );
  if (error) {
    throw new Error(translateSupabaseServiceError(error.message));
  }
  return normalizeNotificationStatsResult(data);
}
