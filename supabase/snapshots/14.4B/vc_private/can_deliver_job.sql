CREATE OR REPLACE FUNCTION vc_private.can_deliver_job(p_job notification_jobs)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_preferences jsonb;
BEGIN

    -- Comprobar usuario activo

    IF NOT EXISTS (
        SELECT 1
        FROM public.organization_memberships om
        WHERE om.organization_id =
              p_job.organization_id
          AND om.user_id = p_job.user_id
          AND om.status = 'active'
    ) THEN
        RETURN false;
    END IF;


    -- Obtener preferencias personales

    SELECT notification_preferences
    INTO v_preferences
    FROM public.profile_private
    WHERE user_id = p_job.user_id;

    v_preferences := COALESCE(
        v_preferences,
        '{}'::jsonb
    );


    -- Validar autorización de correo

    IF p_job.channel = 'email' THEN

        IF COALESCE(
            v_preferences ->> 'email_enabled',
            'true'
        ) = 'false' THEN
            RETURN false;
        END IF;

        IF NOT EXISTS (
            SELECT 1
            FROM auth.users u
            WHERE u.id = p_job.user_id
              AND u.email IS NOT NULL
              AND u.email_confirmed_at IS NOT NULL
        ) THEN
            RETURN false;
        END IF;

    END IF;


    -- Validar recordatorios de servicio

    IF p_job.job_type = 'service_reminder' THEN

        IF COALESCE(
            v_preferences ->> 'reminders_enabled',
            'true'
        ) = 'false' THEN
            RETURN false;
        END IF;


        -- Comprobar que el turno sigue vigente

        IF NOT EXISTS (

            SELECT 1
            FROM public.assignments a

            JOIN public.planning_revisions r
              ON r.id = a.planning_revision_id

            JOIN public.events e
              ON e.id = a.event_id

            JOIN public.ministry_memberships mm
              ON mm.ministry_id = a.ministry_id
             AND mm.user_id = a.user_id

            JOIN public.ministries m
              ON m.id = a.ministry_id

            JOIN public.user_service_roles ur
              ON ur.service_role_id = a.service_role_id
             AND ur.user_id = a.user_id

            JOIN public.service_roles sr
              ON sr.id = a.service_role_id

            WHERE a.id = p_job.assignment_id
              AND a.user_id = p_job.user_id

              AND r.organization_id =
                  p_job.organization_id

              AND r.status = 'published'
              AND e.status = 'scheduled'
              AND m.status = 'active'
              AND mm.status = 'active'
              AND ur.status = 'active'
              AND sr.status = 'active'

              AND a.status IN (
                  'pending',
                  'confirmed'
              )

              AND a.arrival_at > now()

              AND a.version::text =
                  p_job.payload ->> 'version'

        ) THEN

            RETURN false;

        END IF;

    END IF;


    -- VC 14.4A. Solo pedir reconfirmación de turnos aún pendientes.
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
          AND (NOT (p_job.payload ? 'version')
               OR a.version::text = p_job.payload ->> 'version')
    ) THEN
        RETURN false;
    END IF;

    -- Evitar correos de actualización obsoletos

    IF p_job.job_type = 'assignment_updated'
       AND NOT EXISTS (

           SELECT 1
           FROM public.assignments a

           JOIN public.planning_revisions r
             ON r.id = a.planning_revision_id

           JOIN public.events e
             ON e.id = a.event_id

           WHERE a.id = p_job.assignment_id
             AND a.user_id = p_job.user_id
             AND r.organization_id =
                 p_job.organization_id
             AND r.status = 'published'
             AND e.status = 'scheduled'
             AND a.status IN ('pending', 'confirmed')
             AND a.arrival_at > now()
             AND a.version::text =
                 p_job.payload ->> 'version'

       ) THEN

        RETURN false;

    END IF;

    

    -- VC VALIDATE TEAM MEMBERSHIP V1

    IF p_job.job_type IN (
        'service_reminder',
        'assignment_updated',
        'new_assignment',
        'reconfirmation_required',
        'replacement_assigned'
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
               AND er.planning_revision_id =
                   a.planning_revision_id

            JOIN public.planning_revisions r
                ON r.id = a.planning_revision_id

            JOIN public.events e
                ON e.id = a.event_id

            JOIN public.ministries m
                ON m.id = a.ministry_id

            JOIN public.ministry_memberships mm
                ON mm.ministry_id = a.ministry_id
               AND mm.user_id = a.user_id

            JOIN public.user_service_roles ur
                ON ur.service_role_id =
                   a.service_role_id
               AND ur.user_id = a.user_id
               AND ur.ministry_id = a.ministry_id

            JOIN public.service_roles sr
                ON sr.id = a.service_role_id
               AND sr.ministry_id = a.ministry_id

            WHERE a.id = p_job.assignment_id
              AND a.user_id = p_job.user_id

              AND r.organization_id =
                  p_job.organization_id

              AND e.organization_id =
                  p_job.organization_id

              AND m.organization_id =
                  p_job.organization_id

              AND r.status = 'published'
              AND e.status = 'scheduled'
              AND m.status = 'active'
              AND mm.status = 'active'
              AND ur.status = 'active'
              AND sr.status = 'active'

              AND a.status IN (
                  'pending',
                  'confirmed'
              )

              AND a.arrival_at > now()

              AND (

                  er.team_id IS NULL

                  OR EXISTS (

                      SELECT 1
                      FROM public.team_memberships tm

                      JOIN public.teams t
                          ON t.id = tm.team_id

                      WHERE tm.team_id = er.team_id
                        AND tm.user_id = a.user_id
                        AND tm.ministry_id =
                            a.ministry_id
                        AND t.ministry_id =
                            a.ministry_id
                        AND tm.status = 'active'
                        AND t.status = 'active'

                  )

              )

        ) THEN

            RETURN false;

        END IF;

    END IF;

    

    -- VC VALIDATE LEADER NOTIFICATIONS V1

    IF p_job.job_type IN (
        'replacement_requested',
        'assignment_rejected'
    ) THEN

        -- Validar turno y permisos actuales

        IF NOT EXISTS (

            SELECT 1
            FROM public.assignments a

            JOIN public.planning_revisions r
                ON r.id = a.planning_revision_id

            JOIN public.events e
                ON e.id = a.event_id

            JOIN public.ministries m
                ON m.id = a.ministry_id

            JOIN public.permission_assignments pa
                ON pa.organization_id =
                   r.organization_id
               AND pa.user_id = p_job.user_id

            WHERE a.id = p_job.assignment_id

              AND r.organization_id =
                  p_job.organization_id

              AND e.organization_id =
                  p_job.organization_id

              AND m.organization_id =
                  p_job.organization_id

              AND r.status = 'published'
              AND e.status = 'scheduled'
              AND e.starts_at > now()
              AND m.status = 'active'

              AND (

                  pa.permission =
                      'organization_admin'

                  OR (

                      pa.permission =
                          'ministry_leader'

                      AND pa.ministry_id =
                          a.ministry_id

                      AND EXISTS (

                          SELECT 1
                          FROM public.ministry_memberships mm

                          WHERE mm.ministry_id =
                                a.ministry_id

                            AND mm.user_id =
                                p_job.user_id

                            AND mm.organization_id =
                                p_job.organization_id

                            AND mm.status = 'active'

                      )

                  )

              )

        ) THEN

            RETURN false;

        END IF;

    END IF;


    -- Validar solicitud de reemplazo pendiente

    IF p_job.job_type =
       'replacement_requested' THEN

        IF NOT EXISTS (

            SELECT 1
            FROM public.replacement_requests rr

            JOIN public.assignments a
                ON a.id = rr.assignment_id

            WHERE rr.id::text =
                  p_job.payload ->> 'replacement_request_id'

              AND rr.assignment_id =
                  p_job.assignment_id

              AND rr.status = 'pending'

              AND a.status =
                  'replacement_requested'

        ) THEN

            RETURN false;

        END IF;

    END IF;


    -- Validar que la vacante siga disponible

    IF p_job.job_type =
       'assignment_rejected' THEN

        IF NOT EXISTS (

            SELECT 1
            FROM public.assignments a

            WHERE a.id = p_job.assignment_id

              AND a.status = 'rejected'

              AND a.version::text =
                  p_job.payload ->> 'version'

              AND NOT EXISTS (

                  SELECT 1
                  FROM public.assignments replacement

                  WHERE replacement.event_requirement_id =
                        a.event_requirement_id

                    AND replacement.slot_number =
                        a.slot_number

                    AND replacement.id <> a.id

                    AND replacement.status IN (
                        'pending',
                        'confirmed',
                        'replacement_requested'
                    )

              )

        ) THEN

            RETURN false;

        END IF;

    END IF;

    

    -- VC VALIDATE PUBLICATION REPLACEMENT V1

    -- Validar publicaciones vigentes

    IF p_job.job_type = 'planning_published' THEN

        IF NOT EXISTS (

            SELECT 1
            FROM public.publication_batches pb

            JOIN public.planning_revisions r
                ON r.publication_batch_id = pb.id
               AND r.ministry_id = pb.ministry_id
               AND r.organization_id =
                   pb.organization_id

            JOIN public.events e
                ON e.id = r.event_id
               AND e.organization_id =
                   pb.organization_id

            JOIN public.ministries m
                ON m.id = pb.ministry_id
               AND m.organization_id =
                   pb.organization_id

            WHERE pb.id =
                  p_job.publication_batch_id

              AND pb.organization_id =
                  p_job.organization_id

              AND pb.status = 'published'
              AND r.status = 'published'
              AND e.status = 'scheduled'
              AND e.starts_at > now()
              AND m.status = 'active'

        ) THEN

            RETURN false;

        END IF;

    END IF;


    -- Validar nuevo turno de reemplazante

    IF p_job.job_type = 'replacement_assigned' THEN

        IF NOT EXISTS (

            SELECT 1
            FROM public.replacement_requests rr

            JOIN public.assignments a
                ON a.id =
                   rr.replacement_assignment_id

            WHERE a.id = p_job.assignment_id

              AND a.user_id = p_job.user_id
              AND a.status = 'pending'
              AND rr.status = 'approved'

        ) THEN

            RETURN false;

        END IF;

    END IF;


    -- Validar aprobación de reemplazo

    IF p_job.job_type = 'replacement_approved' THEN

        IF NOT EXISTS (

            SELECT 1
            FROM public.replacement_requests rr

            JOIN public.assignments original
                ON original.id = rr.assignment_id

            JOIN public.assignments nuevo
                ON nuevo.id =
                   rr.replacement_assignment_id

            JOIN public.planning_revisions r
                ON r.id = nuevo.planning_revision_id

            JOIN public.events e
                ON e.id = nuevo.event_id

            WHERE original.id =
                  p_job.assignment_id

              AND original.user_id =
                  p_job.user_id

              AND r.organization_id =
                  p_job.organization_id

              AND e.organization_id =
                  p_job.organization_id

              AND rr.status IN (
                  'approved',
                  'completed'
              )

              AND nuevo.status IN (
                  'pending',
                  'confirmed',
                  'replacement_requested'
              )

              AND r.status = 'published'
              AND e.status = 'scheduled'
              AND e.starts_at > now()

        ) THEN

            RETURN false;

        END IF;

    END IF;


    -- Validar rechazo de reemplazo

    IF p_job.job_type = 'replacement_rejected' THEN

        IF NOT EXISTS (

            SELECT 1
            FROM public.replacement_requests rr

            JOIN public.assignments a
                ON a.id = rr.assignment_id

            JOIN public.planning_revisions r
                ON r.id = a.planning_revision_id

            JOIN public.events e
                ON e.id = a.event_id

            WHERE rr.id::text =
                  p_job.payload ->> 'replacement_request_id'

              AND rr.assignment_id =
                  p_job.assignment_id

              AND rr.status = 'rejected'

              AND a.user_id = p_job.user_id
              AND a.status = 'confirmed'

              AND a.version::text =
                  p_job.payload ->> 'version'

              AND r.organization_id =
                  p_job.organization_id

              AND e.organization_id =
                  p_job.organization_id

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
