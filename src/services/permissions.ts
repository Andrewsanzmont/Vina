import type { PermissionAssignment, Profile, UUID } from '../types/domain';

function isValidatedActive(profile: Profile | null | undefined): boolean {
  return Boolean(profile && profile.account_status === 'active');
}

function hasOrgLevelRole(
  profile: Profile | null | undefined,
  permissions: PermissionAssignment[],
  roles: Array<'superadmin' | 'general_admin' | 'organization_admin'>
): boolean {
  if (!isValidatedActive(profile) || !profile) return false;
  return permissions.some(
    (p) =>
      p.profile_id === profile.id &&
      roles.includes(p.role as 'superadmin' | 'general_admin' | 'organization_admin')
  );
}

export function isSuperAdmin(
  profile: Profile | null | undefined,
  permissions: PermissionAssignment[]
): boolean {
  return hasOrgLevelRole(profile, permissions, ['superadmin']);
}

export function isGeneralAdmin(
  profile: Profile | null | undefined,
  permissions: PermissionAssignment[]
): boolean {
  return hasOrgLevelRole(profile, permissions, [
    'superadmin',
    'general_admin',
    'organization_admin',
  ]);
}

export function canManageOrganization(
  profile: Profile | null | undefined,
  permissions: PermissionAssignment[]
): boolean {
  return isGeneralAdmin(profile, permissions);
}

export function canCreateMinistry(
  profile: Profile | null | undefined,
  permissions: PermissionAssignment[]
): boolean {
  return isGeneralAdmin(profile, permissions);
}

export function canManageMinistry(
  profile: Profile | null | undefined,
  permissions: PermissionAssignment[],
  ministryId: UUID
): boolean {
  if (!isValidatedActive(profile) || !profile) return false;
  if (isGeneralAdmin(profile, permissions)) return true;
  return permissions.some(
    (p) =>
      p.profile_id === profile.id &&
      p.role === 'ministry_leader' &&
      p.ministry_id === ministryId
  );
}

export function isAreaLeader(
  profile: Profile | null | undefined,
  permissions: PermissionAssignment[],
  ministryId: UUID,
  areaId: UUID | null | undefined
): boolean {
  if (!isValidatedActive(profile) || !profile || !areaId) return false;
  return permissions.some(
    (p) =>
      p.profile_id === profile.id &&
      p.role === 'area_leader' &&
      p.ministry_id === ministryId &&
      p.area_id === areaId
  );
}

export function canManageArea(
  profile: Profile | null | undefined,
  permissions: PermissionAssignment[],
  ministryId: UUID,
  areaId: UUID | null | undefined
): boolean {
  if (!isValidatedActive(profile) || !profile) return false;
  if (canManageMinistry(profile, permissions, ministryId)) return true;
  return isAreaLeader(profile, permissions, ministryId, areaId);
}

export function canManageMinistryScope(
  profile: Profile | null | undefined,
  permissions: PermissionAssignment[],
  ministryId: UUID,
  areaId?: UUID | null
): boolean {
  if (!isValidatedActive(profile) || !profile) return false;
  if (canManageMinistry(profile, permissions, ministryId)) return true;
  if (!areaId) return false;
  return isAreaLeader(profile, permissions, ministryId, areaId);
}

export function canManageAnyArea(
  profile: Profile | null | undefined,
  permissions: PermissionAssignment[],
  ministryId: UUID
): boolean {
  if (!isValidatedActive(profile) || !profile) return false;
  if (canManageMinistry(profile, permissions, ministryId)) return true;
  return permissions.some(
    (p) =>
      p.profile_id === profile.id &&
      p.role === 'area_leader' &&
      p.ministry_id === ministryId &&
      Boolean(p.area_id)
  );
}

export function getManageableAreaIds(
  profile: Profile | null | undefined,
  permissions: PermissionAssignment[],
  ministryId: UUID
): UUID[] {
  if (!isValidatedActive(profile) || !profile) return [];
  const set = new Set<UUID>();
  for (const p of permissions) {
    if (
      p.profile_id === profile.id &&
      p.role === 'area_leader' &&
      p.ministry_id === ministryId &&
      p.area_id
    ) {
      set.add(p.area_id);
    }
  }
  return Array.from(set);
}

