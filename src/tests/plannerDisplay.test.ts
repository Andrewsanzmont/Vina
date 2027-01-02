import { it, expect, describe, vi } from 'vitest';
import {
  catalogGroups,
  indexRevisions,
  offsetDate,
  periodMeetings,
  pickMeeting,
  revisionKey,
  shownRevision,
} from '../features/scheduling/plannerDisplay';
import type {
  SupabasePlanningRevisionRow as Rev,
  SupabaseEventRequirementRow as Req,
  SupabaseServiceRoleRow as Role,
} from '../types/domain';
import { utcIsoToLocalSantiago } from '../utils/datetime';
import { fetchSupabasePlanningBundle } from '../services/supabase/supabasePlanningService';
import { getSupabaseClient } from '../lib/supabaseClient';

vi.mock('../lib/supabaseClient', () => ({ getSupabaseClient: vi.fn() }));

const meetings = ['03T12:30', '03T15:00', '10T12:30', '11T01:30'].map((suffix, i) => ({
  event: { id: 'e' + i },
  startLocal: utcIsoToLocalSantiago('2027-01-' + suffix + ':00Z'),
}));
const base = {
  meetingId: 'e1',
  day: '2027-01-03',
  weekStart: '2027-01-03',
  month: '2027-01',
  year: '2027',
  from: '2027-01-03',
  to: '2027-01-10',
};
const rev = (
  id: string,
  area_id: string | null,
  status = 'draft',
  event_id = 'e0',
  ministry_id = 'prod'
) => ({ id, area_id, status, event_id, ministry_id }) as Rev;
const revisions = [
  rev('audio', 'a'),
  rev('original', 'a', 'published'),
  rev('stream', 's'),
  rev('late', 's', 'published', 'e1'),
  rev('general', null),
  rev('other', 'a', 'draft', 'e0', 'other'),
  rev('old', 's', 'superseded'),
];
const roles = [
  { id: 'dir', area_id: 's', status: 'active', name: 'Director' },
  { id: 'sound', area_id: 'a', status: 'active', name: 'Control' },
  { id: 'retired', area_id: 's', status: 'archived', name: 'Antigua' },
] as Role[];
const areas = [
  { id: 's', name: 'Streaming' },
  { id: 'a', name: 'Audio' },
];
const reqs = {
  stream: [
    { service_role_id: 'dir', team_id: 't' },
    { service_role_id: 'dir', team_id: 'u' },
  ] as Req[],
};

describe('Planificador por fecha y subárea', () => {
  it('mantiene ambas reuniones del domingo y permite ir solo a las 12:00', () => {
    expect(periodMeetings(meetings, { ...base, scope: 'day' })).toEqual(meetings.slice(0, 2));
    expect(periodMeetings(meetings, { ...base, scope: 'meeting' })).toEqual([meetings[1]]);
    expect(pickMeeting(meetings, 'e1', base.day)).toBe(meetings[1]);
  });
  it('pasa de mes a día sin volver al primer domingo y usa la fecha chilena', () => {
    const month = periodMeetings(meetings, { ...base, scope: 'month' });
    const focus = pickMeeting(month, 'e2', '2027-01-10');
    expect(focus).toBe(meetings[2]);
    expect(periodMeetings(month, { ...base, scope: 'day', day: focus!.startLocal.dateLocal })).toEqual(
      meetings.slice(2)
    );
    expect(periodMeetings(meetings, { ...base, scope: 'day', day: '2027-01-04' })).toEqual([]);
  });
  it('incluye los extremos del rango y solo siete días por semana', () => {
    expect(periodMeetings(meetings, { ...base, scope: 'week' })).toEqual(meetings.slice(0, 2));
    for (const scope of ['year', 'custom'] as const)
      expect(periodMeetings(meetings, { ...base, scope })).toEqual(meetings);
    expect(offsetDate('2027-01-03', 7)).toBe('2027-01-10');
    expect(offsetDate('2027-01-01', -1)).toBe('2026-12-31');
  });
  it('combina borradores y publicadas sin cruzar subáreas, reuniones ni ministerios', () => {
    const index = indexRevisions(revisions, 'prod', 'all');
    expect(index.size).toBe(4);
    const audio = index.get(revisionKey('e0', 'a'));
    expect(shownRevision(audio)?.id).toBe('audio');
    expect(shownRevision(audio, 'published')?.id).toBe('original');
    expect(shownRevision(index.get(revisionKey('e0', 's')))?.id).toBe('stream');
    expect(shownRevision(index.get(revisionKey('e1', 's')))?.id).toBe('late');
  });
  it('distingue un filtro de subárea de Sin subárea', () => {
    expect([...indexRevisions(revisions, 'prod', 's').keys()]).toEqual(['e0/s', 'e1/s']);
    expect([...indexRevisions(revisions, 'prod', 'none').keys()]).toEqual(['e0/none']);
  });
  it('Director se ofrece sin crear cupos al navegar y no se repite para dos equipos', () => {
    const empty: Record<string, Req[]> = {};
    expect(catalogGroups(areas, roles, 's', [], empty, 'all')[0].roles).toEqual([roles[0]]);
    expect(empty).toEqual({});
    expect(catalogGroups(areas, roles, 's', revisions, reqs, 'all')[0].roles).toEqual([roles[0]]);
  });
  it('filtra por equipo sin inventar vacantes y conserva requisitos de roles archivados', () => {
    expect(catalogGroups(areas, roles, 'all', revisions, reqs, 'x')).toHaveLength(0);
    expect(catalogGroups(areas, roles, 'all', revisions, reqs, 't').map((g) => g.id)).toEqual(['s']);
    const config = { stream: [{ service_role_id: 'retired' } as Req] };
    expect(catalogGroups(areas, roles, 's', revisions, config, 'all')[0].roles).toContain(roles[2]);
  });
  it('recupera todas las páginas del planificador anual, incluidos cupos y asignaciones', async () => {
    const rows = Array.from({ length: 1001 }, (_, i) => ({
      id: String(i),
      event_id: String(i),
      planning_revision_id: '0',
      starts_at: '2027-01-01T15:00:00Z',
    }));
    const client = {
      from(table: string) {
        let data = table === 'publication_batches' ? [] : rows;
        return {
          select() {
            return this;
          },
          eq() {
            return this;
          },
          order() {
            return this;
          },
          limit() {
            return { data, error: null };
          },
          in(key: string, ids: string[]) {
            if (key === 'planning_revision_id')
              data = data.filter((r) => ids.includes(r.planning_revision_id));
            if (key === 'id') return { data: data.filter((r) => ids.includes(r.id)), error: null };
            return this;
          },
          range(start: number, end: number) {
            return { data: data.slice(start, end + 1), error: null };
          },
        };
      },
    };
    vi.mocked(getSupabaseClient).mockReturnValue(
      client as unknown as ReturnType<typeof getSupabaseClient>
    );
    const bundle = await fetchSupabasePlanningBundle({ organizationId: 'org', ministryId: 'prod' });
    for (const result of [
      bundle.eventMinistries,
      bundle.events,
      bundle.revisions,
      bundle.requirements,
      bundle.assignments,
    ]) {
      expect(result).toHaveLength(rows.length);
      expect(new Set(result.map((row) => row.id)).size).toBe(rows.length);
    }
  });
});
