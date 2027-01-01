-- ============================================================================
-- VIÑA CONNECT — ETAPA 14.5 (PENDIENTE DE REVISIÓN Y EJECUCIÓN MANUAL)
-- Archivo: supabase/pending/14.5_marcha_blanca_fixes.sql
--
-- IMPORTANTE:
--   1. NO ejecutar automáticamente desde el frontend ni CI/CD.
--   2. NO modifica los respaldos históricos en supabase/snapshots/14.4B/.
--   3. Ejecutar primero la SECCIÓN 1 (solo lectura) en el SQL Editor de Supabase
--      para comprobar columnas reales y buscar el origen de «Opción inválida».
--   4. Revisar y ejecutar manualmente la SECCIÓN 2 (función corregida
--      public.vc_set_event_ministries con diferencias explícitas y selección
--      exacta por recurrence_key).
--   5. La reparación de la serie existente "Oración Miercoles" se entrega en
--      un archivo independiente:
--      supabase/pending/14.5_repair_oracion_miercoles.sql
-- ============================================================================


-- ============================================================================
-- SECCIÓN 1 — VERIFICACIONES DE SOLO LECTURA (EJECUTAR ANTES DE APLICAR)
-- ============================================================================

-- 1.1 Verificar columnas reales de las tablas usadas por vc_set_event_ministries
--     (audit_logs, event_ministries, events, planning_revisions,
--      event_requirements, assignments, replacement_requests, ministries).
--     Nota: `event_ministries.organization_id`, `events.recurrence_key` y las
--     demás columnas coinciden con las consultas del frontend y el snapshot
--     14.4B; esta consulta permite confirmarlas al 100% antes de crear la RPC.
SELECT
    table_name,
    ordinal_position,
    column_name,
    data_type,
    is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN (
      'event_ministries',
      'audit_logs',
      'events',
      'ministries',
      'planning_revisions',
      'event_requirements',
      'assignments',
      'replacement_requests'
  )
ORDER BY table_name, ordinal_position;

-- 1.2 Buscar en qué función o trigger (si existe en BD) aparece literalmente
--     «Opción inválida» / «Opcion invalida», ya que se confirmó que NO está
--     en vc_manage_recurring_events ni en vc_cancel_event ni en el código src/.
SELECT
    n.nspname AS schema_name,
    p.proname AS function_name,
    pg_catalog.pg_get_function_identity_arguments(p.oid) AS arguments
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n
  ON n.oid = p.pronamespace
WHERE n.nspname IN ('public', 'vc_private')
  AND pg_catalog.pg_get_functiondef(p.oid) ~* 'opci[oó]n\s+inv[aá]lida'
ORDER BY n.nspname, p.proname;


