import { format, addMinutes, parseISO, subHours } from 'date-fns';
import { es } from 'date-fns/locale';
import { fromZonedTime, toZonedTime } from 'date-fns-tz';

export const CHURCH_TIMEZONE = 'America/Santiago';

/**
 * Convierte una fecha local (YYYY-MM-DD) y hora local (HH:mm) en America/Santiago
 * a un instante absoluto UTC ISO (compatible con timestamptz en PostgreSQL),
 * respetando automáticamente los cambios de horario de verano e invierno en Chile.
 */
export function localSantiagoToUtcIso(dateLocal: string, timeLocal: string): string {
  const cleanTime = timeLocal.trim();
  const normalizedTime = cleanTime.length === 5 ? `${cleanTime}:00` : cleanTime.slice(0, 8);
  const isoLocal = `${dateLocal}T${normalizedTime}`;
  const utcDate = fromZonedTime(isoLocal, CHURCH_TIMEZONE);
  return utcDate.toISOString();
}

/**
 * Dada una hora local HH:mm y una cantidad de minutos a sumar/restar, retorna HH:mm
 * manteniendo la aritmética en horario local de Chile.
 */
export function addMinutesLocal(
  dateLocal: string,
  timeLocal: string,
  minutes: number
): { dateLocal: string; timeLocal: string; utcIso: string } {
  const startUtc = parseISO(localSantiagoToUtcIso(dateLocal, timeLocal));
  const endUtc = addMinutes(startUtc, minutes);
  const zonedEnd = toZonedTime(endUtc, CHURCH_TIMEZONE);
  return {
    dateLocal: format(zonedEnd, 'yyyy-MM-dd'),
    timeLocal: format(zonedEnd, 'HH:mm'),
    utcIso: endUtc.toISOString(),
  };
}

/**
 * Calcula la fecha/hora UTC del recordatorio 48 horas antes de la hora de llegada.
 */
export function computeReminderUtcIso(arrivalUtcIso: string, hoursBefore = 48): string {
  const arrival = parseISO(arrivalUtcIso);
  return subHours(arrival, hoursBefore).toISOString();
}

/**
 * Convierte un instante UTC ISO a su representación local en America/Santiago.
 */
export function utcIsoToLocalSantiago(utcIso: string): {
  dateLocal: string;
  timeLocal: string;
  weekday: number;
} {
  const zoned = toZonedTime(parseISO(utcIso), CHURCH_TIMEZONE);
  return {
    dateLocal: format(zoned, 'yyyy-MM-dd'),
    timeLocal: format(zoned, 'HH:mm'),
    weekday: zoned.getDay(),
  };
}

/**
 * Formatea YYYY-MM-DD en español de Chile (ej: "Domingo 6 de diciembre").
 */
export function formatDateLongEs(dateLocal: string): string {
  const zoned = toZonedTime(parseISO(localSantiagoToUtcIso(dateLocal, '12:00')), CHURCH_TIMEZONE);
  const raw = format(zoned, "EEEE d 'de' MMMM", { locale: es });
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/**
 * Formatea YYYY-MM-DD corto (ej: "Dom 6 dic").
 */
export function formatDateShortEs(dateLocal: string): string {
  const zoned = toZonedTime(parseISO(localSantiagoToUtcIso(dateLocal, '12:00')), CHURCH_TIMEZONE);
  const raw = format(zoned, 'EEE d MMM', { locale: es }).replace(/\./g, '');
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/**
 * Obtiene el día de la semana (0=Domingo ... 6=Sábado) para YYYY-MM-DD en America/Santiago.
 */
export function getWeekdayLocal(dateLocal: string): number {
  const zoned = toZonedTime(parseISO(localSantiagoToUtcIso(dateLocal, '12:00')), CHURCH_TIMEZONE);
  return zoned.getDay();
}

/**
 * Determina si dos intervalos [aStartUtc, aEndUtc) y [bStartUtc, bEndUtc) se solapan.
 * Los intervalos consecutivos (ej. término 11:15 e inicio 11:15 o 11:30) NO se solapan.
 */
export function doUtcIntervalsOverlap(
  aStartUtc: string,
  aEndUtc: string,
  bStartUtc: string,
  bEndUtc: string
): boolean {
  const aStart = Date.parse(aStartUtc);
  const aEnd = Date.parse(aEndUtc);
  const bStart = Date.parse(bStartUtc);
  const bEnd = Date.parse(bEndUtc);
  return aStart < bEnd && bStart < aEnd;
}

export function getMonthKey(dateLocal: string): string {
  return dateLocal.slice(0, 7); // YYYY-MM
}

export function getTodayLocalSantiago(): string {
  const zoned = toZonedTime(new Date(), CHURCH_TIMEZONE);
  return format(zoned, 'yyyy-MM-dd');
}

export function addDaysLocal(dateLocal: string, days: number): string {
  const [y, m, d] = dateLocal.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0));
  return format(toZonedTime(dt, CHURCH_TIMEZONE), 'yyyy-MM-dd');
}
