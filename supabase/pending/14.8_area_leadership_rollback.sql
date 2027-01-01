-- ============================================================================
-- VIÑA CONNECT — REVERSIÓN DE 14.8 (LIDERAZGO Y PLANIFICACIÓN POR SUBÁREAS)
-- ============================================================================
-- Script independiente de reversión hacia el estado exacto previo a 14.8
-- (con continuidad de servicio 14.7 activa y snapshot 14.4B).
--
-- SEGURIDAD:
--   - Aborta automáticamente si existen permisos area_leader activos.
--   - Aborta automáticamente si no es posible consolidar revisiones
--     publicadas sin pérdida de información (lotes o autores distintos).
--   - Preserva todos los IDs de event_requirements y assignments.
--   - Termina con ROLLBACK por defecto. Cambiar a COMMIT solo tras validar.
-- ============================================================================

BEGIN;

SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '120s';

-- ============================================================================
-- 1. PROTECCIÓN DE DATOS CREADOS POSTERIORMENTE A 14.8
-- ============================================================================

DO $rollback_guards$
DECLARE
    v_area_leaders bigint;
    v_conflicting_published bigint;
    v_extra_area_members bigint;
    v_has_area_col boolean;
BEGIN
    SELECT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'planning_revisions'
          AND column_name = 'area_id'
    ) INTO v_has_area_col;

    IF NOT v_has_area_col THEN
        RAISE EXCEPTION 'ROLLBACK ABORTADO: 14.8 no parece estar instalada (planning_revisions.area_id no existe).';
    END IF;

    SELECT COUNT(*) INTO v_area_leaders
    FROM public.permission_assignments
    WHERE permission = 'area_leader';

    IF v_area_leaders > 0 THEN
        RAISE EXCEPTION 'ROLLBACK ABORTADO: existen % permisos area_leader activos. Retíralos explícitamente antes de revertir.', v_area_leaders;
    END IF;

    SELECT COUNT(*) INTO v_conflicting_published
    FROM (
        SELECT event_id, ministry_id
        FROM public.planning_revisions
        WHERE status = 'published'
        GROUP BY event_id, ministry_id
        HAVING COUNT(*) > 1
           AND (
               COUNT(DISTINCT publication_batch_id) > 1
               OR COUNT(DISTINCT published_by) > 1
           )
    ) c;

    IF v_conflicting_published > 0 THEN
        RAISE EXCEPTION 'ROLLBACK ABORTADO: existen % eventos/ministerios con múltiples revisiones publicadas de lotes distintos. No es posible consolidar sin pérdida.', v_conflicting_published;
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'ministry_area_memberships'
    ) THEN
        SELECT COUNT(*) INTO v_extra_area_members
        FROM public.ministry_area_memberships mam
        WHERE mam.status = 'active'
          AND NOT EXISTS (
              SELECT 1
              FROM public.user_service_roles usr
              JOIN public.service_roles sr ON sr.id = usr.service_role_id
              WHERE usr.user_id = mam.user_id
                AND sr.area_id = mam.area_id
                AND usr.status = 'active'
          );

        IF v_extra_area_members > 0 THEN
            RAISE EXCEPTION 'ROLLBACK ABORTADO: existen % membresías activas en ministry_area_memberships sin función activa asociada que se perderían al eliminar la tabla.', v_extra_area_members;
        END IF;
    END IF;
END $rollback_guards$;

-- ============================================================================
-- 2. RESTAURAR POLÍTICAS RLS ORIGINALES
-- ============================================================================

DROP POLICY IF EXISTS vc_ministry_area_memberships_read ON public.ministry_area_memberships;

DROP POLICY IF EXISTS vc_planning_revisions_read ON public.planning_revisions;
CREATE POLICY vc_planning_revisions_read
    ON public.planning_revisions
    FOR SELECT
    TO authenticated
    USING (
        vc_private.can_manage_ministry(ministry_id)
        OR vc_private.is_published_revision(id)
        OR (EXISTS (
            SELECT 1 FROM public.teams t
            WHERE t.ministry_id = planning_revisions.ministry_id
              AND vc_private.is_team_leader(t.id)
        ))
    );

DROP POLICY IF EXISTS vc_event_requirements_read ON public.event_requirements;
CREATE POLICY vc_event_requirements_read
    ON public.event_requirements
    FOR SELECT
    TO authenticated
    USING (
        vc_private.can_manage_ministry(ministry_id)
        OR vc_private.is_published_revision(planning_revision_id)
        OR vc_private.is_team_leader(team_id)
    );

DROP POLICY IF EXISTS vc_assignments_read ON public.assignments;
CREATE POLICY vc_assignments_read
    ON public.assignments
    FOR SELECT
    TO authenticated
    USING (
        vc_private.can_manage_ministry(ministry_id)
        OR ((user_id = auth.uid()) AND vc_private.is_released_revision(planning_revision_id))
        OR (
            vc_private.is_published_revision(planning_revision_id)
            AND status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'replacement_requested'::text])
        )
        OR (EXISTS (
            SELECT 1 FROM public.event_requirements r
            WHERE r.id = assignments.event_requirement_id
              AND vc_private.is_team_leader(r.team_id)
        ))
    );

DROP POLICY IF EXISTS vc_ministry_memberships_read ON public.ministry_memberships;
CREATE POLICY vc_ministry_memberships_read
    ON public.ministry_memberships
    FOR SELECT
    TO authenticated
    USING (
        vc_private.is_active_member(organization_id)
        AND (
            user_id = auth.uid()
            OR vc_private.can_manage_ministry(ministry_id)
        )
    );

DROP POLICY IF EXISTS vc_user_service_roles_read ON public.user_service_roles;
CREATE POLICY vc_user_service_roles_read
    ON public.user_service_roles
    FOR SELECT
    TO authenticated
    USING (
        vc_private.in_ministry_org(ministry_id)
        AND (
            user_id = auth.uid()
            OR vc_private.can_manage_ministry(ministry_id)
        )
    );

DROP POLICY IF EXISTS vc_team_memberships_read ON public.team_memberships;
CREATE POLICY vc_team_memberships_read
    ON public.team_memberships
    FOR SELECT
    TO authenticated
    USING (
        vc_private.in_ministry_org(ministry_id)
        AND (
            user_id = auth.uid()
            OR vc_private.can_manage_ministry(ministry_id)
            OR vc_private.is_team_leader(team_id)
        )
    );

DROP POLICY IF EXISTS vc_replacement_requests_read ON public.replacement_requests;
CREATE POLICY vc_replacement_requests_read
    ON public.replacement_requests
    FOR SELECT
    TO authenticated
    USING (EXISTS (
        SELECT 1
        FROM public.assignments a
        WHERE a.id = replacement_requests.assignment_id
          AND (
              vc_private.can_manage_ministry(a.ministry_id)
              OR (
                  a.user_id = auth.uid()
                  AND replacement_requests.requested_by = auth.uid()
                  AND vc_private.in_ministry_org(a.ministry_id)
              )
          )
    ));

DROP POLICY IF EXISTS vc_publication_batches_read ON public.publication_batches;
CREATE POLICY vc_publication_batches_read
    ON public.publication_batches
    FOR SELECT
    TO authenticated
    USING (vc_private.can_manage_ministry(ministry_id));

-- ============================================================================
-- 3. CONSOLIDAR REVISIONES DE planning_revisions SIN PÉRDIDA DE REQUERIMIENTOS
-- ============================================================================

DO $consolidate_revisions$
DECLARE
    v_grp record;
    v_target_id uuid;
    v_dup record;
    v_renum record;
    v_new_ver integer;
BEGIN
    ALTER TABLE public.assignments
        DROP CONSTRAINT assignments_planning_revision_id_ministry_id_service_role__fkey;

    -- Consolidar múltiples draft o published por (event_id, ministry_id)
    FOR v_grp IN
        SELECT event_id, ministry_id, status
        FROM public.planning_revisions
        WHERE status IN ('draft', 'published')
        GROUP BY event_id, ministry_id, status
        HAVING COUNT(*) > 1
    LOOP
        SELECT id INTO v_target_id
        FROM public.planning_revisions
        WHERE event_id = v_grp.event_id
          AND ministry_id = v_grp.ministry_id
          AND status = v_grp.status
        ORDER BY (area_id IS NULL) DESC, created_at ASC, id ASC
        LIMIT 1;

        FOR v_dup IN
            SELECT id
            FROM public.planning_revisions
            WHERE event_id = v_grp.event_id
              AND ministry_id = v_grp.ministry_id
              AND status = v_grp.status
              AND id <> v_target_id
        LOOP
            UPDATE public.assignments a
            SET planning_revision_id = v_target_id
            FROM public.event_requirements er
            WHERE a.event_requirement_id = er.id
              AND er.planning_revision_id = v_dup.id;

            UPDATE public.event_requirements
            SET planning_revision_id = v_target_id
            WHERE planning_revision_id = v_dup.id;

            DELETE FROM public.planning_revisions
            WHERE id = v_dup.id;
        END LOOP;
    END LOOP;

    -- Renumerar versiones únicamente si existen colisiones al quitar area_id
    FOR v_grp IN
        SELECT event_id, ministry_id
        FROM public.planning_revisions
        GROUP BY event_id, ministry_id
        HAVING COUNT(*) <> COUNT(DISTINCT version)
    LOOP
        -- Desplazar temporalmente a un rango libre alto para evitar colisiones intermedias
        v_new_ver := 10000;
        FOR v_renum IN
            SELECT id
            FROM public.planning_revisions
            WHERE event_id = v_grp.event_id
              AND ministry_id = v_grp.ministry_id
            ORDER BY created_at ASC, version ASC, id ASC
        LOOP
            v_new_ver := v_new_ver + 1;
            UPDATE public.planning_revisions SET version = v_new_ver WHERE id = v_renum.id;
        END LOOP;

        v_new_ver := 0;
        FOR v_renum IN
            SELECT id
            FROM public.planning_revisions
            WHERE event_id = v_grp.event_id
              AND ministry_id = v_grp.ministry_id
            ORDER BY version ASC
        LOOP
            v_new_ver := v_new_ver + 1;
            UPDATE public.planning_revisions SET version = v_new_ver WHERE id = v_renum.id;
        END LOOP;
    END LOOP;

    ALTER TABLE public.assignments
        ADD CONSTRAINT assignments_planning_revision_id_ministry_id_service_role__fkey
        FOREIGN KEY (planning_revision_id, ministry_id, service_role_id, event_requirement_id)
        REFERENCES public.event_requirements(planning_revision_id, ministry_id, service_role_id, id);
END $consolidate_revisions$;

-- ============================================================================
-- 4. RESTAURAR ESQUEMA, RESTRICCIONES E ÍNDICES ORIGINALES
-- ============================================================================

DROP INDEX IF EXISTS public.planning_revisions_event_ministry_area_status_idx;
DROP INDEX IF EXISTS public.planning_revisions_event_id_ministry_id_area_version_key;
DROP INDEX IF EXISTS public.planning_one_draft;
DROP INDEX IF EXISTS public.planning_one_published;

ALTER TABLE public.planning_revisions
    DROP CONSTRAINT IF EXISTS planning_revisions_ministry_id_area_id_fkey;

ALTER TABLE public.planning_revisions
    DROP COLUMN area_id;

ALTER TABLE public.planning_revisions
    ADD CONSTRAINT planning_revisions_event_id_ministry_id_version_key
    UNIQUE (event_id, ministry_id, version);

CREATE UNIQUE INDEX planning_one_draft
    ON public.planning_revisions USING btree (event_id, ministry_id)
    WHERE (status = 'draft'::text);

CREATE UNIQUE INDEX planning_one_published
    ON public.planning_revisions USING btree (event_id, ministry_id)
    WHERE (status = 'published'::text);

DROP TABLE IF EXISTS public.ministry_area_memberships;

DROP INDEX IF EXISTS public.permission_assignments_area_idx;

ALTER TABLE public.permission_assignments
    DROP CONSTRAINT IF EXISTS permission_assignments_organization_id_user_id_permission_m_key;
ALTER TABLE public.permission_assignments
    DROP CONSTRAINT IF EXISTS permission_assignments_ministry_id_area_id_fkey;
ALTER TABLE public.permission_assignments
    DROP CONSTRAINT IF EXISTS permission_assignments_check;
ALTER TABLE public.permission_assignments
    DROP CONSTRAINT IF EXISTS permission_assignments_permission_check;

ALTER TABLE public.permission_assignments
    DROP COLUMN area_id;

ALTER TABLE public.permission_assignments
    ADD CONSTRAINT permission_assignments_permission_check
    CHECK (permission = ANY (ARRAY[
        'organization_admin'::text,
        'ministry_leader'::text,
        'team_leader'::text
    ]));

ALTER TABLE public.permission_assignments
    ADD CONSTRAINT permission_assignments_check
    CHECK (
        ((permission = 'organization_admin'::text) AND (ministry_id IS NULL) AND (team_id IS NULL))
        OR ((permission = 'ministry_leader'::text) AND (ministry_id IS NOT NULL) AND (team_id IS NULL))
        OR ((permission = 'team_leader'::text) AND (ministry_id IS NOT NULL) AND (team_id IS NOT NULL))
    );

ALTER TABLE public.permission_assignments
    ADD CONSTRAINT permission_assignments_organization_id_user_id_permission_m_key
    UNIQUE NULLS NOT DISTINCT (organization_id, user_id, permission, ministry_id, team_id);

