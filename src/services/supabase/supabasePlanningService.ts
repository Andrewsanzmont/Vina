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

export function formatAssignmentWarningLabel(code: string): string {
  switch (code) {
    case 'monthly_overload':
      return 'Sobrecarga mensual de turnos';
    case 'consecutive_weeks':
      return 'Semanas consecutivas de servicio';
    case 'multiple_meetings':
      return 'Múltiples reuniones en el mismo día';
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

async function fetchChunkedRequirements(
  revisionIds: UUID[]
): Promise<SupabaseEventRequirementRow[]> {
  if (revisionIds.length === 0) return [];
  const client = getSupabaseClient();
  const chunks: UUID[][] = [];
  for (let i = 0; i < revisionIds.length; i += 100) {
    chunks.push(revisionIds.slice(i, i + 100));
  }

  const results = await Promise.all(
    chunks.map(async (chunk) => {
      const { data, error } = await client
        .from('event_requirements')
        .select(EVENT_REQUIREMENT_SELECT_COLUMNS)
        .in('planning_revision_id', chunk)
        .order('created_at', { ascending: true });

      if (error) {
        throw new Error(translateSupabasePlanningError(error.message));
      }
      return (data ?? []) as SupabaseEventRequirementRow[];
    })
  );

  return results.flat();
}

async function fetchChunkedAssignments(
  revisionIds: UUID[]
): Promise<SupabasePublicAssignmentRow[]> {
  if (revisionIds.length === 0) return [];
  const client = getSupabaseClient();
  const chunks: UUID[][] = [];
  for (let i = 0; i < revisionIds.length; i += 100) {
    chunks.push(revisionIds.slice(i, i + 100));
  }

  const results = await Promise.all(
    chunks.map(async (chunk) => {
      const { data, error } = await client
        .from('assignments')
        .select(ASSIGNMENT_SAFE_SELECT_COLUMNS)
        .in('planning_revision_id', chunk)
        .order('slot_number', { ascending: true });

      if (error) {
        throw new Error(translateSupabasePlanningError(error.message));
      }
      return (data ?? []) as SupabasePublicAssignmentRow[];
    })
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

  const [eventMinistriesRes, revisionsRes, batchesRes] = await Promise.all([
    client
      .from('event_ministries')
      .select(EVENT_MINISTRY_SELECT_COLUMNS)
      .eq('organization_id', organizationId)
      .eq('ministry_id', ministryId)
      .eq('status', 'active'),
    client
      .from('planning_revisions')
      .select(PLANNING_REVISION_SELECT_COLUMNS)
      .eq('organization_id', organizationId)
      .eq('ministry_id', ministryId)
      .in('status', ['draft', 'published']),
    client
      .from('publication_batches')
      .select(PUBLICATION_BATCH_SELECT_COLUMNS)
      .eq('organization_id', organizationId)
      .eq('ministry_id', ministryId)
      .order('published_at', { ascending: false })
      .limit(20),
  ]);

  if (eventMinistriesRes.error) {
    throw new Error(translateSupabasePlanningError(eventMinistriesRes.error.message));
  }
  if (revisionsRes.error) {
    throw new Error(translateSupabasePlanningError(revisionsRes.error.message));
  }
  if (batchesRes.error) {
    throw new Error(translateSupabasePlanningError(batchesRes.error.message));
  }

  const eventMinistries = (eventMinistriesRes.data ?? []) as SupabaseEventMinistryRow[];
  const revisions = (revisionsRes.data ?? []) as SupabasePlanningRevisionRow[];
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
    events.push(
      ...eventResponses.flat().sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    );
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
}): Promise<UUID> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc(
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
