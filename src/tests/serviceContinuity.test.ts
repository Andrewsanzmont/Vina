import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  SERVICE_CONTINUITY_NOTICE,
  SERVICE_CONTINUITY_WARNING_CODE,
  buildCopyPlanningPreview,
  checkLocalServerEligibility,
  classifyCopyPlanningOutcome,
  evaluateShiftOverlap,
  executeCopyPlanningCopy,
  findServiceContinuityNoticeForAssignment,
  formatAssignmentWarningLabel,
  type ActiveAssignmentConflictCandidate,
  type ExecuteCopyPlanningDeps,
} from '../services/supabase/supabasePlanningService';
import type {
  SupabaseEventRequirementRow,
  SupabaseEventRow,
  SupabasePlanningRevisionRow,
  SupabasePublicAssignmentRow,
} from '../types/domain';

const ORG_ID = '10000000-0000-4000-8000-000000000001';
const OTHER_ORG_ID = '10000000-0000-4000-8000-000000000099';
const MIN_PROD = '20000000-0000-4000-8000-000000000001';
const MIN_OTHER = '20000000-0000-4000-8000-000000000002';

const EV_SUN_1 = '30000000-0000-4000-8000-000000000001';
const EV_SUN_2 = '30000000-0000-4000-8000-000000000002';
const EV_SUN_3 = '30000000-0000-4000-8000-000000000003';
const EV_NEXT_DAY = '30000000-0000-4000-8000-000000000004';

const REV_SRC = '40000000-0000-4000-8000-000000000001';
const REV_DST = '40000000-0000-4000-8000-000000000002';

const ROLE_AUDIO_BAND = '50000000-0000-4000-8000-000000000001';
const ROLE_CAMERA = '50000000-0000-4000-8000-000000000002';

const REQ_1 = '70000000-0000-4000-8000-000000000001';
const PAULO_ID = '80000000-0000-4000-8000-000000000001';
const NOW_ISO = '2027-01-01T12:00:00.000Z';

// Caso real de marcha blanca — Domingo 3 ene 2027 (America/Santiago UTC-3)
// Reunión 1: llegada 08:30 CL (11:30Z), inicio 09:30 CL (12:30Z), término 11:15 CL (14:15Z)
const EV_1: SupabaseEventRow = {
  organization_id: ORG_ID,
  id: EV_SUN_1,
  series_id: null,
  recurrence_key: null,
  name: 'Reunión de Domingo 09:30',
  event_type: 'Reunión dominical',
  description: null,
  location: 'Templo',
  instructions: null,
  arrival_at: '2027-01-03T11:30:00.000Z',
  starts_at: '2027-01-03T12:30:00.000Z',
  ends_at: '2027-01-03T14:15:00.000Z',
  rehearsal_starts_at: null,
  rehearsal_ends_at: null,
  status: 'scheduled',
  created_by: PAULO_ID,
  created_at: NOW_ISO,
  updated_at: NOW_ISO,
};

// Reunión 2: llegada 11:00 CL (14:00Z), inicio 12:00 CL (15:00Z), término 13:45 CL (16:45Z)
const EV_2: SupabaseEventRow = {
  ...EV_1,
  id: EV_SUN_2,
  name: 'Reunión de Domingo 12:00',
  arrival_at: '2027-01-03T14:00:00.000Z',
  starts_at: '2027-01-03T15:00:00.000Z',
  ends_at: '2027-01-03T16:45:00.000Z',
};

const REQ_AUDIO_SRC: SupabaseEventRequirementRow = {
  id: REQ_1,
  planning_revision_id: REV_SRC,
  event_id: EV_SUN_1,
  ministry_id: MIN_PROD,
  service_role_id: ROLE_AUDIO_BAND,
  team_id: null,
  required_count: 1,
  arrival_at: '2027-01-03T11:30:00.000Z', // 08:30 CL (-60 min respecto de 09:30 -> 11:00 CL en EV_2)
  starts_at: null,
  ends_at: '2027-01-03T14:15:00.000Z', // 11:15 CL (+105 min -> 13:45 CL en EV_2)
  instructions: null,
  created_at: NOW_ISO,
  updated_at: NOW_ISO,
};

