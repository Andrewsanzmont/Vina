import { MAIN_ORGANIZATION_ID } from '../../lib/env';
import { getSupabaseClient } from '../../lib/supabaseClient';
import type {
  SupabaseAvailabilityRow,
  SupabaseMyCalendarRow,
  SupabaseOrganizationSettings,
  SupabaseRecurringAvailabilityResult,
  UUID,
} from '../../types/domain';
import {
  addDaysLocal,
  doUtcIntervalsOverlap,
  localSantiagoToUtcIso,
  utcIsoToLocalSantiago,
} from '../../utils/datetime';
import { translateSupabaseServiceError } from './supabasePersonalCalendarService';

export const MAX_AVAILABILITY_RECURRING_SPAN_DAYS = 731;
export const DEFAULT_AVAILABILITY_DEADLINE_DAY = 25;

export const AVAILABILITY_SELECT_COLUMNS =
  'id, organization_id, user_id, starts_at, ends_at, all_day, timezone, is_recurring, recurrence_rule, recurrence_until, recurrence_group_id, recurrence_pattern, status, created_at, updated_at';

export const ORGANIZATION_SETTINGS_SELECT_COLUMNS = 'id, settings';

export function buildFullDayUtcBoundsSantiago(
  startDateLocal: string,
  endDateLocal: string
): { startsAtUtc: string; endsAtUtc: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDateLocal) || !/^\d{4}-\d{2}-\d{2}$/.test(endDateLocal)) {
    throw new Error('Las fechas de ausencia deben tener formato YYYY-MM-DD.');
  }
  if (startDateLocal > endDateLocal) {
    throw new Error('La fecha de término debe ser igual o posterior a la fecha de inicio.');
  }
  const startsAtUtc = localSantiagoToUtcIso(startDateLocal, '00:00');
  // Límite superior exclusivo: medianoche local del día siguiente al último día bloqueado
  const dayAfterEndLocal = addDaysLocal(endDateLocal, 1);
  const endsAtUtc = localSantiagoToUtcIso(dayAfterEndLocal, '00:00');
  return { startsAtUtc, endsAtUtc };
}

export function buildPartialDayUtcBoundsSantiago(
  startDateLocal: string,
  endDateLocal: string,
  startTimeLocal: string,
  endTimeLocal: string
): { startsAtUtc: string; endsAtUtc: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDateLocal) || !/^\d{4}-\d{2}-\d{2}$/.test(endDateLocal)) {
    throw new Error('Las fechas de ausencia deben tener formato YYYY-MM-DD.');
  }
  if (startDateLocal > endDateLocal) {
    throw new Error('La fecha de término debe ser igual o posterior a la fecha de inicio.');
  }
  const startsAtUtc = localSantiagoToUtcIso(startDateLocal, startTimeLocal);
  const endsAtUtc = localSantiagoToUtcIso(endDateLocal, endTimeLocal);
  if (Date.parse(startsAtUtc) >= Date.parse(endsAtUtc)) {
    throw new Error('La hora de término debe ser posterior a la hora de inicio.');
  }
  return { startsAtUtc, endsAtUtc };
}

export function buildLocalTimestampNoOffset(
  dateLocal: string,
  timeLocal: string,
  seconds = '00'
): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateLocal)) {
    throw new Error('La fecha local debe tener formato YYYY-MM-DD.');
  }
  const clean = timeLocal.trim().slice(0, 5);
  if (!/^\d{2}:\d{2}$/.test(clean)) {
    throw new Error('La hora local debe tener formato HH:mm.');
  }
  return `${dateLocal}T${clean}:${seconds}`;
}

export function buildSaveAvailabilityRpcParams(input: {
  organizationId?: UUID;
  startsAtUtc: string;
  endsAtUtc: string;
  allDay: boolean;
  availabilityId?: UUID | null;
}) {
  if (Date.parse(input.startsAtUtc) >= Date.parse(input.endsAtUtc)) {
    throw new Error('El inicio de la ausencia debe ser anterior al término.');
  }
  return {
    p_organization_id: input.organizationId ?? MAIN_ORGANIZATION_ID,
    p_starts_at: input.startsAtUtc,
    p_ends_at: input.endsAtUtc,
    p_all_day: input.allDay,
    p_availability_id: input.availabilityId ?? null,
  };
}

