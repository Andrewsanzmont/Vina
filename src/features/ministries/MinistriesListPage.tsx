import { interfaceMessage } from '../../lib/interfaceMessage';
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Archive, Check, Plus, RefreshCw, RotateCcw, Send, Users, X } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { EmptyState } from '../../components/ui/EmptyState';
import { MinistryIcon } from '../../components/ui/MinistryIcon';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { useSupabaseMinistries } from '../../hooks/useSupabaseMinistries';
import { canCreateMinistry, canManageMinistry } from '../../services/permissions';
import { createUuid } from '../../lib/uuid';
import type { Ministry, UUID } from '../../types/domain';

export const MinistriesListPage: React.FC = () => {
  const { db, currentUser, currentPermissions, isSupabaseMinistries, updateDatabase } = usePlatform();
  const {
    ministries: sbMinistries,
    areas: sbAreas,
    serviceRoles: sbRoles,
    ministryMemberships: sbMemberships,
    joinRequests: sbJoinRequests,
    permissionAssignments: sbPermissions,
    profilesById,
    isLoading: sbLoading,
    isFetching: sbFetching,
    error: sbError,
    refetch: sbRefetch,
    submitJoinRequest,
    cancelJoinRequest,
    isMutating,
  } = useSupabaseMinistries();
  const { showToast } = useToast();

  const [showArchived, setShowArchived] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<Ministry | null>(null);
  const [joinTarget, setJoinTarget] = useState<Ministry | null>(null);
  const [joinMessage, setJoinMessage] = useState('');
  const [busyMinistryId, setBusyMinistryId] = useState<UUID | null>(null);

  if (!currentUser || (!isSupabaseMinistries && !db)) return null;

  const canCreate = canCreateMinistry(currentUser, currentPermissions);

  if (isSupabaseMinistries) {
    const visibleMinistries = sbMinistries.filter((m) =>
      showArchived ? true : m.status === 'active'
    );
    const hasArchived = sbMinistries.some((m) => m.status === 'archived');

    const handleSupabaseJoinRequest = async (ministryId: UUID, ministryName: string) => {
      setBusyMinistryId(ministryId);
      try {
        await submitJoinRequest({ ministryId, userId: currentUser.id });
        showToast(`Solicitud enviada a los líderes de ${ministryName}.`, 'success');
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'No se pudo enviar la solicitud.',
          'error'
        );
      } finally {
        setBusyMinistryId(null);
      }
    };

    const handleSupabaseCancelJoin = async (requestId: UUID, ministryId: UUID) => {
      setBusyMinistryId(ministryId);
      try {
        await cancelJoinRequest({ requestId, userId: currentUser.id });
        showToast('Solicitud de ingreso cancelada.', 'info');
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'No se pudo cancelar la solicitud.',
          'error'
        );
      } finally {
        setBusyMinistryId(null);
      }
    };

    return (
      <AppShell
        title="Ministerios"
        subtitle="Áreas de servicio, subáreas, equipos y funciones habilitadas en Iglesia Viña Los Ángeles"
        headerActions={
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <button
              type="button"
              onClick={() => void sbRefetch()}
              disabled={sbFetching}
              className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface-subtle disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${sbFetching ? 'animate-spin' : ''}`} />
              <span>Actualizar</span>
            </button>
            {hasArchived && (
              <button
                type="button"
                onClick={() => setShowArchived((s) => !s)}
                className="px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface-subtle"
              >
                {showArchived ? 'Ocultar archivados' : 'Ver archivados'}
              </button>
            )}
            {canCreate && (
              <Link
                to="/ministerios/nuevo"
                className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90"
              >
                <Plus className="w-4 h-4" />
                <span>Crear ministerio</span>
              </Link>
            )}
          </div>
        }
        maxWidthClass="max-w-6xl"
      >
        {sbLoading ? (
          <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-xl text-center">
            <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Cargando ministerios...
            </p>
          </div>
        ) : sbError ? (
          <div className="rounded-xl border border-light-error bg-light-error-container/25 dark:bg-dark-error-container/25 p-gutter-lg flex flex-col gap-gutter-sm">
            <div className="flex items-start gap-gutter-sm text-body-md text-light-on-error-container dark:text-dark-on-error-container">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-light-error dark:text-dark-error" />
              <div>
                <p className="font-title text-title-md">Error al consultar ministerios</p>
                <p className="mt-1">{interfaceMessage(sbError.message)}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void sbRefetch()}
              className="self-start inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-md"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Reintentar</span>
            </button>
          </div>
        ) : visibleMinistries.length === 0 ? (
          <EmptyState
            title="No hay ministerios creados todavía"
            description={
              canCreate
                ? 'Crea el primer ministerio desde cero y configura sus subáreas, equipos y funciones reales.'
                : 'El administrador general aún no ha configurado ministerios activos en la iglesia.'
            }
            action={
              canCreate ? (
                <Link
                  to="/ministerios/nuevo"
                  className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md"
                >
                  <Plus className="w-4 h-4" />
                  <span>Crear primer ministerio</span>
                </Link>
              ) : undefined
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-md">
            {visibleMinistries.map((m) => {
              const membersCount = sbMemberships.filter(
                (mm) => mm.ministry_id === m.id && mm.status === 'active'
              ).length;
              const rolesCount = sbRoles.filter(
                (r) => r.ministry_id === m.id && r.status === 'active'
              ).length;
              const areasCount = sbAreas.filter(
                (a) => a.ministry_id === m.id && a.status === 'active'
              ).length;
              const leaders = sbPermissions
                .filter((p) => p.permission === 'ministry_leader' && p.ministry_id === m.id)
                .map((p) => profilesById[p.user_id]?.full_name?.trim())
                .filter((name): name is string => Boolean(name));

              const isMember = sbMemberships.some(
                (mm) =>
                  mm.ministry_id === m.id &&
                  mm.user_id === currentUser.id &&
                  mm.status === 'active'
              );
              const pendingJoin = sbJoinRequests.find(
                (jr) =>
                  jr.ministry_id === m.id &&
                  jr.user_id === currentUser.id &&
                  jr.status === 'pending'
              );
              const isBusy = isMutating && busyMinistryId === m.id;

              return (
                <article
                  key={m.id}
                  className={`rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col justify-between gap-gutter-md ${
                    m.status === 'archived' ? 'opacity-70' : ''
                  }`}
                >
                  <div className="flex flex-col gap-gutter-sm">
                    <div className="flex items-start justify-between gap-gutter-sm">
                      <div className="flex items-center gap-gutter-sm min-w-0">
                        <div
                          className="w-10 h-10 rounded-lg flex items-center justify-center text-white shrink-0"
                          style={{ backgroundColor: m.color || '#DC8541' }}
                        >
                          <MinistryIcon icon={m.icon || 'layers'} className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <h2 className="font-title text-title-lg truncate">{m.name}</h2>
                          <span className="font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted block truncate">
                            {m.status === 'archived'
                              ? 'Archivado'
                              : leaders.length > 0
                              ? `Líder: ${leaders.join(', ')}`
                              : 'Sin líder asignado'}
                          </span>
                        </div>
                      </div>

                      {isMember && (
                        <span className="inline-flex items-center gap-1 px-gutter-sm py-0.5 rounded-full bg-light-success-container dark:bg-dark-success-container text-light-on-success-container dark:text-dark-on-success-container font-label text-label-sm shrink-0">
                          <Check className="w-3 h-3" />
                          <span>Miembro</span>
                        </span>
                      )}
                    </div>

                    <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted line-clamp-2">
                      {m.description || 'Ministerio de servicio de la iglesia.'}
                    </p>

                    <div className="flex flex-wrap gap-gutter-sm text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" />
                        {membersCount} servidores
                      </span>
                      <span>· {rolesCount} funciones</span>
                      {areasCount > 0 && <span>· {areasCount} subáreas</span>}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-sm border-t border-light-outline dark:border-dark-outline">
                    <Link
                      to={`/ministerios/${m.id}`}
                      className="px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
                    >
                      Ver detalle
                    </Link>

                    <div className="flex flex-wrap items-center gap-gutter-xs">
                      {!isMember && !pendingJoin && m.status === 'active' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSupabaseJoinRequest(m.id, m.name)}
                          className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-50"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>{isBusy ? 'Enviando...' : 'Solicitar ingreso'}</span>
                        </button>
                      )}
                      {pendingJoin && (
                        <>
                          <span className="px-gutter-sm py-gutter-xs rounded bg-light-warning-container dark:bg-dark-warning-container text-light-on-warning-container dark:text-dark-on-warning-container font-label text-label-sm">
                            Solicitud enviada
                          </span>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSupabaseCancelJoin(pendingJoin.id, m.id)}
                            title="Cancelar solicitud"
                            className="inline-flex items-center gap-1 px-gutter-xs py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong text-label-sm font-label hover:bg-light-surface-subtle dark:hover:bg-dark-surface disabled:opacity-50"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Cancelar</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </AppShell>
    );
  }

  // Modo demostración local
  if (!db) return null;

  const visibleMinistries = db.ministries.filter((m) =>
    showArchived ? true : m.status === 'active'
  );

  const handleToggleArchive = async () => {
    if (!archiveTarget) return;
    const nextStatus = archiveTarget.status === 'active' ? 'archived' : 'active';
    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => ({
      ...prev,
      ministries: prev.ministries.map((m) =>
        m.id === archiveTarget.id ? { ...m, status: nextStatus, updated_at: nowIso } : m
      ),
      auditLogs: [
        {
          id: createUuid(),
          organization_id: prev.organization.id,
          actor_profile_id: currentUser.id,
          action: nextStatus === 'archived' ? 'ARCHIVE_MINISTRY' : 'RESTORE_MINISTRY',
          entity_type: 'ministry',
          entity_id: archiveTarget.id,
          summary: `${nextStatus === 'archived' ? 'Archivó' : 'Reactivó'} el ministerio ${archiveTarget.name}.`,
          created_at: nowIso,
        },
        ...prev.auditLogs,
      ],
    }));
    showToast(
      nextStatus === 'archived' ? 'Ministerio archivado.' : 'Ministerio reactivado.',
      'info'
    );
    setArchiveTarget(null);
  };

  const handleRequestJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinTarget) return;
    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => {
      const leaders = prev.permissionAssignments
        .filter(
          (p) =>
            (p.role === 'ministry_leader' && p.ministry_id === joinTarget.id) ||
            p.role === 'general_admin' ||
            p.role === 'superadmin'
        )
        .map((p) => p.profile_id);
      const uniqueLeaders = Array.from(new Set(leaders));

      return {
        ...prev,
        ministryJoinRequests: [
          {
            id: createUuid(),
            ministry_id: joinTarget.id,
            profile_id: currentUser.id,
            message: joinMessage.trim() || undefined,
            status: 'pending',
            created_at: nowIso,
          },
          ...prev.ministryJoinRequests,
        ],
        notifications: [
          ...uniqueLeaders.map((leaderId) => ({
            id: createUuid(),
            organization_id: prev.organization.id,
            recipient_profile_id: leaderId,
            type: 'join_requested' as const,
            title: `Solicitud de ingreso · ${joinTarget.name}`,
            body: `${currentUser.full_name} solicitó incorporarse a ${joinTarget.name}.`,
            link_path: `/ministerios/${joinTarget.id}/servidores`,
            read_at: null,
            email_queued: true,
            created_at: nowIso,
          })),
          ...prev.notifications,
        ],
      };
    });
    showToast(`Solicitud enviada a los líderes de ${joinTarget.name}.`, 'success');
    setJoinTarget(null);
    setJoinMessage('');
  };

  return (
    <AppShell
      title="Ministerios"
      subtitle="Áreas de servicio, equipos y funciones habilitadas en la iglesia"
      headerActions={
        <div className="flex items-center gap-gutter-sm">
          <button
            type="button"
            onClick={() => setShowArchived((s) => !s)}
            className="px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface-subtle"
          >
            {showArchived ? 'Ocultar archivados' : 'Ver archivados'}
          </button>
          {canCreate && (
            <Link
              to="/ministerios/nuevo"
              className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90"
            >
              <Plus className="w-4 h-4" />
              <span>Crear ministerio</span>
            </Link>
          )}
        </div>
      }
      maxWidthClass="max-w-6xl"
    >
      {visibleMinistries.length === 0 ? (
        <EmptyState
          title="No hay ministerios creados todavía"
          description={
            canCreate
              ? 'Puedes crear ministerios personalizados o partir desde una plantilla editable para organizar tus equipos y funciones.'
              : 'El administrador general aún no ha configurado ministerios activos en esta iglesia.'
          }
          action={
            canCreate ? (
              <Link
                to="/ministerios/nuevo"
                className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md"
              >
                <Plus className="w-4 h-4" />
                <span>Crear primer ministerio</span>
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-md">
          {visibleMinistries.map((m) => {
            const membersCount = db.ministryMemberships.filter(
              (mm) => mm.ministry_id === m.id && mm.status === 'active'
            ).length;
            const rolesCount = db.serviceRoles.filter((r) => r.ministry_id === m.id).length;
            const areasCount = db.ministryAreas.filter((a) => a.ministry_id === m.id).length;
            const leaders = db.permissionAssignments
              .filter((p) => p.role === 'ministry_leader' && p.ministry_id === m.id)
              .map((p) => db.profiles.find((prof) => prof.id === p.profile_id)?.full_name)
              .filter(Boolean);

            const isMember = db.ministryMemberships.some(
              (mm) =>
                mm.ministry_id === m.id &&
                mm.profile_id === currentUser.id &&
                mm.status === 'active'
            );
            const hasPendingJoin = db.ministryJoinRequests.some(
              (jr) =>
                jr.ministry_id === m.id &&
                jr.profile_id === currentUser.id &&
                jr.status === 'pending'
            );
            const canManage = canManageMinistry(currentUser, currentPermissions, m.id);

            return (
              <article
                key={m.id}
                className={`rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col justify-between gap-gutter-md ${
                  m.status === 'archived' ? 'opacity-70' : ''
                }`}
              >
                <div className="flex flex-col gap-gutter-sm">
                  <div className="flex items-start justify-between gap-gutter-sm">
                    <div className="flex items-center gap-gutter-sm">
                      <div
                        className="w-10 h-10 rounded-lg flex items-center justify-center text-white shrink-0"
                        style={{ backgroundColor: m.color || '#DC8541' }}
                      >
                        <MinistryIcon icon={m.icon} className="w-5 h-5" />
                      </div>
                      <div>
                        <h2 className="font-title text-title-lg">{m.name}</h2>
                        <span className="font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                          {m.status === 'archived'
                            ? 'Archivado'
                            : leaders.length > 0
                            ? `Líder: ${leaders.join(', ')}`
                            : 'Sin líder asignado'}
                        </span>
                      </div>
                    </div>

                    {isMember && (
                      <span className="inline-flex items-center gap-1 px-gutter-sm py-0.5 rounded-full bg-light-success-container dark:bg-dark-success-container text-light-on-success-container dark:text-dark-on-success-container font-label text-label-sm">
                        <Check className="w-3 h-3" />
                        <span>Miembro</span>
                      </span>
                    )}
                  </div>

                  <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted line-clamp-2">
                    {m.description || 'Ministerio de servicio de la iglesia.'}
                  </p>

                  <div className="flex flex-wrap gap-gutter-sm text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Users className="w-3.5 h-3.5" />
                      {membersCount} servidores
                    </span>
                    <span>· {rolesCount} funciones</span>
                    {areasCount > 0 && <span>· {areasCount} subáreas</span>}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-sm border-t border-light-outline dark:border-dark-outline">
                  <Link
                    to={`/ministerios/${m.id}`}
                    className="px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
                  >
                    Ver detalle
                  </Link>

                  <div className="flex items-center gap-gutter-xs">
                    {!isMember && !hasPendingJoin && m.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => setJoinTarget(m)}
                        className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Solicitar ingreso</span>
                      </button>
                    )}
                    {hasPendingJoin && (
                      <span className="px-gutter-sm py-gutter-xs rounded bg-light-warning-container dark:bg-dark-warning-container text-light-on-warning-container dark:text-dark-on-warning-container font-label text-label-sm">
                        Solicitud enviada
                      </span>
                    )}
                    {canCreate && canManage && (
                      <button
                        type="button"
                        onClick={() => setArchiveTarget(m)}
                        title={m.status === 'active' ? 'Archivar ministerio' : 'Reactivar ministerio'}
                        className="p-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong text-light-on-surface-muted hover:text-light-on-surface"
                      >
                        {m.status === 'active' ? (
                          <Archive className="w-4 h-4" />
                        ) : (
                          <RotateCcw className="w-4 h-4" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Confirmación archivar/reactivar */}
      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title={
          archiveTarget?.status === 'active'
            ? `Archivar ministerio ${archiveTarget.name}`
            : `Reactivar ministerio ${archiveTarget?.name ?? ''}`
        }
        description={
          archiveTarget?.status === 'active'
            ? 'El ministerio dejará de mostrarse como activo pero conservará todo su historial de reuniones y asignaciones.'
            : 'El ministerio volverá a estar activo para planificación y solicitudes.'
        }
        confirmLabel={archiveTarget?.status === 'active' ? 'Archivar' : 'Reactivar'}
        destructive={archiveTarget?.status === 'active'}
        onCancel={() => setArchiveTarget(null)}
        onConfirm={handleToggleArchive}
      />

      {/* Modal solicitud de ingreso */}
      {joinTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-negro-institucional/50 flex items-center justify-center p-gutter-md"
        >
          <form
            onSubmit={handleRequestJoin}
            className="w-full max-w-md rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md"
          >
            <h2 className="font-headline text-headline-md">
              Solicitar ingreso a {joinTarget.name}
            </h2>
            <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Tu solicitud llegará al líder del ministerio para su aprobación y habilitación de funciones.
            </p>
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Mensaje o área de interés (opcional)</span>
              <textarea
                rows={3}
                value={joinMessage}
                onChange={(e) => setJoinMessage(e.target.value)}
                placeholder="Ej. Me gustaría servir en fotografía o apoyo técnico..."
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md"
              />
            </label>
            <div className="flex justify-end gap-gutter-sm">
              <button
                type="button"
                onClick={() => {
                  setJoinTarget(null);
                  setJoinMessage('');
                }}
                className="px-gutter-md py-gutter-sm rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md"
              >
                Enviar solicitud
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
};