const PAULO_FIRST_SHIFT: ActiveAssignmentConflictCandidate = {
  organization_id: ORG_ID,
  event_id: EV_SUN_1,
  event_name: 'Reunión de Domingo 09:30',
  event_starts_at: EV_1.starts_at,
  ministry_id: MIN_PROD,
  service_role_id: ROLE_AUDIO_BAND,
  arrival_at: '2027-01-03T11:30:00.000Z', // 08:30 CL
  starts_at: '2027-01-03T12:30:00.000Z', // 09:30 CL
  ends_at: '2027-01-03T14:15:00.000Z', // 11:15 CL
  revision_status: 'published',
};

const PAULO_SRC_ASG: SupabasePublicAssignmentRow = {
  id: 'asg-paulo-1',
  logical_assignment_id: 'logical-paulo-1',
  planning_revision_id: REV_SRC,
  event_requirement_id: REQ_1,
  event_id: EV_SUN_1,
  ministry_id: MIN_PROD,
  service_role_id: ROLE_AUDIO_BAND,
  user_id: PAULO_ID,
  slot_number: 1,
  arrival_at: '2027-01-03T11:30:00.000Z',
  starts_at: '2027-01-03T12:30:00.000Z',
  ends_at: '2027-01-03T14:15:00.000Z',
  status: 'confirmed',
  version: 2,
  assigned_by: PAULO_ID,
  published_at: NOW_ISO,
  confirmed_at: NOW_ISO,
  responded_at: NOW_ISO,
  created_at: NOW_ISO,
  updated_at: NOW_ISO,
};

function makeDraftRevision(eventId: string): SupabasePlanningRevisionRow {
  return {
    id: REV_DST,
    organization_id: ORG_ID,
    event_id: eventId,
    ministry_id: MIN_PROD,
    version: 1,
    status: 'draft',
    publication_batch_id: null,
    created_by: PAULO_ID,
    published_by: null,
    published_at: null,
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
  };
}

function makeDeps(overrides?: Partial<ExecuteCopyPlanningDeps>): ExecuteCopyPlanningDeps {
  return {
    createDraft: vi.fn(async () => REV_DST),
    fetchTargetState: vi.fn(async () => ({
      draftRevision: makeDraftRevision(EV_SUN_2),
      requirements: [],
      assignments: [],
    })),
    saveRequirement: vi.fn(async () => 'new-req-1'),
    getAvailableServers: vi.fn(async () => [
      { user_id: PAULO_ID, full_name: 'Paulo Poblete Torres', avatar_url: null },
    ]),
    getAssignmentWarnings: vi.fn(async () => ({
      user_id: PAULO_ID,
      event_id: EV_SUN_2,
      monthly_turns: 2,
      consecutive_weeks: 1,
      same_day_meetings: 1,
      warnings: ['multiple_meetings'],
    })),
    assignServer: vi.fn(async () => 'new-asg-2'),
    ...overrides,
  };
}

