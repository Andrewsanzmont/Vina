import { MAIN_ORGANIZATION_ID } from '../../lib/env';
import { getSupabaseClient } from '../../lib/supabaseClient';
import type {
  PlanningStatus,
  SupabaseAssignmentStatus,
  SupabaseAssignmentWarningsResult,
  SupabaseAvailableServerRow,
  SupabaseEventMinistryRow,
  SupabaseEventRequirementRow,
  SupabaseEventRow,
  SupabasePlanningRevisionRow,
  SupabaseProfileRow,
  SupabasePublicAssignmentRow,
  SupabasePublicationBatchRow,
  UUID,
} from '../../types/domain';
import { localSantiagoToUtcIso, utcIsoToLocalSantiago } from '../../utils/datetime';
import {
  EVENT_MINISTRY_SELECT_COLUMNS,
  fetchAllPagedRows,
  EVENT_SELECT_COLUMNS,
  PLANNING_REVISION_SELECT_COLUMNS,
  PUBLIC_ASSIGNMENT_SELECT_COLUMNS,
} from './supabaseEventsService';

export const EVENT_REQUIREMENT_SELECT_COLUMNS =
  'id, planning_revision_id, event_id, ministry_id, service_role_id, team_id, required_count, arrival_at, starts_at, ends_at, instructions, created_at, updated_at';

// Re-exportación explícita de proyección segura sin `notes` ni `select('*')`
export const ASSIGNMENT_SAFE_SELECT_COLUMNS = PUBLIC_ASSIGNMENT_SELECT_COLUMNS;

export const PUBLICATION_BATCH_SELECT_COLUMNS =
  'id, organization_id, ministry_id, period_start, period_end, published_by, published_at, status';

export interface SupabasePlanningBundle {
  ministryId: UUID;
  events: SupabaseEventRow[];
  eventMinistries: SupabaseEventMinistryRow[];
  revisions: SupabasePlanningRevisionRow[];
  requirements: SupabaseEventRequirementRow[];
  assignments: SupabasePublicAssignmentRow[];
  publicationBatches: SupabasePublicationBatchRow[];
  profilesById: Record<UUID, SupabaseProfileRow>;
}

export function isOccupyingAssignmentStatus(status: SupabaseAssignmentStatus): boolean {
  return status === 'pending' || status === 'confirmed' || status === 'replacement_requested';
}

export function derivePlanningStatus(
  draftRevision: SupabasePlanningRevisionRow | null | undefined,
  publishedRevision: SupabasePlanningRevisionRow | null | undefined
): PlanningStatus {
  const hasDraft = Boolean(draftRevision && draftRevision.status === 'draft');
  const hasPublished = Boolean(publishedRevision && publishedRevision.status === 'published');
  if (hasDraft && hasPublished) return 'draft_with_pending_changes';
  if (hasPublished) return 'published';
  if (hasDraft) return 'draft';
  return 'unplanned';
}

export const SERVICE_CONTINUITY_WARNING_CODE = 'service_continuity';
export const SERVICE_CONTINUITY_NOTICE =
  'Continuidad de servicio: el servidor ya participa en la reunión anterior.';

export function formatAssignmentWarningLabel(code: string): string {
  switch (code) {
    case 'monthly_overload':
      return 'Sobrecarga mensual de turnos';
    case 'consecutive_weeks':
      return 'Semanas consecutivas de servicio';
    case 'multiple_meetings':
      return 'Múltiples reuniones en el mismo día';
    case SERVICE_CONTINUITY_WARNING_CODE:
      return SERVICE_CONTINUITY_NOTICE;
    default:
      return code;
  }
}

export function formatAssignmentStatusLabel(status: SupabaseAssignmentStatus): string {
  switch (status) {
    case 'confirmed':
      return 'Confirmado';
    case 'pending':
      return 'Pendiente';
    case 'rejected':
      return 'Rechazado';
    case 'replacement_requested':
      return 'Reemplazo solicitado';
    case 'cancelled':
      return 'Cancelado';
  }
}

export function translateSupabasePlanningError(rawMessage: string): string {
  const lower = rawMessage.toLowerCase();
  if (
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('timeout') ||
    lower.includes('aborted')
  ) {
    return 'No se pudo conectar con Supabase. Verifica tu conexión a internet e intenta nuevamente.';
  }
  if (
    lower.includes('permission denied') ||
    lower.includes('row-level security') ||
    lower.includes('not authorized') ||
    lower.includes('unauthorized') ||
    lower.includes('forbidden') ||
    lower.includes('42501')
  ) {
    return 'No tienes permisos suficientes en Supabase para realizar esta acción de planificación.';
  }
  if (
    (lower.includes('asignac') || lower.includes('assignment') || lower.includes('slot')) &&
    (lower.includes('ocupad') ||
      lower.includes('exist') ||
      lower.includes('reduc') ||
      lower.includes('retir') ||
      lower.includes('remove') ||
      lower.includes('afect'))
  ) {
    return `${rawMessage} Retira primero las asignaciones afectadas en el borrador antes de modificar este requerimiento.`;
  }
  if (lower.includes('required_count') || (lower.includes('100') && lower.includes('cupo'))) {
    return 'La cantidad de cupos debe estar entre 1 y 100.';
  }
  if (lower.includes('draft') && (lower.includes('not found') || lower.includes('no encontrad'))) {
    return 'El borrador de planificación no existe o ya no está vigente.';
  }
  if (lower.includes('published') && (lower.includes('cannot') || lower.includes('no se puede'))) {
    return 'No se puede modificar directamente una planificación publicada. Crea o abre un borrador primero.';
  }
  return rawMessage;
}

export function buildCreatePlanningDraftRpcParams(input: {
  eventId: UUID;
  ministryId: UUID;
}) {
  return {
    p_event_id: input.eventId,
    p_ministry_id: input.ministryId,
  };
}

export function buildCreateAreaPlanningDraftRpcParams(input: {
  eventId: UUID;
  ministryId: UUID;
  areaId: UUID | null;
}) {
  return {
    p_event_id: input.eventId,
    p_ministry_id: input.ministryId,
    p_area_id: input.areaId,
  };
}

export function buildSaveEventRequirementRpcParams(input: {
  revisionId: UUID;
  roleId: UUID;
  requiredCount: number;
  teamId?: UUID | null;
  requirementId?: UUID | null;
  arrivalAtIso?: string | null;
  startsAtIso?: string | null;
  endsAtIso?: string | null;
  instructions?: string | null;
}) {
  return {
    p_revision_id: input.revisionId,
    p_role_id: input.roleId,
    p_required_count: Math.trunc(input.requiredCount),
    p_team_id: input.teamId ?? null,
    p_requirement_id: input.requirementId ?? null,
    p_arrival_at: input.arrivalAtIso ?? null,
    p_starts_at: input.startsAtIso ?? null,
    p_ends_at: input.endsAtIso ?? null,
    p_instructions: input.instructions?.trim() ? input.instructions.trim() : null,
  };
}

export function buildGetAvailableServersRpcParams(input: {
  requirementId: UUID;
  slotNumber: number;
}) {
  return {
    p_requirement_id: input.requirementId,
    p_slot_number: Math.trunc(input.slotNumber),
  };
}

export function buildGetAssignmentWarningsRpcParams(input: {
  requirementId: UUID;
  userId: UUID;
}) {
  return {
    p_requirement_id: input.requirementId,
    p_user_id: input.userId,
  };
}

export function buildAssignServerRpcParams(input: {
  requirementId: UUID;
  userId: UUID;
  slotNumber: number;
}) {
  return {
    p_requirement_id: input.requirementId,
    p_user_id: input.userId,
    p_slot_number: Math.trunc(input.slotNumber),
  };
}

export function buildRemoveAssignmentRpcParams(input: { assignmentId: UUID }) {
  return {
    p_assignment_id: input.assignmentId,
  };
}

export function buildDiscardPlanningDraftRpcParams(input: { revisionId: UUID }) {
  return {
    p_revision_id: input.revisionId,
  };
}

export function buildPublishPlanningRpcParams(input: {
  ministryId: UUID;
  revisionIds: UUID[];
}) {
  return {
    p_ministry_id: input.ministryId,
    p_revision_ids: Array.from(new Set(input.revisionIds)),
  };
}

export interface PublishPreviewMeetingItem {
  eventId: UUID;
  revisionId: UUID;
  eventName: string;
  dateLocal: string;
  startTimeLocal: string;
  endTimeLocal: string;
  totalSlots: number;
  coveredSlots: number;
  vacantSlots: number;
}

export interface PublishPreviewSummary {
  ministryId: UUID;
  ministryName: string;
  periodLabel: string;
  meetings: PublishPreviewMeetingItem[];
  revisionIds: UUID[];
  totalSlots: number;
  coveredSlots: number;
  vacantSlots: number;
  uniqueServersCount: number;
  uniqueServerIds: UUID[];
}

