CREATE OR REPLACE FUNCTION public.vc_update_event(p_event_id uuid, p_name text, p_starts_at timestamp with time zone, p_ends_at timestamp with time zone, p_event_type text DEFAULT 'meeting'::text, p_description text DEFAULT NULL::text, p_location text DEFAULT NULL::text, p_instructions text DEFAULT NULL::text, p_arrival_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_rehearsal_starts_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_rehearsal_ends_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_old public.events%ROWTYPE;
    v_assignment public.assignments%ROWTYPE;
    v_req public.event_requirements%ROWTYPE;
    v_em public.event_ministries%ROWTYPE;

    v_user uuid;
    v_delta interval;
    v_relevant_change boolean;

    v_arrival timestamptz;
    v_start timestamptz;
    v_end timestamptz;

    v_affected integer := 0;
BEGIN

    -- Obtener y bloquear evento

    SELECT * INTO v_old
    FROM public.events
    WHERE id = p_event_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Evento no encontrado';
    END IF;

    IF NOT vc_private.is_admin(v_old.organization_id) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    IF v_old.status <> 'scheduled'
       OR v_old.starts_at <= now() THEN
        RAISE EXCEPTION 'El evento ya no se puede editar';
    END IF;


    -- Validar nueva información

    IF p_name IS NULL OR length(trim(p_name)) = 0 THEN
        RAISE EXCEPTION 'Nombre requerido';
    END IF;

    IF p_starts_at IS NULL
       OR p_ends_at IS NULL
       OR NOT isfinite(p_starts_at)
       OR NOT isfinite(p_ends_at)
       OR p_starts_at <= now()
       OR p_ends_at <= p_starts_at THEN

        RAISE EXCEPTION 'Horario no válido';

    END IF;

    IF p_arrival_at IS NOT NULL
       AND p_arrival_at > p_starts_at THEN
        RAISE EXCEPTION 'Hora de llegada no válida';
    END IF;

    IF p_rehearsal_ends_at IS NOT NULL
       AND (
           p_rehearsal_starts_at IS NULL
           OR p_rehearsal_ends_at <=
               p_rehearsal_starts_at
       ) THEN
        RAISE EXCEPTION 'Horario de ensayo no válido';
    END IF;


    -- Detectar cambios relevantes

    v_delta := p_starts_at - v_old.starts_at;

    v_relevant_change :=
        v_old.starts_at
            IS DISTINCT FROM p_starts_at

        OR v_old.ends_at
            IS DISTINCT FROM p_ends_at

        OR v_old.arrival_at
            IS DISTINCT FROM p_arrival_at

        OR v_old.location
            IS DISTINCT FROM p_location

        OR v_old.instructions
            IS DISTINCT FROM p_instructions

        OR v_old.rehearsal_starts_at
            IS DISTINCT FROM p_rehearsal_starts_at

        OR v_old.rehearsal_ends_at
            IS DISTINCT FROM p_rehearsal_ends_at;


    -- Proteger reemplazos en curso

    IF v_relevant_change AND EXISTS (
        SELECT 1
        FROM public.replacement_requests rr
        JOIN public.assignments a
          ON a.id = rr.assignment_id
        JOIN public.planning_revisions r
          ON r.id = a.planning_revision_id
        WHERE a.event_id = p_event_id
          AND r.status = 'published'
          AND rr.status IN ('pending', 'approved')
    ) THEN

        RAISE EXCEPTION
            'Resuelve los reemplazos pendientes antes de reprogramar';

    END IF;


    -- Bloquear usuarios afectados

    IF v_relevant_change THEN

        FOR v_user IN
            SELECT DISTINCT a.user_id
            FROM public.assignments a
            JOIN public.planning_revisions r
              ON r.id = a.planning_revision_id
            WHERE a.event_id = p_event_id
              AND r.status IN ('draft', 'published')
            ORDER BY a.user_id
        LOOP

            PERFORM pg_catalog.pg_advisory_xact_lock(
                pg_catalog.hashtextextended(
                    v_user::text,
                    0
                )
            );

        END LOOP;


        -- Sincronizar respuestas recientes
        -- entre publicaciones y borradores

        UPDATE public.assignments a
        SET
            status = previous.status,
            confirmed_at = previous.confirmed_at,
            responded_at = previous.responded_at,
            updated_at = now()

        FROM public.assignments previous,
             public.planning_revisions rd,
             public.planning_revisions rp

        WHERE a.event_id = p_event_id
          AND rd.id = a.planning_revision_id
          AND rp.id = previous.planning_revision_id
          AND rd.status = 'draft'
          AND rp.status = 'published'

          AND a.logical_assignment_id =
              previous.logical_assignment_id

          AND a.event_id = previous.event_id
          AND a.ministry_id = previous.ministry_id
          AND a.user_id = previous.user_id
          AND a.version = previous.version
          AND a.service_role_id =
              previous.service_role_id

          AND a.arrival_at = previous.arrival_at
          AND a.starts_at = previous.starts_at
          AND a.ends_at = previous.ends_at;

    END IF;


    -- ======================================
    -- ACTUALIZAR EVENTO
    -- ======================================

    UPDATE public.events
    SET
        name = trim(p_name),
        starts_at = p_starts_at,
        ends_at = p_ends_at,
        event_type = p_event_type,
        description = p_description,
        location = p_location,
        instructions = p_instructions,
        arrival_at = p_arrival_at,
        rehearsal_starts_at = p_rehearsal_starts_at,
        rehearsal_ends_at = p_rehearsal_ends_at,
        updated_at = now()

    WHERE id = p_event_id;


    -- Desplazar horarios personalizados

    IF v_delta <> interval '0 seconds' THEN

        UPDATE public.event_ministries
        SET
            arrival_at = arrival_at + v_delta,

            preparation_starts_at =
                preparation_starts_at + v_delta,

            rehearsal_starts_at =
                rehearsal_starts_at + v_delta,

            rehearsal_ends_at =
                rehearsal_ends_at + v_delta,

            updated_at = now()

        WHERE event_id = p_event_id
          AND status = 'active';


        UPDATE public.event_requirements er
        SET
            arrival_at = er.arrival_at + v_delta,
            starts_at = er.starts_at + v_delta,
            ends_at = er.ends_at + v_delta,
            updated_at = now()

        FROM public.planning_revisions r

        WHERE r.id = er.planning_revision_id
          AND r.event_id = p_event_id
          AND r.status IN ('draft', 'published');

    END IF;


    -- ======================================
    -- ACTUALIZAR TURNOS AFECTADOS
    -- ======================================

    IF v_relevant_change THEN

        FOR v_assignment IN

            SELECT a.*
            FROM public.assignments a

            JOIN public.planning_revisions r
              ON r.id = a.planning_revision_id

            WHERE a.event_id = p_event_id
              AND r.status IN ('draft', 'published')

              AND a.status IN (
                  'pending',
                  'confirmed',
                  'replacement_requested'
              )

        LOOP

            SELECT * INTO v_req
            FROM public.event_requirements
            WHERE id =
                v_assignment.event_requirement_id;

            SELECT * INTO v_em
            FROM public.event_ministries
            WHERE event_id = p_event_id
              AND ministry_id =
                  v_assignment.ministry_id;


            -- Calcular nuevos horarios de servicio

            v_start := COALESCE(
                v_req.starts_at,
                p_starts_at
            );

            v_end := GREATEST(
                COALESCE(
                    v_req.ends_at,
                    p_ends_at
                ),
                p_rehearsal_ends_at,
                v_em.rehearsal_ends_at
            );

            v_arrival := LEAST(
                v_start,
                v_req.arrival_at,
                v_em.arrival_at,
                p_arrival_at,
                p_rehearsal_starts_at,
                v_em.rehearsal_starts_at,
                v_em.preparation_starts_at
            );

            IF v_end <= v_start THEN
                RAISE EXCEPTION
                    'Un turno tendría un horario no válido';
            END IF;


            -- Conservar el horario y estado anterior

            INSERT INTO public.audit_logs (
                organization_id,
                actor_user_id,
                ministry_id,
                action,
                entity_type,
                entity_id,
                old_values,
                new_values
            )
            VALUES (
                v_old.organization_id,
                auth.uid(),
                v_assignment.ministry_id,
                'reschedule_assignment',
                'assignment',
                v_assignment.id,

                jsonb_build_object(
                    'arrival_at',
                        v_assignment.arrival_at,
                    'starts_at',
                        v_assignment.starts_at,
                    'ends_at',
                        v_assignment.ends_at,
                    'status',
                        v_assignment.status,
                    'version',
                        v_assignment.version
                ),

                jsonb_build_object(
                    'arrival_at', v_arrival,
                    'starts_at', v_start,
                    'ends_at', v_end,
                    'status', 'pending',
                    'version',
                        v_assignment.version + 1
                )
            );


            -- Reiniciar confirmación

            UPDATE public.assignments
            SET
                arrival_at = v_arrival,
                starts_at = v_start,
                ends_at = v_end,
                status = 'pending',
                version = version + 1,
                confirmed_at = NULL,
                responded_at = NULL,
                updated_at = now()

            WHERE id = v_assignment.id;


            v_affected := v_affected + 1;

        END LOOP;


        -- ==================================
        -- VALIDAR DISPONIBILIDAD Y MEMBRESÍAS
        -- ==================================

        IF EXISTS (

            SELECT 1
            FROM public.assignments a

            JOIN public.planning_revisions r
              ON r.id = a.planning_revision_id

            JOIN public.event_requirements er
              ON er.id = a.event_requirement_id

            WHERE a.event_id = p_event_id
              AND r.status IN ('draft', 'published')
              AND a.status = 'pending'

              AND (

                  -- Usuario activo

                  NOT EXISTS (
                      SELECT 1
                      FROM public.organization_memberships om
                      WHERE om.organization_id =
                            r.organization_id
                        AND om.user_id = a.user_id
                        AND om.status = 'active'
                  )

                  OR

                  -- Ministerio activo

                  NOT EXISTS (
                      SELECT 1
                      FROM public.ministry_memberships mm
                      JOIN public.ministries m
                        ON m.id = mm.ministry_id
                      WHERE mm.ministry_id = a.ministry_id
                        AND mm.user_id = a.user_id
                        AND mm.status = 'active'
                        AND m.status = 'active'
                  )

                  OR

                  -- Función habilitada

                  NOT EXISTS (
                      SELECT 1
                      FROM public.user_service_roles ur
                      JOIN public.service_roles sr
                        ON sr.id = ur.service_role_id
                      WHERE ur.service_role_id =
                            a.service_role_id
                        AND ur.user_id = a.user_id
                        AND ur.status = 'active'
                        AND sr.status = 'active'
                  )

                  OR

                  -- Participación del ministerio

                  NOT EXISTS (
                      SELECT 1
                      FROM public.event_ministries em
                      WHERE em.event_id = a.event_id
                        AND em.ministry_id = a.ministry_id
                        AND em.status = 'active'
                  )

                  OR

                  -- Equipo habilitado

                  (
                      er.team_id IS NOT NULL
                      AND NOT EXISTS (
                          SELECT 1
                          FROM public.team_memberships tm
                          JOIN public.teams t
                            ON t.id = tm.team_id
                          WHERE tm.team_id = er.team_id
                            AND tm.user_id = a.user_id
                            AND tm.status = 'active'
                            AND t.status = 'active'
                      )
                  )

                  OR

                  -- Indisponibilidad

                  EXISTS (
                      SELECT 1
                      FROM public.availability av

                      WHERE av.organization_id =
                            r.organization_id

                        AND av.user_id = a.user_id
                        AND av.status = 'active'

                        AND (

                            (
                                av.is_recurring = false
                                AND av.starts_at < a.ends_at
                                AND av.ends_at > a.arrival_at
                            )

                            OR

                            (
                                av.is_recurring = true
                                AND av.starts_at < a.ends_at
                                AND (
                                    av.recurrence_until IS NULL

                                    OR av.recurrence_until >=
                                        (
                                            a.arrival_at
                                            AT TIME ZONE av.timezone
                                        )::date
                                )
                            )

                        )
                  )

              )

        ) THEN

            RAISE EXCEPTION
                'El cambio afecta la disponibilidad o habilitación de uno o más servidores';

        END IF;


        -- ==================================
        -- VALIDAR CONFLICTOS ENTRE MINISTERIOS
        -- ==================================

        IF EXISTS (

            SELECT 1
            FROM public.assignments a

            JOIN public.assignments b
              ON b.user_id = a.user_id
             AND b.id <> a.id

            JOIN public.planning_revisions ra
              ON ra.id = a.planning_revision_id

            JOIN public.planning_revisions rb
              ON rb.id = b.planning_revision_id

            JOIN public.events eb
              ON eb.id = b.event_id

            WHERE a.event_id = p_event_id

              AND ra.organization_id =
                  v_old.organization_id

              AND rb.organization_id =
                  v_old.organization_id

              AND ra.status IN ('draft', 'published')
              AND rb.status IN ('draft', 'published')

              AND eb.status = 'scheduled'

              AND a.status IN (
                  'pending',
                  'confirmed',
                  'replacement_requested'
              )

              AND b.status IN (
                  'pending',
                  'confirmed',
                  'replacement_requested'
              )

              AND a.arrival_at < b.ends_at
              AND a.ends_at > b.arrival_at

              -- No comparar versiones alternativas
              -- del mismo evento y ministerio

              AND NOT (
                  a.event_id = b.event_id
                  AND a.ministry_id = b.ministry_id
                  AND ra.id <> rb.id
              )

              -- Respetar compatibilidades autorizadas

              AND NOT EXISTS (
                  SELECT 1
                  FROM public.role_compatibility c

                  WHERE c.organization_id =
                        v_old.organization_id

                    AND c.is_compatible = true

                    AND (
                        (
                            c.role_a_id =
                                a.service_role_id
                            AND c.role_b_id =
                                b.service_role_id
                        )

                        OR

                        (
                            c.role_b_id =
                                a.service_role_id
                            AND c.role_a_id =
                                b.service_role_id
                        )
                    )
              )

        ) THEN

            RAISE EXCEPTION
                'El nuevo horario genera conflictos entre turnos';

        END IF;


        -- ==================================
        -- CANCELAR RECORDATORIOS ANTERIORES
        -- ==================================

        UPDATE public.notification_jobs j
        SET
            status = 'cancelled',
            updated_at = now()

        WHERE j.job_type = 'service_reminder'
          AND j.status IN ('pending', 'failed')

          AND EXISTS (
              SELECT 1
              FROM public.assignments a
              JOIN public.planning_revisions r
                ON r.id = a.planning_revision_id
              WHERE a.id = j.assignment_id
                AND a.event_id = p_event_id
                AND r.status = 'published'
          );


        -- ==================================
        -- NOTIFICAR CAMBIOS Y RECONFIRMACIÓN
        -- ==================================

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
            metadata,
            deduplication_key
        )
        SELECT
            v_old.organization_id,
            a.user_id,
            a.ministry_id,
            a.event_id,
            a.id,

            'assignment_updated',

            'Tu turno fue actualizado',

            'Se modificó una reunión en la que sirves. Revisa los cambios y confirma nuevamente tu turno.',

            '/mi-calendario',

            jsonb_build_object(
                'assignment_id', a.id,
                'version', a.version,
                'arrival_at', a.arrival_at,
                'starts_at', a.starts_at,
                'ends_at', a.ends_at
            ),

            'reschedule:'
                || a.id::text
                || ':' || a.version::text

        FROM public.assignments a

        JOIN public.planning_revisions r
          ON r.id = a.planning_revision_id

        WHERE a.event_id = p_event_id
          AND r.status = 'published'
          AND a.status = 'pending'

        ON CONFLICT DO NOTHING;


        -- Preparar correos de actualización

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
            'assignment_updated',
            'Viña Connect: debes confirmar nuevamente tu turno',

            jsonb_build_object(
                'assignment_id', a.id,
                'version', a.version,
                'message', n.message,
            'requires_reconfirmation', true,
                'arrival_at', a.arrival_at
            ),

            now(),

            'reschedule-email:'
                || a.id::text
                || ':' || a.version::text

        FROM public.notifications n

        JOIN public.assignments a
          ON a.id = n.assignment_id

        WHERE n.event_id = p_event_id
          AND n.type = 'assignment_updated'
          AND n.deduplication_key =
              'reschedule:'
              || a.id::text
              || ':' || a.version::text

        ON CONFLICT DO NOTHING;


        -- ==================================
        -- PROGRAMAR NUEVOS RECORDATORIOS
        -- ==================================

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
            v_old.organization_id,
            a.user_id,
            a.id,
            r.publication_batch_id,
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

        JOIN public.planning_revisions r
          ON r.id = a.planning_revision_id

        CROSS JOIN (
            VALUES ('email'), ('internal')
        ) AS c(channel)

        WHERE a.event_id = p_event_id
          AND r.status = 'published'
          AND a.status = 'pending'
          AND a.arrival_at - interval '48 hours' > now()

        ON CONFLICT DO NOTHING;

    END IF;


    -- ======================================
    -- REGISTRAR HISTORIAL DEL EVENTO
    -- ======================================

    INSERT INTO public.audit_logs (
        organization_id,
        actor_user_id,
        action,
        entity_type,
        entity_id,
        old_values,
        new_values,
        metadata
    )
    SELECT
        v_old.organization_id,
        auth.uid(),
        'update_event',
        'event',
        p_event_id,
        to_jsonb(v_old),
        to_jsonb(e),

        jsonb_build_object(
            'relevant_change', v_relevant_change,
            'affected_assignments', v_affected
        )

    FROM public.events e
    WHERE e.id = p_event_id;

END;
$function$;
