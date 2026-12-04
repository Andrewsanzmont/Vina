import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Bell,
  CalendarCheck,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Clock,
  Info,
  Mail,
  RefreshCw,
  Repeat,
  Users,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { EmptyState } from '../../components/ui/EmptyState';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { useSupabaseMinistries } from '../../hooks/useSupabaseMinistries';
import {
  useSupabaseNotificationsCenter,
  useSupabaseNotificationStats,
} from '../../hooks/useSupabaseNotifications';
import { isGeneralAdmin } from '../../services/permissions';
import {
  NOTIFICATIONS_PAGE_SIZE,
  formatNotificationTypeLabel,
  resolveSafeNotificationDestination,
} from '../../services/supabase/supabaseNotificationsService';
import type { SupabaseNotificationRow } from '../../types/domain';
import { formatDateShortEs, utcIsoToLocalSantiago } from '../../utils/datetime';

function renderNotificationTypeIcon(type: string) {
  switch (type) {
    case 'planning_published':
    case 'assignment_confirmed':
    case 'assignment_updated':
    case 'assignment_rejected':
      return <CalendarCheck className="w-4 h-4 text-light-primary shrink-0 mt-0.5" />;
    case 'replacement_requested':
    case 'replacement_approved':
    case 'replacement_rejected':
    case 'replacement_assigned':
      return <Repeat className="w-4 h-4 text-light-primary shrink-0 mt-0.5" />;
    case 'availability_conflict':
    case 'event_cancelled':
      return <AlertTriangle className="w-4 h-4 text-light-warning shrink-0 mt-0.5" />;
    case 'ministry_join_result':
      return <Users className="w-4 h-4 text-light-primary shrink-0 mt-0.5" />;
    case 'service_reminder':
      return <Clock className="w-4 h-4 text-light-primary shrink-0 mt-0.5" />;
    default:
      return <Bell className="w-4 h-4 text-light-primary shrink-0 mt-0.5" />;
  }
}