export function computePublishPreviewSummary(input: {
  ministryId: UUID;
  ministryName: string;
  periodLabel: string;
  items: Array<{
    event: SupabaseEventRow;
    draftRevision: SupabasePlanningRevisionRow;
    requirements: SupabaseEventRequirementRow[];
    assignments: SupabasePublicAssignmentRow[];
  }>;
}): PublishPreviewSummary {
  let totalSlots = 0;
  let coveredSlots = 0;
  const uniqueServers = new Set<UUID>();
  const meetings: PublishPreviewMeetingItem[] = [];

  for (const item of input.items) {
    const startLocal = utcIsoToLocalSantiago(item.event.starts_at);
    const endLocal = utcIsoToLocalSantiago(item.event.ends_at);
    const revReqs = item.requirements.filter(
      (r) => r.planning_revision_id === item.draftRevision.id
    );
    const revAssignments = item.assignments.filter(
      (a) =>
        a.planning_revision_id === item.draftRevision.id &&
        a.user_id !== null &&
        isOccupyingAssignmentStatus(a.status)
    );

    const meetingSlots = revReqs.reduce((acc, r) => acc + Math.max(0, r.required_count), 0);
    let meetingCovered = 0;

    for (const req of revReqs) {
      const seenSlots = new Set<number>();
      for (const a of revAssignments) {
        if (
          a.event_requirement_id === req.id &&
          a.slot_number >= 1 &&
          a.slot_number <= req.required_count &&
          !seenSlots.has(a.slot_number) &&
          a.user_id
        ) {
          seenSlots.add(a.slot_number);
          meetingCovered += 1;
          uniqueServers.add(a.user_id);
        }
      }
    }

    // Fallback si existiera alguna asignación sin event_requirement_id vinculada directamente por rol
    if (revReqs.length === 0 && revAssignments.length > 0) {
      for (const a of revAssignments) {
        if (a.user_id) {
          meetingCovered += 1;
          uniqueServers.add(a.user_id);
        }
      }
    }

    const meetingVacant = Math.max(0, meetingSlots - meetingCovered);
    totalSlots += meetingSlots;
    coveredSlots += meetingCovered;

    meetings.push({
      eventId: item.event.id,
      revisionId: item.draftRevision.id,
      eventName: item.event.name,
      dateLocal: startLocal.dateLocal,
      startTimeLocal: startLocal.timeLocal,
      endTimeLocal: endLocal.timeLocal,
      totalSlots: meetingSlots,
      coveredSlots: meetingCovered,
      vacantSlots: meetingVacant,
    });
  }

  return {
    ministryId: input.ministryId,
    ministryName: input.ministryName,
    periodLabel: input.periodLabel,
    meetings,
    revisionIds: input.items.map((i) => i.draftRevision.id),
    totalSlots,
    coveredSlots,
    vacantSlots: Math.max(0, totalSlots - coveredSlots),
    uniqueServersCount: uniqueServers.size,
    uniqueServerIds: Array.from(uniqueServers),
  };
}

export function computeCopiedRequirementTimes(
  sourceReq: Pick<SupabaseEventRequirementRow, 'arrival_at' | 'starts_at' | 'ends_at'>,
  targetEventDateLocal: string
): {
  arrivalAtIso: string | null;
  startsAtIso: string | null;
  endsAtIso: string | null;
} {
  const projectTime = (iso: string | null): string | null => {
    if (!iso) return null;
    const local = utcIsoToLocalSantiago(iso);
    return localSantiagoToUtcIso(targetEventDateLocal, local.timeLocal);
  };

  return {
    arrivalAtIso: projectTime(sourceReq.arrival_at),
    startsAtIso: projectTime(sourceReq.starts_at),
    endsAtIso: projectTime(sourceReq.ends_at),
  };
}

async function fetchChunkedRequirements(revisionIds: UUID[]): Promise<SupabaseEventRequirementRow[]> {
  if (revisionIds.length === 0) return [];
  const client = getSupabaseClient();
  const chunks: UUID[][] = [];
  for (let i = 0; i < revisionIds.length; i += 100) {
    chunks.push(revisionIds.slice(i, i + 100));
  }

  const results = await Promise.all(
    chunks.map((chunk) =>
      fetchAllPagedRows<SupabaseEventRequirementRow>(async (from, to) => {
        const { data, error } = await client
          .from('event_requirements')
          .select(EVENT_REQUIREMENT_SELECT_COLUMNS)
          .in('planning_revision_id', chunk)
          .order('created_at', { ascending: true })
          .order('id')
          .range(from, to);

        if (error) {
          throw new Error(translateSupabasePlanningError(error.message));
        }
        return { data: data as SupabaseEventRequirementRow[] | null, error };
      })
    )
  );

  return results.flat();
}

async function fetchChunkedAssignments(revisionIds: UUID[]): Promise<SupabasePublicAssignmentRow[]> {
  if (revisionIds.length === 0) return [];
  const client = getSupabaseClient();
  const chunks: UUID[][] = [];
  for (let i = 0; i < revisionIds.length; i += 100) {
    chunks.push(revisionIds.slice(i, i + 100));
  }

  const results = await Promise.all(
    chunks.map((chunk) =>
      fetchAllPagedRows<SupabasePublicAssignmentRow>(async (from, to) => {
        const { data, error } = await client
          .from('assignments')
          .select(ASSIGNMENT_SAFE_SELECT_COLUMNS)
          .in('planning_revision_id', chunk)
          .order('slot_number', { ascending: true })
          .order('id')
          .range(from, to);

        if (error) {
          throw new Error(translateSupabasePlanningError(error.message));
        }
        return { data: data as SupabasePublicAssignmentRow[] | null, error };
      })
    )
  );

  return results.flat();
}

export async function fetchSupabasePlanningBundle(params: {
  organizationId?: UUID;
  ministryId: UUID;
}): Promise<SupabasePlanningBundle> {
  const organizationId = params.organizationId ?? MAIN_ORGANIZATION_ID;
  const ministryId = params.ministryId;

  if (!ministryId) {
    return {
      ministryId: '',
      events: [],
      eventMinistries: [],
      revisions: [],
      requirements: [],
      assignments: [],
      publicationBatches: [],
      profilesById: {},
    };
  }

  const client = getSupabaseClient();

  const [eventMinistries, revisions, batchesRes] = await Promise.all([
    fetchAllPagedRows<SupabaseEventMinistryRow>(async (from, to) => {
      const { data, error } = await client
        .from('event_ministries')
        .select(EVENT_MINISTRY_SELECT_COLUMNS)
        .eq('organization_id', organizationId)
        .eq('ministry_id', ministryId)
        .eq('status', 'active')
        .order('id')
        .range(from, to);
      if (error) throw new Error(translateSupabasePlanningError(error.message));
      return { data: data as SupabaseEventMinistryRow[] | null, error };
    }),
    fetchAllPagedRows<SupabasePlanningRevisionRow>(async (from, to) => {
      const { data, error } = await client
        .from('planning_revisions')
        .select(PLANNING_REVISION_SELECT_COLUMNS)
        .eq('organization_id', organizationId)
        .eq('ministry_id', ministryId)
        .in('status', ['draft', 'published'])
        .order('id')
        .range(from, to);
      if (error) throw new Error(translateSupabasePlanningError(error.message));
      return { data: data as SupabasePlanningRevisionRow[] | null, error };
    }),
    client
      .from('publication_batches')
      .select(PUBLICATION_BATCH_SELECT_COLUMNS)
      .eq('organization_id', organizationId)
      .eq('ministry_id', ministryId)
      .order('published_at', { ascending: false })
      .limit(20),
  ]);

  if (batchesRes.error) {
    throw new Error(translateSupabasePlanningError(batchesRes.error.message));
  }

  const publicationBatches = (batchesRes.data ?? []) as SupabasePublicationBatchRow[];

  const participatingEventIds = Array.from(new Set(eventMinistries.map((em) => em.event_id)));
  const events: SupabaseEventRow[] = [];

  if (participatingEventIds.length > 0) {
    const chunks: UUID[][] = [];
    for (let i = 0; i < participatingEventIds.length; i += 100) {
      chunks.push(participatingEventIds.slice(i, i + 100));
    }
    const eventResponses = await Promise.all(
      chunks.map(async (chunk) => {
        const { data, error } = await client
          .from('events')
          .select(EVENT_SELECT_COLUMNS)
          .eq('organization_id', organizationId)
          .eq('status', 'scheduled')
          .in('id', chunk);

        if (error) {
          throw new Error(translateSupabasePlanningError(error.message));
        }
        return (data ?? []) as SupabaseEventRow[];
      })
    );
    events.push(...eventResponses.flat().sort((a, b) => a.starts_at.localeCompare(b.starts_at)));
  }

  const revisionIds = revisions.map((r) => r.id);
  const [requirements, assignments] = await Promise.all([
    fetchChunkedRequirements(revisionIds),
    fetchChunkedAssignments(revisionIds),
  ]);

  const profileIds = Array.from(
    new Set(
      [
        ...assignments.map((a) => a.user_id),
        ...revisions.map((r) => r.published_by),
        ...revisions.map((r) => r.created_by),
      ].filter((id): id is UUID => Boolean(id))
    )
  );

  const profilesById: Record<UUID, SupabaseProfileRow> = {};
  if (profileIds.length > 0) {
    const chunks: UUID[][] = [];
    for (let i = 0; i < profileIds.length; i += 100) {
      chunks.push(profileIds.slice(i, i + 100));
    }
    const profileResponses = await Promise.all(
      chunks.map(async (chunk) => {
        const { data, error } = await client
          .from('profiles')
          .select('id, full_name, avatar_url, created_at, updated_at')
          .in('id', chunk);
        if (error) {
          throw new Error(translateSupabasePlanningError(error.message));
        }
        return (data ?? []) as SupabaseProfileRow[];
      })
    );
    for (const p of profileResponses.flat()) {
      profilesById[p.id] = p;
    }
  }

  return {
    ministryId,
    events,
    eventMinistries,
    revisions,
    requirements,
    assignments,
    publicationBatches,
    profilesById,
  };
}

export async function createPlanningDraftViaRpc(input: {
  eventId: UUID;
  ministryId: UUID;
  areaId?: UUID | null;
}): Promise<UUID> {
  const client = getSupabaseClient();
  const { data, error } =
    input.areaId !== undefined
      ? await client.rpc(
          'vc_create_area_planning_draft',
          buildCreateAreaPlanningDraftRpcParams({
            eventId: input.eventId,
            ministryId: input.ministryId,
            areaId: input.areaId,
          })
        )
      : await client.rpc(
          'vc_create_planning_draft',
          buildCreatePlanningDraftRpcParams(input)
        );
  if (error) {
    throw new Error(translateSupabasePlanningError(error.message));
  }
  return data as UUID;
}

export async function saveEventRequirementViaRpc(
  input: Parameters<typeof buildSaveEventRequirementRpcParams>[0]
): Promise<UUID> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc(
    'vc_save_event_requirement',
    buildSaveEventRequirementRpcParams(input)
  );
  if (error) {
    throw new Error(translateSupabasePlanningError(error.message));
  }
  return data as UUID;
}

