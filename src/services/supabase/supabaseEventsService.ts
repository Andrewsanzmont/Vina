import { MAIN_ORGANIZATION_ID } from '../../lib/env';
import { getSupabaseClient } from '../../lib/supabaseClient';
import type {
  SupabaseEventMinistryRow,
  SupabaseEventRequirementRow,
  SupabaseEventRow,
  SupabaseEventSeriesRow,
  SupabaseMinistryRow,
  SupabasePlanningRevisionRow,
  SupabaseProfileRow,
  SupabasePublicAssignmentRow,
  SupabasePublishedAssignmentStatus,
  SupabaseRecurringFrequency,
  SupabaseRecurringScope,
  SupabaseServiceRoleRow,
  SupabaseTeamRow,
  UUID,
} from '../../types/domain';
import {
  addMinutesLocal,
  localSantiagoToUtcIso,
  utcIsoToLocalSantiago,
} from '../../utils/datetime';

export const MAX_RECURRING_SPAN_DAYS = 731;

export const PUBLIC_ASSIGNMENT_VISIBLE_STATUSES: SupabasePublishedAssignmentStatus[] = [
  'pending',
  'confirmed',
  'replacement_requested',
];

export const EVENT_TYPE_PRESETS = [
  'Reunión dominical',
  'Ensayo',
  'Reunión especial',
  'Conferencia',
  'Vigilia',
  'Capacitación',
] as const;

export const EVENT_SELECT_COLUMNS =
  'id, organization_id, series_id, recurrence_key, name, event_type, description, location, instructions, starts_at, ends_at, arrival_at, rehearsal_starts_at, rehearsal_ends_at, status, created_by, created_at, updated_at';

export const EVENT_SERIES_SELECT_COLUMNS =
  'id, organization_id, name, description, start_date, end_date, timezone, recurrence_rule, meeting_times, exceptions, duration_minutes, location, instructions, status, created_by, created_at, updated_at';

export const EVENT_MINISTRY_SELECT_COLUMNS =
  'id, organization_id, event_id, ministry_id, arrival_at, preparation_starts_at, rehearsal_starts_at, rehearsal_ends_at, instructions, status, created_at, updated_at';

export const PLANNING_REVISION_SELECT_COLUMNS =
  'id, organization_id, event_id, ministry_id, version, status, publication_batch_id, created_by, published_by, published_at, created_at, updated_at';

// Importante: nunca usar select('*') ni consultar la columna privada `notes` en assignments.
export const PUBLIC_ASSIGNMENT_SELECT_COLUMNS =
  'id, logical_assignment_id, planning_revision_id, event_requirement_id, event_id, ministry_id, service_role_id, user_id, slot_number, arrival_at, starts_at, ends_at, status, version, assigned_by, published_at, confirmed_at, responded_at, created_at, updated_at';

export interface SupabaseEventsBundle {
  events: SupabaseEventRow[];
  eventSeries: SupabaseEventSeriesRow[];
  eventMinistries: SupabaseEventMinistryRow[];
  publishedRevisions: SupabasePlanningRevisionRow[];
  publishedAssignments: SupabasePublicAssignmentRow[];
}

export interface SupabaseEventDetailBundle {
  event: SupabaseEventRow | null;
  series: SupabaseEventSeriesRow | null;
  eventMinistries: SupabaseEventMinistryRow[];
  publishedRevisions: SupabasePlanningRevisionRow[];
  publishedAssignments: SupabasePublicAssignmentRow[];
  eventRequirements: SupabaseEventRequirementRow[];
  ministriesById: Record<UUID, SupabaseMinistryRow>;
  serviceRolesById: Record<UUID, SupabaseServiceRoleRow>;
  teamsById: Record<UUID, SupabaseTeamRow>;
  profilesById: Record<UUID, SupabaseProfileRow>;
}

export type RecurringUiFrequency = 'daily' | 'weekly' | 'biweekly' | 'monthly';

export interface RecurringPreviewInput {
  startDateLocal: string;
  endDateLocal: string;
  frequency: RecurringUiFrequency;
  interval: number;
  weekdays: number[];
  meetingTimesLocal: string[];
  durationMinutes: number;
  exceptionDatesLocal: string[];
}

