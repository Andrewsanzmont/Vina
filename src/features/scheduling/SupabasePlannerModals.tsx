import { interfaceMessage } from '../../lib/interfaceMessage';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Info,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import {
  SERVICE_CONTINUITY_NOTICE,
  SERVICE_CONTINUITY_WARNING_CODE,
  buildCopyPlanningPreview,
  classifyCopyPlanningOutcome,
  computePublishPreviewSummary,
  fetchCopyPlanningPreflightData,
  findServiceContinuityNoticeForAssignment,
  formatAssignmentWarningLabel,
  getAssignmentWarningsViaRpc,
  getAvailableServersViaRpc,
  isOccupyingAssignmentStatus,
  suggestCopyTargetEvent,
  type ActiveAssignmentConflictCandidate,
  type CopyPlanningEligibilityContext,
  type CopyPlanningExecutionResult,
  type CopyPlanningMergeStrategy,
  type CopyPlanningMode,
  type CopyPlanningTimeStrategy,
  type ExecuteCopyPlanningInput,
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
  initialRoleId?: UUID;
  initialTeamId?: UUID;
  revisionId: UUID;
  existingRequirement: SupabaseEventRequirementRow | null;
  activeRoles: SupabaseServiceRoleRow[];
  areas: { id: UUID; name: string }[];
  draftMinistry: { id: UUID; name: string };
  draftAreaId?: UUID | null;
  onRoleAreaChange?: (areaId: UUID | null) => void;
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
  initialRoleId,
  initialTeamId,
  existingRequirement,
  activeRoles,
  areas,
  draftMinistry,
  draftAreaId,
  onRoleAreaChange,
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
  const [chosenArea, setAreaId] = useState('');
  const [targetId, setTargetId] = useState(draftMinistry.id);
  const target = roleMinistries.find((m) => m.id === targetId);
  const inDraft = targetId === draftMinistry.id;
  const areaId = inDraft ? draftAreaId ?? '' : chosenArea;
  const [otherRole, setOtherRole] = useState<string | null>(null);
  const [created, setCreated] = useState<SupabaseServiceRoleRow | null>(null);
  const options = created && !activeRoles.some((r) => r.id === created.id)
    ? [...activeRoles, created] : activeRoles;
  const roleId = selectedRole || options.find((r) =>
    (r.area_id ?? null) === (draftAreaId ?? null)
  )?.id || '';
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
      setRoleId(initialRoleId ?? '');
      setTeamId(initialTeamId ?? '');
      setRequiredCount(1);
      setArrivalTimeLocal('');
      setStartsTimeLocal('');
      setEndsTimeLocal('');
      setInstructions('');
    }
  }, [open, existingRequirement, initialRoleId, initialTeamId]);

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

    if (!options.some((role) => role.id === roleId && role.ministry_id === draftMinistry.id &&
      (role.area_id ?? null) === (draftAreaId ?? null))) {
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
        err instanceof Error ? err.message : 'No se pudo guardar el requerimiento.'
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
            <p className="text-label-sm font-semibold">{draftMinistry.name} · {areas.find((a) => a.id === draftAreaId)?.name ?? 'Sin subárea'}</p>
            {!revisionId && <p className="text-label-sm mt-1">Al guardar se creará un borrador solo para esta reunión y subárea.</p>}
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
            <span>{interfaceMessage(formError)}</span>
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
              <select value={areaId} disabled={creating || inDraft} onChange={(e) => setAreaId(e.target.value)}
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
                disabled={isSubmitting}
                onChange={(e) => {
                  const role = options.find((r) => r.id === e.target.value);
                  if (!role) return;
                  const nextArea = role.area_id ?? null;
                  if (nextArea !== (draftAreaId ?? null)) {
                    if (!onRoleAreaChange) return;
                    setTeamId('');
                    onRoleAreaChange(nextArea);
                  }
                  setFormError(null);
                  setRoleId(role.id);
                }}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
              >
                {options.length === 0 ? (
                  <option value="">Sin funciones activas</option>
                ) : onRoleAreaChange ? (
                  <>
                    {!roleId && <option value="" disabled>Elige una función</option>}
                    {[...areas, { id: null, name: 'Sin subárea' }].map((area) => {
                      const roles = options.filter((r) => (r.area_id ?? null) === area.id);
                      return roles.length > 0 && (
                        <optgroup key={area.id ?? 'none'} label={area.name}>
                          {roles.map((r) => <option key={r.id} value={r.id}>{r.name} · {area.name}</option>)}
                        </optgroup>
                      );
                    })}
                  </>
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
              Déjalos en blanco para usar los horarios de la reunión y del ministerio.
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
  organizationId?: UUID;
  existingAssignmentsByUserId?: Record<UUID, ActiveAssignmentConflictCandidate[]>;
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
  organizationId,
  existingAssignmentsByUserId,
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
  const effectiveStarts = target.requirement.starts_at ?? target.event.starts_at;
  const effectiveArrival =
    target.requirement.arrival_at ??
    target.eventMinistry?.arrival_at ??
    target.event.arrival_at ??
    effectiveStarts;
  const effectiveEnds = target.requirement.ends_at ?? target.event.ends_at;

  const localContinuityCheck =
    selectedCandidate && existingAssignmentsByUserId
      ? findServiceContinuityNoticeForAssignment({
          organizationId: organizationId ?? target.event.organization_id,
          ministryId: target.requirement.ministry_id,
          targetEventId: target.event.id,
          targetEventStartsAtIso: target.event.starts_at,
          roleId: target.requirement.service_role_id,
          effectiveArrivalIso: effectiveArrival,
          effectiveStartsIso: effectiveStarts,
          effectiveEndsIso: effectiveEnds,
          userAssignments: existingAssignmentsByUserId[selectedCandidate.user_id] ?? [],
        })
      : { notice: null, conflictMessage: null };

  const backendContinuityNotice = warningsResult?.warnings.includes(SERVICE_CONTINUITY_WARNING_CODE)
    ? SERVICE_CONTINUITY_NOTICE
    : null;
  const continuityNotice = backendContinuityNotice ?? localContinuityCheck.notice;
  const overloadWarnings = (warningsResult?.warnings ?? []).filter(
    (w) => w !== SERVICE_CONTINUITY_WARNING_CODE
  );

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
          : 'No se pudo asignar al servidor.'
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
            <span>{interfaceMessage(actionError)}</span>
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
                  Revisando turnos…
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

                  {continuityNotice && (
                    <div
                      role="status"
                      className="rounded-lg border border-light-primary/40 bg-light-primary-container/25 dark:bg-dark-primary-container/25 p-gutter-sm flex items-start gap-2 text-label-md text-light-on-surface dark:text-dark-on-surface"
                    >
                      <Info className="w-4 h-4 text-light-primary shrink-0 mt-0.5" />
                      <span>{continuityNotice}</span>
                    </div>
                  )}

                  {overloadWarnings.length > 0 ? (
                    <div className="rounded-lg border border-light-warning bg-light-warning-container/30 dark:bg-dark-warning-container/30 p-gutter-sm flex flex-col gap-1">
                      <p className="font-label text-label-md text-light-on-warning-container dark:text-dark-on-warning-container flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-light-warning shrink-0" />
                        <span>Advertencia informativa de sobrecarga (no bloqueante)</span>
                      </p>
                      <ul className="list-disc list-inside text-label-md text-light-on-warning-container dark:text-dark-on-warning-container">
                        {overloadWarnings.map((w, idx) => (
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
                  Cargando disponibilidad y conflictos...
                </p>
              ) : loadError ? (
                <div className="rounded-lg border border-light-error bg-light-error-container/30 p-gutter-sm flex flex-col gap-2">
                  <p className="text-body-md text-light-on-error-container">{interfaceMessage(loadError)}</p>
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
// 3. Modal Unificado: Copiar Planificación entre Reuniones
// ============================================================

export interface CopyPlanningMeetingOption {
  event: SupabaseEventRow;
  eventMinistry?: SupabaseEventMinistryRow;
  draftRevision: SupabasePlanningRevisionRow | null;
  publishedRevision: SupabasePlanningRevisionRow | null;
  draftRequirements: SupabaseEventRequirementRow[];
  draftAssignments: SupabasePublicAssignmentRow[];
  publishedRequirements: SupabaseEventRequirementRow[];
  publishedAssignments: SupabasePublicAssignmentRow[];
  hasAnyRequirements: boolean;
}

interface CopyPlanningModalProps {
  open: boolean;
  ministryId: UUID;
  ministryName: string;
  canManage: boolean;
  meetings: CopyPlanningMeetingOption[];
  initialSourceEventId?: UUID | null;
  initialSourceRevisionMode?: 'draft' | 'published';
  initialMode?: CopyPlanningMode;
  rolesById: Record<UUID, SupabaseServiceRoleRow>;
  teamsById: Record<UUID, SupabaseTeamRow>;
  profilesById: Record<UUID, SupabaseProfileRow>;
  activeUserIds?: Set<UUID>;
  ministryMemberIds?: Set<UUID>;
  enabledRoleKeys?: Set<string>;
  teamMemberKeys?: Set<string>;
  onClose: () => void;
  onReviewTarget: (targetEventId: UUID) => void;
  onExecuteCopy: (input: ExecuteCopyPlanningInput) => Promise<CopyPlanningExecutionResult>;
}

export const CopyPlanningModal: React.FC<CopyPlanningModalProps> = ({
  open,
  ministryId,
  ministryName,
  canManage,
  meetings,
  initialSourceEventId,
  initialSourceRevisionMode,
  initialMode = 'structure_and_servers',
  rolesById,
  teamsById,
  profilesById,
  activeUserIds,
  ministryMemberIds,
  enabledRoleKeys,
  teamMemberKeys,
  onClose,
  onReviewTarget,
  onExecuteCopy,
}) => {
  const inFlightRef = useRef(false);

  const sourceCandidates = useMemo(
    () => meetings.filter((m) => m.hasAnyRequirements),
    [meetings]
  );

  const [sourceEventId, setSourceEventId] = useState<UUID>('');
  const [sourceRevMode, setSourceRevMode] = useState<'draft' | 'published'>('draft');
  const [targetEventId, setTargetEventId] = useState<UUID>('');
  const [mode, setMode] = useState<CopyPlanningMode>('structure_and_servers');
  const [includeInstructions, setIncludeInstructions] = useState(true);
  const [timeStrategy, setTimeStrategy] = useState<CopyPlanningTimeStrategy>('relative_offset');
  const [mergeStrategy, setMergeStrategy] = useState<CopyPlanningMergeStrategy>('fill_missing');

  const [preflightLoading, setPreflightLoading] = useState(false);
  const [preflightContext, setPreflightContext] = useState<Partial<CopyPlanningEligibilityContext>>({});
  const [running, setRunning] = useState(false);
  const [execError, setExecError] = useState<string | null>(null);
  const [result, setResult] = useState<CopyPlanningExecutionResult | null>(null);

  const nowIso = useMemo(() => (open ? new Date().toISOString() : ''), [open]);

  // El refresco de las reuniones al terminar la copia no debe borrar el resumen.
  const initialized = useRef(false);
  useEffect(() => {
    if (!open) {
      initialized.current = false;
      return;
    }
    if (initialized.current) return;
    initialized.current = true;
    inFlightRef.current = false;
    setExecError(null);
    setResult(null);
    setRunning(false);
    setMode(initialMode);
    setIncludeInstructions(true);
    setTimeStrategy('relative_offset');
    setMergeStrategy('fill_missing');

    const pickedSource =
      sourceCandidates.find((m) => m.event.id === initialSourceEventId) ??
      sourceCandidates[0] ??
      null;

    const nextSrcId = pickedSource?.event.id ?? '';
    setSourceEventId(nextSrcId);

    if (pickedSource) {
      if (initialSourceRevisionMode === 'published' && pickedSource.publishedRevision && pickedSource.publishedRequirements.length > 0) {
        setSourceRevMode('published');
      } else if (pickedSource.draftRevision && pickedSource.draftRequirements.length > 0) {
        setSourceRevMode('draft');
      } else if (pickedSource.publishedRevision && pickedSource.publishedRequirements.length > 0) {
        setSourceRevMode('published');
      } else {
        setSourceRevMode('draft');
      }

      const suggested = suggestCopyTargetEvent(
        pickedSource.event,
        meetings.map((m) => m.event),
        new Date().toISOString()
      );
      setTargetEventId(suggested?.id ?? '');
    } else {
      setTargetEventId('');
    }
  }, [open, initialSourceEventId, initialSourceRevisionMode, initialMode, sourceCandidates, meetings]);

  const sourceOption = useMemo(
    () => sourceCandidates.find((m) => m.event.id === sourceEventId) ?? null,
    [sourceCandidates, sourceEventId]
  );

  const effectiveSourceRevision = useMemo(() => {
    if (!sourceOption) return null;
    if (sourceRevMode === 'published' && sourceOption.publishedRevision) {
      return {
        revision: sourceOption.publishedRevision,
        requirements: sourceOption.publishedRequirements,
        assignments: sourceOption.publishedAssignments,
        kind: 'published' as const,
      };
    }
    if (sourceOption.draftRevision) {
      return {
        revision: sourceOption.draftRevision,
        requirements: sourceOption.draftRequirements,
        assignments: sourceOption.draftAssignments,
        kind: 'draft' as const,
      };
    }
    if (sourceOption.publishedRevision) {
      return {
        revision: sourceOption.publishedRevision,
        requirements: sourceOption.publishedRequirements,
        assignments: sourceOption.publishedAssignments,
        kind: 'published' as const,
      };
    }
    return null;
  }, [sourceOption, sourceRevMode]);

  const compatibleTargetOptions = useMemo(() => {
    const referenceNowMs = nowIso ? Date.parse(nowIso) : Date.now();
    return meetings
      .filter(
        (m) =>
          m.event.id !== sourceEventId &&
          m.event.status === 'scheduled' &&
          Date.parse(m.event.starts_at) > referenceNowMs
      )
      .sort((a, b) => a.event.starts_at.localeCompare(b.event.starts_at));
  }, [meetings, sourceEventId, nowIso]);

  const suggestedTargetEvent = useMemo(() => {
    if (!sourceOption) return null;
    return suggestCopyTargetEvent(
      sourceOption.event,
      compatibleTargetOptions.map((m) => m.event),
      nowIso || undefined
    );
  }, [sourceOption, compatibleTargetOptions, nowIso]);

  const targetOption = useMemo(
    () => compatibleTargetOptions.find((m) => m.event.id === targetEventId) ?? null,
    [compatibleTargetOptions, targetEventId]
  );

  // Consultar indisponibilidades y conflictos entre ministerios para la vista previa (solo lectura, degradación segura)
  useEffect(() => {
    if (!open || !targetOption || !effectiveSourceRevision || mode !== 'structure_and_servers') {
      setPreflightContext({});
      setPreflightLoading(false);
      return;
    }

    const userIds = Array.from(
      new Set(
        effectiveSourceRevision.assignments
          .filter((a) => a.user_id !== null && isOccupyingAssignmentStatus(a.status))
          .map((a) => a.user_id as UUID)
      )
    );

    if (userIds.length === 0) {
      setPreflightContext({});
      setPreflightLoading(false);
      return;
    }

    let cancelled = false;
    setPreflightLoading(true);
    void fetchCopyPlanningPreflightData({
      userIds,
      targetEventStartsAtIso: targetOption.event.starts_at,
      targetEventEndsAtIso: targetOption.event.ends_at,
    })
      .then((partial) => {
        if (!cancelled) setPreflightContext(partial);
      })
      .catch(() => {
        if (!cancelled) setPreflightContext({});
      })
      .finally(() => {
        if (!cancelled) setPreflightLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, targetOption, effectiveSourceRevision, mode]);

  const eligibilityContext = useMemo<CopyPlanningEligibilityContext>(
    () => ({
      activeUserIds,
      ministryMemberIds,
      enabledRoleKeys,
      teamMemberKeys,
      ...preflightContext,
    }),
    [activeUserIds, ministryMemberIds, enabledRoleKeys, teamMemberKeys, preflightContext]
  );

  const preview = useMemo(() => {
    if (!sourceOption || !effectiveSourceRevision) return null;
    const targetReqs = targetOption
      ? targetOption.draftRevision
        ? targetOption.draftRequirements
        : targetOption.publishedRequirements
      : [];
    const targetAsgs = targetOption
      ? targetOption.draftRevision
        ? targetOption.draftAssignments
        : targetOption.publishedAssignments
      : [];

    return buildCopyPlanningPreview({
      ministryId,
      sourceEvent: sourceOption.event,
      sourceRequirements: effectiveSourceRevision.requirements,
      sourceAssignments: effectiveSourceRevision.assignments,
      targetEvent: targetOption?.event ?? null,
      targetEventMinistry: targetOption?.eventMinistry ?? null,
      targetHasDraft: Boolean(targetOption?.draftRevision),
      targetHasPublished: Boolean(targetOption?.publishedRevision),
      targetRequirements: targetReqs,
      targetAssignments: targetAsgs,
      mode,
      timeStrategy,
      mergeStrategy,
      rolesById,
      teamsById,
      profilesById,
      eligibilityContext,
      nowIso: nowIso || undefined,
    });
  }, [
    sourceOption,
    effectiveSourceRevision,
    targetOption,
    ministryId,
    mode,
    timeStrategy,
    mergeStrategy,
    rolesById,
    teamsById,
    profilesById,
    eligibilityContext,
    nowIso,
  ]);

  if (!open) return null;

  const sourceStartLocal = sourceOption ? utcIsoToLocalSantiago(sourceOption.event.starts_at) : null;
  const sourceEndLocal = sourceOption ? utcIsoToLocalSantiago(sourceOption.event.ends_at) : null;
  const targetStartLocal = targetOption ? utcIsoToLocalSantiago(targetOption.event.starts_at) : null;
  const targetEndLocal = targetOption ? utcIsoToLocalSantiago(targetOption.event.ends_at) : null;

  const handleSourceChange = (nextId: UUID) => {
    setSourceEventId(nextId);
    setExecError(null);
    const nextSource = sourceCandidates.find((m) => m.event.id === nextId);
    if (!nextSource) {
      setTargetEventId('');
      return;
    }
    if (nextSource.draftRevision && nextSource.draftRequirements.length > 0) {
      setSourceRevMode('draft');
    } else if (nextSource.publishedRevision && nextSource.publishedRequirements.length > 0) {
      setSourceRevMode('published');
    }
    const suggested = suggestCopyTargetEvent(
      nextSource.event,
      meetings.map((m) => m.event),
      nowIso || undefined
    );
    setTargetEventId(suggested?.id ?? '');
  };

  const handleExecute = async () => {
    if (
      inFlightRef.current ||
      running ||
      !canManage ||
      !sourceOption ||
      !effectiveSourceRevision ||
      !targetOption ||
      !preview?.canExecute
    ) {
      return;
    }
    inFlightRef.current = true;
    setRunning(true);
    setExecError(null);

    try {
      const copyResult = await onExecuteCopy({
        ministryId,
        canManage,
        sourceEvent: sourceOption.event,
        sourceRevisionId: effectiveSourceRevision.revision.id,
        sourceRequirements: effectiveSourceRevision.requirements,
        sourceAssignments: effectiveSourceRevision.assignments,
        targetEvent: targetOption.event,
        targetEventMinistry: targetOption.eventMinistry ?? null,
        targetExistingDraftRevisionId: targetOption.draftRevision?.id ?? null,
        targetHasPublished: Boolean(targetOption.publishedRevision),
        targetExistingRequirementsCount: Math.max(
          targetOption.draftRequirements.length,
          targetOption.publishedRequirements.length
        ),
        mode,
        includeInstructions,
        timeStrategy,
        mergeStrategy,
        rolesById,
        profilesById,
        eligibilityContext,
        nowIso: new Date().toISOString(),
      });
      setResult(copyResult);
    } catch (err) {
      setExecError(
        err instanceof Error ? err.message : 'No se pudo copiar la planificación.'
      );
    } finally {
      inFlightRef.current = false;
      setRunning(false);
    }
  };

  const customTimeExample = preview?.requirements.find((r) => r.hasCustomTimes && r.copiedTimes.arrivalAtIso);
  const exampleOrigArrival = customTimeExample?.sourceRequirement.arrival_at
    ? utcIsoToLocalSantiago(customTimeExample.sourceRequirement.arrival_at).timeLocal
    : null;
  const exampleTargetArrival = customTimeExample?.copiedTimes.arrivalAtIso
    ? utcIsoToLocalSantiago(customTimeExample.copiedTimes.arrivalAtIso).timeLocal
    : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Copiar planificación"
      className="fixed inset-0 z-50 bg-negro-institucional/50 flex items-end sm:items-center justify-center sm:p-gutter-md overflow-y-auto"
    >
      <div className="w-full sm:max-w-2xl rounded-t-xl sm:rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md my-auto max-h-[92vh] overflow-y-auto">
        {/* Cabecera */}
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-headline text-headline-md">Copiar planificación</h2>
            <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Crea un borrador independiente en otra reunión sin alterar el origen, sin publicar y sin enviar notificaciones.
            </p>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={onClose}
            aria-label="Cerrar"
            className="p-1 rounded hover:bg-light-surface-subtle dark:hover:bg-dark-surface disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Vista de resultado */}
        {result ? (() => {
          const outcome = classifyCopyPlanningOutcome(result);
          const continuityWarnings = result.warnings.filter((w) =>
            w.warnings.includes(SERVICE_CONTINUITY_WARNING_CODE)
          );
          const otherWarnings = result.warnings
            .map((w) => ({
              ...w,
              warnings: w.warnings.filter((code) => code !== SERVICE_CONTINUITY_WARNING_CODE),
            }))
            .filter((w) => w.warnings.length > 0 || w.sameDayMeetings > 0);
          const bannerClasses =
            outcome.kind === 'completed'
              ? 'border-light-success bg-light-success-container/25 dark:bg-dark-success-container/25'
              : outcome.kind === 'partial'
              ? 'border-light-warning bg-light-warning-container/25 dark:bg-dark-warning-container/25'
              : 'border-light-outline-strong dark:border-dark-outline-strong bg-light-surface-subtle/60 dark:bg-dark-surface/60';
          const titleClasses =
            outcome.kind === 'completed'
              ? 'text-light-success dark:text-dark-success'
              : outcome.kind === 'partial'
              ? 'text-light-on-warning-container dark:text-dark-on-warning-container'
              : 'text-light-on-surface dark:text-dark-on-surface';

          return (
          <div className="flex flex-col gap-gutter-md">
            <div className={`rounded-xl border p-gutter-md flex flex-col gap-2 ${bannerClasses}`}>
              <div className={`flex items-center gap-2 font-title text-title-md ${titleClasses}`}>
                {outcome.kind === 'completed' ? (
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                ) : outcome.kind === 'partial' ? (
                  <AlertTriangle className="w-5 h-5 text-light-warning shrink-0" />
                ) : (
                  <Info className="w-5 h-5 text-light-on-surface-muted shrink-0" />
                )}
                <span>{outcome.title}</span>
              </div>
              <p className="text-body-md text-light-on-surface dark:text-dark-on-surface">
                {outcome.kind === 'no_changes' ? (
                  <>
                    No se agregaron nuevas funciones ni servidores en{' '}
                    <strong>{targetOption?.event.name ?? 'la reunión de destino'}</strong>
                    {targetStartLocal ? ` (${formatDateShortEs(targetStartLocal.dateLocal)} · ${targetStartLocal.timeLocal})` : ''}.
                    La planificación existente se mantuvo sin modificaciones.
                  </>
                ) : outcome.kind === 'partial' ? (
                  <>
                    El borrador se actualizó parcialmente en{' '}
                    <strong>{targetOption?.event.name ?? 'la reunión de destino'}</strong>
                    {targetStartLocal ? ` (${formatDateShortEs(targetStartLocal.dateLocal)} · ${targetStartLocal.timeLocal})` : ''}.
                    Revisa los cupos pendientes abajo. No se publicó ni se enviaron correos.
                  </>
                ) : (
                  <>
                    El borrador quedó listo para revisar y editar en{' '}
                    <strong>{targetOption?.event.name ?? 'la reunión de destino'}</strong>
                    {targetStartLocal ? ` (${formatDateShortEs(targetStartLocal.dateLocal)} · ${targetStartLocal.timeLocal})` : ''}.
                    No se publicó ni se enviaron correos.
                  </>
                )}
              </p>
              <ul className="list-disc list-inside text-body-md space-y-0.5 tabular-nums">
                <li>
                  {result.functionsCopied} función{result.functionsCopied === 1 ? '' : 'es'} copiada{result.functionsCopied === 1 ? '' : 's'}
                  {result.functionsPreserved > 0 ? ` (${result.functionsPreserved} existente(s) preservada(s))` : ''}.
                </li>
                <li>
                  {result.slotsCreated} cupo{result.slotsCreated === 1 ? '' : 's'} creado{result.slotsCreated === 1 ? '' : 's'}.
                </li>
                {result.mode === 'structure_and_servers' ? (
                  <>
                    <li>
                      {result.serversAssigned} servidor{result.serversAssigned === 1 ? '' : 'es'} asignado{result.serversAssigned === 1 ? '' : 's'} (en borrador).
                    </li>
                    {result.preservedAssignments > 0 && (
                      <li>
                        {result.preservedAssignments} asignación{result.preservedAssignments === 1 ? '' : 'es'} existente{result.preservedAssignments === 1 ? '' : 's'} preservada{result.preservedAssignments === 1 ? '' : 's'}.
                      </li>
                    )}
                    {result.sourceVacantSlots > 0 && (
                      <li>
                        {result.sourceVacantSlots} vacante{result.sourceVacantSlots === 1 ? '' : 's'} conservada{result.sourceVacantSlots === 1 ? '' : 's'} desde el origen.
                      </li>
                    )}
                    {result.pendingSlots > 0 && (
                      <li>
                        {result.pendingSlots} cupo{result.pendingSlots === 1 ? '' : 's'} pendiente{result.pendingSlots === 1 ? '' : 's'} por indisponibilidad, conflicto o validación.
                      </li>
                    )}
                  </>
                ) : (
                  <li>Todos los cupos nuevos quedaron vacantes (solo estructura).</li>
                )}
              </ul>
            </div>

            {continuityWarnings.length > 0 && (
              <div
                role="status"
                className="rounded-lg border border-light-primary/40 bg-light-primary-container/20 dark:bg-dark-primary-container/20 p-gutter-sm flex flex-col gap-1"
              >
                <p className="font-label text-label-md flex items-center gap-1.5 text-light-on-surface dark:text-dark-on-surface">
                  <Info className="w-4 h-4 text-light-primary shrink-0" />
                  <span>{SERVICE_CONTINUITY_NOTICE}</span>
                </p>
                <ul className="max-h-28 overflow-y-auto text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted space-y-0.5">
                  {continuityWarnings.map((w, idx) => (
                    <li key={`cont-${w.userId}-${w.roleId}-${idx}`}>
                      <strong>{w.userName}</strong> ({w.roleName} · Cupo #{w.slotNumber})
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {result.skippedDetails.length > 0 && (
              <div className="rounded-lg border border-light-warning bg-light-warning-container/20 dark:bg-dark-warning-container/20 p-gutter-sm flex flex-col gap-1.5">
                <p className="font-label text-label-md flex items-center gap-1.5 text-light-on-warning-container dark:text-dark-on-warning-container">
                  <AlertTriangle className="w-4 h-4 text-light-warning shrink-0" />
                  <span>Cupos dejados vacantes para revisión manual</span>
                </p>
                <ul className="max-h-40 overflow-y-auto divide-y divide-light-outline/60 dark:divide-dark-outline/60 text-label-md">
                  {result.skippedDetails.map((item, idx) => (
                    <li key={`${item.roleId}-${item.slotNumber}-${idx}`} className="py-1 flex flex-col">
                      <span className="font-medium">
                        {item.roleName} · Cupo #{item.slotNumber}
                        {item.userName ? ` — ${item.userName}` : ''}
                      </span>
                      <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                        {interfaceMessage(item.message)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {otherWarnings.length > 0 && (
              <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/60 dark:bg-dark-surface/60 p-gutter-sm flex flex-col gap-1">
                <p className="font-label text-label-md">
                  Advertencias informativas (no bloqueantes)
                </p>
                <ul className="max-h-32 overflow-y-auto text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted space-y-1">
                  {otherWarnings.map((w, idx) => (
                    <li key={`${w.userId}-${w.roleId}-${idx}`}>
                      <strong>{w.userName}</strong> ({w.roleName} #{w.slotNumber}):{' '}
                      {w.warnings.length > 0
                        ? w.warnings.map(formatAssignmentWarningLabel).join(', ')
                        : `${w.sameDayMeetings} reunión(es) el mismo día`}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-gutter-sm">
              <button
                type="button"
                onClick={onClose}
                className="px-gutter-md py-gutter-sm rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
              >
                Cerrar
              </button>
              <button
                type="button"
                onClick={() => {
                  onReviewTarget(result.targetEventId);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90"
              >
                <span>Revisar reunión de destino</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
          );
        })() : (
          <>
            {execError && (
              <div
                role="alert"
                className="rounded-lg border border-light-error bg-light-error-container/30 p-gutter-sm text-body-md text-light-on-error-container dark:text-dark-on-error-container flex items-start gap-2"
              >
                <ShieldAlert className="w-4 h-4 text-light-error shrink-0 mt-0.5" />
                <span>{interfaceMessage(execError)}</span>
              </div>
            )}

            {/* Origen y Destino */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm">
              <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/50 dark:bg-dark-surface/50 p-gutter-sm flex flex-col gap-2">
                <span className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  Origen · {ministryName}
                </span>
                <select
                  aria-label="Reunión de origen"
                  value={sourceEventId}
                  onChange={(e) => handleSourceChange(e.target.value)}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                >
                  {sourceCandidates.length === 0 ? (
                    <option value="">Sin reuniones con funciones configuradas</option>
                  ) : (
                    sourceCandidates.map((m) => {
                      const l = utcIsoToLocalSantiago(m.event.starts_at);
                      return (
                        <option key={m.event.id} value={m.event.id}>
                          {formatDateShortEs(l.dateLocal)} {l.timeLocal} · {m.event.name}
                        </option>
                      );
                    })
                  )}
                </select>
                {sourceStartLocal && sourceEndLocal && sourceOption && (
                  <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums">
                    {formatDateShortEs(sourceStartLocal.dateLocal)} · {sourceStartLocal.timeLocal}–{sourceEndLocal.timeLocal} (America/Santiago)
                  </p>
                )}
                {sourceOption &&
                  sourceOption.draftRevision &&
                  sourceOption.publishedRevision &&
                  sourceOption.draftRequirements.length > 0 &&
                  sourceOption.publishedRequirements.length > 0 && (
                    <div className="flex flex-wrap gap-2 text-label-sm">
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="radio"
                          name="copy-source-rev"
                          checked={sourceRevMode === 'draft'}
                          onChange={() => setSourceRevMode('draft')}
                        />
                        <span>Borrador v{sourceOption.draftRevision.version}</span>
                      </label>
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="radio"
                          name="copy-source-rev"
                          checked={sourceRevMode === 'published'}
                          onChange={() => setSourceRevMode('published')}
                        />
                        <span>Publicada v{sourceOption.publishedRevision.version}</span>
                      </label>
                    </div>
                  )}
                {effectiveSourceRevision && (
                  <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                    Versión origen: {effectiveSourceRevision.kind === 'draft' ? 'Borrador' : 'Publicada'} v
                    {effectiveSourceRevision.revision.version} · {effectiveSourceRevision.requirements.length} función(es)
                  </span>
                )}
              </div>

              <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/50 dark:bg-dark-surface/50 p-gutter-sm flex flex-col gap-2">
                <span className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  Destino (siempre borrador)
                </span>
                <select
                  aria-label="Reunión de destino"
                  value={targetEventId}
                  onChange={(e) => {
                    setTargetEventId(e.target.value);
                    setExecError(null);
                  }}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                >
                  {compatibleTargetOptions.length === 0 ? (
                    <option value="">No hay otras reuniones futuras compatibles</option>
                  ) : (
                    compatibleTargetOptions.map((m) => {
                      const l = utcIsoToLocalSantiago(m.event.starts_at);
                      const isSuggested = suggestedTargetEvent?.id === m.event.id;
                      const sameDay =
                        sourceStartLocal && l.dateLocal === sourceStartLocal.dateLocal;
                      const statusHint = m.draftRevision
                        ? 'Borrador'
                        : m.publishedRevision
                        ? 'Publicada'
                        : 'Sin planificar';
                      return (
                        <option key={m.event.id} value={m.event.id}>
                          {formatDateShortEs(l.dateLocal)} {l.timeLocal} · {m.event.name} ({statusHint})
                          {isSuggested && sameDay ? ' ★ Sugerida' : ''}
                        </option>
                      );
                    })
                  )}
                </select>
                {targetStartLocal && targetEndLocal && targetOption && (
                  <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums">
                    {formatDateShortEs(targetStartLocal.dateLocal)} · {targetStartLocal.timeLocal}–{targetEndLocal.timeLocal} (America/Santiago)
                    {suggestedTargetEvent?.id === targetOption.event.id &&
                      sourceStartLocal?.dateLocal === targetStartLocal.dateLocal && (
                        <span className="ml-1 font-medium text-light-primary dark:text-dark-primary">
                          · Sugerida (mismo día)
                        </span>
                      )}
                  </p>
                )}
              </div>
            </div>

            {/* Modalidad de copia */}
            <div className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Modalidad de copia</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-xs">
                <label
                  className={`rounded-lg border p-gutter-sm flex items-start gap-2 cursor-pointer transition-colors ${
                    mode === 'structure_and_servers'
                      ? 'border-light-primary bg-light-primary-container/20 dark:bg-dark-primary-container/20'
                      : 'border-light-outline dark:border-dark-outline hover:border-light-outline-strong'
                  }`}
                >
                  <input
                    type="radio"
                    name="copy-planning-mode"
                    checked={mode === 'structure_and_servers'}
                    onChange={() => setMode('structure_and_servers')}
                    className="mt-1"
                  />
                  <div>
                    <span className="font-title text-title-sm block">B. Estructura y servidores</span>
                    <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                      Copia funciones, cupos, equipos y personas elegibles. Conserva vacantes de origen.
                    </span>
                  </div>
                </label>

                <label
                  className={`rounded-lg border p-gutter-sm flex items-start gap-2 cursor-pointer transition-colors ${
                    mode === 'structure_only'
                      ? 'border-light-primary bg-light-primary-container/20 dark:bg-dark-primary-container/20'
                      : 'border-light-outline dark:border-dark-outline hover:border-light-outline-strong'
                  }`}
                >
                  <input
                    type="radio"
                    name="copy-planning-mode"
                    checked={mode === 'structure_only'}
                    onChange={() => setMode('structure_only')}
                    className="mt-1"
                  />
                  <div>
                    <span className="font-title text-title-sm block">A. Solo estructura</span>
                    <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                      Copia funciones, cupos y equipos dejando todos los cupos vacantes.
                    </span>
                  </div>
                </label>
              </div>
            </div>

            {/* Opciones de instrucciones y horarios */}
            <div className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm flex flex-col gap-2 text-body-md">
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeInstructions}
                  onChange={(e) => setIncludeInstructions(e.target.checked)}
                  className="mt-1 rounded border-light-outline-strong text-light-primary focus:ring-light-primary"
                />
                <span className="text-label-md">Incluir instrucciones específicas por función</span>
              </label>

              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={timeStrategy === 'relative_offset'}
                  onChange={(e) =>
                    setTimeStrategy(e.target.checked ? 'relative_offset' : 'inherit_target')
                  }
                  className="mt-1 rounded border-light-outline-strong text-light-primary focus:ring-light-primary"
                />
                <div>
                  <span className="text-label-md block">
                    Conservar diferencias relativas en horarios personalizados
                  </span>
                  <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                    Los horarios heredados usan la configuración de destino.
                    {exampleOrigArrival && exampleTargetArrival
                      ? ` Ejemplo en esta copia: llegada ${exampleOrigArrival} → ${exampleTargetArrival}.`
                      : ' Ejemplo: llegada 1 h antes pasa de 08:30 a 11:00.'}
                  </span>
                </div>
              </label>
            </div>

            {/* Protección cuando destino ya tiene planificación */}
            {preview?.targetHasExistingPlanning && (
              <div className="rounded-lg border border-light-warning bg-light-warning-container/20 dark:bg-dark-warning-container/20 p-gutter-sm flex flex-col gap-2">
                <p className="font-label text-label-md flex items-center gap-1.5 text-light-on-warning-container dark:text-dark-on-warning-container">
                  <AlertTriangle className="w-4 h-4 text-light-warning shrink-0" />
                  <span>
                    La reunión de destino ya tiene {preview.existingRequirementsCount} función(es) y{' '}
                    {preview.existingOccupiedSlotsCount} asignación(es). No se sobrescribirán ni duplicarán.
                  </span>
                </p>
                <div className="flex flex-col sm:flex-row gap-2 text-label-sm">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="copy-merge-strategy"
                      checked={mergeStrategy === 'fill_missing'}
                      onChange={() => setMergeStrategy('fill_missing')}
                    />
                    <span>Completar únicamente elementos faltantes</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="copy-merge-strategy"
                      checked={mergeStrategy === 'block_if_exists'}
                      onChange={() => setMergeStrategy('block_if_exists')}
                    />
                    <span>Bloquear si ya existe planificación</span>
                  </label>
                </div>
              </div>
            )}

            {/* Resumen previo antes de confirmar */}
            {preview && (
              <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/40 dark:bg-dark-surface/40 p-gutter-sm flex flex-col gap-gutter-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-title text-title-sm">Resumen previo a confirmar</span>
                  {preflightLoading && (
                    <span className="text-label-sm text-light-on-surface-muted inline-flex items-center gap-1">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      Verificando indisponibilidades y conflictos...
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-xs text-center tabular-nums">
                  <div className="rounded border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-2">
                    <span className="font-headline text-headline-sm block">{preview.requirementsToCreate}</span>
                    <span className="text-label-sm text-light-on-surface-muted">Funciones nuevas</span>
                  </div>
                  <div className="rounded border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-2">
                    <span className="font-headline text-headline-sm block">{preview.slotsToCreate}</span>
                    <span className="text-label-sm text-light-on-surface-muted">Cupos nuevos</span>
                  </div>
                  <div className="rounded border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-2">
                    <span className="font-headline text-headline-sm block text-light-success dark:text-dark-success">
                      {mode === 'structure_and_servers' ? preview.serversEligibleCount : 0}
                    </span>
                    <span className="text-label-sm text-light-on-surface-muted">Servidores a copiar</span>
                  </div>
                  <div className="rounded border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-2">
                    <span className="font-headline text-headline-sm block text-light-warning">
                      {preview.serversBlockedCount + preview.sourceVacantSlotsCount}
                    </span>
                    <span className="text-label-sm text-light-on-surface-muted">Vacantes / omitidos</span>
                  </div>
                </div>

                {preview.filteredInactiveSourceAssignments > 0 && (
                  <p className="text-label-sm text-light-on-surface-muted">
                    Se excluyen {preview.filteredInactiveSourceAssignments} asignación(es) rechazada(s) o cancelada(s) del origen.
                  </p>
                )}

                {preview.blockedReason && (
                  <div className="rounded border border-light-error bg-light-error-container/25 px-gutter-sm py-1.5 text-label-md text-light-on-error-container dark:text-dark-on-error-container">
                    {preview.blockedReason}
                  </div>
                )}

                {preview.continuityCount > 0 && (
                  <div
                    role="status"
                    className="rounded border border-light-primary/40 bg-light-primary-container/20 dark:bg-dark-primary-container/20 px-gutter-sm py-1.5 text-label-sm flex items-start gap-1.5 text-light-on-surface dark:text-dark-on-surface"
                  >
                    <Info className="w-4 h-4 text-light-primary shrink-0 mt-0.5" />
                    <span>
                      {SERVICE_CONTINUITY_NOTICE} ({preview.continuityCount} cupo
                      {preview.continuityCount === 1 ? '' : 's'} con continuidad permitida).
                    </span>
                  </div>
                )}

                <div className="max-h-44 overflow-y-auto divide-y divide-light-outline dark:divide-dark-outline rounded border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface">
                  {preview.requirements.map((item) => {
                    const customArr =
                      item.hasCustomTimes && item.copiedTimes.arrivalAtIso
                        ? utcIsoToLocalSantiago(item.copiedTimes.arrivalAtIso).timeLocal
                        : null;
                    const conflictDetails = item.slots.filter(
                      (s) => s.status === 'skip_ineligible' && s.message
                    );
                    return (
                      <div key={item.sourceRequirement.id} className="px-gutter-sm py-1.5 flex flex-col gap-0.5 text-label-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-light-on-surface dark:text-dark-on-surface">
                            {item.roleName}
                            {item.teamName ? ` · ${item.teamName}` : ''} ({item.sourceRequirement.required_count} cupo
                            {item.sourceRequirement.required_count > 1 ? 's' : ''})
                          </span>
                          <span className="text-light-on-surface-muted">
                            {item.action === 'create' ? 'Crear en borrador' : 'Preservar existente'}
                            {customArr ? ` · Lleg. ${customArr}` : ''}
                          </span>
                        </div>
                        {mode === 'structure_and_servers' && (
                          <>
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {item.slots.map((slot) => {
                                const tone =
                                  slot.status === 'copy_server'
                                    ? 'text-light-success dark:text-dark-success'
                                    : slot.status === 'skip_ineligible' || slot.status === 'skip_duplicate'
                                    ? 'text-light-error'
                                    : 'text-light-on-surface-muted';
                                return (
                                  <span
                                    key={`${item.sourceRequirement.id}-s-${slot.slotNumber}`}
                                    title={slot.continuityNotice ?? slot.message ?? ''}
                                    className={`px-1.5 py-0.5 rounded border border-light-outline dark:border-dark-outline ${tone}`}
                                  >
                                    #{slot.slotNumber}{' '}
                                    {slot.status === 'copy_server'
                                      ? `${slot.sourceUserName}${slot.continuityNotice ? ' · Continuidad' : ''}`
                                      : slot.status === 'preserve_occupied'
                                      ? `Conserva: ${slot.sourceUserName}`
                                      : slot.status === 'skip_ineligible' || slot.status === 'skip_duplicate'
                                      ? `${slot.sourceUserName ?? 'Omitido'} (${slot.reason === 'unavailable' ? 'Indisponible' : slot.reason === 'schedule_conflict' ? 'Conflicto' : 'No elegible'})`
                                      : 'Vacante'}
                                  </span>
                                );
                              })}
                            </div>
                            {conflictDetails.map((slot) => (
                              <p
                                key={`${item.sourceRequirement.id}-msg-${slot.slotNumber}`}
                                className="text-label-sm text-light-error/90 pl-1"
                              >
                                #{slot.slotNumber} {slot.sourceUserName}: {interfaceMessage(slot.message ?? '')}
                              </p>
                            ))}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>

                <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  La validación definitiva de disponibilidad, conflictos (incluyendo llegada/preparación) y membresías se ejecutará al confirmar. La copia quedará siempre en <strong>borrador</strong>, sin publicar ni enviar correos.
                </p>
              </div>
            )}

            {/* Botones */}
            <div className="flex justify-end gap-gutter-sm pt-gutter-xs">
              <button
                type="button"
                disabled={running}
                onClick={onClose}
                className="px-gutter-md py-gutter-sm rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md disabled:opacity-40"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={running || preflightLoading || !preview?.canExecute || !canManage}
                onClick={() => void handleExecute()}
                className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-40"
              >
                <Copy className="w-4 h-4" />
                <span>{running ? 'Copiando planificación...' : 'Confirmar y copiar'}</span>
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
  areaLabel?: string;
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

  const wasOpen = useRef(false);
  useEffect(() => {
    const opening = open && !wasOpen.current;
    wasOpen.current = open;
    if (!open) return;
    if (opening) setPublishError(null);
    const validIds = new Set(draftCandidates.map((c) => c.draftRevision.id));
    // A refresh may retire a draft but must never reselect an unchecked area.
    setSelectedRevisionIds((prev) => {
      const filtered = (opening ? initialSelectedRevisionIds : prev).filter((id) => validIds.has(id));
      return !opening && filtered.length === prev.length ? prev : filtered;
    });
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
          : 'No se pudo publicar la planificación.'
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
            <span>{interfaceMessage(publishError)}</span>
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
                          {cand.event.name} · {cand.areaLabel ?? 'Sin subárea'}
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
