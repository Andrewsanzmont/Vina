CREATE OR REPLACE FUNCTION public.vc_finish_email_job(p_job_id uuid, p_claim_token uuid, p_success boolean, p_provider_message_id text DEFAULT NULL::text, p_error text DEFAULT NULL::text, p_retryable boolean DEFAULT true)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_job public.notification_jobs%ROWTYPE;
    v_status text;
    v_delay integer;
BEGIN

    IF p_success IS NULL
       OR p_retryable IS NULL THEN
        RAISE EXCEPTION 'Resultado no válido';
    END IF;


    -- Verificar propiedad del procesamiento

    SELECT * INTO v_job
    FROM public.notification_jobs
    WHERE id = p_job_id
      AND claim_token = p_claim_token
      AND channel = 'email'
      AND status = 'processing'
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Trabajo no disponible o procesamiento expirado';
    END IF;


    -- Envío exitoso

    IF p_success THEN

        UPDATE public.notification_jobs
        SET
            status = 'sent',
            provider_message_id =
                p_provider_message_id,
            sent_at = now(),
            last_error = NULL,
            claim_token = NULL,
            processing_started_at = NULL,
            updated_at = now()
        WHERE id = p_job_id;

        RETURN 'sent';

    END IF;


    -- Cancelar si el trabajo perdió vigencia

    IF NOT vc_private.can_deliver_job(v_job) THEN

        UPDATE public.notification_jobs
        SET
            status = 'cancelled',
            claim_token = NULL,
            processing_started_at = NULL,
            updated_at = now()
        WHERE id = p_job_id;

        RETURN 'cancelled';

    END IF;


    -- Programar nuevo intento

    IF p_retryable
       AND v_job.attempts < v_job.max_attempts THEN

        v_status := 'pending';

        v_delay := CASE
            WHEN v_job.attempts = 1 THEN 5
            WHEN v_job.attempts = 2 THEN 15
            ELSE 60
        END;

        UPDATE public.notification_jobs
        SET
            status = v_status,
            scheduled_at =
                now() + make_interval(
                    mins => v_delay
                ),
            last_error = LEFT(
                COALESCE(p_error, 'Error de envío'),
                1000
            ),
            claim_token = NULL,
            processing_started_at = NULL,
            updated_at = now()
        WHERE id = p_job_id;

    ELSE

        -- Fallo definitivo

        v_status := 'failed';

        UPDATE public.notification_jobs
        SET
            status = 'failed',
            last_error = LEFT(
                COALESCE(p_error, 'Error de envío'),
                1000
            ),
            claim_token = NULL,
            processing_started_at = NULL,
            updated_at = now()
        WHERE id = p_job_id;

    END IF;

    RETURN v_status;

END;
$function$;
