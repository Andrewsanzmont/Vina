import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return {
    ...actual,
    Navigate: ({ to, replace }: { to: string; replace?: boolean }) =>
      React.createElement('div', { 'data-navigate-to': to, 'data-replace': String(Boolean(replace)) }, `REDIRECT:${to}`),
  };
});
import {
  INSTITUTIONAL_PRIMARY_COLOR,
  MAIN_ORGANIZATION_ID,
  MAIN_ORGANIZATION_NAME,
  resolveEnvConfig,
  type EnvConfig,
  type RawEnvLike,
} from '../lib/env';
import type { MembershipCheckStatus, Profile } from '../types/domain';

const TEST_SUPABASE_URL = 'https://ejemplo-test.supabase.co';
const TEST_PUBLISHABLE_KEY = 'sb_publishable_test_key_12345';

const PROD_CURRENT_ENV: RawEnvLike = {
  VITE_APP_MODE: 'demo',
  VITE_AUTH_MODE: 'supabase',
  VITE_USERS_MODE: 'supabase',
  VITE_MINISTRIES_MODE: 'supabase',
  VITE_EVENTS_MODE: 'supabase',
  VITE_PLANNING_MODE: 'supabase',
  VITE_SERVICES_MODE: 'supabase',
  VITE_SETTINGS_MODE: 'supabase',
  VITE_NOTIFICATIONS_MODE: 'supabase',
  VITE_SUPABASE_URL: TEST_SUPABASE_URL,
  VITE_SUPABASE_PUBLISHABLE_KEY: TEST_PUBLISHABLE_KEY,
};

const PROD_FUTURE_ENV: RawEnvLike = {
  ...PROD_CURRENT_ENV,
  VITE_APP_MODE: 'supabase',
};

const DEMO_INTENTIONAL_ENV: RawEnvLike = {
  VITE_APP_MODE: 'demo',
};

const MIXED_REAL_AUTH_ENV: RawEnvLike = {
  VITE_APP_MODE: 'demo',
  VITE_AUTH_MODE: 'supabase',
  VITE_MINISTRIES_MODE: 'demo',
  VITE_EVENTS_MODE: 'demo',
  VITE_SUPABASE_URL: TEST_SUPABASE_URL,
  VITE_SUPABASE_PUBLISHABLE_KEY: TEST_PUBLISHABLE_KEY,
};

const MIXED_DEMO_AUTH_ENV: RawEnvLike = {
  VITE_APP_MODE: 'demo',
  VITE_AUTH_MODE: 'demo',
  VITE_USERS_MODE: 'supabase',
  VITE_SUPABASE_URL: TEST_SUPABASE_URL,
  VITE_SUPABASE_PUBLISHABLE_KEY: TEST_PUBLISHABLE_KEY,
};

const MIXED_APP_SUPABASE_OVERRIDE_ENV: RawEnvLike = {
  VITE_APP_MODE: 'supabase',
  VITE_EVENTS_MODE: 'demo',
  VITE_SUPABASE_URL: TEST_SUPABASE_URL,
  VITE_SUPABASE_PUBLISHABLE_KEY: TEST_PUBLISHABLE_KEY,
};

const demoRepoSpies = vi.hoisted(() => ({
  loadState: vi.fn(),
  saveState: vi.fn(),
  resetToDemoSeed: vi.fn(),
  resetToEmptyOrganization: vi.fn(),
}));

const supabaseRepoSpies = vi.hoisted(() => ({
  loadState: vi.fn(),
  saveState: vi.fn(),
  resetToDemoSeed: vi.fn(),
  resetToEmptyOrganization: vi.fn(),
}));

vi.mock('../services/repositories/demoRepository', () => ({
  demoRepository: {
    mode: 'demo',
    ...demoRepoSpies,
  },
}));

vi.mock('../services/repositories/supabase/supabaseRepository', () => ({
  supabaseRepository: {
    mode: 'supabase',
    ...supabaseRepoSpies,
  },
}));

const mockPlatformState = vi.hoisted(() => ({
  value: null as Record<string, unknown> | null,
}));