export function buildCancelAvailabilityRpcParams(availabilityId: UUID) {
  return {
    p_availability_id: availabilityId,
  };
}

export function buildSaveRecurringAvailabilityRpcParams(input: {
  organizationId?: UUID;
  startDateLocal: string;
  untilDateLocal: string;
  weekdays: number[];
  interval: number;
  allDay: boolean;
  startTimeLocal?: string;
  endTimeLocal?: string;
  groupId?: UUID | null;
}) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(input.startDateLocal) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(input.untilDateLocal)
  ) {
    throw new Error('Las fechas de inicio y término deben tener formato YYYY-MM-DD.');
  }
  if (input.startDateLocal > input.untilDateLocal) {
    throw new Error('La fecha límite de repetición debe ser igual o posterior a la fecha de inicio.');
  }

  const startMs = Date.parse(`${input.startDateLocal}T12:00:00Z`);
  const untilMs = Date.parse(`${input.untilDateLocal}T12:00:00Z`);
  const spanDays = Math.round((untilMs - startMs) / 86_400_000) + 1;
  if (spanDays > MAX_AVAILABILITY_RECURRING_SPAN_DAYS) {
    throw new Error(
      `La indisponibilidad recurrente no puede superar los ${MAX_AVAILABILITY_RECURRING_SPAN_DAYS} días (2 años).`
    );
  }

  const normalizedWeekdays = Array.from(new Set(input.weekdays))
    .filter((w) => Number.isInteger(w) && w >= 0 && w <= 6)
    .sort((a, b) => a - b);
  if (normalizedWeekdays.length === 0) {
    throw new Error('Selecciona al menos un día de la semana para la recurrencia.');
  }

  const normalizedInterval = Math.trunc(input.interval);
  if (normalizedInterval < 1 || normalizedInterval > 52) {
    throw new Error('El intervalo en semanas debe estar entre 1 y 52.');
  }

  const startTime = input.allDay ? '00:00' : input.startTimeLocal ?? '00:00';
  const endTime = input.allDay ? '23:59' : input.endTimeLocal ?? '23:59';
  if (!input.allDay && startTime >= endTime) {
    throw new Error('La hora de término debe ser posterior a la hora de inicio.');
  }

  const localStart = buildLocalTimestampNoOffset(input.startDateLocal, startTime, '00');
  const localEnd = buildLocalTimestampNoOffset(
    input.startDateLocal,
    endTime,
    input.allDay ? '59' : '00'
  );

  return {
    p_organization_id: input.organizationId ?? MAIN_ORGANIZATION_ID,
    p_local_start: localStart,
    p_local_end: localEnd,
    p_until: input.untilDateLocal,
    p_weekdays: normalizedWeekdays,
    p_interval: normalizedInterval,
    p_all_day: input.allDay,
    p_group_id: input.groupId ?? null,
  };
}

export function buildCancelRecurringAvailabilityRpcParams(groupId: UUID) {
  return {
    p_group_id: groupId,
  };
}

export interface SupabaseRecurringAvailabilityGroup {
  groupId: UUID;
  pattern: string | null;
  recurrenceRule: string | null;
  recurrenceUntil: string | null;
  allDay: boolean;
  startTimeLocal: string;
  endTimeLocal: string;
  occurrences: SupabaseAvailabilityRow[];
  futureOccurrencesCount: number;
  hasFutureOccurrences: boolean;
  isFullyPast: boolean;
  nextOccurrence: SupabaseAvailabilityRow | null;
}

export interface GroupedSupabaseAvailabilities {
  individualRows: SupabaseAvailabilityRow[];
  recurringGroups: SupabaseRecurringAvailabilityGroup[];
}

/**
 * Agrupa las filas activas de `availability` respetando la regla de negocio:
 * las ocurrencias materializadas pueden venir con `is_recurring = false` pero
 * comparten `recurrence_group_id` y `recurrence_pattern`.
 */