export const SupabaseNotificationsView: React.FC = () => {
  const { currentUser, currentPermissions } = usePlatform();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const { ministries } = useSupabaseMinistries();

  const [tab, setTab] = useState<'inbox' | 'status'>('inbox');
  const [page, setPage] = useState<number>(1);
  const [onlyUnread, setOnlyUnread] = useState<boolean>(false);

  const isAdmin = isGeneralAdmin(currentUser, currentPermissions);

  const {
    items,
    totalCount,
    unreadCount,
    isLoading,
    isFetching,
    error,
    refetch,
    markAsRead,
    markAllAsRead,
    isMarking,
  } = useSupabaseNotificationsCenter({
    page,
    pageSize: NOTIFICATIONS_PAGE_SIZE,
    onlyUnread,
  });

  const {
    stats,
    isLoading: statsLoading,
    error: statsError,
    refetch: refetchStats,
  } = useSupabaseNotificationStats();

  const activeMinistryIds = useMemo(
    () => ministries.filter((m) => m.status === 'active').map((m) => m.id),
    [ministries]
  );

  if (!currentUser) return null;

  const totalPages = Math.max(1, Math.ceil(totalCount / NOTIFICATIONS_PAGE_SIZE));

  const handleMarkOneRead = async (id: string) => {
    try {
      await markAsRead(id);
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'No se pudo marcar como leída',
        description: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    }
  };

  const handleMarkAll = async () => {
    try {
      await markAllAsRead();
      showToast({
        variant: 'success',
        title: 'Notificaciones actualizadas',
        description: 'Todas tus notificaciones quedaron marcadas como leídas.',
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'No se pudieron marcar las notificaciones',
        description: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    }
  };

  const handleOpenDestination = async (item: SupabaseNotificationRow) => {
    if (!item.is_read) {
      await handleMarkOneRead(item.id);
    }
    if (!item.action_url) return;

    const destination = resolveSafeNotificationDestination({
      actionUrl: item.action_url,
      currentUser,
      permissions: currentPermissions,
      activeMinistryIds,
    });

    if (!destination.allowed || !destination.path) {
      showToast({
        variant: 'warning',
        title: 'Destino no accesible',
        description:
          destination.reason ?? 'El destino de esta notificación ya no está disponible para tu rol.',
      });
      return;
    }

    navigate(destination.path);
  };

  return (
    <AppShell
      title="Centro de notificaciones"
      subtitle={`${unreadCount} sin leer · Avisos internos reales registrados en Supabase`}
      headerActions={
        unreadCount > 0 ? (
          <button
            type="button"
            disabled={isMarking}
            onClick={() => void handleMarkAll()}
            className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-md hover:border-light-primary disabled:opacity-50"
          >
            <CheckCheck className="w-4 h-4" />
            <span>Marcar todas como leídas</span>
          </button>
        ) : undefined
      }
      maxWidthClass="max-w-4xl"
    >
      <div className="flex flex-col gap-gutter-md">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div className="inline-flex rounded-lg border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface p-0.5">
            <button
              type="button"
              onClick={() => setTab('inbox')}
              className={`px-gutter-sm py-1 rounded font-label text-label-md ${
                tab === 'inbox'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'text-light-on-surface-muted'
              }`}
            >
              Avisos internos ({totalCount})
            </button>
            <button
              type="button"
              onClick={() => setTab('status')}
              className={`px-gutter-sm py-1 rounded font-label text-label-md ${
                tab === 'status'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'text-light-on-surface-muted'
              }`}
            >
              {isAdmin ? 'Estado y estadísticas' : 'Estado del sistema'}
            </button>
          </div>

          {tab === 'inbox' && (
            <div className="flex items-center gap-gutter-sm">
              <label className="inline-flex items-center gap-1.5 font-label text-label-md cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyUnread}
                  onChange={(e) => {
                    setOnlyUnread(e.target.checked);
                    setPage(1);
                  }}
                  className="rounded text-light-primary"
                />
                <span>Solo sin leer</span>
              </label>
              <button
                type="button"
                disabled={isFetching}
                onClick={() => void refetch()}
                aria-label="Actualizar notificaciones"
                className="inline-flex items-center gap-1 px-gutter-xs py-1 rounded border border-light-outline dark:border-dark-outline font-label text-label-sm hover:border-light-primary disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Actualizar</span>
              </button>
            </div>
          )}
        </div>

        {tab === 'inbox' ? (
          isLoading ? (
            <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-xl text-center">
              <p className="text-body-md text-light-on-surface-muted">
                Consultando tus notificaciones en Supabase...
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
              icon={<Bell className="w-5 h-5" />}
              title={onlyUnread ? 'No tienes notificaciones sin leer' : 'Bandeja al día'}
              description={
                onlyUnread
                  ? 'Todas tus notificaciones visibles ya fueron leídas.'
                  : 'Cuando se publiquen planificaciones, confirmaciones o reemplazos vinculados a ti, aparecerán aquí.'
              }
            />
          ) : (
            <>
              <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated divide-y divide-light-outline dark:divide-dark-outline">
                {items.map((n) => {
                  const local = utcIsoToLocalSantiago(n.created_at);
                  const readLocal = n.read_at ? utcIsoToLocalSantiago(n.read_at) : null;
                  return (
                    <article
                      key={n.id}
                      className={`p-gutter-md flex flex-wrap items-start justify-between gap-gutter-sm ${
                        !n.is_read
                          ? 'bg-light-primary-container/15 dark:bg-dark-primary-container/15'
                          : ''
                      }`}
                    >
                      <div className="flex-1 min-w-0 flex items-start gap-gutter-sm">
                        {renderNotificationTypeIcon(n.type)}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {!n.is_read && (
                              <span
                                aria-label="Sin leer"
                                className="w-2 h-2 rounded-full bg-light-primary shrink-0"
                              />
                            )}
                            <span className="px-gutter-xs py-0.5 rounded bg-light-surface-subtle dark:bg-dark-surface font-label text-label-sm text-light-on-surface-muted">
                              {formatNotificationTypeLabel(n.type)}
                            </span>
                            <span
                              className={`text-label-sm font-label ${
                                n.is_read ? 'text-light-on-surface-muted' : 'text-light-primary'
                              }`}
                            >
                              {n.is_read ? 'Leída' : 'Sin leer'}
                            </span>
                          </div>
                          <h2
                            className={`font-title text-title-md mt-1 ${
                              !n.is_read ? 'font-semibold' : ''
                            }`}
                          >
                            {n.title}
                          </h2>
                          <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted mt-0.5">
                            {n.message}
                          </p>
                          <div className="flex flex-wrap items-center gap-gutter-md mt-1 text-label-sm text-light-on-surface-muted tabular-nums">
                            <span>
                              Recibida: {formatDateShortEs(local.dateLocal)} · {local.timeLocal}
                            </span>
                            {readLocal && (
                              <span>
                                Leída: {formatDateShortEs(readLocal.dateLocal)} · {readLocal.timeLocal}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-gutter-xs shrink-0">
                        {n.action_url && (
                          <button
                            type="button"
                            onClick={() => void handleOpenDestination(n)}
                            className="px-gutter-sm py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-sm hover:opacity-90"
                          >
                            Abrir
                          </button>
                        )}
                        {!n.is_read && (
                          <button
                            type="button"
                            disabled={isMarking}
                            onClick={() => void handleMarkOneRead(n.id)}
                            className="px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-sm hover:border-light-primary disabled:opacity-50"
                          >
                            Marcar leída
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-between gap-2 pt-gutter-xs">
                  <span className="text-label-md text-light-on-surface-muted tabular-nums">
                    Página {page} de {totalPages} · {totalCount} notificación(es)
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
          )
        ) : (
          <div className="flex flex-col gap-gutter-md">
            {/* Estado honesto del sistema de comunicaciones */}
            <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-sm">
              <div className="flex items-center gap-2">
                <Info className="w-5 h-5 text-light-primary shrink-0" />
                <h2 className="font-title text-title-lg">
                  Estado actual del sistema de comunicaciones
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-sm pt-1">
                <div className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-title text-title-md">
                      <Bell className="w-4 h-4 text-light-success shrink-0" />
                      <span>Notificaciones internas</span>
                    </div>
                    <span className="px-1.5 py-0.5 rounded bg-light-success-container text-light-on-success-container dark:bg-dark-success-container dark:text-dark-on-success-container font-label text-label-sm shrink-0">
                      Disponibles
                    </span>
                  </div>
                  <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                    Los avisos operativos (publicación, cambios, cancelaciones y reemplazos) se guardan en <code>notifications</code> y se consultan cada 60 s en primer plano.
                  </p>
                </div>

                <div className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-title text-title-md">
                      <Clock className="w-4 h-4 text-light-primary shrink-0" />
                      <span>Recordatorios 48 h</span>
                    </div>
                    <span className="px-1.5 py-0.5 rounded bg-light-surface-subtle dark:bg-dark-surface text-light-on-surface-muted dark:text-dark-on-surface-muted font-label text-label-sm shrink-0">
                      Cron externo
                    </span>
                  </div>
                  <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                    Configurados externamente en Supabase Cron (<code>vina-connect-internal-reminders</code>). El frontend no consulta <code>cron.job</code> ni verifica su ejecución en vivo.
                  </p>
                </div>

                <div className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-title text-title-md">
                      <Mail className="w-4 h-4 text-light-warning shrink-0" />
                      <span>Correos electrónicos</span>
                    </div>
                    <span className="px-1.5 py-0.5 rounded bg-light-warning-container text-light-on-warning-container dark:bg-dark-warning-container dark:text-dark-on-warning-container font-label text-label-sm shrink-0">
                      Motor preparado
                    </span>
                  </div>
                  <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                    Motor de correo preparado en backend (<code>vina-email-worker</code> + Resend) en modo deshabilitado por defecto. Los envíos de producción siguen pendientes de prueba controlada, dominio verificado y autorización.
                  </p>
                </div>
              </div>
            </section>

            {/* Estadísticas administrativas reales vía vc_get_notification_stats */}
            {isAdmin && (
              <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="w-5 h-5 text-light-primary shrink-0" />
                    <div>
                      <h2 className="font-title text-title-lg">
                        Cola y procesamiento de notificaciones
                      </h2>
                      <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                        Contadores agregados de trabajos en cola vía <code>vc_get_notification_stats</code> (distintos a mensajes leídos en bandeja)
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void refetchStats()}
                    className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-outline-strong font-label text-label-sm"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Actualizar</span>
                  </button>
                </div>

                {statsLoading ? (
                  <p className="text-body-md text-light-on-surface-muted">
                    Consultando estadísticas en Supabase...
                  </p>
                ) : statsError ? (
                  <p className="text-body-md text-light-error">{statsError.message}</p>
                ) : stats ? (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-sm">
                      <div className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm">
                        <span className="text-label-sm text-light-on-surface-muted block">
                          En cola (pendientes)
                        </span>
                        <span className="font-headline text-headline-md tabular-nums">
                          {stats.pending}
                        </span>
                      </div>
                      <div className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm">
                        <span className="text-label-sm text-light-on-surface-muted block">
                          En procesamiento
                        </span>
                        <span className="font-headline text-headline-md tabular-nums">
                          {stats.processing}
                        </span>
                      </div>
                      <div className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm">
                        <span className="text-label-sm text-light-on-surface-muted block">
                          Trabajos procesados
                        </span>
                        <span className="font-headline text-headline-md tabular-nums text-light-success">
                          {stats.sent}
                        </span>
                      </div>
                      <div className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm">
                        <span className="text-label-sm text-light-on-surface-muted block">
                          Trabajos fallidos
                        </span>
                        <span
                          className={`font-headline text-headline-md tabular-nums ${
                            stats.failed > 0 ? 'text-light-error' : ''
                          }`}
                        >
                          {stats.failed}
                        </span>
                      </div>
                      <div className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm">
                        <span className="text-label-sm text-light-on-surface-muted block">
                          Trabajos cancelados
                        </span>
                        <span className="font-headline text-headline-md tabular-nums">
                          {stats.cancelled}
                        </span>
                      </div>
                      <div className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm">
                        <span className="text-label-sm text-light-on-surface-muted block">
                          Correos procesados (cola)
                        </span>
                        <span className="font-headline text-headline-md tabular-nums">
                          {stats.emails_sent}
                        </span>
                      </div>
                      <div className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm col-span-2">
                        <span className="text-label-sm text-light-on-surface-muted block">
                          Recordatorios internos procesados (cola)
                        </span>
                        <span className="font-headline text-headline-md tabular-nums">
                          {stats.internal_sent}
                        </span>
                      </div>
                    </div>

                    <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                      Diferencia importante: estas cifras corresponden a trabajos en cola y procesados devueltos por{' '}
                      <code>vc_get_notification_stats</code>, no a avisos leídos por los usuarios (<code>notifications.is_read</code> / <code>read_at</code>) ni a entrega confirmada en correo externo.
                    </p>
                  </>
                ) : null}
              </section>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
};
