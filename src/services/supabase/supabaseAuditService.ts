import { MAIN_ORGANIZATION_ID } from '../../lib/env';
import { getSupabaseClient } from '../../lib/supabaseClient';
import type { SupabaseAuditLogRow, SupabaseProfileRow, UUID } from '../../types/domain';
import { addDaysLocal, localSantiagoToUtcIso } from '../../utils/datetime';
import { translateSupabaseServiceError } from './supabasePersonalCalendarService';

export const AUDIT_LOGS_PAGE_SIZE = 25;

// Proyección principal segura: nunca consulta old_values, new_values ni metadata completos
export const AUDIT_LOG_SAFE_SELECT_COLUMNS =
  'id, organization_id, actor_user_id, ministry_id, action, entity_type, entity_id, description, created_at';

export interface AuditLogFilters {
  dateFrom?: string;
  dateTo?: string;
  action?: string;
  ministryId?: string;
}

export interface FetchAuditLogsPageResult {
  items: SupabaseAuditLogRow[];
  profilesById: Record<UUID, SupabaseProfileRow>;
  totalCount: number;
  page: number;
  pageSize: number;
}

export function buildAuditDateUtcBounds(filters: {
  dateFrom?: string;
  dateTo?: string;
}): { startUtc?: string; endExclusiveUtc?: string } {
  const startUtc =
    filters.dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(filters.dateFrom)
      ? localSantiagoToUtcIso(filters.dateFrom, '00:00')
      : undefined;
  const endExclusiveUtc =
    filters.dateTo && /^\d{4}-\d{2}-\d{2}$/.test(filters.dateTo)
      ? localSantiagoToUtcIso(addDaysLocal(filters.dateTo, 1), '00:00')
      : undefined;

  if (startUtc && endExclusiveUtc && Date.parse(startUtc) >= Date.parse(endExclusiveUtc)) {
    throw new Error('La fecha "Hasta" debe ser igual o posterior a la fecha "Desde".');
  }

  return { startUtc, endExclusiveUtc };
}

export async function fetchSupabaseAuditLogsPage(input: {
  organizationId?: UUID;
  page: number;
  pageSize?: number;
  filters?: AuditLogFilters;
}): Promise<FetchAuditLogsPageResult> {
  const client = getSupabaseClient();
  const orgId = input.organizationId ?? MAIN_ORGANIZATION_ID;
  const pageSize = input.pageSize ?? AUDIT_LOGS_PAGE_SIZE;
  const safePage = Math.max(1, Math.trunc(input.page));
  const from = (safePage - 1) * pageSize;
  const to = from + pageSize - 1;
  const filters = input.filters ?? {};

  const { startUtc, endExclusiveUtc } = buildAuditDateUtcBounds({
    dateFrom: filters.dateFrom,
    dateTo: filters.dateTo,
  });

  let query = client
    .from('audit_logs')
    .select(AUDIT_LOG_SAFE_SELECT_COLUMNS, { count: 'exact' })
    .eq('organization_id', orgId);

  if (startUtc) {
    query = query.gte('created_at', startUtc);
  }
  if (endExclusiveUtc) {
    query = query.lt('created_at', endExclusiveUtc);
  }
  if (filters.ministryId && filters.ministryId !== 'all') {
    query = query.eq('ministry_id', filters.ministryId);
  }
  if (filters.action && filters.action.trim()) {
    query = query.ilike('action', `%${filters.action.trim()}%`);
  }

  const { data, count, error } = await query
    .order('created_at', { ascending: false })
    .range(from, to);

  if (error) {
    throw new Error(translateSupabaseServiceError(error.message));
  }

  const items = (data ?? []) as SupabaseAuditLogRow[];
  const actorIds = Array.from(
    new Set(items.map((item) => item.actor_user_id).filter((x): x is UUID => Boolean(x)))
  );

  const profilesById: Record<UUID, SupabaseProfileRow> = {};
  if (actorIds.length > 0) {
    const { data: profilesData, error: profilesError } = await client
      .from('profiles')
      .select('id, full_name, avatar_url, created_at, updated_at')
      .in('id', actorIds);

    if (profilesError) {
      throw new Error(translateSupabaseServiceError(profilesError.message));
    }

    for (const prof of (profilesData ?? []) as SupabaseProfileRow[]) {
      profilesById[prof.id] = prof;
    }
  }

  return {
    items,
    profilesById,
    totalCount: count ?? 0,
    page: safePage,
    pageSize,
  };
}
