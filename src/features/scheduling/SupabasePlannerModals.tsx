import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import {
  computeCopiedRequirementTimes,
  computePublishPreviewSummary,
  formatAssignmentWarningLabel,
  getAssignmentWarningsViaRpc,
  getAvailableServersViaRpc,
  type PublishPreviewSummary,
} from '../../services/supabase/supabasePlanningService';
import type { NormalizedOrganizationSettings } from '../../services/supabase/supabaseSettingsService';
import type {
  SupabaseAssignmentWarningsResult,
  SupabaseAvailableServerRow,
  SupabaseEventMinistryRow,
  SupabaseEventRequirementRow,
  SupabaseEventRow,
  SupabasePlanningRevisionRow,
  SupabaseProfileRow,
  SupabasePublicAssignmentRow,
  SupabaseServiceRoleRow,
  SupabaseTeamMembershipRow,
  SupabaseTeamRow,
  UUID,
} from '../../types/domain';
import {
  formatDateShortEs,
  localSantiagoToUtcIso,
  utcIsoToLocalSantiago,
} from '../../utils/datetime';

// ============================================================
// 1. Modal Definir / Editar Requerimiento de Función y Cupos
// ============================================================

interface RequirementEditorModalProps {
  open: boolean;
  event: SupabaseEventRow;
  eventMinistry?: SupabaseEventMinistryRow;
  revisionId: UUID;
  existingRequirement: SupabaseEventRequirementRow | null;
  activeRoles: SupabaseServiceRoleRow[];
  areas: { id: UUID; name: string }[];
  draftMinistry: { id: UUID; name: string };
  roleMinistries: {
    id: UUID;
    name: string;
    areas: { id: UUID; name: string }[];
    roles: SupabaseServiceRoleRow[];
  }[];
  onCreateRole?: (ministryId: UUID, name: string, areaId: UUID | null) => Promise<SupabaseServiceRoleRow>;
  activeTeams: SupabaseTeamRow[];
  isSubmitting: boolean;
  onClose: () => void;
  onSave: (input: {
    revisionId: UUID;
    roleId: UUID;
    requiredCount: number;
    teamId: UUID | null;
    requirementId: UUID | null;
    arrivalAtIso: string | null;
    startsAtIso: string | null;
    endsAtIso: string | null;
    instructions: string | null;
  }) => Promise<void>;
}

