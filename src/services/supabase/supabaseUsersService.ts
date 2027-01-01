import { MAIN_ORGANIZATION_ID } from '../../lib/env';
import { getSupabaseClient } from '../../lib/supabaseClient';
import type {
  AccountStatus,
  SupabaseOrganizationMembershipRow,
  SupabasePermissionAssignmentRow,
  SupabasePermissionType,
  SupabaseProfilePrivateRow,
  SupabaseProfileRow,
  UUID,
} from '../../types/domain';

export interface SupabaseAdminUserRecord {
  userId: UUID;
  organizationId: UUID;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  status: AccountStatus;
  membershipCreatedAt: string;
  validatedAt: string | null;
  validatedBy: UUID | null;
  profileCreatedAt: string | null;
  profileUpdatedAt: string | null;
  permissions: SupabasePermissionAssignmentRow[];
}

export interface UserStatusCounts {
  all: number;
  pending: number;
  active: number;
  suspended: number;
  rejected: number;
}

export function formatSupabasePermissionLabel(permission: SupabasePermissionType): string {
  switch (permission) {
    case 'organization_admin':
      return 'Administrador general';
    case 'ministry_leader':
      return 'Líder de ministerio';
    case 'area_leader':
      return 'Líder de subárea';
    case 'team_leader':
      return 'Jefe de equipo';
  }
}

export function computeUserStatusCounts(users: SupabaseAdminUserRecord[]): UserStatusCounts {
  const counts: UserStatusCounts = {
    all: users.length,
    pending: 0,
    active: 0,
    suspended: 0,
    rejected: 0,
  };
  for (const user of users) {
    if (user.status === 'pending') counts.pending += 1;
    else if (user.status === 'active') counts.active += 1;
    else if (user.status === 'suspended') counts.suspended += 1;
    else if (user.status === 'rejected') counts.rejected += 1;
  }
  return counts;
}

export function filterSupabaseAdminUsers(
  users: SupabaseAdminUserRecord[],
  statusFilter: 'all' | AccountStatus,
  search: string
): SupabaseAdminUserRecord[] {
  const q = search.trim().toLowerCase();
  return users.filter((user) => {
    if (statusFilter !== 'all' && user.status !== statusFilter) return false;
    if (q) {
      return (
        user.fullName.toLowerCase().includes(q) ||
        user.email.toLowerCase().includes(q)
      );
    }
    return true;
  });
}

export function translateValidateUserRpcError(rawMessage: string): string {
  const lower = rawMessage.toLowerCase();
  if (
    lower.includes('email') &&
    (lower.includes('confirm') || lower.includes('verif') || lower.includes('not_confirmed'))
  ) {
    return 'No se puede aprobar esta cuenta porque el usuario aún no ha verificado su correo electrónico. Pídele que confirme el enlace enviado a su correo antes de validar su acceso.';
  }
  if (lower.includes('correo') && (lower.includes('verif') || lower.includes('confirm'))) {
    return 'No se puede aprobar esta cuenta porque el usuario aún no ha verificado su correo electrónico.';
  }
  if (
    lower.includes('permission') ||
    lower.includes('not authorized') ||
    lower.includes('unauthorized') ||
    lower.includes('forbidden') ||
    lower.includes('42501') ||
    lower.includes('admin')
  ) {
    return 'No tienes permisos de administrador general autorizados en Supabase para ejecutar esta validación.';
  }
  if (lower.includes('network') || lower.includes('failed to fetch')) {
    return 'No se pudo conectar con Supabase. Verifica tu conexión a internet e intenta nuevamente.';
  }
  return `No se pudo actualizar el estado del usuario: ${rawMessage}`;
}

/**
 * Consulta exclusiva de usuarios reales pertenecientes a la organización principal.
 * Relaciona organization_memberships, profiles, profile_private y permission_assignments
 * por UUID del usuario sin consultar auth.users ni mezclar datos de demostración.
 */
