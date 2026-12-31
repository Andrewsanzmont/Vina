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
