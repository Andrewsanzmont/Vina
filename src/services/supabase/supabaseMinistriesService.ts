import { MAIN_ORGANIZATION_ID } from '../../lib/env';
import { getSupabaseClient } from '../../lib/supabaseClient';
import type {
  SupabaseJoinRequestStatus,
  SupabaseMinistryAreaMembershipRow,
  SupabaseMinistryAreaRow,
  SupabaseMinistryJoinRequestRow,
  SupabaseMinistryMembershipRow,
  SupabaseMinistryRow,
  SupabaseMinistryStatus,
  SupabasePermissionAssignmentRow,
  SupabaseProfileRow,
  SupabaseServiceRoleRow,
  SupabaseTeamMembershipRow,
  SupabaseTeamRow,
  SupabaseUserServiceRoleRow,
  UUID,
} from '../../types/domain';

export interface SupabaseActiveOrgUser {
  userId: UUID;
  fullName: string;
  avatarUrl: string | null;
}

export interface SupabaseMinistriesBundle {
  ministries: SupabaseMinistryRow[];
  areas: SupabaseMinistryAreaRow[];
  areaMemberships: SupabaseMinistryAreaMembershipRow[];
  teams: SupabaseTeamRow[];
  serviceRoles: SupabaseServiceRoleRow[];
  ministryMemberships: SupabaseMinistryMembershipRow[];
  teamMemberships: SupabaseTeamMembershipRow[];
  userServiceRoles: SupabaseUserServiceRoleRow[];
  joinRequests: SupabaseMinistryJoinRequestRow[];
  permissionAssignments: SupabasePermissionAssignmentRow[];
  activeUsers: SupabaseActiveOrgUser[];
  profilesById: Record<UUID, SupabaseProfileRow>;
}

export interface MinistryAreaTreeNode {
  area: SupabaseMinistryAreaRow;
  depth: number;
  parentName: string | null;
}

export function buildMinistryAreaTree(
  areas: SupabaseMinistryAreaRow[],
  options?: { includeArchived?: boolean }
): MinistryAreaTreeNode[] {
  const includeArchived = options?.includeArchived ?? true;
  const filtered = includeArchived ? areas : areas.filter((a) => a.status === 'active');
  const byId = new Map<UUID, SupabaseMinistryAreaRow>();
  for (const a of filtered) {
    byId.set(a.id, a);
  }

  const childrenMap = new Map<UUID | 'root', SupabaseMinistryAreaRow[]>();
  for (const area of filtered) {
    const parentKey: UUID | 'root' =
      area.parent_area_id && byId.has(area.parent_area_id) ? area.parent_area_id : 'root';
    const list = childrenMap.get(parentKey) ?? [];
    list.push(area);
    childrenMap.set(parentKey, list);
  }

  for (const list of childrenMap.values()) {
    list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  const result: MinistryAreaTreeNode[] = [];
  const visited = new Set<UUID>();

  const walk = (parentKey: UUID | 'root', depth: number) => {
    const list = childrenMap.get(parentKey) ?? [];
    for (const area of list) {
      if (visited.has(area.id)) continue;
      visited.add(area.id);
      const parentName = area.parent_area_id ? byId.get(area.parent_area_id)?.name ?? null : null;
      result.push({ area, depth, parentName });
      walk(area.id, depth + 1);
    }
  };

  walk('root', 0);

  // Fallback for any disconnected/cyclic leftover nodes
  for (const area of filtered) {
    if (!visited.has(area.id)) {
      visited.add(area.id);
      const parentName = area.parent_area_id ? byId.get(area.parent_area_id)?.name ?? null : null;
      result.push({ area, depth: 0, parentName });
    }
  }

  return result;
}

export function getDescendantAreaIds(
  areas: SupabaseMinistryAreaRow[],
  rootAreaId: UUID
): Set<UUID> {
  const descendants = new Set<UUID>();
  const queue: UUID[] = [rootAreaId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const area of areas) {
      if (area.parent_area_id === current && !descendants.has(area.id) && area.id !== rootAreaId) {
        descendants.add(area.id);
        queue.push(area.id);
      }
    }
  }
  return descendants;
}

