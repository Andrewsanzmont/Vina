import type {
  Assignment,
  AuditLog,
  Availability,
  EmailQueueItem,
  Event,
  EventMinistry,
  EventRequirement,
  Ministry,
  MinistryMembership,
  Notification,
  OrganizationSettings,
  PlanningRevision,
  Profile,
  PublicationBatch,
  ReplacementRequest,
  RoleCompatibility,
  ScheduledReminderJob,
  ServiceRole,
  UserServiceRole,
  UUID,
} from '../types/domain';
import { createUuid } from '../lib/uuid';
import { computeReminderUtcIso, formatDateShortEs } from '../utils/datetime';
import { validateAssignmentCandidate } from './conflictEngine';
import { assessServerOverload } from './overloadEngine';

export interface PublishPreflightSummary {
  eventIds: UUID[];
  ministryIds: UUID[];
  totalAssignmentsToPublish: number;
  vacanciesCount: number;
  blockingConflicts: Array<{
    assignmentId: UUID;
    eventId: UUID;
    profileName: string;
    roleName: string;
    reasons: string[];
  }>;
  warnings: string[];
  recipientProfileIds: UUID[];
}

export function buildPublishPreflight(params: {
  eventIds: UUID[];
  ministryIds: UUID[];
  events: Event[];
  eventMinistries: EventMinistry[];
  eventRequirements: EventRequirement[];
  assignments: Assignment[];
  profiles: Profile[];
  ministries: Ministry[];
  serviceRoles: ServiceRole[];
  ministryMemberships: MinistryMembership[];
  userServiceRoles: UserServiceRole[];
  availabilities: Availability[];
  roleCompatibilities: RoleCompatibility[];
  settings: OrganizationSettings;
}): PublishPreflightSummary {
  const {
    eventIds,
    ministryIds,
    events,
    eventMinistries,
    eventRequirements,
    assignments,
    profiles,
    ministries,
    serviceRoles,
    ministryMemberships,
    userServiceRoles,
    availabilities,
    roleCompatibilities,
    settings,
  } = params;

  const eventSet = new Set(eventIds);
  const ministrySet = new Set(ministryIds);

  const relevantAssignments = assignments.filter(
    (a) =>
      eventSet.has(a.event_id) &&
      ministrySet.has(a.ministry_id) &&
      a.profile_id !== null &&
      a.confirmation_status !== 'cancelled' &&
      a.confirmation_status !== 'rejected'
  );

  const blockingConflicts: PublishPreflightSummary['blockingConflicts'] = [];
  const overloadWarningsSet = new Set<string>();
  const recipients = new Set<UUID>();

  for (const a of relevantAssignments) {
    const ev = events.find((e) => e.id === a.event_id);
    if (!ev || ev.status === 'cancelled' || !a.profile_id) continue;

    const validation = validateAssignmentCandidate({
      candidateProfileId: a.profile_id,
      event: ev,
      ministryId: a.ministry_id,
      serviceRoleId: a.service_role_id,
      arrivalAtUtc: a.arrival_at_utc,
      startsAtUtc: a.starts_at_utc,
      endsAtUtc: a.ends_at_utc,
      ignoreAssignmentId: a.id,
      profiles,
      ministries,
      serviceRoles,
      ministryMemberships,
      userServiceRoles,
      availabilities,
      assignments,
      events,
      eventMinistries,
      roleCompatibilities,
    });

    const prof = profiles.find((p) => p.id === a.profile_id);
    const role = serviceRoles.find((r) => r.id === a.service_role_id);

    if (!validation.valid) {
      blockingConflicts.push({
        assignmentId: a.id,
        eventId: ev.id,
        profileName: prof?.full_name ?? 'Servidor',
        roleName: role?.name ?? 'Función',
        reasons: validation.reasons,
      });
    } else {
      const overload = assessServerOverload({
        profileId: a.profile_id,
        targetEvent: ev,
        assignments,
        events,
        settings,
        ignoreAssignmentId: a.id,
      });
      if (overload.hasWarning && prof) {
        overloadWarningsSet.add(`${prof.full_name}: ${overload.warnings[0]}`);
      }
      if (a.is_draft || a.has_unpublished_changes) {
        recipients.add(a.profile_id);
      }
    }
  }

  let vacanciesCount = 0;
  for (const req of eventRequirements) {
    if (!eventSet.has(req.event_id) || !ministrySet.has(req.ministry_id)) continue;
    const filled = relevantAssignments.filter(
      (a) =>
        a.event_id === req.event_id &&
        a.ministry_id === req.ministry_id &&
        a.service_role_id === req.service_role_id
    ).length;
    if (filled < req.required_count) {
      vacanciesCount += req.required_count - filled;
    }
  }

  const warnings = Array.from(overloadWarningsSet);
  if (vacanciesCount > 0) {
    warnings.unshift(`Hay ${vacanciesCount} cupo(s) vacante(s) en la selección.`);
  }

  return {
    eventIds,
    ministryIds,
    totalAssignmentsToPublish: relevantAssignments.length,
    vacanciesCount,
    blockingConflicts,
    warnings,
    recipientProfileIds: Array.from(recipients),
  };
}