export function canManageTeam(
  profile: Profile | null | undefined,
  permissions: PermissionAssignment[],
  ministryId: UUID,
  teamId?: UUID | null
): boolean {
  if (!isValidatedActive(profile) || !profile) return false;
  if (canManageMinistry(profile, permissions, ministryId)) return true;
  if (!teamId) return false;
  return permissions.some(
    (p) =>
      p.profile_id === profile.id &&
      p.role === 'team_leader' &&
      p.ministry_id === ministryId &&
      p.team_id === teamId
  );
}

export function canCreateEvent(
  profile: Profile | null | undefined,
  permissions: PermissionAssignment[]
): boolean {
  return isGeneralAdmin(profile, permissions);
}

export function canAssignServer(
  profile: Profile | null | undefined,
  permissions: PermissionAssignment[],
  ministryId: UUID,
  teamId?: UUID | null,
  areaId?: UUID | null
): boolean {
  if (!isValidatedActive(profile) || !profile) return false;
  if (canManageMinistryScope(profile, permissions, ministryId, areaId)) return true;
  if (teamId) {
    return canManageTeam(profile, permissions, ministryId, teamId);
  }
  // Si es jefe de equipo dentro del ministerio, puede preparar asignaciones de su equipo
  return permissions.some(
    (p) =>
      p.profile_id === profile.id &&
      p.role === 'team_leader' &&
      p.ministry_id === ministryId
  );
}

export function canPublishPlanning(
  profile: Profile | null | undefined,
  permissions: PermissionAssignment[],
  ministryId: UUID,
  teamId?: UUID | null,
  areaId?: UUID | null
): boolean {
  if (!isValidatedActive(profile) || !profile) return false;
  if (canManageMinistryScope(profile, permissions, ministryId, areaId)) return true;
  // Jefe de equipo NO puede publicar por defecto salvo delegación explícita can_publish: true
  return permissions.some(
    (p) =>
      p.profile_id === profile.id &&
      p.role === 'team_leader' &&
      p.ministry_id === ministryId &&
      (!teamId || p.team_id === teamId) &&
      p.can_publish === true
  );
}

export function canViewChurchCalendar(profile: Profile | null | undefined): boolean {
  return isValidatedActive(profile);
}

export function canManageUsers(
  profile: Profile | null | undefined,
  permissions: PermissionAssignment[]
): boolean {
  return isGeneralAdmin(profile, permissions);
}

export function canApproveReplacement(
  profile: Profile | null | undefined,
  permissions: PermissionAssignment[],
  ministryId: UUID,
  areaId?: UUID | null
): boolean {
  return canManageMinistryScope(profile, permissions, ministryId, areaId);
}

export function getManageableMinistryIds(
  profile: Profile | null | undefined,
  permissions: PermissionAssignment[],
  allMinistryIds: UUID[]
): UUID[] {
  if (!isValidatedActive(profile) || !profile) return [];
  if (isGeneralAdmin(profile, permissions)) return allMinistryIds;
  const set = new Set<UUID>();
  for (const p of permissions) {
    if (
      p.profile_id === profile.id &&
      (p.role === 'ministry_leader' || p.role === 'area_leader' || p.role === 'team_leader') &&
      p.ministry_id
    ) {
      set.add(p.ministry_id);
    }
  }
  return Array.from(set);
}

export function getUserRoleSummaryLabels(
  profile: Profile | null | undefined,
  permissions: PermissionAssignment[]
): string[] {
  if (!profile) return [];
  const userPerms = permissions.filter((p) => p.profile_id === profile.id);
  const labels = new Set<string>();
  for (const p of userPerms) {
    switch (p.role) {
      case 'superadmin':
        labels.add('Superadministrador');
        break;
      case 'general_admin':
      case 'organization_admin':
        labels.add('Administrador general');
        break;
      case 'ministry_leader':
        labels.add('Líder de ministerio');
        break;
      case 'area_leader':
        labels.add('Líder de subárea');
        break;
      case 'team_leader':
        labels.add('Jefe de equipo');
        break;
      case 'server':
        labels.add('Servidor');
        break;
    }
  }
  if (labels.size === 0) labels.add('Servidor');
  return Array.from(labels);
}
