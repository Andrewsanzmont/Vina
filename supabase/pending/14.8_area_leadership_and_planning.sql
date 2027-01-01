-- ============================================================================
-- VIÑA CONNECT — 14.8 LIDERAZGO DE SUBÁREAS Y PLANIFICACIÓN INDEPENDIENTE
-- ============================================================================
-- Basado EXCLUSIVAMENTE en el diagnóstico real de producción, las funciones
-- activas 14.7 de continuidad de servicio y el snapshot 14.4B.
--
-- NO ejecutar automáticamente. Termina con ROLLBACK por defecto para
-- validación previa en modo dry-run. Cambiar a COMMIT únicamente tras
-- revisar el resumen antes/después y validar la copia de respaldo.
-- ============================================================================

BEGIN;

SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '120s';

-- ============================================================================
-- 1. PRE-COMPROBACIONES Y SNAPSHOT PREVIO
-- ============================================================================

CREATE TEMP TABLE tmp_vc148_before (
    metric text PRIMARY KEY,
    value_int bigint,
    value_text text
) ON COMMIT DROP;

CREATE TEMP TABLE tmp_vc148_req_ids (id uuid PRIMARY KEY) ON COMMIT DROP;
CREATE TEMP TABLE tmp_vc148_asgn_ids (
    id uuid PRIMARY KEY,
    logical_assignment_id uuid NOT NULL,
    event_requirement_id uuid NOT NULL,
    user_id uuid NOT NULL,
    slot_number integer NOT NULL,
    arrival_at timestamptz NOT NULL,
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    status text NOT NULL,
    version integer NOT NULL
) ON COMMIT DROP;

DO $precheck$
DECLARE
    v_mismatch_count bigint;
    v_cross_ministry_req bigint;
    v_dup_slots bigint;
    v_bad_asgn bigint;
    v_has_147_cont boolean;
    v_has_147_val boolean;
    v_has_area_perm_col boolean;
    v_has_area_rev_col boolean;
BEGIN
    SELECT EXISTS (
        SELECT 1
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'vc_private'
          AND p.proname = 'is_service_continuity_allowed'
    ) INTO v_has_147_cont;

    SELECT EXISTS (
        SELECT 1
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'vc_private'
          AND p.proname = 'validate_assignment_with_start'
    ) INTO v_has_147_val;

    IF NOT (v_has_147_cont AND v_has_147_val) THEN
        RAISE EXCEPTION 'PRE-CHECK FALLÓ: las funciones de continuidad 14.7 no están instaladas.';
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'permission_assignments'
          AND column_name = 'area_id'
    ) INTO v_has_area_perm_col;

    SELECT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'planning_revisions'
          AND column_name = 'area_id'
    ) INTO v_has_area_rev_col;

    IF v_has_area_perm_col OR v_has_area_rev_col THEN
        RAISE EXCEPTION 'PRE-CHECK FALLÓ: la columna area_id ya existe en permission_assignments o planning_revisions.';
    END IF;

    SELECT COUNT(*) INTO v_mismatch_count
    FROM public.event_requirements er
    JOIN public.service_roles sr ON sr.id = er.service_role_id
    LEFT JOIN public.teams t ON t.id = er.team_id
    WHERE t.area_id IS NOT NULL
      AND sr.area_id IS DISTINCT FROM t.area_id;

    IF v_mismatch_count > 0 THEN
        RAISE EXCEPTION 'PRE-CHECK FALLÓ: existen % requerimientos con inconsistencia entre subárea de equipo y función.', v_mismatch_count;
    END IF;

    SELECT COUNT(*) INTO v_cross_ministry_req
    FROM public.event_requirements er
    JOIN public.service_roles sr ON sr.id = er.service_role_id
    WHERE sr.ministry_id <> er.ministry_id;

    IF v_cross_ministry_req > 0 THEN
        RAISE EXCEPTION 'PRE-CHECK FALLÓ: existen % requerimientos con función de otro ministerio.', v_cross_ministry_req;
    END IF;

    SELECT COUNT(*) INTO v_dup_slots
    FROM (
        SELECT event_requirement_id, slot_number
        FROM public.assignments
        WHERE status IN ('pending', 'confirmed', 'replacement_requested')
        GROUP BY event_requirement_id, slot_number
        HAVING COUNT(*) > 1
    ) d;

    IF v_dup_slots > 0 THEN
        RAISE EXCEPTION 'PRE-CHECK FALLÓ: existen % cupos duplicados activos en assignments.', v_dup_slots;
    END IF;

    SELECT COUNT(*) INTO v_bad_asgn
    FROM public.assignments
    WHERE logical_assignment_id IS NULL
       OR event_requirement_id IS NULL;

    IF v_bad_asgn > 0 THEN
        RAISE EXCEPTION 'PRE-CHECK FALLÓ: existen % asignaciones sin logical_assignment_id o event_requirement_id.', v_bad_asgn;
    END IF;
END $precheck$;

INSERT INTO tmp_vc148_req_ids (id)
SELECT id FROM public.event_requirements;

INSERT INTO tmp_vc148_asgn_ids (
    id, logical_assignment_id, event_requirement_id, user_id,
    slot_number, arrival_at, starts_at, ends_at, status, version
)
SELECT
    id, logical_assignment_id, event_requirement_id, user_id,
    slot_number, arrival_at, starts_at, ends_at, status, version
FROM public.assignments;

INSERT INTO tmp_vc148_before (metric, value_int)
VALUES
    ('requirements_total', (SELECT COUNT(*) FROM public.event_requirements)),
    ('requirements_with_area', (
        SELECT COUNT(*) FROM public.event_requirements er
        JOIN public.service_roles sr ON sr.id = er.service_role_id
        WHERE sr.area_id IS NOT NULL
    )),
    ('requirements_without_area', (
        SELECT COUNT(*) FROM public.event_requirements er
        JOIN public.service_roles sr ON sr.id = er.service_role_id
        WHERE sr.area_id IS NULL
    )),
    ('assignments_total', (SELECT COUNT(*) FROM public.assignments)),
    ('revisions_total', (SELECT COUNT(*) FROM public.planning_revisions)),
    ('revisions_draft', (SELECT COUNT(*) FROM public.planning_revisions WHERE status = 'draft')),
    ('revisions_published', (SELECT COUNT(*) FROM public.planning_revisions WHERE status = 'published')),
    ('revisions_cancelled', (SELECT COUNT(*) FROM public.planning_revisions WHERE status = 'cancelled')),
    ('revisions_superseded', (SELECT COUNT(*) FROM public.planning_revisions WHERE status = 'superseded')),
    ('revisions_mixed_areas', (
        SELECT COUNT(*) FROM (
            SELECT er.planning_revision_id
            FROM public.event_requirements er
            JOIN public.service_roles sr ON sr.id = er.service_role_id
            GROUP BY er.planning_revision_id
            HAVING COUNT(DISTINCT COALESCE(sr.area_id, '00000000-0000-0000-0000-000000000000'::uuid)) > 1
        ) m
    )),
    ('notifications_total', (SELECT COUNT(*) FROM public.notifications)),
    ('notification_jobs_total', (SELECT COUNT(*) FROM public.notification_jobs)),
    ('publication_batches_total', (SELECT COUNT(*) FROM public.publication_batches)),
    ('permission_assignments_total', (SELECT COUNT(*) FROM public.permission_assignments));

-- ============================================================================
-- 2. PERMISOS ACUMULABLES: area_leader EN public.permission_assignments
-- ============================================================================

ALTER TABLE public.permission_assignments
    ADD COLUMN area_id uuid NULL;

ALTER TABLE public.permission_assignments
    DROP CONSTRAINT permission_assignments_permission_check;

ALTER TABLE public.permission_assignments
    ADD CONSTRAINT permission_assignments_permission_check
    CHECK (permission = ANY (ARRAY[
        'organization_admin'::text,
        'ministry_leader'::text,
        'area_leader'::text,
        'team_leader'::text
    ]));

ALTER TABLE public.permission_assignments
    DROP CONSTRAINT permission_assignments_check;

ALTER TABLE public.permission_assignments
    ADD CONSTRAINT permission_assignments_check
    CHECK (
        ((permission = 'organization_admin'::text) AND (ministry_id IS NULL) AND (area_id IS NULL) AND (team_id IS NULL))
        OR ((permission = 'ministry_leader'::text) AND (ministry_id IS NOT NULL) AND (area_id IS NULL) AND (team_id IS NULL))
        OR ((permission = 'area_leader'::text) AND (ministry_id IS NOT NULL) AND (area_id IS NOT NULL) AND (team_id IS NULL))
        OR ((permission = 'team_leader'::text) AND (ministry_id IS NOT NULL) AND (area_id IS NULL) AND (team_id IS NOT NULL))
    );

ALTER TABLE public.permission_assignments
    ADD CONSTRAINT permission_assignments_ministry_id_area_id_fkey
    FOREIGN KEY (ministry_id, area_id)
    REFERENCES public.ministry_areas(ministry_id, id);

ALTER TABLE public.permission_assignments
    DROP CONSTRAINT permission_assignments_organization_id_user_id_permission_m_key;

ALTER TABLE public.permission_assignments
    ADD CONSTRAINT permission_assignments_organization_id_user_id_permission_m_key
    UNIQUE NULLS NOT DISTINCT (organization_id, user_id, permission, ministry_id, area_id, team_id);

CREATE INDEX permission_assignments_area_idx
    ON public.permission_assignments USING btree (area_id)
    WHERE (area_id IS NOT NULL);

-- ============================================================================
-- 3. MEMBRESÍAS DE SUBÁREA: public.ministry_area_memberships
-- ============================================================================

CREATE TABLE public.ministry_area_memberships (
    ministry_id uuid NOT NULL,
    area_id uuid NOT NULL,
    user_id uuid NOT NULL,
    status text NOT NULL DEFAULT 'active'::text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT ministry_area_memberships_pkey PRIMARY KEY (area_id, user_id),
    CONSTRAINT ministry_area_memberships_status_check
        CHECK (status = ANY (ARRAY['active'::text, 'archived'::text])),
    CONSTRAINT ministry_area_memberships_ministry_id_area_id_fkey
        FOREIGN KEY (ministry_id, area_id)
        REFERENCES public.ministry_areas(ministry_id, id),
    CONSTRAINT ministry_area_memberships_ministry_id_user_id_fkey
        FOREIGN KEY (ministry_id, user_id)
        REFERENCES public.ministry_memberships(ministry_id, user_id)
);

CREATE INDEX ministry_area_memberships_ministry_user_idx
    ON public.ministry_area_memberships USING btree (ministry_id, user_id);

CREATE INDEX ministry_area_memberships_user_idx
    ON public.ministry_area_memberships USING btree (user_id);

CREATE TRIGGER vc_ministry_area_memberships_set_updated_at
    BEFORE UPDATE ON public.ministry_area_memberships
    FOR EACH ROW
    EXECUTE FUNCTION vc_private.set_updated_at();

ALTER TABLE public.ministry_area_memberships ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.ministry_area_memberships FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.ministry_area_memberships TO authenticated;

-- Poblar membresías de subárea a partir de user_service_roles activos existentes
-- (NO asigna ningún liderazgo automáticamente).
INSERT INTO public.ministry_area_memberships (
    ministry_id,
    area_id,
    user_id,
    status
)
SELECT DISTINCT
    sr.ministry_id,
    sr.area_id,
    usr.user_id,
    'active'::text
FROM public.user_service_roles usr
JOIN public.service_roles sr
  ON sr.id = usr.service_role_id
 AND sr.ministry_id = usr.ministry_id
WHERE usr.status = 'active'
  AND sr.area_id IS NOT NULL
ON CONFLICT (area_id, user_id) DO NOTHING;

-- ============================================================================
-- 4. PLANIFICACIÓN INDEPENDIENTE: area_id EN public.planning_revisions
-- ============================================================================

ALTER TABLE public.planning_revisions
    ADD COLUMN area_id uuid NULL;

ALTER TABLE public.planning_revisions
    ADD CONSTRAINT planning_revisions_ministry_id_area_id_fkey
    FOREIGN KEY (ministry_id, area_id)
    REFERENCES public.ministry_areas(ministry_id, id);

-- Conservar planning_revisions_event_id_ministry_id_id_key para preservar
-- intactas las FKs compuestas desde event_requirements y assignments.

DROP INDEX public.planning_one_draft;
DROP INDEX public.planning_one_published;

ALTER TABLE public.planning_revisions
    DROP CONSTRAINT planning_revisions_event_id_ministry_id_version_key;

CREATE UNIQUE INDEX planning_one_draft
    ON public.planning_revisions USING btree (event_id, ministry_id, area_id)
    NULLS NOT DISTINCT
    WHERE (status = 'draft'::text);

CREATE UNIQUE INDEX planning_one_published
    ON public.planning_revisions USING btree (event_id, ministry_id, area_id)
    NULLS NOT DISTINCT
    WHERE (status = 'published'::text);

CREATE UNIQUE INDEX planning_revisions_event_id_ministry_id_area_version_key
    ON public.planning_revisions USING btree (event_id, ministry_id, area_id, version)
    NULLS NOT DISTINCT;

CREATE INDEX planning_revisions_event_ministry_area_status_idx
    ON public.planning_revisions USING btree (event_id, ministry_id, area_id, status);

-- ============================================================================
-- 5. MIGRACIÓN DE DATOS SIN PÉRDIDA (SEPARAR REVISIONES MIXTAS POR SUBÁREA)
-- ============================================================================
-- Preserva todos los IDs de event_requirements (16), todos los IDs y
-- logical_assignment_id de assignments (2), horarios, versiones, estados,
-- revisiones canceladas, borradores vacíos y el requerimiento sin subárea.
-- NO crea publicaciones, notificaciones ni notification_jobs.

DO $migrate_revisions$
DECLARE
    v_rev public.planning_revisions%ROWTYPE;
    v_scope record;
    v_primary_area uuid;
    v_scope_count integer;
    v_new_rev_id uuid;
    v_next_version integer;
    v_split_count integer := 0;
    v_moved_reqs integer := 0;
    v_moved_asgns integer := 0;
    v_req_affected integer;
    v_asgn_affected integer;
    v_org_id uuid;
BEGIN
    -- Retirar temporalmente solo la FK compuesta intermedia dentro de la
    -- transacción para poder reasignar event_requirements.planning_revision_id
    -- y assignments.planning_revision_id conservando TODOS los IDs intactos.
    ALTER TABLE public.assignments
        DROP CONSTRAINT assignments_planning_revision_id_ministry_id_service_role__fkey;

    FOR v_rev IN
        SELECT *
        FROM public.planning_revisions
        ORDER BY created_at, id
    LOOP
        SELECT COUNT(DISTINCT COALESCE(sr.area_id, '00000000-0000-0000-0000-000000000000'::uuid))
        INTO v_scope_count
        FROM public.event_requirements er
        JOIN public.service_roles sr
          ON sr.id = er.service_role_id
        WHERE er.planning_revision_id = v_rev.id;

        -- Borrador/revisión vacía: permanece con area_id = NULL
        IF v_scope_count = 0 THEN
            CONTINUE;
        END IF;

        -- Determinar ámbito primario que permanece en la fila original:
        -- priorizar ámbito NULL (general del ministerio) si existe; si no,
        -- el ámbito con más requerimientos (desempate determinístico).
        SELECT sr.area_id
        INTO v_primary_area
        FROM public.event_requirements er
        JOIN public.service_roles sr
          ON sr.id = er.service_role_id
        WHERE er.planning_revision_id = v_rev.id
        GROUP BY sr.area_id
        ORDER BY (sr.area_id IS NULL) DESC, COUNT(*) DESC, sr.area_id::text ASC NULLS FIRST
        LIMIT 1;

        -- Actualizar ámbito primario en la revisión original
        UPDATE public.planning_revisions
        SET area_id = v_primary_area
        WHERE id = v_rev.id;

        IF v_scope_count = 1 THEN
            CONTINUE;
        END IF;

        -- Para cada subárea adicional, crear una revisión independiente en el
        -- mismo estado, fechas y publication_batch_id, y mover sus
        -- requerimientos/asignaciones preservando TODOS los IDs.
        FOR v_scope IN
            SELECT
                sr.area_id AS target_area_id,
                COUNT(*) AS req_count
            FROM public.event_requirements er
            JOIN public.service_roles sr
              ON sr.id = er.service_role_id
            WHERE er.planning_revision_id = v_rev.id
              AND sr.area_id IS DISTINCT FROM v_primary_area
            GROUP BY sr.area_id
            ORDER BY sr.area_id::text ASC NULLS FIRST
        LOOP
            SELECT COALESCE(MAX(version), 0) + 1
            INTO v_next_version
            FROM public.planning_revisions
            WHERE event_id = v_rev.event_id
              AND ministry_id = v_rev.ministry_id
              AND area_id IS NOT DISTINCT FROM v_scope.target_area_id;

            INSERT INTO public.planning_revisions (
                organization_id,
                event_id,
                ministry_id,
                area_id,
                version,
                status,
                publication_batch_id,
                created_by,
                published_by,
                published_at,
                created_at,
                updated_at
            )
            VALUES (
                v_rev.organization_id,
                v_rev.event_id,
                v_rev.ministry_id,
                v_scope.target_area_id,
                v_next_version,
                v_rev.status,
                v_rev.publication_batch_id,
                v_rev.created_by,
                v_rev.published_by,
                v_rev.published_at,
                v_rev.created_at,
                v_rev.updated_at
            )
            RETURNING id INTO v_new_rev_id;

            UPDATE public.assignments a
            SET planning_revision_id = v_new_rev_id
            FROM public.event_requirements er
            JOIN public.service_roles sr
              ON sr.id = er.service_role_id
            WHERE a.event_requirement_id = er.id
              AND er.planning_revision_id = v_rev.id
              AND sr.area_id IS NOT DISTINCT FROM v_scope.target_area_id;
            GET DIAGNOSTICS v_asgn_affected = ROW_COUNT;

            UPDATE public.event_requirements er
            SET planning_revision_id = v_new_rev_id
            FROM public.service_roles sr
            WHERE sr.id = er.service_role_id
              AND er.planning_revision_id = v_rev.id
              AND sr.area_id IS NOT DISTINCT FROM v_scope.target_area_id;
            GET DIAGNOSTICS v_req_affected = ROW_COUNT;

            v_moved_reqs := v_moved_reqs + v_req_affected;
            v_moved_asgns := v_moved_asgns + v_asgn_affected;
            v_split_count := v_split_count + 1;
            v_org_id := v_rev.organization_id;
        END LOOP;
    END LOOP;

    -- Restaurar exactamente la FK compuesta original (valida integridad total)
    ALTER TABLE public.assignments
        ADD CONSTRAINT assignments_planning_revision_id_ministry_id_service_role__fkey
        FOREIGN KEY (planning_revision_id, ministry_id, service_role_id, event_requirement_id)
        REFERENCES public.event_requirements(planning_revision_id, ministry_id, service_role_id, id);

    IF v_split_count > 0 AND v_org_id IS NOT NULL THEN
        INSERT INTO public.audit_logs (
            organization_id,
            actor_user_id,
            action,
            entity_type,
            description,
            metadata
        )
        VALUES (
            v_org_id,
            NULL,
            'migrate_area_planning_revisions',
            'planning_revision',
            'Separación automática de revisiones mixtas por subárea (14.8)',
            jsonb_build_object(
                'new_revisions_created', v_split_count,
                'requirements_moved', v_moved_reqs,
                'assignments_moved', v_moved_asgns
            )
        );
    END IF;
