import React from 'react';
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

import { LoginPage } from './features/auth/LoginPage';
import { RegisterPage } from './features/auth/RegisterPage';
import { ForgotPasswordPage } from './features/auth/ForgotPasswordPage';
import {
  NoMembershipPage,
  OnboardingPage,
  PendingValidationPage,
  RejectedAccountPage,
  ResetPasswordPage,
  SupabaseConfigErrorPage,
  SuspendedAccountPage,
  UnauthorizedPage,
  VerifyEmailPage,
} from './features/auth/AuthStatusPages';

import { HomePage } from './features/dashboard/HomePage';
import { LeaderDashboardPage } from './features/dashboard/LeaderDashboardPage';
import { AdminDashboardPage } from './features/dashboard/AdminDashboardPage';

import { MinistriesListPage } from './features/ministries/MinistriesListPage';
import { CreateMinistryWizardPage } from './features/ministries/CreateMinistryWizardPage';
import { MinistryDetailPage } from './features/ministries/MinistryDetailPage';

import { EventsListPage } from './features/events/EventsListPage';
import { CreateEventPage } from './features/events/CreateEventPage';
import { RecurringEventsPage } from './features/events/RecurringEventsPage';
import { EventDetailPage } from './features/events/EventDetailPage';

import { GeneralCalendarPage } from './features/calendar/GeneralCalendarPage';
import { PersonalCalendarPage } from './features/calendar/PersonalCalendarPage';
import { AvailabilityPage } from './features/availability/AvailabilityPage';

import { PlannerPage } from './features/scheduling/PlannerPage';
import { ReplacementsPage } from './features/replacements/ReplacementsPage';

import { NotificationsPage } from './features/notifications/NotificationsPage';
import { ProfilePage } from './features/settings/ProfilePage';
import { GeneralSettingsPage } from './features/settings/GeneralSettingsPage';
import { AuditLogPage } from './features/settings/AuditLogPage';
import { UsersAdminPage } from './features/users/UsersAdminPage';
import { AccountValidationsPage } from './features/users/AccountValidationsPage';
import { PermissionsAdminPage } from './features/users/PermissionsAdminPage';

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
  const { env, loadError, currentUser, isAuthLoading } = usePlatform();

  if (env.configError) {
    return <SupabaseConfigErrorPage message={env.configError} />;
  }

  if (loadError) {
    return <SupabaseConfigErrorPage message={loadError.message} />;
  }

  return (
    <>
      <ThemeSync />
      <Routes>
        {/* Rutas públicas / autenticación */}
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/registro" element={<RegisterPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/recuperar" element={<ForgotPasswordPage />} />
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

      {/* Redirección raíz y fallback */}
      <Route
        path="/"
        element={
          isAuthLoading ? (
            <div className="min-h-screen flex items-center justify-center bg-light-surface-subtle dark:bg-dark-surface text-body-md text-light-on-surface-muted">
              Cargando Viña Connect...
            </div>
          ) : (
            <Navigate to={currentUser ? '/inicio' : '/login'} replace />
          )
        }
      />
      <Route
        path="*"
        element={
          isAuthLoading ? (
            <div className="min-h-screen flex items-center justify-center bg-light-surface-subtle dark:bg-dark-surface text-body-md text-light-on-surface-muted">
              Cargando Viña Connect...
            </div>
          ) : (
            <Navigate to={currentUser ? '/inicio' : '/login'} replace />
          )
        }
      />
      </Routes>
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
