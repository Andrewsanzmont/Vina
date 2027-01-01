-- ============================================================================
-- VIÑA CONNECT — PROPUESTA OPCIONAL DE RPC ATÓMICA: COPIAR PLANIFICACIÓN
-- Archivo: supabase/pending/14.6_copy_planning_rpc.sql
--
-- NOTA IMPORTANTE:
--   - NO EJECUTAR AUTOMÁTICAMENTE EN PRODUCCIÓN.
--   - La interfaz actual de Viña Connect ya funciona de inmediato reutilizando
--     las RPC verificadas existentes (vc_create_planning_draft,
--     vc_save_event_requirement, vc_get_available_servers,
--     vc_get_assignment_warnings y vc_assign_server).
--   - Este archivo se entrega por separado únicamente para revisión y ejecución
--     manual futura si se desea consolidar toda la copia en una sola
--     transacción PostgreSQL atómica.
--   - Nunca publica automáticamente, nunca inserta en notifications ni en
--     notification_jobs, y nunca modifica revisiones publicadas ni el origen.
-- ============================================================================


-- ============================================================================
-- SECCIÓN 1 — VERIFICACIÓN PREVIA DE COLUMNAS REALES (SOLO LECTURA)
-- Ejecutar primero para confirmar que todos los nombres coinciden con producción.
-- ============================================================================
/*
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN (
      'planning_revisions',
      'event_requirements',
      'assignments',
      'event_ministries',
      'audit_logs'
  )
ORDER BY table_name, ordinal_position;
*/


-- ============================================================================
-- SECCIÓN 2 — FUNCIÓN TRANSACCIONAL PROPUESTA: public.vc_copy_planning
-- ============================================================================