export function translateSupabaseMinistryError(rawMessage: string): string {
  const lower = rawMessage.toLowerCase();
  if (
    lower.includes('cycle') ||
    lower.includes('ciclo') ||
    lower.includes('circular') ||
    lower.includes('ancestr') ||
    lower.includes('parent_area')
  ) {
    return 'No se puede asignar esa subárea padre porque generaría una jerarquía circular.';
  }
  if (
    lower.includes('duplicate') ||
    lower.includes('unique constraint') ||
    lower.includes('already exists') ||
    lower.includes('23505')
  ) {
    return 'Ya existe un registro equivalente o una solicitud activa para este elemento.';
  }
  if (
    lower.includes('permission denied') ||
    lower.includes('row-level security') ||
    lower.includes('not authorized') ||
    lower.includes('unauthorized') ||
    lower.includes('forbidden') ||
    lower.includes('42501')
  ) {
    return 'No tienes permisos suficientes en Supabase para realizar esta acción.';
  }
  if (lower.includes('active') && (lower.includes('member') || lower.includes('user'))) {
    return 'Solo usuarios activos de la organización pueden participar o asumir liderazgo.';
  }
  if (lower.includes('network') || lower.includes('failed to fetch')) {
    return 'No se pudo conectar con Supabase. Verifica tu conexión a internet e intenta nuevamente.';
  }
  return rawMessage;
}

