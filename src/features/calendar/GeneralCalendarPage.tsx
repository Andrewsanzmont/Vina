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
import {
  AlertCircle,
  Calendar as CalendarIcon,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  MapPin,
  RefreshCw,
  Repeat,
  Users,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { EmptyState } from '../../components/ui/EmptyState';
import { ModuleNotEnabledNotice } from '../../components/ui/ModuleNotEnabledNotice';
import { ConfirmationBadge } from '../../components/ui/StatusBadge';
import { usePlatform } from '../../contexts/PlatformContext';
import { useSupabaseEvents } from '../../hooks/useSupabaseEvents';
import { useSupabaseMinistries } from '../../hooks/useSupabaseMinistries';
import { canCreateEvent } from '../../services/permissions';
import {
  EVENT_TYPE_PRESETS,
  formatSupabaseEventLocalTimes,
} from '../../services/supabase/supabaseEventsService';
import type { SupabaseEventStatus } from '../../types/domain';
import { formatDateLongEs, formatDateShortEs, getTodayLocalSantiago } from '../../utils/datetime';

type ViewMode = 'month' | 'week' | 'day' | 'agenda';

export function parseYmdLocalNoon(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function formatDateKeyLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const GeneralCalendarPage: React.FC = () => {
  const { isSupabaseAuth, isSupabaseEvents, currentUser } = usePlatform();
  if (isSupabaseEvents) {
    if (!currentUser) return null;
    return <SupabaseGeneralCalendarPage />;
  }
  if (isSupabaseAuth) {
    if (!currentUser) return null;
    return (
      <AppShell
        title="Calendario general de la iglesia"
        subtitle="Reuniones programadas y equipos publicados en Iglesia Viña Los Ángeles"
      >
        <ModuleNotEnabledNotice
          title="Calendario y reuniones aún no conectados a Supabase"
          description="El módulo de reuniones y calendario institucional todavía no está conectado a Supabase en esta etapa. Para proteger la información real de la iglesia, no se muestran reuniones ni equipos ficticios."
        />
      </AppShell>
    );
  }
  return <DemoGeneralCalendarPage />;
};

function getSupabaseEventStatusLabel(status: SupabaseEventStatus): string {
  switch (status) {
    case 'cancelled':
      return 'Cancelada';
    case 'completed':
      return 'Finalizada';
    default:
      return 'Programada';
  }
}

function getSupabaseEventStatusBadgeClass(status: SupabaseEventStatus): string {
  switch (status) {
    case 'cancelled':
      return 'bg-light-error-container text-light-on-error-container dark:bg-dark-error-container dark:text-dark-on-error-container';
    case 'completed':
      return 'bg-light-surface-subtle text-light-on-surface-muted dark:bg-dark-surface dark:text-dark-on-surface-muted';
    default:
      return 'bg-light-success-container text-light-on-success-container dark:bg-dark-success-container dark:text-dark-on-success-container';
  }
}

const SupabaseGeneralCalendarPage: React.FC = () => {
  const { currentUser, currentPermissions } = usePlatform();
  const {
    events,
    eventMinistries,
    publishedRevisions,
    publishedAssignments,
    isLoading,
    error,
    refetch,
  } = useSupabaseEvents();
  const { ministries, serviceRoles, profilesById } = useSupabaseMinistries();

  const todayLocal = getTodayLocalSantiago();
  const [viewMode, setViewMode] = useState<ViewMode>('month');
  const [cursorDate, setCursorDate] = useState<Date>(() =>
    parseYmdLocalNoon(getTodayLocalSantiago())
  );
  const [selectedDateLocal, setSelectedDateLocal] = useState<string>(() =>
    getTodayLocalSantiago()
  );
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [filterMinistryId, setFilterMinistryId] = useState<string>('all');
  const [filterEventType, setFilterEventType] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');

  const canManage = canCreateEvent(currentUser, currentPermissions);
  const activeMinistries = useMemo(
    () => ministries.filter((m) => m.status === 'active').sort((a, b) => a.name.localeCompare(b.name, 'es')),
    [ministries]
  );

  const eventMinistryMap = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const em of eventMinistries) {
      const list = map.get(em.event_id) ?? [];
      list.push(em.ministry_id);
      map.set(em.event_id, list);
    }
    return map;
  }, [eventMinistries]);

  const publishedEventSet = useMemo(() => {
    const set = new Set<string>();
    for (const rev of publishedRevisions) {
      if (rev.status === 'published') set.add(rev.event_id);
    }
    return set;
  }, [publishedRevisions]);

  const availableEventTypes = useMemo(() => {
    const set = new Set<string>(EVENT_TYPE_PRESETS);
    for (const ev of events) {
      if (ev.event_type?.trim()) set.add(ev.event_type.trim());
    }
    return Array.from(set);
  }, [events]);

  const enrichedEvents = useMemo(() => {
    return events.map((ev) => ({
      raw: ev,
      local: formatSupabaseEventLocalTimes(ev),
      ministryIds: eventMinistryMap.get(ev.id) ?? [],
      hasPublishedTeams: publishedEventSet.has(ev.id),
    }));
  }, [events, eventMinistryMap, publishedEventSet]);

  const filteredEvents = useMemo(() => {
    return enrichedEvents.filter((item) => {
      if (filterStatus !== 'all' && item.raw.status !== filterStatus) return false;
      if (
        filterEventType !== 'all' &&
        (item.raw.event_type ?? '').trim() !== filterEventType
      ) {
        return false;
      }
      if (filterMinistryId !== 'all' && !item.ministryIds.includes(filterMinistryId)) {
        return false;
      }
      return true;
    });
  }, [enrichedEvents, filterStatus, filterEventType, filterMinistryId]);

  if (!currentUser) return null;

  const cursorStr = formatDateKeyLocal(cursorDate);
  const hasActiveFilters =
    filterMinistryId !== 'all' || filterEventType !== 'all' || filterStatus !== 'all';
  const clearFilters = () => {
    setFilterMinistryId('all');
    setFilterEventType('all');
    setFilterStatus('all');
  };

  const selectedEventItem =
    filteredEvents.find((e) => e.raw.id === selectedEventId) ??
    filteredEvents.find((e) => e.local.dateLocal === selectedDateLocal) ??
    filteredEvents.find((e) => e.local.dateLocal >= todayLocal && e.raw.status === 'scheduled') ??
    filteredEvents[0] ??
    null;

  const selectedDayEvents = filteredEvents.filter(
    (e) => e.local.dateLocal === selectedDateLocal
  );

  // Solo asignaciones cuya revisión esté publicada (planning_revisions.status === 'published') y estado visible
  const selectedEventPublicAssignments = selectedEventItem
    ? publishedAssignments.filter(
        (a) =>
          a.event_id === selectedEventItem.raw.id &&
          (filterMinistryId === 'all' || a.ministry_id === filterMinistryId)
      )
    : [];

  const monthStart = startOfMonth(cursorDate);
  const monthEnd = endOfMonth(cursorDate);
  const gridStart = startOfWeek(monthStart, { weekStartsOn: 1 });
  const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 1 });
  const monthDays: Date[] = [];
  for (let d = gridStart; d <= gridEnd; d = addDays(d, 1)) {
    monthDays.push(d);
  }

  const weekStart = startOfWeek(cursorDate, { weekStartsOn: 1 });
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  const goToday = () => {
    const today = getTodayLocalSantiago();
    setCursorDate(parseYmdLocalNoon(today));
    setSelectedDateLocal(today);
  };

  return (
    <AppShell
      title="Calendario general de la iglesia"
      subtitle="Reuniones reales de Iglesia Viña Los Ángeles (horario de Chile) · Solo equipos publicados visibles"
      headerActions={
        <div className="flex flex-wrap items-center gap-gutter-sm">
          {canManage && (
            <>
              <Link
                to="/eventos/recurrentes"
                className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface-subtle"
              >
                <Repeat className="w-4 h-4" />
                <span>Crear reuniones recurrentes</span>
              </Link>
              <Link
                to="/eventos/nuevo"
                className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90"
              >
                <CalendarPlus className="w-4 h-4" />
                <span>Crear evento</span>
              </Link>
            </>
          )}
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
        </div>
      }
    >
      <div className="flex flex-col gap-gutter-md">
        {error && (
          <div className="rounded-xl border border-light-error bg-light-error-container/30 p-gutter-md flex flex-wrap items-center justify-between gap-gutter-sm">
            <div className="flex items-start gap-gutter-sm text-body-md text-light-on-error-container dark:text-dark-on-error-container">
              <AlertCircle className="w-5 h-5 text-light-error shrink-0 mt-0.5" />
              <span>{error.message}</span>
            </div>
            <button
              type="button"
              onClick={() => void refetch()}
              className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-sm"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reintentar</span>
            </button>
          </div>
        )}

        {/* Navegación y filtros */}
        <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-wrap items-center justify-between gap-gutter-md">
          <div className="flex items-center gap-gutter-xs">
            <button
              type="button"
              onClick={() =>
                setCursorDate((d) =>
                  viewMode === 'month' ? subMonths(d, 1) : addDays(d, viewMode === 'week' ? -7 : -1)
                )
              }
              aria-label="Período anterior"
              className="p-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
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
              className="p-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={goToday}
              className="ml-1 px-gutter-sm py-1 rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-sm hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
            >
              Hoy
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
              {availableEventTypes.map((typeName) => (
                <option key={typeName} value={typeName}>
                  {typeName}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por estado"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-body-md"
            >
              <option value="all">Todos los estados</option>
              <option value="scheduled">Programadas</option>
              <option value="completed">Finalizadas</option>
              <option value="cancelled">Canceladas</option>
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="px-gutter-sm py-1 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface-subtle dark:bg-dark-surface font-label text-label-sm hover:opacity-90"
              >
                Limpiar filtros
              </button>
            )}
          </div>
        </section>

        {events.length > 0 && hasActiveFilters && (
          <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle dark:bg-dark-surface px-gutter-md py-gutter-xs flex flex-wrap items-center justify-between gap-gutter-sm text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
            <span className="tabular-nums">
              Mostrando {filteredEvents.length} de {events.length} reuniones según filtros activos.
              {filteredEvents.length === 0
                ? ' Prueba limpiar los filtros para ver todas las series registradas.'
                : ''}
            </span>
            <button
              type="button"
              onClick={clearFilters}
              className="font-label text-label-sm text-light-primary hover:underline"
            >
              Limpiar filtros
            </button>
          </div>
        )}

        {isLoading ? (
          <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-xl text-center text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
            Consultando calendario real en Supabase...
          </div>
        ) : events.length === 0 && !error ? (
          <EmptyState
            title="Aún no hay reuniones registradas"
            description="El calendario de Iglesia Viña Los Ángeles no tiene eventos programados todavía."
            action={
              canManage ? (
                <div className="flex flex-wrap justify-center gap-gutter-sm">
                  <Link
                    to="/eventos/nuevo"
                    className="px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md"
                  >
                    Crear evento
                  </Link>
                  <Link
                    to="/eventos/recurrentes"
                    className="px-gutter-md py-gutter-sm rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
                  >
                    Crear reuniones recurrentes
                  </Link>
                </div>
              ) : undefined
            }
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-gutter-lg items-start">
            <div className="lg:col-span-2 flex flex-col gap-gutter-md">
              <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md">
                {viewMode === 'month' && (
                  <div>
                    <div className="grid grid-cols-7 gap-1 text-center font-label text-label-sm text-light-on-surface-muted pb-gutter-xs border-b border-light-outline dark:border-dark-outline">
                      {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((d) => (
                        <div key={d}>{d}</div>
                      ))}
                    </div>
                    <div className="grid grid-cols-7 gap-1 pt-gutter-xs">
                      {monthDays.map((day) => {
                        const dayStr = formatDateKeyLocal(day);
                        const dayEvents = filteredEvents.filter((e) => e.local.dateLocal === dayStr);
                        const inMonth = isSameMonth(day, cursorDate);
                        const isToday = dayStr === todayLocal;
                        const isDaySelected = dayStr === selectedDateLocal;

                        return (
                          <div
                            key={dayStr}
                            onClick={() => {
                              setSelectedDateLocal(dayStr);
                              if (dayEvents[0]) setSelectedEventId(dayEvents[0].raw.id);
                            }}
                            className={`min-h-14 sm:min-h-24 rounded-lg border p-1 flex flex-col gap-1 cursor-pointer transition-colors ${
                              isDaySelected
                                ? 'border-light-primary bg-light-primary-container/15 dark:bg-dark-primary-container/15'
                                : inMonth
                                ? 'border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated'
                                : 'border-transparent bg-light-surface-subtle/50 dark:bg-dark-surface/40 opacity-50'
                            }`}
                          >
                            <div className="flex items-center justify-between px-0.5">
                              <span
                                className={`font-label text-label-sm tabular-nums ${
                                  isToday
                                    ? 'px-1.5 rounded-full bg-light-primary text-light-on-primary'
                                    : ''
                                }`}
                              >
                                {format(day, 'd')}
                              </span>
                              {dayEvents.length > 0 && (
                                <span className="sm:hidden inline-flex items-center gap-0.5">
                                  {dayEvents.slice(0, 3).map((ev) => (
                                    <span
                                      key={ev.raw.id}
                                      className={`w-1.5 h-1.5 rounded-full ${
                                        ev.raw.status === 'cancelled'
                                          ? 'bg-light-error'
                                          : ev.raw.event_type && ev.raw.event_type !== 'Reunión dominical'
                                          ? 'bg-light-warning'
                                          : 'bg-light-primary'
                                      }`}
                                    />
                                  ))}
                                </span>
                              )}
                            </div>

                            <div className="hidden sm:flex flex-col gap-1">
                              {dayEvents.map((ev) => {
                                const isSelected = selectedEventItem?.raw.id === ev.raw.id;
                                const isCancelled = ev.raw.status === 'cancelled';
                                return (
                                  <button
                                    key={ev.raw.id}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedDateLocal(dayStr);
                                      setSelectedEventId(ev.raw.id);
                                    }}
                                    className={`w-full text-left px-1.5 py-0.5 rounded text-label-sm truncate tabular-nums transition-colors ${
                                      isSelected
                                        ? 'bg-light-primary text-light-on-primary'
                                        : isCancelled
                                        ? 'bg-light-error-container/50 text-light-on-error-container line-through opacity-80'
                                        : 'bg-light-primary-container/70 dark:bg-dark-primary-container/70 text-light-on-primary-container dark:text-dark-on-primary-container hover:opacity-90'
                                    }`}
                                  >
                                    {ev.local.startTimeLocal} {ev.raw.name}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {viewMode === 'week' && (
                  <div className="grid grid-cols-1 sm:grid-cols-7 gap-gutter-xs">
                    {weekDays.map((day) => {
                      const dayStr = formatDateKeyLocal(day);
                      const dayEvents = filteredEvents.filter((e) => e.local.dateLocal === dayStr);
                      return (
                        <div
                          key={dayStr}
                          className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-xs flex flex-col gap-gutter-xs min-h-36"
                        >
                          <span className="font-label text-label-sm text-light-on-surface-muted border-b border-light-outline pb-1">
                            {formatDateShortEs(dayStr)}
                          </span>
                          {dayEvents.length === 0 ? (
                            <span className="text-label-sm text-light-on-surface-muted/60">—</span>
                          ) : (
                            dayEvents.map((ev) => (
                              <button
                                key={ev.raw.id}
                                type="button"
                                onClick={() => {
                                  setSelectedDateLocal(dayStr);
                                  setSelectedEventId(ev.raw.id);
                                }}
                                className={`text-left p-1.5 rounded text-label-sm border ${
                                  selectedEventItem?.raw.id === ev.raw.id
                                    ? 'border-light-primary bg-light-primary-container/40'
                                    : 'border-light-outline dark:border-dark-outline'
                                } ${ev.raw.status === 'cancelled' ? 'opacity-65 line-through' : ''}`}
                              >
                                <span className="block font-semibold tabular-nums">
                                  {ev.local.startTimeLocal}
                                </span>
                                <span className="block truncate">{ev.raw.name}</span>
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
                    {filteredEvents.filter((e) => e.local.dateLocal === cursorStr).length === 0 ? (
                      <p className="text-body-md text-light-on-surface-muted">
                        No hay reuniones registradas para esta fecha.
                      </p>
                    ) : (
                      filteredEvents
                        .filter((e) => e.local.dateLocal === cursorStr)
                        .map((ev) => (
                          <button
                            key={ev.raw.id}
                            type="button"
                            onClick={() => {
                              setSelectedDateLocal(ev.local.dateLocal);
                              setSelectedEventId(ev.raw.id);
                            }}
                            className="p-gutter-md rounded-lg border border-light-outline dark:border-dark-outline text-left flex items-center justify-between gap-gutter-sm hover:border-light-primary"
                          >
                            <div>
                              <div className="flex flex-wrap items-center gap-gutter-xs">
                                <p className={`font-title text-title-md ${ev.raw.status === 'cancelled' ? 'line-through opacity-75' : ''}`}>
                                  {ev.raw.name}
                                </p>
                                <span className={`px-gutter-xs py-0.5 rounded-full font-label text-label-sm ${getSupabaseEventStatusBadgeClass(ev.raw.status)}`}>
                                  {getSupabaseEventStatusLabel(ev.raw.status)}
                                </span>
                              </div>
                              <p className="text-body-md text-light-on-surface-muted tabular-nums">
                                {ev.local.startTimeLocal} – {ev.local.endTimeLocal}
                                {ev.raw.location ? ` · ${ev.raw.location}` : ''}
                              </p>
                            </div>
                            <span className="font-label text-label-sm text-light-primary shrink-0">
                              Ver detalle
                            </span>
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
                          key={ev.raw.id}
                          type="button"
                          onClick={() => {
                            setSelectedDateLocal(ev.local.dateLocal);
                            setSelectedEventId(ev.raw.id);
                          }}
                          className={`w-full text-left py-gutter-sm px-gutter-xs flex flex-wrap items-center justify-between gap-gutter-sm rounded ${
                            selectedEventItem?.raw.id === ev.raw.id
                              ? 'bg-light-primary-container/30 dark:bg-dark-primary-container/30'
                              : 'hover:bg-light-surface-subtle/50 dark:hover:bg-dark-surface/50'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-gutter-xs">
                              <p className={`font-title text-title-md ${ev.raw.status === 'cancelled' ? 'line-through opacity-75' : ''}`}>
                                {ev.raw.name}
                              </p>
                              <span className={`px-gutter-xs py-0.5 rounded-full font-label text-label-sm ${getSupabaseEventStatusBadgeClass(ev.raw.status)}`}>
                                {getSupabaseEventStatusLabel(ev.raw.status)}
                              </span>
                            </div>
                            <p className="text-body-md text-light-on-surface-muted tabular-nums">
                              {formatDateShortEs(ev.local.dateLocal)} · {ev.local.startTimeLocal} –{' '}
                              {ev.local.endTimeLocal}
                              {ev.raw.location ? ` · ${ev.raw.location}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-gutter-xs">
                            {ev.raw.event_type && (
                              <span className="px-gutter-sm py-0.5 rounded bg-light-surface-subtle dark:bg-dark-surface text-label-sm">
                                {ev.raw.event_type}
                              </span>
                            )}
                            <span className="text-label-sm text-light-on-surface-muted">
                              {ev.hasPublishedTeams ? 'Equipos publicados' : 'Sin publicación'}
                            </span>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* Lista del día seleccionado (especialmente útil en móvil bajo vista Mes) */}
              {viewMode === 'month' && (
                <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-xs">
                  <h3 className="font-title text-title-md">
                    Reuniones del {formatDateLongEs(selectedDateLocal)}
                  </h3>
                  {selectedDayEvents.length === 0 ? (
                    <p className="text-body-md text-light-on-surface-muted">
                      No hay reuniones programadas en esta fecha.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-gutter-xs">
                      {selectedDayEvents.map((ev) => (
                        <button
                          key={ev.raw.id}
                          type="button"
                          onClick={() => setSelectedEventId(ev.raw.id)}
                          className={`p-gutter-sm rounded-lg border text-left flex flex-wrap items-center justify-between gap-2 ${
                            selectedEventItem?.raw.id === ev.raw.id
                              ? 'border-light-primary bg-light-primary-container/20'
                              : 'border-light-outline dark:border-dark-outline'
                          }`}
                        >
                          <div>
                            <p className={`font-title text-title-md ${ev.raw.status === 'cancelled' ? 'line-through opacity-75' : ''}`}>
                              {ev.raw.name}
                            </p>
                            <p className="text-label-md text-light-on-surface-muted tabular-nums">
                              {ev.local.startTimeLocal} – {ev.local.endTimeLocal}
                              {ev.raw.location ? ` · ${ev.raw.location}` : ''}
                            </p>
                          </div>
                          <span className={`px-gutter-xs py-0.5 rounded-full font-label text-label-sm ${getSupabaseEventStatusBadgeClass(ev.raw.status)}`}>
                            {getSupabaseEventStatusLabel(ev.raw.status)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              )}
            </div>

            {/* Panel lateral de detalle de reunión */}
            <aside className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
              {selectedEventItem ? (
                <>
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-label text-label-sm text-light-primary uppercase">
                        {selectedEventItem.raw.event_type ?? 'Reunión'}
                      </span>
                      <span
                        className={`px-gutter-sm py-0.5 rounded-full font-label text-label-sm ${getSupabaseEventStatusBadgeClass(
                          selectedEventItem.raw.status
                        )}`}
                      >
                        {getSupabaseEventStatusLabel(selectedEventItem.raw.status)}
                      </span>
                    </div>
                    <h2 className="font-headline text-headline-md mt-1">
                      {selectedEventItem.raw.name}
                    </h2>
                    <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums flex items-center gap-1 mt-1">
                      <CalendarIcon className="w-4 h-4 shrink-0" />
                      <span>
                        {formatDateLongEs(selectedEventItem.local.dateLocal)} ·{' '}
                        {selectedEventItem.local.startTimeLocal}–{selectedEventItem.local.endTimeLocal}
                      </span>
                    </p>
                    {selectedEventItem.raw.location && (
                      <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted flex items-center gap-1 mt-0.5">
                        <MapPin className="w-4 h-4 shrink-0" />
                        <span>{selectedEventItem.raw.location}</span>
                      </p>
                    )}
                    {selectedEventItem.ministryIds.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-2">
                        {selectedEventItem.ministryIds.map((mid) => {
                          const min = ministries.find((m) => m.id === mid);
                          return (
                            <span
                              key={mid}
                              className="px-gutter-xs py-0.5 rounded bg-light-surface-subtle dark:bg-dark-surface border border-light-outline dark:border-dark-outline text-label-sm"
                            >
                              {min?.name ?? 'Ministerio'}
                            </span>
                          );
                        })}
                      </div>
                    )}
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
                        Aún no hay servidores asignados a esta reunión
                      </p>
                    ) : (
                      <div className="divide-y divide-light-outline dark:divide-dark-outline max-h-80 overflow-y-auto">
                        {selectedEventPublicAssignments.map((a) => {
                          const prof = a.user_id ? profilesById[a.user_id] : undefined;
                          const role = serviceRoles.find((r) => r.id === a.service_role_id);
                          const min = ministries.find((m) => m.id === a.ministry_id);
                          return (
                            <div
                              key={a.id}
                              className="py-gutter-xs flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <p className="font-title text-title-md truncate">
                                  {prof?.full_name ?? 'Cupo vacante'}
                                </p>
                                <p className="text-label-sm text-light-on-surface-muted truncate">
                                  {min?.name ?? 'Ministerio'} · {role?.name ?? 'Función'}
                                </p>
                              </div>
                              <ConfirmationBadge status={a.status} />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <Link
                    to={`/eventos/${selectedEventItem.raw.id}`}
                    className="w-full text-center px-gutter-md py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
                  >
                    Ver ficha completa de reunión
                  </Link>
                </>
              ) : (
                <p className="text-body-md text-light-on-surface-muted">
                  Selecciona una reunión en el calendario para ver su detalle y equipos publicados.
                </p>
              )}
            </aside>
          </div>
        )}
      </div>
    </AppShell>
  );
};

const DemoGeneralCalendarPage: React.FC = () => {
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
