import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider, useTheme } from './contexts/ThemeContext';
import { ToastProvider } from './contexts/ToastContext';
import { PlatformProvider, usePlatform } from './contexts/PlatformContext';
import { OfflineIndicator } from './components/ui/OfflineIndicator';
import {
  AdminOnlyRoute,
  CreateEventRoute,
  CreateMinistryRoute,
  LeaderOrAdminRoute,
  MinistryManageGuard,
  ProtectedRoute,
} from './routes/RouteGuards';
import {
  hasOAuthCallbackParams,
  isPasswordRecoveryCallbackParams,
} from './services/supabase/supabaseAuthService';

const PublicHomePage = lazy(() =>
  import('./features/public/PublicHomePage').then((m) => ({ default: m.PublicHomePage }))
);
const PrivacyPolicyPage = lazy(() =>
  import('./features/public/PrivacyPolicyPage').then((m) => ({ default: m.PrivacyPolicyPage }))
);
const TermsOfServicePage = lazy(() =>
  import('./features/public/TermsOfServicePage').then((m) => ({ default: m.TermsOfServicePage }))
);

const LoginPage = lazy(() =>
  import('./features/auth/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const RegisterPage = lazy(() =>
  import('./features/auth/RegisterPage').then((m) => ({ default: m.RegisterPage }))
);
const ForgotPasswordPage = lazy(() =>
  import('./features/auth/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage }))
);
const NoMembershipPage = lazy(() =>
  import('./features/auth/AuthStatusPages').then((m) => ({ default: m.NoMembershipPage }))
);
const OnboardingPage = lazy(() =>
  import('./features/auth/AuthStatusPages').then((m) => ({ default: m.OnboardingPage }))
);
const PendingValidationPage = lazy(() =>
  import('./features/auth/AuthStatusPages').then((m) => ({ default: m.PendingValidationPage }))
);
const RejectedAccountPage = lazy(() =>
  import('./features/auth/AuthStatusPages').then((m) => ({ default: m.RejectedAccountPage }))
);
const ResetPasswordPage = lazy(() =>
  import('./features/auth/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage }))
);
const SupabaseConfigErrorPage = lazy(() =>
  import('./features/auth/AuthStatusPages').then((m) => ({
    default: m.SupabaseConfigErrorPage,
  }))
);
const SuspendedAccountPage = lazy(() =>
  import('./features/auth/AuthStatusPages').then((m) => ({ default: m.SuspendedAccountPage }))
);
const UnauthorizedPage = lazy(() =>
  import('./features/auth/AuthStatusPages').then((m) => ({ default: m.UnauthorizedPage }))
);
const VerifyEmailPage = lazy(() =>
  import('./features/auth/AuthStatusPages').then((m) => ({ default: m.VerifyEmailPage }))
);

const HomePage = lazy(() =>
  import('./features/dashboard/HomePage').then((m) => ({ default: m.HomePage }))
);
const LeaderDashboardPage = lazy(() =>
  import('./features/dashboard/LeaderDashboardPage').then((m) => ({
    default: m.LeaderDashboardPage,
  }))
);
const AdminDashboardPage = lazy(() =>
  import('./features/dashboard/AdminDashboardPage').then((m) => ({
    default: m.AdminDashboardPage,
  }))
);

const MinistriesListPage = lazy(() =>
  import('./features/ministries/MinistriesListPage').then((m) => ({
    default: m.MinistriesListPage,
  }))
);
const CreateMinistryWizardPage = lazy(() =>
  import('./features/ministries/CreateMinistryWizardPage').then((m) => ({
    default: m.CreateMinistryWizardPage,
  }))
);
const MinistryDetailPage = lazy(() =>
  import('./features/ministries/MinistryDetailPage').then((m) => ({
    default: m.MinistryDetailPage,
  }))
);

const EventsListPage = lazy(() =>
  import('./features/events/EventsListPage').then((m) => ({ default: m.EventsListPage }))
);
const CreateEventPage = lazy(() =>
  import('./features/events/CreateEventPage').then((m) => ({ default: m.CreateEventPage }))
);
const RecurringEventsPage = lazy(() =>
  import('./features/events/RecurringEventsPage').then((m) => ({
    default: m.RecurringEventsPage,
  }))
);
const EventDetailPage = lazy(() =>
  import('./features/events/EventDetailPage').then((m) => ({ default: m.EventDetailPage }))
);

const GeneralCalendarPage = lazy(() =>
  import('./features/calendar/GeneralCalendarPage').then((m) => ({
    default: m.GeneralCalendarPage,
  }))
);
const PersonalCalendarPage = lazy(() =>
  import('./features/calendar/PersonalCalendarPage').then((m) => ({
    default: m.PersonalCalendarPage,
  }))
);
const AvailabilityPage = lazy(() =>
  import('./features/availability/AvailabilityPage').then((m) => ({
    default: m.AvailabilityPage,
  }))
);

const PlannerPage = lazy(() =>
  import('./features/scheduling/PlannerPage').then((m) => ({ default: m.PlannerPage }))
);
const ReplacementsPage = lazy(() =>
  import('./features/replacements/ReplacementsPage').then((m) => ({
    default: m.ReplacementsPage,
  }))
);

const NotificationsPage = lazy(() =>
  import('./features/notifications/NotificationsPage').then((m) => ({
    default: m.NotificationsPage,
  }))
);
const ProfilePage = lazy(() =>
  import('./features/settings/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const GeneralSettingsPage = lazy(() =>
  import('./features/settings/GeneralSettingsPage').then((m) => ({
    default: m.GeneralSettingsPage,
  }))
);
const AuditLogPage = lazy(() =>
  import('./features/settings/AuditLogPage').then((m) => ({ default: m.AuditLogPage }))
);
const UsersAdminPage = lazy(() =>
  import('./features/users/UsersAdminPage').then((m) => ({ default: m.UsersAdminPage }))
);
const AccountValidationsPage = lazy(() =>
  import('./features/users/AccountValidationsPage').then((m) => ({
    default: m.AccountValidationsPage,
  }))
);
const PermissionsAdminPage = lazy(() =>
  import('./features/users/PermissionsAdminPage').then((m) => ({
    default: m.PermissionsAdminPage,
  }))
);

const RouteLoadingFallback: React.FC = () => (
  <div className="min-h-screen flex items-center justify-center bg-light-surface-subtle dark:bg-dark-surface text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
    Cargando Viña Connect...
  </div>
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      staleTime: 60_000,
    },
  },
});

const ThemeSync: React.FC = () => {
  const { currentUser, isSupabaseAuth } = usePlatform();
  const { setTheme } = useTheme();
  const lastSyncedUserRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!isSupabaseAuth || !currentUser) {
      lastSyncedUserRef.current = null;
      return;
    }
    const syncKey = `${currentUser.id}:${currentUser.theme_preference}`;
    if (lastSyncedUserRef.current !== syncKey) {
      lastSyncedUserRef.current = syncKey;
      setTheme(currentUser.theme_preference);
    }
  }, [currentUser, isSupabaseAuth, setTheme]);

  return null;
};

