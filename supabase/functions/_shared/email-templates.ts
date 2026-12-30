import type {
  ClaimedEmailJob,
  EmailTemplateKind,
  RenderedEmailContent,
  TestEmailTemplateChoice,
} from './email-types.ts';

export const SANTIAGO_TIMEZONE = 'America/Santiago';

export const DEFAULT_TEST_EMAIL_FROM = 'Viña Connect <onboarding@resend.dev>';

export const INSTITUTIONAL_LOGO_URL = 'https://vinaconnect.cl/pwa-192x192.png';

export const INSTITUTIONAL_PRIMARY_COLOR = '#DC8541';

export type AllowedActionRoute =
  | '/mis-turnos'
  | '/mi-calendario'
  | '/reemplazos'
  | '/calendario'
  | '/planificacion'
  | `/planificacion/${string}`;

export type AllowedAppRoute =
  | AllowedActionRoute
  | '/'
  | '/perfil#preferencias'
  | '/privacidad'
  | '/terminos';

const STRICT_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PLANIFICACION_UUID_PATH_REGEX =
  /^\/planificacion\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

const ALLOWED_ACTION_ROUTES = new Set<string>([
  '/mis-turnos',
  '/mi-calendario',
  '/reemplazos',
  '/calendario',
  '/planificacion',
]);

const ALLOWED_APP_ROUTES = new Set<string>([
  ...ALLOWED_ACTION_ROUTES,
  '/',
  '/perfil#preferencias',
  '/privacidad',
  '/terminos',
]);

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && STRICT_UUID_REGEX.test(value.trim());
}

export const TEST_EMAIL_TEMPLATE_CHOICES: readonly TestEmailTemplateChoice[] = [
  'assignment',
  'planning_published',
  'reminder',
  'assignment_updated',
  'reconfirmation_required',
  'assignment_cancelled',
  'replacement_requested',
  'replacement_approved',
  'replacement_rejected',
  'replacement_assigned',
  'assignment_rejected',
  'generic',
] as const;

/**
 * Escapa estrictamente caracteres especiales HTML para evitar inyección en plantillas.
 */
export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/\//g, '&#x2F;');
}

/**
 * Escapa atributos href para URLs HTTPS ya validadas por buildSafeAppLink,
 * conservando las barras "/" legibles para compatibilidad con clientes de correo.
 */
function escapeHrefAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!normalized) return true;
  if (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '0.0.0.0' ||
    normalized === '::1' ||
    normalized.endsWith('.localhost') ||
    normalized.endsWith('.local')
  ) {
    return true;
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(normalized)) {
    return true;
  }
  return false;
}

/**
 * Valida que APP_PUBLIC_URL sea una URL HTTPS pública válida (nunca localhost ni http).
 */
export function validateAppPublicUrl(rawUrl: string | undefined | null): {
  valid: boolean;
  normalizedUrl: string | null;
  error: string | null;
} {
  const trimmed = rawUrl?.trim() ?? '';
  if (!trimmed) {
    return {
      valid: false,
      normalizedUrl: null,
      error: 'APP_PUBLIC_URL no está configurada.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      normalizedUrl: null,
      error: 'APP_PUBLIC_URL no tiene un formato de URL válido.',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      normalizedUrl: null,
      error: 'APP_PUBLIC_URL debe utilizar protocolo HTTPS.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      normalizedUrl: null,
      error: 'APP_PUBLIC_URL no debe incluir credenciales embebidas.',
    };
  }

  if (isPrivateOrLocalHostname(parsed.hostname)) {
    return {
      valid: false,
      normalizedUrl: null,
      error: 'APP_PUBLIC_URL no puede apuntar a localhost ni direcciones privadas.',
    };
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, '');
  return {
    valid: true,
    normalizedUrl: `${parsed.origin}${normalizedPath}`,
    error: null,
  };
}

/**
 * Construye enlaces internos seguros únicamente hacia rutas verificadas de Viña Connect.
 */
export function buildSafeAppLink(
  appPublicUrl: string,
  targetPath: AllowedAppRoute
): string {
  const validation = validateAppPublicUrl(appPublicUrl);
  if (!validation.valid || !validation.normalizedUrl) {
    throw new Error(validation.error ?? 'APP_PUBLIC_URL inválida.');
  }
  if (
    !ALLOWED_APP_ROUTES.has(targetPath) &&
    !PLANIFICACION_UUID_PATH_REGEX.test(targetPath)
  ) {
    throw new Error(`Ruta interna no autorizada para correos: ${targetPath}`);
  }
  return `${validation.normalizedUrl}${targetPath}`;
}