export interface RecurringPreviewOccurrence {
  dateLocal: string;
  startTimeLocal: string;
  endTimeLocal: string;
  startsAtUtc: string;
  endsAtUtc: string;
}

export interface RecurringPreviewSummary {
  isValid: boolean;
  validationError: string | null;
  spanDays: number;
  rpcFrequency: SupabaseRecurringFrequency;
  rpcInterval: number;
  selectedDates: string[];
  excludedDatesUsed: string[];
  meetingTimes: string[];
  meetingTimesRpc: string[];
  totalDatesCount: number;
  totalMeetingsCount: number;
  firstOccurrence: RecurringPreviewOccurrence | null;
  lastOccurrence: RecurringPreviewOccurrence | null;
  occurrences: RecurringPreviewOccurrence[];
}

function parseYmdUtcNoon(ymd: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return dt;
}

function formatUtcNoonYmd(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDaysInUtcMonth(year: number, monthIndex0: number): number {
  return new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
}

export function normalizeTimeToHhMm(rawTime: string): string {
  const clean = rawTime.trim();
  if (/^\d{2}:\d{2}(:\d{2})?$/.test(clean)) {
    return clean.slice(0, 5);
  }
  return clean;
}

export function normalizeTimeToHhMmSs(rawTime: string): string {
  const hhmm = normalizeTimeToHhMm(rawTime);
  if (/^\d{2}:\d{2}$/.test(hhmm)) {
    return `${hhmm}:00`;
  }
  return rawTime.trim().slice(0, 8);
}

export function computeCalendarDaysSpan(startDateLocal: string, endDateLocal: string): number {
  const start = parseYmdUtcNoon(startDateLocal);
  const end = parseYmdUtcNoon(endDateLocal);
  if (!start || !end) return -1;
  return Math.round((end.getTime() - start.getTime()) / 86_400_000);
}

export function buildRecurringPreviewOccurrences(
  input: RecurringPreviewInput
): RecurringPreviewSummary {
  const rpcFrequency: SupabaseRecurringFrequency =
    input.frequency === 'biweekly' ? 'weekly' : input.frequency;
  const rpcInterval =
    input.frequency === 'biweekly' ? 2 : Math.max(1, Math.floor(input.interval || 1));

  const meetingTimes = Array.from(
    new Set(
      input.meetingTimesLocal
        .map(normalizeTimeToHhMm)
        .filter((t) => /^\d{2}:\d{2}$/.test(t))
    )
  ).sort();
  const meetingTimesRpc = meetingTimes.map(normalizeTimeToHhMmSs);

  const emptyBase: RecurringPreviewSummary = {
    isValid: false,
    validationError: null,
    spanDays: 0,
    rpcFrequency,
    rpcInterval,
    selectedDates: [],
    excludedDatesUsed: [],
    meetingTimes,
    meetingTimesRpc,
    totalDatesCount: 0,
    totalMeetingsCount: 0,
    firstOccurrence: null,
    lastOccurrence: null,
    occurrences: [],
  };

  const startDt = parseYmdUtcNoon(input.startDateLocal);
  const endDt = parseYmdUtcNoon(input.endDateLocal);
  if (!startDt || !endDt) {
    return {
      ...emptyBase,
      validationError: 'Selecciona fechas de inicio y término válidas.',
    };
  }

  if (input.startDateLocal > input.endDateLocal) {
    return {
      ...emptyBase,
      validationError: 'La fecha de término debe ser igual o posterior a la fecha de inicio.',
    };
  }

  const spanDays = computeCalendarDaysSpan(input.startDateLocal, input.endDateLocal);
  if (spanDays > MAX_RECURRING_SPAN_DAYS) {
    return {
      ...emptyBase,
      spanDays,
      validationError: `El rango máximo permitido por serie es de ${MAX_RECURRING_SPAN_DAYS} días (seleccionaste ${spanDays} días).`,
    };
  }

  if (meetingTimes.length === 0) {
    return {
      ...emptyBase,
      spanDays,
      validationError: 'Agrega al menos un horario de inicio (ej. 09:30).',
    };
  }

  if (!Number.isFinite(input.durationMinutes) || input.durationMinutes <= 0) {
    return {
      ...emptyBase,
      spanDays,
      validationError: 'La duración debe ser mayor a 0 minutos.',
    };
  }

  const exceptionsSet = new Set(
    input.exceptionDatesLocal.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
  );
  const excludedDatesUsed: string[] = [];
  const selectedDates: string[] = [];

  if (rpcFrequency === 'daily') {
    let cursorMs = startDt.getTime();
    const endMs = endDt.getTime();
    const stepMs = rpcInterval * 86_400_000;
    while (cursorMs <= endMs) {
      const ymd = formatUtcNoonYmd(new Date(cursorMs));
      if (exceptionsSet.has(ymd)) {
        excludedDatesUsed.push(ymd);
      } else {
        selectedDates.push(ymd);
      }
      cursorMs += stepMs;
    }
  } else if (rpcFrequency === 'weekly') {
    const activeWeekdays =
      input.weekdays.length > 0
        ? Array.from(new Set(input.weekdays.filter((w) => w >= 0 && w <= 6)))
        : [startDt.getUTCDay()];

    if (activeWeekdays.length === 0) {
      return {
        ...emptyBase,
        spanDays,
        validationError: 'Selecciona al menos un día de la semana.',
      };
    }

    // Anclar semanas al domingo de la semana inicial para soportar múltiples días semanales y quincenales/cada N semanas
    const startSundayMs = startDt.getTime() - startDt.getUTCDay() * 86_400_000;
    let cursorMs = startDt.getTime();
    const endMs = endDt.getTime();

    while (cursorMs <= endMs) {
      const cursorDt = new Date(cursorMs);
      const cursorSundayMs = cursorMs - cursorDt.getUTCDay() * 86_400_000;
      const weeksDiff = Math.round((cursorSundayMs - startSundayMs) / (7 * 86_400_000));
      if (weeksDiff % rpcInterval === 0 && activeWeekdays.includes(cursorDt.getUTCDay())) {
        const ymd = formatUtcNoonYmd(cursorDt);
        if (exceptionsSet.has(ymd)) {
          excludedDatesUsed.push(ymd);
        } else {
          selectedDates.push(ymd);
        }
      }
      cursorMs += 86_400_000;
    }
  } else {
    // Mensual: conserva el día del mes inicial y omite meses donde ese día no existe (ej. 31 en febrero/abril)
    const startYear = startDt.getUTCFullYear();
    const startMonth0 = startDt.getUTCMonth();
    const targetDay = startDt.getUTCDate();

    let step = 0;
    while (true) {
      const totalMonths = startYear * 12 + startMonth0 + step * rpcInterval;
      const year = Math.floor(totalMonths / 12);
      const month0 = totalMonths % 12;
      const daysInMonth = getDaysInUtcMonth(year, month0);

      // Revisar primero si el mes completo ya superó endDt
      const firstOfMonth = new Date(Date.UTC(year, month0, 1, 12, 0, 0));
      if (firstOfMonth.getTime() > endDt.getTime()) {
        break;
      }

      if (targetDay <= daysInMonth) {
        const candidate = new Date(Date.UTC(year, month0, targetDay, 12, 0, 0));
        if (candidate.getTime() > endDt.getTime()) {
          break;
        }
        if (candidate.getTime() >= startDt.getTime()) {
          const ymd = formatUtcNoonYmd(candidate);
          if (exceptionsSet.has(ymd)) {
            excludedDatesUsed.push(ymd);
          } else {
            selectedDates.push(ymd);
          }
        }
      }

      step += 1;
      if (step > 120) break;
    }
  }

  const occurrences: RecurringPreviewOccurrence[] = [];
  for (const dateLocal of selectedDates) {
    for (const startTimeLocal of meetingTimes) {
      const startsAtUtc = localSantiagoToUtcIso(dateLocal, startTimeLocal);
      const end = addMinutesLocal(dateLocal, startTimeLocal, input.durationMinutes);
      occurrences.push({
        dateLocal,
        startTimeLocal,
        endTimeLocal: end.timeLocal,
        startsAtUtc,
        endsAtUtc: end.utcIso,
      });
    }
  }

  return {
    isValid: occurrences.length > 0,
    validationError:
      occurrences.length === 0
        ? 'No hay fechas válidas en el rango seleccionado después de aplicar días y excepciones.'
        : null,
    spanDays,
    rpcFrequency,
    rpcInterval,
    selectedDates,
    excludedDatesUsed,
    meetingTimes,
    meetingTimesRpc,
    totalDatesCount: selectedDates.length,
    totalMeetingsCount: occurrences.length,
    firstOccurrence: occurrences[0] ?? null,
    lastOccurrence: occurrences[occurrences.length - 1] ?? null,
    occurrences,
  };
}

export function translateSupabaseEventError(rawMessage: string): string {
  const lower = rawMessage.toLowerCase();
  if (
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('fetch') ||
    lower.includes('timeout') ||
    lower.includes('aborted')
  ) {
    return 'Error de conexión con Supabase al procesar la solicitud. Verifica si el registro se creó antes de volver a intentarlo.';
  }
  if (
    lower.includes('permission denied') ||
    lower.includes('row-level security') ||
    lower.includes('not authorized') ||
    lower.includes('unauthorized') ||
    lower.includes('forbidden') ||
    lower.includes('organization_admin') ||
    lower.includes('42501')
  ) {
    return 'No tienes permisos suficientes de administrador general en Supabase para realizar esta acción.';
  }
  if (lower.includes('731') || lower.includes('rango') || lower.includes('max') && lower.includes('day')) {
    return `El rango máximo permitido para una serie recurrente es de ${MAX_RECURRING_SPAN_DAYS} días.`;
  }
  if (
    lower.includes('pasad') ||
    lower.includes('past') ||
    lower.includes('already started') ||
    lower.includes('ya comenzó') ||
    lower.includes('en curso')
  ) {
    return 'No es posible modificar ni cancelar reuniones que ya comenzaron o pertenecen al pasado.';
  }
  if (
    lower.includes('duplicate') ||
    lower.includes('already exists') ||
    lower.includes('unique constraint') ||
    lower.includes('23505')
  ) {
    return 'Ya existe una serie o reunión equivalente registrada en Supabase.';
  }
  if (
    lower.includes('ends_at') ||
    lower.includes('starts_at') ||
    lower.includes('duration') ||
    lower.includes('arrival') ||
    lower.includes('rehearsal')
  ) {
    return 'Revisa los horarios ingresados: la hora de término debe ser posterior al inicio y los horarios previos coherentes.';
  }
  if (lower.includes('not found') || lower.includes('no encontrad')) {
    return 'La reunión solicitada no existe o no pertenece a la organización.';
  }
  return rawMessage;
}

export function isProbablyNetworkError(err: unknown): boolean {
  const message =
    err instanceof Error ? err.message.toLowerCase() : String(err ?? '').toLowerCase();
  return (
    message.includes('failed to fetch') ||
    message.includes('network') ||
    message.includes('timeout') ||
    message.includes('aborted') ||
    message.includes('error de conexión')
  );
}

export function formatSupabaseEventLocalTimes(ev: Pick<SupabaseEventRow, 'starts_at' | 'ends_at' | 'arrival_at' | 'rehearsal_starts_at' | 'rehearsal_ends_at'>) {
  const start = utcIsoToLocalSantiago(ev.starts_at);
  const end = utcIsoToLocalSantiago(ev.ends_at);
  const arrival = ev.arrival_at ? utcIsoToLocalSantiago(ev.arrival_at) : null;
  const rehearsalStart = ev.rehearsal_starts_at
    ? utcIsoToLocalSantiago(ev.rehearsal_starts_at)
    : null;
  const rehearsalEnd = ev.rehearsal_ends_at
    ? utcIsoToLocalSantiago(ev.rehearsal_ends_at)
    : null;

  return {
    dateLocal: start.dateLocal,
    startTimeLocal: start.timeLocal,
    endTimeLocal: end.timeLocal,
    endDateLocal: end.dateLocal,
    arrivalTimeLocal: arrival?.timeLocal ?? null,
    rehearsalStartTimeLocal: rehearsalStart?.timeLocal ?? null,
    rehearsalEndTimeLocal: rehearsalEnd?.timeLocal ?? null,
  };
}

export function buildCreateEventRpcParams(input: {
  organizationId?: UUID;
  name: string;
  startsAtIso: string;
  endsAtIso: string;
  eventType?: string | null;
  description?: string | null;
  location?: string | null;
  instructions?: string | null;
  arrivalAtIso?: string | null;
  rehearsalStartsAtIso?: string | null;
  rehearsalEndsAtIso?: string | null;
  ministryIds: UUID[];
}) {
  return {
    p_organization_id: input.organizationId ?? MAIN_ORGANIZATION_ID,
    p_name: input.name.trim(),
    p_starts_at: input.startsAtIso,
    p_ends_at: input.endsAtIso,
    p_event_type: input.eventType?.trim() ? input.eventType.trim() : null,
    p_description: input.description?.trim() ? input.description.trim() : null,
    p_location: input.location?.trim() ? input.location.trim() : null,
    p_instructions: input.instructions?.trim() ? input.instructions.trim() : null,
    p_arrival_at: input.arrivalAtIso ?? null,
    p_rehearsal_starts_at: input.rehearsalStartsAtIso ?? null,
    p_rehearsal_ends_at: input.rehearsalEndsAtIso ?? null,
    p_ministry_ids: input.ministryIds,
  };
}

export function buildCreateRecurringEventsRpcParams(input: {
  organizationId?: UUID;
  seriesId: UUID;
  name: string;
  startDateLocal: string;
  endDateLocal: string;
  meetingTimesLocal: string[];
  frequency: SupabaseRecurringFrequency;
  interval: number;
  weekdays: number[];
  durationMinutes: number;
  ministryIds: UUID[];
  exceptionDatesLocal: string[];
  location?: string | null;
  description?: string | null;
  instructions?: string | null;
  eventType?: string | null;
  arrivalMinutes?: number | null;
}) {
  const timesRpc = Array.from(
    new Set(input.meetingTimesLocal.map(normalizeTimeToHhMmSs))
  ).sort();

  return {
    p_organization_id: input.organizationId ?? MAIN_ORGANIZATION_ID,
    p_series_id: input.seriesId,
    p_name: input.name.trim(),
    p_start_date: input.startDateLocal,
    p_end_date: input.endDateLocal,
    p_meeting_times: timesRpc,
    p_frequency: input.frequency,
    p_interval: Math.max(1, Math.floor(input.interval)),
    p_weekdays: input.frequency === 'weekly' ? input.weekdays : null,
    p_duration_minutes: Math.floor(input.durationMinutes),
    p_ministry_ids: input.ministryIds,
    p_exception_dates: input.exceptionDatesLocal,
    p_location: input.location?.trim() ? input.location.trim() : null,
    p_description: input.description?.trim() ? input.description.trim() : null,
    p_instructions: input.instructions?.trim() ? input.instructions.trim() : null,
    p_event_type: input.eventType?.trim() ? input.eventType.trim() : null,
    p_arrival_minutes:
      typeof input.arrivalMinutes === 'number' && Number.isFinite(input.arrivalMinutes)
        ? Math.max(0, Math.floor(input.arrivalMinutes))
        : null,
  };
}

export function buildUpdateEventRpcParams(input: {
  eventId: UUID;
  name: string;
  startsAtIso: string;
  endsAtIso: string;
  eventType?: string | null;
  description?: string | null;
  location?: string | null;
  instructions?: string | null;
  arrivalAtIso?: string | null;
  rehearsalStartsAtIso?: string | null;
  rehearsalEndsAtIso?: string | null;
}) {
  return {
    p_event_id: input.eventId,
    p_name: input.name.trim(),
    p_starts_at: input.startsAtIso,
    p_ends_at: input.endsAtIso,
    p_event_type: input.eventType?.trim() ? input.eventType.trim() : null,
    p_description: input.description?.trim() ? input.description.trim() : null,
    p_location: input.location?.trim() ? input.location.trim() : null,
    p_instructions: input.instructions?.trim() ? input.instructions.trim() : null,
    p_arrival_at: input.arrivalAtIso ?? null,
    p_rehearsal_starts_at: input.rehearsalStartsAtIso ?? null,
    p_rehearsal_ends_at: input.rehearsalEndsAtIso ?? null,
  };
}

export function buildManageRecurringEventsRpcParams(input: {
  eventId: UUID;
  scope: SupabaseRecurringScope;
  action: 'edit' | 'cancel';
  sameSlot: boolean;
  shiftMinutes?: number | null;
  newDurationMinutes?: number | null;
  newName?: string | null;
  newLocation?: string | null;
  newInstructions?: string | null;
}) {
  return {
    p_event_id: input.eventId,
    p_scope: input.scope,
    p_action: input.action,
    p_same_slot: input.sameSlot,
    p_shift_minutes:
      typeof input.shiftMinutes === 'number' && Number.isFinite(input.shiftMinutes)
        ? Math.trunc(input.shiftMinutes)
        : null,
    p_new_duration_minutes:
      typeof input.newDurationMinutes === 'number' && Number.isFinite(input.newDurationMinutes)
        ? Math.trunc(input.newDurationMinutes)
        : null,
    p_new_name: input.newName?.trim() ? input.newName.trim() : null,
    p_new_location: input.newLocation?.trim() ? input.newLocation.trim() : null,
    p_new_instructions: input.newInstructions?.trim() ? input.newInstructions.trim() : null,
  };
}

async function fetchPublishedAssignmentsForRevisions(
  revisionIds: UUID[]
): Promise<SupabasePublicAssignmentRow[]> {
  if (revisionIds.length === 0) return [];
  const client = getSupabaseClient();
  const chunks: UUID[][] = [];
  for (let i = 0; i < revisionIds.length; i += 100) {
    chunks.push(revisionIds.slice(i, i + 100));
  }

  const results = await Promise.all(
    chunks.map(async (chunk) => {
      const { data, error } = await client
        .from('assignments')
        .select(PUBLIC_ASSIGNMENT_SELECT_COLUMNS)
        .in('planning_revision_id', chunk)
        .in('status', PUBLIC_ASSIGNMENT_VISIBLE_STATUSES);

      if (error) {
        throw new Error(translateSupabaseEventError(error.message));
      }
      return (data ?? []) as SupabasePublicAssignmentRow[];
    })
  );

  return results.flat();
}

export async function fetchSupabaseEventsBundle(
  organizationId: UUID = MAIN_ORGANIZATION_ID
): Promise<SupabaseEventsBundle> {
  const client = getSupabaseClient();

  const [eventsRes, seriesRes, eventMinistriesRes, revisionsRes] = await Promise.all([
    client
      .from('events')
      .select(EVENT_SELECT_COLUMNS)
      .eq('organization_id', organizationId)
      .order('starts_at', { ascending: true }),
    client
      .from('event_series')
      .select(EVENT_SERIES_SELECT_COLUMNS)
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: false }),
    client
      .from('event_ministries')
      .select(EVENT_MINISTRY_SELECT_COLUMNS)
      .eq('organization_id', organizationId)
      .eq('status', 'active'),
    client
      .from('planning_revisions')
      .select(PLANNING_REVISION_SELECT_COLUMNS)
      .eq('organization_id', organizationId)
      .eq('status', 'published'),
  ]);

  if (eventsRes.error) {
    throw new Error(translateSupabaseEventError(eventsRes.error.message));
  }
  if (seriesRes.error) {
    throw new Error(translateSupabaseEventError(seriesRes.error.message));
  }
  if (eventMinistriesRes.error) {
    throw new Error(translateSupabaseEventError(eventMinistriesRes.error.message));
  }
  if (revisionsRes.error) {
    throw new Error(translateSupabaseEventError(revisionsRes.error.message));
  }

  const publishedRevisions = (revisionsRes.data ?? []) as SupabasePlanningRevisionRow[];
  const publishedAssignments = await fetchPublishedAssignmentsForRevisions(
    publishedRevisions.map((r) => r.id)
  );

  return {
    events: (eventsRes.data ?? []) as SupabaseEventRow[],
    eventSeries: (seriesRes.data ?? []) as SupabaseEventSeriesRow[],
    eventMinistries: (eventMinistriesRes.data ?? []) as SupabaseEventMinistryRow[],
    publishedRevisions,
    publishedAssignments,
  };
}