export async function getAvailableServersViaRpc(input: {
  requirementId: UUID;
  slotNumber: number;
}): Promise<SupabaseAvailableServerRow[]> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc(
    'vc_get_available_servers',
    buildGetAvailableServersRpcParams(input)
  );
  if (error) {
    throw new Error(translateSupabasePlanningError(error.message));
  }
  return ((data ?? []) as SupabaseAvailableServerRow[]).sort((a, b) =>
    a.full_name.localeCompare(b.full_name, 'es')
  );
}

export async function getAssignmentWarningsViaRpc(input: {
  requirementId: UUID;
  userId: UUID;
}): Promise<SupabaseAssignmentWarningsResult> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc(
    'vc_get_assignment_warnings',
    buildGetAssignmentWarningsRpcParams(input)
  );
  if (error) {
    throw new Error(translateSupabasePlanningError(error.message));
  }
  const raw = Array.isArray(data) ? data[0] : data;
  return {
    user_id: raw?.user_id ?? input.userId,
    event_id: raw?.event_id ?? '',
    monthly_turns: Number(raw?.monthly_turns ?? 0),
    consecutive_weeks: Number(raw?.consecutive_weeks ?? 0),
    same_day_meetings: Number(raw?.same_day_meetings ?? 0),
    warnings: Array.isArray(raw?.warnings) ? raw.warnings : [],
  };
}

export async function assignServerViaRpc(input: {
  requirementId: UUID;
  userId: UUID;
  slotNumber: number;
}): Promise<UUID> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc(
    'vc_assign_server',
    buildAssignServerRpcParams(input)
  );
  if (error) {
    throw new Error(translateSupabasePlanningError(error.message));
  }
  return data as UUID;
}

export async function removeAssignmentViaRpc(input: { assignmentId: UUID }): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc(
    'vc_remove_assignment',
    buildRemoveAssignmentRpcParams(input)
  );
  if (error) {
    throw new Error(translateSupabasePlanningError(error.message));
  }
}

export async function discardPlanningDraftViaRpc(input: { revisionId: UUID }): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc(
    'vc_discard_planning_draft',
    buildDiscardPlanningDraftRpcParams(input)
  );
  if (error) {
    throw new Error(translateSupabasePlanningError(error.message));
  }
}

export async function publishPlanningViaRpc(input: {
  ministryId: UUID;
  revisionIds: UUID[];
}): Promise<UUID> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc(
    'vc_publish_planning',
    buildPublishPlanningRpcParams(input)
  );
  if (error) {
    throw new Error(translateSupabasePlanningError(error.message));
  }
  return data as UUID;
}

// ============================================================
// Mejora Marcha Blanca — Copiar Planificación entre Reuniones
// ============================================================

export type CopyPlanningMode = 'structure_only' | 'structure_and_servers';
export type CopyPlanningTimeStrategy = 'relative_offset' | 'inherit_target';
export type CopyPlanningMergeStrategy = 'fill_missing' | 'block_if_exists';

export type CopyPlanningServerSkipReason =
  | 'vacant_in_source'
  | 'structure_only'
  | 'slot_occupied_in_target'
  | 'already_assigned_same_role'
  | 'inactive_user'
  | 'inactive_ministry_membership'
  | 'role_not_enabled'
  | 'not_in_team'
  | 'unavailable'
  | 'schedule_conflict'
  | 'backend_rejected';

export interface CopyPlanningEligibilityContext {
  activeUserIds?: Set<UUID>;
  ministryMemberIds?: Set<UUID>;
  /** Claves `${userId}::${serviceRoleId}` */
  enabledRoleKeys?: Set<string>;
  /** Claves `${userId}::${teamId}` */
  teamMemberKeys?: Set<string>;
  /** Indisponibilidades activas por usuario (UTC ISO). Undefined si RLS no permitió leerlas. */
  unavailableRangesByUserId?: Record<
    UUID,
    Array<{ starts_at: string; ends_at: string; is_recurring?: boolean }>
  >;
  /** Turnos ocupados por usuario en otras reuniones/ministerios (para detectar solapes reales con llegada y continuidad de servicio). */
  activeAssignmentsByUserId?: Record<
    UUID,
    Array<{
      organization_id?: UUID;
      event_id: UUID;
      event_name?: string;
      event_starts_at?: string;
      ministry_id: UUID;
      service_role_id: UUID;
      arrival_at: string | null;
      starts_at: string;
      ends_at: string;
      revision_status?: 'draft' | 'published';
    }>
  >;
  /** Pares compatibles `${roleA}::${roleB}` (simétricos). */
  compatibleRolePairs?: Set<string>;
}

export type ActiveAssignmentConflictCandidate = NonNullable<
  CopyPlanningEligibilityContext['activeAssignmentsByUserId']
>[UUID][number];

export interface CopyPlanningSkippedSlotDetail {
  roleId: UUID;
  roleName: string;
  teamId: UUID | null;
  slotNumber: number;
  userId: UUID | null;
  userName: string | null;
  reason: CopyPlanningServerSkipReason;
  message: string;
}

export interface CopyPlanningWarningDetail {
  roleId: UUID;
  roleName: string;
  slotNumber: number;
  userId: UUID;
  userName: string;
  warnings: string[];
  sameDayMeetings: number;
}

export interface CopyPlanningPreviewRequirement {
  sourceRequirement: SupabaseEventRequirementRow;
  roleName: string;
  teamName: string | null;
  action: 'create' | 'preserve_existing';
  targetRequirementId: UUID | null;
  targetRequiredCount: number;
  copiedTimes: {
    arrivalAtIso: string | null;
    startsAtIso: string | null;
    endsAtIso: string | null;
  };
  hasCustomTimes: boolean;
  slots: Array<{
    slotNumber: number;
    sourceUserId: UUID | null;
    sourceUserName: string | null;
    status: 'copy_server' | 'vacant_in_source' | 'structure_only' | 'preserve_occupied' | 'skip_ineligible' | 'skip_duplicate' | 'skip_exceeds_target_count';
    reason?: CopyPlanningServerSkipReason;
    message?: string;
    continuityNotice?: string;
  }>;
}

export interface CopyPlanningPreview {
  canExecute: boolean;
  blockedReason: string | null;
  targetHasExistingPlanning: boolean;
  targetHasDraft: boolean;
  targetHasPublished: boolean;
  existingRequirementsCount: number;
  existingOccupiedSlotsCount: number;
  requirementsToCreate: number;
  requirementsToPreserve: number;
  slotsToCreate: number;
  serversEligibleCount: number;
  serversBlockedCount: number;
  continuityCount: number;
  sourceVacantSlotsCount: number;
  preservedOccupiedSlotsCount: number;
  filteredInactiveSourceAssignments: number;
  requirements: CopyPlanningPreviewRequirement[];
}

export interface CopyPlanningExecutionResult {
  sourceEventId: UUID;
  sourceRevisionId: UUID;
  targetEventId: UUID;
  targetDraftRevisionId: UUID;
  mode: CopyPlanningMode;
  functionsCopied: number;
  functionsPreserved: number;
  slotsCreated: number;
  serversAssigned: number;
  preservedAssignments: number;
  sourceVacantSlots: number;
  pendingSlots: number;
  warnings: CopyPlanningWarningDetail[];
  skippedDetails: CopyPlanningSkippedSlotDetail[];
}

export type CopyPlanningOutcomeKind = 'completed' | 'partial' | 'no_changes';

export interface CopyPlanningOutcomeSummary {
  kind: CopyPlanningOutcomeKind;
  title: string;
}

export function classifyCopyPlanningOutcome(
  result: Pick<
    CopyPlanningExecutionResult,
    'mode' | 'functionsCopied' | 'serversAssigned' | 'pendingSlots' | 'sourceVacantSlots' | 'skippedDetails'
  >
): CopyPlanningOutcomeSummary {
  if (result.functionsCopied === 0 && result.serversAssigned === 0 && result.pendingSlots === 0) {
    return {
      kind: 'no_changes',
      title: 'Sin cambios realizados.',
    };
  }
  if (result.functionsCopied === 0 && result.serversAssigned === 0 && result.pendingSlots > 0) {
    return {
      kind: 'partial',
      title: 'Copia parcial.',
    };
  }
  if (result.pendingSlots > 0 || result.skippedDetails.length > 0) {
    return {
      kind: 'partial',
      title: 'Copia parcial.',
    };
  }
  return {
    kind: 'completed',
    title: 'Copia completada.',
  };
}

export interface CopyPlanningRpcParams {
  p_source_event_id: UUID;
  p_source_revision_id: UUID;
  p_target_event_id: UUID;
  p_ministry_id: UUID;
  p_mode: CopyPlanningMode;
  p_include_instructions: boolean;
  p_time_strategy: CopyPlanningTimeStrategy;
  p_merge_strategy: CopyPlanningMergeStrategy;
}

export function buildCopyPlanningRpcParams(input: {
  sourceEventId: UUID;
  sourceRevisionId: UUID;
  targetEventId: UUID;
  ministryId: UUID;
  mode: CopyPlanningMode;
  includeInstructions: boolean;
  timeStrategy: CopyPlanningTimeStrategy;
  mergeStrategy: CopyPlanningMergeStrategy;
}): CopyPlanningRpcParams {
  return {
    p_source_event_id: input.sourceEventId,
    p_source_revision_id: input.sourceRevisionId,
    p_target_event_id: input.targetEventId,
    p_ministry_id: input.ministryId,
    p_mode: input.mode,
    p_include_instructions: Boolean(input.includeInstructions),
    p_time_strategy: input.timeStrategy,
    p_merge_strategy: input.mergeStrategy,
  };
}

