import {
  buildSyntheticTestJob,
  DEFAULT_TEST_EMAIL_FROM,
  renderEmailFromJob,
  TEST_EMAIL_TEMPLATE_CHOICES,
  validateAppPublicUrl,
} from './email-templates.ts';
import type {
  ClaimedEmailJob,
  EmailQueueRpcClient,
  EmailWorkerMode,
  EmailWorkerRuntimeEnv,
  EmailWorkerSummary,
  TestEmailTemplateChoice,
} from './email-types.ts';
import {
  type FetchLike,
  isResendSandboxSender,
  isValidEmailAddress,
  isValidSenderAddress,
  sendViaResend,
} from './resend-client.ts';

export const WORKER_SECRET_HEADER = 'x-worker-secret';
export const MAX_PRODUCTION_BATCH_LIMIT = 10;
const MIN_WORKER_SECRET_LENGTH = 16;

export interface EmailWorkerDependencies {
  env: EmailWorkerRuntimeEnv;
  createRpcClient?: () => EmailQueueRpcClient | null;
  fetchFn?: FetchLike;
}

function jsonResponse(body: EmailWorkerSummary, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function constantTimeSecretEqual(
  provided: string,
  expected: string
): Promise<boolean> {
  const encoder = new TextEncoder();
  const [digestA, digestB] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(provided)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ]);
  const bytesA = new Uint8Array(digestA);
  const bytesB = new Uint8Array(digestB);
  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

export function parseWorkerMode(rawMode: string | undefined): {
  valid: boolean;
  mode: EmailWorkerMode | 'invalid';
} {
  const normalized = (rawMode ?? '').trim().toLowerCase();
  if (!normalized) {
    return { valid: true, mode: 'disabled' };
  }
  if (
    normalized === 'disabled' ||
    normalized === 'test' ||
    normalized === 'production'
  ) {
    return { valid: true, mode: normalized };
  }
  return { valid: false, mode: 'invalid' };
}

function hasDisallowedRecipientOverride(body: Record<string, unknown>): boolean {
  const forbiddenKeys = [
    'to',
    'recipient',
    'recipient_email',
    'recipients',
    'cc',
    'bcc',
    'email',
  ];
  return forbiddenKeys.some((key) =>
    Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined
  );
}

async function parseJsonRequestBody(
  req: Request
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false }> {
  const raw = await req.text();
  if (!raw.trim()) {
    return { ok: true, data: {} };
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return { ok: false };
  }
}

/**
 * Orquestador principal de la Edge Function vina-email-worker.
 * Ejecuta exclusivamente en backend con validación de secreto privado.
 */
