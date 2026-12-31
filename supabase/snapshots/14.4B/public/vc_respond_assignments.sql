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

    IF p_responses IS NULL
       OR jsonb_typeof(p_responses) <> 'array' THEN
        RAISE EXCEPTION 'Respuestas no válidas';
    END IF;

    IF jsonb_array_length(p_responses) NOT BETWEEN 1 AND 200 THEN
        RAISE EXCEPTION 'Selecciona entre 1 y 200 turnos';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM jsonb_to_recordset(p_responses)
            AS x(
                assignment_id uuid,
                version integer,
                accepted boolean
            )
        WHERE assignment_id IS NULL
           OR version IS NULL
           OR accepted IS NULL
    ) THEN
        RAISE EXCEPTION 'Existen respuestas incompletas';
    END IF;

    IF (
        SELECT COUNT(DISTINCT assignment_id)
        FROM jsonb_to_recordset(p_responses)
            AS x(assignment_id uuid)
    ) <> jsonb_array_length(p_responses) THEN
        RAISE EXCEPTION 'Existen turnos duplicados';
    END IF;


    -- Bloquear eventos en orden estable

    PERFORM e.id
    FROM public.events e
    WHERE e.id IN (
        SELECT a.event_id
        FROM public.assignments a
        JOIN jsonb_to_recordset(p_responses)
            AS x(assignment_id uuid)
          ON x.assignment_id = a.id
        WHERE a.user_id = auth.uid()
    )
    ORDER BY e.id
    FOR UPDATE;


    -- Bloquear operaciones simultáneas del usuario

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(
            auth.uid()::text,
            0
        )
    );


    FOR v_response IN
        SELECT *
        FROM jsonb_to_recordset(p_responses)
            AS x(
                assignment_id uuid,
                version integer,
                accepted boolean
            )
        ORDER BY assignment_id
    LOOP

        SELECT * INTO v_assignment
        FROM public.assignments
        WHERE id = v_response.assignment_id
          AND user_id = auth.uid()
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION
                'Turno no encontrado o acceso no autorizado';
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
            RAISE EXCEPTION
                'El turno ya no pertenece a la versión publicada';
        END IF;

        IF v_assignment.version <> v_response.version THEN
            RAISE EXCEPTION
                'El turno fue modificado. Actualiza tu calendario';
        END IF;

        IF NOT EXISTS (
            SELECT 1
            FROM public.events
            WHERE id = v_assignment.event_id
              AND status = 'scheduled'
              AND starts_at > now()
        ) THEN
            RAISE EXCEPTION 'El evento ya no está disponible';
        END IF;


        -- Determinar respuesta

        v_status := CASE
            WHEN v_response.accepted THEN 'confirmed'
            ELSE 'rejected'
        END;


        -- Evitar respuestas duplicadas

        IF v_assignment.status = v_status THEN
            CONTINUE;
        END IF;

        IF v_assignment.status <> 'pending' THEN
            RAISE EXCEPTION
                'El turno ya fue respondido';
        END IF;


        -- Comprobar disponibilidad antes de confirmar

        IF v_response.accepted AND EXISTS (
            SELECT 1
            FROM public.availability av
            WHERE av.organization_id =
                  v_revision.organization_id
              AND av.user_id = auth.uid()
              AND av.status = 'active'
              AND av.is_recurring = false
              AND av.starts_at < v_assignment.ends_at
              AND av.ends_at > v_assignment.arrival_at
        ) THEN
            RAISE EXCEPTION
                'Tienes una indisponibilidad registrada para este turno';
        END IF;

        IF v_response.accepted AND EXISTS (
            SELECT 1
            FROM public.availability av
            WHERE av.organization_id =
                  v_revision.organization_id
              AND av.user_id = auth.uid()
              AND av.status = 'active'
              AND av.is_recurring = true
              AND av.starts_at < v_assignment.ends_at
              AND (
                  av.recurrence_until IS NULL
                  OR av.recurrence_until >=
                    (
                        v_assignment.arrival_at
                        AT TIME ZONE av.timezone
                    )::date
              )
        ) THEN
            RAISE EXCEPTION
                'Existe una indisponibilidad recurrente pendiente de evaluación';
        END IF;


        -- Actualizar respuesta

        UPDATE public.assignments
        SET
            status = v_status,
            confirmed_at = CASE
                WHEN v_response.accepted THEN now()
                ELSE NULL
            END,
            responded_at = now(),
            updated_at = now()
        WHERE id = v_assignment.id;


        -- Cancelar recordatorios si rechaza el turno

        IF NOT v_response.accepted THEN

            UPDATE public.notification_jobs
            SET
                status = 'cancelled',
                updated_at = now()
            WHERE assignment_id = v_assignment.id
              AND job_type = 'service_reminder'
              AND status IN ('pending', 'failed');

        END IF;


        -- Actualizar solicitudes de reemplazo
        -- si corresponde a un reemplazante

        UPDATE public.replacement_requests
        SET
            status = CASE
                WHEN v_response.accepted THEN 'completed'
                ELSE 'rejected'
            END,
            updated_at = now(),
            resolved_at = now()
        WHERE replacement_assignment_id =
              v_assignment.id
          AND status = 'approved';


        -- Notificar a líderes y administradores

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
            v_assignment.id,

            CASE
                WHEN v_response.accepted
                    THEN 'assignment_confirmed'
                ELSE 'assignment_rejected'
            END,

            CASE
                WHEN v_response.accepted
                    THEN 'Turno confirmado'
                ELSE 'Turno rechazado'
            END,

            CASE
                WHEN v_response.accepted
                    THEN 'Un servidor confirmó su turno.'
                ELSE 'Un servidor rechazó su turno. Debes cubrir la vacante.'
            END,

            '/planificacion/' ||
                v_assignment.event_id::text,

            'response:' ||
                v_assignment.id::text ||
                ':' || v_assignment.version::text ||
                ':' || v_status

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

        

    -- VC EMAIL ASSIGNMENT REJECTED V1

    IF NOT v_response.accepted THEN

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
            'assignment_rejected',
            'Viña Connect: turno rechazado, vacante por cubrir',

            jsonb_build_object(
                'recipient_name', leader.full_name,
                'server_name', server_profile.full_name,
                'assignment_id', v_assignment.id,
                'version', v_assignment.version,
                'event_id', e.id,
                'event_name', e.name,
                'ministry_name', m.name,
                'team_name', t.name,
                'role_name', sr.name,
                'arrival_at', v_assignment.arrival_at,
                'starts_at', v_assignment.starts_at,
                'ends_at', v_assignment.ends_at,
                'location', e.location,
                'timezone', o.timezone,
                'action_url',
                    '/planificacion/' || e.id::text
            ),

            now(),

            'assignment-rejected-email:'
                || v_assignment.id::text
                || ':' || v_assignment.version::text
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

        LEFT JOIN public.profiles leader
            ON leader.id = n.user_id

        LEFT JOIN public.profiles server_profile
            ON server_profile.id = v_assignment.user_id

        JOIN public.organization_memberships om
            ON om.organization_id = n.organization_id
           AND om.user_id = n.user_id
           AND om.status = 'active'

        WHERE n.organization_id =
              v_revision.organization_id
          AND n.assignment_id = v_assignment.id
          AND n.type = 'assignment_rejected'
          AND n.user_id <> v_assignment.user_id
          AND n.deduplication_key =
              'response:'
              || v_assignment.id::text
              || ':' || v_assignment.version::text
              || ':rejected'

        ON CONFLICT (
            organization_id,
            deduplication_key
        ) DO NOTHING;

    END IF;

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
            v_revision.organization_id,
            auth.uid(),
            v_assignment.ministry_id,
            'respond_assignment',
            'assignment',
            v_assignment.id,
            jsonb_build_object(
                'status', v_assignment.status
            ),
            jsonb_build_object(
                'status', v_status
            )
        );

        v_count := v_count + 1;

    END LOOP;

    RETURN v_count;

END;
$function$;