export async function fetchSupabaseMinistriesBundle(
  organizationId: UUID = MAIN_ORGANIZATION_ID
): Promise<SupabaseMinistriesBundle> {
  const client = getSupabaseClient();

  const [ministriesRes, orgMembersRes, permsRes] = await Promise.all([
    client
      .from('ministries')
      .select('id, organization_id, name, description, icon, color, status, created_at, updated_at')
      .eq('organization_id', organizationId)
      .order('name', { ascending: true }),
    client
      .from('organization_memberships')
      .select('user_id')
      .eq('organization_id', organizationId)
      .eq('status', 'active'),
    client
      .from('permission_assignments')
      .select('id, organization_id, user_id, ministry_id, area_id, team_id, permission, created_at')
      .eq('organization_id', organizationId),
  ]);

  if (ministriesRes.error) {
    throw new Error(
      `No fue posible consultar los ministerios en Supabase: ${translateSupabaseMinistryError(
        ministriesRes.error.message
      )}`
    );
  }
  if (orgMembersRes.error) {
    throw new Error(
      `No fue posible consultar los miembros activos de la organización: ${translateSupabaseMinistryError(
        orgMembersRes.error.message
      )}`
    );
  }
  if (permsRes.error) {
    throw new Error(
      `No fue posible consultar las asignaciones de liderazgo en Supabase: ${translateSupabaseMinistryError(
        permsRes.error.message
      )}`
    );
  }

  const ministries = (ministriesRes.data ?? []) as SupabaseMinistryRow[];
  const permissionAssignments = (permsRes.data ?? []) as SupabasePermissionAssignmentRow[];
  const activeOrgUserIds = Array.from(
    new Set((orgMembersRes.data ?? []).map((row) => row.user_id as UUID))
  );

  const ministryIds = ministries.map((m) => m.id);

  let areas: SupabaseMinistryAreaRow[] = [];
  let areaMemberships: SupabaseMinistryAreaMembershipRow[] = [];
  let teams: SupabaseTeamRow[] = [];
  let serviceRoles: SupabaseServiceRoleRow[] = [];
  let ministryMemberships: SupabaseMinistryMembershipRow[] = [];
  let teamMemberships: SupabaseTeamMembershipRow[] = [];
  let userServiceRoles: SupabaseUserServiceRoleRow[] = [];
  let joinRequests: SupabaseMinistryJoinRequestRow[] = [];

  if (ministryIds.length > 0) {
    const [
      areasRes,
      areaMembersRes,
      teamsRes,
      rolesRes,
      minMembersRes,
      teamMembersRes,
      userRolesRes,
      joinReqsRes,
    ] = await Promise.all([
      client
        .from('ministry_areas')
        .select('id, ministry_id, parent_area_id, name, description, status, created_at')
        .in('ministry_id', ministryIds)
        .order('name', { ascending: true }),
      client
        .from('ministry_area_memberships')
        .select('area_id, ministry_id, user_id, status, created_at, updated_at')
        .in('ministry_id', ministryIds),
      client
        .from('teams')
        .select('id, ministry_id, area_id, name, description, status, created_at')
        .in('ministry_id', ministryIds)
        .order('name', { ascending: true }),
      client
        .from('service_roles')
        .select('id, ministry_id, area_id, name, description, status, created_at')
        .in('ministry_id', ministryIds)
        .order('name', { ascending: true }),
      client
        .from('ministry_memberships')
        .select('ministry_id, organization_id, user_id, status, created_at')
        .eq('organization_id', organizationId)
        .in('ministry_id', ministryIds),
      client
        .from('team_memberships')
        .select('team_id, ministry_id, user_id, status, created_at')
        .in('ministry_id', ministryIds),
      client
        .from('user_service_roles')
        .select('service_role_id, ministry_id, user_id, status, created_at')
        .in('ministry_id', ministryIds),
      client
        .from('ministry_join_requests')
        .select('id, organization_id, ministry_id, user_id, status, created_at, resolved_at, resolved_by')
        .eq('organization_id', organizationId)
        .in('ministry_id', ministryIds)
        .order('created_at', { ascending: false }),
    ]);

    if (areasRes.error) {
      throw new Error(
        `Error al consultar subáreas ministeriales: ${translateSupabaseMinistryError(
          areasRes.error.message
        )}`
      );
    }
    if (areaMembersRes.error) {
      throw new Error(
        `Error al consultar membresías de subáreas: ${translateSupabaseMinistryError(
          areaMembersRes.error.message
        )}`
      );
    }
    if (teamsRes.error) {
      throw new Error(
        `Error al consultar equipos ministeriales: ${translateSupabaseMinistryError(
          teamsRes.error.message
        )}`
      );
    }
    if (rolesRes.error) {
      throw new Error(
        `Error al consultar funciones de servicio: ${translateSupabaseMinistryError(
          rolesRes.error.message
        )}`
      );
    }
    if (minMembersRes.error) {
      throw new Error(
        `Error al consultar miembros de ministerios: ${translateSupabaseMinistryError(
          minMembersRes.error.message
        )}`
      );
    }
    if (teamMembersRes.error) {
      throw new Error(
        `Error al consultar miembros de equipos: ${translateSupabaseMinistryError(
          teamMembersRes.error.message
        )}`
      );
    }
    if (userRolesRes.error) {
      throw new Error(
        `Error al consultar funciones habilitadas: ${translateSupabaseMinistryError(
          userRolesRes.error.message
        )}`
      );
    }
    if (joinReqsRes.error) {
      throw new Error(
        `Error al consultar solicitudes de ingreso: ${translateSupabaseMinistryError(
          joinReqsRes.error.message
        )}`
      );
    }

    areas = (areasRes.data ?? []) as SupabaseMinistryAreaRow[];
    areaMemberships = (areaMembersRes.data ?? []) as SupabaseMinistryAreaMembershipRow[];
    teams = (teamsRes.data ?? []) as SupabaseTeamRow[];
    serviceRoles = (rolesRes.data ?? []) as SupabaseServiceRoleRow[];
    ministryMemberships = (minMembersRes.data ?? []) as SupabaseMinistryMembershipRow[];
    teamMemberships = (teamMembersRes.data ?? []) as SupabaseTeamMembershipRow[];
    userServiceRoles = (userRolesRes.data ?? []) as SupabaseUserServiceRoleRow[];
    joinRequests = (joinReqsRes.data ?? []) as SupabaseMinistryJoinRequestRow[];
  }

  const allProfileIds = Array.from(
    new Set<UUID>([
      ...activeOrgUserIds,
      ...permissionAssignments.map((p) => p.user_id),
      ...ministryMemberships.map((m) => m.user_id),
      ...areaMemberships.map((m) => m.user_id),
      ...teamMemberships.map((m) => m.user_id),
      ...joinRequests.map((r) => r.user_id),
    ])
  );

  const profilesById: Record<UUID, SupabaseProfileRow> = {};
  if (allProfileIds.length > 0) {
    const { data: profileRows, error: profilesError } = await client
      .from('profiles')
      .select('id, full_name, avatar_url, created_at, updated_at')
      .in('id', allProfileIds);

    if (profilesError) {
      throw new Error(
        `Error al consultar perfiles públicos: ${translateSupabaseMinistryError(
          profilesError.message
        )}`
      );
    }

    for (const row of (profileRows ?? []) as SupabaseProfileRow[]) {
      profilesById[row.id] = row;
    }
  }

  const activeUsers: SupabaseActiveOrgUser[] = activeOrgUserIds
    .map((userId) => {
      const profile = profilesById[userId];
      return {
        userId,
        fullName: profile?.full_name?.trim() || 'Usuario sin nombre',
        avatarUrl: profile?.avatar_url ?? null,
      };
    })
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'es'));

  return {
    ministries,
    areas,
    areaMemberships,
    teams,
    serviceRoles,
    ministryMemberships,
    teamMemberships,
    userServiceRoles,
    joinRequests,
    permissionAssignments,
    activeUsers,
    profilesById,
  };
}

