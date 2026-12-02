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
import { isValidHttpUrlOrEmpty } from '../services/supabase/supabaseAuthService';
import {
  computeUserStatusCounts,
  filterSupabaseAdminUsers,
  formatSupabasePermissionLabel,
  translateValidateUserRpcError,
  type SupabaseAdminUserRecord,
} from '../services/supabase/supabaseUsersService';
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
});