describe('Regla de continuidad de servicio entre reuniones consecutivas', () => {
  it('1. Permite dos reuniones consecutivas con preparación superpuesta (caso real Paulo Poblete Torres) en ambos órdenes y con término exacto', () => {
    // Orden normal: 09:30 ya existe (termina 11:15), se asigna 12:00 (llegada 11:00)
    const forward = evaluateShiftOverlap({
      organizationId: ORG_ID,
      ministryId: MIN_PROD,
      targetEventId: EV_SUN_2,
      targetEventStartsAtIso: EV_2.starts_at,
      roleId: ROLE_AUDIO_BAND,
      effectiveArrivalIso: '2027-01-03T14:00:00.000Z', // 11:00 CL
      effectiveStartsIso: '2027-01-03T15:00:00.000Z', // 12:00 CL
      effectiveEndsIso: '2027-01-03T16:45:00.000Z', // 13:45 CL
      other: PAULO_FIRST_SHIFT,
    });
    expect(forward.kind).toBe('service_continuity');
    if (forward.kind === 'service_continuity') {
      expect(forward.notice).toBe(SERVICE_CONTINUITY_NOTICE);
    }

    // Orden inverso (simétrico): 12:00 ya existe, se asigna 09:30
    const reverse = evaluateShiftOverlap({
      organizationId: ORG_ID,
      ministryId: MIN_PROD,
      targetEventId: EV_SUN_1,
      targetEventStartsAtIso: EV_1.starts_at,
      roleId: ROLE_AUDIO_BAND,
      effectiveArrivalIso: '2027-01-03T11:30:00.000Z',
      effectiveStartsIso: '2027-01-03T12:30:00.000Z',
      effectiveEndsIso: '2027-01-03T14:15:00.000Z',
      other: {
        organization_id: ORG_ID,
        event_id: EV_SUN_2,
        event_name: 'Reunión de Domingo 12:00',
        event_starts_at: EV_2.starts_at,
        ministry_id: MIN_PROD,
        service_role_id: ROLE_AUDIO_BAND,
        arrival_at: '2027-01-03T14:00:00.000Z',
        starts_at: '2027-01-03T15:00:00.000Z',
        ends_at: '2027-01-03T16:45:00.000Z',
        revision_status: 'published',
      },
    });
    expect(reverse.kind).toBe('service_continuity');

    // Término exacto al inicio efectivo del segundo servicio (12:00 === 12:00)
    const exactBoundary = evaluateShiftOverlap({
      organizationId: ORG_ID,
      ministryId: MIN_PROD,
      targetEventId: EV_SUN_2,
      targetEventStartsAtIso: EV_2.starts_at,
      roleId: ROLE_AUDIO_BAND,
      effectiveArrivalIso: '2027-01-03T14:00:00.000Z', // 11:00 CL
      effectiveStartsIso: '2027-01-03T15:00:00.000Z', // 12:00 CL
      effectiveEndsIso: '2027-01-03T16:45:00.000Z',
      other: {
        ...PAULO_FIRST_SHIFT,
        ends_at: '2027-01-03T15:00:00.000Z', // 12:00 CL exacto
      },
    });
    expect(exactBoundary.kind).toBe('service_continuity');
  });

  it('2. Bloquea dos servicios efectivos superpuestos e indica nombre y horario de la reunión conflictiva', () => {
    const res = evaluateShiftOverlap({
      organizationId: ORG_ID,
      ministryId: MIN_PROD,
      targetEventId: EV_SUN_2,
      targetEventStartsAtIso: EV_2.starts_at,
      roleId: ROLE_AUDIO_BAND,
      effectiveArrivalIso: '2027-01-03T14:00:00.000Z', // 11:00 CL
      effectiveStartsIso: '2027-01-03T15:00:00.000Z', // 12:00 CL
      effectiveEndsIso: '2027-01-03T16:45:00.000Z',
      other: {
        ...PAULO_FIRST_SHIFT,
        ends_at: '2027-01-03T15:15:00.000Z', // 12:15 CL -> se superpone con servicio efectivo 12:00
      },
    });
    expect(res.kind).toBe('conflict');
    if (res.kind === 'conflict') {
      expect(res.message).toContain('Reunión de Domingo 09:30');
      expect(res.message).toContain('08:30');
      expect(res.message).toContain('09:30–12:15');
    }
  });

  it('3. Bloquea cuando pertenecen a diferentes ministerios o distinta organización', () => {
    const diffMinistry = evaluateShiftOverlap({
      organizationId: ORG_ID,
      ministryId: MIN_OTHER,
      targetEventId: EV_SUN_2,
      targetEventStartsAtIso: EV_2.starts_at,
      roleId: ROLE_AUDIO_BAND,
      effectiveArrivalIso: '2027-01-03T14:00:00.000Z',
      effectiveStartsIso: '2027-01-03T15:00:00.000Z',
      effectiveEndsIso: '2027-01-03T16:45:00.000Z',
      other: PAULO_FIRST_SHIFT,
    });
    expect(diffMinistry.kind).toBe('conflict');

    const diffOrg = evaluateShiftOverlap({
      organizationId: OTHER_ORG_ID,
      ministryId: MIN_PROD,
      targetEventId: EV_SUN_2,
      targetEventStartsAtIso: EV_2.starts_at,
      roleId: ROLE_AUDIO_BAND,
      effectiveArrivalIso: '2027-01-03T14:00:00.000Z',
      effectiveStartsIso: '2027-01-03T15:00:00.000Z',
      effectiveEndsIso: '2027-01-03T16:45:00.000Z',
      other: PAULO_FIRST_SHIFT,
    });
    expect(diffOrg.kind).toBe('conflict');

    // Distinto día en America/Santiago también debe bloquear
    const diffDay = evaluateShiftOverlap({
      organizationId: ORG_ID,
      ministryId: MIN_PROD,
      targetEventId: EV_NEXT_DAY,
      targetEventStartsAtIso: '2027-01-04T03:30:00.000Z', // lunes 00:30 CL
      roleId: ROLE_AUDIO_BAND,
      effectiveArrivalIso: '2027-01-03T14:00:00.000Z',
      effectiveStartsIso: '2027-01-03T15:00:00.000Z',
      effectiveEndsIso: '2027-01-03T16:45:00.000Z',
      other: PAULO_FIRST_SHIFT,
    });
    expect(diffDay.kind).toBe('conflict');
  });

  it('4. Bloquea cuando se trata de diferentes funciones sin compatibilidad configurada', () => {
    const diffRole = evaluateShiftOverlap({
      organizationId: ORG_ID,
      ministryId: MIN_PROD,
      targetEventId: EV_SUN_2,
      targetEventStartsAtIso: EV_2.starts_at,
      roleId: ROLE_CAMERA,
      effectiveArrivalIso: '2027-01-03T14:00:00.000Z',
      effectiveStartsIso: '2027-01-03T15:00:00.000Z',
      effectiveEndsIso: '2027-01-03T16:45:00.000Z',
      other: PAULO_FIRST_SHIFT,
    });
    expect(diffRole.kind).toBe('conflict');
    if (diffRole.kind === 'conflict') {
      expect(diffRole.message).toContain('Reunión de Domingo 09:30');
    }
  });

  it('5. Bloquea cuando el servidor tiene una indisponibilidad registrada aunque califique por continuidad', () => {
    const res = checkLocalServerEligibility({
      organizationId: ORG_ID,
      userId: PAULO_ID,
      ministryId: MIN_PROD,
      targetEvent: EV_2,
      roleId: ROLE_AUDIO_BAND,
      teamId: null,
      effectiveArrivalIso: '2027-01-03T14:00:00.000Z',
      effectiveStartsIso: '2027-01-03T15:00:00.000Z',
      effectiveEndsIso: '2027-01-03T16:45:00.000Z',
      context: {
        unavailableRangesByUserId: {
          [PAULO_ID]: [
            { starts_at: '2027-01-03T15:00:00.000Z', ends_at: '2027-01-03T17:00:00.000Z' },
          ],
        },
        activeAssignmentsByUserId: {
          [PAULO_ID]: [PAULO_FIRST_SHIFT],
        },
      },
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe('unavailable');
    }
  });

  it('6. Bloquea cuando existe un tercer turno incompatible aunque el primero cumpla continuidad', () => {
    const thirdShift: ActiveAssignmentConflictCandidate = {
      organization_id: ORG_ID,
      event_id: EV_SUN_3,
      event_name: 'Ensayo General Mediodía',
      event_starts_at: '2027-01-03T16:00:00.000Z', // 13:00 CL
      ministry_id: MIN_OTHER,
      service_role_id: ROLE_CAMERA,
      arrival_at: '2027-01-03T15:30:00.000Z', // 12:30 CL
      starts_at: '2027-01-03T16:00:00.000Z', // 13:00 CL
      ends_at: '2027-01-03T17:30:00.000Z', // 14:30 CL
      revision_status: 'published',
    };

    const res = checkLocalServerEligibility({
      organizationId: ORG_ID,
      userId: PAULO_ID,
      ministryId: MIN_PROD,
      targetEvent: EV_2,
      roleId: ROLE_AUDIO_BAND,
      teamId: null,
      effectiveArrivalIso: '2027-01-03T14:00:00.000Z',
      effectiveStartsIso: '2027-01-03T15:00:00.000Z',
      effectiveEndsIso: '2027-01-03T16:45:00.000Z',
      context: {
        activeAssignmentsByUserId: {
          [PAULO_ID]: [PAULO_FIRST_SHIFT, thirdShift],
        },
      },
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe('schedule_conflict');
      expect(res.message).toContain('Ensayo General Mediodía');
      expect(res.message).toContain('12:30');
      expect(res.message).toContain('13:00–14:30');
    }
  });

  it('7. Copia de planificación, asignación manual y resumen coherente (completada / parcial / sin cambios)', async () => {
    // Vista previa de copia: permite a Paulo con aviso de continuidad
    const preview = buildCopyPlanningPreview({
      ministryId: MIN_PROD,
      sourceEvent: EV_1,
      sourceRequirements: [REQ_AUDIO_SRC],
      sourceAssignments: [PAULO_SRC_ASG],
      targetEvent: EV_2,
      targetHasDraft: false,
      targetHasPublished: false,
      targetRequirements: [],
      targetAssignments: [],
      mode: 'structure_and_servers',
      timeStrategy: 'relative_offset',
      mergeStrategy: 'fill_missing',
      rolesById: { [ROLE_AUDIO_BAND]: { name: 'Apoyo audio-banda' } },
      teamsById: {},
      profilesById: { [PAULO_ID]: { full_name: 'Paulo Poblete Torres' } },
      eligibilityContext: {
        activeAssignmentsByUserId: { [PAULO_ID]: [PAULO_FIRST_SHIFT] },
      },
      nowIso: NOW_ISO,
    });
    expect(preview.serversEligibleCount).toBe(1);
    expect(preview.serversBlockedCount).toBe(0);
    expect(preview.continuityCount).toBe(1);
    expect(preview.requirements[0].slots[0].continuityNotice).toBe(SERVICE_CONTINUITY_NOTICE);

    // Asignación manual: también muestra aviso informativo de continuidad
    const manualNotice = findServiceContinuityNoticeForAssignment({
      organizationId: ORG_ID,
      ministryId: MIN_PROD,
      targetEventId: EV_SUN_2,
      targetEventStartsAtIso: EV_2.starts_at,
      roleId: ROLE_AUDIO_BAND,
      effectiveArrivalIso: '2027-01-03T14:00:00.000Z',
      effectiveStartsIso: '2027-01-03T15:00:00.000Z',
      effectiveEndsIso: '2027-01-03T16:45:00.000Z',
      userAssignments: [PAULO_FIRST_SHIFT],
    });
    expect(manualNotice.notice).toBe(SERVICE_CONTINUITY_NOTICE);
    expect(manualNotice.conflictMessage).toBeNull();
    expect(formatAssignmentWarningLabel(SERVICE_CONTINUITY_WARNING_CODE)).toBe(SERVICE_CONTINUITY_NOTICE);

    // Si el backend AÚN no tiene la regla SQL y excluye a Paulo, NO se oculta ni se omite validación
    const pendingBackendDeps = makeDeps({
      getAvailableServers: vi.fn(async () => []),
    });
    const pendingBackendRes = await executeCopyPlanningCopy(
      {
        ministryId: MIN_PROD,
        canManage: true,
        sourceEvent: EV_1,
        sourceRevisionId: REV_SRC,
        sourceRequirements: [REQ_AUDIO_SRC],
        sourceAssignments: [PAULO_SRC_ASG],
        targetEvent: EV_2,
        mode: 'structure_and_servers',
        includeInstructions: false,
        timeStrategy: 'relative_offset',
        mergeStrategy: 'fill_missing',
        rolesById: { [ROLE_AUDIO_BAND]: { name: 'Apoyo audio-banda' } },
        profilesById: { [PAULO_ID]: { full_name: 'Paulo Poblete Torres' } },
        eligibilityContext: {
          activeAssignmentsByUserId: { [PAULO_ID]: [PAULO_FIRST_SHIFT] },
        },
        nowIso: NOW_ISO,
      },
      pendingBackendDeps
    );
    expect(pendingBackendRes.serversAssigned).toBe(0);
    expect(pendingBackendRes.pendingSlots).toBe(1);
    expect(pendingBackendRes.skippedDetails[0].message).toContain('Continuidad de servicio');
    expect(pendingBackendRes.skippedDetails[0].message).toContain('SQL');
    expect(pendingBackendDeps.assignServer).not.toHaveBeenCalled();
    expect(classifyCopyPlanningOutcome(pendingBackendRes)).toEqual({
      kind: 'partial',
      title: 'Copia parcial.',
    });

    // Clasificación exacta de resultados: Sin cambios / Parcial / Completada
    expect(
      classifyCopyPlanningOutcome({
        mode: 'structure_and_servers',
        functionsCopied: 0,
        serversAssigned: 0,
        pendingSlots: 0,
        sourceVacantSlots: 0,
        skippedDetails: [],
      })
    ).toEqual({ kind: 'no_changes', title: 'Sin cambios realizados.' });

    expect(
      classifyCopyPlanningOutcome({
        mode: 'structure_and_servers',
        functionsCopied: 1,
        serversAssigned: 1,
        pendingSlots: 0,
        sourceVacantSlots: 0,
        skippedDetails: [],
      })
    ).toEqual({ kind: 'completed', title: 'Copia completada.' });
  });

  it('8. Conserva confirmaciones independientes al copiar y verifica seguridad del SQL pendiente', async () => {
    const deps = makeDeps();
    const res = await executeCopyPlanningCopy(
      {
        ministryId: MIN_PROD,
        canManage: true,
        sourceEvent: EV_1,
        sourceRevisionId: REV_SRC,
        sourceRequirements: [REQ_AUDIO_SRC],
        sourceAssignments: [PAULO_SRC_ASG], // status 'confirmed', version 2 en origen
        targetEvent: EV_2,
        mode: 'structure_and_servers',
        includeInstructions: false,
        timeStrategy: 'relative_offset',
        mergeStrategy: 'fill_missing',
        rolesById: { [ROLE_AUDIO_BAND]: { name: 'Apoyo audio-banda' } },
        profilesById: { [PAULO_ID]: { full_name: 'Paulo Poblete Torres' } },
        eligibilityContext: {
          activeAssignmentsByUserId: { [PAULO_ID]: [PAULO_FIRST_SHIFT] },
        },
        nowIso: NOW_ISO,
      },
      deps
    );

    expect(res.serversAssigned).toBe(1);
    expect(res.warnings[0].warnings).toContain(SERVICE_CONTINUITY_WARNING_CODE);
    // Se asigna mediante vc_assign_server (nueva fila pendiente e independiente; origen sigue intacto)
    expect(deps.assignServer).toHaveBeenCalledTimes(1);
    expect(PAULO_SRC_ASG.status).toBe('confirmed');
    expect(PAULO_SRC_ASG.version).toBe(2);

    // El SQL pendiente conserva la firma de 8 parámetros de validate_assignment y termina en ROLLBACK
    const inspectSql = readFileSync(
      resolve(process.cwd(), 'supabase/pending/14.7_service_continuity_inspect.sql'),
      'utf8'
    );
    expect(inspectSql).toContain('vc_get_available_servers');
    expect(inspectSql).toContain('vc_assign_server');
    expect(inspectSql).toContain('vc_get_assignment_warnings');

    const ruleSql = readFileSync(
      resolve(process.cwd(), 'supabase/pending/14.7_service_continuity_rule.sql'),
      'utf8'
    );
    expect(ruleSql).toContain('vc_private.is_service_continuity_allowed');
    expect(ruleSql).toContain('vc_private.validate_assignment_with_start');
    expect(ruleSql).toContain('vc_private.validate_assignment');
    expect(ruleSql).toContain('REVOKE ALL ON FUNCTION vc_private.is_service_continuity_allowed');
    expect(ruleSql).toContain('REVOKE ALL ON FUNCTION vc_private.validate_assignment_with_start');
    expect(ruleSql).toContain('NULL::timestamp with time zone');
    expect(ruleSql).toContain('America/Santiago');
    expect(ruleSql).toContain('Conflicto horario con');
    expect(ruleSql).toContain('IF v_conflict.ministry_id = p_ministry_id THEN');
    expect(ruleSql).toContain('Conflicto: el servidor tiene otro turno incompatible en este horario');
    // Verifica que las 5 funciones llamadoras usen validate_assignment_with_start
    const callerMatches = ruleSql.match(/PERFORM vc_private\.validate_assignment_with_start\(/g) ?? [];
    expect(callerMatches).toHaveLength(5);
    expect(ruleSql).not.toContain('PERFORM vc_private.validate_assignment(');
    // Verifica que vc_get_assignment_warnings no sea reemplazada ni modificada
    expect(ruleSql).not.toContain('CREATE OR REPLACE FUNCTION public.vc_get_assignment_warnings');
    // Verifica las 10 pruebas sintéticas (incluido inicio efectivo personalizado 11:00 < 11:15)
    expect(ruleSql).toContain('TEST 4 FALLÓ: debía bloquear inicio efectivo personalizado 11:00 < término 11:15');
    expect(ruleSql).toContain('Las 10 comprobaciones sintéticas de continuidad de servicio aprobaron.');
    expect(ruleSql.trim().endsWith('ROLLBACK;')).toBe(true);

    // Verifica el script de reversión manual
    const rollbackSql = readFileSync(
      resolve(process.cwd(), 'supabase/pending/14.7_service_continuity_rollback.sql'),
      'utf8'
    );
    expect(rollbackSql).toContain('CREATE OR REPLACE FUNCTION vc_private.validate_assignment(');
    expect(rollbackSql).toContain('CREATE OR REPLACE FUNCTION public.vc_get_available_servers(');
    expect(rollbackSql).toContain('CREATE OR REPLACE FUNCTION public.vc_assign_server(');
    expect(rollbackSql).toContain('CREATE OR REPLACE FUNCTION public.vc_publish_planning(');
    expect(rollbackSql).toContain('CREATE OR REPLACE FUNCTION public.vc_request_replacement(');
    expect(rollbackSql).toContain('CREATE OR REPLACE FUNCTION vc_private.resolve_replacement(');
    const restoredCallerMatches = rollbackSql.match(/PERFORM vc_private\.validate_assignment\(/g) ?? [];
    expect(restoredCallerMatches).toHaveLength(5);
    expect(rollbackSql).toContain('DROP FUNCTION IF EXISTS vc_private.validate_assignment_with_start(');
    expect(rollbackSql).toContain('DROP FUNCTION IF EXISTS vc_private.is_service_continuity_allowed(');
    expect(rollbackSql.trim().endsWith('ROLLBACK;')).toBe(true);
  });
});
