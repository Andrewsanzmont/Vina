import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  INSTITUTIONAL_PRIMARY_COLOR,
  getEnvConfig,
  type EnvConfig,
  type PlatformRuntimeMode,
} from '../lib/env';
import { getSupabaseClient } from '../lib/supabaseClient';
import { createUuid } from '../lib/uuid';
import { demoRepository } from '../services/repositories/demoRepository';
import type { User } from '@supabase/supabase-js';
import {
  getUserPasswordAuthStatus,
  loadAuthenticatedUserState,
  requestPasswordReauthentication,
  resendSignupConfirmation,
  sendSupabasePasswordReset,
  signInWithGoogleOAuth,
  signInWithSupabasePassword,
  signOutSupabase,
  signUpWithSupabase,
  translateSupabaseAuthError,
  updateOwnSupabasePrivatePreferences,
  updateOwnSupabaseProfile,
  updateSupabasePassword,
  type SupabaseAuthSessionPayload,
  type UserPasswordAuthStatus,
} from '../services/supabase/supabaseAuthService';
import type {
  AppDatabaseState,
  MembershipCheckStatus,
  NotificationPreferences,
  PermissionAssignment,
  Profile,
  ThemePreference,
  UUID,
} from '../types/domain';
import { DEMO_IDS } from '../services/mock/seedData';

const SESSION_PROFILE_KEY = 'vc_demo_active_profile_id';

interface PlatformContextValue {
  env: EnvConfig;
  runtimeMode: PlatformRuntimeMode;
  isModularSupabase: boolean;
  isIntentionalDemo: boolean;
  isDemoMode: boolean;
  isSupabaseAuth: boolean;
  isSupabaseUsers: boolean;
  isSupabaseMinistries: boolean;
  isSupabaseEvents: boolean;
  isSupabasePlanning: boolean;
  isSupabaseServices: boolean;
  isSupabaseSettings: boolean;
  isSupabaseNotifications: boolean;
  db: AppDatabaseState | undefined;
  isLoading: boolean;
  isAuthLoading: boolean;
  loadError: Error | null;
  authError: string | null;
  currentUser: Profile | null;
  currentPermissions: PermissionAssignment[];
  membershipStatus: MembershipCheckStatus | null;
  hasSupabaseAuthSession: boolean;
  authPasswordStatus: UserPasswordAuthStatus;
  isPasswordRecovery: boolean;
  unreadNotificationsCount: number;
  isSaving: boolean;
  lastSavedAt: string | null;
  switchDemoPersona: (profileId: UUID) => void;
  loginWithDemoEmail: (email: string) => { ok: boolean; error?: string };
  registerDemoAccount: (input: { fullName: string; email: string }) => Promise<Profile>;
  loginWithSupabase: (input: {
    email: string;
    password: string;
  }) => Promise<SupabaseAuthSessionPayload>;
  loginWithGoogle: () => Promise<void>;
  registerWithSupabase: (input: {
    fullName: string;
    email: string;
    password: string;
  }) => Promise<{ needsEmailConfirmation: boolean }>;
  resendSignupConfirmation: (email: string) => Promise<void>;
  refreshAuthSession: () => Promise<SupabaseAuthSessionPayload | null>;
  sendSupabasePasswordReset: (email: string) => Promise<void>;
  requestPasswordReauthentication: () => Promise<void>;
  updateSupabasePassword: (newPassword: string, nonce?: string) => Promise<void>;
  updateSupabaseProfile: (input: { fullName: string; avatarUrl: string }) => Promise<void>;
  updateSupabasePreferences: (input: {
    themePreference?: ThemePreference;
    notificationPreferences?: Partial<NotificationPreferences>;
  }) => Promise<void>;
  logout: () => Promise<void>;
  updateDatabase: (updater: (prev: AppDatabaseState) => AppDatabaseState) => Promise<AppDatabaseState>;
  resetDemoData: () => Promise<void>;
  loadEmptyOrganization: () => Promise<void>;
}