CREATE OR REPLACE FUNCTION public.vc_copy_planning(
    p_source_event_id uuid,
    p_source_revision_id uuid,
    p_target_event_id uuid,
    p_ministry_id uuid,
    p_mode text DEFAULT 'structure_and_servers',
    p_include_instructions boolean DEFAULT true,
    p_time_strategy text DEFAULT 'relative_offset',
    p_merge_strategy text DEFAULT 'fill_missing'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_org_id uuid;
    v_timezone text;
    v_source_event public.events%ROWTYPE;
    v_target_event public.events%ROWTYPE;
    v_source_rev public.planning_revisions%ROWTYPE;
    v_target_draft_id uuid;
    v_target_em public.event_ministries%ROWTYPE;
    v_target_has_existing boolean := false;
    v_lock_event_id uuid;

    v_src_req public.event_requirements%ROWTYPE;
    v_existing_req public.event_requirements%ROWTYPE;
    v_target_req_id uuid;
    v_target_req_count integer;
    v_target_team_id uuid;
    v_new_arrival timestamptz;
    v_new_starts timestamptz;
    v_new_ends timestamptz;
    v_eff_arrival timestamptz;
    v_eff_starts timestamptz;
    v_eff_ends timestamptz;
    v_offset_arrival interval;
    v_offset_starts interval;
    v_offset_ends interval;
    v_target_date_cl text;
    v_target_start_cl timestamp;

    v_slot integer;
    v_src_asg public.assignments%ROWTYPE;
    v_functions_copied integer := 0;
    v_functions_preserved integer := 0;
    v_slots_created integer := 0;
    v_servers_assigned integer := 0;
    v_preserved_assignments integer := 0;
    v_source_vacant_slots integer := 0;
    v_pending_slots integer := 0;
    v_skipped jsonb := '[]'::jsonb;
    v_skip_err text;
    v_new_assignment_id uuid;
    v_new_logical_id uuid;
    v_max_version integer;
BEGIN
    -- 1. Validar parámetros básicos
    IF p_source_event_id IS NULL
       OR p_source_revision_id IS NULL
       OR p_target_event_id IS NULL
       OR p_ministry_id IS NULL THEN
        RAISE EXCEPTION 'Parámetros obligatorios incompletos';
    END IF;

    IF p_source_event_id = p_target_event_id THEN
        RAISE EXCEPTION 'La reunión de destino no puede ser la misma reunión de origen';
    END IF;

    IF p_mode IS NULL OR p_mode NOT IN ('structure_only', 'structure_and_servers') THEN
        RAISE EXCEPTION 'Modalidad de copia no válida';
    END IF;

    IF p_time_strategy IS NULL OR p_time_strategy NOT IN ('relative_offset', 'inherit_target') THEN
        RAISE EXCEPTION 'Estrategia horaria no válida';
    END IF;

    IF p_merge_strategy IS NULL OR p_merge_strategy NOT IN ('fill_missing', 'block_if_exists') THEN
        RAISE EXCEPTION 'Estrategia de combinación no válida';
    END IF;

    -- 2. Validar permisos del usuario autenticado
    IF NOT vc_private.can_manage_ministry(p_ministry_id) THEN
        RAISE EXCEPTION 'Permisos insuficientes';
    END IF;

    SELECT m.organization_id, o.timezone
    INTO v_org_id, v_timezone
    FROM public.ministries m
    JOIN public.organizations o
      ON o.id = m.organization_id
    WHERE m.id = p_ministry_id
      AND m.status = 'active';

    IF v_org_id IS NULL THEN
        RAISE EXCEPTION 'Ministerio no disponible';
    END IF;

    -- 3. Bloquear ambos eventos en orden determinista para evitar deadlocks y duplicados
    FOR v_lock_event_id IN
        SELECT u
        FROM unnest(ARRAY[p_source_event_id, p_target_event_id]) AS t(u)
        ORDER BY u
    LOOP
        PERFORM 1
        FROM public.events
        WHERE id = v_lock_event_id
        FOR UPDATE;
    END LOOP;

    -- Lock lógico por (target_event_id, ministry_id) ante doble clic / concurrencia
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(
            'copy_planning:' || p_target_event_id::text || ':' || p_ministry_id::text,
            0
        )
    );

    -- 4. Revalidar eventos, ministerios y revisión de origen
    SELECT * INTO v_source_event
    FROM public.events
    WHERE id = p_source_event_id
      AND organization_id = v_org_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Reunión de origen no encontrada';
    END IF;

    SELECT * INTO v_target_event
    FROM public.events
    WHERE id = p_target_event_id
      AND organization_id = v_org_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Reunión de destino no encontrada';
    END IF;

    IF v_target_event.status <> 'scheduled' OR v_target_event.starts_at <= now() THEN
        RAISE EXCEPTION 'Solo puedes copiar hacia reuniones futuras programadas';
    END IF;

    SELECT * INTO v_target_em
    FROM public.event_ministries
    WHERE event_id = p_target_event_id
      AND ministry_id = p_ministry_id
      AND status = 'active';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'El ministerio no participa activamente en la reunión de destino';
    END IF;

    SELECT * INTO v_source_rev
    FROM public.planning_revisions
    WHERE id = p_source_revision_id
      AND event_id = p_source_event_id
      AND ministry_id = p_ministry_id
      AND organization_id = v_org_id
      AND status IN ('draft', 'published');

    IF NOT FOUND THEN
        RAISE EXCEPTION 'La revisión de origen no existe o no está vigente';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.event_requirements
        WHERE planning_revision_id = v_source_rev.id
    ) THEN
        RAISE EXCEPTION 'La planificación de origen no tiene funciones configuradas';
    END IF;

    -- 5. Verificar planificación existente en destino
    SELECT EXISTS (
        SELECT 1
        FROM public.planning_revisions r
        JOIN public.event_requirements er
          ON er.planning_revision_id = r.id
        WHERE r.event_id = p_target_event_id
          AND r.ministry_id = p_ministry_id
          AND r.organization_id = v_org_id
          AND r.status IN ('draft', 'published')
    ) INTO v_target_has_existing;

    IF v_target_has_existing AND p_merge_strategy = 'block_if_exists' THEN
        RAISE EXCEPTION 'La reunión de destino ya tiene una planificación existente';
    END IF;

    -- 6. Obtener o crear el borrador de destino (reutilizando la RPC oficial existente)
    SELECT id INTO v_target_draft_id
    FROM public.planning_revisions
    WHERE event_id = p_target_event_id
      AND ministry_id = p_ministry_id
      AND organization_id = v_org_id
      AND status = 'draft'
    LIMIT 1;

    IF v_target_draft_id IS NULL THEN
        v_target_draft_id := public.vc_create_planning_draft(p_target_event_id, p_ministry_id);
    END IF;

    v_target_start_cl := v_target_event.starts_at AT TIME ZONE v_timezone;
    v_target_date_cl := to_char(v_target_start_cl, 'YYYY-MM-DD');

    -- 7. Recorrer funciones del origen (solo lectura en origen)
    FOR v_src_req IN
        SELECT *
        FROM public.event_requirements
        WHERE planning_revision_id = v_source_rev.id
        ORDER BY created_at ASC, id ASC
    LOOP
        SELECT * INTO v_existing_req
        FROM public.event_requirements
        WHERE planning_revision_id = v_target_draft_id
          AND service_role_id = v_src_req.service_role_id
          AND team_id IS NOT DISTINCT FROM v_src_req.team_id
        LIMIT 1;

        IF FOUND THEN
            v_functions_preserved := v_functions_preserved + 1;
            v_target_req_id := v_existing_req.id;
            v_target_req_count := v_existing_req.required_count;
            v_target_team_id := v_existing_req.team_id;
            v_eff_arrival := COALESCE(v_existing_req.arrival_at, v_target_em.arrival_at, v_target_event.arrival_at, v_existing_req.starts_at, v_target_event.starts_at);
            v_eff_starts := COALESCE(v_existing_req.starts_at, v_target_event.starts_at);
            v_eff_ends := COALESCE(v_existing_req.ends_at, v_target_event.ends_at);
        ELSE
            IF p_time_strategy = 'inherit_target' THEN
                v_new_arrival := NULL;
                v_new_starts := NULL;
                v_new_ends := NULL;
            ELSE
                -- Diferencia relativa en hora local de la organización (DST-safe)
                v_new_arrival := CASE
                    WHEN v_src_req.arrival_at IS NOT NULL THEN
                        (v_target_start_cl + (
                            (v_src_req.arrival_at AT TIME ZONE v_timezone) -
                            (v_source_event.starts_at AT TIME ZONE v_timezone)
                        )) AT TIME ZONE v_timezone
                    ELSE NULL
                END;
                v_new_starts := CASE
                    WHEN v_src_req.starts_at IS NOT NULL THEN
                        (v_target_start_cl + (
                            (v_src_req.starts_at AT TIME ZONE v_timezone) -
                            (v_source_event.starts_at AT TIME ZONE v_timezone)
                        )) AT TIME ZONE v_timezone
                    ELSE NULL
                END;
                v_new_ends := CASE
                    WHEN v_src_req.ends_at IS NOT NULL THEN
                        (v_target_start_cl + (
                            (v_src_req.ends_at AT TIME ZONE v_timezone) -
                            (v_source_event.starts_at AT TIME ZONE v_timezone)
                        )) AT TIME ZONE v_timezone
                    ELSE NULL
                END;
            END IF;

            INSERT INTO public.event_requirements (
                planning_revision_id,
                event_id,
                ministry_id,
                service_role_id,
                team_id,
                required_count,
                arrival_at,
                starts_at,
                ends_at,
                instructions
            )
            VALUES (
                v_target_draft_id,
                p_target_event_id,
                p_ministry_id,
                v_src_req.service_role_id,
                v_src_req.team_id,
                v_src_req.required_count,
                v_new_arrival,
                v_new_starts,
                v_new_ends,
                CASE WHEN p_include_instructions THEN v_src_req.instructions ELSE NULL END
            )
            RETURNING id INTO v_target_req_id;

            v_functions_copied := v_functions_copied + 1;
            v_slots_created := v_slots_created + v_src_req.required_count;
            v_target_req_count := v_src_req.required_count;
            v_target_team_id := v_src_req.team_id;
            v_eff_arrival := COALESCE(v_new_arrival, v_target_em.arrival_at, v_target_event.arrival_at, v_new_starts, v_target_event.starts_at);
            v_eff_starts := COALESCE(v_new_starts, v_target_event.starts_at);
            v_eff_ends := COALESCE(v_new_ends, v_target_event.ends_at);
        END IF;

        IF p_mode = 'structure_only' THEN
            CONTINUE;
        END IF;

        -- 8. Copiar únicamente servidores elegibles en cupos vacantes
        FOR v_slot IN 1..LEAST(v_src_req.required_count, v_target_req_count)
        LOOP
            IF EXISTS (
                SELECT 1
                FROM public.assignments a
                WHERE a.planning_revision_id = v_target_draft_id
                  AND a.event_requirement_id = v_target_req_id
                  AND a.slot_number = v_slot
                  AND a.status IN ('pending', 'confirmed', 'replacement_requested')
            ) THEN
                v_preserved_assignments := v_preserved_assignments + 1;
                CONTINUE;
            END IF;

            SELECT * INTO v_src_asg
            FROM public.assignments a
            WHERE a.planning_revision_id = v_source_rev.id
              AND a.event_requirement_id = v_src_req.id
              AND a.slot_number = v_slot
              AND a.user_id IS NOT NULL
              AND a.status IN ('pending', 'confirmed', 'replacement_requested')
            LIMIT 1;

            IF NOT FOUND THEN
                v_source_vacant_slots := v_source_vacant_slots + 1;
                CONTINUE;
            END IF;

            IF EXISTS (
                SELECT 1
                FROM public.assignments a
                WHERE a.planning_revision_id = v_target_draft_id
                  AND a.event_requirement_id = v_target_req_id
                  AND a.user_id = v_src_asg.user_id
                  AND a.status IN ('pending', 'confirmed', 'replacement_requested')
            ) THEN
                v_pending_slots := v_pending_slots + 1;
                v_skipped := v_skipped || jsonb_build_object(
                    'role_id', v_src_req.service_role_id,
                    'slot_number', v_slot,
                    'user_id', v_src_asg.user_id,
                    'reason', 'El servidor ya está asignado en esta misma función'
                );
                CONTINUE;
            END IF;

            -- Bloquear usuario para evitar conflictos simultáneos
            PERFORM pg_catalog.pg_advisory_xact_lock(
                pg_catalog.hashtextextended(v_src_asg.user_id::text, 0)
            );

            BEGIN
                -- Validar pertenencia al equipo cuando corresponda
                IF v_target_team_id IS NOT NULL AND NOT EXISTS (
                    SELECT 1
                    FROM public.team_memberships tm
                    JOIN public.teams t ON t.id = tm.team_id
                    WHERE tm.team_id = v_target_team_id
                      AND tm.user_id = v_src_asg.user_id
                      AND tm.status = 'active'
                      AND t.status = 'active'
                ) THEN
                    RAISE EXCEPTION 'El servidor no pertenece al equipo';
                END IF;

                -- Reutilizar validación autoritativa del backend (usuario, membresía, función,
                -- indisponibilidad, conflictos horarios con llegada/preparación y compatibilidad)
                PERFORM vc_private.validate_assignment(
                    v_org_id,
                    p_ministry_id,
                    p_target_event_id,
                    v_src_req.service_role_id,
                    v_src_asg.user_id,
                    v_eff_arrival,
                    v_eff_ends,
                    NULL
                );

                -- Crear siempre una asignación nueva e independiente en borrador
                PERFORM public.vc_assign_server(
                    v_target_req_id,
                    v_src_asg.user_id,
                    v_slot
                );

                v_servers_assigned := v_servers_assigned + 1;
            EXCEPTION WHEN OTHERS THEN
                v_pending_slots := v_pending_slots + 1;
                v_skip_err := SQLERRM;
                v_skipped := v_skipped || jsonb_build_object(
                    'role_id', v_src_req.service_role_id,
                    'slot_number', v_slot,
                    'user_id', v_src_asg.user_id,
                    'reason', v_skip_err
                );
            END;
        END LOOP;
    END LOOP;

    -- 9. Registrar auditoría (sin correos ni notificaciones anticipadas)
    INSERT INTO public.audit_logs (
        organization_id,
        actor_user_id,
        ministry_id,
        action,
        entity_type,
        entity_id,
        description,
        metadata
    )
    VALUES (
        v_org_id,
        auth.uid(),
        p_ministry_id,
        'copy_planning',
        'planning_revision',
        v_target_draft_id,
        'Copia de planificación en borrador entre reuniones',
        jsonb_build_object(
            'source_event_id', p_source_event_id,
            'source_revision_id', p_source_revision_id,
            'target_event_id', p_target_event_id,
            'mode', p_mode,
            'time_strategy', p_time_strategy,
            'merge_strategy', p_merge_strategy,
            'functions_copied', v_functions_copied,
            'functions_preserved', v_functions_preserved,
            'slots_created', v_slots_created,
            'servers_assigned', v_servers_assigned,
            'preserved_assignments', v_preserved_assignments,
            'source_vacant_slots', v_source_vacant_slots,
            'pending_slots', v_pending_slots
        )
    );

    RETURN jsonb_build_object(
        'source_event_id', p_source_event_id,
        'source_revision_id', p_source_revision_id,
        'target_event_id', p_target_event_id,
        'target_draft_revision_id', v_target_draft_id,
        'mode', p_mode,
        'functions_copied', v_functions_copied,
        'functions_preserved', v_functions_preserved,
        'slots_created', v_slots_created,
        'servers_assigned', v_servers_assigned,
        'preserved_assignments', v_preserved_assignments,
        'source_vacant_slots', v_source_vacant_slots,
        'pending_slots', v_pending_slots,
        'skipped', v_skipped
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.vc_copy_planning(uuid, uuid, uuid, uuid, text, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vc_copy_planning(uuid, uuid, uuid, uuid, text, boolean, text, text) TO authenticated;