END $migrate_revisions$;

-- ============================================================================
-- 6. FUNCIONES PRIVADAS DE AUTORIZACIÓN POR SUBÁREA
-- ============================================================================
-- IMPORTANTE: vc_private.can_manage_ministry NO se modifica ni se amplía
-- para area_leader.

CREATE OR REPLACE FUNCTION vc_private.is_area_leader(p_area uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT p_area IS NOT NULL AND EXISTS (
        SELECT 1
        FROM public.ministry_areas ma
        JOIN public.ministries m
          ON m.id = ma.ministry_id
        JOIN public.permission_assignments p
          ON p.organization_id = m.organization_id
         AND p.ministry_id = m.id
         AND p.area_id = ma.id
         AND p.user_id = auth.uid()
         AND p.permission = 'area_leader'
        JOIN public.ministry_memberships mm
          ON mm.ministry_id = m.id
         AND mm.user_id = auth.uid()
         AND mm.status = 'active'
        WHERE ma.id = p_area
          AND ma.status = 'active'
          AND m.status = 'active'
          AND vc_private.is_active_member(m.organization_id)
    );
$function$;

CREATE OR REPLACE FUNCTION vc_private.can_manage_area(p_area uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT p_area IS NOT NULL AND EXISTS (
        SELECT 1
        FROM public.ministry_areas ma
        WHERE ma.id = p_area
          AND (
              vc_private.can_manage_ministry(ma.ministry_id)
              OR vc_private.is_area_leader(ma.id)
          )
    );
$function$;

CREATE OR REPLACE FUNCTION vc_private.can_manage_ministry_scope(p_ministry uuid, p_area uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT
        vc_private.can_manage_ministry(p_ministry)
        OR (
            p_area IS NOT NULL
            AND vc_private.is_area_leader(p_area)
            AND EXISTS (
                SELECT 1
                FROM public.ministry_areas ma
                WHERE ma.id = p_area
                  AND ma.ministry_id = p_ministry
                  AND ma.status = 'active'
            )
        );
$function$;

CREATE OR REPLACE FUNCTION vc_private.can_manage_any_area(p_ministry uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT
        vc_private.can_manage_ministry(p_ministry)
        OR EXISTS (
            SELECT 1
            FROM public.ministry_areas ma
            WHERE ma.ministry_id = p_ministry
              AND ma.status = 'active'
              AND vc_private.is_area_leader(ma.id)
        );
$function$;

CREATE OR REPLACE FUNCTION vc_private.can_manage_role(p_role uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT EXISTS (
        SELECT 1
        FROM public.service_roles sr
        WHERE sr.id = p_role
          AND vc_private.can_manage_ministry_scope(sr.ministry_id, sr.area_id)
    );
$function$;

CREATE OR REPLACE FUNCTION vc_private.can_manage_revision(p_revision uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT EXISTS (
        SELECT 1
        FROM public.planning_revisions r
        WHERE r.id = p_revision
          AND vc_private.can_manage_ministry_scope(r.ministry_id, r.area_id)
    );
$function$;

REVOKE ALL ON FUNCTION vc_private.is_area_leader(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION vc_private.can_manage_area(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION vc_private.can_manage_ministry_scope(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION vc_private.can_manage_any_area(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION vc_private.can_manage_role(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION vc_private.can_manage_revision(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION vc_private.is_area_leader(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION vc_private.can_manage_area(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION vc_private.can_manage_ministry_scope(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION vc_private.can_manage_any_area(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION vc_private.can_manage_role(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION vc_private.can_manage_revision(uuid) TO authenticated;

-- ============================================================================
-- 7. CONTINUIDAD DE SERVICIO (14.7) ADAPTADA A REVISIONES POR SUBÁREA
-- ============================================================================
-- Conserva intacta vc_private.is_service_continuity_allowed y la firma de
-- 8 parámetros vc_private.validate_assignment. Solo actualiza la exclusión
-- de la versión publicada anterior para filtrar por area_id IS NOT DISTINCT FROM.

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
    v_target_area_id uuid;
    v_conflict record;
BEGIN

    -- Usuario validado y activo

    IF NOT EXISTS (
        SELECT 1
        FROM public.organization_memberships
        WHERE organization_id = p_organization_id
          AND user_id = p_user_id
          AND status = 'active'
    ) THEN
        RAISE EXCEPTION 'Servidor no validado o inactivo';
    END IF;


    -- Pertenencia al ministerio

    IF NOT EXISTS (
        SELECT 1
        FROM public.ministry_memberships
        WHERE ministry_id = p_ministry_id
          AND organization_id = p_organization_id
          AND user_id = p_user_id
          AND status = 'active'
    ) THEN
        RAISE EXCEPTION
            'El servidor no pertenece al ministerio';
    END IF;


    -- Función habilitada (y resolver subárea de la función)

    SELECT sr.area_id
    INTO v_target_area_id
    FROM public.user_service_roles ur
    JOIN public.service_roles sr
      ON sr.id = ur.service_role_id
    WHERE ur.service_role_id = p_role_id
      AND ur.ministry_id = p_ministry_id
      AND ur.user_id = p_user_id
      AND ur.status = 'active'
      AND sr.status = 'active';

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'El servidor no está habilitado para esta función';
    END IF;


    -- Indisponibilidad registrada (la continuidad de servicio NUNCA la omite)

    IF EXISTS (
        SELECT 1
        FROM public.availability av
        WHERE av.organization_id = p_organization_id
          AND av.user_id = p_user_id
          AND av.status = 'active'
          AND av.is_recurring = false
          AND av.starts_at < p_ends_at
          AND av.ends_at > p_arrival_at
    ) THEN
        RAISE EXCEPTION
            'El servidor registró indisponibilidad';
    END IF;


    -- Protección temporal de recurrencias no implementadas

    IF EXISTS (
        SELECT 1
        FROM public.availability av
        WHERE av.organization_id = p_organization_id
          AND av.user_id = p_user_id
          AND av.status = 'active'
          AND av.is_recurring = true
          AND av.starts_at < p_ends_at
          AND (
              av.recurrence_until IS NULL
              OR av.recurrence_until >=
                  (p_arrival_at AT TIME ZONE av.timezone)::date
          )
    ) THEN
        RAISE EXCEPTION
            'Existe una indisponibilidad recurrente pendiente de evaluación';
    END IF;


    -- Fecha/inicio del evento objetivo (solo para regla de mismo día en America/Santiago)

    SELECT e.starts_at
    INTO v_target_event_starts_at
    FROM public.events e
    WHERE e.id = p_event_id;


    -- Conflictos entre ministerios / subáreas / reuniones (con continuidad simétrica)

    SELECT
        a.ministry_id,
        e.name AS event_name,
        to_char(COALESCE(a.arrival_at, a.starts_at) AT TIME ZONE 'America/Santiago', 'HH24:MI') AS arrival_cl,
        to_char(a.starts_at AT TIME ZONE 'America/Santiago', 'HH24:MI') AS starts_cl,
        to_char(a.ends_at AT TIME ZONE 'America/Santiago', 'HH24:MI') AS ends_cl,
        (
            a.arrival_at IS NOT NULL
            AND a.arrival_at <> a.starts_at
        ) AS has_distinct_arrival
    INTO v_conflict
    FROM public.assignments a
    JOIN public.planning_revisions r
      ON r.id = a.planning_revision_id
    JOIN public.events e
      ON e.id = a.event_id
    WHERE a.user_id = p_user_id

      AND r.organization_id = p_organization_id

      AND (
          p_ignore_assignment_id IS NULL
          OR a.id <> p_ignore_assignment_id
      )

      AND r.status IN ('draft', 'published')
      AND e.status = 'scheduled'

      AND a.status IN (
          'pending',
          'confirmed',
          'replacement_requested'
      )

      AND a.arrival_at < p_ends_at
      AND a.ends_at > p_arrival_at

      -- El borrador sustituirá únicamente la versión publicada
      -- del mismo evento, ministerio Y subárea (area_id).

      AND NOT (
          r.status = 'published'
          AND a.event_id = p_event_id
          AND a.ministry_id = p_ministry_id
          AND r.area_id IS NOT DISTINCT FROM v_target_area_id
      )

      -- Excepciones autorizadas de compatibilidad

      AND NOT EXISTS (
          SELECT 1
          FROM public.role_compatibility c
          WHERE c.organization_id = p_organization_id
            AND c.is_compatible = true
            AND (
                (
                    c.role_a_id = p_role_id
                    AND c.role_b_id = a.service_role_id
                )
                OR
                (
                    c.role_b_id = p_role_id
                    AND c.role_a_id = a.service_role_id
                )
            )
      )

      -- Regla de continuidad de servicio (solo si p_starts_at fue provisto)

      AND NOT (
          p_starts_at IS NOT NULL
          AND v_target_event_starts_at IS NOT NULL
          AND vc_private.is_service_continuity_allowed(
              p_organization_id,
              p_ministry_id,
              p_event_id,
              v_target_event_starts_at,
              p_role_id,
              p_starts_at,
              p_ends_at,
              r.organization_id,
              a.ministry_id,
              a.event_id,
              e.starts_at,
              a.service_role_id,
              a.starts_at,
              a.ends_at
          )
      )
    ORDER BY
        (a.ministry_id = p_ministry_id) DESC,
        a.starts_at
    LIMIT 1;

    IF FOUND THEN
        -- No revelar detalles privados si el turno conflictivo pertenece a otro ministerio
        IF v_conflict.ministry_id = p_ministry_id THEN
            IF v_conflict.has_distinct_arrival THEN
                RAISE EXCEPTION
                    'Conflicto horario con "%" (llegada % · %–%).',
                    v_conflict.event_name,
                    v_conflict.arrival_cl,
                    v_conflict.starts_cl,
                    v_conflict.ends_cl;
            ELSE
                RAISE EXCEPTION
                    'Conflicto horario con "%" (%–%).',
                    v_conflict.event_name,
                    v_conflict.starts_cl,
                    v_conflict.ends_cl;
            END IF;
        ELSE
            RAISE EXCEPTION
                'Conflicto: el servidor tiene otro turno incompatible en este horario';
        END IF;
    END IF;

END;
$function$;

-- ============================================================================
-- 8. NUEVAS RPCs PÚBLICAS PARA LIDERAZGO, MEMBRESÍA Y PLANIFICACIÓN POR SUBÁREA
-- ============================================================================

CREATE OR REPLACE FUNCTION public.vc_set_area_leader(
    p_area_id uuid,
    p_user_id uuid,
    p_enabled boolean
)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_ministry uuid;
    v_org uuid;
    v_area_status text;
BEGIN
    SELECT ma.ministry_id, m.organization_id, ma.status
    INTO v_ministry, v_org, v_area_status
    FROM public.ministry_areas ma
    JOIN public.ministries m
      ON m.id = ma.ministry_id
    WHERE ma.id = p_area_id;

    IF v_ministry IS NULL OR NOT vc_private.can_manage_ministry(v_ministry) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    IF p_user_id IS NULL OR p_enabled IS NULL THEN
        RAISE EXCEPTION 'Parámetros no válidos';
    END IF;

    IF p_enabled THEN
        IF v_area_status <> 'active' THEN
            RAISE EXCEPTION 'La subárea no está activa';
        END IF;

        IF NOT EXISTS (
            SELECT 1
            FROM public.organization_memberships
            WHERE organization_id = v_org
              AND user_id = p_user_id
              AND status = 'active'
        ) THEN
            RAISE EXCEPTION 'El usuario no está validado o activo';
        END IF;

        -- Garantizar membresía activa en ministerio y subárea
        INSERT INTO public.ministry_memberships (
            ministry_id, organization_id, user_id, status
        )
        VALUES (v_ministry, v_org, p_user_id, 'active')
        ON CONFLICT (ministry_id, user_id)
        DO UPDATE SET status = 'active';

        INSERT INTO public.ministry_area_memberships (
            ministry_id, area_id, user_id, status
        )
        VALUES (v_ministry, p_area_id, p_user_id, 'active')
        ON CONFLICT (area_id, user_id)
        DO UPDATE SET status = 'active', updated_at = now();

        INSERT INTO public.permission_assignments (
            organization_id,
            user_id,
            ministry_id,
            area_id,
            permission
        )
        VALUES (
            v_org,
            p_user_id,
            v_ministry,
            p_area_id,
            'area_leader'
        )
        ON CONFLICT DO NOTHING;
    ELSE
        DELETE FROM public.permission_assignments
        WHERE organization_id = v_org
          AND ministry_id = v_ministry
          AND area_id = p_area_id
          AND user_id = p_user_id
          AND permission = 'area_leader';
    END IF;

    INSERT INTO public.audit_logs (
        organization_id,
        actor_user_id,
        ministry_id,
        action,
        entity_type,
        entity_id,
        new_values,
        metadata
    )
    VALUES (
        v_org,
        auth.uid(),
        v_ministry,
        'set_area_leader',
        'profile',
        p_user_id,
        jsonb_build_object('enabled', p_enabled),
        jsonb_build_object('area_id', p_area_id)
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.vc_set_area_member(
    p_area_id uuid,
    p_user_id uuid,
    p_enabled boolean
)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_ministry uuid;
    v_org uuid;
BEGIN
    SELECT ma.ministry_id, m.organization_id
    INTO v_ministry, v_org
    FROM public.ministry_areas ma
    JOIN public.ministries m
      ON m.id = ma.ministry_id
    WHERE ma.id = p_area_id
      AND ma.status = 'active'
      AND m.status = 'active';

    IF v_ministry IS NULL THEN
        RAISE EXCEPTION 'Subárea no disponible';
    END IF;

    IF NOT vc_private.can_manage_area(p_area_id) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    IF p_user_id IS NULL OR p_enabled IS NULL THEN
        RAISE EXCEPTION 'Parámetros no válidos';
    END IF;

    IF p_enabled THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.organization_memberships
            WHERE organization_id = v_org
              AND user_id = p_user_id
              AND status = 'active'
        ) THEN
            RAISE EXCEPTION 'El usuario no está validado o activo en la iglesia';
        END IF;

        -- Garantizar pertenencia base al ministerio sin alterar otras subáreas
        INSERT INTO public.ministry_memberships (
            ministry_id, organization_id, user_id, status
        )
        VALUES (v_ministry, v_org, p_user_id, 'active')
        ON CONFLICT (ministry_id, user_id)
        DO UPDATE SET status = 'active';

        INSERT INTO public.ministry_area_memberships (
            ministry_id, area_id, user_id, status
        )
        VALUES (v_ministry, p_area_id, p_user_id, 'active')
        ON CONFLICT (area_id, user_id)
        DO UPDATE SET status = 'active', updated_at = now();

        UPDATE public.ministry_join_requests
        SET
            status = 'approved',
            resolved_at = now(),
            resolved_by = auth.uid()
        WHERE ministry_id = v_ministry
          AND user_id = p_user_id
          AND status = 'pending';
    ELSE
        -- Proteger líderes de subárea activos (deben revocarse primero por admin/líder de ministerio)
        IF EXISTS (
            SELECT 1
            FROM public.permission_assignments
            WHERE ministry_id = v_ministry
              AND area_id = p_area_id
              AND user_id = p_user_id
              AND permission = 'area_leader'
        ) THEN
            RAISE EXCEPTION 'Primero se debe retirar el permiso de líder de esta subárea';
        END IF;

        -- Retirar únicamente de esta subárea, sin afectar el ministerio ni otras subáreas
        UPDATE public.ministry_area_memberships
        SET status = 'archived', updated_at = now()
        WHERE area_id = p_area_id
          AND user_id = p_user_id;

        UPDATE public.user_service_roles usr
        SET status = 'archived'
        FROM public.service_roles sr
        WHERE sr.id = usr.service_role_id
          AND sr.ministry_id = v_ministry
          AND sr.area_id = p_area_id
          AND usr.user_id = p_user_id;

        UPDATE public.team_memberships tm
        SET status = 'archived'
        FROM public.teams t
        WHERE t.id = tm.team_id
          AND t.ministry_id = v_ministry
          AND t.area_id = p_area_id
          AND tm.user_id = p_user_id;

        DELETE FROM public.permission_assignments pa
        USING public.teams t
        WHERE pa.team_id = t.id
          AND t.ministry_id = v_ministry
          AND t.area_id = p_area_id
          AND pa.user_id = p_user_id
          AND pa.permission = 'team_leader';
    END IF;

    INSERT INTO public.audit_logs (
        organization_id,
        actor_user_id,
        ministry_id,
        action,
        entity_type,
        entity_id,
        new_values,
        metadata
    )
    VALUES (
        v_org,
        auth.uid(),
        v_ministry,
        'set_area_member',
        'profile',
        p_user_id,
        jsonb_build_object('enabled', p_enabled),
        jsonb_build_object('area_id', p_area_id)
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.vc_search_area_candidates(
    p_area_id uuid,
    p_query text DEFAULT ''::text
)
 RETURNS TABLE(user_id uuid, full_name text, avatar_url text, is_ministry_member boolean, is_area_member boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_ministry uuid;
    v_org uuid;
    v_pattern text;
BEGIN
    SELECT ma.ministry_id, m.organization_id
    INTO v_ministry, v_org
    FROM public.ministry_areas ma
    JOIN public.ministries m ON m.id = ma.ministry_id
    WHERE ma.id = p_area_id
      AND ma.status = 'active'
      AND m.status = 'active';

    IF v_ministry IS NULL OR NOT vc_private.can_manage_area(p_area_id) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    v_pattern := '%' || COALESCE(trim(p_query), '') || '%';

    RETURN QUERY
    SELECT
        p.id,
        p.full_name,
        p.avatar_url,
        EXISTS (
            SELECT 1 FROM public.ministry_memberships mm
            WHERE mm.ministry_id = v_ministry
              AND mm.user_id = p.id
              AND mm.status = 'active'
        ) AS is_ministry_member,
        EXISTS (
            SELECT 1 FROM public.ministry_area_memberships mam
            WHERE mam.area_id = p_area_id
              AND mam.user_id = p.id
              AND mam.status = 'active'
        ) AS is_area_member
    FROM public.organization_memberships om
    JOIN public.profiles p ON p.id = om.user_id
    WHERE om.organization_id = v_org
      AND om.status = 'active'
      AND (
          COALESCE(trim(p_query), '') = ''
          OR p.full_name ILIKE v_pattern
      )
    ORDER BY p.full_name ASC, p.id ASC
    LIMIT 50;
END;
$function$;

CREATE OR REPLACE FUNCTION public.vc_create_area_planning_draft(
    p_event_id uuid,
    p_ministry_id uuid,
    p_area_id uuid DEFAULT NULL::uuid
)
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
    IF NOT vc_private.can_manage_ministry_scope(p_ministry_id, p_area_id) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    IF p_area_id IS NOT NULL AND NOT EXISTS (
        SELECT 1
        FROM public.ministry_areas
        WHERE id = p_area_id
          AND ministry_id = p_ministry_id
          AND status = 'active'
    ) THEN
        RAISE EXCEPTION 'Subárea no válida o archivada';
    END IF;

    SELECT * INTO v_event
    FROM public.events
    WHERE id = p_event_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Evento no encontrado';
    END IF;

    IF v_event.status <> 'scheduled'
       OR v_event.starts_at <= now() THEN
        RAISE EXCEPTION 'Evento no disponible';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.event_ministries
        WHERE event_id = p_event_id
          AND ministry_id = p_ministry_id
          AND status = 'active'
    ) THEN
        RAISE EXCEPTION 'El ministerio no participa en este evento';
    END IF;

    SELECT id INTO v_draft
    FROM public.planning_revisions
    WHERE event_id = p_event_id
      AND ministry_id = p_ministry_id
      AND area_id IS NOT DISTINCT FROM p_area_id
      AND status = 'draft';

    IF v_draft IS NOT NULL THEN
        RETURN v_draft;
    END IF;

    SELECT COALESCE(MAX(version), 0) + 1
    INTO v_version
    FROM public.planning_revisions
    WHERE event_id = p_event_id
      AND ministry_id = p_ministry_id
      AND area_id IS NOT DISTINCT FROM p_area_id;

    SELECT id INTO v_published
    FROM public.planning_revisions
    WHERE event_id = p_event_id
      AND ministry_id = p_ministry_id
      AND area_id IS NOT DISTINCT FROM p_area_id
      AND status = 'published';

    INSERT INTO public.planning_revisions (
        organization_id,
        event_id,
        ministry_id,
        area_id,
        version,
        status,
        created_by
    )
    VALUES (
        v_event.organization_id,
        p_event_id,
        p_ministry_id,
        p_area_id,
        v_version,
        'draft',
        auth.uid()
    )
    RETURNING id INTO v_draft;

    -- Copiar planificación publicada de ESTA subárea al nuevo borrador
    IF v_published IS NOT NULL THEN
        FOR v_requirement IN
            SELECT *
            FROM public.event_requirements
            WHERE planning_revision_id = v_published
        LOOP
            INSERT INTO public.event_requirements (
                planning_revision_id,
                event_id,
                ministry_id,
                service_role_id,
                team_id,
                required_count,
                arrival_at,
                starts_at,
                ends_at,
                instructions
            )
            VALUES (
                v_draft,
                p_event_id,
                p_ministry_id,
                v_requirement.service_role_id,
                v_requirement.team_id,
                v_requirement.required_count,
                v_requirement.arrival_at,
                v_requirement.starts_at,
                v_requirement.ends_at,
                v_requirement.instructions
            )
            RETURNING id INTO v_new_requirement;

            INSERT INTO public.assignments (
                logical_assignment_id,
                planning_revision_id,
                event_requirement_id,
                event_id,
                ministry_id,
                service_role_id,
                user_id,
                slot_number,
                arrival_at,
                starts_at,
                ends_at,
                status,
                version,
                assigned_by,
                confirmed_at,
                responded_at,
                notes
            )
            SELECT
                logical_assignment_id,
                v_draft,
                v_new_requirement,
                event_id,
                ministry_id,
                service_role_id,
                user_id,
                slot_number,
                arrival_at,
                starts_at,
                ends_at,
                status,
                version,
                assigned_by,
                confirmed_at,
                responded_at,
                notes
            FROM public.assignments
            WHERE event_requirement_id = v_requirement.id
              AND status IN ('pending', 'confirmed', 'replacement_requested');
        END LOOP;
    END IF;

    RETURN v_draft;
END;
$function$;

REVOKE ALL ON FUNCTION public.vc_set_area_leader(uuid, uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.vc_set_area_member(uuid, uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.vc_search_area_candidates(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.vc_create_area_planning_draft(uuid, uuid, uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.vc_set_area_leader(uuid, uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.vc_set_area_member(uuid, uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.vc_search_area_candidates(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.vc_create_area_planning_draft(uuid, uuid, uuid) TO authenticated;

-- ============================================================================
-- 9. ACTUALIZACIÓN DE RPCs EXISTENTES (BASADAS EN PRODUCCIÓN, 14.7 Y 14.4B)
-- ============================================================================

-- Compatibilidad hacia atrás para la firma de 2 parámetros (ámbito general NULL)
CREATE OR REPLACE FUNCTION public.vc_create_planning_draft(p_event_id uuid, p_ministry_id uuid)
 RETURNS uuid
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT public.vc_create_area_planning_draft(p_event_id, p_ministry_id, NULL::uuid);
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
        SELECT 1
        FROM public.permission_assignments
        WHERE ministry_id = p_ministry_id
          AND user_id = p_user_id
          AND permission IN ('ministry_leader', 'area_leader')
    ) THEN
        RAISE EXCEPTION
            'Primero debes retirar los permisos de líder del ministerio o subárea';
    END IF;

    UPDATE public.ministry_memberships
    SET status = 'archived'
    WHERE ministry_id = p_ministry_id
      AND user_id = p_user_id;

    UPDATE public.ministry_area_memberships
    SET status = 'archived', updated_at = now()
    WHERE ministry_id = p_ministry_id
      AND user_id = p_user_id;

    UPDATE public.team_memberships
    SET status = 'archived'
    WHERE ministry_id = p_ministry_id
      AND user_id = p_user_id;

    UPDATE public.user_service_roles
    SET status = 'archived'
    WHERE ministry_id = p_ministry_id
      AND user_id = p_user_id;

    DELETE FROM public.permission_assignments
    WHERE ministry_id = p_ministry_id
      AND user_id = p_user_id
      AND permission = 'team_leader';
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
    v_area uuid;
BEGIN
    SELECT r.ministry_id, m.organization_id, r.area_id
    INTO v_ministry, v_org, v_area
    FROM public.service_roles r
    JOIN public.ministries m
      ON m.id = r.ministry_id
    WHERE r.id = p_role_id
      AND r.status = 'active'
      AND m.status = 'active';

    IF v_ministry IS NULL THEN
        RAISE EXCEPTION 'Función no disponible';
    END IF;

    IF NOT vc_private.can_manage_ministry_scope(v_ministry, v_area) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    IF p_enabled IS NULL THEN
        RAISE EXCEPTION 'Estado no válido';
    END IF;

    IF p_enabled AND NOT EXISTS (
        SELECT 1
        FROM public.ministry_memberships mm
        JOIN public.organization_memberships om
          ON om.organization_id = mm.organization_id
         AND om.user_id = mm.user_id
        WHERE mm.ministry_id = v_ministry
          AND mm.user_id = p_user_id
          AND mm.status = 'active'
          AND om.status = 'active'
    ) THEN
        RAISE EXCEPTION 'El servidor no está habilitado';
    END IF;

    IF p_enabled THEN
        -- Si la función pertenece a una subárea, asegurar membresía activa en esa subárea
        IF v_area IS NOT NULL THEN
            INSERT INTO public.ministry_area_memberships (
                ministry_id, area_id, user_id, status
            )
            VALUES (v_ministry, v_area, p_user_id, 'active')
            ON CONFLICT (area_id, user_id)
            DO UPDATE SET status = 'active', updated_at = now();
        END IF;

        INSERT INTO public.user_service_roles (
            service_role_id,
            ministry_id,
            user_id,
            status
        )
        VALUES (
            p_role_id,
            v_ministry,
            p_user_id,
            'active'
        )
        ON CONFLICT (service_role_id, user_id)
        DO UPDATE SET status = 'active';
    ELSE
        UPDATE public.user_service_roles
        SET status = 'archived'
        WHERE service_role_id = p_role_id
          AND user_id = p_user_id;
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
    v_area uuid;
BEGIN
    SELECT ministry_id, area_id INTO v_ministry, v_area
    FROM public.teams
    WHERE id = p_team_id
      AND status = 'active';

    IF v_ministry IS NULL THEN
        RAISE EXCEPTION 'Equipo no disponible';
    END IF;

    IF NOT vc_private.can_manage_ministry_scope(v_ministry, v_area) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    IF p_enabled IS NULL THEN
        RAISE EXCEPTION 'Estado no válido';
    END IF;

    IF p_enabled AND NOT EXISTS (
        SELECT 1
        FROM public.ministry_memberships mm
        JOIN public.organization_memberships om
          ON om.organization_id = mm.organization_id
         AND om.user_id = mm.user_id
        WHERE mm.ministry_id = v_ministry
          AND mm.user_id = p_user_id
          AND mm.status = 'active'
          AND om.status = 'active'
    ) THEN
        RAISE EXCEPTION
            'El usuario no pertenece activamente al ministerio';
    END IF;

    IF p_enabled THEN
        IF v_area IS NOT NULL THEN
            INSERT INTO public.ministry_area_memberships (
                ministry_id, area_id, user_id, status
            )
            VALUES (v_ministry, v_area, p_user_id, 'active')
            ON CONFLICT (area_id, user_id)
            DO UPDATE SET status = 'active', updated_at = now();
        END IF;

        INSERT INTO public.team_memberships (
            team_id,
            ministry_id,
            user_id,
            status
        )
        VALUES (
            p_team_id,
            v_ministry,
            p_user_id,
            'active'
        )
        ON CONFLICT (team_id, user_id)
        DO UPDATE SET status = 'active';
    ELSE
        UPDATE public.team_memberships
        SET status = 'archived'
        WHERE team_id = p_team_id
          AND user_id = p_user_id;

        DELETE FROM public.permission_assignments
        WHERE team_id = p_team_id
          AND user_id = p_user_id
          AND permission = 'team_leader';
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
    v_area uuid;
BEGIN
    SELECT t.ministry_id, m.organization_id, t.area_id
    INTO v_ministry, v_org, v_area
    FROM public.teams t
    JOIN public.ministries m
      ON m.id = t.ministry_id
    WHERE t.id = p_team_id;

    IF v_ministry IS NULL
       OR NOT vc_private.can_manage_ministry_scope(v_ministry, v_area) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    IF p_enabled IS NULL THEN
        RAISE EXCEPTION 'Estado no válido';
    END IF;

    IF p_enabled THEN
        PERFORM public.vc_set_team_member(p_team_id, p_user_id, true);

        INSERT INTO public.permission_assignments (
            organization_id,
            user_id,
            ministry_id,
            team_id,
            permission
        )
        VALUES (
            v_org,
            p_user_id,
            v_ministry,
            p_team_id,
            'team_leader'
        )
        ON CONFLICT DO NOTHING;
    ELSE
        DELETE FROM public.permission_assignments
        WHERE team_id = p_team_id
          AND user_id = p_user_id
          AND permission = 'team_leader';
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
    SELECT * INTO v_revision
    FROM public.planning_revisions
    WHERE id = p_revision_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Borrador no encontrado';
    END IF;

    IF NOT vc_private.can_manage_ministry_scope(
        v_revision.ministry_id,
        v_revision.area_id
    ) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    PERFORM id
    FROM public.events
    WHERE id = v_revision.event_id
    FOR UPDATE;

    UPDATE public.planning_revisions
    SET
        status = 'cancelled',
        updated_at = now()
    WHERE id = p_revision_id
      AND status = 'draft';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Solo puedes descartar borradores vigentes';
    END IF;

    INSERT INTO public.audit_logs (
        organization_id,
        actor_user_id,
        ministry_id,
        action,
        entity_type,
        entity_id,
        metadata
    )
    VALUES (
        v_revision.organization_id,
        auth.uid(),
        v_revision.ministry_id,
        'discard_draft',
        'planning_revision',
        p_revision_id,
        jsonb_build_object('area_id', v_revision.area_id)
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.vc_save_event_requirement(
    p_revision_id uuid,
    p_role_id uuid,
    p_required_count integer DEFAULT 1,
    p_team_id uuid DEFAULT NULL::uuid,
    p_requirement_id uuid DEFAULT NULL::uuid,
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
    v_role_area uuid;
    v_team_area uuid;
    v_id uuid;
BEGIN
    SELECT * INTO v_revision
    FROM public.planning_revisions
    WHERE id = p_revision_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Planificación no encontrada';
    END IF;

    IF NOT vc_private.can_manage_ministry_scope(
        v_revision.ministry_id,
        v_revision.area_id
    ) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    SELECT * INTO v_event
    FROM public.events
    WHERE id = v_revision.event_id
    FOR UPDATE;

    SELECT * INTO v_revision
    FROM public.planning_revisions
    WHERE id = p_revision_id
    FOR UPDATE;

    IF v_revision.status <> 'draft'
       OR v_event.status <> 'scheduled'
       OR v_event.starts_at <= now() THEN
        RAISE EXCEPTION 'Planificación no editable';
    END IF;

    IF p_required_count IS NULL
       OR p_required_count NOT BETWEEN 1 AND 100 THEN
        RAISE EXCEPTION 'Cantidad de cupos no válida';
    END IF;

    SELECT area_id INTO v_role_area
    FROM public.service_roles
    WHERE id = p_role_id
      AND ministry_id = v_revision.ministry_id
      AND status = 'active';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Función no válida';
    END IF;

    IF v_role_area IS DISTINCT FROM v_revision.area_id THEN
        RAISE EXCEPTION 'La función no corresponde a la subárea de esta planificación';
    END IF;

    IF p_team_id IS NOT NULL THEN
        SELECT area_id INTO v_team_area
        FROM public.teams
        WHERE id = p_team_id
          AND ministry_id = v_revision.ministry_id
          AND status = 'active';

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Equipo no válido';
        END IF;

        IF v_team_area IS NOT NULL AND v_team_area IS DISTINCT FROM v_revision.area_id THEN
            RAISE EXCEPTION 'El equipo no corresponde a la subárea de esta planificación';
        END IF;
    END IF;

    IF p_requirement_id IS NULL THEN
        INSERT INTO public.event_requirements (
            planning_revision_id,
            event_id,
            ministry_id,
            service_role_id,
            team_id,
            required_count,
            arrival_at,
            starts_at,
            ends_at,
            instructions
        )
        VALUES (
            p_revision_id,
            v_revision.event_id,
            v_revision.ministry_id,
            p_role_id,
            p_team_id,
            p_required_count,
            p_arrival_at,
            p_starts_at,
            p_ends_at,
            p_instructions
        )
        RETURNING id INTO v_id;
    ELSE
        SELECT * INTO v_old
        FROM public.event_requirements
        WHERE id = p_requirement_id
          AND planning_revision_id = p_revision_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Requerimiento no encontrado';
        END IF;

        IF EXISTS (
            SELECT 1
            FROM public.assignments
            WHERE event_requirement_id = p_requirement_id
              AND status IN ('pending', 'confirmed', 'replacement_requested')
              AND (
                  slot_number > p_required_count
                  OR v_old.service_role_id IS DISTINCT FROM p_role_id
                  OR v_old.team_id IS DISTINCT FROM p_team_id
                  OR v_old.arrival_at IS DISTINCT FROM p_arrival_at
                  OR v_old.starts_at IS DISTINCT FROM p_starts_at
                  OR v_old.ends_at IS DISTINCT FROM p_ends_at
              )
        ) THEN
            RAISE EXCEPTION 'Retira primero las asignaciones afectadas';
        END IF;

        UPDATE public.event_requirements
        SET
            service_role_id = p_role_id,
            team_id = p_team_id,
            required_count = p_required_count,
            arrival_at = p_arrival_at,
            starts_at = p_starts_at,
            ends_at = p_ends_at,
            instructions = p_instructions,
            updated_at = now()
        WHERE id = p_requirement_id
        RETURNING id INTO v_id;
    END IF;

    RETURN v_id;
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
    SELECT * INTO v_req
    FROM public.event_requirements
    WHERE id = p_requirement_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Requerimiento no encontrado';
    END IF;

    SELECT * INTO v_revision
    FROM public.planning_revisions
    WHERE id = v_req.planning_revision_id;

    IF NOT (
        vc_private.can_manage_ministry_scope(v_req.ministry_id, v_revision.area_id)
        OR (v_req.team_id IS NOT NULL AND vc_private.is_team_leader(v_req.team_id))
    ) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    IF p_slot_number IS NULL
       OR p_slot_number NOT BETWEEN 1 AND v_req.required_count THEN
        RAISE EXCEPTION 'Cupo no válido';
    END IF;

    SELECT * INTO v_event
    FROM public.events
    WHERE id = v_req.event_id;

    SELECT * INTO v_em
    FROM public.event_ministries
    WHERE event_id = v_req.event_id
      AND ministry_id = v_req.ministry_id
      AND status = 'active';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Ministerio no disponible';
    END IF;

    IF v_revision.status <> 'draft'
       OR v_event.status <> 'scheduled'
       OR v_event.starts_at <= now() THEN
        RAISE EXCEPTION 'La planificación debe ser un borrador vigente';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.ministries m
        WHERE m.id = v_req.ministry_id
          AND m.status = 'active'
    ) THEN
        RAISE EXCEPTION 'Ministerio archivado';
    END IF;

    v_start := COALESCE(v_req.starts_at, v_event.starts_at);
    v_end := GREATEST(
        COALESCE(v_req.ends_at, v_event.ends_at),
        v_event.rehearsal_ends_at,
        v_em.rehearsal_ends_at
    );
    v_arrival := LEAST(
        v_start,
        v_req.arrival_at,
        v_em.arrival_at,
        v_event.arrival_at,
        v_event.rehearsal_starts_at,
        v_em.rehearsal_starts_at,
        v_em.preparation_starts_at
    );

    IF v_end <= v_start THEN
        RAISE EXCEPTION 'Horario no válido';
    END IF;

    SELECT a.id INTO v_ignore_id
    FROM public.assignments a
    WHERE a.event_requirement_id = p_requirement_id
      AND a.slot_number = p_slot_number
      AND a.status IN ('pending', 'confirmed', 'replacement_requested');

    FOR v_candidate IN
        SELECT DISTINCT
            p.id AS candidate_id,
            p.full_name AS candidate_name,
            p.avatar_url AS candidate_avatar
        FROM public.profiles p
        JOIN public.user_service_roles ur
          ON ur.user_id = p.id
        JOIN public.ministry_memberships mm
          ON mm.user_id = p.id
         AND mm.ministry_id = ur.ministry_id
        JOIN public.organization_memberships om
          ON om.user_id = p.id
         AND om.organization_id = mm.organization_id
        WHERE ur.service_role_id = v_req.service_role_id
          AND ur.ministry_id = v_req.ministry_id
          AND om.organization_id = v_revision.organization_id
          AND ur.status = 'active'
          AND mm.status = 'active'
          AND om.status = 'active'
          AND (
              v_revision.area_id IS NULL
              OR EXISTS (
                  SELECT 1
                  FROM public.ministry_area_memberships mam
                  WHERE mam.area_id = v_revision.area_id
                    AND mam.user_id = p.id
                    AND mam.status = 'active'
              )
          )
          AND (
              v_req.team_id IS NULL
              OR EXISTS (
                  SELECT 1
                  FROM public.team_memberships tm
                  JOIN public.teams t ON t.id = tm.team_id
                  WHERE tm.team_id = v_req.team_id
                    AND tm.user_id = p.id
                    AND tm.status = 'active'
                    AND t.status = 'active'
              )
          )
          AND NOT EXISTS (
              SELECT 1
              FROM public.assignments a
              WHERE a.event_requirement_id = p_requirement_id
                AND a.user_id = p.id
                AND a.slot_number <> p_slot_number
                AND a.status IN ('pending', 'confirmed', 'replacement_requested')
          )
        ORDER BY candidate_name, candidate_id
    LOOP
        BEGIN
            PERFORM vc_private.validate_assignment_with_start(
                v_revision.organization_id,
                v_req.ministry_id,
                v_req.event_id,
                v_req.service_role_id,
                v_candidate.candidate_id,
                v_arrival,
                v_start,
                v_end,
                v_ignore_id
            );

            user_id := v_candidate.candidate_id;
            full_name := v_candidate.candidate_name;
            avatar_url := v_candidate.candidate_avatar;
            RETURN NEXT;
        EXCEPTION
            WHEN raise_exception THEN
                CONTINUE;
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
    SELECT * INTO v_req
    FROM public.event_requirements
    WHERE id = p_requirement_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Función requerida no encontrada';
    END IF;

    SELECT * INTO v_revision
    FROM public.planning_revisions
    WHERE id = v_req.planning_revision_id;

    IF NOT (
        vc_private.can_manage_ministry_scope(v_req.ministry_id, v_revision.area_id)
        OR (v_req.team_id IS NOT NULL AND vc_private.is_team_leader(v_req.team_id))
    ) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    SELECT * INTO v_event
    FROM public.events
    WHERE id = v_req.event_id
    FOR UPDATE;

    SELECT * INTO v_req
    FROM public.event_requirements
    WHERE id = p_requirement_id
    FOR UPDATE;

    SELECT * INTO v_revision
    FROM public.planning_revisions
    WHERE id = v_req.planning_revision_id;

    IF v_revision.status <> 'draft'
       OR v_event.status <> 'scheduled'
       OR v_event.starts_at <= now() THEN
        RAISE EXCEPTION 'Debes trabajar sobre un borrador vigente';
    END IF;

    IF NOT (
        vc_private.can_manage_ministry_scope(v_req.ministry_id, v_revision.area_id)
        OR (v_req.team_id IS NOT NULL AND vc_private.is_team_leader(v_req.team_id))
    ) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    IF p_user_id IS NULL THEN
        RAISE EXCEPTION 'Debes seleccionar un servidor';
    END IF;

    IF p_slot_number IS NULL
       OR p_slot_number NOT BETWEEN 1 AND v_req.required_count THEN
        RAISE EXCEPTION 'Cupo no válido';
    END IF;

    SELECT * INTO v_em
    FROM public.event_ministries
    WHERE event_id = v_req.event_id
      AND ministry_id = v_req.ministry_id
      AND status = 'active';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Ministerio no disponible en este evento';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.ministries
        WHERE id = v_req.ministry_id
          AND status = 'active'
    ) THEN
        RAISE EXCEPTION 'Ministerio archivado';
    END IF;

    IF v_req.team_id IS NOT NULL AND NOT EXISTS (
        SELECT 1
        FROM public.team_memberships tm
        JOIN public.teams t ON t.id = tm.team_id
        WHERE tm.team_id = v_req.team_id
          AND tm.user_id = p_user_id
          AND tm.status = 'active'
          AND t.status = 'active'
    ) THEN
        RAISE EXCEPTION 'El servidor no pertenece al equipo seleccionado';
    END IF;

    v_start := COALESCE(v_req.starts_at, v_event.starts_at);
    v_end := GREATEST(
        COALESCE(v_req.ends_at, v_event.ends_at),
        v_event.rehearsal_ends_at,
        v_em.rehearsal_ends_at
    );
    v_arrival := LEAST(
        v_start,
        v_req.arrival_at,
        v_em.arrival_at,
        v_event.arrival_at,
        v_event.rehearsal_starts_at,
        v_em.rehearsal_starts_at,
        v_em.preparation_starts_at
    );

    IF v_end <= v_start THEN
        RAISE EXCEPTION 'Horario de servicio no válido';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(p_user_id::text, 0)
    );

    SELECT * INTO v_old
    FROM public.assignments
    WHERE event_requirement_id = p_requirement_id
      AND slot_number = p_slot_number
      AND status IN ('pending', 'confirmed', 'replacement_requested')
    FOR UPDATE;

    PERFORM vc_private.validate_assignment_with_start(
        v_revision.organization_id,
        v_req.ministry_id,
        v_req.event_id,
        v_req.service_role_id,
        p_user_id,
        v_arrival,
        v_start,
        v_end,
        v_old.id
    );

    IF v_old.id IS NOT NULL
       AND v_old.user_id = p_user_id
       AND v_old.arrival_at = v_arrival
       AND v_old.starts_at = v_start
       AND v_old.ends_at = v_end THEN
        RETURN v_old.id;
    END IF;

    IF v_old.id IS NOT NULL THEN
        UPDATE public.assignments
        SET
            user_id = p_user_id,
            logical_assignment_id = CASE
                WHEN v_old.user_id = p_user_id THEN v_old.logical_assignment_id
                ELSE gen_random_uuid()
            END,
            arrival_at = v_arrival,
            starts_at = v_start,
            ends_at = v_end,
            status = 'pending',
            version = version + 1,
            confirmed_at = NULL,
            responded_at = NULL,
            assigned_by = auth.uid(),
            updated_at = now()
        WHERE id = v_old.id
        RETURNING id INTO v_id;
    ELSE
        INSERT INTO public.assignments (
            planning_revision_id,
            event_requirement_id,
            event_id,
            ministry_id,
            service_role_id,
            user_id,
            slot_number,
            arrival_at,
            starts_at,
            ends_at,
            status,
            assigned_by
        )
        VALUES (
            v_revision.id,
            p_requirement_id,
            v_req.event_id,
            v_req.ministry_id,
            v_req.service_role_id,
            p_user_id,
            p_slot_number,
            v_arrival,
            v_start,
            v_end,
            'pending',
            auth.uid()
        )
        RETURNING id INTO v_id;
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
    v_revision public.planning_revisions%ROWTYPE;
BEGIN
    SELECT * INTO v_assignment
    FROM public.assignments
    WHERE id = p_assignment_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Asignación no encontrada';
    END IF;

    SELECT * INTO v_event
    FROM public.events
    WHERE id = v_assignment.event_id
    FOR UPDATE;

    SELECT * INTO v_assignment
    FROM public.assignments
    WHERE id = p_assignment_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Asignación no encontrada';
    END IF;

    SELECT * INTO v_revision
    FROM public.planning_revisions
    WHERE id = v_assignment.planning_revision_id;

    SELECT team_id INTO v_team
    FROM public.event_requirements
    WHERE id = v_assignment.event_requirement_id;

    IF NOT (
        vc_private.can_manage_ministry_scope(v_assignment.ministry_id, v_revision.area_id)
        OR (v_team IS NOT NULL AND vc_private.is_team_leader(v_team))
    ) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    IF v_event.status <> 'scheduled'
       OR v_event.starts_at <= now()
       OR v_revision.status <> 'draft' THEN
        RAISE EXCEPTION 'Solo puedes retirar asignaciones de borradores vigentes';
    END IF;

    DELETE FROM public.assignments
    WHERE id = p_assignment_id;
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
    SELECT * INTO v_req
    FROM public.event_requirements
    WHERE id = p_requirement_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Requerimiento no encontrado';
    END IF;

    SELECT * INTO v_revision
    FROM public.planning_revisions
    WHERE id = v_req.planning_revision_id;

    IF NOT (
        vc_private.can_manage_ministry_scope(v_req.ministry_id, v_revision.area_id)
        OR (v_req.team_id IS NOT NULL AND vc_private.is_team_leader(v_req.team_id))
    ) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    IF v_revision.status <> 'draft' THEN
        RAISE EXCEPTION 'Debes consultar un borrador vigente';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.ministry_memberships mm
        JOIN public.organization_memberships om
          ON om.organization_id = mm.organization_id
         AND om.user_id = mm.user_id
        WHERE mm.ministry_id = v_req.ministry_id
          AND mm.organization_id = v_revision.organization_id
          AND mm.user_id = p_user_id
          AND mm.status = 'active'
          AND om.status = 'active'
    ) THEN
        RAISE EXCEPTION 'Servidor no disponible';
    END IF;

    IF NOT vc_private.can_manage_ministry_scope(v_req.ministry_id, v_revision.area_id)
       AND NOT EXISTS (
           SELECT 1
           FROM public.team_memberships
           WHERE team_id = v_req.team_id
             AND user_id = p_user_id
             AND status = 'active'
       ) THEN
        RAISE EXCEPTION 'Servidor ajeno al equipo';
    END IF;

    SELECT timezone, settings
    INTO v_timezone, v_settings
    FROM public.organizations
    WHERE id = v_revision.organization_id;

    v_monthly_limit := COALESCE((v_settings ->> 'monthly_turn_warning')::integer, 6);
    v_weeks_limit := COALESCE((v_settings ->> 'consecutive_weeks_warning')::integer, 3);
    v_warn_double := COALESCE((v_settings ->> 'warn_double_meeting')::boolean, false);

    SELECT (starts_at AT TIME ZONE v_timezone)::date
    INTO v_event_date
    FROM public.events
    WHERE id = v_req.event_id
      AND status = 'scheduled'
      AND starts_at > now();

    IF v_event_date IS NULL THEN
        RAISE EXCEPTION 'Evento no disponible';
    END IF;

    v_month_start := date_trunc('month', v_event_date::timestamp)::date;
    v_month_end := (v_month_start + interval '1 month')::date;
    v_week_start := date_trunc('week', v_event_date::timestamp)::date;

    WITH RECURSIVE occasions AS (
        SELECT DISTINCT
            e.id AS event_id,
            (e.starts_at AT TIME ZONE v_timezone)::date AS service_date
        FROM public.assignments a
        JOIN public.planning_revisions r ON r.id = a.planning_revision_id
        JOIN public.events e ON e.id = a.event_id
        WHERE a.user_id = p_user_id
          AND r.organization_id = v_revision.organization_id
          AND r.status IN ('published', 'draft')
          AND e.status IN ('scheduled', 'completed')
          AND a.status IN ('pending', 'confirmed', 'replacement_requested')
        UNION
        SELECT v_req.event_id, v_event_date
    ),
    service_weeks AS (
        SELECT DISTINCT date_trunc('week', service_date::timestamp)::date AS week_date
        FROM occasions
    ),
    consecutive(week_date, direction) AS (
        SELECT v_week_start, d FROM (VALUES (-1), (1)) AS directions(d)
        UNION ALL
        SELECT c.week_date + (7 * c.direction), c.direction
        FROM consecutive c
        JOIN service_weeks sw ON sw.week_date = c.week_date + (7 * c.direction)
    )
    SELECT
        (SELECT COUNT(*)::integer FROM occasions WHERE service_date >= v_month_start AND service_date < v_month_end),
        (SELECT COUNT(DISTINCT week_date)::integer FROM consecutive),
        (SELECT COUNT(*)::integer FROM occasions WHERE service_date = v_event_date)
    INTO v_monthly_count, v_consecutive_weeks, v_same_day_count;

    IF v_monthly_count >= v_monthly_limit THEN
        v_warnings := v_warnings || jsonb_build_array(
            jsonb_build_object(
                'code', 'monthly_overload',
                'severity', 'warning',
                'blocking', false,
                'count', v_monthly_count,
                'threshold', v_monthly_limit,
                'message', format('El servidor alcanzaría %s reuniones de servicio durante este mes.', v_monthly_count)
            )
        );
    END IF;

    IF v_consecutive_weeks >= v_weeks_limit THEN
        v_warnings := v_warnings || jsonb_build_array(
            jsonb_build_object(
                'code', 'consecutive_weeks',
                'severity', 'warning',
                'blocking', false,
                'count', v_consecutive_weeks,
                'threshold', v_weeks_limit,
                'message', format('El servidor tendría %s semanas consecutivas de servicio.', v_consecutive_weeks)
            )
        );
    END IF;

    IF v_warn_double AND v_same_day_count >= 2 THEN
        v_warnings := v_warnings || jsonb_build_array(
            jsonb_build_object(
                'code', 'multiple_meetings',
                'severity', 'warning',
                'blocking', false,
                'count', v_same_day_count,
                'message', format('El servidor participaría en %s reuniones durante el mismo día.', v_same_day_count)
            )
        );
    END IF;

    RETURN jsonb_build_object(
        'user_id', p_user_id,
        'event_id', v_req.event_id,
        'monthly_turns', v_monthly_count,
        'consecutive_weeks', v_consecutive_weeks,
        'same_day_meetings', v_same_day_count,
        'warnings', v_warnings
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
    v_unauthorized_count integer;
    v_area_ids uuid[];
BEGIN
    SELECT m.organization_id, o.timezone
    INTO v_org, v_timezone
    FROM public.ministries m
    JOIN public.organizations o ON o.id = m.organization_id
    WHERE m.id = p_ministry_id
      AND m.status = 'active';

    IF v_org IS NULL THEN
        RAISE EXCEPTION 'Ministerio no disponible';
    END IF;

    IF p_revision_ids IS NULL OR cardinality(p_revision_ids) = 0 THEN
        RAISE EXCEPTION 'Selecciona al menos una planificación';
    END IF;

    -- Validar que todas las revisiones existan, pertenezcan al ministerio, sean borrador y no estén duplicadas
    IF (
        SELECT COUNT(*)
        FROM public.planning_revisions
        WHERE id = ANY(p_revision_ids)
          AND ministry_id = p_ministry_id
          AND organization_id = v_org
          AND status = 'draft'
    ) <> cardinality(p_revision_ids) THEN
        RAISE EXCEPTION 'Existen planificaciones inválidas, duplicadas o ya publicadas';
    END IF;

    -- Autorizar CADA revisión según su ámbito (permite publicación independiente por
    -- líder de subárea y publicación conjunta por líder de ministerio / admin)
    SELECT COUNT(*)
    INTO v_unauthorized_count
    FROM public.planning_revisions r
    WHERE r.id = ANY(p_revision_ids)
      AND NOT vc_private.can_manage_ministry_scope(r.ministry_id, r.area_id);

    IF v_unauthorized_count > 0 THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    -- Bloquear eventos durante la publicación
    PERFORM e.id
    FROM public.events e
    WHERE e.id IN (
        SELECT event_id
        FROM public.planning_revisions
        WHERE id = ANY(p_revision_ids)
    )
    ORDER BY e.id
    FOR UPDATE;

    -- Revalidar después de obtener los bloqueos
    IF (
        SELECT COUNT(*)
        FROM public.planning_revisions r
        JOIN public.events e ON e.id = r.event_id
        JOIN public.event_ministries em
          ON em.event_id = r.event_id
         AND em.ministry_id = r.ministry_id
        WHERE r.id = ANY(p_revision_ids)
          AND r.ministry_id = p_ministry_id
          AND r.organization_id = v_org
          AND r.status = 'draft'
          AND e.status = 'scheduled'
          AND e.starts_at > now()
          AND em.status = 'active'
    ) <> cardinality(p_revision_ids) THEN
        RAISE EXCEPTION 'Una planificación ya no está disponible';
    END IF;

    -- Identificar versiones publicadas anteriores SOLO de los mismos (event_id, ministry_id, area_id)
    SELECT COALESCE(array_agg(old_r.id), ARRAY[]::uuid[])
    INTO v_old_ids
    FROM public.planning_revisions old_r
    JOIN public.planning_revisions new_r
      ON new_r.event_id = old_r.event_id
     AND new_r.ministry_id = old_r.ministry_id
     AND new_r.area_id IS NOT DISTINCT FROM old_r.area_id
    WHERE new_r.id = ANY(p_revision_ids)
      AND old_r.status = 'published';

    -- Proteger solicitudes de reemplazo abiertas solo en los ámbitos afectados
    IF EXISTS (
        SELECT 1
        FROM public.replacement_requests rr
        JOIN public.assignments a ON a.id = rr.assignment_id
        WHERE a.planning_revision_id = ANY(v_old_ids)
          AND rr.status IN ('pending', 'approved')
    ) THEN
        RAISE EXCEPTION 'Resuelve primero las solicitudes de reemplazo abiertas';
    END IF;

    -- Bloquear usuarios afectados en orden estable
    FOR v_user IN
        SELECT DISTINCT user_id
        FROM public.assignments
        WHERE planning_revision_id = ANY(p_revision_ids)
           OR planning_revision_id = ANY(v_old_ids)
        ORDER BY user_id
    LOOP
        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(v_user::text, 0)
        );
    END LOOP;

    -- Conservar respuestas recientes de turnos sin modificaciones
    UPDATE public.assignments a
    SET
        status = prev.status,
        confirmed_at = prev.confirmed_at,
        responded_at = prev.responded_at,
        updated_at = now()
    FROM public.assignments prev
    WHERE a.planning_revision_id = ANY(p_revision_ids)
      AND prev.planning_revision_id = ANY(v_old_ids)
      AND a.logical_assignment_id = prev.logical_assignment_id
      AND a.event_id = prev.event_id
      AND a.ministry_id = prev.ministry_id
      AND a.user_id = prev.user_id
      AND a.service_role_id = prev.service_role_id
      AND a.version = prev.version
      AND a.arrival_at = prev.arrival_at
      AND a.starts_at = prev.starts_at
      AND a.ends_at = prev.ends_at;

    -- Validar funciones y equipos activos
    IF EXISTS (
        SELECT 1
        FROM public.event_requirements r
        JOIN public.service_roles sr ON sr.id = r.service_role_id
        LEFT JOIN public.teams t ON t.id = r.team_id
        WHERE r.planning_revision_id = ANY(p_revision_ids)
          AND (
              sr.status <> 'active'
              OR (r.team_id IS NOT NULL AND t.status <> 'active')
          )
    ) THEN
        RAISE EXCEPTION 'Existen funciones o equipos archivados';
    END IF;

    -- Revalidar todas las asignaciones vigentes (con continuidad 14.7 y area_id)
    FOR v_assignment IN
        SELECT *
        FROM public.assignments
        WHERE planning_revision_id = ANY(p_revision_ids)
          AND status IN ('pending', 'confirmed', 'replacement_requested')
    LOOP
        IF NOT EXISTS (
            SELECT 1
            FROM public.event_requirements r
            WHERE r.id = v_assignment.event_requirement_id
              AND v_assignment.slot_number BETWEEN 1 AND r.required_count
        ) THEN
            RAISE EXCEPTION 'Existe un cupo inválido';
        END IF;

        IF EXISTS (
            SELECT 1
            FROM public.event_requirements r
            WHERE r.id = v_assignment.event_requirement_id
              AND r.team_id IS NOT NULL
              AND NOT EXISTS (
                  SELECT 1
                  FROM public.team_memberships tm
                  WHERE tm.team_id = r.team_id
                    AND tm.user_id = v_assignment.user_id
                    AND tm.status = 'active'
              )
        ) THEN
            RAISE EXCEPTION 'Un servidor ya no pertenece al equipo';
        END IF;

        PERFORM vc_private.validate_assignment_with_start(
            v_org,
            v_assignment.ministry_id,
            v_assignment.event_id,
            v_assignment.service_role_id,
            v_assignment.user_id,
            v_assignment.arrival_at,
            v_assignment.starts_at,
            v_assignment.ends_at,
            v_assignment.id
        );
    END LOOP;

    SELECT
        MIN((e.starts_at AT TIME ZONE v_timezone)::date),
        MAX((e.starts_at AT TIME ZONE v_timezone)::date),
        array_agg(DISTINCT r.area_id) FILTER (WHERE r.area_id IS NOT NULL)
    INTO v_period_start, v_period_end, v_area_ids
    FROM public.planning_revisions r
    JOIN public.events e ON e.id = r.event_id
    WHERE r.id = ANY(p_revision_ids);

    INSERT INTO public.publication_batches (
        organization_id,
        ministry_id,
        period_start,
        period_end,
        published_by,
        status
    )
    VALUES (
        v_org,
        p_ministry_id,
        v_period_start,
        v_period_end,
        auth.uid(),
        'published'
    )
    RETURNING id INTO v_batch_id;

    UPDATE public.planning_revisions
    SET status = 'superseded', updated_at = now()
    WHERE id = ANY(v_old_ids);

    UPDATE public.planning_revisions
    SET
        status = 'published',
        publication_batch_id = v_batch_id,
        published_by = auth.uid(),
        published_at = now(),
        updated_at = now()
    WHERE id = ANY(p_revision_ids);

    UPDATE public.assignments
    SET published_at = now(), updated_at = now()
    WHERE planning_revision_id = ANY(p_revision_ids);

    -- Conservar recordatorios sin cambios
    UPDATE public.notification_jobs j
    SET
        assignment_id = a.id,
        payload = j.payload || jsonb_build_object(
            'assignment_id', a.id,
            'version', a.version
        ),
        updated_at = now()
    FROM public.assignments prev, public.assignments a
    WHERE j.assignment_id = prev.id
      AND j.job_type = 'service_reminder'
      AND j.status IN ('pending', 'failed')
      AND prev.planning_revision_id = ANY(v_old_ids)
      AND a.planning_revision_id = ANY(p_revision_ids)
      AND a.logical_assignment_id = prev.logical_assignment_id
      AND a.user_id = prev.user_id
      AND a.version = prev.version
      AND a.arrival_at = prev.arrival_at
      AND a.starts_at = prev.starts_at
      AND a.ends_at = prev.ends_at
      AND a.status IN ('pending', 'confirmed');

    UPDATE public.notification_jobs
    SET status = 'cancelled', updated_at = now()
    WHERE job_type = 'service_reminder'
      AND status IN ('pending', 'failed')
      AND assignment_id IN (
          SELECT id FROM public.assignments WHERE planning_revision_id = ANY(v_old_ids)
      );

    -- Notificaciones internas deduplicadas por (org, user, 'publication:' || batch_id)
    INSERT INTO public.notifications (
        organization_id,
        user_id,
        ministry_id,
        type,
        title,
        message,
        action_url,
        metadata,
        deduplication_key
    )
    SELECT
        v_org,
        recipients.user_id,
        p_ministry_id,
        'planning_published',
        'Planificación publicada',
        'Se han publicado o actualizado tus turnos. Revisa tu calendario.',
        '/mi-calendario',
        jsonb_strip_nulls(jsonb_build_object(
            'publication_batch_id', v_batch_id,
            'period_start', v_period_start,
            'period_end', v_period_end,
            'area_ids', v_area_ids
        )),
        'publication:' || v_batch_id::text
    FROM (
        SELECT user_id
        FROM public.assignments
        WHERE planning_revision_id = ANY(p_revision_ids)
          AND status IN ('pending', 'confirmed', 'replacement_requested')
        UNION
        SELECT user_id
        FROM public.assignments
        WHERE planning_revision_id = ANY(v_old_ids)
          AND status IN ('pending', 'confirmed', 'replacement_requested')
    ) recipients
    JOIN public.organization_memberships om
      ON om.user_id = recipients.user_id
     AND om.organization_id = v_org
     AND om.status = 'active'
    ON CONFLICT DO NOTHING;

    -- Correos deduplicados por (org, 'publication-email:' || batch_id || ':' || user_id)
    INSERT INTO public.notification_jobs (
        organization_id,
        user_id,
        publication_batch_id,
        notification_id,
        channel,
        job_type,
        subject,
        payload,
        scheduled_at,
        deduplication_key
    )
    SELECT
        v_org,
        n.user_id,
        v_batch_id,
        n.id,
        'email',
        'planning_published',
        'Viña Connect: actualización de tus turnos',
        jsonb_build_object(
            'publication_batch_id', v_batch_id,
            'ministry_id', p_ministry_id,
            'period_start', v_period_start,
            'period_end', v_period_end
        ),
        now(),
        'publication-email:' || v_batch_id::text || ':' || n.user_id::text
    FROM public.notifications n
    WHERE n.organization_id = v_org
      AND n.deduplication_key = 'publication:' || v_batch_id::text
    ON CONFLICT DO NOTHING;

    -- Recordatorios de 48 horas
    INSERT INTO public.notification_jobs (
        organization_id,
        user_id,
        assignment_id,
        publication_batch_id,
        channel,
        job_type,
        subject,
        payload,
        scheduled_at,
        deduplication_key
    )
    SELECT
        v_org,
        a.user_id,
        a.id,
        v_batch_id,
        c.channel,
        'service_reminder',
        'Viña Connect: recuerda tu próximo servicio',
        jsonb_build_object(
            'assignment_id', a.id,
            'event_id', a.event_id,
            'ministry_id', a.ministry_id,
            'version', a.version,
            'arrival_at', a.arrival_at
        ),
        a.arrival_at - interval '48 hours',
        'reminder:' || a.logical_assignment_id::text || ':' || a.version::text || ':' || c.channel
    FROM public.assignments a
    CROSS JOIN (VALUES ('email'), ('internal')) AS c(channel)
    WHERE a.planning_revision_id = ANY(p_revision_ids)
      AND a.status IN ('pending', 'confirmed')
      AND a.arrival_at - interval '48 hours' > now()
    ON CONFLICT DO NOTHING;

    INSERT INTO public.audit_logs (
        organization_id,
        actor_user_id,
        ministry_id,
        action,
        entity_type,
        entity_id,
        description,
        metadata
    )
    VALUES (
        v_org,
        auth.uid(),
        p_ministry_id,
        'publish_planning',
        'publication_batch',
        v_batch_id,
        'Publicación de planificación',
        jsonb_build_object(
            'revision_ids', p_revision_ids,
            'area_ids', v_area_ids,
            'period_start', v_period_start,
            'period_end', v_period_end,
            'events_count', cardinality(p_revision_ids)
        )
    );

    RETURN v_batch_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.vc_request_replacement(
    p_assignment_id uuid,
    p_proposed_user_id uuid DEFAULT NULL::uuid,
    p_reason text DEFAULT NULL::text
)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_assignment public.assignments%ROWTYPE;
    v_revision public.planning_revisions%ROWTYPE;
    v_request_id uuid;
    v_area_id uuid;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Debes iniciar sesión';
    END IF;

    SELECT * INTO v_assignment
    FROM public.assignments
    WHERE id = p_assignment_id
      AND user_id = auth.uid();

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Turno no encontrado o acceso no autorizado';
    END IF;

    PERFORM id FROM public.events WHERE id = v_assignment.event_id FOR UPDATE;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(auth.uid()::text, 0)
    );

    SELECT * INTO v_assignment
    FROM public.assignments
    WHERE id = p_assignment_id
      AND user_id = auth.uid()
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Turno no disponible';
    END IF;

    SELECT * INTO v_revision
    FROM public.planning_revisions
    WHERE id = v_assignment.planning_revision_id;

    v_area_id := v_revision.area_id;

    IF NOT vc_private.is_active_member(v_revision.organization_id) THEN
        RAISE EXCEPTION 'Usuario no autorizado';
    END IF;

    IF v_revision.status <> 'published' THEN
        RAISE EXCEPTION 'El turno no está publicado';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.events
        WHERE id = v_assignment.event_id
          AND status = 'scheduled'
          AND starts_at > now()
    ) THEN
        RAISE EXCEPTION 'Evento no disponible';
    END IF;

    SELECT id INTO v_request_id
    FROM public.replacement_requests
    WHERE assignment_id = p_assignment_id
      AND status IN ('pending', 'approved');

    IF v_request_id IS NOT NULL THEN
        RETURN v_request_id;
    END IF;

    IF v_assignment.status <> 'confirmed' THEN
        RAISE EXCEPTION 'Solo puedes solicitar reemplazo de turnos confirmados';
    END IF;

    IF p_proposed_user_id IS NOT NULL THEN
        IF p_proposed_user_id = auth.uid() THEN
            RAISE EXCEPTION 'No puedes proponerte como reemplazante';
        END IF;

        IF NOT EXISTS (
            SELECT 1
            FROM public.user_service_roles ur
            JOIN public.ministry_memberships mm
              ON mm.ministry_id = ur.ministry_id
             AND mm.user_id = ur.user_id
            JOIN public.organization_memberships om
              ON om.organization_id = mm.organization_id
             AND om.user_id = mm.user_id
            JOIN public.service_roles sr
              ON sr.id = ur.service_role_id
            WHERE ur.user_id = p_proposed_user_id
              AND ur.service_role_id = v_assignment.service_role_id
              AND ur.ministry_id = v_assignment.ministry_id
              AND om.organization_id = v_revision.organization_id
              AND ur.status = 'active'
              AND mm.status = 'active'
              AND om.status = 'active'
              AND sr.status = 'active'
        ) THEN
            RAISE EXCEPTION 'La persona propuesta no está habilitada';
        END IF;

        IF EXISTS (
            SELECT 1
            FROM public.event_requirements r
            WHERE r.id = v_assignment.event_requirement_id
              AND r.team_id IS NOT NULL
              AND NOT EXISTS (
                  SELECT 1
                  FROM public.team_memberships tm
                  JOIN public.teams t ON t.id = tm.team_id
                  WHERE tm.team_id = r.team_id
                    AND tm.user_id = p_proposed_user_id
                    AND tm.status = 'active'
                    AND t.status = 'active'
              )
        ) THEN
            RAISE EXCEPTION 'La persona propuesta no pertenece al equipo';
        END IF;

        PERFORM vc_private.validate_assignment_with_start(
            v_revision.organization_id,
            v_assignment.ministry_id,
            v_assignment.event_id,
            v_assignment.service_role_id,
            p_proposed_user_id,
            v_assignment.arrival_at,
            v_assignment.starts_at,
            v_assignment.ends_at,
            NULL
        );

        IF EXISTS (
            SELECT 1
            FROM public.assignments a
            JOIN public.planning_revisions r ON r.id = a.planning_revision_id
            WHERE a.user_id = p_proposed_user_id
              AND a.event_id = v_assignment.event_id
              AND a.ministry_id = v_assignment.ministry_id
              AND r.status = 'published'
              AND a.status IN ('pending', 'confirmed', 'replacement_requested')
              AND a.arrival_at < v_assignment.ends_at
              AND a.ends_at > v_assignment.arrival_at
              AND NOT EXISTS (
                  SELECT 1
                  FROM public.role_compatibility c
                  WHERE c.organization_id = v_revision.organization_id
                    AND c.is_compatible = true
                    AND (
                        (c.role_a_id = a.service_role_id AND c.role_b_id = v_assignment.service_role_id)
                        OR (c.role_b_id = a.service_role_id AND c.role_a_id = v_assignment.service_role_id)
                    )
              )
        ) THEN
            RAISE EXCEPTION 'La persona propuesta tiene otro turno incompatible';
        END IF;
    END IF;

    INSERT INTO public.replacement_requests (
        assignment_id, requested_by, proposed_user_id, reason, status
    )
    VALUES (
        p_assignment_id, auth.uid(), p_proposed_user_id, NULLIF(trim(p_reason), ''), 'pending'
    )
    RETURNING id INTO v_request_id;

    UPDATE public.assignments
    SET status = 'replacement_requested', updated_at = now()
    WHERE id = p_assignment_id;

    -- Notificar sin duplicados a admin, líder de ministerio y líder(es) de la subárea
    -- (si la subárea no tiene líderes, mantiene respaldo en líder de ministerio y admin)
    INSERT INTO public.notifications (
        organization_id,
        user_id,
        ministry_id,
        event_id,
        assignment_id,
        type,
        title,
        message,
        action_url,
        deduplication_key
    )
    SELECT DISTINCT
        v_revision.organization_id,
        p.user_id,
        v_assignment.ministry_id,
        v_assignment.event_id,
        p_assignment_id,
        'replacement_requested',
        'Solicitud de reemplazo',
        'Un servidor necesita ser reemplazado en su próximo turno.',
        '/reemplazos',
        'replacement:' || v_request_id::text
    FROM public.permission_assignments p
    JOIN public.organization_memberships om
      ON om.organization_id = p.organization_id
     AND om.user_id = p.user_id
     AND om.status = 'active'
    WHERE p.organization_id = v_revision.organization_id
      AND (
          p.permission = 'organization_admin'
          OR (
              p.permission = 'ministry_leader'
              AND p.ministry_id = v_assignment.ministry_id
              AND EXISTS (
                  SELECT 1 FROM public.ministry_memberships mm
                  WHERE mm.ministry_id = p.ministry_id
                    AND mm.user_id = p.user_id
                    AND mm.status = 'active'
              )
          )
          OR (
              v_area_id IS NOT NULL
              AND p.permission = 'area_leader'
              AND p.ministry_id = v_assignment.ministry_id
              AND p.area_id = v_area_id
              AND EXISTS (
                  SELECT 1 FROM public.ministry_memberships mm
                  WHERE mm.ministry_id = p.ministry_id
                    AND mm.user_id = p.user_id
                    AND mm.status = 'active'
              )
          )
      )
    ON CONFLICT DO NOTHING;

    INSERT INTO public.notification_jobs (
        organization_id,
        user_id,
        assignment_id,
        notification_id,
        channel,
        job_type,
        subject,
        payload,
        scheduled_at,
        deduplication_key
    )
    SELECT
        n.organization_id,
        n.user_id,
        v_assignment.id,
        n.id,
        'email',
        'replacement_requested',
        'Viña Connect: nueva solicitud de reemplazo',
        jsonb_build_object(
            'recipient_name', pr.full_name,
            'replacement_request_id', v_request_id,
            'assignment_id', v_assignment.id,
            'event_id', e.id,
            'event_name', e.name,
            'ministry_name', m.name,
            'subarea_name', ma.name,
            'role_name', sr.name,
            'team_name', t.name,
            'arrival_at', v_assignment.arrival_at,
            'starts_at', v_assignment.starts_at,
            'ends_at', v_assignment.ends_at,
            'location', e.location,
            'timezone', o.timezone,
            'action_url', '/reemplazos'
        ),
        now(),
        'replacement-request-email:' || v_request_id::text || ':' || n.user_id::text
    FROM public.notifications n
    JOIN public.organizations o ON o.id = n.organization_id
    JOIN public.events e ON e.id = v_assignment.event_id
    JOIN public.ministries m ON m.id = v_assignment.ministry_id
    JOIN public.service_roles sr ON sr.id = v_assignment.service_role_id
    JOIN public.event_requirements er ON er.id = v_assignment.event_requirement_id
    LEFT JOIN public.ministry_areas ma ON ma.id = sr.area_id
    LEFT JOIN public.teams t ON t.id = er.team_id
    LEFT JOIN public.profiles pr ON pr.id = n.user_id
    JOIN public.organization_memberships om
      ON om.organization_id = n.organization_id
     AND om.user_id = n.user_id
     AND om.status = 'active'
    WHERE n.organization_id = v_revision.organization_id
      AND n.assignment_id = v_assignment.id
      AND n.type = 'replacement_requested'
      AND n.deduplication_key = 'replacement:' || v_request_id::text
    ON CONFLICT (organization_id, deduplication_key) DO NOTHING;

    INSERT INTO public.audit_logs (
        organization_id, actor_user_id, ministry_id, action, entity_type, entity_id
    )
    VALUES (
        v_revision.organization_id, auth.uid(), v_assignment.ministry_id,
        'request_replacement', 'replacement_request', v_request_id
    );

    RETURN v_request_id;
END;
$function$;

CREATE OR REPLACE FUNCTION vc_private.resolve_replacement(
    p_assignment_id uuid,
    p_request_id uuid,
    p_approved boolean,
    p_replacement_user_id uuid
)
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
    IF p_approved IS NULL THEN
        RAISE EXCEPTION 'Decisión no válida';
    END IF;

    SELECT * INTO v_old
    FROM public.assignments
    WHERE id = p_assignment_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Turno no encontrado';
    END IF;

    SELECT * INTO v_revision
    FROM public.planning_revisions
    WHERE id = v_old.planning_revision_id;

    IF NOT vc_private.can_manage_ministry_scope(v_old.ministry_id, v_revision.area_id) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    SELECT * INTO v_event FROM public.events WHERE id = v_old.event_id FOR UPDATE;
    SELECT * INTO v_old FROM public.assignments WHERE id = p_assignment_id;
    SELECT * INTO v_revision FROM public.planning_revisions WHERE id = v_old.planning_revision_id;
    SELECT * INTO v_requirement FROM public.event_requirements WHERE id = v_old.event_requirement_id;

    IF v_event.status <> 'scheduled'
       OR v_event.starts_at <= now()
       OR v_revision.status <> 'published' THEN
        RAISE EXCEPTION 'El turno ya no está disponible';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.ministries
        WHERE id = v_old.ministry_id AND status = 'active'
    ) THEN
        RAISE EXCEPTION 'Ministerio no disponible';
    END IF;

    IF NOT vc_private.can_manage_ministry_scope(v_old.ministry_id, v_revision.area_id) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    SELECT * INTO v_request
    FROM public.replacement_requests
    WHERE assignment_id = p_assignment_id
      AND status = 'pending'
      AND (p_request_id IS NULL OR id = p_request_id)
    FOR UPDATE;

    IF p_request_id IS NOT NULL AND v_request.id IS NULL THEN
        RAISE EXCEPTION 'La solicitud no existe o ya fue procesada';
    END IF;

    IF NOT p_approved THEN
        IF v_request.id IS NULL OR v_old.status <> 'replacement_requested' THEN
            RAISE EXCEPTION 'No existe una solicitud pendiente';
        END IF;

        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(v_old.user_id::text, 0)
        );

        UPDATE public.replacement_requests
        SET status = 'rejected', resolved_by = auth.uid(), resolved_at = now(), updated_at = now()
        WHERE id = v_request.id;

        UPDATE public.assignments
        SET status = 'confirmed', updated_at = now()
        WHERE id = p_assignment_id;

        INSERT INTO public.notifications (
            organization_id, user_id, ministry_id, event_id, assignment_id,
            type, title, message, action_url, deduplication_key
        )
        VALUES (
            v_revision.organization_id, v_old.user_id, v_old.ministry_id, v_old.event_id, v_old.id,
            'replacement_rejected', 'Solicitud de reemplazo rechazada',
            'Tu solicitud fue rechazada. Comunícate con tu líder para coordinar el servicio.',
            '/mi-calendario', 'replacement-rejected:' || v_request.id::text
        )
        ON CONFLICT DO NOTHING;

        INSERT INTO public.audit_logs (
            organization_id, actor_user_id, ministry_id, action, entity_type, entity_id
        )
        VALUES (
            v_revision.organization_id, auth.uid(), v_old.ministry_id,
            'reject_replacement', 'replacement_request', v_request.id
        );

        UPDATE public.notification_jobs j
        SET status = 'cancelled', updated_at = now()
        WHERE j.organization_id = v_revision.organization_id
          AND j.assignment_id = v_old.id
          AND j.job_type = 'replacement_requested'
          AND j.payload ->> 'replacement_request_id' = v_request.id::text
          AND j.status IN ('pending', 'failed');

        INSERT INTO public.notification_jobs (
            organization_id, user_id, assignment_id, notification_id, channel, job_type,
            subject, payload, scheduled_at, deduplication_key
        )
        SELECT
            n.organization_id, v_old.user_id, v_old.id, n.id, 'email', 'replacement_rejected',
            'Viña Connect: respuesta a tu solicitud de reemplazo',
            jsonb_build_object(
                'recipient_name', pr.full_name,
                'replacement_request_id', v_request.id,
                'assignment_id', v_old.id,
                'version', v_old.version,
                'event_id', v_event.id,
                'event_name', v_event.name,
                'ministry_name', m.name,
                'role_name', sr.name,
                'team_name', t.name,
                'arrival_at', v_old.arrival_at,
                'starts_at', v_old.starts_at,
                'ends_at', v_old.ends_at,
                'location', v_event.location,
                'timezone', o.timezone,
                'action_url', '/mi-calendario'
            ),
            now(),
            'replacement-rejected-email:' || v_request.id::text || ':' || v_old.user_id::text
        FROM public.notifications n
        JOIN public.organizations o ON o.id = n.organization_id
        JOIN public.ministries m ON m.id = v_old.ministry_id
        JOIN public.service_roles sr ON sr.id = v_old.service_role_id
        LEFT JOIN public.teams t ON t.id = v_requirement.team_id
        LEFT JOIN public.profiles pr ON pr.id = v_old.user_id
        JOIN public.organization_memberships om
          ON om.organization_id = n.organization_id
         AND om.user_id = v_old.user_id
         AND om.status = 'active'
        WHERE n.organization_id = v_revision.organization_id
          AND n.user_id = v_old.user_id
          AND n.assignment_id = v_old.id
          AND n.type = 'replacement_rejected'
          AND n.deduplication_key = 'replacement-rejected:' || v_request.id::text
        ON CONFLICT (organization_id, deduplication_key) DO NOTHING;

        UPDATE public.notification_jobs j
        SET
            status = 'pending',
            scheduled_at = GREATEST(v_old.arrival_at - interval '48 hours', now()),
            processing_started_at = NULL,
            claim_token = NULL,
            updated_at = now()
        WHERE j.organization_id = v_revision.organization_id
          AND j.assignment_id = v_old.id
          AND j.user_id = v_old.user_id
          AND j.job_type = 'service_reminder'
          AND j.channel IN ('email', 'internal')
          AND j.status = 'cancelled'
          AND j.sent_at IS NULL
          AND j.provider_message_id IS NULL
          AND j.attempts = 0
          AND j.updated_at >= v_request.updated_at
          AND j.payload ->> 'version' = v_old.version::text
          AND v_old.arrival_at > now()
          AND vc_private.can_deliver_job(j);

        RETURN NULL;
    END IF;

    IF v_old.status NOT IN ('pending', 'confirmed', 'rejected', 'replacement_requested') THEN
        RAISE EXCEPTION 'El turno no admite reemplazos';
    END IF;

    IF v_request.id IS NOT NULL AND v_old.status <> 'replacement_requested' THEN
        RAISE EXCEPTION 'Estado de solicitud incompatible';
    END IF;

    IF v_old.status = 'replacement_requested' AND v_request.id IS NULL THEN
        RAISE EXCEPTION 'Solicitud pendiente no encontrada';
    END IF;

    -- Solo bloquear por borrador de la MISMA subárea (un borrador en Audio no bloquea Data)
    IF EXISTS (
        SELECT 1
        FROM public.planning_revisions
        WHERE event_id = v_old.event_id
          AND ministry_id = v_old.ministry_id
          AND area_id IS NOT DISTINCT FROM v_revision.area_id
          AND status = 'draft'
    ) THEN
        RAISE EXCEPTION 'Existe un borrador. Debes resolverlo o descartarlo antes de aprobar el reemplazo';
    END IF;

    v_target := COALESCE(p_replacement_user_id, v_request.proposed_user_id);

    IF v_target IS NULL THEN
        RAISE EXCEPTION 'Selecciona un reemplazante';
    END IF;

    IF v_target = v_old.user_id THEN
        RAISE EXCEPTION 'El reemplazante debe ser otra persona';
    END IF;

    FOR v_user IN
        SELECT DISTINCT u FROM unnest(ARRAY[v_old.user_id, v_target]) AS t(u) ORDER BY u
    LOOP
        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(v_user::text, 0)
        );
    END LOOP;

    PERFORM vc_private.validate_assignment_with_start(
        v_revision.organization_id,
        v_old.ministry_id,
        v_old.event_id,
        v_old.service_role_id,
        v_target,
        v_old.arrival_at,
        v_old.starts_at,
        v_old.ends_at,
        NULL
    );

    IF v_requirement.team_id IS NOT NULL AND NOT EXISTS (
        SELECT 1
        FROM public.team_memberships tm
        JOIN public.teams t ON t.id = tm.team_id
        WHERE tm.team_id = v_requirement.team_id
          AND tm.user_id = v_target
          AND tm.status = 'active'
          AND t.status = 'active'
    ) THEN
        RAISE EXCEPTION 'El reemplazante no pertenece al equipo';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.assignments a
        JOIN public.planning_revisions r ON r.id = a.planning_revision_id
        WHERE a.user_id = v_target
          AND a.event_id = v_old.event_id
          AND a.ministry_id = v_old.ministry_id
          AND r.status = 'published'
          AND a.status IN ('pending', 'confirmed', 'replacement_requested')
          AND a.arrival_at < v_old.ends_at
          AND a.ends_at > v_old.arrival_at
          AND NOT EXISTS (
              SELECT 1
              FROM public.role_compatibility c
              WHERE c.organization_id = v_revision.organization_id
                AND c.is_compatible = true
                AND (
                    (c.role_a_id = a.service_role_id AND c.role_b_id = v_old.service_role_id)
                    OR (c.role_b_id = a.service_role_id AND c.role_a_id = v_old.service_role_id)
                )
          )
    ) THEN
        RAISE EXCEPTION 'El reemplazante tiene otro turno incompatible';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.assignments
        WHERE event_requirement_id = v_old.event_requirement_id
          AND slot_number = v_old.slot_number
          AND id <> v_old.id
          AND status IN ('pending', 'confirmed', 'replacement_requested')
    ) THEN
        RAISE EXCEPTION 'El cupo ya está ocupado';
    END IF;

    UPDATE public.assignments
    SET status = 'cancelled', version = version + 1, updated_at = now()
    WHERE id = v_old.id AND status <> 'rejected';

    UPDATE public.notification_jobs
    SET status = 'cancelled', updated_at = now()
    WHERE assignment_id = v_old.id AND status IN ('pending', 'failed');

    INSERT INTO public.assignments (
        planning_revision_id, event_requirement_id, event_id, ministry_id,
        service_role_id, user_id, slot_number, arrival_at, starts_at, ends_at,
        status, assigned_by, published_at
    )
    VALUES (
        v_old.planning_revision_id, v_old.event_requirement_id, v_old.event_id, v_old.ministry_id,
        v_old.service_role_id, v_target, v_old.slot_number, v_old.arrival_at, v_old.starts_at, v_old.ends_at,
        'pending', auth.uid(), now()
    )
    RETURNING id INTO v_new_id;

    IF v_request.id IS NOT NULL THEN
        UPDATE public.replacement_requests
        SET replacement_assignment_id = v_new_id, status = 'approved',
            resolved_by = auth.uid(), resolved_at = now(), updated_at = now()
        WHERE id = v_request.id
        RETURNING id INTO v_request_id;
    ELSE
        INSERT INTO public.replacement_requests (
            assignment_id, requested_by, proposed_user_id, replacement_assignment_id,
            status, resolved_by, resolved_at
        )
        VALUES (
            v_old.id, auth.uid(), v_target, v_new_id, 'approved', auth.uid(), now()
        )
        RETURNING id INTO v_request_id;
    END IF;

    v_notification_key := 'replacement-approved:' || v_request_id::text;

    INSERT INTO public.notifications (
        organization_id, user_id, ministry_id, event_id, assignment_id,
        type, title, message, action_url, deduplication_key
    )
    VALUES
    (
        v_revision.organization_id, v_old.user_id, v_old.ministry_id, v_old.event_id, v_old.id,
        'replacement_approved', 'Reemplazo asignado',
        'Tu turno original ha sido reasignado a otro servidor.', '/mi-calendario', v_notification_key
    ),
    (
        v_revision.organization_id, v_target, v_old.ministry_id, v_old.event_id, v_new_id,
        'replacement_assigned', 'Nuevo turno asignado',
        'Se te ha asignado un turno como reemplazante. Debes confirmarlo.', '/mi-calendario', v_notification_key
    )
    ON CONFLICT DO NOTHING;

    INSERT INTO public.notification_jobs (
        organization_id, user_id, assignment_id, notification_id, channel, job_type,
        subject, payload, scheduled_at, deduplication_key
    )
    SELECT
        n.organization_id, n.user_id, n.assignment_id, n.id, 'email', n.type,
        'Viña Connect: ' || n.title,
        jsonb_build_object('title', n.title, 'message', n.message, 'assignment_id', n.assignment_id),
        now(), v_notification_key || ':' || n.user_id::text
    FROM public.notifications n
    WHERE n.organization_id = v_revision.organization_id
      AND n.deduplication_key = v_notification_key
    ON CONFLICT DO NOTHING;

    INSERT INTO public.notification_jobs (
        organization_id, user_id, assignment_id, publication_batch_id, channel, job_type,
        subject, payload, scheduled_at, deduplication_key
    )
    SELECT
        v_revision.organization_id, a.user_id, a.id, v_revision.publication_batch_id,
        c.channel, 'service_reminder', 'Viña Connect: recuerda tu próximo servicio',
        jsonb_build_object(
            'assignment_id', a.id, 'event_id', a.event_id, 'ministry_id', a.ministry_id,
            'version', a.version, 'arrival_at', a.arrival_at
        ),
        a.arrival_at - interval '48 hours',
        'reminder:' || a.logical_assignment_id::text || ':' || a.version::text || ':' || c.channel
    FROM public.assignments a
    CROSS JOIN (VALUES ('email'), ('internal')) AS c(channel)
    WHERE a.id = v_new_id
      AND a.arrival_at - interval '48 hours' > now()
    ON CONFLICT DO NOTHING;

    INSERT INTO public.audit_logs (
        organization_id, actor_user_id, ministry_id, action, entity_type, entity_id, metadata
    )
    VALUES (
        v_revision.organization_id, auth.uid(), v_old.ministry_id,
        'approve_replacement', 'replacement_request', v_request_id,
        jsonb_build_object(
            'original_assignment_id', v_old.id,
            'original_user_id', v_old.user_id,
            'replacement_assignment_id', v_new_id,
            'replacement_user_id', v_target
        )
    );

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
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Debes iniciar sesión';
    END IF;

    IF p_responses IS NULL OR jsonb_typeof(p_responses) <> 'array' THEN
        RAISE EXCEPTION 'Respuestas no válidas';
    END IF;

    IF jsonb_array_length(p_responses) NOT BETWEEN 1 AND 200 THEN
        RAISE EXCEPTION 'Selecciona entre 1 y 200 turnos';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM jsonb_to_recordset(p_responses)
            AS x(assignment_id uuid, version integer, accepted boolean)
        WHERE assignment_id IS NULL OR version IS NULL OR accepted IS NULL
    ) THEN
        RAISE EXCEPTION 'Existen respuestas incompletas';
    END IF;

    IF (
        SELECT COUNT(DISTINCT assignment_id)
        FROM jsonb_to_recordset(p_responses) AS x(assignment_id uuid)
    ) <> jsonb_array_length(p_responses) THEN
        RAISE EXCEPTION 'Existen turnos duplicados';
    END IF;

    PERFORM e.id
    FROM public.events e
    WHERE e.id IN (
        SELECT a.event_id
        FROM public.assignments a
        JOIN jsonb_to_recordset(p_responses) AS x(assignment_id uuid)
          ON x.assignment_id = a.id
        WHERE a.user_id = auth.uid()
    )
    ORDER BY e.id
    FOR UPDATE;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(auth.uid()::text, 0)
    );

    FOR v_response IN
        SELECT *
        FROM jsonb_to_recordset(p_responses)
            AS x(assignment_id uuid, version integer, accepted boolean)
        ORDER BY assignment_id
    LOOP
        SELECT * INTO v_assignment
        FROM public.assignments
        WHERE id = v_response.assignment_id
          AND user_id = auth.uid()
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Turno no encontrado o acceso no autorizado';
        END IF;

        SELECT * INTO v_revision
        FROM public.planning_revisions
        WHERE id = v_assignment.planning_revision_id;

        IF NOT vc_private.is_active_member(v_revision.organization_id) THEN
            RAISE EXCEPTION 'Usuario no autorizado';
        END IF;

        IF v_revision.status <> 'published' THEN
            RAISE EXCEPTION 'El turno ya no pertenece a la versión publicada';
        END IF;

        IF v_assignment.version <> v_response.version THEN
            RAISE EXCEPTION 'El turno fue modificado. Actualiza tu calendario';
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM public.events
            WHERE id = v_assignment.event_id
              AND status = 'scheduled'
              AND starts_at > now()
        ) THEN
            RAISE EXCEPTION 'El evento ya no está disponible';
        END IF;

        v_status := CASE WHEN v_response.accepted THEN 'confirmed' ELSE 'rejected' END;

        IF v_assignment.status = v_status THEN
            CONTINUE;
        END IF;

        IF v_assignment.status <> 'pending' THEN
            RAISE EXCEPTION 'El turno ya fue respondido';
        END IF;

        IF v_response.accepted AND EXISTS (
            SELECT 1 FROM public.availability av
            WHERE av.organization_id = v_revision.organization_id
              AND av.user_id = auth.uid()
              AND av.status = 'active'
              AND av.is_recurring = false
              AND av.starts_at < v_assignment.ends_at
              AND av.ends_at > v_assignment.arrival_at
        ) THEN
            RAISE EXCEPTION 'Tienes una indisponibilidad registrada para este turno';
        END IF;

        IF v_response.accepted AND EXISTS (
            SELECT 1 FROM public.availability av
            WHERE av.organization_id = v_revision.organization_id
              AND av.user_id = auth.uid()
              AND av.status = 'active'
              AND av.is_recurring = true
              AND av.starts_at < v_assignment.ends_at
              AND (
                  av.recurrence_until IS NULL
                  OR av.recurrence_until >= (v_assignment.arrival_at AT TIME ZONE av.timezone)::date
              )
        ) THEN
            RAISE EXCEPTION 'Existe una indisponibilidad recurrente pendiente de evaluación';
        END IF;

        UPDATE public.assignments
        SET
            status = v_status,
            confirmed_at = CASE WHEN v_response.accepted THEN now() ELSE NULL END,
            responded_at = now(),
            updated_at = now()
        WHERE id = v_assignment.id;

        IF NOT v_response.accepted THEN
            UPDATE public.notification_jobs
            SET status = 'cancelled', updated_at = now()
            WHERE assignment_id = v_assignment.id
              AND job_type = 'service_reminder'
              AND status IN ('pending', 'failed');
        END IF;

        UPDATE public.replacement_requests
        SET
            status = CASE WHEN v_response.accepted THEN 'completed' ELSE 'rejected' END,
            updated_at = now(),
            resolved_at = now()
        WHERE replacement_assignment_id = v_assignment.id
          AND status = 'approved';

        -- Notificar sin duplicados a admin, líder de ministerio y líder(es) de la subárea
        INSERT INTO public.notifications (
            organization_id, user_id, ministry_id, event_id, assignment_id,
            type, title, message, action_url, deduplication_key
        )
        SELECT DISTINCT
            v_revision.organization_id,
            p.user_id,
            v_assignment.ministry_id,
            v_assignment.event_id,
            v_assignment.id,
            CASE WHEN v_response.accepted THEN 'assignment_confirmed' ELSE 'assignment_rejected' END,
            CASE WHEN v_response.accepted THEN 'Turno confirmado' ELSE 'Turno rechazado' END,
            CASE WHEN v_response.accepted
                THEN 'Un servidor confirmó su turno.'
                ELSE 'Un servidor rechazó su turno. Debes cubrir la vacante.'
            END,
            '/planificacion/' || v_assignment.event_id::text,
            'response:' || v_assignment.id::text || ':' || v_assignment.version::text || ':' || v_status
        FROM public.permission_assignments p
        JOIN public.organization_memberships om
          ON om.organization_id = p.organization_id
         AND om.user_id = p.user_id
         AND om.status = 'active'
        WHERE p.organization_id = v_revision.organization_id
          AND (
              p.permission = 'organization_admin'
              OR (
                  p.permission = 'ministry_leader'
                  AND p.ministry_id = v_assignment.ministry_id
                  AND EXISTS (
                      SELECT 1 FROM public.ministry_memberships mm
                      WHERE mm.ministry_id = p.ministry_id
                        AND mm.user_id = p.user_id
                        AND mm.status = 'active'
                  )
              )
              OR (
                  v_revision.area_id IS NOT NULL
                  AND p.permission = 'area_leader'
                  AND p.ministry_id = v_assignment.ministry_id
                  AND p.area_id = v_revision.area_id
                  AND EXISTS (
                      SELECT 1 FROM public.ministry_memberships mm
                      WHERE mm.ministry_id = p.ministry_id
                        AND mm.user_id = p.user_id
                        AND mm.status = 'active'
                  )
              )
          )
        ON CONFLICT DO NOTHING;

        IF NOT v_response.accepted THEN
            INSERT INTO public.notification_jobs (
                organization_id, user_id, assignment_id, notification_id, channel,
                job_type, subject, payload, scheduled_at, deduplication_key
            )
            SELECT
                n.organization_id, n.user_id, v_assignment.id, n.id, 'email',
                'assignment_rejected', 'Viña Connect: turno rechazado, vacante por cubrir',
                jsonb_build_object(
                    'recipient_name', leader.full_name,
                    'server_name', server_profile.full_name,
                    'assignment_id', v_assignment.id,
                    'version', v_assignment.version,
                    'event_id', e.id,
                    'event_name', e.name,
                    'ministry_name', m.name,
                    'subarea_name', ma.name,
                    'team_name', t.name,
                    'role_name', sr.name,
                    'arrival_at', v_assignment.arrival_at,
                    'starts_at', v_assignment.starts_at,
                    'ends_at', v_assignment.ends_at,
                    'location', e.location,
                    'timezone', o.timezone,
                    'action_url', '/planificacion/' || e.id::text
                ),
                now(),
                'assignment-rejected-email:' || v_assignment.id::text || ':' || v_assignment.version::text || ':' || n.user_id::text
            FROM public.notifications n
            JOIN public.organizations o ON o.id = n.organization_id
            JOIN public.events e ON e.id = v_assignment.event_id
            JOIN public.ministries m ON m.id = v_assignment.ministry_id
            JOIN public.service_roles sr ON sr.id = v_assignment.service_role_id
            JOIN public.event_requirements er ON er.id = v_assignment.event_requirement_id
            LEFT JOIN public.ministry_areas ma ON ma.id = sr.area_id
            LEFT JOIN public.teams t ON t.id = er.team_id
            LEFT JOIN public.profiles leader ON leader.id = n.user_id
            LEFT JOIN public.profiles server_profile ON server_profile.id = v_assignment.user_id
            JOIN public.organization_memberships om
              ON om.organization_id = n.organization_id
             AND om.user_id = n.user_id
             AND om.status = 'active'
            WHERE n.organization_id = v_revision.organization_id
              AND n.assignment_id = v_assignment.id
              AND n.type = 'assignment_rejected'
              AND n.user_id <> v_assignment.user_id
              AND n.deduplication_key = 'response:' || v_assignment.id::text || ':' || v_assignment.version::text || ':rejected'
            ON CONFLICT (organization_id, deduplication_key) DO NOTHING;
        END IF;

        INSERT INTO public.audit_logs (
            organization_id, actor_user_id, ministry_id, action, entity_type, entity_id, old_values, new_values
        )
        VALUES (
            v_revision.organization_id, auth.uid(), v_assignment.ministry_id,
            'respond_assignment', 'assignment', v_assignment.id,
            jsonb_build_object('status', v_assignment.status),
            jsonb_build_object('status', v_status)
        );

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
    IF NOT EXISTS (
        SELECT 1
        FROM public.organization_memberships om
        WHERE om.organization_id = p_job.organization_id
          AND om.user_id = p_job.user_id
          AND om.status = 'active'
    ) THEN
        RETURN false;
    END IF;

    SELECT notification_preferences INTO v_preferences
    FROM public.profile_private
    WHERE user_id = p_job.user_id;

    v_preferences := COALESCE(v_preferences, '{}'::jsonb);

    IF p_job.channel = 'email' THEN
        IF COALESCE(v_preferences ->> 'email_enabled', 'true') = 'false' THEN
            RETURN false;
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM auth.users u
            WHERE u.id = p_job.user_id
              AND u.email IS NOT NULL
              AND u.email_confirmed_at IS NOT NULL
        ) THEN
            RETURN false;
        END IF;
    END IF;

    IF p_job.job_type = 'service_reminder' THEN
        IF COALESCE(v_preferences ->> 'reminders_enabled', 'true') = 'false' THEN
            RETURN false;
        END IF;

        IF NOT EXISTS (
            SELECT 1
            FROM public.assignments a
            JOIN public.planning_revisions r ON r.id = a.planning_revision_id
            JOIN public.events e ON e.id = a.event_id
            JOIN public.ministry_memberships mm ON mm.ministry_id = a.ministry_id AND mm.user_id = a.user_id
            JOIN public.ministries m ON m.id = a.ministry_id
            JOIN public.user_service_roles ur ON ur.service_role_id = a.service_role_id AND ur.user_id = a.user_id
            JOIN public.service_roles sr ON sr.id = a.service_role_id
            WHERE a.id = p_job.assignment_id
              AND a.user_id = p_job.user_id
              AND r.organization_id = p_job.organization_id
              AND r.status = 'published'
              AND e.status = 'scheduled'
              AND m.status = 'active'
              AND mm.status = 'active'
              AND ur.status = 'active'
              AND sr.status = 'active'
              AND a.status IN ('pending', 'confirmed')
              AND a.arrival_at > now()
              AND a.version::text = p_job.payload ->> 'version'
        ) THEN
            RETURN false;
        END IF;
    END IF;

    IF p_job.channel = 'email' AND (
        p_job.job_type = 'reconfirmation_required'
        OR (
            p_job.job_type = 'assignment_updated'
            AND (
                p_job.payload @> '{"requires_reconfirmation": true}'::jsonb
                OR p_job.payload @> '{"reconfirmation_required": true}'::jsonb
                OR p_job.payload @> '{"confirmation_reset": true}'::jsonb
            )
        )
    ) AND NOT EXISTS (
        SELECT 1 FROM public.assignments a
        WHERE a.id = p_job.assignment_id
          AND a.user_id = p_job.user_id
          AND a.status = 'pending'
          AND (NOT (p_job.payload ? 'version') OR a.version::text = p_job.payload ->> 'version')
    ) THEN
        RETURN false;
    END IF;

    IF p_job.job_type = 'assignment_updated' AND NOT EXISTS (
        SELECT 1
        FROM public.assignments a
        JOIN public.planning_revisions r ON r.id = a.planning_revision_id
        JOIN public.events e ON e.id = a.event_id
        WHERE a.id = p_job.assignment_id
          AND a.user_id = p_job.user_id
          AND r.organization_id = p_job.organization_id
          AND r.status = 'published'
          AND e.status = 'scheduled'
          AND a.status IN ('pending', 'confirmed')
          AND a.arrival_at > now()
          AND a.version::text = p_job.payload ->> 'version'
    ) THEN
        RETURN false;
    END IF;

    IF p_job.job_type IN (
        'service_reminder', 'assignment_updated', 'new_assignment',
        'reconfirmation_required', 'replacement_assigned'
    ) THEN
        IF p_job.assignment_id IS NULL THEN
            RETURN false;
        END IF;

        IF NOT EXISTS (
            SELECT 1
            FROM public.assignments a
            JOIN public.event_requirements er
              ON er.id = a.event_requirement_id
             AND er.ministry_id = a.ministry_id
             AND er.planning_revision_id = a.planning_revision_id
            JOIN public.planning_revisions r ON r.id = a.planning_revision_id
            JOIN public.events e ON e.id = a.event_id
            JOIN public.ministries m ON m.id = a.ministry_id
            JOIN public.ministry_memberships mm ON mm.ministry_id = a.ministry_id AND mm.user_id = a.user_id
            JOIN public.user_service_roles ur ON ur.service_role_id = a.service_role_id AND ur.user_id = a.user_id AND ur.ministry_id = a.ministry_id
            JOIN public.service_roles sr ON sr.id = a.service_role_id AND sr.ministry_id = a.ministry_id
            WHERE a.id = p_job.assignment_id
              AND a.user_id = p_job.user_id
              AND r.organization_id = p_job.organization_id
              AND e.organization_id = p_job.organization_id
              AND m.organization_id = p_job.organization_id
              AND r.status = 'published'
              AND e.status = 'scheduled'
              AND m.status = 'active'
              AND mm.status = 'active'
              AND ur.status = 'active'
              AND sr.status = 'active'
              AND a.status IN ('pending', 'confirmed')
              AND a.arrival_at > now()
              AND (
                  er.team_id IS NULL
                  OR EXISTS (
                      SELECT 1
                      FROM public.team_memberships tm
                      JOIN public.teams t ON t.id = tm.team_id
                      WHERE tm.team_id = er.team_id
                        AND tm.user_id = a.user_id
                        AND tm.ministry_id = a.ministry_id
                        AND t.ministry_id = a.ministry_id
                        AND tm.status = 'active'
                        AND t.status = 'active'
                  )
              )
        ) THEN
            RETURN false;
        END IF;
    END IF;

    -- Autorizar notificaciones de líder (incluye area_leader para la subárea correspondiente)
    IF p_job.job_type IN ('replacement_requested', 'assignment_rejected') THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.assignments a
            JOIN public.planning_revisions r ON r.id = a.planning_revision_id
            JOIN public.events e ON e.id = a.event_id
            JOIN public.ministries m ON m.id = a.ministry_id
            JOIN public.permission_assignments pa
              ON pa.organization_id = r.organization_id
             AND pa.user_id = p_job.user_id
            WHERE a.id = p_job.assignment_id
              AND r.organization_id = p_job.organization_id
              AND e.organization_id = p_job.organization_id
              AND m.organization_id = p_job.organization_id
              AND r.status = 'published'
              AND e.status = 'scheduled'
              AND e.starts_at > now()
              AND m.status = 'active'
              AND (
                  pa.permission = 'organization_admin'
                  OR (
                      pa.permission = 'ministry_leader'
                      AND pa.ministry_id = a.ministry_id
                      AND EXISTS (
                          SELECT 1 FROM public.ministry_memberships mm
                          WHERE mm.ministry_id = a.ministry_id
                            AND mm.user_id = p_job.user_id
                            AND mm.organization_id = p_job.organization_id
                            AND mm.status = 'active'
                      )
                  )
                  OR (
                      r.area_id IS NOT NULL
                      AND pa.permission = 'area_leader'
                      AND pa.ministry_id = a.ministry_id
                      AND pa.area_id = r.area_id
                      AND EXISTS (
                          SELECT 1 FROM public.ministry_memberships mm
                          WHERE mm.ministry_id = a.ministry_id
                            AND mm.user_id = p_job.user_id
                            AND mm.organization_id = p_job.organization_id
                            AND mm.status = 'active'
                      )
                  )
              )
        ) THEN
            RETURN false;
        END IF;
    END IF;

    IF p_job.job_type = 'replacement_requested' THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.replacement_requests rr
            JOIN public.assignments a ON a.id = rr.assignment_id
            WHERE rr.id::text = p_job.payload ->> 'replacement_request_id'
              AND rr.assignment_id = p_job.assignment_id
              AND rr.status = 'pending'
              AND a.status = 'replacement_requested'
        ) THEN
            RETURN false;
        END IF;
    END IF;

    IF p_job.job_type = 'assignment_rejected' THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.assignments a
            WHERE a.id = p_job.assignment_id
              AND a.status = 'rejected'
              AND a.version::text = p_job.payload ->> 'version'
              AND NOT EXISTS (
                  SELECT 1 FROM public.assignments replacement
                  WHERE replacement.event_requirement_id = a.event_requirement_id
                    AND replacement.slot_number = a.slot_number
                    AND replacement.id <> a.id
                    AND replacement.status IN ('pending', 'confirmed', 'replacement_requested')
              )
        ) THEN
            RETURN false;
        END IF;
    END IF;

    IF p_job.job_type = 'planning_published' THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.publication_batches pb
            JOIN public.planning_revisions r
              ON r.publication_batch_id = pb.id
             AND r.ministry_id = pb.ministry_id
             AND r.organization_id = pb.organization_id
            JOIN public.events e ON e.id = r.event_id AND e.organization_id = pb.organization_id
            JOIN public.ministries m ON m.id = pb.ministry_id AND m.organization_id = pb.organization_id
            WHERE pb.id = p_job.publication_batch_id
              AND pb.organization_id = p_job.organization_id
              AND pb.status = 'published'
              AND r.status = 'published'
              AND e.status = 'scheduled'
              AND e.starts_at > now()
              AND m.status = 'active'
        ) THEN
            RETURN false;
        END IF;
    END IF;

    IF p_job.job_type = 'replacement_assigned' THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.replacement_requests rr
            JOIN public.assignments a ON a.id = rr.replacement_assignment_id
            WHERE a.id = p_job.assignment_id
              AND a.user_id = p_job.user_id
              AND a.status = 'pending'
              AND rr.status = 'approved'
        ) THEN
            RETURN false;
        END IF;
    END IF;

    IF p_job.job_type = 'replacement_approved' THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.replacement_requests rr
            JOIN public.assignments original ON original.id = rr.assignment_id
            JOIN public.assignments nuevo ON nuevo.id = rr.replacement_assignment_id
            JOIN public.planning_revisions r ON r.id = nuevo.planning_revision_id
            JOIN public.events e ON e.id = nuevo.event_id
            WHERE original.id = p_job.assignment_id
              AND original.user_id = p_job.user_id
              AND r.organization_id = p_job.organization_id
              AND e.organization_id = p_job.organization_id
              AND rr.status IN ('approved', 'completed')
              AND nuevo.status IN ('pending', 'confirmed', 'replacement_requested')
              AND r.status = 'published'
              AND e.status = 'scheduled'
              AND e.starts_at > now()
        ) THEN
            RETURN false;
        END IF;
    END IF;

    IF p_job.job_type = 'replacement_rejected' THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.replacement_requests rr
            JOIN public.assignments a ON a.id = rr.assignment_id
            JOIN public.planning_revisions r ON r.id = a.planning_revision_id
            JOIN public.events e ON e.id = a.event_id
            WHERE rr.id::text = p_job.payload ->> 'replacement_request_id'
              AND rr.assignment_id = p_job.assignment_id
              AND rr.status = 'rejected'
              AND a.user_id = p_job.user_id
              AND a.status = 'confirmed'
              AND a.version::text = p_job.payload ->> 'version'
              AND r.organization_id = p_job.organization_id
              AND e.organization_id = p_job.organization_id
              AND r.status = 'published'
              AND e.status = 'scheduled'
              AND e.starts_at > now()
        ) THEN
            RETURN false;
        END IF;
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
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
        RAISE EXCEPTION 'Límite de procesamiento no válido';
    END IF;

    UPDATE public.notification_jobs j
    SET
        status = 'failed',
        claim_token = NULL,
        processing_started_at = NULL,
        last_error = 'Número máximo de intentos alcanzado',
        updated_at = now()
    WHERE j.channel = 'email'
      AND j.attempts >= j.max_attempts
      AND (
          j.status = 'pending'
          OR (j.status = 'processing' AND j.processing_started_at < now() - interval '10 minutes')
      );

    FOR v_job IN
        SELECT j.*
        FROM public.notification_jobs j
        WHERE j.channel = 'email'
          AND j.scheduled_at <= now()
          AND j.attempts < j.max_attempts
          AND (
              j.status = 'pending'
              OR (j.status = 'processing' AND j.processing_started_at < now() - interval '10 minutes')
          )
        ORDER BY j.scheduled_at, j.id
        LIMIT p_limit
        FOR UPDATE SKIP LOCKED
    LOOP
        IF NOT vc_private.can_deliver_job(v_job) THEN
            UPDATE public.notification_jobs j
            SET status = 'cancelled', claim_token = NULL, processing_started_at = NULL, updated_at = now()
            WHERE j.id = v_job.id;
            CONTINUE;
        END IF;

        SELECT u.email INTO v_email
        FROM auth.users u
        WHERE u.id = v_job.user_id
          AND u.email_confirmed_at IS NOT NULL;

        v_token := gen_random_uuid();

        UPDATE public.notification_jobs j
        SET
            status = 'processing',
            attempts = j.attempts + 1,
            claim_token = v_token,
            processing_started_at = now(),
            updated_at = now()
        WHERE j.id = v_job.id;

        v_payload := v_job.payload;

        IF v_job.notification_id IS NOT NULL THEN
            SELECT v_payload || jsonb_build_object(
                'title', n.title,
                'message', n.message,
                'action_url', n.action_url
            )
            INTO v_payload
            FROM public.notifications n
            WHERE n.id = v_job.notification_id
              AND n.organization_id = v_job.organization_id
              AND n.user_id = v_job.user_id;
        END IF;

        IF v_job.job_type = 'service_reminder' THEN
            SELECT v_payload || jsonb_build_object(
                'event_name', e.name,
                'ministry_name', m.name,
                'role_name', sr.name,
                'location', e.location,
                'arrival_at', a.arrival_at,
                'starts_at', a.starts_at,
                'ends_at', a.ends_at,
                'timezone', o.timezone
            )
            INTO v_payload
            FROM public.assignments a
            JOIN public.events e ON e.id = a.event_id
            JOIN public.ministries m ON m.id = a.ministry_id
            JOIN public.service_roles sr ON sr.id = a.service_role_id
            JOIN public.organizations o ON o.id = v_job.organization_id
            WHERE a.id = v_job.assignment_id;
        END IF;

        v_payload := COALESCE(v_payload, v_job.payload, '{}'::jsonb);

        v_payload := v_payload || jsonb_strip_nulls(jsonb_build_object(
            'recipient_name', (
                SELECT NULLIF(trim(pr.full_name), '')
                FROM public.profiles pr
                WHERE pr.id = v_job.user_id
            )
        ));

        IF v_job.assignment_id IS NOT NULL AND v_job.job_type IN (
            'new_assignment', 'assignment_updated', 'reconfirmation_required',
            'service_reminder', 'replacement_requested', 'replacement_approved',
            'replacement_rejected', 'replacement_assigned', 'assignment_rejected',
            'assignment_cancelled'
        ) THEN
            v_payload := v_payload || COALESCE((
                SELECT jsonb_strip_nulls(jsonb_build_object(
                    'assignment_id', a.id,
                    'event_id', e.id,
                    'event_name', e.name,
                    'ministry_name', m.name,
                    'subarea_name', COALESCE(area_role.name, area_team.name),
                    'team_name', t.name,
                    'role_name', sr.name,
                    'arrival_at', a.arrival_at,
                    'starts_at', a.starts_at,
                    'ends_at', a.ends_at,
                    'location', e.location,
                    'timezone', o.timezone
                ))
                FROM public.assignments a
                JOIN public.planning_revisions r ON r.id = a.planning_revision_id
                JOIN public.events e ON e.id = a.event_id AND e.organization_id = v_job.organization_id
                JOIN public.organizations o ON o.id = e.organization_id
                JOIN public.ministries m ON m.id = a.ministry_id AND m.organization_id = v_job.organization_id
                JOIN public.service_roles sr ON sr.id = a.service_role_id AND sr.ministry_id = m.id
                JOIN public.event_requirements er
                  ON er.id = a.event_requirement_id
                 AND er.ministry_id = m.id
                 AND er.planning_revision_id = a.planning_revision_id
                LEFT JOIN public.teams t ON t.id = er.team_id AND t.ministry_id = m.id
                LEFT JOIN public.ministry_areas area_role ON area_role.id = sr.area_id AND area_role.ministry_id = m.id
                LEFT JOIN public.ministry_areas area_team ON area_team.id = t.area_id AND area_team.ministry_id = m.id
                WHERE a.id = v_job.assignment_id
                  AND (
                      a.user_id = v_job.user_id
                      OR (
                          v_job.job_type IN ('replacement_requested', 'assignment_rejected')
                          AND EXISTS (
                              SELECT 1
                              FROM public.permission_assignments pa
                              WHERE pa.organization_id = v_job.organization_id
                                AND pa.user_id = v_job.user_id
                                AND (
                                    pa.permission = 'organization_admin'
                                    OR (pa.permission = 'ministry_leader' AND pa.ministry_id = a.ministry_id)
                                    OR (
                                        r.area_id IS NOT NULL
                                        AND pa.permission = 'area_leader'
                                        AND pa.ministry_id = a.ministry_id
                                        AND pa.area_id = r.area_id
                                    )
                                )
                          )
                      )
                  )
            ), '{}'::jsonb);
        END IF;

        IF v_job.job_type = 'planning_published' AND v_job.publication_batch_id IS NOT NULL THEN
            v_payload := v_payload || COALESCE((
                SELECT jsonb_strip_nulls(jsonb_build_object(
                    'ministry_name', m.name,
                    'period_start', pb.period_start,
                    'period_end', pb.period_end,
                    'timezone', o.timezone
                ))
                FROM public.publication_batches pb
                JOIN public.ministries m ON m.id = pb.ministry_id AND m.organization_id = pb.organization_id
                JOIN public.organizations o ON o.id = pb.organization_id
                WHERE pb.id = v_job.publication_batch_id
                  AND pb.organization_id = v_job.organization_id
            ), '{}'::jsonb);
        END IF;

        job_id := v_job.id;
        claim_token := v_token;
        recipient_email := v_email;
        subject := v_job.subject;
        job_type := v_job.job_type;
        payload := COALESCE(v_payload, v_job.payload);
        idempotency_key := 'vina-connect/' || v_job.id::text;
        attempt_number := v_job.attempts + 1;
        RETURN NEXT;
    END LOOP;
END;
$function$;

-- ============================================================================
-- 10. POLÍTICAS RLS ACTUALIZADAS PARA LIDERAZGO DE SUBÁREA
-- ============================================================================

DROP POLICY IF EXISTS vc_ministry_area_memberships_read ON public.ministry_area_memberships;
CREATE POLICY vc_ministry_area_memberships_read
    ON public.ministry_area_memberships
    FOR SELECT
    TO authenticated
    USING (
        vc_private.in_ministry_org(ministry_id)
        AND (
            user_id = auth.uid()
            OR vc_private.can_manage_ministry(ministry_id)
            OR vc_private.is_area_leader(area_id)
        )
    );

DROP POLICY IF EXISTS vc_planning_revisions_read ON public.planning_revisions;
CREATE POLICY vc_planning_revisions_read
    ON public.planning_revisions
    FOR SELECT
    TO authenticated
    USING (
        vc_private.can_manage_ministry(ministry_id)
        OR vc_private.is_published_revision(id)
        OR (area_id IS NOT NULL AND vc_private.is_area_leader(area_id))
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
        OR (EXISTS (
            SELECT 1 FROM public.planning_revisions r
            WHERE r.id = event_requirements.planning_revision_id
              AND r.area_id IS NOT NULL
              AND vc_private.is_area_leader(r.area_id)
        ))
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
        OR (EXISTS (
            SELECT 1 FROM public.planning_revisions r
            WHERE r.id = assignments.planning_revision_id
              AND r.area_id IS NOT NULL
              AND vc_private.is_area_leader(r.area_id)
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
            OR vc_private.can_manage_any_area(ministry_id)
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
            OR (EXISTS (
                SELECT 1 FROM public.service_roles sr
                WHERE sr.id = user_service_roles.service_role_id
                  AND sr.area_id IS NOT NULL
                  AND vc_private.is_area_leader(sr.area_id)
            ))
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
            OR (EXISTS (
                SELECT 1 FROM public.teams t
                WHERE t.id = team_memberships.team_id
                  AND t.area_id IS NOT NULL
                  AND vc_private.is_area_leader(t.area_id)
            ))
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
        JOIN public.planning_revisions r ON r.id = a.planning_revision_id
        WHERE a.id = replacement_requests.assignment_id
          AND (
              vc_private.can_manage_ministry_scope(a.ministry_id, r.area_id)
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
    USING (
        vc_private.can_manage_ministry(ministry_id)
        OR (EXISTS (
            SELECT 1 FROM public.planning_revisions pr
            WHERE pr.publication_batch_id = publication_batches.id
              AND pr.area_id IS NOT NULL
              AND vc_private.is_area_leader(pr.area_id)
        ))
    );

-- ============================================================================
-- 11. VALIDACIONES POST-MIGRACIÓN, PRESERVACIÓN Y RESUMEN ANTES / DESPUÉS
-- ============================================================================

DO $postcheck$
DECLARE
    v_missing_reqs bigint;
    v_missing_asgns bigint;
    v_mixed_after bigint;
    v_req_before bigint;
    v_req_after bigint;
    v_asgn_before bigint;
    v_asgn_after bigint;
    v_notif_before bigint;
    v_notif_after bigint;
    v_jobs_before bigint;
    v_jobs_after bigint;
    v_batches_before bigint;
    v_batches_after bigint;
    v_perm_before bigint;
    v_perm_after bigint;
BEGIN
    SELECT value_int INTO v_req_before FROM tmp_vc148_before WHERE metric = 'requirements_total';
    SELECT value_int INTO v_asgn_before FROM tmp_vc148_before WHERE metric = 'assignments_total';
    SELECT value_int INTO v_notif_before FROM tmp_vc148_before WHERE metric = 'notifications_total';
    SELECT value_int INTO v_jobs_before FROM tmp_vc148_before WHERE metric = 'notification_jobs_total';
    SELECT value_int INTO v_batches_before FROM tmp_vc148_before WHERE metric = 'publication_batches_total';
    SELECT value_int INTO v_perm_before FROM tmp_vc148_before WHERE metric = 'permission_assignments_total';

    SELECT COUNT(*) INTO v_req_after FROM public.event_requirements;
    SELECT COUNT(*) INTO v_asgn_after FROM public.assignments;
    SELECT COUNT(*) INTO v_notif_after FROM public.notifications;
    SELECT COUNT(*) INTO v_jobs_after FROM public.notification_jobs;
    SELECT COUNT(*) INTO v_batches_after FROM public.publication_batches;
    SELECT COUNT(*) INTO v_perm_after FROM public.permission_assignments;

    IF v_req_before <> v_req_after THEN
        RAISE EXCEPTION 'POST-CHECK FALLÓ: event_requirements cambió (% -> %).', v_req_before, v_req_after;
    END IF;

    IF v_asgn_before <> v_asgn_after THEN
        RAISE EXCEPTION 'POST-CHECK FALLÓ: assignments cambió (% -> %).', v_asgn_before, v_asgn_after;
    END IF;

    SELECT COUNT(*) INTO v_missing_reqs
    FROM tmp_vc148_req_ids b
    LEFT JOIN public.event_requirements er ON er.id = b.id
    WHERE er.id IS NULL;

    IF v_missing_reqs > 0 THEN
        RAISE EXCEPTION 'POST-CHECK FALLÓ: se perdieron % IDs de event_requirements.', v_missing_reqs;
    END IF;

    SELECT COUNT(*) INTO v_missing_asgns
    FROM tmp_vc148_asgn_ids b
    LEFT JOIN public.assignments a
      ON a.id = b.id
     AND a.logical_assignment_id = b.logical_assignment_id
     AND a.event_requirement_id = b.event_requirement_id
     AND a.user_id = b.user_id
     AND a.slot_number = b.slot_number
     AND a.arrival_at = b.arrival_at
     AND a.starts_at = b.starts_at
     AND a.ends_at = b.ends_at
     AND a.status = b.status
     AND a.version = b.version
    WHERE a.id IS NULL;

    IF v_missing_asgns > 0 THEN
        RAISE EXCEPTION 'POST-CHECK FALLÓ: se alteraron % registros de assignments.', v_missing_asgns;
    END IF;

    SELECT COUNT(*) INTO v_mixed_after
    FROM (
        SELECT er.planning_revision_id
        FROM public.event_requirements er
        JOIN public.service_roles sr ON sr.id = er.service_role_id
        JOIN public.planning_revisions r ON r.id = er.planning_revision_id
        WHERE sr.area_id IS DISTINCT FROM r.area_id
    ) m;

    IF v_mixed_after > 0 THEN
        RAISE EXCEPTION 'POST-CHECK FALLÓ: quedan % requerimientos cuya subárea no coincide con su revisión.', v_mixed_after;
    END IF;

    IF v_notif_before <> v_notif_after OR v_jobs_before <> v_jobs_after OR v_batches_before <> v_batches_after THEN
        RAISE EXCEPTION 'POST-CHECK FALLÓ: la migración no debía crear notificaciones, correos ni publicaciones.';
    END IF;

    IF v_perm_before <> v_perm_after THEN
        RAISE EXCEPTION 'POST-CHECK FALLÓ: la migración no debía crear ni eliminar permisos automáticamente.';
    END IF;
END $postcheck$;

SELECT
    b.metric,
    b.value_int AS before_value,
    a.value_int AS after_value
FROM tmp_vc148_before b
JOIN (
    VALUES
        ('requirements_total', (SELECT COUNT(*)::bigint FROM public.event_requirements)),
        ('requirements_with_area', (
            SELECT COUNT(*)::bigint FROM public.event_requirements er
            JOIN public.service_roles sr ON sr.id = er.service_role_id
            WHERE sr.area_id IS NOT NULL
        )),
        ('requirements_without_area', (
            SELECT COUNT(*)::bigint FROM public.event_requirements er
            JOIN public.service_roles sr ON sr.id = er.service_role_id
            WHERE sr.area_id IS NULL
        )),
        ('assignments_total', (SELECT COUNT(*)::bigint FROM public.assignments)),
        ('revisions_total', (SELECT COUNT(*)::bigint FROM public.planning_revisions)),
        ('revisions_draft', (SELECT COUNT(*)::bigint FROM public.planning_revisions WHERE status = 'draft')),
        ('revisions_published', (SELECT COUNT(*)::bigint FROM public.planning_revisions WHERE status = 'published')),
        ('revisions_cancelled', (SELECT COUNT(*)::bigint FROM public.planning_revisions WHERE status = 'cancelled')),
        ('revisions_superseded', (SELECT COUNT(*)::bigint FROM public.planning_revisions WHERE status = 'superseded')),
        ('revisions_mixed_areas', (
            SELECT COUNT(*)::bigint FROM (
                SELECT er.planning_revision_id
                FROM public.event_requirements er
                JOIN public.service_roles sr ON sr.id = er.service_role_id
                GROUP BY er.planning_revision_id
                HAVING COUNT(DISTINCT COALESCE(sr.area_id, '00000000-0000-0000-0000-000000000000'::uuid)) > 1
            ) m
        )),
        ('notifications_total', (SELECT COUNT(*)::bigint FROM public.notifications)),
        ('notification_jobs_total', (SELECT COUNT(*)::bigint FROM public.notification_jobs)),
        ('publication_batches_total', (SELECT COUNT(*)::bigint FROM public.publication_batches)),
        ('permission_assignments_total', (SELECT COUNT(*)::bigint FROM public.permission_assignments))
) AS a(metric, value_int)
  ON a.metric = b.metric
ORDER BY b.metric;

ROLLBACK;
