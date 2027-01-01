import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRpc = vi.fn();
const mockFrom = vi.fn();

vi.mock('../lib/supabaseClient', () => ({
  getSupabaseClient: () => ({
    rpc: mockRpc,
    from: mockFrom,
  }),
}));

import {
  buildCreateRecurringEventsRpcParams,
  buildManageRecurringEventsRpcParams,
  buildRecurringPreviewOccurrences,
  buildSetEventMinistriesRpcParams,
  computeEventMinistryDiff,
  fetchAllPagedRows,
  fetchSupabaseEventsBundle,
  formatWeekdaysSummaryEs,
  getProtectedEventMinistryIds,
  getWeekdayFromLocalYmd,
  MAX_RECURRING_SHIFT_MINUTES,
  MIN_RECURRING_SHIFT_MINUTES,
  setSupabaseEventMinistriesViaRpc,
  SUPABASE_EVENTS_PAGE_SIZE,
  translateSupabaseEventError,
} from '../services/supabase/supabaseEventsService';
import { utcIsoToLocalSantiago } from '../utils/datetime';

const ORG_ID = '00000000-0000-4000-8000-000000000001';
const SERIES_ID = '30000000-0000-4000-8000-000000000001';
const EVENT_ID = '10000000-0000-4000-8000-000000000001';
const MIN_PROD = '20000000-0000-4000-8000-000000000001';
const MIN_BIENVENIDOS = '20000000-0000-4000-8000-000000000002';
const MIN_ALABANZA = '20000000-0000-4000-8000-000000000003';
const MIN_JOVENES = '20000000-0000-4000-8000-000000000004';

function readProjectFile(relPath: string): string {
  return readFileSync(resolve(process.cwd(), relPath), 'utf8');
}

