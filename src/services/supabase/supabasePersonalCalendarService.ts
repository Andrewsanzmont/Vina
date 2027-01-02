import { MAIN_ORGANIZATION_ID } from '../../lib/env';
import { getSupabaseClient } from '../../lib/supabaseClient';
import type { SupabaseMyCalendarRow, UUID } from '../../types/domain';
import { addDaysLocal, getTodayLocalSantiago, utcIsoToLocalSantiago } from '../../utils/datetime';
import type { SupabaseCalendarExportItem } from '../../utils/exportUtils';

export const MAX_BULK_ASSIGNMENT_RESPONSES = 200;

export interface PersonalCalendarBatchItemInput {
  assignmentId: UUID;
  version: number;
  accepted: boolean;
}

export function isStaleAssignmentVersionError(rawMessage: string): boolean {
  const lower = rawMessage.toLowerCase();
  return (
    lower.includes('version') ||
    lower.includes('versión') ||
    lower.includes('stale') ||
    lower.includes('actualiz') ||
    lower.includes('modificad') ||
    lower.includes('conflict') ||
    lower.includes('concurrent') ||
    lower.includes('no longer pending') ||
    lower.includes('ya no está pendiente') ||
    lower.includes('already responded')
  );
}

export function translateSupabaseServiceError(rawMessage: string): string {
  const lower = rawMessage.toLowerCase();

  if (
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('timeout') ||
    lower.includes('aborted')
  ) {
    return 'No se pudo conectar con Supabase. Verifica tu conexión a internet e intenta nuevamente.';
  }

  if (
    lower.includes('permission denied') ||
    lower.includes('row-level security') ||
    lower.includes('not authorized') ||
    lower.includes('unauthorized') ||
    lower.includes('forbidden') ||
    lower.includes('42501')
  ) {
    return 'No tienes permisos suficientes en Supabase para realizar esta acción.';
  }

  if (isStaleAssignmentVersionError(rawMessage)) {
    return 'Este turno cambió desde la última vez que lo cargaste (versión desactualizada). Actualizamos tus turnos para mostrarte la versión vigente.';
  }

  if (
    lower.includes('p_responses') ||
    (lower.includes('200') && (lower.includes('batch') || lower.includes('lote') || lower.includes('respuest')))
  ) {
    return 'Solo puedes responder entre 1 y 200 turnos en un mismo envío.';
  }

  if (
    lower.includes('borrador') ||
    lower.includes('draft') ||
    lower.includes('incompatible') ||
    lower.includes('conflicto') ||
    lower.includes('conflict') ||
    lower.includes('indisponib') ||
    lower.includes('unavailab')
  ) {
    return rawMessage;
  }

  return rawMessage;
}

// La RPC exige dos fechas y admite una diferencia de hasta 731 días.
export function calendarRange(start?: string | null, end?: string | null) {
  const today = getTodayLocalSantiago();
  const from = start || (end ? addDaysLocal(end, -365) : addDaysLocal(today, -365));
  const to = end || addDaysLocal(start || today, 365);
  return { from, to };
}

export function buildGetMyCalendarRpcParams(input: {
  organizationId?: UUID;
  startDate?: string | null;
  endDate?: string | null;
  includeInactive?: boolean;
}) {
  const { from, to } = calendarRange(input.startDate, input.endDate);
  if (from > to || to > addDaysLocal(from, 731)) {
    throw new Error('Revisa el período. La fecha final debe estar entre el inicio y 731 días después.');
  }
  return {
    p_organization_id: input.organizationId ?? MAIN_ORGANIZATION_ID,
    p_start_date: from,
    p_end_date: to,
    p_include_inactive: input.includeInactive ?? false,
  };
}

export function buildRespondAssignmentRpcParams(input: {
  assignmentId: UUID;
  version: number;
  accepted: boolean;
}) {
  if (!Number.isInteger(input.version) || input.version < 1) {
    throw new Error('La versión del turno debe provenir de la consulta actual en Supabase.');
  }
  return {
    p_assignment_id: input.assignmentId,
    p_version: input.version,
    p_accepted: input.accepted,
  };
}

