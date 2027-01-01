import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  buildCopyPlanningPreview,
  buildCopyPlanningRpcParams,
  computeRelativeCopiedRequirementTimes,
  executeCopyPlanningCopy,
  suggestCopyTargetEvent,
  type ExecuteCopyPlanningDeps,
} from '../services/supabase/supabasePlanningService';
import type {
  SupabaseEventRequirementRow,
  SupabaseEventRow,
  SupabasePlanningRevisionRow,
  SupabasePublicAssignmentRow,
} from '../types/domain';
import { utcIsoToLocalSantiago } from '../utils/datetime';

const ORG_ID = '10000000-0000-4000-8000-000000000001';
const MIN_ID = '20000000-0000-4000-8000-000000000001';
const EV_SUN_1 = '30000000-0000-4000-8000-000000000001';
const EV_SUN_2 = '30000000-0000-4000-8000-000000000002';
const EV_WINTER = '30000000-0000-4000-8000-000000000003';
const EV_NEXT_WK = '30000000-0000-4000-8000-000000000004';

const REV_SRC_PUB = '40000000-0000-4000-8000-000000000001';
const REV_DST_DRAFT = '40000000-0000-4000-8000-000000000002';

const ROLE_AUDIO = '50000000-0000-4000-8000-000000000001';
const ROLE_CAM = '50000000-0000-4000-8000-000000000002';
const ROLE_OTHER_MIN = '50000000-0000-4000-8000-000000000099';
const TEAM_A = '60000000-0000-4000-8000-000000000001';

const REQ_AUDIO = '70000000-0000-4000-8000-000000000001';
const REQ_CAM = '70000000-0000-4000-8000-000000000002';

const USER_1 = '80000000-0000-4000-8000-000000000001';
const USER_2 = '80000000-0000-4000-8000-000000000002';
const USER_3 = '80000000-0000-4000-8000-000000000003';
const USER_4 = '80000000-0000-4000-8000-000000000004';

const NOW_ISO = '2027-01-01T12:00:00.000Z';

function makeEvent(overrides: Partial<SupabaseEventRow> & { id: string }): SupabaseEventRow {
  return {
    organization_id: ORG_ID,
    series_id: null,
    recurrence_key: null,
    name: 'Reunión de Domingo',
    event_type: 'Reunión dominical',
    description: null,
    location: 'Templo',
    instructions: null,
    // 2027-01-03 09:30 CL (UTC-3) = 12:30Z, ends 11:00 CL = 14:00Z
    starts_at: '2027-01-03T12:30:00.000Z',
    ends_at: '2027-01-03T14:00:00.000Z',
    arrival_at: '2027-01-03T11:45:00.000Z',
    rehearsal_starts_at: null,
    rehearsal_ends_at: null,
    status: 'scheduled',
    created_by: USER_1,
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
    ...overrides,
  };
}

// Domingo 3 ene 2027: 09:30–11:00 CL (UTC-3)
const EV_1 = makeEvent({
  id: EV_SUN_1,
  name: 'Reunión de Domingo 09:30',
  starts_at: '2027-01-03T12:30:00.000Z',
  ends_at: '2027-01-03T14:00:00.000Z',
  arrival_at: '2027-01-03T11:45:00.000Z',
});

// Domingo 3 ene 2027: 12:00–13:30 CL (UTC-3)
const EV_2 = makeEvent({
  id: EV_SUN_2,
  name: 'Reunión de Domingo 12:00',
  starts_at: '2027-01-03T15:00:00.000Z',
  ends_at: '2027-01-03T16:30:00.000Z',
  arrival_at: '2027-01-03T14:15:00.000Z',
});

// Domingo 4 jul 2027 (invierno UTC-4): 12:00–13:30 CL = 16:00Z–17:30Z
const EV_3_WINTER = makeEvent({
  id: EV_WINTER,
  name: 'Reunión de Domingo Invierno',
  starts_at: '2027-07-04T16:00:00.000Z',
  ends_at: '2027-07-04T17:30:00.000Z',
  arrival_at: '2027-07-04T15:15:00.000Z',
});

