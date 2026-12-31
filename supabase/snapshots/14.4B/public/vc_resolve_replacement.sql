CREATE OR REPLACE FUNCTION public.vc_resolve_replacement(p_request_id uuid, p_approved boolean, p_replacement_user_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_assignment_id uuid;
BEGIN

    SELECT assignment_id INTO v_assignment_id
    FROM public.replacement_requests
    WHERE id = p_request_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Solicitud no encontrada';
    END IF;

    RETURN vc_private.resolve_replacement(
        v_assignment_id,
        p_request_id,
        p_approved,
        p_replacement_user_id
    );

END;
$function$;
