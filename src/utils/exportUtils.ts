import type { Assignment, Event, Ministry, Profile, ServiceRole } from '../types/domain';
import { CHURCH_TIMEZONE, formatDateShortEs } from './datetime';

function toGoogleCalendarTimestamp(utcIso: string): string {
  const d = new Date(utcIso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T` +
    `${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  );
}

/**
 * Genera enlace directo para agregar un turno a Google Calendar sin requerir OAuth privado.
 * Incluye únicamente información del propio turno (sin datos privados de otros servidores).
 */
export function buildGoogleCalendarEventUrl(params: {
  assignment: Assignment;
  event: Event;
  ministry: Ministry | undefined;
  role: ServiceRole | undefined;
}): string {
  const { assignment, event, ministry, role } = params;
  const title = `Servicio ${ministry?.name ?? 'Ministerio'} — ${role?.name ?? 'Turno'}`;
  const details = [
    `Evento: ${event.title}`,
    `Ministerio: ${ministry?.name ?? ''}`,
    `Función: ${role?.name ?? ''}`,
    `Hora de llegada: ${assignment.arrival_time_local} (${CHURCH_TIMEZONE})`,
    `Horario de reunión: ${assignment.start_time_local} – ${assignment.end_time_local}`,
  ].join('\n');

  const query = new URLSearchParams({
    action: 'TEMPLATE',
    text: title,
    dates: `${toGoogleCalendarTimestamp(assignment.arrival_at_utc)}/${toGoogleCalendarTimestamp(assignment.ends_at_utc)}`,
    location: event.location,
    details,
    ctz: CHURCH_TIMEZONE,
  });
  return `https://calendar.google.com/calendar/render?${query.toString()}`;
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

/**
 * Genera archivo .ICS RFC 5545 con identificadores UID estables para Apple Calendar, Outlook y otros.
 */
export function buildPersonalShiftsIcs(params: {
  items: Array<{
    assignment: Assignment;
    event: Event;
    ministry?: Ministry;
    role?: ServiceRole;
  }>;
}): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Vina Connect//Iglesia Vina Los Angeles//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Viña Connect — Mis Turnos',
    `X-WR-TIMEZONE:${CHURCH_TIMEZONE}`,
  ];

  const nowStamp = toGoogleCalendarTimestamp(new Date().toISOString());

  for (const { assignment, event, ministry, role } of params.items) {
    const uid = `vc-shift-${assignment.id}@vinalosangeles.cl`;
    const summary = `${ministry?.name ?? 'Servicio'} · ${role?.name ?? 'Turno'} (${event.title})`;
    const description = `Llegada: ${assignment.arrival_time_local} | Reunión: ${assignment.start_time_local}–${assignment.end_time_local} | Ministerio: ${ministry?.name ?? ''}`;

    lines.push(
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART:${toGoogleCalendarTimestamp(assignment.arrival_at_utc)}`,
      `DTEND:${toGoogleCalendarTimestamp(assignment.ends_at_utc)}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      `LOCATION:${escapeIcsText(event.location)}`,
      `DESCRIPTION:${escapeIcsText(description)}`,
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export interface SupabaseCalendarExportItem {
  assignmentId: string;
  eventName: string;
  ministryName: string;
  roleName: string;
  location: string | null;
  arrivalAtUtc: string;
  startsAtUtc: string;
  endsAtUtc: string;
  arrivalTimeLocal: string;
  startTimeLocal: string;
  endTimeLocal: string;
}

export function buildSupabaseGoogleCalendarEventUrl(
  item: SupabaseCalendarExportItem
): string {
  const title = `Servicio ${item.ministryName} — ${item.roleName}`;
  const details = [
    `Evento: ${item.eventName}`,
    `Ministerio: ${item.ministryName}`,
    `Función: ${item.roleName}`,
    `Hora de llegada: ${item.arrivalTimeLocal} (${CHURCH_TIMEZONE})`,
    `Horario de reunión: ${item.startTimeLocal} – ${item.endTimeLocal}`,
  ].join('\n');

  const query = new URLSearchParams({
    action: 'TEMPLATE',
    text: title,
    dates: `${toGoogleCalendarTimestamp(item.arrivalAtUtc)}/${toGoogleCalendarTimestamp(item.endsAtUtc)}`,
    location: item.location ?? '',
    details,
    ctz: CHURCH_TIMEZONE,
  });
  return `https://calendar.google.com/calendar/render?${query.toString()}`;
}

export function buildSupabasePersonalShiftsIcs(
  items: SupabaseCalendarExportItem[]
): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Vina Connect//Iglesia Vina Los Angeles//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Viña Connect — Mis Turnos',
    `X-WR-TIMEZONE:${CHURCH_TIMEZONE}`,
  ];

  const nowStamp = toGoogleCalendarTimestamp(new Date().toISOString());

  for (const item of items) {
    const uid = `vc-shift-${item.assignmentId}@vinalosangeles.cl`;
    const summary = `${item.ministryName} · ${item.roleName} (${item.eventName})`;
    const description = `Llegada: ${item.arrivalTimeLocal} | Reunión: ${item.startTimeLocal}–${item.endTimeLocal} | Ministerio: ${item.ministryName}`;

    lines.push(
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART:${toGoogleCalendarTimestamp(item.arrivalAtUtc)}`,
      `DTEND:${toGoogleCalendarTimestamp(item.endsAtUtc)}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      `LOCATION:${escapeIcsText(item.location ?? '')}`,
      `DESCRIPTION:${escapeIcsText(description)}`,
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Exporta la matriz de planificación a formato Excel SpreadsheetML (.xls) compatible con Excel y LibreOffice.
 */
export function exportPlannerToExcel(params: {
  ministryName: string;
  events: Event[];
  roles: ServiceRole[];
  assignments: Assignment[];
  profiles: Profile[];
}): void {
  const { ministryName, events, roles, assignments, profiles } = params;
  const profileMap = new Map(profiles.map((p) => [p.id, p.full_name]));

  const headerCells = [
    '<Cell><Data ss:Type="String">Función</Data></Cell>',
    ...events.map(
      (e) =>
        `<Cell><Data ss:Type="String">${escapeXml(`${formatDateShortEs(e.date_local)} ${e.start_time_local} — ${e.title}`)}</Data></Cell>`
    ),
  ].join('');

  const rowsXml = roles
    .map((role) => {
      const cells = events.map((ev) => {
        const slotAssignments = assignments.filter(
          (a) =>
            a.event_id === ev.id &&
            a.service_role_id === role.id &&
            a.confirmation_status !== 'cancelled' &&
            a.confirmation_status !== 'rejected'
        );
        const text =
          slotAssignments.length === 0
            ? 'Vacante'
            : slotAssignments
                .map((a) => (a.profile_id ? profileMap.get(a.profile_id) ?? 'Servidor' : 'Vacante'))
                .join(', ');
        return `<Cell><Data ss:Type="String">${escapeXml(text)}</Data></Cell>`;
      });
      return `<Row><Cell><Data ss:Type="String">${escapeXml(role.name)}</Data></Cell>${cells.join('')}</Row>`;
    })
    .join('');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet ss:Name="${escapeXml(ministryName.slice(0, 30))}">
    <Table>
      <Row>${headerCells}</Row>
      ${rowsXml}
    </Table>
  </Worksheet>
</Workbook>`;

  const safeName = ministryName.toLowerCase().replace(/[^a-z0-9]+/gi, '-');
  downloadTextFile(`planificacion-${safeName}.xls`, xml, 'application/vnd.ms-excel;charset=utf-8');
}

export function exportSupabasePlannerToExcel(params: {
  ministryName: string;
  events: Array<{ id: string; dateLocal: string; startTimeLocal: string; name: string }>;
  roles: Array<{ id: string; name: string }>;
  requirements: Array<{
    event_id: string;
    service_role_id: string;
    required_count: number;
  }>;
  assignments: Array<{
    event_id: string;
    service_role_id: string;
    user_id: string | null;
    slot_number: number;
    status: string;
  }>;
  profilesById: Record<string, { full_name: string }>;
}): void {
  const { ministryName, events, roles, requirements, assignments, profilesById } = params;

  const headerCells = [
    '<Cell><Data ss:Type="String">Función</Data></Cell>',
    ...events.map(
      (e) =>
        `<Cell><Data ss:Type="String">${escapeXml(
          `${formatDateShortEs(e.dateLocal)} ${e.startTimeLocal} — ${e.name}`
        )}</Data></Cell>`
    ),
  ].join('');

  const rowsXml = roles
    .map((role) => {
      const cells = events.map((ev) => {
        const reqsForRole = requirements.filter(
          (r) => r.event_id === ev.id && r.service_role_id === role.id
        );
        const slotAssignments = assignments.filter(
          (a) =>
            a.event_id === ev.id &&
            a.service_role_id === role.id &&
            a.status !== 'cancelled' &&
            a.status !== 'rejected'
        );

        let text = 'No requerida';
        if (reqsForRole.length > 0 || slotAssignments.length > 0) {
          const totalReq = reqsForRole.reduce((sum, r) => sum + r.required_count, 0);
          const names = slotAssignments
            .filter((a) => a.user_id)
            .sort((a, b) => a.slot_number - b.slot_number)
            .map((a) =>
              a.user_id ? profilesById[a.user_id]?.full_name ?? 'Servidor' : 'Vacante'
            );
          const vacantCount = Math.max(0, totalReq - names.length);
          if (names.length === 0) {
            text = `Vacante (${totalReq})`;
          } else if (vacantCount > 0) {
            text = `${names.join(', ')} (+${vacantCount} vacante${vacantCount > 1 ? 's' : ''})`;
          } else {
            text = names.join(', ');
          }
        }
        return `<Cell><Data ss:Type="String">${escapeXml(text)}</Data></Cell>`;
      });
      return `<Row><Cell><Data ss:Type="String">${escapeXml(role.name)}</Data></Cell>${cells.join('')}</Row>`;
    })
    .join('');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet ss:Name="${escapeXml(ministryName.slice(0, 30))}">
    <Table>
      <Row>${headerCells}</Row>
      ${rowsXml}
    </Table>
  </Worksheet>
</Workbook>`;

  const safeName = ministryName.toLowerCase().replace(/[^a-z0-9]+/gi, '-');
  downloadTextFile(`planificacion-${safeName}.xls`, xml, 'application/vnd.ms-excel;charset=utf-8');
}

export function triggerPrintablePdfReport(): void {
  if (typeof window !== 'undefined' && typeof window.print === 'function') {
    window.print();
  }
}