const mockSupabaseHooks = vi.hoisted(() => ({
  ministries: {
    ministries: [] as Array<Record<string, unknown>>,
    areas: [] as Array<Record<string, unknown>>,
    teams: [] as Array<Record<string, unknown>>,
    serviceRoles: [] as Array<Record<string, unknown>>,
    ministryMemberships: [] as Array<Record<string, unknown>>,
    teamMemberships: [] as Array<Record<string, unknown>>,
    userServiceRoles: [] as Array<Record<string, unknown>>,
    joinRequests: [] as Array<Record<string, unknown>>,
    permissionAssignments: [] as Array<Record<string, unknown>>,
    activeUsers: [] as Array<Record<string, unknown>>,
    profilesById: {} as Record<string, unknown>,
    isLoading: false,
    error: null as Error | null,
    isMutating: false,
    resolveJoinRequest: vi.fn(),
  },
  events: {
    events: [] as Array<Record<string, unknown>>,
    eventSeries: [] as Array<Record<string, unknown>>,
    eventMinistries: [] as Array<Record<string, unknown>>,
    publishedRevisions: [] as Array<Record<string, unknown>>,
    publishedAssignments: [] as Array<Record<string, unknown>>,
    isLoading: false,
    error: null as Error | null,
  },
  personalCalendar: {
    shifts: [] as Array<Record<string, unknown>>,
    isLoading: false,
    error: null as Error | null,
    respondSingle: vi.fn(),
    isResponding: false,
  },
  replacements: {
    bundle: {
      requests: [] as Array<Record<string, unknown>>,
      assignmentsById: {},
      leaderManageablePublishedAssignments: [],
      eventsById: {},
      requirementsById: {},
      profilesById: {},
    },
    isLoading: false,
    error: null as Error | null,
  },
  leaderOps: {
    snapshot: {
      pendingConfirmationsCount: 0,
      rejectedShiftsCount: 0,
      vacanciesCount: 0,
      pendingPlanningsCount: 0,
      pendingReplacementRequestsCount: 0,
      recentPendingReplacements: [],
    } as Record<string, unknown> | null,
    isLoading: false,
    error: null as Error | null,
  },
  bell: {
    unreadCount: 0,
    recentNotifications: [] as Array<Record<string, unknown>>,
    isLoading: false,
    isMarking: false,
    error: null as Error | null,
    markAsRead: vi.fn(),
    markAllAsRead: vi.fn(),
  },
  notifStats: {
    stats: {
      pending: 0,
      processing: 0,
      sent: 0,
      failed: 0,
      cancelled: 0,
      emails_sent: 0,
      internal_sent: 0,
    },
    isLoading: false,
    error: null as Error | null,
  },
  adminUsers: {
    users: [] as Array<Record<string, unknown>>,
    counts: {
      total: 0,
      active: 0,
      pending: 0,
      rejected: 0,
      suspended: 0,
    },
    isLoading: false,
    error: null as Error | null,
    refetch: vi.fn(),
    validateUserStatus: vi.fn(),
    isValidating: false,
  },
  settings: {
    settings: {
      availability_deadline_day: 25,
      monthly_turn_warning: 6,
      consecutive_weeks_warning: 3,
      reminder_hours: 48,
      warn_double_meeting: false,
    },
    isLoading: false,
    error: null as Error | null,
  },
}));

vi.mock('../contexts/PlatformContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../contexts/PlatformContext')>();
  return {
    ...actual,
    usePlatform: () => {
      if (mockPlatformState.value) {
        return mockPlatformState.value;
      }
      return actual.usePlatform();
    },
  };
});

vi.mock('../contexts/ThemeContext', () => ({
  useOptionalTheme: () => null,
  useTheme: () => ({
    theme: 'light',
    resolvedTheme: 'light',
    setTheme: vi.fn(),
    toggleTheme: vi.fn(),
    resetTheme: vi.fn(),
  }),
}));

vi.mock('../contexts/ToastContext', () => ({
  useToast: () => ({
    showToast: vi.fn(),
  }),
}));

vi.mock('../hooks/useSupabaseMinistries', () => ({
  useSupabaseMinistries: () => mockSupabaseHooks.ministries,
}));

vi.mock('../hooks/useSupabaseEvents', () => ({
  useSupabaseEvents: () => mockSupabaseHooks.events,
}));

vi.mock('../hooks/useSupabasePersonalCalendar', () => ({
  useSupabasePersonalCalendar: () => mockSupabaseHooks.personalCalendar,
}));

vi.mock('../hooks/useSupabaseReplacements', () => ({
  useSupabaseReplacements: () => mockSupabaseHooks.replacements,
  useSupabaseLeaderOperationalSnapshot: () => mockSupabaseHooks.leaderOps,
}));

