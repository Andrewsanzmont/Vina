-- ============================================================================
-- VIÑA CONNECT — PROPUESTA INDEPENDIENTE DE REPARACIÓN DE DATOS EXISTENTES
-- Archivo: supabase/pending/14.5_repair_oracion_miercoles.sql
--
-- ADVERTENCIA:
--   - NO EJECUTAR AUTOMÁTICAMENTE.
--   - Este script corrige EXCLUSIVAMENTE la serie existente "Oración Miercoles"
--     que se creó con weekdays = [0] (51 domingos) en lugar de weekdays = [3]
--     (52 miércoles del 2027-01-06 al 2027-12-29 a las 20:00 America/Santiago).
--   - NO afecta ninguna reunión de la serie dominical ("Reunión de Domingo").
--   - El bloque transaccional de la SECCIÓN 2 termina en ROLLBACK; por defecto
--     para realizar primero una simulación (dry-run) segura.
-- ============================================================================


-- ============================================================================
-- SECCIÓN 0 — IDENTIFICACIÓN INEQUÍVOCA Y DIAGNÓSTICO PREVIO (SOLO LECTURA)
-- ============================================================================

-- 0.1 Obtener el UUID exacto de "Oración Miercoles" y confirmar la serie dominical.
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
WHERE s.name ILIKE '%oraci%'
   OR s.name ILIKE '%mi%rcoles%'
   OR s.name ILIKE '%domingo%'
GROUP BY s.id
ORDER BY s.created_at;

-- 0.2 Inspeccionar formato exacto de recurrence_key, llegada, ensayo y estado
--     (reemplazar <UUID_ORACION_MIERCOLES> antes de ejecutar).
/*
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
WHERE e.series_id = '<UUID_ORACION_MIERCOLES>'::uuid
ORDER BY e.starts_at ASC
LIMIT 10;
*/

-- 0.3 Verificar dependencias y conflictos potenciales antes de tocar datos.
/*
WITH target_events AS (
    SELECT id, starts_at, ends_at, status, recurrence_key, updated_at, created_at
    FROM public.events
    WHERE series_id = '<UUID_ORACION_MIERCOLES>'::uuid
)
SELECT
    (SELECT COUNT(*) FROM target_events) AS total_events,
    (SELECT COUNT(*) FROM target_events WHERE status <> 'scheduled') AS non_scheduled_events,
    (SELECT COUNT(*) FROM target_events WHERE updated_at > created_at) AS individually_modified_events,
    (SELECT COUNT(*) FROM public.event_ministries em WHERE em.event_id IN (SELECT id FROM target_events) AND em.status = 'active') AS active_event_ministries,
    (SELECT COUNT(*) FROM public.planning_revisions r WHERE r.event_id IN (SELECT id FROM target_events)) AS planning_revisions_count,
    (SELECT COUNT(*) FROM public.event_requirements er WHERE er.event_id IN (SELECT id FROM target_events)) AS event_requirements_count,
    (SELECT COUNT(*) FROM public.assignments a WHERE a.event_id IN (SELECT id FROM target_events)) AS assignments_count,
    (SELECT COUNT(*) FROM public.replacement_requests rr JOIN public.assignments a ON a.id = rr.assignment_id WHERE a.event_id IN (SELECT id FROM target_events)) AS replacement_requests_count,
    (SELECT COUNT(*) FROM public.notifications n WHERE n.event_id IN (SELECT id FROM target_events)) AS notifications_count;
*/


-- ============================================================================
-- SECCIÓN 1 — VISTA PREVIA DE MAPEO (SOLO LECTURA)
-- Muestra cómo se mapearían las 51 reuniones existentes a los primeros 51
-- miércoles de 2027 y qué 52.º miércoles se insertaría (2027-12-29 20:00 CL).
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
    WHERE e.series_id = '<UUID_ORACION_MIERCOLES>'::uuid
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
--   1. Reemplazar el UUID placeholder en v_series_id.
--   2. Confirmar en la Sección 0.2 el formato real de recurrence_key
--      (por defecto se usa 'YYYY-MM-DD"T"HH24:MI:SS').
--   3. Ejecutar tal cual: termina en ROLLBACK para validar sin cambiar datos.
--   4. Solo después de revisar los NOTICE y confirmar 0 errores, cambiar el
--      ROLLBACK; final por COMMIT; y ejecutar nuevamente.
-- ============================================================================

