import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as supabaseClientModule from '../lib/supabaseClient';
import { updateOwnSupabaseProfile } from '../services/supabase/supabaseAuthService';

interface RecordedUpdateCall {
  table: string;
  payload: Record<string, unknown>;
  eqFilters: Array<[string, unknown]>;
  selectColumns?: string;
}

interface MockProfileDbOptions {
  updateResult?: {
    data: {
      full_name: string;
      avatar_url: string | null;
      updated_at: string;
    } | null;
    error: { message: string; code?: string } | null;
  };
}

const SERVER_UPDATED_AT = '2026-12-30T21:45:12.345Z';

function createMockSupabaseClient(options: MockProfileDbOptions = {}) {
  const calls: RecordedUpdateCall[] = [];

  const client = {
    from: vi.fn((table: string) => ({
      update: vi.fn((payload: Record<string, unknown>) => {
        const call: RecordedUpdateCall = {
          table,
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
                full_name:
                  typeof payload.full_name === 'string'
                    ? payload.full_name
                    : 'Servidor Existente',
                avatar_url:
                  payload.avatar_url === undefined
                    ? 'https://cdn.vinaconnect.cl/existing.png'
                    : (payload.avatar_url as string | null),
                updated_at: SERVER_UPDATED_AT,
              },
              error: null,
            }
          ),
        };
        return builder;
      }),
    })),
  };

  return { client, calls };
}

