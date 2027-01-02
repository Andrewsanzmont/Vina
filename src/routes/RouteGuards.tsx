import React from 'react';
import { Navigate, Outlet, useLocation, useParams } from 'react-router-dom';
import { usePlatform } from '../contexts/PlatformContext';
import { useSupabaseMinistries } from '../hooks/useSupabaseMinistries';
import {
  canCreateEvent,
  canCreateMinistry,
  canManageAnyArea,
  canManageMinistry,
  getManageableMinistryIds,
  isGeneralAdmin,
} from '../services/permissions';

export const ProtectedRoute: React.FC = () => {
  const { pathname } = useLocation();
  const { currentUser, membershipStatus, isLoading, isAuthLoading } = usePlatform();

  if (isAuthLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-light-surface-subtle dark:bg-dark-surface text-body-md text-light-on-surface-muted">
        Cargando Viña Connect...
      </div>
    );
  }

  if (!currentUser) {
    const calendar = pathname === '/mi-calendario' || pathname === '/mis-turnos';
    return <Navigate to="/login" replace state={calendar ? { calendar: true } : null} />;
  }

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-light-surface-subtle dark:bg-dark-surface text-body-md text-light-on-surface-muted">
        Cargando Viña Connect...
      </div>
    );
  }

  if (membershipStatus === 'no_membership' || !membershipStatus) {
    return <Navigate to="/no-membership" replace />;
  }

  if (membershipStatus === 'pending' || currentUser.account_status === 'pending') {
    return <Navigate to="/pending-validation" replace />;
  }

  if (membershipStatus === 'rejected' || currentUser.account_status === 'rejected') {
    return <Navigate to="/rejected" replace />;
  }

  if (membershipStatus === 'suspended' || currentUser.account_status === 'suspended') {
    return <Navigate to="/suspended" replace />;
  }

  return <Outlet />;
};

export const AdminOnlyRoute: React.FC = () => {
  const { currentUser, currentPermissions } = usePlatform();
  if (!isGeneralAdmin(currentUser, currentPermissions)) {
    return <Navigate to="/unauthorized" replace />;
  }
  return <Outlet />;
};

export const CreateMinistryRoute: React.FC = () => {
  const { currentUser, currentPermissions } = usePlatform();
  if (!canCreateMinistry(currentUser, currentPermissions)) {
    return <Navigate to="/unauthorized" replace />;
  }
  return <Outlet />;
};

export const CreateEventRoute: React.FC = () => {
  const { currentUser, currentPermissions } = usePlatform();
  if (!canCreateEvent(currentUser, currentPermissions)) {
    return <Navigate to="/unauthorized" replace />;
  }
  return <Outlet />;
};

export const LeaderOrAdminRoute: React.FC = () => {
  const { currentUser, currentPermissions, db, isSupabaseMinistries } = usePlatform();
  const { ministries: supabaseMinistries, isLoading: ministriesLoading } = useSupabaseMinistries();

  if (isSupabaseMinistries && ministriesLoading && !isGeneralAdmin(currentUser, currentPermissions)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-light-surface-subtle dark:bg-dark-surface text-body-md text-light-on-surface-muted">
        Cargando Viña Connect...
      </div>
    );
  }

  const allMinistryIds = isSupabaseMinistries
    ? supabaseMinistries.filter((m) => m.status === 'active').map((m) => m.id)
    : (db?.ministries ?? []).map((m) => m.id);
  const manageable = getManageableMinistryIds(currentUser, currentPermissions, allMinistryIds);
  if (!isGeneralAdmin(currentUser, currentPermissions) && manageable.length === 0) {
    return <Navigate to="/unauthorized" replace />;
  }
  return <Outlet />;
};

export const MinistryManageGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { id } = useParams<{ id: string }>();
  const { currentUser, currentPermissions } = usePlatform();
  if (
    id &&
    !canManageMinistry(currentUser, currentPermissions, id) &&
    !canManageAnyArea(currentUser, currentPermissions, id)
  ) {
    return <Navigate to="/unauthorized" replace />;
  }
  return <>{children}</>;
};
