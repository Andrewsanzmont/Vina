-- Viña Connect 14.4B. Solo lectura. Comparar desde el mismo SQL Editor de la exportación.
WITH esperadas(esquema, nombre, huella) AS (
  VALUES
    ('vc_private', 'can_deliver_job', 'cfb79d1ec1ebd3a869a79b709dcf3e3f7a227ffaa5925351817aeb695a2f5fbb'),
    ('vc_private', 'resolve_replacement', '8f732db5519bcb7278a50555c4529ea5aa43618200661b866ab087cafd386b99'),
    ('vc_private', 'validate_assignment', 'b26143fea68c4f94dcaad744f9b9f974e7abab5542c24b0288c779fd5886a7da'),
    ('public', 'vc_cancel_event', '98d5967a845c91b0daa4636fff4aff742f99da717e87415106c280a3e7168639'),
    ('public', 'vc_check_email_job', 'e9ff5551980971e7f1d8e5091856ba8e9963bdf3b73ba9994bc4cb3274f265a3'),
    ('public', 'vc_claim_email_jobs', '5f498bd1fdf4fa995c580bc8304247728a1b54309108586c48928f22b766276f'),
    ('public', 'vc_finish_email_job', 'c619c1b7a1632496d541b4b33ca60983ede19a2d383934cfff9f3aa423435c3b'),
    ('public', 'vc_process_internal_jobs', '5566b9713411fc2e5c00e034d328ad47cba4c31de0b629c3ba7bf95cb84817cf'),
    ('public', 'vc_publish_planning', '744ce8d9035d8b45251deece4b90b61b467e6aee307c2d6fab2b8d760d4576f6'),
    ('public', 'vc_replace_assignment', '1ee96d40c97a5b706598e8094b54ce672b89e4bf79760521b17fca3fea3d1885'),
    ('public', 'vc_request_replacement', 'e74c538126f1a317145d0274280a8b6918d3232c6ba8c149fb10af6489fbd560'),
    ('public', 'vc_resolve_replacement', '70c185097d86b8b13305d5d91ccce375cf1e645b6fabdddf85b7cd3a2ac79e81'),
    ('public', 'vc_respond_assignment', '29f511a1a9aebc6121a29eed0c937ec4aa451a09f7b75439a9904255f89c4a88'),
    ('public', 'vc_respond_assignments', 'abf6ee4f99e3da0a41fd190ce43a93e2f224ab67ad20b4dbb2ca06e297aee696'),
    ('public', 'vc_update_event', 'b5a245e78abc4deb0380f0db6a5a82c2ed49cc2f77dbf85038d57a9cd7f4ee54'),
    ('public', 'vc_update_settings', '3d19f7dd21992e4d15b0151510575b1c3018ee562321ba49c02e2747b6811e50')
), revision AS (
  SELECT e.esquema, e.nombre,
    CASE WHEN count(p.oid)=0 THEN 'FALTA'
         WHEN count(p.oid)>1 THEN 'VARIAS FIRMAS'
         WHEN bool_and(encode(sha256(convert_to(
             btrim(replace(pg_get_functiondef(p.oid), chr(13), ''), chr(10)||' '||chr(9)),
             'UTF8')), 'hex')=e.huella) THEN 'OK'
         ELSE 'REVISAR' END AS estado
  FROM esperadas e
  LEFT JOIN pg_namespace n ON n.nspname=e.esquema
  LEFT JOIN pg_proc p ON p.pronamespace=n.oid AND p.proname=e.nombre AND p.prokind='f'
  GROUP BY e.esquema,e.nombre
)
SELECT count(*) AS esperadas, count(*) FILTER (WHERE estado='OK') AS coinciden,
       coalesce(string_agg(esquema||'.'||nombre||' ('||estado||')', ', ' ORDER BY nombre)
         FILTER (WHERE estado<>'OK'), 'Ninguna') AS diferencias
FROM revision;
