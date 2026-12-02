import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarPlus, ChevronRight, Repeat, Search } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { EmptyState } from '../../components/ui/EmptyState';
import { usePlatform } from '../../contexts/PlatformContext';
import { canCreateEvent } from '../../services/permissions';
import { formatDateShortEs, getTodayLocalSantiago } from '../../utils/datetime';

export const EventsListPage: React.FC = () => {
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
