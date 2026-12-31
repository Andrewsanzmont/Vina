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
