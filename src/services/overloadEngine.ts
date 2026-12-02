import { differenceInCalendarDays, parseISO } from 'date-fns';
import type {
  Assignment,
  Event,
  OrganizationSettings,
  UUID,
} from '../types/domain';
import { formatDateShortEs, getMonthKey } from '../utils/datetime';

export interface OverloadAssessment {
  profileId: UUID;
  monthlyShiftsCount: number;
  consecutiveWeeksCount: number;
  lastServiceLabel: string | null;
  warnings: string[];
  hasWarning: boolean;
}

function getIsoWeekKey(dateLocal: string): string {
  // Normaliza al domingo/lunes de la semana para contar semanas distintas de servicio
  const d = parseISO(`${dateLocal}T12:00:00Z`);
  const day = d.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(d.getTime() + diffToMonday * 86400 * 1000);
  return monday.toISOString().slice(0, 10);
}

/**
 * Evalúa sobrecarga de un servidor considerando TODOS los ministerios.
 * - Las advertencias NO bloquean asignaciones.
 * - Servir en ambas reuniones del mismo domingo NO genera advertencia por sí mismo,
 *   pero ambos turnos se contabilizan en las estadísticas mensuales.
 */
export function assessServerOverload(params: {
  profileId: UUID;
  targetEvent: Event;
  assignments: Assignment[];
  events: Event[];
  settings: OrganizationSettings;
  ignoreAssignmentId?: UUID;
}): OverloadAssessment {
  const { profileId, targetEvent, assignments, events, settings, ignoreAssignmentId } = params;
  const targetMonth = getMonthKey(targetEvent.date_local);

  const validAssignments = assignments.filter(
    (a) =>
      a.id !== ignoreAssignmentId &&
      a.profile_id === profileId &&
      a.confirmation_status !== 'rejected' &&
      a.confirmation_status !== 'cancelled'
  );

  const eventMap = new Map(events.map((e) => [e.id, e]));
  const activeDates: string[] = [];
  let monthlyShiftsCount = 0;

  for (const a of validAssignments) {
    const ev = eventMap.get(a.event_id);
    if (!ev || ev.status === 'cancelled') continue;
    activeDates.push(ev.date_local);
    if (getMonthKey(ev.date_local) === targetMonth) {
      monthlyShiftsCount += 1;
    }
  }

  // Contabilizar el turno que se está evaluando (si no estaba ya contado en la misma reunión)
  const projectedMonthly = monthlyShiftsCount + 1;

  // Calcular semanas consecutivas incluyendo la semana del targetEvent
  const weekSet = new Set<string>(activeDates.map(getIsoWeekKey));
  const targetWeek = getIsoWeekKey(targetEvent.date_local);
  weekSet.add(targetWeek);
  const sortedWeeks = Array.from(weekSet).sort();

  let consecutiveWeeksCount = 1;
  const targetIdx = sortedWeeks.indexOf(targetWeek);
  if (targetIdx !== -1) {
    let left = targetIdx;
    while (
      left > 0 &&
      differenceInCalendarDays(
        parseISO(`${sortedWeeks[left]}T12:00:00Z`),
        parseISO(`${sortedWeeks[left - 1]}T12:00:00Z`)
      ) === 7
    ) {
      consecutiveWeeksCount += 1;
      left -= 1;
    }
    let right = targetIdx;
    while (
      right < sortedWeeks.length - 1 &&
      differenceInCalendarDays(
        parseISO(`${sortedWeeks[right + 1]}T12:00:00Z`),
        parseISO(`${sortedWeeks[right]}T12:00:00Z`)
      ) === 7
    ) {
      consecutiveWeeksCount += 1;
      right += 1;
    }
  }

  // Último servicio previo a la fecha objetivo
  const pastDates = activeDates
    .filter((d) => d < targetEvent.date_local)
    .sort((a, b) => b.localeCompare(a));
  const lastServiceLabel = pastDates[0] ? formatDateShortEs(pastDates[0]) : null;

  const warnings: string[] = [];
  if (projectedMonthly > settings.overload_max_monthly_shifts) {
    warnings.push(
      `Alta frecuencia: alcanzaría ${projectedMonthly} turnos en el mes (límite sugerido: ${settings.overload_max_monthly_shifts}).`
    );
  }
  if (consecutiveWeeksCount > settings.overload_max_consecutive_weeks) {
    warnings.push(
      `Carga consecutiva: ${consecutiveWeeksCount} semanas seguidas sirviendo (límite sugerido: ${settings.overload_max_consecutive_weeks}).`
    );
  }

  return {
    profileId,
    monthlyShiftsCount,
    consecutiveWeeksCount,
    lastServiceLabel,
    warnings,
    hasWarning: warnings.length > 0,
  };
}
