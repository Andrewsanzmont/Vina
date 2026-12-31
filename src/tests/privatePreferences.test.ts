import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as supabaseClientModule from '../lib/supabaseClient';
import { executeThemePreferenceChange } from '../lib/themePreferenceSync';
import {
  isValidThemePreference,
  updateOwnSupabasePrivatePreferences,
} from '../services/supabase/supabaseAuthService';
import type { ThemePreference } from '../types/domain';

interface RecordedCall {
  table: string;
  action: 'select' | 'update';
  selectColumns?: string;
  payload?: Record<string, unknown>;
  eqFilters: Array<[string, unknown]>;
}

interface MockDbOptions {
  currentNotificationRow?: Record<string, unknown> | null;
  readError?: { message: string; code?: string } | null;
  updateResult?: {
    data: {
      theme_preference: string | null;
      notification_preferences: Record<string, unknown> | null;
    } | null;
    error: { message: string; code?: string } | null;
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createMockSupabaseClient(options: MockDbOptions = {}) {
  const calls: RecordedCall[] = [];

  const client = {
    from: vi.fn((table: string) => {
      return {
        select: vi.fn((columns: string) => {
          const call: RecordedCall = {
            table,
            action: 'select',
            selectColumns: columns,
            eqFilters: [],
          };
          calls.push(call);
          const builder = {
            eq: vi.fn((col: string, val: unknown) => {
              call.eqFilters.push([col, val]);
              return builder;
            }),
            maybeSingle: vi.fn().mockResolvedValue(
              options.readError
                ? { data: null, error: options.readError }
                : {
                    data:
                      options.currentNotificationRow !== undefined
                        ? { notification_preferences: options.currentNotificationRow }
                        : null,
                    error: null,
                  }
            ),
          };
          return builder;
        }),
        update: vi.fn((payload: Record<string, unknown>) => {
          const call: RecordedCall = {
            table,
            action: 'update',
            payload: { ...payload },
            eqFilters: [],
          };
          calls.push(call);
          const builder = {
            eq: vi.fn((col: string, val: unknown) => {
              call.eqFilters.push([col, val]);
              return builder;
            }),
            select: vi.fn((columns: string) => {
              call.selectColumns = columns;
              return builder;
            }),
            single: vi.fn().mockResolvedValue(
              options.updateResult ?? {
                data: {
                  theme_preference:
                    typeof payload.theme_preference === 'string'
                      ? payload.theme_preference
                      : 'light',
                  notification_preferences:
                    (payload.notification_preferences as Record<string, unknown> | undefined) ??
                    null,
                },
                error: null,
              }
            ),
          };
          return builder;
        }),
      };
    }),
  };

  return { client, calls };
}

describe('ETAPA 14.2B.1 — Guardado seguro de preferencias en profile_private', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('valida correctamente los tres modos de apariencia permitidos', () => {
    expect(isValidThemePreference('light')).toBe(true);
    expect(isValidThemePreference('dark')).toBe(true);
    expect(isValidThemePreference('system')).toBe(true);
    expect(isValidThemePreference('auto')).toBe(false);
    expect(isValidThemePreference('')).toBe(false);
    expect(isValidThemePreference(null)).toBe(false);
  });

  it.each<ThemePreference>(['light', 'dark', 'system'])(
    'guarda theme_preference="%s" enviando únicamente la columna permitida sin updated_at ni campos protegidos',
    async (mode) => {
      const { client, calls } = createMockSupabaseClient();
      vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(
        client as unknown as ReturnType<typeof supabaseClientModule.getSupabaseClient>
      );

      const res = await updateOwnSupabasePrivatePreferences({
        userId: 'user-123',
        themePreference: mode,
      });

      expect(res.themePreference).toBe(mode);
      expect(res.notificationPreferences).toBeUndefined();
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({
        table: 'profile_private',
        action: 'update',
        selectColumns: 'theme_preference, notification_preferences',
        eqFilters: [['user_id', 'user-123']],
      });
      expect(Object.keys(calls[0].payload ?? {})).toEqual(['theme_preference']);
      expect(calls[0].payload).toEqual({ theme_preference: mode });
      expect(calls[0].payload).not.toHaveProperty('updated_at');
      expect(calls[0].payload).not.toHaveProperty('email');
      expect(calls[0].payload).not.toHaveProperty('user_id');
    }
  );

  it('ignora cualquier columna protegida adicional si se intenta pasar en tiempo de ejecución', async () => {
    const { client, calls } = createMockSupabaseClient();
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(
      client as unknown as ReturnType<typeof supabaseClientModule.getSupabaseClient>
    );

    const untrustedParams = {
      userId: 'user-123',
      themePreference: 'dark' as ThemePreference,
      updated_at: '2026-12-30T00:00:00Z',
      email: 'otro@vinalosangeles.cl',
      user_id: 'other-user',
    };

    await updateOwnSupabasePrivatePreferences(
      untrustedParams as Parameters<typeof updateOwnSupabasePrivatePreferences>[0]
    );

    expect(Object.keys(calls[0].payload ?? {})).toEqual(['theme_preference']);
    expect(calls[0].payload).not.toHaveProperty('updated_at');
    expect(calls[0].payload).not.toHaveProperty('email');
    expect(calls[0].payload).not.toHaveProperty('user_id');
    expect(calls[0].eqFilters).toEqual([['user_id', 'user-123']]);
  });

  it('guarda email_enabled y reminders_enabled preservando propiedades existentes y desconocidas del JSON sin updated_at', async () => {
    const existingJson = {
      in_app: true,
      email_summary: true,
      reminder_48h: true,
      email_enabled: true,
      reminders_enabled: true,
      custom_flag: 'keep-me',
      locale: 'es-CL',
      nested_meta: { version: 2, beta: true },
    };

    const { client, calls } = createMockSupabaseClient({
      currentNotificationRow: existingJson,
    });
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(
      client as unknown as ReturnType<typeof supabaseClientModule.getSupabaseClient>
    );

    const res = await updateOwnSupabasePrivatePreferences({
      userId: 'user-456',
      notificationPreferences: {
        email_enabled: false,
        reminders_enabled: false,
      },
    });

    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({
      table: 'profile_private',
      action: 'select',
      selectColumns: 'notification_preferences',
      eqFilters: [['user_id', 'user-456']],
    });
    expect(calls[1]).toMatchObject({
      table: 'profile_private',
      action: 'update',
      selectColumns: 'theme_preference, notification_preferences',
      eqFilters: [['user_id', 'user-456']],
    });
    expect(Object.keys(calls[1].payload ?? {})).toEqual(['notification_preferences']);
    expect(calls[1].payload).not.toHaveProperty('updated_at');
    expect(calls[1].payload).not.toHaveProperty('email');
    expect(calls[1].payload).not.toHaveProperty('user_id');

    const savedJson = calls[1].payload?.notification_preferences as Record<string, unknown>;
    expect(savedJson).toEqual({
      in_app: true,
      email_summary: false,
      reminder_48h: false,
      email_enabled: false,
      reminders_enabled: false,
      custom_flag: 'keep-me',
      locale: 'es-CL',
      nested_meta: { version: 2, beta: true },
    });

    expect(res.themePreference).toBeUndefined();
    expect(res.notificationPreferences).toMatchObject({
      email_enabled: false,
      reminders_enabled: false,
      custom_flag: 'keep-me',
      locale: 'es-CL',
    });
  });

  it('permite actualizar tema y notificaciones juntos enviando exclusivamente ambas columnas permitidas', async () => {
    const { client, calls } = createMockSupabaseClient({
      currentNotificationRow: { in_app: true, digest_channel: 'weekly' },
    });
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(
      client as unknown as ReturnType<typeof supabaseClientModule.getSupabaseClient>
    );

    const res = await updateOwnSupabasePrivatePreferences({
      userId: 'user-789',
      themePreference: 'system',
      notificationPreferences: { email_enabled: false },
    });

    expect(calls[1].action).toBe('update');
    expect(Object.keys(calls[1].payload ?? {}).sort()).toEqual([
      'notification_preferences',
      'theme_preference',
    ]);
    expect(calls[1].payload?.notification_preferences).toMatchObject({
      in_app: true,
      email_enabled: false,
      digest_channel: 'weekly',
    });
    expect(res.themePreference).toBe('system');
    expect(res.notificationPreferences?.email_enabled).toBe(false);
  });

  it('rechaza valores inválidos, payload vacío y userId vacío sin invocar Supabase', async () => {
    const spy = vi.spyOn(supabaseClientModule, 'getSupabaseClient');

    await expect(
      updateOwnSupabasePrivatePreferences({
        userId: '   ',
        themePreference: 'dark',
      })
    ).rejects.toThrow('No se pudo identificar al usuario');

    await expect(
      updateOwnSupabasePrivatePreferences({
        userId: 'user-1',
        themePreference: 'sepia' as ThemePreference,
      })
    ).rejects.toThrow('no es válida');

    await expect(
      updateOwnSupabasePrivatePreferences({
        userId: 'user-1',
      })
    ).rejects.toThrow('No hay preferencias válidas para actualizar');

    expect(spy).not.toHaveBeenCalled();
  });

  it('propaga errores permission denied for table profile_private sin reportar éxito', async () => {
    const { client } = createMockSupabaseClient({
      updateResult: {
        data: null,
        error: {
          code: '42501',
          message: 'permission denied for table profile_private',
        },
      },
    });
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(
      client as unknown as ReturnType<typeof supabaseClientModule.getSupabaseClient>
    );

    await expect(
      updateOwnSupabasePrivatePreferences({
        userId: 'user-1',
        themePreference: 'dark',
      })
    ).rejects.toThrow('permission denied for table profile_private');
  });

  it('no informa éxito cuando el UPDATE no afecta ninguna fila (PGRST116 o data null)', async () => {
    const mockPgrst = createMockSupabaseClient({
      updateResult: {
        data: null,
        error: {
          code: 'PGRST116',
          message: 'JSON object requested, multiple (or no) rows returned',
        },
      },
    });
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(
      mockPgrst.client as unknown as ReturnType<typeof supabaseClientModule.getSupabaseClient>
    );

    await expect(
      updateOwnSupabasePrivatePreferences({
        userId: 'user-missing',
        themePreference: 'dark',
      })
    ).rejects.toThrow('No se encontró tu registro de preferencias para actualizar.');

    const mockNullData = createMockSupabaseClient({
      updateResult: {
        data: null,
        error: null,
      },
    });
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(
      mockNullData.client as unknown as ReturnType<typeof supabaseClientModule.getSupabaseClient>
    );

    await expect(
      updateOwnSupabasePrivatePreferences({
        userId: 'user-missing',
        themePreference: 'light',
      })
    ).rejects.toThrow('No se actualizó ninguna fila de preferencias.');
  });

  it('aborta el UPDATE si falla la lectura previa de notification_preferences', async () => {
    const { client, calls } = createMockSupabaseClient({
      readError: { message: 'permission denied for table profile_private' },
    });
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(
      client as unknown as ReturnType<typeof supabaseClientModule.getSupabaseClient>
    );

    await expect(
      updateOwnSupabasePrivatePreferences({
        userId: 'user-1',
        notificationPreferences: { reminders_enabled: false },
      })
    ).rejects.toThrow('No se pudieron leer tus preferencias actuales');

    expect(calls).toHaveLength(1);
    expect(calls[0].action).toBe('select');
  });

  it('revierte visualmente el tema cuando falla el guardado', async () => {
    const seqRef = { current: 0 };
    let visualTheme: ThemePreference = 'light';
    const errors: unknown[] = [];

    const result = await executeThemePreferenceChange({
      nextTheme: 'dark',
      previousTheme: visualTheme,
      seqRef,
      applyVisualTheme: (t) => {
        visualTheme = t;
      },
      persist: async () => {
        throw new Error('permission denied for table profile_private');
      },
      onError: (err) => {
        errors.push(err);
      },
    });

    expect(result).toEqual({ ok: false, stale: false, restoredTheme: 'light' });
    expect(visualTheme).toBe('light');
    expect(errors).toHaveLength(1);
  });

  it('evita condiciones de carrera cuando el usuario cambia rápidamente entre temas', async () => {
    const seqRef = { current: 0 };
    let visualTheme: ThemePreference = 'light';
    let confirmedTheme: ThemePreference = 'light';
    const appliedLog: ThemePreference[] = [];
    const successes: ThemePreference[] = [];
    const errors: Array<{ message: string; restored: ThemePreference }> = [];

    const req1 = createDeferred<void>();
    const req2 = createDeferred<void>();

    const p1 = executeThemePreferenceChange({
      nextTheme: 'dark',
      previousTheme: confirmedTheme,
      seqRef,
      applyVisualTheme: (t) => {
        visualTheme = t;
        appliedLog.push(t);
      },
      getFallbackTheme: () => confirmedTheme,
      persist: () => req1.promise,
      onSuccess: (t) => successes.push(t),
      onError: (err, restored) =>
        errors.push({ message: err instanceof Error ? err.message : String(err), restored }),
    });

    const p2 = executeThemePreferenceChange({
      nextTheme: 'system',
      previousTheme: confirmedTheme,
      seqRef,
      applyVisualTheme: (t) => {
        visualTheme = t;
        appliedLog.push(t);
      },
      getFallbackTheme: () => confirmedTheme,
      persist: () => req2.promise,
      onSuccess: (t) => {
        confirmedTheme = t;
        successes.push(t);
      },
      onError: (err, restored) =>
        errors.push({ message: err instanceof Error ? err.message : String(err), restored }),
    });

    // La primera solicitud (dark) falla después de que el usuario ya eligió system
    req1.reject(new Error('fallo tardío'));
    const r1 = await p1;
    expect(r1).toEqual({ ok: false, stale: true });
    expect(visualTheme).toBe('system');
    expect(errors).toHaveLength(0);

    // La segunda solicitud (system) tiene éxito
    req2.resolve();
    const r2 = await p2;
    expect(r2).toEqual({ ok: true, stale: false });
    expect(visualTheme).toBe('system');
    expect(successes).toEqual(['system']);
  });

  it('restaura el último tema confirmado si la última solicitud falla tras una anterior exitosa tardía', async () => {
    const seqRef = { current: 0 };
    let visualTheme: ThemePreference = 'light';
    const confirmedTheme: ThemePreference = 'light';
    const successes: ThemePreference[] = [];
    const errors: ThemePreference[] = [];

    const req1 = createDeferred<void>();
    const req2 = createDeferred<void>();

    const p1 = executeThemePreferenceChange({
      nextTheme: 'dark',
      previousTheme: confirmedTheme,
      seqRef,
      applyVisualTheme: (t) => {
        visualTheme = t;
      },
      getFallbackTheme: () => confirmedTheme,
      persist: () => req1.promise,
      onSuccess: (t) => successes.push(t),
    });

    const p2 = executeThemePreferenceChange({
      nextTheme: 'system',
      previousTheme: confirmedTheme,
      seqRef,
      applyVisualTheme: (t) => {
        visualTheme = t;
      },
      getFallbackTheme: () => confirmedTheme,
      persist: () => req2.promise,
      onError: (_err, restored) => errors.push(restored),
    });

    req1.resolve();
    const r1 = await p1;
    expect(r1).toEqual({ ok: true, stale: true });
    expect(successes).toEqual([]);
    expect(visualTheme).toBe('system');

    req2.reject(new Error('network error'));
    const r2 = await p2;
    expect(r2).toEqual({ ok: false, stale: false, restoredTheme: 'light' });
    expect(visualTheme).toBe('light');
    expect(errors).toEqual(['light']);
  });

  it('confirma en el código fuente que profile_private solo se actualiza en updateOwnSupabasePrivatePreferences y sin updated_at', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const files: string[] = [];

    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === 'tests') continue;
          walk(full);
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
          files.push(full);
        }
      }
    };

    walk(srcRoot);

    const updateMatches: string[] = [];
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      if (/from\(\s*['"]profile_private['"]\s*\)\s*\.update\s*\(/.test(content)) {
        updateMatches.push(path.relative(srcRoot, file));
      }
    }

    expect(updateMatches).toEqual(['services/supabase/supabaseAuthService.ts']);

    const authService = fs.readFileSync(
      path.join(srcRoot, 'services/supabase/supabaseAuthService.ts'),
      'utf8'
    );
    const fnStart = authService.indexOf('export async function updateOwnSupabasePrivatePreferences');
    expect(fnStart).toBeGreaterThan(-1);
    const fnBody = authService.slice(fnStart);

    // Verifica que el payload real no asigne ni declare updated_at/email/user_id como columnas editables
    expect(fnBody).not.toMatch(/payload\.updated_at\s*=/);
    expect(fnBody).not.toMatch(/payload\.email\s*=/);
    expect(fnBody).not.toMatch(/payload\.user_id\s*=/);
    expect(fnBody).toContain(".select('theme_preference, notification_preferences')");
    expect(fnBody).toContain('.single<');
  });
});
