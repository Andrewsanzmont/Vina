import { getSupabaseClient } from '../../../lib/supabaseClient';
import type { AppDatabaseState } from '../../../types/domain';
import type { PlatformRepository } from '../interfaces';

/**
 * Adaptador legado de repositorio monolítico para Supabase (no utilizado en modo real modular).
 * Viña Connect opera actualmente mediante los servicios modulares específicos bajo
 * src/services/supabase/. PlatformContext no invoca loadState() ni saveState() sobre este
 * adaptador mientras permanezca incompleto.
 */
export const supabaseRepository: PlatformRepository = {
  mode: 'supabase',
  async loadState(): Promise<AppDatabaseState> {
    const client = getSupabaseClient();
    const { data, error } = await client.from('organizations').select('*').limit(1);
    if (error) {
      throw new Error(
        `Error al consultar Supabase (${error.message}). Verifica que las tablas y políticas RLS estén desplegadas en tu proyecto.`
      );
    }
    if (!data || data.length === 0) {
      throw new Error(
        'Conexión con Supabase establecida, pero aún no existe una organización ni esquema inicial cargado.'
      );
    }
    throw new Error(
      'El repositorio completo de Supabase se conectará en la siguiente fase tras desplegar el esquema SQL.'
    );
  },
  async saveState(): Promise<AppDatabaseState> {
    throw new Error('La persistencia directa en Supabase requiere completar el esquema SQL.');
  },
  async resetToDemoSeed(): Promise<AppDatabaseState> {
    throw new Error('No se pueden restablecer datos ficticios cuando el modo Supabase está activo.');
  },
  async resetToEmptyOrganization(): Promise<AppDatabaseState> {
    throw new Error('Operación disponible únicamente en modo demostración.');
  },
};
