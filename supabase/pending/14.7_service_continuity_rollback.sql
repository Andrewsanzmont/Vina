-- ============================================================================
-- VIÑA CONNECT — 14.7 REVERSIÓN DE CONTINUIDAD DE SERVICIO (ROLLBACK MANUAL)
-- ============================================================================
-- PROPÓSITO:
--   Restaurar íntegramente las definiciones SQL originales de producción
--   (exportadas antes de aplicar 14.7_service_continuity_rule.sql) y retirar
--   las dos funciones privadas incorporadas por 14.7.
--
-- SEGURIDAD:
--   * No modifica tablas, horarios ni asignaciones.
--   * Termina en ROLLBACK; por defecto para revisión previa.
--   * Cambiar la última línea a COMMIT; únicamente si se desea revertir 14.7.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. RESTAURAR vc_private.validate_assignment (8 parámetros originales)
-- ============================================================================

CREATE OR REPLACE FUNCTION vc_private.validate_assignment(p_organization_id uuid, p_ministry_id uuid, p_event_id uuid, p_role_id uuid, p_user_id uuid, p_arrival_at timestamp with time zone, p_ends_at timestamp with time zone, p_ignore_assignment_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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


    -- Función habilitada

    IF NOT EXISTS (
        SELECT 1
        FROM public.user_service_roles ur
        JOIN public.service_roles sr
          ON sr.id = ur.service_role_id
        WHERE ur.service_role_id = p_role_id
          AND ur.ministry_id = p_ministry_id
          AND ur.user_id = p_user_id
          AND ur.status = 'active'
          AND sr.status = 'active'
    ) THEN
        RAISE EXCEPTION
            'El servidor no está habilitado para esta función';
    END IF;


    -- Indisponibilidad registrada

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


    -- Conflictos entre ministerios

    IF EXISTS (
        SELECT 1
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

          -- El borrador sustituirá la versión publicada
          -- del mismo evento y ministerio

          AND NOT (
              r.status = 'published'
              AND a.event_id = p_event_id
              AND a.ministry_id = p_ministry_id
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

    ) THEN
        RAISE EXCEPTION
            'Conflicto: el servidor tiene otro turno incompatible en este horario';
    END IF;

END;
$function$;


-- ============================================================================
-- 2. RESTAURAR public.vc_get_available_servers
-- ============================================================================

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

    -- Obtener requerimiento

    SELECT * INTO v_req
    FROM public.event_requirements
    WHERE id = p_requirement_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Requerimiento no encontrado';
    END IF;


    -- Comprobar permisos

    IF NOT (

        vc_private.can_manage_ministry(
            v_req.ministry_id
        )

        OR (

            v_req.team_id IS NOT NULL

            AND vc_private.is_team_leader(
                v_req.team_id
            )

        )

    ) THEN

        RAISE EXCEPTION 'Permisos insuficientes';

    END IF;


    -- Validar cupo

    IF p_slot_number IS NULL
       OR p_slot_number NOT BETWEEN 1
                               AND v_req.required_count THEN

        RAISE EXCEPTION 'Cupo no válido';

    END IF;


    SELECT * INTO v_revision
    FROM public.planning_revisions
    WHERE id = v_req.planning_revision_id;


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

        RAISE EXCEPTION
            'La planificación debe ser un borrador vigente';

    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.ministries m
        WHERE m.id = v_req.ministry_id
          AND m.status = 'active'
    ) THEN
        RAISE EXCEPTION 'Ministerio archivado';
    END IF;


    -- Obtener horarios reales del servicio

    v_start := COALESCE(
        v_req.starts_at,
        v_event.starts_at
    );

    v_end := GREATEST(
        COALESCE(
            v_req.ends_at,
            v_event.ends_at
        ),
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


    -- Identificar asignación actual del cupo

    SELECT a.id INTO v_ignore_id
    FROM public.assignments a
    WHERE a.event_requirement_id =
          p_requirement_id
      AND a.slot_number = p_slot_number
      AND a.status IN (
          'pending',
          'confirmed',
          'replacement_requested'
      );


    -- ======================================
    -- EVALUAR SERVIDORES CANDIDATOS
    -- ======================================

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
         AND om.organization_id =
             mm.organization_id

        WHERE ur.service_role_id =
              v_req.service_role_id

          AND ur.ministry_id =
              v_req.ministry_id

          AND om.organization_id =
              v_revision.organization_id

          AND ur.status = 'active'
          AND mm.status = 'active'
          AND om.status = 'active'

          -- Validar equipo cuando corresponda

          AND (

              v_req.team_id IS NULL

              OR EXISTS (
                  SELECT 1
                  FROM public.team_memberships tm

                  JOIN public.teams t
                    ON t.id = tm.team_id

                  WHERE tm.team_id = v_req.team_id
                    AND tm.user_id = p.id
                    AND tm.status = 'active'
                    AND t.status = 'active'
              )

          )

          -- Evitar repetir al mismo servidor
          -- en otro cupo del requerimiento

          AND NOT EXISTS (
              SELECT 1
              FROM public.assignments a
              WHERE a.event_requirement_id =
                    p_requirement_id
                AND a.user_id = p.id
                AND a.slot_number <> p_slot_number
                AND a.status IN (
                    'pending',
                    'confirmed',
                    'replacement_requested'
                )
          )

        ORDER BY candidate_name, candidate_id

    LOOP

        BEGIN

            -- Reutilizar el motor de conflictos

            PERFORM vc_private.validate_assignment(
                v_revision.organization_id,
                v_req.ministry_id,
                v_req.event_id,
                v_req.service_role_id,
                v_candidate.candidate_id,
                v_arrival,
                v_end,
                v_ignore_id
            );


            -- Incluir solamente servidores disponibles

            user_id :=
                v_candidate.candidate_id;

            full_name :=
                v_candidate.candidate_name;

            avatar_url :=
                v_candidate.candidate_avatar;

            RETURN NEXT;

        EXCEPTION

            WHEN raise_exception THEN

                -- Excluir candidatos con conflictos
                -- sin revelar información privada

                CONTINUE;

        END;

    END LOOP;

END;
$function$;


-- ============================================================================
-- 3. RESTAURAR public.vc_assign_server
-- ============================================================================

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

    IF NOT (
        vc_private.can_manage_ministry(v_req.ministry_id)
        OR (
            v_req.team_id IS NOT NULL
            AND vc_private.is_team_leader(v_req.team_id)
        )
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
        vc_private.can_manage_ministry(v_req.ministry_id)
        OR (
            v_req.team_id IS NOT NULL
            AND vc_private.is_team_leader(v_req.team_id)
        )
    ) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    IF p_user_id IS NULL THEN
        RAISE EXCEPTION 'Debes seleccionar un servidor';
    END IF;

    IF p_slot_number IS NULL
       OR p_slot_number NOT BETWEEN 1
                              AND v_req.required_count THEN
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


    -- Comprobar pertenencia al equipo, si corresponde

    IF v_req.team_id IS NOT NULL AND NOT EXISTS (
        SELECT 1
        FROM public.team_memberships tm
        JOIN public.teams t
          ON t.id = tm.team_id
        WHERE tm.team_id = v_req.team_id
          AND tm.user_id = p_user_id
          AND tm.status = 'active'
          AND t.status = 'active'
    ) THEN
        RAISE EXCEPTION
            'El servidor no pertenece al equipo seleccionado';
    END IF;


    -- Determinar horarios reales de servicio

    v_start := COALESCE(
        v_req.starts_at,
        v_event.starts_at
    );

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


    -- Bloqueo transaccional para evitar asignaciones
    -- simultáneas desde distintos ministerios

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(
            p_user_id::text,
            0
        )
    );


    -- Comprobar si el cupo ya tiene un servidor

    SELECT * INTO v_old
    FROM public.assignments
    WHERE event_requirement_id = p_requirement_id
      AND slot_number = p_slot_number
      AND status IN (
          'pending',
          'confirmed',
          'replacement_requested'
      )
    FOR UPDATE;


    -- Validar conflictos

    PERFORM vc_private.validate_assignment(
        v_revision.organization_id,
        v_req.ministry_id,
        v_req.event_id,
        v_req.service_role_id,
        p_user_id,
        v_arrival,
        v_end,
        v_old.id
    );


    -- Si no existen cambios, conservar la asignación

    IF v_old.id IS NOT NULL
       AND v_old.user_id = p_user_id
       AND v_old.arrival_at = v_arrival
       AND v_old.starts_at = v_start
       AND v_old.ends_at = v_end THEN

        RETURN v_old.id;

    END IF;


    -- Cambiar asignación existente en el borrador

    IF v_old.id IS NOT NULL THEN

        UPDATE public.assignments
        SET
            user_id = p_user_id,

            logical_assignment_id = CASE
                WHEN v_old.user_id = p_user_id
                    THEN v_old.logical_assignment_id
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

        -- Crear nueva asignación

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


-- ============================================================================
-- 4. RESTAURAR public.vc_publish_planning
-- ============================================================================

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

    -- Comprobar permisos

    IF NOT vc_private.can_manage_ministry(
        p_ministry_id
    ) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    SELECT m.organization_id, o.timezone
    INTO v_org, v_timezone
    FROM public.ministries m
    JOIN public.organizations o
      ON o.id = m.organization_id
    WHERE m.id = p_ministry_id
      AND m.status = 'active';

    IF v_org IS NULL THEN
        RAISE EXCEPTION 'Ministerio no disponible';
    END IF;


    -- Validar selección de planificaciones

    IF p_revision_ids IS NULL
       OR cardinality(p_revision_ids) = 0 THEN
        RAISE EXCEPTION
            'Selecciona al menos una planificación';
    END IF;

    IF (
        SELECT COUNT(*)
        FROM public.planning_revisions
        WHERE id = ANY(p_revision_ids)
          AND ministry_id = p_ministry_id
          AND organization_id = v_org
          AND status = 'draft'
    ) <> cardinality(p_revision_ids) THEN
        RAISE EXCEPTION
            'Existen planificaciones inválidas, duplicadas o ya publicadas';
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
        JOIN public.events e
          ON e.id = r.event_id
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
        RAISE EXCEPTION
            'Una planificación ya no está disponible';
    END IF;


    -- Identificar versiones publicadas anteriores

    SELECT COALESCE(
        array_agg(r.id),
        ARRAY[]::uuid[]
    )
    INTO v_old_ids
    FROM public.planning_revisions r
    WHERE r.ministry_id = p_ministry_id
      AND r.status = 'published'
      AND r.event_id IN (
          SELECT event_id
          FROM public.planning_revisions
          WHERE id = ANY(p_revision_ids)
      );


    -- Proteger solicitudes de reemplazo abiertas

    IF EXISTS (
        SELECT 1
        FROM public.replacement_requests rr
        JOIN public.assignments a
          ON a.id = rr.assignment_id
        WHERE a.planning_revision_id = ANY(v_old_ids)
          AND rr.status IN ('pending', 'approved')
    ) THEN
        RAISE EXCEPTION
            'Resuelve primero las solicitudes de reemplazo abiertas';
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
            pg_catalog.hashtextextended(
                v_user::text,
                0
            )
        );

    END LOOP;


    -- Conservar respuestas recientes de turnos
    -- que no fueron modificados en el borrador

    UPDATE public.assignments a
    SET
        status = prev.status,
        confirmed_at = prev.confirmed_at,
        responded_at = prev.responded_at,
        updated_at = now()
    FROM public.assignments prev
    WHERE a.planning_revision_id = ANY(p_revision_ids)
      AND prev.planning_revision_id = ANY(v_old_ids)
      AND a.logical_assignment_id =
          prev.logical_assignment_id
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
        JOIN public.service_roles sr
          ON sr.id = r.service_role_id
        LEFT JOIN public.teams t
          ON t.id = r.team_id
        WHERE r.planning_revision_id = ANY(p_revision_ids)
          AND (
              sr.status <> 'active'
              OR (
                  r.team_id IS NOT NULL
                  AND t.status <> 'active'
              )
          )
    ) THEN
        RAISE EXCEPTION
            'Existen funciones o equipos archivados';
    END IF;


    -- Revalidar todas las asignaciones vigentes

    FOR v_assignment IN
        SELECT *
        FROM public.assignments
        WHERE planning_revision_id = ANY(p_revision_ids)
          AND status IN (
              'pending',
              'confirmed',
              'replacement_requested'
          )
    LOOP

        -- Validar cupos

        IF NOT EXISTS (
            SELECT 1
            FROM public.event_requirements r
            WHERE r.id =
                v_assignment.event_requirement_id
              AND v_assignment.slot_number
                  BETWEEN 1 AND r.required_count
        ) THEN
            RAISE EXCEPTION 'Existe un cupo inválido';
        END IF;


        -- Validar pertenencia a equipos

        IF EXISTS (
            SELECT 1
            FROM public.event_requirements r
            WHERE r.id =
                v_assignment.event_requirement_id
              AND r.team_id IS NOT NULL
              AND NOT EXISTS (
                  SELECT 1
                  FROM public.team_memberships tm
                  WHERE tm.team_id = r.team_id
                    AND tm.user_id =
                        v_assignment.user_id
                    AND tm.status = 'active'
              )
        ) THEN
            RAISE EXCEPTION
                'Un servidor ya no pertenece al equipo';
        END IF;


        -- Comprobar disponibilidad y conflictos

        PERFORM vc_private.validate_assignment(
            v_org,
            v_assignment.ministry_id,
            v_assignment.event_id,
            v_assignment.service_role_id,
            v_assignment.user_id,
            v_assignment.arrival_at,
            v_assignment.ends_at,
            v_assignment.id
        );

    END LOOP;


    -- Determinar período de publicación

    SELECT
        MIN(
            (e.starts_at AT TIME ZONE v_timezone)::date
        ),
        MAX(
            (e.starts_at AT TIME ZONE v_timezone)::date
        )
    INTO v_period_start, v_period_end
    FROM public.planning_revisions r
    JOIN public.events e
      ON e.id = r.event_id
    WHERE r.id = ANY(p_revision_ids);


    -- Crear lote de publicación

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


    -- Archivar versiones publicadas anteriores

    UPDATE public.planning_revisions
    SET
        status = 'superseded',
        updated_at = now()
    WHERE id = ANY(v_old_ids);


    -- Publicar nuevas versiones

    UPDATE public.planning_revisions
    SET
        status = 'published',
        publication_batch_id = v_batch_id,
        published_by = auth.uid(),
        published_at = now(),
        updated_at = now()
    WHERE id = ANY(p_revision_ids);


    -- Actualizar asignaciones publicadas

    UPDATE public.assignments
    SET
        published_at = now(),
        updated_at = now()
    WHERE planning_revision_id = ANY(p_revision_ids);


    -- ==========================================
    -- 2. CONSERVAR RECORDATORIOS SIN CAMBIOS
    -- ==========================================

    UPDATE public.notification_jobs j
    SET
        assignment_id = a.id,
        payload = j.payload || jsonb_build_object(
            'assignment_id', a.id,
            'version', a.version
        ),
        updated_at = now()
    FROM public.assignments prev,
         public.assignments a
    WHERE j.assignment_id = prev.id
      AND j.job_type = 'service_reminder'
      AND j.status IN ('pending', 'failed')
      AND prev.planning_revision_id = ANY(v_old_ids)
      AND a.planning_revision_id = ANY(p_revision_ids)
      AND a.logical_assignment_id =
          prev.logical_assignment_id
      AND a.user_id = prev.user_id
      AND a.version = prev.version
      AND a.arrival_at = prev.arrival_at
      AND a.starts_at = prev.starts_at
      AND a.ends_at = prev.ends_at
      AND a.status IN ('pending', 'confirmed');


    -- Cancelar recordatorios de versiones sustituidas

    UPDATE public.notification_jobs
    SET
        status = 'cancelled',
        updated_at = now()
    WHERE job_type = 'service_reminder'
      AND status IN ('pending', 'failed')
      AND assignment_id IN (
          SELECT id
          FROM public.assignments
          WHERE planning_revision_id = ANY(v_old_ids)
      );


    -- ==========================================
    -- 3. GENERAR NOTIFICACIONES INTERNAS
    -- ==========================================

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
        jsonb_build_object(
            'publication_batch_id', v_batch_id,
            'period_start', v_period_start,
            'period_end', v_period_end
        ),
        'publication:' || v_batch_id::text

    FROM (
        SELECT user_id
        FROM public.assignments
        WHERE planning_revision_id = ANY(p_revision_ids)
          AND status IN (
              'pending',
              'confirmed',
              'replacement_requested'
          )

        UNION

        SELECT user_id
        FROM public.assignments
        WHERE planning_revision_id = ANY(v_old_ids)
          AND status IN (
              'pending',
              'confirmed',
              'replacement_requested'
          )
    ) recipients

    JOIN public.organization_memberships om
      ON om.user_id = recipients.user_id
     AND om.organization_id = v_org
     AND om.status = 'active'

    ON CONFLICT DO NOTHING;


    -- ==========================================
    -- 4. PREPARAR CORREOS DE PUBLICACIÓN
    -- ==========================================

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
        'publication-email:'
            || v_batch_id::text
            || ':' || n.user_id::text

    FROM public.notifications n
    WHERE n.organization_id = v_org
      AND n.deduplication_key =
          'publication:' || v_batch_id::text

    ON CONFLICT DO NOTHING;


    -- ==========================================
    -- 5. PROGRAMAR RECORDATORIOS DE 48 HORAS
    -- ==========================================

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
        'reminder:'
            || a.logical_assignment_id::text
            || ':' || a.version::text
            || ':' || c.channel

    FROM public.assignments a

    CROSS JOIN (
        VALUES ('email'), ('internal')
    ) AS c(channel)

    WHERE a.planning_revision_id = ANY(p_revision_ids)
      AND a.status IN ('pending', 'confirmed')
      AND a.arrival_at - interval '48 hours' > now()

    ON CONFLICT DO NOTHING;


    -- ==========================================
    -- 6. REGISTRAR HISTORIAL
    -- ==========================================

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
            'period_start', v_period_start,
            'period_end', v_period_end,
            'events_count',
                cardinality(p_revision_ids)
        )
    );

    RETURN v_batch_id;