const EV_4_NEXT = makeEvent({
  id: EV_NEXT_WK,
  name: 'Reunión Próxima Semana',
  starts_at: '2027-01-10T12:30:00.000Z',
  ends_at: '2027-01-10T14:00:00.000Z',
  arrival_at: '2027-01-10T11:45:00.000Z',
});

const BASE_REQS: SupabaseEventRequirementRow[] = [
  {
    id: REQ_AUDIO,
    planning_revision_id: REV_SRC_PUB,
    event_id: EV_SUN_1,
    ministry_id: MIN_ID,
    service_role_id: ROLE_AUDIO,
    team_id: TEAM_A,
    required_count: 2,
    // Llegada personalizada 08:30 CL (11:30Z = -60 min respecto de 09:30 CL)
    arrival_at: '2027-01-03T11:30:00.000Z',
    starts_at: null,
    ends_at: null,
    instructions: 'Llegar a prueba de sonido',
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
  },
  {
    id: REQ_CAM,
    planning_revision_id: REV_SRC_PUB,
    event_id: EV_SUN_1,
    ministry_id: MIN_ID,
    service_role_id: ROLE_CAM,
    team_id: null,
    required_count: 2,
    arrival_at: null,
    starts_at: null,
    ends_at: null,
    instructions: 'Revisar baterías',
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
  },
];

function makeAssignment(
  overrides: Partial<SupabasePublicAssignmentRow> & { id: string; event_requirement_id: string; slot_number: number }
): SupabasePublicAssignmentRow {
  return {
    logical_assignment_id: `logical-${overrides.id}`,
    planning_revision_id: REV_SRC_PUB,
    event_id: EV_SUN_1,
    ministry_id: MIN_ID,
    service_role_id: ROLE_AUDIO,
    user_id: USER_1,
    arrival_at: '2027-01-03T11:30:00.000Z',
    starts_at: '2027-01-03T12:30:00.000Z',
    ends_at: '2027-01-03T14:00:00.000Z',
    status: 'confirmed',
    version: 3,
    assigned_by: USER_1,
    published_at: NOW_ISO,
    confirmed_at: NOW_ISO,
    responded_at: NOW_ISO,
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
    ...overrides,
  };
}

const ROLES_BY_ID = {
  [ROLE_AUDIO]: { name: 'Sonido' },
  [ROLE_CAM]: { name: 'Cámara' },
};
const TEAMS_BY_ID = {
  [TEAM_A]: { name: 'Equipo A' },
};
const PROFILES_BY_ID = {
  [USER_1]: { full_name: 'Ana Pérez' },
  [USER_2]: { full_name: 'Bruno Díaz' },
  [USER_3]: { full_name: 'Carla Soto' },
  [USER_4]: { full_name: 'Diego Morales' },
};

function makeDraftRevision(eventId: string, id = REV_DST_DRAFT): SupabasePlanningRevisionRow {
  return {
    id,
    organization_id: ORG_ID,
    event_id: eventId,
    ministry_id: MIN_ID,
    version: 1,
    status: 'draft',
    publication_batch_id: null,
    created_by: USER_1,
    published_by: null,
    published_at: null,
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
  };
}

