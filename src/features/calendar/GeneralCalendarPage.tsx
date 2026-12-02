import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  addDays,
  addMonths,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
  subMonths,
} from 'date-fns';
import { es } from 'date-fns/locale';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, MapPin, Users } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { ConfirmationBadge } from '../../components/ui/StatusBadge';
import { usePlatform } from '../../contexts/PlatformContext';
import { formatDateLongEs, formatDateShortEs, getTodayLocalSantiago } from '../../utils/datetime';

type ViewMode = 'month' | 'week' | 'day' | 'agenda';

export const GeneralCalendarPage: React.FC = () => {
  const { db, currentUser } = usePlatform();
  const todayLocal = getTodayLocalSantiago();

  const [viewMode, setViewMode] = useState<ViewMode>('month');
  const [cursorDate, setCursorDate] = useState<Date>(() => parseISO('2026-12-06T12:00:00Z'));
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [filterMinistryId, setFilterMinistryId] = useState<string>('all');
  const [filterEventType, setFilterEventType] = useState<string>('all');
  const [filterTime, setFilterTime] = useState<string>('all');

  // Solo eventos programados y asignaciones PUBLICADAS (nunca borradores ni indisponibilidades privadas)
  const filteredEvents = useMemo(() => {
    if (!db) return [];
    return db.events
      .filter((ev) => {
        if (ev.status === 'cancelled') return false;
        if (filterEventType !== 'all' && ev.event_type !== filterEventType) return false;
        if (filterTime !== 'all') {
          const hour = Number(ev.start_time_local.slice(0, 2));
          if (filterTime === 'morning' && hour >= 12) return false;
          if (filterTime === 'afternoon' && (hour < 12 || hour >= 18)) return false;
          if (filterTime === 'evening' && hour < 18) return false;
        }
        if (filterMinistryId !== 'all') {
          const participates = db.eventMinistries.some(
            (em) => em.event_id === ev.id && em.ministry_id === filterMinistryId
          );
          if (!participates) return false;
        }
        return true;
      })
      .sort((a, b) => a.starts_at_utc.localeCompare(b.starts_at_utc));
  }, [db, filterEventType, filterMinistryId, filterTime]);

  if (!db || !currentUser) return null;

  const activeMinistries = db.ministries.filter((m) => m.status === 'active');
  const cursorStr = format(cursorDate, 'yyyy-MM-dd');

  const selectedEvent =
    filteredEvents.find((e) => e.id === selectedEventId) ??
    filteredEvents.find((e) => e.date_local >= todayLocal) ??
    filteredEvents[0] ??
    null;

  // Asignaciones públicas del evento seleccionado (solo publicadas)
  const selectedEventPublicAssignments = selectedEvent
    ? db.assignments.filter(
        (a) =>
          a.event_id === selectedEvent.id &&
          !a.is_draft &&
          a.profile_id !== null &&
          a.confirmation_status !== 'cancelled' &&
          a.confirmation_status !== 'rejected' &&
          (filterMinistryId === 'all' || a.ministry_id === filterMinistryId)
      )
    : [];

  // Días del mes para la vista mensual
  const monthStart = startOfMonth(cursorDate);
  const monthEnd = endOfMonth(cursorDate);
  const gridStart = startOfWeek(monthStart, { weekStartsOn: 1 });
  const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 1 });
  const monthDays: Date[] = [];
  for (let d = gridStart; d <= gridEnd; d = addDays(d, 1)) {
    monthDays.push(d);
  }

  // Días de la semana para vista semanal
  const weekStart = startOfWeek(cursorDate, { weekStartsOn: 1 });
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  return (
    <AppShell
      title="Calendario general de la iglesia"
      subtitle="Reuniones programadas y equipos publicados (los borradores e indisponibilidades privadas no son visibles)"
      headerActions={
        <div className="inline-flex rounded-lg border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface p-0.5">
          {(
            [
              { key: 'month', label: 'Mes' },
              { key: 'week', label: 'Semana' },
              { key: 'day', label: 'Día' },
              { key: 'agenda', label: 'Agenda' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setViewMode(tab.key)}
              className={`px-gutter-sm py-1 rounded font-label text-label-md transition-colors ${
                viewMode === tab.key
                  ? 'bg-light-primary text-light-on-primary'
                  : 'text-light-on-surface-muted hover:text-light-on-surface'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      }
    >
      <div className="flex flex-col gap-gutter-md">
        {/* Filtros y navegación de período */}
        <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-wrap items-center justify-between gap-gutter-md">
          <div className="flex items-center gap-gutter-sm">
            <button
              type="button"
              onClick={() =>
                setCursorDate((d) =>
                  viewMode === 'month' ? subMonths(d, 1) : addDays(d, viewMode === 'week' ? -7 : -1)
                )
              }
              aria-label="Período anterior"
              className="p-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <h2 className="font-title text-title-lg capitalize min-w-44 text-center">
              {viewMode === 'day'
                ? formatDateLongEs(cursorStr)
                : format(cursorDate, 'MMMM yyyy', { locale: es })}
            </h2>
            <button
              type="button"
              onClick={() =>
                setCursorDate((d) =>
                  viewMode === 'month' ? addMonths(d, 1) : addDays(d, viewMode === 'week' ? 7 : 1)
                )
              }
              aria-label="Período siguiente"
              className="p-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-gutter-sm">
            <select
              aria-label="Filtrar por ministerio"
              value={filterMinistryId}
              onChange={(e) => setFilterMinistryId(e.target.value)}
              className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-body-md"
            >
              <option value="all">Todos los ministerios</option>
              {activeMinistries.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por tipo de evento"
              value={filterEventType}
              onChange={(e) => setFilterEventType(e.target.value)}
              className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-body-md"
            >
              <option value="all">Todos los tipos</option>
              <option value="Reunión dominical">Reunión dominical</option>
              <option value="Ensayo">Ensayo</option>
              <option value="Reunión especial">Reunión especial</option>
              <option value="Conferencia">Conferencia</option>
            </select>

            <select
              aria-label="Filtrar por franja horaria"
              value={filterTime}
              onChange={(e) => setFilterTime(e.target.value)}
              className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-body-md"
            >
              <option value="all">Cualquier horario</option>
              <option value="morning">Mañana (antes 12:00)</option>
              <option value="afternoon">Tarde (12:00–17:59)</option>
              <option value="evening">Noche (18:00+)</option>
            </select>
          </div>
        </section>

        {/* Contenedor principal: Calendario + panel lateral */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-gutter-lg items-start">
          <div className="lg:col-span-2 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md">
            {viewMode === 'month' && (
              <div>
                <div className="grid grid-cols-7 gap-1 text-center font-label text-label-sm text-light-on-surface-muted pb-gutter-xs border-b border-light-outline dark:border-dark-outline">
                  {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((d) => (
                    <div key={d}>{d}</div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1 pt-gutter-xs">
                  {monthDays.map((day) => {
                    const dayStr = format(day, 'yyyy-MM-dd');
                    const dayEvents = filteredEvents.filter((e) => e.date_local === dayStr);
                    const inMonth = isSameMonth(day, cursorDate);
                    return (
                      <div
                        key={dayStr}
                        className={`min-h-24 rounded-lg border p-1 flex flex-col gap-1 ${
                          inMonth
                            ? 'border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated'
                            : 'border-transparent bg-light-surface-subtle/50 dark:bg-dark-surface/40 opacity-50'
                        }`}
                      >
                        <span className="font-label text-label-sm tabular-nums text-right block px-1">
                          {format(day, 'd')}
                        </span>
                        {dayEvents.map((ev) => {
                          const isSelected = selectedEvent?.id === ev.id;
                          return (
                            <button
                              key={ev.id}
                              type="button"
                              onClick={() => setSelectedEventId(ev.id)}
                              className={`w-full text-left px-1.5 py-0.5 rounded text-label-sm truncate tabular-nums transition-colors ${
                                isSelected
                                  ? 'bg-light-primary text-light-on-primary'
                                  : 'bg-light-primary-container/70 dark:bg-dark-primary-container/70 text-light-on-primary-container dark:text-dark-on-primary-container hover:opacity-90'
                              }`}
                            >
                              {ev.start_time_local} {ev.title}
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {viewMode === 'week' && (
              <div className="grid grid-cols-1 sm:grid-cols-7 gap-gutter-xs">
                {weekDays.map((day) => {
                  const dayStr = format(day, 'yyyy-MM-dd');
                  const dayEvents = filteredEvents.filter((e) => e.date_local === dayStr);
                  return (
                    <div
                      key={dayStr}
                      className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-xs flex flex-col gap-gutter-xs min-h-40"
                    >
                      <span className="font-label text-label-sm text-light-on-surface-muted border-b border-light-outline pb-1">
                        {formatDateShortEs(dayStr)}
                      </span>
                      {dayEvents.length === 0 ? (
                        <span className="text-label-sm text-light-on-surface-muted/60">—</span>
                      ) : (
                        dayEvents.map((ev) => (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => setSelectedEventId(ev.id)}
                            className={`text-left p-1.5 rounded text-label-sm border ${
                              selectedEvent?.id === ev.id
                                ? 'border-light-primary bg-light-primary-container/40'
                                : 'border-light-outline dark:border-dark-outline'
                            }`}
                          >
                            <span className="block font-semibold tabular-nums">{ev.start_time_local}</span>
                            <span className="block truncate">{ev.title}</span>
                          </button>
                        ))
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {viewMode === 'day' && (
              <div className="flex flex-col gap-gutter-sm">
                <h3 className="font-title text-title-md">{formatDateLongEs(cursorStr)}</h3>
                {filteredEvents.filter((e) => e.date_local === cursorStr).length === 0 ? (
                  <p className="text-body-md text-light-on-surface-muted">
                    No hay reuniones programadas en esta fecha.
                  </p>
                ) : (
                  filteredEvents
                    .filter((e) => e.date_local === cursorStr)
                    .map((ev) => (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => setSelectedEventId(ev.id)}
                        className="p-gutter-md rounded-lg border border-light-outline dark:border-dark-outline text-left flex items-center justify-between hover:border-light-primary"
                      >
                        <div>
                          <p className="font-title text-title-md">{ev.title}</p>
                          <p className="text-body-md text-light-on-surface-muted tabular-nums">
                            {ev.start_time_local} – {ev.end_time_local} · {ev.location}
                          </p>
                        </div>
                        <span className="font-label text-label-sm text-light-primary">Ver equipos</span>
                      </button>
                    ))
                )}
              </div>
            )}

            {viewMode === 'agenda' && (
              <div className="divide-y divide-light-outline dark:divide-dark-outline">
                {filteredEvents.length === 0 ? (
                  <p className="text-body-md text-light-on-surface-muted py-gutter-md">
                    No hay eventos que coincidan con los filtros seleccionados.
                  </p>
                ) : (
                  filteredEvents.map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => setSelectedEventId(ev.id)}
                      className={`w-full text-left py-gutter-sm px-gutter-xs flex items-center justify-between gap-gutter-sm rounded ${
                        selectedEvent?.id === ev.id
                          ? 'bg-light-primary-container/30 dark:bg-dark-primary-container/30'
                          : 'hover:bg-light-surface-subtle/50 dark:hover:bg-dark-surface/50'
                      }`}
                    >
                      <div>
                        <p className="font-title text-title-md">{ev.title}</p>
                        <p className="text-body-md text-light-on-surface-muted tabular-nums">
                          {formatDateShortEs(ev.date_local)} · {ev.start_time_local} – {ev.end_time_local} · {ev.location}
                        </p>
                      </div>
                      <span className="px-gutter-sm py-0.5 rounded bg-light-surface-subtle dark:bg-dark-surface text-label-sm">
                        {ev.event_type}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Panel lateral de detalle de reunión */}
          <aside className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
            {selectedEvent ? (
              <>
                <div>
                  <span className="font-label text-label-sm text-light-primary uppercase">
                    {selectedEvent.event_type}
                  </span>
                  <h2 className="font-headline text-headline-md mt-0.5">{selectedEvent.title}</h2>
                  <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums flex items-center gap-1 mt-1">
                    <CalendarIcon className="w-4 h-4 shrink-0" />
                    <span>
                      {formatDateLongEs(selectedEvent.date_local)} · {selectedEvent.start_time_local}–
                      {selectedEvent.end_time_local}
                    </span>
                  </p>
                  <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted flex items-center gap-1 mt-0.5">
                    <MapPin className="w-4 h-4 shrink-0" />
                    <span>{selectedEvent.location}</span>
                  </p>
                </div>

                <div className="border-t border-light-outline dark:border-dark-outline pt-gutter-sm flex flex-col gap-gutter-xs">
                  <div className="flex items-center justify-between">
                    <h3 className="font-title text-title-md flex items-center gap-1">
                      <Users className="w-4 h-4 text-light-primary" />
                      <span>Equipos publicados</span>
                    </h3>
                    <span className="text-label-sm text-light-on-surface-muted tabular-nums">
                      {selectedEventPublicAssignments.length}
                    </span>
                  </div>

                  {selectedEventPublicAssignments.length === 0 ? (
                    <p className="text-body-md text-light-on-surface-muted">
                      Planificación aún no publicada para esta reunión.
                    </p>
                  ) : (
                    <div className="divide-y divide-light-outline dark:divide-dark-outline max-h-80 overflow-y-auto">
                      {selectedEventPublicAssignments.map((a) => {
                        const prof = db.profiles.find((p) => p.id === a.profile_id);
                        const role = db.serviceRoles.find((r) => r.id === a.service_role_id);
                        const min = db.ministries.find((m) => m.id === a.ministry_id);
                        return (
                          <div key={a.id} className="py-gutter-xs flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-title text-title-md truncate">{prof?.full_name}</p>
                              <p className="text-label-sm text-light-on-surface-muted truncate">
                                {min?.name} · {role?.name}
                              </p>
                            </div>
                            <ConfirmationBadge status={a.confirmation_status} />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <Link
                  to={`/eventos/${selectedEvent.id}`}
                  className="w-full text-center px-gutter-md py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
                >
                  Ver ficha completa de reunión
                </Link>
              </>
            ) : (
              <p className="text-body-md text-light-on-surface-muted">
                Selecciona una reunión en el calendario para ver sus equipos publicados.
              </p>
            )}
          </aside>
        </div>
      </div>
    </AppShell>
  );
};