// ============================================================
// Escrituras reales en Supabase (sin created_at / updated_at)
// ============================================================

export async function createSupabaseMinistry(params: {
  organizationId?: UUID;
  name: string;
  description?: string | null;
  icon: string;
  color: string;
}): Promise<SupabaseMinistryRow> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('ministries')
    .insert({
      organization_id: params.organizationId ?? MAIN_ORGANIZATION_ID,
      name: params.name.trim(),
      description: params.description?.trim() || null,
      icon: params.icon,
      color: params.color,
      status: 'active',
    })
    .select('id, organization_id, name, description, icon, color, status, created_at, updated_at')
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo crear el ministerio: ${translateSupabaseMinistryError(
        error?.message ?? 'Respuesta vacía de Supabase'
      )}`
    );
  }
  return data as SupabaseMinistryRow;
}

export async function updateSupabaseMinistry(params: {
  ministryId: UUID;
  name: string;
  description?: string | null;
  icon: string;
  color: string;
}): Promise<SupabaseMinistryRow> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('ministries')
    .update({
      name: params.name.trim(),
      description: params.description?.trim() || null,
      icon: params.icon,
      color: params.color,
    })
    .eq('id', params.ministryId)
    .select('id, organization_id, name, description, icon, color, status, created_at, updated_at')
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo actualizar el ministerio: ${translateSupabaseMinistryError(
        error?.message ?? 'Respuesta vacía de Supabase'
      )}`
    );
  }
  return data as SupabaseMinistryRow;
}

export async function createSupabaseMinistryArea(params: {
  ministryId: UUID;
  parentAreaId?: UUID | null;
  name: string;
  description?: string | null;
}): Promise<SupabaseMinistryAreaRow> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('ministry_areas')
    .insert({
      ministry_id: params.ministryId,
      parent_area_id: params.parentAreaId || null,
      name: params.name.trim(),
      description: params.description?.trim() || null,
      status: 'active',
    })
    .select('id, ministry_id, parent_area_id, name, description, status, created_at')
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo crear la subárea: ${translateSupabaseMinistryError(
        error?.message ?? 'Respuesta vacía de Supabase'
      )}`
    );
  }
  return data as SupabaseMinistryAreaRow;
}

export async function updateSupabaseMinistryArea(params: {
  areaId: UUID;
  name?: string;
  description?: string | null;
  parentAreaId?: UUID | null;
  status?: SupabaseMinistryStatus;
}): Promise<SupabaseMinistryAreaRow> {
  const client = getSupabaseClient();
  const patch: Record<string, unknown> = {};
  if (params.name !== undefined) patch.name = params.name.trim();
  if (params.description !== undefined) patch.description = params.description?.trim() || null;
  if (params.parentAreaId !== undefined) patch.parent_area_id = params.parentAreaId || null;
  if (params.status !== undefined) patch.status = params.status;

  const { data, error } = await client
    .from('ministry_areas')
    .update(patch)
    .eq('id', params.areaId)
    .select('id, ministry_id, parent_area_id, name, description, status, created_at')
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo actualizar la subárea: ${translateSupabaseMinistryError(
        error?.message ?? 'Respuesta vacía de Supabase'
      )}`
    );
  }
  return data as SupabaseMinistryAreaRow;
}