describe('Marcha blanca — Problema 1: creación de reuniones recurrentes y días de semana', () => {
  it('caso obligatorio: miércoles 06/01/2027 a 31/12/2027 a las 20:00 produce [3] y 52 miércoles exactos', () => {
    const preview = buildRecurringPreviewOccurrences({
      startDateLocal: '2027-01-06',
      endDateLocal: '2027-12-31',
      frequency: 'weekly',
      interval: 1,
      weekdays: [getWeekdayFromLocalYmd('2027-01-06')!],
      meetingTimesLocal: ['20:00'],
      durationMinutes: 90,
      exceptionDatesLocal: [],
    });

    expect(preview.isValid).toBe(true);
    expect(preview.normalizedWeekdays).toEqual([3]);
    expect(preview.totalMeetingsCount).toBe(52);
    expect(preview.firstOccurrence?.dateLocal).toBe('2027-01-06');
    expect(preview.lastOccurrence?.dateLocal).toBe('2027-12-29');

    // DST verano Chile (UTC-3): 20:00 CL = 23:00 UTC
    const firstCl = utcIsoToLocalSantiago(preview.firstOccurrence!.startsAtUtc);
    expect(firstCl.dateLocal).toBe('2027-01-06');
    expect(firstCl.timeLocal).toBe('20:00');
    expect(preview.firstOccurrence!.startsAtUtc).toBe('2027-01-06T23:00:00.000Z');

    // DST invierno Chile (UTC-4): 20:00 CL = 00:00 UTC del día siguiente
    const winterOcc = preview.occurrences.find((o) => o.dateLocal === '2027-06-16');
    expect(winterOcc).toBeDefined();
    expect(winterOcc!.startsAtUtc).toBe('2027-06-17T00:00:00.000Z');
    expect(utcIsoToLocalSantiago(winterOcc!.startsAtUtc)).toMatchObject({
      dateLocal: '2027-06-16',
      timeLocal: '20:00',
    });

    // Payload RPC usa exactamente los mismos días normalizados que la vista previa
    const rpcParams = buildCreateRecurringEventsRpcParams({
      seriesId: SERIES_ID,
      name: 'Oración Miercoles',
      startDateLocal: '2027-01-06',
      endDateLocal: '2027-12-31',
      meetingTimesLocal: preview.meetingTimes,
      frequency: preview.rpcFrequency,
      interval: preview.rpcInterval,
      weekdays: preview.normalizedWeekdays,
      durationMinutes: 90,
      ministryIds: [MIN_PROD],
      exceptionDatesLocal: [],
    });
    expect(rpcParams.p_weekdays).toEqual([3]);
    expect(rpcParams.p_meeting_times).toEqual(['20:00:00']);
  });

  it('calcula correctamente domingo, lunes, miércoles y sábado al cambiar fecha inicial', () => {
    expect(getWeekdayFromLocalYmd('2027-01-03')).toBe(0); // Domingo
    expect(getWeekdayFromLocalYmd('2027-01-04')).toBe(1); // Lunes
    expect(getWeekdayFromLocalYmd('2027-01-06')).toBe(3); // Miércoles
    expect(getWeekdayFromLocalYmd('2027-01-09')).toBe(6); // Sábado
    expect(getWeekdayFromLocalYmd('fecha-invalida')).toBeNull();
    expect(formatWeekdaysSummaryEs([3])).toBe('Miércoles');
    expect(formatWeekdaysSummaryEs([6, 0, 3, 3])).toBe('Domingo, Miércoles, Sábado');
    expect(formatWeekdaysSummaryEs([])).toBe('Ningún día seleccionado');
  });

  it('genera series correctas para domingos, lunes, sábados, múltiples días y múltiples horarios', () => {
    // Domingos 2027-01-03 a 2028-01-02 con doble horario 09:30 y 12:00
    const sundays = buildRecurringPreviewOccurrences({
      startDateLocal: '2027-01-03',
      endDateLocal: '2028-01-02',
      frequency: 'weekly',
      interval: 1,
      weekdays: [0],
      meetingTimesLocal: ['09:30', '12:00'],
      durationMinutes: 105,
      exceptionDatesLocal: [],
    });
    expect(sundays.totalDatesCount).toBe(53);
    expect(sundays.totalMeetingsCount).toBe(106);

    // Lunes de enero 2027
    const mondays = buildRecurringPreviewOccurrences({
      startDateLocal: '2027-01-01',
      endDateLocal: '2027-01-31',
      frequency: 'weekly',
      interval: 1,
      weekdays: [1],
      meetingTimesLocal: ['19:30'],
      durationMinutes: 60,
      exceptionDatesLocal: [],
    });
    expect(mondays.selectedDates).toEqual(['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25']);

    // Sábados de enero 2027
    const saturdays = buildRecurringPreviewOccurrences({
      startDateLocal: '2027-01-01',
      endDateLocal: '2027-01-31',
      frequency: 'weekly',
      interval: 1,
      weekdays: [6],
      meetingTimesLocal: ['18:00'],
      durationMinutes: 120,
      exceptionDatesLocal: [],
    });
    expect(saturdays.selectedDates).toEqual([
      '2027-01-02',
      '2027-01-09',
      '2027-01-16',
      '2027-01-23',
      '2027-01-30',
    ]);

    // Múltiples días + múltiples horarios
    const multi = buildRecurringPreviewOccurrences({
      startDateLocal: '2027-01-04',
      endDateLocal: '2027-01-17',
      frequency: 'weekly',
      interval: 1,
      weekdays: [6, 1, 3, 1],
      meetingTimesLocal: ['20:00', '18:00'],
      durationMinutes: 60,
      exceptionDatesLocal: [],
    });
    expect(multi.normalizedWeekdays).toEqual([1, 3, 6]);
    expect(multi.totalDatesCount).toBe(6);
    expect(multi.totalMeetingsCount).toBe(12);
  });

  it('rechaza lista vacía de días en vista previa y en payload RPC semanal', () => {
    const weeklyEmpty = buildRecurringPreviewOccurrences({
      startDateLocal: '2027-01-01',
      endDateLocal: '2027-12-31',
      frequency: 'weekly',
      interval: 1,
      weekdays: [],
      meetingTimesLocal: ['20:00'],
      durationMinutes: 90,
      exceptionDatesLocal: [],
    });
    expect(weeklyEmpty.isValid).toBe(false);
    expect(weeklyEmpty.validationError).toBe('Selecciona al menos un día de la semana.');

    expect(() =>
      buildCreateRecurringEventsRpcParams({
        seriesId: SERIES_ID,
        name: 'Serie sin días',
        startDateLocal: '2027-01-06',
        endDateLocal: '2027-12-31',
        meetingTimesLocal: ['20:00'],
        frequency: 'weekly',
        interval: 1,
        weekdays: [],
        durationMinutes: 90,
        ministryIds: [],
        exceptionDatesLocal: [],
      })
    ).toThrow(/al menos un día de la semana/);
  });

  it('RecurringEventsPage inicializa weekdays desde la fecha inicial, respeta selección manual y envía normalizedWeekdays', () => {
    const fullSource = readProjectFile('src/features/events/RecurringEventsPage.tsx');
    const supabaseSource = fullSource.slice(0, fullSource.indexOf('const DemoRecurringEventsPage'));
    expect(supabaseSource).toContain('getWeekdayFromLocalYmd');
    expect(supabaseSource).toContain('hasManualWeekdays');
    expect(supabaseSource).toContain('Usar día de la fecha inicial');
    expect(supabaseSource).toContain('weekdays: preview.normalizedWeekdays');
    expect(supabaseSource).toContain('Días seleccionados:');
    expect(supabaseSource).not.toContain('const [weekdays, setWeekdays] = useState<number[]>([0]);');
  });
});

