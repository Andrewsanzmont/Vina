CREATE OR REPLACE FUNCTION public.vc_respond_assignment(p_assignment_id uuid, p_version integer, p_accepted boolean)
 RETURNS integer
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT public.vc_respond_assignments(
        jsonb_build_array(
            jsonb_build_object(
                'assignment_id', p_assignment_id,
                'version', p_version,
                'accepted', p_accepted
            )
        )
    );
$function$;