export async function createSupabaseTeam(params: {
  ministryId: UUID;
  areaId?: UUID | null;
  name: string;
  description?: string | null;
}): Promise<SupabaseTeamRow> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('teams')
    .insert({
      ministry_id: params.ministryId,
      area_id: params.areaId || null,
      name: params.name.trim(),
      description: params.description?.trim() || null,
      status: 'active',
    })
    .select('id, ministry_id, area_id, name, description, status, created_at')
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo crear el equipo: ${translateSupabaseMinistryError(
        error?.message ?? 'Respuesta vacía de Supabase'
      )}`
    );
  }
  return data as SupabaseTeamRow;
}

export async function updateSupabaseTeam(params: {
  teamId: UUID;
  name?: string;
  description?: string | null;
  areaId?: UUID | null;
  status?: SupabaseMinistryStatus;
}): Promise<SupabaseTeamRow> {
  const client = getSupabaseClient();
  const patch: Record<string, unknown> = {};
  if (params.name !== undefined) patch.name = params.name.trim();
  if (params.description !== undefined) patch.description = params.description?.trim() || null;
  if (params.areaId !== undefined) patch.area_id = params.areaId || null;
  if (params.status !== undefined) patch.status = params.status;

  const { data, error } = await client
    .from('teams')
    .update(patch)
    .eq('id', params.teamId)
    .select('id, ministry_id, area_id, name, description, status, created_at')
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo actualizar el equipo: ${translateSupabaseMinistryError(
        error?.message ?? 'Respuesta vacía de Supabase'
      )}`
    );
  }
  return data as SupabaseTeamRow;
}

export async function createSupabaseServiceRole(params: {
  ministryId: UUID;
  areaId?: UUID | null;
  name: string;
  description?: string | null;
}): Promise<SupabaseServiceRoleRow> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('service_roles')
    .insert({
      ministry_id: params.ministryId,
      area_id: params.areaId || null,
      name: params.name.trim(),
      description: params.description?.trim() || null,
      status: 'active',
    })
    .select('id, ministry_id, area_id, name, description, status, created_at')
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo crear la función de servicio: ${translateSupabaseMinistryError(
        error?.message ?? 'Respuesta vacía de Supabase'
      )}`
    );
  }
  return data as SupabaseServiceRoleRow;
}

export async function updateSupabaseServiceRole(params: {
  roleId: UUID;
  name?: string;
  description?: string | null;
  areaId?: UUID | null;
  status?: SupabaseMinistryStatus;
}): Promise<SupabaseServiceRoleRow> {
  const client = getSupabaseClient();
  const patch: Record<string, unknown> = {};
  if (params.name !== undefined) patch.name = params.name.trim();
  if (params.description !== undefined) patch.description = params.description?.trim() || null;
  if (params.areaId !== undefined) patch.area_id = params.areaId || null;
  if (params.status !== undefined) patch.status = params.status;

  const { data, error } = await client
    .from('service_roles')
    .update(patch)
    .eq('id', params.roleId)
    .select('id, ministry_id, area_id, name, description, status, created_at')
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo actualizar la función de servicio: ${translateSupabaseMinistryError(
        error?.message ?? 'Respuesta vacía de Supabase'
      )}`
    );
  }
  return data as SupabaseServiceRoleRow;
}

// ============================================================
// RPCs verificadas en Supabase
// ============================================================

export async function setSupabaseMinistryLeader(params: {
  ministryId: UUID;
  userId: UUID;
  enabled: boolean;
}): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc('vc_set_ministry_leader', {
    p_ministry_id: params.ministryId,
    p_user_id: params.userId,
    p_enabled: params.enabled,
  });

  if (error) {
    throw new Error(
      `No se pudo actualizar el liderazgo del ministerio: ${translateSupabaseMinistryError(
        error.message
      )}`
    );
  }
}

export interface SupabaseAreaCandidateRow {
  user_id: UUID;
  full_name: string;
  avatar_url: string | null;
  is_ministry_member: boolean;
  is_area_member: boolean;
}

export async function setSupabaseAreaLeader(params: {
  areaId: UUID;
  userId: UUID;
  enabled: boolean;
}): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc('vc_set_area_leader', {
    p_area_id: params.areaId,
    p_user_id: params.userId,
    p_enabled: params.enabled,
  });

  if (error) {
    throw new Error(
      `No se pudo actualizar el liderazgo de la subárea: ${translateSupabaseMinistryError(
        error.message
      )}`
    );
  }
}

export async function setSupabaseAreaMember(params: {
  areaId: UUID;
  userId: UUID;
  enabled: boolean;
}): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc('vc_set_area_member', {
    p_area_id: params.areaId,
    p_user_id: params.userId,
    p_enabled: params.enabled,
  });

  if (error) {
    throw new Error(
      `No se pudo actualizar la membresía de la subárea: ${translateSupabaseMinistryError(
        error.message
      )}`
    );
  }
}

