import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  buildSafeAppLink,
  buildSyntheticTestJob,
  escapeHtml,
  formatPublicationPeriod,
  formatSantiagoDate,
  formatSantiagoTime,
  getNextWeekdayInSantiago,
  INSTITUTIONAL_LOGO_URL,
  isValidUuid,
  renderEmailFromJob,
  resolveEmailTemplateKind,
  TEST_EMAIL_TEMPLATE_CHOICES,
  validateAppPublicUrl,
} from '../../supabase/functions/_shared/email-templates.ts';
import {
  mergeNotificationPreferencesJson,
  normalizeNotificationPreferences,
} from '../services/supabase/supabaseAuthService.ts';
import { formatNotificationTypeLabel } from '../services/supabase/supabaseNotificationsService.ts';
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
    expect(sentPayload.html).toMatch(/Hora de llegada/i);
    expect(sentPayload.html).not.toMatch(/hora de llegada destacada/i);
    expect(sentPayload.html).toContain('10:00 hrs');
    expect(sentPayload.html).toMatch(/Domingo/i);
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

  it('8. Rediseño 13G.7: las 11 plantillas incluyen logo verificado, identidad, preheader, dark mode, responsive, enlaces del pie, copia oficial y sin "48 horas"', () => {
    const appUrl = 'https://vinaconnect.cl';
    const expectedAccentByKind: Record<string, string> = {
      new_assignment: '#DC8541',
      planning_published: '#DC8541',
      service_reminder: '#DC8541',
      assignment_updated: '#B4690E',
      reconfirmation_required: '#B4690E',
      assignment_cancelled: '#B8423E',
      replacement_requested: '#B4690E',
      replacement_approved: '#1F7A4D',
      replacement_rejected: '#B8423E',
      replacement_assigned: '#1F7A4D',
      assignment_rejected: '#B4690E',
      generic: '#5C534C',
    };

    expect(TEST_EMAIL_TEMPLATE_CHOICES).toHaveLength(12);

    for (const choice of TEST_EMAIL_TEMPLATE_CHOICES) {
      const job = buildSyntheticTestJob(choice);
      const rendered = renderEmailFromJob({ job, appPublicUrl: appUrl });

      // Logo HTTPS verificado, tamaño 52x52, alt y texto visible
      expect(rendered.html).toContain(`src="${INSTITUTIONAL_LOGO_URL}"`);
      expect(rendered.html).toContain('width="52" height="52"');
      expect(rendered.html).toContain('alt="Viña Connect — Iglesia Viña Los Ángeles"');
      expect(rendered.html).toContain('Viña Connect');
      expect(rendered.html).toContain('Iglesia Viña Los Ángeles');

      // Preheader, soporte dark mode y responsive móvil
      expect(rendered.preheader.length).toBeGreaterThan(15);
      expect(rendered.html).toContain(escapeHtml(rendered.preheader));
      expect(rendered.html).toContain('prefers-color-scheme: dark');
      expect(rendered.html).toContain('max-width: 520px');
      expect(rendered.html).toContain('max-width:600px');

      // Color secundario por categoría
      expect(rendered.html).toContain(expectedAccentByKind[rendered.templateKind]);

      // Etiqueta correcta y cero menciones a "48 horas"
      expect(rendered.html).not.toMatch(/hora de llegada destacada/i);
      expect(rendered.html).not.toMatch(/48\s*horas/i);
      expect(rendered.text).not.toMatch(/48\s*horas/i);

      // Enlaces obligatorios del pie de página con HTTPS
      const footerLinks = [
        `${appUrl}/perfil#preferencias`,
        `${appUrl}/privacidad`,
        `${appUrl}/terminos`,
        `${appUrl}/`,
      ];
      for (const link of footerLinks) {
        expect(rendered.html).toContain(link);
        expect(rendered.text).toContain(link);
      }

      // Versión texto plano completa
      expect(rendered.text).toContain('VIÑA CONNECT — IGLESIA VIÑA LOS ÁNGELES');
      expect(rendered.text).toContain('Este correo fue generado automáticamente por Viña Connect.');
      expect(rendered.text).toContain('Puedes administrar tus preferencias de notificación desde tu perfil.');
      expect(rendered.text).toContain('Horario de referencia: America/Santiago');

      // Hora de llegada aparece a lo sumo una vez en el cuerpo visible (sin duplicar entre bloque destacado y tabla)
      const visibleHtml = rendered.html.replace(
        /<div[^>]*mso-hide:all[^>]*>[\s\S]*?<\/div>/i,
        ''
      );
      const arrivalMatches = visibleHtml.match(/Hora de llegada/gi) ?? [];
      expect(arrivalMatches.length).toBeLessThanOrEqual(1);

      // Sin texto crudo inválido
      expect(rendered.html).not.toMatch(/\b(undefined|null|NaN)\b/);
      expect(rendered.text).not.toMatch(/\b(undefined|null|NaN)\b/);
    }

    // Copy oficial exacto de nueva asignación
    const assignmentRendered = renderEmailFromJob({
      job: buildSyntheticTestJob('assignment'),
      appPublicUrl: appUrl,
    });
    expect(assignmentRendered.html).toContain('¡Tienes un nuevo turno de servicio!');
    expect(assignmentRendered.html).toContain(
      'Queremos invitarte a servir junto a nosotros en nuestra próxima reunión. Te compartimos los detalles de tu asignación para que puedas organizarte y confirmar tu participación.'
    );
    expect(assignmentRendered.html).toContain(
      '¡Gracias por poner tus dones y tu tiempo al servicio de nuestra comunidad!'
    );

    // Copy oficial exacto de recordatorio
    const reminderRendered = renderEmailFromJob({
      job: buildSyntheticTestJob('reminder'),
      appPublicUrl: appUrl,
    });
    expect(reminderRendered.html).toContain('¡Tu próximo servicio se acerca!');
    expect(reminderRendered.html).toContain(
      'Queremos recordarte tu próxima participación en el equipo de servicio. Revisa los detalles y recuerda llegar a la hora indicada para que podamos prepararnos juntos.'
    );
    expect(reminderRendered.html).toContain(
      '¡Gracias por ser parte de lo que Dios está haciendo en nuestra iglesia!'
    );
  });

  it('9. Datos completos e incompletos: omite campos vacíos, no duplica Fecha ni Hora de llegada, y alterna Horario del servicio vs Hora de inicio', () => {
    const appUrl = 'https://vinaconnect.cl';

    // Completo: con ends_at y subarea -> muestra "Horario del servicio", "Subárea", una sola "Hora de llegada"
    const full = renderEmailFromJob({
      appPublicUrl: appUrl,
      job: {
        job_type: 'new_assignment',
        subject: null,
        payload: {
          recipient_name: 'Ana Pérez',
          event_name: 'Reunión Dominical',
          ministry_name: 'Alabanza',
          subarea_name: 'Voz',
          team_name: 'Equipo A',
          role_name: 'Voz Principal',
          arrival_at: '2026-12-06T13:00:00Z',
          starts_at: '2026-12-06T14:00:00Z',
          ends_at: '2026-12-06T16:00:00Z',
          location: 'Templo Principal',
        },
      },
    });
    expect(full.html).toContain('Hola, Ana Pérez.');
    expect(full.html).toContain('Subárea');
    expect(full.html).toContain('Horario del servicio');
    expect(full.html).toContain('11:00 – 13:00 hrs');
    expect(full.html).not.toContain('Hora de inicio');
    expect((full.html.match(/Hora de llegada/gi) ?? []).length).toBe(1);
    expect((full.html.match(/Domingo/gi) ?? []).length).toBe(1);

    // Mínimo/incompleto: sin nombre, sin ends_at, sin arrival_at, sin subarea/team/role/location
    const minimal = renderEmailFromJob({
      appPublicUrl: appUrl,
      job: {
        job_type: 'new_assignment',
        subject: null,
        payload: {
          recipient_name: '   ',
          event_name: 'Reunión Especial',
          ministry_name: null,
          subarea_name: '',
          team_name: undefined,
          role_name: '',
          starts_at: '2026-12-06T14:00:00Z',
          location: null,
        },
      },
    });
    expect(minimal.html).toContain('Hola.');
    expect(minimal.html).toContain('Hora de inicio');
    expect(minimal.html).toContain('11:00 hrs');
    expect(minimal.html).not.toContain('Horario del servicio');
    expect(minimal.html).not.toContain('Hora de llegada');
    expect(minimal.html).not.toContain('Ministerio');
    expect(minimal.html).not.toContain('Subárea');
    expect(minimal.html).not.toContain('Equipo');
    expect(minimal.html).not.toContain('Función');
    expect(minimal.html).not.toContain('Lugar');
    expect(minimal.html).not.toMatch(/\b(undefined|null|NaN)\b/);
  });

  it('10. Seguridad de renderizado: escapa XSS en todos los campos, bloquea action_url externos/javascript y no expone datos internos ni correos', () => {
    const xssPayload = '<script>alert("x")</script>';
    const rendered = renderEmailFromJob({
      appPublicUrl: 'https://vinaconnect.cl',
      job: {
        job_type: 'new_assignment',
        subject: null,
        payload: {
          recipient_name: xssPayload,
          event_name: `<img src=x onerror=alert(1)> ${xssPayload}`,
          ministry_name: `Alabanza ${xssPayload}`,
          subarea_name: `Banda ${xssPayload}`,
          team_name: `Equipo ${xssPayload}`,
          role_name: `Voz ${xssPayload}`,
          location: `Templo ${xssPayload}`,
          message: `Nota ${xssPayload}`,
          arrival_at: '2026-12-06T13:00:00Z',
          starts_at: '2026-12-06T14:00:00Z',
          action_url: 'javascript:alert(1)',
        },
      },
    });

    expect(rendered.html).not.toContain('<script>');
    expect(rendered.html).not.toContain('<img src=x');
    expect(rendered.html).not.toContain('javascript:alert');
    expect(rendered.html).toContain('href="https://vinaconnect.cl/mis-turnos"');

    // URL externa maliciosa también es ignorada
    const externalUrlRendered = renderEmailFromJob({
      appPublicUrl: 'https://vinaconnect.cl',
      job: {
        job_type: 'replacement_requested',
        subject: null,
        payload: {
          event_name: 'Reunión',
          action_url: 'https://evil.example/steal-token',
          recipient_email: 'privado@iglesia.example',
          job_id: '00000000-0000-0000-0000-000000000099',
          claim_token: 'secret-claim-token-xyz',
          idempotency_key: 'secret-idem-key-xyz',
        },
      },
    });
    expect(externalUrlRendered.html).not.toContain('evil.example');
    expect(externalUrlRendered.html).toContain('href="https://vinaconnect.cl/reemplazos"');
    expect(externalUrlRendered.html).not.toContain('privado@iglesia.example');
    expect(externalUrlRendered.html).not.toContain('00000000-0000-0000-0000-000000000099');
    expect(externalUrlRendered.html).not.toContain('secret-claim-token-xyz');
    expect(externalUrlRendered.html).not.toContain('secret-idem-key-xyz');
    expect(externalUrlRendered.text).not.toContain('privado@iglesia.example');
    expect(externalUrlRendered.text).not.toContain('secret-claim-token-xyz');
  });

  it('11. Coherencia de fechas America/Santiago (verano e invierno) y resolución de tipos de trabajo backend', () => {
    // Incluso partiendo desde un sábado en verano o invierno, "Reunión Dominical" siempre cae en Domingo
    const bases = [
      new Date('2026-12-05T23:00:00Z'), // Sábado noche verano Chile (UTC-3)
      new Date('2026-12-06T03:30:00Z'), // Domingo madrugada verano Chile (UTC-3)
      new Date('2027-07-10T23:00:00Z'), // Sábado noche invierno Chile (UTC-4)
      new Date('2027-07-11T04:30:00Z'), // Domingo madrugada invierno Chile (UTC-4)
    ];

    for (const base of bases) {
      const nextSunday = getNextWeekdayInSantiago(0, 2, 11, 0, base);
      expect(formatSantiagoDate(nextSunday.toISOString())).toMatch(/^Domingo/i);
      expect(formatSantiagoTime(nextSunday.toISOString())).toBe('11:00');

      const nextWednesday = getNextWeekdayInSantiago(3, 2, 20, 0, base);
      expect(formatSantiagoDate(nextWednesday.toISOString())).toMatch(/^Miércoles/i);
      expect(formatSantiagoTime(nextWednesday.toISOString())).toBe('20:00');

      const synthAssignment = buildSyntheticTestJob('assignment', base);
      const rendered = renderEmailFromJob({
        job: synthAssignment,
        appPublicUrl: 'https://vinaconnect.cl',
      });
      expect(rendered.html).toMatch(/Domingo/i);
      expect(rendered.html).not.toMatch(/Sábado/i);
      expect(rendered.html).toContain('10:00 hrs');
    }

    // Resolución de variantes y banderas del backend
    expect(resolveEmailTemplateKind('replacement_resolved', { status: 'approved' })).toBe(
      'replacement_approved'
    );
    expect(resolveEmailTemplateKind('replacement_resolved', { resolution_status: 'rejected' })).toBe(
      'replacement_rejected'
    );
    expect(resolveEmailTemplateKind('replacement_resolved', { decision: 'assigned' })).toBe(
      'replacement_assigned'
    );
    expect(resolveEmailTemplateKind('replacement_resolved', {})).toBe('generic');
    expect(
      resolveEmailTemplateKind('assignment_updated', { requires_reconfirmation: true })
    ).toBe('reconfirmation_required');
  });

  it('12. Modo test acepta las 11 plantillas, rechaza plantillas desconocidas y modo production acepta remitente institucional notificaciones.vinaconnect.cl', async () => {
    const rpc = createMockRpcClient();
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ id: 're_msg_ok' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const testEnv: EmailWorkerRuntimeEnv = {
      EMAIL_WORKER_MODE: 'test',
      EMAIL_WORKER_SECRET: VALID_WORKER_SECRET,
      RESEND_API_KEY: 're_mock_only',
      EMAIL_FROM: 'Viña Connect <notificaciones@notificaciones.vinaconnect.cl>',
      EMAIL_TEST_RECIPIENT: 'qa-autorizado@iglesia.example',
      APP_PUBLIC_URL: 'https://vinaconnect.cl',
    };

    // Rechaza plantilla inválida
    const badTpl = await handleEmailWorkerRequest(
      buildPostRequest({ template: 'plantilla_inexistente' }),
      { env: testEnv, createRpcClient: () => rpc.client, fetchFn: fetchMock }
    );
    expect(badTpl.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();

    // Acepta las 11 plantillas válidas sin tocar notification_jobs
    for (const choice of TEST_EMAIL_TEMPLATE_CHOICES) {
      const res = await handleEmailWorkerRequest(buildPostRequest({ template: choice }), {
        env: testEnv,
        createRpcClient: () => rpc.client,
        fetchFn: fetchMock,
      });
      expect(res.status).toBe(200);
      const data = (await res.json()) as Record<string, unknown>;
      expect(data.ok).toBe(true);
      expect(data.template).toBe(choice);
      expect(data.claimed).toBe(0);
    }
    expect(fetchMock).toHaveBeenCalledTimes(TEST_EMAIL_TEMPLATE_CHOICES.length);
    expect(rpc.claimMock).not.toHaveBeenCalled();
    expect(rpc.checkMock).not.toHaveBeenCalled();
    expect(rpc.finishMock).not.toHaveBeenCalled();

    // Producción acepta remitente institucional notificaciones@notificaciones.vinaconnect.cl
    const prodRes = await handleEmailWorkerRequest(buildPostRequest({}), {
      env: {
        EMAIL_WORKER_MODE: 'production',
        EMAIL_WORKER_SECRET: VALID_WORKER_SECRET,
        RESEND_API_KEY: 're_mock_only',
        EMAIL_FROM: 'Viña Connect <notificaciones@notificaciones.vinaconnect.cl>',
        APP_PUBLIC_URL: 'https://vinaconnect.cl',
      },
      createRpcClient: () => rpc.client,
      fetchFn: fetchMock,
    });
    expect(prodRes.status).toBe(200);
  });

  it('13. Vistas previas locales excluidas de public/ y src/', () => {
    const publicDir = path.resolve(process.cwd(), 'public');
    const srcDir = path.resolve(process.cwd(), 'src');

    const findPreviews = (dir: string): string[] => {
      if (!fs.existsSync(dir)) return [];
      const hits: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name.includes('email-preview')) hits.push(full);
          hits.push(...findPreviews(full));
        } else if (/email[-_]?preview/i.test(entry.name)) {
          hits.push(full);
        }
      }
      return hits;
    };

    expect(findPreviews(publicDir)).toEqual([]);
    expect(findPreviews(srcDir)).toEqual([]);
  });

  it('14. ETAPA 13G.12 — assignment_rejected: asunto, categoría, campos, botón /planificacion/{event_id}, omisión de notas privadas y diferenciación de replacement_rejected', () => {
    const appUrl = 'https://vinaconnect.cl';
    const validEventId = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
    const privateNote = 'Motivo personal confidencial: situación familiar privada.';

    const rejected = renderEmailFromJob({
      appPublicUrl: appUrl,
      job: {
        job_type: 'assignment_rejected',
        subject: null,
        payload: {
          recipient_name: 'Andrés Morales',
          server_name: 'Camila Soto',
          assignment_id: 'f0000000-0000-4000-8000-000000000011',
          event_id: validEventId,
          event_name: 'Reunión Dominical',
          ministry_name: 'Producción Técnica',
          subarea_name: 'Audio',
          team_name: 'Equipo B',
          role_name: 'Operador de consola',
          arrival_at: '2027-01-10T13:00:00Z',
          starts_at: '2027-01-10T14:00:00Z',
          ends_at: '2027-01-10T16:00:00Z',
          location: 'Templo Principal',
          timezone: 'America/Santiago',
          replacement_request_id: 'f0000000-0000-4000-8000-000000000099',
          version: 3,
          message: privateNote,
          note: 'Otra nota privada',
        },
      },
    });

    expect(rejected.templateKind).toBe('assignment_rejected');
    expect(rejected.subject).toBe('Viña Connect: turno rechazado, vacante por cubrir');
    expect(rejected.html).toContain('Gestión de planificación');
    expect(rejected.html).toContain('Hay un turno que necesita cobertura');
    expect(rejected.html).toContain('Hola, Andrés Morales.');
    expect(rejected.html).toContain(
      'Camila Soto ha informado que no podrá participar en el siguiente servicio. Te invitamos a revisar la planificación y gestionar una nueva asignación.'
    );
    expect(rejected.html).toContain('Servidor');
    expect(rejected.html).toContain('Camila Soto');
    expect(rejected.html).toContain('Reunión Dominical');
    expect(rejected.html).toContain('Producción Técnica');
    expect(rejected.html).toContain('Audio');
    expect(rejected.html).toContain('Equipo B');
    expect(rejected.html).toContain('Operador de consola');
    expect(rejected.html).toContain('Hora de llegada');
    expect(rejected.html).toContain('Horario del servicio');
    expect(rejected.html).toContain('Templo Principal');
    expect(rejected.html).toContain('Gestionar vacante');
    expect(rejected.html).toContain(`href="${appUrl}/planificacion/${validEventId}"`);
    expect(rejected.text).toContain(`${appUrl}/planificacion/${validEventId}`);

    // Nunca muestra notas privadas ni IDs internos (el event_id solo aparece en la URL del botón, no como texto de tabla)
    expect(rejected.html).not.toContain(privateNote);
    expect(rejected.text).not.toContain(privateNote);
    expect(rejected.html).not.toContain('Otra nota privada');
    expect(rejected.html).not.toContain('f0000000-0000-4000-8000-000000000011');
    expect(rejected.html).not.toContain('f0000000-0000-4000-8000-000000000099');

    // No confundir replacement_rejected con assignment_rejected
    const replRejected = renderEmailFromJob({
      appPublicUrl: appUrl,
      job: {
        job_type: 'replacement_rejected',
        subject: null,
        payload: {
          recipient_name: 'Tomás Silva',
          event_name: 'Reunión Dominical',
        },
      },
    });
    expect(replRejected.templateKind).toBe('replacement_rejected');
    expect(replRejected.html).toContain('Reemplazo no aprobado');
    expect(replRejected.html).toContain('#B8423E');
    expect(replRejected.html).toContain(`href="${appUrl}/reemplazos"`);
    expect(replRejected.html).not.toContain('Gestionar vacante');
  });

  it('15. Distinción recipient_name vs server_name, fallback genérico y validación estricta de UUID en rutas /planificacion', () => {
    const appUrl = 'https://vinaconnect.cl';

    // Sin recipient_name pero CON server_name -> saludo genérico ("Hola."), nunca saluda al servidor
    const leaderNoRecipient = renderEmailFromJob({
      appPublicUrl: appUrl,
      job: {
        job_type: 'assignment_rejected',
        subject: null,
        payload: {
          server_name: 'Camila <Script>',
          event_id: 'no-es-un-uuid-valido',
          event_name: 'Reunión Dominical',
          action_url: '/planificacion/../../admin',
        },
      },
    });
    expect(leaderNoRecipient.html).toContain('Hola.');
    expect(leaderNoRecipient.html).not.toContain('Hola, Camila');
    expect(leaderNoRecipient.html).not.toContain('<Script>');
    expect(leaderNoRecipient.html).toContain('Camila &lt;Script&gt;');
    expect(leaderNoRecipient.html).toContain(`href="${appUrl}/planificacion"`);
    expect(leaderNoRecipient.html).not.toContain('no-es-un-uuid-valido');
    expect(leaderNoRecipient.html).not.toContain('/admin');

    // Igual en replacement_requested para liderazgo
    const replReqNoRecipient = renderEmailFromJob({
      appPublicUrl: appUrl,
      job: {
        job_type: 'replacement_requested',
        subject: null,
        payload: {
          server_name: 'Diego Herrera',
          event_name: 'Reunión Dominical',
        },
      },
    });
    expect(replReqNoRecipient.html).toContain('Hola.');
    expect(replReqNoRecipient.html).not.toContain('Hola, Diego Herrera.');
    expect(replReqNoRecipient.html).toContain('Diego Herrera');

    // Validación estricta de UUID y buildSafeAppLink
    expect(isValidUuid('11111111-2222-4333-8444-555555555555')).toBe(true);
    expect(isValidUuid('ev-1')).toBe(false);
    expect(isValidUuid('11111111-2222-4333-8444-555555555555/../admin')).toBe(false);
    expect(
      buildSafeAppLink(appUrl, '/planificacion/11111111-2222-4333-8444-555555555555')
    ).toBe(`${appUrl}/planificacion/11111111-2222-4333-8444-555555555555`);
    expect(() => buildSafeAppLink(appUrl, '/planificacion/id-invalido')).toThrow();
  });

  it('16. Payloads SQL actualizados (event_cancelled, requires_reconfirmation, rangos en planning_published), remitente turnos@notificaciones.vinaconnect.cl y preferencias', async () => {
    const appUrl = 'https://vinaconnect.cl';

    // event_cancelled -> assignment_cancelled
    const cancelled = renderEmailFromJob({
      appPublicUrl: appUrl,
      job: {
        job_type: 'event_cancelled',
        subject: null,
        payload: {
          recipient_name: 'Sofía Medina',
          event_name: 'Reunión de Oración',
          starts_at: '2027-01-13T23:00:00Z',
        },
      },
    });
    expect(cancelled.templateKind).toBe('assignment_cancelled');
    expect(cancelled.html).toContain('Turno cancelado');

    // assignment_updated con requires_reconfirmation=true -> reconfirmation_required
    const reconfirm = renderEmailFromJob({
      appPublicUrl: appUrl,
      job: {
        job_type: 'assignment_updated',
        subject: null,
        payload: {
          recipient_name: 'Diego Herrera',
          event_name: 'Reunión Dominical',
          requires_reconfirmation: true,
        },
      },
    });
    expect(reconfirm.templateKind).toBe('reconfirmation_required');
    expect(reconfirm.html).toContain('Necesitamos que confirmes nuevamente tu turno');

    // Publicación por rango mensual exacto (sin desfase de zona horaria ni afirmación de nuevos turnos)
    const janPeriod = formatPublicationPeriod('2027-01-01', '2027-01-31');
    expect(janPeriod?.sentenceFragment).toBe(
      'para el período comprendido entre el 1 y el 31 de enero de 2027'
    );
    const crossYearPeriod = formatPublicationPeriod('2026-12-28', '2027-01-03');
    expect(crossYearPeriod?.sentenceFragment).toBe(
      'para el período comprendido entre el 28 de diciembre de 2026 y el 3 de enero de 2027'
    );

    const published = renderEmailFromJob({
      appPublicUrl: appUrl,
      job: {
        job_type: 'planning_published',
        subject: null,
        payload: {
          recipient_name: 'Andrés',
          ministry_name: 'Producción',
          period_start: '2027-01-01',
          period_end: '2027-01-31',
        },
      },
    });
    expect(published.html).toContain('Tu planificación de servicio está disponible');
    expect(published.html).toContain('Hola, Andrés.');
    expect(published.html).toContain(
      'Se ha publicado una nueva planificación del ministerio de Producción para el período comprendido entre el 1 y el 31 de enero de 2027. Ingresa a Viña Connect para revisar tus turnos y confirmar tu participación.'
    );
    expect(published.html).toContain('Revisar mis turnos');
    expect(published.html).not.toMatch(/nuevos turnos asignados/i);
    expect(published.html).toContain(`href="${appUrl}/mis-turnos"`);

    // Remitente institucional oficial aceptado en modo production y rechazado si está en disabled
    const rpc = createMockRpcClient();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: 're_ok' }), { status: 200 }));
    const prodOfficial = await handleEmailWorkerRequest(buildPostRequest({}), {
      env: {
        EMAIL_WORKER_MODE: 'production',
        EMAIL_WORKER_SECRET: VALID_WORKER_SECRET,
        RESEND_API_KEY: 're_mock_only',
        EMAIL_FROM: 'Viña Connect <turnos@notificaciones.vinaconnect.cl>',
        APP_PUBLIC_URL: appUrl,
      },
      createRpcClient: () => rpc.client,
      fetchFn: fetchMock,
    });
    expect(prodOfficial.status).toBe(200);

    // Preferencias personales (email_enabled y reminders_enabled + compatibilidad heredada)
    const legacy = normalizeNotificationPreferences({
      email_summary: false,
      reminder_48h: true,
    });
    expect(legacy.email_enabled).toBe(false);
    expect(legacy.reminders_enabled).toBe(true);
    const merged = mergeNotificationPreferencesJson(
      { email_summary: true, reminder_48h: true },
      { email_enabled: false, reminders_enabled: false }
    );
    expect(merged.email_enabled).toBe(false);
    expect(merged.email_summary).toBe(false);
    expect(merged.reminders_enabled).toBe(false);
    expect(merged.reminder_48h).toBe(false);

    // Etiquetas diferenciadas en centro de notificaciones
    expect(formatNotificationTypeLabel('assignment_rejected')).toBe('Turno rechazado');
    expect(formatNotificationTypeLabel('replacement_rejected')).toBe('Reemplazo rechazado');
    expect(formatNotificationTypeLabel('event_cancelled')).toBe('Reunión cancelada');
  });
});

