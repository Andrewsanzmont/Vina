import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CalendarPlus, ChevronRight, RefreshCw, Repeat, Search } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { EmptyState } from '../../components/ui/EmptyState';
import { ModuleNotEnabledNotice } from '../../components/ui/ModuleNotEnabledNotice';
import { usePlatform } from '../../contexts/PlatformContext';
import { useSupabaseEvents } from '../../hooks/useSupabaseEvents';
import { canCreateEvent } from '../../services/permissions';
import { formatSupabaseEventLocalTimes } from '../../services/supabase/supabaseEventsService';
import { formatDateShortEs, getTodayLocalSantiago } from '../../utils/datetime';

export const EventsListPage: React.FC = () => {
  const { isSupabaseAuth, isSupabaseEvents, currentUser } = usePlatform();
  if (isSupabaseEvents) {
    if (!currentUser) return null;
    return <SupabaseEventsListPage />;
  }
  if (isSupabaseAuth) {
    if (!currentUser) return null;
    return (
      <AppShell
        title="Eventos y reuniones"
        subtitle="Listado de servicios, ensayos y series recurrentes"
        maxWidthClass="max-w-5xl"
      >
        <ModuleNotEnabledNotice
          title="Eventos aún no conectados a Supabase"
          description="El módulo de creación y listado de reuniones todavía no está conectado a Supabase en esta etapa. Por eso no se muestran reuniones ficticias."
        />
      </AppShell>
    );
  }
  return <DemoEventsListPage />;
};

