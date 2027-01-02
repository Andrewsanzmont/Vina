import { expect, it } from 'vitest';
import { interfaceMessage } from '../lib/interfaceMessage';

it('oculta detalles internos sin convertir fallos en mensajes de éxito', () => {
  expect(interfaceMessage('permission denied for table profile_private')).toContain('No tienes permiso');
  expect(interfaceMessage('PGRST202 public.vc_save')).toContain('No se pudo');
  expect(interfaceMessage('Failed to fetch')).toContain('conexión');
  expect(interfaceMessage('Perfil actualizado en Supabase.')).toBe('Perfil actualizado.');
});

it('conserva avisos útiles de horarios, turnos, preferencias y seguridad', () => {
  for (const notice of ['Conflicto horario de 09:30 a 11:15', 'Turno confirmado',
    'No se pudo guardar la apariencia', 'No se pudo confirmar el cierre de las demás sesiones.']) {
    expect(interfaceMessage(notice)).toBe(notice);
  }
});