export async function searchSupabaseAreaCandidates(params: {
  areaId: UUID;
  search?: string;
}): Promise<SupabaseAreaCandidateRow[]> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('vc_search_area_candidates', {
    p_area_id: params.areaId,
    p_query: params.search?.trim() || '',
  });

  if (error) {
    throw new Error(
      `No se pudo buscar servidores disponibles para la subárea: ${translateSupabaseMinistryError(
        error.message
      )}`
    );
  }
  return (data ?? []) as SupabaseAreaCandidateRow[];
}

export async function setSupabaseTeamLeader(params: {
  teamId: UUID;
  userId: UUID;
  enabled: boolean;
}): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc('vc_set_team_leader', {
    p_team_id: params.teamId,
    p_user_id: params.userId,
    p_enabled: params.enabled,
  });

  if (error) {
    throw new Error(
      `No se pudo actualizar la jefatura del equipo: ${translateSupabaseMinistryError(
        error.message
      )}`
    );
  }
}

export async function addSupabaseMinistryMember(params: {
  ministryId: UUID;
  userId: UUID;
}): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc('vc_add_ministry_member', {
    p_ministry_id: params.ministryId,
    p_user_id: params.userId,
  });

  if (error) {
    throw new Error(
      `No se pudo incorporar al servidor en el ministerio: ${translateSupabaseMinistryError(
        error.message
      )}`
    );
  }
}

export async function archiveSupabaseMinistryMember(params: {
  ministryId: UUID;
  userId: UUID;
}): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc('vc_archive_ministry_member', {
    p_ministry_id: params.ministryId,
    p_user_id: params.userId,
  });

  if (error) {
    throw new Error(
      `No se pudo archivar al miembro del ministerio: ${translateSupabaseMinistryError(
        error.message
      )}`
    );
  }
}

export async function setSupabaseTeamMember(params: {
  teamId: UUID;
  userId: UUID;
  enabled: boolean;
}): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc('vc_set_team_member', {
    p_team_id: params.teamId,
    p_user_id: params.userId,
    p_enabled: params.enabled,
  });

  if (error) {
    throw new Error(
      `No se pudo actualizar la pertenencia al equipo: ${translateSupabaseMinistryError(
        error.message
      )}`
    );
  }
}

export async function setSupabaseUserServiceRole(params: {
  roleId: UUID;
  userId: UUID;
  enabled: boolean;
}): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc('vc_set_service_role', {
    p_role_id: params.roleId,
    p_user_id: params.userId,
    p_enabled: params.enabled,
  });

  if (error) {
    throw new Error(
      `No se pudo actualizar la función habilitada del servidor: ${translateSupabaseMinistryError(
        error.message
      )}`
    );
  }
}

export async function submitSupabaseJoinRequest(params: {
  organizationId?: UUID;
  ministryId: UUID;
  userId: UUID;
}): Promise<SupabaseMinistryJoinRequestRow> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('ministry_join_requests')
    .insert({
      organization_id: params.organizationId ?? MAIN_ORGANIZATION_ID,
      ministry_id: params.ministryId,
      user_id: params.userId,
      status: 'pending' as SupabaseJoinRequestStatus,
    })
    .select('id, organization_id, ministry_id, user_id, status, created_at, resolved_at, resolved_by')
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo enviar la solicitud de ingreso: ${translateSupabaseMinistryError(
        error?.message ?? 'Respuesta vacía de Supabase'
      )}`
    );
  }
  return data as SupabaseMinistryJoinRequestRow;
}

export async function cancelSupabaseJoinRequest(params: {
  requestId: UUID;
  userId: UUID;
}): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client
    .from('ministry_join_requests')
    .update({ status: 'cancelled' as SupabaseJoinRequestStatus })
    .eq('id', params.requestId)
    .eq('user_id', params.userId)
    .eq('status', 'pending');

  if (error) {
    throw new Error(
      `No se pudo cancelar la solicitud: ${translateSupabaseMinistryError(error.message)}`
    );
  }
}

export async function resolveSupabaseJoinRequest(params: {
  requestId: UUID;
  approved: boolean;
}): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc('vc_resolve_join_request', {
    p_request_id: params.requestId,
    p_approved: params.approved,
  });

  if (error) {
    throw new Error(
      `No se pudo resolver la solicitud de ingreso: ${translateSupabaseMinistryError(
        error.message
      )}`
    );
  }
}