const SupabaseEventsListPage: React.FC = () => {
  const { currentUser, currentPermissions } = usePlatform();
  const { events, eventMinistries, publishedRevisions, isLoading, error, refetch } =
    useSupabaseEvents();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [showPast, setShowPast] = useState(false);

  const canCreate = canCreateEvent(currentUser, currentPermissions);
  const todayLocal = getTodayLocalSantiago();

  const ministryCountByEvent = useMemo(() => {
    const map = new Map<string, number>();
    for (const em of eventMinistries) {
      map.set(em.event_id, (map.get(em.event_id) ?? 0) + 1);
    }
    return map;
  }, [eventMinistries]);

  const publishedEventsSet = useMemo(() => {
    const set = new Set<string>();
    for (const r of publishedRevisions) {
      if (r.status === 'published') set.add(r.event_id);
    }
    return set;
  }, [publishedRevisions]);

  const filteredEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events
      .map((ev) => ({
        raw: ev,
        local: formatSupabaseEventLocalTimes(ev),
      }))
      .filter(({ raw, local }) => {
        if (!showPast && local.dateLocal < todayLocal) return false;
        if (statusFilter !== 'all' && raw.status !== statusFilter) return false;
        if (q) {
          return (
            raw.name.toLowerCase().includes(q) ||
            (raw.location ?? '').toLowerCase().includes(q) ||
            (raw.event_type ?? '').toLowerCase().includes(q)
          );
        }
        return true;
      });
  }, [events, search, statusFilter, showPast, todayLocal]);

  if (!currentUser) return null;

  return (
    <AppShell
      title="Eventos y reuniones"
      subtitle="Listado real de servicios, ensayos y series recurrentes en Supabase"
      headerActions={
        canCreate ? (
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <Link
              to="/eventos/recurrentes"
              className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface-subtle"
            >
              <Repeat className="w-4 h-4" />
              <span>Crear reuniones recurrentes</span>
            </Link>
            <Link
              to="/eventos/nuevo"
              className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90"
            >
              <CalendarPlus className="w-4 h-4" />
              <span>Crear evento</span>
            </Link>
          </div>
        ) : undefined
      }
      maxWidthClass="max-w-5xl"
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

        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div className="relative flex-1 min-w-56">
            <Search className="w-4 h-4 text-light-on-surface-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre, tipo o lugar..."
              className="w-full rounded-lg border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface-elevated pl-9 pr-gutter-sm py-gutter-xs text-body-md"
            />
          </div>
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <select
              aria-label="Filtrar por estado"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface-elevated px-gutter-sm py-gutter-xs text-body-md"
            >
              <option value="all">Todos los estados</option>
              <option value="scheduled">Programadas</option>
              <option value="completed">Finalizadas</option>
              <option value="cancelled">Canceladas</option>
            </select>
            <label className="inline-flex items-center gap-gutter-xs font-label text-label-md">
              <input
                type="checkbox"
                checked={showPast}
                onChange={(e) => setShowPast(e.target.checked)}
                className="rounded text-light-primary"
              />
              <span>Mostrar eventos pasados</span>
            </label>
          </div>
        </div>

        {isLoading ? (
          <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-xl text-center text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
            Consultando reuniones en Supabase...
          </div>
        ) : filteredEvents.length === 0 ? (
          <EmptyState
            title="No hay eventos para mostrar"
            description={
              events.length === 0
                ? 'Todavía no existen reuniones registradas en Iglesia Viña Los Ángeles.'
                : 'No hay eventos que coincidan con los filtros seleccionados.'
            }
            action={
              canCreate ? (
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
          <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated divide-y divide-light-outline dark:divide-dark-outline">
            {filteredEvents.map(({ raw, local }) => {
              const ministriesCount = ministryCountByEvent.get(raw.id) ?? 0;
              const isPublished = publishedEventsSet.has(raw.id);
              return (
                <Link
                  key={raw.id}
                  to={`/eventos/${raw.id}`}
                  className="p-gutter-md flex items-center justify-between gap-gutter-md hover:bg-light-surface-subtle/60 dark:hover:bg-dark-surface/60 transition-colors"
                >
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-gutter-xs">
                      <span
                        className={`font-title text-title-md ${
                          raw.status === 'cancelled' ? 'line-through opacity-75' : ''
                        }`}
                      >
                        {raw.name}
                      </span>
                      {raw.event_type && (
                        <span className="px-gutter-xs py-0.5 rounded bg-light-surface-subtle dark:bg-dark-surface border border-light-outline dark:border-dark-outline font-label text-label-sm">
                          {raw.event_type}
                        </span>
                      )}
                      {raw.series_id && (
                        <span className="px-gutter-xs py-0.5 rounded bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container font-label text-label-sm">
                          Recurrente
                        </span>
                      )}
                      {raw.status === 'cancelled' && (
                        <span className="px-gutter-xs py-0.5 rounded bg-light-error-container text-light-on-error-container font-label text-label-sm">
                          Cancelado
                        </span>
                      )}
                      {raw.status === 'completed' && (
                        <span className="px-gutter-xs py-0.5 rounded bg-light-surface-subtle text-light-on-surface-muted font-label text-label-sm">
                          Finalizado
                        </span>
                      )}
                      {isPublished && (
                        <span className="px-gutter-xs py-0.5 rounded bg-light-success-container text-light-on-success-container font-label text-label-sm">
                          Equipos publicados
                        </span>
                      )}
                    </div>
                    <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums">
                      {formatDateShortEs(local.dateLocal)} · {local.startTimeLocal} –{' '}
                      {local.endTimeLocal}
                      {raw.location ? ` · ${raw.location}` : ''} · {ministriesCount} ministerio(s)
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-light-on-surface-muted shrink-0" />
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
};

const DemoEventsListPage: React.FC = () => {
  const { db, currentUser, currentPermissions } = usePlatform();
  const [search, setSearch] = useState('');
  const [showPast, setShowPast] = useState(false);

  if (!db || !currentUser) return null;

  const canCreate = canCreateEvent(currentUser, currentPermissions);
  const todayLocal = getTodayLocalSantiago();

  const filteredEvents = db.events
    .filter((e) => {
      if (!showPast && e.date_local < todayLocal) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          e.title.toLowerCase().includes(q) ||
          e.location.toLowerCase().includes(q) ||
          e.event_type.toLowerCase().includes(q)
        );
      }
      return true;
    })
    .sort((a, b) => a.starts_at_utc.localeCompare(b.starts_at_utc));

  return (
    <AppShell
      title="Eventos y reuniones"
      subtitle="Listado de servicios, ensayos y series recurrentes"
      headerActions={
        canCreate ? (
          <div className="flex items-center gap-gutter-sm">
            <Link
              to="/eventos/recurrentes"
              className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-md"
            >
              <Repeat className="w-4 h-4" />
              <span>Serie recurrente</span>
            </Link>
            <Link
              to="/eventos/nuevo"
              className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md"
            >
              <CalendarPlus className="w-4 h-4" />
              <span>Nuevo evento</span>
            </Link>
          </div>
        ) : undefined
      }
      maxWidthClass="max-w-5xl"
    >
      <div className="flex flex-col gap-gutter-md">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div className="relative flex-1 min-w-56">
            <Search className="w-4 h-4 text-light-on-surface-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre, tipo o lugar..."
              className="w-full rounded-lg border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface-elevated pl-9 pr-gutter-sm py-gutter-xs text-body-md"
            />
          </div>
          <label className="inline-flex items-center gap-gutter-xs font-label text-label-md">
            <input
              type="checkbox"
              checked={showPast}
              onChange={(e) => setShowPast(e.target.checked)}
              className="rounded text-light-primary"
            />
            <span>Mostrar eventos pasados</span>
          </label>
        </div>

        {filteredEvents.length === 0 ? (
          <EmptyState
            title="No hay eventos para mostrar"
            description="Crea una reunión puntual o genera una serie recurrente para programar los servicios."
            action={
              canCreate ? (
                <Link
                  to="/eventos/nuevo"
                  className="px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md"
                >
                  Crear evento
                </Link>
              ) : undefined
            }
          />
        ) : (
          <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated divide-y divide-light-outline dark:divide-dark-outline">
            {filteredEvents.map((ev) => {
              const ministriesCount = db.eventMinistries.filter(
                (em) => em.event_id === ev.id
              ).length;
              return (
                <Link
                  key={ev.id}
                  to={`/eventos/${ev.id}`}
                  className="p-gutter-md flex items-center justify-between gap-gutter-md hover:bg-light-surface-subtle/60 dark:hover:bg-dark-surface/60 transition-colors"
                >
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-gutter-xs">
                      <span className="font-title text-title-md">{ev.title}</span>
                      {ev.series_id && (
                        <span className="px-gutter-xs py-0.5 rounded bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container font-label text-label-sm">
                          Recurrente
                        </span>
                      )}
                      {ev.status === 'cancelled' && (
                        <span className="px-gutter-xs py-0.5 rounded bg-light-error-container text-light-on-error-container font-label text-label-sm">
                          Cancelado
                        </span>
                      )}
                    </div>
                    <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums">
                      {formatDateShortEs(ev.date_local)} · {ev.start_time_local} – {ev.end_time_local} · {ev.location} · {ministriesCount} ministerio(s)
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-light-on-surface-muted shrink-0" />
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
};
