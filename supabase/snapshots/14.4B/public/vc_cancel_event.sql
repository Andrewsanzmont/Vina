CREATE OR REPLACE FUNCTION public.vc_cancel_event(p_event_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_event public.events%ROWTYPE;
BEGIN

    SELECT * INTO v_event
    FROM public.events
    WHERE id = p_event_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Evento no encontrado';
    END IF;

    IF NOT vc_private.is_admin(v_event.organization_id) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    IF v_event.status = 'cancelled' THEN
        RETURN;
    END IF;

    IF v_event.status = 'completed'
       OR v_event.starts_at <= now() THEN
        RAISE EXCEPTION
            'No puedes cancelar un evento pasado o iniciado';
    END IF;


    -- Notificar a los servidores afectados

    INSERT INTO public.notifications (
        organization_id,
        user_id,
        event_id,
        type,
        title,
        message,
        deduplication_key
    )
    SELECT DISTINCT
        v_event.organization_id,
        a.user_id,
        p_event_id,
        'event_cancelled',
        'Evento cancelado',
        'Se ha cancelado el evento: ' || v_event.name,
        'event-cancelled:' || p_event_id::text
    FROM public.assignments a
    JOIN public.planning_revisions r
      ON r.id = a.planning_revision_id
    WHERE a.event_id = p_event_id
      AND r.status = 'published'
      AND a.status IN (
          'pending',
          'confirmed',
          'replacement_requested'
      )
    ON CONFLICT DO NOTHING;


    -- Cancelar recordatorios pendientes

    UPDATE public.notification_jobs
    SET
        status = 'cancelled',
        updated_at = now()
    WHERE assignment_id IN (
        SELECT id
        FROM public.assignments
        WHERE event_id = p_event_id
    )
    AND status IN ('pending', 'failed');


    -- Cancelar solicitudes de reemplazo

    UPDATE public.replacement_requests
    SET
        status = 'cancelled',
        resolved_at = now(),
        resolved_by = auth.uid(),
        updated_at = now()
    WHERE assignment_id IN (
        SELECT id
        FROM public.assignments
        WHERE event_id = p_event_id
    )
    AND status IN ('pending', 'approved');


    -- Cancelar asignaciones vigentes

    UPDATE public.assignments a
    SET
        status = 'cancelled',
        version = version + 1,
        updated_at = now()
    WHERE a.event_id = p_event_id
      AND a.status IN (
          'pending',
          'confirmed',
          'replacement_requested'
      )
      AND EXISTS (
          SELECT 1
          FROM public.planning_revisions r
          WHERE r.id = a.planning_revision_id
            AND r.status IN ('draft', 'published')
      );


    -- Cancelar planificaciones

    UPDATE public.planning_revisions
    SET
        status = 'cancelled',
        updated_at = now()
    WHERE event_id = p_event_id
      AND status IN ('draft', 'published');


    -- Cancelar ministerios participantes

    UPDATE public.event_ministries
    SET
        status = 'cancelled',
        updated_at = now()
    WHERE event_id = p_event_id;


    -- Cancelar evento

    UPDATE public.events
    SET
        status = 'cancelled',
        updated_at = now()
    WHERE id = p_event_id;


    -- Registrar historial

    

    -- VC EMAIL EVENT CANCELLED V1

    INSERT INTO public.notification_jobs (
        organization_id,
        user_id,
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
        n.id,
        'email',
        'event_cancelled',
        'Viña Connect: reunión cancelada',
        jsonb_build_object(
            'recipient_name', pr.full_name,
            'event_id', p_event_id,
            'event_name', v_event.name,
            'starts_at', v_event.starts_at,
            'ends_at', v_event.ends_at,
            'location', v_event.location,
            'timezone', o.timezone,
            'message', n.message,
            'action_url', '/mi-calendario'
        ),
        now(),
        'event-cancelled-email:'
            || p_event_id::text
            || ':' || n.user_id::text

    FROM public.notifications n

    JOIN public.organization_memberships om
        ON om.organization_id = n.organization_id
       AND om.user_id = n.user_id
       AND om.status = 'active'

    JOIN public.organizations o
        ON o.id = n.organization_id

    LEFT JOIN public.profiles pr
        ON pr.id = n.user_id

    WHERE n.organization_id = v_event.organization_id
      AND n.event_id = p_event_id
      AND n.type = 'event_cancelled'
      AND n.deduplication_key =
          'event-cancelled:' || p_event_id::text

    ON CONFLICT (
        organization_id,
        deduplication_key
    ) DO NOTHING;

    INSERT INTO public.audit_logs (

        organization_id,
        actor_user_id,
        action,
        entity_type,
        entity_id,
        description
    )
    VALUES (
        v_event.organization_id,
        auth.uid(),
        'cancel_event',
        'event',
        p_event_id,
        'Evento cancelado: ' || v_event.name
    );

END;
$function$;
