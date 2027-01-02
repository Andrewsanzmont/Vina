// Transformar solo textos del sistema al mostrarlos. No alterar datos, avisos ni errores originales.
export function interfaceMessage(text: string): string {
  if (/permission denied|insufficient privilege|row.level security|42501|no tienes permisos suficientes en Supabase/i.test(text))
    return 'No tienes permiso para realizar esta acción.';
  if (/failed to fetch|networkerror|network request failed|no se pudo conectar con Supabase/i.test(text))
    return 'No se pudo conectar. Revisa tu conexión e inténtalo de nuevo.';
  if (/duplicate key|unique constraint|23505/i.test(text))
    return 'Ya existe un registro con esos datos.';
  if (/PGRST\d+|\b(?:RPCs?|SQLSTATE|SQL|Postgres|PostgREST|backend|frontend|RLS)\b|\bvc_\w+|violates .*constraint|invalid input syntax|schema cache|\b(?:public|auth|vc_private)\.\w+/i.test(text))
    return 'No se pudo completar la operación. Actualiza la página y vuelve a intentarlo.';
  return text.replace(/ (?:en|desde) Supabase\b(?! Auth)/gi, '')
    .replace(/\b(?:Supabase(?: Auth)?|Resend)\b/gi, 'el servicio')
    .replace(/\s*\(lote [0-9a-f-]{8,}\)/gi, '');
}
