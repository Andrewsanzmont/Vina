-- ============================================================================
-- VIÑA CONNECT — PROPUESTA INDEPENDIENTE DE REPARACIÓN DE DATOS EXISTENTES
-- Archivo: supabase/pending/14.5_repair_oracion_miercoles.sql
--
-- ADVERTENCIA:
--   - NO EJECUTAR AUTOMÁTICAMENTE EN PRODUCCIÓN.
--   - Corrige EXCLUSIVAMENTE la serie existente "Oración Miercoles"
--     (UUID: 536ed124-6709-4c1e-9532-264b8c10a6aa), creada con weekdays = [0]
--     (51 domingos: 2027-01-10T20:00:00 a 2027-12-26T20:00:00) en lugar de
--     weekdays = [3] (52 miércoles: 2027-01-06T20:00:00 a 2027-12-29T20:00:00,
--     inicio 20:00 y llegada 18:45 America/Santiago).
--   - Protege explícitamente la serie "Reunión de Domingo"
--     (UUID: db01de4e-efbd-41ea-aa4c-b1cbb613eedf, 106 reuniones originales)
--     verificando conteo, identificadores y horarios antes y después.
--   - Captura el snapshot original de los ministerios activos de la plantilla
--     ANTES de desplazar las 51 reuniones, evitando mezclar horarios antiguos
--     y desplazados al crear el 52.º miércoles (2027-12-29).
--   - El bloque transaccional de la SECCIÓN 2 termina en ROLLBACK; por defecto
--     para simular primero (dry-run).
-- ============================================================================


-- ============================================================================
-- SECCIÓN 0 — DIAGNÓSTICO PREVIO OPCIONAL (SOLO LECTURA)
-- Confirmación de las series, formato y dependencias con los UUID verificados.
-- ============================================================================
/*
-- 0.1 Confirmar datos generales de ambas series.
SELECT
    s.id AS series_id,
    s.name,
    s.start_date,
    s.end_date,
    s.timezone,
    s.recurrence_rule,
    s.meeting_times,
    s.duration_minutes,
    s.status,
    COUNT(e.id) AS total_events
FROM public.event_series s
LEFT JOIN public.events e
  ON e.series_id = s.id
WHERE s.id IN (
    '536ed124-6709-4c1e-9532-264b8c10a6aa'::uuid, -- Oración Miercoles
    'db01de4e-efbd-41ea-aa4c-b1cbb613eedf'::uuid  -- Reunión de Domingo
)
GROUP BY s.id
ORDER BY s.created_at;

-- 0.2 Inspeccionar primeras y últimas reuniones de Oración Miercoles.
SELECT
    e.id,
    e.recurrence_key,
    e.name,
    e.status,
    e.starts_at AT TIME ZONE 'America/Santiago' AS starts_cl,
    e.ends_at AT TIME ZONE 'America/Santiago' AS ends_cl,
    e.arrival_at AT TIME ZONE 'America/Santiago' AS arrival_cl,
    e.rehearsal_starts_at AT TIME ZONE 'America/Santiago' AS rehearsal_start_cl,
    e.rehearsal_ends_at AT TIME ZONE 'America/Santiago' AS rehearsal_end_cl,
    EXTRACT(DOW FROM e.starts_at AT TIME ZONE 'America/Santiago')::int AS dow_cl,
    e.created_at,
    e.updated_at,
    (e.updated_at > e.created_at) AS was_modified
FROM public.events e
WHERE e.series_id = '536ed124-6709-4c1e-9532-264b8c10a6aa'::uuid
ORDER BY e.starts_at ASC;

-- 0.3 Verificar dependencias antes de ejecutar la simulación.
WITH target_events AS (
    SELECT id, starts_at, ends_at, status, recurrence_key, updated_at, created_at
    FROM public.events
    WHERE series_id = '536ed124-6709-4c1e-9532-264b8c10a6aa'::uuid
)
SELECT
    (SELECT COUNT(*) FROM target_events) AS total_events,
    (SELECT COUNT(*) FROM target_events WHERE status <> 'scheduled') AS non_scheduled_events,
    (SELECT COUNT(*) FROM target_events WHERE updated_at > created_at) AS individually_modified_events,
    (SELECT COUNT(*) FROM public.event_ministries em WHERE em.event_id IN (SELECT id FROM target_events) AND em.status = 'active') AS active_event_ministries,
    (SELECT COUNT(*) FROM public.event_ministries em WHERE em.event_id IN (SELECT id FROM target_events) AND em.status = 'cancelled') AS cancelled_event_ministries,
    (SELECT COUNT(*) FROM public.planning_revisions r WHERE r.event_id IN (SELECT id FROM target_events)) AS planning_revisions_count,
    (SELECT COUNT(*) FROM public.event_requirements er WHERE er.event_id IN (SELECT id FROM target_events)) AS event_requirements_count,
    (SELECT COUNT(*) FROM public.assignments a WHERE a.event_id IN (SELECT id FROM target_events)) AS assignments_count,
    (SELECT COUNT(*) FROM public.replacement_requests rr JOIN public.assignments a ON a.id = rr.assignment_id WHERE a.event_id IN (SELECT id FROM target_events)) AS replacement_requests_count,
    (SELECT COUNT(*) FROM public.notifications n WHERE n.event_id IN (SELECT id FROM target_events)) AS notifications_count;
*/