function makeMockDeps(overrides?: Partial<ExecuteCopyPlanningDeps>): ExecuteCopyPlanningDeps {
  let reqSeq = 1;
  return {
    createDraft: vi.fn(async () => REV_DST_DRAFT),
    fetchTargetState: vi.fn(async () => ({
      draftRevision: makeDraftRevision(EV_SUN_2),
      requirements: [],
      assignments: [],
    })),
    saveRequirement: vi.fn(async () => `new-req-${reqSeq++}`),
    getAvailableServers: vi.fn(async () => [
      { user_id: USER_1, full_name: 'Ana Pérez', avatar_url: null },
      { user_id: USER_2, full_name: 'Bruno Díaz', avatar_url: null },
      { user_id: USER_3, full_name: 'Carla Soto', avatar_url: null },
      { user_id: USER_4, full_name: 'Diego Morales', avatar_url: null },
    ]),
    getAssignmentWarnings: vi.fn(async ({ userId }) => ({
      user_id: userId,
      event_id: EV_SUN_2,
      monthly_turns: 2,
      consecutive_weeks: 1,
      same_day_meetings: 1,
      warnings: ['multiple_meetings'],
    })),
    assignServer: vi.fn(async () => `new-asg-${Math.random()}`),
    ...overrides,
  };
}