vi.mock('../hooks/useSupabaseNotifications', () => ({
  useSupabaseNotificationBell: () => mockSupabaseHooks.bell,
  useSupabaseNotificationStats: () => mockSupabaseHooks.notifStats,
  useSupabaseAvailabilityConflictNotices: () => ({ notices: [] }),
}));

vi.mock('../hooks/useSupabaseAdminUsers', () => ({
  useSupabaseAdminUsers: () => mockSupabaseHooks.adminUsers,
}));

vi.mock('../hooks/useSupabaseSettings', () => ({
  useSupabaseOrganizationSettingsReadOnly: () => mockSupabaseHooks.settings,
}));

import { AuthLayout } from '../features/auth/AuthLayout';
import { AdminDashboardPage } from '../features/dashboard/AdminDashboardPage';
import { HomePage } from '../features/dashboard/HomePage';
import { LeaderDashboardPage } from '../features/dashboard/LeaderDashboardPage';
import { ProtectedRoute } from '../routes/RouteGuards';
import { PlatformProvider } from '../contexts/PlatformContext';

function makeTestProfile(overrides?: Partial<Profile>): Profile {
  return {
    id: '20000000-0000-4000-8000-000000000099',
    full_name: 'Prueba Real',
    email: 'prueba.real@example.com',
    account_status: 'active',
    theme_preference: 'light',
    notification_preferences: {
      in_app: true,
      email_summary: true,
      reminder_48h: true,
    },
    onboarding_completed: true,
    email_verified: true,
    created_at: '2026-12-01T12:00:00Z',
    updated_at: '2026-12-01T12:00:00Z',
    ...overrides,
  };
}

function makePlatformContextMock(
  env: EnvConfig,
  overrides?: Partial<{
    currentUser: Profile | null;
    membershipStatus: MembershipCheckStatus | null;
    currentPermissions: Array<Record<string, unknown>>;
    isAuthLoading: boolean;
    isLoading: boolean;
    loadError: Error | null;
  }>
) {
  return {
    env,
    runtimeMode: env.runtimeMode,
    isModularSupabase: env.runtimeMode === 'modular_supabase',
    isIntentionalDemo: env.runtimeMode === 'intentional_demo',
    isDemoMode: env.shouldLoadDemoRepository,
    isSupabaseAuth: env.authMode === 'supabase',
    isSupabaseUsers: env.usersMode === 'supabase',
    isSupabaseMinistries: env.ministriesMode === 'supabase',
    isSupabaseEvents: env.eventsMode === 'supabase',
    isSupabasePlanning: env.planningMode === 'supabase',
    isSupabaseServices: env.servicesMode === 'supabase',
    isSupabaseSettings: env.settingsMode === 'supabase',
    isSupabaseNotifications: env.notificationsMode === 'supabase',
    db: undefined,
    isLoading: overrides?.isLoading ?? false,
    isAuthLoading: overrides?.isAuthLoading ?? false,
    loadError: overrides?.loadError ?? null,
    authError: null,
    currentUser: overrides?.currentUser ?? null,
    currentPermissions: overrides?.currentPermissions ?? [],
    membershipStatus: overrides?.membershipStatus ?? null,
    hasSupabaseAuthSession: env.authMode === 'supabase' && Boolean(overrides?.currentUser),
    authPasswordStatus: { isGoogleOnly: false, hasPassword: true },
    isPasswordRecovery: false,
    unreadNotificationsCount: 0,
    isSaving: false,
    lastSavedAt: null,
    switchDemoPersona: vi.fn(),
    loginWithDemoEmail: vi.fn(() => ({ ok: false })),
    registerDemoAccount: vi.fn(),
    loginWithSupabase: vi.fn(),
    loginWithGoogle: vi.fn(),
    registerWithSupabase: vi.fn(),
    resendSignupConfirmation: vi.fn(),
    refreshAuthSession: vi.fn(),
    sendSupabasePasswordReset: vi.fn(),
    requestPasswordReauthentication: vi.fn(),
    updateSupabasePassword: vi.fn(),
    updateSupabaseProfile: vi.fn(),
    updateSupabasePreferences: vi.fn(),
    logout: vi.fn(),
    updateDatabase: vi.fn(async () => {
      throw new Error(
        'updateDatabase solo está disponible cuando el modo demostración local está habilitado.'
      );
    }),
    resetDemoData: vi.fn(),
    loadEmptyOrganization: vi.fn(),
  };
}