export async function fetchSupabaseEventDetail(
  eventId: UUID,
  organizationId: UUID = MAIN_ORGANIZATION_ID
): Promise<SupabaseEventDetailBundle> {
  const client = getSupabaseClient();

  const [eventRes, eventMinistriesRes, revisionsRes, requirementsRes, ministriesRes, rolesRes, teamsRes] =
    await Promise.all([
      client
        .from('events')
        .select(EVENT_SELECT_COLUMNS)
        .eq('id', eventId)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      client
        .from('event_ministries')
        .select(EVENT_MINISTRY_SELECT_COLUMNS)
        .eq('event_id', eventId)
        .eq('organization_id', organizationId)
        .eq('status', 'active'),
      client
        .from('planning_revisions')
        .select(PLANNING_REVISION_SELECT_COLUMNS)
        .eq('event_id', eventId)
        .eq('organization_id', organizationId)
        .eq('status', 'published'),
      client
        .from('event_requirements')
        .select(
          'id, planning_revision_id, event_id, ministry_id, service_role_id, team_id, required_count, arrival_at, starts_at, ends_at, instructions, created_at, updated_at'
        )
        .eq('event_id', eventId),
      client
        .from('ministries')
        .select('id, organization_id, name, description, icon, color, status, created_at, updated_at')
        .eq('organization_id', organizationId),
      client
        .from('service_roles')
        .select('id, ministry_id, area_id, name, description, status, created_at'),
      client
        .from('teams')
        .select('id, ministry_id, area_id, name, description, status, created_at'),
    ]);

  if (eventRes.error) {
    throw new Error(translateSupabaseEventError(eventRes.error.message));
  }
  const event = (eventRes.data as SupabaseEventRow | null) ?? null;

  if (!event) {
    return {
      event: null,
      series: null,
      eventMinistries: [],
      publishedRevisions: [],
      publishedAssignments: [],
      eventRequirements: [],
      ministriesById: {},
      serviceRolesById: {},
      teamsById: {},
      profilesById: {},
    };
  }

  if (eventMinistriesRes.error) {
    throw new Error(translateSupabaseEventError(eventMinistriesRes.error.message));
  }
  if (revisionsRes.error) {
    throw new Error(translateSupabaseEventError(revisionsRes.error.message));
  }
  if (requirementsRes.error) {
    throw new Error(translateSupabaseEventError(requirementsRes.error.message));
  }
  if (ministriesRes.error) {
    throw new Error(translateSupabaseEventError(ministriesRes.error.message));
  }
  if (rolesRes.error) {
    throw new Error(translateSupabaseEventError(rolesRes.error.message));
  }
  if (teamsRes.error) {
    throw new Error(translateSupabaseEventError(teamsRes.error.message));
  }

  let series: SupabaseEventSeriesRow | null = null;
  if (event.series_id) {
    const seriesRes = await client
      .from('event_series')
      .select(EVENT_SERIES_SELECT_COLUMNS)
      .eq('id', event.series_id)
      .maybeSingle();
    if (!seriesRes.error && seriesRes.data) {
      series = seriesRes.data as SupabaseEventSeriesRow;
    }
  }

  const publishedRevisions = (revisionsRes.data ?? []) as SupabasePlanningRevisionRow[];
  const publishedAssignments = await fetchPublishedAssignmentsForRevisions(
    publishedRevisions.map((r) => r.id)
  );

  const assignedUserIds = Array.from(
    new Set(
      publishedAssignments
        .map((a) => a.user_id)
        .filter((uid): uid is UUID => Boolean(uid))
    )
  );

  const profilesById: Record<UUID, SupabaseProfileRow> = {};
  if (assignedUserIds.length > 0) {
    const { data: profData, error: profError } = await client
      .from('profiles')
      .select('id, full_name, avatar_url, created_at, updated_at')
      .in('id', assignedUserIds);
    if (profError) {
      throw new Error(translateSupabaseEventError(profError.message));
    }
    for (const p of (profData ?? []) as SupabaseProfileRow[]) {
      profilesById[p.id] = p;
    }
  }

  const ministriesById: Record<UUID, SupabaseMinistryRow> = {};
  for (const m of (ministriesRes.data ?? []) as SupabaseMinistryRow[]) {
    ministriesById[m.id] = m;
  }

  const serviceRolesById: Record<UUID, SupabaseServiceRoleRow> = {};
  for (const r of (rolesRes.data ?? []) as SupabaseServiceRoleRow[]) {
    if (ministriesById[r.ministry_id]) {
      serviceRolesById[r.id] = r;
    }
  }

  const teamsById: Record<UUID, SupabaseTeamRow> = {};
  for (const t of (teamsRes.data ?? []) as SupabaseTeamRow[]) {
    if (ministriesById[t.ministry_id]) {
      teamsById[t.id] = t;
    }
  }

  const publishedRevisionIds = new Set(publishedRevisions.map((r) => r.id));
  const publishedRequirements = ((requirementsRes.data ?? []) as SupabaseEventRequirementRow[]).filter(
    (req) => publishedRevisionIds.has(req.planning_revision_id)
  );

  return {
    event,
    series,
    eventMinistries: (eventMinistriesRes.data ?? []) as SupabaseEventMinistryRow[],
    publishedRevisions,
    publishedAssignments,
    eventRequirements: publishedRequirements,
    ministriesById,
    serviceRolesById,
    teamsById,
    profilesById,
  };
}