-- ============================================================================
-- 5. RESTAURAR FUNCIONES EXACTAS PREVIAS A 14.8 (14.7 + 14.4B + PRODUCCIÓN)
-- ============================================================================

CREATE OR REPLACE FUNCTION vc_private.validate_assignment_with_start(
    p_organization_id uuid,
    p_ministry_id uuid,
    p_event_id uuid,
    p_role_id uuid,
    p_user_id uuid,
    p_arrival_at timestamp with time zone,
    p_starts_at timestamp with time zone,
    p_ends_at timestamp with time zone,
    p_ignore_assignment_id uuid DEFAULT NULL::uuid
)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_target_event_starts_at timestamp with time zone;
    v_conflict record;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.organization_memberships
        WHERE organization_id = p_organization_id AND user_id = p_user_id AND status = 'active'
    ) THEN
        RAISE EXCEPTION 'Servidor no validado o inactivo';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.ministry_memberships
        WHERE ministry_id = p_ministry_id AND organization_id = p_organization_id
          AND user_id = p_user_id AND status = 'active'
    ) THEN
        RAISE EXCEPTION 'El servidor no pertenece al ministerio';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.user_service_roles ur
        JOIN public.service_roles sr ON sr.id = ur.service_role_id
        WHERE ur.service_role_id = p_role_id AND ur.ministry_id = p_ministry_id
          AND ur.user_id = p_user_id AND ur.status = 'active' AND sr.status = 'active'
    ) THEN
        RAISE EXCEPTION 'El servidor no está habilitado para esta función';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.availability av
        WHERE av.organization_id = p_organization_id AND av.user_id = p_user_id
          AND av.status = 'active' AND av.is_recurring = false
          AND av.starts_at < p_ends_at AND av.ends_at > p_arrival_at
    ) THEN
        RAISE EXCEPTION 'El servidor registró indisponibilidad';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.availability av
        WHERE av.organization_id = p_organization_id AND av.user_id = p_user_id
          AND av.status = 'active' AND av.is_recurring = true
          AND av.starts_at < p_ends_at
          AND (av.recurrence_until IS NULL OR av.recurrence_until >= (p_arrival_at AT TIME ZONE av.timezone)::date)
    ) THEN
        RAISE EXCEPTION 'Existe una indisponibilidad recurrente pendiente de evaluación';
    END IF;

    SELECT e.starts_at INTO v_target_event_starts_at FROM public.events e WHERE e.id = p_event_id;

    SELECT
        a.ministry_id,
        e.name AS event_name,
        to_char(COALESCE(a.arrival_at, a.starts_at) AT TIME ZONE 'America/Santiago', 'HH24:MI') AS arrival_cl,
        to_char(a.starts_at AT TIME ZONE 'America/Santiago', 'HH24:MI') AS starts_cl,
        to_char(a.ends_at AT TIME ZONE 'America/Santiago', 'HH24:MI') AS ends_cl,
        (a.arrival_at IS NOT NULL AND a.arrival_at <> a.starts_at) AS has_distinct_arrival
    INTO v_conflict
    FROM public.assignments a
    JOIN public.planning_revisions r ON r.id = a.planning_revision_id
    JOIN public.events e ON e.id = a.event_id
    WHERE a.user_id = p_user_id
      AND r.organization_id = p_organization_id
      AND (p_ignore_assignment_id IS NULL OR a.id <> p_ignore_assignment_id)
      AND r.status IN ('draft', 'published')
      AND e.status = 'scheduled'
      AND a.status IN ('pending', 'confirmed', 'replacement_requested')
      AND a.arrival_at < p_ends_at
      AND a.ends_at > p_arrival_at
      AND NOT (r.status = 'published' AND a.event_id = p_event_id AND a.ministry_id = p_ministry_id)
      AND NOT EXISTS (
          SELECT 1 FROM public.role_compatibility c
          WHERE c.organization_id = p_organization_id AND c.is_compatible = true
            AND ((c.role_a_id = p_role_id AND c.role_b_id = a.service_role_id)
                 OR (c.role_b_id = p_role_id AND c.role_a_id = a.service_role_id))
      )
      AND NOT (
          p_starts_at IS NOT NULL AND v_target_event_starts_at IS NOT NULL
          AND vc_private.is_service_continuity_allowed(
              p_organization_id, p_ministry_id, p_event_id, v_target_event_starts_at, p_role_id, p_starts_at, p_ends_at,
              r.organization_id, a.ministry_id, a.event_id, e.starts_at, a.service_role_id, a.starts_at, a.ends_at
          )
      )
    ORDER BY (a.ministry_id = p_ministry_id) DESC, a.starts_at
    LIMIT 1;

    IF FOUND THEN
        IF v_conflict.ministry_id = p_ministry_id THEN
            IF v_conflict.has_distinct_arrival THEN
                RAISE EXCEPTION 'Conflicto horario con "%" (llegada % · %–%).',
                    v_conflict.event_name, v_conflict.arrival_cl, v_conflict.starts_cl, v_conflict.ends_cl;
            ELSE
                RAISE EXCEPTION 'Conflicto horario con "%" (%–%).',
                    v_conflict.event_name, v_conflict.starts_cl, v_conflict.ends_cl;
            END IF;
        ELSE
            RAISE EXCEPTION 'Conflicto: el servidor tiene otro turno incompatible en este horario';
        END IF;
    END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.vc_create_planning_draft(p_event_id uuid, p_ministry_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_event public.events%ROWTYPE;
    v_draft uuid;
    v_published uuid;
    v_version integer;
    v_requirement public.event_requirements%ROWTYPE;
    v_new_requirement uuid;
BEGIN
    IF NOT vc_private.can_manage_ministry(p_ministry_id) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    SELECT * INTO v_event FROM public.events WHERE id = p_event_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Evento no encontrado'; END IF;
    IF v_event.status <> 'scheduled' OR v_event.starts_at <= now() THEN
        RAISE EXCEPTION 'Evento no disponible';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.event_ministries
        WHERE event_id = p_event_id AND ministry_id = p_ministry_id AND status = 'active'
    ) THEN
        RAISE EXCEPTION 'El ministerio no participa en este evento';
    END IF;

    SELECT id INTO v_draft FROM public.planning_revisions
    WHERE event_id = p_event_id AND ministry_id = p_ministry_id AND status = 'draft';
    IF v_draft IS NOT NULL THEN RETURN v_draft; END IF;

    SELECT COALESCE(MAX(version), 0) + 1 INTO v_version
    FROM public.planning_revisions WHERE event_id = p_event_id AND ministry_id = p_ministry_id;

    SELECT id INTO v_published FROM public.planning_revisions
    WHERE event_id = p_event_id AND ministry_id = p_ministry_id AND status = 'published';

    INSERT INTO public.planning_revisions (organization_id, event_id, ministry_id, version, status, created_by)
    VALUES (v_event.organization_id, p_event_id, p_ministry_id, v_version, 'draft', auth.uid())
    RETURNING id INTO v_draft;

    IF v_published IS NOT NULL THEN
        FOR v_requirement IN SELECT * FROM public.event_requirements WHERE planning_revision_id = v_published LOOP
            INSERT INTO public.event_requirements (
                planning_revision_id, event_id, ministry_id, service_role_id, team_id,
                required_count, arrival_at, starts_at, ends_at, instructions
            ) VALUES (
                v_draft, p_event_id, p_ministry_id, v_requirement.service_role_id, v_requirement.team_id,
                v_requirement.required_count, v_requirement.arrival_at, v_requirement.starts_at,
                v_requirement.ends_at, v_requirement.instructions
            ) RETURNING id INTO v_new_requirement;

            INSERT INTO public.assignments (
                logical_assignment_id, planning_revision_id, event_requirement_id, event_id, ministry_id,
                service_role_id, user_id, slot_number, arrival_at, starts_at, ends_at, status, version,
                assigned_by, confirmed_at, responded_at, notes
            )
            SELECT logical_assignment_id, v_draft, v_new_requirement, event_id, ministry_id,
                service_role_id, user_id, slot_number, arrival_at, starts_at, ends_at, status, version,
                assigned_by, confirmed_at, responded_at, notes
            FROM public.assignments
            WHERE event_requirement_id = v_requirement.id
              AND status IN ('pending', 'confirmed', 'replacement_requested');
        END LOOP;
    END IF;

    RETURN v_draft;
END;
$function$;

CREATE OR REPLACE FUNCTION public.vc_archive_ministry_member(p_ministry_id uuid, p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    IF NOT vc_private.can_manage_ministry(p_ministry_id) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.permission_assignments
        WHERE ministry_id = p_ministry_id AND user_id = p_user_id AND permission = 'ministry_leader'
    ) THEN
        RAISE EXCEPTION 'Primero debes retirar el permiso de líder';
    END IF;

    UPDATE public.ministry_memberships SET status = 'archived'
    WHERE ministry_id = p_ministry_id AND user_id = p_user_id;

    UPDATE public.team_memberships SET status = 'archived'
    WHERE ministry_id = p_ministry_id AND user_id = p_user_id;

    UPDATE public.user_service_roles SET status = 'archived'
    WHERE ministry_id = p_ministry_id AND user_id = p_user_id;

    DELETE FROM public.permission_assignments
    WHERE ministry_id = p_ministry_id AND user_id = p_user_id AND permission = 'team_leader';
END;
$function$;

