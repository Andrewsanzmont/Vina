CREATE OR REPLACE FUNCTION public.vc_check_email_job(p_job_id uuid, p_claim_token uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_job public.notification_jobs%ROWTYPE;
BEGIN

    SELECT * INTO v_job
    FROM public.notification_jobs
    WHERE id = p_job_id
      AND claim_token = p_claim_token
      AND channel = 'email'
      AND status = 'processing'
      AND processing_started_at >
          now() - interval '10 minutes'
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN false;
    END IF;


    IF NOT vc_private.can_deliver_job(v_job) THEN

        UPDATE public.notification_jobs
        SET
            status = 'cancelled',
            claim_token = NULL,
            processing_started_at = NULL,
            updated_at = now()
        WHERE id = p_job_id;

        RETURN false;

    END IF;

    RETURN true;

END;
$function$;
