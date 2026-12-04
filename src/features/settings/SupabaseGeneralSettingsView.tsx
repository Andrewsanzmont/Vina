import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeftRight,
  Building2,
  Clock,
  Edit3,
  Info,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { EmptyState } from '../../components/ui/EmptyState';
import { useToast } from '../../contexts/ToastContext';
import { useSupabaseMinistries } from '../../hooks/useSupabaseMinistries';
import { useSupabaseSettings } from '../../hooks/useSupabaseSettings';
import {
  findExistingCompatibilityRule,
  validateOrganizationSettingsInput,
  validateRoleCompatibilityInput,
} from '../../services/supabase/supabaseSettingsService';
import type { SupabaseRoleCompatibilityRow } from '../../types/domain';
import { formatDateShortEs, utcIsoToLocalSantiago } from '../../utils/datetime';

export const SupabaseGeneralSettingsView: React.FC = () => {
  const { showToast } = useToast();
  const {
    isAdmin,
    organization,
    normalizedSettings,
    compatibilities,
    isLoadingOrganization,
    isLoadingCompatibilities,
    organizationError,
    compatibilitiesError,
    refetchOrganization,
    refetchCompatibilities,
    updateSettings,
    setRoleCompatibility,
    isUpdatingSettings,
    isSavingCompatibility,
  } = useSupabaseSettings();

  const {
    ministries,
    serviceRoles,
    isLoading: ministriesLoading,
  } = useSupabaseMinistries();

  // Estado del formulario de parámetros operativos
  const [deadlineDay, setDeadlineDay] = useState<number>(normalizedSettings.availability_deadline_day);
  const [monthlyWarning, setMonthlyWarning] = useState<number>(normalizedSettings.monthly_turn_warning);
  const [consecutiveWarning, setConsecutiveWarning] = useState<number>(
    normalizedSettings.consecutive_weeks_warning
  );
  const [warnDoubleMeeting, setWarnDoubleMeeting] = useState<boolean>(
    normalizedSettings.warn_double_meeting
  );

  useEffect(() => {
    setDeadlineDay(normalizedSettings.availability_deadline_day);
    setMonthlyWarning(normalizedSettings.monthly_turn_warning);
    setConsecutiveWarning(normalizedSettings.consecutive_weeks_warning);
    setWarnDoubleMeeting(normalizedSettings.warn_double_meeting);
  }, [
    normalizedSettings.availability_deadline_day,
    normalizedSettings.monthly_turn_warning,
    normalizedSettings.consecutive_weeks_warning,
    normalizedSettings.warn_double_meeting,
  ]);

  // Estado de reglas de compatibilidad entre funciones
  const activeMinistries = useMemo(
    () =>
      ministries
        .filter((m) => m.status === 'active')
        .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    [ministries]
  );

  const activeRoles = useMemo(
    () =>
      serviceRoles
        .filter((r) => r.status === 'active')
        .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    [serviceRoles]
  );

  const ministriesById = useMemo(() => {
    const map: Record<string, (typeof ministries)[number]> = {};
    for (const m of ministries) map[m.id] = m;
    return map;
  }, [ministries]);

  const rolesById = useMemo(() => {
    const map: Record<string, (typeof serviceRoles)[number]> = {};
    for (const r of serviceRoles) map[r.id] = r;
    return map;
  }, [serviceRoles]);

  const [ministryAId, setMinistryAId] = useState<string>('');
  const [roleAId, setRoleAId] = useState<string>('');
  const [ministryBId, setMinistryBId] = useState<string>('');
  const [roleBId, setRoleBId] = useState<string>('');
  const [isCompatible, setIsCompatible] = useState<boolean>(true);
  const [compatDescription, setCompatDescription] = useState<string>('');
  const [compatFormError, setCompatFormError] = useState<string | null>(null);

  // Filtros del listado de reglas de compatibilidad
  const [filterMinistryId, setFilterMinistryId] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'compatible' | 'incompatible'>('all');
  const [filterSearch, setFilterSearch] = useState<string>('');

  // Inicializar selectores cuando cargan los ministerios y funciones activos
  useEffect(() => {
    if (activeMinistries.length === 0 || activeRoles.length === 0) return;
    if (!ministryAId) {
      setMinistryAId(activeMinistries[0].id);
    }
    if (!ministryBId) {
      setMinistryBId(activeMinistries[0].id);
    }
  }, [activeMinistries, activeRoles, ministryAId, ministryBId]);

  const rolesForMinistryA = useMemo(
    () => activeRoles.filter((r) => !ministryAId || r.ministry_id === ministryAId),
    [activeRoles, ministryAId]
  );

  const rolesForMinistryB = useMemo(
    () => activeRoles.filter((r) => !ministryBId || r.ministry_id === ministryBId),
    [activeRoles, ministryBId]
  );

  useEffect(() => {
    if (rolesForMinistryA.length > 0 && !rolesForMinistryA.some((r) => r.id === roleAId)) {
      setRoleAId(rolesForMinistryA[0].id);
    } else if (rolesForMinistryA.length === 0 && roleAId) {
      setRoleAId('');
    }
  }, [rolesForMinistryA, roleAId]);

  useEffect(() => {
    if (rolesForMinistryB.length > 0 && !rolesForMinistryB.some((r) => r.id === roleBId)) {
      const alt = rolesForMinistryB.find((r) => r.id !== roleAId) ?? rolesForMinistryB[0];
      setRoleBId(alt.id);
    } else if (rolesForMinistryB.length === 0 && roleBId) {
      setRoleBId('');
    }
  }, [rolesForMinistryB, roleBId, roleAId]);

  const existingMatchedRule = useMemo(
    () => findExistingCompatibilityRule(compatibilities, roleAId, roleBId),
    [compatibilities, roleAId, roleBId]
  );

  useEffect(() => {
    setCompatFormError(null);
    if (existingMatchedRule) {
      setIsCompatible(existingMatchedRule.is_compatible);
      setCompatDescription(existingMatchedRule.description ?? '');
    }
  }, [existingMatchedRule]);

  const filteredRules = useMemo(() => {
    const q = filterSearch.trim().toLowerCase();
    return compatibilities.filter((rule) => {
      if (filterMinistryId !== 'all') {
        if (rule.ministry_a_id !== filterMinistryId && rule.ministry_b_id !== filterMinistryId) {
          return false;
        }
      }
      if (filterStatus === 'compatible' && !rule.is_compatible) return false;
      if (filterStatus === 'incompatible' && rule.is_compatible) return false;

      if (q) {
        const roleA = rolesById[rule.role_a_id]?.name ?? '';
        const roleB = rolesById[rule.role_b_id]?.name ?? '';
        const minA = ministriesById[rule.ministry_a_id]?.name ?? '';
        const minB = ministriesById[rule.ministry_b_id]?.name ?? '';
        const desc = rule.description ?? '';
        const haystack = `${roleA} ${roleB} ${minA} ${minB} ${desc}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [compatibilities, filterMinistryId, filterStatus, filterSearch, rolesById, ministriesById]);

  const handleSaveOrgSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isUpdatingSettings || isLoadingOrganization || !organization) return;

    const payload = {
      availabilityDeadlineDay: Math.trunc(Number(deadlineDay)),
      monthlyTurnWarning: Math.trunc(Number(monthlyWarning)),
      consecutiveWeeksWarning: Math.trunc(Number(consecutiveWarning)),
      warnDoubleMeeting: Boolean(warnDoubleMeeting),
    };

    const validationError = validateOrganizationSettingsInput(payload);
    if (validationError) {
      showToast({
        variant: 'error',
        title: 'Datos inválidos',
        description: validationError,
      });
      return;
    }

    try {
      await updateSettings(payload);
      showToast({
        variant: 'success',
        title: 'Configuración guardada en Supabase',
        description:
          'Los umbrales orientativos de disponibilidad y planificación ya reflejan estos cambios.',
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'No se pudo guardar la configuración',
        description: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    }
  };

  const handleSaveCompatibilityRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingCompatibility) return;
    setCompatFormError(null);

    const validationError = validateRoleCompatibilityInput({
      firstRoleId: roleAId,
      secondRoleId: roleBId,
      isCompatible,
      description: compatDescription,
    });
    if (validationError) {
      setCompatFormError(validationError);
      return;
    }

    try {
      await setRoleCompatibility({
        firstRoleId: roleAId,
        secondRoleId: roleBId,
        isCompatible,
        description: compatDescription,
      });
      showToast({
        variant: 'success',
        title: existingMatchedRule
          ? 'Regla de compatibilidad actualizada'
          : 'Regla de compatibilidad guardada',
        description: 'La evaluación de solapamientos en planificación ya utilizará esta regla.',
      });
      if (!existingMatchedRule) {
        setCompatDescription('');
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'No se pudo guardar la regla en Supabase.';
      setCompatFormError(msg);
      showToast({
        variant: 'error',
        title: 'No se pudo aplicar la regla',
        description: msg,
      });
    }
  };

  const handleLoadRuleToForm = (rule: SupabaseRoleCompatibilityRow) => {
    setMinistryAId(rule.ministry_a_id);
    setRoleAId(rule.role_a_id);
    setMinistryBId(rule.ministry_b_id);
    setRoleBId(rule.role_b_id);
    setIsCompatible(rule.is_compatible);
    setCompatDescription(rule.description ?? '');
    setCompatFormError(null);
  };

  const formatRoleDisplay = (roleId: string, ministryId: string) => {
    const role = rolesById[roleId];
    const min = ministriesById[ministryId];
    return `${min?.name ?? 'Ministerio'} · ${role?.name ?? 'Función'}`;
  };

  return (
    <AppShell
      title="Configuración general"
      subtitle="Parámetros operativos reales y compatibilidad entre funciones en Supabase"
      headerActions={
        <Link
          to="/admin/auditoria"
          className="px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md hover:border-light-primary"
        >
          Ver auditoría
        </Link>
      }
      maxWidthClass="max-w-5xl"
    >
      {!isAdmin ? (
        <EmptyState
          title="Acceso restringido"
          description="Solo administradores generales de la iglesia pueden modificar parámetros operativos o reglas de compatibilidad."
        />
      ) : (
        <div className="flex flex-col gap-gutter-lg">
          {/* Bloque 1: Datos institucionales (solo lectura) */}
          <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Building2 className="w-5 h-5 text-light-primary shrink-0" />
                <h2 className="font-title text-title-lg">Identidad institucional</h2>
              </div>
              <span className="px-gutter-sm py-0.5 rounded bg-light-surface-subtle dark:bg-dark-surface text-label-sm font-label text-light-on-surface-muted">
                Solo lectura
              </span>
            </div>

            {isLoadingOrganization ? (
              <p className="text-body-md text-light-on-surface-muted">
                Consultando información de la organización en Supabase...
              </p>
            ) : organizationError ? (
              <div className="rounded-lg border border-light-error bg-light-error-container/30 p-gutter-sm flex items-center justify-between gap-2">
                <span className="text-body-md text-light-on-error-container dark:text-dark-on-error-container">
                  {organizationError.message}
                </span>
                <button
                  type="button"
                  onClick={() => void refetchOrganization()}
                  className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-outline-strong text-label-sm font-label"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Reintentar</span>
                </button>
              </div>
            ) : organization ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-md pt-1">
                <div>
                  <span className="text-label-sm text-light-on-surface-muted block">Nombre</span>
                  <p className="font-title text-title-md">{organization.name}</p>
                </div>
                <div>
                  <span className="text-label-sm text-light-on-surface-muted block">
                    Zona horaria oficial
                  </span>
                  <p className="font-title text-title-md tabular-nums">{organization.timezone}</p>
                </div>
                <div>
                  <span className="text-label-sm text-light-on-surface-muted block">
                    Última actualización
                  </span>
                  <p className="text-body-md tabular-nums">
                    {formatDateShortEs(utcIsoToLocalSantiago(organization.updated_at).dateLocal)} ·{' '}
                    {utcIsoToLocalSantiago(organization.updated_at).timeLocal}
                  </p>
                </div>
                {organization.description && (
                  <div className="sm:col-span-3">
                    <span className="text-label-sm text-light-on-surface-muted block">
                      Descripción
                    </span>
                    <p className="text-body-md text-light-on-surface-muted">
                      {organization.description}
                    </p>
                  </div>
                )}
              </div>
            ) : null}
          </section>

          {/* Bloque 2: Parámetros operativos editables vía vc_update_settings */}
          <form
            onSubmit={(e) => void handleSaveOrgSettings(e)}
            className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md"
          >
            <div>
              <h2 className="font-title text-title-lg">Parámetros operativos de planificación</h2>
              <p className="text-body-md text-light-on-surface-muted">
                Estos parámetros orientan los avisos de disponibilidad y las advertencias informativas no bloqueantes en el planificador.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">
                  Día límite mensual de disponibilidad (1–31)
                </span>
                <input
                  type="number"
                  min={1}
                  max={31}
                  required
                  disabled={isLoadingOrganization || !organization}
                  value={deadlineDay}
                  onChange={(e) => setDeadlineDay(Number(e.target.value))}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums disabled:opacity-60"
                />
                <span className="text-label-sm text-light-on-surface-muted">
                  Referencia orientativa visible en Mi Disponibilidad. Nunca bloquea el registro de ausencias.
                </span>
              </label>

              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">
                  Alerta por turnos mensuales (1–100)
                </span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  required
                  disabled={isLoadingOrganization || !organization}
                  value={monthlyWarning}
                  onChange={(e) => setMonthlyWarning(Number(e.target.value))}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums disabled:opacity-60"
                />
                <span className="text-label-sm text-light-on-surface-muted">
                  Cantidad de reuniones en un mismo mes desde la cual se muestra advertencia no bloqueante.
                </span>
              </label>

              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">
                  Alerta por semanas consecutivas (1–52)
                </span>
                <input
                  type="number"
                  min={1}
                  max={52}
                  required
                  disabled={isLoadingOrganization || !organization}
                  value={consecutiveWarning}
                  onChange={(e) => setConsecutiveWarning(Number(e.target.value))}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums disabled:opacity-60"
                />
                <span className="text-label-sm text-light-on-surface-muted">
                  Semanas seguidas sirviendo desde las cuales el planificador emite advertencia informativa.
                </span>
              </label>

              <div className="flex flex-col gap-gutter-xs justify-center rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/50 dark:bg-dark-surface/50 p-gutter-sm">
                <label className="flex items-start gap-gutter-sm cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={isLoadingOrganization || !organization}
                    checked={warnDoubleMeeting}
                    onChange={(e) => setWarnDoubleMeeting(e.target.checked)}
                    className="mt-1 rounded text-light-primary"
                  />
                  <span>
                    <span className="font-label text-label-md block">
                      Advertir doble servicio en el mismo día
                    </span>
                    <span className="text-label-sm text-light-on-surface-muted">
                      Muestra advertencia informativa cuando una persona sirve en más de una reunión el mismo día.
                    </span>
                  </span>
                </label>
              </div>
            </div>

            {/* Recordatorio 48h de solo lectura */}
            <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/60 dark:bg-dark-surface/60 p-gutter-sm flex items-start gap-gutter-sm">
              <Clock className="w-4 h-4 text-light-primary shrink-0 mt-0.5" />
              <div className="text-label-md">
                <p className="font-medium">
                  Recordatorio previo fijo: {normalizedSettings.reminder_hours} horas antes del servicio
                </p>
                <p className="text-label-sm text-light-on-surface-muted">
                  Valor informativo administrado por el sistema. Los recordatorios automáticos de 48 h requieren un worker o tarea programada en backend para ejecutarse.
                </p>
              </div>
            </div>

            <div className="flex justify-end pt-gutter-xs">
              <button
                type="submit"
                disabled={isLoadingOrganization || !organization || isUpdatingSettings}
                className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{isUpdatingSettings ? 'Guardando...' : 'Guardar configuración'}</span>
              </button>
            </div>
          </form>

          {/* Bloque 3: Compatibilidad entre funciones simultáneas */}
          <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
            <div className="flex items-start gap-2">
              <ShieldCheck className="w-5 h-5 text-light-primary shrink-0 mt-0.5" />
              <div>
                <h2 className="font-title text-title-lg">
                  Reglas de compatibilidad entre funciones
                </h2>
                <p className="text-body-md text-light-on-surface-muted">
                  Por defecto ninguna función es compatible simultáneamente en un mismo horario. Configura pares del mismo o distinto ministerio mediante{' '}
                  <code className="text-label-sm">vc_set_role_compatibility</code>.
                </p>
              </div>
            </div>

            {compatFormError && (
              <div className="rounded-lg border border-light-error bg-light-error-container/30 p-gutter-sm text-body-md text-light-on-error-container dark:text-dark-on-error-container flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-light-error shrink-0 mt-0.5" />
                <span>{compatFormError}</span>
              </div>
            )}

            {ministriesLoading ? (
              <p className="text-body-md text-light-on-surface-muted">
                Cargando ministerios y funciones activas...
              </p>
            ) : activeRoles.length < 2 ? (
              <p className="text-body-md text-light-on-surface-muted">
                Se necesitan al menos dos funciones activas en la iglesia para registrar una regla de compatibilidad.
              </p>
            ) : (
              <form
                onSubmit={(e) => void handleSaveCompatibilityRule(e)}
                className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/40 dark:bg-dark-surface/40 p-gutter-md flex flex-col gap-gutter-md"
              >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
                  <div className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-md">Primera función</span>
                    <select
                      aria-label="Ministerio de la primera función"
                      value={ministryAId}
                      onChange={(e) => setMinistryAId(e.target.value)}
                      className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                    >
                      {activeMinistries.map((m) => (
                        <option key={m.id} value={m.id}>
                          Ministerio: {m.name}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Primera función"
                      value={roleAId}
                      onChange={(e) => setRoleAId(e.target.value)}
                      className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                    >
                      {rolesForMinistryA.length === 0 ? (
                        <option value="">Sin funciones activas en este ministerio</option>
                      ) : (
                        rolesForMinistryA.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  <div className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-md">Segunda función</span>
                    <select
                      aria-label="Ministerio de la segunda función"
                      value={ministryBId}
                      onChange={(e) => setMinistryBId(e.target.value)}
                      className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                    >
                      {activeMinistries.map((m) => (
                        <option key={m.id} value={m.id}>
                          Ministerio: {m.name}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Segunda función"
                      value={roleBId}
                      onChange={(e) => setRoleBId(e.target.value)}
                      className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                    >
                      {rolesForMinistryB.length === 0 ? (
                        <option value="">Sin funciones activas en este ministerio</option>
                      ) : (
                        rolesForMinistryB.map((r) => (
                          <option key={r.id} value={r.id} disabled={r.id === roleAId}>
                            {r.name}
                            {r.id === roleAId ? ' (seleccionada en primera función)' : ''}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                </div>

                {existingMatchedRule && (
                  <div className="rounded-lg border border-light-warning bg-light-warning-container/25 p-gutter-sm flex items-start gap-2 text-label-md">
                    <Info className="w-4 h-4 text-light-warning shrink-0 mt-0.5" />
                    <span>
                      Ya existe una regla registrada para esta pareja de funciones (estado actual:{' '}
                      <strong>
                        {existingMatchedRule.is_compatible ? 'Compatible' : 'Incompatible'}
                      </strong>
                      ). Al guardar se actualizará la regla existente.
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md items-start">
                  <label className="flex items-start gap-gutter-sm rounded border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface p-gutter-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isCompatible}
                      onChange={(e) => setIsCompatible(e.target.checked)}
                      className="mt-1 rounded text-light-primary"
                    />
                    <span>
                      <span className="font-label text-label-md block">
                        {isCompatible
                          ? 'Compatible simultáneamente'
                          : 'Incompatible simultáneamente'}
                      </span>
                      <span className="text-label-sm text-light-on-surface-muted">
                        Marca esta casilla para autorizar que un servidor cubra ambas funciones en horarios superpuestos.
                      </span>
                    </span>
                  </label>

                  <label className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-md">Descripción / criterio (opcional)</span>
                    <input
                      type="text"
                      value={compatDescription}
                      onChange={(e) => setCompatDescription(e.target.value)}
                      placeholder="Ej. El director musical puede tocar guitarra acústica en el mismo culto"
                      className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                    />
                  </label>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={
                      isSavingCompatibility || !roleAId || !roleBId || roleAId === roleBId
                    }
                    className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-50"
                  >
                    <ArrowLeftRight className="w-4 h-4" />
                    <span>
                      {isSavingCompatibility
                        ? 'Guardando regla...'
                        : existingMatchedRule
                        ? 'Actualizar regla'
                        : 'Guardar regla de compatibilidad'}
                    </span>
                  </button>
                </div>
              </form>
            )}

            {/* Filtros del listado de reglas */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm pt-gutter-xs">
              <label className="relative">
                <Search className="w-4 h-4 text-light-on-surface-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={filterSearch}
                  onChange={(e) => setFilterSearch(e.target.value)}
                  placeholder="Filtrar por función o descripción..."
                  className="w-full pl-8 pr-gutter-sm py-1.5 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface text-body-md"
                />
              </label>

              <select
                aria-label="Filtrar reglas por ministerio"
                value={filterMinistryId}
                onChange={(e) => setFilterMinistryId(e.target.value)}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1.5 text-label-md"
              >
                <option value="all">Todos los ministerios</option>
                {activeMinistries.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filtrar reglas por estado"
                value={filterStatus}
                onChange={(e) =>
                  setFilterStatus(e.target.value as 'all' | 'compatible' | 'incompatible')
                }
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-1.5 text-label-md"
              >
                <option value="all">Todos los estados</option>
                <option value="compatible">Solo compatibles</option>
                <option value="incompatible">Solo incompatibles</option>
              </select>
            </div>

            {isLoadingCompatibilities ? (
              <p className="text-body-md text-light-on-surface-muted">
                Consultando reglas de compatibilidad en Supabase...
              </p>
            ) : compatibilitiesError ? (
              <div className="rounded-lg border border-light-error bg-light-error-container/30 p-gutter-sm flex items-center justify-between gap-2">
                <span className="text-body-md text-light-on-error-container">
                  {compatibilitiesError.message}
                </span>
                <button
                  type="button"
                  onClick={() => void refetchCompatibilities()}
                  className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-outline-strong text-label-sm font-label"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Reintentar</span>
                </button>
              </div>
            ) : compatibilities.length === 0 ? (
              <EmptyState
                title="No hay reglas de compatibilidad registradas"
                description="Cuando configures una pareja de funciones del mismo o distinto ministerio, aparecerá listada aquí."
              />
            ) : filteredRules.length === 0 ? (
              <p className="text-body-md text-light-on-surface-muted py-gutter-sm">
                Ninguna regla coincide con los filtros actuales.
              </p>
            ) : (
              <div className="divide-y divide-light-outline dark:divide-dark-outline">
                {filteredRules.map((rule) => (
                  <div
                    key={rule.id}
                    className="py-gutter-sm flex flex-wrap items-center justify-between gap-gutter-sm"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-title text-title-md">
                          {formatRoleDisplay(rule.role_a_id, rule.ministry_a_id)} +{' '}
                          {formatRoleDisplay(rule.role_b_id, rule.ministry_b_id)}
                        </p>
                        <span
                          className={`px-gutter-xs py-0.5 rounded font-label text-label-sm ${
                            rule.is_compatible
                              ? 'bg-light-success-container text-light-on-success-container dark:bg-dark-success-container dark:text-dark-on-success-container'
                              : 'bg-light-error-container text-light-on-error-container dark:bg-dark-error-container dark:text-dark-on-error-container'
                          }`}
                        >
                          {rule.is_compatible ? 'Compatible' : 'Incompatible'}
                        </span>
                      </div>
                      {rule.description && (
                        <p className="text-body-md text-light-on-surface-muted mt-0.5">
                          {rule.description}
                        </p>
                      )}
                      <span className="text-label-sm text-light-on-surface-muted tabular-nums">
                        Actualizada: {formatDateShortEs(utcIsoToLocalSantiago(rule.updated_at).dateLocal)}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleLoadRuleToForm(rule)}
                      className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-sm hover:border-light-primary shrink-0"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Editar</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </AppShell>
  );
};