describe('Marcha blanca — Problema 2: cancelación recurrente y contrato real de vc_manage_recurring_events', () => {
  it.each(['single', 'next', 'following', 'future'] as const)(
    'en cancelaciones con alcance %s garantiza p_shift_minutes = 0 y p_same_slot booleano',
    (scope) => {
      const paramsTrue = buildManageRecurringEventsRpcParams({
        eventId: EVENT_ID,
        scope,
        action: 'cancel',
        sameSlot: true,
        shiftMinutes: null,
        newDurationMinutes: 90,
        newName: 'No debe enviarse en cancelación',
        newLocation: 'No debe enviarse',
        newInstructions: 'No debe enviarse',
      });

      expect(paramsTrue).toEqual({
        p_event_id: EVENT_ID,
        p_scope: scope,
        p_action: 'cancel',
        p_same_slot: true,
        p_shift_minutes: 0,
        p_new_duration_minutes: null,
        p_new_name: null,
        p_new_location: null,
        p_new_instructions: null,
      });

      const paramsFalse = buildManageRecurringEventsRpcParams({
        eventId: EVENT_ID,
        scope,
        action: 'cancel',
        sameSlot: false,
      });
      expect(paramsFalse.p_same_slot).toBe(false);
      expect(paramsFalse.p_shift_minutes).toBe(0);
    }
  );

  it('en ediciones garantiza p_shift_minutes = 0 cuando no hay desplazamiento y valida rango [-10080, 10080]', () => {
    const noShift = buildManageRecurringEventsRpcParams({
      eventId: EVENT_ID,
      scope: 'following',
      action: 'edit',
      sameSlot: true,
      shiftMinutes: null,
      newName: 'Nuevo nombre',
    });
    expect(noShift.p_shift_minutes).toBe(0);

    const minBound = buildManageRecurringEventsRpcParams({
      eventId: EVENT_ID,
      scope: 'future',
      action: 'edit',
      sameSlot: true,
      shiftMinutes: MIN_RECURRING_SHIFT_MINUTES,
    });
    expect(minBound.p_shift_minutes).toBe(-10080);

    const maxBound = buildManageRecurringEventsRpcParams({
      eventId: EVENT_ID,
      scope: 'future',
      action: 'edit',
      sameSlot: true,
      shiftMinutes: MAX_RECURRING_SHIFT_MINUTES,
    });
    expect(maxBound.p_shift_minutes).toBe(10080);

    expect(() =>
      buildManageRecurringEventsRpcParams({
        eventId: EVENT_ID,
        scope: 'future',
        action: 'edit',
        sameSlot: true,
        shiftMinutes: 10081,
      })
    ).toThrow(/10080/);

    expect(() =>
      buildManageRecurringEventsRpcParams({
        eventId: EVENT_ID,
        scope: 'future',
        action: 'edit',
        sameSlot: true,
        shiftMinutes: -10081,
      })
    ).toThrow(/-10080/);

    expect(() =>
      buildManageRecurringEventsRpcParams({
        eventId: EVENT_ID,
        scope: 'future',
        action: 'cancel',
        sameSlot: null as unknown as boolean,
      })
    ).toThrow(/mismo horario/);
  });

  it('no atribuye falsamente «Opción inválida» a vc_manage_recurring_events ni a vc_cancel_event', () => {
    const msg = translateSupabaseEventError('Opción inválida');
    expect(msg).toContain('no pertenece a vc_manage_recurring_events ni a vc_cancel_event');
    expect(msg).toContain('14.5_marcha_blanca_fixes.sql');
  });

  it('EventDetailPage envía shiftMinutes: 0 en cancelación recurrente y mantiene cancelación lógica con alerta inline', () => {
    const source = readProjectFile('src/features/events/EventDetailPage.tsx');
    expect(source).toContain('shiftMinutes: 0');
    expect(source).toContain('role="alert"');
    expect(source).toContain('cancelModalError');
    expect(source).toContain('no se eliminan físicamente');
    expect(source).not.toContain('shiftMinutes: null');
    expect(source).not.toContain("action: 'delete'");
    expect(source).not.toContain("scope: 'all'");
  });
});

