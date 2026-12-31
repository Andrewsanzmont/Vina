import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createDemoSeedState, createEmptyOrganizationState, DEMO_IDS } from '../services/mock/seedData';
import { validateAssignmentCandidate, doesAvailabilityBlockInterval } from '../services/conflictEngine';
import { assessServerOverload } from '../services/overloadEngine';
import {
  buildPublishPreflight,
  confirmAssignmentsForUser,
  publishPlanningSelection,
  rejectAssignmentWithNotification,
  approveReplacementRequest,
} from '../services/schedulingService';
import {
  applyEventUpdateWithScope,
  generateRecurringEventsBatch,
} from '../services/recurrenceService';
import {
  canCreateEvent,
  canCreateMinistry,
  canManageMinistry,
  canPublishPlanning,
  getUserRoleSummaryLabels,
  isGeneralAdmin,
} from '../services/permissions';
import {
  isValidHttpUrlOrEmpty,
  mergeNotificationPreferencesJson,
  normalizeNotificationPreferences,
} from '../services/supabase/supabaseAuthService';
import {
  computeUserStatusCounts,
  filterSupabaseAdminUsers,
  formatSupabasePermissionLabel,
  translateValidateUserRpcError,
  type SupabaseAdminUserRecord,
} from '../services/supabase/supabaseUsersService';
import {
  buildMinistryAreaTree,
  getDescendantAreaIds,
  translateSupabaseMinistryError,
} from '../services/supabase/supabaseMinistriesService';
import {
  buildCreateEventRpcParams,
  buildCreateRecurringEventsRpcParams,
  buildManageRecurringEventsRpcParams,
  buildRecurringPreviewOccurrences,
  buildUpdateEventRpcParams,
  formatSupabaseEventLocalTimes,
  PUBLIC_ASSIGNMENT_SELECT_COLUMNS,
  translateSupabaseEventError,
} from '../services/supabase/supabaseEventsService';
import {
  ASSIGNMENT_SAFE_SELECT_COLUMNS,
  buildAssignServerRpcParams,
  buildCreatePlanningDraftRpcParams,
  buildDiscardPlanningDraftRpcParams,
  buildGetAssignmentWarningsRpcParams,
  buildGetAvailableServersRpcParams,
  buildPublishPlanningRpcParams,
  buildRemoveAssignmentRpcParams,
  buildSaveEventRequirementRpcParams,
  computeCopiedRequirementTimes,
  computePublishPreviewSummary,
  derivePlanningStatus,
  formatAssignmentStatusLabel,
  formatAssignmentWarningLabel,
  translateSupabasePlanningError,
} from '../services/supabase/supabasePlanningService';
import {
  buildGetMyCalendarRpcParams,
  buildRespondAssignmentRpcParams,
  buildRespondAssignmentsRpcParams,
  isStaleAssignmentVersionError,
  translateSupabaseServiceError,
} from '../services/supabase/supabasePersonalCalendarService';
import {
  buildCancelAvailabilityRpcParams,
  buildCancelRecurringAvailabilityRpcParams,
  buildFullDayUtcBoundsSantiago,
  buildLocalTimestampNoOffset,
  buildSaveAvailabilityRpcParams,
  buildSaveRecurringAvailabilityRpcParams,
  doSupabaseAvailabilityAndShiftOverlap,
  groupSupabaseAvailabilities,
} from '../services/supabase/supabaseAvailabilityService';
import {
  buildReplaceAssignmentRpcParams,
  buildRequestReplacementRpcParams,
  buildResolveReplacementRpcParams,
  formatSupabaseReplacementStatusLabel,
  getEligibleReplacementCandidates,
  REPLACEMENT_REQUEST_SELECT_COLUMNS,
} from '../services/supabase/supabaseReplacementsService';
import {
  buildSetRoleCompatibilityRpcParams,
  buildUpdateSettingsRpcParams,
  DEFAULT_ORGANIZATION_SETTINGS,
  findExistingCompatibilityRule,
  normalizeSupabaseOrganizationSettings,
  ORGANIZATION_FULL_SELECT_COLUMNS,
  ROLE_COMPATIBILITY_SELECT_COLUMNS,
  validateOrganizationSettingsInput,
  validateRoleCompatibilityInput,
} from '../services/supabase/supabaseSettingsService';
import {
  buildGetNotificationStatsRpcParams,
  formatNotificationTypeLabel,
  normalizeNotificationStatsResult,
  NOTIFICATION_SELECT_COLUMNS,
  resolveSafeNotificationDestination,
} from '../services/supabase/supabaseNotificationsService';
import {
  AUDIT_LOG_SAFE_SELECT_COLUMNS,
  buildAuditDateUtcBounds,
} from '../services/supabase/supabaseAuditService';
import type {
  SupabaseAvailabilityRow,
  SupabaseEventRequirementRow,
  SupabaseEventRow,
  SupabaseMinistryAreaRow,
  SupabaseMinistryMembershipRow,
  SupabasePlanningRevisionRow,
  SupabaseProfileRow,
  SupabasePublicAssignmentRow,
  SupabaseRoleCompatibilityRow,
  SupabaseTeamMembershipRow,
  SupabaseUserServiceRoleRow,
} from '../types/domain';
import { localSantiagoToUtcIso, utcIsoToLocalSantiago } from '../utils/datetime';
import { createUuid } from '../lib/uuid';