export function groupSupabaseAvailabilities(
  rows: SupabaseAvailabilityRow[],
  nowIso = new Date().toISOString()
): GroupedSupabaseAvailabilities {
  const activeRows = rows
    .filter((r) => r.status === 'active')
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));

  const individualRows: SupabaseAvailabilityRow[] = [];
  const groupsMap = new Map<UUID, SupabaseAvailabilityRow[]>();

  for (const row of activeRows) {
    if (row.recurrence_group_id) {
      const existing = groupsMap.get(row.recurrence_group_id) ?? [];
      existing.push(row);
      groupsMap.set(row.recurrence_group_id, existing);
    } else {
      individualRows.push(row);
    }
  }

  const nowMs = Date.parse(nowIso);
  const recurringGroups: SupabaseRecurringAvailabilityGroup[] = [];

  for (const [groupId, occs] of groupsMap.entries()) {
    const sorted = [...occs].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    const sample = sorted[0];
    const futureOccurrences = sorted.filter((o) => Date.parse(o.ends_at) > nowMs);
    const localStart = utcIsoToLocalSantiago(sample.starts_at);
    const localEnd = utcIsoToLocalSantiago(sample.ends_at);

    recurringGroups.push({
      groupId,
      pattern: sample.recurrence_pattern ?? null,
      recurrenceRule: sample.recurrence_rule ?? null,
      recurrenceUntil: sample.recurrence_until ?? null,
      allDay: sample.all_day,
      startTimeLocal: sample.all_day ? '00:00' : localStart.timeLocal,
      endTimeLocal: sample.all_day ? '23:59' : localEnd.timeLocal,
      occurrences: sorted,
      futureOccurrencesCount: futureOccurrences.length,
      hasFutureOccurrences: futureOccurrences.length > 0,
      isFullyPast: futureOccurrences.length === 0,
      nextOccurrence: futureOccurrences[0] ?? sorted[sorted.length - 1] ?? null,
    });
  }

  recurringGroups.sort((a, b) => {
    const aTime = a.nextOccurrence?.starts_at ?? '';
    const bTime = b.nextOccurrence?.starts_at ?? '';
    return aTime.localeCompare(bTime);
  });

  return {
    individualRows,
    recurringGroups,
  };
}

export function isSupabaseAvailabilityPast(
  row: SupabaseAvailabilityRow,
  nowIso = new Date().toISOString()
): boolean {
  return Date.parse(row.ends_at) <= Date.parse(nowIso);
}

export function formatAvailabilityRowRangeEs(row: SupabaseAvailabilityRow): {
  startDateLocal: string;
  endDateDisplayLocal: string;
  startTimeLocal: string;
  endTimeLocal: string;
} {
  const startLocal = utcIsoToLocalSantiago(row.starts_at);
  const endLocal = utcIsoToLocalSantiago(row.ends_at);

  if (row.all_day) {
    // Como los límites de día completo se guardan con fin exclusivo a las 00:00 del día posterior,
    // restamos 1 día cuando ends_at cae exactamente a las 00:00 de un día posterior.
    const endDateDisplayLocal =
      endLocal.timeLocal === '00:00' && endLocal.dateLocal > startLocal.dateLocal
        ? addDaysLocal(endLocal.dateLocal, -1)
        : endLocal.dateLocal;
    return {
      startDateLocal: startLocal.dateLocal,
      endDateDisplayLocal,
      startTimeLocal: '00:00',
      endTimeLocal: '23:59',
    };
  }

  return {
    startDateLocal: startLocal.dateLocal,
    endDateDisplayLocal: endLocal.dateLocal,
    startTimeLocal: startLocal.timeLocal,
    endTimeLocal: endLocal.timeLocal,
  };
}

export function doSupabaseAvailabilityAndShiftOverlap(
  availability: SupabaseAvailabilityRow,
  shift: Pick<SupabaseMyCalendarRow, 'arrival_at' | 'starts_at' | 'ends_at'>
): boolean {
  if (availability.status !== 'active') return false;
  const shiftStart = shift.arrival_at ?? shift.starts_at;
  return doUtcIntervalsOverlap(
    availability.starts_at,
    availability.ends_at,
    shiftStart,
    shift.ends_at
  );
}