CREATE OR REPLACE FUNCTION public.vc_set_service_role(p_role_id uuid, p_user_id uuid, p_enabled boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_ministry uuid;
    v_org uuid;
BEGIN
    SELECT r.ministry_id, m.organization_id INTO v_ministry, v_org
    FROM public.service_roles r JOIN public.ministries m ON m.id = r.ministry_id
    WHERE r.id = p_role_id AND r.status = 'active' AND m.status = 'active';

    IF v_ministry IS NULL THEN RAISE EXCEPTION 'Función no disponible'; END IF;
    IF NOT vc_private.can_manage_ministry(v_ministry) THEN RAISE EXCEPTION 'Permisos insuficientes'; END IF;
    IF p_enabled IS NULL THEN RAISE EXCEPTION 'Estado no válido'; END IF;

    IF p_enabled AND NOT EXISTS (
        SELECT 1 FROM public.ministry_memberships mm
        JOIN public.organization_memberships om ON om.organization_id = mm.organization_id AND om.user_id = mm.user_id
        WHERE mm.ministry_id = v_ministry AND mm.user_id = p_user_id AND mm.status = 'active' AND om.status = 'active'
    ) THEN
        RAISE EXCEPTION 'El servidor no está habilitado';
    END IF;

    IF p_enabled THEN
        INSERT INTO public.user_service_roles (service_role_id, ministry_id, user_id, status)
        VALUES (p_role_id, v_ministry, p_user_id, 'active')
        ON CONFLICT (service_role_id, user_id) DO UPDATE SET status = 'active';
    ELSE
        UPDATE public.user_service_roles SET status = 'archived'
        WHERE service_role_id = p_role_id AND user_id = p_user_id;
    END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.vc_set_team_member(p_team_id uuid, p_user_id uuid, p_enabled boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_ministry uuid;
BEGIN
    SELECT ministry_id INTO v_ministry FROM public.teams WHERE id = p_team_id AND status = 'active';
    IF v_ministry IS NULL THEN RAISE EXCEPTION 'Equipo no disponible'; END IF;
    IF NOT vc_private.can_manage_ministry(v_ministry) THEN RAISE EXCEPTION 'Permisos insuficientes'; END IF;
    IF p_enabled IS NULL THEN RAISE EXCEPTION 'Estado no válido'; END IF;

    IF p_enabled AND NOT EXISTS (
        SELECT 1 FROM public.ministry_memberships mm
        JOIN public.organization_memberships om ON om.organization_id = mm.organization_id AND om.user_id = mm.user_id
        WHERE mm.ministry_id = v_ministry AND mm.user_id = p_user_id AND mm.status = 'active' AND om.status = 'active'
    ) THEN
        RAISE EXCEPTION 'El usuario no pertenece activamente al ministerio';
    END IF;

    IF p_enabled THEN
        INSERT INTO public.team_memberships (team_id, ministry_id, user_id, status)
        VALUES (p_team_id, v_ministry, p_user_id, 'active')
        ON CONFLICT (team_id, user_id) DO UPDATE SET status = 'active';
    ELSE
        UPDATE public.team_memberships SET status = 'archived' WHERE team_id = p_team_id AND user_id = p_user_id;
        DELETE FROM public.permission_assignments WHERE team_id = p_team_id AND user_id = p_user_id AND permission = 'team_leader';
    END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.vc_set_team_leader(p_team_id uuid, p_user_id uuid, p_enabled boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_ministry uuid;
    v_org uuid;
BEGIN
    SELECT t.ministry_id, m.organization_id INTO v_ministry, v_org
    FROM public.teams t JOIN public.ministries m ON m.id = t.ministry_id
    WHERE t.id = p_team_id;

    IF v_ministry IS NULL OR NOT vc_private.can_manage_ministry(v_ministry) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;
    IF p_enabled IS NULL THEN RAISE EXCEPTION 'Estado no válido'; END IF;

    IF p_enabled THEN
        PERFORM public.vc_set_team_member(p_team_id, p_user_id, true);
        INSERT INTO public.permission_assignments (organization_id, user_id, ministry_id, team_id, permission)
        VALUES (v_org, p_user_id, v_ministry, p_team_id, 'team_leader')
        ON CONFLICT DO NOTHING;
    ELSE
        DELETE FROM public.permission_assignments
        WHERE team_id = p_team_id AND user_id = p_user_id AND permission = 'team_leader';
    END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.vc_discard_planning_draft(p_revision_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_revision public.planning_revisions%ROWTYPE;
BEGIN
    SELECT * INTO v_revision FROM public.planning_revisions WHERE id = p_revision_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Borrador no encontrado'; END IF;
    IF NOT vc_private.can_manage_ministry(v_revision.ministry_id) THEN RAISE EXCEPTION 'Permisos insuficientes'; END IF;

    PERFORM id FROM public.events WHERE id = v_revision.event_id FOR UPDATE;
    UPDATE public.planning_revisions SET status = 'cancelled', updated_at = now()
    WHERE id = p_revision_id AND status = 'draft';
    IF NOT FOUND THEN RAISE EXCEPTION 'Solo puedes descartar borradores vigentes'; END IF;

    INSERT INTO public.audit_logs (organization_id, actor_user_id, ministry_id, action, entity_type, entity_id)
    VALUES (v_revision.organization_id, auth.uid(), v_revision.ministry_id, 'discard_draft', 'planning_revision', p_revision_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.vc_save_event_requirement(
    p_revision_id uuid, p_role_id uuid, p_required_count integer DEFAULT 1,
    p_team_id uuid DEFAULT NULL::uuid, p_requirement_id uuid DEFAULT NULL::uuid,
    p_arrival_at timestamp with time zone DEFAULT NULL::timestamp with time zone,
    p_starts_at timestamp with time zone DEFAULT NULL::timestamp with time zone,
    p_ends_at timestamp with time zone DEFAULT NULL::timestamp with time zone,
    p_instructions text DEFAULT NULL::text
)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_revision public.planning_revisions%ROWTYPE;
    v_event public.events%ROWTYPE;
    v_old public.event_requirements%ROWTYPE;
    v_id uuid;
BEGIN
    SELECT * INTO v_revision FROM public.planning_revisions WHERE id = p_revision_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Planificación no encontrada'; END IF;
    IF NOT vc_private.can_manage_ministry(v_revision.ministry_id) THEN RAISE EXCEPTION 'Permisos insuficientes'; END IF;

    SELECT * INTO v_event FROM public.events WHERE id = v_revision.event_id FOR UPDATE;
    SELECT * INTO v_revision FROM public.planning_revisions WHERE id = p_revision_id FOR UPDATE;

    IF v_revision.status <> 'draft' OR v_event.status <> 'scheduled' OR v_event.starts_at <= now() THEN
        RAISE EXCEPTION 'Planificación no editable';
    END IF;
    IF p_required_count IS NULL OR p_required_count NOT BETWEEN 1 AND 100 THEN
        RAISE EXCEPTION 'Cantidad de cupos no válida';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.service_roles
        WHERE id = p_role_id AND ministry_id = v_revision.ministry_id AND status = 'active'
    ) THEN
        RAISE EXCEPTION 'Función no válida';
    END IF;
    IF p_team_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.teams
        WHERE id = p_team_id AND ministry_id = v_revision.ministry_id AND status = 'active'
    ) THEN
        RAISE EXCEPTION 'Equipo no válido';
    END IF;

    IF p_requirement_id IS NULL THEN
        INSERT INTO public.event_requirements (
            planning_revision_id, event_id, ministry_id, service_role_id, team_id,
            required_count, arrival_at, starts_at, ends_at, instructions
        ) VALUES (
            p_revision_id, v_revision.event_id, v_revision.ministry_id, p_role_id, p_team_id,
            p_required_count, p_arrival_at, p_starts_at, p_ends_at, p_instructions
        ) RETURNING id INTO v_id;
    ELSE
        SELECT * INTO v_old FROM public.event_requirements
        WHERE id = p_requirement_id AND planning_revision_id = p_revision_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Requerimiento no encontrado'; END IF;

        IF EXISTS (
            SELECT 1 FROM public.assignments
            WHERE event_requirement_id = p_requirement_id
              AND status IN ('pending', 'confirmed', 'replacement_requested')
              AND (slot_number > p_required_count OR v_old.service_role_id IS DISTINCT FROM p_role_id
                   OR v_old.team_id IS DISTINCT FROM p_team_id OR v_old.arrival_at IS DISTINCT FROM p_arrival_at
                   OR v_old.starts_at IS DISTINCT FROM p_starts_at OR v_old.ends_at IS DISTINCT FROM p_ends_at)
        ) THEN
            RAISE EXCEPTION 'Retira primero las asignaciones afectadas';
        END IF;

        UPDATE public.event_requirements
        SET service_role_id = p_role_id, team_id = p_team_id, required_count = p_required_count,
            arrival_at = p_arrival_at, starts_at = p_starts_at, ends_at = p_ends_at,
            instructions = p_instructions, updated_at = now()
        WHERE id = p_requirement_id RETURNING id INTO v_id;
    END IF;
    RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.vc_remove_assignment(p_assignment_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_assignment public.assignments%ROWTYPE;
    v_team uuid;
    v_event public.events%ROWTYPE;
BEGIN
    SELECT * INTO v_assignment FROM public.assignments WHERE id = p_assignment_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Asignación no encontrada'; END IF;
    SELECT * INTO v_event FROM public.events WHERE id = v_assignment.event_id FOR UPDATE;
    SELECT * INTO v_assignment FROM public.assignments WHERE id = p_assignment_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Asignación no encontrada'; END IF;
    SELECT team_id INTO v_team FROM public.event_requirements WHERE id = v_assignment.event_requirement_id;

    IF NOT (vc_private.can_manage_ministry(v_assignment.ministry_id)
            OR (v_team IS NOT NULL AND vc_private.is_team_leader(v_team))) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    IF v_event.status <> 'scheduled' OR v_event.starts_at <= now()
       OR NOT EXISTS (SELECT 1 FROM public.planning_revisions WHERE id = v_assignment.planning_revision_id AND status = 'draft') THEN
        RAISE EXCEPTION 'Solo puedes retirar asignaciones de borradores vigentes';
    END IF;

    DELETE FROM public.assignments WHERE id = p_assignment_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.vc_get_available_servers(p_requirement_id uuid, p_slot_number integer DEFAULT 1)
 RETURNS TABLE(user_id uuid, full_name text, avatar_url text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_req public.event_requirements%ROWTYPE;
    v_revision public.planning_revisions%ROWTYPE;
    v_event public.events%ROWTYPE;
    v_em public.event_ministries%ROWTYPE;
    v_candidate record;
    v_arrival timestamptz;
    v_start timestamptz;
    v_end timestamptz;
    v_ignore_id uuid;
BEGIN
    SELECT * INTO v_req FROM public.event_requirements WHERE id = p_requirement_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Requerimiento no encontrado'; END IF;

    IF NOT (vc_private.can_manage_ministry(v_req.ministry_id)
            OR (v_req.team_id IS NOT NULL AND vc_private.is_team_leader(v_req.team_id))) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    IF p_slot_number IS NULL OR p_slot_number NOT BETWEEN 1 AND v_req.required_count THEN
        RAISE EXCEPTION 'Cupo no válido';
    END IF;

    SELECT * INTO v_revision FROM public.planning_revisions WHERE id = v_req.planning_revision_id;
    SELECT * INTO v_event FROM public.events WHERE id = v_req.event_id;
    SELECT * INTO v_em FROM public.event_ministries
    WHERE event_id = v_req.event_id AND ministry_id = v_req.ministry_id AND status = 'active';
    IF NOT FOUND THEN RAISE EXCEPTION 'Ministerio no disponible'; END IF;

    IF v_revision.status <> 'draft' OR v_event.status <> 'scheduled' OR v_event.starts_at <= now() THEN
        RAISE EXCEPTION 'La planificación debe ser un borrador vigente';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.ministries m WHERE m.id = v_req.ministry_id AND m.status = 'active') THEN
        RAISE EXCEPTION 'Ministerio archivado';
    END IF;

    v_start := COALESCE(v_req.starts_at, v_event.starts_at);
    v_end := GREATEST(COALESCE(v_req.ends_at, v_event.ends_at), v_event.rehearsal_ends_at, v_em.rehearsal_ends_at);
    v_arrival := LEAST(v_start, v_req.arrival_at, v_em.arrival_at, v_event.arrival_at, v_event.rehearsal_starts_at, v_em.rehearsal_starts_at, v_em.preparation_starts_at);
    IF v_end <= v_start THEN RAISE EXCEPTION 'Horario no válido'; END IF;

    SELECT a.id INTO v_ignore_id FROM public.assignments a
    WHERE a.event_requirement_id = p_requirement_id AND a.slot_number = p_slot_number
      AND a.status IN ('pending', 'confirmed', 'replacement_requested');

    FOR v_candidate IN
        SELECT DISTINCT p.id AS candidate_id, p.full_name AS candidate_name, p.avatar_url AS candidate_avatar
        FROM public.profiles p
        JOIN public.user_service_roles ur ON ur.user_id = p.id
        JOIN public.ministry_memberships mm ON mm.user_id = p.id AND mm.ministry_id = ur.ministry_id
        JOIN public.organization_memberships om ON om.user_id = p.id AND om.organization_id = mm.organization_id
        WHERE ur.service_role_id = v_req.service_role_id AND ur.ministry_id = v_req.ministry_id
          AND om.organization_id = v_revision.organization_id
          AND ur.status = 'active' AND mm.status = 'active' AND om.status = 'active'
          AND (v_req.team_id IS NULL OR EXISTS (
              SELECT 1 FROM public.team_memberships tm JOIN public.teams t ON t.id = tm.team_id
              WHERE tm.team_id = v_req.team_id AND tm.user_id = p.id AND tm.status = 'active' AND t.status = 'active'
          ))
          AND NOT EXISTS (
              SELECT 1 FROM public.assignments a
              WHERE a.event_requirement_id = p_requirement_id AND a.user_id = p.id
                AND a.slot_number <> p_slot_number AND a.status IN ('pending', 'confirmed', 'replacement_requested')
          )
        ORDER BY candidate_name, candidate_id
    LOOP
        BEGIN
            PERFORM vc_private.validate_assignment_with_start(
                v_revision.organization_id, v_req.ministry_id, v_req.event_id, v_req.service_role_id,
                v_candidate.candidate_id, v_arrival, v_start, v_end, v_ignore_id
            );
            user_id := v_candidate.candidate_id;
            full_name := v_candidate.candidate_name;
            avatar_url := v_candidate.candidate_avatar;
            RETURN NEXT;
        EXCEPTION WHEN raise_exception THEN CONTINUE;
        END;
    END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public.vc_assign_server(p_requirement_id uuid, p_user_id uuid, p_slot_number integer DEFAULT 1)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_req public.event_requirements%ROWTYPE;
    v_revision public.planning_revisions%ROWTYPE;
    v_event public.events%ROWTYPE;
    v_em public.event_ministries%ROWTYPE;
    v_old public.assignments%ROWTYPE;
    v_arrival timestamptz;
    v_start timestamptz;
    v_end timestamptz;
    v_id uuid;
BEGIN
    SELECT * INTO v_req FROM public.event_requirements WHERE id = p_requirement_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Función requerida no encontrada'; END IF;

    IF NOT (vc_private.can_manage_ministry(v_req.ministry_id)
            OR (v_req.team_id IS NOT NULL AND vc_private.is_team_leader(v_req.team_id))) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    SELECT * INTO v_event FROM public.events WHERE id = v_req.event_id FOR UPDATE;
    SELECT * INTO v_req FROM public.event_requirements WHERE id = p_requirement_id FOR UPDATE;
    SELECT * INTO v_revision FROM public.planning_revisions WHERE id = v_req.planning_revision_id;

    IF v_revision.status <> 'draft' OR v_event.status <> 'scheduled' OR v_event.starts_at <= now() THEN
        RAISE EXCEPTION 'Debes trabajar sobre un borrador vigente';
    END IF;
    IF NOT (vc_private.can_manage_ministry(v_req.ministry_id)
            OR (v_req.team_id IS NOT NULL AND vc_private.is_team_leader(v_req.team_id))) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;
    IF p_user_id IS NULL THEN RAISE EXCEPTION 'Debes seleccionar un servidor'; END IF;
    IF p_slot_number IS NULL OR p_slot_number NOT BETWEEN 1 AND v_req.required_count THEN
        RAISE EXCEPTION 'Cupo no válido';
    END IF;

    SELECT * INTO v_em FROM public.event_ministries
    WHERE event_id = v_req.event_id AND ministry_id = v_req.ministry_id AND status = 'active';
    IF NOT FOUND THEN RAISE EXCEPTION 'Ministerio no disponible en este evento'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.ministries WHERE id = v_req.ministry_id AND status = 'active') THEN
        RAISE EXCEPTION 'Ministerio archivado';
    END IF;

    IF v_req.team_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.team_memberships tm JOIN public.teams t ON t.id = tm.team_id
        WHERE tm.team_id = v_req.team_id AND tm.user_id = p_user_id AND tm.status = 'active' AND t.status = 'active'
    ) THEN
        RAISE EXCEPTION 'El servidor no pertenece al equipo seleccionado';
    END IF;

    v_start := COALESCE(v_req.starts_at, v_event.starts_at);
    v_end := GREATEST(COALESCE(v_req.ends_at, v_event.ends_at), v_event.rehearsal_ends_at, v_em.rehearsal_ends_at);
    v_arrival := LEAST(v_start, v_req.arrival_at, v_em.arrival_at, v_event.arrival_at, v_event.rehearsal_starts_at, v_em.rehearsal_starts_at, v_em.preparation_starts_at);
    IF v_end <= v_start THEN RAISE EXCEPTION 'Horario de servicio no válido'; END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 0));

    SELECT * INTO v_old FROM public.assignments
    WHERE event_requirement_id = p_requirement_id AND slot_number = p_slot_number
      AND status IN ('pending', 'confirmed', 'replacement_requested') FOR UPDATE;

    PERFORM vc_private.validate_assignment_with_start(
        v_revision.organization_id, v_req.ministry_id, v_req.event_id, v_req.service_role_id,
        p_user_id, v_arrival, v_start, v_end, v_old.id
    );

    IF v_old.id IS NOT NULL AND v_old.user_id = p_user_id
       AND v_old.arrival_at = v_arrival AND v_old.starts_at = v_start AND v_old.ends_at = v_end THEN
        RETURN v_old.id;
    END IF;

    IF v_old.id IS NOT NULL THEN
        UPDATE public.assignments
        SET user_id = p_user_id,
            logical_assignment_id = CASE WHEN v_old.user_id = p_user_id THEN v_old.logical_assignment_id ELSE gen_random_uuid() END,
            arrival_at = v_arrival, starts_at = v_start, ends_at = v_end, status = 'pending',
            version = version + 1, confirmed_at = NULL, responded_at = NULL, assigned_by = auth.uid(), updated_at = now()
        WHERE id = v_old.id RETURNING id INTO v_id;
    ELSE
        INSERT INTO public.assignments (
            planning_revision_id, event_requirement_id, event_id, ministry_id, service_role_id,
            user_id, slot_number, arrival_at, starts_at, ends_at, status, assigned_by
        ) VALUES (
            v_revision.id, p_requirement_id, v_req.event_id, v_req.ministry_id, v_req.service_role_id,
            p_user_id, p_slot_number, v_arrival, v_start, v_end, 'pending', auth.uid()
        ) RETURNING id INTO v_id;
    END IF;

    RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.vc_get_assignment_warnings(p_requirement_id uuid, p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_req public.event_requirements%ROWTYPE;
    v_revision public.planning_revisions%ROWTYPE;
    v_timezone text;
    v_settings jsonb;
    v_event_date date;
    v_month_start date;
    v_month_end date;
    v_week_start date;
    v_monthly_limit integer;
    v_weeks_limit integer;
    v_warn_double boolean;
    v_monthly_count integer;
    v_consecutive_weeks integer;
    v_same_day_count integer;
    v_warnings jsonb := '[]'::jsonb;
BEGIN
    SELECT * INTO v_req FROM public.event_requirements WHERE id = p_requirement_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Requerimiento no encontrado'; END IF;
    IF NOT (vc_private.can_manage_ministry(v_req.ministry_id)
            OR (v_req.team_id IS NOT NULL AND vc_private.is_team_leader(v_req.team_id))) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;
    SELECT * INTO v_revision FROM public.planning_revisions WHERE id = v_req.planning_revision_id;
    IF v_revision.status <> 'draft' THEN RAISE EXCEPTION 'Debes consultar un borrador vigente'; END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.ministry_memberships mm
        JOIN public.organization_memberships om ON om.organization_id = mm.organization_id AND om.user_id = mm.user_id
        WHERE mm.ministry_id = v_req.ministry_id AND mm.organization_id = v_revision.organization_id
          AND mm.user_id = p_user_id AND mm.status = 'active' AND om.status = 'active'
    ) THEN
        RAISE EXCEPTION 'Servidor no disponible';
    END IF;

    IF NOT vc_private.can_manage_ministry(v_req.ministry_id) AND NOT EXISTS (
        SELECT 1 FROM public.team_memberships WHERE team_id = v_req.team_id AND user_id = p_user_id AND status = 'active'
    ) THEN
        RAISE EXCEPTION 'Servidor ajeno al equipo';
    END IF;

    SELECT timezone, settings INTO v_timezone, v_settings FROM public.organizations WHERE id = v_revision.organization_id;
    v_monthly_limit := COALESCE((v_settings ->> 'monthly_turn_warning')::integer, 6);
    v_weeks_limit := COALESCE((v_settings ->> 'consecutive_weeks_warning')::integer, 3);
    v_warn_double := COALESCE((v_settings ->> 'warn_double_meeting')::boolean, false);

    SELECT (starts_at AT TIME ZONE v_timezone)::date INTO v_event_date
    FROM public.events WHERE id = v_req.event_id AND status = 'scheduled' AND starts_at > now();
    IF v_event_date IS NULL THEN RAISE EXCEPTION 'Evento no disponible'; END IF;

    v_month_start := date_trunc('month', v_event_date::timestamp)::date;
    v_month_end := (v_month_start + interval '1 month')::date;
    v_week_start := date_trunc('week', v_event_date::timestamp)::date;

    WITH RECURSIVE occasions AS (
        SELECT DISTINCT e.id AS event_id, (e.starts_at AT TIME ZONE v_timezone)::date AS service_date
        FROM public.assignments a
        JOIN public.planning_revisions r ON r.id = a.planning_revision_id
        JOIN public.events e ON e.id = a.event_id
        WHERE a.user_id = p_user_id AND r.organization_id = v_revision.organization_id
          AND r.status IN ('published', 'draft') AND e.status IN ('scheduled', 'completed')
          AND a.status IN ('pending', 'confirmed', 'replacement_requested')
        UNION
        SELECT v_req.event_id, v_event_date
    ),
    service_weeks AS (
        SELECT DISTINCT date_trunc('week', service_date::timestamp)::date AS week_date FROM occasions
    ),
    consecutive(week_date, direction) AS (
        SELECT v_week_start, d FROM (VALUES (-1), (1)) AS directions(d)
        UNION ALL
        SELECT c.week_date + (7 * c.direction), c.direction
        FROM consecutive c JOIN service_weeks sw ON sw.week_date = c.week_date + (7 * c.direction)
    )
    SELECT
        (SELECT COUNT(*)::integer FROM occasions WHERE service_date >= v_month_start AND service_date < v_month_end),
        (SELECT COUNT(DISTINCT week_date)::integer FROM consecutive),
        (SELECT COUNT(*)::integer FROM occasions WHERE service_date = v_event_date)
    INTO v_monthly_count, v_consecutive_weeks, v_same_day_count;

    IF v_monthly_count >= v_monthly_limit THEN
        v_warnings := v_warnings || jsonb_build_array(jsonb_build_object(
            'code', 'monthly_overload', 'severity', 'warning', 'blocking', false,
            'count', v_monthly_count, 'threshold', v_monthly_limit,
            'message', format('El servidor alcanzaría %s reuniones de servicio durante este mes.', v_monthly_count)
        ));
    END IF;
    IF v_consecutive_weeks >= v_weeks_limit THEN
        v_warnings := v_warnings || jsonb_build_array(jsonb_build_object(
            'code', 'consecutive_weeks', 'severity', 'warning', 'blocking', false,
            'count', v_consecutive_weeks, 'threshold', v_weeks_limit,
            'message', format('El servidor tendría %s semanas consecutivas de servicio.', v_consecutive_weeks)
        ));
    END IF;
    IF v_warn_double AND v_same_day_count >= 2 THEN
        v_warnings := v_warnings || jsonb_build_array(jsonb_build_object(
            'code', 'multiple_meetings', 'severity', 'warning', 'blocking', false,
            'count', v_same_day_count,
            'message', format('El servidor participaría en %s reuniones durante el mismo día.', v_same_day_count)
        ));
    END IF;

    RETURN jsonb_build_object(
        'user_id', p_user_id, 'event_id', v_req.event_id,
        'monthly_turns', v_monthly_count, 'consecutive_weeks', v_consecutive_weeks,
        'same_day_meetings', v_same_day_count, 'warnings', v_warnings
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.vc_publish_planning(p_ministry_id uuid, p_revision_ids uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_org uuid;
    v_timezone text;
    v_batch_id uuid;
    v_old_ids uuid[];
    v_user uuid;
    v_assignment public.assignments%ROWTYPE;
    v_period_start date;
    v_period_end date;
BEGIN
    IF NOT vc_private.can_manage_ministry(p_ministry_id) THEN RAISE EXCEPTION 'Permisos insuficientes'; END IF;

    SELECT m.organization_id, o.timezone INTO v_org, v_timezone
    FROM public.ministries m JOIN public.organizations o ON o.id = m.organization_id
    WHERE m.id = p_ministry_id AND m.status = 'active';
    IF v_org IS NULL THEN RAISE EXCEPTION 'Ministerio no disponible'; END IF;

    IF p_revision_ids IS NULL OR cardinality(p_revision_ids) = 0 THEN
        RAISE EXCEPTION 'Selecciona al menos una planificación';
    END IF;
    IF (SELECT COUNT(*) FROM public.planning_revisions
        WHERE id = ANY(p_revision_ids) AND ministry_id = p_ministry_id
          AND organization_id = v_org AND status = 'draft') <> cardinality(p_revision_ids) THEN
        RAISE EXCEPTION 'Existen planificaciones inválidas, duplicadas o ya publicadas';
    END IF;

    PERFORM e.id FROM public.events e
    WHERE e.id IN (SELECT event_id FROM public.planning_revisions WHERE id = ANY(p_revision_ids))
    ORDER BY e.id FOR UPDATE;

    IF (SELECT COUNT(*) FROM public.planning_revisions r
        JOIN public.events e ON e.id = r.event_id
        JOIN public.event_ministries em ON em.event_id = r.event_id AND em.ministry_id = r.ministry_id
        WHERE r.id = ANY(p_revision_ids) AND r.ministry_id = p_ministry_id AND r.organization_id = v_org
          AND r.status = 'draft' AND e.status = 'scheduled' AND e.starts_at > now() AND em.status = 'active')
        <> cardinality(p_revision_ids) THEN
        RAISE EXCEPTION 'Una planificación ya no está disponible';
    END IF;

    SELECT COALESCE(array_agg(r.id), ARRAY[]::uuid[]) INTO v_old_ids
    FROM public.planning_revisions r
    WHERE r.ministry_id = p_ministry_id AND r.status = 'published'
      AND r.event_id IN (SELECT event_id FROM public.planning_revisions WHERE id = ANY(p_revision_ids));

    IF EXISTS (
        SELECT 1 FROM public.replacement_requests rr JOIN public.assignments a ON a.id = rr.assignment_id
        WHERE a.planning_revision_id = ANY(v_old_ids) AND rr.status IN ('pending', 'approved')
    ) THEN
        RAISE EXCEPTION 'Resuelve primero las solicitudes de reemplazo abiertas';
    END IF;

    FOR v_user IN
        SELECT DISTINCT user_id FROM public.assignments
        WHERE planning_revision_id = ANY(p_revision_ids) OR planning_revision_id = ANY(v_old_ids)
        ORDER BY user_id
    LOOP
        PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user::text, 0));
    END LOOP;

    UPDATE public.assignments a
    SET status = prev.status, confirmed_at = prev.confirmed_at, responded_at = prev.responded_at, updated_at = now()
    FROM public.assignments prev
    WHERE a.planning_revision_id = ANY(p_revision_ids) AND prev.planning_revision_id = ANY(v_old_ids)
      AND a.logical_assignment_id = prev.logical_assignment_id AND a.event_id = prev.event_id
      AND a.ministry_id = prev.ministry_id AND a.user_id = prev.user_id AND a.service_role_id = prev.service_role_id
      AND a.version = prev.version AND a.arrival_at = prev.arrival_at AND a.starts_at = prev.starts_at AND a.ends_at = prev.ends_at;

    IF EXISTS (
        SELECT 1 FROM public.event_requirements r
        JOIN public.service_roles sr ON sr.id = r.service_role_id
        LEFT JOIN public.teams t ON t.id = r.team_id
        WHERE r.planning_revision_id = ANY(p_revision_ids)
          AND (sr.status <> 'active' OR (r.team_id IS NOT NULL AND t.status <> 'active'))
    ) THEN
        RAISE EXCEPTION 'Existen funciones o equipos archivados';
    END IF;

    FOR v_assignment IN
        SELECT * FROM public.assignments
        WHERE planning_revision_id = ANY(p_revision_ids) AND status IN ('pending', 'confirmed', 'replacement_requested')
    LOOP
        IF NOT EXISTS (SELECT 1 FROM public.event_requirements r WHERE r.id = v_assignment.event_requirement_id AND v_assignment.slot_number BETWEEN 1 AND r.required_count) THEN
            RAISE EXCEPTION 'Existe un cupo inválido';
        END IF;
        IF EXISTS (
            SELECT 1 FROM public.event_requirements r WHERE r.id = v_assignment.event_requirement_id AND r.team_id IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM public.team_memberships tm WHERE tm.team_id = r.team_id AND tm.user_id = v_assignment.user_id AND tm.status = 'active')
        ) THEN
            RAISE EXCEPTION 'Un servidor ya no pertenece al equipo';
        END IF;
        PERFORM vc_private.validate_assignment_with_start(
            v_org, v_assignment.ministry_id, v_assignment.event_id, v_assignment.service_role_id,
            v_assignment.user_id, v_assignment.arrival_at, v_assignment.starts_at, v_assignment.ends_at, v_assignment.id
        );
    END LOOP;

    SELECT MIN((e.starts_at AT TIME ZONE v_timezone)::date), MAX((e.starts_at AT TIME ZONE v_timezone)::date)
    INTO v_period_start, v_period_end
    FROM public.planning_revisions r JOIN public.events e ON e.id = r.event_id
    WHERE r.id = ANY(p_revision_ids);

    INSERT INTO public.publication_batches (organization_id, ministry_id, period_start, period_end, published_by, status)
    VALUES (v_org, p_ministry_id, v_period_start, v_period_end, auth.uid(), 'published')
    RETURNING id INTO v_batch_id;

    UPDATE public.planning_revisions SET status = 'superseded', updated_at = now() WHERE id = ANY(v_old_ids);
    UPDATE public.planning_revisions SET status = 'published', publication_batch_id = v_batch_id, published_by = auth.uid(), published_at = now(), updated_at = now() WHERE id = ANY(p_revision_ids);
    UPDATE public.assignments SET published_at = now(), updated_at = now() WHERE planning_revision_id = ANY(p_revision_ids);

    UPDATE public.notification_jobs j
    SET assignment_id = a.id, payload = j.payload || jsonb_build_object('assignment_id', a.id, 'version', a.version), updated_at = now()
    FROM public.assignments prev, public.assignments a
    WHERE j.assignment_id = prev.id AND j.job_type = 'service_reminder' AND j.status IN ('pending', 'failed')
      AND prev.planning_revision_id = ANY(v_old_ids) AND a.planning_revision_id = ANY(p_revision_ids)
      AND a.logical_assignment_id = prev.logical_assignment_id AND a.user_id = prev.user_id AND a.version = prev.version
      AND a.arrival_at = prev.arrival_at AND a.starts_at = prev.starts_at AND a.ends_at = prev.ends_at
      AND a.status IN ('pending', 'confirmed');

    UPDATE public.notification_jobs SET status = 'cancelled', updated_at = now()
    WHERE job_type = 'service_reminder' AND status IN ('pending', 'failed')
      AND assignment_id IN (SELECT id FROM public.assignments WHERE planning_revision_id = ANY(v_old_ids));

    INSERT INTO public.notifications (organization_id, user_id, ministry_id, type, title, message, action_url, metadata, deduplication_key)
    SELECT v_org, recipients.user_id, p_ministry_id, 'planning_published', 'Planificación publicada',
        'Se han publicado o actualizado tus turnos. Revisa tu calendario.', '/mi-calendario',
        jsonb_build_object('publication_batch_id', v_batch_id, 'period_start', v_period_start, 'period_end', v_period_end),
        'publication:' || v_batch_id::text
    FROM (
        SELECT user_id FROM public.assignments WHERE planning_revision_id = ANY(p_revision_ids) AND status IN ('pending', 'confirmed', 'replacement_requested')
        UNION
        SELECT user_id FROM public.assignments WHERE planning_revision_id = ANY(v_old_ids) AND status IN ('pending', 'confirmed', 'replacement_requested')
    ) recipients
    JOIN public.organization_memberships om ON om.user_id = recipients.user_id AND om.organization_id = v_org AND om.status = 'active'
    ON CONFLICT DO NOTHING;

    INSERT INTO public.notification_jobs (organization_id, user_id, publication_batch_id, notification_id, channel, job_type, subject, payload, scheduled_at, deduplication_key)
    SELECT v_org, n.user_id, v_batch_id, n.id, 'email', 'planning_published', 'Viña Connect: actualización de tus turnos',
        jsonb_build_object('publication_batch_id', v_batch_id, 'ministry_id', p_ministry_id, 'period_start', v_period_start, 'period_end', v_period_end),
        now(), 'publication-email:' || v_batch_id::text || ':' || n.user_id::text
    FROM public.notifications n
    WHERE n.organization_id = v_org AND n.deduplication_key = 'publication:' || v_batch_id::text
    ON CONFLICT DO NOTHING;

    INSERT INTO public.notification_jobs (organization_id, user_id, assignment_id, publication_batch_id, channel, job_type, subject, payload, scheduled_at, deduplication_key)
    SELECT v_org, a.user_id, a.id, v_batch_id, c.channel, 'service_reminder', 'Viña Connect: recuerda tu próximo servicio',
        jsonb_build_object('assignment_id', a.id, 'event_id', a.event_id, 'ministry_id', a.ministry_id, 'version', a.version, 'arrival_at', a.arrival_at),
        a.arrival_at - interval '48 hours', 'reminder:' || a.logical_assignment_id::text || ':' || a.version::text || ':' || c.channel
    FROM public.assignments a CROSS JOIN (VALUES ('email'), ('internal')) AS c(channel)
    WHERE a.planning_revision_id = ANY(p_revision_ids) AND a.status IN ('pending', 'confirmed') AND a.arrival_at - interval '48 hours' > now()
    ON CONFLICT DO NOTHING;

    INSERT INTO public.audit_logs (organization_id, actor_user_id, ministry_id, action, entity_type, entity_id, description, metadata)
    VALUES (v_org, auth.uid(), p_ministry_id, 'publish_planning', 'publication_batch', v_batch_id, 'Publicación de planificación',
        jsonb_build_object('revision_ids', p_revision_ids, 'period_start', v_period_start, 'period_end', v_period_end, 'events_count', cardinality(p_revision_ids)));

    RETURN v_batch_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.vc_request_replacement(p_assignment_id uuid, p_proposed_user_id uuid DEFAULT NULL::uuid, p_reason text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_assignment public.assignments%ROWTYPE;
    v_revision public.planning_revisions%ROWTYPE;
    v_request_id uuid;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Debes iniciar sesión'; END IF;
    SELECT * INTO v_assignment FROM public.assignments WHERE id = p_assignment_id AND user_id = auth.uid();
    IF NOT FOUND THEN RAISE EXCEPTION 'Turno no encontrado o acceso no autorizado'; END IF;
    PERFORM id FROM public.events WHERE id = v_assignment.event_id FOR UPDATE;
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text, 0));
    SELECT * INTO v_assignment FROM public.assignments WHERE id = p_assignment_id AND user_id = auth.uid() FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Turno no disponible'; END IF;
    SELECT * INTO v_revision FROM public.planning_revisions WHERE id = v_assignment.planning_revision_id;
    IF NOT vc_private.is_active_member(v_revision.organization_id) THEN RAISE EXCEPTION 'Usuario no autorizado'; END IF;
    IF v_revision.status <> 'published' THEN RAISE EXCEPTION 'El turno no está publicado'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.events WHERE id = v_assignment.event_id AND status = 'scheduled' AND starts_at > now()) THEN
        RAISE EXCEPTION 'Evento no disponible';
    END IF;
    SELECT id INTO v_request_id FROM public.replacement_requests WHERE assignment_id = p_assignment_id AND status IN ('pending', 'approved');
    IF v_request_id IS NOT NULL THEN RETURN v_request_id; END IF;
    IF v_assignment.status <> 'confirmed' THEN RAISE EXCEPTION 'Solo puedes solicitar reemplazo de turnos confirmados'; END IF;

    IF p_proposed_user_id IS NOT NULL THEN
        IF p_proposed_user_id = auth.uid() THEN RAISE EXCEPTION 'No puedes proponerte como reemplazante'; END IF;
        IF NOT EXISTS (
            SELECT 1 FROM public.user_service_roles ur
            JOIN public.ministry_memberships mm ON mm.ministry_id = ur.ministry_id AND mm.user_id = ur.user_id
            JOIN public.organization_memberships om ON om.organization_id = mm.organization_id AND om.user_id = mm.user_id
            JOIN public.service_roles sr ON sr.id = ur.service_role_id
            WHERE ur.user_id = p_proposed_user_id AND ur.service_role_id = v_assignment.service_role_id
              AND ur.ministry_id = v_assignment.ministry_id AND om.organization_id = v_revision.organization_id
              AND ur.status = 'active' AND mm.status = 'active' AND om.status = 'active' AND sr.status = 'active'
        ) THEN
            RAISE EXCEPTION 'La persona propuesta no está habilitada';
        END IF;
        IF EXISTS (
            SELECT 1 FROM public.event_requirements r WHERE r.id = v_assignment.event_requirement_id AND r.team_id IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM public.team_memberships tm JOIN public.teams t ON t.id = tm.team_id
                              WHERE tm.team_id = r.team_id AND tm.user_id = p_proposed_user_id AND tm.status = 'active' AND t.status = 'active')
        ) THEN
            RAISE EXCEPTION 'La persona propuesta no pertenece al equipo';
        END IF;
        PERFORM vc_private.validate_assignment_with_start(
            v_revision.organization_id, v_assignment.ministry_id, v_assignment.event_id, v_assignment.service_role_id,
            p_proposed_user_id, v_assignment.arrival_at, v_assignment.starts_at, v_assignment.ends_at, NULL
        );
        IF EXISTS (
            SELECT 1 FROM public.assignments a JOIN public.planning_revisions r ON r.id = a.planning_revision_id
            WHERE a.user_id = p_proposed_user_id AND a.event_id = v_assignment.event_id AND a.ministry_id = v_assignment.ministry_id
              AND r.status = 'published' AND a.status IN ('pending', 'confirmed', 'replacement_requested')
              AND a.arrival_at < v_assignment.ends_at AND a.ends_at > v_assignment.arrival_at
              AND NOT EXISTS (SELECT 1 FROM public.role_compatibility c WHERE c.organization_id = v_revision.organization_id AND c.is_compatible = true
                              AND ((c.role_a_id = a.service_role_id AND c.role_b_id = v_assignment.service_role_id)
                                   OR (c.role_b_id = a.service_role_id AND c.role_a_id = v_assignment.service_role_id)))
        ) THEN
            RAISE EXCEPTION 'La persona propuesta tiene otro turno incompatible';
        END IF;
    END IF;

    INSERT INTO public.replacement_requests (assignment_id, requested_by, proposed_user_id, reason, status)
    VALUES (p_assignment_id, auth.uid(), p_proposed_user_id, NULLIF(trim(p_reason), ''), 'pending')
    RETURNING id INTO v_request_id;

    UPDATE public.assignments SET status = 'replacement_requested', updated_at = now() WHERE id = p_assignment_id;

    INSERT INTO public.notifications (organization_id, user_id, ministry_id, event_id, assignment_id, type, title, message, action_url, deduplication_key)
    SELECT DISTINCT v_revision.organization_id, p.user_id, v_assignment.ministry_id, v_assignment.event_id, p_assignment_id,
        'replacement_requested', 'Solicitud de reemplazo', 'Un servidor necesita ser reemplazado en su próximo turno.', '/reemplazos', 'replacement:' || v_request_id::text
    FROM public.permission_assignments p
    JOIN public.organization_memberships om ON om.organization_id = p.organization_id AND om.user_id = p.user_id AND om.status = 'active'
    WHERE p.organization_id = v_revision.organization_id
      AND (p.permission = 'organization_admin'
           OR (p.permission = 'ministry_leader' AND p.ministry_id = v_assignment.ministry_id
               AND EXISTS (SELECT 1 FROM public.ministry_memberships mm WHERE mm.ministry_id = p.ministry_id AND mm.user_id = p.user_id AND mm.status = 'active')))
    ON CONFLICT DO NOTHING;

    INSERT INTO public.notification_jobs (organization_id, user_id, assignment_id, notification_id, channel, job_type, subject, payload, scheduled_at, deduplication_key)
    SELECT n.organization_id, n.user_id, v_assignment.id, n.id, 'email', 'replacement_requested', 'Viña Connect: nueva solicitud de reemplazo',
        jsonb_build_object('recipient_name', pr.full_name, 'replacement_request_id', v_request_id, 'assignment_id', v_assignment.id,
            'event_id', e.id, 'event_name', e.name, 'ministry_name', m.name, 'role_name', sr.name, 'team_name', t.name,
            'arrival_at', v_assignment.arrival_at, 'starts_at', v_assignment.starts_at, 'ends_at', v_assignment.ends_at,
            'location', e.location, 'timezone', o.timezone, 'action_url', '/reemplazos'),
        now(), 'replacement-request-email:' || v_request_id::text || ':' || n.user_id::text
    FROM public.notifications n
    JOIN public.organizations o ON o.id = n.organization_id
    JOIN public.events e ON e.id = v_assignment.event_id
    JOIN public.ministries m ON m.id = v_assignment.ministry_id
    JOIN public.service_roles sr ON sr.id = v_assignment.service_role_id
    JOIN public.event_requirements er ON er.id = v_assignment.event_requirement_id
    LEFT JOIN public.teams t ON t.id = er.team_id
    LEFT JOIN public.profiles pr ON pr.id = n.user_id
    JOIN public.organization_memberships om ON om.organization_id = n.organization_id AND om.user_id = n.user_id AND om.status = 'active'
    WHERE n.organization_id = v_revision.organization_id AND n.assignment_id = v_assignment.id
      AND n.type = 'replacement_requested' AND n.deduplication_key = 'replacement:' || v_request_id::text
    ON CONFLICT (organization_id, deduplication_key) DO NOTHING;

    INSERT INTO public.audit_logs (organization_id, actor_user_id, ministry_id, action, entity_type, entity_id)
    VALUES (v_revision.organization_id, auth.uid(), v_assignment.ministry_id, 'request_replacement', 'replacement_request', v_request_id);
    RETURN v_request_id;
