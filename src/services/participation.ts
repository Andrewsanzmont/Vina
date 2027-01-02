import type { SupabaseMinistriesBundle } from './supabase/supabaseMinistriesService';

type Kind = 'member' | 'ministry_leader' | 'area' | 'area_leader' | 'role' | 'team' | 'team_leader';
export interface Entry {
  key: string;
  ministry: string;
  kind: Kind;
  id: string;
  label: string;
  parent?: string;
  initial: boolean;
  group: string;
}
export function participationEntries(
  data: Omit<SupabaseMinistriesBundle, 'activeUsers' | 'profilesById' | 'joinRequests'>,
  userId: string,
) {
  const rows: Entry[] = [];
  const active = (r: { user_id: string; status: string }) =>
    r.user_id === userId && r.status === 'active';
  const permissions = data.permissionAssignments.filter((p) => p.user_id === userId);
  for (const m of data.ministries.filter((m) => m.status === 'active')) {
    const add = (
      kind: Kind,
      id: string,
      label: string,
      initial: boolean,
      parent?: string,
      group = 'Ministerio',
    ) => rows.push({ key: kind + '/' + id, ministry: m.id, kind, id, label, initial, parent, group });
    const root = 'member/' + m.id;
    const leads = (kind: Kind, id: string) =>
      permissions.some(
        (p) =>
          p.ministry_id === m.id &&
          p.permission === kind &&
          (p.team_id ?? p.area_id ?? p.ministry_id) === id,
      );
    add(
      'member',
      m.id,
      'Servidor del ministerio',
      data.ministryMemberships.some((x) => active(x) && x.ministry_id === m.id),
    );
    add('ministry_leader', m.id, 'Líder del ministerio', leads('ministry_leader', m.id), root);
    const here = (x: { ministry_id: string; status: string }) =>
      x.ministry_id === m.id && x.status === 'active';
    for (const a of [null, ...data.areas.filter(here)]) {
      const group = a ? 'Subárea · ' + a.name : 'Sin subárea';
      const parent = a ? 'area/' + a.id : root;
      if (a) {
        add(
          'area',
          a.id,
          'Servidor de ' + a.name,
          data.areaMemberships.some((x) => active(x) && x.area_id === a.id),
          root,
          group,
        );
        add('area_leader', a.id, 'Líder de ' + a.name, leads('area_leader', a.id), parent, group);
      }
      for (const r of data.serviceRoles.filter((r) => here(r) && r.area_id === (a?.id ?? null))) {
        add(
          'role',
          r.id,
          'Función · ' + r.name,
          data.userServiceRoles.some((x) => active(x) && x.service_role_id === r.id),
          parent,
          group,
        );
      }
      for (const t of data.teams.filter((t) => here(t) && t.area_id === (a?.id ?? null))) {
        add(
          'team',
          t.id,
          'Equipo · ' + t.name,
          data.teamMemberships.some((x) => active(x) && x.team_id === t.id),
          parent,
          group,
        );
        add(
          'team_leader',
          t.id,
          'Jefe de equipo · ' + t.name,
          leads('team_leader', t.id),
          'team/' + t.id,
          group,
        );
      }
    }
  }
  return rows;
}

// Seleccionar una responsabilidad incluye sus membresías. Retirarla conserva las demás.
export function toggleParticipation(
  rows: Entry[],
  selected: Set<string>,
  key: string,
  enabled: boolean,
) {
  const next = new Set(selected);
  function update(k: string) {
    const row = rows.find((x) => x.key === k);
    if (!row) return;
    if (enabled) {
      next.add(k);
      if (row.parent) update(row.parent);
    } else {
      next.delete(k);
      rows.filter((x) => x.parent === k).forEach((x) => update(x.key));
    }
  }
  update(key);
  return next;
}
