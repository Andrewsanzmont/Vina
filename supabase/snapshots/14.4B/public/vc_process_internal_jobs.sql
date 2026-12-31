CREATE OR REPLACE FUNCTION public.vc_process_internal_jobs(p_limit integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_job public.notification_jobs%ROWTYPE;
    v_assignment public.assignments%ROWTYPE;

    v_event_name text;
    v_role_name text;
    v_timezone text;
    v_message text;
    v_notification_id uuid;

    v_processed integer := 0;
    v_cancelled integer := 0;
BEGIN

    IF p_limit IS NULL
       OR p_limit NOT BETWEEN 1 AND 500 THEN
        RAISE EXCEPTION 'Límite no válido';
    END IF;


    FOR v_job IN

        SELECT j.*
        FROM public.notification_jobs j
        WHERE j.channel = 'internal'
          AND j.status = 'pending'
          AND j.scheduled_at <= now()
        ORDER BY j.scheduled_at, j.id
        LIMIT p_limit
        FOR UPDATE SKIP LOCKED

    LOOP

        -- Validar vigencia del recordatorio

        IF NOT vc_private.can_deliver_job(v_job)
           OR v_job.job_type <> 'service_reminder' THEN

            UPDATE public.notification_jobs
            SET
                status = 'cancelled',
                updated_at = now()
            WHERE id = v_job.id;

            v_cancelled := v_cancelled + 1;

            CONTINUE;

        END IF;


        -- Obtener información del turno

        SELECT * INTO v_assignment
        FROM public.assignments
        WHERE id = v_job.assignment_id;


        SELECT e.name INTO v_event_name
        FROM public.events e
        WHERE e.id = v_assignment.event_id;


        SELECT sr.name INTO v_role_name
        FROM public.service_roles sr
        WHERE sr.id = v_assignment.service_role_id;


        SELECT o.timezone INTO v_timezone
        FROM public.organizations o
        WHERE o.id = v_job.organization_id;


        -- Construir mensaje

        v_message := format(
            'Recuerda tu servicio en %s como %s. Debes llegar el %s a las %s.',
            v_event_name,
            v_role_name,
            to_char(
                v_assignment.arrival_at
                AT TIME ZONE v_timezone,
                'DD/MM/YYYY'
            ),
            to_char(
                v_assignment.arrival_at
                AT TIME ZONE v_timezone,
                'HH24:MI'
            )
        );


        -- Crear notificación interna

        INSERT INTO public.notifications (
            organization_id,
            user_id,
            event_id,
            assignment_id,
            ministry_id,
            type,
            title,
            message,
            action_url,
            metadata,
            deduplication_key
        )
        VALUES (
            v_job.organization_id,
            v_job.user_id,
            v_assignment.event_id,
            v_assignment.id,
            v_assignment.ministry_id,
            'service_reminder',
            'Recuerda tu próximo servicio',
            v_message,
            '/mi-calendario',
            v_job.payload,
            'internal-job:' || v_job.id::text
        )
        ON CONFLICT (
            organization_id,
            user_id,
            deduplication_key
        )
        DO NOTHING
        RETURNING id INTO v_notification_id;


        -- Recuperar notificación si ya existía

        IF v_notification_id IS NULL THEN

            SELECT n.id INTO v_notification_id
            FROM public.notifications n
            WHERE n.organization_id =
                  v_job.organization_id
              AND n.user_id = v_job.user_id
              AND n.deduplication_key =
                  'internal-job:' || v_job.id::text;

        END IF;


        -- Registrar procesamiento exitoso

        UPDATE public.notification_jobs
        SET
            status = 'sent',
            notification_id = v_notification_id,
            attempts = attempts + 1,
            sent_at = now(),
            updated_at = now()
        WHERE id = v_job.id;


        v_processed := v_processed + 1;

    END LOOP;


    RETURN jsonb_build_object(
        'processed', v_processed,
        'cancelled', v_cancelled
    );

END;
$function$;
