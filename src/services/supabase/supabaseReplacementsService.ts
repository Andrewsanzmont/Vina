import { MAIN_ORGANIZATION_ID } from '../../lib/env';
import { getSupabaseClient } from '../../lib/supabaseClient';
import type {
  SupabaseEventRequirementRow,
  SupabaseEventRow,
  SupabaseMinistryMembershipRow,
  SupabasePlanningRevisionRow,
  SupabaseProfileRow,
  SupabasePublicAssignmentRow,
  SupabaseReplacementRequestRow,
  SupabaseReplacementStatus,
  SupabaseTeamMembershipRow,
  SupabaseUserServiceRoleRow,
  UUID,
} from '../../types/domain';
import { getTodayLocalSantiago, utcIsoToLocalSantiago } from '../../utils/datetime';
import {
  EVENT_SELECT_COLUMNS,
  PLANNING_REVISION_SELECT_COLUMNS,
} from './supabaseEventsService';
import {
  ASSIGNMENT_SAFE_SELECT_COLUMNS,
  EVENT_REQUIREMENT_SELECT_COLUMNS,
} from './supabasePlanningService';
import { translateSupabaseServiceError } from './supabasePersonalCalendarService';

// Importante: no usar select('*') en `assignments` ni consultar `assignments.notes`.
export const REPLACEMENT_REQUEST_SELECT_COLUMNS =
  'id, assignment_id, requested_by, proposed_user_id, replacement_assignment_id, reason, status, resolved_by, resolution_notes, created_at, resolved_at, updated_at';

export function formatSupabaseReplacementStatusLabel(
  status: SupabaseReplacementStatus
): string {
  switch (status) {
    case 'pending':
      return 'Pendiente de revisión';
    case 'approved':
      return 'Reemplazante asignado, esperando confirmación';
    case 'rejected':
      return 'Rechazada';
    case 'cancelled':
      return 'Cancelada';
    case 'completed':
      return 'Reemplazo confirmado';
  }
}

export function buildRequestReplacementRpcParams(input: {
  assignmentId: UUID;
  proposedUserId?: UUID | null;
  reason?: string | null;
}) {
  const trimmedReason = input.reason?.trim() ?? '';
  return {
    p_assignment_id: input.assignmentId,
    p_proposed_user_id: input.proposedUserId ? input.proposedUserId : null,
    p_reason: trimmedReason.length > 0 ? trimmedReason : null,
  };
}

export function buildResolveReplacementRpcParams(input: {
  requestId: UUID;
  approved: boolean;
  replacementUserId?: UUID | null;
}) {
  if (input.approved && !input.replacementUserId) {
    throw new Error('Debes seleccionar un reemplazante antes de aprobar la solicitud.');
  }
  return {
    p_request_id: input.requestId,
    p_approved: input.approved,
    p_replacement_user_id: input.approved ? input.replacementUserId ?? null : null,
  };
}

export function buildReplaceAssignmentRpcParams(input: {
  assignmentId: UUID;
  replacementUserId: UUID;
}) {
  if (!input.replacementUserId) {
    throw new Error('Debes seleccionar un servidor habilitado para realizar el reemplazo.');
  }
  return {
    p_assignment_id: input.assignmentId,
    p_replacement_user_id: input.replacementUserId,
  };
}

/**
 * Filtra candidatos habilitados únicamente con membresías/roles ministeriales visibles vía RLS.
 * Nunca consulta `availability` privada de terceros ni invoca `vc_get_available_servers` sobre turnos publicados.
 */
