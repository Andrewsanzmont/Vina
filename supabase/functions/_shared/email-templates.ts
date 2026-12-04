import type {
  ClaimedEmailJob,
  EmailTemplateKind,
  RenderedEmailContent,
  TestEmailTemplateChoice,
} from './email-types.ts';

export const SANTIAGO_TIMEZONE = 'America/Santiago';

export const DEFAULT_TEST_EMAIL_FROM = 'Viña Connect <onboarding@resend.dev>';

const ALLOWED_APP_ROUTES = new Set([
  '/mis-turnos',
  '/mi-calendario',
  '/reemplazos',
  '/calendario',
]);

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
 * Construye enlaces internos seguros únicamente hacia rutas permitidas de Viña Connect.
 */
export function buildSafeAppLink(
  appPublicUrl: string,
  targetPath: '/mis-turnos' | '/mi-calendario' | '/reemplazos' | '/calendario'
): string {
  const validation = validateAppPublicUrl(appPublicUrl);
  if (!validation.valid || !validation.normalizedUrl) {
    throw new Error(validation.error ?? 'APP_PUBLIC_URL inválida.');
  }
  if (!ALLOWED_APP_ROUTES.has(targetPath)) {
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

interface ExtractedPayloadFields {
  recipientName: string | null;
  eventName: string | null;
  ministryName: string | null;
  roleName: string | null;
  teamName: string | null;
  location: string | null;
  dateFormatted: string | null;
  arrivalTime: string | null;
  startsTime: string | null;
  endsTime: string | null;
  messageBody: string | null;
  resolutionStatus: string | null;
  actionPath: '/mis-turnos' | '/mi-calendario' | '/reemplazos' | '/calendario';
}

function resolveActionPathFromPayload(
  payload: Record<string, unknown>,
  templateKind: EmailTemplateKind
): '/mis-turnos' | '/mi-calendario' | '/reemplazos' | '/calendario' {
  const rawActionUrl = readStringField(payload, ['action_url']);
  if (rawActionUrl) {
    const pathname = rawActionUrl.split('?')[0].split('#')[0].replace(/\/+$/, '');
    if (
      pathname === '/mis-turnos' ||
      pathname === '/mi-calendario' ||
      pathname === '/reemplazos' ||
      pathname === '/calendario'
    ) {
      return pathname;
    }
  }

  switch (templateKind) {
    case 'replacement_requested':
    case 'replacement_resolved':
      return '/reemplazos';
    case 'planning_published':
    case 'assignment_cancelled':
      return '/mi-calendario';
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

  const dateFormatted =
    formatSantiagoDate(startsAtRaw) ??
    formatSantiagoDate(arrivalAtRaw) ??
    formatSantiagoDate(explicitDateRaw);

  const arrivalTime =
    formatSantiagoTime(arrivalAtRaw) ??
    (arrivalAtRaw && /^\d{1,2}:\d{2}$/.test(arrivalAtRaw) ? arrivalAtRaw : null);

  const startsTime = formatSantiagoTime(startsAtRaw);
  const endsTime = formatSantiagoTime(endsAtRaw);

  return {
    recipientName: readStringField(safePayload, [
      'recipient_name',
      'user_name',
      'full_name',
      'server_name',
    ]),
    eventName: readStringField(safePayload, [
      'event_name',
      'meeting_name',
      'reunion_name',
      'title',
    ]),
    ministryName: readStringField(safePayload, ['ministry_name', 'ministry']),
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
    messageBody: readStringField(safePayload, [
      'message',
      'summary',
      'description',
      'note',
    ]),
    resolutionStatus: readStringField(safePayload, [
      'resolution_status',
      'status',
      'decision',
    ]),
    actionPath: resolveActionPathFromPayload(safePayload, templateKind),
  };
}

export function resolveEmailTemplateKind(jobType: string): EmailTemplateKind {
  const normalized = jobType.trim().toLowerCase();
  switch (normalized) {
    case 'new_assignment':
    case 'assignment_created':
    case 'assignment_assigned':
    case 'assignment_pending':
      return 'new_assignment';
    case 'planning_published':
    case 'schedule_published':
      return 'planning_published';
    case 'assignment_updated':
    case 'shift_updated':
    case 'event_updated':
      return 'assignment_updated';
    case 'assignment_cancelled':
    case 'shift_cancelled':
    case 'event_cancelled':
      return 'assignment_cancelled';
    case 'replacement_requested':
      return 'replacement_requested';
    case 'replacement_resolved':
    case 'replacement_approved':
    case 'replacement_rejected':
    case 'replacement_assigned':
      return 'replacement_resolved';
    case 'service_reminder':
    case 'shift_reminder':
    case 'reminder_48h':
    case 'assignment_reminder':
      return 'service_reminder';
    default:
      return 'generic';
  }
}

interface TemplateDescriptor {
  eyebrow: string;
  heading: string;
  intro: string;
  ctaLabel: string;
  defaultSubject: string;
  highlightArrival: boolean;
}

function getTemplateDescriptor(
  kind: EmailTemplateKind,
  fields: ExtractedPayloadFields
): TemplateDescriptor {
  switch (kind) {
    case 'new_assignment':
      return {
        eyebrow: 'Nueva asignación de servicio',
        heading: 'Tienes un nuevo turno asignado',
        intro:
          'Se publicó una asignación para tu participación en el servicio. Revisa los detalles e ingresa a Viña Connect para confirmar o responder tu disponibilidad.',
        ctaLabel: 'Ir a Mis turnos',
        defaultSubject: fields.eventName
          ? `Nuevo turno asignado: ${fields.eventName}`
          : 'Tienes un nuevo turno asignado — Viña Connect',
        highlightArrival: true,
      };
    case 'planning_published':
      return {
        eyebrow: 'Planificación publicada',
        heading: 'Se publicó una planificación ministerial',
        intro:
          'El liderazgo publicó nuevos turnos de servicio. Ingresa a Viña Connect para consultar tu calendario y confirmar tu asistencia.',
        ctaLabel: 'Ver Mi calendario',
        defaultSubject: fields.ministryName
          ? `Planificación publicada — ${fields.ministryName}`
          : 'Planificación publicada — Viña Connect',
        highlightArrival: true,
      };
    case 'assignment_updated':
      return {
        eyebrow: 'Actualización de turno',
        heading: 'Se modificó un detalle de tu servicio',
        intro:
          'Hubo una actualización en la programación de tu turno o reunión. Verifica los horarios vigentes en la plataforma.',
        ctaLabel: 'Revisar en Mis turnos',
        defaultSubject: fields.eventName
          ? `Actualización de servicio: ${fields.eventName}`
          : 'Modificación en tu turno de servicio — Viña Connect',
        highlightArrival: true,
      };
    case 'assignment_cancelled':
      return {
        eyebrow: 'Servicio cancelado',
        heading: 'Se canceló un turno o reunión',
        intro:
          'Te informamos que una reunión o asignación de servicio fue cancelada. Consulta tu calendario actualizado en Viña Connect.',
        ctaLabel: 'Consultar calendario',
        defaultSubject: fields.eventName
          ? `Cancelación de servicio: ${fields.eventName}`
          : 'Aviso de cancelación de servicio — Viña Connect',
        highlightArrival: false,
      };
    case 'replacement_requested':
      return {
        eyebrow: 'Solicitud de reemplazo',
        heading: 'Nueva solicitud de reemplazo registrada',
        intro:
          'Se ha registrado una solicitud de reemplazo para una asignación de servicio. Ingresa a la sección de reemplazos para revisar y gestionar el caso.',
        ctaLabel: 'Ir a Reemplazos',
        defaultSubject: fields.eventName
          ? `Solicitud de reemplazo — ${fields.eventName}`
          : 'Nueva solicitud de reemplazo — Viña Connect',
        highlightArrival: false,
      };
    case 'replacement_resolved':
      return {
        eyebrow: 'Resolución de reemplazo',
        heading: 'Actualización sobre tu solicitud de reemplazo',
        intro:
          fields.resolutionStatus === 'approved'
            ? 'Tu solicitud de reemplazo fue aprobada.'
            : fields.resolutionStatus === 'rejected'
              ? 'Tu solicitud de reemplazo fue revisada por liderazgo.'
              : 'Hay una actualización en el estado de tu reemplazo.',
        ctaLabel: 'Ver Reemplazos',
        defaultSubject: fields.eventName
          ? `Resolución de reemplazo — ${fields.eventName}`
          : 'Resolución de reemplazo — Viña Connect',
        highlightArrival: false,
      };
    case 'service_reminder':
      return {
        eyebrow: 'Recordatorio de servicio',
        heading: 'Tu turno de servicio se acerca',
        intro:
          'Te recordamos los detalles de tu próximo servicio para que puedas organizarte con anticipación y llegar a la hora de citación indicada.',
        ctaLabel: 'Abrir Mis turnos',
        defaultSubject: fields.eventName
          ? `Recordatorio de servicio: ${fields.eventName}`
          : 'Recordatorio de tu próximo servicio — Viña Connect',
        highlightArrival: true,
      };
    default:
      return {
        eyebrow: 'Aviso operativo',
        heading: 'Tienes una notificación en Viña Connect',
        intro:
          'Se registró una actualización vinculada a tu servicio ministerial. Inicia sesión en la plataforma para revisar los detalles completos.',
        ctaLabel: 'Ir a Viña Connect',
        defaultSubject: 'Notificación de servicio — Viña Connect',
        highlightArrival: false,
      };
  }
}

export function renderEmailFromJob(input: {
  job: Pick<ClaimedEmailJob, 'job_type' | 'subject' | 'payload'>;
  appPublicUrl: string;
}): RenderedEmailContent {
  const templateKind = resolveEmailTemplateKind(input.job.job_type);
  const fields = extractPayloadFields(input.job.payload, templateKind);
  const descriptor = getTemplateDescriptor(templateKind, fields);
  const ctaHref = buildSafeAppLink(input.appPublicUrl, fields.actionPath);
  const finalSubject =
    input.job.subject && input.job.subject.trim().length > 0
      ? input.job.subject.trim()
      : descriptor.defaultSubject;

  const detailRows: Array<{ label: string; value: string; highlight?: boolean }> = [];
  if (fields.eventName) {
    detailRows.push({ label: 'Reunión', value: fields.eventName });
  }
  if (fields.dateFormatted) {
    detailRows.push({ label: 'Fecha', value: fields.dateFormatted });
  }
  if (fields.ministryName) {
    detailRows.push({ label: 'Ministerio', value: fields.ministryName });
  }
  if (fields.teamName) {
    detailRows.push({ label: 'Equipo', value: fields.teamName });
  }
  if (fields.roleName) {
    detailRows.push({ label: 'Función', value: fields.roleName });
  }
  if (fields.arrivalTime) {
    detailRows.push({
      label: 'Hora de llegada',
      value: `${fields.arrivalTime} hrs (Chile)`,
      highlight: descriptor.highlightArrival,
    });
  }
  if (fields.startsTime) {
    const startDisplay = fields.endsTime
      ? `${fields.startsTime} – ${fields.endsTime} hrs`
      : `${fields.startsTime} hrs`;
    detailRows.push({ label: 'Hora de inicio', value: startDisplay });
  }
  if (fields.location) {
    detailRows.push({ label: 'Lugar', value: fields.location });
  }

  const greetingText = fields.recipientName
    ? `Hola ${fields.recipientName},`
    : 'Hola,';

  const arrivalHighlightHtml =
    descriptor.highlightArrival && fields.arrivalTime
      ? `
        <tr>
          <td style="padding:0 24px 16px 24px;">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#FFF4EC;border:1px solid #F0C4A0;border-left:4px solid #DC8541;border-radius:8px;">
              <tr>
                <td style="padding:14px 16px;">
                  <div style="font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#9A4F17;margin-bottom:4px;">
                    Hora de llegada destacada
                  </div>
                  <div style="font-family:Arial,Helvetica,sans-serif;font-size:20px;font-weight:700;color:#1F1B18;">
                    ${escapeHtml(fields.arrivalTime)} hrs
                  </div>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      `
      : '';

  const rowsHtml =
    detailRows.length > 0
      ? `
        <tr>
          <td style="padding:0 24px 20px 24px;">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#FAF8F5;border:1px solid #E7DFD7;border-radius:8px;">
              ${detailRows
                .map(
                  (row, idx) => `
                <tr>
                  <td style="padding:10px 14px;${idx > 0 ? 'border-top:1px solid #EAE3DC;' : ''}font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#6E655E;width:38%;vertical-align:top;">
                    ${escapeHtml(row.label)}
                  </td>
                  <td style="padding:10px 14px;${idx > 0 ? 'border-top:1px solid #EAE3DC;' : ''}font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:${row.highlight ? '700' : '600'};color:${row.highlight ? '#9A4F17' : '#1F1B18'};vertical-align:top;">
                    ${escapeHtml(row.value)}
                  </td>
                </tr>`
                )
                .join('')}
            </table>
          </td>
        </tr>
      `
      : '';

  const messageBlockHtml = fields.messageBody
    ? `
        <tr>
          <td style="padding:0 24px 18px 24px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#3D3631;">
            ${escapeHtml(fields.messageBody)}
          </td>
        </tr>
      `
    : '';

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(finalSubject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F4EFEA;-webkit-text-size-adjust:100%;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F4EFEA;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#FFFFFF;border:1px solid #E7DFD7;border-radius:12px;overflow:hidden;">
          <tr>
            <td style="background-color:#1F1B18;padding:20px 24px;">
              <div style="font-family:Arial,Helvetica,sans-serif;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#EAB184;font-weight:700;">
                Iglesia Viña Los Ángeles
              </div>
              <div style="font-family:Arial,Helvetica,sans-serif;font-size:20px;color:#FFFFFF;font-weight:700;margin-top:4px;">
                Viña Connect
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 24px 10px 24px;">
              <div style="font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#DC8541;margin-bottom:6px;">
                ${escapeHtml(descriptor.eyebrow)}
              </div>
              <h1 style="margin:0 0 12px 0;font-family:Arial,Helvetica,sans-serif;font-size:21px;line-height:1.3;color:#1F1B18;">
                ${escapeHtml(descriptor.heading)}
              </h1>
              <p style="margin:0 0 10px 0;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#3D3631;">
                ${escapeHtml(greetingText)}
              </p>
              <p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#554E48;">
                ${escapeHtml(descriptor.intro)}
              </p>
            </td>
          </tr>
          ${arrivalHighlightHtml}
          ${rowsHtml}
          ${messageBlockHtml}
          <tr>
            <td style="padding:4px 24px 24px 24px;">
              <table role="presentation" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="border-radius:8px;background-color:#DC8541;">
                    <a href="${escapeHtml(ctaHref)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 22px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:700;color:#FFFFFF;text-decoration:none;">
                      ${escapeHtml(descriptor.ctaLabel)}
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin:12px 0 0 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#6E655E;">
                Para confirmar, rechazar o gestionar turnos deberás iniciar sesión en tu cuenta personal de Viña Connect.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color:#FAF8F5;border-top:1px solid #E7DFD7;padding:16px 24px;">
              <p style="margin:0 0 4px 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#6E655E;font-weight:700;">
                Viña Connect · Coordinación Ministerial
              </p>
              <p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.5;color:#8A8179;">
                Iglesia Viña Los Ángeles · Horario de referencia: America/Santiago. Este correo es informativo y no ejecuta acciones automáticas al abrir enlaces.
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
    `VIÑA CONNECT — IGLESIA VIÑA LOS ÁNGELES`,
    descriptor.eyebrow.toUpperCase(),
    '',
    descriptor.heading,
    '',
    greetingText,
    descriptor.intro,
  ];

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
    '(Debes iniciar sesión en Viña Connect para confirmar, rechazar o gestionar turnos.)',
    '',
    'Horario de referencia: America/Santiago · Iglesia Viña Los Ángeles'
  );

  return {
    templateKind,
    subject: finalSubject,
    html,
    text: textLines.join('\n'),
  };
}

/**
 * Genera datos completamente sintéticos para pruebas controladas en modo test.
 * Nunca lee datos ni correos reales de servidores.
 */
export function buildSyntheticTestJob(
  choice: TestEmailTemplateChoice = 'assignment'
): Pick<ClaimedEmailJob, 'job_type' | 'subject' | 'payload'> {
  const referenceStart = new Date(Date.now() + 72 * 60 * 60 * 1000);
  referenceStart.setUTCHours(14, 0, 0, 0);
  const referenceArrival = new Date(referenceStart.getTime() - 60 * 60 * 1000);
  const referenceEnd = new Date(referenceStart.getTime() + 2 * 60 * 60 * 1000);

  if (choice === 'reminder') {
    return {
      job_type: 'service_reminder',
      subject: '[PRUEBA CONTROLADA] Recordatorio de servicio — Viña Connect',
      payload: {
        recipient_name: 'Servidor de Prueba',
        event_name: 'Reunión Dominical de Prueba',
        ministry_name: 'Alabanza (Prueba)',
        team_name: 'Equipo de Prueba',
        role_name: 'Sonido y Mezcla (Prueba)',
        arrival_at: referenceArrival.toISOString(),
        starts_at: referenceStart.toISOString(),
        ends_at: referenceEnd.toISOString(),
        location: 'Templo Principal (Dato sintético de prueba)',
        action_url: '/mis-turnos',
        message:
          'Este correo fue generado exclusivamente con datos sintéticos desde EMAIL_WORKER_MODE=test.',
      },
    };
  }

  return {
    job_type: 'new_assignment',
    subject: '[PRUEBA CONTROLADA] Nueva asignación de servicio — Viña Connect',
    payload: {
      recipient_name: 'Servidor de Prueba',
      event_name: 'Reunión General de Prueba',
      ministry_name: 'Hospitalidad (Prueba)',
      team_name: 'Bienvenida (Prueba)',
      role_name: 'Anfitrión de Puerta (Prueba)',
      arrival_at: referenceArrival.toISOString(),
      starts_at: referenceStart.toISOString(),
      ends_at: referenceEnd.toISOString(),
      location: 'Acceso Norte (Dato sintético de prueba)',
      action_url: '/mis-turnos',
      message:
        'Esta es una prueba controlada sin lectura de datos reales ni modificación de notification_jobs.',
    },
  };
}