BEGIN;

DO $repair$
DECLARE
    -- >>> REEMPLAZAR CON EL UUID REAL OBTENIDO EN LA SECCIÓN 0.1 <<<
    v_series_id uuid := NULL;
    v_sunday_series_name text := 'Reunión de Domingo';

    v_series public.event_series%ROWTYPE;
    v_existing_count integer;
    v_expected_count integer;
    v_non_scheduled integer;
    v_modified_count integer;
    v_deps_count integer;
    v_conflict_count integer;
    v_sunday_before integer;
    v_sunday_after integer;
    v_after_count integer;
    v_after_wrong_dow integer;
    v_after_wrong_time integer;
    v_after_min_date date;
    v_after_max_date date;
    v_template_event public.events%ROWTYPE;
    v_new_event_id uuid;
    v_new_starts_at timestamptz;
    v_new_ends_at timestamptz;
    v_new_arrival_at timestamptz;
    v_duration interval;
    v_arrival_offset interval;
    v_rec record;
    v_delta interval;
BEGIN
    IF v_series_id IS NULL THEN
        RAISE EXCEPTION 'Debes asignar el UUID real de la serie "Oración Miercoles" en v_series_id antes de ejecutar.';
    END IF;

    -- 1. Bloquear y validar la serie objetivo
    SELECT * INTO v_series
    FROM public.event_series
    WHERE id = v_series_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Serie % no encontrada.', v_series_id;
    END IF;

    IF v_series.name ILIKE '%domingo%' THEN
        RAISE EXCEPTION 'ABORTADO: el UUID % corresponde a una serie dominical ("%").', v_series_id, v_series.name;
    END IF;

    IF v_series.start_date <> '2027-01-06'::date OR v_series.end_date <> '2027-12-31'::date THEN
        RAISE EXCEPTION 'ABORTADO: rango inesperado en la serie (% a %). Revisa antes de continuar.', v_series.start_date, v_series.end_date;
    END IF;

    -- Contar reuniones dominicales antes para confirmar integridad al final
    SELECT COUNT(*) INTO v_sunday_before
    FROM public.events e
    JOIN public.event_series s ON s.id = e.series_id
    WHERE s.name = v_sunday_series_name;

    -- 2. Bloquear todas las reuniones de la serie objetivo
    PERFORM e.id
    FROM public.events e
    WHERE e.series_id = v_series_id
    ORDER BY e.id
    FOR UPDATE;

    SELECT COUNT(*) INTO v_existing_count
    FROM public.events
    WHERE series_id = v_series_id;

    SELECT COUNT(*) INTO v_expected_count
    FROM generate_series('2027-01-01'::date, '2027-12-31'::date, interval '1 day') AS d
    WHERE EXTRACT(DOW FROM d)::int = 3;

    IF v_expected_count <> 52 THEN
        RAISE EXCEPTION 'ABORTADO: se esperaban 52 miércoles en 2027, se calcularon %.', v_expected_count;
    END IF;

    IF v_existing_count <> 51 THEN
        RAISE EXCEPTION 'ABORTADO: se esperaban exactamente 51 reuniones existentes en la serie, se encontraron %.', v_existing_count;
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

    -- 4. Verificar posibles colisiones de recurrence_key con otras series u otros eventos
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

    -- Capturar plantilla (última reunión existente) antes de actualizar
    SELECT * INTO v_template_event
    FROM public.events
    WHERE series_id = v_series_id
    ORDER BY starts_at DESC, id DESC
    LIMIT 1;

    v_duration := v_template_event.ends_at - v_template_event.starts_at;
    v_arrival_offset := CASE
        WHEN v_template_event.arrival_at IS NOT NULL
            THEN v_template_event.starts_at - v_template_event.arrival_at
        ELSE NULL
    END;

    -- 5. Corregir weekdays en event_series.recurrence_rule de [0] a [3]
    UPDATE public.event_series
    SET
        recurrence_rule = jsonb_set(COALESCE(recurrence_rule, '{}'::jsonb), '{weekdays}', '[3]'::jsonb, true),
        updated_at = now()
    WHERE id = v_series_id;

    -- 6. Evitar colisión temporal de unique index en recurrence_key al reasignar fechas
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

        -- Desplazar horarios personalizados en event_ministries conservando los vínculos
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
    v_new_starts_at := ('2027-12-29 20:00:00'::timestamp AT TIME ZONE 'America/Santiago');
    v_new_ends_at := v_new_starts_at + v_duration;
    v_new_arrival_at := CASE
        WHEN v_arrival_offset IS NOT NULL THEN v_new_starts_at - v_arrival_offset
        ELSE NULL
    END;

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

    -- Copiar los ministerios activos vinculados a la plantilla hacia el 52.º miércoles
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
        em.organization_id,
        v_new_event_id,
        em.ministry_id,
        CASE
            WHEN em.arrival_at IS NOT NULL
                THEN v_new_starts_at - (v_template_event.starts_at - em.arrival_at)
            ELSE NULL
        END,
        CASE
            WHEN em.preparation_starts_at IS NOT NULL
                THEN v_new_starts_at - (v_template_event.starts_at - em.preparation_starts_at)
            ELSE NULL
        END,
        CASE
            WHEN em.rehearsal_starts_at IS NOT NULL
                THEN v_new_starts_at - (v_template_event.starts_at - em.rehearsal_starts_at)
            ELSE NULL
        END,
        CASE
            WHEN em.rehearsal_ends_at IS NOT NULL
                THEN v_new_starts_at - (v_template_event.starts_at - em.rehearsal_ends_at)
            ELSE NULL
        END,
        em.instructions,
        'active'
    FROM public.event_ministries em
    WHERE em.event_id = v_template_event.id
      AND em.status = 'active';

    -- 9. Verificaciones finales dentro de la misma transacción
    SELECT
        COUNT(*),
        COUNT(*) FILTER (WHERE EXTRACT(DOW FROM starts_at AT TIME ZONE 'America/Santiago')::int <> 3),
        COUNT(*) FILTER (WHERE to_char(starts_at AT TIME ZONE 'America/Santiago', 'HH24:MI') <> '20:00'),
        MIN((starts_at AT TIME ZONE 'America/Santiago')::date),
        MAX((starts_at AT TIME ZONE 'America/Santiago')::date)
    INTO v_after_count, v_after_wrong_dow, v_after_wrong_time, v_after_min_date, v_after_max_date
    FROM public.events
    WHERE series_id = v_series_id;

    SELECT COUNT(*) INTO v_sunday_after
    FROM public.events e
    JOIN public.event_series s ON s.id = e.series_id
    WHERE s.name = v_sunday_series_name;

    IF v_after_count <> 52
       OR v_after_wrong_dow <> 0
       OR v_after_wrong_time <> 0
       OR v_after_min_date <> '2027-01-06'::date
       OR v_after_max_date <> '2027-12-29'::date
       OR v_sunday_after <> v_sunday_before THEN
        RAISE EXCEPTION 'ABORTADO: verificación final falló (count=%, wrong_dow=%, wrong_time=%, min=%, max=%, sunday_before=%, sunday_after=%).',
            v_after_count, v_after_wrong_dow, v_after_wrong_time, v_after_min_date, v_after_max_date, v_sunday_before, v_sunday_after;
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
        jsonb_build_object('weekdays', COALESCE(v_series.recurrence_rule -> 'weekdays', '[0]'::jsonb), 'events_count', v_existing_count),
        jsonb_build_object('weekdays', '[3]'::jsonb, 'events_count', v_after_count),
        jsonb_build_object(
            'first_date_cl', v_after_min_date,
            'last_date_cl', v_after_max_date,
            'inserted_event_id', v_new_event_id,
            'sunday_series_untouched_count', v_sunday_after
        )
    );

    RAISE NOTICE 'OK: serie % reparada -> 52 miércoles (2027-01-06 a 2027-12-29, 20:00 CL). Serie dominical intacta (% eventos).', v_series_id, v_sunday_after;
END;
$repair$;

-- Por seguridad, cambiar a COMMIT; SOLO después de confirmar la simulación.
ROLLBACK;