export function getEligibleReplacementCandidates(input: {
  ministryId: UUID;
  serviceRoleId: UUID;
  teamId?: UUID | null;
  excludeUserId?: UUID | null;
  ministryMemberships: SupabaseMinistryMembershipRow[];
  userServiceRoles: SupabaseUserServiceRoleRow[];
  teamMemberships: SupabaseTeamMembershipRow[];
  profilesById: Record<UUID, SupabaseProfileRow>;
}): SupabaseProfileRow[] {
  const activeMembers = new Set(
    input.ministryMemberships
      .filter((mm) => mm.ministry_id === input.ministryId && mm.status === 'active')
      .map((mm) => mm.user_id)
  );

  const activeRoleUsers = new Set(
    input.userServiceRoles
      .filter(
        (usr) =>
          usr.ministry_id === input.ministryId &&
          usr.service_role_id === input.serviceRoleId &&
          usr.status === 'active'
      )
      .map((usr) => usr.user_id)
  );

  const activeTeamUsers = input.teamId
    ? new Set(
        input.teamMemberships
          .filter((tm) => tm.team_id === input.teamId && tm.status === 'active')
          .map((tm) => tm.user_id)
      )
    : null;

  const candidates: SupabaseProfileRow[] = [];
  for (const userId of activeMembers) {
    if (input.excludeUserId && userId === input.excludeUserId) continue;
    if (!activeRoleUsers.has(userId)) continue;
    if (activeTeamUsers && !activeTeamUsers.has(userId)) continue;
    const profile = input.profilesById[userId];
    if (profile) {
      candidates.push(profile);
    }
  }

  return candidates.sort((a, b) => a.full_name.localeCompare(b.full_name, 'es'));
}

export interface SupabaseReplacementsBundle {
  requests: SupabaseReplacementRequestRow[];
  assignmentsById: Record<UUID, SupabasePublicAssignmentRow>;
  leaderManageablePublishedAssignments: SupabasePublicAssignmentRow[];
  eventsById: Record<UUID, SupabaseEventRow>;
  requirementsById: Record<UUID, SupabaseEventRequirementRow>;
  profilesById: Record<UUID, SupabaseProfileRow>;
}