const PlatformContext = createContext<PlatformContextValue | null>(null);

export const PlatformProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const env = useMemo(() => getEnvConfig(), []);
  const runtimeMode = env.runtimeMode;
  const isModularSupabase = runtimeMode === 'modular_supabase';
  const isIntentionalDemo = runtimeMode === 'intentional_demo';
  const isDemoMode = env.shouldLoadDemoRepository;
  const isSupabaseAuth = env.authMode === 'supabase';
  const isSupabaseUsers = env.usersMode === 'supabase';
  const isSupabaseMinistries = env.ministriesMode === 'supabase';
  const isSupabaseEvents = env.eventsMode === 'supabase';
  const isSupabasePlanning = env.planningMode === 'supabase';
  const isSupabaseServices = env.servicesMode === 'supabase';
  const isSupabaseSettings = env.settingsMode === 'supabase';
  const isSupabaseNotifications = env.notificationsMode === 'supabase';
  const queryClient = useQueryClient();

  const [sessionProfileId, setSessionProfileId] = useState<UUID | null>(() => {
    if (isSupabaseAuth || !env.shouldLoadDemoRepository) return null;
    try {
      return localStorage.getItem(SESSION_PROFILE_KEY) ?? DEMO_IDS.USER_MATIAS;
    } catch {
      return DEMO_IDS.USER_MATIAS;
    }
  });
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);

  // Estado real de autenticación Supabase (nunca mezclado con permisos ficticios)
  const [supabaseAuthUser, setSupabaseAuthUser] = useState<User | null>(null);
  const [supabaseSessionPayload, setSupabaseSessionPayload] =
    useState<SupabaseAuthSessionPayload | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(
    isSupabaseAuth && env.isSupabaseConfigured
  );
  const [authError, setAuthError] = useState<string | null>(null);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(false);
  const authRequestSeqRef = useRef(0);
  const themePrefSeqRef = useRef(0);
  const notifPrefSeqRef = useRef(0);

  const syncSupabaseUser = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!isSupabaseAuth || !env.isSupabaseConfigured) return null;
      const silent = options?.silent ?? false;
      const reqId = ++authRequestSeqRef.current;
      if (!silent) {
        setIsAuthLoading(true);
      }
      setAuthError(null);
      try {
        const client = getSupabaseClient();
        const {
          data: { session },
          error,
        } = await client.auth.getSession();

        if (reqId !== authRequestSeqRef.current) return null;

        if (error) {
          const friendlyMsg = translateSupabaseAuthError(error.message);
          if (!silent) {
            setSupabaseAuthUser(null);
            setSupabaseSessionPayload(null);
            setAuthError(friendlyMsg);
            return null;
          }
          throw new Error(friendlyMsg);
        }

        if (!session?.user) {
          setSupabaseAuthUser(null);
          setSupabaseSessionPayload(null);
          return null;
        }

        setSupabaseAuthUser(session.user);
        const payload = await loadAuthenticatedUserState(session.user);
        if (reqId !== authRequestSeqRef.current) return null;

        setSupabaseSessionPayload(payload);
        return payload;
      } catch (err) {
        if (reqId !== authRequestSeqRef.current) return null;
        if (silent) {
          throw err;
        }
        setSupabaseSessionPayload(null);
        setAuthError(
          err instanceof Error
            ? translateSupabaseAuthError(err.message)
            : 'Error al restaurar la sesión de autenticación.'
        );
        return null;
      } finally {
        if (!silent && reqId === authRequestSeqRef.current) {
          setIsAuthLoading(false);
        }
      }
    },
    [env.isSupabaseConfigured, isSupabaseAuth]
  );

  const refreshAuthSession = useCallback(
    () => syncSupabaseUser({ silent: true }),
    [syncSupabaseUser]
  );

  useEffect(() => {
    if (!isSupabaseAuth || !env.isSupabaseConfigured) {
      setIsAuthLoading(false);
      return;
    }

    let mounted = true;
    void syncSupabaseUser();

    const client = getSupabaseClient();
    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      }
      if (event === 'SIGNED_OUT' || !session?.user) {
        authRequestSeqRef.current += 1;
        setSupabaseAuthUser(null);
        setSupabaseSessionPayload(null);
        setAuthError(null);
        setIsPasswordRecovery(false);
        setIsAuthLoading(false);
        return;
      }
      if (
        event === 'SIGNED_IN' ||
        event === 'TOKEN_REFRESHED' ||
        event === 'USER_UPDATED' ||
        event === 'PASSWORD_RECOVERY'
      ) {
        setSupabaseAuthUser(session.user);
        // Diferir consulta async fuera del callback síncrono de onAuthStateChange
        setTimeout(() => {
          if (mounted) {
            void syncSupabaseUser();
          }
        }, 0);
      }
    });

    const handlePageShow = (pageEvent: PageTransitionEvent) => {
      if (pageEvent.persisted && mounted) {
        void syncSupabaseUser();
      }
    };
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      mounted = false;
      window.removeEventListener('pageshow', handlePageShow);
      subscription.unsubscribe();
    };
  }, [env.isSupabaseConfigured, isSupabaseAuth, syncSupabaseUser]);

  // Solo se carga el estado local demoRepository cuando la resolución centralizada lo autoriza
  // (intentional_demo o mixed con VITE_APP_MODE=demo). Nunca se invoca supabaseRepository.loadState()
  // ni se escribe vc_demo_state_v1 cuando los módulos reales de Supabase están activos.
  const {
    data: db,
    isLoading: isDemoStateLoading,
    error: demoLoadError,
  } = useQuery<AppDatabaseState, Error>({
    queryKey: ['platform-state', env.mode],
    queryFn: () => demoRepository.loadState(),
    enabled: env.shouldLoadDemoRepository,
    retry: false,
  });

  const isLoading = env.shouldLoadDemoRepository ? isDemoStateLoading : false;
  const loadError = env.shouldLoadDemoRepository ? demoLoadError ?? null : null;

  // Aplicar color primario institucional al documento sin depender de semillas demo en modo real
  useEffect(() => {
    const primaryColor = env.shouldLoadDemoRepository
      ? db?.organization.settings.primary_color ?? INSTITUTIONAL_PRIMARY_COLOR
      : INSTITUTIONAL_PRIMARY_COLOR;
    document.documentElement.style.setProperty('--vc-primary', primaryColor);
  }, [db?.organization.settings.primary_color, env.shouldLoadDemoRepository]);

  const mutation = useMutation({
    mutationFn: async (next: AppDatabaseState) => {
      if (!env.shouldLoadDemoRepository) {
        throw new Error(
          'updateDatabase solo está disponible cuando el modo demostración local está habilitado.'
        );
      }
      return demoRepository.saveState(next);
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(['platform-state', env.mode], saved);
      setLastSavedAt(new Date().toISOString());
    },
  });

  const updateDatabase = useCallback(
    async (updater: (prev: AppDatabaseState) => AppDatabaseState) => {
      if (!env.shouldLoadDemoRepository) {
        throw new Error(
          'updateDatabase solo está disponible cuando el modo demostración local está habilitado.'
        );
      }
      const current =
        queryClient.getQueryData<AppDatabaseState>(['platform-state', env.mode]) ?? db;
      if (!current) {
        throw new Error('Los datos de la plataforma aún no están cargados.');
      }
      const next = updater(current);
      return mutation.mutateAsync(next);
    },
    [db, env.mode, env.shouldLoadDemoRepository, mutation, queryClient]
  );

  const currentUser = useMemo(() => {
    if (isSupabaseAuth) {
      return supabaseSessionPayload?.profile ?? null;
    }
    if (!db || !sessionProfileId) return null;
    return db.profiles.find((p) => p.id === sessionProfileId) ?? null;
  }, [db, isSupabaseAuth, sessionProfileId, supabaseSessionPayload]);

  const currentPermissions = useMemo(() => {
    if (isSupabaseAuth) {
      return supabaseSessionPayload?.permissions ?? [];
    }
    return db?.permissionAssignments ?? [];
  }, [db?.permissionAssignments, isSupabaseAuth, supabaseSessionPayload]);

  const membershipStatus: MembershipCheckStatus | null = useMemo(() => {
    if (isSupabaseAuth) {
      return supabaseSessionPayload?.membershipStatus ?? null;
    }
    return currentUser ? currentUser.account_status : null;
  }, [currentUser, isSupabaseAuth, supabaseSessionPayload]);

  const hasSupabaseAuthSession = isSupabaseAuth && supabaseAuthUser !== null;

  const authPasswordStatus = useMemo(
    () => getUserPasswordAuthStatus(supabaseAuthUser),
    [supabaseAuthUser]
  );

  const unreadNotificationsCount = useMemo(() => {
    if (isSupabaseAuth) return 0;
    if (!db || !currentUser) return 0;
    return db.notifications.filter(
      (n) => n.recipient_profile_id === currentUser.id && !n.read_at
    ).length;
  }, [db, currentUser, isSupabaseAuth]);

  const switchDemoPersona = useCallback(
    (profileId: UUID) => {
      if (isSupabaseAuth || !isDemoMode) return;
      setSessionProfileId(profileId);
      try {
        localStorage.setItem(SESSION_PROFILE_KEY, profileId);
      } catch {
        // ignore
      }
    },
    [isDemoMode, isSupabaseAuth]
  );

  const loginWithDemoEmail = useCallback(
    (email: string): { ok: boolean; error?: string } => {
      if (isSupabaseAuth || !isDemoMode) {
        return {
          ok: false,
          error: 'El inicio de sesión de demostración está deshabilitado cuando VITE_AUTH_MODE=supabase.',
        };
      }
      if (!db) return { ok: false, error: 'Cargando datos...' };
      const normalized = email.trim().toLowerCase();
      const found = db.profiles.find((p) => p.email.toLowerCase() === normalized);
      if (!found) {
        return {
          ok: false,
          error:
            'No encontramos un perfil con ese correo en los datos de demostración. Usa el selector de perfiles o regístrate.',
        };
      }
      switchDemoPersona(found.id);
      return { ok: true };
    },
    [db, isDemoMode, isSupabaseAuth, switchDemoPersona]
  );

  const registerDemoAccount = useCallback(
    async (input: { fullName: string; email: string }): Promise<Profile> => {
      if (isSupabaseAuth || !isDemoMode) {
        throw new Error('El registro debe realizarse mediante Supabase Auth.');
      }
      const nowIso = new Date().toISOString();
      const newProfile: Profile = {
        id: createUuid(),
        full_name: input.fullName.trim(),
        email: input.email.trim().toLowerCase(),
        account_status: 'pending',
        theme_preference: 'light',
        notification_preferences: {
          in_app: true,
          email_summary: true,
          reminder_48h: true,
        },
        onboarding_completed: false,
        email_verified: false,
        created_at: nowIso,
        updated_at: nowIso,
      };

      await updateDatabase((prev) => ({
        ...prev,
        profiles: [newProfile, ...prev.profiles],
        organizationMemberships: [
          {
            id: createUuid(),
            organization_id: prev.organization.id,
            profile_id: newProfile.id,
            status: 'pending',
            created_at: nowIso,
            updated_at: nowIso,
          },
          ...prev.organizationMemberships,
        ],
        permissionAssignments: [
          ...prev.permissionAssignments,
          {
            id: createUuid(),
            organization_id: prev.organization.id,
            profile_id: newProfile.id,
            role: 'server',
            created_at: nowIso,
          },
        ],
      }));

      switchDemoPersona(newProfile.id);
      return newProfile;
    },
    [isDemoMode, isSupabaseAuth, switchDemoPersona, updateDatabase]
  );

  const loginWithSupabase = useCallback(
    async (input: { email: string; password: string }) => {
      setAuthError(null);
      const payload = await signInWithSupabasePassword(input);
      setSupabaseAuthUser(payload.user);
      setSupabaseSessionPayload(payload);
      setIsPasswordRecovery(false);
      return payload;
    },
    []
  );

  const loginWithGoogle = useCallback(async () => {
    if (!isSupabaseAuth || !env.isSupabaseConfigured) {
      throw new Error(
        'El inicio de sesión con Google requiere Supabase Auth habilitado y configurado.'
      );
    }
    setAuthError(null);
    await signInWithGoogleOAuth();
  }, [env.isSupabaseConfigured, isSupabaseAuth]);

  const registerWithSupabase = useCallback(
    async (input: { fullName: string; email: string; password: string }) => {
      return signUpWithSupabase(input);
    },
    []
  );

  const handleResendSignupConfirmation = useCallback(async (email: string) => {
    await resendSignupConfirmation(email);
  }, []);

  const handleRequestPasswordReauthentication = useCallback(async () => {
    await requestPasswordReauthentication();
  }, []);

  const updateSupabaseProfile = useCallback(
    async (input: { fullName: string; avatarUrl: string }) => {
      if (!supabaseSessionPayload) {
        throw new Error('No hay una sesión autenticada activa.');
      }
      const updated = await updateOwnSupabaseProfile({
        userId: supabaseSessionPayload.profile.id,
        fullName: input.fullName,
        avatarUrl: input.avatarUrl,
      });
      setSupabaseSessionPayload((prev) =>
        prev
          ? {
              ...prev,
              profile: {
                ...prev.profile,
                full_name: updated.full_name,
                avatar_url: updated.avatar_url ?? undefined,
                updated_at: updated.updated_at,
              },
            }
          : prev
      );
      setLastSavedAt(updated.updated_at);
    },
    [supabaseSessionPayload]
  );

  const updateSupabasePreferences = useCallback(
    async (input: {
      themePreference?: ThemePreference;
      notificationPreferences?: Partial<NotificationPreferences>;
    }) => {
      if (!supabaseSessionPayload) {
        throw new Error('No hay una sesión autenticada activa.');
      }
      const themeReqId =
        input.themePreference !== undefined ? ++themePrefSeqRef.current : null;
      const notifReqId =
        input.notificationPreferences !== undefined ? ++notifPrefSeqRef.current : null;

      const res = await updateOwnSupabasePrivatePreferences({
        userId: supabaseSessionPayload.profile.id,
        themePreference: input.themePreference,
        notificationPreferences: input.notificationPreferences,
      });

      const applyTheme =
        themeReqId !== null &&
        themeReqId === themePrefSeqRef.current &&
        res.themePreference !== undefined;
      const applyNotif =
        notifReqId !== null &&
        notifReqId === notifPrefSeqRef.current &&
        res.notificationPreferences !== undefined;

      if (!applyTheme && !applyNotif) {
        return;
      }

      setSupabaseSessionPayload((prev) =>
        prev
          ? {
              ...prev,
              profile: {
                ...prev.profile,
                theme_preference: applyTheme
                  ? (res.themePreference as ThemePreference)
                  : prev.profile.theme_preference,
                notification_preferences: applyNotif
                  ? (res.notificationPreferences as NotificationPreferences)
                  : prev.profile.notification_preferences,
              },
            }
          : prev
      );
      setLastSavedAt(new Date().toISOString());
    },
    [supabaseSessionPayload]
  );

  const handleUpdateSupabasePassword = useCallback(
    async (newPassword: string, nonce?: string) => {
      await updateSupabasePassword(newPassword, nonce);
      setIsPasswordRecovery(false);
      try {
        const { data } = await getSupabaseClient().auth.getSession();
        if (data.session?.user) {
          setSupabaseAuthUser(data.session.user);
        }
      } catch {
        // ignore best-effort refresh
      }
    },
    []
  );

  const logout = useCallback(async () => {
    authRequestSeqRef.current += 1;
    const clearSupabaseCaches = () => {
      void queryClient.cancelQueries({
        predicate: (query) => String(query.queryKey[0] ?? '').startsWith('supabase-'),
      });
      queryClient.removeQueries({
        predicate: (query) => String(query.queryKey[0] ?? '').startsWith('supabase-'),
      });
      setLastSavedAt(null);
    };
    if (isSupabaseAuth) {
      await signOutSupabase();
      clearSupabaseCaches();
      setSupabaseAuthUser(null);
      setSupabaseSessionPayload(null);
      setAuthError(null);
      setIsPasswordRecovery(false);
      setIsAuthLoading(false);
      return;
    }
    clearSupabaseCaches();
    setSessionProfileId(null);
    try {
      localStorage.removeItem(SESSION_PROFILE_KEY);
    } catch {
      // ignore
    }
  }, [isSupabaseAuth, queryClient]);

  const resetDemoData = useCallback(async () => {
    if (!env.shouldLoadDemoRepository) return;
    const fresh = await demoRepository.resetToDemoSeed();
    queryClient.setQueryData(['platform-state', env.mode], fresh);
    if (!isSupabaseAuth) {
      switchDemoPersona(DEMO_IDS.USER_MATIAS);
    }
  }, [env.mode, env.shouldLoadDemoRepository, isSupabaseAuth, queryClient, switchDemoPersona]);

  const loadEmptyOrganization = useCallback(async () => {
    if (!env.shouldLoadDemoRepository) return;
    const empty = await demoRepository.resetToEmptyOrganization();
    queryClient.setQueryData(['platform-state', env.mode], empty);
    if (!isSupabaseAuth) {
      switchDemoPersona(DEMO_IDS.USER_ADMIN);
    }
  }, [env.mode, env.shouldLoadDemoRepository, isSupabaseAuth, queryClient, switchDemoPersona]);

  return (
    <PlatformContext.Provider
      value={{
        env,
        runtimeMode,
        isModularSupabase,
        isIntentionalDemo,
        isDemoMode,
        isSupabaseAuth,
        isSupabaseUsers,
        isSupabaseMinistries,
        isSupabaseEvents,
        isSupabasePlanning,
        isSupabaseServices,
        isSupabaseSettings,
        isSupabaseNotifications,
        db,
        isLoading,
        isAuthLoading,
        loadError,
        authError,
        currentUser,
        currentPermissions,
        membershipStatus,
        hasSupabaseAuthSession,
        authPasswordStatus,
        isPasswordRecovery,
        unreadNotificationsCount,
        isSaving: mutation.isPending,
        lastSavedAt,
        switchDemoPersona,
        loginWithDemoEmail,
        registerDemoAccount,
        loginWithSupabase,
        loginWithGoogle,
        registerWithSupabase,
        resendSignupConfirmation: handleResendSignupConfirmation,
        refreshAuthSession,
        sendSupabasePasswordReset,
        requestPasswordReauthentication: handleRequestPasswordReauthentication,
        updateSupabasePassword: handleUpdateSupabasePassword,
        updateSupabaseProfile,
        updateSupabasePreferences,
        logout,
        updateDatabase,
        resetDemoData,
        loadEmptyOrganization,
      }}
    >
      {children}
    </PlatformContext.Provider>
  );
};

export function usePlatform(): PlatformContextValue {
  const ctx = useContext(PlatformContext);
  if (!ctx) throw new Error('usePlatform debe usarse dentro de PlatformProvider');
  return ctx;
}
