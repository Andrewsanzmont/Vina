import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  Calendar,
  CalendarCheck,
  CalendarHeart,
  CalendarOff,
  CheckCheck,
  ChevronDown,
  Home,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Repeat,
  Settings,
  Shield,
  SlidersHorizontal,
  SunMoon,
  User,
  Users,
  X,
} from 'lucide-react';
import { usePlatform } from '../../contexts/PlatformContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { useSupabaseAdminUsers } from '../../hooks/useSupabaseAdminUsers';
import { useSupabaseMinistries } from '../../hooks/useSupabaseMinistries';
import { useSupabaseNotificationBell } from '../../hooks/useSupabaseNotifications';
import { MAIN_ORGANIZATION_NAME } from '../../lib/env';
import { executeThemePreferenceChange } from '../../lib/themePreferenceSync';
import { DEMO_PERSONAS } from '../../services/mock/seedData';
import {
  canManageUsers,
  getManageableMinistryIds,
  getUserRoleSummaryLabels,
  isGeneralAdmin,
} from '../../services/permissions';
import { isValidHttpUrlOrEmpty } from '../../services/supabase/supabaseAuthService';
import {
  formatNotificationTypeLabel,
  resolveSafeNotificationDestination,
} from '../../services/supabase/supabaseNotificationsService';
import {
  getNotificationVisualStyle,
  renderNotificationTypeIcon,
} from '../../features/notifications/notificationVisuals';
import type { Profile, SupabaseNotificationRow, ThemePreference } from '../../types/domain';
import { formatDateShortEs, utcIsoToLocalSantiago } from '../../utils/datetime';
import { PWAInstallButton } from '../ui/PWAInstallButton';