export function translateCopySkipReason(reason: CopyPlanningServerSkipReason): string {
  switch (reason) {
    case 'vacant_in_source':
      return 'Vacante en la reunión de origen';
    case 'structure_only':
      return 'Copia configurada solo con estructura';
    case 'slot_occupied_in_target':
      return 'Cupo ya ocupado en el borrador de destino';
    case 'already_assigned_same_role':
      return 'El servidor ya está asignado en esta misma función';
    case 'inactive_user':
      return 'Usuario inactivo o sin membresía organizacional vigente';
    case 'inactive_ministry_membership':
      return 'No tiene membresía activa en el ministerio';
    case 'role_not_enabled':
      return 'No está habilitado para esta función';
    case 'not_in_team':
      return 'No pertenece al equipo requerido';
    case 'unavailable':
      return 'Indisponibilidad registrada para ese horario';
    case 'schedule_conflict':
      return 'Conflicto horario con otro turno (incluyendo llegada/preparación)';
    case 'backend_rejected':
      return 'No elegible según validación del servidor';
  }
}

export function getRequirementMatchKey(req: Pick<SupabaseEventRequirementRow, 'service_role_id' | 'team_id'>): string {
  return `${req.service_role_id}::${req.team_id ?? 'none'}`;
}

function isCompatibleRolePair(
  roleA: UUID,
  roleB: UUID,
  compatibleRolePairs?: Set<string>
): boolean {
  if (!compatibleRolePairs) return false;
  return (
    compatibleRolePairs.has(`${roleA}::${roleB}`) ||
    compatibleRolePairs.has(`${roleB}::${roleA}`)
  );
}

/**
 * Calcula los horarios personalizados de un requerimiento copiado hacia otra reunión.
 * - `inherit_target`: devuelve nulls para que el backend herede los horarios de destino.
 * - `relative_offset`: conserva la diferencia relativa en minutos respecto del `starts_at`
 *   del evento de origen, proyectada en zona horaria America/Santiago (DST-safe).
 *   Ejemplo: Origen 09:30 con llegada 08:30 (-60 min) -> Destino 12:00 produce llegada 11:00.
 */
export function computeRelativeCopiedRequirementTimes(
  sourceReq: Pick<SupabaseEventRequirementRow, 'arrival_at' | 'starts_at' | 'ends_at'>,
  sourceEventStartsAtIso: string,
  targetEventStartsAtIso: string,
  strategy: CopyPlanningTimeStrategy = 'relative_offset'
): {
  arrivalAtIso: string | null;
  startsAtIso: string | null;
  endsAtIso: string | null;
} {
  if (strategy === 'inherit_target') {
    return {
      arrivalAtIso: null,
      startsAtIso: null,
      endsAtIso: null,
    };
  }

  const sourceStartMs = Date.parse(sourceEventStartsAtIso);
  const targetLocal = utcIsoToLocalSantiago(targetEventStartsAtIso);

  const shiftRelative = (sourceTsIso: string | null): string | null => {
    if (!sourceTsIso) return null;
    const sourceTsMs = Date.parse(sourceTsIso);
    if (!Number.isFinite(sourceStartMs) || !Number.isFinite(sourceTsMs)) return null;
    const offsetMinutes = Math.round((sourceTsMs - sourceStartMs) / 60_000);
    // Aplicar aritmética local en America/Santiago para respetar cambios de horario
    const [y, m, d] = targetLocal.dateLocal.split('-').map(Number);
    const [hh, mm] = targetLocal.timeLocal.split(':').map(Number);
    const virtualLocal = new Date(Date.UTC(y, m - 1, d, hh, mm + offsetMinutes, 0));
    const shiftedDate = `${virtualLocal.getUTCFullYear()}-${String(virtualLocal.getUTCMonth() + 1).padStart(2, '0')}-${String(virtualLocal.getUTCDate()).padStart(2, '0')}`;
    const shiftedTime = `${String(virtualLocal.getUTCHours()).padStart(2, '0')}:${String(virtualLocal.getUTCMinutes()).padStart(2, '0')}`;
    return localSantiagoToUtcIso(shiftedDate, shiftedTime);
  };

  return {
    arrivalAtIso: shiftRelative(sourceReq.arrival_at),
    startsAtIso: shiftRelative(sourceReq.starts_at),
    endsAtIso: shiftRelative(sourceReq.ends_at),
  };
}

/**
 * Sugiere automáticamente la reunión de destino más adecuada:
 * 1) La siguiente reunión programada futura del MISMO día (America/Santiago).
 * 2) Si no hay otra ese día, la próxima reunión futura posterior al origen.
 * 3) En último caso, la primera reunión futura distinta al origen.
 */
export function suggestCopyTargetEvent(
  sourceEvent: SupabaseEventRow,
  candidateEvents: SupabaseEventRow[],
  nowIso: string = new Date().toISOString()
): SupabaseEventRow | null {
  const nowMs = Date.parse(nowIso);
  const sourceStartMs = Date.parse(sourceEvent.starts_at);
  const sourceDateLocal = utcIsoToLocalSantiago(sourceEvent.starts_at).dateLocal;

  const eligible = candidateEvents
    .filter((ev) => ev.id !== sourceEvent.id && ev.status === 'scheduled' && Date.parse(ev.starts_at) > nowMs)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));

  if (eligible.length === 0) return null;

  const sameDayLater = eligible.find(
    (ev) =>
      utcIsoToLocalSantiago(ev.starts_at).dateLocal === sourceDateLocal &&
      Date.parse(ev.starts_at) > sourceStartMs
  );
  if (sameDayLater) return sameDayLater;

  const nextAfterSource = eligible.find((ev) => Date.parse(ev.starts_at) > sourceStartMs);
  return nextAfterSource ?? eligible[0];
}

export function formatScheduleConflictMessage(other: {
  event_name?: string;
  arrival_at: string | null;
  starts_at: string;
  ends_at: string;
}): string {
  const startLocal = utcIsoToLocalSantiago(other.starts_at);
  const endLocal = utcIsoToLocalSantiago(other.ends_at);
  const arrivalLocal = other.arrival_at ? utcIsoToLocalSantiago(other.arrival_at) : null;
  const label = other.event_name?.trim() ? `"${other.event_name.trim()}"` : 'otra reunión';
  const showArrival =
    arrivalLocal &&
    (arrivalLocal.dateLocal !== startLocal.dateLocal || arrivalLocal.timeLocal !== startLocal.timeLocal);
  const schedule = showArrival
    ? `llegada ${arrivalLocal.timeLocal} · ${startLocal.timeLocal}–${endLocal.timeLocal}`
    : `${startLocal.timeLocal}–${endLocal.timeLocal}`;
  return `Conflicto horario con ${label} (${schedule}).`;
}

export type ShiftOverlapEvaluation =
  | { kind: 'none' }
  | { kind: 'compatible_role' }
  | {
      kind: 'service_continuity';
      notice: string;
      relatedEventId: UUID;
      relatedEventName: string;
    }
  | {
      kind: 'conflict';
      message: string;
      conflictingEventId: UUID;
      conflictingEventName: string;
    };

/**
 * Evalúa si un turno candidato y otro turno existente tienen conflicto real o
 * califican para la regla de **Continuidad de servicio**:
 *   - Mismo servidor (evaluado por quien invoca con la lista de turnos del usuario)
 *   - Misma organización
 *   - Mismo ministerio
 *   - Misma función
 *   - Reuniones distintas del mismo día en America/Santiago
 *   - El primer servicio termina antes o exactamente cuando comienza el segundo servicio efectivo
 *   - El único traslape corresponde al tiempo de llegada/preparación del segundo servicio
 *   - Sin superposición entre servicios efectivos
 *
 * Simétrico: funciona tanto si la reunión 1 ya existe y se asigna la 2,
 * como si la reunión 2 ya existe y se asigna la 1.
 */
export function evaluateShiftOverlap(params: {
  organizationId: UUID;
  ministryId: UUID;
  targetEventId: UUID;
  targetEventStartsAtIso: string;
  roleId: UUID;
  effectiveArrivalIso: string;
  effectiveStartsIso: string;
  effectiveEndsIso: string;
  other: ActiveAssignmentConflictCandidate;
  compatibleRolePairs?: Set<string>;
}): ShiftOverlapEvaluation {
  const {
    organizationId,
    ministryId,
    targetEventId,
    targetEventStartsAtIso,
    roleId,
    effectiveArrivalIso,
    effectiveStartsIso,
    effectiveEndsIso,
    other,
    compatibleRolePairs,
  } = params;

  // La revisión publicada del mismo evento y ministerio será reemplazada por el borrador
  if (
    other.revision_status === 'published' &&
    other.event_id === targetEventId &&
    other.ministry_id === ministryId
  ) {
    return { kind: 'none' };
  }

  const reqFullStartMs = Date.parse(effectiveArrivalIso);
  const reqServiceStartMs = Date.parse(effectiveStartsIso);
  const reqEndMs = Date.parse(effectiveEndsIso);

  const otherFullStartMs = Date.parse(other.arrival_at ?? other.starts_at);
  const otherServiceStartMs = Date.parse(other.starts_at);
  const otherEndMs = Date.parse(other.ends_at);

  if (
    !Number.isFinite(reqFullStartMs) ||
    !Number.isFinite(reqServiceStartMs) ||
    !Number.isFinite(reqEndMs) ||
    !Number.isFinite(otherFullStartMs) ||
    !Number.isFinite(otherServiceStartMs) ||
    !Number.isFinite(otherEndMs)
  ) {
    return { kind: 'none' };
  }

  // ¿Hay traslape considerando llegada/preparación?
  const fullWindowOverlaps = otherFullStartMs < reqEndMs && otherEndMs > reqFullStartMs;
  if (!fullWindowOverlaps) {
    return { kind: 'none' };
  }

  // Compatibilidad explícita de roles configurada en la organización
  if (isCompatibleRolePair(roleId, other.service_role_id, compatibleRolePairs)) {
    return { kind: 'compatible_role' };
  }

  // Regla de continuidad de servicio entre reuniones consecutivas
  const sameOrg = !other.organization_id || other.organization_id === organizationId;
  const sameMinistry = other.ministry_id === ministryId;
  const sameRole = other.service_role_id === roleId;
  const differentEvents = other.event_id !== targetEventId;
  const targetDayLocal = utcIsoToLocalSantiago(targetEventStartsAtIso).dateLocal;
  const otherDayLocal = utcIsoToLocalSantiago(other.event_starts_at ?? other.starts_at).dateLocal;
  const sameDayInSantiago = targetDayLocal === otherDayLocal;

  const noEffectiveServiceOverlap =
    otherEndMs <= reqServiceStartMs || reqEndMs <= otherServiceStartMs;

  if (
    sameOrg &&
    sameMinistry &&
    sameRole &&
    differentEvents &&
    sameDayInSantiago &&
    noEffectiveServiceOverlap
  ) {
    return {
      kind: 'service_continuity',
      notice: SERVICE_CONTINUITY_NOTICE,
      relatedEventId: other.event_id,
      relatedEventName: other.event_name?.trim() || 'reunión anterior',
    };
  }

  return {
    kind: 'conflict',
    message: formatScheduleConflictMessage(other),
    conflictingEventId: other.event_id,
    conflictingEventName: other.event_name?.trim() || 'otra reunión',
  };
}