describe('Marcha blanca — Problema 3: edición de ministerios con diferencias explícitas y SQL corregido', () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockFrom.mockReset();
  });

  it('calcula correctamente ministerios agregados, conservados y retirados', () => {
    const diff = computeEventMinistryDiff(
      [MIN_PROD, MIN_ALABANZA],
      [MIN_PROD, MIN_BIENVENIDOS]
    );
    expect(diff.toAdd).toEqual([MIN_BIENVENIDOS]);
    expect(diff.toRemove).toEqual([MIN_ALABANZA]);
    expect(diff.unchanged).toEqual([MIN_PROD]);
  });

  it('protege ministerios con revisiones publicadas, borradores, requerimientos o asignaciones', () => {
    const protectedSet = getProtectedEventMinistryIds({
      publishedRevisions: [{ ministry_id: MIN_PROD }],
      publishedAssignments: [{ ministry_id: MIN_ALABANZA }],
      eventRequirements: [{ ministry_id: MIN_JOVENES }],
      draftMinistryIds: [MIN_BIENVENIDOS],
    });
    expect(protectedSet.size).toBe(4);
  });

  it('construye payload con diferencias explícitas (p_add_ministry_ids / p_remove_ministry_ids) sin reemplazar la serie', () => {
    const params = buildSetEventMinistriesRpcParams({
      eventId: EVENT_ID,
      addMinistryIds: [MIN_BIENVENIDOS, MIN_BIENVENIDOS],
      removeMinistryIds: [],
      scope: 'future',
      sameSlot: true,
    });
    expect(params).toEqual({
      p_event_id: EVENT_ID,
      p_add_ministry_ids: [MIN_BIENVENIDOS],
      p_remove_ministry_ids: [],
      p_scope: 'future',
      p_same_slot: true,
    });

    // Rechaza solapamiento
    expect(() =>
      buildSetEventMinistriesRpcParams({
        eventId: EVENT_ID,
        addMinistryIds: [MIN_BIENVENIDOS],
        removeMinistryIds: [MIN_BIENVENIDOS],
        scope: 'single',
        sameSlot: true,
      })
    ).toThrow(/simultáneamente/);

    // Rechaza operación vacía
    expect(() =>
      buildSetEventMinistriesRpcParams({
        eventId: EVENT_ID,
        addMinistryIds: [],
        removeMinistryIds: [],
        scope: 'single',
        sameSlot: true,
      })
    ).toThrow(/No hay cambios/);

    // Rechaza sameSlot nulo
    expect(() =>
      buildSetEventMinistriesRpcParams({
        eventId: EVENT_ID,
        addMinistryIds: [MIN_BIENVENIDOS],
        removeMinistryIds: [],
        scope: 'following',
        sameSlot: null as unknown as boolean,
      })
    ).toThrow(/mismo horario/);
  });

  it('invoca vc_set_event_ministries con diff explícito y traduce PGRST202 y errores de protección', async () => {
    mockRpc.mockResolvedValueOnce({
      data: { updated_events: 10, added_links: 10, removed_links: 0 },
      error: null,
    });

    const res = await setSupabaseEventMinistriesViaRpc({
      eventId: EVENT_ID,
      addMinistryIds: [MIN_BIENVENIDOS],
      removeMinistryIds: [],
      scope: 'future',
      sameSlot: true,
    });
    expect(mockRpc).toHaveBeenCalledWith('vc_set_event_ministries', {
      p_event_id: EVENT_ID,
      p_add_ministry_ids: [MIN_BIENVENIDOS],
      p_remove_ministry_ids: [],
      p_scope: 'future',
      p_same_slot: true,
    });
    expect(res).toEqual({ updated_events: 10, added_links: 10, removed_links: 0 });

    mockRpc.mockResolvedValueOnce({
      data: null,
      error: {
        code: 'PGRST202',
        message: 'Could not find the function public.vc_set_event_ministries in the schema cache',
      },
    });
    await expect(
      setSupabaseEventMinistriesViaRpc({
        eventId: EVENT_ID,
        addMinistryIds: [MIN_BIENVENIDOS],
        removeMinistryIds: [],
        scope: 'single',
        sameSlot: true,
      })
    ).rejects.toThrow(/14\.5_marcha_blanca_fixes\.sql/);

    mockRpc.mockResolvedValueOnce({
      data: null,
      error: {
        code: 'P0001',
        message: 'Ministerio protegido: no es posible retirar "Producción".',
      },
    });
    await expect(
      setSupabaseEventMinistriesViaRpc({
        eventId: EVENT_ID,
        addMinistryIds: [],
        removeMinistryIds: [MIN_PROD],
        scope: 'single',
        sameSlot: true,
      })
    ).rejects.toThrow(/Ministerio protegido/);
  });

  it('SQL corregido y propuesta de reparación cumplen todas las reglas de seguridad e integridad', () => {
    const rpcSql = readProjectFile('supabase/pending/14.5_marcha_blanca_fixes.sql');
    expect(rpcSql).toContain('p_add_ministry_ids uuid[]');
    expect(rpcSql).toContain('p_remove_ministry_ids uuid[]');
    expect(rpcSql).toContain('e.recurrence_key > v_event.recurrence_key');
    expect(rpcSql).toContain('e.recurrence_key >= v_event.recurrence_key');
    expect(rpcSql).toContain("split_part(e.recurrence_key, 'T', 2)");
    expect(rpcSql).toContain('ORDER BY e.recurrence_key ASC, e.id ASC');
    expect(rpcSql).toContain('SECURITY DEFINER');
    expect(rpcSql).toContain("SET search_path TO ''");
    expect(rpcSql).toContain('v_locked_count <> cardinality(v_target_ids)');
    expect(rpcSql).toContain('information_schema.columns');

    const repairSql = readProjectFile('supabase/pending/14.5_repair_oracion_miercoles.sql');
    const prayerSeriesMatch = repairSql.match(/v_series_id\s+uuid\s*:=\s*'([0-9a-f-]{36})';/i);
    const sundaySeriesMatch = repairSql.match(/v_sunday_series_id\s+uuid\s*:=\s*'([0-9a-f-]{36})';/i);
    expect(prayerSeriesMatch?.[1]).toBe('536ed124-6709-4c1e-9532-264b8c10a6aa');
    expect(sundaySeriesMatch?.[1]).toBe('db01de4e-efbd-41ea-aa4c-b1cbb613eedf');
    expect(prayerSeriesMatch?.[1]).not.toBe(sundaySeriesMatch?.[1]);
    expect(repairSql).toContain("'{weekdays}', '[3]'::jsonb");
    expect(repairSql).toContain("'2027-12-29T20:00:00'");
    expect(repairSql).toContain('v_sunday_after <> v_sunday_before');
    expect(repairSql.trim().endsWith('ROLLBACK;')).toBe(true);

    const detailSrc = readProjectFile('src/features/events/EventDetailPage.tsx');
    expect(detailSrc).toContain('addMinistryIds: ministryDiff.toAdd');
    expect(detailSrc).toContain('removeMinistryIds: ministryDiff.toRemove');
    expect(detailSrc).toContain('otros ministerios ya vinculados en otras reuniones de la serie se conservan');
  });
});

