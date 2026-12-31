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
