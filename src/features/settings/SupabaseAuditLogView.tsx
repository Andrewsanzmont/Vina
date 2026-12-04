import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Info,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { EmptyState } from '../../components/ui/EmptyState';
import { useSupabaseAuditLogs } from '../../hooks/useSupabaseAuditLogs';
import { useSupabaseMinistries } from '../../hooks/useSupabaseMinistries';
import { AUDIT_LOGS_PAGE_SIZE } from '../../services/supabase/supabaseAuditService';
import { formatDateShortEs, utcIsoToLocalSantiago } from '../../utils/datetime';

export const SupabaseAuditLogView: React.FC = () => {
  const [page, setPage] = useState<number>(1);
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [actionFilter, setActionFilter] = useState<string>('');
  const [ministryFilter, setMinistryFilter] = useState<string>('all');

  const { ministries } = useSupabaseMinistries();

  const filters = useMemo(
    () => ({
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      action: actionFilter.trim() || undefined,
      ministryId: ministryFilter !== 'all' ? ministryFilter : undefined,
    }),
    [dateFrom, dateTo, actionFilter, ministryFilter]
  );

  const {
    isAdmin,
    items,
    profilesById,
    totalCount,
    isLoading,
    isFetching,
    error,
    refetch,
  } = useSupabaseAuditLogs({
    page,
    pageSize: AUDIT_LOGS_PAGE_SIZE,
    filters,
  });

  const ministriesById = useMemo(() => {
    const map: Record<string, (typeof ministries)[number]> = {};
    for (const m of ministries) map[m.id] = m;
    return map;
  }, [ministries]);

  const activeMinistries = useMemo(
    () =>
      ministries
        .filter((m) => m.status === 'active')
        .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    [ministries]
  );

  const totalPages = Math.max(1, Math.ceil(totalCount / AUDIT_LOGS_PAGE_SIZE));

  const hasActiveFilters = Boolean(dateFrom || dateTo || actionFilter.trim() || ministryFilter !== 'all');

  const handleResetFilters = () => {
    setDateFrom('');
    setDateTo('');
    setActionFilter('');
    setMinistryFilter('all');
    setPage(1);
  };

  return (
    <AppShell
      title="Registro de auditoría"
      subtitle="Historial administrativo real registrado automáticamente en Supabase (solo lectura)"
      headerActions={
        <Link
          to="/admin/configuracion"
          className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md hover:border-light-primary"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Configuración</span>
        </Link>
      }
      maxWidthClass="max-w-6xl"
    >
      {!isAdmin ? (
        <EmptyState
          title="Acceso restringido"
          description="Solo administradores generales pueden consultar el registro histórico de auditoría."
        />
      ) : (
        <div className="flex flex-col gap-gutter-md">
          <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-sm flex items-start gap-2 text-label-md text-light-on-surface-muted">
            <Info className="w-4 h-4 text-light-primary shrink-0 mt-0.5" />
            <span>
              Este historial es inmutable (solo lectura) y refleja únicamente las operaciones administrativas registradas automáticamente por las funciones SQL de Supabase.
            </span>
          </div>

          {/* Filtros */}
          <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-sm">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-muted">
                  Desde (hora de Chile)
                </span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => {
                    setDateFrom(e.target.value);
                    setPage(1);
                  }}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-xs py-1 text-body-md tabular-nums"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-muted">
                  Hasta (hora de Chile)
                </span>
                <input
                  type="date"
                  min={dateFrom || undefined}
                  value={dateTo}
                  onChange={(e) => {
                    setDateTo(e.target.value);
                    setPage(1);
                  }}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-xs py-1 text-body-md tabular-nums"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-muted">
                  Acción
                </span>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-light-on-surface-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={actionFilter}
                    onChange={(e) => {
                      setActionFilter(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Ej. publish, settings, validate..."
                    className="w-full pl-8 pr-gutter-xs py-1 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface text-body-md"
                  />
                </div>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-muted">
                  Ministerio
                </span>
                <select
                  value={ministryFilter}
                  onChange={(e) => {
                    setMinistryFilter(e.target.value);
                    setPage(1);
                  }}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-xs py-1 text-body-md"
                >
                  <option value="all">Todos</option>
                  {activeMinistries.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-label-sm text-light-on-surface-muted tabular-nums">
                {totalCount} registro(s) encontrado(s)
              </span>
              <div className="flex items-center gap-gutter-xs">
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="px-gutter-sm py-1 rounded border border-light-outline-strong font-label text-label-sm hover:border-light-primary"
                  >
                    Limpiar filtros
                  </button>
                )}
                <button
                  type="button"
                  disabled={isFetching}
                  onClick={() => void refetch()}
                  className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-outline-strong font-label text-label-sm disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
                  <span>Actualizar</span>
                </button>
              </div>
            </div>
          </section>

          {isLoading ? (
            <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-xl text-center">
              <p className="text-body-md text-light-on-surface-muted">
                Consultando historial de auditoría en Supabase...
              </p>
            </div>
          ) : error ? (
            <div className="rounded-xl border border-light-error bg-light-error-container/30 p-gutter-md flex flex-col gap-2">
              <div className="flex items-start gap-2 text-light-on-error-container dark:text-dark-on-error-container">
                <AlertCircle className="w-5 h-5 text-light-error shrink-0 mt-0.5" />
                <span>{error.message}</span>
              </div>
              <button
                type="button"
                onClick={() => void refetch()}
                className="self-start inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-outline-strong font-label text-label-sm"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reintentar</span>
              </button>
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              icon={<ShieldCheck className="w-5 h-5" />}
              title="Sin registros de auditoría"
              description={
                hasActiveFilters
                  ? 'No se encontraron registros que coincidan con los filtros seleccionados.'
                  : 'Aún no hay eventos registrados en audit_logs para esta organización.'
              }
            />
          ) : (
            <>
              {/* Vista tabla escritorio */}
              <div className="hidden md:block rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-light-surface-subtle dark:bg-dark-surface border-b border-light-outline dark:border-dark-outline">
                    <tr>
                      <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted">
                        Fecha / Hora
                      </th>
                      <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted">
                        Actor
                      </th>
                      <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted">
                        Ministerio
                      </th>
                      <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted">
                        Acción / Entidad
                      </th>
                      <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted">
                        Descripción
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-light-outline dark:divide-dark-outline text-body-md">
                    {items.map((log) => {
                      const local = utcIsoToLocalSantiago(log.created_at);
                      const actorName = log.actor_user_id
                        ? profilesById[log.actor_user_id]?.full_name ?? 'Usuario'
                        : 'Sistema';
                      const ministryName = log.ministry_id
                        ? ministriesById[log.ministry_id]?.name ?? 'Ministerio'
                        : 'Organización';
                      return (
                        <tr key={log.id}>
                          <td className="px-gutter-md py-gutter-sm whitespace-nowrap tabular-nums text-label-md text-light-on-surface-muted">
                            {formatDateShortEs(local.dateLocal)} · {local.timeLocal}
                          </td>
                          <td className="px-gutter-md py-gutter-sm font-medium">{actorName}</td>
                          <td className="px-gutter-md py-gutter-sm text-label-md text-light-on-surface-muted">
                            {ministryName}
                          </td>
                          <td className="px-gutter-md py-gutter-sm">
                            <span className="px-gutter-xs py-0.5 rounded bg-light-surface-subtle dark:bg-dark-surface font-label text-label-sm">
                              {log.action}
                            </span>
                            <span className="block text-label-sm text-light-on-surface-muted mt-0.5">
                              {log.entity_type}
                            </span>
                          </td>
                          <td className="px-gutter-md py-gutter-sm">
                            {log.description ?? 'Sin descripción adicional'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Vista tarjetas móvil */}
              <div className="md:hidden flex flex-col gap-gutter-sm">
                {items.map((log) => {
                  const local = utcIsoToLocalSantiago(log.created_at);
                  const actorName = log.actor_user_id
                    ? profilesById[log.actor_user_id]?.full_name ?? 'Usuario'
                    : 'Sistema';
                  const ministryName = log.ministry_id
                    ? ministriesById[log.ministry_id]?.name ?? 'Ministerio'
                    : 'Organización';
                  return (
                    <article
                      key={log.id}
                      className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-gutter-xs py-0.5 rounded bg-light-surface-subtle dark:bg-dark-surface font-label text-label-sm">
                          {log.action}
                        </span>
                        <span className="text-label-sm text-light-on-surface-muted tabular-nums">
                          {formatDateShortEs(local.dateLocal)} · {local.timeLocal}
                        </span>
                      </div>
                      <p className="font-title text-title-md">
                        {actorName} · {ministryName}
                      </p>
                      <p className="text-label-sm text-light-on-surface-muted">
                        Entidad: {log.entity_type}
                      </p>
                      <p className="text-body-md mt-0.5">
                        {log.description ?? 'Sin descripción adicional'}
                      </p>
                    </article>
                  );
                })}
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-between gap-2 pt-gutter-xs">
                  <span className="text-label-md text-light-on-surface-muted tabular-nums">
                    Página {page} de {totalPages}
                  </span>
                  <div className="flex items-center gap-gutter-xs">
                    <button
                      type="button"
                      disabled={page <= 1 || isFetching}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-outline-strong font-label text-label-sm disabled:opacity-40"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      <span>Anterior</span>
                    </button>
                    <button
                      type="button"
                      disabled={page >= totalPages || isFetching}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-outline-strong font-label text-label-sm disabled:opacity-40"
                    >
                      <span>Siguiente</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </AppShell>
  );
};
