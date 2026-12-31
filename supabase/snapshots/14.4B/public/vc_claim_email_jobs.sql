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

    IF p_limit IS NULL
       OR p_limit NOT BETWEEN 1 AND 100 THEN
        RAISE EXCEPTION 'Límite de procesamiento no válido';
    END IF;


    -- Marcar como fallidos trabajos agotados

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
          OR (
              j.status = 'processing'
              AND j.processing_started_at <
                  now() - interval '10 minutes'
          )
      );


    -- Obtener trabajos pendientes sin duplicar
    -- el procesamiento entre distintos trabajadores

    FOR v_job IN

        SELECT j.*
        FROM public.notification_jobs j

        WHERE j.channel = 'email'
          AND j.scheduled_at <= now()
          AND j.attempts < j.max_attempts

          AND (

              j.status = 'pending'

              OR (

                  j.status = 'processing'

                  AND j.processing_started_at <
                      now() - interval '10 minutes'

              )

          )

        ORDER BY j.scheduled_at, j.id

        LIMIT p_limit

        FOR UPDATE SKIP LOCKED

    LOOP

        -- Comprobar que todavía corresponde enviar

        IF NOT vc_private.can_deliver_job(v_job) THEN

            UPDATE public.notification_jobs j
            SET
                status = 'cancelled',
                claim_token = NULL,
                processing_started_at = NULL,
                updated_at = now()
            WHERE j.id = v_job.id;

            CONTINUE;

        END IF;


        -- Obtener correo verificado del destinatario

        SELECT u.email INTO v_email
        FROM auth.users u
        WHERE u.id = v_job.user_id
          AND u.email_confirmed_at IS NOT NULL;


        -- Crear identificador único de procesamiento

        v_token := gen_random_uuid();


        UPDATE public.notification_jobs j
        SET
            status = 'processing',
            attempts = j.attempts + 1,
            claim_token = v_token,
            processing_started_at = now(),
            updated_at = now()
        WHERE j.id = v_job.id;


        -- Incorporar contenido de la notificación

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
              AND n.organization_id =
                  v_job.organization_id
              AND n.user_id = v_job.user_id;

        END IF;


        -- Incorporar datos del próximo servicio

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

            JOIN public.events e
              ON e.id = a.event_id

            JOIN public.ministries m
              ON m.id = a.ministry_id

            JOIN public.service_roles sr
              ON sr.id = a.service_role_id

            JOIN public.organizations o
              ON o.id = v_job.organization_id

            WHERE a.id = v_job.assignment_id;

        END IF;


        -- Entregar datos únicamente al backend

        

    -- VC ENRICH EMAIL PAYLOAD V1

    v_payload := COALESCE(
        v_payload,
        v_job.payload,
        '{}'::jsonb
    );

    -- Incorporar nombre del destinatario

    v_payload := v_payload ||
        jsonb_strip_nulls(
            jsonb_build_object(
                'recipient_name',
                (
                    SELECT NULLIF(trim(pr.full_name), '')
                    FROM public.profiles pr
                    WHERE pr.id = v_job.user_id
                )
            )
        );

    -- Incorporar datos completos del turno

    IF v_job.assignment_id IS NOT NULL
       AND v_job.job_type IN (
           'new_assignment',
           'assignment_updated',
           'reconfirmation_required',
           'service_reminder',
           'replacement_requested',
           'replacement_approved',
           'replacement_rejected',
           'replacement_assigned',
           'assignment_rejected',
           'assignment_cancelled'
       ) THEN

        v_payload := v_payload || COALESCE(
            (
                SELECT jsonb_strip_nulls(
                    jsonb_build_object(
                        'assignment_id', a.id,
                        'event_id', e.id,
                        'event_name', e.name,
                        'ministry_name', m.name,
                        'subarea_name',
                            COALESCE(
                                area_role.name,
                                area_team.name
                            ),
                        'team_name', t.name,
                        'role_name', sr.name,
                        'arrival_at', a.arrival_at,
                        'starts_at', a.starts_at,
                        'ends_at', a.ends_at,
                        'location', e.location,
                        'timezone', o.timezone
                    )
                )

                FROM public.assignments a

                JOIN public.events e
                    ON e.id = a.event_id
                   AND e.organization_id =
                       v_job.organization_id

                JOIN public.organizations o
                    ON o.id = e.organization_id

                JOIN public.ministries m
                    ON m.id = a.ministry_id
                   AND m.organization_id =
                       v_job.organization_id

                JOIN public.service_roles sr
                    ON sr.id = a.service_role_id
                   AND sr.ministry_id = m.id

                JOIN public.event_requirements er
                    ON er.id = a.event_requirement_id
                   AND er.ministry_id = m.id
                   AND er.planning_revision_id =
                       a.planning_revision_id

                LEFT JOIN public.teams t
                    ON t.id = er.team_id
                   AND t.ministry_id = m.id

                LEFT JOIN public.ministry_areas area_role
                    ON area_role.id = sr.area_id
                   AND area_role.ministry_id = m.id

                LEFT JOIN public.ministry_areas area_team
                    ON area_team.id = t.area_id
                   AND area_team.ministry_id = m.id

                WHERE a.id = v_job.assignment_id
                  AND (
                      a.user_id = v_job.user_id

                      OR (

                          v_job.job_type IN (
                              'replacement_requested',
                              'assignment_rejected'
                          )

                          AND EXISTS (
                              SELECT 1
                              FROM public.permission_assignments pa
                              WHERE pa.organization_id =
                                    v_job.organization_id
                                AND pa.user_id =
                                    v_job.user_id
                                AND (
                                    pa.permission =
                                        'organization_admin'

                                    OR (
                                        pa.permission =
                                            'ministry_leader'
                                        AND pa.ministry_id =
                                            a.ministry_id
                                    )
                                )
                          )
                      )
                  )
            ),
            '{}'::jsonb
        );

    END IF;

    -- Incorporar ministerio en publicaciones

    IF v_job.job_type = 'planning_published'
       AND v_job.publication_batch_id IS NOT NULL THEN

        v_payload := v_payload || COALESCE(
            (
                SELECT jsonb_strip_nulls(
                    jsonb_build_object(
                        'ministry_name', m.name,
                        'period_start', pb.period_start,
                        'period_end', pb.period_end,
                        'timezone', o.timezone
                    )
                )

                FROM public.publication_batches pb

                JOIN public.ministries m
                    ON m.id = pb.ministry_id
                   AND m.organization_id =
                       pb.organization_id

                JOIN public.organizations o
                    ON o.id = pb.organization_id

                WHERE pb.id = v_job.publication_batch_id
                  AND pb.organization_id =
                      v_job.organization_id
            ),
            '{}'::jsonb
        );

    END IF;

    job_id := v_job.id;


        claim_token := v_token;

        recipient_email := v_email;

        subject := v_job.subject;

        job_type := v_job.job_type;

        payload := COALESCE(
            v_payload,
            v_job.payload
        );

        idempotency_key :=
            'vina-connect/' || v_job.id::text;

        attempt_number := v_job.attempts + 1;

        RETURN NEXT;

    END LOOP;

END;
$function$;