export async function checkRecurringSeriesExists(seriesId: UUID): Promise<{
  exists: boolean;
  seriesName: string | null;
  eventsCount: number;
}> {
  const client = getSupabaseClient();
  const [seriesRes, eventsRes] = await Promise.all([
    client.from('event_series').select('id, name').eq('id', seriesId).maybeSingle(),
    client
      .from('events')
      .select('id', { count: 'exact', head: true })
      .eq('series_id', seriesId),
  ]);

  if (seriesRes.error && eventsRes.error) {
    throw new Error(translateSupabaseEventError(seriesRes.error.message));
  }

  const eventsCount = eventsRes.count ?? 0;
  const seriesData = seriesRes.data as { id: UUID; name: string } | null;
  return {
    exists: Boolean(seriesData) || eventsCount > 0,
    seriesName: seriesData?.name ?? null,
    eventsCount,
  };
}

export async function createSupabaseEventViaRpc(
  input: Parameters<typeof buildCreateEventRpcParams>[0]
): Promise<UUID> {
  const client = getSupabaseClient();
  const params = buildCreateEventRpcParams(input);
  const { data, error } = await client.rpc('vc_create_event', params);
  if (error) {
    throw new Error(translateSupabaseEventError(error.message));
  }
  return data as UUID;
}

