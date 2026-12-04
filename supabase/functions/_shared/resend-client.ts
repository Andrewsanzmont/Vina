import type {
  ResendErrorCategory,
  ResendSendOutcome,
  ResendSendRequest,
} from './email-types.ts';

const RESEND_EMAILS_ENDPOINT = 'https://api.resend.com/emails';
const DEFAULT_REQUEST_TIMEOUT_MS = 12_000;

export function extractEmailAddress(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const angleMatch = trimmed.match(/<([^<>]+)>$/);
  const candidate = (angleMatch ? angleMatch[1] : trimmed).trim();
  return candidate.length > 0 ? candidate : null;
}

export function isValidEmailAddress(email: string | undefined | null): boolean {
  const extracted = extractEmailAddress(email);
  if (!extracted) return false;
  if (extracted.length > 254) return false;
  if (/[\r\n\0]/.test(extracted)) return false;
  return /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>().]{2,}$/.test(extracted);
}

export function isValidSenderAddress(sender: string | undefined | null): boolean {
  if (!sender) return false;
  const trimmed = sender.trim();
  if (!trimmed || /[\r\n\0]/.test(trimmed)) return false;
  return isValidEmailAddress(trimmed);
}

export function isResendSandboxSender(sender: string | undefined | null): boolean {
  const addr = extractEmailAddress(sender)?.toLowerCase() ?? '';
  return addr === 'onboarding@resend.dev' || addr.endsWith('@resend.dev');
}

function classifyResendHttpFailure(
  status: number,
  providerName: string,
  providerMessage: string
): {
  category: ResendErrorCategory;
  retryable: boolean;
  globalConfigAbort: boolean;
  safeErrorMessage: string;
} {
  const lowerName = providerName.toLowerCase();
  const lowerMsg = providerMessage.toLowerCase();

  if (
    status === 401 ||
    lowerName.includes('invalid_api_key') ||
    lowerName.includes('missing_api_key') ||
    lowerMsg.includes('api key is invalid')
  ) {
    return {
      category: 'invalid_credentials',
      retryable: true,
      globalConfigAbort: true,
      safeErrorMessage: `Resend (${status}): credenciales inválidas o revocadas.`,
    };
  }

  if (
    status === 403 ||
    lowerMsg.includes('verify a domain') ||
    lowerMsg.includes('domain is not verified') ||
    lowerMsg.includes('only send testing emails to your own email address') ||
    lowerMsg.includes('not verified')
  ) {
    return {
      category: 'unauthorized_domain',
      retryable: true,
      globalConfigAbort: true,
      safeErrorMessage: `Resend (${status}): remitente o dominio no autorizado/verificado.`,
    };
  }

  if (status === 429 || lowerName.includes('rate_limit')) {
    return {
      category: 'rate_limited',
      retryable: true,
      globalConfigAbort: false,
      safeErrorMessage: 'Resend (429): límite temporal de solicitudes alcanzado.',
    };
  }

  if (status === 408 || status >= 500) {
    return {
      category: 'provider_temporary',
      retryable: true,
      globalConfigAbort: false,
      safeErrorMessage: `Resend (${status}): error temporal del proveedor.`,
    };
  }

  if (
    (status === 400 || status === 422) &&
    (lowerMsg.includes('invalid `to`') ||
      lowerMsg.includes('invalid recipient') ||
      lowerMsg.includes('to field') ||
      lowerMsg.includes('email address'))
  ) {
    return {
      category: 'invalid_recipient',
      retryable: false,
      globalConfigAbort: false,
      safeErrorMessage: `Resend (${status}): dirección de destino inválida.`,
    };
  }

  if (status >= 400 && status < 500) {
    return {
      category: 'permanent_provider_error',
      retryable: false,
      globalConfigAbort: false,
      safeErrorMessage: `Resend (${status}): rechazo permanente de solicitud (${providerName || 'validation_error'}).`,
    };
  }

  return {
    category: 'unknown_error',
    retryable: true,
    globalConfigAbort: false,
    safeErrorMessage: `Resend (${status}): respuesta inesperada del proveedor.`,
  };
}

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit
) => Promise<Response>;

