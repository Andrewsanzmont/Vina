-- Viña Connect. Ejecutar completo tras instalar la planificación por subárea.
-- Simulación por defecto. Para instalar, sustituir solo el ROLLBACK final por COMMIT.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

DO $check$
DECLARE sig text;
BEGIN
  FOREACH sig IN ARRAY ARRAY[
    'vc_private.is_admin(uuid)','vc_private.is_active_member(uuid)',
    'public.vc_add_ministry_member(uuid,uuid)','public.vc_archive_ministry_member(uuid,uuid)',
    'public.vc_set_area_member(uuid,uuid,boolean)','public.vc_set_area_leader(uuid,uuid,boolean)',
    'public.vc_set_ministry_leader(uuid,uuid,boolean)','public.vc_set_service_role(uuid,uuid,boolean)',
    'public.vc_set_team_member(uuid,uuid,boolean)','public.vc_set_team_leader(uuid,uuid,boolean)'
  ] LOOP
    IF to_regprocedure(sig) IS NULL THEN RAISE EXCEPTION 'Falta la función %',sig; END IF;
  END LOOP;
END $check$;

CREATE OR REPLACE FUNCTION public.vc_submit_my_ministry_request(p_ministry_id uuid)
RETURNS public.ministry_join_requests LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $body$
DECLARE
  actor uuid := auth.uid();
  org uuid;
  req public.ministry_join_requests%ROWTYPE;
BEGIN
  SELECT organization_id INTO org FROM public.ministries
    WHERE id=p_ministry_id AND status='active' FOR SHARE;
  IF actor IS NULL OR org IS NULL OR vc_private.is_active_member(org) IS NOT TRUE THEN
    RAISE EXCEPTION 'Se requiere una cuenta activa en la organización del ministerio.';
  END IF;
  PERFORM 1 FROM public.organization_memberships WHERE organization_id=org
    AND user_id=actor AND status='active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La cuenta no está activa.'; END IF;
  IF EXISTS (SELECT 1 FROM public.ministry_memberships WHERE ministry_id=p_ministry_id
      AND user_id=actor AND status='active') THEN
    RAISE EXCEPTION 'Ya perteneces a este ministerio.';
  END IF;
  SELECT * INTO req FROM public.ministry_join_requests
    WHERE ministry_id=p_ministry_id AND user_id=actor AND status='pending' FOR UPDATE;
  IF FOUND THEN RETURN req; END IF;
  INSERT INTO public.ministry_join_requests(organization_id,ministry_id,user_id,status)
    VALUES(org,p_ministry_id,actor,'pending') RETURNING * INTO req;
  RETURN req;
END $body$;

