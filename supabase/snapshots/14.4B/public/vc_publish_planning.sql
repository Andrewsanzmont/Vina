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