export async function handleEmailWorkerRequest(
  req: Request,
  deps: EmailWorkerDependencies
): Promise<Response> {
  // Rechazar cualquier método distinto a POST y evitar CORS abierto.
  if (req.method !== 'POST') {
    return jsonResponse(
      {
        ok: false,
        mode: parseWorkerMode(deps.env.EMAIL_WORKER_MODE).mode,
        status: 'method_not_allowed',
        error_code: 'method_not_allowed',
        message: 'Método no permitido. Utiliza POST con encabezado privado autorizado.',
      },
      405
    );
  }

  // 1. Validación estricta del secreto exclusivo de backend (fail-closed)
  const configuredSecret = deps.env.EMAIL_WORKER_SECRET?.trim() ?? '';
  if (configuredSecret.length < MIN_WORKER_SECRET_LENGTH) {
    return jsonResponse(
      {
        ok: false,
        mode: parseWorkerMode(deps.env.EMAIL_WORKER_MODE).mode,
        status: 'worker_secret_missing',
        error_code: 'worker_secret_not_configured',
        message:
          'EMAIL_WORKER_SECRET no está configurado o no cumple el mínimo de seguridad.',
      },
      503
    );
  }

  const providedSecret = req.headers.get(WORKER_SECRET_HEADER)?.trim() ?? '';
  if (!providedSecret) {
    return jsonResponse(
      {
        ok: false,
        mode: parseWorkerMode(deps.env.EMAIL_WORKER_MODE).mode,
        status: 'unauthorized',
        error_code: 'missing_worker_secret',
        message: 'Solicitud no autorizada.',
      },
      401
    );
  }

  const isAuthorized = await constantTimeSecretEqual(providedSecret, configuredSecret);
  if (!isAuthorized) {
    return jsonResponse(
      {
        ok: false,
        mode: parseWorkerMode(deps.env.EMAIL_WORKER_MODE).mode,
        status: 'unauthorized',
        error_code: 'invalid_worker_secret',
        message: 'Solicitud no autorizada.',
      },
      401
    );
  }

  // 2. Resolver modo de operación
  const modeResolution = parseWorkerMode(deps.env.EMAIL_WORKER_MODE);
  if (!modeResolution.valid || modeResolution.mode === 'invalid') {
    return jsonResponse(
      {
        ok: false,
        mode: 'invalid',
        status: 'invalid_mode',
        error_code: 'invalid_email_worker_mode',
        message:
          'EMAIL_WORKER_MODE tiene un valor no reconocido. Valores válidos: disabled, test, production.',
      },
      500
    );
  }

  const mode = modeResolution.mode;

  if (mode === 'disabled') {
    return jsonResponse(
      {
        ok: true,
        mode: 'disabled',
        status: 'disabled',
        claimed: 0,
        sent: 0,
        message:
          'El worker de correos se encuentra deshabilitado (EMAIL_WORKER_MODE=disabled).',
      },
      200
    );
  }

  const bodyResult = await parseJsonRequestBody(req);
  if (!bodyResult.ok) {
    return jsonResponse(
      {
        ok: false,
        mode,
        status: 'invalid_body',
        error_code: 'invalid_json_body',
        message: 'El cuerpo JSON de la petición es inválido.',
      },
      400
    );
  }

  if (hasDisallowedRecipientOverride(bodyResult.data)) {
    return jsonResponse(
      {
        ok: false,
        mode,
        status: 'forbidden_recipient_override',
        error_code: 'recipient_override_not_allowed',
        message:
          'No está permitido indicar destinatarios por HTTP. El destino proviene exclusivamente del backend.',
      },
      400
    );
  }

  // Validar APP_PUBLIC_URL HTTPS antes de construir enlaces
  const appUrlValidation = validateAppPublicUrl(deps.env.APP_PUBLIC_URL);
  if (!appUrlValidation.valid || !appUrlValidation.normalizedUrl) {
    return jsonResponse(
      {
        ok: false,
        mode,
        status: 'invalid_configuration',
        error_code: 'invalid_app_public_url',
        message: appUrlValidation.error ?? 'APP_PUBLIC_URL inválida.',
      },
      500
    );
  }
  const appPublicUrl = appUrlValidation.normalizedUrl;

  const resendApiKey = deps.env.RESEND_API_KEY?.trim() ?? '';
  if (!resendApiKey) {
    return jsonResponse(
      {
        ok: false,
        mode,
        status: 'invalid_configuration',
        error_code: 'missing_resend_api_key',
        message: 'RESEND_API_KEY no está configurada en los secretos del backend.',
      },
      500
    );
  }

  // 3. MODO TEST: datos 100% sintéticos, destinatario fijo EMAIL_TEST_RECIPIENT, nunca toca notification_jobs
  if (mode === 'test') {
    const testRecipient = deps.env.EMAIL_TEST_RECIPIENT?.trim() ?? '';
    if (!isValidEmailAddress(testRecipient)) {
      return jsonResponse(
        {
          ok: false,
          mode: 'test',
          status: 'invalid_configuration',
          error_code: 'invalid_test_recipient',
          message:
            'EMAIL_TEST_RECIPIENT debe configurarse con una dirección válida en Supabase Secrets.',
        },
        500
      );
    }

    const configuredFrom = deps.env.EMAIL_FROM?.trim() || DEFAULT_TEST_EMAIL_FROM;
    if (!isValidSenderAddress(configuredFrom)) {
      return jsonResponse(
        {
          ok: false,
          mode: 'test',
          status: 'invalid_configuration',
          error_code: 'invalid_email_from',
          message: 'EMAIL_FROM no tiene un formato de remitente válido.',
        },
        500
      );
    }

    const requestedTemplate = bodyResult.data.template;
    let templateChoice: TestEmailTemplateChoice = 'assignment';
    if (requestedTemplate !== undefined) {
      if (
        typeof requestedTemplate !== 'string' ||
        !TEST_EMAIL_TEMPLATE_CHOICES.includes(requestedTemplate as TestEmailTemplateChoice)
      ) {
        return jsonResponse(
          {
            ok: false,
            mode: 'test',
            status: 'invalid_template',
            error_code: 'invalid_test_template',
            message: `La plantilla de prueba debe ser una de: ${TEST_EMAIL_TEMPLATE_CHOICES.join(', ')}.`,
          },
          400
        );
      }
      templateChoice = requestedTemplate as TestEmailTemplateChoice;
    }

    const syntheticJob = buildSyntheticTestJob(templateChoice);
    const rendered = renderEmailFromJob({
      job: syntheticJob,
      appPublicUrl,
    });

    const idempotencyKey =
      typeof bodyResult.data.idempotency_key === 'string' &&
      bodyResult.data.idempotency_key.trim().length > 0
        ? `test-${bodyResult.data.idempotency_key.trim()}`
        : `test-${templateChoice}-${crypto.randomUUID()}`;

    const outcome = await sendViaResend(
      {
        apiKey: resendApiKey,
        from: configuredFrom,
        to: testRecipient,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        idempotencyKey,
      },
      { fetchFn: deps.fetchFn }
    );

    if (!outcome.ok) {
      return jsonResponse(
        {
          ok: false,
          mode: 'test',
          status: 'test_send_failed',
          template: templateChoice,
          sent: 0,
          provider_message_id: null,
          error_code: outcome.category ?? 'send_failed',
          message:
            outcome.safeErrorMessage ??
            'No se pudo enviar el correo de prueba mediante Resend.',
        },
        outcome.httpStatus && outcome.httpStatus >= 500 ? 502 : 422
      );
    }

    return jsonResponse(
      {
        ok: true,
        mode: 'test',
        status: 'test_sent',
        template: templateChoice,
        claimed: 0,
        sent: 1,
        provider_message_id: outcome.providerMessageId,
        message:
          'Prueba controlada ejecutada con datos sintéticos hacia EMAIL_TEST_RECIPIENT sin tocar notification_jobs.',
      },
      200
    );
  }

  // 4. MODO PRODUCTION: procesamiento real controlado sobre vc_claim_email_jobs / vc_check_email_job / vc_finish_email_job
  const productionFrom = deps.env.EMAIL_FROM?.trim() ?? '';
  if (!isValidSenderAddress(productionFrom) || isResendSandboxSender(productionFrom)) {
    return jsonResponse(
      {
        ok: false,
        mode: 'production',
        status: 'invalid_configuration',
        error_code: 'invalid_production_sender',
        message:
          'En modo production, EMAIL_FROM debe usar un remitente del dominio verificado (no onboarding@resend.dev).',
      },
      500
    );
  }

  const rpcClient = deps.createRpcClient ? deps.createRpcClient() : null;
  if (!rpcClient) {
    return jsonResponse(
      {
        ok: false,
        mode: 'production',
        status: 'invalid_configuration',
        error_code: 'missing_supabase_backend_client',
        message: 'Credenciales de backend de Supabase no disponibles.',
      },
      500
    );
  }

  const requestedLimit =
    typeof bodyResult.data.limit === 'number' && Number.isFinite(bodyResult.data.limit)
      ? Math.trunc(bodyResult.data.limit)
      : MAX_PRODUCTION_BATCH_LIMIT;
  const effectiveLimit = Math.max(
    1,
    Math.min(MAX_PRODUCTION_BATCH_LIMIT, requestedLimit)
  );

  const claimResult = await rpcClient.claimEmailJobs(effectiveLimit);
  if (claimResult.error) {
    return jsonResponse(
      {
        ok: false,
        mode: 'production',
        status: 'claim_failed',
        error_code: 'vc_claim_email_jobs_failed',
        message: 'Error al reclamar trabajos de correo en Supabase.',
      },
      500
    );
  }

  const jobs = claimResult.data;
  let sentCount = 0;
  let skippedInvalidatedCount = 0;
  let failedRetryableCount = 0;
  let failedPermanentCount = 0;
  let finishErrorCount = 0;
  let abortedOnConfigError = false;

  for (let i = 0; i < jobs.length; i++) {
    const job: ClaimedEmailJob = jobs[i];

    // Si ocurrió un error global (credenciales o dominio), liberar trabajos restantes sin llamar a Resend
    if (abortedOnConfigError) {
      const releaseRes = await rpcClient.finishEmailJob({
        p_job_id: job.job_id,
        p_claim_token: job.claim_token,
        p_success: false,
        p_provider_message_id: null,
        p_error: 'Procesamiento detenido por error global de configuración.',
        p_retryable: true,
      });
      if (releaseRes.error) {
        finishErrorCount += 1;
      } else {
        failedRetryableCount += 1;
      }
      continue;
    }

    if (!job.idempotency_key || !job.idempotency_key.trim()) {
      const finishMissingKey = await rpcClient.finishEmailJob({
        p_job_id: job.job_id,
        p_claim_token: job.claim_token,
        p_success: false,
        p_provider_message_id: null,
        p_error: 'El trabajo no posee idempotency_key.',
        p_retryable: false,
      });
      if (finishMissingKey.error) finishErrorCount += 1;
      else failedPermanentCount += 1;
      continue;
    }

    // Construir plantilla antes de la verificación final
    let rendered;
    try {
      rendered = renderEmailFromJob({ job, appPublicUrl });
    } catch {
      const finishRenderErr = await rpcClient.finishEmailJob({
        p_job_id: job.job_id,
        p_claim_token: job.claim_token,
        p_success: false,
        p_provider_message_id: null,
        p_error: 'Error al construir plantilla de correo.',
        p_retryable: false,
      });
      if (finishRenderErr.error) finishErrorCount += 1;
      else failedPermanentCount += 1;
      continue;
    }

    // Comprobar vigencia inmediatamente antes de enviar vía Resend
    const validity = await rpcClient.checkEmailJob(job.job_id, job.claim_token);
    if (validity.error) {
      const finishCheckErr = await rpcClient.finishEmailJob({
        p_job_id: job.job_id,
        p_claim_token: job.claim_token,
        p_success: false,
        p_provider_message_id: null,
        p_error: 'Error temporal al verificar vigencia en vc_check_email_job.',
        p_retryable: true,
      });
      if (finishCheckErr.error) finishErrorCount += 1;
      else failedRetryableCount += 1;
      continue;
    }

    if (!validity.valid) {
      // Trabajo cancelado, invalidado por preferencias o claim expirado: no enviar ni sobrescribir cancelación.
      skippedInvalidatedCount += 1;
      continue;
    }

    const sendOutcome = await sendViaResend(
      {
        apiKey: resendApiKey,
        from: productionFrom,
        to: job.recipient_email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        idempotencyKey: job.idempotency_key,
      },
      { fetchFn: deps.fetchFn }
    );

    const finishOutcome = await rpcClient.finishEmailJob({
      p_job_id: job.job_id,
      p_claim_token: job.claim_token,
      p_success: sendOutcome.ok,
      p_provider_message_id: sendOutcome.ok ? sendOutcome.providerMessageId : null,
      p_error: sendOutcome.ok ? null : sendOutcome.safeErrorMessage,
      p_retryable: sendOutcome.ok ? false : sendOutcome.retryable,
    });

    if (finishOutcome.error) {
      finishErrorCount += 1;
      // Log técnico sin PII ni secretos para posible reconciliación manual por job_id / message_id
      console.error('[vina-email-worker] vc_finish_email_job_failed', {
        job_id: job.job_id,
        attempt_number: job.attempt_number,
        provider_accepted: sendOutcome.ok,
        provider_message_id: sendOutcome.providerMessageId,
      });
    }

    if (sendOutcome.ok) {
      sentCount += 1;
    } else if (sendOutcome.retryable) {
      failedRetryableCount += 1;
    } else {
      failedPermanentCount += 1;
    }

    if (!sendOutcome.ok && sendOutcome.globalConfigAbort) {
      abortedOnConfigError = true;
    }
  }

  return jsonResponse(
    {
      ok: !abortedOnConfigError && finishErrorCount === 0,
      mode: 'production',
      status: abortedOnConfigError ? 'aborted_config_error' : 'completed',
      claimed: jobs.length,
      sent: sentCount,
      skipped_invalidated: skippedInvalidatedCount,
      failed_retryable: failedRetryableCount,
      failed_permanent: failedPermanentCount,
      finish_errors: finishErrorCount,
      aborted_on_config_error: abortedOnConfigError,
      message: abortedOnConfigError
        ? 'Procesamiento detenido por error global de configuración de Resend.'
        : 'Lote procesado correctamente.',
    },
    abortedOnConfigError ? 500 : 200
  );
}