/**
 * Helper reutilizable para la asignación manual (`ServerPickerModal`) y otras vistas:
 * devuelve el aviso informativo de continuidad cuando el servidor ya participa en
 * una reunión consecutiva bajo las condiciones válidas (y sin conflictos verdaderos).
 */
export function findServiceContinuityNoticeForAssignment(params: {
  organizationId?: UUID;
  ministryId: UUID;
  targetEventId: UUID;
  targetEventStartsAtIso: string;
  roleId: UUID;
  effectiveArrivalIso: string;
  effectiveStartsIso: string;
  effectiveEndsIso: string;
  userAssignments: ActiveAssignmentConflictCandidate[];
  compatibleRolePairs?: Set<string>;
}): { notice: string | null; conflictMessage: string | null } {
  const organizationId = params.organizationId ?? MAIN_ORGANIZATION_ID;
  let notice: string | null = null;
  for (const other of params.userAssignments) {
    const evalRes = evaluateShiftOverlap({
      organizationId,
      ministryId: params.ministryId,
      targetEventId: params.targetEventId,
      targetEventStartsAtIso: params.targetEventStartsAtIso,
      roleId: params.roleId,
      effectiveArrivalIso: params.effectiveArrivalIso,
      effectiveStartsIso: params.effectiveStartsIso,
      effectiveEndsIso: params.effectiveEndsIso,
      other,
      compatibleRolePairs: params.compatibleRolePairs,
    });
    if (evalRes.kind === 'conflict') {
      return { notice: null, conflictMessage: evalRes.message };
    }
    if (evalRes.kind === 'service_continuity') {
      notice = evalRes.notice;
    }
  }
  return { notice, conflictMessage: null };
}

export function checkLocalServerEligibility(params: {
  organizationId?: UUID;
  userId: UUID;
  ministryId: UUID;
  targetEvent: SupabaseEventRow;
  roleId: UUID;
  teamId: UUID | null;
  effectiveArrivalIso: string;
  effectiveStartsIso?: string;
  effectiveEndsIso: string;
  context?: CopyPlanningEligibilityContext;
}):
  | { ok: true; continuityNotice?: string }
  | { ok: false; reason: CopyPlanningServerSkipReason; message: string } {
  const {
    organizationId = params.targetEvent.organization_id || MAIN_ORGANIZATION_ID,
    userId,
    ministryId,
    targetEvent,
    roleId,
    teamId,
    effectiveArrivalIso,
    effectiveStartsIso = targetEvent.starts_at,
    effectiveEndsIso,
    context,
  } = params;
  if (!context) return { ok: true };

  if (context.activeUserIds && !context.activeUserIds.has(userId)) {
    return {
      ok: false,
      reason: 'inactive_user',
      message: translateCopySkipReason('inactive_user'),
    };
  }
  if (context.ministryMemberIds && !context.ministryMemberIds.has(userId)) {
    return {
      ok: false,
      reason: 'inactive_ministry_membership',
      message: translateCopySkipReason('inactive_ministry_membership'),
    };
  }
  if (context.enabledRoleKeys && !context.enabledRoleKeys.has(`${userId}::${roleId}`)) {
    return {
      ok: false,
      reason: 'role_not_enabled',
      message: translateCopySkipReason('role_not_enabled'),
    };
  }
  if (teamId && context.teamMemberKeys && !context.teamMemberKeys.has(`${userId}::${teamId}`)) {
    return {
      ok: false,
      reason: 'not_in_team',
      message: translateCopySkipReason('not_in_team'),
    };
  }

  const reqStartMs = Date.parse(effectiveArrivalIso);
  const reqEndMs = Date.parse(effectiveEndsIso);

  // Indisponibilidades registradas (la continuidad de servicio NUNCA las anula)
  const unavailRanges = context.unavailableRangesByUserId?.[userId] ?? [];
  for (const av of unavailRanges) {
    const avStart = Date.parse(av.starts_at);
    const avEnd = Date.parse(av.ends_at);
    if (av.is_recurring) {
      if (avStart < reqEndMs) {
        return {
          ok: false,
          reason: 'unavailable',
          message: 'Existe una indisponibilidad recurrente pendiente de evaluación',
        };
      }
    } else if (avStart < reqEndMs && avEnd > reqStartMs) {
      return {
        ok: false,
        reason: 'unavailable',
        message: translateCopySkipReason('unavailable'),
      };
    }
  }

  // Conflictos horarios reales y regla de continuidad de servicio.
  // Se evalúan TODOS los turnos para que un tercer turno incompatible siga bloqueando.
  const otherAssignments = context.activeAssignmentsByUserId?.[userId] ?? [];
  let continuityNotice: string | undefined;
  for (const other of otherAssignments) {
    const evalRes = evaluateShiftOverlap({
      organizationId,
      ministryId,
      targetEventId: targetEvent.id,
      targetEventStartsAtIso: targetEvent.starts_at,
      roleId,
      effectiveArrivalIso,
      effectiveStartsIso,
      effectiveEndsIso,
      other,
      compatibleRolePairs: context.compatibleRolePairs,
    });
    if (evalRes.kind === 'conflict') {
      return {
        ok: false,
        reason: 'schedule_conflict',
        message: evalRes.message,
      };
    }
    if (evalRes.kind === 'service_continuity') {
      continuityNotice = evalRes.notice;
    }
  }

  return continuityNotice ? { ok: true, continuityNotice } : { ok: true };
}