export async function createSupabaseRecurringEventsViaRpc(
  input: Parameters<typeof buildCreateRecurringEventsRpcParams>[0]
): Promise<number> {
  const client = getSupabaseClient();
  const params = buildCreateRecurringEventsRpcParams(input);
  const { data, error } = await client.rpc('vc_create_recurring_events', params);
  if (error) {
    throw new Error(translateSupabaseEventError(error.message));
  }
  return typeof data === 'number' ? data : Number(data ?? 0);
}

export async function updateSupabaseEventViaRpc(
  input: Parameters<typeof buildUpdateEventRpcParams>[0]
): Promise<void> {
  const client = getSupabaseClient();
  const params = buildUpdateEventRpcParams(input);
  const { error } = await client.rpc('vc_update_event', params);
  if (error) {
    throw new Error(translateSupabaseEventError(error.message));
  }
}

export async function manageSupabaseRecurringEventsViaRpc(
  input: Parameters<typeof buildManageRecurringEventsRpcParams>[0]
): Promise<unknown> {
  const client = getSupabaseClient();
  const params = buildManageRecurringEventsRpcParams(input);
  const { data, error } = await client.rpc('vc_manage_recurring_events', params);
  if (error) {
    throw new Error(translateSupabaseEventError(error.message));
  }
  return data;
}

export async function cancelSupabaseEventViaRpc(eventId: UUID): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc('vc_cancel_event', {
    p_event_id: eventId,
  });
  if (error) {
    throw new Error(translateSupabaseEventError(error.message));
  }
}