END;
$function$;

CREATE OR REPLACE FUNCTION vc_private.resolve_replacement(p_assignment_id uuid, p_request_id uuid, p_approved boolean, p_replacement_user_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_old public.assignments%ROWTYPE;
    v_revision public.planning_revisions%ROWTYPE;
    v_event public.events%ROWTYPE;
    v_request public.replacement_requests%ROWTYPE;
    v_requirement public.event_requirements%ROWTYPE;
    v_target uuid;
    v_new_id uuid;
    v_request_id uuid;
    v_user uuid;
    v_notification_key text;
BEGIN
    IF p_approved IS NULL THEN RAISE EXCEPTION 'Decisión no válida'; END IF;
    SELECT * INTO v_old FROM public.assignments WHERE id = p_assignment_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Turno no encontrado'; END IF;
    IF NOT vc_private.can_manage_ministry(v_old.ministry_id) THEN RAISE EXCEPTION 'Permisos insuficientes'; END IF;

    SELECT * INTO v_event FROM public.events WHERE id = v_old.event_id FOR UPDATE;
    SELECT * INTO v_old FROM public.assignments WHERE id = p_assignment_id;
    SELECT * INTO v_revision FROM public.planning_revisions WHERE id = v_old.planning_revision_id;
    SELECT * INTO v_requirement FROM public.event_requirements WHERE id = v_old.event_requirement_id;

    IF v_event.status <> 'scheduled' OR v_event.starts_at <= now() OR v_revision.status <> 'published' THEN
        RAISE EXCEPTION 'El turno ya no está disponible';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.ministries WHERE id = v_old.ministry_id AND status = 'active') THEN
        RAISE EXCEPTION 'Ministerio no disponible';
    END IF;
    IF NOT vc_private.can_manage_ministry(v_old.ministry_id) THEN RAISE EXCEPTION 'Permisos insuficientes'; END IF;

    SELECT * INTO v_request FROM public.replacement_requests
    WHERE assignment_id = p_assignment_id AND status = 'pending' AND (p_request_id IS NULL OR id = p_request_id) FOR UPDATE;
    IF p_request_id IS NOT NULL AND v_request.id IS NULL THEN
        RAISE EXCEPTION 'La solicitud no existe o ya fue procesada';
    END IF;

    IF NOT p_approved THEN
        IF v_request.id IS NULL OR v_old.status <> 'replacement_requested' THEN RAISE EXCEPTION 'No existe una solicitud pendiente'; END IF;
        PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_old.user_id::text, 0));
        UPDATE public.replacement_requests SET status = 'rejected', resolved_by = auth.uid(), resolved_at = now(), updated_at = now() WHERE id = v_request.id;
        UPDATE public.assignments SET status = 'confirmed', updated_at = now() WHERE id = p_assignment_id;
        INSERT INTO public.notifications (organization_id, user_id, ministry_id, event_id, assignment_id, type, title, message, action_url, deduplication_key)
        VALUES (v_revision.organization_id, v_old.user_id, v_old.ministry_id, v_old.event_id, v_old.id, 'replacement_rejected', 'Solicitud de reemplazo rechazada',
            'Tu solicitud fue rechazada. Comunícate con tu líder para coordinar el servicio.', '/mi-calendario', 'replacement-rejected:' || v_request.id::text)
        ON CONFLICT DO NOTHING;
        INSERT INTO public.audit_logs (organization_id, actor_user_id, ministry_id, action, entity_type, entity_id)
        VALUES (v_revision.organization_id, auth.uid(), v_old.ministry_id, 'reject_replacement', 'replacement_request', v_request.id);
        UPDATE public.notification_jobs j SET status = 'cancelled', updated_at = now()
        WHERE j.organization_id = v_revision.organization_id AND j.assignment_id = v_old.id AND j.job_type = 'replacement_requested'
          AND j.payload ->> 'replacement_request_id' = v_request.id::text AND j.status IN ('pending', 'failed');
        INSERT INTO public.notification_jobs (organization_id, user_id, assignment_id, notification_id, channel, job_type, subject, payload, scheduled_at, deduplication_key)
        SELECT n.organization_id, v_old.user_id, v_old.id, n.id, 'email', 'replacement_rejected', 'Viña Connect: respuesta a tu solicitud de reemplazo',
            jsonb_build_object('recipient_name', pr.full_name, 'replacement_request_id', v_request.id, 'assignment_id', v_old.id, 'version', v_old.version,
                'event_id', v_event.id, 'event_name', v_event.name, 'ministry_name', m.name, 'role_name', sr.name, 'team_name', t.name,
                'arrival_at', v_old.arrival_at, 'starts_at', v_old.starts_at, 'ends_at', v_old.ends_at, 'location', v_event.location, 'timezone', o.timezone, 'action_url', '/mi-calendario'),
            now(), 'replacement-rejected-email:' || v_request.id::text || ':' || v_old.user_id::text
        FROM public.notifications n JOIN public.organizations o ON o.id = n.organization_id JOIN public.ministries m ON m.id = v_old.ministry_id
        JOIN public.service_roles sr ON sr.id = v_old.service_role_id LEFT JOIN public.teams t ON t.id = v_requirement.team_id
        LEFT JOIN public.profiles pr ON pr.id = v_old.user_id
        JOIN public.organization_memberships om ON om.organization_id = n.organization_id AND om.user_id = v_old.user_id AND om.status = 'active'
        WHERE n.organization_id = v_revision.organization_id AND n.user_id = v_old.user_id AND n.assignment_id = v_old.id
          AND n.type = 'replacement_rejected' AND n.deduplication_key = 'replacement-rejected:' || v_request.id::text
        ON CONFLICT (organization_id, deduplication_key) DO NOTHING;
        UPDATE public.notification_jobs j
        SET status = 'pending', scheduled_at = GREATEST(v_old.arrival_at - interval '48 hours', now()), processing_started_at = NULL, claim_token = NULL, updated_at = now()
        WHERE j.organization_id = v_revision.organization_id AND j.assignment_id = v_old.id AND j.user_id = v_old.user_id
          AND j.job_type = 'service_reminder' AND j.channel IN ('email', 'internal') AND j.status = 'cancelled'
          AND j.sent_at IS NULL AND j.provider_message_id IS NULL AND j.attempts = 0 AND j.updated_at >= v_request.updated_at
          AND j.payload ->> 'version' = v_old.version::text AND v_old.arrival_at > now() AND vc_private.can_deliver_job(j);
        RETURN NULL;
    END IF;

    IF v_old.status NOT IN ('pending', 'confirmed', 'rejected', 'replacement_requested') THEN RAISE EXCEPTION 'El turno no admite reemplazos'; END IF;
    IF v_request.id IS NOT NULL AND v_old.status <> 'replacement_requested' THEN RAISE EXCEPTION 'Estado de solicitud incompatible'; END IF;
    IF v_old.status = 'replacement_requested' AND v_request.id IS NULL THEN RAISE EXCEPTION 'Solicitud pendiente no encontrada'; END IF;
    IF EXISTS (SELECT 1 FROM public.planning_revisions WHERE event_id = v_old.event_id AND ministry_id = v_old.ministry_id AND status = 'draft') THEN
        RAISE EXCEPTION 'Existe un borrador. Debes resolverlo o descartarlo antes de aprobar el reemplazo';
    END IF;
    v_target := COALESCE(p_replacement_user_id, v_request.proposed_user_id);
    IF v_target IS NULL THEN RAISE EXCEPTION 'Selecciona un reemplazante'; END IF;
    IF v_target = v_old.user_id THEN RAISE EXCEPTION 'El reemplazante debe ser otra persona'; END IF;

    FOR v_user IN SELECT DISTINCT u FROM unnest(ARRAY[v_old.user_id, v_target]) AS t(u) ORDER BY u LOOP
        PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user::text, 0));
    END LOOP;
    PERFORM vc_private.validate_assignment_with_start(
        v_revision.organization_id, v_old.ministry_id, v_old.event_id, v_old.service_role_id,
        v_target, v_old.arrival_at, v_old.starts_at, v_old.ends_at, NULL
    );
    IF v_requirement.team_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.team_memberships tm JOIN public.teams t ON t.id = tm.team_id
        WHERE tm.team_id = v_requirement.team_id AND tm.user_id = v_target AND tm.status = 'active' AND t.status = 'active'
    ) THEN
        RAISE EXCEPTION 'El reemplazante no pertenece al equipo';
    END IF;
    IF EXISTS (
        SELECT 1 FROM public.assignments a JOIN public.planning_revisions r ON r.id = a.planning_revision_id
        WHERE a.user_id = v_target AND a.event_id = v_old.event_id AND a.ministry_id = v_old.ministry_id
          AND r.status = 'published' AND a.status IN ('pending', 'confirmed', 'replacement_requested')
          AND a.arrival_at < v_old.ends_at AND a.ends_at > v_old.arrival_at
          AND NOT EXISTS (SELECT 1 FROM public.role_compatibility c WHERE c.organization_id = v_revision.organization_id AND c.is_compatible = true
                          AND ((c.role_a_id = a.service_role_id AND c.role_b_id = v_old.service_role_id)
                               OR (c.role_b_id = a.service_role_id AND c.role_a_id = v_old.service_role_id)))
    ) THEN
        RAISE EXCEPTION 'El reemplazante tiene otro turno incompatible';
    END IF;
    IF EXISTS (
        SELECT 1 FROM public.assignments WHERE event_requirement_id = v_old.event_requirement_id AND slot_number = v_old.slot_number
          AND id <> v_old.id AND status IN ('pending', 'confirmed', 'replacement_requested')
    ) THEN
        RAISE EXCEPTION 'El cupo ya está ocupado';
    END IF;

    UPDATE public.assignments SET status = 'cancelled', version = version + 1, updated_at = now() WHERE id = v_old.id AND status <> 'rejected';
    UPDATE public.notification_jobs SET status = 'cancelled', updated_at = now() WHERE assignment_id = v_old.id AND status IN ('pending', 'failed');

    INSERT INTO public.assignments (planning_revision_id, event_requirement_id, event_id, ministry_id, service_role_id, user_id, slot_number, arrival_at, starts_at, ends_at, status, assigned_by, published_at)
    VALUES (v_old.planning_revision_id, v_old.event_requirement_id, v_old.event_id, v_old.ministry_id, v_old.service_role_id, v_target, v_old.slot_number, v_old.arrival_at, v_old.starts_at, v_old.ends_at, 'pending', auth.uid(), now())
    RETURNING id INTO v_new_id;

    IF v_request.id IS NOT NULL THEN
        UPDATE public.replacement_requests SET replacement_assignment_id = v_new_id, status = 'approved', resolved_by = auth.uid(), resolved_at = now(), updated_at = now() WHERE id = v_request.id RETURNING id INTO v_request_id;
    ELSE
        INSERT INTO public.replacement_requests (assignment_id, requested_by, proposed_user_id, replacement_assignment_id, status, resolved_by, resolved_at)
        VALUES (v_old.id, auth.uid(), v_target, v_new_id, 'approved', auth.uid(), now()) RETURNING id INTO v_request_id;
    END IF;

    v_notification_key := 'replacement-approved:' || v_request_id::text;
    INSERT INTO public.notifications (organization_id, user_id, ministry_id, event_id, assignment_id, type, title, message, action_url, deduplication_key)
    VALUES
        (v_revision.organization_id, v_old.user_id, v_old.ministry_id, v_old.event_id, v_old.id, 'replacement_approved', 'Reemplazo asignado', 'Tu turno original ha sido reasignado a otro servidor.', '/mi-calendario', v_notification_key),
        (v_revision.organization_id, v_target, v_old.ministry_id, v_old.event_id, v_new_id, 'replacement_assigned', 'Nuevo turno asignado', 'Se te ha asignado un turno como reemplazante. Debes confirmarlo.', '/mi-calendario', v_notification_key)
    ON CONFLICT DO NOTHING;

    INSERT INTO public.notification_jobs (organization_id, user_id, assignment_id, notification_id, channel, job_type, subject, payload, scheduled_at, deduplication_key)
    SELECT n.organization_id, n.user_id, n.assignment_id, n.id, 'email', n.type, 'Viña Connect: ' || n.title,
        jsonb_build_object('title', n.title, 'message', n.message, 'assignment_id', n.assignment_id), now(), v_notification_key || ':' || n.user_id::text
    FROM public.notifications n WHERE n.organization_id = v_revision.organization_id AND n.deduplication_key = v_notification_key
    ON CONFLICT DO NOTHING;

    INSERT INTO public.notification_jobs (organization_id, user_id, assignment_id, publication_batch_id, channel, job_type, subject, payload, scheduled_at, deduplication_key)
    SELECT v_revision.organization_id, a.user_id, a.id, v_revision.publication_batch_id, c.channel, 'service_reminder', 'Viña Connect: recuerda tu próximo servicio',
        jsonb_build_object('assignment_id', a.id, 'event_id', a.event_id, 'ministry_id', a.ministry_id, 'version', a.version, 'arrival_at', a.arrival_at),
        a.arrival_at - interval '48 hours', 'reminder:' || a.logical_assignment_id::text || ':' || a.version::text || ':' || c.channel
    FROM public.assignments a CROSS JOIN (VALUES ('email'), ('internal')) AS c(channel)
    WHERE a.id = v_new_id AND a.arrival_at - interval '48 hours' > now()
    ON CONFLICT DO NOTHING;

    INSERT INTO public.audit_logs (organization_id, actor_user_id, ministry_id, action, entity_type, entity_id, metadata)
    VALUES (v_revision.organization_id, auth.uid(), v_old.ministry_id, 'approve_replacement', 'replacement_request', v_request_id,
        jsonb_build_object('original_assignment_id', v_old.id, 'original_user_id', v_old.user_id, 'replacement_assignment_id', v_new_id, 'replacement_user_id', v_target));
    RETURN v_new_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.vc_respond_assignments(p_responses jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_response record;
    v_assignment public.assignments%ROWTYPE;
    v_revision public.planning_revisions%ROWTYPE;
    v_status text;
    v_count integer := 0;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Debes iniciar sesión'; END IF;
    IF p_responses IS NULL OR jsonb_typeof(p_responses) <> 'array' THEN RAISE EXCEPTION 'Respuestas no válidas'; END IF;
    IF jsonb_array_length(p_responses) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Selecciona entre 1 y 200 turnos'; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_to_recordset(p_responses) AS x(assignment_id uuid, version integer, accepted boolean)
               WHERE assignment_id IS NULL OR version IS NULL OR accepted IS NULL) THEN
        RAISE EXCEPTION 'Existen respuestas incompletas';
    END IF;
    IF (SELECT COUNT(DISTINCT assignment_id) FROM jsonb_to_recordset(p_responses) AS x(assignment_id uuid)) <> jsonb_array_length(p_responses) THEN
        RAISE EXCEPTION 'Existen turnos duplicados';
    END IF;

    PERFORM e.id FROM public.events e
    WHERE e.id IN (SELECT a.event_id FROM public.assignments a JOIN jsonb_to_recordset(p_responses) AS x(assignment_id uuid) ON x.assignment_id = a.id WHERE a.user_id = auth.uid())
    ORDER BY e.id FOR UPDATE;
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text, 0));

    FOR v_response IN SELECT * FROM jsonb_to_recordset(p_responses) AS x(assignment_id uuid, version integer, accepted boolean) ORDER BY assignment_id LOOP
        SELECT * INTO v_assignment FROM public.assignments WHERE id = v_response.assignment_id AND user_id = auth.uid() FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Turno no encontrado o acceso no autorizado'; END IF;
        SELECT * INTO v_revision FROM public.planning_revisions WHERE id = v_assignment.planning_revision_id;
        IF NOT vc_private.is_active_member(v_revision.organization_id) THEN RAISE EXCEPTION 'Usuario no autorizado'; END IF;
        IF v_revision.status <> 'published' THEN RAISE EXCEPTION 'El turno ya no pertenece a la versión publicada'; END IF;
        IF v_assignment.version <> v_response.version THEN RAISE EXCEPTION 'El turno fue modificado. Actualiza tu calendario'; END IF;
        IF NOT EXISTS (SELECT 1 FROM public.events WHERE id = v_assignment.event_id AND status = 'scheduled' AND starts_at > now()) THEN
            RAISE EXCEPTION 'El evento ya no está disponible';
        END IF;

        v_status := CASE WHEN v_response.accepted THEN 'confirmed' ELSE 'rejected' END;
        IF v_assignment.status = v_status THEN CONTINUE; END IF;
        IF v_assignment.status <> 'pending' THEN RAISE EXCEPTION 'El turno ya fue respondido'; END IF;

        IF v_response.accepted AND EXISTS (
            SELECT 1 FROM public.availability av WHERE av.organization_id = v_revision.organization_id AND av.user_id = auth.uid()
              AND av.status = 'active' AND av.is_recurring = false AND av.starts_at < v_assignment.ends_at AND av.ends_at > v_assignment.arrival_at
        ) THEN
            RAISE EXCEPTION 'Tienes una indisponibilidad registrada para este turno';
        END IF;
        IF v_response.accepted AND EXISTS (
            SELECT 1 FROM public.availability av WHERE av.organization_id = v_revision.organization_id AND av.user_id = auth.uid()
              AND av.status = 'active' AND av.is_recurring = true AND av.starts_at < v_assignment.ends_at
              AND (av.recurrence_until IS NULL OR av.recurrence_until >= (v_assignment.arrival_at AT TIME ZONE av.timezone)::date)
        ) THEN
            RAISE EXCEPTION 'Existe una indisponibilidad recurrente pendiente de evaluación';
        END IF;

        UPDATE public.assignments SET status = v_status, confirmed_at = CASE WHEN v_response.accepted THEN now() ELSE NULL END, responded_at = now(), updated_at = now()
        WHERE id = v_assignment.id;
        IF NOT v_response.accepted THEN
            UPDATE public.notification_jobs SET status = 'cancelled', updated_at = now()
            WHERE assignment_id = v_assignment.id AND job_type = 'service_reminder' AND status IN ('pending', 'failed');
        END IF;
        UPDATE public.replacement_requests SET status = CASE WHEN v_response.accepted THEN 'completed' ELSE 'rejected' END, updated_at = now(), resolved_at = now()
        WHERE replacement_assignment_id = v_assignment.id AND status = 'approved';

        INSERT INTO public.notifications (organization_id, user_id, ministry_id, event_id, assignment_id, type, title, message, action_url, deduplication_key)
        SELECT DISTINCT v_revision.organization_id, p.user_id, v_assignment.ministry_id, v_assignment.event_id, v_assignment.id,
            CASE WHEN v_response.accepted THEN 'assignment_confirmed' ELSE 'assignment_rejected' END,
            CASE WHEN v_response.accepted THEN 'Turno confirmado' ELSE 'Turno rechazado' END,
            CASE WHEN v_response.accepted THEN 'Un servidor confirmó su turno.' ELSE 'Un servidor rechazó su turno. Debes cubrir la vacante.' END,
            '/planificacion/' || v_assignment.event_id::text,
            'response:' || v_assignment.id::text || ':' || v_assignment.version::text || ':' || v_status
        FROM public.permission_assignments p
        JOIN public.organization_memberships om ON om.organization_id = p.organization_id AND om.user_id = p.user_id AND om.status = 'active'
        WHERE p.organization_id = v_revision.organization_id
          AND (p.permission = 'organization_admin'
               OR (p.permission = 'ministry_leader' AND p.ministry_id = v_assignment.ministry_id
                   AND EXISTS (SELECT 1 FROM public.ministry_memberships mm WHERE mm.ministry_id = p.ministry_id AND mm.user_id = p.user_id AND mm.status = 'active')))
        ON CONFLICT DO NOTHING;

        IF NOT v_response.accepted THEN
            INSERT INTO public.notification_jobs (organization_id, user_id, assignment_id, notification_id, channel, job_type, subject, payload, scheduled_at, deduplication_key)
            SELECT n.organization_id, n.user_id, v_assignment.id, n.id, 'email', 'assignment_rejected', 'Viña Connect: turno rechazado, vacante por cubrir',
                jsonb_build_object('recipient_name', leader.full_name, 'server_name', server_profile.full_name, 'assignment_id', v_assignment.id, 'version', v_assignment.version,
                    'event_id', e.id, 'event_name', e.name, 'ministry_name', m.name, 'team_name', t.name, 'role_name', sr.name,
                    'arrival_at', v_assignment.arrival_at, 'starts_at', v_assignment.starts_at, 'ends_at', v_assignment.ends_at,
                    'location', e.location, 'timezone', o.timezone, 'action_url', '/planificacion/' || e.id::text),
                now(), 'assignment-rejected-email:' || v_assignment.id::text || ':' || v_assignment.version::text || ':' || n.user_id::text
            FROM public.notifications n JOIN public.organizations o ON o.id = n.organization_id JOIN public.events e ON e.id = v_assignment.event_id
            JOIN public.ministries m ON m.id = v_assignment.ministry_id JOIN public.service_roles sr ON sr.id = v_assignment.service_role_id
            JOIN public.event_requirements er ON er.id = v_assignment.event_requirement_id LEFT JOIN public.teams t ON t.id = er.team_id
            LEFT JOIN public.profiles leader ON leader.id = n.user_id LEFT JOIN public.profiles server_profile ON server_profile.id = v_assignment.user_id
            JOIN public.organization_memberships om ON om.organization_id = n.organization_id AND om.user_id = n.user_id AND om.status = 'active'
            WHERE n.organization_id = v_revision.organization_id AND n.assignment_id = v_assignment.id AND n.type = 'assignment_rejected'
              AND n.user_id <> v_assignment.user_id AND n.deduplication_key = 'response:' || v_assignment.id::text || ':' || v_assignment.version::text || ':rejected'
            ON CONFLICT (organization_id, deduplication_key) DO NOTHING;
        END IF;

        INSERT INTO public.audit_logs (organization_id, actor_user_id, ministry_id, action, entity_type, entity_id, old_values, new_values)
        VALUES (v_revision.organization_id, auth.uid(), v_assignment.ministry_id, 'respond_assignment', 'assignment', v_assignment.id,
            jsonb_build_object('status', v_assignment.status), jsonb_build_object('status', v_status));
        v_count := v_count + 1;
    END LOOP;
    RETURN v_count;