describe('ETAPA 14.2B.2 — Edición segura de public.profiles sin updated_at', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('actualiza full_name y avatar_url sin enviar updated_at, id ni created_at, y devuelve el updated_at del servidor', async () => {
    const { client, calls } = createMockSupabaseClient();
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(
      client as unknown as ReturnType<typeof supabaseClientModule.getSupabaseClient>
    );

    const result = await updateOwnSupabaseProfile({
      userId: 'user-abc',
      fullName: '  Camila Pérez  ',
      avatarUrl: '  https://lh3.googleusercontent.com/avatar.jpg  ',
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({
      table: 'profiles',
      payload: {
        full_name: 'Camila Pérez',
        avatar_url: 'https://lh3.googleusercontent.com/avatar.jpg',
      },
      eqFilters: [['id', 'user-abc']],
      selectColumns: 'full_name, avatar_url, updated_at',
    });
    expect(calls[0].payload).not.toHaveProperty('updated_at');
    expect(calls[0].payload).not.toHaveProperty('created_at');
    expect(calls[0].payload).not.toHaveProperty('id');

    expect(result).toEqual({
      full_name: 'Camila Pérez',
      avatar_url: 'https://lh3.googleusercontent.com/avatar.jpg',
      updated_at: SERVER_UPDATED_AT,
    });
  });

  it('permite actualizar únicamente full_name conservando el updated_at devuelto por Supabase', async () => {
    const { client, calls } = createMockSupabaseClient();
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(
      client as unknown as ReturnType<typeof supabaseClientModule.getSupabaseClient>
    );

    const result = await updateOwnSupabaseProfile({
      userId: 'user-name-only',
      fullName: 'Mateo Silva',
    });

    expect(calls).toHaveLength(1);
    expect(Object.keys(calls[0].payload)).toEqual(['full_name']);
    expect(calls[0].payload).toEqual({ full_name: 'Mateo Silva' });
    expect(calls[0].payload).not.toHaveProperty('updated_at');
    expect(calls[0].eqFilters).toEqual([['id', 'user-name-only']]);
    expect(result.updated_at).toBe(SERVER_UPDATED_AT);
  });

  it('permite actualizar únicamente avatar_url (URL válida y cadena vacía a null) sin enviar updated_at', async () => {
    const { client, calls } = createMockSupabaseClient();
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(
      client as unknown as ReturnType<typeof supabaseClientModule.getSupabaseClient>
    );

    const resWithUrl = await updateOwnSupabaseProfile({
      userId: 'user-avatar',
      avatarUrl: 'https://vinaconnect.cl/foto.png',
    });

    expect(Object.keys(calls[0].payload)).toEqual(['avatar_url']);
    expect(calls[0].payload).toEqual({ avatar_url: 'https://vinaconnect.cl/foto.png' });
    expect(resWithUrl.updated_at).toBe(SERVER_UPDATED_AT);

    const resCleared = await updateOwnSupabaseProfile({
      userId: 'user-avatar',
      avatarUrl: '   ',
    });

    expect(Object.keys(calls[1].payload)).toEqual(['avatar_url']);
    expect(calls[1].payload).toEqual({ avatar_url: null });
    expect(resCleared.avatar_url).toBeNull();
    expect(resCleared.updated_at).toBe(SERVER_UPDATED_AT);
  });

  it('ignora cualquier columna restringida adicional si se intenta enviar en tiempo de ejecución', async () => {
    const { client, calls } = createMockSupabaseClient();
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(
      client as unknown as ReturnType<typeof supabaseClientModule.getSupabaseClient>
    );

    const untrustedParams = {
      userId: 'user-123',
      fullName: 'Daniela Soto',
      updated_at: '2020-01-01T00:00:00Z',
      created_at: '2020-01-01T00:00:00Z',
      id: 'other-user-id',
    };

    const result = await updateOwnSupabaseProfile(
      untrustedParams as Parameters<typeof updateOwnSupabaseProfile>[0]
    );

    expect(Object.keys(calls[0].payload)).toEqual(['full_name']);
    expect(calls[0].payload).not.toHaveProperty('updated_at');
    expect(calls[0].payload).not.toHaveProperty('created_at');
    expect(calls[0].payload).not.toHaveProperty('id');
    expect(calls[0].eqFilters).toEqual([['id', 'user-123']]);
    expect(result.updated_at).toBe(SERVER_UPDATED_AT);
  });

  it('valida userId, nombre obligatorio, URL del avatar y payload no vacío sin invocar Supabase', async () => {
    const spy = vi.spyOn(supabaseClientModule, 'getSupabaseClient');

    await expect(
      updateOwnSupabaseProfile({
        userId: '   ',
        fullName: 'Nombre',
      })
    ).rejects.toThrow('No se pudo identificar al usuario');

    await expect(
      updateOwnSupabaseProfile({
        userId: 'user-1',
        fullName: '   ',
      })
    ).rejects.toThrow('El nombre completo es obligatorio.');

    await expect(
      updateOwnSupabaseProfile({
        userId: 'user-1',
        avatarUrl: 'javascript:alert(1)',
      })
    ).rejects.toThrow('La URL del avatar debe comenzar con https:// o http://.');

    await expect(
      updateOwnSupabaseProfile({
        userId: 'user-1',
      })
    ).rejects.toThrow('No hay campos válidos del perfil para actualizar.');

    expect(spy).not.toHaveBeenCalled();
  });

  it('propaga errores permission denied for table profiles sin reportar éxito', async () => {
    const { client } = createMockSupabaseClient({
      updateResult: {
        data: null,
        error: {
          code: '42501',
          message: 'permission denied for table profiles',
        },
      },
    });
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(
      client as unknown as ReturnType<typeof supabaseClientModule.getSupabaseClient>
    );

    await expect(
      updateOwnSupabaseProfile({
        userId: 'user-1',
        fullName: 'Prueba',
      })
    ).rejects.toThrow('permission denied for table profiles');
  });

  it('no informa éxito cuando no se actualiza ninguna fila (PGRST116 o data null)', async () => {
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
      updateOwnSupabaseProfile({
        userId: 'user-missing',
        fullName: 'Prueba',
      })
    ).rejects.toThrow('No se encontró tu perfil para actualizar.');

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
      updateOwnSupabaseProfile({
        userId: 'user-missing',
        fullName: 'Prueba',
      })
    ).rejects.toThrow('No se actualizó ninguna fila del perfil.');
  });

  it('confirma en el código fuente que ninguna otra parte del frontend escribe en profiles ni profile_private y que se conserva el updated_at del servidor', () => {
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

    const profileWriteFiles: string[] = [];
    const privateWriteFiles: string[] = [];
    const writeRegex = (table: string) =>
      new RegExp(`from\\(\\s*['"]${table}['"]\\s*\\)\\s*\\.(update|insert|upsert|delete)\\s*\\(`);

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      if (writeRegex('profiles').test(content)) {
        profileWriteFiles.push(path.relative(srcRoot, file));
      }
      if (writeRegex('profile_private').test(content)) {
        privateWriteFiles.push(path.relative(srcRoot, file));
      }
    }

    expect(profileWriteFiles).toEqual(['services/supabase/supabaseAuthService.ts']);
    expect(privateWriteFiles).toEqual(['services/supabase/supabaseAuthService.ts']);

    const authService = fs.readFileSync(
      path.join(srcRoot, 'services/supabase/supabaseAuthService.ts'),
      'utf8'
    );
    const fnStart = authService.indexOf('export async function updateOwnSupabaseProfile');
    const fnEnd = authService.indexOf('type AllowedPrivatePreferencesUpdatePayload');
    expect(fnStart).toBeGreaterThan(-1);
    expect(fnEnd).toBeGreaterThan(fnStart);
    const fnBody = authService.slice(fnStart, fnEnd);
    const updateMatch = fnBody.match(/\.update\s*\(([^)]*)\)/);
    expect(updateMatch?.[1]?.trim()).toBe('payload');

    expect(fnBody).not.toMatch(/payload\.updated_at\s*=/);
    expect(fnBody).not.toMatch(/payload\.created_at\s*=/);
    expect(fnBody).not.toMatch(/payload\.id\s*=/);
    expect(fnBody).toContain('const payload: AllowedPublicProfileUpdatePayload = {};');
    expect(fnBody).toContain(".select('full_name, avatar_url, updated_at')");
    expect(fnBody).toContain('.single<');

    const platformContext = fs.readFileSync(
      path.join(srcRoot, 'contexts/PlatformContext.tsx'),
      'utf8'
    );
    expect(platformContext).toContain('updated_at: updated.updated_at');
    expect(platformContext).toContain('setLastSavedAt(updated.updated_at)');
  });
});
