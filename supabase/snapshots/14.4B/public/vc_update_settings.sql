CREATE OR REPLACE FUNCTION public.vc_update_settings(p_organization_id uuid, p_availability_deadline_day integer DEFAULT 25, p_monthly_turn_warning integer DEFAULT 6, p_consecutive_weeks_warning integer DEFAULT 3, p_warn_double_meeting boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_old jsonb;
    v_new jsonb;
BEGIN

    IF NOT vc_private.is_admin(p_organization_id) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    IF p_availability_deadline_day IS NULL
       OR p_availability_deadline_day NOT BETWEEN 1 AND 31 THEN
        RAISE EXCEPTION 'Día límite no válido';
    END IF;

    IF p_monthly_turn_warning IS NULL
       OR p_monthly_turn_warning NOT BETWEEN 1 AND 100 THEN
        RAISE EXCEPTION 'Cantidad mensual no válida';
    END IF;

    IF p_consecutive_weeks_warning IS NULL
       OR p_consecutive_weeks_warning NOT BETWEEN 1 AND 52 THEN
        RAISE EXCEPTION 'Cantidad de semanas no válida';
    END IF;

    IF p_warn_double_meeting IS NULL THEN
        RAISE EXCEPTION 'Configuración no válida';
    END IF;


    -- Obtener configuración anterior

    SELECT settings INTO v_old
    FROM public.organizations
    WHERE id = p_organization_id
    FOR UPDATE;


    -- Conservar otras configuraciones existentes

    v_new := v_old || jsonb_build_object(
        'availability_deadline_day',
            p_availability_deadline_day,

        'monthly_turn_warning',
            p_monthly_turn_warning,

        'consecutive_weeks_warning',
            p_consecutive_weeks_warning,

        'warn_double_meeting',
            p_warn_double_meeting
    );


    UPDATE public.organizations
    SET
        settings = v_new,
        updated_at = now()
    WHERE id = p_organization_id;


    -- Registrar historial

    INSERT INTO public.audit_logs (
        organization_id,
        actor_user_id,
        action,
        entity_type,
        entity_id,
        old_values,
        new_values
    )
    VALUES (
        p_organization_id,
        auth.uid(),
        'update_settings',
        'organization',
        p_organization_id,
        v_old,
        v_new
    );

    RETURN v_new;

END;
$function$;
