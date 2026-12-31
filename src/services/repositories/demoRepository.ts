import { DEMO_STATE_STORAGE_KEY } from '../../lib/sessionCleanup';
import type { AppDatabaseState } from '../../types/domain';
import { createDemoSeedState, createEmptyOrganizationState } from '../mock/seedData';
import type { PlatformRepository } from './interfaces';

const STORAGE_KEY = DEMO_STATE_STORAGE_KEY;
const CURRENT_SCHEMA_VERSION = 1;

function readStorage(): AppDatabaseState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createDemoSeedState();
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = createDemoSeedState();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(raw) as AppDatabaseState;
    if (!parsed || parsed.schema_version !== CURRENT_SCHEMA_VERSION || !parsed.organization) {
      const seed = createDemoSeedState();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
    return parsed;
  } catch {
    return createDemoSeedState();
  }
}

function writeStorage(state: AppDatabaseState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export const demoRepository: PlatformRepository = {
  mode: 'demo',
  async loadState() {
    return readStorage();
  },
  async saveState(next: AppDatabaseState) {
    writeStorage(next);
    return next;
  },
  async resetToDemoSeed() {
    const seed = createDemoSeedState();
    writeStorage(seed);
    return seed;
  },
  async resetToEmptyOrganization() {
    const empty = createEmptyOrganizationState();
    writeStorage(empty);
    return empty;
  },
};