export function isRelevantAssignmentChange(
  previousSnapshot: Assignment['published_snapshot'],
  draft: Assignment,
  eventLocation: string
): boolean {
  if (!previousSnapshot) return false;
  return (
    previousSnapshot.service_role_id !== draft.service_role_id ||
    previousSnapshot.arrival_at_utc !== draft.arrival_at_utc ||
    previousSnapshot.starts_at_utc !== draft.starts_at_utc ||
    previousSnapshot.ends_at_utc !== draft.ends_at_utc ||
    previousSnapshot.location !== eventLocation ||
    previousSnapshot.profile_id !== draft.profile_id
  );
}

export function publishPlanningSelection(params: {
  organizationId: UUID;
  publisherProfileId: UUID;
  preflight: PublishPreflightSummary;
  events: Event[];
  assignments: Assignment[];
  planningRevisions: PlanningRevision[];
  publicationBatches: PublicationBatch[];
  profiles: Profile[];
  notifications: Notification[];
  auditLogs: AuditLog[];
  scheduledReminders: ScheduledReminderJob[];
  emailQueue: EmailQueueItem[];
  reminderHoursBefore?: number;
}): {
  success: boolean;
  error?: string;
  assignments: Assignment[];
  planningRevisions: PlanningRevision[];
  publicationBatches: PublicationBatch[];
  notifications: Notification[];
  auditLogs: AuditLog[];
  scheduledReminders: ScheduledReminderJob[];
  emailQueue: EmailQueueItem[];
} {
  if (params.preflight.blockingConflicts.length > 0) {
    return {
      success: false,
      error: 'No se puede publicar mientras existan conflictos bloqueantes.',
      assignments: params.assignments,
      planningRevisions: params.planningRevisions,
      publicationBatches: params.publicationBatches,
      notifications: params.notifications,
      auditLogs: params.auditLogs,
      scheduledReminders: params.scheduledReminders,
      emailQueue: params.emailQueue,
    };
  }

  const nowIso = new Date().toISOString();
  const eventSet = new Set(params.preflight.eventIds);
  const ministrySet = new Set(params.preflight.ministryIds);

  const affectedAssignments = params.assignments.filter(
    (a) =>
      eventSet.has(a.event_id) &&
      ministrySet.has(a.ministry_id) &&
      a.profile_id !== null &&
      a.confirmation_status !== 'cancelled' &&
      (a.is_draft || a.has_unpublished_changes)
  );

  // Clave idempotente basada en IDs + versiones para evitar publicaciones y notificaciones duplicadas
  const idempotencyKey = affectedAssignments
    .map((a) => `${a.id}:v${a.version}:${a.profile_id}`)
    .sort()
    .join('|');

  if (
    idempotencyKey &&
    params.publicationBatches.some((b) => b.idempotency_key === idempotencyKey)
  ) {
    return {
      success: true,
      assignments: params.assignments,
      planningRevisions: params.planningRevisions,
      publicationBatches: params.publicationBatches,
      notifications: params.notifications,
      auditLogs: params.auditLogs,
      scheduledReminders: params.scheduledReminders,
      emailQueue: params.emailQueue,
    };
  }

  const affectedIds = new Set(affectedAssignments.map((a) => a.id));
  const eventMap = new Map(params.events.map((e) => [e.id, e]));
  const shiftsPerUser = new Map<UUID, number>();
  const changedConfirmedUsers = new Set<UUID>();
  const newReminders: ScheduledReminderJob[] = [...params.scheduledReminders];

  const nextAssignments = params.assignments.map((a) => {
    if (!affectedIds.has(a.id)) return a;
    const ev = eventMap.get(a.event_id);
    const location = ev?.location ?? 'Templo';
    const relevantChange =
      !a.is_draft &&
      a.confirmation_status === 'confirmed' &&
      isRelevantAssignmentChange(a.published_snapshot, a, location);

    const nextVersion = a.is_draft ? a.version : a.version + 1;
    const nextStatus = relevantChange ? 'pending' : a.confirmation_status;

    if (a.profile_id) {
      shiftsPerUser.set(a.profile_id, (shiftsPerUser.get(a.profile_id) ?? 0) + 1);
      if (relevantChange) changedConfirmedUsers.add(a.profile_id);

      const reminderExists = newReminders.some(
        (r) => r.assignment_id === a.id && r.recipient_profile_id === a.profile_id && r.status === 'scheduled'
      );
      if (!reminderExists) {
        newReminders.push({
          id: createUuid(),
          assignment_id: a.id,
          event_id: a.event_id,
          recipient_profile_id: a.profile_id,
          scheduled_for_utc: computeReminderUtcIso(
            a.arrival_at_utc,
            params.reminderHoursBefore ?? 48
          ),
          status: 'scheduled',
          created_at: nowIso,
        });
      }
    }

    return {
      ...a,
      is_draft: false,
      has_unpublished_changes: false,
      confirmation_status: nextStatus,
      confirmed_at: relevantChange ? null : a.confirmed_at,
      version: nextVersion,
      published_at: nowIso,
      published_snapshot: {
        profile_id: a.profile_id,
        service_role_id: a.service_role_id,
        arrival_time_local: a.arrival_time_local,
        start_time_local: a.start_time_local,
        end_time_local: a.end_time_local,
        arrival_at_utc: a.arrival_at_utc,
        starts_at_utc: a.starts_at_utc,
        ends_at_utc: a.ends_at_utc,
        location,
        version: nextVersion,
        published_at: nowIso,
      },
      updated_at: nowIso,
    };
  });

  // Actualizar o crear PlanningRevisions
  const nextRevisions = [...params.planningRevisions];
  for (const eventId of params.preflight.eventIds) {
    for (const ministryId of params.preflight.ministryIds) {
      const idx = nextRevisions.findIndex(
        (r) => r.event_id === eventId && r.ministry_id === ministryId
      );
      if (idx >= 0) {
        nextRevisions[idx] = {
          ...nextRevisions[idx],
          status: 'published',
          revision_number: nextRevisions[idx].revision_number + 1,
          published_by: params.publisherProfileId,
          published_at: nowIso,
          updated_at: nowIso,
        };
      } else {
        nextRevisions.push({
          id: createUuid(),
          event_id: eventId,
          ministry_id: ministryId,
          status: 'published',
          revision_number: 1,
          published_by: params.publisherProfileId,
          published_at: nowIso,
          updated_at: nowIso,
        });
      }
    }
  }

  // Agrupar notificaciones por usuario (1 notificación agrupada al publicar múltiples turnos)
  const newNotifications: Notification[] = [];
  const newEmails: EmailQueueItem[] = [];
  for (const [profileId, count] of shiftsPerUser.entries()) {
    const prof = params.profiles.find((p) => p.id === profileId);
    const isChange = changedConfirmedUsers.has(profileId);
    newNotifications.push({
      id: createUuid(),
      organization_id: params.organizationId,
      recipient_profile_id: profileId,
      type: isChange ? 'shift_changed' : 'planning_published',
      title: isChange
        ? 'Cambio relevante en turno publicado'
        : `Planificación publicada · ${count} ${count === 1 ? 'turno asignado' : 'turnos asignados'}`,
      body: isChange
        ? 'Se modificó un horario o función de un turno confirmado. Por favor vuelve a confirmar tu asistencia.'
        : `Tienes ${count} ${count === 1 ? 'turno publicado' : 'turnos publicados'} pendiente(s) de revisión en Mi calendario.`,
      link_path: '/mi-calendario',
      read_at: null,
      email_queued: Boolean(prof?.notification_preferences.email_summary),
      created_at: nowIso,
    });

    if (prof?.notification_preferences.email_summary) {
      newEmails.push({
        id: createUuid(),
        to_email: prof.email,
        subject: isChange
          ? 'Viña Connect — Actualización en tu turno de servicio'
          : `Viña Connect — Tienes ${count} turno(s) publicado(s)`,
        summary: `Resumen agrupado para ${prof.full_name} (${count} turnos).`,
        status: 'queued_for_resend_backend',
        created_at: nowIso,
      });
    }
  }

  const batch: PublicationBatch = {
    id: createUuid(),
    organization_id: params.organizationId,
    ministry_ids: params.preflight.ministryIds,
    event_ids: params.preflight.eventIds,
    assignment_ids: Array.from(affectedIds),
    published_by: params.publisherProfileId,
    idempotency_key: idempotencyKey || createUuid(),
    notified_profile_ids: Array.from(shiftsPerUser.keys()),
    created_at: nowIso,
  };

  const audit: AuditLog = {
    id: createUuid(),
    organization_id: params.organizationId,
    actor_profile_id: params.publisherProfileId,
    action: 'PUBLISH_PLANNING',
    entity_type: 'publication_batch',
    entity_id: batch.id,
    summary: `Publicó ${affectedIds.size} asignación(es) en ${params.preflight.eventIds.length} evento(s).`,
    created_at: nowIso,
  };

  return {
    success: true,
    assignments: nextAssignments,
    planningRevisions: nextRevisions,
    publicationBatches: [batch, ...params.publicationBatches],
    notifications: [...newNotifications, ...params.notifications],
    auditLogs: [audit, ...params.auditLogs],
    scheduledReminders: newReminders,
    emailQueue: [...newEmails, ...params.emailQueue],
  };
}