-- ============================================================================
-- SECCIÓN 1 — VISTA PREVIA DE MAPEO OPCIONAL (SOLO LECTURA)
-- Muestra el mapeo de las 51 reuniones existentes a los primeros 51 miércoles
-- de 2027 y el 52.º miércoles que se insertaría (2027-12-29 20:00 CL).
-- ============================================================================
/*
WITH existing_events AS (
    SELECT
        e.id,
        e.recurrence_key AS old_key,
        e.starts_at AS old_starts_at,
        e.ends_at AS old_ends_at,
        e.arrival_at AS old_arrival_at,
        row_number() OVER (ORDER BY e.starts_at ASC, e.id ASC) AS rn
    FROM public.events e
    WHERE e.series_id = '536ed124-6709-4c1e-9532-264b8c10a6aa'::uuid
),
expected_wednesdays AS (
    SELECT
        d::date AS wed_date,
        row_number() OVER (ORDER BY d::date ASC) AS rn
    FROM generate_series('2027-01-01'::date, '2027-12-31'::date, interval '1 day') AS d
    WHERE EXTRACT(DOW FROM d)::int = 3
)
SELECT
    w.rn,
    e.id AS existing_event_id,
    CASE WHEN e.id IS NULL THEN 'INSERT (52.º miércoles)' ELSE 'UPDATE (conserva UUID)' END AS operation,
    e.old_key,
    to_char(w.wed_date, 'YYYY-MM-DD') || 'T20:00:00' AS new_key,
    e.old_starts_at AT TIME ZONE 'America/Santiago' AS old_starts_cl,
    ((w.wed_date::text || ' 20:00:00')::timestamp AT TIME ZONE 'America/Santiago') AT TIME ZONE 'America/Santiago' AS new_starts_cl,
    ((w.wed_date::text || ' 20:00:00')::timestamp AT TIME ZONE 'America/Santiago') AS new_starts_utc
FROM expected_wednesdays w
LEFT JOIN existing_events e
  ON e.rn = w.rn
ORDER BY w.rn;
*/


-- ============================================================================
-- SECCIÓN 2 — REPARACIÓN TRANSACCIONAL CON VERIFICACIONES Y REVERSIÓN
--
-- Instrucciones:
--   1. Ejecutar este bloque completo tal como está: termina en ROLLBACK;
--      para validar en simulación sin modificar ningún dato real.
--   2. Verificar en los mensajes NOTICE que todas las comprobaciones pasaron
--      con 0 errores.
--   3. Solo después de confirmar la simulación, cambiar ROLLBACK; por COMMIT;
--      y volver a ejecutar.
-- ============================================================================

BEGIN;

DO $repair$
DECLARE
    -- UUIDs confirmados en producción
    v_series_id uuid := '536ed124-6709-4c1e-9532-264b8c10a6aa';
    v_sunday_series_id uuid := 'db01de4e-efbd-41ea-aa4c-b1cbb613eedf';

    v_series public.event_series%ROWTYPE;
    v_sunday_series public.event_series%ROWTYPE;

    -- Conteos y validaciones previas
    v_existing_count integer;
    v_expected_count integer;
    v_before_min_key text;
    v_before_max_key text;
    v_before_wrong_dow integer;
    v_before_wrong_time integer;
    v_before_wrong_arrival integer;
    v_non_scheduled integer;
    v_modified_count integer;
    v_deps_count integer;
    v_conflict_count integer;

    -- Integridad de serie dominical (106 reuniones)
    v_sunday_before integer;
    v_sunday_after integer;
    v_sunday_fingerprint_before text;
    v_sunday_fingerprint_after text;

    -- Snapshots originales de oración (51 reuniones + sus ministerios)
    v_before_prayer_event_ids uuid[];
    v_before_prayer_fingerprint text;
    v_after_prayer_fingerprint text;
    v_preserved_uuid_count integer;

    v_before_ministries_count integer;
    v_before_ministries_fingerprint text;
    v_after_ministries_count integer;
    v_after_ministries_fingerprint text;

    -- Plantilla original (51.ª reunión: 2027-12-26T20:00:00) y sus ministerios activos
    v_template_event public.events%ROWTYPE;
    v_template_duration interval;
    v_template_arrival_offset interval;
    v_template_duration_sec numeric;
    v_template_arrival_offset_sec numeric;
    v_template_rehearsal_start_offset_sec numeric;
    v_template_rehearsal_end_offset_sec numeric;
    v_template_ministries jsonb;
    v_template_active_ministries_count integer;
    v_before_template_ministries_fingerprint text;

    -- Inserción del 52.º miércoles (2027-12-29T20:00:00)
    v_new_event_id uuid;
    v_new_starts_at timestamptz;
    v_new_ends_at timestamptz;
    v_new_arrival_at timestamptz;
    v_inserted_ministries_count integer;
    v_after_new_ministries_count integer;
    v_after_new_ministries_fingerprint text;

    -- Verificaciones finales
    v_series_weekdays_after jsonb;
    v_after_count integer;
    v_after_distinct_dates integer;
    v_after_wrong_dow integer;
    v_after_wrong_time integer;
    v_after_wrong_arrival integer;
    v_after_bad_keys integer;
    v_after_min_date date;
    v_after_max_date date;

    v_new_duration_sec numeric;
    v_new_arrival_offset_sec numeric;
    v_new_rehearsal_start_offset_sec numeric;
    v_new_rehearsal_end_offset_sec numeric;

    v_rec record;
    v_delta interval;
