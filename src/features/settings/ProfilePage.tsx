import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { LogOut, RefreshCw, RotateCcw, Save, User } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { usePlatform } from '../../contexts/PlatformContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { useSupabaseMinistries } from '../../hooks/useSupabaseMinistries';
import { getUserRoleSummaryLabels } from '../../services/permissions';
import { isValidHttpUrlOrEmpty } from '../../services/supabase/supabaseAuthService';
import type { ThemePreference } from '../../types/domain';

export const ProfilePage: React.FC = () => {
  const {
    db,
    currentUser,
    currentPermissions,
    isDemoMode,
    isSupabaseAuth,
    isSupabaseMinistries,
    logout,
    updateDatabase,
    updateSupabaseProfile,
    updateSupabasePreferences,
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
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [confirmEmptyOpen, setConfirmEmptyOpen] = useState(false);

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
    setTheme(nextTheme);
    if (isSupabaseAuth) {
      try {
        await updateSupabasePreferences({
          themePreference: nextTheme,
        });
        showToast('Preferencia de apariencia guardada en Supabase.', 'success');
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'No se pudo guardar la apariencia.',
          'error'
        );
      }
      return;
    }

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
      showToast(
        'No se pudo cerrar sesión',
        'error',
        err instanceof Error ? err.message : 'Intenta nuevamente en unos segundos.'
      );
    } finally {
      setSigningOut(false);
    }
  };

  const safeAvatarPreview =
    avatarUrl.trim() && isValidHttpUrlOrEmpty(avatarUrl) ? avatarUrl.trim() : null;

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
                  <span className="font-medium block">Recibir correos electrónicos</span>
                  <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted block">
                    Preferencia personal (`email_enabled`) para resúmenes y avisos por correo.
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

              <label className="flex items-start justify-between gap-gutter-md py-gutter-xs cursor-pointer">
                <div>
                  <span className="font-medium block">
                    Recibir recordatorios de servicio (48 h antes)
                  </span>
                  <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted block">
                    Preferencia personal (`reminders_enabled`) para recordatorios previos a tus turnos publicados.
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

              <div className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle/60 dark:bg-dark-surface/60 p-gutter-sm text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted flex flex-col gap-1">
                <p className="font-label text-light-on-surface dark:text-dark-on-surface">
                  Alcance de avisos y notificaciones
                </p>
                <p>
                  • <strong>Avisos operativos internos en la app (siempre activos):</strong> nuevas asignaciones, cambios en turnos, cancelaciones y solicitudes de reemplazo permanecen visibles en tu bandeja aunque desactives los recordatorios.
                </p>
                <p>
                  • <strong>Recordatorios programados (48 h) y correos:</strong> corresponden a preferencias guardadas en <code>profile_private.notification_preferences</code>. Los recordatorios automáticos dependen de Supabase Cron y los correos externos dependen de la futura integración con Resend.
                </p>
                <p>
                  • <strong>Sin notificaciones push del navegador:</strong> esta plataforma no utiliza Web Push ni Firebase Cloud Messaging en esta etapa.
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
    </AppShell>
  );
};
