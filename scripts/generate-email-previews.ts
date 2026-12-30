import fs from 'node:fs';
import path from 'node:path';
import {
  buildSyntheticTestJob,
  renderEmailFromJob,
  TEST_EMAIL_TEMPLATE_CHOICES,
} from '../supabase/functions/_shared/email-templates.ts';
import type { TestEmailTemplateChoice } from '../supabase/functions/_shared/email-types.ts';

const OUTPUT_DIR = path.resolve(process.cwd(), '.email-previews');
const PREVIEW_APP_URL = 'https://vinaconnect.cl';

type BackendIntegrationStatus = 'Compatible SQL' | 'Verificar contrato SQL';

interface PreviewEntry {
  id: string;
  label: string;
  group: 'plantilla' | 'caso-borde';
  jobType: string;
  templateKind: string;
  status: BackendIntegrationStatus;
  sqlCompatibilityNote: string;
  subject: string;
  preheader: string;
  htmlFile: string;
  textFile: string;
  html: string;
  text: string;
}

const CHOICE_META: Record<
  TestEmailTemplateChoice,
  {
    label: string;
    status: BackendIntegrationStatus;
    sqlCompatibilityNote: string;
  }
> = {
  assignment: {
    label: 'Nueva asignación',
    status: 'Compatible SQL',
    sqlCompatibilityNote: 'job_type: new_assignment (y alias assignment_created / assignment_assigned).',
  },
  planning_published: {
    label: 'Planificación publicada',
    status: 'Compatible SQL',
    sqlCompatibilityNote:
      'job_type: planning_published. Admite ministry_name, period_start y period_end (semanal, mensual o personalizado).',
  },
  reminder: {
    label: 'Recordatorio de servicio',
    status: 'Compatible SQL',
    sqlCompatibilityNote:
      'job_type: service_reminder. Compatible con recuperación de recordatorios vigentes en vc_private.resolve_replacement.',
  },
  assignment_updated: {
    label: 'Turno actualizado',
    status: 'Compatible SQL',
    sqlCompatibilityNote: 'job_type: assignment_updated sin requires_reconfirmation=true.',
  },
  reconfirmation_required: {
    label: 'Reconfirmación requerida',
    status: 'Compatible SQL',
    sqlCompatibilityNote:
      'Activada por public.vc_update_event mediante assignment_updated con requires_reconfirmation=true (o job_type reconfirmation_required).',
  },
  assignment_cancelled: {
    label: 'Turno cancelado',
    status: 'Compatible SQL',
    sqlCompatibilityNote:
      'job_type: assignment_cancelled o event_cancelled (emitido por public.vc_cancel_event).',
  },
  replacement_requested: {
    label: 'Reemplazo solicitado',
    status: 'Compatible SQL',
    sqlCompatibilityNote:
      'job_type: replacement_requested (emitido por public.vc_request_replacement para administradores y líderes).',
  },
  replacement_approved: {
    label: 'Reemplazo aprobado',
    status: 'Verificar contrato SQL',
    sqlCompatibilityNote:
      'Soporta replacement_approved y replacement_resolved con status/resolution_status="approved". Confirmar string exacto en SQL.',
  },
  replacement_rejected: {
    label: 'Reemplazo rechazado',
    status: 'Compatible SQL',
    sqlCompatibilityNote:
      'job_type: replacement_rejected (emitido por vc_private.resolve_replacement). Distinto de assignment_rejected.',
  },
  replacement_assigned: {
    label: 'Asignación por reemplazo',
    status: 'Verificar contrato SQL',
    sqlCompatibilityNote:
      'Soporta replacement_assigned y replacement_resolved con status/resolution_status="assigned". Confirmar string exacto en SQL.',
  },
  assignment_rejected: {
    label: 'Turno rechazado (vacante)',
    status: 'Compatible SQL',
    sqlCompatibilityNote:
      'job_type: assignment_rejected (emitido por public.vc_respond_assignments para liderazgo). Destino /planificacion/{event_id} con UUID validado.',
  },
  generic: {
    label: 'Notificación genérica',
    status: 'Compatible SQL',
    sqlCompatibilityNote: 'Fallback seguro para tipos futuros no reconocidos.',
  },
};

