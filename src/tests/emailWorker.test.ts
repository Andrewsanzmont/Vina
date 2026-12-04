import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  buildSafeAppLink,
  escapeHtml,
  formatSantiagoDate,
  formatSantiagoTime,
  renderEmailFromJob,
  validateAppPublicUrl,
} from '../../supabase/functions/_shared/email-templates.ts';
import type {
  ClaimedEmailJob,
  EmailQueueRpcClient,
  EmailWorkerRuntimeEnv,
  FinishEmailJobParams,
} from '../../supabase/functions/_shared/email-types.ts';
import {
  handleEmailWorkerRequest,
  WORKER_SECRET_HEADER,
} from '../../supabase/functions/_shared/email-worker.ts';
import { sendViaResend } from '../../supabase/functions/_shared/resend-client.ts';

const VALID_WORKER_SECRET = 'vina_connect_test_worker_secret_32_chars_min';
const VALID_APP_URL = 'https://vina-connect.onrender.com';

function buildPostRequest(
  body: Record<string, unknown> = {},
  secret: string | null = VALID_WORKER_SECRET
): Request {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (secret !== null) {
    headers[WORKER_SECRET_HEADER] = secret;
  }
  return new Request('https://example.supabase.co/functions/v1/vina-email-worker', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

function createMockRpcClient(overrides?: Partial<EmailQueueRpcClient>): {
  client: EmailQueueRpcClient;
  claimMock: ReturnType<typeof vi.fn>;
  checkMock: ReturnType<typeof vi.fn>;
  finishMock: ReturnType<typeof vi.fn>;
} {
  const claimMock = vi.fn(
    overrides?.claimEmailJobs ??
      (async () => ({ data: [] as ClaimedEmailJob[], error: null }))
  );
  const checkMock = vi.fn(
    overrides?.checkEmailJob ?? (async () => ({ valid: true, error: null }))
  );
  const finishMock = vi.fn(
    overrides?.finishEmailJob ??
      (async (_params: FinishEmailJobParams) => ({ status: 'ok', error: null }))
  );

  return {
    client: {
      claimEmailJobs: claimMock,
      checkEmailJob: checkMock,
      finishEmailJob: finishMock,
    },
    claimMock,
    checkMock,
    finishMock,
  };
}

describe('Viña Connect — Edge Function vina-email-worker & Resend (Mocks sin envíos reales)', () => {
  it('1. Autorización: rechaza métodos distintos a POST, secreto faltante/inválido, falta de secreto en backend y no expone CORS abierto', async () => {
    const baseEnv: EmailWorkerRuntimeEnv = {
      EMAIL_WORKER_MODE: 'disabled',
      EMAIL_WORKER_SECRET: VALID_WORKER_SECRET,
    };

    const getReq = new Request('https://example.supabase.co/functions/v1/vina-email-worker', {
      method: 'GET',
      headers: { [WORKER_SECRET_HEADER]: VALID_WORKER_SECRET },
    });
    const resGet = await handleEmailWorkerRequest(getReq, { env: baseEnv });
    expect(resGet.status).toBe(405);
    expect(resGet.headers.get('Access-Control-Allow-Origin')).toBeNull();

    const resMissingHeader = await handleEmailWorkerRequest(buildPostRequest({}, null), {
      env: baseEnv,
    });
    expect(resMissingHeader.status).toBe(401);

    const resWrongHeader = await handleEmailWorkerRequest(
      buildPostRequest({}, 'wrong-secret-value-123456'),
      { env: baseEnv }
    );
    expect(resWrongHeader.status).toBe(401);

    const resUnconfigured = await handleEmailWorkerRequest(buildPostRequest({}), {
      env: { EMAIL_WORKER_MODE: 'disabled', EMAIL_WORKER_SECRET: 'short' },
    });
    expect(resUnconfigured.status).toBe(503);
  });

  it('2. Modo disabled (por defecto): no reclama trabajos ni llama a Resend', async () => {
    const rpc = createMockRpcClient();
    const fetchMock = vi.fn();

    const resDefault = await handleEmailWorkerRequest(buildPostRequest({}), {
      env: {
        EMAIL_WORKER_SECRET: VALID_WORKER_SECRET,
      },
      createRpcClient: () => rpc.client,
      fetchFn: fetchMock,
    });

    expect(resDefault.status).toBe(200);
    const body = (await resDefault.json()) as Record<string, unknown>;
    expect(body.ok).toBe(true);
    expect(body.mode).toBe('disabled');
    expect(body.claimed).toBe(0);
    expect(body.sent).toBe(0);
    expect(rpc.claimMock).not.toHaveBeenCalled();
    expect(rpc.checkMock).not.toHaveBeenCalled();
    expect(rpc.finishMock).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('3. Modo test: envía solo a EMAIL_TEST_RECIPIENT con datos sintéticos, bloquea override de destinatario y nunca toca notification_jobs', async () => {
    const rpc = createMockRpcClient();
    const fetchMock = vi.fn(
      async (_url: string | URL | Request, _init?: RequestInit) => {
        return new Response(JSON.stringify({ id: 're_msg_test_123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    );

    const testEnv: EmailWorkerRuntimeEnv = {
      EMAIL_WORKER_MODE: 'test',
      EMAIL_WORKER_SECRET: VALID_WORKER_SECRET,
      RESEND_API_KEY: 're_mock_only_never_real',
      EMAIL_FROM: 'Viña Connect <onboarding@resend.dev>',
      EMAIL_TEST_RECIPIENT: 'qa-autorizado@iglesia.example',
      APP_PUBLIC_URL: VALID_APP_URL,
    };

    // Bloqueo si el caller intenta especificar destinatario por HTTP
    const overrideRes = await handleEmailWorkerRequest(
      buildPostRequest({ template: 'assignment', to: 'otro@externo.example' }),
      { env: testEnv, createRpcClient: () => rpc.client, fetchFn: fetchMock }
    );
    expect(overrideRes.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();

    // Envío controlado de plantilla reminder
    const testRes = await handleEmailWorkerRequest(
      buildPostRequest({ template: 'reminder' }),
      { env: testEnv, createRpcClient: () => rpc.client, fetchFn: fetchMock }
    );
    expect(testRes.status).toBe(200);
    const json = (await testRes.json()) as Record<string, unknown>;
    expect(json.ok).toBe(true);
    expect(json.mode).toBe('test');
    expect(json.template).toBe('reminder');
    expect(json.sent).toBe(1);
    expect(json.claimed).toBe(0);
    expect(json.provider_message_id).toBe('re_msg_test_123');

    // Verificar cero modificaciones a la cola real
    expect(rpc.claimMock).not.toHaveBeenCalled();
    expect(rpc.checkMock).not.toHaveBeenCalled();
    expect(rpc.finishMock).not.toHaveBeenCalled();

    // Verificar payload enviado al mock de Resend
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, reqInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    const sentPayload = JSON.parse(String(reqInit.body)) as {
      from: string;
      to: string[];
      subject: string;
      html: string;
      text: string;
    };
    expect(sentPayload.from).toBe('Viña Connect <onboarding@resend.dev>');
    expect(sentPayload.to).toEqual(['qa-autorizado@iglesia.example']);
    expect(sentPayload.html).toContain('Hora de llegada destacada');
    expect(sentPayload.text).toContain('America/Santiago');
  });

  it('4. Modo production: flujo completo vc_claim_email_jobs -> vc_check_email_job -> Resend (Idempotency-Key) -> vc_finish_email_job, bloqueando onboarding@resend.dev', async () => {
    // Debe bloquear remitente sandbox en production
    const sandboxBlocked = await handleEmailWorkerRequest(buildPostRequest({}), {
      env: {
        EMAIL_WORKER_MODE: 'production',
        EMAIL_WORKER_SECRET: VALID_WORKER_SECRET,
        RESEND_API_KEY: 're_mock_key',
        EMAIL_FROM: 'Viña Connect <onboarding@resend.dev>',
        APP_PUBLIC_URL: VALID_APP_URL,
      },
      createRpcClient: () => createMockRpcClient().client,
    });
    expect(sandboxBlocked.status).toBe(500);

    const sampleJobs: ClaimedEmailJob[] = [
      {
        job_id: 'job-1',
        claim_token: 'claim-1',
        recipient_email: 'servidor1@example.org',
        subject: null,
        job_type: 'service_reminder',
        payload: {
          recipient_name: 'Ana <Prueba>',
          event_name: 'Culto Dominical',
          ministry_name: 'Alabanza',
          role_name: 'Voz',
          arrival_at: '2026-12-06T12:30:00Z',
          starts_at: '2026-12-06T13:30:00Z',
          location: 'Templo Central',
          action_url: '/mis-turnos',
        },
        idempotency_key: 'idem-job-1-v1',
        attempt_number: 1,
      },
      {
        job_id: 'job-2-cancelled',
        claim_token: 'claim-2',
        recipient_email: 'servidor2@example.org',
        subject: 'Turno cancelado antes del envío',
        job_type: 'new_assignment',
        payload: { event_name: 'Reunión Miércoles' },
        idempotency_key: 'idem-job-2-v1',
        attempt_number: 1,
      },
    ];

    const rpc = createMockRpcClient({
      claimEmailJobs: async (limit) => {
        expect(limit).toBe(10);
        return { data: sampleJobs, error: null };
      },
      checkEmailJob: async (jobId) => {
        if (jobId === 'job-2-cancelled') {
          return { valid: false, error: null };
        }
        return { valid: true, error: null };
      },
    });

    const fetchMock = vi.fn(
      async (_url: string | URL | Request, _init?: RequestInit) => {
        return new Response(JSON.stringify({ id: 're_prod_msg_001' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    );

    const prodRes = await handleEmailWorkerRequest(buildPostRequest({ limit: 50 }), {
      env: {
        EMAIL_WORKER_MODE: 'production',
        EMAIL_WORKER_SECRET: VALID_WORKER_SECRET,
        RESEND_API_KEY: 're_mock_prod_key',
        EMAIL_FROM: 'Viña Connect <notificaciones@iglesia-ejemplo.cl>',
        APP_PUBLIC_URL: VALID_APP_URL,
      },
      createRpcClient: () => rpc.client,
      fetchFn: fetchMock,
    });

    expect(prodRes.status).toBe(200);
    const summary = (await prodRes.json()) as Record<string, unknown>;
    expect(summary.ok).toBe(true);
    expect(summary.claimed).toBe(2);
    expect(summary.sent).toBe(1);
    expect(summary.skipped_invalidated).toBe(1);
    expect(summary.failed_retryable).toBe(0);
    expect(summary.failed_permanent).toBe(0);

    // Solo debe haberse enviado job-1; job-2-cancelled fue saltado sin sobrescribir cancelación
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers['Idempotency-Key']).toBe('idem-job-1-v1');

    expect(rpc.finishMock).toHaveBeenCalledTimes(1);
    expect(rpc.finishMock).toHaveBeenCalledWith({
      p_job_id: 'job-1',
      p_claim_token: 'claim-1',
      p_success: true,
      p_provider_message_id: 're_prod_msg_001',
      p_error: null,
      p_retryable: false,
    });
  });

  it('5. Idempotencia y clasificación de errores: temporales vs permanentes, HTTP 2xx sin id, y corte ante error global de credenciales', async () => {
    const idempotencySeen: string[] = [];
    const retryMockFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      idempotencySeen.push(headers['Idempotency-Key']);
      return new Response(JSON.stringify({ name: 'rate_limit_exceeded', message: 'Too many requests' }), {
        status: 429,
      });
    });

    const firstAttempt = await sendViaResend(
      {
        apiKey: 're_mock',
        from: 'Viña Connect <notificaciones@iglesia-ejemplo.cl>',
        to: 'user@example.org',
        subject: 'Recordatorio',
        html: '<p>Hola</p>',
        text: 'Hola',
        idempotencyKey: 'stable-idem-key-99',
      },
      { fetchFn: retryMockFetch }
    );
    const secondAttempt = await sendViaResend(
      {
        apiKey: 're_mock',
        from: 'Viña Connect <notificaciones@iglesia-ejemplo.cl>',
        to: 'user@example.org',
        subject: 'Recordatorio',
        html: '<p>Hola</p>',
        text: 'Hola',
        idempotencyKey: 'stable-idem-key-99',
      },
      { fetchFn: retryMockFetch }
    );
    expect(firstAttempt.retryable).toBe(true);
    expect(firstAttempt.category).toBe('rate_limited');
    expect(secondAttempt.retryable).toBe(true);
    expect(idempotencySeen).toEqual(['stable-idem-key-99', 'stable-idem-key-99']);

    // HTTP 2xx sin id no se marca como exitoso
    const noIdOutcome = await sendViaResend(
      {
        apiKey: 're_mock',
        from: 'Viña Connect <notificaciones@iglesia-ejemplo.cl>',
        to: 'user@example.org',
        subject: 'Test',
        html: '<p>Hi</p>',
        text: 'Hi',
        idempotencyKey: 'idem-noid',
      },
      { fetchFn: async () => new Response(JSON.stringify({}), { status: 200 }) }
    );
    expect(noIdOutcome.ok).toBe(false);
    expect(noIdOutcome.category).toBe('unconfirmed_acceptance');
    expect(noIdOutcome.retryable).toBe(true);

    // Error permanente por correo inválido
    const invalidRecipient = await sendViaResend(
      {
        apiKey: 're_mock',
        from: 'Viña Connect <notificaciones@iglesia-ejemplo.cl>',
        to: 'correo-mal-formado',
        subject: 'Test',
        html: '<p>Hi</p>',
        text: 'Hi',
        idempotencyKey: 'idem-bad-to',
      },
      { fetchFn: vi.fn() }
    );
    expect(invalidRecipient.ok).toBe(false);
    expect(invalidRecipient.category).toBe('invalid_recipient');
    expect(invalidRecipient.retryable).toBe(false);

    // Error global de credenciales detiene el lote sin agotar el resto en Resend
    const batchJobs: ClaimedEmailJob[] = [
      {
        job_id: 'j1',
        claim_token: 'c1',
        recipient_email: 'a@example.org',
        subject: 'Aviso 1',
        job_type: 'new_assignment',
        payload: {},
        idempotency_key: 'k1',
        attempt_number: 1,
      },
      {
        job_id: 'j2',
        claim_token: 'c2',
        recipient_email: 'b@example.org',
        subject: 'Aviso 2',
        job_type: 'new_assignment',
        payload: {},
        idempotency_key: 'k2',
        attempt_number: 1,
      },
    ];
    const rpc = createMockRpcClient({
      claimEmailJobs: async () => ({ data: batchJobs, error: null }),
    });
    const authFailFetch = vi.fn(async () => {
      return new Response(JSON.stringify({ name: 'invalid_api_key', message: 'API key is invalid' }), {
        status: 401,
      });
    });

    const abortedRes = await handleEmailWorkerRequest(buildPostRequest({}), {
      env: {
        EMAIL_WORKER_MODE: 'production',
        EMAIL_WORKER_SECRET: VALID_WORKER_SECRET,
        RESEND_API_KEY: 're_invalid',
        EMAIL_FROM: 'Viña Connect <notificaciones@iglesia-ejemplo.cl>',
        APP_PUBLIC_URL: VALID_APP_URL,
      },
      createRpcClient: () => rpc.client,
      fetchFn: authFailFetch,
    });
    expect(abortedRes.status).toBe(500);
    const abortedSummary = (await abortedRes.json()) as Record<string, unknown>;
    expect(abortedSummary.aborted_on_config_error).toBe(true);
    expect(abortedSummary.failed_retryable).toBe(2);
    expect(authFailFetch).toHaveBeenCalledTimes(1);
    expect(rpc.finishMock).toHaveBeenCalledTimes(2);
  });

  it('6. Plantillas HTML, texto plano, escape XSS, enlaces HTTPS y horarios en America/Santiago (verano e invierno)', () => {
    // Validación HTTPS de APP_PUBLIC_URL
    expect(validateAppPublicUrl('http://vina-connect.onrender.com').valid).toBe(false);
    expect(validateAppPublicUrl('https://localhost:3000').valid).toBe(false);
    expect(validateAppPublicUrl('https://127.0.0.1').valid).toBe(false);
    expect(validateAppPublicUrl('https://vina-connect.onrender.com/').normalizedUrl).toBe(
      'https://vina-connect.onrender.com'
    );
    expect(buildSafeAppLink('https://vina-connect.onrender.com/', '/mis-turnos')).toBe(
      'https://vina-connect.onrender.com/mis-turnos'
    );

    // Conversión America/Santiago verano (UTC-3 en diciembre) e invierno (UTC-4 en julio)
    expect(formatSantiagoTime('2026-12-06T12:30:00Z')).toBe('09:30');
    expect(formatSantiagoTime('2027-07-11T13:30:00Z')).toBe('09:30');
    expect(formatSantiagoDate('2026-12-06T12:30:00Z')).toContain('2026');

    expect(escapeHtml('<script>alert("xss")</script>')).not.toContain('<script>');

    const typesToCheck = [
      'new_assignment',
      'planning_published',
      'assignment_updated',
      'assignment_cancelled',
      'replacement_requested',
      'replacement_resolved',
      'service_reminder',
      'unknown_future_job_type',
    ];

    for (const jobType of typesToCheck) {
      const rendered = renderEmailFromJob({
        appPublicUrl: VALID_APP_URL,
        job: {
          job_type: jobType,
          subject: null,
          payload: {
            recipient_name: '<img src=x onerror=alert(1)>',
            event_name: 'Culto <Especial>',
            ministry_name: 'Alabanza',
            role_name: 'Guitarra',
            arrival_at: '2026-12-06T12:30:00Z',
            starts_at: '2026-12-06T13:30:00Z',
            location: 'Templo',
          },
        },
      });
      expect(rendered.html).not.toContain('<img src=x');
      expect(rendered.html).not.toContain('<Especial>');
      expect(rendered.html).toContain('09:30 hrs');
      expect(rendered.text).toContain('Viña Connect');
      expect(rendered.text).toContain('https://vina-connect.onrender.com/');
    }
  });

  it('7. Frontera Frontend/Render: ningún código productivo de src/ importa supabase/functions ni expone secretos, y el worker no tiene CORS abierto ni lecturas directas de notification_jobs', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const collectFiles = (dir: string): string[] => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      const files: string[] = [];
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === 'tests') continue;
          files.push(...collectFiles(full));
        } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
          files.push(full);
        }
      }
      return files;
    };

    for (const filePath of collectFiles(srcRoot)) {
      const content = fs.readFileSync(filePath, 'utf8');
      expect(content).not.toMatch(/supabase\/functions/);
      expect(content).not.toMatch(/EMAIL_WORKER_SECRET/);
      expect(content).not.toMatch(/EMAIL_TEST_RECIPIENT/);
      expect(content).not.toMatch(/RESEND_API_KEY/);
      expect(content).not.toMatch(/functions\/v1\/vina-email-worker|functions\.invoke\(['"]vina-email-worker/);
    }

    const indexTs = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/vina-email-worker/index.ts'),
      'utf8'
    );
    expect(indexTs).not.toMatch(/Access-Control-Allow-Origin/);
    expect(indexTs).not.toMatch(/\.from\(['"]notification_jobs['"]\)/);
    expect(indexTs).toContain("rpc('vc_claim_email_jobs'");
    expect(indexTs).toContain("rpc('vc_check_email_job'");
    expect(indexTs).toContain("rpc('vc_finish_email_job'");

    const envExample = fs.readFileSync(path.resolve(process.cwd(), '.env.example'), 'utf8');
    expect(envExample).not.toMatch(/RESEND_API_KEY|EMAIL_WORKER_SECRET|service_role/i);

    const pkg = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')
    ) as { scripts: Record<string, string> };
    expect(pkg.scripts.build).toBe('tsc --noEmit && vite build');
    expect(pkg.scripts.start).toBeUndefined();
  });
});