export function buildRespondAssignmentsRpcParams(
  responses: PersonalCalendarBatchItemInput[]
) {
  if (responses.length < 1 || responses.length > MAX_BULK_ASSIGNMENT_RESPONSES) {
    throw new Error(
      `Debes seleccionar entre 1 y ${MAX_BULK_ASSIGNMENT_RESPONSES} turnos para responder en lote.`
    );
  }
  return {
    p_responses: responses.map((item) => {
      if (!Number.isInteger(item.version) || item.version < 1) {
        throw new Error(
          'Uno de los turnos seleccionados no tiene una versión válida. Actualiza la lista.'
        );
      }
      return {
        assignment_id: item.assignmentId,
        version: item.version,
        accepted: item.accepted,
      };
    }),
  };
}

export function formatPersonalCalendarLocalTimes(row: SupabaseMyCalendarRow): {
  dateLocal: string;
  arrivalTimeLocal: string;
  startTimeLocal: string;
  endTimeLocal: string;
  arrivalAtUtc: string;
} {
  const effectiveArrivalUtc = row.arrival_at ?? row.starts_at;
  const startLocal = utcIsoToLocalSantiago(row.starts_at);
  const endLocal = utcIsoToLocalSantiago(row.ends_at);
  const arrivalLocal = utcIsoToLocalSantiago(effectiveArrivalUtc);

  return {
    dateLocal: row.event_date || startLocal.dateLocal,
    arrivalTimeLocal: arrivalLocal.timeLocal,
    startTimeLocal: startLocal.timeLocal,
    endTimeLocal: endLocal.timeLocal,
    arrivalAtUtc: effectiveArrivalUtc,
  };
}

export function toSupabaseCalendarExportItem(
  row: SupabaseMyCalendarRow
): SupabaseCalendarExportItem {
  const local = formatPersonalCalendarLocalTimes(row);
  return {
    assignmentId: row.assignment_id,
    eventName: row.event_name,
    ministryName: row.ministry_name,
    roleName: row.role_name,
    location: row.location,
    arrivalAtUtc: local.arrivalAtUtc,
    startsAtUtc: row.starts_at,
    endsAtUtc: row.ends_at,
    arrivalTimeLocal: local.arrivalTimeLocal,
    startTimeLocal: local.startTimeLocal,
    endTimeLocal: local.endTimeLocal,
  };
}

export async function fetchSupabaseMyCalendar(input?: {
  organizationId?: UUID;
  startDate?: string | null;
  endDate?: string | null;
  includeInactive?: boolean;
}): Promise<SupabaseMyCalendarRow[]> {
  const client = getSupabaseClient();
  const params = buildGetMyCalendarRpcParams(input ?? {});
  const { data, error } = await client.rpc('vc_get_my_calendar', params);
  if (error) {
    throw new Error(translateSupabaseServiceError(error.message));
  }
  return ((data ?? []) as SupabaseMyCalendarRow[]).sort((a, b) =>
    a.starts_at.localeCompare(b.starts_at)
  );
}

export async function respondSupabaseAssignment(input: {
  assignmentId: UUID;
  version: number;
  accepted: boolean;
}): Promise<unknown> {
  const client = getSupabaseClient();
  const params = buildRespondAssignmentRpcParams(input);
  const { data, error } = await client.rpc('vc_respond_assignment', params);
  if (error) {
    throw new Error(translateSupabaseServiceError(error.message));
  }
  return data;
}

export async function respondSupabaseAssignmentsBatch(
  responses: PersonalCalendarBatchItemInput[]
): Promise<unknown> {
  const client = getSupabaseClient();
  const params = buildRespondAssignmentsRpcParams(responses);
  const { data, error } = await client.rpc('vc_respond_assignments', params);
  if (error) {
    throw new Error(translateSupabaseServiceError(error.message));
  }
  return data;
}