describe('Mejora Marcha Blanca — Copiar planificación entre reuniones', () => {
  it('1. Sugiere automáticamente la siguiente reunión del mismo día y copia estructura + servidores elegibles', async () => {
    const suggested = suggestCopyTargetEvent(EV_1, [EV_4_NEXT, EV_1, EV_2, EV_3_WINTER], NOW_ISO);
    expect(suggested?.id).toBe(EV_SUN_2);

    const srcAsgs = [
      makeAssignment({ id: 'a1', event_requirement_id: REQ_AUDIO, slot_number: 1, user_id: USER_1, status: 'confirmed' }),
      makeAssignment({ id: 'a2', event_requirement_id: REQ_AUDIO, slot_number: 2, user_id: USER_2, status: 'pending' }),
      makeAssignment({ id: 'a3', event_requirement_id: REQ_CAM, service_role_id: ROLE_CAM, slot_number: 1, user_id: USER_3, status: 'confirmed' }),
    ];

    const deps = makeMockDeps();
    const res = await executeCopyPlanningCopy(
      {
        ministryId: MIN_ID,
        canManage: true,
        sourceEvent: EV_1,
        sourceRevisionId: REV_SRC_PUB,
        sourceRequirements: BASE_REQS,
        sourceAssignments: srcAsgs,
        targetEvent: EV_2,
        mode: 'structure_and_servers',
        includeInstructions: true,
        timeStrategy: 'relative_offset',
        mergeStrategy: 'fill_missing',
        rolesById: ROLES_BY_ID,
        profilesById: PROFILES_BY_ID,
        nowIso: NOW_ISO,
      },
      deps
    );

    expect(res.functionsCopied).toBe(2);
    expect(res.slotsCreated).toBe(4);
    expect(res.serversAssigned).toBe(3);
    expect(res.sourceVacantSlots).toBe(1);
    expect(res.pendingSlots).toBe(0);
    expect(res.targetDraftRevisionId).toBe(REV_DST_DRAFT);
    expect(res.warnings.length).toBe(3);
    expect(deps.createDraft).toHaveBeenCalledWith({ eventId: EV_SUN_2, ministryId: MIN_ID });
    expect(deps.assignServer).toHaveBeenCalledTimes(3);
  });

  it('2. Copia únicamente estructura dejando todos los cupos vacantes', async () => {
    const srcAsgs = [
      makeAssignment({ id: 'a1', event_requirement_id: REQ_AUDIO, slot_number: 1, user_id: USER_1, status: 'confirmed' }),
    ];
    const deps = makeMockDeps();
    const res = await executeCopyPlanningCopy(
      {
        ministryId: MIN_ID,
        canManage: true,
        sourceEvent: EV_1,
        sourceRevisionId: REV_SRC_PUB,
        sourceRequirements: BASE_REQS,
        sourceAssignments: srcAsgs,
        targetEvent: EV_2,
        mode: 'structure_only',
        includeInstructions: false,
        timeStrategy: 'relative_offset',
        mergeStrategy: 'fill_missing',
        rolesById: ROLES_BY_ID,
        profilesById: PROFILES_BY_ID,
        nowIso: NOW_ISO,
      },
      deps
    );

    expect(res.functionsCopied).toBe(2);
    expect(res.slotsCreated).toBe(4);
    expect(res.serversAssigned).toBe(0);
    expect(deps.assignServer).not.toHaveBeenCalled();
    expect(deps.getAvailableServers).not.toHaveBeenCalled();
    // Instrucciones excluidas cuando includeInstructions = false
    expect(deps.saveRequirement).toHaveBeenCalledWith(
      expect.objectContaining({ instructions: null })
    );
  });

  it('3. Copia hacia otra fecha respetando cambio de horario America/Santiago (verano UTC-3 -> invierno UTC-4)', () => {
    const times = computeRelativeCopiedRequirementTimes(
      BASE_REQS[0], // 08:30 CL (-60 min respecto de 09:30 CL en verano UTC-3)
      EV_1.starts_at,
      EV_3_WINTER.starts_at, // 12:00 CL en invierno UTC-4 (16:00Z)
      'relative_offset'
    );
    expect(times.arrivalAtIso).toBe('2027-07-04T15:00:00.000Z'); // 11:00 CL en invierno UTC-4
    expect(utcIsoToLocalSantiago(times.arrivalAtIso!).timeLocal).toBe('11:00');
    expect(times.startsAtIso).toBeNull();
    expect(times.endsAtIso).toBeNull();
  });

  it('4. Reajuste de horarios: 08:30 -> 11:00 en modo relativo y nulls en modo heredado', () => {
    const rel = computeRelativeCopiedRequirementTimes(
      BASE_REQS[0],
      EV_1.starts_at,
      EV_2.starts_at,
      'relative_offset'
    );
    expect(utcIsoToLocalSantiago(rel.arrivalAtIso!).timeLocal).toBe('11:00');
    expect(rel.startsAtIso).toBeNull();
    expect(rel.endsAtIso).toBeNull();

    const inherited = computeRelativeCopiedRequirementTimes(
      BASE_REQS[0],
      EV_1.starts_at,
      EV_2.starts_at,
      'inherit_target'
    );
    expect(inherited).toEqual({
      arrivalAtIso: null,
      startsAtIso: null,
      endsAtIso: null,
    });
  });

  it('5. Conserva vacantes de origen y excluye asignaciones rechazadas o canceladas', async () => {
    const srcAsgs = [
      makeAssignment({ id: 'a1', event_requirement_id: REQ_AUDIO, slot_number: 1, user_id: USER_1, status: 'confirmed' }),
      makeAssignment({ id: 'a2', event_requirement_id: REQ_AUDIO, slot_number: 2, user_id: USER_2, status: 'rejected' }),
      makeAssignment({ id: 'a3', event_requirement_id: REQ_CAM, service_role_id: ROLE_CAM, slot_number: 1, user_id: USER_3, status: 'cancelled' }),
    ];

    const preview = buildCopyPlanningPreview({
      ministryId: MIN_ID,
      sourceEvent: EV_1,
      sourceRequirements: BASE_REQS,
      sourceAssignments: srcAsgs,
      targetEvent: EV_2,
      targetHasDraft: false,
      targetHasPublished: false,
      targetRequirements: [],
      targetAssignments: [],
      mode: 'structure_and_servers',
      timeStrategy: 'relative_offset',
      mergeStrategy: 'fill_missing',
      rolesById: ROLES_BY_ID,
      teamsById: TEAMS_BY_ID,
      profilesById: PROFILES_BY_ID,
      nowIso: NOW_ISO,
    });

    expect(preview.filteredInactiveSourceAssignments).toBe(2);
    expect(preview.serversEligibleCount).toBe(1);
    expect(preview.sourceVacantSlotsCount).toBe(3);

    const deps = makeMockDeps();
    const res = await executeCopyPlanningCopy(
      {
        ministryId: MIN_ID,
        canManage: true,
        sourceEvent: EV_1,
        sourceRevisionId: REV_SRC_PUB,
        sourceRequirements: BASE_REQS,
        sourceAssignments: srcAsgs,
        targetEvent: EV_2,
        mode: 'structure_and_servers',
        includeInstructions: true,
        timeStrategy: 'relative_offset',
        mergeStrategy: 'fill_missing',
        rolesById: ROLES_BY_ID,
        profilesById: PROFILES_BY_ID,
        nowIso: NOW_ISO,
      },
      deps
    );

    expect(res.serversAssigned).toBe(1);
    expect(res.sourceVacantSlots).toBe(3);
    // Verifica que assignServer no recibe ID, version ni estado del origen
    expect(deps.assignServer).toHaveBeenCalledWith({
      requirementId: 'new-req-1',
      userId: USER_1,
      slotNumber: 1,
    });
  });

  it('6. Servidor indisponible queda vacante con causa clara sin detener la copia de los demás', async () => {
    const srcAsgs = [
      makeAssignment({ id: 'a1', event_requirement_id: REQ_AUDIO, slot_number: 1, user_id: USER_1, status: 'confirmed' }),
      makeAssignment({ id: 'a2', event_requirement_id: REQ_AUDIO, slot_number: 2, user_id: USER_2, status: 'confirmed' }),
    ];

    const deps = makeMockDeps({
      getAvailableServers: vi.fn(async () => [
        // USER_1 indisponible, USER_2 sí disponible
        { user_id: USER_2, full_name: 'Bruno Díaz', avatar_url: null },
      ]),
    });

    const res = await executeCopyPlanningCopy(
      {
        ministryId: MIN_ID,
        canManage: true,
        sourceEvent: EV_1,
        sourceRevisionId: REV_SRC_PUB,
        sourceRequirements: [BASE_REQS[0]],
        sourceAssignments: srcAsgs,
        targetEvent: EV_2,
        mode: 'structure_and_servers',
        includeInstructions: true,
        timeStrategy: 'relative_offset',
        mergeStrategy: 'fill_missing',
        rolesById: ROLES_BY_ID,
        profilesById: PROFILES_BY_ID,
        eligibilityContext: {
          unavailableRangesByUserId: {
            [USER_1]: [
              { starts_at: '2027-01-03T14:00:00.000Z', ends_at: '2027-01-03T18:00:00.000Z' },
            ],
          },
        },
        nowIso: NOW_ISO,
      },
      deps
    );

    expect(res.serversAssigned).toBe(1);
    expect(res.pendingSlots).toBe(1);
    expect(res.skippedDetails[0]).toMatchObject({
      userId: USER_1,
      reason: 'unavailable',
    });
    expect(res.skippedDetails[0].message.toLowerCase()).toContain('indisponibilidad');
  });

  it('7. Detecta conflictos horarios reales (incluyendo llegada/preparación) y permite doble reunión sin solape', () => {
    const srcAsgs = [
      makeAssignment({ id: 'a1', event_requirement_id: REQ_AUDIO, slot_number: 1, user_id: USER_1, status: 'confirmed' }),
      makeAssignment({ id: 'a2', event_requirement_id: REQ_AUDIO, slot_number: 2, user_id: USER_2, status: 'confirmed' }),
    ];

    const preview = buildCopyPlanningPreview({
      ministryId: MIN_ID,
      sourceEvent: EV_1,
      sourceRequirements: [BASE_REQS[0]], // En EV_2 (12:00) llegada calculada es 11:00 CL (14:00Z)–13:30 CL (16:30Z)
      sourceAssignments: srcAsgs,
      targetEvent: EV_2,
      targetHasDraft: false,
      targetHasPublished: false,
      targetRequirements: [],
      targetAssignments: [],
      mode: 'structure_and_servers',
      timeStrategy: 'relative_offset',
      mergeStrategy: 'fill_missing',
      rolesById: ROLES_BY_ID,
      teamsById: TEAMS_BY_ID,
      profilesById: PROFILES_BY_ID,
      eligibilityContext: {
        activeAssignmentsByUserId: {
          // USER_1: terminó en EV_1 a las 11:00 CL (14:00Z) -> NO se solapa con [14:00Z, 16:30Z) -> VÁLIDO
          [USER_1]: [
            {
              event_id: EV_SUN_1,
              ministry_id: MIN_ID,
              service_role_id: ROLE_AUDIO,
              arrival_at: '2027-01-03T11:30:00.000Z',
              starts_at: '2027-01-03T12:30:00.000Z',
              ends_at: '2027-01-03T14:00:00.000Z',
              revision_status: 'published',
            },
          ],
          // USER_2: turno en otro ministerio hasta las 11:30 CL (14:30Z) -> SÍ choca con llegada 11:00 CL (14:00Z)
          [USER_2]: [
            {
              event_id: 'other-event',
              ministry_id: 'other-min',
              service_role_id: ROLE_OTHER_MIN,
              arrival_at: '2027-01-03T12:00:00.000Z',
              starts_at: '2027-01-03T12:30:00.000Z',
              ends_at: '2027-01-03T14:30:00.000Z',
              revision_status: 'published',
            },
          ],
        },
      },
      nowIso: NOW_ISO,
    });

    expect(preview.serversEligibleCount).toBe(1);
    expect(preview.serversBlockedCount).toBe(1);
    expect(preview.requirements[0].slots[0].status).toBe('copy_server');
    expect(preview.requirements[0].slots[1].reason).toBe('schedule_conflict');
  });

  it('8. Destino con planificación existente: fill_missing preserva y completa faltantes; block_if_exists bloquea', async () => {
    const existingTargetReq: SupabaseEventRequirementRow = {
      ...BASE_REQS[0],
      id: 'dst-req-audio',
      planning_revision_id: REV_DST_DRAFT,
      event_id: EV_SUN_2,
    };
    const existingTargetAsg = makeAssignment({
      id: 'dst-asg-1',
      planning_revision_id: REV_DST_DRAFT,
      event_id: EV_SUN_2,
      event_requirement_id: 'dst-req-audio',
      slot_number: 1,
      user_id: USER_4,
      status: 'pending',
    });

    const srcAsgs = [
      makeAssignment({ id: 'a1', event_requirement_id: REQ_AUDIO, slot_number: 1, user_id: USER_1, status: 'confirmed' }),
      makeAssignment({ id: 'a2', event_requirement_id: REQ_AUDIO, slot_number: 2, user_id: USER_2, status: 'confirmed' }),
      makeAssignment({ id: 'a3', event_requirement_id: REQ_CAM, service_role_id: ROLE_CAM, slot_number: 1, user_id: USER_3, status: 'confirmed' }),
    ];

    // block_if_exists debe abortar
    await expect(
      executeCopyPlanningCopy(
        {
          ministryId: MIN_ID,
          canManage: true,
          sourceEvent: EV_1,
          sourceRevisionId: REV_SRC_PUB,
          sourceRequirements: BASE_REQS,
          sourceAssignments: srcAsgs,
          targetEvent: EV_2,
          targetExistingDraftRevisionId: REV_DST_DRAFT,
          targetExistingRequirementsCount: 1,
          mode: 'structure_and_servers',
          includeInstructions: true,
          timeStrategy: 'relative_offset',
          mergeStrategy: 'block_if_exists',
          rolesById: ROLES_BY_ID,
          profilesById: PROFILES_BY_ID,
          nowIso: NOW_ISO,
        },
        makeMockDeps()
      )
    ).rejects.toThrow(/ya tiene planificación existente/i);

    // fill_missing preserva REQ_AUDIO y su cupo #1 (USER_4), completa cupo #2 (USER_2) y crea REQ_CAM
    const deps = makeMockDeps({
      fetchTargetState: vi.fn(async () => ({
        draftRevision: makeDraftRevision(EV_SUN_2),
        requirements: [existingTargetReq],
        assignments: [existingTargetAsg],
      })),
    });

    const res = await executeCopyPlanningCopy(
      {
        ministryId: MIN_ID,
        canManage: true,
        sourceEvent: EV_1,
        sourceRevisionId: REV_SRC_PUB,
        sourceRequirements: BASE_REQS,
        sourceAssignments: srcAsgs,
        targetEvent: EV_2,
        targetExistingDraftRevisionId: REV_DST_DRAFT,
        targetExistingRequirementsCount: 1,
        mode: 'structure_and_servers',
        includeInstructions: true,
        timeStrategy: 'relative_offset',
        mergeStrategy: 'fill_missing',
        rolesById: ROLES_BY_ID,
        profilesById: PROFILES_BY_ID,
        nowIso: NOW_ISO,
      },
      deps
    );

    expect(res.functionsPreserved).toBe(1);
    expect(res.functionsCopied).toBe(1);
    expect(res.preservedAssignments).toBe(1);
    expect(res.serversAssigned).toBe(2); // USER_2 en Audio #2 y USER_3 en Cámara #1
    expect(deps.createDraft).not.toHaveBeenCalled();
    expect(deps.saveRequirement).toHaveBeenCalledTimes(1);
  });

  it('9. Protección contra duplicados ante clonado de borrador o usuario ya asignado en la misma función', async () => {
    const srcAsgs = [
      makeAssignment({ id: 'a1', event_requirement_id: REQ_AUDIO, slot_number: 1, user_id: USER_1, status: 'confirmed' }),
      makeAssignment({ id: 'a2', event_requirement_id: REQ_AUDIO, slot_number: 2, user_id: USER_1, status: 'confirmed' }),
    ];

    const deps = makeMockDeps();
    const res = await executeCopyPlanningCopy(
      {
        ministryId: MIN_ID,
        canManage: true,
        sourceEvent: EV_1,
        sourceRevisionId: REV_SRC_PUB,
        sourceRequirements: [BASE_REQS[0]],
        sourceAssignments: srcAsgs,
        targetEvent: EV_2,
        mode: 'structure_and_servers',
        includeInstructions: true,
        timeStrategy: 'relative_offset',
        mergeStrategy: 'fill_missing',
        rolesById: ROLES_BY_ID,
        profilesById: PROFILES_BY_ID,
        nowIso: NOW_ISO,
      },
      deps
    );

    expect(res.serversAssigned).toBe(1);
    expect(res.pendingSlots).toBe(1);
    expect(res.skippedDetails[0].reason).toBe('already_assigned_same_role');
  });

  it('10. Bloquea copia hacia la misma reunión o con permisos insuficientes', async () => {
    const deps = makeMockDeps();
    await expect(
      executeCopyPlanningCopy(
        {
          ministryId: MIN_ID,
          canManage: false,
          sourceEvent: EV_1,
          sourceRevisionId: REV_SRC_PUB,
          sourceRequirements: BASE_REQS,
          sourceAssignments: [],
          targetEvent: EV_2,
          mode: 'structure_and_servers',
          includeInstructions: true,
          timeStrategy: 'relative_offset',
          mergeStrategy: 'fill_missing',
          rolesById: ROLES_BY_ID,
          profilesById: PROFILES_BY_ID,
          nowIso: NOW_ISO,
        },
        deps
      )
    ).rejects.toThrow(/permisos suficientes/i);

    await expect(
      executeCopyPlanningCopy(
        {
          ministryId: MIN_ID,
          canManage: true,
          sourceEvent: EV_1,
          sourceRevisionId: REV_SRC_PUB,
          sourceRequirements: BASE_REQS,
          sourceAssignments: [],
          targetEvent: EV_1,
          mode: 'structure_and_servers',
          includeInstructions: true,
          timeStrategy: 'relative_offset',
          mergeStrategy: 'fill_missing',
          rolesById: ROLES_BY_ID,
          profilesById: PROFILES_BY_ID,
          nowIso: NOW_ISO,
        },
        deps
      )
    ).rejects.toThrow(/misma reunión/i);

    expect(deps.createDraft).not.toHaveBeenCalled();
  });

  it('11. Independencia de confirmaciones, cero correos/publicación anticipada y contrato SQL opcional', () => {
    const params = buildCopyPlanningRpcParams({
      sourceEventId: EV_SUN_1,
      sourceRevisionId: REV_SRC_PUB,
      targetEventId: EV_SUN_2,
      ministryId: MIN_ID,
      mode: 'structure_and_servers',
      includeInstructions: true,
      timeStrategy: 'relative_offset',
      mergeStrategy: 'fill_missing',
    });
    expect(params).toEqual({
      p_source_event_id: EV_SUN_1,
      p_source_revision_id: REV_SRC_PUB,
      p_target_event_id: EV_SUN_2,
      p_ministry_id: MIN_ID,
      p_mode: 'structure_and_servers',
      p_include_instructions: true,
      p_time_strategy: 'relative_offset',
      p_merge_strategy: 'fill_missing',
    });

    const sqlPath = resolve(process.cwd(), 'supabase/pending/14.6_copy_planning_rpc.sql');
    const sqlContent = readFileSync(sqlPath, 'utf8');
    expect(sqlContent).toContain('CREATE OR REPLACE FUNCTION public.vc_copy_planning');
    expect(sqlContent).toContain('SECURITY DEFINER');
    expect(sqlContent).toContain("SET search_path TO ''");
    expect(sqlContent).toContain('vc_private.can_manage_ministry');
    expect(sqlContent).toContain('vc_private.validate_assignment');
    expect(sqlContent).toContain('pg_advisory_xact_lock');
    expect(sqlContent).not.toMatch(/INSERT\s+INTO\s+public\.notification_jobs/i);
    expect(sqlContent).not.toMatch(/INSERT\s+INTO\s+public\.notifications\b/i);
    expect(sqlContent).not.toContain('vc_publish_planning');

    const modalSrc = readFileSync(
      resolve(process.cwd(), 'src/features/scheduling/SupabasePlannerModals.tsx'),
      'utf8'
    );
    expect(modalSrc).toContain('inFlightRef.current');
    expect(modalSrc).toContain('Revisar reunión de destino');
    expect(modalSrc).toContain('B. Estructura y servidores');
    expect(modalSrc).toContain('A. Solo estructura');

    const viewSrc = readFileSync(
      resolve(process.cwd(), 'src/features/scheduling/SupabasePlannerView.tsx'),
      'utf8'
    );
    expect(viewSrc).toContain('Copiar planificación');
    expect(viewSrc).not.toContain('Copiar estructura');
  });
});

it('detiene la copia antes de escribir si se recibe el borrador de otra subárea', async () => {
  const deps = makeMockDeps({
    fetchTargetState: async () => ({
      draftRevision: { ...makeDraftRevision(EV_SUN_2), area_id: 'audio' },
      requirements: [], assignments: [],
    }),
  });
  await expect(executeCopyPlanningCopy({
    ministryId: MIN_ID, canManage: true, sourceEvent: EV_1,
    sourceRevisionId: REV_SRC_PUB, sourceRequirements: BASE_REQS, sourceAssignments: [],
    targetEvent: EV_2, targetAreaId: 'data', mode: 'structure_and_servers',
    includeInstructions: true, timeStrategy: 'relative_offset', mergeStrategy: 'fill_missing',
    rolesById: ROLES_BY_ID, profilesById: PROFILES_BY_ID, nowIso: NOW_ISO,
  }, deps)).rejects.toThrow('subárea seleccionada');
  expect(deps.saveRequirement).not.toHaveBeenCalled();
});
