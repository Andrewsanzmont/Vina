import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  canApproveReplacement,
  canAssignServer,
  canManageAnyArea,
  canManageArea,
  canManageMinistry,
  canManageMinistryScope,
  canPublishPlanning,
  getManageableAreaIds,
  getManageableMinistryIds,
  getUserRoleSummaryLabels,
  isAreaLeader,
} from '../services/permissions';
import { formatSupabasePermissionLabel } from '../services/supabase/supabaseUsersService';
import {
  buildCreateAreaPlanningDraftRpcParams,
  executeCopyPlanningCopy,
} from '../services/supabase/supabasePlanningService';
import { resolveSafeNotificationDestination } from '../services/supabase/supabaseNotificationsService';
import { computePermissionChangeImpact } from '../lib/sessionRevalidation';
import type {
  PermissionAssignment,
  Profile,
  SupabaseEventRequirementRow,
  SupabaseEventRow,
} from '../types/domain';

const ORG_ID = 'org-1';
const MIN_PRODUCCION = 'min-produccion';
const AREA_AUDIO = 'area-audio';
const AREA_DATA = 'area-data';
const AREA_STREAMING = 'area-streaming';

function makeProfile(id: string, fullName: string, status: Profile['account_status'] = 'active'): Profile {
  return {
    id,
    full_name: fullName,
    email: `${id}@example.com`,
    account_status: status,
    theme_preference: 'light',
    notification_preferences: {
      in_app: true,
      email_summary: true,
      reminder_48h: true,
    },
    onboarding_completed: true,
    email_verified: true,
    created_at: '2027-01-01T00:00:00Z',
    updated_at: '2027-01-01T00:00:00Z',
  };
}

function makePerm(partial: Partial<PermissionAssignment> & Pick<PermissionAssignment, 'profile_id' | 'role'>): PermissionAssignment {
  return {
    id: `perm-${partial.profile_id}-${partial.role}-${partial.area_id ?? 'none'}-${partial.ministry_id ?? 'none'}`,
    organization_id: ORG_ID,
    created_at: '2027-01-01T00:00:00Z',
    ...partial,
  };
}

const migrationPath = resolve(process.cwd(), 'supabase/pending/14.8_area_leadership_and_planning.sql');
const rollbackPath = resolve(process.cwd(), 'supabase/pending/14.8_area_leadership_rollback.sql');

const migrationSql = readFileSync(migrationPath, 'utf8');
const rollbackSql = readFileSync(rollbackPath, 'utf8');