export function buildCopyPlanningPreview(input: {
  ministryId: UUID;
  sourceEvent: SupabaseEventRow;
  sourceRequirements: SupabaseEventRequirementRow[];
  sourceAssignments: SupabasePublicAssignmentRow[];
  targetEvent: SupabaseEventRow | null;
  targetEventMinistry?: SupabaseEventMinistryRow | null;
  targetHasDraft: boolean;
  targetHasPublished: boolean;
  targetRequirements: SupabaseEventRequirementRow[];
  targetAssignments: SupabasePublicAssignmentRow[];
  mode: CopyPlanningMode;
  timeStrategy: CopyPlanningTimeStrategy;
  mergeStrategy: CopyPlanningMergeStrategy;
  rolesById: Record<UUID, { name: string }>;
  teamsById: Record<UUID, { name: string }>;
  profilesById: Record<UUID, { full_name: string }>;
  eligibilityContext?: CopyPlanningEligibilityContext;
  nowIso?: string;
}): CopyPlanningPreview {
  const {
    ministryId,
    sourceEvent,
    sourceRequirements,
    sourceAssignments,
    targetEvent,
    targetEventMinistry,
    targetHasDraft,
    targetHasPublished,
    targetRequirements,
    targetAssignments,
    mode,
    timeStrategy,
    mergeStrategy,
    rolesById,
    teamsById,
    profilesById,
    eligibilityContext,
    nowIso = new Date().toISOString(),
  } = input;

  const existingRequirementsCount = targetRequirements.length;
  const occupyingTargetAssignments = targetAssignments.filter(
    (a) => a.user_id !== null && isOccupyingAssignmentStatus(a.status)
  );
  const existingOccupiedSlotsCount = occupyingTargetAssignments.length;
  const targetHasExistingPlanning = existingRequirementsCount > 0 || existingOccupiedSlotsCount > 0;

  let blockedReason: string | null = null;
  if (!targetEvent) {
    blockedReason = 'Selecciona una reunión de destino compatible.';
  } else if (targetEvent.id === sourceEvent.id) {
    blockedReason = 'La reunión de destino no puede ser la misma reunión de origen.';
  } else if (targetEvent.status !== 'scheduled') {
    blockedReason = 'La reunión de destino no está programada.';
  } else if (Date.parse(targetEvent.starts_at) <= Date.parse(nowIso)) {
    blockedReason = 'Solo puedes copiar hacia reuniones futuras programadas.';
  } else if (sourceRequirements.length === 0) {
    blockedReason = 'La planificación de origen no tiene funciones configuradas para copiar.';
  } else if (targetHasExistingPlanning && mergeStrategy === 'block_if_exists') {
    blockedReason =
      'La reunión de destino ya tiene una planificación registrada. Elige "Completar elementos faltantes" o selecciona otra reunión.';
  }

  const targetReqByKey = new Map<string, SupabaseEventRequirementRow>();
  for (const r of targetRequirements) {
    targetReqByKey.set(getRequirementMatchKey(r), r);
  }

  const filteredInactiveSourceAssignments = sourceAssignments.filter(
    (a) => a.user_id !== null && (a.status === 'rejected' || a.status === 'cancelled')
  ).length;

  let requirementsToCreate = 0;
  let requirementsToPreserve = 0;
  let slotsToCreate = 0;
  let serversEligibleCount = 0;
  let serversBlockedCount = 0;
  let sourceVacantSlotsCount = 0;
  let preservedOccupiedSlotsCount = 0;

  let continuityCount = 0;

  const previewRequirements: CopyPlanningPreviewRequirement[] = [];

  for (const srcReq of sourceRequirements) {
    const matchKey = getRequirementMatchKey(srcReq);
    const existingTargetReq = targetReqByKey.get(matchKey) ?? null;
    const isCreate = !existingTargetReq;

    if (isCreate) {
      requirementsToCreate += 1;
      slotsToCreate += srcReq.required_count;
    } else {
      requirementsToPreserve += 1;
    }

    const copiedTimes = targetEvent
      ? computeRelativeCopiedRequirementTimes(
          srcReq,
          sourceEvent.starts_at,
          targetEvent.starts_at,
          timeStrategy
        )
      : { arrivalAtIso: null, startsAtIso: null, endsAtIso: null };

    const effectiveStartsIso =
      (existingTargetReq ? existingTargetReq.starts_at : copiedTimes.startsAtIso) ??
      targetEvent?.starts_at ??
      sourceEvent.starts_at;

    const effectiveArrivalIso =
      (existingTargetReq ? existingTargetReq.arrival_at : copiedTimes.arrivalAtIso) ??
      targetEventMinistry?.arrival_at ??
      targetEvent?.arrival_at ??
      effectiveStartsIso;

    const effectiveEndsIso =
      (existingTargetReq ? existingTargetReq.ends_at : copiedTimes.endsAtIso) ??
      targetEvent?.ends_at ??
      sourceEvent.ends_at;

    const targetReqCount = existingTargetReq ? existingTargetReq.required_count : srcReq.required_count;

    const targetReqAssignments = existingTargetReq
      ? occupyingTargetAssignments.filter((a) => a.event_requirement_id === existingTargetReq.id)
      : [];
    const occupiedUsersInReq = new Set<UUID>(
      targetReqAssignments.map((a) => a.user_id).filter((id): id is UUID => Boolean(id))
    );

    const srcReqAssignments = sourceAssignments.filter(
      (a) =>
        a.user_id !== null &&
        isOccupyingAssignmentStatus(a.status) &&
        (a.event_requirement_id === srcReq.id ||
          (!a.event_requirement_id && a.service_role_id === srcReq.service_role_id))
    );

    const slots: CopyPlanningPreviewRequirement['slots'] = [];
    for (let slotNum = 1; slotNum <= srcReq.required_count; slotNum += 1) {
      const existingTargetSlot = targetReqAssignments.find((a) => a.slot_number === slotNum);
      if (existingTargetSlot && existingTargetSlot.user_id) {
        preservedOccupiedSlotsCount += 1;
        slots.push({
          slotNumber: slotNum,
          sourceUserId: existingTargetSlot.user_id,
          sourceUserName: profilesById[existingTargetSlot.user_id]?.full_name ?? 'Servidor actual',
          status: 'preserve_occupied',
          reason: 'slot_occupied_in_target',
          message: translateCopySkipReason('slot_occupied_in_target'),
        });
        continue;
      }

      if (slotNum > targetReqCount) {
        slots.push({
          slotNumber: slotNum,
          sourceUserId: null,
          sourceUserName: null,
          status: 'skip_exceeds_target_count',
          message: `El destino conserva ${targetReqCount} cupo(s) configurado(s)`,
        });
        continue;
      }

      const srcSlot = srcReqAssignments.find((a) => a.slot_number === slotNum);
      if (!srcSlot || !srcSlot.user_id) {
        sourceVacantSlotsCount += 1;
        slots.push({
          slotNumber: slotNum,
          sourceUserId: null,
          sourceUserName: null,
          status: 'vacant_in_source',
          reason: 'vacant_in_source',
          message: translateCopySkipReason('vacant_in_source'),
        });
        continue;
      }

      const userName = profilesById[srcSlot.user_id]?.full_name ?? 'Servidor';

      if (mode === 'structure_only') {
        slots.push({
          slotNumber: slotNum,
          sourceUserId: srcSlot.user_id,
          sourceUserName: userName,
          status: 'structure_only',
          reason: 'structure_only',
          message: translateCopySkipReason('structure_only'),
        });
        continue;
      }

      if (occupiedUsersInReq.has(srcSlot.user_id)) {
        serversBlockedCount += 1;
        slots.push({
          slotNumber: slotNum,
          sourceUserId: srcSlot.user_id,
          sourceUserName: userName,
          status: 'skip_duplicate',
          reason: 'already_assigned_same_role',
          message: translateCopySkipReason('already_assigned_same_role'),
        });
        continue;
      }

      let continuityNotice: string | undefined;
      if (targetEvent) {
        const check = checkLocalServerEligibility({
          organizationId: targetEvent.organization_id || MAIN_ORGANIZATION_ID,
          userId: srcSlot.user_id,
          ministryId,
          targetEvent,
          roleId: srcReq.service_role_id,
          teamId: existingTargetReq ? existingTargetReq.team_id : srcReq.team_id,
          effectiveArrivalIso,
          effectiveStartsIso,
          effectiveEndsIso,
          context: eligibilityContext,
        });
        if (!check.ok) {
          serversBlockedCount += 1;
          slots.push({
            slotNumber: slotNum,
            sourceUserId: srcSlot.user_id,
            sourceUserName: userName,
            status: 'skip_ineligible',
            reason: check.reason,
            message: check.message,
          });
          continue;
        }
        if (check.continuityNotice) {
          continuityNotice = check.continuityNotice;
          continuityCount += 1;
        }
      }

      occupiedUsersInReq.add(srcSlot.user_id);
      serversEligibleCount += 1;
      slots.push({
        slotNumber: slotNum,
        sourceUserId: srcSlot.user_id,
        sourceUserName: userName,
        status: 'copy_server',
        ...(continuityNotice ? { continuityNotice } : {}),
      });
    }

    previewRequirements.push({
      sourceRequirement: srcReq,
      roleName: rolesById[srcReq.service_role_id]?.name ?? 'Función',
      teamName: srcReq.team_id ? teamsById[srcReq.team_id]?.name ?? null : null,
      action: isCreate ? 'create' : 'preserve_existing',
      targetRequirementId: existingTargetReq?.id ?? null,
      targetRequiredCount: targetReqCount,
      copiedTimes,
      hasCustomTimes: Boolean(srcReq.arrival_at || srcReq.starts_at || srcReq.ends_at),
      slots,
    });
  }

  return {
    canExecute: !blockedReason,
    blockedReason,
    targetHasExistingPlanning,
    targetHasDraft,
    targetHasPublished,
    existingRequirementsCount,
    existingOccupiedSlotsCount,
    requirementsToCreate,
    requirementsToPreserve,
    slotsToCreate,
    serversEligibleCount,
    serversBlockedCount,
    continuityCount,
    sourceVacantSlotsCount,
    preservedOccupiedSlotsCount,
    filteredInactiveSourceAssignments,
    requirements: previewRequirements,
  };
}

export async function fetchCopyPlanningTargetState(params: {
  eventId: UUID;
  ministryId: UUID;
  areaId?: UUID | null;
  organizationId?: UUID;
}): Promise<{
  draftRevision: SupabasePlanningRevisionRow | null;
  requirements: SupabaseEventRequirementRow[];
  assignments: SupabasePublicAssignmentRow[];
}> {
  const client = getSupabaseClient();
  const organizationId = params.organizationId ?? MAIN_ORGANIZATION_ID;

  let query = client
    .from('planning_revisions')
    .select(PLANNING_REVISION_SELECT_COLUMNS)
    .eq('organization_id', organizationId)
    .eq('event_id', params.eventId)
    .eq('ministry_id', params.ministryId)
    .eq('status', 'draft');

  if (params.areaId === null) {
    query = query.is('area_id', null);
  } else if (typeof params.areaId === 'string') {
    query = query.eq('area_id', params.areaId);
  } else {
    query = query.is('area_id', null);
  }

  const { data: revData, error: revErr } = await query.maybeSingle();

  if (revErr) {
    throw new Error(translateSupabasePlanningError(revErr.message));
  }

  const draftRevision = (revData ?? null) as SupabasePlanningRevisionRow | null;
  if (!draftRevision) {
    return { draftRevision: null, requirements: [], assignments: [] };
  }

  const [requirements, assignments] = await Promise.all([
    fetchChunkedRequirements([draftRevision.id]),
    fetchChunkedAssignments([draftRevision.id]),
  ]);

  return { draftRevision, requirements, assignments };
}