export async function fetchOrganizationUsersFromSupabase(
  organizationId: UUID = MAIN_ORGANIZATION_ID
): Promise<SupabaseAdminUserRecord[]> {
  const client = getSupabaseClient();

  const { data: membershipRows, error: membershipError } = await client
    .from('organization_memberships')
    .select('organization_id, user_id, status, validated_at, validated_by, created_at')
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: false });

  if (membershipError) {
    throw new Error(
      `No fue posible consultar las membresías reales de la organización: ${membershipError.message}`
    );
  }

  const memberships = (membershipRows ?? []) as SupabaseOrganizationMembershipRow[];
  if (memberships.length === 0) {
    return [];
  }

  const userIds = Array.from(new Set(memberships.map((m) => m.user_id)));

  const [profilesRes, privateRes, permissionsRes] = await Promise.all([
    client
      .from('profiles')
      .select('id, full_name, avatar_url, created_at, updated_at')
      .in('id', userIds),
    client
      .from('profile_private')
      .select('user_id, email, theme_preference, notification_preferences, updated_at')
      .in('user_id', userIds),
    client
      .from('permission_assignments')
      .select('id, organization_id, user_id, ministry_id, area_id, team_id, permission, created_at')
      .eq('organization_id', organizationId)
      .in('user_id', userIds),
  ]);

  if (profilesRes.error) {
    throw new Error(
      `No fue posible consultar los perfiles reales: ${profilesRes.error.message}`
    );
  }
  if (privateRes.error) {
    throw new Error(
      `No fue posible consultar los correos privados desde Supabase: ${privateRes.error.message}`
    );
  }
  if (permissionsRes.error) {
    throw new Error(
      `No fue posible consultar los permisos reales: ${permissionsRes.error.message}`
    );
  }

  const profilesMap = new Map<UUID, SupabaseProfileRow>();
  for (const row of (profilesRes.data ?? []) as SupabaseProfileRow[]) {
    profilesMap.set(row.id, row);
  }

  const privateMap = new Map<UUID, SupabaseProfilePrivateRow>();
  for (const row of (privateRes.data ?? []) as SupabaseProfilePrivateRow[]) {
    privateMap.set(row.user_id, row);
  }

  const permissionsMap = new Map<UUID, SupabasePermissionAssignmentRow[]>();
  for (const row of (permissionsRes.data ?? []) as SupabasePermissionAssignmentRow[]) {
    const existing = permissionsMap.get(row.user_id) ?? [];
    existing.push(row);
    permissionsMap.set(row.user_id, existing);
  }

  const combined: SupabaseAdminUserRecord[] = memberships.map((membership) => {
    const profile = profilesMap.get(membership.user_id);
    const priv = privateMap.get(membership.user_id);
    const permissions = permissionsMap.get(membership.user_id) ?? [];

    return {
      userId: membership.user_id,
      organizationId: membership.organization_id,
      fullName: profile?.full_name?.trim() || 'Usuario sin nombre',
      email: priv?.email?.trim() || 'Sin correo registrado',
      avatarUrl: profile?.avatar_url ?? null,
      status: membership.status,
      membershipCreatedAt: membership.created_at,
      validatedAt: membership.validated_at,
      validatedBy: membership.validated_by,
      profileCreatedAt: profile?.created_at ?? null,
      profileUpdatedAt: profile?.updated_at ?? null,
      permissions,
    };
  });

  // Destacar pendientes primero y luego ordenar por fecha de registro descendente
  return combined.sort((a, b) => {
    if (a.status === 'pending' && b.status !== 'pending') return -1;
    if (a.status !== 'pending' && b.status === 'pending') return 1;
    return b.membershipCreatedAt.localeCompare(a.membershipCreatedAt);
  });
}

/**
 * Cambia el estado de membresía utilizando exclusivamente la función RPC vc_validate_user.
 * Nunca realiza UPDATE directo sobre organization_memberships.
 */
export async function validateOrganizationUserViaRpc(params: {
  organizationId?: UUID;
  userId: UUID;
  status: AccountStatus;
}): Promise<void> {
  const client = getSupabaseClient();
  const organizationId = params.organizationId ?? MAIN_ORGANIZATION_ID;

  const { error } = await client.rpc('vc_validate_user', {
    p_organization_id: organizationId,
    p_user_id: params.userId,
    p_status: params.status,
  });

  if (error) {
    throw new Error(translateValidateUserRpcError(error.message));
  }
}
