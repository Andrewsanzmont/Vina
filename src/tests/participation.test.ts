import { describe, expect, it, vi } from 'vitest';
import { toggleParticipation, type Entry } from '../services/participation';
import {
  submitSupabaseJoinRequest,
  cancelSupabaseJoinRequest,
} from '../services/supabase/supabaseMinistriesService';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../lib/supabaseClient', () => ({ getSupabaseClient: () => ({ rpc }) }));

function entry(kind: Entry['kind'], id: string, parent?: string): Entry {
  return {
    key: kind + '/' + id,
    kind,
    id,
    parent,
    initial: false,
    group: '',
    label: id,
    ministry: id === 'otro' ? 'otro' : 'prod',
  };
}
const rows = [
  entry('member', 'prod'),
  entry('member', 'otro'),
  entry('area', 'data', 'member/prod'),
  entry('area_leader', 'data', 'area/data'),
  entry('area', 'audio', 'member/prod'),
  entry('role', 'proyeccion', 'area/data'),
  entry('team', 't', 'area/audio'),
  entry('team_leader', 't', 'team/t'),
];
const all = new Set(rows.map((r) => r.key));
describe('Participación en ministerios', () => {
  it('permite nombrar una líder de Data sin solicitud ni permiso sobre Audio', () => {
    expect(toggleParticipation(rows, new Set(), 'area_leader/data', true)).toEqual(
      new Set(['member/prod', 'area/data', 'area_leader/data']),
    );
  });
  it('permite retirar solo un liderazgo sin perder el servicio', () => {
    const next = toggleParticipation(rows, all, 'area_leader/data', false);
    expect(next.has('role/proyeccion')).toBe(true);
    expect(next.has('area/data')).toBe(true);
    expect(next.has('area_leader/data')).toBe(false);
  });
  it('retira funciones dependientes sin tocar otro ministerio o subárea', () => {
    expect(toggleParticipation(rows, all, 'area/data', false)).toEqual(
      new Set(['member/prod', 'member/otro', 'area/audio', 'team/t', 'team_leader/t']),
    );
    expect(toggleParticipation(rows, all, 'member/prod', false)).toEqual(new Set(['member/otro']));
  });
  it('incluye un equipo y su subárea sin exigir pasos separados', () => {
    expect(toggleParticipation(rows, new Set(['member/otro']), 'team_leader/t', true)).toEqual(
      new Set(['member/prod', 'member/otro', 'area/audio', 'team/t', 'team_leader/t']),
    );
  });
  it('deja que Supabase determine autor y organización de la solicitud', async () => {
    rpc.mockReturnValueOnce({ single: async () => ({ data: { id: 'r' }, error: null }) });
    await submitSupabaseJoinRequest({ ministryId: 'prod', userId: 'x', organizationId: 'org' });
    expect(rpc).toHaveBeenLastCalledWith('vc_submit_my_ministry_request', { p_ministry_id: 'prod' });
  });
  it('no informa éxito si se intenta cancelar una solicitud ajena o resuelta', async () => {
    rpc.mockResolvedValueOnce({
      error: { message: 'La solicitud ya no está pendiente o no te pertenece.' },
    });
    await expect(cancelSupabaseJoinRequest({ requestId: 'r', userId: 'x' })).rejects.toThrow(
      'no te pertenece',
    );
    expect(rpc).toHaveBeenLastCalledWith('vc_cancel_my_ministry_request', { p_request_id: 'r' });
  });
});
