import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  User,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { usePlatform } from '../../contexts/PlatformContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { useSupabaseMinistries } from '../../hooks/useSupabaseMinistries';
import { executeThemePreferenceChange } from '../../lib/themePreferenceSync';
import { getUserRoleSummaryLabels } from '../../services/permissions';
import {
  EMAIL_RESEND_COOLDOWN_SECONDS,
  PASSWORD_MIN_LENGTH,
  isReauthenticationRequiredError,
  isValidHttpUrlOrEmpty,
  validatePasswordWithConfirmation,
} from '../../services/supabase/supabaseAuthService';
import type { ThemePreference } from '../../types/domain';

export const ProfilePage: React.FC = () => {
  const {
    db,
    currentUser,
    currentPermissions,
    authPasswordStatus,
    isDemoMode,
    isSupabaseAuth,
    isSupabaseMinistries,
    logout,
    updateDatabase,
    updateSupabaseProfile,
    updateSupabasePreferences,
    requestPasswordReauthentication,
    updateSupabasePassword,
    resetDemoData,
    loadEmptyOrganization,
  } = usePlatform();
  const {
    ministries: sbMinistries,
    serviceRoles: sbRoles,
    ministryMemberships: sbMemberships,
    userServiceRoles: sbUserRoles,
    isLoading: sbMinistriesLoading,
    error: sbMinistriesError,
  } = useSupabaseMinistries();
  const { theme, setTheme } = useTheme();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [fullName, setFullName] = useState(currentUser?.full_name ?? '');
  const [avatarUrl, setAvatarUrl] = useState(currentUser?.avatar_url ?? '');
  const [phone, setPhone] = useState(currentUser?.phone ?? '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPref, setSavingPref] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [confirmGlobalLogoutOpen, setConfirmGlobalLogoutOpen] = useState(false);
  const [signingOutGlobal, setSigningOutGlobal] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [confirmEmptyOpen, setConfirmEmptyOpen] = useState(false);

  // Estado de seguridad y contraseña
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmNewPassword, setShowConfirmNewPassword] = useState(false);
  const [requiresReauthNonce, setRequiresReauthNonce] = useState(false);
  const [reauthNonce, setReauthNonce] = useState('');
  const [reauthCooldown, setReauthCooldown] = useState(0);
  const [requestingNonce, setRequestingNonce] = useState(false);
  const [updatingPassword, setUpdatingPassword] = useState(false);
  const [securityError, setSecurityError] = useState<string | null>(null);
  const [securitySuccess, setSecuritySuccess] = useState<string | null>(null);
  const securityInFlightRef = useRef(false);
  const themeRequestSeqRef = useRef(0);
  const confirmedThemeRef = useRef<ThemePreference>(currentUser?.theme_preference ?? theme);
  confirmedThemeRef.current = currentUser?.theme_preference ?? theme;

  useEffect(() => {
    if (reauthCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setReauthCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [reauthCooldown]);

  useEffect(() => {
    if (currentUser) {
      setFullName(currentUser.full_name);
      setAvatarUrl(currentUser.avatar_url ?? '');
      setPhone(currentUser.phone ?? '');
    }
  }, [currentUser]);

  useEffect(() => {
    if (!location.hash) return;
    const targetId = location.hash.replace('#', '');
    const el = document.getElementById(targetId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [location.hash]);

  if (!currentUser || (!isSupabaseAuth && !db)) return null;

  const roleLabels = getUserRoleSummaryLabels(currentUser, currentPermissions);

  const myDemoMinistries =
    !isSupabaseMinistries && db
      ? db.ministryMemberships
          .filter((mm) => mm.profile_id === currentUser.id && mm.status === 'active')
          .map((mm) => db.ministries.find((m) => m.id === mm.ministry_id))
          .filter((m): m is NonNullable<typeof m> => Boolean(m))
      : [];

  const mySupabaseMinistries = isSupabaseMinistries
    ? sbMinistries.filter(
        (m) =>
          m.status === 'active' &&
          sbMemberships.some(
            (mm) =>
              mm.ministry_id === m.id &&
              mm.user_id === currentUser.id &&
              mm.status === 'active'
          )
      )
    : [];

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) {
      showToast('El nombre completo es obligatorio.', 'error');
      return;
    }
    if (!isValidHttpUrlOrEmpty(avatarUrl)) {
      showToast('La URL del avatar debe comenzar con https:// o http://.', 'error');
      return;
    }

    if (isSupabaseAuth) {
      setSavingProfile(true);
      try {
        await updateSupabaseProfile({
          fullName: fullName.trim(),
          avatarUrl: avatarUrl.trim(),
        });
        showToast('Perfil actualizado en Supabase.', 'success');
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'No se pudo actualizar el perfil.',
          'error'
        );
      } finally {
        setSavingProfile(false);
      }
      return;
    }

    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) =>
        p.id === currentUser.id
          ? {
              ...p,
              full_name: fullName.trim(),
              avatar_url: avatarUrl.trim() || undefined,
              phone: phone.trim() || undefined,
              updated_at: nowIso,
            }
          : p
      ),
    }));
    showToast('Perfil actualizado.', 'success');
  };

  const handleUpdateSupabasePref = async (
    key: 'email_enabled' | 'reminders_enabled',
    value: boolean
  ) => {
    setSavingPref(true);
    try {
      await updateSupabasePreferences({
        notificationPreferences: { [key]: value },
      });
      showToast('Preferencia de notificación guardada en Supabase.', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudieron guardar las preferencias.',
        'error'
      );
    } finally {
      setSavingPref(false);
    }
  };

  const handleUpdatePref = async (
    key: 'in_app' | 'email_summary' | 'reminder_48h',
    value: boolean
  ) => {
    if (isSupabaseAuth) return;
    const nextPrefs = {
      ...currentUser.notification_preferences,
      [key]: value,
    };

    const nowIso = new Date().toISOString();
    await updateDatabase((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) =>
        p.id === currentUser.id
          ? {
              ...p,
              notification_preferences: nextPrefs,
              updated_at: nowIso,
            }
          : p
      ),
    }));
    showToast('Preferencia de notificación guardada.', 'success');
  };

  const handleThemeSelect = async (nextTheme: ThemePreference) => {
    if (isSupabaseAuth) {
      const previousTheme = confirmedThemeRef.current;
      await executeThemePreferenceChange({
        nextTheme,
        previousTheme,
        seqRef: themeRequestSeqRef,
        applyVisualTheme: setTheme,
        getFallbackTheme: () => confirmedThemeRef.current,
        persist: async (selected) => {
          await updateSupabasePreferences({
            themePreference: selected,
          });
        },
        onSuccess: () => {
          showToast('Preferencia de apariencia guardada en Supabase.', 'success');
        },
        onError: (err) => {
          showToast(
            err instanceof Error ? err.message : 'No se pudo guardar la apariencia.',
            'error'
          );
        },
      });
      return;
    }

    setTheme(nextTheme);
    await updateDatabase((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) =>
        p.id === currentUser.id ? { ...p, theme_preference: nextTheme } : p
      ),
    }));
  };

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await logout();
      navigate('/login', { replace: true });
    } catch (err) {
      navigate('/login', { replace: true });
      showToast(
        'Sesión local cerrada con advertencia',
        'error',
        err instanceof Error
          ? err.message
          : 'Se limpiaron los datos locales, pero no fue posible confirmar el cierre remoto.'
      );
    } finally {
      setSigningOut(false);
    }
  };

  const handleGlobalLogout = async () => {
    if (signingOutGlobal) return;
    setSigningOutGlobal(true);
    try {
      await logout({ scope: 'global' });
      setConfirmGlobalLogoutOpen(false);
      navigate('/login', { replace: true });
      showToast(
        'Sesión cerrada en este dispositivo',
        'success',
        'Se solicitó la revocación de tus demás sesiones de Viña Connect.'
      );
    } catch (err) {
      setConfirmGlobalLogoutOpen(false);
      navigate('/login', { replace: true });
      showToast(
        'Sesión local cerrada con advertencia',
        'warning',
        err instanceof Error
          ? err.message
          : 'No fue posible confirmar la revocación de tus demás sesiones.'
      );
    } finally {
      setSigningOutGlobal(false);
    }
  };

  const handleRequestReauthCode = async () => {
    if (!isSupabaseAuth || requestingNonce || reauthCooldown > 0) return;
    setSecurityError(null);
    setRequestingNonce(true);
    try {
      await requestPasswordReauthentication();
      setRequiresReauthNonce(true);
      setReauthCooldown(EMAIL_RESEND_COOLDOWN_SECONDS);
      showToast(
        'Código de verificación enviado',
        'success',
        'Revisa tu correo electrónico (y carpeta de spam) para obtener el código de 8 dígitos.'
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo solicitar el código de verificación de 8 dígitos.';
      setSecurityError(msg);
      showToast(msg, 'error');
    } finally {
      setRequestingNonce(false);
    }
  };

  const handleSecuritySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSupabaseAuth || securityInFlightRef.current) return;

    setSecurityError(null);
    setSecuritySuccess(null);

    const validationError = validatePasswordWithConfirmation(newPassword, confirmNewPassword);
    if (validationError) {
      setSecurityError(validationError);
      showToast(validationError, 'error');
      return;
    }

    if (requiresReauthNonce && !reauthNonce.trim()) {
      const msg = 'Ingresa el código de verificación de 8 dígitos enviado a tu correo.';
      setSecurityError(msg);
      showToast(msg, 'error');
      return;
    }

    securityInFlightRef.current = true;
    setUpdatingPassword(true);
    try {
      await updateSupabasePassword(
        newPassword,
        requiresReauthNonce ? reauthNonce.trim() : undefined
      );
      setNewPassword('');
      setConfirmNewPassword('');
      setReauthNonce('');
      setRequiresReauthNonce(false);
      const successMsg = authPasswordStatus.isGoogleOnly
        ? 'Contraseña de acceso establecida correctamente. Puedes seguir entrando con Google o usar tu correo y contraseña; tu sesión actual se mantiene activa.'
        : 'Contraseña actualizada correctamente. Tu sesión actual y tus permisos permanecen activos.';
      setSecuritySuccess(successMsg);
      showToast(
        authPasswordStatus.isGoogleOnly
          ? 'Contraseña establecida correctamente.'
          : 'Contraseña actualizada correctamente.',
        'success'
      );
    } catch (err) {
      const rawMsg =
        err instanceof Error ? err.message : 'No se pudo actualizar la contraseña.';

      if (isReauthenticationRequiredError(rawMsg) && !requiresReauthNonce) {
        setRequiresReauthNonce(true);
        if (reauthCooldown <= 0) {
          setRequestingNonce(true);
          try {
            await requestPasswordReauthentication();
            setReauthCooldown(EMAIL_RESEND_COOLDOWN_SECONDS);
            setSecurityError(
              'Por seguridad, enviamos un código de verificación de 8 dígitos a tu correo electrónico. Ingrésalo abajo para confirmar el cambio de contraseña.'
            );
            showToast(
              'Verificación requerida',
              'info',
              'Enviamos un código de 8 dígitos a tu correo para confirmar el cambio.'
            );
          } catch (reauthErr) {
            setSecurityError(
              reauthErr instanceof Error
                ? reauthErr.message
                : 'Se requiere verificar tu identidad, pero no pudimos enviar el código en este momento.'
            );
          } finally {
            setRequestingNonce(false);
          }
        } else {
          setSecurityError(
            'Ingresa el código de verificación de 8 dígitos ya enviado a tu correo electrónico.'
          );
        }
      } else {
        setSecurityError(rawMsg);
        showToast(rawMsg, 'error');
      }
    } finally {
      setUpdatingPassword(false);
      securityInFlightRef.current = false;
    }
  };

  const safeAvatarPreview =
    avatarUrl.trim() && isValidHttpUrlOrEmpty(avatarUrl) ? avatarUrl.trim() : null;
  const meetsSecurityMinLength = newPassword.length >= PASSWORD_MIN_LENGTH;

  return (
    <AppShell
      title="Mi perfil"
      subtitle="Datos personales, apariencia y preferencias de notificación"
      headerActions={
        <button
          type="button"
          disabled={signingOut}
          onClick={() => void handleLogout()}
          className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong text-light-error font-label text-label-md hover:bg-light-error-container/20 disabled:opacity-50"
        >
          <LogOut className="w-4 h-4" />
          <span>{signingOut ? 'Cerrando sesión...' : 'Cerrar sesión'}</span>
        </button>
      }
      maxWidthClass="max-w-3xl"
    >
      <div className="flex flex-col gap-gutter-lg">
        {/* Datos personales */}
        <form
          onSubmit={(e) => void handleSaveProfile(e)}
          className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-gutter-sm">
              {safeAvatarPreview ? (
                <img
                  src={safeAvatarPreview}
                  alt={currentUser.full_name}
                  className="w-12 h-12 rounded-full object-cover border border-light-outline dark:border-dark-outline"
                />
              ) : (
                <div className="w-12 h-12 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container flex items-center justify-center">
                  <User className="w-5 h-5" />
                </div>
              )}
              <div>
                <h2 className="font-title text-title-lg">{currentUser.full_name}</h2>
                <p className="text-body-md text-light-on-surface-muted">
                  {currentUser.email}
                  {isSupabaseAuth && (
                    <span className="ml-2 text-label-sm">(correo gestionado por Auth)</span>
                  )}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-1">
              {roleLabels.map((lbl) => (
                <span
                  key={lbl}
                  className="px-gutter-sm py-0.5 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container font-label text-label-sm"
                >
                  {lbl}
                </span>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Nombre completo</span>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
              />
            </label>
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">URL del avatar (opcional)</span>
              <input
                type="url"
                value={avatarUrl}
                onChange={(e) => setAvatarUrl(e.target.value)}
                placeholder="https://..."
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
              />
            </label>
            {!isSupabaseAuth && (
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">Teléfono</span>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+56 9 ..."
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md"
                />
              </label>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>{savingProfile ? 'Guardando...' : 'Guardar datos'}</span>
            </button>
          </div>
        </form>

        {/* Ministerios y funciones habilitadas (solo lectura para servidor) */}
        <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-title text-title-md">Mis ministerios y funciones habilitadas</h2>
            {isSupabaseMinistries ? (
              <span className="px-gutter-sm py-0.5 rounded bg-light-success-container dark:bg-dark-success-container text-label-sm font-label text-light-on-success-container dark:text-dark-on-success-container">
                Supabase
              </span>
            ) : (
              isDemoMode && (
                <span className="px-gutter-sm py-0.5 rounded bg-light-surface-subtle dark:bg-dark-surface text-label-sm font-label text-light-on-surface-muted">
                  Módulo en demostración
                </span>
              )
            )}
          </div>
          <p className="text-label-md text-light-on-surface-muted">
            Las funciones habilitadas son configuradas por el líder de cada ministerio.
          </p>
          {isSupabaseMinistries ? (
            sbMinistriesLoading ? (
              <p className="text-body-md text-light-on-surface-muted">
                Consultando tus ministerios y funciones en Supabase...
              </p>
            ) : sbMinistriesError ? (
              <p className="text-body-md text-light-error dark:text-dark-error">
                {sbMinistriesError.message}
              </p>
            ) : mySupabaseMinistries.length === 0 ? (
              <p className="text-body-md text-light-on-surface-muted">
                Aún no participas en un ministerio activo.
              </p>
            ) : (
              <div className="divide-y divide-light-outline dark:divide-dark-outline text-body-md">
                {mySupabaseMinistries.map((m) => {
                  const enabledRoles = sbUserRoles
                    .filter(
                      (u) =>
                        u.user_id === currentUser.id &&
                        u.ministry_id === m.id &&
                        u.status === 'active'
                    )
                    .map(
                      (u) =>
                        sbRoles.find(
                          (r) => r.id === u.service_role_id && r.status === 'active'
                        )?.name
                    )
                    .filter(Boolean);
                  return (
                    <div key={m.id} className="py-gutter-xs flex flex-wrap justify-between gap-2">
                      <span className="font-medium">{m.name}</span>
                      <span className="text-light-on-surface-muted">
                        {enabledRoles.length > 0
                          ? enabledRoles.join(', ')
                          : 'Sin funciones habilitadas'}
                      </span>
                    </div>
                  );
                })}
              </div>
            )
          ) : myDemoMinistries.length === 0 ? (
            <p className="text-body-md text-light-on-surface-muted">
              Aún no participas en un ministerio activo.
            </p>
          ) : (
            <div className="divide-y divide-light-outline dark:divide-dark-outline text-body-md">
              {myDemoMinistries.map((m) => {
                const enabledRoles = (db?.userServiceRoles ?? [])
                  .filter(
                    (u) =>
                      u.profile_id === currentUser.id && u.ministry_id === m.id && u.enabled
                  )
                  .map((u) => db?.serviceRoles.find((r) => r.id === u.service_role_id)?.name)
                  .filter(Boolean);
                return (
                  <div key={m.id} className="py-gutter-xs flex flex-wrap justify-between gap-2">
                    <span className="font-medium">{m.name}</span>
                    <span className="text-light-on-surface-muted">
                      {enabledRoles.length > 0 ? enabledRoles.join(', ') : 'Sin funciones habilitadas'}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Apariencia */}
        <section
          id="apariencia"
          className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-sm scroll-mt-20"
        >
          <h2 className="font-title text-title-md">Apariencia</h2>
          <div className="grid grid-cols-3 gap-gutter-sm">
            {(
              [
                { key: 'light', label: 'Modo claro' },
                { key: 'dark', label: 'Modo oscuro' },
                { key: 'system', label: 'Automático' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => void handleThemeSelect(opt.key)}
                className={`p-gutter-sm rounded-lg border text-center font-label text-label-md ${
                  theme === opt.key
                    ? 'border-2 border-light-primary bg-light-primary-container/30 dark:bg-dark-primary-container/30'
                    : 'border-light-outline dark:border-dark-outline'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        {/* Preferencias de notificación */}
        <section
          id="preferencias"
          className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-sm scroll-mt-20"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-title text-title-md">Preferencias de notificación</h2>
            {isSupabaseAuth && (
              <span className="px-gutter-sm py-0.5 rounded bg-light-success-container dark:bg-dark-success-container text-label-sm font-label text-light-on-success-container dark:text-dark-on-success-container">
                Supabase
              </span>
            )}
          </div>

          {isSupabaseAuth ? (
            <>
              <label className="flex items-start justify-between gap-gutter-md py-gutter-xs cursor-pointer">
                <div>
                  <span className="font-medium block">
                    Correos de coordinación ministerial
                  </span>
                  <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted block">
                    Controla el envío por correo de publicaciones de planificación, nuevas asignaciones, cambios en turnos, cancelaciones, reemplazos y solicitudes de cobertura (sujeto a la activación del motor de correos).
                  </span>
                </div>
                <input
                  type="checkbox"
                  disabled={savingPref}
                  checked={currentUser.notification_preferences.email_enabled ?? true}
                  onChange={(e) => void handleUpdateSupabasePref('email_enabled', e.target.checked)}
                  className="mt-1 rounded text-light-primary"
                />
              </label>

              <label className="flex items-start justify-between gap-gutter-md py-gutter-xs cursor-pointer border-t border-light-outline dark:border-dark-outline pt-gutter-sm">
                <div>
                  <span className="font-medium block">
                    Recordatorios previos a tus turnos
                  </span>
                  <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted block">
                    Controla los recordatorios automáticos de servicio antes de cada participación publicada, tanto en tu bandeja interna como por correo electrónico cuando los correos ministeriales estén activos.
                  </span>
                </div>
                <input
                  type="checkbox"
                  disabled={savingPref}
                  checked={currentUser.notification_preferences.reminders_enabled ?? true}
                  onChange={(e) =>
                    void handleUpdateSupabasePref('reminders_enabled', e.target.checked)
                  }
                  className="mt-1 rounded text-light-primary"
                />
              </label>

              <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/60 dark:bg-dark-surface/60 p-gutter-sm text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted flex flex-col gap-1.5">
                <p className="font-label text-light-on-surface dark:text-dark-on-surface">
                  Qué controla cada comunicación
                </p>
                <p>
                  • <strong>Correos de autenticación y seguridad (independientes):</strong> desactivar los correos ministeriales <strong>no</strong> afecta la confirmación de cuenta, la recuperación de contraseña ni los avisos de seguridad de acceso.
                </p>
                <p>
                  • <strong>Avisos operativos internos en la plataforma (siempre visibles):</strong> las publicaciones, cambios en turnos, cancelaciones y solicitudes de reemplazo permanecen disponibles en tu centro de notificaciones aunque desactives correos o recordatorios.
                </p>
                <p>
                  • <strong>Estado del correo automático:</strong> la integración con Resend y el motor de backend están desplegados; la automatización de correos ministeriales se habilitará una vez completada la activación controlada.
                </p>
              </div>
            </>
          ) : (
            <>
              <label className="flex items-center justify-between py-gutter-xs">
                <span>Notificaciones dentro de la aplicación</span>
                <input
                  type="checkbox"
                  checked={currentUser.notification_preferences.in_app}
                  onChange={(e) => void handleUpdatePref('in_app', e.target.checked)}
                  className="rounded text-light-primary"
                />
              </label>
              <label className="flex items-center justify-between py-gutter-xs">
                <span>Resumen agrupado de turnos por correo</span>
                <input
                  type="checkbox"
                  checked={currentUser.notification_preferences.email_summary}
                  onChange={(e) => void handleUpdatePref('email_summary', e.target.checked)}
                  className="rounded text-light-primary"
                />
              </label>
              <label className="flex items-center justify-between py-gutter-xs">
                <span>Recordatorios 48 h antes del servicio</span>
                <input
                  type="checkbox"
                  checked={currentUser.notification_preferences.reminder_48h}
                  onChange={(e) => void handleUpdatePref('reminder_48h', e.target.checked)}
                  className="rounded text-light-primary"
                />
              </label>
            </>
          )}
        </section>

        {/* Seguridad y contraseña */}
        <section
          id="seguridad"
          className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md scroll-mt-20"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-gutter-xs">
              <ShieldCheck className="w-5 h-5 text-light-primary shrink-0" />
              <h2 className="font-title text-title-md">
                {authPasswordStatus.isGoogleOnly
                  ? 'Seguridad y contraseña de acceso'
                  : 'Seguridad y cambio de contraseña'}
              </h2>
            </div>
            {isSupabaseAuth && (
              <span className="px-gutter-sm py-0.5 rounded bg-light-success-container dark:bg-dark-success-container text-label-sm font-label text-light-on-success-container dark:text-dark-on-success-container">
                Supabase Auth
              </span>
            )}
          </div>

          {!isSupabaseAuth ? (
            <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              La administración y actualización de contraseñas reales se habilita únicamente cuando la aplicación opera conectada a Supabase Auth.
            </p>
          ) : (
            <>
              <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/60 dark:bg-dark-surface/60 p-gutter-sm text-label-md text-light-on-surface-muted dark:text-zinc-300 flex flex-col gap-1">
                {authPasswordStatus.isGoogleOnly ? (
                  <>
                    <p className="font-label text-light-on-surface dark:text-dark-on-surface">
                      Cuenta iniciada con Google OAuth (sin contraseña local configurada)
                    </p>
                    <p>
                      Puedes establecer una contraseña de acceso adicional para tu correo{' '}
                      <strong>{currentUser.email}</strong>. Tu acceso mediante Google seguirá funcionando igual y tus permisos no cambian.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="font-label text-light-on-surface dark:text-dark-on-surface">
                      Protección de cambio seguro de contraseña activa
                    </p>
                    <p>
                      Define una nueva contraseña de al menos {PASSWORD_MIN_LENGTH} caracteres. Si Supabase solicita reautenticación por antigüedad de sesión, te enviaremos un código temporal de 8 dígitos a tu correo para confirmar el cambio.
                    </p>
                  </>
                )}
              </div>

              {securityError && (
                <div
                  role="alert"
                  className="rounded border border-light-error bg-light-error-container/30 text-light-on-error-container p-gutter-sm flex items-start gap-gutter-xs text-label-md"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-light-error" />
                  <span>{securityError}</span>
                </div>
              )}

              {securitySuccess && (
                <div
                  role="status"
                  className="rounded border border-light-success bg-light-success-container/30 text-light-on-success-container p-gutter-sm flex items-start gap-gutter-xs text-label-md"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-light-success" />
                  <span>{securitySuccess}</span>
                </div>
              )}

              <form onSubmit={(e) => void handleSecuritySubmit(e)} className="flex flex-col gap-gutter-md" noValidate>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
                  <div className="flex flex-col gap-gutter-xs">
                    <label htmlFor="profile-new-password" className="font-label text-label-md">
                      Nueva contraseña
                    </label>
                    <div className="relative flex items-center">
                      <Lock className="w-4 h-4 absolute left-3 text-light-on-surface-muted pointer-events-none" />
                      <input
                        id="profile-new-password"
                        type={showNewPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        placeholder={`Mínimo ${PASSWORD_MIN_LENGTH} caracteres`}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="w-full rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface pl-10 pr-10 py-gutter-xs text-body-md"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((prev) => !prev)}
                        aria-label="Mostrar u ocultar nueva contraseña"
                        className="absolute right-3 text-light-on-surface-muted hover:text-light-on-surface"
                      >
                        {showNewPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col gap-gutter-xs">
                    <label htmlFor="profile-confirm-password" className="font-label text-label-md">
                      Confirmar nueva contraseña
                    </label>
                    <div className="relative flex items-center">
                      <Lock className="w-4 h-4 absolute left-3 text-light-on-surface-muted pointer-events-none" />
                      <input
                        id="profile-confirm-password"
                        type={showConfirmNewPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        placeholder="Repite tu nueva contraseña"
                        value={confirmNewPassword}
                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                        className="w-full rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface pl-10 pr-10 py-gutter-xs text-body-md"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmNewPassword((prev) => !prev)}
                        aria-label="Mostrar u ocultar confirmación de nueva contraseña"
                        className="absolute right-3 text-light-on-surface-muted hover:text-light-on-surface"
                      >
                        {showConfirmNewPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 text-label-sm text-light-on-surface-muted dark:text-zinc-300">
                  <Check
                    className={`w-3.5 h-3.5 shrink-0 ${
                      meetsSecurityMinLength
                        ? 'text-light-success dark:text-dark-success'
                        : 'text-light-on-surface-muted opacity-40'
                    }`}
                  />
                  <span>
                    Mínimo {PASSWORD_MIN_LENGTH} caracteres (admite contraseñas largas y pegado desde gestores).
                  </span>
                </div>

                {requiresReauthNonce && (
                  <div className="rounded-lg border border-light-primary bg-light-primary-container/20 dark:bg-dark-primary-container/20 p-gutter-md flex flex-col gap-gutter-sm">
                    <div className="flex items-center gap-gutter-xs font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
                      <KeyRound className="w-4 h-4 text-light-primary shrink-0" />
                      <span>Verificación con código de 8 dígitos</span>
                    </div>
                    <p className="text-label-md text-light-on-surface-muted dark:text-zinc-300">
                      Ingresa el <strong>código temporal de 8 dígitos</strong> enviado a{' '}
                      <strong>{currentUser.email}</strong> (revisa también spam).{' '}
                      <strong>No escribas tu contraseña en este campo.</strong>
                    </p>
                    <div className="flex flex-col sm:flex-row gap-gutter-sm">
                      <input
                        id="profile-reauth-nonce"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        placeholder="Código de 8 dígitos"
                        value={reauthNonce}
                        onChange={(e) => setReauthNonce(e.target.value.replace(/\s+/g, ''))}
                        className="flex-1 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-xs text-body-md tracking-wider"
                      />
                      <button
                        type="button"
                        disabled={requestingNonce || reauthCooldown > 0}
                        onClick={() => void handleRequestReauthCode()}
                        className="inline-flex items-center justify-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md hover:bg-light-surface-subtle dark:hover:bg-dark-surface disabled:opacity-50"
                      >
                        <RefreshCw className={`w-4 h-4 ${requestingNonce ? 'animate-spin' : ''}`} />
                        <span>
                          {requestingNonce
                            ? 'Enviando...'
                            : reauthCooldown > 0
                            ? `Reenviar en ${reauthCooldown}s`
                            : 'Reenviar código'}
                        </span>
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  {requiresReauthNonce ? (
                    <button
                      type="button"
                      onClick={() => {
                        setRequiresReauthNonce(false);
                        setReauthNonce('');
                        setSecurityError(null);
                      }}
                      className="font-label text-label-md text-light-on-surface-muted hover:text-light-on-surface underline underline-offset-4"
                    >
                      Cancelar verificación temporal
                    </button>
                  ) : (
                    <span className="text-label-sm text-light-on-surface-muted">
                      ¿Olvidaste tu contraseña actual? Usa «¿Olvidaste tu contraseña?» al iniciar sesión.
                    </span>
                  )}

                  <button
                    type="submit"
                    disabled={updatingPassword || requestingNonce}
                    className="inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-50"
                  >
                    <Lock className="w-4 h-4" />
                    <span>
                      {updatingPassword
                        ? 'Actualizando...'
                        : requiresReauthNonce
                        ? 'Confirmar actualización de contraseña'
                        : authPasswordStatus.isGoogleOnly
                        ? 'Establecer contraseña de acceso'
                        : 'Cambiar contraseña'}
                    </span>
                  </button>
                </div>
              </form>

              <div className="border-t border-light-outline dark:border-dark-outline pt-gutter-md flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <h3 className="font-title text-body-md font-medium text-light-on-surface dark:text-dark-on-surface">
                    Sesiones activas
                  </h3>
                  <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                    El cierre de sesión habitual afecta solo a este dispositivo. Si utilizaste un equipo compartido o perdiste acceso a otro dispositivo, puedes revocar tus demás sesiones.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={signingOutGlobal}
                  onClick={() => setConfirmGlobalLogoutOpen(true)}
                  className="inline-flex items-center justify-center gap-1.5 px-gutter-md py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface font-label text-label-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-subtle dark:hover:bg-dark-surface-subtle disabled:opacity-50 shrink-0"
                >
                  <LogOut className="w-4 h-4 shrink-0" />
                  <span>Cerrar sesión en todos los dispositivos</span>
                </button>
              </div>
            </>
          )}
        </section>

        {/* Controles exclusivos del modo demostración */}
        {isDemoMode && !isSupabaseAuth && (
          <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-sm">
            <h2 className="font-title text-title-md">Opciones de entorno de demostración</h2>
            <p className="text-body-md text-light-on-surface-muted">
              Permite restaurar los datos locales de prueba (ministerios, eventos y turnos) o iniciar una organización local en blanco. No modifica la base de datos Supabase.
            </p>
            <div className="flex flex-wrap gap-gutter-sm pt-1">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(true)}
                className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong font-label text-label-md"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Restablecer datos demo</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmEmptyOpen(true)}
                className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong font-label text-label-md"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Probar iglesia vacía (0 ministerios)</span>
              </button>
            </div>
          </section>
        )}
      </div>

      <ConfirmDialog
        open={confirmResetOpen}
        title="Restablecer datos de demostración"
        description="Se restaurarán los 4 ministerios, 25 perfiles, eventos y turnos de ejemplo iniciales."
        confirmLabel="Restablecer"
        onCancel={() => setConfirmResetOpen(false)}
        onConfirm={async () => {
          await resetDemoData();
          setConfirmResetOpen(false);
          showToast('Datos de demostración restaurados.', 'success');
        }}
      />

      <ConfirmDialog
        open={confirmEmptyOpen}
        title="Cargar organización vacía (0 ministerios)"
        description="Simulará una iglesia recién creada sin ministerios ni eventos para probar la creación desde cero."
        confirmLabel="Cargar iglesia vacía"
        destructive
        onCancel={() => setConfirmEmptyOpen(false)}
        onConfirm={async () => {
          await loadEmptyOrganization();
          setConfirmEmptyOpen(false);
          showToast('Organización inicializada en cero ministerios.', 'info');
          navigate('/admin');
        }}
      />
      <ConfirmDialog
        open={confirmGlobalLogoutOpen}
        title="Cerrar sesión en todos los dispositivos"
        description="Se cerrará tu sesión en este dispositivo y se revocarán tus demás sesiones de Viña Connect. Deberás volver a iniciar sesión para acceder."
        confirmLabel="Cerrar todas las sesiones"
        cancelLabel="Cancelar"
        destructive
        isLoading={signingOutGlobal}
        onCancel={() => {
          if (!signingOutGlobal) setConfirmGlobalLogoutOpen(false);
        }}
        onConfirm={() => void handleGlobalLogout()}
      />
    </AppShell>
  );
};