export async function fetchCopyPlanningPreflightData(params: {
  organizationId?: UUID;
  userIds: UUID[];
  targetEventStartsAtIso: string;
  targetEventEndsAtIso: string;
}): Promise<Partial<CopyPlanningEligibilityContext>> {
  const organizationId = params.organizationId ?? MAIN_ORGANIZATION_ID;
  const uniqueUserIds = Array.from(new Set(params.userIds.filter(Boolean)));
  if (uniqueUserIds.length === 0) return {};

  const client = getSupabaseClient();
  const windowStart = new Date(Date.parse(params.targetEventStartsAtIso) - 24 * 3_600_000).toISOString();
  const windowEnd = new Date(Date.parse(params.targetEventEndsAtIso) + 24 * 3_600_000).toISOString();

  const partial: Partial<CopyPlanningEligibilityContext> = {};

  const [availRes, compatRes, otherAsgRes] = await Promise.all([
    client
      .from('availability')
      .select('user_id, starts_at, ends_at, is_recurring, status')
      .eq('organization_id', organizationId)
      .eq('status', 'active')
      .in('user_id', uniqueUserIds)
      .lt('starts_at', windowEnd),
    client
      .from('role_compatibility')
      .select('role_a_id, role_b_id, is_compatible')
      .eq('organization_id', organizationId)
      .eq('is_compatible', true),
    client
      .from('assignments')
      .select('event_id, ministry_id, service_role_id, user_id, arrival_at, starts_at, ends_at, status, planning_revision_id')
      .in('user_id', uniqueUserIds)
      .in('status', ['pending', 'confirmed', 'replacement_requested'])
      .lt('arrival_at', windowEnd)
      .gt('ends_at', windowStart),
  ]);

  if (!availRes.error && Array.isArray(availRes.data)) {
    const map: NonNullable<CopyPlanningEligibilityContext['unavailableRangesByUserId']> = {};
    for (const row of availRes.data as Array<{
      user_id: UUID;
      starts_at: string;
      ends_at: string;
      is_recurring: boolean;
    }>) {
      if (!map[row.user_id]) map[row.user_id] = [];
      map[row.user_id].push({
        starts_at: row.starts_at,
        ends_at: row.ends_at,
        is_recurring: row.is_recurring,
      });
    }
    partial.unavailableRangesByUserId = map;
  }

  if (!compatRes.error && Array.isArray(compatRes.data)) {
    const set = new Set<string>();
    for (const row of compatRes.data as Array<{ role_a_id: UUID; role_b_id: UUID }>) {
      set.add(`${row.role_a_id}::${row.role_b_id}`);
      set.add(`${row.role_b_id}::${row.role_a_id}`);
    }
    partial.compatibleRolePairs = set;
  }

  if (!otherAsgRes.error && Array.isArray(otherAsgRes.data)) {
    const rawAsgs = otherAsgRes.data as Array<{
      event_id: UUID;
      ministry_id: UUID;
      service_role_id: UUID;
      user_id: UUID | null;
      arrival_at: string | null;
      starts_at: string;
      ends_at: string;
      planning_revision_id: UUID;
    }>;

    const revIds = Array.from(new Set(rawAsgs.map((a) => a.planning_revision_id).filter(Boolean)));
    const eventIds = Array.from(new Set(rawAsgs.map((a) => a.event_id).filter(Boolean)));

    const [revRes, evRes] = await Promise.all([
      revIds.length > 0
        ? client
            .from('planning_revisions')
            .select('id, status, organization_id')
            .in('id', revIds)
        : Promise.resolve({ data: [], error: null }),
      eventIds.length > 0
        ? client
            .from('events')
            .select('id, name, starts_at')
            .in('id', eventIds)
        : Promise.resolve({ data: [], error: null }),
    ]);

    const revMap = new Map<UUID, { status: string; organization_id: UUID }>();
    if (!revRes.error && Array.isArray(revRes.data)) {
      for (const r of revRes.data as Array<{ id: UUID; status: string; organization_id: UUID }>) {
        revMap.set(r.id, { status: r.status, organization_id: r.organization_id });
      }
    }

    const evMap = new Map<UUID, { name: string; starts_at: string }>();
    if (!evRes.error && Array.isArray(evRes.data)) {
      for (const e of evRes.data as Array<{ id: UUID; name: string; starts_at: string }>) {
        evMap.set(e.id, { name: e.name, starts_at: e.starts_at });
      }
    }

    const map: NonNullable<CopyPlanningEligibilityContext['activeAssignmentsByUserId']> = {};
    for (const a of rawAsgs) {
      if (!a.user_id) continue;
      const revInfo = revMap.get(a.planning_revision_id);
      const revStatus = revInfo?.status;
      if (revStatus && revStatus !== 'draft' && revStatus !== 'published') continue;
      const evInfo = evMap.get(a.event_id);
      if (!map[a.user_id]) map[a.user_id] = [];
      map[a.user_id].push({
        organization_id: revInfo?.organization_id,
        event_id: a.event_id,
        event_name: evInfo?.name,
        event_starts_at: evInfo?.starts_at,
        ministry_id: a.ministry_id,
        service_role_id: a.service_role_id,
        arrival_at: a.arrival_at,
        starts_at: a.starts_at,
        ends_at: a.ends_at,
        revision_status: revStatus === 'published' ? 'published' : revStatus === 'draft' ? 'draft' : undefined,
      });
    }
    partial.activeAssignmentsByUserId = map;
  }

  return partial;
}

export interface ExecuteCopyPlanningInput {
  ministryId: UUID;
  targetAreaId?: UUID | null;
  canManage: boolean;
  sourceEvent: SupabaseEventRow;
  sourceRevisionId: UUID;
  sourceRequirements: SupabaseEventRequirementRow[];
  sourceAssignments: SupabasePublicAssignmentRow[];
  targetEvent: SupabaseEventRow;
  targetEventMinistry?: SupabaseEventMinistryRow | null;
  targetExistingDraftRevisionId?: UUID | null;
  targetHasPublished?: boolean;
  targetExistingRequirementsCount?: number;
  mode: CopyPlanningMode;
  includeInstructions: boolean;
  timeStrategy: CopyPlanningTimeStrategy;
  mergeStrategy: CopyPlanningMergeStrategy;
  rolesById: Record<UUID, { name: string }>;
  profilesById: Record<UUID, { full_name: string }>;
  eligibilityContext?: CopyPlanningEligibilityContext;
  nowIso?: string;
}

export interface ExecuteCopyPlanningDeps {
  createDraft: (input: { eventId: UUID; ministryId: UUID; areaId?: UUID | null }) => Promise<UUID>;
  fetchTargetState: (input: {
    eventId: UUID;
    ministryId: UUID;
    areaId?: UUID | null;
  }) => Promise<{
    draftRevision: SupabasePlanningRevisionRow | null;
    requirements: SupabaseEventRequirementRow[];
    assignments: SupabasePublicAssignmentRow[];
  }>;
  saveRequirement: typeof saveEventRequirementViaRpc;
  getAvailableServers: typeof getAvailableServersViaRpc;
  getAssignmentWarnings: typeof getAssignmentWarningsViaRpc;
  assignServer: typeof assignServerViaRpc;
}

const DEFAULT_COPY_PLANNING_DEPS: ExecuteCopyPlanningDeps = {
  createDraft: createPlanningDraftViaRpc,
  fetchTargetState: fetchCopyPlanningTargetState,
  saveRequirement: saveEventRequirementViaRpc,
  getAvailableServers: getAvailableServersViaRpc,
  getAssignmentWarnings: getAssignmentWarningsViaRpc,
  assignServer: assignServerViaRpc,
};

/**
 * Ejecuta la copia de planificación entre dos reuniones reutilizando exclusivamente
 * las RPC verificadas de Supabase:
 *   vc_create_planning_draft, vc_save_event_requirement,
 *   vc_get_available_servers, vc_get_assignment_warnings, vc_assign_server.
 *
 * Garantías:
 * - Nunca modifica la planificación de origen.
 * - Nunca modifica una revisión publicada directamente (siempre trabaja sobre borrador).
 * - Nunca publica automáticamente ni envía correos o notificaciones anticipadas.
 * - Nunca copia IDs, confirmaciones, rechazos, cancelaciones ni reemplazos.
 * - Protege contra duplicados releyendo el estado real del borrador destino tras crearlo.
 */