END;
$function$;


-- ============================================================================
-- 5. RESTAURAR public.vc_request_replacement
-- ============================================================================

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

    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Debes iniciar sesión';
    END IF;

    SELECT * INTO v_assignment
    FROM public.assignments
    WHERE id = p_assignment_id
      AND user_id = auth.uid();

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Turno no encontrado o acceso no autorizado';
    END IF;


    -- Bloquear el evento

    PERFORM id
    FROM public.events
    WHERE id = v_assignment.event_id
    FOR UPDATE;


    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(
            auth.uid()::text,
            0
        )
    );


    -- Consultar nuevamente la asignación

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

    IF NOT vc_private.is_active_member(
        v_revision.organization_id
    ) THEN
        RAISE EXCEPTION 'Usuario no autorizado';
    END IF;

    IF v_revision.status <> 'published' THEN
        RAISE EXCEPTION 'El turno no está publicado';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.events
        WHERE id = v_assignment.event_id
          AND status = 'scheduled'
          AND starts_at > now()
    ) THEN
        RAISE EXCEPTION 'Evento no disponible';
    END IF;


    -- Evitar solicitudes duplicadas

    SELECT id INTO v_request_id
    FROM public.replacement_requests
    WHERE assignment_id = p_assignment_id
      AND status IN ('pending', 'approved');

    IF v_request_id IS NOT NULL THEN
        RETURN v_request_id;
    END IF;

    IF v_assignment.status <> 'confirmed' THEN
        RAISE EXCEPTION
            'Solo puedes solicitar reemplazo de turnos confirmados';
    END IF;


    -- Validar reemplazante propuesto

    IF p_proposed_user_id IS NOT NULL THEN

        IF p_proposed_user_id = auth.uid() THEN
            RAISE EXCEPTION
                'No puedes proponerte como reemplazante';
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
              AND ur.service_role_id =
                  v_assignment.service_role_id
              AND ur.ministry_id =
                  v_assignment.ministry_id
              AND om.organization_id =
                  v_revision.organization_id
              AND ur.status = 'active'
              AND mm.status = 'active'
              AND om.status = 'active'
              AND sr.status = 'active'
        ) THEN
            RAISE EXCEPTION
                'La persona propuesta no está habilitada';
        END IF;


        -- Validar equipo cuando corresponda

        IF EXISTS (
            SELECT 1
            FROM public.event_requirements r
            WHERE r.id =
                v_assignment.event_requirement_id
              AND r.team_id IS NOT NULL
              AND NOT EXISTS (
                  SELECT 1
                  FROM public.team_memberships tm
                  JOIN public.teams t
                    ON t.id = tm.team_id
                  WHERE tm.team_id = r.team_id
                    AND tm.user_id = p_proposed_user_id
                    AND tm.status = 'active'
                    AND t.status = 'active'
              )
        ) THEN
            RAISE EXCEPTION
                'La persona propuesta no pertenece al equipo';
        END IF;


        -- Comprobar disponibilidad y conflictos

        PERFORM vc_private.validate_assignment(
            v_revision.organization_id,
            v_assignment.ministry_id,
            v_assignment.event_id,
            v_assignment.service_role_id,
            p_proposed_user_id,
            v_assignment.arrival_at,
            v_assignment.ends_at,
            NULL
        );


        -- Comprobar también otros turnos publicados
        -- del mismo evento y ministerio

        IF EXISTS (
            SELECT 1
            FROM public.assignments a
            JOIN public.planning_revisions r
              ON r.id = a.planning_revision_id
            WHERE a.user_id = p_proposed_user_id
              AND a.event_id = v_assignment.event_id
              AND a.ministry_id =
                  v_assignment.ministry_id
              AND r.status = 'published'
              AND a.status IN (
                  'pending',
                  'confirmed',
                  'replacement_requested'
              )
              AND a.arrival_at < v_assignment.ends_at
              AND a.ends_at > v_assignment.arrival_at
              AND NOT EXISTS (
                  SELECT 1
                  FROM public.role_compatibility c
                  WHERE c.organization_id =
                        v_revision.organization_id
                    AND c.is_compatible = true
                    AND (
                        (
                            c.role_a_id =
                                a.service_role_id
                            AND c.role_b_id =
                                v_assignment.service_role_id
                        )
                        OR
                        (
                            c.role_b_id =
                                a.service_role_id
                            AND c.role_a_id =
                                v_assignment.service_role_id
                        )
                    )
              )
        ) THEN
            RAISE EXCEPTION
                'La persona propuesta tiene otro turno incompatible';
        END IF;

    END IF;


    -- Crear solicitud

    INSERT INTO public.replacement_requests (
        assignment_id,
        requested_by,
        proposed_user_id,
        reason,
        status
    )
    VALUES (
        p_assignment_id,
        auth.uid(),
        p_proposed_user_id,
        NULLIF(trim(p_reason), ''),
        'pending'
    )
    RETURNING id INTO v_request_id;


    -- Mantener la asignación original

    UPDATE public.assignments
    SET
        status = 'replacement_requested',
        updated_at = now()
    WHERE id = p_assignment_id;


    -- Notificar al líder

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

    WHERE p.organization_id =
          v_revision.organization_id

      AND (
          p.permission = 'organization_admin'
          OR (
              p.permission = 'ministry_leader'
              AND p.ministry_id =
                  v_assignment.ministry_id
              AND EXISTS (
                  SELECT 1
                  FROM public.ministry_memberships mm
                  WHERE mm.ministry_id = p.ministry_id
                    AND mm.user_id = p.user_id
                    AND mm.status = 'active'
              )
          )
      )

    ON CONFLICT DO NOTHING;


    -- Registrar historial



    -- VC EMAIL REPLACEMENT REQUESTED V1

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

        'replacement-request-email:'
            || v_request_id::text
            || ':' || n.user_id::text

    FROM public.notifications n

    JOIN public.organizations o
        ON o.id = n.organization_id

    JOIN public.events e
        ON e.id = v_assignment.event_id

    JOIN public.ministries m
        ON m.id = v_assignment.ministry_id

    JOIN public.service_roles sr
        ON sr.id = v_assignment.service_role_id

    JOIN public.event_requirements er
        ON er.id = v_assignment.event_requirement_id

    LEFT JOIN public.teams t
        ON t.id = er.team_id

    LEFT JOIN public.profiles pr
        ON pr.id = n.user_id

    JOIN public.organization_memberships om
        ON om.organization_id = n.organization_id
       AND om.user_id = n.user_id
       AND om.status = 'active'

    WHERE n.organization_id =
          v_revision.organization_id
      AND n.assignment_id = v_assignment.id
      AND n.type = 'replacement_requested'
      AND n.deduplication_key =
          'replacement:' || v_request_id::text

    ON CONFLICT (
        organization_id,
        deduplication_key
    ) DO NOTHING;

    INSERT INTO public.audit_logs (

        organization_id,
        actor_user_id,
        ministry_id,
        action,
        entity_type,
        entity_id
    )
    VALUES (
        v_revision.organization_id,
        auth.uid(),
        v_assignment.ministry_id,
        'request_replacement',
        'replacement_request',
        v_request_id
    );

    RETURN v_request_id;

