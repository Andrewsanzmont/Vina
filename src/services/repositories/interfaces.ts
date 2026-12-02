import type { AppDatabaseState } from '../../types/domain';

export interface PlatformRepository {
  mode: 'demo' | 'supabase';
  loadState: () => Promise<AppDatabaseState>;
  saveState: (next: AppDatabaseState) => Promise<AppDatabaseState>;
  resetToDemoSeed: () => Promise<AppDatabaseState>;
  resetToEmptyOrganization: () => Promise<AppDatabaseState>;
}