export function confirmAssignmentsForUser(params: {
  profileId: UUID;
  assignmentIds: UUID[];
  expectedVersions?: Record<UUID, number>;
  assignments: Assignment[];
}): { updatedAssignments: Assignment[]; confirmedCount: number } {
  const targetSet = new Set(params.assignmentIds);
  const nowIso = new Date().toISOString();
  let confirmedCount = 0;

  const updatedAssignments = params.assignments.map((a) => {
    if (
      !targetSet.has(a.id) ||
      a.profile_id !== params.profileId ||
      a.is_draft ||
      a.confirmation_status === 'cancelled' ||
      a.confirmation_status === 'rejected'
    ) {
      return a;
    }
    if (
      params.expectedVersions &&
      params.expectedVersions[a.id] !== undefined &&
      params.expectedVersions[a.id] !== a.version
    ) {
      // Evita confirmar accidentalmente una versión antigua
      return a;
    }
    confirmedCount += 1;
    return {
      ...a,
      confirmation_status: 'confirmed' as const,
      confirmed_at: nowIso,
      updated_at: nowIso,
    };
  });

  return { updatedAssignments, confirmedCount };
}

export function rejectAssignmentWithNotification(params: {
  organizationId: UUID;
  profileId: UUID;
  assignmentId: UUID;
  note?: string;
  assignments: Assignment[];
  events: Event[];
  ministries: Ministry[];
  serviceRoles: ServiceRole[];
  profiles: Profile[];
  leaderProfileIds: UUID[];
  notifications: Notification[];
}): {
  updatedAssignments: Assignment[];
  notifications: Notification[];
  vacatedSlotCreated: boolean;
} {
  const target = params.assignments.find(
    (a) => a.id === params.assignmentId && a.profile_id === params.profileId
  );
  if (!target) {
    return {
      updatedAssignments: params.assignments,
      notifications: params.notifications,
      vacatedSlotCreated: false,
    };
  }

  const nowIso = new Date().toISOString();
  const ev = params.events.find((e) => e.id === target.event_id);
  const role = params.serviceRoles.find((r) => r.id === target.service_role_id);
  const ministry = params.ministries.find((m) => m.id === target.ministry_id);
  const server = params.profiles.find((p) => p.id === params.profileId);

  // Conservar el registro rechazado en historial + crear cupo vacante para cobertura
  const vacantSlot: Assignment = {
    ...target,
    id: createUuid(),
    profile_id: null,
    confirmation_status: 'pending',
    confirmed_at: null,
    rejected_at: null,
    rejection_note: null,
    is_draft: true,
    has_unpublished_changes: true,
    published_snapshot: null,
    version: 1,
    updated_at: nowIso,
  };

  const updatedAssignments = params.assignments.map((a) =>
    a.id === target.id
      ? {
          ...a,
          confirmation_status: 'rejected' as const,
          rejected_at: nowIso,
          rejection_note: params.note ?? null,
          updated_at: nowIso,
        }
      : a
  );
  updatedAssignments.push(vacantSlot);

  const newNotifications: Notification[] = params.leaderProfileIds.map((leaderId) => ({
    id: createUuid(),
    organization_id: params.organizationId,
    recipient_profile_id: leaderId,
    type: 'shift_rejected',
    title: `Turno rechazado · ${role?.name ?? 'Función'}`,
    body: `${server?.full_name ?? 'Un servidor'} rechazó su turno de ${role?.name ?? ''} en ${ministry?.name ?? ''} (${ev ? formatDateShortEs(ev.date_local) : ''} ${target.start_time_local}). El cupo quedó pendiente de cobertura.`,
    link_path: `/planificacion/${target.event_id}`,
    related_entity_id: target.id,
    read_at: null,
    email_queued: true,
    created_at: nowIso,
  }));

  return {
    updatedAssignments,
    notifications: [...newNotifications, ...params.notifications],
    vacatedSlotCreated: true,
  };
}

