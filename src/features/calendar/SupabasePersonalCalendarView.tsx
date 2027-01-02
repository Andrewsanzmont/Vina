import { interfaceMessage } from '../../lib/interfaceMessage';
import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckSquare,
  Clock,
  Download,
  ExternalLink,
  Eye,
  Info,
  MapPin,
  RefreshCw,
  Repeat,
  X,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { ConfirmationBadge } from '../../components/ui/StatusBadge';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { useSupabasePersonalCalendar } from '../../hooks/useSupabasePersonalCalendar';
import {
  isStaleAssignmentVersionError,
  MAX_BULK_ASSIGNMENT_RESPONSES,
  formatPersonalCalendarLocalTimes,
  toSupabaseCalendarExportItem,
} from '../../services/supabase/supabasePersonalCalendarService';
import type { SupabaseMyCalendarRow } from '../../types/domain';
import {
  addDaysLocal,
  formatDateLongEs,
  formatDateShortEs,
  getMonthKey,
  getTodayLocalSantiago,
} from '../../utils/datetime';
import {
  buildSupabaseGoogleCalendarEventUrl,
  buildSupabasePersonalShiftsIcs,
  downloadTextFile,
} from '../../utils/exportUtils';

type PersonalSectionKey =
  | 'upcoming'
  | 'pending'
  | 'confirmed'
  | 'replacements'
  | 'history';

type PeriodPreset = 'all' | '30d' | '90d' | 'month' | 'custom';

