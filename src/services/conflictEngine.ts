import type {
  Assignment,
  Availability,
  Event,
  EventMinistry,
  Ministry,
  MinistryMembership,
  Profile,
  RoleCompatibility,
  ServiceRole,
  UserServiceRole,
  UUID,
} from '../types/domain';
import {
  doUtcIntervalsOverlap,
  getWeekdayLocal,
  localSantiagoToUtcIso,
} from '../utils/datetime';

export interface CandidateValidationInput {
  candidateProfileId: UUID;
  event: Event;
  ministryId: UUID;
  serviceRoleId: UUID;
  arrivalAtUtc: string;
  startsAtUtc: string;
  endsAtUtc: string;
  ignoreAssignmentId?: UUID;
  profiles: Profile[];
  ministries: Ministry[];
  serviceRoles: ServiceRole[];
  ministryMemberships: MinistryMembership[];
  userServiceRoles: UserServiceRole[];
  availabilities: Availability[];
  assignments: Assignment[];
  events: Event[];
  eventMinistries: EventMinistry[];
  roleCompatibilities: RoleCompatibility[];
}

export interface ConflictValidationResult {
  valid: boolean;
  reasons: string[];
  conflictCodes: Array<
    | 'USER_INACTIVE'
    | 'NOT_MINISTRY_MEMBER'
    | 'ROLE_NOT_ENABLED'
    | 'UNAVAILABLE'
    | 'TIME_OVERLAP_INCOMPATIBLE'
    | 'EVENT_CANCELLED'
  >;
  compatibleSimultaneousWith?: string[];
}

function isRolePairAuthorized(
  roleA: UUID,
  roleB: UUID,
  compatibilities: RoleCompatibility[]
): boolean {
  if (roleA === roleB) return false;
  return compatibilities.some(
    (c) =>
      c.authorized &&
      ((c.role_a_id === roleA && c.role_b_id === roleB) ||
        (c.role_a_id === roleB && c.role_b_id === roleA))
  );
}

export function doesAvailabilityBlockInterval(
  availability: Availability,
  eventDateLocal: string,
  intervalStartUtc: string,
  intervalEndUtc: string
): boolean {
  let matchesDate = false;
  if (availability.type === 'single' || availability.type === 'multiple') {
    matchesDate = availability.dates_local.includes(eventDateLocal);
  } else if (availability.type === 'range') {
    const from = availability.start_date_local ?? '';
    const to = availability.end_date_local ?? from;
    matchesDate = Boolean(from && eventDateLocal >= from && eventDateLocal <= to);
  } else if (availability.type === 'recurring') {
    const from = availability.start_date_local;
    const to = availability.end_date_local;
    const weekday = getWeekdayLocal(eventDateLocal);
    const weekdayMatch = Boolean(availability.weekdays?.includes(weekday));
    const afterStart = !from || eventDateLocal >= from;
    const beforeEnd = !to || eventDateLocal <= to;
    matchesDate = weekdayMatch && afterStart && beforeEnd;
  }

  if (!matchesDate) return false;
  if (availability.is_full_day) return true;

  const blockStart = localSantiagoToUtcIso(
    eventDateLocal,
    availability.start_time_local ?? '00:00'
  );
  const blockEnd = localSantiagoToUtcIso(
    eventDateLocal,
    availability.end_time_local ?? '23:59'
  );
  return doUtcIntervalsOverlap(intervalStartUtc, intervalEndUtc, blockStart, blockEnd);
}

function getEffectiveAssignmentBounds(
  assignment: Assignment,
  eventMinistries: EventMinistry[],
  eventDateLocal: string
): { startUtc: string; endUtc: string } {
  let earliestStart = Date.parse(assignment.arrival_at_utc || assignment.starts_at_utc);
  const em = eventMinistries.find(
    (x) => x.event_id === assignment.event_id && x.ministry_id === assignment.ministry_id
  );
  if (em?.rehearsal_at_utc) {
    // Considerar ensayo si ocurre el mismo día inmediatamente vinculado al servicio
    const rehearsalDate = em.rehearsal_time_local ? eventDateLocal : null;
    if (rehearsalDate) {
      const rehMs = Date.parse(em.rehearsal_at_utc);
      if (rehMs < earliestStart && earliestStart - rehMs <= 6 * 3600 * 1000) {
        earliestStart = rehMs;
      }
    }
  }
  if (em?.preparation_at_utc) {
    const prepMs = Date.parse(em.preparation_at_utc);
    if (prepMs < earliestStart && earliestStart - prepMs <= 6 * 3600 * 1000) {
      earliestStart = prepMs;
    }
  }
  return {
    startUtc: new Date(earliestStart).toISOString(),
    endUtc: assignment.ends_at_utc,
  };
}