describe('Permisos de liderazgo por subárea (area_leader)', () => {
  const paulo = makeProfile('paulo', 'Paulo Poblete');
  const nicole = makeProfile('nicole', 'Nicole Vásquez');
  const coLeader1 = makeProfile('co1', 'Co-Líder Streaming 1');
  const coLeader2 = makeProfile('co2', 'Co-Líder Streaming 2');
  const server = makeProfile('srv', 'Servidor General');

  const permissions: PermissionAssignment[] = [
    makePerm({ profile_id: paulo.id, role: 'ministry_leader', ministry_id: MIN_PRODUCCION }),
    makePerm({ profile_id: paulo.id, role: 'area_leader', ministry_id: MIN_PRODUCCION, area_id: AREA_AUDIO }),
    makePerm({ profile_id: nicole.id, role: 'area_leader', ministry_id: MIN_PRODUCCION, area_id: AREA_DATA }),
    makePerm({ profile_id: coLeader1.id, role: 'area_leader', ministry_id: MIN_PRODUCCION, area_id: AREA_STREAMING }),
    makePerm({ profile_id: coLeader2.id, role: 'area_leader', ministry_id: MIN_PRODUCCION, area_id: AREA_STREAMING }),
  ];

  it('no amplía canManageMinistry para líderes exclusivos de subárea', () => {
    expect(canManageMinistry(paulo, permissions, MIN_PRODUCCION)).toBe(true);
    expect(canManageMinistry(nicole, permissions, MIN_PRODUCCION)).toBe(false);
    expect(canManageMinistry(coLeader1, permissions, MIN_PRODUCCION)).toBe(false);
    expect(canManageMinistry(server, permissions, MIN_PRODUCCION)).toBe(false);
  });

  it('permite que Nicole publique y gestione Data sin acceder a Audio ni a funciones sin subárea', () => {
    expect(isAreaLeader(nicole, permissions, MIN_PRODUCCION, AREA_DATA)).toBe(true);
    expect(isAreaLeader(nicole, permissions, MIN_PRODUCCION, AREA_AUDIO)).toBe(false);

    expect(canManageArea(nicole, permissions, MIN_PRODUCCION, AREA_DATA)).toBe(true);
    expect(canManageArea(nicole, permissions, MIN_PRODUCCION, AREA_AUDIO)).toBe(false);

    expect(canPublishPlanning(nicole, permissions, MIN_PRODUCCION, null, AREA_DATA)).toBe(true);
    expect(canPublishPlanning(nicole, permissions, MIN_PRODUCCION, null, AREA_AUDIO)).toBe(false);
    expect(canPublishPlanning(nicole, permissions, MIN_PRODUCCION, null, null)).toBe(false);

    expect(canAssignServer(nicole, permissions, MIN_PRODUCCION, null, AREA_DATA)).toBe(true);
    expect(canAssignServer(nicole, permissions, MIN_PRODUCCION, null, AREA_AUDIO)).toBe(false);

    expect(canApproveReplacement(nicole, permissions, MIN_PRODUCCION, AREA_DATA)).toBe(true);
    expect(canApproveReplacement(nicole, permissions, MIN_PRODUCCION, AREA_AUDIO)).toBe(false);
    expect(canApproveReplacement(nicole, permissions, MIN_PRODUCCION, null)).toBe(false);
  });

  it('mantiene funciones sin subárea (area_id = null) bajo control exclusivo del ministerio', () => {
    expect(canManageMinistryScope(paulo, permissions, MIN_PRODUCCION, null)).toBe(true);
    expect(canManageMinistryScope(nicole, permissions, MIN_PRODUCCION, null)).toBe(false);
    expect(canManageMinistryScope(coLeader1, permissions, MIN_PRODUCCION, null)).toBe(false);
  });

  it('soporta múltiples co-líderes simultáneos en una misma subárea', () => {
    expect(canPublishPlanning(coLeader1, permissions, MIN_PRODUCCION, null, AREA_STREAMING)).toBe(true);
    expect(canPublishPlanning(coLeader2, permissions, MIN_PRODUCCION, null, AREA_STREAMING)).toBe(true);
    expect(canPublishPlanning(coLeader1, permissions, MIN_PRODUCCION, null, AREA_DATA)).toBe(false);
  });

  it('reconoce ministerios y subáreas gestionables y etiquetas en español', () => {
    expect(canManageAnyArea(nicole, permissions, MIN_PRODUCCION)).toBe(true);
    expect(canManageAnyArea(server, permissions, MIN_PRODUCCION)).toBe(false);
    expect(getManageableAreaIds(nicole, permissions, MIN_PRODUCCION)).toEqual([AREA_DATA]);
    expect(getManageableMinistryIds(nicole, permissions, [MIN_PRODUCCION])).toContain(MIN_PRODUCCION);
    expect(getUserRoleSummaryLabels(nicole, permissions)).toContain('Líder de subárea');
    expect(formatSupabasePermissionLabel('area_leader')).toBe('Líder de subárea');
  });

  it('detecta revocación o cambio de subárea en revalidación de sesión', () => {
    const before = [
      makePerm({ profile_id: nicole.id, role: 'area_leader', ministry_id: MIN_PRODUCCION, area_id: AREA_DATA }),
    ];
    const revoked: PermissionAssignment[] = [];
    const switchedArea = [
      makePerm({ profile_id: nicole.id, role: 'area_leader', ministry_id: MIN_PRODUCCION, area_id: AREA_AUDIO }),
    ];

    const revokedImpact = computePermissionChangeImpact(
      { profile: nicole, membershipStatus: 'active', permissions: before },
      { profile: nicole, membershipStatus: 'active', permissions: revoked }
    );
    expect(revokedImpact.lostLeadership).toBe(true);
    expect(revokedImpact.permissionsChanged).toBe(true);
    expect(revokedImpact.cachePrefixesToRemove).toContain('supabase-planning');

    const switchedImpact = computePermissionChangeImpact(
      { profile: nicole, membershipStatus: 'active', permissions: before },
      { profile: nicole, membershipStatus: 'active', permissions: switchedArea }
    );
    expect(switchedImpact.lostLeadership).toBe(true);
    expect(switchedImpact.gainedLeadership).toBe(true);
    expect(switchedImpact.permissionsChanged).toBe(true);
  });

  it('permite destinos de notificación de subárea y bloquea rutas admin para area_leader', () => {
    const ok = resolveSafeNotificationDestination({
      actionUrl: `/ministerios/${MIN_PRODUCCION}/subareas`,
      currentUser: nicole,
      permissions,
      activeMinistryIds: [MIN_PRODUCCION],
    });
    expect(ok.allowed).toBe(true);

    const deniedAdmin = resolveSafeNotificationDestination({
      actionUrl: '/admin/permisos',
      currentUser: nicole,
      permissions,
      activeMinistryIds: [MIN_PRODUCCION],
    });
    expect(deniedAdmin.allowed).toBe(false);
  });
});