END;
$function$;

CREATE OR REPLACE FUNCTION vc_private.can_deliver_job(p_job notification_jobs)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_preferences jsonb;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.organization_memberships om WHERE om.organization_id = p_job.organization_id AND om.user_id = p_job.user_id AND om.status = 'active') THEN RETURN false; END IF;
    SELECT notification_preferences INTO v_preferences FROM public.profile_private WHERE user_id = p_job.user_id;
    v_preferences := COALESCE(v_preferences, '{}'::jsonb);
    IF p_job.channel = 'email' THEN
        IF COALESCE(v_preferences ->> 'email_enabled', 'true') = 'false' THEN RETURN false; END IF;
        IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_job.user_id AND u.email IS NOT NULL AND u.email_confirmed_at IS NOT NULL) THEN RETURN false; END IF;
    END IF;
    IF p_job.job_type = 'service_reminder' THEN
        IF COALESCE(v_preferences ->> 'reminders_enabled', 'true') = 'false' THEN RETURN false; END IF;
        IF NOT EXISTS (
            SELECT 1 FROM public.assignments a JOIN public.planning_revisions r ON r.id = a.planning_revision_id
            JOIN public.events e ON e.id = a.event_id JOIN public.ministry_memberships mm ON mm.ministry_id = a.ministry_id AND mm.user_id = a.user_id
            JOIN public.ministries m ON m.id = a.ministry_id JOIN public.user_service_roles ur ON ur.service_role_id = a.service_role_id AND ur.user_id = a.user_id
            JOIN public.service_roles sr ON sr.id = a.service_role_id
            WHERE a.id = p_job.assignment_id AND a.user_id = p_job.user_id AND r.organization_id = p_job.organization_id
              AND r.status = 'published' AND e.status = 'scheduled' AND m.status = 'active' AND mm.status = 'active'
              AND ur.status = 'active' AND sr.status = 'active' AND a.status IN ('pending', 'confirmed')
              AND a.arrival_at > now() AND a.version::text = p_job.payload ->> 'version'
        ) THEN RETURN false; END IF;
    END IF;
    IF p_job.channel = 'email' AND (p_job.job_type = 'reconfirmation_required' OR (p_job.job_type = 'assignment_updated' AND (
        p_job.payload @> '{"requires_reconfirmation": true}'::jsonb OR p_job.payload @> '{"reconfirmation_required": true}'::jsonb OR p_job.payload @> '{"confirmation_reset": true}'::jsonb
    ))) AND NOT EXISTS (
        SELECT 1 FROM public.assignments a WHERE a.id = p_job.assignment_id AND a.user_id = p_job.user_id AND a.status = 'pending'
          AND (NOT (p_job.payload ? 'version') OR a.version::text = p_job.payload ->> 'version')
    ) THEN RETURN false; END IF;
    IF p_job.job_type = 'assignment_updated' AND NOT EXISTS (
        SELECT 1 FROM public.assignments a JOIN public.planning_revisions r ON r.id = a.planning_revision_id JOIN public.events e ON e.id = a.event_id
        WHERE a.id = p_job.assignment_id AND a.user_id = p_job.user_id AND r.organization_id = p_job.organization_id
          AND r.status = 'published' AND e.status = 'scheduled' AND a.status IN ('pending', 'confirmed')
          AND a.arrival_at > now() AND a.version::text = p_job.payload ->> 'version'
    ) THEN RETURN false; END IF;
    IF p_job.job_type IN ('service_reminder', 'assignment_updated', 'new_assignment', 'reconfirmation_required', 'replacement_assigned') THEN
        IF p_job.assignment_id IS NULL THEN RETURN false; END IF;
        IF NOT EXISTS (
            SELECT 1 FROM public.assignments a
            JOIN public.event_requirements er ON er.id = a.event_requirement_id AND er.ministry_id = a.ministry_id AND er.planning_revision_id = a.planning_revision_id
            JOIN public.planning_revisions r ON r.id = a.planning_revision_id JOIN public.events e ON e.id = a.event_id
            JOIN public.ministries m ON m.id = a.ministry_id JOIN public.ministry_memberships mm ON mm.ministry_id = a.ministry_id AND mm.user_id = a.user_id
            JOIN public.user_service_roles ur ON ur.service_role_id = a.service_role_id AND ur.user_id = a.user_id AND ur.ministry_id = a.ministry_id
            JOIN public.service_roles sr ON sr.id = a.service_role_id AND sr.ministry_id = a.ministry_id
            WHERE a.id = p_job.assignment_id AND a.user_id = p_job.user_id AND r.organization_id = p_job.organization_id
              AND e.organization_id = p_job.organization_id AND m.organization_id = p_job.organization_id
              AND r.status = 'published' AND e.status = 'scheduled' AND m.status = 'active' AND mm.status = 'active'
              AND ur.status = 'active' AND sr.status = 'active' AND a.status IN ('pending', 'confirmed') AND a.arrival_at > now()
              AND (er.team_id IS NULL OR EXISTS (SELECT 1 FROM public.team_memberships tm JOIN public.teams t ON t.id = tm.team_id
                   WHERE tm.team_id = er.team_id AND tm.user_id = a.user_id AND tm.ministry_id = a.ministry_id AND t.ministry_id = a.ministry_id AND tm.status = 'active' AND t.status = 'active'))
        ) THEN RETURN false; END IF;
    END IF;
    IF p_job.job_type IN ('replacement_requested', 'assignment_rejected') THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.assignments a JOIN public.planning_revisions r ON r.id = a.planning_revision_id
            JOIN public.events e ON e.id = a.event_id JOIN public.ministries m ON m.id = a.ministry_id
            JOIN public.permission_assignments pa ON pa.organization_id = r.organization_id AND pa.user_id = p_job.user_id
            WHERE a.id = p_job.assignment_id AND r.organization_id = p_job.organization_id AND e.organization_id = p_job.organization_id AND m.organization_id = p_job.organization_id
              AND r.status = 'published' AND e.status = 'scheduled' AND e.starts_at > now() AND m.status = 'active'
              AND (pa.permission = 'organization_admin'
                   OR (pa.permission = 'ministry_leader' AND pa.ministry_id = a.ministry_id
                       AND EXISTS (SELECT 1 FROM public.ministry_memberships mm WHERE mm.ministry_id = a.ministry_id AND mm.user_id = p_job.user_id AND mm.organization_id = p_job.organization_id AND mm.status = 'active')))
        ) THEN RETURN false; END IF;
    END IF;
    IF p_job.job_type = 'replacement_requested' THEN
        IF NOT EXISTS (SELECT 1 FROM public.replacement_requests rr JOIN public.assignments a ON a.id = rr.assignment_id
                       WHERE rr.id::text = p_job.payload ->> 'replacement_request_id' AND rr.assignment_id = p_job.assignment_id AND rr.status = 'pending' AND a.status = 'replacement_requested')
        THEN RETURN false; END IF;
    END IF;
    IF p_job.job_type = 'assignment_rejected' THEN
        IF NOT EXISTS (SELECT 1 FROM public.assignments a WHERE a.id = p_job.assignment_id AND a.status = 'rejected' AND a.version::text = p_job.payload ->> 'version'
                       AND NOT EXISTS (SELECT 1 FROM public.assignments rep WHERE rep.event_requirement_id = a.event_requirement_id AND rep.slot_number = a.slot_number AND rep.id <> a.id AND rep.status IN ('pending', 'confirmed', 'replacement_requested')))
        THEN RETURN false; END IF;
    END IF;
    IF p_job.job_type = 'planning_published' THEN
        IF NOT EXISTS (SELECT 1 FROM public.publication_batches pb JOIN public.planning_revisions r ON r.publication_batch_id = pb.id AND r.ministry_id = pb.ministry_id AND r.organization_id = pb.organization_id
                       JOIN public.events e ON e.id = r.event_id AND e.organization_id = pb.organization_id JOIN public.ministries m ON m.id = pb.ministry_id AND m.organization_id = pb.organization_id
                       WHERE pb.id = p_job.publication_batch_id AND pb.organization_id = p_job.organization_id AND pb.status = 'published' AND r.status = 'published' AND e.status = 'scheduled' AND e.starts_at > now() AND m.status = 'active')
        THEN RETURN false; END IF;
    END IF;
    IF p_job.job_type = 'replacement_assigned' THEN
        IF NOT EXISTS (SELECT 1 FROM public.replacement_requests rr JOIN public.assignments a ON a.id = rr.replacement_assignment_id
                       WHERE a.id = p_job.assignment_id AND a.user_id = p_job.user_id AND a.status = 'pending' AND rr.status = 'approved')
        THEN RETURN false; END IF;
    END IF;
    IF p_job.job_type = 'replacement_approved' THEN
        IF NOT EXISTS (SELECT 1 FROM public.replacement_requests rr JOIN public.assignments orig ON orig.id = rr.assignment_id JOIN public.assignments nuevo ON nuevo.id = rr.replacement_assignment_id
                       JOIN public.planning_revisions r ON r.id = nuevo.planning_revision_id JOIN public.events e ON e.id = nuevo.event_id
                       WHERE orig.id = p_job.assignment_id AND orig.user_id = p_job.user_id AND r.organization_id = p_job.organization_id AND e.organization_id = p_job.organization_id
                         AND rr.status IN ('approved', 'completed') AND nuevo.status IN ('pending', 'confirmed', 'replacement_requested') AND r.status = 'published' AND e.status = 'scheduled' AND e.starts_at > now())
        THEN RETURN false; END IF;
    END IF;
    IF p_job.job_type = 'replacement_rejected' THEN
        IF NOT EXISTS (SELECT 1 FROM public.replacement_requests rr JOIN public.assignments a ON a.id = rr.assignment_id JOIN public.planning_revisions r ON r.id = a.planning_revision_id JOIN public.events e ON e.id = a.event_id
                       WHERE rr.id::text = p_job.payload ->> 'replacement_request_id' AND rr.assignment_id = p_job.assignment_id AND rr.status = 'rejected'
                         AND a.user_id = p_job.user_id AND a.status = 'confirmed' AND a.version::text = p_job.payload ->> 'version'
                         AND r.organization_id = p_job.organization_id AND e.organization_id = p_job.organization_id AND r.status = 'published' AND e.status = 'scheduled' AND e.starts_at > now())
        THEN RETURN false; END IF;
    END IF;
    RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.vc_claim_email_jobs(p_limit integer DEFAULT 25)
 RETURNS TABLE(job_id uuid, claim_token uuid, recipient_email text, subject text, job_type text, payload jsonb, idempotency_key text, attempt_number integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_job public.notification_jobs%ROWTYPE;
    v_token uuid;
    v_email text;
    v_payload jsonb;
BEGIN
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Límite de procesamiento no válido'; END IF;
    UPDATE public.notification_jobs j SET status = 'failed', claim_token = NULL, processing_started_at = NULL, last_error = 'Número máximo de intentos alcanzado', updated_at = now()
    WHERE j.channel = 'email' AND j.attempts >= j.max_attempts AND (j.status = 'pending' OR (j.status = 'processing' AND j.processing_started_at < now() - interval '10 minutes'));

    FOR v_job IN SELECT j.* FROM public.notification_jobs j WHERE j.channel = 'email' AND j.scheduled_at <= now() AND j.attempts < j.max_attempts
        AND (j.status = 'pending' OR (j.status = 'processing' AND j.processing_started_at < now() - interval '10 minutes'))
        ORDER BY j.scheduled_at, j.id LIMIT p_limit FOR UPDATE SKIP LOCKED
    LOOP
        IF NOT vc_private.can_deliver_job(v_job) THEN
            UPDATE public.notification_jobs j SET status = 'cancelled', claim_token = NULL, processing_started_at = NULL, updated_at = now() WHERE j.id = v_job.id;
            CONTINUE;
        END IF;
        SELECT u.email INTO v_email FROM auth.users u WHERE u.id = v_job.user_id AND u.email_confirmed_at IS NOT NULL;
        v_token := gen_random_uuid();
        UPDATE public.notification_jobs j SET status = 'processing', attempts = j.attempts + 1, claim_token = v_token, processing_started_at = now(), updated_at = now() WHERE j.id = v_job.id;
        v_payload := v_job.payload;
        IF v_job.notification_id IS NOT NULL THEN
            SELECT v_payload || jsonb_build_object('title', n.title, 'message', n.message, 'action_url', n.action_url) INTO v_payload
            FROM public.notifications n WHERE n.id = v_job.notification_id AND n.organization_id = v_job.organization_id AND n.user_id = v_job.user_id;
        END IF;
        IF v_job.job_type = 'service_reminder' THEN
            SELECT v_payload || jsonb_build_object('event_name', e.name, 'ministry_name', m.name, 'role_name', sr.name, 'location', e.location,
                'arrival_at', a.arrival_at, 'starts_at', a.starts_at, 'ends_at', a.ends_at, 'timezone', o.timezone) INTO v_payload
            FROM public.assignments a JOIN public.events e ON e.id = a.event_id JOIN public.ministries m ON m.id = a.ministry_id
            JOIN public.service_roles sr ON sr.id = a.service_role_id JOIN public.organizations o ON o.id = v_job.organization_id WHERE a.id = v_job.assignment_id;
        END IF;
        v_payload := COALESCE(v_payload, v_job.payload, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object(
            'recipient_name', (SELECT NULLIF(trim(pr.full_name), '') FROM public.profiles pr WHERE pr.id = v_job.user_id)
        ));
        IF v_job.assignment_id IS NOT NULL AND v_job.job_type IN (
            'new_assignment', 'assignment_updated', 'reconfirmation_required', 'service_reminder', 'replacement_requested',
            'replacement_approved', 'replacement_rejected', 'replacement_assigned', 'assignment_rejected', 'assignment_cancelled'
        ) THEN
            v_payload := v_payload || COALESCE((
                SELECT jsonb_strip_nulls(jsonb_build_object(
                    'assignment_id', a.id, 'event_id', e.id, 'event_name', e.name, 'ministry_name', m.name,
                    'subarea_name', COALESCE(area_role.name, area_team.name), 'team_name', t.name, 'role_name', sr.name,
                    'arrival_at', a.arrival_at, 'starts_at', a.starts_at, 'ends_at', a.ends_at, 'location', e.location, 'timezone', o.timezone
                ))
                FROM public.assignments a JOIN public.events e ON e.id = a.event_id AND e.organization_id = v_job.organization_id
                JOIN public.organizations o ON o.id = e.organization_id JOIN public.ministries m ON m.id = a.ministry_id AND m.organization_id = v_job.organization_id
                JOIN public.service_roles sr ON sr.id = a.service_role_id AND sr.ministry_id = m.id
                JOIN public.event_requirements er ON er.id = a.event_requirement_id AND er.ministry_id = m.id AND er.planning_revision_id = a.planning_revision_id
                LEFT JOIN public.teams t ON t.id = er.team_id AND t.ministry_id = m.id
                LEFT JOIN public.ministry_areas area_role ON area_role.id = sr.area_id AND area_role.ministry_id = m.id
                LEFT JOIN public.ministry_areas area_team ON area_team.id = t.area_id AND area_team.ministry_id = m.id
                WHERE a.id = v_job.assignment_id AND (a.user_id = v_job.user_id OR (
                    v_job.job_type IN ('replacement_requested', 'assignment_rejected') AND EXISTS (
                        SELECT 1 FROM public.permission_assignments pa WHERE pa.organization_id = v_job.organization_id AND pa.user_id = v_job.user_id
                          AND (pa.permission = 'organization_admin' OR (pa.permission = 'ministry_leader' AND pa.ministry_id = a.ministry_id))
                    )
                ))
            ), '{}'::jsonb);
        END IF;
        IF v_job.job_type = 'planning_published' AND v_job.publication_batch_id IS NOT NULL THEN
            v_payload := v_payload || COALESCE((
                SELECT jsonb_strip_nulls(jsonb_build_object('ministry_name', m.name, 'period_start', pb.period_start, 'period_end', pb.period_end, 'timezone', o.timezone))
                FROM public.publication_batches pb JOIN public.ministries m ON m.id = pb.ministry_id AND m.organization_id = pb.organization_id
                JOIN public.organizations o ON o.id = pb.organization_id WHERE pb.id = v_job.publication_batch_id AND pb.organization_id = v_job.organization_id
            ), '{}'::jsonb);
        END IF;
        job_id := v_job.id; claim_token := v_token; recipient_email := v_email; subject := v_job.subject;
        job_type := v_job.job_type; payload := COALESCE(v_payload, v_job.payload);
        idempotency_key := 'vina-connect/' || v_job.id::text; attempt_number := v_job.attempts + 1;
        RETURN NEXT;
    END LOOP;
END;
$function$;

-- ============================================================================
-- 6. ELIMINAR NUEVAS RPCs Y HELPERS PRIVADOS
-- ============================================================================

DROP FUNCTION IF EXISTS public.vc_set_area_leader(uuid, uuid, boolean);
DROP FUNCTION IF EXISTS public.vc_set_area_member(uuid, uuid, boolean);
DROP FUNCTION IF EXISTS public.vc_search_area_candidates(uuid, text);
DROP FUNCTION IF EXISTS public.vc_create_area_planning_draft(uuid, uuid, uuid);

DROP FUNCTION IF EXISTS vc_private.can_manage_revision(uuid);
DROP FUNCTION IF EXISTS vc_private.can_manage_role(uuid);
DROP FUNCTION IF EXISTS vc_private.can_manage_any_area(uuid);
DROP FUNCTION IF EXISTS vc_private.can_manage_ministry_scope(uuid, uuid);
DROP FUNCTION IF EXISTS vc_private.can_manage_area(uuid);
DROP FUNCTION IF EXISTS vc_private.is_area_leader(uuid);

ROLLBACK;
