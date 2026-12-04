import fs from 'node:fs';
import path from 'node:path';
import type { User } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAIN_ORGANIZATION_ID } from '../lib/env';
import * as supabaseClientModule from '../lib/supabaseClient';
import {
  buildGoogleOAuthOptions,
  buildGoogleOAuthRedirectUrl,
  extractOAuthCallbackError,
  hasOAuthCallbackParams,
  loadAuthenticatedUserState,
  signInWithGoogleOAuth,
  signOutSupabase,
  translateSupabaseAuthError,
} from '../services/supabase/supabaseAuthService';
import { isGeneralAdmin } from '../services/permissions';

interface MockDbTables {
  profileRow: {
    id: string;
    full_name: string;
    avatar_url: string | null;
    created_at: string;
    updated_at: string;
  } | null;
  profileError?: { message: string } | null;
  privateRow: {
    user_id: string;
    email: string | null;
    theme_preference: 'light' | 'dark' | 'system' | null;
    notification_preferences: Record<string, unknown> | null;
    updated_at: string;
  } | null;
  privateError?: { message: string } | null;
  membershipRow: {
    organization_id: string;
    user_id: string;
    status: 'pending' | 'active' | 'suspended' | 'rejected';
    validated_at: string | null;
    validated_by: string | null;
    created_at: string;
  } | null;
  membershipError?: { message: string } | null;
  permissionRows: Array<{
    id: string;
    organization_id: string;
    user_id: string;
    ministry_id: string | null;
    team_id: string | null;
    permission: 'organization_admin' | 'ministry_leader' | 'team_leader';
    created_at: string;
  }>;
  permissionError?: { message: string } | null;
}

function createMockSupabaseClient(tables: Partial<MockDbTables> = {}) {
  const signInWithOAuth = vi.fn().mockResolvedValue({
    data: { provider: 'google', url: 'https://accounts.google.com/o/oauth2/v2/auth' },
    error: null,
  });
  const signOut = vi.fn().mockResolvedValue({ error: null });
  const queriedTables: string[] = [];
  const insertedTables: string[] = [];

  const createSelectChain = (tableName: string) => {
    const chain = {
      eq: vi.fn(() => chain),
      maybeSingle: vi.fn(async () => {
        if (tableName === 'profiles') {
          return {
            data: tables.profileRow ?? null,
            error: tables.profileError ?? null,
          };
        }
        if (tableName === 'profile_private') {
          return {
            data: tables.privateRow ?? null,
            error: tables.privateError ?? null,
          };
        }
        if (tableName === 'organization_memberships') {
          return {
            data: tables.membershipRow ?? null,
            error: tables.membershipError ?? null,
          };
        }
        return { data: null, error: null };
      }),
      then: (
        resolve: (value: { data: unknown; error: unknown }) => void,
        reject?: (reason: unknown) => void
      ) => {
        if (tableName === 'permission_assignments') {
          return Promise.resolve({
            data: tables.permissionRows ?? [],
            error: tables.permissionError ?? null,
          }).then(resolve, reject);
        }
        return Promise.resolve({ data: [], error: null }).then(resolve, reject);
      },
    };
    return chain;
  };

  const client = {
    auth: {
      signInWithOAuth,
      signOut,
    },
    from: vi.fn((tableName: string) => {
      queriedTables.push(tableName);
      return {
        select: vi.fn(() => createSelectChain(tableName)),
        insert: vi.fn(async () => {
          insertedTables.push(tableName);
          return { data: null, error: null };
        }),
      };
    }),
  };

  return {
    client,
    signInWithOAuth,
    signOut,
    queriedTables,
    insertedTables,
  };
}

function makeSupabaseUser(overrides: Partial<User> = {}): User {
  return {
    id: '88888888-8888-4888-8888-888888888888',
    app_metadata: { provider: 'google', providers: ['google'] },
    user_metadata: {
      full_name: 'Constanza Google',
      name: 'Constanza Google',
      email: 'constanza@gmail.com',
      email_verified: true,
    },
    aud: 'authenticated',
    created_at: '2026-12-01T12:00:00Z',
    email: 'constanza@gmail.com',
    email_confirmed_at: '2026-12-01T12:00:00Z',
    ...overrides,
  } as User;
}

