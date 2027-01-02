import type {
  SupabasePlanningRevisionRow as Revision,
  SupabaseServiceRoleRow as Role,
  SupabaseEventRequirementRow as Requirement,
} from '../../types/domain';

export type Scope = string | null;
export type Version = 'draft' | 'published';
export const revisionKey = (event: string, area: Scope) => event + '/' + (area ?? 'none');

export function indexRevisions(revisions: Revision[], ministry: string, areaFilter: string) {
  const index = new Map<string, Partial<Record<Version, Revision>>>();
  for (const revision of revisions) {
    if (revision.ministry_id !== ministry) continue;
    const area = revision.area_id ?? null;
    if (areaFilter !== 'all' && (area ?? 'none') !== areaFilter) continue;
    if (revision.status !== 'draft' && revision.status !== 'published') continue;
    const key = revisionKey(revision.event_id, area);
    const pair = index.get(key) ?? {};
    pair[revision.status] = revision;
    index.set(key, pair);
  }
  return index;
}

export function shownRevision(pair: Partial<Record<Version, Revision>> | undefined, mode?: Version) {
  return (mode === 'published' ? pair?.published : pair?.draft) ?? pair?.draft ?? pair?.published;
}

// The catalog defines the rows. Only actual requirements define slots, including
// multiple teams on the same role. Never synthesize requirements from another date.
export function catalogGroups(
  areas: { id: string; name: string }[],
  roles: Role[],
  areaFilter: string,
  relevant: Revision[],
  requirements: Record<string, Requirement[]>,
  teamFilter: string
) {
  const configured = new Set<string>();
  for (const r of relevant) {
    for (const req of requirements[r.id] ?? []) {
      if (teamFilter === 'all' || (req.team_id ?? 'none') === teamFilter)
        configured.add(req.service_role_id);
    }
  }
  const groups: { id: Scope; name: string }[] = [...areas, { id: null, name: 'Sin subárea' }];
  return groups
    .filter((a) => areaFilter === 'all' || areaFilter === (a.id ?? 'none'))
    .map((a) => ({
      ...a,
      roles: roles
        .filter(
          (role) =>
            (role.area_id ?? null) === a.id &&
            (configured.has(role.id) || (role.status === 'active' && teamFilter === 'all'))
        )
        .sort((x, y) => x.name.localeCompare(y.name, 'es')),
    }))
    .filter((a) => a.roles.length > 0 || teamFilter === 'all');
}

export function offsetDate(ymd: string, days: number) {
  const date = new Date(ymd + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

type Meeting = { event: { id: string }; startLocal: { dateLocal: string } };
export function pickMeeting<T extends Meeting>(meetings: T[], id: string, day: string) {
  return (
    meetings.find((m) => m.event.id === id && m.startLocal.dateLocal === day) ??
    meetings.find((m) => m.startLocal.dateLocal === day) ??
    meetings.find((m) => m.startLocal.dateLocal >= day) ??
    meetings[0]
  );
}

export type PeriodScope = 'meeting' | 'day' | 'week' | 'month' | 'year' | 'custom';
export function periodMeetings<T extends Meeting>(
  meetings: T[],
  filter: {
    scope: PeriodScope;
    meetingId: string;
    day: string;
    weekStart: string;
    month: string;
    year: string;
    from: string;
    to: string;
  }
): T[] {
  const { scope, meetingId, day, weekStart, month, year, from, to } = filter;
  if (scope === 'meeting') {
    const target = meetingId || pickMeeting(meetings, '', day)?.event.id;
    return meetings.filter((m) => m.event.id === target);
  }
  const end = scope === 'week' ? offsetDate(weekStart, 7) : '';
  return meetings.filter(({ startLocal: { dateLocal: date } }) => {
    switch (scope) {
      case 'day':
        return date === day;
      case 'week':
        return date >= weekStart && date < end;
      case 'month':
        return !!month && date.startsWith(month);
      case 'year':
        return !!year && date.startsWith(year);
      case 'custom':
        return !!from && date >= from && date <= to;
    }
  });
}
