import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Save, ShieldCheck, Trash2 } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { ModuleNotEnabledNotice } from '../../components/ui/ModuleNotEnabledNotice';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { createUuid } from '../../lib/uuid';
import { SupabaseGeneralSettingsView } from './SupabaseGeneralSettingsView';

export const GeneralSettingsPage: React.FC = () => {
  const { isSupabaseAuth, isSupabaseSettings, currentUser } = usePlatform();
  if (isSupabaseSettings) {
    if (!currentUser) return null;
    return <SupabaseGeneralSettingsView />;
  }
  if (isSupabaseAuth) {
    if (!currentUser) return null;
    return (
      <AppShell
        title="Configuración general"
        subtitle="Parámetros institucionales de Iglesia Viña Los Ángeles"
        headerActions={
          <Link
            to="/admin/auditoria"
            className="px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
          >
            Ver auditoría
          </Link>
        }
        maxWidthClass="max-w-4xl"
      >
        <ModuleNotEnabledNotice
          title="Configuración operativa aún no conectada a Supabase"
          description="Los parámetros institucionales de planificación, plazos y compatibilidades simultáneas todavía no están conectados a Supabase en esta etapa."
        />
      </AppShell>
    );
  }
  return <DemoGeneralSettingsPage />;
};

const DemoGeneralSettingsPage: React.FC = () => {
  const { db, currentUser, updateDatabase } = usePlatform();
  const { showToast } = useToast();

  const [orgName, setOrgName] = useState(db?.organization.name ?? '');
  const [orgDesc, setOrgDesc] = useState(db?.organization.description ?? '');
  const [primaryColor, setPrimaryColor] = useState(
    db?.organization.settings.primary_color ?? '#DC8541'
  );
  const [logoUrl, setLogoUrl] = useState(db?.organization.logo_url ?? '');
  const [deadlineDay, setDeadlineDay] = useState(
    db?.organization.settings.availability_deadline_day ?? 15
  );
  const [maxMonthlyShifts, setMaxMonthlyShifts] = useState(
    db?.organization.settings.overload_max_monthly_shifts ?? 4
  );
  const [maxConsecutiveWeeks, setMaxConsecutiveWeeks] = useState(
    db?.organization.settings.overload_max_consecutive_weeks ?? 3
  );

  const [roleAId, setRoleAId] = useState(db?.serviceRoles[0]?.id ?? '');
  const [roleBId, setRoleBId] = useState(db?.serviceRoles[1]?.id ?? '');
  const [compatNotes, setCompatNotes] = useState('');

  if (!db || !currentUser) return null;

  const handleSaveOrgSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => ({
      ...prev,
      organization: {
        ...prev.organization,
        name: orgName.trim() || prev.organization.name,
        description: orgDesc.trim(),
        logo_url: logoUrl.trim() || undefined,
        settings: {
          ...prev.organization.settings,
          primary_color: primaryColor,
          availability_deadline_day: Math.min(28, Math.max(1, Number(deadlineDay))),
          overload_max_monthly_shifts: Math.max(1, Number(maxMonthlyShifts)),
          overload_max_consecutive_weeks: Math.max(1, Number(maxConsecutiveWeeks)),
        },
        updated_at: nowIso,
      },
      auditLogs: [
        {
          id: createUuid(),
          organization_id: prev.organization.id,
          actor_profile_id: currentUser.id,
          action: 'UPDATE_ORG_SETTINGS',
          entity_type: 'organization',
          entity_id: prev.organization.id,
          summary: `Actualizó configuración institucional (${orgName.trim()}, día límite ${deadlineDay}, sobrecarga ${maxMonthlyShifts}/mes).`,
          created_at: nowIso,
        },
        ...prev.auditLogs,
      ],
    }));
    showToast('Configuración general guardada.', 'success');
  };

  const handleAddCompatibility = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleAId || !roleBId || roleAId === roleBId) {
      showToast('Selecciona dos funciones distintas.', 'error');
      return;
    }

    const exists = db.roleCompatibilities.some(
      (c) =>
        (c.role_a_id === roleAId && c.role_b_id === roleBId) ||
        (c.role_a_id === roleBId && c.role_b_id === roleAId)
    );
    if (exists) {
      showToast('Esta pareja de funciones ya está registrada.', 'warning');
      return;
    }

    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => ({
      ...prev,
      roleCompatibilities: [
        ...prev.roleCompatibilities,
        {
          id: createUuid(),
          organization_id: prev.organization.id,
          role_a_id: roleAId,
          role_b_id: roleBId,
          authorized: true,
          notes: compatNotes.trim() || undefined,
          created_by: currentUser.id,
          created_at: nowIso,
        },
      ],
    }));
    setCompatNotes('');
    showToast('Compatibilidad simultánea autorizada.', 'success');
  };

  const handleToggleCompatibility = async (id: string) => {
    await updateDatabase((prev) => ({
      ...prev,
      roleCompatibilities: prev.roleCompatibilities.map((c) =>
        c.id === id ? { ...c, authorized: !c.authorized } : c
      ),
    }));
  };

  const handleDeleteCompatibility = async (id: string) => {
    await updateDatabase((prev) => ({
      ...prev,
      roleCompatibilities: prev.roleCompatibilities.filter((c) => c.id !== id),
    }));
  };

  const getRoleDisplayName = (roleId: string) => {
    const role = db.serviceRoles.find((r) => r.id === roleId);
    const min = role ? db.ministries.find((m) => m.id === role.ministry_id) : null;
    return role ? `${min?.name ?? ''} · ${role.name}` : 'Función';
  };

  return (
    <AppShell
      title="Configuración general"
      subtitle="Identidad institucional, fecha límite de disponibilidad, límites de sobrecarga y compatibilidad entre funciones"
      headerActions={
        <Link
          to="/admin/auditoria"
          className="px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
        >
          Ver auditoría completa
        </Link>
      }
      maxWidthClass="max-w-4xl"
    >
      <div className="flex flex-col gap-gutter-lg">
        {/* Identidad y parámetros operativos */}
        <form
          onSubmit={handleSaveOrgSettings}
          className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md"
        >
          <h2 className="font-title text-title-lg">Identidad y parámetros de planificación</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Nombre de la iglesia</span>
              <input
                type="text"
                required
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
              />
            </label>
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Color institucional primario</span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="h-9 w-12 rounded border border-light-outline-strong"
                />
                <input
                  type="text"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="flex-1 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
                />
              </div>
            </label>

            <label className="sm:col-span-2 flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Descripción</span>
              <input
                type="text"
                value={orgDesc}
                onChange={(e) => setOrgDesc(e.target.value)}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
              />
            </label>

            <label className="sm:col-span-2 flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">URL de logo (opcional)</span>
              <input
                type="url"
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="https://..."
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
              />
            </label>

            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Día límite mensual de disponibilidad</span>
              <input
                type="number"
                min={1}
                max={28}
                value={deadlineDay}
                onChange={(e) => setDeadlineDay(Number(e.target.value))}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
              />
            </label>

            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Alerta sobrecarga: turnos/mes</span>
              <input
                type="number"
                min={1}
                max={20}
                value={maxMonthlyShifts}
                onChange={(e) => setMaxMonthlyShifts(Number(e.target.value))}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
              />
            </label>

            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Alerta sobrecarga: semanas seguidas</span>
              <input
                type="number"
                min={1}
                max={12}
                value={maxConsecutiveWeeks}
                onChange={(e) => setMaxConsecutiveWeeks(Number(e.target.value))}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
              />
            </label>
          </div>

          <div className="flex justify-end pt-gutter-xs">
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90"
            >
              <Save className="w-4 h-4" />
              <span>Guardar configuración</span>
            </button>
          </div>
        </form>

        {/* Compatibilidad entre funciones simultáneas */}
        <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
          <div className="flex items-start gap-2">
            <ShieldCheck className="w-5 h-5 text-light-primary shrink-0 mt-0.5" />
            <div>
              <h2 className="font-title text-title-lg">Compatibilidad simultánea entre funciones</h2>
              <p className="text-body-md text-light-on-surface-muted">
                Por defecto ninguna función es compatible simultáneamente. Autoriza aquí pares específicos (ej. Líder de adoración + Guitarra acústica).
              </p>
            </div>
          </div>

          <form onSubmit={handleAddCompatibility} className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm">
            <select
              value={roleAId}
              onChange={(e) => setRoleAId(e.target.value)}
              className="rounded border border-light-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-body-md"
            >
              {db.serviceRoles.map((r) => (
                <option key={r.id} value={r.id}>
                  {getRoleDisplayName(r.id)}
                </option>
              ))}
            </select>
            <select
              value={roleBId}
              onChange={(e) => setRoleBId(e.target.value)}
              className="rounded border border-light-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 text-body-md"
            >
              {db.serviceRoles.map((r) => (
                <option key={r.id} value={r.id}>
                  {getRoleDisplayName(r.id)}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 px-gutter-md py-1 rounded bg-light-primary text-light-on-primary font-label text-label-md"
            >
              <Plus className="w-4 h-4" />
              <span>Autorizar par</span>
            </button>
          </form>

          <div className="divide-y divide-light-outline dark:divide-dark-outline">
            {db.roleCompatibilities.map((c) => (
              <div key={c.id} className="py-gutter-sm flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-title text-title-md">
                    {getRoleDisplayName(c.role_a_id)} + {getRoleDisplayName(c.role_b_id)}
                  </p>
                  {c.notes && (
                    <p className="text-label-sm text-light-on-surface-muted">{c.notes}</p>
                  )}
                </div>
                <div className="flex items-center gap-gutter-sm">
                  <label className="inline-flex items-center gap-1 text-label-md cursor-pointer">
                    <input
                      type="checkbox"
                      checked={c.authorized}
                      onChange={() => handleToggleCompatibility(c.id)}
                      className="rounded text-light-primary"
                    />
                    <span>Autorizado</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => handleDeleteCompatibility(c.id)}
                    aria-label="Eliminar regla"
                    className="p-1 text-light-on-surface-muted hover:text-light-error"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </AppShell>
  );
};