describe('Marcha blanca — Paginación, caché y calendario', () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockFrom.mockReset();
  });

  it('fetchAllPagedRows recupera más de 1.000 filas sin truncamiento silencioso', async () => {
    const total = 1250;
    const rows = Array.from({ length: total }, (_, idx) => ({ id: idx + 1 }));
    const result = await fetchAllPagedRows(async (from, to) => ({
      data: rows.slice(from, to + 1),
      error: null,
    }), 500);
    expect(result).toHaveLength(total);
  });

  it('fetchSupabaseEventsBundle pagina determinísticamente con order(id) y range()', async () => {
    const totalEvents = 1150;
    const eventRows = Array.from({ length: totalEvents }, (_, i) => ({
      id: `ev-${String(i).padStart(4, '0')}`,
      organization_id: ORG_ID,
      series_id: null,
      recurrence_key: null,
      name: `Reunión ${i}`,
      event_type: 'Reunión especial',
      description: null,
      location: null,
      instructions: null,
      starts_at: '2027-01-06T23:00:00.000Z',
      ends_at: '2027-01-07T00:30:00.000Z',
      arrival_at: null,
      rehearsal_starts_at: null,
      rehearsal_ends_at: null,
      status: 'scheduled',
      created_by: null,
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
    }));

    const ordersSeen: Record<string, string[]> = {};
    const rangesSeen: Record<string, Array<[number, number]>> = {};

    mockFrom.mockImplementation((table: string) => {
      const state = { orders: [] as string[] };
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        order: (col: string) => {
          state.orders.push(col);
          ordersSeen[table] = state.orders;
          return chain;
        },
        range: async (from: number, to: number) => {
          rangesSeen[table] = rangesSeen[table] ?? [];
          rangesSeen[table].push([from, to]);
          if (table === 'events') {
            return { data: eventRows.slice(from, to + 1), error: null };
          }
          return { data: [], error: null };
        },
      };
      return chain;
    });

    const bundle = await fetchSupabaseEventsBundle(ORG_ID);
    expect(bundle.events).toHaveLength(totalEvents);
    expect(ordersSeen.events).toContain('id');
    expect(rangesSeen.events).toEqual([
      [0, SUPABASE_EVENTS_PAGE_SIZE - 1],
      [SUPABASE_EVENTS_PAGE_SIZE, SUPABASE_EVENTS_PAGE_SIZE * 2 - 1],
      [SUPABASE_EVENTS_PAGE_SIZE * 2, SUPABASE_EVENTS_PAGE_SIZE * 3 - 1],
    ]);
  });

  it('useSupabaseEvents y GeneralCalendarPage mantienen invalidación ampliada y claves de fecha seguras', () => {
    const hookSrc = readProjectFile('src/hooks/useSupabaseEvents.ts');
    expect(hookSrc).toContain("queryKey: ['supabase-planning']");
    expect(hookSrc).toContain("queryKey: ['supabase-my-calendar']");
    expect(hookSrc).toContain("queryKey: ['supabase-replacements']");

    const calSrc = readProjectFile('src/features/calendar/GeneralCalendarPage.tsx');
    expect(calSrc).toContain('parseYmdLocalNoon');
    expect(calSrc).toContain('formatDateKeyLocal');
    expect(calSrc).toContain('Limpiar filtros');
    expect(calSrc).not.toMatch(/getUTCDay\(\)\s*===\s*0/);
    expect(calSrc).not.toMatch(/getDay\(\)\s*===\s*0/);
  });
});