CREATE OR REPLACE FUNCTION public.vc_cancel_my_ministry_request(p_request_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $body$
BEGIN
  UPDATE public.ministry_join_requests SET status='cancelled',resolved_at=now(),resolved_by=auth.uid()
    WHERE id=p_request_id AND user_id=auth.uid() AND status='pending'
      AND vc_private.is_active_member(organization_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'La solicitud ya no está pendiente o no te pertenece.'; END IF;
END $body$;

-- El cliente envía solo diferencias. Cada lote se aplica en una única transacción.
CREATE OR REPLACE FUNCTION public.vc_admin_participation(p_user_id uuid,p_changes jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $body$
DECLARE
  actor uuid := auth.uid();
  org uuid;
  item record;
  parent_area uuid;
  applied integer := 0;
BEGIN
  IF actor IS NULL OR p_user_id IS NULL OR jsonb_typeof(p_changes) IS DISTINCT FROM 'array'
    THEN RAISE EXCEPTION 'Solicitud inválida.'; END IF;
  IF jsonb_array_length(p_changes) NOT BETWEEN 1 AND 500 OR EXISTS (
    SELECT FROM jsonb_array_elements(p_changes) e WHERE
      jsonb_typeof(e->'enabled') IS DISTINCT FROM 'boolean' OR
      e->>'kind' IS NULL OR e->>'id' IS NULL OR e->>'ministry' IS NULL
  ) OR EXISTS (SELECT FROM jsonb_to_recordset(p_changes) x(kind text,id uuid)
               GROUP BY kind,id HAVING count(*)>1)
    THEN RAISE EXCEPTION 'Revisa los cambios duplicados o incompletos.'; END IF;
  SELECT organization_id INTO org FROM public.ministries WHERE id=(p_changes->0->>'ministry')::uuid;
  IF org IS NULL OR vc_private.is_admin(org) IS NOT TRUE OR vc_private.is_active_member(org) IS NOT TRUE
    THEN RAISE EXCEPTION 'Solo administración general puede gestionar la participación.'; END IF;
  PERFORM 1 FROM public.organization_memberships WHERE organization_id=org
    AND user_id=p_user_id AND status='active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Elige una persona activa de tu organización.'; END IF;
  FOR item IN
    SELECT * FROM jsonb_to_recordset(p_changes) x(ministry uuid,kind text,id uuid,enabled boolean)
    ORDER BY ministry, enabled,
      (CASE kind WHEN 'member' THEN 1 WHEN 'area' THEN 2 WHEN 'team' THEN 3
        WHEN 'role' THEN 4 ELSE 5 END) * (CASE WHEN enabled THEN 1 ELSE -1 END), id
  LOOP
    PERFORM 1 FROM public.ministries WHERE id=item.ministry AND organization_id=org
      AND status='active' FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Ministerio no disponible en esta organización.'; END IF;
    parent_area := NULL;
    IF item.kind IN ('member','ministry_leader') THEN
      IF item.id <> item.ministry THEN RAISE EXCEPTION 'Ministerio incorrecto.'; END IF;
    ELSIF item.kind IN ('area','area_leader') THEN
      parent_area := item.id;
    ELSIF item.kind IN ('team','team_leader') THEN
      SELECT area_id INTO parent_area FROM public.teams WHERE id=item.id
        AND ministry_id=item.ministry AND status='active' FOR SHARE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Equipo no disponible para este ministerio.'; END IF;
    ELSIF item.kind='role' THEN
      SELECT area_id INTO parent_area FROM public.service_roles WHERE id=item.id
        AND ministry_id=item.ministry AND status='active' FOR SHARE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Función no disponible para este ministerio.'; END IF;
    ELSE RAISE EXCEPTION 'Tipo de participación no admitido.';
    END IF;
    IF parent_area IS NOT NULL THEN
      PERFORM 1 FROM public.ministry_areas WHERE id=parent_area AND ministry_id=item.ministry
        AND status='active' FOR SHARE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Subárea no disponible para este ministerio.'; END IF;
    END IF;
    IF NOT item.enabled AND item.kind IN ('member','area','role','team') AND EXISTS (
      SELECT FROM public.assignments a JOIN public.planning_revisions r ON r.id=a.planning_revision_id
      JOIN public.event_requirements er ON er.id=a.event_requirement_id
      JOIN public.events ev ON ev.id=a.event_id
      WHERE a.user_id=p_user_id AND a.ministry_id=item.ministry AND a.ends_at>now()
        AND ev.status='scheduled' AND r.status IN ('draft','published')
        AND a.status IN ('pending','confirmed','replacement_requested')
        AND (item.kind='member' OR (item.kind='area' AND r.area_id=item.id)
          OR (item.kind='role' AND a.service_role_id=item.id) OR (item.kind='team' AND er.team_id=item.id))
    ) THEN RAISE EXCEPTION 'Hay turnos vigentes afectados. Reasígnalos antes de retirar esta participación.'; END IF;
    CASE item.kind
      WHEN 'member' THEN
        IF item.enabled THEN PERFORM public.vc_add_ministry_member(item.id,p_user_id);
        ELSE PERFORM public.vc_archive_ministry_member(item.id,p_user_id); END IF;
      WHEN 'ministry_leader' THEN PERFORM public.vc_set_ministry_leader(item.id,p_user_id,item.enabled);
      WHEN 'area' THEN PERFORM public.vc_set_area_member(item.id,p_user_id,item.enabled);
      WHEN 'area_leader' THEN PERFORM public.vc_set_area_leader(item.id,p_user_id,item.enabled);
      WHEN 'team' THEN PERFORM public.vc_set_team_member(item.id,p_user_id,item.enabled);
      WHEN 'team_leader' THEN PERFORM public.vc_set_team_leader(item.id,p_user_id,item.enabled);
      WHEN 'role' THEN PERFORM public.vc_set_service_role(item.id,p_user_id,item.enabled);
    END CASE;
    applied := applied+1;
  END LOOP;
  INSERT INTO public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,new_values)
    VALUES(org,actor,'admin_participation','profile',p_user_id,jsonb_build_object('changes',p_changes));
  RETURN applied;
END $body$;

REVOKE ALL ON FUNCTION public.vc_submit_my_ministry_request(uuid),public.vc_cancel_my_ministry_request(uuid),
  public.vc_admin_participation(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.vc_submit_my_ministry_request(uuid),public.vc_cancel_my_ministry_request(uuid),
  public.vc_admin_participation(uuid,jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
SELECT proname AS funcion,has_function_privilege('anon',oid,'execute') AS anon,
  has_function_privilege('authenticated',oid,'execute') AS autenticado
FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN
 ('vc_submit_my_ministry_request','vc_cancel_my_ministry_request','vc_admin_participation')
ORDER BY proname;
ROLLBACK;