export function formatSantiagoDate(isoOrDate: unknown): string | null {
  if (typeof isoOrDate !== 'string' || !isoOrDate.trim()) return null;
  const date = new Date(isoOrDate.trim());
  if (Number.isNaN(date.getTime())) return null;
  const formatted = new Intl.DateTimeFormat('es-CL', {
    timeZone: SANTIAGO_TIMEZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function formatSantiagoTime(isoOrDate: unknown): string | null {
  if (typeof isoOrDate !== 'string' || !isoOrDate.trim()) return null;
  const date = new Date(isoOrDate.trim());
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('es-CL', {
    timeZone: SANTIAGO_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function getSantiagoDateParts(date: Date): {
  year: number;
  month: number;
  day: number;
  weekday: number;
  hour: number;
  minute: number;
} {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: SANTIAGO_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }

  const weekdayIndex: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  const rawHour = Number(map.hour);
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    weekday: weekdayIndex[map.weekday] ?? 0,
    hour: rawHour === 24 ? 0 : rawHour,
    minute: Number(map.minute),
  };
}

/**
 * Calcula un instante UTC exacto correspondiente a una hora local de America/Santiago
 * (respetando cambios de horario verano/invierno de Chile sin librerías externas).
 */
function santiagoLocalToUtcDate(
  year: number,
  month: number,
  day: number,
  hourLocal: number,
  minuteLocal: number
): Date {
  const targetAsUtcMs = Date.UTC(year, month - 1, day, hourLocal, minuteLocal, 0, 0);
  let guessMs = targetAsUtcMs;
  for (let i = 0; i < 3; i++) {
    const p = getSantiagoDateParts(new Date(guessMs));
    const currentAsUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, 0, 0);
    const diffMs = targetAsUtcMs - currentAsUtcMs;
    if (diffMs === 0) break;
    guessMs += diffMs;
  }
  return new Date(guessMs);
}

/**
 * Obtiene la próxima ocurrencia de un día de semana específico en horario America/Santiago.
 * Garantiza coherencia entre el nombre de la reunión (ej. dominical) y la fecha generada.
 */
export function getNextWeekdayInSantiago(
  targetWeekday: number,
  minDaysAhead: number,
  hourLocal: number,
  minuteLocal: number,
  baseDate: Date = new Date()
): Date {
  const safeWeekday = ((Math.trunc(targetWeekday) % 7) + 7) % 7;
  const baseParts = getSantiagoDateParts(baseDate);
  const candidateDayUtc = new Date(
    Date.UTC(baseParts.year, baseParts.month - 1, baseParts.day + Math.max(0, Math.trunc(minDaysAhead)))
  );
  const currentWeekday = candidateDayUtc.getUTCDay();
  const deltaDays = (safeWeekday - currentWeekday + 7) % 7;
  candidateDayUtc.setUTCDate(candidateDayUtc.getUTCDate() + deltaDays);

  return santiagoLocalToUtcDate(
    candidateDayUtc.getUTCFullYear(),
    candidateDayUtc.getUTCMonth() + 1,
    candidateDayUtc.getUTCDate(),
    hourLocal,
    minuteLocal
  );
}

function readStringField(
  payload: Record<string, unknown>,
  keys: string[]
): string | null {
  for (const key of keys) {
    const val = payload[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return null;
}

function readBooleanField(
  payload: Record<string, unknown>,
  keys: string[]
): boolean {
  for (const key of keys) {
    if (payload[key] === true) return true;
  }
  return false;
}

interface ParsedCalendarDate {
  day: number;
  month: number;
  monthName: string;
  year: number;
}

function parseCalendarDateInSantiago(raw: unknown): ParsedCalendarDate | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const trimmed = raw.trim();
  const dateOnlyMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  let date: Date;
  let tz: string = SANTIAGO_TIMEZONE;

  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
    if (
      Number.isNaN(date.getTime()) ||
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      return null;
    }
    tz = 'UTC';
  } else {
    date = new Date(trimmed);
    if (Number.isNaN(date.getTime())) return null;
  }

  const parts = new Intl.DateTimeFormat('es-CL', {
    timeZone: tz,
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }

  const day = Number(map.day);
  const year = Number(map.year);
  const monthName = (map.month ?? '').toLowerCase();
  const monthIndex = Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      month: 'numeric',
    }).format(date)
  );

  if (!Number.isFinite(day) || !Number.isFinite(year) || !monthName) {
    return null;
  }

  return { day, month: monthIndex, monthName, year };
}

export function formatPublicationPeriod(
  periodStartRaw: unknown,
  periodEndRaw: unknown
): { sentenceFragment: string; labelValue: string } | null {
  const start = parseCalendarDateInSantiago(periodStartRaw);
  const end = parseCalendarDateInSantiago(periodEndRaw);

  if (start && end) {
    if (
      start.year === end.year &&
      start.month === end.month &&
      start.day === end.day
    ) {
      const single = `${start.day} de ${start.monthName} de ${start.year}`;
      return {
        sentenceFragment: `para el ${single}`,
        labelValue: single,
      };
    }

    if (start.year === end.year && start.month === end.month) {
      return {
        sentenceFragment: `para el período comprendido entre el ${start.day} y el ${end.day} de ${end.monthName} de ${end.year}`,
        labelValue: `${start.day} al ${end.day} de ${end.monthName} de ${end.year}`,
      };
    }

    if (start.year === end.year) {
      return {
        sentenceFragment: `para el período comprendido entre el ${start.day} de ${start.monthName} y el ${end.day} de ${end.monthName} de ${end.year}`,
        labelValue: `${start.day} de ${start.monthName} al ${end.day} de ${end.monthName} de ${end.year}`,
      };
    }

    return {
      sentenceFragment: `para el período comprendido entre el ${start.day} de ${start.monthName} de ${start.year} y el ${end.day} de ${end.monthName} de ${end.year}`,
      labelValue: `${start.day} de ${start.monthName} de ${start.year} al ${end.day} de ${end.monthName} de ${end.year}`,
    };
  }

  if (start) {
    const single = `${start.day} de ${start.monthName} de ${start.year}`;
    return {
      sentenceFragment: `a partir del ${single}`,
      labelValue: `Desde el ${single}`,
    };
  }

  if (end) {
    const single = `${end.day} de ${end.monthName} de ${end.year}`;
    return {
      sentenceFragment: `hasta el ${single}`,
      labelValue: `Hasta el ${single}`,
    };
  }

  return null;
}

interface ExtractedPayloadFields {
  recipientName: string | null;
  serverName: string | null;
  eventId: string | null;
  eventName: string | null;
  ministryName: string | null;
  subareaName: string | null;
  roleName: string | null;
  teamName: string | null;
  location: string | null;
  dateFormatted: string | null;
  arrivalTime: string | null;
  startsTime: string | null;
  endsTime: string | null;
  periodSentence: string | null;
  periodLabel: string | null;
  messageBody: string | null;
  resolutionStatus: string | null;
  actionPath: AllowedActionRoute;
}

function resolveActionPathFromPayload(
  payload: Record<string, unknown>,
  templateKind: EmailTemplateKind,
  eventId: string | null
): AllowedActionRoute {
  // Para vacantes por turno rechazado, construir siempre la ruta segura hacia /planificacion/{uuid} o /planificacion
  if (templateKind === 'assignment_rejected') {
    if (eventId && isValidUuid(eventId)) {
      return `/planificacion/${eventId.trim()}`;
    }
    const rawAction = readStringField(payload, ['action_url']);
    if (rawAction) {
      const pathname = rawAction.split('?')[0].split('#')[0].replace(/\/+$/, '');
      const match = pathname.match(PLANIFICACION_UUID_PATH_REGEX);
      if (match) {
        return `/planificacion/${match[1]}`;
      }
    }
    return '/planificacion';
  }

  const rawActionUrl = readStringField(payload, ['action_url']);
  if (rawActionUrl) {
    const pathname = rawActionUrl.split('?')[0].split('#')[0].replace(/\/+$/, '');
    if (
      pathname === '/mis-turnos' ||
      pathname === '/mi-calendario' ||
      pathname === '/reemplazos' ||
      pathname === '/calendario' ||
      pathname === '/planificacion'
    ) {
      return pathname;
    }
    const planMatch = pathname.match(PLANIFICACION_UUID_PATH_REGEX);
    if (planMatch) {
      return `/planificacion/${planMatch[1]}`;
    }
  }

  switch (templateKind) {
    case 'replacement_requested':
    case 'replacement_rejected':
      return '/reemplazos';
    case 'assignment_cancelled':
      return '/mi-calendario';
    case 'planning_published':
    case 'replacement_approved':
    case 'replacement_assigned':
    case 'new_assignment':
    case 'service_reminder':
    case 'assignment_updated':
    case 'reconfirmation_required':
    default:
      return '/mis-turnos';
  }
}

function extractPayloadFields(
  payload: Record<string, unknown> | null | undefined,
  templateKind: EmailTemplateKind
): ExtractedPayloadFields {
  const safePayload = payload && typeof payload === 'object' ? payload : {};

  const startsAtRaw = readStringField(safePayload, [
    'starts_at',
    'event_starts_at',
    'service_starts_at',
    'start_at',
  ]);
  const arrivalAtRaw = readStringField(safePayload, [
    'arrival_at',
    'arrival_time',
    'citacion_at',
  ]);
  const endsAtRaw = readStringField(safePayload, ['ends_at', 'event_ends_at']);
  const explicitDateRaw = readStringField(safePayload, ['event_date', 'date']);
  const rawEventId = readStringField(safePayload, ['event_id']);
  const eventId = rawEventId && isValidUuid(rawEventId) ? rawEventId : null;

  const dateFormatted =
    formatSantiagoDate(startsAtRaw) ??
    formatSantiagoDate(arrivalAtRaw) ??
    formatSantiagoDate(explicitDateRaw);

  const arrivalTime =
    formatSantiagoTime(arrivalAtRaw) ??
    (arrivalAtRaw && /^\d{1,2}:\d{2}$/.test(arrivalAtRaw) ? arrivalAtRaw : null);

  const startsTime = formatSantiagoTime(startsAtRaw);
  const endsTime = formatSantiagoTime(endsAtRaw);

  const period = formatPublicationPeriod(
    safePayload.period_start,
    safePayload.period_end
  );

  // Nunca usar server_name como fallback de recipient_name (evita saludos cruzados al liderazgo).
  const recipientName = readStringField(safePayload, [
    'recipient_name',
    'user_name',
    'full_name',
  ]);
  const serverName = readStringField(safePayload, ['server_name']);

  // En correos de rechazo de turno nunca se incluyen motivos personales ni notas privadas.
  const messageBody =
    templateKind === 'assignment_rejected'
      ? null
      : readStringField(safePayload, ['message', 'summary', 'description', 'note']);

  return {
    recipientName,
    serverName,
    eventId,
    eventName: readStringField(safePayload, [
      'event_name',
      'meeting_name',
      'reunion_name',
      'title',
    ]),
    ministryName: readStringField(safePayload, ['ministry_name', 'ministry']),
    subareaName: readStringField(safePayload, [
      'subarea_name',
      'ministry_area_name',
      'area_name',
      'subarea',
    ]),
    roleName: readStringField(safePayload, [
      'service_role_name',
      'role_name',
      'function_name',
      'role',
    ]),
    teamName: readStringField(safePayload, ['team_name', 'team']),
    location: readStringField(safePayload, ['location', 'place', 'lugar']),
    dateFormatted,
    arrivalTime,
    startsTime,
    endsTime,
    periodSentence: period?.sentenceFragment ?? null,
    periodLabel: period?.labelValue ?? null,
    messageBody,
    resolutionStatus: readStringField(safePayload, [
      'resolution_status',
      'status',
      'decision',
    ]),
    actionPath: resolveActionPathFromPayload(safePayload, templateKind, eventId),
  };
}

export function resolveEmailTemplateKind(
  jobType: string,
  payload?: Record<string, unknown> | null
): EmailTemplateKind {
  const normalized = jobType.trim().toLowerCase();
  const safePayload = payload && typeof payload === 'object' ? payload : {};

  switch (normalized) {
    case 'new_assignment':
    case 'assignment_created':
    case 'assignment_assigned':
    case 'assignment_pending':
      return 'new_assignment';
    case 'planning_published':
    case 'schedule_published':
      return 'planning_published';
    case 'service_reminder':
    case 'shift_reminder':
    case 'reminder_48h':
    case 'assignment_reminder':
      return 'service_reminder';
    case 'assignment_reconfirmation_required':
    case 'reconfirmation_required':
    case 'confirmation_reset':
    case 'confirmation_invalidated':
    case 'assignment_reconfirm':
      return 'reconfirmation_required';
    case 'assignment_updated':
    case 'shift_updated':
    case 'event_updated':
      if (
        readBooleanField(safePayload, [
          'requires_reconfirmation',
          'reconfirmation_required',
          'confirmation_reset',
        ])
      ) {
        return 'reconfirmation_required';
      }
      return 'assignment_updated';
    case 'assignment_cancelled':
    case 'shift_cancelled':
    case 'event_cancelled':
      return 'assignment_cancelled';
    case 'assignment_rejected':
    case 'shift_rejected':
      return 'assignment_rejected';
    case 'replacement_requested':
      return 'replacement_requested';
    case 'replacement_approved':
      return 'replacement_approved';
    case 'replacement_rejected':
      return 'replacement_rejected';
    case 'replacement_assigned':
    case 'new_assignment_from_replacement':
      return 'replacement_assigned';
    case 'replacement_resolved': {
      const status = (
        readStringField(safePayload, ['resolution_status', 'status', 'decision']) ?? ''
      ).toLowerCase();
      if (status === 'approved' || status === 'aprobado') {
        return 'replacement_approved';
      }
      if (status === 'rejected' || status === 'rechazado') {
        return 'replacement_rejected';
      }
      if (status === 'assigned' || status === 'reassigned' || status === 'asignado') {
        return 'replacement_assigned';
      }
      return 'generic';
    }
    default:
      return 'generic';
  }
}

interface CategoryPalette {
  accent: string;
  accentText: string;
  softBg: string;
  softBorder: string;
  badgeBg: string;
  badgeText: string;
  darkSoftBg: string;
  darkSoftBorder: string;
  darkAccentText: string;
}

const PALETTE_ORANGE: CategoryPalette = {
  accent: '#DC8541',
  accentText: '#8E440C',
  softBg: '#FFF5ED',
  softBorder: '#F2CBA8',
  badgeBg: '#FFF1E5',
  badgeText: '#9A4B11',
  darkSoftBg: '#36271C',
  darkSoftBorder: '#6D4424',
  darkAccentText: '#F3BE92',
};

const PALETTE_GREEN: CategoryPalette = {
  accent: '#1F7A4D',
  accentText: '#165A38',
  softBg: '#EEF8F2',
  softBorder: '#BBE0CB',
  badgeBg: '#E7F6ED',
  badgeText: '#17603B',
  darkSoftBg: '#192D23',
  darkSoftBorder: '#2D6046',
  darkAccentText: '#8FD6B0',
};

const PALETTE_AMBER: CategoryPalette = {
  accent: '#B4690E',
  accentText: '#7E4706',
  softBg: '#FFF8EA',
  softBorder: '#EED19A',
  badgeBg: '#FEF3DB',
  badgeText: '#8A4F08',
  darkSoftBg: '#332817',
  darkSoftBorder: '#6E5120',
  darkAccentText: '#F1CA80',
};

const PALETTE_RED: CategoryPalette = {
  accent: '#B8423E',
  accentText: '#852926',
  softBg: '#FDF1F0',
  softBorder: '#ECC3C1',
  badgeBg: '#FBEAE9',
  badgeText: '#8E2D2A',
  darkSoftBg: '#341E1D',
  darkSoftBorder: '#6E3634',
  darkAccentText: '#F1A8A5',
};

const PALETTE_NEUTRAL: CategoryPalette = {
  accent: '#5C534C',
  accentText: '#3D3631',
  softBg: '#F5F2EE',
  softBorder: '#DCD4CC',
  badgeBg: '#F1ECE7',
  badgeText: '#4F4740',
  darkSoftBg: '#2C2723',
  darkSoftBorder: '#504740',
  darkAccentText: '#D6CEC7',
};

interface TemplateDescriptor {
  eyebrow: string;
  heading: string;
  intro: string;
  closing: string;
  ctaLabel: string;
  defaultSubject: string;
  preheader: string;
  highlightSummary: boolean;
  palette: CategoryPalette;
}

function getTemplateDescriptor(
  kind: EmailTemplateKind,
  fields: ExtractedPayloadFields,
  rawJobType: string
): TemplateDescriptor {
  const isLegacyReplacementResolved =
    kind === 'generic' && rawJobType.trim().toLowerCase() === 'replacement_resolved';

  if (isLegacyReplacementResolved) {
    return {
      eyebrow: 'Actualización de reemplazo',
      heading: 'Hay novedades sobre tu solicitud de reemplazo',
      intro:
        'Tu solicitud de reemplazo fue actualizada por el equipo de liderazgo. Ingresa a Viña Connect para consultar el estado vigente.',
      closing: 'Gracias por coordinar tu servicio con anticipación.',
      ctaLabel: 'Gestionar reemplazo',
      defaultSubject: fields.eventName
        ? `Actualización de reemplazo — ${fields.eventName}`
        : 'Actualización de reemplazo — Viña Connect',
      preheader: 'Revisa el estado actualizado de tu solicitud de reemplazo en Viña Connect.',
      highlightSummary: false,
      palette: PALETTE_AMBER,
    };
  }

  switch (kind) {
    case 'new_assignment':
      return {
        eyebrow: 'Nueva asignación',
        heading: '¡Tienes un nuevo turno de servicio!',
        intro:
          'Queremos invitarte a servir junto a nosotros en nuestra próxima reunión. Te compartimos los detalles de tu asignación para que puedas organizarte y confirmar tu participación.',
        closing:
          '¡Gracias por poner tus dones y tu tiempo al servicio de nuestra comunidad!',
        ctaLabel: 'Revisar mi turno',
        defaultSubject: fields.eventName
          ? `Nuevo turno de servicio: ${fields.eventName}`
          : '¡Tienes un nuevo turno de servicio! — Viña Connect',
        preheader: fields.eventName
          ? `Te invitamos a servir en ${fields.eventName}. Revisa los detalles y confirma tu turno.`
          : 'Tienes una nueva asignación de servicio en Viña Connect.',
        highlightSummary: true,
        palette: PALETTE_ORANGE,
      };
    case 'planning_published': {
      const ministryPart = fields.ministryName
        ? ` del ministerio de ${fields.ministryName}`
        : ' de servicio';
      const periodPart = fields.periodSentence ? ` ${fields.periodSentence}` : '';
      return {
        eyebrow: 'Planificación publicada',
        heading: 'Tu planificación de servicio está disponible',
        intro: `Se ha publicado una nueva planificación${ministryPart}${periodPart}. Ingresa a Viña Connect para revisar tus turnos y confirmar tu participación.`,
        closing: '¡Gracias por servir con disposición y alegría en nuestra iglesia!',
        ctaLabel: 'Revisar mis turnos',
        defaultSubject: fields.ministryName
          ? `Planificación publicada — ${fields.ministryName}`
          : 'Tu planificación de servicio está disponible — Viña Connect',
        preheader: fields.ministryName
          ? `Ya está disponible la planificación de ${fields.ministryName} en Viña Connect.`
          : 'Ya está disponible tu planificación de servicio en Viña Connect.',
        highlightSummary: true,
        palette: PALETTE_ORANGE,
      };
    }
    case 'service_reminder':
      return {
        eyebrow: 'Recordatorio de servicio',
        heading: '¡Tu próximo servicio se acerca!',
        intro:
          'Queremos recordarte tu próxima participación en el equipo de servicio. Revisa los detalles y recuerda llegar a la hora indicada para que podamos prepararnos juntos.',
        closing:
          '¡Gracias por ser parte de lo que Dios está haciendo en nuestra iglesia!',
        ctaLabel: 'Ver mi servicio',
        defaultSubject: fields.eventName
          ? `Recordatorio de servicio: ${fields.eventName}`
          : '¡Tu próximo servicio se acerca! — Viña Connect',
        preheader: fields.arrivalTime
          ? `Recuerda tu próximo servicio. Hora de llegada: ${fields.arrivalTime} hrs.`
          : 'Revisa los detalles de tu próxima participación de servicio.',
        highlightSummary: true,
        palette: PALETTE_ORANGE,
      };
    case 'assignment_updated':
      return {
        eyebrow: 'Turno actualizado',
        heading: 'Hubo un cambio en tu turno de servicio',
        intro:
          'Actualizamos información importante de tu próxima asignación. Te pedimos revisar los nuevos detalles para que puedas organizarte con tranquilidad.',
        closing: 'Gracias por tu flexibilidad y compromiso con el equipo.',
        ctaLabel: 'Revisar modificación',
        defaultSubject: fields.eventName
          ? `Actualización de turno: ${fields.eventName}`
          : 'Actualización en tu turno de servicio — Viña Connect',
        preheader: fields.eventName
          ? `Revisamos y actualizamos los detalles de ${fields.eventName}.`
          : 'Hay cambios en los detalles de tu próximo turno.',
        highlightSummary: true,
        palette: PALETTE_AMBER,
      };
    case 'reconfirmation_required':
      return {
        eyebrow: 'Confirmación pendiente',
        heading: 'Necesitamos que confirmes nuevamente tu turno',
        intro:
          'Se realizaron cambios relevantes en la reunión o el horario de tu asignación. Por favor, ingresa a Viña Connect para revisar los detalles actualizados y confirmar si podrás participar.',
        closing: '¡Gracias por avisarnos a tiempo y ayudarnos a coordinar mejor!',
        ctaLabel: 'Revisar modificación',
        defaultSubject: fields.eventName
          ? `Confirma nuevamente tu turno: ${fields.eventName}`
          : 'Se requiere nueva confirmación de turno — Viña Connect',
        preheader:
          'Hubo cambios relevantes en tu turno. Ingresa para confirmar nuevamente tu participación.',
        highlightSummary: true,
        palette: PALETTE_AMBER,
      };
    case 'assignment_cancelled':
      return {
        eyebrow: 'Turno cancelado',
        heading: 'Se ha cancelado una asignación de servicio',
        intro:
          'Te avisamos que esta asignación o reunión ya no se llevará a cabo según lo previsto. Puedes consultar tu calendario actualizado en cualquier momento.',
        closing: 'Gracias por tu disposición constante para servir en nuestra comunidad.',
        ctaLabel: 'Ver mi calendario',
        defaultSubject: fields.eventName
          ? `Cancelación de servicio: ${fields.eventName}`
          : 'Aviso de cancelación de servicio — Viña Connect',
        preheader: fields.eventName
          ? `Te informamos que tu turno en ${fields.eventName} fue cancelado.`
          : 'Una asignación de servicio ha sido cancelada.',
        highlightSummary: false,
        palette: PALETTE_RED,
      };
    case 'replacement_requested':
      return {
        eyebrow: 'Solicitud de reemplazo',
        heading: 'Hay una nueva solicitud de reemplazo',
        intro:
          'Se registró una solicitud de reemplazo para un turno de servicio. Ingresa a la sección de reemplazos para revisar la información y ayudar con la coordinación.',
        closing: '¡Gracias por apoyarnos mutuamente como equipo!',
        ctaLabel: 'Gestionar reemplazo',
        defaultSubject: fields.eventName
          ? `Solicitud de reemplazo — ${fields.eventName}`
          : 'Nueva solicitud de reemplazo — Viña Connect',
        preheader: 'Ingresa a Viña Connect para revisar y coordinar una solicitud de reemplazo.',
        highlightSummary: false,
        palette: PALETTE_AMBER,
      };
    case 'replacement_approved':
      return {
        eyebrow: 'Reemplazo aprobado',
        heading: 'Tu solicitud de reemplazo fue aprobada',
        intro:
          'El equipo de liderazgo aprobó tu solicitud de reemplazo. Te invitamos a revisar el estado actualizado en Viña Connect.',
        closing: '¡Gracias por coordinar con anticipación y responsabilidad!',
        ctaLabel: 'Ver mis turnos',
        defaultSubject: fields.eventName
          ? `Reemplazo aprobado — ${fields.eventName}`
          : 'Tu reemplazo fue aprobado — Viña Connect',
        preheader: 'Tu solicitud de reemplazo ha sido aprobada por el liderazgo.',
        highlightSummary: false,
        palette: PALETTE_GREEN,
      };
    case 'replacement_rejected':
      return {
        eyebrow: 'Reemplazo no aprobado',
        heading: 'Actualización sobre tu solicitud de reemplazo',
        intro:
          'El liderazgo revisó tu solicitud de reemplazo y, en esta ocasión, no fue posible aprobarla. Ingresa a Viña Connect para ver los detalles y coordinar directamente con tu líder si lo necesitas.',
        closing: 'Gracias por tu comprensión y por comunicarte con tu equipo.',
        ctaLabel: 'Gestionar reemplazo',
        defaultSubject: fields.eventName
          ? `Solicitud de reemplazo revisada — ${fields.eventName}`
          : 'Actualización sobre tu reemplazo — Viña Connect',
        preheader: 'Revisa los detalles de la respuesta sobre tu solicitud de reemplazo.',
        highlightSummary: false,
        palette: PALETTE_RED,
      };
    case 'replacement_assigned':
      return {
        eyebrow: 'Asignación por reemplazo',
        heading: '¡Te sumas como apoyo en un turno!',
        intro:
          'Fuiste asignado para cubrir un turno mediante un reemplazo. Te compartimos los detalles para que puedas prepararte y confirmar tu participación.',
        closing:
          '¡Gracias por tu generosidad al apoyar a tu equipo cuando se necesita!',
        ctaLabel: 'Revisar mi turno',
        defaultSubject: fields.eventName
          ? `Turno asignado por reemplazo: ${fields.eventName}`
          : 'Nueva asignación por reemplazo — Viña Connect',
        preheader: fields.eventName
          ? `Te sumas como apoyo en ${fields.eventName}. Revisa los detalles y confirma tu turno.`
          : 'Tienes una nueva asignación por reemplazo en Viña Connect.',
        highlightSummary: true,
        palette: PALETTE_GREEN,
      };
    case 'assignment_rejected': {
      const serverActor = fields.serverName ?? 'Un servidor';
      return {
        eyebrow: 'Gestión de planificación',
        heading: 'Hay un turno que necesita cobertura',
        intro: `${serverActor} ha informado que no podrá participar en el siguiente servicio. Te invitamos a revisar la planificación y gestionar una nueva asignación.`,
        closing:
          '¡Gracias por apoyar la coordinación de nuestro equipo de servicio!',
        ctaLabel: 'Gestionar vacante',
        defaultSubject: 'Viña Connect: turno rechazado, vacante por cubrir',
        preheader: fields.eventName
          ? `Se generó una vacante en ${fields.eventName}. Ingresa a la planificación para cubrirla.`
          : 'Un turno fue rechazado y necesita cobertura en la planificación.',
        highlightSummary: true,
        palette: PALETTE_AMBER,
      };
    }
    default:
      return {
        eyebrow: 'Aviso ministerial',
        heading: 'Tienes una actualización en Viña Connect',
        intro:
          'Registramos una novedad relacionada con tu participación en la iglesia. Ingresa a la plataforma para revisar todos los detalles.',
        closing: '¡Gracias por ser parte de nuestra comunidad de servicio!',
        ctaLabel: 'Ver mis turnos',
        defaultSubject: 'Notificación de servicio — Viña Connect',
        preheader: 'Tienes una nueva actualización disponible en Viña Connect.',
        highlightSummary: false,
        palette: PALETTE_NEUTRAL,
      };
  }
}

export function renderEmailFromJob(input: {
  job: Pick<ClaimedEmailJob, 'job_type' | 'subject' | 'payload'>;
  appPublicUrl: string;
}): RenderedEmailContent {
  const templateKind = resolveEmailTemplateKind(input.job.job_type, input.job.payload);
  const fields = extractPayloadFields(input.job.payload, templateKind);
  const descriptor = getTemplateDescriptor(templateKind, fields, input.job.job_type);

  const ctaHref = buildSafeAppLink(input.appPublicUrl, fields.actionPath);
  const profilePrefsHref = buildSafeAppLink(input.appPublicUrl, '/perfil#preferencias');
  const privacyHref = buildSafeAppLink(input.appPublicUrl, '/privacidad');
  const termsHref = buildSafeAppLink(input.appPublicUrl, '/terminos');
  const homeHref = buildSafeAppLink(input.appPublicUrl, '/');

  const finalSubject =
    input.job.subject && input.job.subject.trim().length > 0
      ? input.job.subject.trim()
      : descriptor.defaultSubject;

  const hasHighlightBox =
    descriptor.highlightSummary && Boolean(fields.dateFormatted || fields.arrivalTime);
  const showDateInHighlight = hasHighlightBox && Boolean(fields.dateFormatted);
  const showArrivalInHighlight = hasHighlightBox && Boolean(fields.arrivalTime);

  const detailRows: Array<{ label: string; value: string; accent?: boolean }> = [];
  if (
    fields.serverName &&
    (templateKind === 'assignment_rejected' || templateKind === 'replacement_requested')
  ) {
    detailRows.push({ label: 'Servidor', value: fields.serverName });
  }
  if (fields.periodLabel && templateKind === 'planning_published') {
    detailRows.push({ label: 'Período', value: fields.periodLabel });
  }
  if (fields.eventName) {
    detailRows.push({ label: 'Reunión', value: fields.eventName });
  }
  if (fields.dateFormatted && !showDateInHighlight) {
    detailRows.push({ label: 'Fecha', value: fields.dateFormatted });
  }
  if (fields.ministryName) {
    detailRows.push({ label: 'Ministerio', value: fields.ministryName });
  }
  if (fields.subareaName) {
    detailRows.push({ label: 'Subárea', value: fields.subareaName });
  }
  if (fields.teamName) {
    detailRows.push({ label: 'Equipo', value: fields.teamName });
  }
  if (fields.roleName) {
    detailRows.push({ label: 'Función', value: fields.roleName });
  }
  if (fields.arrivalTime && !showArrivalInHighlight) {
    detailRows.push({
      label: 'Hora de llegada',
      value: `${fields.arrivalTime} hrs`,
      accent: true,
    });
  }
  if (fields.startsTime) {
    const isRange = Boolean(fields.endsTime);
    detailRows.push({
      label: isRange ? 'Horario del servicio' : 'Hora de inicio',
      value: isRange ? `${fields.startsTime} – ${fields.endsTime} hrs` : `${fields.startsTime} hrs`,
    });
  }
  if (fields.location) {
    detailRows.push({ label: 'Lugar', value: fields.location });
  }

  const greetingText = fields.recipientName
    ? `Hola, ${fields.recipientName}.`
    : 'Hola.';

  const p = descriptor.palette;

  const highlightColumnsHtml = (() => {
    if (!hasHighlightBox) return '';
    if (showDateInHighlight && showArrivalInHighlight) {
      return `
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" class="vc-highlight-box" style="background-color:${p.softBg};border:1px solid ${p.softBorder};border-left:4px solid ${p.accent};border-radius:10px;">
          <tr>
            <td class="vc-stack-col" style="padding:14px 16px;vertical-align:top;width:58%;">
              <div class="vc-accent-label" style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${p.accentText};margin-bottom:4px;">
                Fecha del servicio
              </div>
              <div class="vc-text-primary" style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:16px;font-weight:700;line-height:1.3;color:#1F1B18;">
                ${escapeHtml(fields.dateFormatted)}
              </div>
            </td>
            <td class="vc-stack-col vc-arrival-col" style="padding:14px 16px;border-left:1px solid ${p.softBorder};vertical-align:top;width:42%;">
              <div class="vc-accent-label" style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${p.accentText};margin-bottom:4px;">
                Hora de llegada
              </div>
              <div class="vc-text-primary" style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:20px;font-weight:700;line-height:1.2;color:#1F1B18;">
                ${escapeHtml(fields.arrivalTime)} hrs
              </div>
            </td>
          </tr>
        </table>`;
    }

    if (showArrivalInHighlight) {
      return `
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" class="vc-highlight-box" style="background-color:${p.softBg};border:1px solid ${p.softBorder};border-left:4px solid ${p.accent};border-radius:10px;">
          <tr>
            <td style="padding:14px 16px;">
              <div class="vc-accent-label" style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${p.accentText};margin-bottom:4px;">
                Hora de llegada
              </div>
              <div class="vc-text-primary" style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:20px;font-weight:700;line-height:1.2;color:#1F1B18;">
                ${escapeHtml(fields.arrivalTime)} hrs
              </div>
            </td>
          </tr>
        </table>`;
    }

    return `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" class="vc-highlight-box" style="background-color:${p.softBg};border:1px solid ${p.softBorder};border-left:4px solid ${p.accent};border-radius:10px;">
        <tr>
          <td style="padding:14px 16px;">
            <div class="vc-accent-label" style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${p.accentText};margin-bottom:4px;">
              Fecha del servicio
            </div>
            <div class="vc-text-primary" style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:16px;font-weight:700;line-height:1.3;color:#1F1B18;">
              ${escapeHtml(fields.dateFormatted)}
            </div>
          </td>
        </tr>
      </table>`;
  })();

  const highlightSectionHtml = hasHighlightBox
    ? `
          <tr>
            <td class="vc-pad-x" style="padding:0 28px 16px 28px;">
              ${highlightColumnsHtml}
            </td>
          </tr>`
    : '';

  const rowsHtml =
    detailRows.length > 0
      ? `
          <tr>
            <td class="vc-pad-x" style="padding:0 28px 18px 28px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" class="vc-details-card" style="background-color:#FAF8F5;border:1px solid #E6DFD7;border-radius:10px;">
                ${detailRows
                  .map(
                    (row, idx) => `
                  <tr>
                    <td class="vc-detail-label${idx > 0 ? ' vc-divider' : ''}" style="padding:9px 14px;${idx > 0 ? 'border-top:1px solid #EAE3DC;' : ''}font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:13px;color:#6E655E;width:38%;vertical-align:top;">
                      ${escapeHtml(row.label)}
                    </td>
                    <td class="vc-detail-value${idx > 0 ? ' vc-divider' : ''}" style="padding:9px 14px;${idx > 0 ? 'border-top:1px solid #EAE3DC;' : ''}font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:14px;font-weight:${row.accent ? '700' : '600'};color:${row.accent ? p.accentText : '#1F1B18'};vertical-align:top;">
                      ${escapeHtml(row.value)}
                    </td>
                  </tr>`
                  )
                  .join('')}
              </table>
            </td>
          </tr>`
      : '';

  const messageBlockHtml = fields.messageBody
    ? `
          <tr>
            <td class="vc-pad-x" style="padding:0 28px 18px 28px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" class="vc-note-box" style="background-color:#FAF8F5;border:1px solid #EAE3DC;border-radius:8px;">
                <tr>
                  <td class="vc-text-secondary" style="padding:11px 14px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#4E4640;">
                    ${escapeHtml(fields.messageBody)}
                  </td>
                </tr>
              </table>
            </td>
          </tr>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <title>${escapeHtml(finalSubject)}</title>
  <style>
    @media only screen and (max-width: 520px) {
      .vc-outer { padding: 12px 8px !important; }
      .vc-pad-x { padding-left: 18px !important; padding-right: 18px !important; }
      .vc-header { padding: 18px !important; }
      .vc-stack-col { display: block !important; width: auto !important; }
      .vc-arrival-col { border-left: 0 !important; border-top: 1px solid ${p.softBorder} !important; padding-top: 12px !important; }
      .vc-cta-btn { display: block !important; text-align: center !important; }
      .vc-detail-label { width: 42% !important; }
    }
    @media (prefers-color-scheme: dark) {
      body, .vc-outer { background-color: #141210 !important; }
      .vc-card { background-color: #1E1B18 !important; border-color: #342E29 !important; }
      .vc-text-primary, .vc-detail-value { color: #F5F2EE !important; }
      .vc-text-secondary, .vc-detail-label { color: #C9C0B8 !important; }
      .vc-text-muted { color: #9E948C !important; }
      .vc-details-card, .vc-note-box, .vc-footer { background-color: #26221E !important; border-color: #38312B !important; }
      .vc-divider { border-top-color: #38312B !important; }
      .vc-highlight-box { background-color: ${p.darkSoftBg} !important; border-color: ${p.darkSoftBorder} !important; border-left-color: ${p.accent} !important; }
      .vc-arrival-col { border-left-color: ${p.darkSoftBorder} !important; border-top-color: ${p.darkSoftBorder} !important; }
      .vc-accent-label { color: ${p.darkAccentText} !important; }
      .vc-badge { background-color: ${p.darkSoftBg} !important; color: ${p.darkAccentText} !important; }
      .vc-footer-link { color: #EAB184 !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#F4F1ED;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#F4F1ED;opacity:0;">
    ${escapeHtml(descriptor.preheader)}&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;
  </div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" class="vc-outer" style="background-color:#F4F1ED;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" class="vc-card" style="max-width:600px;background-color:#FFFFFF;border:1px solid #E6DFD7;border-radius:12px;overflow:hidden;">
          <tr>
            <td class="vc-header" style="background-color:#1F1B18;padding:20px 28px;border-bottom:3px solid ${p.accent};">
              <table role="presentation" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="vertical-align:middle;padding-right:14px;">
                    <img src="${INSTITUTIONAL_LOGO_URL}" width="52" height="52" alt="Viña Connect — Iglesia Viña Los Ángeles" style="display:block;width:52px;height:52px;border:0;border-radius:10px;background-color:#202020;color:#FFFFFF;font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:700;" />
                  </td>
                  <td style="vertical-align:middle;">
                    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#EAB184;font-weight:700;line-height:1.2;">
                      Iglesia Viña Los Ángeles
                    </div>
                    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:21px;color:#FFFFFF;font-weight:700;line-height:1.2;margin-top:3px;">
                      Viña Connect
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="vc-pad-x" style="padding:24px 28px 16px 28px;">
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin-bottom:12px;">
                <tr>
                  <td class="vc-badge" style="background-color:${p.badgeBg};color:${p.badgeText};border-radius:6px;padding:4px 10px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:11px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;">
                    ${escapeHtml(descriptor.eyebrow)}
                  </td>
                </tr>
              </table>
              <h1 class="vc-text-primary" style="margin:0 0 12px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:22px;line-height:1.28;font-weight:700;color:#1F1B18;">
                ${escapeHtml(descriptor.heading)}
              </h1>
              <p class="vc-text-primary" style="margin:0 0 10px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;font-weight:600;color:#2D2723;">
                ${escapeHtml(greetingText)}
              </p>
              <p class="vc-text-secondary" style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#524A44;">
                ${escapeHtml(descriptor.intro)}
              </p>
            </td>
          </tr>
          ${highlightSectionHtml}
          ${rowsHtml}
          ${messageBlockHtml}
          <tr>
            <td class="vc-pad-x" style="padding:2px 28px 20px 28px;">
              <table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;">
                <tr>
                  <td>
                    <a href="${escapeHrefAttr(ctaHref)}" target="_blank" rel="noopener noreferrer" class="vc-cta-btn" style="display:inline-block;padding:13px 24px;border-radius:8px;background-color:${p.accent};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:14px;font-weight:700;color:#FFFFFF;text-decoration:none;text-align:center;">
                      ${escapeHtml(descriptor.ctaLabel)}
                    </a>
                  </td>
                </tr>
              </table>
              <p class="vc-text-muted" style="margin:11px 0 0 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:12px;line-height:1.45;color:#6E655E;">
                Por tu seguridad, deberás iniciar sesión en Viña Connect para confirmar, rechazar o gestionar este turno.
              </p>
            </td>
          </tr>
          <tr>
            <td class="vc-pad-x" style="padding:0 28px 22px 28px;">
              <p class="vc-text-secondary" style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#3D3631;">
                ${escapeHtml(descriptor.closing)}
              </p>
            </td>
          </tr>
          <tr>
            <td class="vc-footer vc-pad-x" style="background-color:#FAF8F5;border-top:1px solid #E6DFD7;padding:18px 28px;">
              <p class="vc-text-primary" style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:13px;font-weight:700;color:#2D2723;">
                Viña Connect
              </p>
              <p class="vc-text-secondary" style="margin:2px 0 10px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:12px;color:#6E655E;">
                Iglesia Viña Los Ángeles
              </p>
              <p class="vc-text-muted" style="margin:0 0 4px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:11px;line-height:1.5;color:#7B726A;">
                Este correo fue generado automáticamente por Viña Connect.
              </p>
              <p class="vc-text-muted" style="margin:0 0 10px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:11px;line-height:1.5;color:#7B726A;">
                Puedes administrar tus preferencias de notificación desde tu perfil.
              </p>
              <p style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:11px;line-height:1.7;color:#7B726A;">
                <a href="${escapeHrefAttr(profilePrefsHref)}" class="vc-footer-link" style="color:#8E440C;text-decoration:underline;">Mi perfil y preferencias</a>
                &nbsp;&middot;&nbsp;
                <a href="${escapeHrefAttr(privacyHref)}" class="vc-footer-link" style="color:#8E440C;text-decoration:underline;">Política de privacidad</a>
                &nbsp;&middot;&nbsp;
                <a href="${escapeHrefAttr(termsHref)}" class="vc-footer-link" style="color:#8E440C;text-decoration:underline;">Condiciones del servicio</a>
                &nbsp;&middot;&nbsp;
                <a href="${escapeHrefAttr(homeHref)}" class="vc-footer-link" style="color:#8E440C;text-decoration:underline;">Sitio principal</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textLines: string[] = [
    'VIÑA CONNECT — IGLESIA VIÑA LOS ÁNGELES',
    descriptor.eyebrow.toUpperCase(),
    '',
    descriptor.heading,
    '',
    greetingText,
    descriptor.intro,
  ];

  if (showDateInHighlight || showArrivalInHighlight) {
    textLines.push('');
    if (showDateInHighlight && fields.dateFormatted) {
      textLines.push(`FECHA DEL SERVICIO: ${fields.dateFormatted}`);
    }
    if (showArrivalInHighlight && fields.arrivalTime) {
      textLines.push(`HORA DE LLEGADA: ${fields.arrivalTime} hrs`);
    }
  }

  if (detailRows.length > 0) {
    textLines.push('');
    for (const row of detailRows) {
      textLines.push(`- ${row.label}: ${row.value}`);
    }
  }

  if (fields.messageBody) {
    textLines.push('', fields.messageBody);
  }

  textLines.push(
    '',
    `${descriptor.ctaLabel}: ${ctaHref}`,
    '(Por tu seguridad, deberás iniciar sesión en Viña Connect para confirmar, rechazar o gestionar este turno.)',
    '',
    descriptor.closing,
    '',
    '—',
    'Viña Connect',
    'Iglesia Viña Los Ángeles',
    'Este correo fue generado automáticamente por Viña Connect.',
    'Puedes administrar tus preferencias de notificación desde tu perfil.',
    `Mi perfil y preferencias: ${profilePrefsHref}`,
    `Política de privacidad: ${privacyHref}`,
    `Condiciones del servicio: ${termsHref}`,
    `Sitio principal: ${homeHref}`,
    'Horario de referencia: America/Santiago'
  );

  return {
    templateKind,
    subject: finalSubject,
    preheader: descriptor.preheader,
    html,
    text: textLines.join('\n'),
  };
}

/**
 * Genera datos completamente sintéticos y coherentes en zona horaria America/Santiago
 * para pruebas controladas en EMAIL_WORKER_MODE=test y vistas previas locales.
 * Nunca lee datos ni correos reales de servidores.
 */
export function buildSyntheticTestJob(
  choice: TestEmailTemplateChoice = 'assignment',
  baseDate: Date = new Date()
): Pick<ClaimedEmailJob, 'job_type' | 'subject' | 'payload'> {
  // Próximo domingo en horario America/Santiago (siempre coherente con "Reunión Dominical")
  const sundayStart = getNextWeekdayInSantiago(0, 2, 11, 0, baseDate);
  const sundayArrival = new Date(sundayStart.getTime() - 60 * 60 * 1000);
  const sundayEnd = new Date(sundayStart.getTime() + 2 * 60 * 60 * 1000);

  // Próximo miércoles en horario America/Santiago (para ejemplos de reunión entre semana)
  const wednesdayStart = getNextWeekdayInSantiago(3, 2, 20, 0, baseDate);
  const wednesdayArrival = new Date(wednesdayStart.getTime() - 45 * 60 * 1000);
  const wednesdayEnd = new Date(wednesdayStart.getTime() + 90 * 60 * 1000);

  const syntheticNotice =
    'Correo de prueba generado con datos sintéticos desde EMAIL_WORKER_MODE=test.';

  switch (choice) {
    case 'planning_published': {
      const baseParts = getSantiagoDateParts(baseDate);
      const nextMonthYear = baseParts.month === 12 ? baseParts.year + 1 : baseParts.year;
      const nextMonth = baseParts.month === 12 ? 1 : baseParts.month + 1;
      const lastDay = new Date(Date.UTC(nextMonthYear, nextMonth, 0)).getUTCDate();
      const mm = String(nextMonth).padStart(2, '0');
      const periodStart = `${nextMonthYear}-${mm}-01`;
      const periodEnd = `${nextMonthYear}-${mm}-${String(lastDay).padStart(2, '0')}`;
      return {
        job_type: 'planning_published',
        subject: '[PRUEBA] Planificación publicada — Viña Connect',
        payload: {
          recipient_name: 'Camila Soto',
          ministry_name: 'Producción Técnica',
          period_start: periodStart,
          period_end: periodEnd,
          action_url: '/mis-turnos',
          message: syntheticNotice,
        },
      };
    }
    case 'reminder':
      return {
        job_type: 'service_reminder',
        subject: '[PRUEBA] Recordatorio de servicio — Viña Connect',
        payload: {
          recipient_name: 'Matías Fuentes',
          event_name: 'Reunión Dominical',
          ministry_name: 'Producción Técnica',
          subarea_name: 'Audio',
          team_name: 'Equipo B',
          role_name: 'Sonido y Mezcla',
          arrival_at: sundayArrival.toISOString(),
          starts_at: sundayStart.toISOString(),
          ends_at: sundayEnd.toISOString(),
          location: 'Templo Principal',
          action_url: '/mis-turnos',
          message: syntheticNotice,
        },
      };
    case 'assignment_updated':
      return {
        job_type: 'assignment_updated',
        subject: '[PRUEBA] Turno actualizado — Viña Connect',
        payload: {
          recipient_name: 'Valentina Rojas',
          event_name: 'Reunión de Oración',
          ministry_name: 'Hospitalidad',
          subarea_name: 'Recepción',
          team_name: 'Equipo Bienvenida',
          role_name: 'Anfitriona de acceso',
          arrival_at: wednesdayArrival.toISOString(),
          starts_at: wednesdayStart.toISOString(),
          ends_at: wednesdayEnd.toISOString(),
          location: 'Acceso Principal',
          action_url: '/mis-turnos',
          message: syntheticNotice,
        },
      };
    case 'reconfirmation_required':
      return {
        job_type: 'reconfirmation_required',
        subject: '[PRUEBA] Nueva confirmación requerida — Viña Connect',
        payload: {
          recipient_name: 'Diego Herrera',
          event_name: 'Reunión Dominical',
          ministry_name: 'Producción Técnica',
          subarea_name: 'Transmisión',
          team_name: 'Equipo Video',
          role_name: 'Operador de cámara',
          arrival_at: sundayArrival.toISOString(),
          starts_at: sundayStart.toISOString(),
          ends_at: sundayEnd.toISOString(),
          location: 'Templo Principal',
          action_url: '/mis-turnos',
          message: syntheticNotice,
        },
      };
    case 'assignment_cancelled':
      return {
        job_type: 'assignment_cancelled',
        subject: '[PRUEBA] Turno cancelado — Viña Connect',
        payload: {
          recipient_name: 'Sofía Medina',
          event_name: 'Reunión de Oración',
          ministry_name: 'Hospitalidad',
          team_name: 'Equipo Café',
          role_name: 'Apoyo de cafetería',
          starts_at: wednesdayStart.toISOString(),
          ends_at: wednesdayEnd.toISOString(),
          location: 'Patio Cubierto',
          action_url: '/mi-calendario',
          message: syntheticNotice,
        },
      };
    case 'replacement_requested':
      return {
        job_type: 'replacement_requested',
        subject: '[PRUEBA] Solicitud de reemplazo — Viña Connect',
        payload: {
          recipient_name: 'Ignacio Muñoz',
          event_name: 'Reunión Dominical',
          ministry_name: 'Alabanza y Música',
          subarea_name: 'Instrumentos',
          team_name: 'Equipo A',
          role_name: 'Guitarra acústica',
          arrival_at: sundayArrival.toISOString(),
          starts_at: sundayStart.toISOString(),
          ends_at: sundayEnd.toISOString(),
          location: 'Templo Principal',
          action_url: '/reemplazos',
          message: syntheticNotice,
        },
      };
    case 'replacement_approved':
      return {
        job_type: 'replacement_approved',
        subject: '[PRUEBA] Reemplazo aprobado — Viña Connect',
        payload: {
          recipient_name: 'Fernanda Castro',
          event_name: 'Reunión Dominical',
          ministry_name: 'Hospitalidad',
          subarea_name: 'Recepción',
          role_name: 'Bienvenida',
          starts_at: sundayStart.toISOString(),
          ends_at: sundayEnd.toISOString(),
          location: 'Acceso Norte',
          resolution_status: 'approved',
          action_url: '/mis-turnos',
          message: syntheticNotice,
        },
      };
    case 'replacement_rejected':
      return {
        job_type: 'replacement_rejected',
        subject: '[PRUEBA] Actualización sobre tu reemplazo — Viña Connect',
        payload: {
          recipient_name: 'Tomás Silva',
          event_name: 'Reunión Dominical',
          ministry_name: 'Producción Técnica',
          subarea_name: 'Proyección',
          role_name: 'Operador de letras',
          starts_at: sundayStart.toISOString(),
          ends_at: sundayEnd.toISOString(),
          location: 'Templo Principal',
          resolution_status: 'rejected',
          action_url: '/reemplazos',
          message: syntheticNotice,
        },
      };
    case 'replacement_assigned':
      return {
        job_type: 'replacement_assigned',
        subject: '[PRUEBA] Asignación por reemplazo — Viña Connect',
        payload: {
          recipient_name: 'Paula Navarro',
          event_name: 'Reunión Dominical',
          ministry_name: 'Hospitalidad',
          subarea_name: 'Recepción',
          team_name: 'Equipo B',
          role_name: 'Anfitriona de puerta',
          arrival_at: sundayArrival.toISOString(),
          starts_at: sundayStart.toISOString(),
          ends_at: sundayEnd.toISOString(),
          location: 'Acceso Norte',
          action_url: '/mis-turnos',
          message: syntheticNotice,
        },
      };
    case 'assignment_rejected':
      return {
        job_type: 'assignment_rejected',
        subject: '[PRUEBA] Viña Connect: turno rechazado, vacante por cubrir',
        payload: {
          recipient_name: 'Andrés Morales',
          server_name: 'Camila Soto',
          event_id: '11111111-2222-4333-8444-555555555555',
          event_name: 'Reunión Dominical',
          ministry_name: 'Producción Técnica',
          subarea_name: 'Audio',
          team_name: 'Equipo B',
          role_name: 'Operador de sonido',
          arrival_at: sundayArrival.toISOString(),
          starts_at: sundayStart.toISOString(),
          ends_at: sundayEnd.toISOString(),
          location: 'Templo Principal',
          action_url: '/planificacion/11111111-2222-4333-8444-555555555555',
        },
      };
    case 'generic':
      return {
        job_type: 'generic_notice',
        subject: '[PRUEBA] Notificación de Viña Connect',
        payload: {
          recipient_name: 'Servidor de Prueba',
          event_name: 'Reunión Dominical',
          ministry_name: 'Coordinación General',
          starts_at: sundayStart.toISOString(),
          action_url: '/mis-turnos',
          message: syntheticNotice,
        },
      };
    case 'assignment':
    default:
      return {
        job_type: 'new_assignment',
        subject: '[PRUEBA] Nueva asignación de servicio — Viña Connect',
        payload: {
          recipient_name: 'Servidor de Prueba',
          event_name: 'Reunión Dominical',
          ministry_name: 'Hospitalidad',
          subarea_name: 'Recepción',
          team_name: 'Equipo Bienvenida',
          role_name: 'Anfitrión de puerta',
          arrival_at: sundayArrival.toISOString(),
          starts_at: sundayStart.toISOString(),
          ends_at: sundayEnd.toISOString(),
          location: 'Acceso Norte',
          action_url: '/mis-turnos',
          message: syntheticNotice,
        },
      };
  }
}