export async function executeCopyPlanningCopy(
  input: ExecuteCopyPlanningInput,
  deps: ExecuteCopyPlanningDeps = DEFAULT_COPY_PLANNING_DEPS
): Promise<CopyPlanningExecutionResult> {
  const nowMs = Date.parse(input.nowIso ?? new Date().toISOString());

  if (!input.canManage) {
    throw new Error('No tienes permisos suficientes para copiar planificaciones en este ministerio.');
  }
  if (input.sourceEvent.id === input.targetEvent.id) {
    throw new Error('La reunión de destino no puede ser la misma reunión de origen.');
  }
  if (input.targetEvent.status !== 'scheduled') {
    throw new Error('La reunión de destino no está programada.');
  }
  if (Date.parse(input.targetEvent.starts_at) <= nowMs) {
    throw new Error('Solo puedes copiar hacia reuniones futuras programadas.');
  }
  if (input.sourceRequirements.length === 0) {
    throw new Error('La planificación de origen no tiene funciones configuradas para copiar.');
  }

  const targetAlreadyHasPlanning =
    Boolean(input.targetExistingDraftRevisionId) ||
    Boolean(input.targetHasPublished) ||
    (input.targetExistingRequirementsCount ?? 0) > 0;

  if (targetAlreadyHasPlanning && input.mergeStrategy === 'block_if_exists') {
    throw new Error(
      'La reunión de destino ya tiene planificación existente. Selecciona "Completar únicamente elementos faltantes" o elige otra reunión.'
    );
  }

  // 1. Obtener o crear el borrador de destino (nunca se toca una revisión publicada directamente).
  let draftRevisionId = input.targetExistingDraftRevisionId ?? null;
  if (!draftRevisionId) {
    draftRevisionId = await deps.createDraft({
      eventId: input.targetEvent.id,
      ministryId: input.ministryId,
      ...(input.targetAreaId !== undefined ? { areaId: input.targetAreaId } : {}),
    });
  }

  // 2. Releer el estado real del borrador de destino desde Supabase para evitar duplicados
  //    (especialmente si vc_create_planning_draft clonó una revisión publicada previa).
  const targetState = await deps.fetchTargetState({
    eventId: input.targetEvent.id,
    ministryId: input.ministryId,
    ...(input.targetAreaId !== undefined ? { areaId: input.targetAreaId } : {}),
  });
  const verifiedDraft = targetState.draftRevision;
  if (!verifiedDraft || verifiedDraft.status !== 'draft' ||
      verifiedDraft.id !== draftRevisionId || verifiedDraft.event_id !== input.targetEvent.id ||
      verifiedDraft.ministry_id !== input.ministryId ||
      (verifiedDraft.area_id ?? null) !== (input.targetAreaId ?? null)) {
    throw new Error('El borrador de destino cambió o no corresponde a la subárea seleccionada. Actualiza la planificación.');
  }
  const effectiveDraftId = verifiedDraft.id;

  const targetReqByKey = new Map<string, SupabaseEventRequirementRow>();
  for (const r of targetState.requirements) {
    targetReqByKey.set(getRequirementMatchKey(r), r);
  }

  const targetAssignments = targetState.assignments.filter(
    (a) => a.user_id !== null && isOccupyingAssignmentStatus(a.status)
  );

  let functionsCopied = 0;
  let functionsPreserved = 0;
  let slotsCreated = 0;
  let serversAssigned = 0;
  let preservedAssignments = 0;
  let sourceVacantSlots = 0;
  let pendingSlots = 0;
  const warnings: CopyPlanningWarningDetail[] = [];
  const skippedDetails: CopyPlanningSkippedSlotDetail[] = [];

  for (const srcReq of input.sourceRequirements) {
    const roleName = input.rolesById[srcReq.service_role_id]?.name ?? 'Función';
    const matchKey = getRequirementMatchKey(srcReq);
    let targetReqId: UUID;
    let targetReqCount: number;
    let effectiveTeamId: UUID | null;
    let effectiveArrivalIso: string;
    let effectiveStartsIso: string;
    let effectiveEndsIso: string;

    const existingReq = targetReqByKey.get(matchKey);
    if (existingReq) {
      functionsPreserved += 1;
      targetReqId = existingReq.id;
      targetReqCount = existingReq.required_count;
      effectiveTeamId = existingReq.team_id;
      effectiveStartsIso = existingReq.starts_at ?? input.targetEvent.starts_at;
      effectiveArrivalIso =
        existingReq.arrival_at ??
        input.targetEventMinistry?.arrival_at ??
        input.targetEvent.arrival_at ??
        effectiveStartsIso;
      effectiveEndsIso = existingReq.ends_at ?? input.targetEvent.ends_at;
    } else {
      const copiedTimes = computeRelativeCopiedRequirementTimes(
        srcReq,
        input.sourceEvent.starts_at,
        input.targetEvent.starts_at,
        input.timeStrategy
      );
      targetReqId = await deps.saveRequirement({
        revisionId: effectiveDraftId,
        roleId: srcReq.service_role_id,
        requiredCount: srcReq.required_count,
        teamId: srcReq.team_id,
        requirementId: null,
        arrivalAtIso: copiedTimes.arrivalAtIso,
        startsAtIso: copiedTimes.startsAtIso,
        endsAtIso: copiedTimes.endsAtIso,
        instructions: input.includeInstructions ? srcReq.instructions : null,
      });
      functionsCopied += 1;
      slotsCreated += srcReq.required_count;
      targetReqCount = srcReq.required_count;
      effectiveTeamId = srcReq.team_id;
      effectiveStartsIso = copiedTimes.startsAtIso ?? input.targetEvent.starts_at;
      effectiveArrivalIso =
        copiedTimes.arrivalAtIso ??
        input.targetEventMinistry?.arrival_at ??
        input.targetEvent.arrival_at ??
        effectiveStartsIso;
      effectiveEndsIso = copiedTimes.endsAtIso ?? input.targetEvent.ends_at;

      targetReqByKey.set(matchKey, {
        ...srcReq,
        id: targetReqId,
        planning_revision_id: effectiveDraftId,
        event_id: input.targetEvent.id,
        arrival_at: copiedTimes.arrivalAtIso,
        starts_at: copiedTimes.startsAtIso,
        ends_at: copiedTimes.endsAtIso,
        instructions: input.includeInstructions ? srcReq.instructions : null,
      });
    }

    if (input.mode === 'structure_only') {
      continue;
    }

    // Asignaciones existentes que ocupan este requerimiento en el borrador destino
    const reqExistingAssignments = targetAssignments.filter(
      (a) => a.event_requirement_id === targetReqId
    );
    const occupiedSlotNumbers = new Set<number>(reqExistingAssignments.map((a) => a.slot_number));
    const assignedUsersInReq = new Set<UUID>(
      reqExistingAssignments.map((a) => a.user_id).filter((id): id is UUID => Boolean(id))
    );

    // Solo copiar asignaciones activas/ocupantes del origen (nunca rechazadas ni canceladas)
    const srcReqAssignments = input.sourceAssignments.filter(
      (a) =>
        a.user_id !== null &&
        isOccupyingAssignmentStatus(a.status) &&
        (a.event_requirement_id === srcReq.id ||
          (!a.event_requirement_id && a.service_role_id === srcReq.service_role_id))
    );

    for (let slotNum = 1; slotNum <= srcReq.required_count; slotNum += 1) {
      if (occupiedSlotNumbers.has(slotNum)) {
        preservedAssignments += 1;
        continue;
      }

      if (slotNum > targetReqCount) {
        continue;
      }

      const srcSlot = srcReqAssignments.find((a) => a.slot_number === slotNum);
      if (!srcSlot || !srcSlot.user_id) {
        sourceVacantSlots += 1;
        continue;
      }

      const userId = srcSlot.user_id;
      const userName = input.profilesById[userId]?.full_name ?? 'Servidor';

      if (assignedUsersInReq.has(userId)) {
        pendingSlots += 1;
        skippedDetails.push({
          roleId: srcReq.service_role_id,
          roleName,
          teamId: effectiveTeamId,
          slotNumber: slotNum,
          userId,
          userName,
          reason: 'already_assigned_same_role',
          message: translateCopySkipReason('already_assigned_same_role'),
        });
        continue;
      }

      // Validación autoritativa del backend (usuario activo, membresías, función, equipo,
      // indisponibilidad, conflictos horarios con llegada/preparación y compatibilidad).
      let availableList: SupabaseAvailableServerRow[] = [];
      try {
        availableList = await deps.getAvailableServers({
          requirementId: targetReqId,
          slotNumber: slotNum,
        });
      } catch (err) {
        pendingSlots += 1;
        skippedDetails.push({
          roleId: srcReq.service_role_id,
          roleName,
          teamId: effectiveTeamId,
          slotNumber: slotNum,
          userId,
          userName,
          reason: 'backend_rejected',
          message:
            err instanceof Error
              ? err.message
              : 'No se pudo verificar disponibilidad en el servidor.',
        });
        continue;
      }

      const localDiag = checkLocalServerEligibility({
        organizationId: input.targetEvent.organization_id || MAIN_ORGANIZATION_ID,
        userId,
        ministryId: input.ministryId,
        targetEvent: input.targetEvent,
        roleId: srcReq.service_role_id,
        teamId: effectiveTeamId,
        effectiveArrivalIso,
        effectiveStartsIso,
        effectiveEndsIso,
        context: input.eligibilityContext,
      });

      const isAvailable = availableList.some((cand) => cand.user_id === userId);
      if (!isAvailable) {
        const isBackendPendingContinuity = localDiag.ok && Boolean(localDiag.continuityNotice);
        const reason: CopyPlanningServerSkipReason = localDiag.ok
          ? isBackendPendingContinuity
            ? 'schedule_conflict'
            : 'backend_rejected'
          : localDiag.reason;
        const message = localDiag.ok
          ? isBackendPendingContinuity
            ? 'Continuidad de servicio: el servidor ya participa en la reunión anterior, pero la validación actual de Supabase aún bloquea el traslape de llegada/preparación hasta aplicar la regla SQL.'
            : 'No elegible, indisponible o con conflicto horario según validación del servidor.'
          : localDiag.message;

        pendingSlots += 1;
        skippedDetails.push({
          roleId: srcReq.service_role_id,
          roleName,
          teamId: effectiveTeamId,
          slotNumber: slotNum,
          userId,
          userName,
          reason,
          message,
        });
        continue;
      }

      // Advertencias informativas no bloqueantes (ej. continuidad de servicio, doble reunión, sobrecarga)
      const localContinuityCodes =
        localDiag.ok && localDiag.continuityNotice ? [SERVICE_CONTINUITY_WARNING_CODE] : [];
      try {
        const warnRes = await deps.getAssignmentWarnings({
          requirementId: targetReqId,
          userId,
        });
        const mergedWarnings = Array.from(
          new Set([...localContinuityCodes, ...warnRes.warnings])
        );
        if (mergedWarnings.length > 0 || warnRes.same_day_meetings > 0) {
          warnings.push({
            roleId: srcReq.service_role_id,
            roleName,
            slotNumber: slotNum,
            userId,
            userName,
            warnings: mergedWarnings,
            sameDayMeetings: warnRes.same_day_meetings,
          });
        }
      } catch {
        if (localContinuityCodes.length > 0) {
          warnings.push({
            roleId: srcReq.service_role_id,
            roleName,
            slotNumber: slotNum,
            userId,
            userName,
            warnings: localContinuityCodes,
            sameDayMeetings: 1,
          });
        }
      }

      try {
        // Siempre crea una nueva asignación en borrador (propio UUID, version=1, status='pending')
        await deps.assignServer({
          requirementId: targetReqId,
          userId,
          slotNumber: slotNum,
        });
        serversAssigned += 1;
        occupiedSlotNumbers.add(slotNum);
        assignedUsersInReq.add(userId);
      } catch (err) {
        pendingSlots += 1;
        const msg = err instanceof Error ? err.message : 'Error al asignar servidor en el borrador.';
        const lower = msg.toLowerCase();
        const inferredReason: CopyPlanningServerSkipReason = lower.includes('indispon')
          ? 'unavailable'
          : lower.includes('conflicto')
          ? 'schedule_conflict'
          : lower.includes('equipo')
          ? 'not_in_team'
          : lower.includes('habilitad')
          ? 'role_not_enabled'
          : lower.includes('ministerio')
          ? 'inactive_ministry_membership'
          : 'backend_rejected';
        skippedDetails.push({
          roleId: srcReq.service_role_id,
          roleName,
          teamId: effectiveTeamId,
          slotNumber: slotNum,
          userId,
          userName,
          reason: inferredReason,
          message: msg,
        });
      }
    }
  }

  return {
    sourceEventId: input.sourceEvent.id,
    sourceRevisionId: input.sourceRevisionId,
    targetEventId: input.targetEvent.id,
    targetDraftRevisionId: effectiveDraftId,
    mode: input.mode,
    functionsCopied,
    functionsPreserved,
    slotsCreated,
    serversAssigned,
    preservedAssignments,
    sourceVacantSlots,
    pendingSlots,
    warnings,
    skippedDetails,
  };
}