function escapeJsonForScriptTag(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function writePreviewFiles(entries: PreviewEntry[]): void {
  fs.rmSync(OUTPUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  for (const entry of entries) {
    fs.writeFileSync(path.join(OUTPUT_DIR, entry.htmlFile), entry.html, 'utf8');
    fs.writeFileSync(path.join(OUTPUT_DIR, entry.textFile), entry.text, 'utf8');
  }

  const viewerHtml = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Viña Connect — Vista previa local de correos (Solo desarrollo)</title>
  <style>
    :root {
      color-scheme: light;
      --bg: #f4f1ed;
      --panel: #ffffff;
      --border: #dfd6cc;
      --text: #1f1b18;
      --muted: #6e655e;
      --accent: #dc8541;
      --accent-soft: #fff1e5;
      --accent-text: #8e440c;
      --ok-bg: #e7f6ed;
      --ok-text: #17603b;
      --warn-bg: #fef3db;
      --warn-text: #8a4f08;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, Helvetica, sans-serif;
      background: var(--bg);
      color: var(--text);
      display: grid;
      grid-template-columns: 320px 1fr;
      min-height: 100vh;
    }
    aside {
      background: var(--panel);
      border-right: 1px solid var(--border);
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      overflow-y: auto;
      max-height: 100vh;
      position: sticky;
      top: 0;
    }
    .brand {
      padding-bottom: 12px;
      border-bottom: 1px solid var(--border);
    }
    .brand-eyebrow {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--accent-text);
    }
    .brand-title {
      margin: 2px 0 4px 0;
      font-size: 18px;
      font-weight: 700;
    }
    .brand-note {
      margin: 0;
      font-size: 12px;
      color: var(--muted);
      line-height: 1.4;
    }
    .group-title {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
      margin: 6px 0 2px 0;
    }
    .item-btn {
      width: 100%;
      text-align: left;
      background: transparent;
      border: 1px solid transparent;
      border-radius: 8px;
      padding: 8px 10px;
      cursor: pointer;
      color: var(--text);
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .item-btn:hover { background: #faf8f5; border-color: var(--border); }
    .item-btn.active { background: var(--accent-soft); border-color: #f2cba8; }
    .item-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }
    .item-label { font-size: 13px; font-weight: 600; }
    .item-sub { font-size: 11px; color: var(--muted); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .pill {
      font-size: 10px;
      font-weight: 700;
      padding: 2px 6px;
      border-radius: 4px;
      white-space: nowrap;
    }
    .pill-ok { background: var(--ok-bg); color: var(--ok-text); }
    .pill-warn { background: var(--warn-bg); color: var(--warn-text); }
    main {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .toolbar {
      background: var(--panel);
      border-bottom: 1px solid var(--border);
      padding: 12px 20px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      position: sticky;
      top: 0;
      z-index: 5;
    }
    .toolbar-meta { min-width: 240px; }
    .toolbar-subject { font-size: 14px; font-weight: 700; margin: 0; }
    .toolbar-preheader { font-size: 12px; color: var(--muted); margin: 2px 0 0 0; }
    .controls { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .seg {
      display: inline-flex;
      border: 1px solid var(--border);
      border-radius: 8px;
      overflow: hidden;
      background: #faf8f5;
    }
    .seg button {
      border: 0;
      background: transparent;
      padding: 7px 11px;
      font-size: 12px;
      font-weight: 600;
      color: var(--muted);
      cursor: pointer;
    }
    .seg button.active { background: var(--text); color: #ffffff; }
    .canvas {
      flex: 1;
      padding: 20px;
      display: flex;
      justify-content: center;
      align-items: flex-start;
    }
    .frame-shell {
      width: 100%;
      max-width: 760px;
      background: #ffffff;
      border: 1px solid var(--border);
      border-radius: 12px;
      overflow: hidden;
      transition: max-width 0.18s ease;
    }
    .frame-shell.mobile { max-width: 390px; }
    iframe { width: 100%; height: 820px; border: 0; display: block; background: #f4f1ed; }
    .text-view, .meta-view {
      width: 100%;
      max-width: 760px;
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 20px;
    }
    pre {
      margin: 0;
      white-space: pre-wrap;
      word-break: break-word;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 13px;
      line-height: 1.55;
      color: var(--text);
    }
    dl {
      margin: 0;
      display: grid;
      grid-template-columns: 190px 1fr;
      gap: 10px 14px;
      font-size: 13px;
    }
    dt { font-weight: 700; color: var(--muted); }
    dd { margin: 0; word-break: break-word; }
    .hidden { display: none !important; }
    @media (max-width: 860px) {
      body { grid-template-columns: 1fr; }
      aside { position: static; max-height: 280px; border-right: 0; border-bottom: 1px solid var(--border); }
    }
  </style>
</head>
<body>
  <aside>
    <div class="brand">
      <div class="brand-eyebrow">Solo desarrollo · Datos sintéticos</div>
      <div class="brand-title">Viña Connect Emails</div>
      <p class="brand-note">12 plantillas reales desde <code>supabase/functions/_shared/email-templates.ts</code>. Excluido del bundle de producción.</p>
    </div>
    <div class="group-title">Plantillas (${TEST_EMAIL_TEMPLATE_CHOICES.length})</div>
    <div id="list-templates"></div>
    <div class="group-title">Casos borde</div>
    <div id="list-edge"></div>
  </aside>
  <main>
    <div class="toolbar">
      <div class="toolbar-meta">
        <p class="toolbar-subject" id="meta-subject"></p>
        <p class="toolbar-preheader" id="meta-preheader"></p>
      </div>
      <div class="controls">
        <div class="seg" role="group" aria-label="Ancho de vista previa">
          <button type="button" id="btn-desktop" class="active">Escritorio (760px)</button>
          <button type="button" id="btn-mobile">Móvil (390px)</button>
        </div>
        <div class="seg" role="group" aria-label="Modo de vista">
          <button type="button" id="btn-mode-html" class="active">Vista HTML</button>
          <button type="button" id="btn-mode-text">Texto plano</button>
          <button type="button" id="btn-mode-meta">Metadatos</button>
        </div>
      </div>
    </div>
    <div class="canvas">
      <div class="frame-shell" id="html-shell">
        <iframe id="preview-frame" sandbox="" title="Vista previa de correo"></iframe>
      </div>
      <div class="text-view hidden" id="text-shell">
        <pre id="preview-text"></pre>
      </div>
      <div class="meta-view hidden" id="meta-shell">
        <dl id="preview-meta"></dl>
      </div>
    </div>
  </main>
  <script>
    const PREVIEWS = ${escapeJsonForScriptTag(entries)};
    let activeId = PREVIEWS[0].id;
    let activeMode = 'html';
    let activeWidth = 'desktop';

    const listTemplates = document.getElementById('list-templates');
    const listEdge = document.getElementById('list-edge');
    const previewFrame = document.getElementById('preview-frame');
    const previewText = document.getElementById('preview-text');
    const previewMeta = document.getElementById('preview-meta');
    const metaSubject = document.getElementById('meta-subject');
    const metaPreheader = document.getElementById('meta-preheader');
    const htmlShell = document.getElementById('html-shell');
    const textShell = document.getElementById('text-shell');
    const metaShell = document.getElementById('meta-shell');

    function createItemButton(entry) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'item-btn' + (entry.id === activeId ? ' active' : '');
      btn.dataset.id = entry.id;

      const top = document.createElement('div');
      top.className = 'item-row';

      const label = document.createElement('span');
      label.className = 'item-label';
      label.textContent = entry.label;

      const pill = document.createElement('span');
      pill.className = 'pill ' + (entry.status === 'Compatible SQL' ? 'pill-ok' : 'pill-warn');
      pill.textContent = entry.status === 'Compatible SQL' ? 'SQL OK' : 'Verificar';

      top.appendChild(label);
      top.appendChild(pill);

      const sub = document.createElement('span');
      sub.className = 'item-sub';
      sub.textContent = entry.templateKind;

      btn.appendChild(top);
      btn.appendChild(sub);

      btn.addEventListener('click', () => {
        activeId = entry.id;
        render();
      });
      return btn;
    }

    function renderMeta(entry) {
      previewMeta.innerHTML = '';
      const pairs = [
        ['ID de vista previa', entry.id],
        ['Plantilla (templateKind)', entry.templateKind],
        ['job_type de entrada', entry.jobType],
        ['Estado compatibilidad SQL', entry.status],
        ['Detalle de contrato SQL', entry.sqlCompatibilityNote],
        ['Asunto', entry.subject],
        ['Preheader', entry.preheader],
        ['Archivo HTML', entry.htmlFile],
        ['Archivo texto plano', entry.textFile],
      ];
      for (const [k, v] of pairs) {
        const dt = document.createElement('dt');
        dt.textContent = k;
        const dd = document.createElement('dd');
        dd.textContent = v;
        previewMeta.appendChild(dt);
        previewMeta.appendChild(dd);
      }
    }

    function render() {
      listTemplates.innerHTML = '';
      listEdge.innerHTML = '';
      for (const entry of PREVIEWS) {
        const btn = createItemButton(entry);
        if (entry.group === 'plantilla') {
          listTemplates.appendChild(btn);
        } else {
          listEdge.appendChild(btn);
        }
      }

      const current = PREVIEWS.find((item) => item.id === activeId) || PREVIEWS[0];
      metaSubject.textContent = current.subject;
      metaPreheader.textContent = 'Preheader: ' + current.preheader;
      previewFrame.srcdoc = current.html;
      previewText.textContent = current.text;
      renderMeta(current);

      htmlShell.classList.toggle('hidden', activeMode !== 'html');
      textShell.classList.toggle('hidden', activeMode !== 'text');
      metaShell.classList.toggle('hidden', activeMode !== 'meta');
      htmlShell.classList.toggle('mobile', activeWidth === 'mobile');

      document.getElementById('btn-desktop').classList.toggle('active', activeWidth === 'desktop');
      document.getElementById('btn-mobile').classList.toggle('active', activeWidth === 'mobile');
      document.getElementById('btn-mode-html').classList.toggle('active', activeMode === 'html');
      document.getElementById('btn-mode-text').classList.toggle('active', activeMode === 'text');
      document.getElementById('btn-mode-meta').classList.toggle('active', activeMode === 'meta');
    }

    document.getElementById('btn-desktop').addEventListener('click', () => { activeWidth = 'desktop'; render(); });
    document.getElementById('btn-mobile').addEventListener('click', () => { activeWidth = 'mobile'; render(); });
    document.getElementById('btn-mode-html').addEventListener('click', () => { activeMode = 'html'; render(); });
    document.getElementById('btn-mode-text').addEventListener('click', () => { activeMode = 'text'; render(); });
    document.getElementById('btn-mode-meta').addEventListener('click', () => { activeMode = 'meta'; render(); });

    render();
  </script>
</body>
</html>
`;

  fs.writeFileSync(path.join(OUTPUT_DIR, 'index.html'), viewerHtml, 'utf8');
}

function main(): void {
  const entries: PreviewEntry[] = [];

  for (const choice of TEST_EMAIL_TEMPLATE_CHOICES) {
    const job = buildSyntheticTestJob(choice);
    const rendered = renderEmailFromJob({
      job,
      appPublicUrl: PREVIEW_APP_URL,
    });
    const meta = CHOICE_META[choice];
    entries.push({
      id: choice,
      label: meta.label,
      group: 'plantilla',
      jobType: job.job_type,
      templateKind: rendered.templateKind,
      status: meta.status,
      sqlCompatibilityNote: meta.sqlCompatibilityNote,
      subject: rendered.subject,
      preheader: rendered.preheader,
      htmlFile: `${choice}.html`,
      textFile: `${choice}.txt`,
      html: rendered.html,
      text: rendered.text,
    });
  }

  // Caso borde 1: datos mínimos
  const minimalJob = {
    job_type: 'new_assignment',
    subject: '[VISTA PREVIA] Datos mínimos — Viña Connect',
    payload: {
      event_name: 'Reunión Dominical',
      starts_at: buildSyntheticTestJob('assignment').payload.starts_at,
    },
  };
  const minimalRendered = renderEmailFromJob({
    job: minimalJob,
    appPublicUrl: PREVIEW_APP_URL,
  });
  entries.push({
    id: 'edge_minimal',
    label: 'Datos mínimos',
    group: 'caso-borde',
    jobType: minimalJob.job_type,
    templateKind: minimalRendered.templateKind,
    status: 'Compatible SQL',
    sqlCompatibilityNote: 'Valida omisión limpia de filas vacías cuando faltan campos opcionales.',
    subject: minimalRendered.subject,
    preheader: minimalRendered.preheader,
    htmlFile: 'edge_minimal.html',
    textFile: 'edge_minimal.txt',
    html: minimalRendered.html,
    text: minimalRendered.text,
  });

  // Caso borde 2: recordatorio sin nombre
  const baseReminder = buildSyntheticTestJob('reminder');
  const noNameJob = {
    job_type: baseReminder.job_type,
    subject: '[VISTA PREVIA] Recordatorio sin nombre — Viña Connect',
    payload: {
      ...baseReminder.payload,
      recipient_name: null,
    },
  };
  const noNameRendered = renderEmailFromJob({
    job: noNameJob,
    appPublicUrl: PREVIEW_APP_URL,
  });
  entries.push({
    id: 'edge_no_name',
    label: 'Recordatorio sin nombre',
    group: 'caso-borde',
    jobType: noNameJob.job_type,
    templateKind: noNameRendered.templateKind,
    status: 'Compatible SQL',
    sqlCompatibilityNote: 'Valida saludo genérico ("Hola.") cuando recipient_name no está disponible.',
    subject: noNameRendered.subject,
    preheader: noNameRendered.preheader,
    htmlFile: 'edge_no_name.html',
    textFile: 'edge_no_name.txt',
    html: noNameRendered.html,
    text: noNameRendered.text,
  });

  // Caso borde 3: turno rechazado sin event_id ni recipient_name (destinatario liderazgo)
  const baseRejected = buildSyntheticTestJob('assignment_rejected');
  const rejectedFallbackJob = {
    job_type: 'assignment_rejected',
    subject: null,
    payload: {
      server_name: 'Camila Soto',
      event_name: 'Reunión Dominical',
      ministry_name: 'Producción Técnica',
      starts_at: baseRejected.payload.starts_at,
      message: 'Motivo privado de prueba que NUNCA debe mostrarse',
    },
  };
  const rejectedFallbackRendered = renderEmailFromJob({
    job: rejectedFallbackJob,
    appPublicUrl: PREVIEW_APP_URL,
  });
  entries.push({
    id: 'edge_rejected_fallback',
    label: 'Rechazo sin event_id / sin destinatario',
    group: 'caso-borde',
    jobType: rejectedFallbackJob.job_type,
    templateKind: rejectedFallbackRendered.templateKind,
    status: 'Compatible SQL',
    sqlCompatibilityNote:
      'Valida fallback /planificacion, separación recipient_name vs server_name y omisión de notas privadas.',
    subject: rejectedFallbackRendered.subject,
    preheader: rejectedFallbackRendered.preheader,
    htmlFile: 'edge_rejected_fallback.html',
    textFile: 'edge_rejected_fallback.txt',
    html: rejectedFallbackRendered.html,
    text: rejectedFallbackRendered.text,
  });

  // Caso borde 4: publicación con rango personalizado
  const customRangeJob = {
    job_type: 'planning_published',
    subject: null,
    payload: {
      recipient_name: 'Andrés',
      ministry_name: 'Producción',
      period_start: '2027-01-01',
      period_end: '2027-01-31',
    },
  };
  const customRangeRendered = renderEmailFromJob({
    job: customRangeJob,
    appPublicUrl: PREVIEW_APP_URL,
  });
  entries.push({
    id: 'edge_planning_range',
    label: 'Publicación rango personalizado',
    group: 'caso-borde',
    jobType: customRangeJob.job_type,
    templateKind: customRangeRendered.templateKind,
    status: 'Compatible SQL',
    sqlCompatibilityNote:
      'Valida período "entre el 1 y el 31 de enero de 2027" sin afirmar nuevos turnos asignados.',
    subject: customRangeRendered.subject,
    preheader: customRangeRendered.preheader,
    htmlFile: 'edge_planning_range.html',
    textFile: 'edge_planning_range.txt',
    html: customRangeRendered.html,
    text: customRangeRendered.text,
  });

  writePreviewFiles(entries);
  console.log(`Vistas previas generadas en ${OUTPUT_DIR} (${entries.length} correos + index.html).`);
}

main();