describe('Planificación y copia con alcance de subárea', () => {
  it('construye parámetros RPC con p_area_id explícito', () => {
    expect(
      buildCreateAreaPlanningDraftRpcParams({
        eventId: 'ev-1',
        ministryId: MIN_PRODUCCION,
        areaId: AREA_DATA,
      })
    ).toEqual({
      p_event_id: 'ev-1',
      p_ministry_id: MIN_PRODUCCION,
      p_area_id: AREA_DATA,
    });
  });

  it('pasa targetAreaId a createDraft y fetchTargetState al copiar dentro de una subárea', async () => {
    const calls: Array<{ fn: string; areaId?: string | null }> = [];
    const sourceEvent: SupabaseEventRow = {
      id: 'ev-src',
      organization_id: ORG_ID,
      series_id: null,
      recurrence_key: null,
      name: 'Domingo 09:30',
      event_type: 'Reunión general',
      description: null,
      location: 'Templo',
      instructions: null,
      starts_at: '2027-01-10T12:30:00Z',
      ends_at: '2027-01-10T14:15:00Z',
      arrival_at: '2027-01-10T11:30:00Z',
      rehearsal_starts_at: null,
      rehearsal_ends_at: null,
      status: 'scheduled',
      created_by: 'admin-1',
      created_at: '2027-01-01T00:00:00Z',
      updated_at: '2027-01-01T00:00:00Z',
    };
    const targetEvent: SupabaseEventRow = {
      ...sourceEvent,
      id: 'ev-dst',
      name: 'Domingo 12:00',
      starts_at: '2027-01-10T15:00:00Z',
      ends_at: '2027-01-10T16:45:00Z',
      arrival_at: '2027-01-10T14:00:00Z',
    };
    const sourceReq: SupabaseEventRequirementRow = {
      id: 'req-1',
      planning_revision_id: 'rev-src',
      event_id: sourceEvent.id,
      ministry_id: MIN_PRODUCCION,
      service_role_id: 'role-data',
      team_id: null,
      required_count: 1,
      arrival_at: null,
      starts_at: null,
      ends_at: null,
      instructions: null,
      created_at: '2027-01-01T00:00:00Z',
      updated_at: '2027-01-01T00:00:00Z',
    };

    const result = await executeCopyPlanningCopy(
      {
        ministryId: MIN_PRODUCCION,
        targetAreaId: AREA_DATA,
        canManage: true,
        sourceEvent,
        sourceRevisionId: 'rev-src',
        sourceRequirements: [sourceReq],
        sourceAssignments: [],
        targetEvent,
        mode: 'structure_only',
        includeInstructions: true,
        timeStrategy: 'inherit_target',
        mergeStrategy: 'fill_missing',
        rolesById: { 'role-data': { name: 'Proyección' } },
        profilesById: {},
        nowIso: '2027-01-05T00:00:00Z',
      },
      {
        createDraft: async ({ areaId }) => {
          calls.push({ fn: 'createDraft', areaId });
          return 'rev-dst';
        },
        fetchTargetState: async ({ areaId }) => {
          calls.push({ fn: 'fetchTargetState', areaId });
          return {
            draftRevision: {
              id: 'rev-dst',
              organization_id: ORG_ID,
              event_id: targetEvent.id,
              ministry_id: MIN_PRODUCCION,
              area_id: AREA_DATA,
              version: 1,
              status: 'draft',
              publication_batch_id: null,
              created_by: 'nicole',
              published_by: null,
              published_at: null,
              created_at: '2027-01-05T00:00:00Z',
              updated_at: '2027-01-05T00:00:00Z',
            },
            requirements: [],
            assignments: [],
          };
        },
        saveRequirement: async () => 'req-dst',
        getAvailableServers: async () => [],
        getAssignmentWarnings: async () => ({
          user_id: '',
          event_id: '',
          monthly_turns: 0,
          consecutive_weeks: 0,
          same_day_meetings: 0,
          warnings: [],
        }),
        assignServer: async () => 'asg-dst',
      }
    );

    expect(calls).toEqual([
      { fn: 'createDraft', areaId: AREA_DATA },
      { fn: 'fetchTargetState', areaId: AREA_DATA },
    ]);
    expect(result.functionsCopied).toBe(1);
    expect(result.targetDraftRevisionId).toBe('rev-dst');
  });
});