-- ============================================================================
-- SECCIÓN 2 — FUNCIÓN CORREGIDA: public.vc_set_event_ministries
-- (REVISAR Y EJECUTAR MANUALMENTE)
--
-- Correcciones respecto a la versión inicial:
--   A. Selección de reuniones idéntica a vc_manage_recurring_events:
--        - 'single':    e.id = p_event_id
--        - 'next':      e.recurrence_key > v_event.recurrence_key
--        - 'following': e.recurrence_key >= v_event.recurrence_key
--        - 'future':    todas las futuras programadas de la serie
--        - p_same_slot: split_part(e.recurrence_key, 'T', 2) =
--                       split_part(v_event.recurrence_key, 'T', 2)
--        - Orden:       ORDER BY e.recurrence_key ASC, e.id ASC
--   B. Diferencias explícitas (p_add_ministry_ids / p_remove_ministry_ids):
--        NO reemplaza la lista completa de ministerios de la serie.
--        Si Reunión 1 tiene [Producción] y Reunión 2 tiene
--        [Producción, Adoración], agregar [Bienvenidos] deja:
--          - Reunión 1: [Producción, Bienvenidos]
--          - Reunión 2: [Producción, Adoración, Bienvenidos]
--   C. Valida que todo ministerio en p_add_ministry_ids exista, pertenezca a
--      la organización y tenga status = 'active' para las reuniones objetivo.
--   D. Rechaza parámetros NULL inválidos (p_event_id, p_scope, p_same_slot,
--      p_add_ministry_ids, p_remove_ministry_ids), solapamiento entre agregar
--      y retirar, y llamadas vacías.
--   E. Adquiere FOR UPDATE en orden determinístico (ORDER BY e.id) y
--      REVALIDA las reuniones objetivo después de bloquearlas.
--   F. Conserva protecciones sobre planning_revisions (draft/published),
--      event_requirements, assignments activas, replacement_requests abiertas
--      y horarios personalizados de event_ministries.
--   G. SECURITY DEFINER, search_path vacío, vc_private.is_admin y audit_logs.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.vc_set_event_ministries(
    p_event_id uuid,
    p_add_ministry_ids uuid[],
    p_remove_ministry_ids uuid[],
    p_scope text DEFAULT 'single'::text,
    p_same_slot boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_event public.events%ROWTYPE;
    v_slot_key text;
    v_add_ids uuid[];
    v_remove_ids uuid[];
    v_invalid_add_count integer;
    v_target_ids uuid[];
    v_locked_count integer;
    v_target_id uuid;
    v_mid uuid;
    v_ministry_name text;
    v_added_links integer := 0;
    v_reactivated_links integer := 0;
    v_removed_links integer := 0;
    v_em_status text;
    v_event_changes jsonb := '[]'::jsonb;
    v_event_added uuid[];
    v_event_reactivated uuid[];
    v_event_removed uuid[];
BEGIN
    -- 1. Validar parámetros obligatorios y nulos
    IF p_event_id IS NULL THEN
        RAISE EXCEPTION 'Identificador de reunión requerido';
    END IF;

    IF p_scope IS NULL OR p_scope NOT IN ('single', 'next', 'following', 'future') THEN
        RAISE EXCEPTION 'Alcance de edición inválido';
    END IF;

    IF p_same_slot IS NULL THEN
        RAISE EXCEPTION 'Debes indicar si el cambio aplica únicamente al mismo horario (p_same_slot)';
    END IF;

    IF p_add_ministry_ids IS NULL OR p_remove_ministry_ids IS NULL THEN
        RAISE EXCEPTION 'Las listas de ministerios a agregar y retirar no pueden ser nulas';
    END IF;

    -- Normalizar y deduplicar sin descartar silenciosamente si contienen NULL
    IF EXISTS (SELECT 1 FROM unnest(p_add_ministry_ids) AS x WHERE x IS NULL)
       OR EXISTS (SELECT 1 FROM unnest(p_remove_ministry_ids) AS x WHERE x IS NULL) THEN
        RAISE EXCEPTION 'Las listas de ministerios no pueden contener valores nulos';
    END IF;

    SELECT COALESCE(array_agg(DISTINCT mid ORDER BY mid), ARRAY[]::uuid[])
    INTO v_add_ids
    FROM unnest(p_add_ministry_ids) AS mid;

    SELECT COALESCE(array_agg(DISTINCT mid ORDER BY mid), ARRAY[]::uuid[])
    INTO v_remove_ids
    FROM unnest(p_remove_ministry_ids) AS mid;

    IF cardinality(v_add_ids) = 0 AND cardinality(v_remove_ids) = 0 THEN
        RAISE EXCEPTION 'Debes indicar al menos un ministerio para agregar o retirar';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM unnest(v_add_ids) AS a(mid)
        WHERE a.mid = ANY(v_remove_ids)
    ) THEN
        RAISE EXCEPTION 'Un mismo ministerio no puede agregarse y retirarse simultáneamente';
    END IF;

    -- 2. Obtener evento base, bloquearlo y verificar permisos
    SELECT * INTO v_event
    FROM public.events
    WHERE id = p_event_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Evento no encontrado';
    END IF;

    IF NOT vc_private.is_admin(v_event.organization_id) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    IF v_event.status <> 'scheduled' OR v_event.starts_at <= now() THEN
        RAISE EXCEPTION 'El evento ya no se puede editar';
    END IF;

    IF p_scope <> 'single' THEN
        IF v_event.series_id IS NULL THEN
            RAISE EXCEPTION 'Este evento no pertenece a una serie recurrente';
        END IF;
        IF v_event.recurrence_key IS NULL OR length(trim(v_event.recurrence_key)) = 0 THEN
            RAISE EXCEPTION 'La reunión no tiene una clave de recurrencia válida (recurrence_key)';
        END IF;
        v_slot_key := split_part(v_event.recurrence_key, 'T', 2);
        IF p_same_slot AND length(trim(v_slot_key)) = 0 THEN
            RAISE EXCEPTION 'No se pudo determinar el bloque horario desde recurrence_key';
        END IF;
    END IF;

    -- 3. Seleccionar reuniones objetivo con la misma lógica que vc_manage_recurring_events
    IF p_scope = 'single' THEN
        v_target_ids := ARRAY[p_event_id];
    ELSIF p_scope = 'next' THEN
        SELECT COALESCE(array_agg(sub.id ORDER BY sub.recurrence_key ASC, sub.id ASC), ARRAY[]::uuid[])
        INTO v_target_ids
        FROM (
            SELECT e.id, e.recurrence_key
            FROM public.events e
            WHERE e.series_id = v_event.series_id
              AND e.organization_id = v_event.organization_id
              AND e.status = 'scheduled'
              AND e.starts_at > now()
              AND e.recurrence_key IS NOT NULL
              AND e.recurrence_key > v_event.recurrence_key
              AND (
                  NOT p_same_slot
                  OR split_part(e.recurrence_key, 'T', 2) = v_slot_key
              )
            ORDER BY e.recurrence_key ASC, e.id ASC
            LIMIT 1
        ) sub;
    ELSIF p_scope = 'following' THEN
        SELECT COALESCE(array_agg(e.id ORDER BY e.recurrence_key ASC, e.id ASC), ARRAY[]::uuid[])
        INTO v_target_ids
        FROM public.events e
        WHERE e.series_id = v_event.series_id
          AND e.organization_id = v_event.organization_id
          AND e.status = 'scheduled'
          AND e.starts_at > now()
          AND e.recurrence_key IS NOT NULL
          AND e.recurrence_key >= v_event.recurrence_key
          AND (
              NOT p_same_slot
              OR split_part(e.recurrence_key, 'T', 2) = v_slot_key
          );
    ELSE
        -- 'future'
        SELECT COALESCE(array_agg(e.id ORDER BY e.recurrence_key ASC, e.id ASC), ARRAY[]::uuid[])
        INTO v_target_ids
        FROM public.events e
        WHERE e.series_id = v_event.series_id
          AND e.organization_id = v_event.organization_id
          AND e.status = 'scheduled'
          AND e.starts_at > now()
          AND e.recurrence_key IS NOT NULL
          AND (
              NOT p_same_slot
              OR split_part(e.recurrence_key, 'T', 2) = v_slot_key
          );
    END IF;

    IF cardinality(v_target_ids) = 0 THEN
        RAISE EXCEPTION 'No hay reuniones futuras programadas para el alcance seleccionado';
    END IF;

    -- 4. Adquirir bloqueos en orden determinístico y REVALIDAR condiciones después del lock
    PERFORM e.id
    FROM public.events e
    WHERE e.id = ANY(v_target_ids)
    ORDER BY e.id
    FOR UPDATE;

    SELECT COUNT(*)
    INTO v_locked_count
    FROM public.events e
    WHERE e.id = ANY(v_target_ids)
      AND e.organization_id = v_event.organization_id
      AND e.status = 'scheduled'
      AND e.starts_at > now()
      AND (
          p_scope = 'single'
          OR (
              e.series_id = v_event.series_id
              AND e.recurrence_key IS NOT NULL
              AND (NOT p_same_slot OR split_part(e.recurrence_key, 'T', 2) = v_slot_key)
          )
      );

    IF v_locked_count <> cardinality(v_target_ids) THEN
        RAISE EXCEPTION 'Una o más reuniones cambiaron de estado mientras se procesaba la solicitud. Vuelve a intentarlo.';
    END IF;

    -- 5. Aplicar diferencias explícitas en cada reunión objetivo
    FOREACH v_target_id IN ARRAY v_target_ids LOOP
        v_event_added := ARRAY[]::uuid[];
        v_event_reactivated := ARRAY[]::uuid[];
        v_event_removed := ARRAY[]::uuid[];

        -- 5.1 Validar POR CADA reunión que los ministerios a agregar existan,
        --     pertenezcan a la organización de la reunión y estén activos.
        IF cardinality(v_add_ids) > 0 THEN
            SELECT COUNT(*)
            INTO v_invalid_add_count
            FROM unnest(v_add_ids) AS d(mid)
            WHERE NOT EXISTS (
                SELECT 1
                FROM public.ministries m
                JOIN public.events ev
                  ON ev.id = v_target_id
                WHERE m.id = d.mid
                  AND m.organization_id = ev.organization_id
                  AND m.status = 'active'
            );

            IF v_invalid_add_count > 0 THEN
                RAISE EXCEPTION 'Uno o más ministerios a agregar no existen, están inactivos o no pertenecen a la organización';
            END IF;
        END IF;

        -- 5.2 Retirar únicamente los ministerios indicados en p_remove_ministry_ids
        --     (nunca se tocan otros ministerios existentes en la reunión).
        IF cardinality(v_remove_ids) > 0 THEN
            FOR v_mid, v_ministry_name IN
                SELECT DISTINCT em.ministry_id, COALESCE(m.name, em.ministry_id::text)
                FROM public.event_ministries em
                LEFT JOIN public.ministries m
                  ON m.id = em.ministry_id
                WHERE em.event_id = v_target_id
                  AND em.status = 'active'
                  AND em.ministry_id = ANY(v_remove_ids)
                ORDER BY em.ministry_id
            LOOP
                IF EXISTS (
                    SELECT 1
                    FROM public.planning_revisions r
                    WHERE r.event_id = v_target_id
                      AND r.ministry_id = v_mid
                      AND r.status IN ('draft', 'published')
                )
                OR EXISTS (
                    SELECT 1
                    FROM public.event_requirements er
                    WHERE er.event_id = v_target_id
                      AND er.ministry_id = v_mid
                )
                OR EXISTS (
                    SELECT 1
                    FROM public.assignments a
                    WHERE a.event_id = v_target_id
                      AND a.ministry_id = v_mid
                      AND a.status IN ('pending', 'confirmed', 'replacement_requested')
                )
                OR EXISTS (
                    SELECT 1
                    FROM public.replacement_requests rr
                    JOIN public.assignments a
                      ON a.id = rr.assignment_id
                    WHERE a.event_id = v_target_id
                      AND a.ministry_id = v_mid
                      AND rr.status IN ('pending', 'approved')
                ) THEN
                    RAISE EXCEPTION 'Ministerio protegido: no es posible retirar "%" porque ya tiene planificación, requerimientos o asignaciones registradas.', v_ministry_name;
                END IF;

                UPDATE public.event_ministries
                SET
                    status = 'cancelled',
                    updated_at = now()
                WHERE event_id = v_target_id
                  AND ministry_id = v_mid
                  AND status = 'active';

                v_removed_links := v_removed_links + 1;
                v_event_removed := array_append(v_event_removed, v_mid);
            END LOOP;
        END IF;

        -- 5.3 Agregar o reactivar únicamente los ministerios indicados en p_add_ministry_ids
        --     (conservando horarios personalizados en vínculos existentes/reactivados).
        IF cardinality(v_add_ids) > 0 THEN
            FOREACH v_mid IN ARRAY v_add_ids LOOP
                SELECT em.status
                INTO v_em_status
                FROM public.event_ministries em
                WHERE em.event_id = v_target_id
                  AND em.ministry_id = v_mid
                LIMIT 1;

                IF NOT FOUND THEN
                    INSERT INTO public.event_ministries (
                        organization_id,
                        event_id,
                        ministry_id,
                        status
                    )
                    VALUES (
                        v_event.organization_id,
                        v_target_id,
                        v_mid,
                        'active'
                    );
                    v_added_links := v_added_links + 1;
                    v_event_added := array_append(v_event_added, v_mid);
                ELSIF v_em_status <> 'active' THEN
                    UPDATE public.event_ministries
                    SET
                        status = 'active',
                        updated_at = now()
                    WHERE event_id = v_target_id
                      AND ministry_id = v_mid;
                    v_reactivated_links := v_reactivated_links + 1;
                    v_event_reactivated := array_append(v_event_reactivated, v_mid);
                END IF;
            END LOOP;
        END IF;

        IF cardinality(v_event_added) > 0
           OR cardinality(v_event_reactivated) > 0
           OR cardinality(v_event_removed) > 0 THEN
            v_event_changes := v_event_changes || jsonb_build_array(
                jsonb_build_object(
                    'event_id', v_target_id,
                    'added', v_event_added,
                    'reactivated', v_event_reactivated,
                    'removed', v_event_removed
                )
            );
        END IF;
    END LOOP;

    -- 6. Registrar trazabilidad administrativa con detalle de diferencias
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
        v_event.organization_id,
        auth.uid(),
        'set_event_ministries',
        'event',
        p_event_id,
        jsonb_build_object('requested_remove_ids', v_remove_ids),
        jsonb_build_object('requested_add_ids', v_add_ids),
        jsonb_build_object(
            'scope', p_scope,
            'same_slot', p_same_slot,
            'updated_events', cardinality(v_target_ids),
            'added_links', v_added_links,
            'reactivated_links', v_reactivated_links,
            'removed_links', v_removed_links,
            'changes', v_event_changes
        )
    );

    RETURN jsonb_build_object(
        'updated_events', cardinality(v_target_ids),
        'added_links', v_added_links,
        'reactivated_links', v_reactivated_links,
        'removed_links', v_removed_links,
        'scope', p_scope,
        'same_slot', p_same_slot
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.vc_set_event_ministries(uuid, uuid[], uuid[], text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vc_set_event_ministries(uuid, uuid[], uuid[], text, boolean) TO authenticated;