export function approveReplacementRequest(params: {
  organizationId: UUID;
  leaderProfileId: UUID;
  requestId: UUID;
  chosenReplacementProfileId?: UUID;
  replacementRequests: ReplacementRequest[];
  assignments: Assignment[];
  events: Event[];
  ministries: Ministry[];
  serviceRoles: ServiceRole[];
  profiles: Profile[];
  ministryMemberships: MinistryMembership[];
  userServiceRoles: UserServiceRole[];
  availabilities: Availability[];
  eventMinistries: EventMinistry[];
  roleCompatibilities: RoleCompatibility[];
  notifications: Notification[];
  auditLogs: AuditLog[];
}): {
  success: boolean;
  error?: string;
  replacementRequests: ReplacementRequest[];
  assignments: Assignment[];
  notifications: Notification[];
  auditLogs: AuditLog[];
} {
  const req = params.replacementRequests.find((r) => r.id === params.requestId);
  if (!req || (req.status !== 'open' && req.status !== 'pending_leader')) {
    return {
      success: false,
      error: 'La solicitud de reemplazo no está disponible para aprobación.',
      replacementRequests: params.replacementRequests,
      assignments: params.assignments,
      notifications: params.notifications,
      auditLogs: params.auditLogs,
    };
  }

  const candidateId = params.chosenReplacementProfileId ?? req.proposed_profile_id;
  if (!candidateId) {
    return {
      success: false,
      error: 'Debes seleccionar a una persona reemplazante.',
      replacementRequests: params.replacementRequests,
      assignments: params.assignments,
      notifications: params.notifications,
      auditLogs: params.auditLogs,
    };
  }

  const originalAssignment = params.assignments.find((a) => a.id === req.assignment_id);
  const event = params.events.find((e) => e.id === req.event_id);
  if (!originalAssignment || !event) {
    return {
      success: false,
      error: 'No se encontró el turno o evento original.',
      replacementRequests: params.replacementRequests,
      assignments: params.assignments,
      notifications: params.notifications,
      auditLogs: params.auditLogs,
    };
  }

  const validation = validateAssignmentCandidate({
    candidateProfileId: candidateId,
    event,
    ministryId: req.ministry_id,
    serviceRoleId: req.service_role_id,
    arrivalAtUtc: originalAssignment.arrival_at_utc,
    startsAtUtc: originalAssignment.starts_at_utc,
    endsAtUtc: originalAssignment.ends_at_utc,
    ignoreAssignmentId: originalAssignment.id,
    profiles: params.profiles,
    ministries: params.ministries,
    serviceRoles: params.serviceRoles,
    ministryMemberships: params.ministryMemberships,
    userServiceRoles: params.userServiceRoles,
    availabilities: params.availabilities,
    assignments: params.assignments,
    events: params.events,
    eventMinistries: params.eventMinistries,
    roleCompatibilities: params.roleCompatibilities,
  });

  if (!validation.valid) {
    return {
      success: false,
      error: validation.reasons.join(' '),
      replacementRequests: params.replacementRequests,
      assignments: params.assignments,
      notifications: params.notifications,
      auditLogs: params.auditLogs,
    };
  }

  const nowIso = new Date().toISOString();
  const replacementAssignmentId = createUuid();
  const replacementAssignment: Assignment = {
    ...originalAssignment,
    id: replacementAssignmentId,
    profile_id: candidateId,
    confirmation_status: 'pending',
    confirmed_at: null,
    rejected_at: null,
    is_draft: false,
    has_unpublished_changes: false,
    version: originalAssignment.version + 1,
    published_at: nowIso,
    published_snapshot: {
      profile_id: candidateId,
      service_role_id: originalAssignment.service_role_id,
      arrival_time_local: originalAssignment.arrival_time_local,
      start_time_local: originalAssignment.start_time_local,
      end_time_local: originalAssignment.end_time_local,
      arrival_at_utc: originalAssignment.arrival_at_utc,
      starts_at_utc: originalAssignment.starts_at_utc,
      ends_at_utc: originalAssignment.ends_at_utc,
      location: event.location,
      version: originalAssignment.version + 1,
      published_at: nowIso,
    },
    updated_at: nowIso,
  };

  // Mantener trazabilidad del servidor original como 'cancelled' (reemplazado) y evitar doble ocupación del cupo
  const nextAssignments = params.assignments.map((a) =>
    a.id === originalAssignment.id
      ? {
          ...a,
          confirmation_status: 'cancelled' as const,
          updated_at: nowIso,
        }
      : a
  );
  nextAssignments.push(replacementAssignment);

  const nextRequests = params.replacementRequests.map((r) =>
    r.id === req.id
      ? {
          ...r,
          status: 'approved' as const,
          replacement_profile_id: candidateId,
          replacement_assignment_id: replacementAssignmentId,
          reviewed_by: params.leaderProfileId,
          reviewed_at: nowIso,
          updated_at: nowIso,
        }
      : r
  );

  const role = params.serviceRoles.find((r) => r.id === req.service_role_id);
  const replacementProf = params.profiles.find((p) => p.id === candidateId);
  const originalProf = params.profiles.find((p) => p.id === req.original_profile_id);

  const newNotifications: Notification[] = [
    {
      id: createUuid(),
      organization_id: params.organizationId,
      recipient_profile_id: candidateId,
      type: 'replacement_approved',
      title: `Nuevo turno por reemplazo · ${role?.name ?? 'Servicio'}`,
      body: `Fuiste asignado como reemplazo de ${originalProf?.full_name ?? 'otro servidor'} para el ${formatDateShortEs(event.date_local)} a las ${event.start_time_local}. Por favor confirma tu asistencia.`,
      link_path: '/mi-calendario',
      related_entity_id: replacementAssignmentId,
      read_at: null,
      email_queued: true,
      created_at: nowIso,
    },
    {
      id: createUuid(),
      organization_id: params.organizationId,
      recipient_profile_id: req.original_profile_id,
      type: 'replacement_approved',
      title: 'Reemplazo aprobado',
      body: `${replacementProf?.full_name ?? 'Un servidor'} cubrirá tu turno de ${role?.name ?? ''} el ${formatDateShortEs(event.date_local)}.`,
      link_path: '/reemplazos',
      related_entity_id: req.id,
      read_at: null,
      email_queued: true,
      created_at: nowIso,
    },
  ];

  const audit: AuditLog = {
    id: createUuid(),
    organization_id: params.organizationId,
    actor_profile_id: params.leaderProfileId,
    action: 'APPROVE_REPLACEMENT',
    entity_type: 'replacement_request',
    entity_id: req.id,
    summary: `Aprobó reemplazo de ${originalProf?.full_name ?? ''} por ${replacementProf?.full_name ?? ''} (${role?.name ?? ''}).`,
    created_at: nowIso,
  };

  return {
    success: true,
    replacementRequests: nextRequests,
    assignments: nextAssignments,
    notifications: [...newNotifications, ...params.notifications],
    auditLogs: [audit, ...params.auditLogs],
  };
}