describe('Migración SQL 14.8 y Rollback (integridad y seguridad)', () => {
  it('mantiene ROLLBACK como instrucción final en migración y reversión', () => {
    expect(migrationSql.trim().endsWith('ROLLBACK;')).toBe(true);
    expect(rollbackSql.trim().endsWith('ROLLBACK;')).toBe(true);
  });

  it('no amplía vc_private.can_manage_ministry en 14.8', () => {
    expect(migrationSql).not.toMatch(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+vc_private\.can_manage_ministry\s*\(/i);
  });

  it('conserva continuidad de servicio 14.7 y verifica subárea en validate_assignment_with_start', () => {
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION vc_private.validate_assignment_with_start');
    expect(migrationSql).toContain('r.area_id IS NOT DISTINCT FROM v_target_area_id');
  });

  it('incluye nuevas RPCs y tabla ministry_area_memberships con seguridad y sin duplicar correos', () => {
    expect(migrationSql).toContain('CREATE TABLE public.ministry_area_memberships');
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION public.vc_set_area_leader');
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION public.vc_set_area_member');
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION public.vc_search_area_candidates');
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION public.vc_create_area_planning_draft');
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION vc_private.resolve_replacement');
    expect(migrationSql).toContain('area_id IS NOT DISTINCT FROM v_revision.area_id');
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION vc_private.can_deliver_job');
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION public.vc_claim_email_jobs');
    expect(migrationSql).toContain("permission = 'area_leader'");
  });

  it('protege el rollback contra pérdida de datos post-migración y restaura el estado 14.7', () => {
    expect(rollbackSql).toContain("permission = 'area_leader'");
    expect(rollbackSql).toContain('ministry_area_memberships');
    expect(rollbackSql).toContain('CREATE OR REPLACE FUNCTION vc_private.validate_assignment_with_start');
    expect(rollbackSql).toContain('DROP TABLE IF EXISTS public.ministry_area_memberships');
    expect(rollbackSql).toContain('DROP FUNCTION IF EXISTS public.vc_create_area_planning_draft');
  });
});

it('consulta las columnas de membresía y los parámetros que declara la migración', () => {
  const service = readFileSync(resolve('src/services/supabase/supabaseMinistriesService.ts'), 'utf8');
  const query = service.split(".from('ministry_area_memberships')")[1].split('.in(')[0];
  expect(query).not.toContain('organization_id');
  expect(service).toContain('p_query: params.search');
  expect(service).toContain('is_ministry_member: boolean');
  expect(service).toContain('is_area_member: boolean');
});