export async function fetchSupabaseReplacementsBundle(input: {
  organizationId?: UUID;
  userId: UUID;
  isAdmin: boolean;
  manageableMinistryIds: UUID[];
}): Promise<SupabaseReplacementsBundle> {
  const client = getSupabaseClient();
  const orgId = input.organizationId ?? MAIN_ORGANIZATION_ID;
  const canLead = input.isAdmin || input.manageableMinistryIds.length > 0;

  const { data: requestsData, error: reqError } = await client
    .from('replacement_requests')
    .select(REPLACEMENT_REQUEST_SELECT_COLUMNS)
    .order('created_at', { ascending: false });

  if (reqError) {
    throw new Error(translateSupabaseServiceError(reqError.message));
  }

  const requests = (requestsData ?? []) as SupabaseReplacementRequestRow[];

  const linkedAssignmentIds = Array.from(
    new Set(
      requests.flatMap((r) =>
        [r.assignment_id, r.replacement_assignment_id].filter((x): x is UUID => Boolean(x))
      )
    )
  );

  let linkedAssignments: SupabasePublicAssignmentRow[] = [];
  if (linkedAssignmentIds.length > 0) {
    const { data: assignData, error: assignErr } = await client
      .from('assignments')
      .select(ASSIGNMENT_SAFE_SELECT_COLUMNS)
      .in('id', linkedAssignmentIds);
    if (assignErr) {
      throw new Error(translateSupabaseServiceError(assignErr.message));
    }
    linkedAssignments = (assignData ?? []) as SupabasePublicAssignmentRow[];
  }

  let leaderManageablePublishedAssignments: SupabasePublicAssignmentRow[] = [];
  if (canLead) {
    let revQuery = client
      .from('planning_revisions')
      .select('id')
      .eq('organization_id', orgId)
      .eq('status', 'published');

    if (!input.isAdmin && input.manageableMinistryIds.length > 0) {
      revQuery = revQuery.in('ministry_id', input.manageableMinistryIds);
    }

    const { data: pubRevs, error: pubRevErr } = await revQuery;
    if (pubRevErr) {
      throw new Error(translateSupabaseServiceError(pubRevErr.message));
    }

    const revIds = (pubRevs ?? []).map((r: { id: UUID }) => r.id);
    if (revIds.length > 0) {
      const todayStartIso = `${getTodayLocalSantiago()}T00:00:00.000Z`;
      const { data: pubAssignData, error: pubAssignErr } = await client
        .from('assignments')
        .select(ASSIGNMENT_SAFE_SELECT_COLUMNS)
        .in('planning_revision_id', revIds)
        .gte('ends_at', todayStartIso)
        .in('status', ['rejected', 'pending', 'confirmed'])
        .order('starts_at', { ascending: true });

      if (pubAssignErr) {
        throw new Error(translateSupabaseServiceError(pubAssignErr.message));
      }
      leaderManageablePublishedAssignments = (pubAssignData ??
        []) as SupabasePublicAssignmentRow[];
    }
  }

  const assignmentsById: Record<UUID, SupabasePublicAssignmentRow> = {};
  for (const a of [...linkedAssignments, ...leaderManageablePublishedAssignments]) {
    assignmentsById[a.id] = a;
  }

  const eventIds = Array.from(
    new Set(Object.values(assignmentsById).map((a) => a.event_id))
  );
  const requirementIds = Array.from(
    new Set(
      Object.values(assignmentsById)
        .map((a) => a.event_requirement_id)
        .filter((x): x is UUID => Boolean(x))
    )
  );

  const userIds = Array.from(
    new Set([
      ...requests.flatMap((r) =>
        [r.requested_by, r.proposed_user_id, r.resolved_by].filter((x): x is UUID =>
          Boolean(x)
        )
      ),
      ...Object.values(assignmentsById)
        .map((a) => a.user_id)
        .filter((x): x is UUID => Boolean(x)),
    ])
  );

  const [eventsRes, reqsRes, profilesRes] = await Promise.all([
    eventIds.length > 0
      ? client.from('events').select(EVENT_SELECT_COLUMNS).in('id', eventIds)
      : Promise.resolve({ data: [], error: null }),
    requirementIds.length > 0
      ? client
          .from('event_requirements')
          .select(EVENT_REQUIREMENT_SELECT_COLUMNS)
          .in('id', requirementIds)
      : Promise.resolve({ data: [], error: null }),
    userIds.length > 0
      ? client
          .from('profiles')
          .select('id, full_name, avatar_url, created_at, updated_at')
          .in('id', userIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (eventsRes.error) {
    throw new Error(translateSupabaseServiceError(eventsRes.error.message));
  }
  if (reqsRes.error) {
    throw new Error(translateSupabaseServiceError(reqsRes.error.message));
  }
  if (profilesRes.error) {
    throw new Error(translateSupabaseServiceError(profilesRes.error.message));
  }

  const eventsById: Record<UUID, SupabaseEventRow> = {};
  for (const ev of (eventsRes.data ?? []) as SupabaseEventRow[]) {
    eventsById[ev.id] = ev;
  }

  const requirementsById: Record<UUID, SupabaseEventRequirementRow> = {};
  for (const req of (reqsRes.data ?? []) as SupabaseEventRequirementRow[]) {
    requirementsById[req.id] = req;
  }

  const profilesById: Record<UUID, SupabaseProfileRow> = {};
  for (const prof of (profilesRes.data ?? []) as SupabaseProfileRow[]) {
    profilesById[prof.id] = prof;
  }

  return {
    requests,
    assignmentsById,
    leaderManageablePublishedAssignments,
    eventsById,
    requirementsById,
    profilesById,
  };
}

export interface SupabaseLeaderOperationalSnapshot {
  pendingConfirmationsCount: number;
  rejectedShiftsCount: number;
  vacanciesCount: number;
  pendingPlanningsCount: number;
  pendingReplacementRequestsCount: number;
  recentPendingReplacements: Array<{
    request: SupabaseReplacementRequestRow;
    assignment: SupabasePublicAssignmentRow | null;
    event: SupabaseEventRow | null;
  }>;
}

export async function fetchSupabaseLeaderOperationalSnapshot(input: {
  organizationId?: UUID;
  isAdmin: boolean;
  manageableMinistryIds: UUID[];
}): Promise<SupabaseLeaderOperationalSnapshot> {
  const client = getSupabaseClient();
  const orgId = input.organizationId ?? MAIN_ORGANIZATION_ID;

  if (!input.isAdmin && input.manageableMinistryIds.length === 0) {
    return {
      pendingConfirmationsCount: 0,
      rejectedShiftsCount: 0,
      vacanciesCount: 0,
      pendingPlanningsCount: 0,
      pendingReplacementRequestsCount: 0,
      recentPendingReplacements: [],
    };
  }

  const todayLocal = getTodayLocalSantiago();

  let revQuery = client
    .from('planning_revisions')
    .select(PLANNING_REVISION_SELECT_COLUMNS)
    .eq('organization_id', orgId)
    .in('status', ['published', 'draft']);

  let emQuery = client
    .from('event_ministries')
    .select('event_id, ministry_id')
    .eq('organization_id', orgId)
    .eq('status', 'active');

  if (!input.isAdmin && input.manageableMinistryIds.length > 0) {
    revQuery = revQuery.in('ministry_id', input.manageableMinistryIds);
    emQuery = emQuery.in('ministry_id', input.manageableMinistryIds);
  }

  const [revRes, emRes, pendingRepRes, eventsRes] = await Promise.all([
    revQuery,
    emQuery,
    client
      .from('replacement_requests')
      .select(REPLACEMENT_REQUEST_SELECT_COLUMNS)
      .eq('status', 'pending')
      .order('created_at', { ascending: false }),
    client
      .from('events')
      .select(EVENT_SELECT_COLUMNS)
      .eq('organization_id', orgId)
      .eq('status', 'scheduled'),
  ]);

  if (revRes.error) {
    throw new Error(translateSupabaseServiceError(revRes.error.message));
  }
  if (emRes.error) {
    throw new Error(translateSupabaseServiceError(emRes.error.message));
  }
  if (pendingRepRes.error) {
    throw new Error(translateSupabaseServiceError(pendingRepRes.error.message));
  }
  if (eventsRes.error) {
    throw new Error(translateSupabaseServiceError(eventsRes.error.message));
  }

  const eventsById: Record<UUID, SupabaseEventRow> = {};
  const upcomingEventIds = new Set<UUID>();
  for (const ev of (eventsRes.data ?? []) as SupabaseEventRow[]) {
    eventsById[ev.id] = ev;
    const local = utcIsoToLocalSantiago(ev.starts_at);
    if (local.dateLocal >= todayLocal) {
      upcomingEventIds.add(ev.id);
    }
  }

  const revisions = ((revRes.data ?? []) as SupabasePlanningRevisionRow[]).filter((r) =>
    upcomingEventIds.has(r.event_id)
  );
  const publishedRevIds = revisions
    .filter((r) => r.status === 'published')
    .map((r) => r.id);

  const publishedPairKeys = new Set(
    revisions
      .filter((r) => r.status === 'published')
      .map((r) => `${r.event_id}::${r.ministry_id}`)
  );
  const upcomingActivePairs = ((emRes.data ?? []) as Array<{ event_id: UUID; ministry_id: UUID }>)
    .filter((em) => upcomingEventIds.has(em.event_id));
  const pendingPlanningsCount = upcomingActivePairs.filter(
    (em) => !publishedPairKeys.has(`${em.event_id}::${em.ministry_id}`)
  ).length;

  // Para vacantes usamos la revisión activa más reciente por (evento, ministerio): draft si existe, sino published
  const latestRevByKey = new Map<string, SupabasePlanningRevisionRow>();
  for (const r of revisions) {
    const key = `${r.event_id}::${r.ministry_id}`;
    const existing = latestRevByKey.get(key);
    if (!existing || r.status === 'draft') {
      latestRevByKey.set(key, r);
    }
  }
  const activeRevisionIds = Array.from(latestRevByKey.values()).map((r) => r.id);

  const [pubAssignRes, activeReqRes, activeAssignRes] = await Promise.all([
    publishedRevIds.length > 0
      ? client
          .from('assignments')
          .select(ASSIGNMENT_SAFE_SELECT_COLUMNS)
          .in('planning_revision_id', publishedRevIds)
      : Promise.resolve({ data: [], error: null }),
    activeRevisionIds.length > 0
      ? client
          .from('event_requirements')
          .select(EVENT_REQUIREMENT_SELECT_COLUMNS)
          .in('planning_revision_id', activeRevisionIds)
      : Promise.resolve({ data: [], error: null }),
    activeRevisionIds.length > 0
      ? client
          .from('assignments')
          .select(ASSIGNMENT_SAFE_SELECT_COLUMNS)
          .in('planning_revision_id', activeRevisionIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (pubAssignRes.error) {
    throw new Error(translateSupabaseServiceError(pubAssignRes.error.message));
  }
  if (activeReqRes.error) {
    throw new Error(translateSupabaseServiceError(activeReqRes.error.message));
  }
  if (activeAssignRes.error) {
    throw new Error(translateSupabaseServiceError(activeAssignRes.error.message));
  }

  const pubAssignments = (pubAssignRes.data ?? []) as SupabasePublicAssignmentRow[];
  const pendingConfirmationsCount = pubAssignments.filter(
    (a) => a.status === 'pending' && Boolean(a.user_id)
  ).length;
  const rejectedShiftsCount = pubAssignments.filter((a) => a.status === 'rejected').length;

  const activeReqs = (activeReqRes.data ?? []) as SupabaseEventRequirementRow[];
  const activeAssigns = (activeAssignRes.data ?? []) as SupabasePublicAssignmentRow[];

  let vacanciesCount = 0;
  for (const req of activeReqs) {
    const occupied = activeAssigns.filter(
      (a) =>
        a.planning_revision_id === req.planning_revision_id &&
        a.service_role_id === req.service_role_id &&
        Boolean(a.user_id) &&
        (a.status === 'pending' ||
          a.status === 'confirmed' ||
          a.status === 'replacement_requested')
    ).length;
    if (occupied < req.required_count) {
      vacanciesCount += req.required_count - occupied;
    }
  }

  const pendingReqs = (pendingRepRes.data ?? []) as SupabaseReplacementRequestRow[];
  const pubById: Record<UUID, SupabasePublicAssignmentRow> = {};
  for (const a of pubAssignments) pubById[a.id] = a;

  // Filtrar solicitudes que pertenecen a ministerios administrables por el líder
  const manageableSet = new Set(input.manageableMinistryIds);
  const missingReqAssignmentIds = pendingReqs
    .map((r) => r.assignment_id)
    .filter((id) => !pubById[id]);

  if (missingReqAssignmentIds.length > 0) {
    const { data: extraAssigns } = await client
      .from('assignments')
      .select(ASSIGNMENT_SAFE_SELECT_COLUMNS)
      .in('id', missingReqAssignmentIds);
    for (const a of (extraAssigns ?? []) as SupabasePublicAssignmentRow[]) {
      pubById[a.id] = a;
    }
  }

  const scopedPendingReqs = pendingReqs.filter((r) => {
    const a = pubById[r.assignment_id];
    if (!a) return input.isAdmin;
    return input.isAdmin || manageableSet.has(a.ministry_id);
  });

  return {
    pendingConfirmationsCount,
    rejectedShiftsCount,
    vacanciesCount,
    pendingPlanningsCount,
    pendingReplacementRequestsCount: scopedPendingReqs.length,
    recentPendingReplacements: scopedPendingReqs.slice(0, 5).map((req) => {
      const a = pubById[req.assignment_id] ?? null;
      return {
        request: req,
        assignment: a,
        event: a ? eventsById[a.event_id] ?? null : null,
      };
    }),
  };
}

export async function requestSupabaseReplacement(input: {
  assignmentId: UUID;
  proposedUserId?: UUID | null;
  reason?: string | null;
}): Promise<unknown> {
  const client = getSupabaseClient();
  const params = buildRequestReplacementRpcParams(input);
  const { data, error } = await client.rpc('vc_request_replacement', params);
  if (error) {
    throw new Error(translateSupabaseServiceError(error.message));
  }
  return data;
}

export async function resolveSupabaseReplacement(input: {
  requestId: UUID;
  approved: boolean;
  replacementUserId?: UUID | null;
}): Promise<unknown> {
  const client = getSupabaseClient();
  const params = buildResolveReplacementRpcParams(input);
  const { data, error } = await client.rpc('vc_resolve_replacement', params);
  if (error) {
    throw new Error(translateSupabaseServiceError(error.message));
  }
  return data;
}

export async function replaceSupabaseAssignmentDirect(input: {
  assignmentId: UUID;
  replacementUserId: UUID;
}): Promise<unknown> {
  const client = getSupabaseClient();
  const params = buildReplaceAssignmentRpcParams(input);
  const { data, error } = await client.rpc('vc_replace_assignment', params);
  if (error) {
    throw new Error(translateSupabaseServiceError(error.message));
  }
  return data;
}