const AppRoutes: React.FC = () => {
  const { env, loadError, currentUser, isAuthLoading, isPasswordRecovery } = usePlatform();

  if (env.configError) {
    return (
      <Suspense fallback={<RouteLoadingFallback />}>
        <SupabaseConfigErrorPage message={env.configError} />
      </Suspense>
    );
  }

  if (loadError) {
    return (
      <Suspense fallback={<RouteLoadingFallback />}>
        <SupabaseConfigErrorPage message={loadError.message} />
      </Suspense>
    );
  }

  return (
    <>
      <ThemeSync />
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          {/* Rutas públicas / identidad institucional y autenticación */}
          <Route path="/privacidad" element={<PrivacyPolicyPage />} />
          <Route path="/terminos" element={<TermsOfServicePage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/registro" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/recuperar" element={<ForgotPasswordPage />} />
          <Route path="/restablecer-contrasena" element={<ResetPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/onboarding" element={<OnboardingPage />} />
          <Route path="/pending-validation" element={<PendingValidationPage />} />
          <Route path="/rejected" element={<RejectedAccountPage />} />
          <Route path="/no-membership" element={<NoMembershipPage />} />
          <Route path="/suspended" element={<SuspendedAccountPage />} />
          <Route path="/unauthorized" element={<UnauthorizedPage />} />

          {/* Rutas protegidas (requiere sesión activa y cuenta validada) */}
          <Route element={<ProtectedRoute />}>
            <Route path="/inicio" element={<HomePage />} />
            <Route path="/calendario" element={<GeneralCalendarPage />} />
            <Route path="/mi-calendario" element={<PersonalCalendarPage />} />
            <Route path="/mis-turnos" element={<PersonalCalendarPage />} />
            <Route path="/disponibilidad" element={<AvailabilityPage />} />
            <Route path="/reemplazos" element={<ReplacementsPage />} />
            <Route path="/notificaciones" element={<NotificationsPage />} />
            <Route path="/perfil" element={<ProfilePage />} />

            {/* Ministerios */}
            <Route path="/ministerios" element={<MinistriesListPage />} />
            <Route element={<CreateMinistryRoute />}>
              <Route path="/ministerios/nuevo" element={<CreateMinistryWizardPage />} />
            </Route>
            <Route path="/ministerios/:id" element={<MinistryDetailPage />} />
            <Route
              path="/ministerios/:id/servidores"
              element={
                <MinistryManageGuard>
                  <MinistryDetailPage />
                </MinistryManageGuard>
              }
            />
            <Route
              path="/ministerios/:id/subareas"
              element={
                <MinistryManageGuard>
                  <MinistryDetailPage />
                </MinistryManageGuard>
              }
            />
            <Route
              path="/ministerios/:id/equipos"
              element={
                <MinistryManageGuard>
                  <MinistryDetailPage />
                </MinistryManageGuard>
              }
            />
            <Route
              path="/ministerios/:id/funciones"
              element={
                <MinistryManageGuard>
                  <MinistryDetailPage />
                </MinistryManageGuard>
              }
            />

            {/* Eventos */}
            <Route path="/eventos" element={<EventsListPage />} />
            <Route element={<CreateEventRoute />}>
              <Route path="/eventos/nuevo" element={<CreateEventPage />} />
              <Route path="/eventos/recurrentes" element={<RecurringEventsPage />} />
            </Route>
            <Route path="/eventos/:id" element={<EventDetailPage />} />

            {/* Liderazgo y Planificación */}
            <Route element={<LeaderOrAdminRoute />}>
              <Route path="/lider" element={<LeaderDashboardPage />} />
              <Route path="/planificacion" element={<PlannerPage />} />
              <Route path="/planificacion/:eventId" element={<PlannerPage />} />
            </Route>

            {/* Administración general */}
            <Route element={<AdminOnlyRoute />}>
              <Route path="/admin" element={<AdminDashboardPage />} />
              <Route path="/admin/usuarios" element={<UsersAdminPage />} />
              <Route path="/admin/usuarios/:id" element={<UsersAdminPage />} />
              <Route path="/admin/validaciones" element={<AccountValidationsPage />} />
              <Route path="/admin/permisos" element={<PermissionsAdminPage />} />
              <Route path="/admin/configuracion" element={<GeneralSettingsPage />} />
              <Route path="/admin/auditoria" element={<AuditLogPage />} />
            </Route>
          </Route>

          {/* Página principal pública (redirige a /restablecer-contrasena, /inicio o /login según estado/retorno) */}
          <Route
            path="/"
            element={
              isAuthLoading ? (
                <RouteLoadingFallback />
              ) : isPasswordRecovery ||
                isPasswordRecoveryCallbackParams(window.location.search, window.location.hash) ? (
                <Navigate
                  to={`/restablecer-contrasena${window.location.search}${window.location.hash}`}
                  replace
                />
              ) : currentUser ? (
                <Navigate to="/inicio" replace />
              ) : hasOAuthCallbackParams(window.location.search, window.location.hash) ? (
                <Navigate
                  to={`/login${window.location.search}${window.location.hash}`}
                  replace
                />
              ) : (
                <PublicHomePage />
              )
            }
          />
          <Route
            path="*"
            element={
              isAuthLoading ? (
                <RouteLoadingFallback />
              ) : (
                <Navigate to={currentUser ? '/inicio' : '/login'} replace />
              )
            }
          />
        </Routes>
      </Suspense>
    </>
  );
};

export const App: React.FC = () => {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <PlatformProvider>
          <ToastProvider>
            <BrowserRouter>
              <AppRoutes />
              <OfflineIndicator />
            </BrowserRouter>
          </ToastProvider>
        </PlatformProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
};

export default App;