export const SupabasePersonalCalendarView: React.FC = () => {
  const { currentUser } = usePlatform();
  const { showToast } = useToast();

  const todayLocal = getTodayLocalSantiago();
  const currentMonthKey = getMonthKey(todayLocal);

  const [section, setSection] = useState<PersonalSectionKey>('upcoming');
  const [ministryFilter, setMinistryFilter] = useState<string>('all');
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>('all');
  const [customStartDate, setCustomStartDate] = useState<string>(todayLocal);
  const [customEndDate, setCustomEndDate] = useState<string>(addDaysLocal(todayLocal, 60));

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [detailRow, setDetailRow] = useState<SupabaseMyCalendarRow | null>(null);
  const [singleRejectTarget, setSingleRejectTarget] = useState<SupabaseMyCalendarRow | null>(
    null
  );
  const [bulkActionConfirm, setBulkActionConfirm] = useState<{
    accepted: boolean;
    items: SupabaseMyCalendarRow[];
  } | null>(null);

  const includeInactive =
    section === 'history' || section === 'replacements' || periodPreset === 'custom';

  const queryStartDate =
    periodPreset === 'custom' && customStartDate ? customStartDate : null;
  const queryEndDate = periodPreset === 'custom' && customEndDate ? customEndDate : null;

  const {
    shifts,
    isLoading,
    isFetching,
    error,
    refetch,
    respondSingle,
    respondBatch,
    isResponding,
  } = useSupabasePersonalCalendar({
    startDate: queryStartDate,
    endDate: queryEndDate,
    includeInactive,
  });

  const ministryOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of shifts) {
      map.set(s.ministry_id, s.ministry_name);
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [shifts]);

  const sectionCounts = useMemo(() => {
    let upcoming = 0;
    let pending = 0;
    let confirmed = 0;
    let replacements = 0;
    let history = 0;

    for (const s of shifts) {
      const isUpcomingScheduled =
        s.event_date >= todayLocal && s.event_status === 'scheduled';
      if (
        isUpcomingScheduled &&
        (s.assignment_status === 'pending' ||
          s.assignment_status === 'confirmed' ||
          s.assignment_status === 'replacement_requested')
      ) {
        upcoming += 1;
      }
      if (isUpcomingScheduled && s.assignment_status === 'pending') pending += 1;
      if (isUpcomingScheduled && s.assignment_status === 'confirmed') confirmed += 1;
      if (s.assignment_status === 'replacement_requested') replacements += 1;
      if (
        s.event_date < todayLocal ||
        s.event_status === 'cancelled' ||
        s.assignment_status === 'rejected' ||
        s.assignment_status === 'cancelled'
      ) {
        history += 1;
      }
    }

    return { upcoming, pending, confirmed, replacements, history };
  }, [shifts, todayLocal]);

  const filteredShifts = useMemo(() => {
    const limit30 = addDaysLocal(todayLocal, 30);
    const limit90 = addDaysLocal(todayLocal, 90);

    return shifts.filter((s) => {
      if (ministryFilter !== 'all' && s.ministry_id !== ministryFilter) return false;

      if (periodPreset === '30d') {
        if (s.event_date < todayLocal || s.event_date > limit30) return false;
      } else if (periodPreset === '90d') {
        if (s.event_date < todayLocal || s.event_date > limit90) return false;
      } else if (periodPreset === 'month') {
        if (getMonthKey(s.event_date) !== currentMonthKey) return false;
      } else if (periodPreset === 'custom') {
        if (customStartDate && s.event_date < customStartDate) return false;
        if (customEndDate && s.event_date > customEndDate) return false;
      }

      if (section === 'upcoming') {
        return (
          s.event_date >= todayLocal &&
          s.event_status === 'scheduled' &&
          (s.assignment_status === 'pending' ||
            s.assignment_status === 'confirmed' ||
            s.assignment_status === 'replacement_requested')
        );
      }
      if (section === 'pending') {
        return (
          s.event_date >= todayLocal &&
          s.event_status === 'scheduled' &&
          s.assignment_status === 'pending'
        );
      }
      if (section === 'confirmed') {
        return (
          s.event_date >= todayLocal &&
          s.event_status === 'scheduled' &&
          s.assignment_status === 'confirmed'
        );
      }
      if (section === 'replacements') {
        return s.assignment_status === 'replacement_requested';
      }
      return (
        s.event_date < todayLocal ||
        s.event_status === 'cancelled' ||
        s.assignment_status === 'rejected' ||
        s.assignment_status === 'cancelled'
      );
    });
  }, [
    currentMonthKey,
    customEndDate,
    customStartDate,
    ministryFilter,
    periodPreset,
    section,
    shifts,
    todayLocal,
  ]);

  if (!currentUser) return null;

  const selectablePendingInView = filteredShifts.filter(
    (s) => s.event_status === 'scheduled' && s.assignment_status === 'pending'
  );

  const selectedPendingItems = selectablePendingInView.filter((s) =>
    selectedIds.includes(s.assignment_id)
  );

  const toggleSelect = (assignmentId: string) => {
    setSelectedIds((prev) =>
      prev.includes(assignmentId)
        ? prev.filter((id) => id !== assignmentId)
        : [...prev, assignmentId]
    );
  };

  const handleSelectAllPendingInView = () => {
    const ids = selectablePendingInView
      .slice(0, MAX_BULK_ASSIGNMENT_RESPONSES)
      .map((s) => s.assignment_id);
    setSelectedIds(ids);
    if (selectablePendingInView.length > MAX_BULK_ASSIGNMENT_RESPONSES) {
      showToast({
        variant: 'info',
        title: `Límite por lote: ${MAX_BULK_ASSIGNMENT_RESPONSES}`,
        description: `Se seleccionaron los primeros ${MAX_BULK_ASSIGNMENT_RESPONSES} turnos pendientes.`,
      });
    }
  };

  const handleSingleConfirm = async (row: SupabaseMyCalendarRow) => {
    try {
      await respondSingle({
        assignmentId: row.assignment_id,
        version: row.assignment_version,
        accepted: true,
      });
      setSelectedIds((prev) => prev.filter((id) => id !== row.assignment_id));
      showToast({
        variant: 'success',
        title: 'Turno confirmado',
        description: `${row.event_name} · ${row.role_name}`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'No se pudo confirmar el turno.';
      showToast({
        variant: isStaleAssignmentVersionError(msg) ? 'warning' : 'error',
        title: isStaleAssignmentVersionError(msg)
          ? 'Turno actualizado recientemente'
          : 'No se pudo confirmar',
        description: msg,
      });
    }
  };

  const handleSingleReject = async () => {
    if (!singleRejectTarget) return;
    const target = singleRejectTarget;
    try {
      await respondSingle({
        assignmentId: target.assignment_id,
        version: target.assignment_version,
        accepted: false,
      });
      setSelectedIds((prev) => prev.filter((id) => id !== target.assignment_id));
      setSingleRejectTarget(null);
      showToast({
        variant: 'info',
        title: 'Turno rechazado',
        description: 'Se registró tu respuesta y se notificó al equipo de liderazgo.',
      });
    } catch (err) {
      setSingleRejectTarget(null);
      const msg = err instanceof Error ? err.message : 'No se pudo rechazar el turno.';
      showToast({
        variant: isStaleAssignmentVersionError(msg) ? 'warning' : 'error',
        title: isStaleAssignmentVersionError(msg)
          ? 'Turno actualizado recientemente'
          : 'No se pudo rechazar',
        description: msg,
      });
    }
  };

  const handleBulkRespondConfirm = async () => {
    if (!bulkActionConfirm) return;
    const { accepted, items } = bulkActionConfirm;
    if (items.length === 0) {
      setBulkActionConfirm(null);
      return;
    }

    try {
      await respondBatch(
        items.slice(0, MAX_BULK_ASSIGNMENT_RESPONSES).map((item) => ({
          assignmentId: item.assignment_id,
          version: item.assignment_version,
          accepted,
        }))
      );
      setSelectedIds([]);
      setBulkActionConfirm(null);
      showToast({
        variant: accepted ? 'success' : 'info',
        title: accepted
          ? `Confirmaste ${items.length} turno(s) correctamente`
          : `Rechazaste ${items.length} turno(s)`,
        description: accepted
          ? 'Tus turnos confirmados ya figuran activos en tu calendario.'
          : 'Tus cupos quedaron libres para que los líderes puedan reasignarlos.',
      });
    } catch (err) {
      setBulkActionConfirm(null);
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo completar la operación en lote.';
      showToast({
        variant: 'error',
        title: 'Operación en lote detenida sin cambios parciales',
        description: `${msg} Recargamos tus turnos para reflejar el estado vigente.`,
      });
    }
  };

  const handleExportIcs = (rowsToExport: SupabaseMyCalendarRow[]) => {
    const valid = rowsToExport.filter(
      (r) =>
        r.event_status === 'scheduled' &&
        r.assignment_status !== 'cancelled' &&
        r.assignment_status !== 'rejected'
    );
    if (valid.length === 0) {
      showToast({
        variant: 'warning',
        title: 'Sin turnos para exportar',
        description: 'Selecciona o filtra turnos activos para descargar tu calendario .ICS.',
      });
      return;
    }
    const ics = buildSupabasePersonalShiftsIcs(valid.map(toSupabaseCalendarExportItem));
    downloadTextFile('mis-turnos-vina-connect.ics', ics, 'text/calendar;charset=utf-8');
    showToast({
      variant: 'success',
      title: 'Calendario exportado',
      description: `Se descargó el archivo .ICS con ${valid.length} turno(s).`,
    });
  };

  return (
    <AppShell
      title="Mi calendario y confirmación de turnos"
      subtitle="Revisa tus horarios de llegada, confirma turnos pendientes o solicita un reemplazo"
      headerActions={
        <div className="flex flex-wrap items-center gap-gutter-sm">
          {selectablePendingInView.length > 0 && (
            <button
              type="button"
              disabled={isResponding}
              onClick={() =>
                setBulkActionConfirm({
                  accepted: true,
                  items: selectablePendingInView.slice(0, MAX_BULK_ASSIGNMENT_RESPONSES),
                })
              }
              className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-50"
            >
              <CheckSquare className="w-4 h-4" />
              <span>Confirmar pendientes ({selectablePendingInView.length})</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              handleExportIcs(
                selectedIds.length > 0
                  ? filteredShifts.filter((s) => selectedIds.includes(s.assignment_id))
                  : filteredShifts
              )
            }
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-md"
          >
            <Download className="w-4 h-4" />
            <span>
              {selectedIds.length > 0
                ? `Exportar .ICS (${selectedIds.length})`
                : 'Exportar .ICS'}
            </span>
          </button>
        </div>
      }
      maxWidthClass="max-w-5xl"
    >
      <div className="flex flex-col gap-gutter-md">
        {/* Secciones principales */}
        <div className="flex flex-wrap gap-gutter-xs">
          {(
            [
              { key: 'upcoming', label: 'Próximos servicios', count: sectionCounts.upcoming },
              { key: 'pending', label: 'Pendientes de confirmación', count: sectionCounts.pending },
              { key: 'confirmed', label: 'Confirmados', count: sectionCounts.confirmed },
              {
                key: 'replacements',
                label: 'Reemplazos solicitados',
                count: sectionCounts.replacements,
              },
              { key: 'history', label: 'Historial', count: includeInactive ? sectionCounts.history : undefined },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setSection(tab.key);
                setSelectedIds([]);
              }}
              className={`px-gutter-sm py-gutter-xs rounded-lg border font-label text-label-md flex items-center gap-1.5 ${
                section === tab.key
                  ? 'border-light-primary bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                  : 'border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated text-light-on-surface-muted dark:text-dark-on-surface-muted'
              }`}
            >
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span className="px-1.5 py-0.5 rounded-full bg-light-surface/70 dark:bg-dark-surface/70 text-label-sm tabular-nums">
                  {tab.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Filtros por ministerio y período */}
        <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-wrap items-end justify-between gap-gutter-sm">
          <div className="flex flex-wrap items-end gap-gutter-sm">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                Ministerio
              </span>
              <select
                value={ministryFilter}
                onChange={(e) => setMinistryFilter(e.target.value)}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
              >
                <option value="all">Todos mis ministerios</option>
                {ministryOptions.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                Período
              </span>
              <select
                value={periodPreset}
                onChange={(e) => setPeriodPreset(e.target.value as PeriodPreset)}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
              >
                <option value="all">Un año antes y después de hoy</option>
                <option value="30d">Próximos 30 días</option>
                <option value="90d">Próximos 90 días</option>
                <option value="month">Mes actual</option>
                <option value="custom">Rango personalizado</option>
              </select>
            </label>

            {periodPreset === 'custom' && (
              <>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface-muted">
                    Desde
                  </span>
                  <input
                    type="date"
                    value={customStartDate}
                    onChange={(e) => setCustomStartDate(e.target.value)}
                    className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface-muted">
                    Hasta
                  </span>
                  <input
                    type="date"
                    value={customEndDate}
                    onChange={(e) => setCustomEndDate(e.target.value)}
                    className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                  />
                </label>
              </>
            )}
          </div>

          <button
            type="button"
            disabled={isFetching}
            onClick={() => void refetch()}
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-sm hover:bg-light-surface-subtle dark:hover:bg-dark-surface disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>
        </div>

        {/* Barra de acciones en lote */}
        {selectablePendingInView.length > 0 && (
          <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated px-gutter-md py-gutter-sm flex flex-wrap items-center justify-between gap-gutter-sm">
            <div className="flex flex-wrap items-center gap-gutter-sm">
              <button
                type="button"
                onClick={
                  selectedPendingItems.length === selectablePendingInView.length
                    ? () => setSelectedIds([])
                    : handleSelectAllPendingInView
                }
                className="font-label text-label-md text-light-primary hover:underline"
              >
                {selectedPendingItems.length === selectablePendingInView.length
                  ? 'Limpiar selección'
                  : `Seleccionar pendientes (${selectablePendingInView.length})`}
              </button>
              <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                {selectedPendingItems.length > 0
                  ? `${selectedPendingItems.length} pendiente(s) seleccionado(s)`
                  : 'Marca uno o varios turnos pendientes para responder en lote'}
              </span>
            </div>

            {selectedPendingItems.length > 0 && (
              <div className="flex flex-wrap items-center gap-gutter-xs">
                <button
                  type="button"
                  disabled={isResponding}
                  onClick={() =>
                    setBulkActionConfirm({ accepted: true, items: selectedPendingItems })
                  }
                  className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-50"
                >
                  <Check className="w-4 h-4" />
                  <span>Confirmar seleccionados ({selectedPendingItems.length})</span>
                </button>
                <button
                  type="button"
                  disabled={isResponding}
                  onClick={() =>
                    setBulkActionConfirm({ accepted: false, items: selectedPendingItems })
                  }
                  className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded border border-light-error text-light-error dark:text-dark-error font-label text-label-md hover:bg-light-error-container/20 disabled:opacity-50"
                >
                  <X className="w-4 h-4" />
                  <span>Rechazar seleccionados ({selectedPendingItems.length})</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Estado de carga / error / vacío / listado */}
        {isLoading ? (
          <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-xl text-center">
            <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Cargando tus turnos…
            </p>
          </div>
        ) : error ? (
          <div className="rounded-xl border border-light-error bg-light-error-container/30 dark:bg-dark-error-container/30 p-gutter-md flex flex-col gap-gutter-sm">
            <div className="flex items-start gap-2 text-light-on-error-container dark:text-dark-on-error-container">
              <AlertCircle className="w-5 h-5 text-light-error shrink-0 mt-0.5" />
              <div>
                <p className="font-title text-title-md">No pudimos cargar tus turnos</p>
                <p className="text-body-md">{interfaceMessage(error.message)}</p>
              </div>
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
        ) : filteredShifts.length === 0 ? (
          <EmptyState
            title="Sin turnos en esta sección"
            description={
              section === 'history'
                ? 'No hay turnos pasados, rechazados ni cancelados en el período seleccionado.'
                : 'Cuando el líder de tu ministerio publique la planificación, tus turnos asignados aparecerán aquí.'
            }
            action={
              <Link
                to="/calendario"
                className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md"
              >
                <Calendar className="w-4 h-4" />
                <span>Ver calendario general</span>
              </Link>
            }
          />
        ) : (
          <div className="flex flex-col gap-gutter-md">
            {filteredShifts.map((row) => {
              const local = formatPersonalCalendarLocalTimes(row);
              const isScheduled = row.event_status === 'scheduled';
              const isPending = isScheduled && row.assignment_status === 'pending';
              const isConfirmed = isScheduled && row.assignment_status === 'confirmed';
              const needsReconfirm = row.assignment_version > 1 && isPending;
              const checked = selectedIds.includes(row.assignment_id);
              const exportItem = toSupabaseCalendarExportItem(row);

              return (
                <article
                  key={row.assignment_id}
                  className={`rounded-xl border bg-light-surface dark:bg-dark-surface-elevated p-gutter-md lg:p-gutter-lg flex flex-col gap-gutter-md ${
                    needsReconfirm
                      ? 'border-light-warning'
                      : 'border-light-outline dark:border-dark-outline'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-gutter-sm">
                    <div className="flex items-start gap-gutter-sm min-w-0">
                      {isPending && (
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelect(row.assignment_id)}
                          aria-label={`Seleccionar turno ${row.event_name}`}
                          className="mt-1.5 w-4 h-4 rounded text-light-primary shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-gutter-xs mb-1">
                          <span
                            className="inline-flex items-center gap-1.5 font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted"
                          >
                            {row.ministry_color && (
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: row.ministry_color }}
                              />
                            )}
                            <span>{row.ministry_name}</span>
                          </span>
                          {row.team_name && (
                            <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                              · {row.team_name}
                            </span>
                          )}
                          <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums">
                            · v{row.assignment_version}
                          </span>
                          {needsReconfirm && (
                            <span className="px-gutter-sm py-0.5 rounded-full bg-light-warning-container text-light-on-warning-container dark:bg-dark-warning-container dark:text-dark-on-warning-container font-label text-label-sm">
                              Cambio reciente · requiere confirmar
                            </span>
                          )}
                          {row.event_status === 'cancelled' && (
                            <span className="px-gutter-sm py-0.5 rounded-full bg-light-error-container text-light-on-error-container font-label text-label-sm">
                              Reunión cancelada
                            </span>
                          )}
                        </div>

                        <h2 className="font-title text-title-lg">
                          {formatDateLongEs(local.dateLocal)} · {row.event_name}
                        </h2>
                        <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted mt-0.5">
                          Función:{' '}
                          <strong className="text-light-on-surface dark:text-dark-on-surface">
                            {row.role_name}
                          </strong>
                          {row.event_type ? ` · ${row.event_type}` : ''}
                        </p>
                      </div>
                    </div>

                    <ConfirmationBadge status={row.assignment_status} />
                  </div>

                  {/* Horarios con Hora de Llegada destacada */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm rounded-lg bg-light-surface-subtle dark:bg-dark-surface p-gutter-sm border border-light-outline dark:border-dark-outline">
                    <div className="flex items-center gap-gutter-sm">
                      <Clock className="w-4 h-4 text-light-primary shrink-0" />
                      <div>
                        <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted block">
                          Hora de llegada
                        </span>
                        <span className="font-title text-title-md text-light-primary tabular-nums">
                          {local.arrivalTimeLocal}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-gutter-sm">
                      <Calendar className="w-4 h-4 text-light-on-surface-muted shrink-0" />
                      <div>
                        <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted block">
                          Horario reunión
                        </span>
                        <span className="font-title text-title-md tabular-nums">
                          {local.startTimeLocal} – {local.endTimeLocal}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-gutter-sm min-w-0">
                      <MapPin className="w-4 h-4 text-light-on-surface-muted shrink-0" />
                      <div className="min-w-0">
                        <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted block">
                          Ubicación
                        </span>
                        <span className="font-title text-title-md truncate block">
                          {row.location ?? 'Por confirmar'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {(row.role_instructions || row.event_instructions) && (
                    <div className="rounded-lg border border-light-outline dark:border-dark-outline px-gutter-sm py-gutter-xs text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted flex items-start gap-gutter-xs">
                      <Info className="w-4 h-4 text-light-primary shrink-0 mt-0.5" />
                      <span className="line-clamp-2">
                        {row.role_instructions || row.event_instructions}
                      </span>
                    </div>
                  )}

                  {/* Acciones */}
                  <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-sm border-t border-light-outline dark:border-dark-outline">
                    <div className="flex flex-wrap items-center gap-gutter-sm">
                      {isPending && (
                        <>
                          <button
                            type="button"
                            disabled={isResponding}
                            onClick={() => void handleSingleConfirm(row)}
                            className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-50"
                          >
                            <Check className="w-4 h-4" />
                            <span>Confirmar mi turno</span>
                          </button>
                          <button
                            type="button"
                            disabled={isResponding}
                            onClick={() => setSingleRejectTarget(row)}
                            className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface disabled:opacity-50"
                          >
                            <X className="w-4 h-4" />
                            <span>Rechazar</span>
                          </button>
                        </>
                      )}

                      {isConfirmed && (
                        <Link
                          to={`/reemplazos?assignmentId=${row.assignment_id}`}
                          className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md hover:border-light-primary"
                        >
                          <Repeat className="w-4 h-4" />
                          <span>Solicitar reemplazo</span>
                        </Link>
                      )}

                      <button
                        type="button"
                        onClick={() => setDetailRow(row)}
                        className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline dark:border-dark-outline font-label text-label-md hover:border-light-primary"
                      >
                        <Eye className="w-4 h-4" />
                        <span>Ver detalle</span>
                      </button>
                    </div>

                    {isScheduled &&
                      row.assignment_status !== 'cancelled' &&
                      row.assignment_status !== 'rejected' && (
                        <div className="flex flex-wrap gap-gutter-xs">
                          <a
                            href={buildSupabaseGoogleCalendarEventUrl(exportItem)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-sm"
                          >
                            <span>Google Calendar</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                          <button
                            type="button"
                            onClick={() => handleExportIcs([row])}
                            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-sm"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>.ICS</span>
                          </button>
                        </div>
                      )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal detalle completo del turno */}
      {detailRow && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Detalle del turno"
          className="fixed inset-0 z-50 bg-negro-institucional/60 flex items-center justify-center p-gutter-md"
        >
          <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
            <div className="flex items-start justify-between gap-gutter-sm">
              <div>
                <p className="font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  {detailRow.event_type ?? 'Reunión'} · {detailRow.ministry_name}
                </p>
                <h2 className="font-headline text-headline-md">{detailRow.event_name}</h2>
              </div>
              <button
                type="button"
                aria-label="Cerrar detalle"
                onClick={() => setDetailRow(null)}
                className="p-gutter-xs rounded border border-light-outline dark:border-dark-outline hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(() => {
              const local = formatPersonalCalendarLocalTimes(detailRow);
              return (
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm text-body-md">
                  <div className="rounded-lg bg-light-surface-subtle dark:bg-dark-surface p-gutter-sm">
                    <dt className="text-label-sm text-light-on-surface-muted">Fecha</dt>
                    <dd className="font-title text-title-md">
                      {formatDateLongEs(local.dateLocal)}
                    </dd>
                  </div>
                  <div className="rounded-lg bg-light-surface-subtle dark:bg-dark-surface p-gutter-sm">
                    <dt className="text-label-sm text-light-on-surface-muted">
                      Hora de llegada
                    </dt>
                    <dd className="font-title text-title-md text-light-primary tabular-nums">
                      {local.arrivalTimeLocal}
                    </dd>
                  </div>
                  <div className="rounded-lg bg-light-surface-subtle dark:bg-dark-surface p-gutter-sm">
                    <dt className="text-label-sm text-light-on-surface-muted">
                      Horario del evento
                    </dt>
                    <dd className="font-title text-title-md tabular-nums">
                      {local.startTimeLocal} – {local.endTimeLocal}
                    </dd>
                  </div>
                  <div className="rounded-lg bg-light-surface-subtle dark:bg-dark-surface p-gutter-sm">
                    <dt className="text-label-sm text-light-on-surface-muted">Ubicación</dt>
                    <dd className="font-title text-title-md">
                      {detailRow.location ?? 'Sin ubicación registrada'}
                    </dd>
                  </div>
                  <div className="rounded-lg bg-light-surface-subtle dark:bg-dark-surface p-gutter-sm">
                    <dt className="text-label-sm text-light-on-surface-muted">Ministerio</dt>
                    <dd className="font-title text-title-md">{detailRow.ministry_name}</dd>
                  </div>
                  <div className="rounded-lg bg-light-surface-subtle dark:bg-dark-surface p-gutter-sm">
                    <dt className="text-label-sm text-light-on-surface-muted">Equipo</dt>
                    <dd className="font-title text-title-md">
                      {detailRow.team_name ?? 'Sin equipo específico'}
                    </dd>
                  </div>
                  <div className="rounded-lg bg-light-surface-subtle dark:bg-dark-surface p-gutter-sm">
                    <dt className="text-label-sm text-light-on-surface-muted">Función</dt>
                    <dd className="font-title text-title-md">{detailRow.role_name}</dd>
                  </div>
                  <div className="rounded-lg bg-light-surface-subtle dark:bg-dark-surface p-gutter-sm">
                    <dt className="text-label-sm text-light-on-surface-muted">
                      Estado y versión vigente
                    </dt>
                    <dd className="mt-1 flex flex-wrap items-center gap-2">
                      <ConfirmationBadge status={detailRow.assignment_status} />
                      <span className="text-label-sm text-light-on-surface-muted tabular-nums">
                        Versión {detailRow.assignment_version}
                      </span>
                    </dd>
                  </div>
                  <div className="sm:col-span-2 rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm">
                    <dt className="text-label-sm text-light-on-surface-muted mb-1">
                      Instrucciones generales del evento
                    </dt>
                    <dd className="text-body-md whitespace-pre-line">
                      {detailRow.event_instructions ?? 'Sin instrucciones generales registradas.'}
                    </dd>
                  </div>
                  <div className="sm:col-span-2 rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm">
                    <dt className="text-label-sm text-light-on-surface-muted mb-1">
                      Instrucciones específicas de la función
                    </dt>
                    <dd className="text-body-md whitespace-pre-line">
                      {detailRow.role_instructions ?? 'Sin instrucciones específicas registradas.'}
                    </dd>
                  </div>
                </dl>
              );
            })()}

            <div className="sticky bottom-0 flex flex-wrap justify-end gap-gutter-sm py-gutter-sm bg-light-surface dark:bg-dark-surface-elevated border-t border-light-outline dark:border-dark-outline">
              {selectablePendingInView.some(
                s => s.assignment_id === detailRow.assignment_id &&
                     s.assignment_version === detailRow.assignment_version
              ) && (
                <>
                  <button type="button" disabled={isResponding}
                    className="rounded bg-light-primary text-light-on-primary px-gutter-md py-gutter-xs"
                    onClick={() => {
                      setDetailRow(null);
                      void handleSingleConfirm(detailRow);
                    }}>
                    Confirmar mi turno
                  </button>
                  <button type="button" disabled={isResponding}
                    className="rounded border px-gutter-md py-gutter-xs"
                    onClick={() => {
                      setDetailRow(null);
                      setSingleRejectTarget(detailRow);
                    }}>
                    Rechazar
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setDetailRow(null)}
                className="px-gutter-md py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmación de rechazo individual */}
      <ConfirmDialog
        open={Boolean(singleRejectTarget)}
        title="Confirmar rechazo de turno"
        description={
          singleRejectTarget
            ? `¿Seguro que deseas rechazar tu turno de ${singleRejectTarget.role_name} en ${singleRejectTarget.event_name} (${formatDateShortEs(formatPersonalCalendarLocalTimes(singleRejectTarget).dateLocal)})? Se notificará a tu líder para reasignar el cupo.`
            : ''
        }
        confirmLabel="Sí, rechazar turno"
        destructive
        onCancel={() => setSingleRejectTarget(null)}
        onConfirm={() => void handleSingleReject()}
      />

      {/* Confirmación de respuesta en lote */}
      <ConfirmDialog
        open={Boolean(bulkActionConfirm)}
        title={
          bulkActionConfirm?.accepted
            ? `Confirmar ${bulkActionConfirm.items.length} turno(s)`
            : `Rechazar ${bulkActionConfirm?.items.length ?? 0} turno(s)`
        }
        description={
          bulkActionConfirm?.accepted
            ? `Vas a confirmar ${bulkActionConfirm.items.length} turno(s) pendiente(s). Si alguno cambió recientemente en el sistema, toda la operación se cancelará de forma segura para evitar cambios parciales.`
            : `Vas a rechazar ${bulkActionConfirm?.items.length ?? 0} turno(s) pendiente(s). Los líderes serán notificados para cubrir esos cupos.`
        }
        confirmLabel={
          bulkActionConfirm?.accepted
            ? `Sí, confirmar (${bulkActionConfirm.items.length})`
            : `Sí, rechazar (${bulkActionConfirm?.items.length ?? 0})`
        }
        destructive={!bulkActionConfirm?.accepted}
        onCancel={() => setBulkActionConfirm(null)}
        onConfirm={() => void handleBulkRespondConfirm()}
      />
    </AppShell>
  );
};