function renderWithRouter(ui: React.ReactElement, initialEntry = '/') {
  return renderToStaticMarkup(
    React.createElement(MemoryRouter, { initialEntries: [initialEntry] }, ui)
  );
}

describe('ETAPA 14.2A — Desacoplamiento seguro del modo demostración y módulos reales', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPlatformState.value = null;

    mockSupabaseHooks.ministries.ministries = [];
    mockSupabaseHooks.ministries.ministryMemberships = [];
    mockSupabaseHooks.ministries.joinRequests = [];
    mockSupabaseHooks.ministries.isLoading = false;
    mockSupabaseHooks.ministries.error = null;

    mockSupabaseHooks.events.events = [];
    mockSupabaseHooks.events.eventMinistries = [];
    mockSupabaseHooks.events.isLoading = false;
    mockSupabaseHooks.events.error = null;

    mockSupabaseHooks.personalCalendar.shifts = [];
    mockSupabaseHooks.personalCalendar.isLoading = false;
    mockSupabaseHooks.personalCalendar.error = null;

    mockSupabaseHooks.replacements.bundle.requests = [];
    mockSupabaseHooks.leaderOps.snapshot = {
      pendingConfirmationsCount: 0,
      rejectedShiftsCount: 0,
      vacanciesCount: 0,
      pendingPlanningsCount: 0,
      pendingReplacementRequestsCount: 0,
      recentPendingReplacements: [],
    };
    mockSupabaseHooks.leaderOps.isLoading = false;
    mockSupabaseHooks.leaderOps.error = null;

    mockSupabaseHooks.bell.unreadCount = 0;
    mockSupabaseHooks.bell.recentNotifications = [];
    mockSupabaseHooks.bell.isLoading = false;
    mockSupabaseHooks.bell.error = null;

    mockSupabaseHooks.adminUsers.users = [];
    mockSupabaseHooks.adminUsers.counts = {
      total: 0,
      active: 0,
      pending: 0,
      rejected: 0,
      suspended: 0,
    };
    mockSupabaseHooks.adminUsers.isLoading = false;
    mockSupabaseHooks.adminUsers.error = null;

    mockSupabaseHooks.notifStats.isLoading = false;
    mockSupabaseHooks.notifStats.error = null;
  });

  it('1. Resolución centralizada: producción actual (VITE_APP_MODE=demo + 8 módulos supabase) resuelve modular_supabase sin demo ni badge', () => {
    const env = resolveEnvConfig(PROD_CURRENT_ENV);
    expect(env.runtimeMode).toBe('modular_supabase');
    expect(env.allOperationalModulesSupabase).toBe(true);
    expect(env.shouldLoadDemoRepository).toBe(false);
    expect(env.shouldShowDemoIndicators).toBe(false);
    expect(env.isSupabaseConfigured).toBe(true);
    expect(env.configError).toBeNull();
  });

  it('2. Resolución centralizada: futura configuración (VITE_APP_MODE=supabase + 8 módulos supabase o heredados) resuelve modular_supabase', () => {
    const explicit = resolveEnvConfig(PROD_FUTURE_ENV);
    expect(explicit.runtimeMode).toBe('modular_supabase');
    expect(explicit.shouldLoadDemoRepository).toBe(false);
    expect(explicit.shouldShowDemoIndicators).toBe(false);
    expect(explicit.isSupabaseConfigured).toBe(true);
    expect(explicit.configError).toBeNull();

    const inherited = resolveEnvConfig({
      VITE_APP_MODE: 'supabase',
      VITE_SUPABASE_URL: TEST_SUPABASE_URL,
      VITE_SUPABASE_PUBLISHABLE_KEY: TEST_PUBLISHABLE_KEY,
    });
    expect(inherited.runtimeMode).toBe('modular_supabase');
    expect(inherited.allOperationalModulesSupabase).toBe(true);
    expect(inherited.shouldLoadDemoRepository).toBe(false);
    expect(inherited.shouldShowDemoIndicators).toBe(false);
  });

  it('3. Resolución centralizada: modo demostración intencional y configuraciones mixtas', () => {
    const demo = resolveEnvConfig(DEMO_INTENTIONAL_ENV);
    expect(demo.runtimeMode).toBe('intentional_demo');
    expect(demo.allOperationalModulesSupabase).toBe(false);
    expect(demo.shouldLoadDemoRepository).toBe(true);
    expect(demo.shouldShowDemoIndicators).toBe(true);
    expect(demo.isSupabaseConfigured).toBe(false);
    expect(demo.configError).toBeNull();

    const mixedRealAuth = resolveEnvConfig(MIXED_REAL_AUTH_ENV);
    expect(mixedRealAuth.runtimeMode).toBe('mixed');
    expect(mixedRealAuth.shouldLoadDemoRepository).toBe(true);
    expect(mixedRealAuth.shouldShowDemoIndicators).toBe(false);

    const mixedDemoAuth = resolveEnvConfig(MIXED_DEMO_AUTH_ENV);
    expect(mixedDemoAuth.runtimeMode).toBe('mixed');
    expect(mixedDemoAuth.shouldLoadDemoRepository).toBe(true);
    expect(mixedDemoAuth.shouldShowDemoIndicators).toBe(true);

    const mixedAppSupabase = resolveEnvConfig(MIXED_APP_SUPABASE_OVERRIDE_ENV);
    expect(mixedAppSupabase.runtimeMode).toBe('mixed');
    expect(mixedAppSupabase.shouldLoadDemoRepository).toBe(false);
    expect(mixedAppSupabase.shouldShowDemoIndicators).toBe(false);
  });

  it('4. Configuración incompleta o URL inválida reporta configError sin caer a demostración', () => {
    const missing = resolveEnvConfig({
      ...PROD_CURRENT_ENV,
      VITE_SUPABASE_URL: '',
    });
    expect(missing.runtimeMode).toBe('modular_supabase');
    expect(missing.shouldLoadDemoRepository).toBe(false);
    expect(missing.isSupabaseConfigured).toBe(false);
    expect(missing.configError).toMatch(/VITE_SUPABASE_URL/);

    const badUrl = resolveEnvConfig({
      ...PROD_FUTURE_ENV,
      VITE_SUPABASE_URL: 'ftp://invalido.local',
    });
    expect(badUrl.isSupabaseConfigured).toBe(false);
    expect(badUrl.configError).toMatch(/formato de URL/i);
  });

  it('5. AuthLayout oculta «Modo demostración» en modo real modular y en auth real mixto, y lo conserva en demo intencional', () => {
    const prodCurrent = resolveEnvConfig(PROD_CURRENT_ENV);
    mockPlatformState.value = makePlatformContextMock(prodCurrent);
    const htmlProdCurrent = renderWithRouter(
      React.createElement(AuthLayout, null, React.createElement('div', null, 'Formulario'))
    );
    expect(htmlProdCurrent).not.toContain('Modo demostración');
    expect(htmlProdCurrent).toContain('Viña Connect');
    expect(htmlProdCurrent).toContain(MAIN_ORGANIZATION_NAME);

    const prodFuture = resolveEnvConfig(PROD_FUTURE_ENV);
    mockPlatformState.value = makePlatformContextMock(prodFuture);
    const htmlProdFuture = renderWithRouter(
      React.createElement(AuthLayout, null, React.createElement('div', null, 'Formulario'))
    );
    expect(htmlProdFuture).not.toContain('Modo demostración');

    const mixedRealAuth = resolveEnvConfig(MIXED_REAL_AUTH_ENV);
    mockPlatformState.value = makePlatformContextMock(mixedRealAuth);
    const htmlMixed = renderWithRouter(
      React.createElement(AuthLayout, null, React.createElement('div', null, 'Formulario'))
    );
    expect(htmlMixed).not.toContain('Modo demostración');

    const intentionalDemo = resolveEnvConfig(DEMO_INTENTIONAL_ENV);
    mockPlatformState.value = makePlatformContextMock(intentionalDemo);
    const htmlDemo = renderWithRouter(
      React.createElement(AuthLayout, null, React.createElement('div', null, 'Formulario'))
    );
    expect(htmlDemo).toContain('Modo demostración');
  });

  it('6. PlatformProvider en modo real modular (VITE_APP_MODE=demo o supabase) jamás llama demoRepository, jamás escribe vc_demo_state_v1 ni invoca supabaseRepository', async () => {
    const originalEnv = { ...import.meta.env };
    const originalStorage = (globalThis as { localStorage?: Storage }).localStorage;
    const setItemSpy = vi.fn();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: vi.fn(() => null),
        setItem: setItemSpy,
        removeItem: vi.fn(),
        clear: vi.fn(),
        key: vi.fn(() => null),
        length: 0,
      },
    });

    try {
      for (const targetEnv of [PROD_CURRENT_ENV, PROD_FUTURE_ENV]) {
        vi.clearAllMocks();
        Object.assign(import.meta.env, targetEnv);
        const queryClient = new QueryClient();
        const html = renderToStaticMarkup(
          React.createElement(
            QueryClientProvider,
            { client: queryClient },
            React.createElement(
              PlatformProvider,
              null,
              React.createElement('span', null, `OK:${targetEnv.VITE_APP_MODE}`)
            )
          )
        );
        expect(html).toContain(`OK:${targetEnv.VITE_APP_MODE}`);
        expect(demoRepoSpies.loadState).not.toHaveBeenCalled();
        expect(demoRepoSpies.saveState).not.toHaveBeenCalled();
        expect(supabaseRepoSpies.loadState).not.toHaveBeenCalled();
        expect(supabaseRepoSpies.saveState).not.toHaveBeenCalled();
        expect(setItemSpy).not.toHaveBeenCalledWith('vc_demo_state_v1', expect.anything());
      }
      expect(INSTITUTIONAL_PRIMARY_COLOR).toBe('#DC8541');
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: originalStorage,
      });
      Object.assign(import.meta.env, originalEnv);
    }
  });

  it('7. Rutas protegidas diferencian sin sesión, pendiente, rechazado, suspendido, sin membresía y activo sin esperar db', () => {
    const env = resolveEnvConfig(PROD_CURRENT_ENV);

    const cases: Array<{
      label: string;
      user: Profile | null;
      status: MembershipCheckStatus | null;
      expected: string;
    }> = [
      { label: 'sin sesión', user: null, status: null, expected: 'REDIRECT:/login' },
      {
        label: 'sin membresía',
        user: makeTestProfile({ account_status: 'pending' }),
        status: 'no_membership',
        expected: 'REDIRECT:/no-membership',
      },
      {
        label: 'pendiente',
        user: makeTestProfile({ account_status: 'pending' }),
        status: 'pending',
        expected: 'REDIRECT:/pending-validation',
      },
      {
        label: 'rechazado',
        user: makeTestProfile({ account_status: 'rejected' }),
        status: 'rejected',
        expected: 'REDIRECT:/rejected',
      },
      {
        label: 'suspendido',
        user: makeTestProfile({ account_status: 'suspended' }),
        status: 'suspended',
        expected: 'REDIRECT:/suspended',
      },
      {
        label: 'activo',
        user: makeTestProfile({ account_status: 'active' }),
        status: 'active',
        expected: 'PROTECTED_OK',
      },
    ];

    for (const c of cases) {
      mockPlatformState.value = makePlatformContextMock(env, {
        currentUser: c.user,
        membershipStatus: c.status,
        isLoading: false,
        isAuthLoading: false,
      });
      const html = renderToStaticMarkup(
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/inicio'] },
          React.createElement(
            Routes,
            null,
            React.createElement(
              Route,
              { element: React.createElement(ProtectedRoute) },
              React.createElement(Route, {
                path: '/inicio',
                element: React.createElement('div', null, 'PROTECTED_OK'),
              })
            )
          )
        )
      );
      expect(html, `caso: ${c.label}`).toContain(c.expected);
    }
  });

  it('8. HomePage en modo real modular (db=undefined) diferencia estado vacío real y errores de conexión sin datos ficticios', () => {
    const env = resolveEnvConfig(PROD_CURRENT_ENV);
    const activeUser = makeTestProfile({ account_status: 'active' });
    mockPlatformState.value = makePlatformContextMock(env, {
      currentUser: activeUser,
      membershipStatus: 'active',
    });

    const emptyHtml = renderWithRouter(React.createElement(HomePage), '/inicio');
    expect(emptyHtml).toContain('No tienes turnos publicados próximos');
    expect(emptyHtml).toContain('No hay reuniones próximas programadas todavía.');
    expect(emptyHtml).toContain('Aún no perteneces a un ministerio.');
    expect(emptyHtml).not.toContain('Modo demostración');
    expect(emptyHtml).not.toContain('Matías Fuentes');
    expect(emptyHtml).not.toContain('Andrés Sánchez');

    mockSupabaseHooks.personalCalendar.error = new Error(
      'No se pudo conectar con Supabase para consultar tus turnos.'
    );
    mockSupabaseHooks.events.error = new Error(
      'Error real al cargar reuniones en Supabase.'
    );
    mockSupabaseHooks.ministries.error = new Error(
      'Error real de permisos al consultar ministerios.'
    );

    const errorHtml = renderWithRouter(React.createElement(HomePage), '/inicio');
    expect(errorHtml).toContain('No se pudo conectar. Revisa tu conexión e inténtalo de nuevo.');
    expect(errorHtml).toContain('Error real al cargar reuniones.');
    expect(errorHtml).not.toContain('en Supabase');
    expect(errorHtml).toContain('Error real de permisos al consultar ministerios.');
    expect(errorHtml).not.toContain('No tienes turnos publicados próximos');
    expect(errorHtml).not.toContain('Aún no perteneces a un ministerio.');
  });

  it('prioriza el turno personal y oculta estadísticas vacías en la vista de líder', () => {
    const env = resolveEnvConfig(PROD_CURRENT_ENV);
    const user = makeTestProfile({ account_status: 'active' });
    mockPlatformState.value = makePlatformContextMock(env, {
      currentUser: user, membershipStatus: 'active',
      currentPermissions: [{ id: 'lead', organization_id: MAIN_ORGANIZATION_ID,
        profile_id: user.id, role: 'general_admin', created_at: '2026-12-01T12:00:00Z' }],
    });
    mockSupabaseHooks.personalCalendar.shifts = [{
      event_name:'Reunión de Domingo', event_status:'scheduled', assignment_id:'turno',
      assignment_status:'confirmed', assignment_version:1, event_date:'2037-01-04',
      ministry_name:'Producción', role_name:'Operador Propresenter', arrival_at:'2037-01-04T11:30:00Z',
      starts_at:'2037-01-04T12:30:00Z', ends_at:'2037-01-04T14:15:00Z'
    }];
    const html = renderWithRouter(React.createElement(HomePage), '/inicio');
    expect(html).toContain('Operador Propresenter');
    expect(html).toContain('Gestión de equipos');
    expect(html.indexOf('Operador Propresenter')).toBeLessThan(html.indexOf('Gestión de equipos'));
    expect(html).not.toContain('Alertas recientes');
    expect(html).not.toContain('Turnos confirmados');
    expect(html).not.toContain('Guardado en Supabase');
  });

  it('9. LeaderDashboardPage y AdminDashboardPage en modo real modular (db=undefined) muestran vacíos y errores reales sin datos simulados', () => {
    const env = resolveEnvConfig(PROD_CURRENT_ENV);
    const adminUser = makeTestProfile({ account_status: 'active' });
    mockPlatformState.value = makePlatformContextMock(env, {
      currentUser: adminUser,
      membershipStatus: 'active',
      currentPermissions: [
        {
          id: 'perm-1',
          organization_id: MAIN_ORGANIZATION_ID,
          profile_id: adminUser.id,
          role: 'general_admin',
          created_at: '2026-12-01T12:00:00Z',
        },
      ],
    });

    const leaderEmpty = renderWithRouter(React.createElement(LeaderDashboardPage), '/lider');
    expect(leaderEmpty).toContain('No tienes ministerios asignados como líder');

    mockSupabaseHooks.ministries.error = new Error('Fallo real al cargar ministerios del líder.');
    const leaderError = renderWithRouter(React.createElement(LeaderDashboardPage), '/lider');
    expect(leaderError).toContain('Fallo real al cargar ministerios del líder.');
    expect(leaderError).not.toContain('No tienes ministerios asignados como líder');

    mockSupabaseHooks.ministries.error = null;
    mockSupabaseHooks.events.events = [];
    const adminEmpty = renderWithRouter(React.createElement(AdminDashboardPage), '/admin');
    expect(adminEmpty).toContain('No hay eventos futuros programados');
    expect(adminEmpty).toContain('No hay registros pendientes por validar.');
    expect(adminEmpty).not.toContain('Modo demostración');
    expect(adminEmpty).not.toContain('Andrés Sánchez');

    mockSupabaseHooks.ministries.error = new Error('Error real al consultar ministerios.');
    mockSupabaseHooks.leaderOps.error = new Error('Error real al consultar resumen operativo.');
    const adminError = renderWithRouter(React.createElement(AdminDashboardPage), '/admin');
    expect(adminError).toContain('Error real al consultar ministerios.');
    expect(adminError).toContain('Error real al consultar resumen operativo.');
  });
});
