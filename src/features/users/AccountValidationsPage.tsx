import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, UserCheck, X } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { EmptyState } from '../../components/ui/EmptyState';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { createUuid } from '../../lib/uuid';
import type { Profile } from '../../types/domain';

export const AccountValidationsPage: React.FC = () => {
  const { db, currentUser, updateDatabase } = usePlatform();
  const { showToast } = useToast();
  const [rejectTarget, setRejectTarget] = useState<Profile | null>(null);

  if (!db || !currentUser) return null;

  const pendingProfiles = db.profiles.filter((p) => p.account_status === 'pending');

  const handleDecision = async (profile: Profile, approve: boolean) => {
    const nowIso = new Date().toISOString();
    const nextStatus = approve ? 'active' : 'rejected';
    await updateDatabase((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) =>
        p.id === profile.id ? { ...p, account_status: nextStatus, updated_at: nowIso } : p
      ),
      organizationMemberships: prev.organizationMemberships.map((m) =>
        m.profile_id === profile.id
          ? {
              ...m,
              status: nextStatus,
              validated_by: currentUser.id,
              validated_at: nowIso,
              updated_at: nowIso,
            }
          : m
      ),
      auditLogs: [
        {
          id: createUuid(),
          organization_id: prev.organization.id,
          actor_profile_id: currentUser.id,
          action: approve ? 'APPROVE_ACCOUNT' : 'REJECT_ACCOUNT',
          entity_type: 'profile',
          entity_id: profile.id,
          summary: `${approve ? 'Validó' : 'Rechazó'} el registro de ${profile.full_name}.`,
          created_at: nowIso,
        },
        ...prev.auditLogs,
      ],
    }));
    showToast(
      approve
        ? `Acceso validado para ${profile.full_name}.`
        : `Solicitud de ${profile.full_name} rechazada.`,
      approve ? 'success' : 'info'
    );
  };

  return (
    <AppShell
      title="Validación de cuentas"
      subtitle={`${pendingProfiles.length} persona(s) esperan confirmación de pertenencia a la iglesia`}
      headerActions={
        <Link
          to="/admin/usuarios"
          className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Directorio de usuarios</span>
        </Link>
      }
      maxWidthClass="max-w-4xl"
    >
      {pendingProfiles.length === 0 ? (
        <EmptyState
          icon={<UserCheck className="w-5 h-5" />}
          title="No hay cuentas pendientes de validación"
          description="Todas las personas registradas ya fueron revisadas."
        />
      ) : (
        <div className="flex flex-col gap-gutter-md">
          {pendingProfiles.map((p) => (
            <article
              key={p.id}
              className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-wrap items-center justify-between gap-gutter-md"
            >
              <div>
                <h2 className="font-title text-title-lg">{p.full_name}</h2>
                <p className="text-body-md text-light-on-surface-muted">{p.email}</p>
              </div>
              <div className="flex items-center gap-gutter-sm">
                <button
                  type="button"
                  onClick={() => setRejectTarget(p)}
                  className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
                >
                  <X className="w-4 h-4" />
                  <span>Rechazar</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDecision(p, true)}
                  className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90"
                >
                  <Check className="w-4 h-4" />
                  <span>Validar acceso</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(rejectTarget)}
        title={`Rechazar cuenta de ${rejectTarget?.full_name ?? ''}`}
        description="La persona no podrá ingresar a los calendarios ni ministerios de la iglesia."
        confirmLabel="Rechazar acceso"
        destructive
        onCancel={() => setRejectTarget(null)}
        onConfirm={async () => {
          if (rejectTarget) {
            await handleDecision(rejectTarget, false);
          }
          setRejectTarget(null);
        }}
      />
    </AppShell>
  );
};