export async function fetchSupabaseOwnAvailabilities(input: {
  organizationId?: UUID;
  userId: UUID;
}): Promise<SupabaseAvailabilityRow[]> {
  const client = getSupabaseClient();
  const orgId = input.organizationId ?? MAIN_ORGANIZATION_ID;
  const { data, error } = await client
    .from('availability')
    .select(AVAILABILITY_SELECT_COLUMNS)
    .eq('organization_id', orgId)
    .eq('user_id', input.userId)
    .eq('status', 'active')
    .order('starts_at', { ascending: true });

  if (error) {
    throw new Error(translateSupabaseServiceError(error.message));
  }
  return (data ?? []) as SupabaseAvailabilityRow[];
}

export async function fetchSupabaseOrganizationSettings(
  organizationId = MAIN_ORGANIZATION_ID
): Promise<SupabaseOrganizationSettings> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('organizations')
    .select(ORGANIZATION_SETTINGS_SELECT_COLUMNS)
    .eq('id', organizationId)
    .maybeSingle();

  if (error) {
    throw new Error(translateSupabaseServiceError(error.message));
  }

  const rawSettings = (data as { settings?: SupabaseOrganizationSettings | null } | null)
    ?.settings;
  const deadline = Number(rawSettings?.availability_deadline_day);
  const monthly = Number(rawSettings?.monthly_turn_warning);
  const consecutive = Number(rawSettings?.consecutive_weeks_warning);
  const reminder = Number(rawSettings?.reminder_hours);
  return {
    ...(rawSettings ?? {}),
    availability_deadline_day:
      Number.isInteger(deadline) && deadline >= 1 && deadline <= 31
        ? deadline
        : DEFAULT_AVAILABILITY_DEADLINE_DAY,
    monthly_turn_warning:
      Number.isInteger(monthly) && monthly >= 1 && monthly <= 100 ? monthly : 6,
    consecutive_weeks_warning:
      Number.isInteger(consecutive) && consecutive >= 1 && consecutive <= 52 ? consecutive : 3,
    reminder_hours: Number.isFinite(reminder) && reminder > 0 ? reminder : 48,
    warn_double_meeting:
      typeof rawSettings?.warn_double_meeting === 'boolean'
        ? rawSettings.warn_double_meeting
        : false,
  };
}

export async function saveSupabaseAvailability(input: {
  organizationId?: UUID;
  startsAtUtc: string;
  endsAtUtc: string;
  allDay: boolean;
  availabilityId?: UUID | null;
}): Promise<unknown> {
  const client = getSupabaseClient();
  const params = buildSaveAvailabilityRpcParams(input);
  const { data, error } = await client.rpc('vc_save_availability', params);
  if (error) {
    throw new Error(translateSupabaseServiceError(error.message));
  }
  return data;
}

export async function cancelSupabaseAvailability(availabilityId: UUID): Promise<unknown> {
  const client = getSupabaseClient();
  const params = buildCancelAvailabilityRpcParams(availabilityId);
  const { data, error } = await client.rpc('vc_cancel_availability', params);
  if (error) {
    throw new Error(translateSupabaseServiceError(error.message));
  }
  return data;
}

export async function saveSupabaseRecurringAvailability(input: {
  organizationId?: UUID;
  startDateLocal: string;
  untilDateLocal: string;
  weekdays: number[];
  interval: number;
  allDay: boolean;
  startTimeLocal?: string;
  endTimeLocal?: string;
  groupId?: UUID | null;
}): Promise<SupabaseRecurringAvailabilityResult> {
  const client = getSupabaseClient();
  const params = buildSaveRecurringAvailabilityRpcParams(input);
  const { data, error } = await client.rpc('vc_save_recurring_availability', params);
  if (error) {
    throw new Error(translateSupabaseServiceError(error.message));
  }
  return data as SupabaseRecurringAvailabilityResult;
}

export async function cancelSupabaseRecurringAvailability(groupId: UUID): Promise<unknown> {
  const client = getSupabaseClient();
  const params = buildCancelRecurringAvailabilityRpcParams(groupId);
  const { data, error } = await client.rpc('vc_cancel_recurring_availability', params);
  if (error) {
    throw new Error(translateSupabaseServiceError(error.message));
  }
  return data;
}