/**
 * Envía un correo transaccional mediante la API REST de Resend usando Idempotency-Key.
 * Nunca registra ni expone la API key, destinatarios completos ni el cuerpo HTML en logs.
 */
export async function sendViaResend(
  request: ResendSendRequest,
  options?: {
    fetchFn?: FetchLike;
    timeoutMs?: number;
  }
): Promise<ResendSendOutcome> {
  if (!request.apiKey?.trim()) {
    return {
      ok: false,
      providerMessageId: null,
      category: 'invalid_credentials',
      retryable: true,
      globalConfigAbort: true,
      safeErrorMessage: 'RESEND_API_KEY no configurada en secretos del backend.',
      httpStatus: null,
    };
  }

  if (!isValidSenderAddress(request.from)) {
    return {
      ok: false,
      providerMessageId: null,
      category: 'unauthorized_domain',
      retryable: true,
      globalConfigAbort: true,
      safeErrorMessage: 'EMAIL_FROM inválido o mal formado.',
      httpStatus: null,
    };
  }

  if (!isValidEmailAddress(request.to)) {
    return {
      ok: false,
      providerMessageId: null,
      category: 'invalid_recipient',
      retryable: false,
      globalConfigAbort: false,
      safeErrorMessage: 'Dirección de destinatario con formato inválido.',
      httpStatus: null,
    };
  }

  if (!request.idempotencyKey?.trim()) {
    return {
      ok: false,
      providerMessageId: null,
      category: 'permanent_provider_error',
      retryable: false,
      globalConfigAbort: false,
      safeErrorMessage: 'Falta idempotency_key obligatorio para el envío seguro.',
      httpStatus: null,
    };
  }

  const fetchImpl = options?.fetchFn ?? fetch;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(RESEND_EMAILS_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${request.apiKey.trim()}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': request.idempotencyKey.trim(),
      },
      body: JSON.stringify({
        from: request.from.trim(),
        to: [extractEmailAddress(request.to) ?? request.to.trim()],
        subject: request.subject,
        html: request.html,
        text: request.text,
      }),
      signal: controller.signal,
    });

    let parsedBody: Record<string, unknown> | null = null;
    try {
      parsedBody = (await response.json()) as Record<string, unknown>;
    } catch {
      parsedBody = null;
    }

    if (response.ok) {
      const id =
        parsedBody && typeof parsedBody.id === 'string' && parsedBody.id.trim().length > 0
          ? parsedBody.id.trim()
          : null;

      if (!id) {
        return {
          ok: false,
          providerMessageId: null,
          category: 'unconfirmed_acceptance',
          retryable: true,
          globalConfigAbort: false,
          safeErrorMessage:
            'Resend respondió HTTP 2xx sin identificador de mensaje confirmado.',
          httpStatus: response.status,
        };
      }

      return {
        ok: true,
        providerMessageId: id,
        category: null,
        retryable: false,
        globalConfigAbort: false,
        safeErrorMessage: null,
        httpStatus: response.status,
      };
    }

    const providerName =
      parsedBody && typeof parsedBody.name === 'string' ? parsedBody.name : '';
    const providerMessage =
      parsedBody && typeof parsedBody.message === 'string' ? parsedBody.message : '';

    const classified = classifyResendHttpFailure(
      response.status,
      providerName,
      providerMessage
    );

    return {
      ok: false,
      providerMessageId: null,
      category: classified.category,
      retryable: classified.retryable,
      globalConfigAbort: classified.globalConfigAbort,
      safeErrorMessage: classified.safeErrorMessage,
      httpStatus: response.status,
    };
  } catch (err) {
    const isAbort =
      err instanceof Error &&
      (err.name === 'AbortError' || err.message.toLowerCase().includes('abort'));
    return {
      ok: false,
      providerMessageId: null,
      category: 'network_timeout',
      retryable: true,
      globalConfigAbort: false,
      safeErrorMessage: isAbort
        ? 'Tiempo de espera agotado al conectar con Resend.'
        : 'Error temporal de red al conectar con Resend.',
      httpStatus: null,
    };
  } finally {
    clearTimeout(timeoutId);
  }
}