describe('Viña Connect — Reglas de negocio críticas', () => {
  it('1. Permite asignar a un servidor activo, miembro y habilitado sin conflictos ni indisponibilidad', () => {
    const db = createDemoSeedState();
    const targetEvent = db.events.find((e) => e.id === DEMO_IDS.EV_DIC_27_AM)!;
    const res = validateAssignmentCandidate({
      candidateProfileId: DEMO_IDS.USER_TOMAS,
      event: targetEvent,
      ministryId: DEMO_IDS.MIN_ADORACION,
      serviceRoleId: DEMO_IDS.ROLE_GUITARRA,
      arrivalAtUtc: localSantiagoToUtcIso(targetEvent.date_local, '08:15'),
      startsAtUtc: targetEvent.starts_at_utc,
      endsAtUtc: targetEvent.ends_at_utc,
      profiles: db.profiles,
      ministries: db.ministries,
      serviceRoles: db.serviceRoles,
      ministryMemberships: db.ministryMemberships,
      userServiceRoles: db.userServiceRoles,
      availabilities: db.availabilities,
      assignments: db.assignments,
      events: db.events,
      eventMinistries: db.eventMinistries,
      roleCompatibilities: db.roleCompatibilities,
    });
    expect(res.valid).toBe(true);
    expect(res.reasons).toHaveLength(0);
  });

  it('2. Bloquea asignación y permisos para cuentas pendientes o suspendidas', () => {
    const db = createDemoSeedState();
    const targetEvent = db.events.find((e) => e.id === DEMO_IDS.EV_DIC_27_AM)!;
    const pendingProfile = db.profiles.find((p) => p.id === DEMO_IDS.USER_CONSTANZA)!;
    const suspendedProfile = db.profiles.find((p) => p.id === DEMO_IDS.USER_SUSPENDED)!;

    expect(canCreateEvent(pendingProfile, db.permissionAssignments)).toBe(false);
    expect(canManageMinistry(suspendedProfile, db.permissionAssignments, DEMO_IDS.MIN_ADORACION)).toBe(false);

    const resPending = validateAssignmentCandidate({
      candidateProfileId: pendingProfile.id,
      event: targetEvent,
      ministryId: DEMO_IDS.MIN_ADORACION,
      serviceRoleId: DEMO_IDS.ROLE_VOCES,
      arrivalAtUtc: localSantiagoToUtcIso(targetEvent.date_local, '08:15'),
      startsAtUtc: targetEvent.starts_at_utc,
      endsAtUtc: targetEvent.ends_at_utc,
      profiles: db.profiles,
      ministries: db.ministries,
      serviceRoles: db.serviceRoles,
      ministryMemberships: db.ministryMemberships,
      userServiceRoles: db.userServiceRoles,
      availabilities: db.availabilities,
      assignments: db.assignments,
      events: db.events,
      eventMinistries: db.eventMinistries,
      roleCompatibilities: db.roleCompatibilities,
    });
    expect(resPending.valid).toBe(false);
    expect(resPending.conflictCodes).toContain('USER_INACTIVE');
  });

  it('3. Bloquea asignación si la función no está habilitada para el servidor', () => {
    const db = createDemoSeedState();
    const targetEvent = db.events.find((e) => e.id === DEMO_IDS.EV_DIC_27_AM)!;
    const res = validateAssignmentCandidate({
      candidateProfileId: DEMO_IDS.USER_MATIAS,
      event: targetEvent,
      ministryId: DEMO_IDS.MIN_ADORACION,
      serviceRoleId: DEMO_IDS.ROLE_BATERIA, // Matías no toca batería
      arrivalAtUtc: localSantiagoToUtcIso(targetEvent.date_local, '08:15'),
      startsAtUtc: targetEvent.starts_at_utc,
      endsAtUtc: targetEvent.ends_at_utc,
      profiles: db.profiles,
      ministries: db.ministries,
      serviceRoles: db.serviceRoles,
      ministryMemberships: db.ministryMemberships,
      userServiceRoles: db.userServiceRoles,
      availabilities: db.availabilities,
      assignments: db.assignments,
      events: db.events,
      eventMinistries: db.eventMinistries,
      roleCompatibilities: db.roleCompatibilities,
    });
    expect(res.valid).toBe(false);
    expect(res.conflictCodes).toContain('ROLE_NOT_ENABLED');
  });

  it('4. Bloquea transversalmente a servidor con indisponibilidad registrada en otro ministerio', () => {
    const db = createDemoSeedState();
    // Ignacio tiene indisponibilidad el 2026-12-13 (todo el día) en seedData
    const dec13 = db.events.find((e) => e.id === DEMO_IDS.EV_DIC_13_AM)!;
    const resIgnacio = validateAssignmentCandidate({
      candidateProfileId: DEMO_IDS.USER_IGNACIO,
      event: dec13,
      ministryId: DEMO_IDS.MIN_ADORACION,
      serviceRoleId: DEMO_IDS.ROLE_GUITARRA,
      arrivalAtUtc: localSantiagoToUtcIso(dec13.date_local, '08:15'),
      startsAtUtc: dec13.starts_at_utc,
      endsAtUtc: dec13.ends_at_utc,
      profiles: db.profiles,
      ministries: db.ministries,
      serviceRoles: db.serviceRoles,
      ministryMemberships: db.ministryMemberships,
      userServiceRoles: db.userServiceRoles,
      availabilities: db.availabilities,
      assignments: db.assignments,
      events: db.events,
      eventMinistries: db.eventMinistries,
      roleCompatibilities: db.roleCompatibilities,
    });
    expect(resIgnacio.valid).toBe(false);
    expect(resIgnacio.conflictCodes).toContain('UNAVAILABLE');

    // Además, si Matías registra indisponibilidad para 2026-12-27, bloquea tanto Adoración como Producción
    const dec27 = db.events.find((e) => e.id === DEMO_IDS.EV_DIC_27_AM)!;
    const extraAvailability = [
      ...db.availabilities,
      {
        id: createUuid(),
        profile_id: DEMO_IDS.USER_MATIAS,
        type: 'single' as const,
        dates_local: ['2026-12-27'],
        is_full_day: true,
        submitted_after_deadline: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ];
    const resProd = validateAssignmentCandidate({
      candidateProfileId: DEMO_IDS.USER_MATIAS,
      event: dec27,
      ministryId: DEMO_IDS.MIN_PRODUCCION,
      serviceRoleId: DEMO_IDS.ROLE_DATA,
      arrivalAtUtc: localSantiagoToUtcIso(dec27.date_local, '08:30'),
      startsAtUtc: dec27.starts_at_utc,
      endsAtUtc: dec27.ends_at_utc,
      profiles: db.profiles,
      ministries: db.ministries,
      serviceRoles: db.serviceRoles,
      ministryMemberships: db.ministryMemberships,
      userServiceRoles: db.userServiceRoles,
      availabilities: extraAvailability,
      assignments: db.assignments,
      events: db.events,
      eventMinistries: db.eventMinistries,
      roleCompatibilities: db.roleCompatibilities,
    });
    expect(resProd.valid).toBe(false);
    expect(resProd.conflictCodes).toContain('UNAVAILABLE');
  });

  it('5. Indisponibilidad posterior detecta conflicto sobre turno existente sin borrarlo', () => {
    const db = createDemoSeedState();
    // En seedData, Matías ya tiene turno confirmado el 2026-12-13 PM en Producción
    const matiasDec13Assignment = db.assignments.find(
      (a) => a.profile_id === DEMO_IDS.USER_MATIAS && a.event_id === DEMO_IDS.EV_DIC_13_PM
    );
    expect(matiasDec13Assignment).toBeDefined();

    const posteriorAvailability = {
      id: createUuid(),
      profile_id: DEMO_IDS.USER_MATIAS,
      type: 'single' as const,
      dates_local: ['2026-12-13'],
      is_full_day: true,
      submitted_after_deadline: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const blocked = doesAvailabilityBlockInterval(
      posteriorAvailability,
      '2026-12-13',
      matiasDec13Assignment!.arrival_at_utc,
      matiasDec13Assignment!.ends_at_utc
    );
    expect(blocked).toBe(true);
    // El turno original sigue intacto en el repositorio
    expect(
      db.assignments.some((a) => a.id === matiasDec13Assignment!.id && a.confirmation_status === 'confirmed')
    ).toBe(true);
  });

  it('6. Bloquea solapamiento horario entre funciones incompatibles de distintos ministerios', () => {
    const db = createDemoSeedState();
    const dec06 = db.events.find((e) => e.id === DEMO_IDS.EV_DIC_06_AM)!;
    // Matías ya tiene Guitarra en Adoración el 06 dic 09:30 -> intentar asignarlo en Data (Producción) a la misma hora debe bloquearse
    const res = validateAssignmentCandidate({
      candidateProfileId: DEMO_IDS.USER_MATIAS,
      event: dec06,
      ministryId: DEMO_IDS.MIN_PRODUCCION,
      serviceRoleId: DEMO_IDS.ROLE_DATA,
      arrivalAtUtc: localSantiagoToUtcIso(dec06.date_local, '08:30'),
      startsAtUtc: dec06.starts_at_utc,
      endsAtUtc: dec06.ends_at_utc,
      profiles: db.profiles,
      ministries: db.ministries,
      serviceRoles: db.serviceRoles,
      ministryMemberships: db.ministryMemberships,
      userServiceRoles: db.userServiceRoles,
      availabilities: db.availabilities,
      assignments: db.assignments,
      events: db.events,
      eventMinistries: db.eventMinistries,
      roleCompatibilities: db.roleCompatibilities,
    });
    expect(res.valid).toBe(false);
    expect(res.conflictCodes).toContain('TIME_OVERLAP_INCOMPATIBLE');
  });

  it('7. Permite asignaciones simultáneas cuando los roles están autorizados en RoleCompatibility', () => {
    const db = createDemoSeedState();
    const dec06 = db.events.find((e) => e.id === DEMO_IDS.EV_DIC_06_AM)!;
    // Camila ya es Director musical el 06 dic AM; RoleCompatibility autoriza Director musical + Teclado (y Voces)
    const res = validateAssignmentCandidate({
      candidateProfileId: DEMO_IDS.USER_CAMILA,
      event: dec06,
      ministryId: DEMO_IDS.MIN_ADORACION,
      serviceRoleId: DEMO_IDS.ROLE_TECLADO,
      arrivalAtUtc: localSantiagoToUtcIso(dec06.date_local, '08:15'),
      startsAtUtc: dec06.starts_at_utc,
      endsAtUtc: dec06.ends_at_utc,
      profiles: db.profiles,
      ministries: db.ministries,
      serviceRoles: db.serviceRoles,
      ministryMemberships: db.ministryMemberships,
      userServiceRoles: db.userServiceRoles,
      availabilities: db.availabilities,
      assignments: db.assignments,
      events: db.events,
      eventMinistries: db.eventMinistries,
      roleCompatibilities: db.roleCompatibilities,
    });
    expect(res.valid).toBe(true);
    expect(res.compatibleSimultaneousWith).toBeDefined();
  });

  it('8. Dos reuniones el mismo domingo en horarios no superpuestos son válidas y no generan advertencia de doble servicio', () => {
    const db = createDemoSeedState();
    const dec06Pm = db.events.find((e) => e.id === DEMO_IDS.EV_DIC_06_PM)!;
    // Valentina ya sirve el 06 dic AM (08:30–11:15). El 06 dic PM empieza llegada 11:30 (12:30–14:15), sin solapamiento.
    const validation = validateAssignmentCandidate({
      candidateProfileId: DEMO_IDS.USER_VALENTINA,
      event: dec06Pm,
      ministryId: DEMO_IDS.MIN_COMUNICACIONES,
      serviceRoleId: DEMO_IDS.ROLE_FOTOGRAFIA,
      arrivalAtUtc: localSantiagoToUtcIso(dec06Pm.date_local, '12:00'),
      startsAtUtc: dec06Pm.starts_at_utc,
      endsAtUtc: dec06Pm.ends_at_utc,
      profiles: db.profiles,
      ministries: db.ministries,
      serviceRoles: db.serviceRoles,
      ministryMemberships: db.ministryMemberships,
      userServiceRoles: db.userServiceRoles,
      availabilities: db.availabilities,
      assignments: db.assignments,
      events: db.events,
      eventMinistries: db.eventMinistries,
      roleCompatibilities: db.roleCompatibilities,
    });
    expect(validation.valid).toBe(true);

    const overload = assessServerOverload({
      profileId: DEMO_IDS.USER_VALENTINA,
      targetEvent: dec06Pm,
      assignments: db.assignments,
      events: db.events,
      settings: {
        ...db.organization.settings,
        overload_max_monthly_shifts: 10,
        overload_max_consecutive_weeks: 10,
      },
    });
    expect(overload.hasWarning).toBe(false);
  });

  it('9. Sobrecarga mensual y de semanas consecutivas advierte sin bloquear asignación', () => {
    const db = createDemoSeedState();
    const dec27 = db.events.find((e) => e.id === DEMO_IDS.EV_DIC_27_AM)!;
    const overload = assessServerOverload({
      profileId: DEMO_IDS.USER_MATIAS,
      targetEvent: dec27,
      assignments: db.assignments,
      events: db.events,
      settings: {
        ...db.organization.settings,
        overload_max_monthly_shifts: 2,
        overload_max_consecutive_weeks: 2,
      },
    });
    expect(overload.hasWarning).toBe(true);
    expect(overload.warnings.length).toBeGreaterThan(0);
  });

  it('10 & 11. Borradores ocultos antes de publicar; publicar valida bloqueantes, agrupa notificaciones, es idempotente y crea recordatorio 48h', () => {
    const db = createDemoSeedState();
    const dec13Am = db.events.find((e) => e.id === DEMO_IDS.EV_DIC_13_AM)!;

    // Verificar que hay borradores en dec13Am que aún no están publicados
    const draftsDec13 = db.assignments.filter(
      (a) => a.event_id === dec13Am.id && a.ministry_id === DEMO_IDS.MIN_ADORACION && a.is_draft
    );
    expect(draftsDec13.length).toBeGreaterThan(0);

    // Preflight incluyendo conflicto de dec06Pm (Matías en Guitarra y Data simultáneamente) debe bloquear publicación
    const preflightBlocked = buildPublishPreflight({
      eventIds: [DEMO_IDS.EV_DIC_06_PM],
      ministryIds: [DEMO_IDS.MIN_ADORACION],
      events: db.events,
      eventMinistries: db.eventMinistries,
      eventRequirements: db.eventRequirements,
      assignments: db.assignments,
      profiles: db.profiles,
      ministries: db.ministries,
      serviceRoles: db.serviceRoles,
      ministryMemberships: db.ministryMemberships,
      userServiceRoles: db.userServiceRoles,
      availabilities: db.availabilities,
      roleCompatibilities: db.roleCompatibilities,
      settings: db.organization.settings,
    });
    expect(preflightBlocked.blockingConflicts.length).toBeGreaterThan(0);

    // Publicar dec13Am (limpio)
    const preflightOk = buildPublishPreflight({
      eventIds: [DEMO_IDS.EV_DIC_13_AM],
      ministryIds: [DEMO_IDS.MIN_ADORACION],
      events: db.events,
      eventMinistries: db.eventMinistries,
      eventRequirements: db.eventRequirements,
      assignments: db.assignments,
      profiles: db.profiles,
      ministries: db.ministries,
      serviceRoles: db.serviceRoles,
      ministryMemberships: db.ministryMemberships,
      userServiceRoles: db.userServiceRoles,
      availabilities: db.availabilities,
      roleCompatibilities: db.roleCompatibilities,
      settings: db.organization.settings,
    });
    expect(preflightOk.blockingConflicts).toHaveLength(0);

    const firstPub = publishPlanningSelection({
      organizationId: db.organization.id,
      publisherProfileId: DEMO_IDS.USER_CAMILA,
      preflight: preflightOk,
      events: db.events,
      assignments: db.assignments,
      planningRevisions: db.planningRevisions,
      publicationBatches: db.publicationBatches,
      profiles: db.profiles,
      notifications: db.notifications,
      auditLogs: db.auditLogs,
      scheduledReminders: db.scheduledReminders,
      emailQueue: db.emailQueue,
      reminderHoursBefore: 48,
    });

    expect(firstPub.success).toBe(true);
    expect(firstPub.notifications.length).toBeGreaterThan(db.notifications.length);
    expect(firstPub.scheduledReminders.length).toBeGreaterThan(db.scheduledReminders.length);

    // Segunda llamada con mismo preflight no debe duplicar notificaciones (idempotencia)
    const secondPub = publishPlanningSelection({
      organizationId: db.organization.id,
      publisherProfileId: DEMO_IDS.USER_CAMILA,
      preflight: preflightOk,
      events: db.events,
      assignments: firstPub.assignments,
      planningRevisions: firstPub.planningRevisions,
      publicationBatches: firstPub.publicationBatches,
      profiles: db.profiles,
      notifications: firstPub.notifications,
      auditLogs: firstPub.auditLogs,
      scheduledReminders: firstPub.scheduledReminders,
      emailQueue: firstPub.emailQueue,
      reminderHoursBefore: 48,
    });
    expect(secondPub.notifications.length).toBe(firstPub.notifications.length);
  });

  it('12 & 13. Cambio relevante sobre turno confirmado invalida confirmación y sube versión; confirmar versión antigua no confirma nueva', () => {
    const db = createDemoSeedState();
    const targetEv = db.events.find((e) => e.id === DEMO_IDS.EV_DIC_06_AM)!;
    const confirmedShift = db.assignments.find(
      (a) =>
        a.event_id === targetEv.id &&
        a.confirmation_status === 'confirmed' &&
        !a.is_draft
    )!;
    const oldVersion = confirmedShift.version;

    // Cambio relevante de horario del evento
    const updated = applyEventUpdateWithScope({
      targetEvent: targetEv,
      scope: 'single',
      todayLocal: '2026-12-01',
      patch: { start_time_local: '10:00', end_time_local: '11:45' },
      events: db.events,
      assignments: db.assignments,
    });

    const invalidated = updated.updatedAssignments.find((a) => a.id === confirmedShift.id)!;
    expect(invalidated.confirmation_status).toBe('pending');
    expect(invalidated.version).toBe(oldVersion + 1);

    // Confirmar enviando versión antigua NO debe confirmar la versión nueva
    const staleAttempt = confirmAssignmentsForUser({
      profileId: invalidated.profile_id!,
      assignmentIds: [invalidated.id],
      expectedVersions: { [invalidated.id]: oldVersion },
      assignments: updated.updatedAssignments,
    });
    expect(staleAttempt.confirmedCount).toBe(0);
    expect(
      staleAttempt.updatedAssignments.find((a) => a.id === invalidated.id)!.confirmation_status
    ).toBe('pending');
  });

  it('14. Rechazar un turno conserva historial rechazado, notifica al líder y crea cupo vacante', () => {
    const db = createDemoSeedState();
    const pendingShift = db.assignments.find(
      (a) => a.profile_id === DEMO_IDS.USER_MATIAS && !a.is_draft && a.confirmation_status === 'pending'
    )!;

    const result = rejectAssignmentWithNotification({
      organizationId: db.organization.id,
      profileId: DEMO_IDS.USER_MATIAS,
      assignmentId: pendingShift.id,
      note: 'Viaje familiar',
      assignments: db.assignments,
      events: db.events,
      ministries: db.ministries,
      serviceRoles: db.serviceRoles,
      profiles: db.profiles,
      leaderProfileIds: [DEMO_IDS.USER_CAMILA],
      notifications: db.notifications,
    });

    expect(result.vacatedSlotCreated).toBe(true);
    const rejectedRecord = result.updatedAssignments.find((a) => a.id === pendingShift.id)!;
    expect(rejectedRecord.confirmation_status).toBe('rejected');
    expect(rejectedRecord.rejection_note).toBe('Viaje familiar');

    const vacantSlot = result.updatedAssignments.find(
      (a) =>
        a.event_id === pendingShift.event_id &&
        a.service_role_id === pendingShift.service_role_id &&
        a.profile_id === null
    );
    expect(vacantSlot).toBeDefined();
    expect(result.notifications[0].recipient_profile_id).toBe(DEMO_IDS.USER_CAMILA);
  });

  it('15. Aprobar reemplazo valida elegibilidad del reemplazante y evita doble ocupación del cupo', () => {
    const db = createDemoSeedState();
    // Crear solicitud abierta de reemplazo de Matías para EV_DIC_06_AM
    const originalShift = db.assignments.find(
      (a) => a.profile_id === DEMO_IDS.USER_MATIAS && a.event_id === DEMO_IDS.EV_DIC_06_AM
    )!;
    const reqId = createUuid();
    const request = {
      id: reqId,
      assignment_id: originalShift.id,
      event_id: originalShift.event_id,
      ministry_id: originalShift.ministry_id,
      service_role_id: originalShift.service_role_id,
      original_profile_id: DEMO_IDS.USER_MATIAS,
      proposed_profile_id: DEMO_IDS.USER_TOMAS,
      status: 'pending_leader' as const,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const res = approveReplacementRequest({
      organizationId: db.organization.id,
      leaderProfileId: DEMO_IDS.USER_CAMILA,
      requestId: reqId,
      chosenReplacementProfileId: DEMO_IDS.USER_TOMAS,
      replacementRequests: [request],
      assignments: db.assignments,
      events: db.events,
      ministries: db.ministries,
      serviceRoles: db.serviceRoles,
      profiles: db.profiles,
      ministryMemberships: db.ministryMemberships,
      userServiceRoles: db.userServiceRoles,
      availabilities: db.availabilities,
      eventMinistries: db.eventMinistries,
      roleCompatibilities: db.roleCompatibilities,
      notifications: db.notifications,
      auditLogs: db.auditLogs,
    });

    expect(res.success).toBe(true);
    const oldAssignmentAfter = res.assignments.find((a) => a.id === originalShift.id)!;
    expect(oldAssignmentAfter.confirmation_status).toBe('cancelled');

    const newAssignmentsForSlot = res.assignments.filter(
      (a) =>
        a.event_id === originalShift.event_id &&
        a.service_role_id === originalShift.service_role_id &&
        a.confirmation_status !== 'cancelled' &&
        a.confirmation_status !== 'rejected'
    );
    expect(newAssignmentsForSlot).toHaveLength(1);
    expect(newAssignmentsForSlot[0].profile_id).toBe(DEMO_IDS.USER_TOMAS);
  });

  it('16. Generación masiva anual de eventos recurrentes (52 domingos × 2 horarios = 104 eventos) previene duplicados', () => {
    const batch = generateRecurringEventsBatch(
      {
        organizationId: DEMO_IDS.ORG_VINA_LA,
        createdBy: DEMO_IDS.USER_ADMIN,
        title: 'Reunión dominical 2027',
        eventType: 'Reunión dominical',
        location: 'Auditorio Central',
        startDateLocal: '2027-01-03',
        endDateLocal: '2027-12-26',
        frequency: 'weekly',
        weekdays: [0],
        startTimesLocal: ['09:30', '12:30'],
        durationMinutes: 105,
        exceptionDatesLocal: [],
        participatingMinistryIds: [DEMO_IDS.MIN_ADORACION],
      },
      []
    );
    expect(batch.events).toHaveLength(104);

    // Re-ejecutar con los mismos eventos existentes debe omitir los 104 duplicados
    const duplicateAttempt = generateRecurringEventsBatch(
      {
        organizationId: DEMO_IDS.ORG_VINA_LA,
        createdBy: DEMO_IDS.USER_ADMIN,
        title: 'Reunión dominical 2027',
        eventType: 'Reunión dominical',
        location: 'Auditorio Central',
        startDateLocal: '2027-01-03',
        endDateLocal: '2027-12-26',
        frequency: 'weekly',
        weekdays: [0],
        startTimesLocal: ['09:30', '12:30'],
        durationMinutes: 105,
        exceptionDatesLocal: [],
        participatingMinistryIds: [DEMO_IDS.MIN_ADORACION],
      },
      batch.events
    );
    expect(duplicateAttempt.events).toHaveLength(0);
    expect(duplicateAttempt.skippedDuplicatesCount).toBe(104);
  });

  it('17. Edición de evento recurrente con alcance this_and_following respeta eventos pasados', () => {
    const db = createDemoSeedState();
    const dec13 = db.events.find((e) => e.id === DEMO_IDS.EV_DIC_13_AM)!;
    const dec06 = db.events.find((e) => e.id === DEMO_IDS.EV_DIC_06_AM)!;

    const updated = applyEventUpdateWithScope({
      targetEvent: dec13,
      scope: 'this_and_following',
      todayLocal: '2026-12-10', // dec06 es pasado respecto a 2026-12-10
      patch: { location: 'Templo Anexo' },
      events: db.events,
      assignments: db.assignments,
    });

    const dec06After = updated.updatedEvents.find((e) => e.id === dec06.id)!;
    const dec13After = updated.updatedEvents.find((e) => e.id === dec13.id)!;
    expect(dec06After.location).toBe(dec06.location);
    expect(dec13After.location).toBe('Templo Anexo');
  });

  it('18. Permisos acumulables y delegación explícita de publicación para jefe de equipo', () => {
    const db = createDemoSeedState();
    const camila = db.profiles.find((p) => p.id === DEMO_IDS.USER_CAMILA)!;
    const diego = db.profiles.find((p) => p.id === DEMO_IDS.USER_DIEGO)!;
    const matias = db.profiles.find((p) => p.id === DEMO_IDS.USER_MATIAS)!;

    // Camila lidera Adoración, pero es servidora en Comunicaciones (no la gestiona) y no es admin general
    expect(canManageMinistry(camila, db.permissionAssignments, DEMO_IDS.MIN_ADORACION)).toBe(true);
    expect(canManageMinistry(camila, db.permissionAssignments, DEMO_IDS.MIN_COMUNICACIONES)).toBe(false);
    expect(canCreateMinistry(camila, db.permissionAssignments)).toBe(false);
    expect(canCreateEvent(matias, db.permissionAssignments)).toBe(false);

    // Diego es team_leader sin can_publish por defecto
    expect(
      canPublishPlanning(
        diego,
        db.permissionAssignments,
        DEMO_IDS.MIN_PRODUCCION,
        DEMO_IDS.TEAM_PROD_VIDEO
      )
    ).toBe(false);

    // Al otorgar can_publish: true explícito sí puede publicar
    const delegatedPerms = db.permissionAssignments.map((p) =>
      p.profile_id === diego.id && p.role === 'team_leader'
        ? { ...p, can_publish: true }
        : p
    );
    expect(
      canPublishPlanning(
        diego,
        delegatedPerms,
        DEMO_IDS.MIN_PRODUCCION,
        DEMO_IDS.TEAM_PROD_VIDEO
      )
    ).toBe(true);
  });

  it('19. Zona horaria America/Santiago maneja correctamente horario de verano (UTC-3) e invierno (UTC-4)', () => {
    // Enero en Chile: UTC-3 (09:30 local -> 12:30 UTC)
    const summerUtc = localSantiagoToUtcIso('2026-01-11', '09:30');
    expect(summerUtc).toBe('2026-01-11T12:30:00.000Z');
    expect(utcIsoToLocalSantiago(summerUtc).timeLocal).toBe('09:30');

    // Julio en Chile: UTC-4 (09:30 local -> 13:30 UTC)
    const winterUtc = localSantiagoToUtcIso('2026-07-12', '09:30');
    expect(winterUtc).toBe('2026-07-12T13:30:00.000Z');
    expect(utcIsoToLocalSantiago(winterUtc).timeLocal).toBe('09:30');
  });

  it('20. Organización en cero ministerios se inicializa limpia sin datos forzados', () => {
    const empty = createEmptyOrganizationState();
    expect(empty.ministries).toHaveLength(0);
    expect(empty.serviceRoles).toHaveLength(0);
    expect(empty.events).toHaveLength(0);
    expect(empty.profiles.length).toBeGreaterThanOrEqual(1);
  });

  it('21. Permiso real organization_admin de Supabase habilita administración general y valida URLs seguras de avatar', () => {
    const db = createDemoSeedState();
    const normalUser = db.profiles.find((p) => p.id === DEMO_IDS.USER_MATIAS)!;
    const orgAdminPerms = [
      {
        id: createUuid(),
        organization_id: 'd305a995-0e4b-4b09-a095-7d02a2a17f01',
        profile_id: normalUser.id,
        role: 'organization_admin' as const,
        ministry_id: null,
        team_id: null,
        created_at: new Date().toISOString(),
      },
    ];

    expect(isGeneralAdmin(normalUser, orgAdminPerms)).toBe(true);
    expect(canCreateMinistry(normalUser, orgAdminPerms)).toBe(true);
    expect(canCreateEvent(normalUser, orgAdminPerms)).toBe(true);
    expect(getUserRoleSummaryLabels(normalUser, orgAdminPerms)).toContain('Administrador general');
    expect(getUserRoleSummaryLabels(normalUser, [])).toEqual(['Servidor']);

    expect(isValidHttpUrlOrEmpty('')).toBe(true);
    expect(isValidHttpUrlOrEmpty('https://ejemplo.cl/avatar.png')).toBe(true);
    expect(isValidHttpUrlOrEmpty('javascript:alert(1)')).toBe(false);
    expect(isValidHttpUrlOrEmpty('data:image/png;base64,abc')).toBe(false);
  });

  it('22. Administración real de usuarios (VITE_USERS_MODE=supabase): contadores, filtros, etiquetas y traducción de errores RPC vc_validate_user', () => {
    const sampleUsers: SupabaseAdminUserRecord[] = [
      {
        userId: 'u-1',
        organizationId: 'd305a995-0e4b-4b09-a095-7d02a2a17f01',
        fullName: 'María José Pérez',
        email: 'maria@vina.cl',
        avatarUrl: null,
        status: 'pending',
        membershipCreatedAt: '2026-12-01T14:00:00Z',
        validatedAt: null,
        validatedBy: null,
        profileCreatedAt: '2026-12-01T14:00:00Z',
        profileUpdatedAt: '2026-12-01T14:00:00Z',
        permissions: [],
      },
      {
        userId: 'u-2',
        organizationId: 'd305a995-0e4b-4b09-a095-7d02a2a17f01',
        fullName: 'Carlos Administrador',
        email: 'carlos@vina.cl',
        avatarUrl: 'https://ejemplo.cl/carlos.jpg',
        status: 'active',
        membershipCreatedAt: '2026-11-20T10:00:00Z',
        validatedAt: '2026-11-20T11:00:00Z',
        validatedBy: 'u-2',
        profileCreatedAt: '2026-11-20T10:00:00Z',
        profileUpdatedAt: '2026-11-20T10:00:00Z',
        permissions: [
          {
            id: 'p-1',
            organization_id: 'd305a995-0e4b-4b09-a095-7d02a2a17f01',
            user_id: 'u-2',
            ministry_id: null,
            team_id: null,
            permission: 'organization_admin',
            created_at: '2026-11-20T10:00:00Z',
          },
        ],
      },
      {
        userId: 'u-3',
        organizationId: 'd305a995-0e4b-4b09-a095-7d02a2a17f01',
        fullName: 'Pedro Suspendido',
        email: 'pedro@vina.cl',
        avatarUrl: null,
        status: 'suspended',
        membershipCreatedAt: '2026-11-10T10:00:00Z',
        validatedAt: null,
        validatedBy: null,
        profileCreatedAt: null,
        profileUpdatedAt: null,
        permissions: [],
      },
      {
        userId: 'u-4',
        organizationId: 'd305a995-0e4b-4b09-a095-7d02a2a17f01',
        fullName: 'Ana Rechazada',
        email: 'ana@vina.cl',
        avatarUrl: null,
        status: 'rejected',
        membershipCreatedAt: '2026-11-05T10:00:00Z',
        validatedAt: null,
        validatedBy: null,
        profileCreatedAt: null,
        profileUpdatedAt: null,
        permissions: [],
      },
    ];

    expect(computeUserStatusCounts(sampleUsers)).toEqual({
      all: 4,
      pending: 1,
      active: 1,
      suspended: 1,
      rejected: 1,
    });
    expect(computeUserStatusCounts([])).toEqual({
      all: 0,
      pending: 0,
      active: 0,
      suspended: 0,
      rejected: 0,
    });

    expect(filterSupabaseAdminUsers(sampleUsers, 'pending', '')).toHaveLength(1);
    expect(filterSupabaseAdminUsers(sampleUsers, 'all', 'carlos@vina')).toHaveLength(1);
    expect(filterSupabaseAdminUsers(sampleUsers, 'active', 'maría')).toHaveLength(0);

    expect(formatSupabasePermissionLabel('organization_admin')).toBe('Administrador general');
    expect(formatSupabasePermissionLabel('ministry_leader')).toBe('Líder de ministerio');
    expect(formatSupabasePermissionLabel('team_leader')).toBe('Jefe de equipo');

    expect(translateValidateUserRpcError('User email is not confirmed')).toContain(
      'no ha verificado su correo electrónico'
    );
    expect(translateValidateUserRpcError('permission denied for function vc_validate_user')).toContain(
      'administrador general'
    );
  });

  it('23. Estructura jerárquica de subáreas reales (buildMinistryAreaTree y getDescendantAreaIds) ordena niveles y evita ciclos', () => {
    const sampleAreas: SupabaseMinistryAreaRow[] = [
      {
        id: 'area-cuerdas',
        ministry_id: 'min-1',
        parent_area_id: 'area-instrumentos',
        name: 'Cuerdas',
        description: null,
        status: 'active',
        created_at: '2026-12-01T10:00:00Z',
      },
      {
        id: 'area-voces',
        ministry_id: 'min-1',
        parent_area_id: null,
        name: 'Voces',
        description: null,
        status: 'active',
        created_at: '2026-12-01T10:00:00Z',
      },
      {
        id: 'area-instrumentos',
        ministry_id: 'min-1',
        parent_area_id: null,
        name: 'Instrumentos',
        description: null,
        status: 'active',
        created_at: '2026-12-01T10:00:00Z',
      },
      {
        id: 'area-antigua',
        ministry_id: 'min-1',
        parent_area_id: 'area-instrumentos',
        name: 'Archivo antiguo',
        description: null,
        status: 'archived',
        created_at: '2026-12-01T10:00:00Z',
      },
    ];

    const fullTree = buildMinistryAreaTree(sampleAreas);
    expect(fullTree.map((n) => `${n.depth}:${n.area.name}`)).toEqual([
      '0:Instrumentos',
      '1:Archivo antiguo',
      '1:Cuerdas',
      '0:Voces',
    ]);

    const activeOnlyTree = buildMinistryAreaTree(sampleAreas, { includeArchived: false });
    expect(activeOnlyTree).toHaveLength(3);
    expect(activeOnlyTree.some((n) => n.area.status === 'archived')).toBe(false);

    const descendants = getDescendantAreaIds(sampleAreas, 'area-instrumentos');
    expect(descendants.has('area-cuerdas')).toBe(true);
    expect(descendants.has('area-antigua')).toBe(true);
    expect(descendants.has('area-instrumentos')).toBe(false);
    expect(descendants.has('area-voces')).toBe(false);
  });

  it('24. Traduce errores de Supabase/RPC del módulo de ministerios a mensajes claros en español', () => {
    expect(translateSupabaseMinistryError('Circular reference detected on parent_area_id')).toContain(
      'jerarquía circular'
    );
    expect(translateSupabaseMinistryError('duplicate key value violates unique constraint (23505)')).toContain(
      'Ya existe'
    );
    expect(translateSupabaseMinistryError('new row violates row-level security policy (42501)')).toContain(
      'permisos suficientes'
    );
    expect(translateSupabaseMinistryError('User must be an active member of organization')).toContain(
      'usuarios activos'
    );
    expect(translateSupabaseMinistryError('Failed to fetch')).toContain('No se pudo conectar con Supabase');
  });

  it('25. Vista previa recurrente Etapa 4 (Supabase): 52 domingos 2027 (104 reuniones), DST Chile, quincenal, mensual día 31, diaria, excepciones y límite 731 días', () => {
    const annualSundays = buildRecurringPreviewOccurrences({
      startDateLocal: '2027-01-03',
      endDateLocal: '2027-12-26',
      frequency: 'weekly',
      interval: 1,
      weekdays: [0],
      meetingTimesLocal: ['09:30', '12:30'],
      durationMinutes: 105,
      exceptionDatesLocal: [],
    });
    expect(annualSundays.isValid).toBe(true);
    expect(annualSundays.totalDatesCount).toBe(52);
    expect(annualSundays.totalMeetingsCount).toBe(104);
    expect(annualSundays.meetingTimesRpc).toEqual(['09:30:00', '12:30:00']);
    // Verificar DST en preview: enero 2027 (UTC-3) y julio 2027 (UTC-4)
    const janOcc = annualSundays.occurrences.find(
      (o) => o.dateLocal === '2027-01-03' && o.startTimeLocal === '09:30'
    )!;
    const julOcc = annualSundays.occurrences.find(
      (o) => o.dateLocal === '2027-07-04' && o.startTimeLocal === '09:30'
    )!;
    expect(janOcc.startsAtUtc).toBe('2027-01-03T12:30:00.000Z');
    expect(julOcc.startsAtUtc).toBe('2027-07-04T13:30:00.000Z');

    // Con excepción aplicada
    const withException = buildRecurringPreviewOccurrences({
      startDateLocal: '2027-01-03',
      endDateLocal: '2027-01-24',
      frequency: 'weekly',
      interval: 1,
      weekdays: [0],
      meetingTimesLocal: ['09:30'],
      durationMinutes: 105,
      exceptionDatesLocal: ['2027-01-10'],
    });
    expect(withException.selectedDates).toEqual(['2027-01-03', '2027-01-17', '2027-01-24']);
    expect(withException.excludedDatesUsed).toEqual(['2027-01-10']);

    // Quincenal mapea a weekly con interval 2
    const biweekly = buildRecurringPreviewOccurrences({
      startDateLocal: '2027-01-03',
      endDateLocal: '2027-01-31',
      frequency: 'biweekly',
      interval: 1,
      weekdays: [0],
      meetingTimesLocal: ['10:00'],
      durationMinutes: 90,
      exceptionDatesLocal: [],
    });
    expect(biweekly.rpcFrequency).toBe('weekly');
    expect(biweekly.rpcInterval).toBe(2);
    expect(biweekly.selectedDates).toEqual(['2027-01-03', '2027-01-17', '2027-01-31']);

    // Mensual día 31 omite febrero y abril (nunca ajusta a 28/30)
    const monthly31 = buildRecurringPreviewOccurrences({
      startDateLocal: '2027-01-31',
      endDateLocal: '2027-05-31',
      frequency: 'monthly',
      interval: 1,
      weekdays: [],
      meetingTimesLocal: ['19:30'],
      durationMinutes: 120,
      exceptionDatesLocal: [],
    });
    expect(monthly31.selectedDates).toEqual(['2027-01-31', '2027-03-31', '2027-05-31']);

    // Diaria
    const daily = buildRecurringPreviewOccurrences({
      startDateLocal: '2027-02-01',
      endDateLocal: '2027-02-05',
      frequency: 'daily',
      interval: 2,
      weekdays: [],
      meetingTimesLocal: ['20:00'],
      durationMinutes: 60,
      exceptionDatesLocal: [],
    });
    expect(daily.selectedDates).toEqual(['2027-02-01', '2027-02-03', '2027-02-05']);

    // Límite estricto de 731 días
    const overLimit = buildRecurringPreviewOccurrences({
      startDateLocal: '2027-01-01',
      endDateLocal: '2029-01-05',
      frequency: 'weekly',
      interval: 1,
      weekdays: [0],
      meetingTimesLocal: ['09:30'],
      durationMinutes: 105,
      exceptionDatesLocal: [],
    });
    expect(overLimit.isValid).toBe(false);
    expect(overLimit.validationError).toContain('731 días');
  });

  it('26. Parámetros exactos de RPCs de eventos, conversión Chile local y proyección segura sin columna privada notes', () => {
    // Nunca consultar select('*') ni `notes` en assignments
    expect(PUBLIC_ASSIGNMENT_SELECT_COLUMNS).not.toContain('*');
    expect(PUBLIC_ASSIGNMENT_SELECT_COLUMNS).not.toMatch(/\bnotes\b/);

    const createPayload = buildCreateEventRpcParams({
      name: 'Noche de Oración',
      startsAtIso: localSantiagoToUtcIso('2026-07-10', '19:30'),
      endsAtIso: localSantiagoToUtcIso('2026-07-10', '21:30'),
      eventType: 'Reunión especial',
      ministryIds: ['min-1'],
    });
    expect(createPayload.p_organization_id).toBe('d305a995-0e4b-4b09-a095-7d02a2a17f01');
    expect(createPayload.p_starts_at).toBe('2026-07-10T23:30:00.000Z'); // invierno UTC-4

    const recPayload = buildCreateRecurringEventsRpcParams({
      seriesId: 'series-123',
      name: 'Culto Dominical',
      startDateLocal: '2027-01-03',
      endDateLocal: '2027-12-26',
      meetingTimesLocal: ['12:30', '09:30'],
      frequency: 'weekly',
      interval: 1,
      weekdays: [0],
      durationMinutes: 105,
      ministryIds: ['min-1'],
      exceptionDatesLocal: ['2027-09-19'],
      arrivalMinutes: 75,
    });
    expect(recPayload.p_meeting_times).toEqual(['09:30:00', '12:30:00']);
    expect(recPayload.p_series_id).toBe('series-123');
    expect(recPayload.p_weekdays).toEqual([0]);

    const updatePayload = buildUpdateEventRpcParams({
      eventId: 'ev-1',
      name: 'Culto Editado',
      startsAtIso: '2026-01-11T12:30:00.000Z',
      endsAtIso: '2026-01-11T14:15:00.000Z',
    });
    expect(updatePayload.p_event_id).toBe('ev-1');
    expect(updatePayload.p_arrival_at).toBeNull();

    const managePayload = buildManageRecurringEventsRpcParams({
      eventId: 'ev-2',
      scope: 'following',
      action: 'edit',
      sameSlot: true,
      shiftMinutes: 30,
      newDurationMinutes: 120,
      newName: 'Culto Matinal',
    });
    expect(managePayload).toEqual({
      p_event_id: 'ev-2',
      p_scope: 'following',
      p_action: 'edit',
      p_same_slot: true,
      p_shift_minutes: 30,
      p_new_duration_minutes: 120,
      p_new_name: 'Culto Matinal',
      p_new_location: null,
      p_new_instructions: null,
    });

    const local = formatSupabaseEventLocalTimes({
      starts_at: '2026-01-11T12:30:00.000Z',
      ends_at: '2026-01-11T14:15:00.000Z',
      arrival_at: '2026-01-11T11:15:00.000Z',
      rehearsal_starts_at: null,
      rehearsal_ends_at: null,
    });
    expect(local.dateLocal).toBe('2026-01-11');
    expect(local.startTimeLocal).toBe('09:30');
    expect(local.endTimeLocal).toBe('11:15');
    expect(local.arrivalTimeLocal).toBe('08:15');

    expect(translateSupabaseEventError('permission denied for function vc_create_event')).toContain(
      'administrador general'
    );
    expect(translateSupabaseEventError('El rango excede 731 días')).toContain('731 días');
    expect(translateSupabaseEventError('Cannot edit past events')).toContain('pasado');
    expect(translateSupabaseEventError('Failed to fetch')).toContain('Error de conexión con Supabase');
  });

  it('27. Planificador Etapa 5 (Supabase): estados de planificación, proyección segura sin notes y parámetros exactos de las 8 RPCs', () => {
    expect(ASSIGNMENT_SAFE_SELECT_COLUMNS).not.toContain('*');
    expect(ASSIGNMENT_SAFE_SELECT_COLUMNS).not.toMatch(/\bnotes\b/);

    const draftRev: SupabasePlanningRevisionRow = {
      id: 'rev-draft',
      organization_id: 'org-1',
      event_id: 'ev-1',
      ministry_id: 'min-1',
      version: 2,
      status: 'draft',
      publication_batch_id: null,
      created_by: 'u-1',
      published_by: null,
      published_at: null,
      created_at: '2026-12-01T10:00:00Z',
      updated_at: '2026-12-01T10:00:00Z',
    };
    const pubRev: SupabasePlanningRevisionRow = {
      ...draftRev,
      id: 'rev-pub',
      version: 1,
      status: 'published',
      publication_batch_id: 'batch-1',
      published_by: 'u-1',
      published_at: '2026-12-01T09:00:00Z',
    };

    expect(derivePlanningStatus(null, null)).toBe('unplanned');
    expect(derivePlanningStatus(draftRev, null)).toBe('draft');
    expect(derivePlanningStatus(null, pubRev)).toBe('published');
    expect(derivePlanningStatus(draftRev, pubRev)).toBe('draft_with_pending_changes');

    expect(buildCreatePlanningDraftRpcParams({ eventId: 'ev-1', ministryId: 'min-1' })).toEqual({
      p_event_id: 'ev-1',
      p_ministry_id: 'min-1',
    });

    expect(
      buildSaveEventRequirementRpcParams({
        revisionId: 'rev-draft',
        roleId: 'role-1',
        requiredCount: 3,
        teamId: 'team-1',
        requirementId: null,
        arrivalAtIso: null,
        startsAtIso: '2026-12-06T12:30:00.000Z',
        endsAtIso: '2026-12-06T14:15:00.000Z',
        instructions: '  Llegar temprano  ',
      })
    ).toEqual({
      p_revision_id: 'rev-draft',
      p_role_id: 'role-1',
      p_required_count: 3,
      p_team_id: 'team-1',
      p_requirement_id: null,
      p_arrival_at: null,
      p_starts_at: '2026-12-06T12:30:00.000Z',
      p_ends_at: '2026-12-06T14:15:00.000Z',
      p_instructions: 'Llegar temprano',
    });

    expect(buildGetAvailableServersRpcParams({ requirementId: 'req-1', slotNumber: 2 })).toEqual({
      p_requirement_id: 'req-1',
      p_slot_number: 2,
    });

    expect(buildGetAssignmentWarningsRpcParams({ requirementId: 'req-1', userId: 'u-5' })).toEqual({
      p_requirement_id: 'req-1',
      p_user_id: 'u-5',
    });

    expect(
      buildAssignServerRpcParams({ requirementId: 'req-1', userId: 'u-5', slotNumber: 1 })
    ).toEqual({
      p_requirement_id: 'req-1',
      p_user_id: 'u-5',
      p_slot_number: 1,
    });

    expect(buildRemoveAssignmentRpcParams({ assignmentId: 'asg-1' })).toEqual({
      p_assignment_id: 'asg-1',
    });

    expect(buildDiscardPlanningDraftRpcParams({ revisionId: 'rev-draft' })).toEqual({
      p_revision_id: 'rev-draft',
    });

    expect(
      buildPublishPlanningRpcParams({
        ministryId: 'min-1',
        revisionIds: ['rev-1', 'rev-2', 'rev-1'],
      })
    ).toEqual({
      p_ministry_id: 'min-1',
      p_revision_ids: ['rev-1', 'rev-2'],
    });
  });

  it('28. Planificador Etapa 5: vista previa de publicación, copia de horarios DST Chile y traducción de errores', () => {
    const ev1: SupabaseEventRow = {
      id: 'ev-1',
      organization_id: 'org-1',
      series_id: null,
      recurrence_key: null,
      name: 'Culto 09:30',
      event_type: 'Reunión dominical',
      description: null,
      location: 'Templo Central',
      instructions: null,
      starts_at: '2026-12-06T12:30:00.000Z',
      ends_at: '2026-12-06T14:15:00.000Z',
      arrival_at: null,
      rehearsal_starts_at: null,
      rehearsal_ends_at: null,
      status: 'scheduled',
      created_by: 'u-1',
      created_at: '2026-12-01T10:00:00Z',
      updated_at: '2026-12-01T10:00:00Z',
    };

    const draftRev: SupabasePlanningRevisionRow = {
      id: 'rev-1',
      organization_id: 'org-1',
      event_id: 'ev-1',
      ministry_id: 'min-1',
      version: 1,
      status: 'draft',
      publication_batch_id: null,
      created_by: 'u-1',
      published_by: null,
      published_at: null,
      created_at: '2026-12-01T10:00:00Z',
      updated_at: '2026-12-01T10:00:00Z',
    };

    const req1: SupabaseEventRequirementRow = {
      id: 'req-1',
      planning_revision_id: 'rev-1',
      event_id: 'ev-1',
      ministry_id: 'min-1',
      service_role_id: 'role-1',
      team_id: null,
      required_count: 3,
      arrival_at: null,
      starts_at: null,
      ends_at: null,
      instructions: null,
      created_at: '2026-12-01T10:00:00Z',
      updated_at: '2026-12-01T10:00:00Z',
    };

    const asgBase: Omit<SupabasePublicAssignmentRow, 'id' | 'slot_number' | 'user_id' | 'status'> = {
      logical_assignment_id: null,
      planning_revision_id: 'rev-1',
      event_requirement_id: 'req-1',
      event_id: 'ev-1',
      ministry_id: 'min-1',
      service_role_id: 'role-1',
      arrival_at: '2026-12-06T11:30:00.000Z',
      starts_at: '2026-12-06T12:30:00.000Z',
      ends_at: '2026-12-06T14:15:00.000Z',
      version: 1,
      assigned_by: 'u-1',
      published_at: null,
      confirmed_at: null,
      responded_at: null,
      created_at: '2026-12-01T10:00:00Z',
      updated_at: '2026-12-01T10:00:00Z',
    };

    const preview = computePublishPreviewSummary({
      ministryId: 'min-1',
      ministryName: 'Alabanza',
      periodLabel: 'Diciembre 2026',
      items: [
        {
          event: ev1,
          draftRevision: draftRev,
          requirements: [req1],
          assignments: [
            { ...asgBase, id: 'a1', slot_number: 1, user_id: 'u-1', status: 'pending' },
            { ...asgBase, id: 'a2', slot_number: 2, user_id: 'u-1', status: 'confirmed' },
            { ...asgBase, id: 'a3', slot_number: 3, user_id: 'u-2', status: 'cancelled' },
          ],
        },
      ],
    });

    expect(preview.totalSlots).toBe(3);
    expect(preview.coveredSlots).toBe(2);
    expect(preview.vacantSlots).toBe(1);
    expect(preview.uniqueServersCount).toBe(1);

    // Copia de horarios desde verano (UTC-3: 09:00 local = 12:00 UTC) hacia invierno (UTC-4: 09:00 local = 13:00 UTC)
    const copied = computeCopiedRequirementTimes(
      {
        arrival_at: '2027-01-03T12:00:00.000Z',
        starts_at: null,
        ends_at: null,
      },
      '2027-07-04'
    );
    expect(copied.arrivalAtIso).toBe('2027-07-04T13:00:00.000Z');
    expect(copied.startsAtIso).toBeNull();
    expect(copied.endsAtIso).toBeNull();

    expect(formatAssignmentWarningLabel('monthly_overload')).toContain('Sobrecarga mensual');
    expect(formatAssignmentWarningLabel('consecutive_weeks')).toContain('Semanas consecutivas');
    expect(formatAssignmentWarningLabel('multiple_meetings')).toContain('Múltiples reuniones');
    expect(formatAssignmentStatusLabel('replacement_requested')).toBe('Reemplazo solicitado');

    expect(
      translateSupabasePlanningError(
        'No se puede reducir required_count porque existen asignaciones ocupadas en cupos superiores'
      )
    ).toContain('Retira primero las asignaciones afectadas');
    expect(translateSupabasePlanningError('permission denied (42501)')).toContain('permisos suficientes');
    expect(translateSupabasePlanningError('Failed to fetch')).toContain('No se pudo conectar con Supabase');
  });

  it('27. Etapa 6 Calendario personal: parámetros vc_get_my_calendar, respuesta individual/en lote (1..200) y versión desactualizada', () => {
    const calParams = buildGetMyCalendarRpcParams({
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      includeInactive: true,
    });
    expect(calParams.p_start_date).toBe('2026-12-01');
    expect(calParams.p_end_date).toBe('2026-12-31');
    expect(calParams.p_include_inactive).toBe(true);

    const single = buildRespondAssignmentRpcParams({
      assignmentId: 'asg-1',
      version: 2,
      accepted: true,
    });
    expect(single).toEqual({
      p_assignment_id: 'asg-1',
      p_version: 2,
      p_accepted: true,
    });

    expect(() =>
      buildRespondAssignmentRpcParams({ assignmentId: 'asg-1', version: 0, accepted: true })
    ).toThrow(/versión/i);

    const batch = buildRespondAssignmentsRpcParams([
      { assignmentId: 'a-1', version: 1, accepted: true },
      { assignmentId: 'a-2', version: 3, accepted: false },
    ]);
    expect(batch.p_responses).toEqual([
      { assignment_id: 'a-1', version: 1, accepted: true },
      { assignment_id: 'a-2', version: 3, accepted: false },
    ]);

    expect(() => buildRespondAssignmentsRpcParams([])).toThrow(/1 y 200/);
    const tooMany = Array.from({ length: 201 }, (_, idx) => ({
      assignmentId: `a-${idx}`,
      version: 1,
      accepted: true,
    }));
    expect(() => buildRespondAssignmentsRpcParams(tooMany)).toThrow(/1 y 200/);

    expect(isStaleAssignmentVersionError('Assignment version mismatch')).toBe(true);
    expect(translateSupabaseServiceError('Assignment version mismatch')).toContain(
      'versión desactualizada'
    );
  });

  it('28. Etapa 6 Disponibilidad: límites día completo en America/Santiago (DST), recurrencias sin offset UTC y agrupación por recurrence_group_id', () => {
    // Día completo único en verano de Chile (UTC-3): 2026-12-20 00:00 -> 2026-12-21 00:00 local
    const summerDay = buildFullDayUtcBoundsSantiago('2026-12-20', '2026-12-20');
    expect(summerDay.startsAtUtc).toBe('2026-12-20T03:00:00.000Z');
    expect(summerDay.endsAtUtc).toBe('2026-12-21T03:00:00.000Z');

    // Día completo único en invierno de Chile (UTC-4): 2027-07-11 00:00 -> 2027-07-12 00:00 local
    const winterDay = buildFullDayUtcBoundsSantiago('2027-07-11', '2027-07-11');
    expect(winterDay.startsAtUtc).toBe('2027-07-11T04:00:00.000Z');
    expect(winterDay.endsAtUtc).toBe('2027-07-12T04:00:00.000Z');

    const saveParams = buildSaveAvailabilityRpcParams({
      startsAtUtc: summerDay.startsAtUtc,
      endsAtUtc: summerDay.endsAtUtc,
      allDay: true,
      availabilityId: null,
    });
    expect(saveParams.p_all_day).toBe(true);
    expect(saveParams.p_availability_id).toBeNull();
    expect(buildCancelAvailabilityRpcParams('av-1')).toEqual({ p_availability_id: 'av-1' });

    // Timestamps locales sin Z ni offset UTC
    expect(buildLocalTimestampNoOffset('2026-12-07', '00:00', '00')).toBe('2026-12-07T00:00:00');
    const recParams = buildSaveRecurringAvailabilityRpcParams({
      startDateLocal: '2026-12-07',
      untilDateLocal: '2027-03-01',
      weekdays: [0, 3, 0],
      interval: 2,
      allDay: true,
    });
    expect(recParams.p_local_start).toBe('2026-12-07T00:00:00');
    expect(recParams.p_local_end).toBe('2026-12-07T23:59:59');
    expect(recParams.p_weekdays).toEqual([0, 3]);
    expect(recParams.p_interval).toBe(2);
    expect(recParams.p_local_start.includes('Z')).toBe(false);
    expect(buildCancelRecurringAvailabilityRpcParams('grp-1')).toEqual({ p_group_id: 'grp-1' });

    // Superar 731 días debe fallar
    expect(() =>
      buildSaveRecurringAvailabilityRpcParams({
        startDateLocal: '2026-12-01',
        untilDateLocal: '2029-01-01',
        weekdays: [0],
        interval: 1,
        allDay: true,
      })
    ).toThrow(/731/);

    // Agrupar filas materializadas con is_recurring = false pero recurrence_group_id compartido
    const rows: SupabaseAvailabilityRow[] = [
      {
        id: 'av-ind',
        organization_id: 'org-1',
        user_id: 'u-1',
        starts_at: '2027-01-10T03:00:00.000Z',
        ends_at: '2027-01-11T03:00:00.000Z',
        all_day: true,
        timezone: 'America/Santiago',
        is_recurring: false,
        recurrence_rule: null,
        recurrence_until: null,
        recurrence_group_id: null,
        recurrence_pattern: null,
        status: 'active',
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
      {
        id: 'av-rec-1',
        organization_id: 'org-1',
        user_id: 'u-1',
        starts_at: '2026-12-01T03:00:00.000Z',
        ends_at: '2026-12-02T03:00:00.000Z',
        all_day: true,
        timezone: 'America/Santiago',
        is_recurring: false,
        recurrence_rule: 'FREQ=WEEKLY;BYDAY=MO',
        recurrence_until: '2027-02-01',
        recurrence_group_id: 'grp-1',
        recurrence_pattern: 'Cada semana · Lun',
        status: 'active',
        created_at: '2026-11-25T00:00:00Z',
        updated_at: '2026-11-25T00:00:00Z',
      },
      {
        id: 'av-rec-2',
        organization_id: 'org-1',
        user_id: 'u-1',
        starts_at: '2027-01-18T03:00:00.000Z',
        ends_at: '2027-01-19T03:00:00.000Z',
        all_day: true,
        timezone: 'America/Santiago',
        is_recurring: false,
        recurrence_rule: 'FREQ=WEEKLY;BYDAY=MO',
        recurrence_until: '2027-02-01',
        recurrence_group_id: 'grp-1',
        recurrence_pattern: 'Cada semana · Lun',
        status: 'active',
        created_at: '2026-11-25T00:00:00Z',
        updated_at: '2026-11-25T00:00:00Z',
      },
    ];

    const grouped = groupSupabaseAvailabilities(rows, '2026-12-10T12:00:00.000Z');
    expect(grouped.individualRows).toHaveLength(1);
    expect(grouped.recurringGroups).toHaveLength(1);
    expect(grouped.recurringGroups[0].occurrences).toHaveLength(2);
    expect(grouped.recurringGroups[0].futureOccurrencesCount).toBe(1);
    expect(grouped.recurringGroups[0].pattern).toBe('Cada semana · Lun');

    expect(
      doSupabaseAvailabilityAndShiftOverlap(rows[0], {
        arrival_at: '2027-01-10T12:00:00.000Z',
        starts_at: '2027-01-10T12:30:00.000Z',
        ends_at: '2027-01-10T14:00:00.000Z',
      })
    ).toBe(true);
  });

  it('29. Etapa 6 Reemplazos y proyecciones seguras: RPCs sin columnas inexistentes y sin notes en assignments', () => {
    expect(REPLACEMENT_REQUEST_SELECT_COLUMNS.includes('*')).toBe(false);
    expect(ASSIGNMENT_SAFE_SELECT_COLUMNS.includes('*')).toBe(false);
    expect(ASSIGNMENT_SAFE_SELECT_COLUMNS.includes('notes')).toBe(false);

    expect(formatSupabaseReplacementStatusLabel('pending')).toBe('Pendiente de revisión');
    expect(formatSupabaseReplacementStatusLabel('approved')).toBe(
      'Reemplazante asignado, esperando confirmación'
    );
    expect(formatSupabaseReplacementStatusLabel('completed')).toBe('Reemplazo confirmado');

    expect(
      buildRequestReplacementRpcParams({
        assignmentId: 'asg-1',
        proposedUserId: '',
        reason: '  Viaje familiar  ',
      })
    ).toEqual({
      p_assignment_id: 'asg-1',
      p_proposed_user_id: null,
      p_reason: 'Viaje familiar',
    });

    expect(
      buildResolveReplacementRpcParams({
        requestId: 'req-1',
        approved: false,
        replacementUserId: 'ignored-when-rejected',
      })
    ).toEqual({
      p_request_id: 'req-1',
      p_approved: false,
      p_replacement_user_id: null,
    });

    expect(() =>
      buildResolveReplacementRpcParams({
        requestId: 'req-1',
        approved: true,
        replacementUserId: null,
      })
    ).toThrow(/seleccionar un reemplazante/i);

    expect(
      buildReplaceAssignmentRpcParams({
        assignmentId: 'asg-2',
        replacementUserId: 'u-3',
      })
    ).toEqual({
      p_assignment_id: 'asg-2',
      p_replacement_user_id: 'u-3',
    });

    // Filtro de candidatos habilitados por ministerio + función + equipo opcional (sin consultar disponibilidad privada)
    const profilesById: Record<string, SupabaseProfileRow> = {
      'u-1': { id: 'u-1', full_name: 'Original', avatar_url: null, created_at: '', updated_at: '' },
      'u-2': { id: 'u-2', full_name: 'Ana Equipo A', avatar_url: null, created_at: '', updated_at: '' },
      'u-3': { id: 'u-3', full_name: 'Luis Equipo B', avatar_url: null, created_at: '', updated_at: '' },
    };
    const memberships: SupabaseMinistryMembershipRow[] = [
      { ministry_id: 'm1', organization_id: 'o1', user_id: 'u-1', status: 'active', created_at: '' },
      { ministry_id: 'm1', organization_id: 'o1', user_id: 'u-2', status: 'active', created_at: '' },
      { ministry_id: 'm1', organization_id: 'o1', user_id: 'u-3', status: 'active', created_at: '' },
    ];
    const roles: SupabaseUserServiceRoleRow[] = [
      { ministry_id: 'm1', service_role_id: 'r1', user_id: 'u-1', status: 'active', created_at: '' },
      { ministry_id: 'm1', service_role_id: 'r1', user_id: 'u-2', status: 'active', created_at: '' },
      { ministry_id: 'm1', service_role_id: 'r1', user_id: 'u-3', status: 'active', created_at: '' },
    ];
    const teams: SupabaseTeamMembershipRow[] = [
      { ministry_id: 'm1', team_id: 'team-a', user_id: 'u-2', status: 'active', created_at: '' },
      { ministry_id: 'm1', team_id: 'team-b', user_id: 'u-3', status: 'active', created_at: '' },
    ];

    const teamScoped = getEligibleReplacementCandidates({
      ministryId: 'm1',
      serviceRoleId: 'r1',
      teamId: 'team-a',
      excludeUserId: 'u-1',
      ministryMemberships: memberships,
      userServiceRoles: roles,
      teamMemberships: teams,
      profilesById,
    });
    expect(teamScoped.map((p) => p.id)).toEqual(['u-2']);
  });

  it('30. Etapa 7 Configuración general: defaults reales, validación de rangos y parámetros exactos de vc_update_settings', () => {
    expect(ORGANIZATION_FULL_SELECT_COLUMNS).not.toContain('*');
    expect(DEFAULT_ORGANIZATION_SETTINGS).toEqual({
      availability_deadline_day: 25,
      monthly_turn_warning: 6,
      consecutive_weeks_warning: 3,
      reminder_hours: 48,
      warn_double_meeting: false,
    });

    const normalizedFallback = normalizeSupabaseOrganizationSettings(null);
    expect(normalizedFallback).toEqual(DEFAULT_ORGANIZATION_SETTINGS);

    const normalizedCustom = normalizeSupabaseOrganizationSettings({
      availability_deadline_day: 31,
      monthly_turn_warning: 10,
      consecutive_weeks_warning: 4,
      reminder_hours: 48,
      warn_double_meeting: true,
    });
    expect(normalizedCustom.availability_deadline_day).toBe(31);
    expect(normalizedCustom.warn_double_meeting).toBe(true);

    expect(
      validateOrganizationSettingsInput({
        availabilityDeadlineDay: 0,
        monthlyTurnWarning: 6,
        consecutiveWeeksWarning: 3,
        warnDoubleMeeting: false,
      })
    ).toContain('entre 1 y 31');

    expect(
      validateOrganizationSettingsInput({
        availabilityDeadlineDay: 25,
        monthlyTurnWarning: 101,
        consecutiveWeeksWarning: 3,
        warnDoubleMeeting: false,
      })
    ).toContain('1 y 100');

    expect(
      validateOrganizationSettingsInput({
        availabilityDeadlineDay: 25,
        monthlyTurnWarning: 6,
        consecutiveWeeksWarning: 53,
        warnDoubleMeeting: false,
      })
    ).toContain('1 y 52');

    const rpcParams = buildUpdateSettingsRpcParams({
      availabilityDeadlineDay: 20,
      monthlyTurnWarning: 5,
      consecutiveWeeksWarning: 2,
      warnDoubleMeeting: true,
    });
    expect(rpcParams).toEqual({
      p_organization_id: 'd305a995-0e4b-4b09-a095-7d02a2a17f01',
      p_availability_deadline_day: 20,
      p_monthly_turn_warning: 5,
      p_consecutive_weeks_warning: 2,
      p_warn_double_meeting: true,
    });
  });

  it('31. Etapa 7 Compatibilidad de funciones: impide par duplicado/igual y construye vc_set_role_compatibility', () => {
    expect(ROLE_COMPATIBILITY_SELECT_COLUMNS).not.toContain('*');

    expect(
      validateRoleCompatibilityInput({
        firstRoleId: 'role-a',
        secondRoleId: 'role-a',
        isCompatible: true,
      })
    ).toContain('misma función');

    const rules: SupabaseRoleCompatibilityRow[] = [
      {
        id: 'compat-1',
        organization_id: 'org-1',
        ministry_a_id: 'min-1',
        ministry_b_id: 'min-2',
        role_a_id: 'role-a',
        role_b_id: 'role-b',
        is_compatible: true,
        description: 'Acompañamiento simultáneo',
        created_by: 'u-1',
        created_at: '2026-12-01T10:00:00Z',
        updated_at: '2026-12-01T10:00:00Z',
      },
    ];

    expect(findExistingCompatibilityRule(rules, 'role-a', 'role-b')?.id).toBe('compat-1');
    expect(findExistingCompatibilityRule(rules, 'role-b', 'role-a')?.id).toBe('compat-1');
    expect(findExistingCompatibilityRule(rules, 'role-a', 'role-c')).toBeNull();

    expect(
      buildSetRoleCompatibilityRpcParams({
        firstRoleId: 'role-a',
        secondRoleId: 'role-b',
        isCompatible: false,
        description: '  Regla desactivada  ',
      })
    ).toEqual({
      p_organization_id: 'd305a995-0e4b-4b09-a095-7d02a2a17f01',
      p_role_a_id: 'role-a',
      p_role_b_id: 'role-b',
      p_is_compatible: false,
      p_description: 'Regla desactivada',
    });
  });

  it('32. Etapa 7 Preferencias personales JSONB: preserva claves existentes al alternar email_enabled y reminders_enabled', () => {
    const existing = {
      email_enabled: true,
      reminders_enabled: true,
      custom_backend_flag: 'preserve-me',
      digest: { weekly: false },
    };

    const updated = mergeNotificationPreferencesJson(existing, {
      email_enabled: false,
    });
    expect(updated.email_enabled).toBe(false);
    expect(updated.reminders_enabled).toBe(true);
    expect(updated.custom_backend_flag).toBe('preserve-me');
    expect(updated.digest).toEqual({ weekly: false });

    const normalized = normalizeNotificationPreferences(updated);
    expect(normalized.email_enabled).toBe(false);
    expect(normalized.reminders_enabled).toBe(true);
    expect(normalized.custom_backend_flag).toBe('preserve-me');
  });

  it('33. Etapa 7 Notificaciones: validación segura de action_url, tipos abiertos y stats vc_get_notification_stats', () => {
    expect(NOTIFICATION_SELECT_COLUMNS).not.toContain('*');

    const db = createDemoSeedState();
    const normalUser = db.profiles.find((p) => p.id === DEMO_IDS.USER_MATIAS)!;
    const leaderUser = db.profiles.find((p) => p.id === DEMO_IDS.USER_CAMILA)!;
    const adminPerms = [
      {
        id: 'p-admin',
        organization_id: 'org-1',
        profile_id: normalUser.id,
        role: 'organization_admin' as const,
        ministry_id: null,
        team_id: null,
        created_at: '',
      },
    ];
    const leaderPerms = [
      {
        id: 'p-leader',
        organization_id: 'org-1',
        profile_id: leaderUser.id,
        role: 'ministry_leader' as const,
        ministry_id: 'min-adoracion',
        team_id: null,
        created_at: '',
      },
    ];

    expect(
      resolveSafeNotificationDestination({
        actionUrl: 'javascript:alert(1)',
        currentUser: normalUser,
        permissions: adminPerms,
        activeMinistryIds: ['min-adoracion'],
      }).allowed
    ).toBe(false);
    expect(
      resolveSafeNotificationDestination({
        actionUrl: 'https://externo.malicioso.cl/phish',
        currentUser: normalUser,
        permissions: adminPerms,
        activeMinistryIds: ['min-adoracion'],
      }).allowed
    ).toBe(false);
    expect(
      resolveSafeNotificationDestination({
        actionUrl: '//externo.cl',
        currentUser: normalUser,
        permissions: adminPerms,
        activeMinistryIds: ['min-adoracion'],
      }).allowed
    ).toBe(false);

    // Rutas administrativas restringidas para no-admin
    expect(
      resolveSafeNotificationDestination({
        actionUrl: '/admin/configuracion',
        currentUser: leaderUser,
        permissions: leaderPerms,
        activeMinistryIds: ['min-adoracion'],
      }).allowed
    ).toBe(false);
    expect(
      resolveSafeNotificationDestination({
        actionUrl: '/admin/configuracion',
        currentUser: normalUser,
        permissions: adminPerms,
        activeMinistryIds: ['min-adoracion'],
      })
    ).toEqual({ allowed: true, path: '/admin/configuracion' });

    // Rutas de planificación restringidas para servidor común
    expect(
      resolveSafeNotificationDestination({
        actionUrl: '/planificacion/ev-1',
        currentUser: normalUser,
        permissions: [],
        activeMinistryIds: ['min-adoracion'],
      }).allowed
    ).toBe(false);
    expect(
      resolveSafeNotificationDestination({
        actionUrl: '/planificacion/ev-1',
        currentUser: leaderUser,
        permissions: leaderPerms,
        activeMinistryIds: ['min-adoracion'],
      })
    ).toEqual({ allowed: true, path: '/planificacion/ev-1' });

    // Rutas de servidor permitidas
    expect(
      resolveSafeNotificationDestination({
        actionUrl: '/mi-calendario?tab=pending',
        currentUser: normalUser,
        permissions: [],
        activeMinistryIds: [],
      })
    ).toEqual({ allowed: true, path: '/mi-calendario?tab=pending' });

    // Tipos abiertos no rompen
    expect(formatNotificationTypeLabel('planning_published')).toBe('Planificación publicada');
    expect(formatNotificationTypeLabel('future_custom_event')).toBe('Aviso del sistema');

    expect(buildGetNotificationStatsRpcParams()).toEqual({
      p_organization_id: 'd305a995-0e4b-4b09-a095-7d02a2a17f01',
    });
    expect(
      normalizeNotificationStatsResult([{ pending: '2', sent: 15, emails_sent: '4', internal_sent: 11 }])
    ).toEqual({
      pending: 2,
      processing: 0,
      sent: 15,
      failed: 0,
      cancelled: 0,
      emails_sent: 4,
      internal_sent: 11,
    });
  });

  it('34. Etapa 7 Auditoría: proyección segura sin JSON pesados y rango de fechas en America/Santiago', () => {
    expect(AUDIT_LOG_SAFE_SELECT_COLUMNS).not.toContain('*');
    expect(AUDIT_LOG_SAFE_SELECT_COLUMNS).not.toMatch(/\bold_values\b/);
    expect(AUDIT_LOG_SAFE_SELECT_COLUMNS).not.toMatch(/\bnew_values\b/);
    expect(AUDIT_LOG_SAFE_SELECT_COLUMNS).not.toMatch(/\bmetadata\b/);

    const summerBounds = buildAuditDateUtcBounds({
      dateFrom: '2026-12-01',
      dateTo: '2026-12-02',
    });
    expect(summerBounds).toEqual({
      startUtc: '2026-12-01T03:00:00.000Z',
      endExclusiveUtc: '2026-12-03T03:00:00.000Z',
    });

    const winterBounds = buildAuditDateUtcBounds({
      dateFrom: '2027-07-10',
      dateTo: '2027-07-10',
    });
    expect(winterBounds).toEqual({
      startUtc: '2027-07-10T04:00:00.000Z',
      endExclusiveUtc: '2027-07-11T04:00:00.000Z',
    });

    expect(() =>
      buildAuditDateUtcBounds({
        dateFrom: '2026-12-10',
        dateTo: '2026-12-05',
      })
    ).toThrow(/igual o posterior/i);
  });

  it('35. Etapa 7 Frontera de seguridad: el frontend nunca consulta notification_jobs ni invoca RPCs de worker ni ejecuta DELETE en compatibilidad/notificaciones/auditoría', () => {
    const servicesDir = path.resolve(process.cwd(), 'src/services/supabase');
    const files = fs.readdirSync(servicesDir).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(0);

    const forbiddenPatterns = [
      /\bnotification_jobs\b/,
      /\bvc_claim_email_jobs\b/,
      /\bvc_check_email_job\b/,
      /\bvc_finish_email_job\b/,
      /\bvc_process_internal_jobs\b/,
      /\bservice_role\b/,
    ];

    for (const fileName of files) {
      const content = fs.readFileSync(path.join(servicesDir, fileName), 'utf8');
      for (const pattern of forbiddenPatterns) {
        expect(content).not.toMatch(pattern);
      }
      expect(content).not.toMatch(/from\(['"]role_compatibility['"]\)[\s\S]{0,120}\.delete\(/);
      expect(content).not.toMatch(/from\(['"]notifications['"]\)[\s\S]{0,120}\.delete\(/);
      expect(content).not.toMatch(/from\(['"]audit_logs['"]\)[\s\S]{0,120}\.delete\(/);
    }
  });

  it('36. Etapa 8 Producción y PWA: ningún código fuente invoca RPCs de worker/Cron ni expone secretos, y Vite PWA mantiene NetworkOnly para Supabase', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const collectSourceFiles = (dir: string): string[] => {
      const results: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === 'tests') continue;
          results.push(...collectSourceFiles(fullPath));
        } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
          results.push(fullPath);
        }
      }
      return results;
    };

    const sourceFiles = collectSourceFiles(srcRoot);
    expect(sourceFiles.length).toBeGreaterThan(20);

    const forbiddenInvocations = [
      /\.from\(['"]notification_jobs['"]\)/,
      /\.rpc\(['"]vc_process_internal_jobs['"]/,
      /\.rpc\(['"]vc_claim_email_jobs['"]/,
      /\.rpc\(['"]vc_check_email_job['"]/,
      /\.rpc\(['"]vc_finish_email_job['"]/,
      /RESEND_API_KEY/,
      /SUPABASE_SERVICE_ROLE_KEY/,
      /\bservice_role\b/,
      /\bre_[A-Za-z0-9_]{20,}\b/,
    ];

    for (const filePath of sourceFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      for (const pattern of forbiddenInvocations) {
        expect(content).not.toMatch(pattern);
      }
    }

    const viteConfig = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf8');
    expect(viteConfig).toContain('cleanupOutdatedCaches: true');
    expect(viteConfig).toContain('navigateFallbackDenylist');
    expect(viteConfig).toContain("handler: 'NetworkOnly'");
    expect(viteConfig).toContain('supabase\\.co');

    const platformContext = fs.readFileSync(
      path.resolve(process.cwd(), 'src/contexts/PlatformContext.tsx'),
      'utf8'
    );
    const sessionCleanup = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/sessionCleanup.ts'),
      'utf8'
    );
    expect(platformContext).toContain('executeSessionCleanup');
    expect(platformContext).toContain('cleanupQueryClientCaches');
    expect(sessionCleanup).toContain('queryClient.removeQueries');
    expect(sessionCleanup).toContain("'supabase-'");
  });
});

