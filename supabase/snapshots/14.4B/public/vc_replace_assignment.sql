CREATE OR REPLACE FUNCTION public.vc_replace_assignment(p_assignment_id uuid, p_replacement_user_id uuid)
 RETURNS uuid
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT vc_private.resolve_replacement(
        p_assignment_id,
        NULL,
        true,
        p_replacement_user_id
    );
$function$;