BEGIN
    -- 0. Guardas básicas de seguridad sobre UUIDs
    IF v_series_id IS NULL OR v_sunday_series_id IS NULL THEN
        RAISE EXCEPTION 'ABORTADO: v_series_id y v_sunday_series_id deben estar definidos.';
    END IF;

    IF v_series_id = v_sunday_series_id THEN
        RAISE EXCEPTION 'ABORTADO: v_series_id no puede coincidir con v_sunday_series_id.';
    END IF;

    -- 1. Bloquear y validar la serie objetivo ("Oración Miercoles")
    SELECT * INTO v_series
    FROM public.event_series
    WHERE id = v_series_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'ABORTADO: serie de oración % no encontrada.', v_series_id;
    END IF;

    IF v_series.name ILIKE '%domingo%' THEN
        RAISE EXCEPTION 'ABORTADO: el UUID % corresponde a una serie dominical ("%").', v_series_id, v_series.name;
    END IF;

    IF v_series.start_date <> '2027-01-06'::date OR v_series.end_date <> '2027-12-31'::date THEN
        RAISE EXCEPTION 'ABORTADO: rango inesperado en la serie (% a %). Se esperaba 2027-01-06 a 2027-12-31.', v_series.start_date, v_series.end_date;
    END IF;

    IF v_series.timezone <> 'America/Santiago' THEN
        RAISE EXCEPTION 'ABORTADO: zona horaria inesperada (%). Se esperaba America/Santiago.', v_series.timezone;
    END IF;

    IF COALESCE(v_series.recurrence_rule -> 'weekdays', 'null'::jsonb) <> '[0]'::jsonb THEN
        RAISE EXCEPTION 'ABORTADO: weekdays actual es % y se esperaba [0]. Posible serie ya reparada o modificada.',
            COALESCE(v_series.recurrence_rule -> 'weekdays', 'null'::jsonb);
    END IF;

    -- Validar serie dominical protegida y capturar línea base completa (conteo + IDs + horarios)
    SELECT * INTO v_sunday_series
    FROM public.event_series
    WHERE id = v_sunday_series_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'ABORTADO: serie dominical protegida % no encontrada.', v_sunday_series_id;
    END IF;

    IF v_sunday_series.organization_id <> v_series.organization_id THEN
        RAISE EXCEPTION 'ABORTADO: ambas series no pertenecen a la misma organización.';
    END IF;

    SELECT
        COUNT(*),
        md5(COALESCE(string_agg(
            format(
                '%s|%s|%s|%s|%s|%s|%s|%s',
                e.id,
                COALESCE(e.recurrence_key, ''),
                COALESCE(to_char(e.starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), ''),
                COALESCE(to_char(e.ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), ''),
                COALESCE(to_char(e.arrival_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), ''),
                COALESCE(to_char(e.rehearsal_starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), ''),
                COALESCE(to_char(e.rehearsal_ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), ''),
                COALESCE(e.status, '')
            ),
            ';' ORDER BY e.id
        ), ''))
    INTO v_sunday_before, v_sunday_fingerprint_before
    FROM public.events e
    WHERE e.series_id = v_sunday_series_id;

    IF v_sunday_before <> 106 THEN
        RAISE EXCEPTION 'ABORTADO: se esperaban exactamente 106 reuniones dominicales originales, se encontraron %.', v_sunday_before;
    END IF;

    -- 2. Bloquear todas las reuniones de la serie objetivo y validar estado inicial confirmado
    PERFORM e.id
    FROM public.events e
    WHERE e.series_id = v_series_id
    ORDER BY e.id
    FOR UPDATE;

    SELECT
        COUNT(*),
        MIN(e.recurrence_key),
        MAX(e.recurrence_key),
        COUNT(*) FILTER (WHERE EXTRACT(DOW FROM e.starts_at AT TIME ZONE 'America/Santiago')::int <> 0),
        COUNT(*) FILTER (WHERE to_char(e.starts_at AT TIME ZONE 'America/Santiago', 'HH24:MI') <> '20:00'),
        COUNT(*) FILTER (
            WHERE e.arrival_at IS NULL
               OR to_char(e.arrival_at AT TIME ZONE 'America/Santiago', 'HH24:MI') <> '18:45'
               OR round(EXTRACT(EPOCH FROM (e.starts_at - e.arrival_at))::numeric, 3) <> 4500.000
        )
    INTO
        v_existing_count,
        v_before_min_key,
        v_before_max_key,
        v_before_wrong_dow,
        v_before_wrong_time,
        v_before_wrong_arrival
    FROM public.events e
    WHERE e.series_id = v_series_id;

    SELECT COUNT(*) INTO v_expected_count
    FROM generate_series('2027-01-01'::date, '2027-12-31'::date, interval '1 day') AS d
    WHERE EXTRACT(DOW FROM d)::int = 3;

    IF v_expected_count <> 52 THEN
        RAISE EXCEPTION 'ABORTADO: se esperaban 52 miércoles en 2027, se calcularon %.', v_expected_count;
    END IF;

    IF v_existing_count <> 51 THEN
        RAISE EXCEPTION 'ABORTADO: se esperaban exactamente 51 reuniones existentes en oración, se encontraron %.', v_existing_count;
    END IF;

    IF v_before_min_key <> '2027-01-10T20:00:00' OR v_before_max_key <> '2027-12-26T20:00:00' THEN
        RAISE EXCEPTION 'ABORTADO: claves iniciales inesperadas (min=%, max=%). Se esperaba 2027-01-10T20:00:00 a 2027-12-26T20:00:00.',
            v_before_min_key, v_before_max_key;
    END IF;

    IF v_before_wrong_dow > 0 OR v_before_wrong_time > 0 OR v_before_wrong_arrival > 0 THEN
        RAISE EXCEPTION 'ABORTADO: estado horario inicial inesperado (wrong_dow=%, wrong_time=%, wrong_arrival=%).',
            v_before_wrong_dow, v_before_wrong_time, v_before_wrong_arrival;
    END IF;

    -- 3. Detenerse ante estados alterados, ediciones individuales o dependencias
    SELECT COUNT(*) INTO v_non_scheduled
    FROM public.events
    WHERE series_id = v_series_id
      AND status <> 'scheduled';

    IF v_non_scheduled > 0 THEN
        RAISE EXCEPTION 'ABORTADO: existen % reuniones con estado distinto de scheduled.', v_non_scheduled;
    END IF;

    SELECT COUNT(*) INTO v_modified_count
    FROM public.events
    WHERE series_id = v_series_id
      AND updated_at > created_at;

    IF v_modified_count > 0 THEN
        RAISE EXCEPTION 'ABORTADO: existen % reuniones modificadas individualmente (updated_at > created_at). Revisa manualmente.', v_modified_count;
    END IF;

    SELECT
        (SELECT COUNT(*) FROM public.planning_revisions WHERE event_id IN (SELECT id FROM public.events WHERE series_id = v_series_id)) +
        (SELECT COUNT(*) FROM public.event_requirements WHERE event_id IN (SELECT id FROM public.events WHERE series_id = v_series_id)) +
        (SELECT COUNT(*) FROM public.assignments WHERE event_id IN (SELECT id FROM public.events WHERE series_id = v_series_id)) +
        (SELECT COUNT(*) FROM public.replacement_requests rr JOIN public.assignments a ON a.id = rr.assignment_id WHERE a.event_id IN (SELECT id FROM public.events WHERE series_id = v_series_id)) +
        (SELECT COUNT(*) FROM public.notifications WHERE event_id IN (SELECT id FROM public.events WHERE series_id = v_series_id))
    INTO v_deps_count;

    IF v_deps_count > 0 THEN
        RAISE EXCEPTION 'ABORTADO: la serie tiene % dependencias registradas (planificación, requerimientos, asignaciones, reemplazos o notificaciones). Requiere revisión manual.', v_deps_count;
    END IF;

    -- 4. Verificar posibles colisiones de recurrence_key con eventos fuera de esta serie
    SELECT COUNT(*) INTO v_conflict_count
    FROM generate_series('2027-01-01'::date, '2027-12-31'::date, interval '1 day') AS d
    WHERE EXTRACT(DOW FROM d)::int = 3
      AND EXISTS (
          SELECT 1
          FROM public.events other_ev
          WHERE other_ev.organization_id = v_series.organization_id
            AND other_ev.series_id IS DISTINCT FROM v_series_id
            AND other_ev.recurrence_key = to_char(d::date, 'YYYY-MM-DD') || 'T20:00:00'
      );

    IF v_conflict_count > 0 THEN
        RAISE EXCEPTION 'ABORTADO: se detectaron % colisiones de recurrence_key con eventos fuera de esta serie.', v_conflict_count;
    END IF;

    -- 4.1 Bloquear filas de event_ministries y capturar SNAPSHOTS ORIGINALES
    --     (antes de modificar cualquier fecha de eventos o ministerios).
    PERFORM em.event_id, em.ministry_id
    FROM public.event_ministries em
    JOIN public.events e ON e.id = em.event_id
    WHERE e.series_id = v_series_id
    ORDER BY em.event_id, em.ministry_id
    FOR UPDATE;

    -- Snapshot de los 51 UUID y sus duraciones/offsets relativos originales
    SELECT
        array_agg(e.id ORDER BY e.id),
        md5(COALESCE(string_agg(
            format(
                '%s|%s|%s|%s|%s|%s',
                e.id,
                COALESCE(round(EXTRACT(EPOCH FROM (e.ends_at - e.starts_at))::numeric, 3)::text, ''),
                COALESCE(round(EXTRACT(EPOCH FROM (e.starts_at - e.arrival_at))::numeric, 3)::text, ''),
                COALESCE(round(EXTRACT(EPOCH FROM (e.starts_at - e.rehearsal_starts_at))::numeric, 3)::text, ''),
                COALESCE(round(EXTRACT(EPOCH FROM (e.starts_at - e.rehearsal_ends_at))::numeric, 3)::text, ''),
                COALESCE(e.status, '')
            ),
            ';' ORDER BY e.id
        ), ''))
    INTO v_before_prayer_event_ids, v_before_prayer_fingerprint
    FROM public.events e
    WHERE e.series_id = v_series_id;

    -- Snapshot de TODOS los ministerios (active y cancelled) de las 51 reuniones
    SELECT
        COUNT(*),
        md5(COALESCE(string_agg(
            format(
                '%s|%s|%s|%s|%s|%s|%s|%s',
                em.event_id,
                em.ministry_id,
                COALESCE(em.status, ''),
                COALESCE(em.instructions, ''),
                COALESCE(round(EXTRACT(EPOCH FROM (e.starts_at - em.arrival_at))::numeric, 3)::text, ''),
                COALESCE(round(EXTRACT(EPOCH FROM (e.starts_at - em.preparation_starts_at))::numeric, 3)::text, ''),
                COALESCE(round(EXTRACT(EPOCH FROM (e.starts_at - em.rehearsal_starts_at))::numeric, 3)::text, ''),
                COALESCE(round(EXTRACT(EPOCH FROM (e.starts_at - em.rehearsal_ends_at))::numeric, 3)::text, '')
            ),
            ';' ORDER BY em.event_id, em.ministry_id
        ), ''))
    INTO v_before_ministries_count, v_before_ministries_fingerprint
    FROM public.event_ministries em
    JOIN public.events e ON e.id = em.event_id
    WHERE e.series_id = v_series_id;

    -- Capturar evento plantilla ORIGINAL (51.ª reunión: 2027-12-26T20:00:00)
    SELECT * INTO v_template_event
    FROM public.events
    WHERE series_id = v_series_id
    ORDER BY starts_at DESC, id DESC
    LIMIT 1;

    v_template_duration := v_template_event.ends_at - v_template_event.starts_at;
    v_template_arrival_offset := v_template_event.starts_at - v_template_event.arrival_at;

    v_template_duration_sec := round(EXTRACT(EPOCH FROM v_template_duration)::numeric, 3);
    v_template_arrival_offset_sec := round(EXTRACT(EPOCH FROM v_template_arrival_offset)::numeric, 3);
    v_template_rehearsal_start_offset_sec := CASE
        WHEN v_template_event.rehearsal_starts_at IS NOT NULL
            THEN round(EXTRACT(EPOCH FROM (v_template_event.starts_at - v_template_event.rehearsal_starts_at))::numeric, 3)
        ELSE NULL
    END;
    v_template_rehearsal_end_offset_sec := CASE
        WHEN v_template_event.rehearsal_ends_at IS NOT NULL
            THEN round(EXTRACT(EPOCH FROM (v_template_event.starts_at - v_template_event.rehearsal_ends_at))::numeric, 3)
        ELSE NULL
    END;

    -- Capturar ministerios ACTIVOS ORIGINALES de la plantilla (MISMA referencia
    -- temporal que v_template_event.starts_at, ANTES de cualquier UPDATE).
    SELECT
        COUNT(*),
        COALESCE(
            jsonb_agg(
                jsonb_build_object(
                    'organization_id', em.organization_id,
                    'ministry_id', em.ministry_id,
                    'arrival_at', em.arrival_at,
                    'preparation_starts_at', em.preparation_starts_at,
                    'rehearsal_starts_at', em.rehearsal_starts_at,
                    'rehearsal_ends_at', em.rehearsal_ends_at,
                    'instructions', em.instructions
                )
                ORDER BY em.ministry_id
            ),
            '[]'::jsonb
        ),
        md5(COALESCE(string_agg(
            format(
                '%s|%s|%s|%s|%s|%s|%s',
                em.ministry_id,
                'active',
                COALESCE(em.instructions, ''),
                COALESCE(round(EXTRACT(EPOCH FROM (v_template_event.starts_at - em.arrival_at))::numeric, 3)::text, ''),
                COALESCE(round(EXTRACT(EPOCH FROM (v_template_event.starts_at - em.preparation_starts_at))::numeric, 3)::text, ''),
                COALESCE(round(EXTRACT(EPOCH FROM (v_template_event.starts_at - em.rehearsal_starts_at))::numeric, 3)::text, ''),
                COALESCE(round(EXTRACT(EPOCH FROM (v_template_event.starts_at - em.rehearsal_ends_at))::numeric, 3)::text, '')
            ),
            ';' ORDER BY em.ministry_id
        ), ''))
    INTO
        v_template_active_ministries_count,
        v_template_ministries,
        v_before_template_ministries_fingerprint
    FROM public.event_ministries em
    WHERE em.event_id = v_template_event.id
      AND em.status = 'active';

    -- 5. Corregir weekdays en event_series.recurrence_rule de [0] a [3]
    UPDATE public.event_series
    SET
        recurrence_rule = jsonb_set(COALESCE(recurrence_rule, '{}'::jsonb), '{weekdays}', '[3]'::jsonb, true),
        updated_at = now()
    WHERE id = v_series_id;

    -- 6. Evitar colisión temporal de índice único en recurrence_key al reasignar fechas
    UPDATE public.events
    SET recurrence_key = 'repair-tmp:' || id::text
    WHERE series_id = v_series_id;

    -- 7. Desplazar las 51 reuniones existentes conservando sus UUID y vínculos event_ministries
    FOR v_rec IN
        WITH existing_events AS (
            SELECT
                e.*,
                row_number() OVER (ORDER BY e.starts_at ASC, e.id ASC) AS rn
            FROM public.events e
            WHERE e.series_id = v_series_id
        ),
        expected_wednesdays AS (
            SELECT
                d::date AS wed_date,
                row_number() OVER (ORDER BY d::date ASC) AS rn
            FROM generate_series('2027-01-01'::date, '2027-12-31'::date, interval '1 day') AS d
            WHERE EXTRACT(DOW FROM d)::int = 3
        )
        SELECT
            ev.id,
            ev.starts_at AS old_starts_at,
            ev.ends_at AS old_ends_at,
            ev.arrival_at AS old_arrival_at,
            ev.rehearsal_starts_at AS old_rehearsal_starts_at,
            ev.rehearsal_ends_at AS old_rehearsal_ends_at,
            w.wed_date,
            ((w.wed_date::text || ' 20:00:00')::timestamp AT TIME ZONE 'America/Santiago') AS new_starts_at
        FROM existing_events ev
        JOIN expected_wednesdays w
          ON w.rn = ev.rn
        ORDER BY w.rn
    LOOP
        v_delta := v_rec.new_starts_at - v_rec.old_starts_at;

        UPDATE public.events
        SET
            recurrence_key = to_char(v_rec.wed_date, 'YYYY-MM-DD') || 'T20:00:00',
            starts_at = v_rec.new_starts_at,
            ends_at = v_rec.new_starts_at + (v_rec.old_ends_at - v_rec.old_starts_at),
            arrival_at = CASE
                WHEN v_rec.old_arrival_at IS NOT NULL
                    THEN v_rec.new_starts_at - (v_rec.old_starts_at - v_rec.old_arrival_at)
                ELSE NULL
            END,
            rehearsal_starts_at = CASE
                WHEN v_rec.old_rehearsal_starts_at IS NOT NULL
                    THEN v_rec.old_rehearsal_starts_at + v_delta
                ELSE NULL
            END,
            rehearsal_ends_at = CASE
                WHEN v_rec.old_rehearsal_ends_at IS NOT NULL
                    THEN v_rec.old_rehearsal_ends_at + v_delta
                ELSE NULL
            END,
            updated_at = now()
        WHERE id = v_rec.id;

        -- Desplazar horarios personalizados en event_ministries conservando estado y offsets
        -- (tanto active como cancelled mantienen coherencia temporal con su reunión).
        UPDATE public.event_ministries
        SET
            arrival_at = arrival_at + v_delta,
            preparation_starts_at = preparation_starts_at + v_delta,
            rehearsal_starts_at = rehearsal_starts_at + v_delta,
            rehearsal_ends_at = rehearsal_ends_at + v_delta,
            updated_at = now()
        WHERE event_id = v_rec.id;
    END LOOP;

    -- 8. Insertar el 52.º miércoles faltante (2027-12-29 20:00 America/Santiago)
    --    usando EXCLUSIVAMENTE valores originales de v_template_event y v_template_ministries.
    v_new_starts_at := ('2027-12-29 20:00:00'::timestamp AT TIME ZONE 'America/Santiago');
    v_new_ends_at := v_new_starts_at + v_template_duration;
    v_new_arrival_at := v_new_starts_at - v_template_arrival_offset;

    INSERT INTO public.events (
        organization_id,
        series_id,
        recurrence_key,
        name,
        event_type,
        description,
        location,
        instructions,
        starts_at,
        ends_at,
        arrival_at,
        rehearsal_starts_at,
        rehearsal_ends_at,
        status,
        created_by
    )
    VALUES (
        v_template_event.organization_id,
        v_series_id,
        '2027-12-29T20:00:00',
        v_template_event.name,
        v_template_event.event_type,
        v_template_event.description,
        v_template_event.location,
        v_template_event.instructions,
        v_new_starts_at,
        v_new_ends_at,
        v_new_arrival_at,
        CASE
            WHEN v_template_event.rehearsal_starts_at IS NOT NULL
                THEN v_new_starts_at - (v_template_event.starts_at - v_template_event.rehearsal_starts_at)
            ELSE NULL
        END,
        CASE
            WHEN v_template_event.rehearsal_ends_at IS NOT NULL
                THEN v_new_starts_at - (v_template_event.starts_at - v_template_event.rehearsal_ends_at)
            ELSE NULL
        END,
        'scheduled',
        v_template_event.created_by
    )
    RETURNING id INTO v_new_event_id;

    -- Copiar los ministerios activos usando el snapshot ORIGINAL (v_template_ministries)
    -- comparado contra el starts_at ORIGINAL (v_template_event.starts_at).
    INSERT INTO public.event_ministries (
        organization_id,
        event_id,
        ministry_id,
        arrival_at,
        preparation_starts_at,
        rehearsal_starts_at,
        rehearsal_ends_at,
        instructions,
        status
    )
    SELECT
        m.organization_id,
        v_new_event_id,
        m.ministry_id,
        CASE
            WHEN m.arrival_at IS NOT NULL
                THEN v_new_starts_at - (v_template_event.starts_at - m.arrival_at)
            ELSE NULL
        END,
        CASE
            WHEN m.preparation_starts_at IS NOT NULL
                THEN v_new_starts_at - (v_template_event.starts_at - m.preparation_starts_at)
            ELSE NULL
        END,
        CASE
            WHEN m.rehearsal_starts_at IS NOT NULL
                THEN v_new_starts_at - (v_template_event.starts_at - m.rehearsal_starts_at)
            ELSE NULL
        END,
        CASE
            WHEN m.rehearsal_ends_at IS NOT NULL
                THEN v_new_starts_at - (v_template_event.starts_at - m.rehearsal_ends_at)
            ELSE NULL
        END,
        m.instructions,
        'active'
    FROM jsonb_to_recordset(v_template_ministries) AS m(
        organization_id uuid,
        ministry_id uuid,
        arrival_at timestamptz,
        preparation_starts_at timestamptz,
        rehearsal_starts_at timestamptz,
        rehearsal_ends_at timestamptz,
        instructions text
    );

    GET DIAGNOSTICS v_inserted_ministries_count = ROW_COUNT;

    IF v_inserted_ministries_count <> v_template_active_ministries_count THEN
        RAISE EXCEPTION 'ABORTADO: se copiaron % ministerios al 52.º miércoles, se esperaban %.',
            v_inserted_ministries_count, v_template_active_ministries_count;
    END IF;

    -- 9. Verificaciones finales completas dentro de la misma transacción

    -- 9.1 weekdays actualizado en event_series
    SELECT recurrence_rule -> 'weekdays'
    INTO v_series_weekdays_after
    FROM public.event_series
    WHERE id = v_series_id;

    IF v_series_weekdays_after IS DISTINCT FROM '[3]'::jsonb THEN
        RAISE EXCEPTION 'ABORTADO: event_series.recurrence_rule.weekdays quedó en % en lugar de [3].', v_series_weekdays_after;
    END IF;

    -- 9.2 Exactamente 52 miércoles distintos, 2027-01-06 a 2027-12-29, 20:00 CL y llegada 18:45 CL
    SELECT
        COUNT(*),
        COUNT(DISTINCT (e.starts_at AT TIME ZONE 'America/Santiago')::date),
        COUNT(*) FILTER (WHERE EXTRACT(DOW FROM e.starts_at AT TIME ZONE 'America/Santiago')::int <> 3),
        COUNT(*) FILTER (WHERE to_char(e.starts_at AT TIME ZONE 'America/Santiago', 'HH24:MI') <> '20:00'),
        COUNT(*) FILTER (
            WHERE e.arrival_at IS NULL
               OR to_char(e.arrival_at AT TIME ZONE 'America/Santiago', 'HH24:MI') <> '18:45'
               OR round(EXTRACT(EPOCH FROM (e.starts_at - e.arrival_at))::numeric, 3) <> 4500.000
        ),
        COUNT(*) FILTER (
            WHERE e.recurrence_key IS DISTINCT FROM (to_char(e.starts_at AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD') || 'T20:00:00')
        ),
        MIN((e.starts_at AT TIME ZONE 'America/Santiago')::date),
        MAX((e.starts_at AT TIME ZONE 'America/Santiago')::date)
    INTO
        v_after_count,
        v_after_distinct_dates,
        v_after_wrong_dow,
        v_after_wrong_time,
        v_after_wrong_arrival,
        v_after_bad_keys,
        v_after_min_date,
        v_after_max_date
    FROM public.events e
    WHERE e.series_id = v_series_id;

    IF v_after_count <> 52
       OR v_after_distinct_dates <> 52
       OR v_after_wrong_dow <> 0
       OR v_after_wrong_time <> 0
       OR v_after_wrong_arrival <> 0
       OR v_after_bad_keys <> 0
       OR v_after_min_date <> '2027-01-06'::date
       OR v_after_max_date <> '2027-12-29'::date THEN
        RAISE EXCEPTION 'ABORTADO: verificación de calendario falló (count=%, distinct=%, wrong_dow=%, wrong_time=%, wrong_arrival=%, bad_keys=%, min=%, max=%).',
            v_after_count, v_after_distinct_dates, v_after_wrong_dow, v_after_wrong_time,
            v_after_wrong_arrival, v_after_bad_keys, v_after_min_date, v_after_max_date;
    END IF;

    -- 9.3 Conservación de los 51 UUID anteriores + sus duraciones y horarios relativos
    SELECT COUNT(*) INTO v_preserved_uuid_count
    FROM public.events e
    WHERE e.series_id = v_series_id
      AND e.id = ANY(v_before_prayer_event_ids);

    IF v_preserved_uuid_count <> 51 OR v_new_event_id = ANY(v_before_prayer_event_ids) THEN
        RAISE EXCEPTION 'ABORTADO: no se conservaron exactamente los 51 UUID anteriores (preserved=%, new_id=%).',
            v_preserved_uuid_count, v_new_event_id;
    END IF;

    SELECT
        md5(COALESCE(string_agg(
            format(
                '%s|%s|%s|%s|%s|%s',
                e.id,
                COALESCE(round(EXTRACT(EPOCH FROM (e.ends_at - e.starts_at))::numeric, 3)::text, ''),
                COALESCE(round(EXTRACT(EPOCH FROM (e.starts_at - e.arrival_at))::numeric, 3)::text, ''),
                COALESCE(round(EXTRACT(EPOCH FROM (e.starts_at - e.rehearsal_starts_at))::numeric, 3)::text, ''),
                COALESCE(round(EXTRACT(EPOCH FROM (e.starts_at - e.rehearsal_ends_at))::numeric, 3)::text, ''),
                COALESCE(e.status, '')
            ),
            ';' ORDER BY e.id
        ), ''))
    INTO v_after_prayer_fingerprint
    FROM public.events e
    WHERE e.series_id = v_series_id
      AND e.id = ANY(v_before_prayer_event_ids);

    IF v_after_prayer_fingerprint IS DISTINCT FROM v_before_prayer_fingerprint THEN
        RAISE EXCEPTION 'ABORTADO: varió la duración, estado u horarios relativos de alguna de las 51 reuniones existentes.';
    END IF;

    -- 9.4 Duración y horarios relativos del 52.º miércoles coinciden con la plantilla original
    SELECT
        round(EXTRACT(EPOCH FROM (e.ends_at - e.starts_at))::numeric, 3),
        CASE WHEN e.arrival_at IS NOT NULL THEN round(EXTRACT(EPOCH FROM (e.starts_at - e.arrival_at))::numeric, 3) ELSE NULL END,
        CASE WHEN e.rehearsal_starts_at IS NOT NULL THEN round(EXTRACT(EPOCH FROM (e.starts_at - e.rehearsal_starts_at))::numeric, 3) ELSE NULL END,
        CASE WHEN e.rehearsal_ends_at IS NOT NULL THEN round(EXTRACT(EPOCH FROM (e.starts_at - e.rehearsal_ends_at))::numeric, 3) ELSE NULL END
    INTO
        v_new_duration_sec,
        v_new_arrival_offset_sec,
        v_new_rehearsal_start_offset_sec,
        v_new_rehearsal_end_offset_sec
    FROM public.events e
    WHERE e.id = v_new_event_id;

    IF v_new_duration_sec IS DISTINCT FROM v_template_duration_sec
       OR v_new_arrival_offset_sec IS DISTINCT FROM v_template_arrival_offset_sec
       OR v_new_rehearsal_start_offset_sec IS DISTINCT FROM v_template_rehearsal_start_offset_sec
       OR v_new_rehearsal_end_offset_sec IS DISTINCT FROM v_template_rehearsal_end_offset_sec THEN
        RAISE EXCEPTION 'ABORTADO: el 52.º miércoles no conserva exactamente la duración u horarios relativos de la plantilla.';
    END IF;

    -- 9.5 Conservación de ministerios y horarios relativos en las 51 reuniones desplazadas
    SELECT
        COUNT(*),
        md5(COALESCE(string_agg(
            format(
                '%s|%s|%s|%s|%s|%s|%s|%s',
                em.event_id,
                em.ministry_id,
                COALESCE(em.status, ''),
                COALESCE(em.instructions, ''),
                COALESCE(round(EXTRACT(EPOCH FROM (e.starts_at - em.arrival_at))::numeric, 3)::text, ''),
                COALESCE(round(EXTRACT(EPOCH FROM (e.starts_at - em.preparation_starts_at))::numeric, 3)::text, ''),
                COALESCE(round(EXTRACT(EPOCH FROM (e.starts_at - em.rehearsal_starts_at))::numeric, 3)::text, ''),
                COALESCE(round(EXTRACT(EPOCH FROM (e.starts_at - em.rehearsal_ends_at))::numeric, 3)::text, '')
            ),
            ';' ORDER BY em.event_id, em.ministry_id
        ), ''))
    INTO v_after_ministries_count, v_after_ministries_fingerprint
    FROM public.event_ministries em
    JOIN public.events e ON e.id = em.event_id
    WHERE e.series_id = v_series_id
      AND e.id = ANY(v_before_prayer_event_ids);

    IF v_after_ministries_count <> v_before_ministries_count
       OR v_after_ministries_fingerprint IS DISTINCT FROM v_before_ministries_fingerprint THEN
        RAISE EXCEPTION 'ABORTADO: variaron los ministerios u horarios relativos en alguna de las 51 reuniones desplazadas (antes=%, después=%).',
            v_before_ministries_count, v_after_ministries_count;
    END IF;

    -- 9.6 Ministerios y horarios relativos copiados al 52.º miércoles coinciden con la plantilla ORIGINAL
    SELECT
        COUNT(*),
        md5(COALESCE(string_agg(
            format(
                '%s|%s|%s|%s|%s|%s|%s',
                em.ministry_id,
                COALESCE(em.status, ''),
                COALESCE(em.instructions, ''),
                COALESCE(round(EXTRACT(EPOCH FROM (e.starts_at - em.arrival_at))::numeric, 3)::text, ''),
                COALESCE(round(EXTRACT(EPOCH FROM (e.starts_at - em.preparation_starts_at))::numeric, 3)::text, ''),
                COALESCE(round(EXTRACT(EPOCH FROM (e.starts_at - em.rehearsal_starts_at))::numeric, 3)::text, ''),
                COALESCE(round(EXTRACT(EPOCH FROM (e.starts_at - em.rehearsal_ends_at))::numeric, 3)::text, '')
            ),
            ';' ORDER BY em.ministry_id
        ), ''))
    INTO v_after_new_ministries_count, v_after_new_ministries_fingerprint
    FROM public.event_ministries em
    JOIN public.events e ON e.id = em.event_id
    WHERE em.event_id = v_new_event_id;

    IF v_after_new_ministries_count <> v_template_active_ministries_count
       OR v_after_new_ministries_fingerprint IS DISTINCT FROM v_before_template_ministries_fingerprint THEN
        RAISE EXCEPTION 'ABORTADO: los ministerios u horarios relativos del 52.º miércoles no coinciden con el snapshot original de la plantilla (esperados=%, obtenidos=%).',
            v_template_active_ministries_count, v_after_new_ministries_count;
    END IF;

    -- 9.7 Integridad exacta de las 106 reuniones dominicales (conteo + IDs + horarios)
    SELECT
        COUNT(*),
        md5(COALESCE(string_agg(
            format(
                '%s|%s|%s|%s|%s|%s|%s|%s',
                e.id,
                COALESCE(e.recurrence_key, ''),
                COALESCE(to_char(e.starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), ''),
                COALESCE(to_char(e.ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), ''),
                COALESCE(to_char(e.arrival_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), ''),
                COALESCE(to_char(e.rehearsal_starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), ''),
                COALESCE(to_char(e.rehearsal_ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), ''),
                COALESCE(e.status, '')
            ),
            ';' ORDER BY e.id
        ), ''))
    INTO v_sunday_after, v_sunday_fingerprint_after
    FROM public.events e
    WHERE e.series_id = v_sunday_series_id;

    IF v_sunday_after <> 106
       OR v_sunday_after <> v_sunday_before
       OR v_sunday_fingerprint_after IS DISTINCT FROM v_sunday_fingerprint_before THEN
        RAISE EXCEPTION 'ABORTADO: se detectó alteración en la serie dominical protegida (before=%, after=%, fp_match=%).',
            v_sunday_before, v_sunday_after, (v_sunday_fingerprint_after = v_sunday_fingerprint_before);
    END IF;

    -- 10. Auditoría
    INSERT INTO public.audit_logs (
        organization_id,
        actor_user_id,
        action,
        entity_type,
        entity_id,
        old_values,
        new_values,
        metadata
    )
    VALUES (
        v_series.organization_id,
        auth.uid(),
        'repair_recurring_series_weekdays',
        'event_series',
        v_series_id,
        jsonb_build_object(
            'weekdays', v_series.recurrence_rule -> 'weekdays',
            'events_count', v_existing_count,
            'first_key', v_before_min_key,
            'last_key', v_before_max_key
        ),
        jsonb_build_object(
            'weekdays', v_series_weekdays_after,
            'events_count', v_after_count,
            'distinct_dates_count', v_after_distinct_dates,
            'first_date_cl', v_after_min_date,
            'last_date_cl', v_after_max_date
        ),
        jsonb_build_object(
            'preserved_uuid_count', v_preserved_uuid_count,
            'template_event_id', v_template_event.id,
            'inserted_event_id', v_new_event_id,
            'shifted_event_ministries_count', v_after_ministries_count,
            'copied_event_ministries_count', v_after_new_ministries_count,
            'sunday_series_id', v_sunday_series_id,
            'sunday_series_untouched_count', v_sunday_after,
            'sunday_series_fingerprint', v_sunday_fingerprint_after
        )
    );

    RAISE NOTICE 'OK [Oración Miercoles %]: weekdays [0]->[3], % miércoles distintos (% a %, inicio 20:00 CL, llegada 18:45 CL).',
        v_series_id, v_after_distinct_dates, v_after_min_date, v_after_max_date;
    RAISE NOTICE 'OK [Conservación]: % UUID originales intactos, % vínculos event_ministries desplazados con offsets idénticos, 52.º miércoles % creado con % ministerios activos desde snapshot original.',
        v_preserved_uuid_count, v_after_ministries_count, v_new_event_id, v_after_new_ministries_count;
    RAISE NOTICE 'OK [Serie Dominical %]: % reuniones intactas (IDs y horarios verificados, fingerprint=%).',
        v_sunday_series_id, v_sunday_after, v_sunday_fingerprint_after;
END;
$repair$;

-- Simulación segura por defecto.
-- SOLO después de revisar los mensajes NOTICE y confirmar 0 errores,
-- reemplazar ROLLBACK; por COMMIT; y volver a ejecutar.
ROLLBACK;