export function validateAssignmentCandidate(
  input: CandidateValidationInput
): ConflictValidationResult {
  const reasons: string[] = [];
  const conflictCodes: ConflictValidationResult['conflictCodes'] = [];
  const compatibleSimultaneousWith: string[] = [];

  if (input.event.status === 'cancelled') {
    return {
      valid: false,
      reasons: ['El evento fue cancelado.'],
      conflictCodes: ['EVENT_CANCELLED'],
    };
  }

  const profile = input.profiles.find((p) => p.id === input.candidateProfileId);
  if (!profile || profile.account_status !== 'active') {
    reasons.push('La cuenta no está activa y validada.');
    conflictCodes.push('USER_INACTIVE');
  }

  const isMember = input.ministryMemberships.some(
    (m) =>
      m.ministry_id === input.ministryId &&
      m.profile_id === input.candidateProfileId &&
      m.status === 'active'
  );
  if (!isMember) {
    reasons.push('No pertenece a este ministerio.');
    conflictCodes.push('NOT_MINISTRY_MEMBER');
  }

  const hasRole = input.userServiceRoles.some(
    (r) =>
      r.profile_id === input.candidateProfileId &&
      r.ministry_id === input.ministryId &&
      r.service_role_id === input.serviceRoleId &&
      r.enabled
  );
  if (!hasRole) {
    reasons.push('No está habilitado para esta función.');
    conflictCodes.push('ROLE_NOT_ENABLED');
  }

  // Indisponibilidad transversal a todos los ministerios (sin revelar motivos privados)
  const userAvailabilities = input.availabilities.filter(
    (a) => a.profile_id === input.candidateProfileId
  );
  const blockedByAvailability = userAvailabilities.some((a) =>
    doesAvailabilityBlockInterval(
      a,
      input.event.date_local,
      input.arrivalAtUtc,
      input.endsAtUtc
    )
  );
  if (blockedByAvailability) {
    reasons.push('Registró indisponibilidad para este horario.');
    conflictCodes.push('UNAVAILABLE');
  }

  // Verificar solapamiento real entre TODOS los ministerios (incluyendo borradores vigentes y turnos publicados)
  const activeAssignments = input.assignments.filter(
    (a) =>
      a.id !== input.ignoreAssignmentId &&
      a.profile_id === input.candidateProfileId &&
      a.confirmation_status !== 'rejected' &&
      a.confirmation_status !== 'cancelled'
  );

  for (const existing of activeAssignments) {
    const existingEvent = input.events.find((e) => e.id === existing.event_id);
    if (!existingEvent || existingEvent.status === 'cancelled') continue;

    const bounds = getEffectiveAssignmentBounds(
      existing,
      input.eventMinistries,
      existingEvent.date_local
    );

    if (
      doUtcIntervalsOverlap(
        input.arrivalAtUtc,
        input.endsAtUtc,
        bounds.startUtc,
        bounds.endUtc
      )
    ) {
      const otherRole = input.serviceRoles.find((r) => r.id === existing.service_role_id);
      const otherMinistry = input.ministries.find((m) => m.id === existing.ministry_id);

      const compatible = isRolePairAuthorized(
        input.serviceRoleId,
        existing.service_role_id,
        input.roleCompatibilities
      );

      if (compatible) {
        compatibleSimultaneousWith.push(
          `${otherRole?.name ?? 'Otra función'} (${otherMinistry?.name ?? 'Ministerio'})`
        );
      } else {
        reasons.push(
          `Solapamiento con ${otherRole?.name ?? 'otra función'} en ${otherMinistry?.name ?? 'otro ministerio'} (${existing.arrival_time_local}–${existing.end_time_local}).`
        );
        if (!conflictCodes.includes('TIME_OVERLAP_INCOMPATIBLE')) {
          conflictCodes.push('TIME_OVERLAP_INCOMPATIBLE');
        }
      }
    }
  }

  return {
    valid: reasons.length === 0,
    reasons,
    conflictCodes,
    compatibleSimultaneousWith:
      compatibleSimultaneousWith.length > 0 ? compatibleSimultaneousWith : undefined,
  };
}