END;
$function$;


-- ============================================================================
-- 6. RESTAURAR vc_private.resolve_replacement
-- ============================================================================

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

    IF p_approved IS NULL THEN
        RAISE EXCEPTION 'Decisión no válida';
    END IF;

    SELECT * INTO v_old
    FROM public.assignments
    WHERE id = p_assignment_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Turno no encontrado';
    END IF;

    IF NOT vc_private.can_manage_ministry(
        v_old.ministry_id
    ) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;


    -- Bloquear evento durante la operación

    SELECT * INTO v_event
    FROM public.events
    WHERE id = v_old.event_id
    FOR UPDATE;

    SELECT * INTO v_old
    FROM public.assignments
    WHERE id = p_assignment_id;

    SELECT * INTO v_revision
    FROM public.planning_revisions
    WHERE id = v_old.planning_revision_id;

    SELECT * INTO v_requirement
    FROM public.event_requirements
    WHERE id = v_old.event_requirement_id;


    -- Validar evento y planificación

    IF v_event.status <> 'scheduled'
       OR v_event.starts_at <= now()
       OR v_revision.status <> 'published' THEN
        RAISE EXCEPTION 'El turno ya no está disponible';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.ministries
        WHERE id = v_old.ministry_id
          AND status = 'active'
    ) THEN
        RAISE EXCEPTION 'Ministerio no disponible';
    END IF;

    IF NOT vc_private.can_manage_ministry(
        v_old.ministry_id
    ) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;


    -- Buscar solicitud existente

    SELECT * INTO v_request
    FROM public.replacement_requests
    WHERE assignment_id = p_assignment_id
      AND status = 'pending'
      AND (
          p_request_id IS NULL
          OR id = p_request_id
      )
    FOR UPDATE;

    IF p_request_id IS NOT NULL
       AND v_request.id IS NULL THEN
        RAISE EXCEPTION
            'La solicitud no existe o ya fue procesada';
    END IF;


    -- ======================================
    -- RECHAZAR SOLICITUD DE REEMPLAZO
    -- ======================================

    IF NOT p_approved THEN

        IF v_request.id IS NULL
           OR v_old.status <> 'replacement_requested' THEN
            RAISE EXCEPTION 'No existe una solicitud pendiente';
        END IF;

        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(
                v_old.user_id::text,
                0
            )
        );

        UPDATE public.replacement_requests
        SET
            status = 'rejected',
            resolved_by = auth.uid(),
            resolved_at = now(),
            updated_at = now()
        WHERE id = v_request.id;

        UPDATE public.assignments
        SET
            status = 'confirmed',
            updated_at = now()
        WHERE id = p_assignment_id;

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
        VALUES (
            v_revision.organization_id,
            v_old.user_id,
            v_old.ministry_id,
            v_old.event_id,
            v_old.id,
            'replacement_rejected',
            'Solicitud de reemplazo rechazada',
            'Tu solicitud fue rechazada. Comunícate con tu líder para coordinar el servicio.',
            '/mi-calendario',
            'replacement-rejected:' || v_request.id::text
        )
        ON CONFLICT DO NOTHING;

        INSERT INTO public.audit_logs (
            organization_id,
            actor_user_id,
            ministry_id,
            action,
            entity_type,
            entity_id
        )
        VALUES (
            v_revision.organization_id,
            auth.uid(),
            v_old.ministry_id,
            'reject_replacement',
            'replacement_request',
            v_request.id
        );



    -- VC EMAIL REPLACEMENT REJECTED V1

    -- Cancelar avisos pendientes de la solicitud

    UPDATE public.notification_jobs j
    SET
        status = 'cancelled',
        updated_at = now()
    WHERE j.organization_id = v_revision.organization_id
      AND j.assignment_id = v_old.id
      AND j.job_type = 'replacement_requested'
      AND j.payload ->> 'replacement_request_id'
          = v_request.id::text
      AND j.status IN ('pending', 'failed');

    -- Preparar correo de rechazo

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
        v_old.user_id,
        v_old.id,
        n.id,
        'email',
        'replacement_rejected',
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

        'replacement-rejected-email:'
            || v_request.id::text
            || ':' || v_old.user_id::text

    FROM public.notifications n

    JOIN public.organizations o
        ON o.id = n.organization_id

    JOIN public.ministries m
        ON m.id = v_old.ministry_id

    JOIN public.service_roles sr
        ON sr.id = v_old.service_role_id

    LEFT JOIN public.teams t
        ON t.id = v_requirement.team_id

    LEFT JOIN public.profiles pr
        ON pr.id = v_old.user_id

    JOIN public.organization_memberships om
        ON om.organization_id = n.organization_id
       AND om.user_id = v_old.user_id
       AND om.status = 'active'

    WHERE n.organization_id =
          v_revision.organization_id
      AND n.user_id = v_old.user_id
      AND n.assignment_id = v_old.id
      AND n.type = 'replacement_rejected'
      AND n.deduplication_key =
          'replacement-rejected:' || v_request.id::text

    ON CONFLICT (
        organization_id,
        deduplication_key
    ) DO NOTHING;

    -- Recuperar recordatorios cancelados
    -- durante la solicitud de reemplazo

    UPDATE public.notification_jobs j
    SET
        status = 'pending',
        scheduled_at = GREATEST(
            v_old.arrival_at - interval '48 hours',
            now()
        ),
        processing_started_at = NULL,
        claim_token = NULL,
        updated_at = now()
    WHERE j.organization_id =
          v_revision.organization_id
      AND j.assignment_id = v_old.id
      AND j.user_id = v_old.user_id
      AND j.job_type = 'service_reminder'
      AND j.channel IN ('email', 'internal')
      AND j.status = 'cancelled'
      AND j.sent_at IS NULL
      AND j.provider_message_id IS NULL
      AND j.attempts = 0
      AND j.updated_at >= v_request.updated_at
      AND j.payload ->> 'version' =
          v_old.version::text
      AND v_old.arrival_at > now()
      AND vc_private.can_deliver_job(j);

    RETURN NULL;


    END IF;


    -- ======================================
    -- APROBAR O ASIGNAR REEMPLAZO
    -- ======================================

    IF v_old.status NOT IN (
        'pending',
        'confirmed',
        'rejected',
        'replacement_requested'
    ) THEN
        RAISE EXCEPTION 'El turno no admite reemplazos';
    END IF;

    IF v_request.id IS NOT NULL
       AND v_old.status <> 'replacement_requested' THEN
        RAISE EXCEPTION 'Estado de solicitud incompatible';
    END IF;

    IF v_old.status = 'replacement_requested'
       AND v_request.id IS NULL THEN
        RAISE EXCEPTION 'Solicitud pendiente no encontrada';
    END IF;


    -- Evitar que un borrador antiguo restaure
    -- accidentalmente al servidor original

    IF EXISTS (
        SELECT 1
        FROM public.planning_revisions
        WHERE event_id = v_old.event_id
          AND ministry_id = v_old.ministry_id
          AND status = 'draft'
    ) THEN
        RAISE EXCEPTION
            'Existe un borrador. Debes resolverlo o descartarlo antes de aprobar el reemplazo';
    END IF;


    -- Elegir reemplazante

    v_target := COALESCE(
        p_replacement_user_id,
        v_request.proposed_user_id
    );

    IF v_target IS NULL THEN
        RAISE EXCEPTION 'Selecciona un reemplazante';
    END IF;

    IF v_target = v_old.user_id THEN
        RAISE EXCEPTION
            'El reemplazante debe ser otra persona';
    END IF;


    -- Bloquear usuarios afectados

    FOR v_user IN
        SELECT DISTINCT u
        FROM unnest(
            ARRAY[v_old.user_id, v_target]
        ) AS t(u)
        ORDER BY u
    LOOP

        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(
                v_user::text,
                0
            )
        );

    END LOOP;


    -- Validar disponibilidad y funciones

    PERFORM vc_private.validate_assignment(
        v_revision.organization_id,
        v_old.ministry_id,
        v_old.event_id,
        v_old.service_role_id,
        v_target,
        v_old.arrival_at,
        v_old.ends_at,
        NULL
    );


    -- Validar pertenencia al equipo

    IF v_requirement.team_id IS NOT NULL
       AND NOT EXISTS (
           SELECT 1
           FROM public.team_memberships tm
           JOIN public.teams t
             ON t.id = tm.team_id
           WHERE tm.team_id = v_requirement.team_id
             AND tm.user_id = v_target
             AND tm.status = 'active'
             AND t.status = 'active'
       ) THEN
        RAISE EXCEPTION
            'El reemplazante no pertenece al equipo';
    END IF;


    -- Validar otros turnos publicados del mismo evento

    IF EXISTS (
        SELECT 1
        FROM public.assignments a
        JOIN public.planning_revisions r
          ON r.id = a.planning_revision_id
        WHERE a.user_id = v_target
          AND a.event_id = v_old.event_id
          AND a.ministry_id = v_old.ministry_id
          AND r.status = 'published'
          AND a.status IN (
              'pending',
              'confirmed',
              'replacement_requested'
          )
          AND a.arrival_at < v_old.ends_at
          AND a.ends_at > v_old.arrival_at
          AND NOT EXISTS (
              SELECT 1
              FROM public.role_compatibility c
              WHERE c.organization_id =
                    v_revision.organization_id
                AND c.is_compatible = true
                AND (
                    (
                        c.role_a_id = a.service_role_id
                        AND c.role_b_id = v_old.service_role_id
                    )
                    OR
                    (
                        c.role_b_id = a.service_role_id
                        AND c.role_a_id = v_old.service_role_id
                    )
                )
          )
    ) THEN
        RAISE EXCEPTION
            'El reemplazante tiene otro turno incompatible';
    END IF;


    -- Comprobar que el cupo no fue ocupado

    IF EXISTS (
        SELECT 1
        FROM public.assignments
        WHERE event_requirement_id =
              v_old.event_requirement_id
          AND slot_number = v_old.slot_number
          AND id <> v_old.id
          AND status IN (
              'pending',
              'confirmed',
              'replacement_requested'
          )
    ) THEN
        RAISE EXCEPTION 'El cupo ya está ocupado';
    END IF;


    -- Cancelar turno original conservando historial

    UPDATE public.assignments
    SET
        status = 'cancelled',
        version = version + 1,
        updated_at = now()
    WHERE id = v_old.id
      AND status <> 'rejected';


    -- Cancelar recordatorios anteriores

    UPDATE public.notification_jobs
    SET
        status = 'cancelled',
        updated_at = now()
    WHERE assignment_id = v_old.id
      AND status IN ('pending', 'failed');


    -- Crear nuevo turno para el reemplazante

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
        assigned_by,
        published_at
    )
    VALUES (
        v_old.planning_revision_id,
        v_old.event_requirement_id,
        v_old.event_id,
        v_old.ministry_id,
        v_old.service_role_id,
        v_target,
        v_old.slot_number,
        v_old.arrival_at,
        v_old.starts_at,
        v_old.ends_at,
        'pending',
        auth.uid(),
        now()
    )
    RETURNING id INTO v_new_id;


    -- Actualizar solicitud existente o registrar
    -- reemplazo asignado directamente por el líder

    IF v_request.id IS NOT NULL THEN

        UPDATE public.replacement_requests
        SET
            replacement_assignment_id = v_new_id,
            status = 'approved',
            resolved_by = auth.uid(),
            resolved_at = now(),
            updated_at = now()
        WHERE id = v_request.id
        RETURNING id INTO v_request_id;

    ELSE

        INSERT INTO public.replacement_requests (
            assignment_id,
            requested_by,
            proposed_user_id,
            replacement_assignment_id,
            status,
            resolved_by,
            resolved_at
        )
        VALUES (
            v_old.id,
            auth.uid(),
            v_target,
            v_new_id,
            'approved',
            auth.uid(),
            now()
        )
        RETURNING id INTO v_request_id;

    END IF;


    -- ======================================
    -- NOTIFICAR A LOS SERVIDORES
    -- ======================================

    v_notification_key :=
        'replacement-approved:' || v_request_id::text;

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
    VALUES
    (
        v_revision.organization_id,
        v_old.user_id,
        v_old.ministry_id,
        v_old.event_id,
        v_old.id,
        'replacement_approved',
        'Reemplazo asignado',
        'Tu turno original ha sido reasignado a otro servidor.',
        '/mi-calendario',
        v_notification_key
    ),
    (
        v_revision.organization_id,
        v_target,
        v_old.ministry_id,
        v_old.event_id,
        v_new_id,
        'replacement_assigned',
        'Nuevo turno asignado',
        'Se te ha asignado un turno como reemplazante. Debes confirmarlo.',
        '/mi-calendario',
        v_notification_key
    )
    ON CONFLICT DO NOTHING;


    -- Preparar correos electrónicos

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
        n.assignment_id,
        n.id,
        'email',
        n.type,
        'Viña Connect: ' || n.title,
        jsonb_build_object(
            'title', n.title,
            'message', n.message,
            'assignment_id', n.assignment_id
        ),
        now(),
        v_notification_key || ':' || n.user_id::text
    FROM public.notifications n
    WHERE n.organization_id =
          v_revision.organization_id
      AND n.deduplication_key = v_notification_key

    ON CONFLICT DO NOTHING;


    -- ======================================
    -- PROGRAMAR RECORDATORIOS DEL REEMPLAZANTE
    -- ======================================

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
        v_revision.organization_id,
        a.user_id,
        a.id,
        v_revision.publication_batch_id,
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
        'reminder:'
            || a.logical_assignment_id::text
            || ':' || a.version::text
            || ':' || c.channel

    FROM public.assignments a

    CROSS JOIN (
        VALUES ('email'), ('internal')
    ) AS c(channel)

    WHERE a.id = v_new_id
      AND a.arrival_at - interval '48 hours' > now()

    ON CONFLICT DO NOTHING;


    -- Registrar historial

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
        v_old.ministry_id,
        'approve_replacement',
        'replacement_request',
        v_request_id,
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