describe('Viña Connect — Etapa 10: Google OAuth en Supabase Auth (mocks)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('1. Construye dinámicamente redirectTo=/login según el origen actual (Render y futuro hosting en Chile)', () => {
    expect(buildGoogleOAuthRedirectUrl('https://vina-2.onrender.com')).toBe(
      'https://vina-2.onrender.com/login'
    );
    expect(buildGoogleOAuthRedirectUrl('https://vina-2.onrender.com/')).toBe(
      'https://vina-2.onrender.com/login'
    );
    expect(buildGoogleOAuthRedirectUrl('https://conecta.vinalosangeles.cl/')).toBe(
      'https://conecta.vinalosangeles.cl/login'
    );

    vi.stubGlobal('window', {
      location: { origin: 'https://mi-iglesia.cl' },
    });
    expect(buildGoogleOAuthOptions()).toEqual({
      redirectTo: 'https://mi-iglesia.cl/login',
      queryParams: {
        prompt: 'select_account',
      },
    });
  });

  it('2. signInWithGoogleOAuth invoca supabase.auth.signInWithOAuth con provider google y sin tokens ni secret', async () => {
    const mock = createMockSupabaseClient();
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(mock.client as never);

    await signInWithGoogleOAuth('https://vina-2.onrender.com');

    expect(mock.signInWithOAuth).toHaveBeenCalledTimes(1);
    expect(mock.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: {
        redirectTo: 'https://vina-2.onrender.com/login',
        queryParams: {
          prompt: 'select_account',
        },
      },
    });
  });

  it('3. Traduce todos los errores OAuth (cancelación, proveedor deshabilitado, usuario no aprobado, red, PKCE expirado, retorno)', () => {
    expect(
      extractOAuthCallbackError('?error=access_denied&error_description=User+denied+access', '')
    ).toContain('Cancelaste el inicio de sesión con Google');

    expect(extractOAuthCallbackError('', '#error=access_denied')).toContain(
      'Cancelaste el inicio de sesión con Google'
    );

    expect(translateSupabaseAuthError('Unsupported provider: provider is not enabled')).toContain(
      'aún no está habilitado'
    );

    expect(translateSupabaseAuthError('Error 403: access_blocked test user required')).toContain(
      'no está autorizada'
    );

    expect(translateSupabaseAuthError('Failed to fetch')).toContain(
      'No se pudo conectar con el servicio de autenticación'
    );

    expect(translateSupabaseAuthError('invalid_grant: code verifier invalid')).toContain(
      'expiró'
    );

    expect(
      extractOAuthCallbackError(
        '?error=server_error&error_description=Unable+to+exchange+external+code',
        ''
      )
    ).toContain('Ocurrió un problema durante el retorno desde Google');

    expect(hasOAuthCallbackParams('?code=abc-123', '')).toBe(true);
    expect(hasOAuthCallbackParams('', '#access_token=tok&refresh_token=ref')).toBe(true);
    expect(hasOAuthCallbackParams('', '')).toBe(false);
  });

  it('4. Usuario nuevo de Google con membresía pending queda bloqueado sin consultar permisos ni insertar duplicados', async () => {
    const user = makeSupabaseUser();
    const mock = createMockSupabaseClient({
      profileRow: {
        id: user.id,
        full_name: 'Constanza Google',
        avatar_url: 'https://lh3.googleusercontent.com/a/avatar',
        created_at: '2026-12-01T12:00:00Z',
        updated_at: '2026-12-01T12:00:00Z',
      },
      privateRow: {
        user_id: user.id,
        email: 'constanza@gmail.com',
        theme_preference: 'system',
        notification_preferences: { email_enabled: true, reminders_enabled: true },
        updated_at: '2026-12-01T12:00:00Z',
      },
      membershipRow: {
        organization_id: MAIN_ORGANIZATION_ID,
        user_id: user.id,
        status: 'pending',
        validated_at: null,
        validated_by: null,
        created_at: '2026-12-01T12:00:00Z',
      },
      // Aunque hubiera filas en mock, NO debe consultarlas si no está active
      permissionRows: [
        {
          id: 'perm-1',
          organization_id: MAIN_ORGANIZATION_ID,
          user_id: user.id,
          ministry_id: null,
          team_id: null,
          permission: 'organization_admin',
          created_at: '2026-12-01T12:00:00Z',
        },
      ],
    });
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(mock.client as never);

    const payload = await loadAuthenticatedUserState(user);

    expect(payload.membershipStatus).toBe('pending');
    expect(payload.profile.account_status).toBe('pending');
    expect(payload.permissions).toEqual([]);
    expect(isGeneralAdmin(payload.profile, payload.permissions)).toBe(false);
    expect(mock.queriedTables).not.toContain('permission_assignments');
    expect(mock.insertedTables).toHaveLength(0);
  });

  it('5. Rechaza elevación de privilegios desde user_metadata de Google y respeta estados suspended/rejected/no_membership', async () => {
    const spoofedUser = makeSupabaseUser({
      user_metadata: {
        full_name: 'Usuario Malicioso',
        role: 'organization_admin',
        is_admin: true,
        account_status: 'active',
        permissions: ['organization_admin'],
      },
    });

    for (const status of ['suspended', 'rejected'] as const) {
      const mock = createMockSupabaseClient({
        profileRow: {
          id: spoofedUser.id,
          full_name: 'Usuario Prueba',
          avatar_url: null,
          created_at: '2026-12-01T12:00:00Z',
          updated_at: '2026-12-01T12:00:00Z',
        },
        privateRow: null,
        membershipRow: {
          organization_id: MAIN_ORGANIZATION_ID,
          user_id: spoofedUser.id,
          status,
          validated_at: null,
          validated_by: null,
          created_at: '2026-12-01T12:00:00Z',
        },
      });
      vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(mock.client as never);

      const payload = await loadAuthenticatedUserState(spoofedUser);
      expect(payload.membershipStatus).toBe(status);
      expect(payload.profile.account_status).toBe(status);
      expect(payload.permissions).toEqual([]);
      expect(isGeneralAdmin(payload.profile, payload.permissions)).toBe(false);
      expect(mock.queriedTables).not.toContain('permission_assignments');
    }

    // Sin fila de membresía -> no_membership
    const noMemMock = createMockSupabaseClient({
      profileRow: {
        id: spoofedUser.id,
        full_name: 'Sin Membresía',
        avatar_url: null,
        created_at: '2026-12-01T12:00:00Z',
        updated_at: '2026-12-01T12:00:00Z',
      },
      privateRow: null,
      membershipRow: null,
    });
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(noMemMock.client as never);

    const noMemPayload = await loadAuthenticatedUserState(spoofedUser);
    expect(noMemPayload.membershipStatus).toBe('no_membership');
    expect(noMemPayload.permissions).toEqual([]);
    expect(noMemMock.queriedTables).not.toContain('permission_assignments');
  });

  it('6. Usuario existente vinculado por Google conserva user.id, estado active y permisos reales intactos', async () => {
    const existingUser = makeSupabaseUser({
      id: '11111111-1111-4111-8111-111111111111',
      app_metadata: { provider: 'email', providers: ['email', 'google'] },
    });
    const mock = createMockSupabaseClient({
      profileRow: {
        id: existingUser.id,
        full_name: 'Matías Servidor Activo',
        avatar_url: null,
        created_at: '2026-10-01T12:00:00Z',
        updated_at: '2026-10-01T12:00:00Z',
      },
      privateRow: {
        user_id: existingUser.id,
        email: 'matias@vinalosangeles.cl',
        theme_preference: 'dark',
        notification_preferences: { email_enabled: true, reminders_enabled: true },
        updated_at: '2026-10-01T12:00:00Z',
      },
      membershipRow: {
        organization_id: MAIN_ORGANIZATION_ID,
        user_id: existingUser.id,
        status: 'active',
        validated_at: '2026-10-02T12:00:00Z',
        validated_by: 'admin-1',
        created_at: '2026-10-01T12:00:00Z',
      },
      permissionRows: [
        {
          id: 'perm-leader',
          organization_id: MAIN_ORGANIZATION_ID,
          user_id: existingUser.id,
          ministry_id: 'min-adoracion',
          team_id: null,
          permission: 'ministry_leader',
          created_at: '2026-10-02T12:00:00Z',
        },
      ],
    });
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(mock.client as never);

    const payload = await loadAuthenticatedUserState(existingUser);
    expect(payload.membershipStatus).toBe('active');
    expect(payload.profile.id).toBe(existingUser.id);
    expect(payload.profile.account_status).toBe('active');
    expect(payload.profile.theme_preference).toBe('dark');
    expect(payload.permissions).toHaveLength(1);
    expect(payload.permissions[0]).toMatchObject({
      profile_id: existingUser.id,
      role: 'ministry_leader',
      ministry_id: 'min-adoracion',
    });
    expect(mock.queriedTables).toContain('permission_assignments');
  });

  it('7. Fallas de perfil o membresía bloquean el acceso sin exponer errores crudos de PostgreSQL', async () => {
    const user = makeSupabaseUser();

    const missingProfileMock = createMockSupabaseClient({
      profileRow: null,
    });
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(
      missingProfileMock.client as never
    );
    await expect(loadAuthenticatedUserState(user)).rejects.toThrow(/aún no tiene perfil creado/);

    const membershipErrMock = createMockSupabaseClient({
      profileRow: {
        id: user.id,
        full_name: 'Constanza',
        avatar_url: null,
        created_at: '2026-12-01T12:00:00Z',
        updated_at: '2026-12-01T12:00:00Z',
      },
      membershipError: { message: 'relation "organization_memberships" RLS timeout SQLSTATE 42501' },
    });
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(
      membershipErrMock.client as never
    );
    try {
      await loadAuthenticatedUserState(user);
      expect.unreachable('Debe lanzar error si falla consulta de membresía');
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      expect(message).toContain('No fue posible verificar tu membresía');
      expect(message).not.toContain('SQLSTATE');
    }
  });

  it('8. signOutSupabase cierra sesión en Supabase y traduce fallas sin filtrar mensajes internos', async () => {
    const okMock = createMockSupabaseClient();
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(okMock.client as never);
    await expect(signOutSupabase()).resolves.toBeUndefined();
    expect(okMock.signOut).toHaveBeenCalledTimes(1);

    const netErrMock = createMockSupabaseClient();
    netErrMock.signOut.mockResolvedValue({ error: { message: 'Failed to fetch' } });
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue(netErrMock.client as never);
    await expect(signOutSupabase()).rejects.toThrow(/No se pudo conectar/);
  });

  it('9. Seguridad frontend, PWA, recuperación de contraseña intacta y cero dominios o secretos fijos en src/', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const collectSourceFiles = (dir: string): string[] => {
      const results: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === 'tests') continue;
          results.push(...collectSourceFiles(fullPath));
        } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
          results.push(fullPath);
        }
      }
      return results;
    };

    const sourceFiles = collectSourceFiles(srcRoot);
    for (const filePath of sourceFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      expect(content).not.toMatch(/GOCSPX-/);
      expect(content).not.toMatch(/GOOGLE_CLIENT_SECRET/);
      expect(content).not.toContain('vina-2.onrender.com');
      expect(content).not.toMatch(/\bservice_role\b/);
    }

    const googleButtonSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/features/auth/GoogleSignInButton.tsx'),
      'utf8'
    );
    expect(googleButtonSrc).toContain('Continuar con Google');
    expect(googleButtonSrc).not.toContain('window.open');

    const forgotPasswordSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/features/auth/ForgotPasswordPage.tsx'),
      'utf8'
    );
    expect(forgotPasswordSrc).toContain('sendSupabasePasswordReset');

    const viteConfig = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf8');
    expect(viteConfig).toContain('accounts\\.google\\.com');
    expect(viteConfig).toContain('oauth2\\.googleapis\\.com');
    expect(viteConfig).toContain("handler: 'NetworkOnly'");
  });
});