interface AppShellProps {
  title: string;
  subtitle?: string;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
  maxWidthClass?: string;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'VC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

const THEME_LABELS: Record<ThemePreference, string> = {
  light: 'Claro',
  dark: 'Oscuro',
  system: 'Automático',
};

const UserAvatarCircle: React.FC<{
  user: Profile;
  sizeClass?: string;
  textClass?: string;
}> = ({ user, sizeClass = 'w-8 h-8', textClass = 'text-label-sm' }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const rawAvatar = user.avatar_url?.trim() ?? '';
  const safeAvatar =
    !imgFailed && rawAvatar && isValidHttpUrlOrEmpty(rawAvatar) ? rawAvatar : null;

  useEffect(() => {
    setImgFailed(false);
  }, [rawAvatar]);

  if (safeAvatar) {
    return (
      <img
        src={safeAvatar}
        alt={user.full_name}
        onError={() => setImgFailed(true)}
        className={`${sizeClass} rounded-full object-cover border border-light-outline dark:border-dark-outline shrink-0`}
      />
    );
  }

  return (
    <span
      className={`${sizeClass} rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container flex items-center justify-center font-label ${textClass} shrink-0`}
    >
      {getInitials(user.full_name)}
    </span>
  );
};

interface UserMenuPanelProps {
  user: Profile;
  roleLabels: string[];
  theme: ThemePreference;
  signingOut: boolean;
  onNavigateProfile: () => void;
  onNavigatePreferences: () => void;
  onSelectTheme: (next: ThemePreference) => Promise<void>;
  onLogout: () => Promise<void>;
  positionClass: string;
}

const UserMenuPanel: React.FC<UserMenuPanelProps> = ({
  user,
  roleLabels,
  theme,
  signingOut,
  onNavigateProfile,
  onNavigatePreferences,
  onSelectTheme,
  onLogout,
  positionClass,
}) => {
  const [appearanceExpanded, setAppearanceExpanded] = useState(false);

  return (
    <div
      role="menu"
      aria-label="Menú de usuario"
      className={`absolute z-40 w-64 rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated shadow-[0_10px_30px_rgba(32,32,32,0.14)] dark:shadow-[0_10px_30px_rgba(0,0,0,0.45)] overflow-hidden ${positionClass}`}
    >
      <div className="px-gutter-md py-gutter-sm border-b border-light-outline dark:border-dark-outline bg-light-surface-subtle/60 dark:bg-dark-surface/60">
        <p className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">
          {user.full_name}
        </p>
        {user.email && (
          <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted truncate">
            {user.email}
          </p>
        )}
        <p className="text-label-sm text-light-primary font-label mt-0.5 truncate">
          {roleLabels.slice(0, 2).join(' · ')}
        </p>
      </div>

      <div className="p-gutter-xs flex flex-col gap-0.5">
        <button
          type="button"
          role="menuitem"
          onClick={onNavigateProfile}
          className="w-full flex items-center gap-gutter-sm px-gutter-sm py-gutter-xs rounded-lg text-left font-label text-label-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-subtle dark:hover:bg-dark-surface transition-colors"
        >
          <User className="w-4 h-4 text-light-on-surface-muted dark:text-dark-on-surface-muted shrink-0" />
          <span>Mi perfil</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={onNavigatePreferences}
          className="w-full flex items-center gap-gutter-sm px-gutter-sm py-gutter-xs rounded-lg text-left font-label text-label-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-subtle dark:hover:bg-dark-surface transition-colors"
        >
          <SlidersHorizontal className="w-4 h-4 text-light-on-surface-muted dark:text-dark-on-surface-muted shrink-0" />
          <span>Preferencias</span>
        </button>

        <div className="flex flex-col">
          <button
            type="button"
            role="menuitem"
            aria-expanded={appearanceExpanded}
            onClick={() => setAppearanceExpanded((prev) => !prev)}
            className="w-full flex items-center justify-between gap-gutter-sm px-gutter-sm py-gutter-xs rounded-lg text-left font-label text-label-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-subtle dark:hover:bg-dark-surface transition-colors"
          >
            <span className="flex items-center gap-gutter-sm">
              <SunMoon className="w-4 h-4 text-light-on-surface-muted dark:text-dark-on-surface-muted shrink-0" />
              <span>Apariencia</span>
            </span>
            <span className="px-1.5 py-0.5 rounded bg-light-surface-subtle dark:bg-dark-surface text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
              {THEME_LABELS[theme]}
            </span>
          </button>

          {appearanceExpanded && (
            <div className="grid grid-cols-3 gap-1 px-gutter-xs pt-1 pb-1.5">
              {(
                [
                  { key: 'light', label: 'Claro' },
                  { key: 'dark', label: 'Oscuro' },
                  { key: 'system', label: 'Auto' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => void onSelectTheme(opt.key)}
                  className={`px-1.5 py-1 rounded border text-center font-label text-label-sm transition-colors ${
                    theme === opt.key
                      ? 'border-light-primary bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                      : 'border-light-outline dark:border-dark-outline text-light-on-surface-muted dark:text-dark-on-surface-muted hover:bg-light-surface-subtle dark:hover:bg-dark-surface'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="p-gutter-xs border-t border-light-outline dark:border-dark-outline">
        <button
          type="button"
          role="menuitem"
          disabled={signingOut}
          onClick={() => void onLogout()}
          className="w-full flex items-center gap-gutter-sm px-gutter-sm py-gutter-xs rounded-lg text-left font-label text-label-md text-light-error dark:text-dark-error hover:bg-light-error-container/20 dark:hover:bg-dark-error-container/20 transition-colors disabled:opacity-50"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span>{signingOut ? 'Cerrando sesión...' : 'Cerrar sesión'}</span>
        </button>
      </div>
    </div>
  );
};

export const AppShell: React.FC<AppShellProps> = ({
  title,
  subtitle,
  headerActions,
  children,
  maxWidthClass = 'max-w-7xl',
}) => {
  const {
    env,
    db,
    currentUser,
    currentPermissions,
    isModularSupabase,
    isSupabaseAuth,
    isSupabaseUsers,
    isSupabaseMinistries,
    isSupabaseEvents,
    isSupabasePlanning,
    isSupabaseServices,
    isSupabaseSettings,
    isSupabaseNotifications,
    switchDemoPersona,
    updateSupabasePreferences,
    updateDatabase,
    logout,
    unreadNotificationsCount: demoUnreadCount,
  } = usePlatform();
  const { counts: supabaseUserCounts } = useSupabaseAdminUsers();
  const { ministries: supabaseMinistries } = useSupabaseMinistries();
  const sbBell = useSupabaseNotificationBell();
  const { theme, resolvedTheme, setTheme } = useTheme();
  const { showToast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [sidebarMenuOpen, setSidebarMenuOpen] = useState(false);
  const [bellMenuOpen, setBellMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const headerMenuRef = useRef<HTMLDivElement | null>(null);
  const sidebarMenuRef = useRef<HTMLDivElement | null>(null);
  const bellMenuRef = useRef<HTMLDivElement | null>(null);
  const themeRequestSeqRef = useRef(0);
  const confirmedThemeRef = useRef<ThemePreference>(currentUser?.theme_preference ?? theme);
  confirmedThemeRef.current = currentUser?.theme_preference ?? theme;

  const unreadNotificationsCount = isSupabaseNotifications
    ? sbBell.unreadCount
    : demoUnreadCount;

  useEffect(() => {
    setHeaderMenuOpen(false);
    setSidebarMenuOpen(false);
    setBellMenuOpen(false);
    setMobileDrawerOpen(false);
  }, [location.pathname, location.hash]);

  useEffect(() => {
    if (!headerMenuOpen && !sidebarMenuOpen && !bellMenuOpen) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (headerMenuOpen && headerMenuRef.current && !headerMenuRef.current.contains(target)) {
        setHeaderMenuOpen(false);
      }
      if (sidebarMenuOpen && sidebarMenuRef.current && !sidebarMenuRef.current.contains(target)) {
        setSidebarMenuOpen(false);
      }
      if (bellMenuOpen && bellMenuRef.current && !bellMenuRef.current.contains(target)) {
        setBellMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setHeaderMenuOpen(false);
        setSidebarMenuOpen(false);
        setBellMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [headerMenuOpen, sidebarMenuOpen, bellMenuOpen]);

  const permissions = currentPermissions;
  const allMinistryIds = isSupabaseMinistries
    ? supabaseMinistries.filter((m) => m.status === 'active').map((m) => m.id)
    : (db?.ministries ?? []).map((m) => m.id);
  const manageableMinistryIds = getManageableMinistryIds(
    currentUser,
    permissions,
    allMinistryIds
  );
  const isAdmin = isGeneralAdmin(currentUser, permissions);
  const isLeaderOrTeamLead = manageableMinistryIds.length > 0;
  const canSeeUsers = canManageUsers(currentUser, permissions);
  const roleLabels = getUserRoleSummaryLabels(currentUser, permissions);
  const pendingValidationsCount = isSupabaseUsers
    ? isAdmin
      ? supabaseUserCounts.pending
      : 0
    : db?.profiles.filter((p) => p.account_status === 'pending').length ?? 0;

  const navItems = [
    { to: '/inicio', label: 'Inicio', icon: Home, visible: true },
    { to: '/calendario', label: 'Calendario', icon: Calendar, visible: true },
    { to: '/mi-calendario', label: 'Mi calendario', icon: CalendarHeart, visible: true },
    { to: '/disponibilidad', label: 'Mi disponibilidad', icon: CalendarOff, visible: true },
    { to: '/reemplazos', label: 'Reemplazos', icon: Repeat, visible: true },
    {
      to: '/notificaciones',
      label: 'Notificaciones',
      icon: Bell,
      badge: unreadNotificationsCount,
      visible: true,
    },
    { to: '/ministerios', label: 'Ministerios', icon: Users, visible: true },
    {
      to: '/planificacion',
      label: 'Planificación',
      icon: CalendarCheck,
      visible: isLeaderOrTeamLead || isAdmin,
    },
    {
      to: '/lider',
      label: 'Panel de líder',
      icon: Layers,
      visible: isLeaderOrTeamLead && !isAdmin,
    },
    {
      to: '/admin',
      label: 'Administración',
      icon: LayoutDashboard,
      visible: isAdmin,
    },
    {
      to: '/admin/usuarios',
      label: 'Usuarios',
      icon: Shield,
      badge: pendingValidationsCount > 0 ? pendingValidationsCount : undefined,
      visible: canSeeUsers,
    },
    {
      to: '/admin/configuracion',
      label: 'Configuración',
      icon: Settings,
      visible: isAdmin,
    },
  ].filter((item) => item.visible);

  const isRouteActive = (to: string) => {
    if (to === '/admin') return location.pathname === '/admin';
    return location.pathname === to || location.pathname.startsWith(`${to}/`);
  };

  const handlePersonaChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const targetId = e.target.value;
    switchDemoPersona(targetId);
    const chosen = db?.profiles.find((p) => p.id === targetId);
    if (chosen?.account_status === 'pending') {
      navigate('/pending-validation');
    } else if (chosen?.account_status === 'suspended') {
      navigate('/suspended');
    } else {
      navigate('/inicio');
    }
  };

  const handleSelectTheme = async (nextTheme: ThemePreference) => {
    if (!currentUser) {
      setTheme(nextTheme);
      return;
    }
    const previousTheme = confirmedThemeRef.current;
    if (isSupabaseAuth) {
      await executeThemePreferenceChange({
        nextTheme,
        previousTheme,
        seqRef: themeRequestSeqRef,
        applyVisualTheme: setTheme,
        getFallbackTheme: () => confirmedThemeRef.current,
        persist: async (selected) => {
          await updateSupabasePreferences({ themePreference: selected });
        },
        onError: (err) => {
          showToast({
            variant: 'error',
            title: 'No se pudo guardar la apariencia',
            description: err instanceof Error ? err.message : 'Intenta nuevamente.',
          });
        },
      });
      return;
    }
    setTheme(nextTheme);
    try {
      await updateDatabase((prev) => ({
        ...prev,
        profiles: prev.profiles.map((p) =>
          p.id === currentUser.id ? { ...p, theme_preference: nextTheme } : p
        ),
      }));
    } catch {
      // ignore demo storage issues
    }
  };

  const handleQuickToggleTheme = () => {
    const nextTheme: ThemePreference = resolvedTheme === 'dark' ? 'light' : 'dark';
    void handleSelectTheme(nextTheme);
  };

  const handleLogout = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setHeaderMenuOpen(false);
    setSidebarMenuOpen(false);
    setMobileDrawerOpen(false);
    try {
      await logout();
      navigate('/login', { replace: true });
    } catch (err) {
      navigate('/login', { replace: true });
      showToast({
        variant: 'error',
        title: 'Sesión local cerrada con advertencia',
        description:
          err instanceof Error
            ? err.message
            : 'Se limpiaron los datos locales, pero no fue posible confirmar el cierre remoto.',
      });
    } finally {
      setSigningOut(false);
    }
  };

  const mobileBottomLinks = [
    { to: '/inicio', label: 'Inicio', icon: Home },
    { to: '/calendario', label: 'Calendario', icon: Calendar },
    { to: '/mi-calendario', label: 'Mis turnos', icon: CalendarHeart },
    { to: '/disponibilidad', label: 'Ausencias', icon: CalendarOff },
  ];

  const handleOpenSupabaseNotification = async (item: SupabaseNotificationRow) => {
    if (!item.is_read) {
      try {
        await sbBell.markAsRead(item.id);
      } catch (err) {
        showToast({
          variant: 'error',
          title: 'No se pudo marcar la notificación',
          description: err instanceof Error ? err.message : 'Intenta nuevamente.',
        });
      }
    }

    if (!item.action_url) {
      return;
    }

    const destination = resolveSafeNotificationDestination({
      actionUrl: item.action_url,
      currentUser,
      permissions,
      activeMinistryIds: allMinistryIds,
    });

    if (!destination.allowed || !destination.path) {
      showToast({
        variant: 'warning',
        title: 'Acceso restringido o enlace no disponible',
        description:
          destination.reason ?? 'No es posible abrir el destino indicado en esta notificación.',
      });
      return;
    }

    setBellMenuOpen(false);
    navigate(destination.path);
  };

  const handleMarkDemoRead = async (id: string) => {
    if (isSupabaseAuth) return;
    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.id === id && !n.read_at ? { ...n, read_at: nowIso } : n
      ),
    }));
  };

  const recentDemoNotifications =
    !isSupabaseAuth && db && currentUser
      ? db.notifications
          .filter((n) => n.recipient_profile_id === currentUser.id)
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .slice(0, 5)
      : [];

  return (
    <div className="min-h-screen flex flex-col bg-light-surface-subtle text-light-on-surface dark:bg-dark-surface dark:text-dark-on-surface font-body antialiased">
      {/* Banner explícito de entorno activo (solo en modo demostración intencional o mixto) */}
      {!isModularSupabase && env.shouldLoadDemoRepository && (
        <div className="no-print bg-light-secondary dark:bg-dark-surface-elevated text-light-on-secondary dark:text-dark-on-surface border-b border-light-outline dark:border-dark-outline px-gutter-md py-gutter-xs flex flex-wrap items-center justify-between gap-gutter-sm text-label-sm">
          <div className="flex flex-wrap items-center gap-gutter-sm">
            {(isSupabaseAuth ||
              isSupabaseUsers ||
              isSupabaseMinistries ||
              isSupabaseEvents ||
              isSupabasePlanning ||
              isSupabaseServices ||
              isSupabaseSettings ||
              isSupabaseNotifications) && (
              <span className="px-gutter-sm py-0.5 rounded bg-light-success text-white font-label font-semibold">
                {isSupabaseSettings || isSupabaseNotifications
                  ? 'Supabase: Auth, Usuarios, Ministerios, Eventos, Planificación, Turnos, Configuración y Notificaciones'
                  : isSupabaseServices
                  ? 'Supabase: Auth, Usuarios, Ministerios, Eventos, Planificación y Turnos'
                  : isSupabasePlanning
                  ? 'Supabase: Auth, Usuarios, Ministerios, Eventos y Planificación'
                  : isSupabaseEvents
                  ? 'Supabase: Auth, Usuarios, Ministerios y Eventos'
                  : isSupabaseMinistries
                  ? 'Supabase: Auth, Usuarios y Ministerios'
                  : isSupabaseUsers
                  ? 'Supabase Auth y Usuarios'
                  : 'Supabase Auth conectado'}
              </span>
            )}
            <span className="px-gutter-sm py-0.5 rounded bg-light-primary text-light-on-primary font-label font-semibold">
              {isSupabaseAuth ? 'Otros módulos aún en desarrollo' : 'Modo demostración'}
            </span>
            <span className="text-light-on-secondary/80 dark:text-dark-on-surface-muted hidden sm:inline">
              {isSupabaseAuth
                ? 'Sin datos ficticios en sesión real. Los módulos aún no conectados a Supabase permanecen sin datos.'
                : 'Datos locales temporales en tu navegador (sin conexión a Supabase).'}
            </span>
          </div>
          {!isSupabaseAuth && db && (
            <label className="flex items-center gap-gutter-xs">
              <span className="text-light-on-secondary/80 dark:text-dark-on-surface-muted">
                Perfil de prueba:
              </span>
              <select
                aria-label="Cambiar perfil de demostración"
                value={currentUser?.id ?? ''}
                onChange={handlePersonaChange}
                className="rounded border border-light-outline-strong/40 bg-negro-institucional dark:bg-dark-surface text-white dark:text-dark-on-surface px-gutter-sm py-0.5 text-label-sm focus:border-light-primary focus:ring-0"
              >
                {DEMO_PERSONAS.map((persona) => {
                  const prof = db.profiles.find((p) => p.id === persona.profileId);
                  if (!prof) return null;
                  return (
                    <option key={persona.profileId} value={persona.profileId}>
                      {prof.full_name} — {persona.badge}
                    </option>
                  );
                })}
              </select>
            </label>
          )}
        </div>
      )}

      <div className="flex-1 flex flex-col lg:flex-row min-w-0">
        {/* Desktop Collapsible Sidebar (240px expanded / 64px collapsed) */}
        <aside
          className={`hidden lg:flex lg:flex-col shrink-0 bg-light-surface dark:bg-dark-surface-elevated border-r border-light-outline dark:border-dark-outline transition-all duration-150 ${
            sidebarCollapsed ? 'w-16' : 'w-60'
          }`}
        >
          <div className="p-gutter-md flex items-center justify-between border-b border-light-outline dark:border-dark-outline">
            <Link to="/inicio" className="flex items-center gap-gutter-sm overflow-hidden">
              <div className="w-8 h-8 rounded bg-light-secondary dark:bg-dark-secondary text-light-on-secondary dark:text-dark-on-secondary flex items-center justify-center shrink-0">
                <Layers className="w-4 h-4 text-light-primary" />
              </div>
              {!sidebarCollapsed && (
                <div className="flex flex-col min-w-0">
                  <span className="font-title text-title-md truncate">Viña Connect</span>
                  <span className="font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted truncate">
                    {isSupabaseAuth || isModularSupabase
                      ? MAIN_ORGANIZATION_NAME
                      : db?.organization.name ?? MAIN_ORGANIZATION_NAME}
                  </span>
                </div>
              )}
            </Link>
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label={sidebarCollapsed ? 'Expandir barra lateral' : 'Contraer barra lateral'}
              className="p-gutter-xs rounded text-light-on-surface-muted hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          </div>

          <nav
            aria-label="Menú principal"
            className="flex-1 p-gutter-sm flex flex-col gap-gutter-xs overflow-y-auto"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = isRouteActive(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  title={sidebarCollapsed ? item.label : undefined}
                  className={`flex items-center justify-between gap-gutter-sm px-gutter-sm py-gutter-sm rounded font-label text-label-lg transition-colors ${
                    active
                      ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                      : 'text-light-on-surface-muted dark:text-dark-on-surface-muted hover:bg-light-surface-subtle dark:hover:bg-dark-surface hover:text-light-on-surface dark:hover:text-dark-on-surface'
                  }`}
                >
                  <div className="flex items-center gap-gutter-sm min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </div>
                  {!sidebarCollapsed && item.badge !== undefined && item.badge > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-light-primary text-light-on-primary text-label-sm tabular-nums">
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          <div className="p-gutter-sm border-t border-light-outline dark:border-dark-outline flex flex-col gap-gutter-xs">
            {!sidebarCollapsed && (
              <div className="px-gutter-xs pb-gutter-xs">
                <PWAInstallButton />
              </div>
            )}
            <button
              type="button"
              onClick={handleQuickToggleTheme}
              title={sidebarCollapsed ? 'Apariencia' : undefined}
              className="flex items-center gap-gutter-sm px-gutter-sm py-gutter-sm rounded text-light-on-surface-muted dark:text-dark-on-surface-muted hover:bg-light-surface-subtle dark:hover:bg-dark-surface font-label text-label-md"
            >
              <SunMoon className="w-4 h-4 shrink-0" />
              {!sidebarCollapsed && <span>Apariencia</span>}
            </button>

            {currentUser && (
              <div ref={sidebarMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setSidebarMenuOpen((open) => !open)}
                  aria-haspopup="menu"
                  aria-expanded={sidebarMenuOpen}
                  aria-label="Menú de cuenta de usuario"
                  title={sidebarCollapsed ? currentUser.full_name : undefined}
                  className="w-full flex items-center justify-between gap-gutter-sm px-gutter-sm py-gutter-sm rounded hover:bg-light-surface-subtle dark:hover:bg-dark-surface text-left transition-colors"
                >
                  <div className="flex items-center gap-gutter-sm min-w-0">
                    <UserAvatarCircle user={currentUser} sizeClass="w-7 h-7" />
                    {!sidebarCollapsed && (
                      <div className="flex flex-col overflow-hidden min-w-0">
                        <span className="font-label text-label-md truncate text-light-on-surface dark:text-dark-on-surface">
                          {currentUser.full_name}
                        </span>
                        <span className="font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted truncate">
                          {roleLabels.slice(0, 2).join(' · ')}
                        </span>
                      </div>
                    )}
                  </div>
                  {!sidebarCollapsed && (
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 text-light-on-surface-muted transition-transform ${
                        sidebarMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  )}
                </button>

                {sidebarMenuOpen && (
                  <UserMenuPanel
                    user={currentUser}
                    roleLabels={roleLabels}
                    theme={theme}
                    signingOut={signingOut}
                    onNavigateProfile={() => {
                      setSidebarMenuOpen(false);
                      navigate('/perfil');
                    }}
                    onNavigatePreferences={() => {
                      setSidebarMenuOpen(false);
                      navigate('/perfil#preferencias');
                    }}
                    onSelectTheme={handleSelectTheme}
                    onLogout={handleLogout}
                    positionClass={
                      sidebarCollapsed ? 'left-full bottom-0 ml-2' : 'left-0 bottom-full mb-2'
                    }
                  />
                )}
              </div>
            )}

            <button
              type="button"
              disabled={signingOut}
              onClick={() => void handleLogout()}
              title={sidebarCollapsed ? 'Cerrar sesión' : undefined}
              aria-label="Cerrar sesión"
              className="flex items-center gap-gutter-sm px-gutter-sm py-gutter-sm rounded text-light-error dark:text-dark-error hover:bg-light-error-container/20 dark:hover:bg-dark-error-container/20 font-label text-label-md transition-colors disabled:opacity-50"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              {!sidebarCollapsed && (
                <span>{signingOut ? 'Cerrando sesión...' : 'Cerrar sesión'}</span>
              )}
            </button>
          </div>
        </aside>

        {/* Main Content Column */}
        <div className="flex-1 flex flex-col min-w-0 pb-[calc(4rem+env(safe-area-inset-bottom,0px))] lg:pb-0">
          {/* Compact Mobile Header + Desktop Page Header */}
          <header className="sticky top-0 z-20 bg-light-surface dark:bg-dark-surface-elevated border-b border-light-outline dark:border-dark-outline px-gutter-md lg:px-gutter-lg py-gutter-sm lg:py-gutter-md flex flex-wrap items-center justify-between gap-gutter-sm">
            <div className="flex items-center gap-gutter-sm min-w-0">
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                aria-label="Abrir menú"
                className="lg:hidden p-gutter-xs rounded border border-light-outline dark:border-dark-outline text-light-on-surface-muted"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h1 className="font-headline text-headline-md lg:text-headline-lg truncate">
                  {title}
                </h1>
                {subtitle && (
                  <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted truncate">
                    {subtitle}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-gutter-sm">
              {headerActions}
              {currentUser && (
                <div ref={bellMenuRef} className="lg:relative">
                  <button
                    type="button"
                    onClick={() => {
                      setHeaderMenuOpen(false);
                      setSidebarMenuOpen(false);
                      setBellMenuOpen((open) => !open);
                    }}
                    aria-haspopup="dialog"
                    aria-expanded={bellMenuOpen}
                    aria-label={`Notificaciones (${unreadNotificationsCount} sin leer)`}
                    className="relative inline-flex items-center justify-center w-9 h-9 rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface text-light-on-surface-muted hover:border-light-primary hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors"
                  >
                    <Bell className="w-4 h-4" />
                    {unreadNotificationsCount > 0 && (
                      <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-light-primary text-light-on-primary font-label text-[11px] font-semibold flex items-center justify-center tabular-nums">
                        {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
                      </span>
                    )}
                  </button>

                  {bellMenuOpen && (
                    <div
                      role="dialog"
                      aria-label="Notificaciones recientes"
                      className="absolute right-4 lg:right-0 top-full mt-2 max-lg:max-h-[calc(100dvh-100%-5rem-env(safe-area-inset-bottom,0px))] max-lg:overflow-y-auto max-lg:overscroll-contain z-40 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated shadow-[0_10px_30px_rgba(32,32,32,0.14)] dark:shadow-[0_10px_30px_rgba(0,0,0,0.45)] overflow-hidden"
                    >
                      <div className="px-gutter-md py-gutter-sm border-b border-light-outline dark:border-dark-outline bg-light-surface-subtle/60 dark:bg-dark-surface/60 flex items-center justify-between gap-2">
                        <div>
                          <p className="font-title text-title-md">Notificaciones</p>
                          <p className="text-label-sm text-light-on-surface-muted tabular-nums">
                            {unreadNotificationsCount} sin leer
                          </p>
                        </div>
                        {isSupabaseNotifications && unreadNotificationsCount > 0 && (
                          <button
                            type="button"
                            disabled={sbBell.isMarking}
                            onClick={() => void sbBell.markAllAsRead()}
                            className="inline-flex items-center gap-1 px-gutter-xs py-1 rounded border border-light-outline-strong dark:border-dark-outline-strong text-label-sm font-label hover:border-light-primary disabled:opacity-50"
                          >
                            <CheckCheck className="w-3.5 h-3.5" />
                            <span>Marcar todas</span>
                          </button>
                        )}
                      </div>

                      <div className="max-h-80 overflow-y-auto divide-y divide-light-outline dark:divide-dark-outline">
                        {isSupabaseNotifications ? (
                          sbBell.isLoading ? (
                            <p className="p-gutter-md text-body-md text-light-on-surface-muted text-center">
                              Cargando notificaciones...
                            </p>
                          ) : sbBell.error ? (
                            <div className="p-gutter-md text-label-md text-light-error">
                              {sbBell.error.message}
                            </div>
                          ) : sbBell.recentNotifications.length === 0 ? (
                            <div className="p-gutter-md text-center text-body-md text-light-on-surface-muted">
                              Estás al día. No tienes notificaciones recientes.
                            </div>
                          ) : (
                            sbBell.recentNotifications.map((item) => {
                              const local = utcIsoToLocalSantiago(item.created_at);
                              const visual = getNotificationVisualStyle(item.type);
                              return (
                                <div
                                  key={item.id}
                                  className={`p-gutter-sm flex flex-col gap-1 transition-colors ${
                                    !item.is_read
                                      ? 'bg-light-primary-container/15 dark:bg-dark-primary-container/15'
                                      : ''
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0 flex items-start gap-2">
                                      <span
                                        className={`inline-flex items-center justify-center w-6 h-6 rounded-md shrink-0 mt-0.5 ${visual.iconWrapperClasses}`}
                                      >
                                        {renderNotificationTypeIcon(item.type, 'w-3.5 h-3.5')}
                                      </span>
                                      <div className="min-w-0">
                                        <div className="flex items-center gap-1.5">
                                          {!item.is_read && (
                                            <span
                                              aria-label="Sin leer"
                                              className="w-1.5 h-1.5 rounded-full bg-light-primary dark:bg-dark-primary shrink-0"
                                            />
                                          )}
                                          <span
                                            className={`px-1.5 py-0.5 rounded text-[10px] font-label ${visual.badgeClasses}`}
                                          >
                                            {formatNotificationTypeLabel(item.type)}
                                          </span>
                                        </div>
                                        <p
                                          className={`text-label-md truncate mt-0.5 ${
                                            !item.is_read ? 'font-semibold' : 'font-medium'
                                          }`}
                                        >
                                          {item.title}
                                        </p>
                                      </div>
                                    </div>
                                    <span className="text-[11px] text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums shrink-0 text-right">
                                      {formatDateShortEs(local.dateLocal)} · {local.timeLocal}
                                    </span>
                                  </div>
                                  <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted line-clamp-2 pl-8">
                                    {item.message}
                                  </p>
                                  <div className="flex items-center justify-end gap-2 pt-0.5">
                                    {!item.is_read && (
                                      <button
                                        type="button"
                                        disabled={sbBell.isMarking}
                                        onClick={() => void sbBell.markAsRead(item.id)}
                                        className="text-label-sm text-light-primary hover:underline disabled:opacity-50"
                                      >
                                        Marcar leída
                                      </button>
                                    )}
                                    {item.action_url && (
                                      <button
                                        type="button"
                                        onClick={() => void handleOpenSupabaseNotification(item)}
                                        className="px-gutter-xs py-0.5 rounded bg-light-primary text-light-on-primary text-label-sm font-label"
                                      >
                                        Abrir
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })
                          )
                        ) : isSupabaseAuth ? (
                          <div className="p-gutter-md text-body-md text-light-on-surface-muted">
                            Centro de notificaciones no habilitado en esta configuración.
                          </div>
                        ) : recentDemoNotifications.length === 0 ? (
                          <div className="p-gutter-md text-center text-body-md text-light-on-surface-muted">
                            No tienes notificaciones recientes.
                          </div>
                        ) : (
                          recentDemoNotifications.map((n) => (
                            <div
                              key={n.id}
                              className={`p-gutter-sm flex flex-col gap-1 ${
                                !n.read_at
                                  ? 'bg-light-primary-container/15 dark:bg-dark-primary-container/15'
                                  : ''
                              }`}
                            >
                              <p className="text-label-md font-semibold truncate">{n.title}</p>
                              <p className="text-label-sm text-light-on-surface-muted line-clamp-2">
                                {n.body}
                              </p>
                              <div className="flex items-center justify-end gap-2">
                                {!n.read_at && (
                                  <button
                                    type="button"
                                    onClick={() => void handleMarkDemoRead(n.id)}
                                    className="text-label-sm text-light-primary hover:underline"
                                  >
                                    Marcar leída
                                  </button>
                                )}
                                {n.link_path && (
                                  <Link
                                    to={n.link_path}
                                    onClick={() => {
                                      void handleMarkDemoRead(n.id);
                                      setBellMenuOpen(false);
                                    }}
                                    className="px-gutter-xs py-0.5 rounded bg-light-primary text-light-on-primary text-label-sm font-label"
                                  >
                                    Abrir
                                  </Link>
                                )}
                              </div>
                            </div>
                          ))
                        )}
                      </div>

                      <div className="p-gutter-xs border-t border-light-outline dark:border-dark-outline bg-light-surface-subtle/40 dark:bg-dark-surface/40">
                        <Link
                          to="/notificaciones"
                          onClick={() => setBellMenuOpen(false)}
                          className="block w-full text-center py-1.5 rounded font-label text-label-md text-light-primary hover:bg-light-surface-subtle dark:hover:bg-dark-surface transition-colors"
                        >
                          Ver todas las notificaciones
                        </Link>
                      </div>
                    </div>
                  )}
                </div>
              )}
              {currentUser && (
                <div ref={headerMenuRef} className="lg:relative">
                  <button
                    type="button"
                    onClick={() => setHeaderMenuOpen((open) => !open)}
                    aria-haspopup="menu"
                    aria-expanded={headerMenuOpen}
                    aria-label="Menú de usuario"
                    className="inline-flex items-center gap-gutter-xs rounded-full lg:rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface lg:px-gutter-sm lg:py-1 p-0.5 hover:border-light-primary transition-colors"
                  >
                    <UserAvatarCircle user={currentUser} sizeClass="w-8 h-8" textClass="text-label-md" />
                    <span className="hidden md:inline font-label text-label-md text-light-on-surface dark:text-dark-on-surface max-w-36 truncate">
                      {currentUser.full_name}
                    </span>
                    <ChevronDown
                      className={`hidden md:inline w-4 h-4 text-light-on-surface-muted transition-transform ${
                        headerMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {headerMenuOpen && (
                    <UserMenuPanel
                      user={currentUser}
                      roleLabels={roleLabels}
                      theme={theme}
                      signingOut={signingOut}
                      onNavigateProfile={() => {
                        setHeaderMenuOpen(false);
                        navigate('/perfil');
                      }}
                      onNavigatePreferences={() => {
                        setHeaderMenuOpen(false);
                        navigate('/perfil#preferencias');
                      }}
                      onSelectTheme={handleSelectTheme}
                      onLogout={handleLogout}
                      positionClass="right-4 lg:right-0 top-full mt-2 max-lg:max-h-[calc(100dvh-100%-5rem-env(safe-area-inset-bottom,0px))] max-lg:overflow-y-auto max-lg:overscroll-contain"
                    />
                  )}
                </div>
              )}
            </div>
          </header>

          <main className={`flex-1 p-gutter-md lg:p-gutter-lg w-full mx-auto ${maxWidthClass}`}>
            {children}
          </main>
        </div>
      </div>

      {/* Mobile Bottom Navigation (Max 5 options) */}
      <nav
        aria-label="Navegación móvil"
        className="no-print lg:hidden fixed bottom-0 inset-x-0 z-20 bg-light-surface dark:bg-dark-surface-elevated border-t border-light-outline dark:border-dark-outline grid grid-cols-5 px-gutter-xs pt-gutter-xs pb-[calc(4px+env(safe-area-inset-bottom,0px))]"
      >
        {mobileBottomLinks.map((item) => {
          const Icon = item.icon;
          const active = isRouteActive(item.to);
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`flex flex-col items-center justify-center gap-0.5 py-gutter-xs rounded font-label text-label-sm ${
                active
                  ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                  : 'text-light-on-surface-muted dark:text-dark-on-surface-muted'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="truncate max-w-full px-1">{item.label}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileDrawerOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 py-gutter-xs rounded text-light-on-surface-muted dark:text-dark-on-surface-muted font-label text-label-sm"
        >
          <Menu className="w-5 h-5" />
          <span>Más</span>
        </button>
      </nav>

      {/* Mobile Full Drawer */}
      {mobileDrawerOpen && (
        <div className="lg:hidden fixed inset-0 z-50 bg-negro-institucional/50 flex">
          <div className="w-72 max-w-[85vw] bg-light-surface dark:bg-dark-surface-elevated h-full flex flex-col border-r border-light-outline dark:border-dark-outline">
            <div className="p-gutter-md flex items-center justify-between border-b border-light-outline dark:border-dark-outline">
              <div className="flex items-center gap-gutter-sm">
                <div className="w-8 h-8 rounded bg-light-secondary text-light-on-secondary flex items-center justify-center">
                  <Layers className="w-4 h-4 text-light-primary" />
                </div>
                <span className="font-title text-title-md">Viña Connect</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Cerrar menú"
                className="p-gutter-xs rounded hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-gutter-sm flex flex-col gap-gutter-xs">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = isRouteActive(item.to);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileDrawerOpen(false)}
                    className={`flex items-center justify-between px-gutter-sm py-gutter-sm rounded font-label text-label-lg ${
                      active
                        ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                        : 'text-light-on-surface-muted dark:text-dark-on-surface-muted hover:bg-light-surface-subtle dark:hover:bg-dark-surface'
                    }`}
                  >
                    <div className="flex items-center gap-gutter-sm">
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </div>
                    {item.badge !== undefined && item.badge > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-light-primary text-light-on-primary text-label-sm tabular-nums">
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
            <div className="p-gutter-sm border-t border-light-outline dark:border-dark-outline flex flex-col gap-gutter-xs">
              <PWAInstallButton />
              <button
                type="button"
                onClick={handleQuickToggleTheme}
                className="flex items-center gap-gutter-sm px-gutter-sm py-gutter-sm rounded text-light-on-surface-muted dark:text-dark-on-surface-muted hover:bg-light-surface-subtle dark:hover:bg-dark-surface font-label text-label-md"
              >
                <SunMoon className="w-4 h-4" />
                <span>Cambiar apariencia</span>
              </button>
              {currentUser && (
                <Link
                  to="/perfil"
                  onClick={() => setMobileDrawerOpen(false)}
                  className="flex items-center gap-gutter-sm px-gutter-sm py-gutter-sm rounded hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
                >
                  <UserAvatarCircle user={currentUser} sizeClass="w-7 h-7" />
                  <div className="flex flex-col min-w-0">
                    <span className="font-label text-label-md truncate text-light-on-surface dark:text-dark-on-surface">
                      {currentUser.full_name}
                    </span>
                    <span className="font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted truncate">
                      Mi perfil y preferencias
                    </span>
                  </div>
                </Link>
              )}
              <button
                type="button"
                disabled={signingOut}
                onClick={() => void handleLogout()}
                className="flex items-center gap-gutter-sm px-gutter-sm py-gutter-sm rounded text-light-error dark:text-dark-error hover:bg-light-error-container/20 dark:hover:bg-dark-error-container/20 font-label text-label-md disabled:opacity-50"
              >
                <LogOut className="w-4 h-4" />
                <span>{signingOut ? 'Cerrando sesión...' : 'Cerrar sesión'}</span>
              </button>
            </div>
          </div>
          <div className="flex-1" onClick={() => setMobileDrawerOpen(false)} />
        </div>
      )}
    </div>
  );
};
