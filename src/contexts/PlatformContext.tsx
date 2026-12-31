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
import {
  DEMO_ACTIVE_PROFILE_STORAGE_KEY,
  cleanupQueryClientCaches,
  executeSessionCleanup,
  purgeHistoricalDemoStorage,
  type SessionCleanupReason,
} from '../lib/sessionCleanup';
import {
  attachSessionRevalidationListeners,
  classifyRevalidationError,
  computePermissionChangeImpact,
  createSessionRevalidationController,
  type SessionRevalidationController,
} from '../lib/sessionRevalidation';
import { createUuid } from '../lib/uuid';
import { demoRepository } from '../services/repositories/demoRepository';
import { useOptionalTheme } from './ThemeContext';
import type { User } from '@supabase/supabase-js';
import {
  getUserPasswordAuthStatus,
  loadAuthenticatedUserState,
  performSupabaseSignOut,
  requestPasswordReauthentication,
  resendSignupConfirmation,
  sendSupabasePasswordReset,
  signInWithGoogleOAuth,
  signInWithSupabasePassword,
  signUpWithSupabase,
  translateSupabaseAuthError,
  updateOwnSupabasePrivatePreferences,
  updateOwnSupabaseProfile,
  updateSupabasePassword,
  type SignOutScope,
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

const SESSION_PROFILE_KEY = DEMO_ACTIVE_PROFILE_STORAGE_KEY;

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
  logout: (options?: { scope?: SignOutScope }) => Promise<void>;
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
  const optionalTheme = useOptionalTheme();
  const resetThemeRef = useRef<(() => void) | undefined>(optionalTheme?.resetTheme);
  resetThemeRef.current = optionalTheme?.resetTheme;

  const [sessionProfileId, setSessionProfileId] = useState<UUID | null>(() => {
    if (isSupabaseAuth || !env.shouldLoadDemoRepository) return null;
    try {
      return localStorage.getItem(SESSION_PROFILE_KEY) ?? DEMO_IDS.USER_MATIAS;
    } catch {
      return DEMO_IDS.USER_MATIAS;
    }
  });
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);

  // Limpiar únicamente claves históricas demo al iniciar en modo modular_supabase
  useEffect(() => {
    if (runtimeMode === 'modular_supabase') {
      purgeHistoricalDemoStorage(runtimeMode);
    }
  }, [runtimeMode]);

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
  const sessionEpochRef = useRef(0);
  const themePrefSeqRef = useRef(0);
  const notifPrefSeqRef = useRef(0);
  const supabaseAuthUserRef = useRef<User | null>(null);
  const supabaseSessionPayloadRef = useRef<SupabaseAuthSessionPayload | null>(null);
  const pendingAuthTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const revalidationControllerRef =
    useRef<SessionRevalidationController<SupabaseAuthSessionPayload> | null>(null);

  const commitSupabaseAuthUser = useCallback((user: User | null) => {
    supabaseAuthUserRef.current = user;
    setSupabaseAuthUser(user);
  }, []);

  const commitSupabaseSessionPayload = useCallback(
    (
      next:
        | SupabaseAuthSessionPayload
        | null
        | ((prev: SupabaseAuthSessionPayload | null) => SupabaseAuthSessionPayload | null)
    ) => {
      setSupabaseSessionPayload((prev) => {
        const resolved = typeof next === 'function' ? next(prev) : next;
        supabaseSessionPayloadRef.current = resolved;
        return resolved;
      });
    },
    []
  );

  const applyPermissionCaches = useCallback(
    (
      prev: SupabaseAuthSessionPayload | null,
      next: SupabaseAuthSessionPayload | null
    ) => {
      const impact = computePermissionChangeImpact(prev, next);
      if (impact.cachePrefixesToRemove.length > 0) {
        cleanupQueryClientCaches(queryClient, {
          includeDemoState:
            runtimeMode === 'modular_supabase' && impact.cachePrefixesToRemove.includes('*'),
          prefixesToRemove: impact.cachePrefixesToRemove,
          clearMutations: impact.cachePrefixesToRemove.includes('*'),
        });
      }
      if (impact.cachePrefixesToInvalidate.length > 0) {
        const invalidateSet = new Set(impact.cachePrefixesToInvalidate);
        void queryClient.invalidateQueries({
          predicate: (query) => invalidateSet.has(String(query.queryKey[0] ?? '')),
        });
      }
    },
    [queryClient, runtimeMode]
  );

  const clearSignedOutState = useCallback(
    (
      errorMessage: string | null = null,
      options?: {
        reason?: SessionCleanupReason;
        bumpAuthSeq?: boolean;
        keepLoading?: boolean;
      }
    ) => {
      const reason = options?.reason ?? 'signed_out';
      sessionEpochRef.current += 1;
      if (options?.bumpAuthSeq !== false) {
        authRequestSeqRef.current += 1;
      }
      executeSessionCleanup({
        reason,
        runtimeMode,
        isSupabaseAuth,
        queryClient,
        resetRevalidation: () => revalidationControllerRef.current?.reset(),
        clearLastSavedAt: () => setLastSavedAt(null),
        resetTheme: () => resetThemeRef.current?.(),
        clearSessionState: () => {
          commitSupabaseAuthUser(null);
          commitSupabaseSessionPayload(null);
          setAuthError(errorMessage);
          setIsPasswordRecovery(false);
          if (!options?.keepLoading) {
            setIsAuthLoading(false);
          }
        },
      });
    },
    [
      commitSupabaseAuthUser,
      commitSupabaseSessionPayload,
      isSupabaseAuth,
      queryClient,
      runtimeMode,
    ]
  );

  const syncSupabaseUser = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!isSupabaseAuth || !env.isSupabaseConfigured) return null;
      const hadExistingPayload = supabaseSessionPayloadRef.current !== null;
      const silent = options?.silent ?? false;
      const shouldBlock = !silent && !hadExistingPayload;
      const reqId = ++authRequestSeqRef.current;
      const startThemeSeq = themePrefSeqRef.current;
      const startNotifSeq = notifPrefSeqRef.current;

      if (shouldBlock) {
        setIsAuthLoading(true);
      }
      if (!silent) {
        setAuthError(null);
      }

      try {
        const client = getSupabaseClient();
        const {
          data: { session },
          error,
        } = await client.auth.getSession();

        if (reqId !== authRequestSeqRef.current) return null;

        if (error) {
          const kind = classifyRevalidationError(error);
          const friendlyMsg = translateSupabaseAuthError(error.message);
          if (kind === 'session_invalid') {
            clearSignedOutState('Tu sesión expiró o fue revocada. Inicia sesión nuevamente.', {
              reason: 'session_invalid',
            });
            if (silent) {
              throw new Error('Tu sesión expiró o fue revocada. Inicia sesión nuevamente.');
            }
            return null;
          }
          if (silent && hadExistingPayload) {
            // Error transitorio o pérdida temporal de red: no cerrar sesión válida
            throw new Error(friendlyMsg);
          }
          if (!silent) {
            clearSignedOutState(friendlyMsg, { reason: 'session_invalid' });
            return null;
          }
          throw new Error(friendlyMsg);
        }

        if (!session?.user) {
          clearSignedOutState(null, { reason: 'signed_out' });
          return null;
        }

        const prevPayload = supabaseSessionPayloadRef.current;
        const userChanged = prevPayload !== null && prevPayload.profile.id !== session.user.id;
        if (userChanged) {
          setIsAuthLoading(true);
          clearSignedOutState(null, {
            reason: 'user_switch',
            bumpAuthSeq: false,
            keepLoading: true,
          });
        }

        commitSupabaseAuthUser(session.user);
        const payload = await loadAuthenticatedUserState(session.user);
        if (reqId !== authRequestSeqRef.current) return null;

        const currentPrev = supabaseSessionPayloadRef.current;
        let finalPayload = payload;
        if (currentPrev && currentPrev.profile.id === payload.profile.id) {
          const keepLocalTheme = themePrefSeqRef.current !== startThemeSeq;
          const keepLocalNotif = notifPrefSeqRef.current !== startNotifSeq;
          if (keepLocalTheme || keepLocalNotif) {
            finalPayload = {
              ...payload,
              profile: {
                ...payload.profile,
                theme_preference: keepLocalTheme
                  ? currentPrev.profile.theme_preference
                  : payload.profile.theme_preference,
                notification_preferences: keepLocalNotif
                  ? currentPrev.profile.notification_preferences
                  : payload.profile.notification_preferences,
              },
            };
          }
        }

        applyPermissionCaches(currentPrev, finalPayload);
        commitSupabaseSessionPayload(finalPayload);
        revalidationControllerRef.current?.markSynced();
        setAuthError(null);
        return finalPayload;
      } catch (err) {
        if (reqId !== authRequestSeqRef.current) return null;
        const kind = classifyRevalidationError(err);
        if (kind === 'session_invalid') {
          clearSignedOutState('Tu sesión expiró o fue revocada. Inicia sesión nuevamente.', {
            reason: 'session_invalid',
          });
          if (silent) {
            throw err;
          }
          return null;
        }
        if (silent && supabaseSessionPayloadRef.current !== null) {
          // Mantener sesión actual sin otorgar nuevos permisos ni mostrar pantalla blanca
          throw err;
        }
        if (silent) {
          throw err;
        }
        commitSupabaseSessionPayload(null);
        setAuthError(
          err instanceof Error
            ? translateSupabaseAuthError(err.message)
            : 'Error al restaurar la sesión de autenticación.'
        );
        return null;
      } finally {
        // Garantiza que isAuthLoading nunca quede bloqueado aunque una solicitud silenciosa
        // haya reemplazado a una solicitud bloqueante.
        if (reqId === authRequestSeqRef.current) {
          setIsAuthLoading(false);
        }
      }
    },
    [
      applyPermissionCaches,
      clearSignedOutState,
      commitSupabaseAuthUser,
      commitSupabaseSessionPayload,
      env.isSupabaseConfigured,
      isSupabaseAuth,
    ]
  );

  const refreshAuthSession = useCallback(async () => {
    const controller = revalidationControllerRef.current;
    if (controller) {
      return controller.trigger('manual');
    }
    return syncSupabaseUser({ silent: true });
  }, [syncSupabaseUser]);

  useEffect(() => {
    if (!isSupabaseAuth || !env.isSupabaseConfigured) {
      setIsAuthLoading(false);
      return;
    }

    let mounted = true;
    const controller = createSessionRevalidationController<SupabaseAuthSessionPayload>({
      hasActiveSession: () =>
        mounted &&
        (supabaseAuthUserRef.current !== null || supabaseSessionPayloadRef.current !== null),
      runCheck: () => syncSupabaseUser({ silent: true }),
    });
    revalidationControllerRef.current = controller;

    void syncSupabaseUser();

    const scheduleAuthSync = (silent: boolean) => {
      const timerId = setTimeout(() => {
        pendingAuthTimersRef.current.delete(timerId);
        if (!mounted) return;
        if (silent) {
          void controller.trigger('auth_event').catch(() => {
            // Error transitorio durante revalidación silenciosa; no cerrar sesión válida
          });
        } else {
          void syncSupabaseUser();
        }
      }, 0);
      pendingAuthTimersRef.current.add(timerId);
    };

    const client = getSupabaseClient();
    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      }
      if (event === 'SIGNED_OUT' || !session?.user) {
        clearSignedOutState(null, { reason: 'signed_out' });
        return;
      }
      if (
        event === 'SIGNED_IN' ||
        event === 'TOKEN_REFRESHED' ||
        event === 'USER_UPDATED' ||
        event === 'PASSWORD_RECOVERY'
      ) {
        const sameUserLoaded =
          supabaseSessionPayloadRef.current !== null &&
          supabaseSessionPayloadRef.current.profile.id === session.user.id;
        commitSupabaseAuthUser(session.user);
        // Diferir consulta async fuera del callback síncrono de onAuthStateChange.
        // Si ya tenemos el mismo usuario cargado, revalidar silenciosamente para evitar parpadeos
        // y pérdida de formularios abiertos.
        scheduleAuthSync(sameUserLoaded);
      }
    });

    const cleanupLifecycleListeners = attachSessionRevalidationListeners(
      window,
      document,
      controller,
      () => {
        // Error de red/transitorio gestionado por el controlador para reintento al recuperar conexión
      }
    );

    const timersSet = pendingAuthTimersRef.current;

    return () => {
      mounted = false;
      revalidationControllerRef.current = null;
      controller.reset();
      for (const timerId of timersSet) {
        clearTimeout(timerId);
      }
      timersSet.clear();
      cleanupLifecycleListeners();
      subscription.unsubscribe();
    };
  }, [
    clearSignedOutState,
    commitSupabaseAuthUser,
    env.isSupabaseConfigured,
    isSupabaseAuth,
    syncSupabaseUser,
  ]);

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
      authRequestSeqRef.current += 1;
      sessionEpochRef.current += 1;
      revalidationControllerRef.current?.reset();
      setAuthError(null);
      const payload = await signInWithSupabasePassword(input);
      const prevPayload = supabaseSessionPayloadRef.current;
      if (prevPayload && prevPayload.profile.id !== payload.profile.id) {
        clearSignedOutState(null, {
          reason: 'user_switch',
          bumpAuthSeq: false,
          keepLoading: true,
        });
      } else {
        applyPermissionCaches(prevPayload, payload);
      }
      commitSupabaseAuthUser(payload.user);
      commitSupabaseSessionPayload(payload);
      revalidationControllerRef.current?.markSynced();
      setIsPasswordRecovery(false);
      setIsAuthLoading(false);
      return payload;
    },
    [
      applyPermissionCaches,
      clearSignedOutState,
      commitSupabaseAuthUser,
      commitSupabaseSessionPayload,
    ]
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
      const expectedUserId = supabaseSessionPayload.profile.id;
      const startEpoch = sessionEpochRef.current;
      const updated = await updateOwnSupabaseProfile({
        userId: expectedUserId,
        fullName: input.fullName,
        avatarUrl: input.avatarUrl,
      });
      if (sessionEpochRef.current !== startEpoch) {
        return;
      }
      commitSupabaseSessionPayload((prev) =>
        prev && prev.profile.id === expectedUserId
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
    [commitSupabaseSessionPayload, supabaseSessionPayload]
  );

  const updateSupabasePreferences = useCallback(
    async (input: {
      themePreference?: ThemePreference;
      notificationPreferences?: Partial<NotificationPreferences>;
    }) => {
      if (!supabaseSessionPayload) {
        throw new Error('No hay una sesión autenticada activa.');
      }
      const expectedUserId = supabaseSessionPayload.profile.id;
      const startEpoch = sessionEpochRef.current;
      const themeReqId =
        input.themePreference !== undefined ? ++themePrefSeqRef.current : null;
      const notifReqId =
        input.notificationPreferences !== undefined ? ++notifPrefSeqRef.current : null;

      const res = await updateOwnSupabasePrivatePreferences({
        userId: expectedUserId,
        themePreference: input.themePreference,
        notificationPreferences: input.notificationPreferences,
      });

      if (sessionEpochRef.current !== startEpoch) {
        return;
      }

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

      commitSupabaseSessionPayload((prev) =>
        prev && prev.profile.id === expectedUserId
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
    [commitSupabaseSessionPayload, supabaseSessionPayload]
  );

  const handleUpdateSupabasePassword = useCallback(
    async (newPassword: string, nonce?: string) => {
      await updateSupabasePassword(newPassword, nonce);
      setIsPasswordRecovery(false);
      try {
        const { data } = await getSupabaseClient().auth.getSession();
        if (data.session?.user) {
          commitSupabaseAuthUser(data.session.user);
        }
      } catch {
        // ignore best-effort refresh
      }
    },
    [commitSupabaseAuthUser]
  );

  const logout = useCallback(
    async (options?: { scope?: SignOutScope }) => {
      const scope: SignOutScope = options?.scope ?? 'local';
      authRequestSeqRef.current += 1;
      sessionEpochRef.current += 1;
      revalidationControllerRef.current?.reset();
      if (isSupabaseAuth) {
        let signOutResult: Awaited<ReturnType<typeof performSupabaseSignOut>> | null = null;
        try {
          signOutResult = await performSupabaseSignOut(scope);
        } finally {
          const fallbackWarning =
            scope === 'global'
              ? 'Se limpiaron los datos locales de la interfaz, pero no fue posible confirmar la revocación de tus demás sesiones.'
              : 'Se limpiaron los datos locales de la interfaz, pero no fue posible confirmar el cierre de sesión en este dispositivo.';
          const warningMessage =
            signOutResult === null
              ? fallbackWarning
              : !signOutResult.remoteConfirmed
              ? signOutResult.warning ?? fallbackWarning
              : null;
          clearSignedOutState(warningMessage, { reason: 'logout' });
        }
        if (!signOutResult) {
          throw new Error(
            scope === 'global'
              ? 'Se limpiaron los datos locales de la interfaz, pero no fue posible confirmar la revocación de tus demás sesiones.'
              : 'Se limpiaron los datos locales de la interfaz, pero no fue posible confirmar el cierre de sesión en este dispositivo.'
          );
        }
        if (!signOutResult.remoteConfirmed) {
          throw new Error(
            signOutResult.warning ??
              'No fue posible confirmar la revocación remota de la sesión. Verifica tu conexión.'
          );
        }
        return;
      }
      executeSessionCleanup({
        reason: 'logout',
        runtimeMode,
        isSupabaseAuth: false,
        queryClient,
        resetRevalidation: () => revalidationControllerRef.current?.reset(),
        clearLastSavedAt: () => setLastSavedAt(null),
        clearSessionState: () => {
          setSessionProfileId(null);
        },
      });
      try {
        localStorage.removeItem(SESSION_PROFILE_KEY);
      } catch {
        // ignore
      }
    },
    [clearSignedOutState, isSupabaseAuth, queryClient, runtimeMode]
  );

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
