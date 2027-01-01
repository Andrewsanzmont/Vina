-- ============================================================================
-- VIÑA CONNECT — 14.7 CONSULTAS DE SOLO LECTURA (DIAGNÓSTICO CONTINUIDAD)
-- ============================================================================
-- PROPÓSITO:
--   Obtener las definiciones y firmas reales en producción de las funciones SQL
--   que NO están presentes en supabase/snapshots/14.4B/ antes de aplicar
--   cualquier cambio de la regla de continuidad de servicio.
--
-- SEGURIDAD:
--   * SOLO LECTURA (SELECT). No modifica datos, tablas ni funciones.
--   * Ejecutar manualmente en el SQL Editor de Supabase y compartir el resultado.
-- ============================================================================

-- 1. Firmas y definiciones completas de las funciones de planificación y validación
SELECT
    n.nspname AS schema_name,
    p.proname AS function_name,
    pg_get_function_identity_arguments(p.oid) AS identity_args,
    pg_get_function_result(p.oid) AS return_type,
    p.prosecdef AS is_security_definer,
    pg_get_functiondef(p.oid) AS function_definition
FROM pg_proc p
JOIN pg_namespace n
  ON n.oid = p.pronamespace
WHERE (n.nspname, p.proname) IN (
    ('public', 'vc_get_available_servers'),
    ('public', 'vc_get_assignment_warnings'),
    ('public', 'vc_assign_server'),
    ('public', 'vc_publish_planning'),
    ('public', 'vc_request_replacement'),
    ('public', 'vc_resolve_replacement'),
    ('public', 'vc_replace_assignment'),
    ('vc_private', 'validate_assignment'),
    ('vc_private', 'resolve_replacement')
)
ORDER BY n.nspname, p.proname, pg_get_function_identity_arguments(p.oid);

-- 2. Todas las funciones en public / vc_private que invocan validate_assignment
--    o comparan solapes horarios con arrival_at / ends_at
SELECT
    n.nspname AS schema_name,
    p.proname AS function_name,
    pg_get_function_identity_arguments(p.oid) AS identity_args,
    (pg_get_functiondef(p.oid) ILIKE '%validate_assignment%') AS calls_validate_assignment,
    (pg_get_functiondef(p.oid) ILIKE '%arrival_at%') AS references_arrival_at,
    (pg_get_functiondef(p.oid) ILIKE '%role_compatibility%') AS checks_role_compatibility
FROM pg_proc p
JOIN pg_namespace n
  ON n.oid = p.pronamespace
WHERE n.nspname IN ('public', 'vc_private')
  AND (
      pg_get_functiondef(p.oid) ILIKE '%validate_assignment%'
      OR (
          pg_get_functiondef(p.oid) ILIKE '%arrival_at%'
          AND pg_get_functiondef(p.oid) ILIKE '%ends_at%'
      )
  )
ORDER BY n.nspname, p.proname;

-- 3. Verificación puntual del caso real de marcha blanca (SOLO LECTURA)
--    Reemplazar el texto si se desea inspeccionar otro servidor o fecha.
SELECT
    e.id AS event_id,
    e.name AS event_name,
    e.status AS event_status,
    m.name AS ministry_name,
    sr.name AS role_name,
    pr.full_name AS server_name,
    r.status AS revision_status,
    a.status AS assignment_status,
    (a.arrival_at AT TIME ZONE 'America/Santiago') AS arrival_cl,
    (a.starts_at  AT TIME ZONE 'America/Santiago') AS starts_cl,
    (a.ends_at    AT TIME ZONE 'America/Santiago') AS ends_cl,
    (e.starts_at  AT TIME ZONE 'America/Santiago')::date AS event_date_cl
FROM public.assignments a
JOIN public.planning_revisions r ON r.id = a.planning_revision_id
JOIN public.events e ON e.id = a.event_id
JOIN public.ministries m ON m.id = a.ministry_id
JOIN public.service_roles sr ON sr.id = a.service_role_id
LEFT JOIN public.profiles pr ON pr.id = a.user_id
WHERE pr.full_name ILIKE '%Paulo Poblete%'
  AND r.status IN ('draft', 'published')
  AND a.status IN ('pending', 'confirmed', 'replacement_requested')
ORDER BY a.starts_at;

-- 4. Verificar zona horaria de la organización y existencia de columnas esperadas
SELECT
    id,
    name,
    timezone
FROM public.organizations;