export const RequirementEditorModal: React.FC<RequirementEditorModalProps> = ({
  open,
  event,
  eventMinistry,
  revisionId,
  existingRequirement,
  activeRoles,
  areas,
  draftMinistry,
  roleMinistries,
  onCreateRole,
  activeTeams,
  isSubmitting,
  onClose,
  onSave,
}) => {
  const eventStartLocal = utcIsoToLocalSantiago(event.starts_at);
  const eventEndLocal = utcIsoToLocalSantiago(event.ends_at);
  const inheritedArrivalIso = eventMinistry?.arrival_at ?? event.arrival_at ?? null;
  const inheritedArrivalLocal = inheritedArrivalIso
    ? utcIsoToLocalSantiago(inheritedArrivalIso).timeLocal
    : null;

  const [selectedRole, setRoleId] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [roleName, setRoleName] = useState('');
  const [areaId, setAreaId] = useState('');
  const [targetId, setTargetId] = useState(draftMinistry.id);
  const target = roleMinistries.find((m) => m.id === targetId);
  const inDraft = targetId === draftMinistry.id;
  const [otherRole, setOtherRole] = useState<string | null>(null);
  const [created, setCreated] = useState<SupabaseServiceRoleRow | null>(null);
  const options = created && !activeRoles.some((r) => r.id === created.id)
    ? [...activeRoles, created] : activeRoles;
  const roleId = selectedRole || options[0]?.id || '';
  const creatingForm = Boolean(onCreateRole && showCreate);
  const [teamId, setTeamId] = useState<string>('');
  const [requiredCount, setRequiredCount] = useState<number>(1);
  const [arrivalTimeLocal, setArrivalTimeLocal] = useState<string>('');
  const [startsTimeLocal, setStartsTimeLocal] = useState<string>('');
  const [endsTimeLocal, setEndsTimeLocal] = useState<string>('');
  const [instructions, setInstructions] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    if (existingRequirement) {
      setRoleId(existingRequirement.service_role_id);
      setTeamId(existingRequirement.team_id ?? '');
      setRequiredCount(existingRequirement.required_count);
      setArrivalTimeLocal(
        existingRequirement.arrival_at
          ? utcIsoToLocalSantiago(existingRequirement.arrival_at).timeLocal
          : ''
      );
      setStartsTimeLocal(
        existingRequirement.starts_at
          ? utcIsoToLocalSantiago(existingRequirement.starts_at).timeLocal
          : ''
      );
      setEndsTimeLocal(
        existingRequirement.ends_at
          ? utcIsoToLocalSantiago(existingRequirement.ends_at).timeLocal
          : ''
      );
      setInstructions(existingRequirement.instructions ?? '');
    } else {
      setRoleId('');
      setTeamId('');
      setRequiredCount(1);
      setArrivalTimeLocal('');
      setStartsTimeLocal('');
      setEndsTimeLocal('');
      setInstructions('');
    }
  }, [open, existingRequirement]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateRole || creating || isSubmitting) return;
    const name = roleName.trim();
    if (!name) return setFormError('Escribe el nombre de la función.');
    if (!target || (areaId && !target.areas.some((a) => a.id === areaId))) {
      return setFormError('Selecciona un ministerio y una subárea válidos.');
    }
    const duplicate = (inDraft ? options : target.roles).find((role) =>
      role.name.trim().localeCompare(name, 'es', { sensitivity: 'accent' }) === 0 &&
      (role.area_id || '') === areaId
    );
    if (duplicate) {
      if (!inDraft) return setOtherRole(duplicate.name);
      setRoleId(duplicate.id);
      setShowCreate(false);
      setFormError('Esa función ya existe en esta subárea. La seleccionamos para la reunión.');
      return;
    }
    setCreating(true);
    setFormError(null);
    try {
      const role = await onCreateRole(target.id, name, areaId || null);
      if (role.ministry_id !== target.id) throw new Error('Revisa el ministerio de la función creada.');
      if (!inDraft) return setOtherRole(role.name);
      setCreated(role);
      setRoleId(role.id);
      setShowCreate(false);
      setRoleName('');
      setAreaId('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo crear la función.');
    } finally {
      setCreating(false);
    }
  };

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || creating || creatingForm) return;
    setFormError(null);

    if (!options.some((role) => role.id === roleId)) {
      setFormError('Selecciona una función activa del ministerio.');
      return;
    }
    if (!Number.isInteger(requiredCount) || requiredCount < 1 || requiredCount > 100) {
      setFormError('La cantidad de cupos debe ser un número entero entre 1 y 100.');
      return;
    }
    if ((startsTimeLocal && !endsTimeLocal) || (!startsTimeLocal && endsTimeLocal)) {
      setFormError(
        'Si defines un horario específico de inicio o término para la función, completa ambos campos o déjalos vacíos para heredar los de la reunión.'
      );
      return;
    }
    if (startsTimeLocal && endsTimeLocal && startsTimeLocal >= endsTimeLocal) {
      setFormError('La hora de término específica debe ser posterior al inicio.');
      return;
    }

    try {
      await onSave({
        revisionId,
        roleId,
        requiredCount,
        teamId: teamId || null,
        requirementId: existingRequirement?.id ?? null,
        arrivalAtIso: arrivalTimeLocal
          ? localSantiagoToUtcIso(eventStartLocal.dateLocal, arrivalTimeLocal)
          : null,
        startsAtIso: startsTimeLocal
          ? localSantiagoToUtcIso(eventStartLocal.dateLocal, startsTimeLocal)
          : null,
        endsAtIso: endsTimeLocal
          ? localSantiagoToUtcIso(eventStartLocal.dateLocal, endsTimeLocal)
          : null,
        instructions: instructions.trim() || null,
      });
      onClose();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'No se pudo guardar el requerimiento en Supabase.'
      );
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-negro-institucional/50 flex items-end sm:items-center justify-center sm:p-gutter-md overflow-y-auto"
    >
      <div className="w-full sm:max-w-lg rounded-t-xl sm:rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md my-auto max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-gutter-sm">
          <div>
            <h2 className="font-headline text-headline-md">
              {existingRequirement ? 'Editar requerimiento de función' : 'Agregar función a la reunión'}
            </h2>
            <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums">
              {event.name} · {formatDateShortEs(eventStartLocal.dateLocal)} ·{' '}
              {eventStartLocal.timeLocal}–{eventEndLocal.timeLocal}
            </p>
          </div>
          <button
            type="button"
            disabled={creating}
            onClick={onClose}
            aria-label="Cerrar"
            className="p-1 rounded hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {formError && (
          <div className="rounded-lg border border-light-error bg-light-error-container/30 p-gutter-sm text-body-md text-light-on-error-container dark:text-dark-on-error-container flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-light-error shrink-0 mt-0.5" />
            <span>{formError}</span>
          </div>
        )}

        {creatingForm && otherRole && target ? (
          <div role="status" className="flex flex-col gap-3">
            <p>«{otherRole}» está disponible en {target.name}. El borrador de {draftMinistry.name} sigue igual.</p>
            <a className="underline" target="_blank" rel="noopener noreferrer"
              href={`/planificacion?ministryId=${encodeURIComponent(target.id)}`}>
              Abrir planificación de {target.name} en otra pestaña
            </a>
            <button type="button" onClick={() => {
              setOtherRole(null); setShowCreate(false); setRoleName(''); setAreaId(''); setFormError(null);
            }}>Volver al borrador de {draftMinistry.name}</button>
          </div>
        ) : creatingForm ? (
          <form onSubmit={handleCreate} className="flex flex-col gap-gutter-sm rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm">
            {roleMinistries.length > 1 || !target ? (
              <label className="flex flex-col gap-1">
                Ministerio
                <select required disabled={creating} value={target?.id ?? ''}
                  onChange={(e) => {
                    setTargetId(e.target.value); setAreaId(''); setFormError(null); setOtherRole(null);
                  }}
                  className="rounded border bg-light-surface dark:bg-dark-surface px-2 py-2">
                  {!target && <option value="">Selecciona un ministerio</option>}
                  {roleMinistries.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </label>
            ) : <p>Ministerio <strong>{target.name}</strong></p>}
            {target && <p className="text-body-md" aria-live="polite">
              {inDraft
                ? 'La función quedará disponible para otras reuniones, incluso si cancelas este borrador.'
                : `La función se creará en ${target.name}. Para agregarla a una reunión, abre la planificación de ese ministerio. Este borrador pertenece a ${draftMinistry.name}.`}
            </p>}
            <label className="flex flex-col gap-1">
              Nombre de la función
              <input autoFocus required disabled={creating} value={roleName}
                onChange={(e) => setRoleName(e.target.value)} placeholder="Ej. Operador de sonido"
                className="rounded border bg-light-surface dark:bg-dark-surface px-2 py-2" />
            </label>
            <label className="flex flex-col gap-1">
              Subárea (opcional)
              <select value={areaId} disabled={creating} onChange={(e) => setAreaId(e.target.value)}
                className="rounded border bg-light-surface dark:bg-dark-surface px-2 py-2">
                <option value="">Sin subárea asociada</option>
                {target?.areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" disabled={creating} onClick={() => { setShowCreate(false); setFormError(null); }}>Volver</button>
              <button type="submit" disabled={!target || creating || !roleName.trim()}
                className="rounded px-3 py-2 bg-light-primary text-light-on-primary disabled:opacity-50">
                {creating ? 'Creando…' : inDraft ? 'Crear y seleccionar' : `Crear en ${target?.name ?? 'ministerio'}`}
              </button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col items-start gap-1 text-body-md">
            {options.length === 0 && <p>No hay funciones activas. Las subáreas agrupan funciones. Por ejemplo, en Audio puedes crear Operador de sonido.</p>}
            {created && created.id === roleId && <p role="status">Función creada. Guarda la función para añadir sus cupos a la reunión.</p>}
            {onCreateRole && (
              <button type="button" disabled={isSubmitting}
                className="underline font-medium text-light-primary dark:text-dark-primary"
                onClick={() => { setTargetId(draftMinistry.id); setAreaId(''); setOtherRole(null); setFormError(null); setShowCreate(true); }}>+ Nueva función</button>
            )}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className={creatingForm ? 'hidden' : 'flex flex-col gap-gutter-md'}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Función activa</span>
              <select
                required
                value={roleId}
                onChange={(e) => setRoleId(e.target.value)}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
              >
                {options.length === 0 ? (
                  <option value="">Sin funciones activas</option>
                ) : (
                  options.map((r) => (
                    <option key={r.id} value={r.id}>
                      {[r.name, areas.find((a) => a.id === r.area_id)?.name].filter(Boolean).join(' · ')}
                    </option>
                  ))
                )}
              </select>
            </label>

            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Cupos necesarios (1–100)</span>
              <input
                type="number"
                min={1}
                max={100}
                required
                value={requiredCount}
                onChange={(e) => setRequiredCount(Number(e.target.value))}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tabular-nums"
              />
            </label>
          </div>

          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md">Equipo permanente (opcional)</span>
            <select
              value={teamId}
              onChange={(e) => setTeamId(e.target.value)}
              className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
            >
              <option value="">Sin equipo específico (abierto al ministerio)</option>
              {activeTeams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>

          <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/60 dark:bg-dark-surface/60 p-gutter-sm flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="font-label text-label-md">Horarios específicos (opcional)</span>
              <span className="text-label-sm text-light-on-surface-muted tabular-nums">
                Heredados: {inheritedArrivalLocal ? `Llegada ${inheritedArrivalLocal} · ` : ''}
                {eventStartLocal.timeLocal}–{eventEndLocal.timeLocal}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm">
              <label className="flex flex-col gap-1">
                <span className="text-label-sm text-light-on-surface-muted">Llegada</span>
                <input
                  type="time"
                  value={arrivalTimeLocal}
                  onChange={(e) => setArrivalTimeLocal(e.target.value)}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-xs py-1 text-body-md tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-label-sm text-light-on-surface-muted">Inicio servicio</span>
                <input
                  type="time"
                  value={startsTimeLocal}
                  onChange={(e) => setStartsTimeLocal(e.target.value)}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-xs py-1 text-body-md tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-label-sm text-light-on-surface-muted">Término</span>
                <input
                  type="time"
                  value={endsTimeLocal}
                  onChange={(e) => setEndsTimeLocal(e.target.value)}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-xs py-1 text-body-md tabular-nums"
                />
              </label>
            </div>
            <p className="text-label-sm text-light-on-surface-muted">
              Si los dejas en blanco, el backend calcula automáticamente los horarios heredados de la reunión y del ministerio.
            </p>
          </div>

          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md">Instrucciones para el cupo (opcional)</span>
            <textarea
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Ej. Llegar a prueba de sonido o ubicarse en puerta norte"
              className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
            />
          </label>

          <div className="flex justify-end gap-gutter-sm pt-gutter-xs">
            <button
              type="button"
              disabled={creating}
              onClick={onClose}
              className="px-gutter-md py-gutter-sm rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting || creating || creatingForm || !options.some((r) => r.id === roleId)}
              className="px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-50"
            >
              {isSubmitting ? 'Guardando...' : 'Guardar función'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ============================================================
// 2. Modal Selector de Servidor Disponible + Advertencias Reales
// ============================================================

export interface SupabaseSlotPickerTarget {
  event: SupabaseEventRow;
  eventMinistry?: SupabaseEventMinistryRow;
  requirement: SupabaseEventRequirementRow;
  role: SupabaseServiceRoleRow;
  team?: SupabaseTeamRow;
  slotNumber: number;
  existingAssignment?: SupabasePublicAssignmentRow;
  existingProfile?: SupabaseProfileRow;
}

interface ServerPickerModalProps {
  target: SupabaseSlotPickerTarget | null;
  activeTeams: SupabaseTeamRow[];
  teamMemberships: SupabaseTeamMembershipRow[];
  orgSettings?: NormalizedOrganizationSettings;
  isMutating: boolean;
  onClose: () => void;
  onAssign: (input: { requirementId: UUID; userId: UUID; slotNumber: number }) => Promise<void>;
  onRemove: (assignmentId: UUID) => Promise<void>;
}

export const ServerPickerModal: React.FC<ServerPickerModalProps> = ({
  target,
  activeTeams,
  teamMemberships,
  orgSettings,
  isMutating,
  onClose,
  onAssign,
  onRemove,
}) => {
  const [candidates, setCandidates] = useState<SupabaseAvailableServerRow[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [teamFilterId, setTeamFilterId] = useState<string>('all');

  const [selectedCandidate, setSelectedCandidate] = useState<SupabaseAvailableServerRow | null>(
    null
  );
  const [loadingWarnings, setLoadingWarnings] = useState(false);
  const [warningsResult, setWarningsResult] = useState<SupabaseAssignmentWarningsResult | null>(
    null
  );
  const [actionError, setActionError] = useState<string | null>(null);

  const loadCandidates = async (reqId: UUID, slotNumber: number) => {
    setLoadingCandidates(true);
    setLoadError(null);
    try {
      const list = await getAvailableServersViaRpc({
        requirementId: reqId,
        slotNumber,
      });
      setCandidates(list);
    } catch (err) {
      setCandidates([]);
      setLoadError(
        err instanceof Error
          ? err.message
          : 'No se pudieron consultar los servidores disponibles.'
      );
    } finally {
      setLoadingCandidates(false);
    }
  };

  useEffect(() => {
    if (!target) {
      setCandidates([]);
      setSelectedCandidate(null);
      setWarningsResult(null);
      setActionError(null);
      setSearch('');
      setTeamFilterId('all');
      return;
    }
    setSelectedCandidate(null);
    setWarningsResult(null);
    setActionError(null);
    setSearch('');
    setTeamFilterId(target.team?.id ?? 'all');
    void loadCandidates(target.requirement.id, target.slotNumber);
  }, [target]);

  const teamMemberUserIds = useMemo(() => {
    if (teamFilterId === 'all') return null;
    return new Set(
      teamMemberships
        .filter((tm) => tm.team_id === teamFilterId && tm.status === 'active')
        .map((tm) => tm.user_id)
    );
  }, [teamFilterId, teamMemberships]);

  const filteredCandidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return candidates.filter((c) => {
      if (q && !c.full_name.toLowerCase().includes(q)) return false;
      if (teamMemberUserIds && !teamMemberUserIds.has(c.user_id)) return false;
      return true;
    });
  }, [candidates, search, teamMemberUserIds]);

  if (!target) return null;

  const eventStart = utcIsoToLocalSantiago(target.event.starts_at);
  const eventEnd = utcIsoToLocalSantiago(target.event.ends_at);
  const effectiveArrival = target.requirement.arrival_at ?? target.eventMinistry?.arrival_at ?? target.event.arrival_at;
  const effectiveStarts = target.requirement.starts_at ?? target.event.starts_at;
  const effectiveEnds = target.requirement.ends_at ?? target.event.ends_at;

  const handleSelectCandidate = async (candidate: SupabaseAvailableServerRow) => {
    setActionError(null);
    setSelectedCandidate(candidate);
    setWarningsResult(null);
    setLoadingWarnings(true);
    try {
      const res = await getAssignmentWarningsViaRpc({
        requirementId: target.requirement.id,
        userId: candidate.user_id,
      });
      setWarningsResult(res);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'No fue posible consultar las advertencias de sobrecarga.'
      );
    } finally {
      setLoadingWarnings(false);
    }
  };

  const handleConfirmAssign = async () => {
    if (!selectedCandidate || isMutating) return;
    setActionError(null);
    try {
      await onAssign({
        requirementId: target.requirement.id,
        userId: selectedCandidate.user_id,
        slotNumber: target.slotNumber,
      });
      onClose();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'No se pudo asignar al servidor en Supabase.'
      );
    }
  };

  const handleRemoveExisting = async () => {
    if (!target.existingAssignment || isMutating) return;
    setActionError(null);
    try {
      await onRemove(target.existingAssignment.id);
      onClose();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'No se pudo retirar la asignación del borrador.'
      );
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-negro-institucional/50 flex items-end sm:items-center justify-center sm:p-gutter-md"
    >
      <div className="w-full sm:max-w-lg rounded-t-xl sm:rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg max-h-[88vh] flex flex-col gap-gutter-md">
        <div className="flex items-start justify-between gap-gutter-sm">
          <div className="min-w-0">
            <h2 className="font-headline text-headline-md truncate">
              {target.role.name} · Cupo #{target.slotNumber}
            </h2>
            <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums">
              {formatDateShortEs(eventStart.dateLocal)} · {utcIsoToLocalSantiago(effectiveStarts).timeLocal}–
              {utcIsoToLocalSantiago(effectiveEnds).timeLocal}
              {effectiveArrival ? ` · Llegada ${utcIsoToLocalSantiago(effectiveArrival).timeLocal}` : ''}
            </p>
            <p className="text-label-sm text-light-on-surface-muted truncate">
              {target.event.name} ({eventStart.timeLocal}–{eventEnd.timeLocal})
              {target.team ? ` · Equipo: ${target.team.name}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar selector"
            className="p-1 rounded hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {actionError && (
          <div className="rounded-lg border border-light-error bg-light-error-container/30 p-gutter-sm text-body-md text-light-on-error-container dark:text-dark-on-error-container flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-light-error shrink-0 mt-0.5" />
            <span>{actionError}</span>
          </div>
        )}

        {target.existingAssignment && target.existingAssignment.user_id && (
          <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/60 dark:bg-dark-surface/60 p-gutter-sm flex flex-wrap items-center justify-between gap-2">
            <div className="text-body-md">
              <span className="text-label-sm text-light-on-surface-muted block">
                Asignado actualmente en borrador:
              </span>
              <span className="font-title text-title-md">
                {target.existingProfile?.full_name ?? 'Servidor asignado'}
              </span>
            </div>
            <button
              type="button"
              disabled={isMutating}
              onClick={() => void handleRemoveExisting()}
              className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-error text-light-error font-label text-label-sm hover:bg-light-error-container/20 disabled:opacity-50"
            >
              <UserMinus className="w-4 h-4" />
              <span>Retirar del borrador</span>
            </button>
          </div>
        )}

        {selectedCandidate ? (
          <div className="flex flex-col gap-gutter-md">
            <div className="rounded-lg border border-light-primary/50 bg-light-primary-container/20 dark:bg-dark-primary-container/20 p-gutter-md flex flex-col gap-gutter-sm">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-label-sm text-light-on-surface-muted block">
                    Servidor seleccionado manualmente
                  </span>
                  <h3 className="font-title text-title-lg">{selectedCandidate.full_name}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCandidate(null);
                    setWarningsResult(null);
                    setActionError(null);
                  }}
                  className="text-label-sm text-light-primary hover:underline"
                >
                  Cambiar persona
                </button>
              </div>

              {loadingWarnings ? (
                <p className="text-body-md text-light-on-surface-muted">
                  Consultando carga de servicio y advertencias en Supabase...
                </p>
              ) : warningsResult ? (
                <div className="flex flex-col gap-gutter-sm">
                  <div className="grid grid-cols-3 gap-gutter-xs text-center">
                    <div className="rounded border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface p-gutter-xs">
                      <span className="font-title text-title-md tabular-nums block">
                        {warningsResult.monthly_turns}
                      </span>
                      <span className="text-label-sm text-light-on-surface-muted">
                        Turnos en el mes
                      </span>
                    </div>
                    <div className="rounded border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface p-gutter-xs">
                      <span className="font-title text-title-md tabular-nums block">
                        {warningsResult.consecutive_weeks}
                      </span>
                      <span className="text-label-sm text-light-on-surface-muted">
                        Sem. consecutivas
                      </span>
                    </div>
                    <div className="rounded border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface p-gutter-xs">
                      <span className="font-title text-title-md tabular-nums block">
                        {warningsResult.same_day_meetings}
                      </span>
                      <span className="text-label-sm text-light-on-surface-muted">
                        Reuniones mismo día
                      </span>
                    </div>
                  </div>

                  {warningsResult.warnings.length > 0 ? (
                    <div className="rounded-lg border border-light-warning bg-light-warning-container/30 dark:bg-dark-warning-container/30 p-gutter-sm flex flex-col gap-1">
                      <p className="font-label text-label-md text-light-on-warning-container dark:text-dark-on-warning-container flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-light-warning shrink-0" />
                        <span>Advertencia informativa de sobrecarga (no bloqueante)</span>
                      </p>
                      <ul className="list-disc list-inside text-label-md text-light-on-warning-container dark:text-dark-on-warning-container">
                        {warningsResult.warnings.map((w, idx) => (
                          <li key={`${w}-${idx}`}>{formatAssignmentWarningLabel(w)}</li>
                        ))}
                      </ul>
                      <p className="text-label-sm text-light-on-surface-muted">
                        Puedes confirmar la asignación igualmente si consideras adecuado asignar a esta persona.
                      </p>
                    </div>
                  ) : (
                    <p className="text-label-md text-light-success flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Sin advertencias de sobrecarga registradas.</span>
                    </p>
                  )}

                  {orgSettings && (
                    <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums">
                      Referencia de la iglesia: {orgSettings.monthly_turn_warning} turnos/mes ·{' '}
                      {orgSettings.consecutive_weeks_warning} semanas seguidas · Doble reunión:{' '}
                      {orgSettings.warn_double_meeting ? 'advertir' : 'sin advertencia'}.
                    </p>
                  )}
                </div>
              ) : null}
            </div>

            <div className="flex justify-end gap-gutter-sm">
              <button
                type="button"
                onClick={() => {
                  setSelectedCandidate(null);
                  setWarningsResult(null);
                }}
                className="px-gutter-md py-gutter-sm rounded border border-light-outline-strong font-label text-label-md"
              >
                Volver a candidatos
              </button>
              <button
                type="button"
                disabled={isMutating || loadingWarnings}
                onClick={() => void handleConfirmAssign()}
                className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-50"
              >
                <Check className="w-4 h-4" />
                <span>{isMutating ? 'Asignando...' : 'Confirmar asignación'}</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-col sm:flex-row gap-gutter-xs">
              <label className="relative flex-1">
                <Search className="w-4 h-4 text-light-on-surface-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar servidor disponible por nombre..."
                  className="w-full pl-8 pr-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface text-body-md"
                />
              </label>

              {activeTeams.length > 0 && !target.team && (
                <select
                  aria-label="Filtrar candidatos por equipo"
                  value={teamFilterId}
                  onChange={(e) => setTeamFilterId(e.target.value)}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-xs py-gutter-xs text-label-md"
                >
                  <option value="all">Todos los equipos</option>
                  {activeTeams.map((t) => (
                    <option key={t.id} value={t.id}>
                      Equipo: {t.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex-1 overflow-y-auto flex flex-col gap-gutter-xs pr-1 min-h-[160px]">
              {loadingCandidates ? (
                <p className="text-body-md text-light-on-surface-muted py-gutter-md text-center">
                  Consultando disponibilidad y conflictos en Supabase...
                </p>
              ) : loadError ? (
                <div className="rounded-lg border border-light-error bg-light-error-container/30 p-gutter-sm flex flex-col gap-2">
                  <p className="text-body-md text-light-on-error-container">{loadError}</p>
                  <button
                    type="button"
                    onClick={() => void loadCandidates(target.requirement.id, target.slotNumber)}
                    className="self-start inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-light-outline-strong bg-light-surface font-label text-label-sm"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Reintentar</span>
                  </button>
                </div>
              ) : candidates.length === 0 ? (
                <div className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-md text-center">
                  <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                    No hay servidores disponibles para esta función y horario
                  </p>
                </div>
              ) : filteredCandidates.length === 0 ? (
                <p className="text-body-md text-light-on-surface-muted text-center py-gutter-md">
                  Ningún servidor disponible coincide con el filtro actual.
                </p>
              ) : (
                filteredCandidates.map((cand) => {
                  const isCurrent = target.existingAssignment?.user_id === cand.user_id;
                  return (
                    <button
                      key={cand.user_id}
                      type="button"
                      onClick={() => void handleSelectCandidate(cand)}
                      className={`p-gutter-sm rounded-lg border text-left flex items-center justify-between gap-2 transition-colors ${
                        isCurrent
                          ? 'border-light-primary bg-light-primary-container/25 dark:bg-dark-primary-container/25'
                          : 'border-light-outline dark:border-dark-outline hover:border-light-primary'
                      }`}
                    >
                      <div className="flex items-center gap-gutter-sm min-w-0">
                        <span className="w-8 h-8 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container flex items-center justify-center font-label text-label-sm shrink-0">
                          {cand.full_name
                            .trim()
                            .split(/\s+/)
                            .slice(0, 2)
                            .map((w) => w[0] ?? '')
                            .join('')
                            .toUpperCase() || 'VC'}
                        </span>
                        <span className="font-title text-title-md truncate">{cand.full_name}</span>
                      </div>
                      <span className="px-gutter-xs py-0.5 rounded bg-light-success-container text-light-on-success-container dark:bg-dark-success-container dark:text-dark-on-success-container font-label text-label-sm shrink-0">
                        {isCurrent ? 'Actual' : 'Seleccionar'}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

// ============================================================
// 3. Modal Copiar Estructura de Funciones (sin personas)
// ============================================================

export interface CopyStructureMeetingOption {
  event: SupabaseEventRow;
  requirements: SupabaseEventRequirementRow[];
  hasAnyRequirements: boolean;
}

interface CopyStructureModalProps {
  open: boolean;
  ministryId: UUID;
  meetings: CopyStructureMeetingOption[];
  preselectedTargetIds: UUID[];
  rolesById: Record<UUID, SupabaseServiceRoleRow>;
  onClose: () => void;
  createDraft: (input: { eventId: UUID; ministryId: UUID }) => Promise<UUID>;
  saveRequirement: (input: {
    revisionId: UUID;
    roleId: UUID;
    requiredCount: number;
    teamId: UUID | null;
    requirementId: UUID | null;
    arrivalAtIso: string | null;
    startsAtIso: string | null;
    endsAtIso: string | null;
    instructions: string | null;
  }) => Promise<UUID>;
}

interface CopyTargetResult {
  eventId: UUID;
  eventLabel: string;
  ok: boolean;
  message: string;
}

export const CopyStructureModal: React.FC<CopyStructureModalProps> = ({
  open,
  ministryId,
  meetings,
  preselectedTargetIds,
  rolesById,
  onClose,
  createDraft,
  saveRequirement,
}) => {
  const sourceCandidates = useMemo(
    () => meetings.filter((m) => m.requirements.length > 0),
    [meetings]
  );

  const [sourceEventId, setSourceEventId] = useState<string>('');
  const [selectedTargetIds, setSelectedTargetIds] = useState<string[]>([]);
  const [confirmStep, setConfirmStep] = useState(false);
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<CopyTargetResult[] | null>(null);

  useEffect(() => {
    if (!open) return;
    const defaultSource = sourceCandidates[0]?.event.id ?? '';
    setSourceEventId(defaultSource);
    const eligibleTargets = meetings
      .filter((m) => m.event.id !== defaultSource && !m.hasAnyRequirements)
      .map((m) => m.event.id);
    const initialTargets = preselectedTargetIds.filter((id) => eligibleTargets.includes(id));
    setSelectedTargetIds(initialTargets);
    setConfirmStep(false);
    setRunning(false);
    setResults(null);
  }, [open, sourceCandidates, meetings, preselectedTargetIds]);

  if (!open) return null;

  const sourceMeeting = sourceCandidates.find((m) => m.event.id === sourceEventId);
  const eligibleMeetings = meetings.filter(
    (m) => m.event.id !== sourceEventId && !m.hasAnyRequirements
  );
  const skippedConfiguredMeetings = meetings.filter(
    (m) => m.event.id !== sourceEventId && m.hasAnyRequirements
  );

  const toggleTarget = (evId: UUID) => {
    setSelectedTargetIds((prev) =>
      prev.includes(evId) ? prev.filter((id) => id !== evId) : [...prev, evId]
    );
  };

  const handleRunCopy = async () => {
    if (!sourceMeeting || selectedTargetIds.length === 0 || running) return;
    setRunning(true);
    const report: CopyTargetResult[] = [];

    for (const targetId of selectedTargetIds) {
      const targetMeeting = meetings.find((m) => m.event.id === targetId);
      if (!targetMeeting) continue;
      const targetLocal = utcIsoToLocalSantiago(targetMeeting.event.starts_at);
      const label = `${formatDateShortEs(targetLocal.dateLocal)} ${targetLocal.timeLocal} · ${
        targetMeeting.event.name
      }`;

      if (targetMeeting.hasAnyRequirements) {
        report.push({
          eventId: targetId,
          eventLabel: label,
          ok: false,
          message: 'Omitida: la reunión ya tiene una estructura configurada.',
        });
        continue;
      }

      try {
        const draftId = await createDraft({
          eventId: targetId,
          ministryId,
        });

        let savedCount = 0;
        for (const srcReq of sourceMeeting.requirements) {
          const times = computeCopiedRequirementTimes(srcReq, targetLocal.dateLocal);
          await saveRequirement({
            revisionId: draftId,
            roleId: srcReq.service_role_id,
            requiredCount: srcReq.required_count,
            teamId: srcReq.team_id,
            requirementId: null,
            arrivalAtIso: times.arrivalAtIso,
            startsAtIso: times.startsAtIso,
            endsAtIso: times.endsAtIso,
            instructions: srcReq.instructions,
          });
          savedCount += 1;
        }

        report.push({
          eventId: targetId,
          eventLabel: label,
          ok: true,
          message: `Borrador listo con ${savedCount} función(es) y cupos copiados (sin personas asignadas).`,
        });
      } catch (err) {
        report.push({
          eventId: targetId,
          eventLabel: label,
          ok: false,
          message: err instanceof Error ? err.message : 'Error al copiar estructura.',
        });
      }
    }

    setResults(report);
    setRunning(false);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-negro-institucional/50 flex items-end sm:items-center justify-center sm:p-gutter-md overflow-y-auto"
    >
      <div className="w-full sm:max-w-xl rounded-t-xl sm:rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md my-auto max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-headline text-headline-md">Copiar estructura de funciones</h2>
            <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Copia únicamente funciones, equipos opcionales y cantidades de cupos hacia reuniones sin estructura previa. Nunca copia personas ni confirmaciones.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="p-1 rounded hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {results ? (
          <div className="flex flex-col gap-gutter-md">
            <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/70 dark:bg-dark-surface/70 p-gutter-sm text-label-md">
              Cada reunión fue procesada mediante llamadas RPC individuales (no transaccionales). Revisa el resultado por reunión:
            </div>
            <div className="max-h-64 overflow-y-auto divide-y divide-light-outline dark:divide-dark-outline">
              {results.map((r) => (
                <div key={r.eventId} className="py-gutter-xs flex flex-col gap-0.5">
                  <span className="font-title text-title-md">{r.eventLabel}</span>
                  <span
                    className={`text-label-md ${
                      r.ok ? 'text-light-success dark:text-dark-success' : 'text-light-error'
                    }`}
                  >
                    {r.message}
                  </span>
                </div>
              ))}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md"
              >
                Cerrar
              </button>
            </div>
          </div>
        ) : confirmStep ? (
          <div className="flex flex-col gap-gutter-md">
            <div className="rounded-lg border border-light-warning bg-light-warning-container/25 p-gutter-md flex flex-col gap-1 text-body-md">
              <p className="font-title text-title-md">Confirmar copia de estructura</p>
              <p>
                Se copiarán <strong>{sourceMeeting?.requirements.length ?? 0} función(es)</strong> sin personas hacia{' '}
                <strong>{selectedTargetIds.length} reunión(es)</strong> seleccionadas. Cada reunión recibirá llamadas RPC independientes.
              </p>
            </div>
            <ul className="max-h-48 overflow-y-auto divide-y divide-light-outline dark:divide-dark-outline text-body-md">
              {selectedTargetIds.map((id) => {
                const m = meetings.find((x) => x.event.id === id);
                if (!m) return null;
                const l = utcIsoToLocalSantiago(m.event.starts_at);
                return (
                  <li key={id} className="py-1.5 tabular-nums">
                    {formatDateShortEs(l.dateLocal)} {l.timeLocal} · {m.event.name}
                  </li>
                );
              })}
            </ul>
            <div className="flex justify-end gap-gutter-sm">
              <button
                type="button"
                disabled={running}
                onClick={() => setConfirmStep(false)}
                className="px-gutter-md py-gutter-sm rounded border border-light-outline-strong font-label text-label-md"
              >
                Volver
              </button>
              <button
                type="button"
                disabled={running}
                onClick={() => void handleRunCopy()}
                className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-50"
              >
                <Copy className="w-4 h-4" />
                <span>{running ? 'Copiando...' : 'Confirmar y copiar estructura'}</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Reunión origen (con funciones configuradas)</span>
              <select
                value={sourceEventId}
                onChange={(e) => {
                  const nextSrc = e.target.value;
                  setSourceEventId(nextSrc);
                  setSelectedTargetIds((prev) => prev.filter((id) => id !== nextSrc));
                }}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
              >
                {sourceCandidates.length === 0 ? (
                  <option value="">Ninguna reunión visible tiene funciones aún</option>
                ) : (
                  sourceCandidates.map((m) => {
                    const l = utcIsoToLocalSantiago(m.event.starts_at);
                    return (
                      <option key={m.event.id} value={m.event.id}>
                        {formatDateShortEs(l.dateLocal)} {l.timeLocal} · {m.event.name} (
                        {m.requirements.length} funciones)
                      </option>
                    );
                  })
                )}
              </select>
            </label>

            {sourceMeeting && (
              <div className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm text-label-md flex flex-wrap gap-1.5">
                {sourceMeeting.requirements.map((r) => (
                  <span
                    key={r.id}
                    className="px-gutter-xs py-0.5 rounded bg-light-surface-subtle dark:bg-dark-surface border border-light-outline dark:border-dark-outline tabular-nums"
                  >
                    {rolesById[r.service_role_id]?.name ?? 'Función'} ({r.required_count})
                  </span>
                ))}
              </div>
            )}

            <div className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">
                Reuniones destino disponibles (sin estructura configurada)
              </span>
              {eligibleMeetings.length === 0 ? (
                <p className="text-body-md text-light-on-surface-muted py-2">
                  No hay otras reuniones sin estructura en el período visible.
                </p>
              ) : (
                <div className="max-h-48 overflow-y-auto divide-y divide-light-outline dark:divide-dark-outline rounded-lg border border-light-outline dark:border-dark-outline">
                  {eligibleMeetings.map((m) => {
                    const l = utcIsoToLocalSantiago(m.event.starts_at);
                    const checked = selectedTargetIds.includes(m.event.id);
                    return (
                      <label
                        key={m.event.id}
                        className="px-gutter-sm py-gutter-xs flex items-center gap-gutter-sm cursor-pointer hover:bg-light-surface-subtle/50 dark:hover:bg-dark-surface/50"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTarget(m.event.id)}
                          className="rounded border-light-outline-strong text-light-primary focus:ring-light-primary"
                        />
                        <span className="text-body-md tabular-nums">
                          {formatDateShortEs(l.dateLocal)} {l.timeLocal} · {m.event.name}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}

              {skippedConfiguredMeetings.length > 0 && (
                <p className="text-label-sm text-light-on-surface-muted">
                  Se omiten {skippedConfiguredMeetings.length} reunión(es) que ya tienen funciones configuradas para evitar duplicaciones.
                </p>
              )}
            </div>

            <div className="flex justify-end gap-gutter-sm">
              <button
                type="button"
                onClick={onClose}
                className="px-gutter-md py-gutter-sm rounded border border-light-outline-strong font-label text-label-md"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!sourceMeeting || selectedTargetIds.length === 0}
                onClick={() => setConfirmStep(true)}
                className="px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-40"
              >
                Continuar ({selectedTargetIds.length})
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

// ============================================================
// 4. Modal Vista Previa y Publicación de Planificaciones
// ============================================================

export interface DraftPublishCandidate {
  event: SupabaseEventRow;
  draftRevision: SupabasePlanningRevisionRow;
  requirements: SupabaseEventRequirementRow[];
  assignments: SupabasePublicAssignmentRow[];
}

interface PublishPreviewModalProps {
  open: boolean;
  ministryId: UUID;
  ministryName: string;
  periodLabel: string;
  draftCandidates: DraftPublishCandidate[];
  initialSelectedRevisionIds: UUID[];
  isPublishing: boolean;
  onClose: () => void;
  onPublish: (input: { ministryId: UUID; revisionIds: UUID[] }) => Promise<UUID>;
}

export const PublishPreviewModal: React.FC<PublishPreviewModalProps> = ({
  open,
  ministryId,
  ministryName,
  periodLabel,
  draftCandidates,
  initialSelectedRevisionIds,
  isPublishing,
  onClose,
  onPublish,
}) => {
  const [selectedRevisionIds, setSelectedRevisionIds] = useState<UUID[]>([]);
  const [publishError, setPublishError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setPublishError(null);
    const validIds = new Set(draftCandidates.map((c) => c.draftRevision.id));
    const filtered = initialSelectedRevisionIds.filter((id) => validIds.has(id));
    setSelectedRevisionIds(
      filtered.length > 0 ? filtered : draftCandidates.map((c) => c.draftRevision.id)
    );
  }, [open, draftCandidates, initialSelectedRevisionIds]);

  const summary: PublishPreviewSummary = useMemo(() => {
    const selectedItems = draftCandidates.filter((c) =>
      selectedRevisionIds.includes(c.draftRevision.id)
    );
    return computePublishPreviewSummary({
      ministryId,
      ministryName,
      periodLabel,
      items: selectedItems,
    });
  }, [draftCandidates, selectedRevisionIds, ministryId, ministryName, periodLabel]);

  if (!open) return null;

  const toggleRevision = (revId: UUID) => {
    setSelectedRevisionIds((prev) =>
      prev.includes(revId) ? prev.filter((id) => id !== revId) : [...prev, revId]
    );
  };

  const handleConfirm = async () => {
    if (selectedRevisionIds.length === 0 || isPublishing) return;
    setPublishError(null);
    try {
      await onPublish({
        ministryId,
        revisionIds: selectedRevisionIds,
      });
      onClose();
    } catch (err) {
      setPublishError(
        err instanceof Error
          ? err.message
          : 'No se pudo publicar la planificación en Supabase.'
      );
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-negro-institucional/50 flex items-end sm:items-center justify-center sm:p-gutter-md overflow-y-auto"
    >
      <div className="w-full sm:max-w-xl rounded-t-xl sm:rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md my-auto max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-headline text-headline-md">Vista previa antes de publicar</h2>
            <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              {ministryName} · {periodLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="p-1 rounded hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {publishError && (
          <div className="rounded-lg border border-light-error bg-light-error-container/30 p-gutter-sm text-body-md text-light-on-error-container flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-light-error shrink-0 mt-0.5" />
            <span>{publishError}</span>
          </div>
        )}

        {/* KPIs previos a publicar */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-gutter-xs text-center">
          <div className="p-gutter-xs rounded-lg bg-light-surface-subtle dark:bg-dark-surface">
            <span className="font-headline text-headline-md tabular-nums block">
              {summary.meetings.length}
            </span>
            <span className="text-label-sm text-light-on-surface-muted">Reuniones</span>
          </div>
          <div className="p-gutter-xs rounded-lg bg-light-surface-subtle dark:bg-dark-surface">
            <span className="font-headline text-headline-md tabular-nums block">
              {summary.totalSlots}
            </span>
            <span className="text-label-sm text-light-on-surface-muted">Total cupos</span>
          </div>
          <div className="p-gutter-xs rounded-lg bg-light-surface-subtle dark:bg-dark-surface">
            <span className="font-headline text-headline-md tabular-nums block text-light-success">
              {summary.coveredSlots}
            </span>
            <span className="text-label-sm text-light-on-surface-muted">Cubiertos</span>
          </div>
          <div className="p-gutter-xs rounded-lg bg-light-surface-subtle dark:bg-dark-surface">
            <span className="font-headline text-headline-md tabular-nums block text-light-warning">
              {summary.vacantSlots}
            </span>
            <span className="text-label-sm text-light-on-surface-muted">Vacantes</span>
          </div>
          <div className="p-gutter-xs rounded-lg bg-light-surface-subtle dark:bg-dark-surface col-span-2 sm:col-span-1">
            <span className="font-headline text-headline-md tabular-nums block">
              {summary.uniqueServersCount}
            </span>
            <span className="text-label-sm text-light-on-surface-muted">Servidores</span>
          </div>
        </div>

        {/* Selección explícita de borradores a publicar */}
        <div className="flex flex-col gap-gutter-xs">
          <div className="flex items-center justify-between">
            <span className="font-label text-label-md">
              Borradores de {ministryName} incluidos en esta publicación
            </span>
            <div className="flex items-center gap-2 text-label-sm">
              <button
                type="button"
                onClick={() =>
                  setSelectedRevisionIds(draftCandidates.map((c) => c.draftRevision.id))
                }
                className="text-light-primary hover:underline"
              >
                Todos
              </button>
              <button
                type="button"
                onClick={() => setSelectedRevisionIds([])}
                className="text-light-on-surface-muted hover:underline"
              >
                Ninguno
              </button>
            </div>
          </div>

          {draftCandidates.length === 0 ? (
            <p className="text-body-md text-light-on-surface-muted py-2">
              No hay borradores disponibles para publicar en este período.
            </p>
          ) : (
            <div className="max-h-56 overflow-y-auto divide-y divide-light-outline dark:divide-dark-outline rounded-lg border border-light-outline dark:border-dark-outline">
              {draftCandidates.map((cand) => {
                const startLocal = utcIsoToLocalSantiago(cand.event.starts_at);
                const endLocal = utcIsoToLocalSantiago(cand.event.ends_at);
                const checked = selectedRevisionIds.includes(cand.draftRevision.id);
                const totalReq = cand.requirements.reduce((s, r) => s + r.required_count, 0);
                const covered = cand.assignments.filter(
                  (a) =>
                    a.user_id !== null &&
                    (a.status === 'pending' ||
                      a.status === 'confirmed' ||
                      a.status === 'replacement_requested')
                ).length;

                return (
                  <label
                    key={cand.draftRevision.id}
                    className="px-gutter-sm py-gutter-xs flex items-center justify-between gap-2 cursor-pointer hover:bg-light-surface-subtle/50 dark:hover:bg-dark-surface/50"
                  >
                    <div className="flex items-center gap-gutter-sm min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleRevision(cand.draftRevision.id)}
                        className="rounded border-light-outline-strong text-light-primary focus:ring-light-primary"
                      />
                      <div className="min-w-0">
                        <p className="font-title text-title-md tabular-nums truncate">
                          {formatDateShortEs(startLocal.dateLocal)} · {startLocal.timeLocal}–
                          {endLocal.timeLocal}
                        </p>
                        <p className="text-label-sm text-light-on-surface-muted truncate">
                          {cand.event.name}
                        </p>
                      </div>
                    </div>
                    <span className="text-label-sm text-light-on-surface-muted tabular-nums shrink-0">
                      {covered}/{totalReq} cupos
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        {summary.vacantSlots > 0 && summary.meetings.length > 0 && (
          <div className="rounded-lg border border-light-warning bg-light-warning-container/25 p-gutter-sm text-label-md text-light-on-warning-container dark:text-dark-on-warning-container flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-light-warning shrink-0 mt-0.5" />
            <span>
              Hay {summary.vacantSlots} cupo(s) vacante(s) en la selección. Puedes publicar ahora y completar o reasignar mediante un nuevo borrador después.
            </span>
          </div>
        )}

        <div className="flex justify-end gap-gutter-sm pt-gutter-xs">
          <button
            type="button"
            onClick={onClose}
            className="px-gutter-md py-gutter-sm rounded border border-light-outline-strong font-label text-label-md"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={isPublishing || selectedRevisionIds.length === 0}
            onClick={() => void handleConfirm()}
            className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-40"
          >
            <Send className="w-4 h-4" />
            <span>
              {isPublishing
                ? 'Publicando...'
                : `Confirmar y publicar (${selectedRevisionIds.length})`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================
// 5. Panel de Consulta Rápida de Equipos Permanentes (solo ayuda visual)
// ============================================================

interface TeamsReferencePanelProps {
  teams: SupabaseTeamRow[];
  teamMemberships: SupabaseTeamMembershipRow[];
  profilesById: Record<UUID, SupabaseProfileRow>;
  onClose: () => void;
}

export const TeamsReferencePanel: React.FC<TeamsReferencePanelProps> = ({
  teams,
  teamMemberships,
  profilesById,
  onClose,
}) => {
  return (
    <aside className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-md flex flex-col gap-gutter-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-light-primary" />
          <h2 className="font-title text-title-md">Equipos permanentes del ministerio</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar panel de equipos"
          className="p-1 rounded hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
        Consulta de apoyo para seleccionar servidores manualmente. Las asignaciones siempre se realizan cupo por cupo.
      </p>

      {teams.length === 0 ? (
        <p className="text-body-md text-light-on-surface-muted">
          Este ministerio no tiene equipos permanentes activos configurados.
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-sm">
          {teams.map((team) => {
            const members = teamMemberships
              .filter((tm) => tm.team_id === team.id && tm.status === 'active')
              .map((tm) => profilesById[tm.user_id])
              .filter((p): p is SupabaseProfileRow => Boolean(p))
              .sort((a, b) => a.full_name.localeCompare(b.full_name, 'es'));

            return (
              <div
                key={team.id}
                className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm flex flex-col gap-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-title text-title-md truncate">{team.name}</span>
                  <span className="text-label-sm text-light-on-surface-muted tabular-nums">
                    {members.length} integ.
                  </span>
                </div>
                {members.length === 0 ? (
                  <span className="text-label-sm text-light-on-surface-muted">
                    Sin integrantes activos
                  </span>
                ) : (
                  <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                    {members.map((m) => m.full_name).join(', ')}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
};