-- ============================================================================
-- 7. ELIMINAR FUNCIONES PRIVADAS AGREGADAS EN 14.7
-- ============================================================================

DROP FUNCTION IF EXISTS vc_private.validate_assignment_with_start(
    uuid, uuid, uuid, uuid, uuid,
    timestamp with time zone, timestamp with time zone, timestamp with time zone, uuid
);

DROP FUNCTION IF EXISTS vc_private.is_service_continuity_allowed(
    uuid, uuid, uuid, timestamp with time zone, uuid, timestamp with time zone, timestamp with time zone,
    uuid, uuid, uuid, timestamp with time zone, uuid, timestamp with time zone, timestamp with time zone
);


-- ============================================================================
-- 8. VERIFICACIÓN POSTERIOR
-- ============================================================================

SELECT
    n.nspname AS schema_name,
    p.proname AS function_name,
    pg_get_function_identity_arguments(p.oid) AS identity_args
FROM pg_proc p
JOIN pg_namespace n
  ON n.oid = p.pronamespace
WHERE (n.nspname, p.proname) IN (
    ('vc_private', 'is_service_continuity_allowed'),
    ('vc_private', 'validate_assignment_with_start'),
    ('vc_private', 'validate_assignment'),
    ('vc_private', 'resolve_replacement'),
    ('public', 'vc_get_available_servers'),
    ('public', 'vc_assign_server'),
    ('public', 'vc_publish_planning'),
    ('public', 'vc_request_replacement')
)
ORDER BY n.nspname, p.proname;


-- Por seguridad, termina en ROLLBACK por defecto.
-- Cambiar a COMMIT; únicamente para ejecutar la reversión real.
ROLLBACK;
