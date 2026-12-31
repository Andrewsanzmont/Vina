import type { ThemePreference } from '../types/domain';

export interface ThemeChangeSeqRef {
  current: number;
}

export interface ExecuteThemePreferenceChangeOptions {
  nextTheme: ThemePreference;
  previousTheme: ThemePreference;
  seqRef: ThemeChangeSeqRef;
  applyVisualTheme: (theme: ThemePreference) => void;
  persist: (theme: ThemePreference) => Promise<void>;
  getFallbackTheme?: () => ThemePreference;
  onSuccess?: (theme: ThemePreference) => void;
  onError?: (error: unknown, restoredTheme: ThemePreference) => void;
}

export interface ExecuteThemePreferenceChangeResult {
  ok: boolean;
  stale: boolean;
  restoredTheme?: ThemePreference;
}

/**
 * Aplica una preferencia de apariencia de forma optimista y coordina su
 * persistencia evitando condiciones de carrera cuando el usuario alterna
 * rápidamente entre modos. Si falla la solicitud más reciente, restaura la
 * preferencia confirmada previa.
 */
export async function executeThemePreferenceChange(
  options: ExecuteThemePreferenceChangeOptions
): Promise<ExecuteThemePreferenceChangeResult> {
  const {
    nextTheme,
    previousTheme,
    seqRef,
    applyVisualTheme,
    persist,
    getFallbackTheme,
    onSuccess,
    onError,
  } = options;

  const requestId = ++seqRef.current;
  applyVisualTheme(nextTheme);

  try {
    await persist(nextTheme);
    if (requestId !== seqRef.current) {
      return { ok: true, stale: true };
    }
    onSuccess?.(nextTheme);
    return { ok: true, stale: false };
  } catch (err) {
    if (requestId !== seqRef.current) {
      return { ok: false, stale: true };
    }
    const restoredTheme = getFallbackTheme ? getFallbackTheme() : previousTheme;
    applyVisualTheme(restoredTheme);
    onError?.(err, restoredTheme);
    return { ok: false, stale: false, restoredTheme };
  }
}
