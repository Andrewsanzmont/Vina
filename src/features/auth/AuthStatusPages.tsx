import React, { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  LogOut,
  MailCheck,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { AuthLayout } from './AuthLayout';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { EMAIL_RESEND_COOLDOWN_SECONDS } from '../../services/supabase/supabaseAuthService';
import type { ThemePreference } from '../../types/domain';
import { useTheme } from '../../contexts/ThemeContext';

const StatusSignOutButton: React.FC<{
  label?: string;
  variant?: 'primary' | 'secondary';
}> = ({ label = 'Cerrar sesión', variant = 'secondary' }) => {
  const { logout } = usePlatform();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await logout();
      navigate('/login', { replace: true });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'No se pudo cerrar sesión',
        description:
          err instanceof Error
            ? err.message
            : 'Ocurrió un error al cerrar sesión. Intenta nuevamente.',
      });
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <button
      type="button"
      disabled={signingOut}
      onClick={() => void handleSignOut()}
      className={
        variant === 'primary'
          ? 'w-full inline-flex items-center justify-center gap-gutter-xs py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:opacity-90 disabled:opacity-50'
          : 'w-full inline-flex items-center justify-center gap-gutter-xs py-gutter-sm rounded border border-light-outline-strong dark:border-dark-outline-strong text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-subtle dark:hover:bg-dark-surface font-label text-label-md disabled:opacity-50'
      }
    >
      <LogOut className="w-4 h-4" />
      <span>{signingOut ? 'Cerrando sesión...' : label}</span>
    </button>
  );
};

export { ResetPasswordPage } from './ResetPasswordPage';

export const VerifyEmailPage: React.FC = () => {
  const { currentUser, isSupabaseAuth, resendSignupConfirmation, updateDatabase } = usePlatform();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [emailInput, setEmailInput] = useState(currentUser?.email ?? '');
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [resendDone, setResendDone] = useState(false);
  const [resendError, setResendError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const handleConfirmDemoEmail = async () => {
    if (isSupabaseAuth) {
      navigate('/login');
      return;
    }
    if (currentUser) {
      await updateDatabase((prev) => ({
        ...prev,
        profiles: prev.profiles.map((p) =>
          p.id === currentUser.id ? { ...p, email_verified: true } : p
        ),
      }));
    }
    showToast({ variant: 'success', title: 'Correo verificado' });
    navigate('/onboarding');
  };

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSupabaseAuth || inFlightRef.current || cooldown > 0) return;
    setResendError(null);
    setResendDone(false);
    inFlightRef.current = true;
    setResending(true);
    try {
      await resendSignupConfirmation(emailInput);
      setResendDone(true);
      setCooldown(EMAIL_RESEND_COOLDOWN_SECONDS);
      showToast({
        variant: 'success',
        title: 'Correo de confirmación reenviado',
        description: 'Revisa tu bandeja de entrada y carpeta de spam.',
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo reenviar el correo de confirmación.';
      setResendError(msg);
      showToast({ variant: 'error', title: 'Error', description: msg });
    } finally {
      setResending(false);
      inFlightRef.current = false;
    }
  };

  return (
    <AuthLayout>
      <div className="w-full max-w-md rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-xl text-center flex flex-col gap-gutter-md">
        <div className="mx-auto w-12 h-12 rounded-full bg-light-primary-container text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container flex items-center justify-center">
          <MailCheck className="w-6 h-6" />
        </div>
        <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
          Verifica tu correo electrónico
        </h1>
        <p className="text-body-md text-light-on-surface-muted dark:text-zinc-300">
          {isSupabaseAuth
            ? 'Para iniciar sesión primero debes confirmar tu correo electrónico desde el enlace enviado al registrarte. Recuerda revisar tu carpeta de spam y esperar luego la validación del administrador.'
            : (
              <>
                Enviamos un correo de confirmación a{' '}
                <strong className="text-light-on-surface dark:text-dark-on-surface">
                  {currentUser?.email ?? 'tu dirección registrada'}
                </strong>
                . Confirma tu correo para continuar con la configuración inicial.
              </>
            )}
        </p>

        {isSupabaseAuth ? (
          <form onSubmit={(e) => void handleResend(e)} className="flex flex-col gap-gutter-sm text-left" noValidate>
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Correo registrado</span>
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                required
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="nombre@vinalosangeles.cl"
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-md py-gutter-sm text-body-md"
              />
            </label>

            {resendError && (
              <div
                role="alert"
                className="rounded border border-light-error bg-light-error-container/30 text-light-on-error-container p-gutter-sm flex items-start gap-gutter-xs text-label-md"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-light-error" />
                <span>{resendError}</span>
              </div>
            )}

            {resendDone && (
              <div className="rounded border border-light-success bg-light-success-container/30 text-light-on-success-container p-gutter-sm flex items-start gap-gutter-xs text-label-md">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-light-success" />
                <span>
                  Si la cuenta existe y sigue pendiente de confirmación, recibirás un nuevo enlace en tu correo (revisa también spam).
                </span>
              </div>
            )}

            <button
              type="submit"
              disabled={resending || cooldown > 0}
              className="w-full inline-flex items-center justify-center gap-gutter-xs py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:opacity-90 disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${resending ? 'animate-spin' : ''}`} />
              <span>
                {resending
                  ? 'Reenviando...'
                  : cooldown > 0
                  ? `Reenviar correo en ${cooldown}s`
                  : 'Reenviar correo de confirmación'}
              </span>
            </button>
            <Link
              to="/login"
              className="w-full text-center py-gutter-sm rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
            >
              Volver a iniciar sesión
            </Link>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => void handleConfirmDemoEmail()}
            className="w-full py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-lg"
          >
            Continuar a configuración inicial
          </button>
        )}
      </div>
    </AuthLayout>
  );
};

export const OnboardingPage: React.FC = () => {
  const {
    currentUser,
    isAuthLoading,
    isSupabaseAuth,
    updateDatabase,
    updateSupabaseProfile,
    updateSupabasePreferences,
  } = usePlatform();
  const { setTheme } = useTheme();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState(currentUser?.full_name ?? '');
  const [phone, setPhone] = useState(currentUser?.phone ?? '');
  const [themePref, setThemePref] = useState<ThemePreference>(
    currentUser?.theme_preference ?? 'light'
  );
  const [emailSummary, setEmailSummary] = useState(true);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      navigate('/login');
      return;
    }
    const previousTheme = currentUser.theme_preference;
    setTheme(themePref);
    if (isSupabaseAuth) {
      try {
        if (fullName.trim()) {
          await updateSupabaseProfile({
            fullName: fullName.trim(),
            avatarUrl: currentUser.avatar_url ?? '',
          });
        }
        await updateSupabasePreferences({
          themePreference: themePref,
          notificationPreferences: {
            ...currentUser.notification_preferences,
            email_summary: emailSummary,
          },
        });
      } catch (err) {
        setTheme(previousTheme);
        showToast({
          variant: 'error',
          title: 'Error al guardar configuración',
          description: err instanceof Error ? err.message : 'Intenta nuevamente.',
        });
        return;
      }
    } else {
      await updateDatabase((prev) => ({
        ...prev,
        profiles: prev.profiles.map((p) =>
          p.id === currentUser.id
            ? {
                ...p,
                phone: phone.trim() || undefined,
                theme_preference: themePref,
                notification_preferences: {
                  ...p.notification_preferences,
                  email_summary: emailSummary,
                },
                onboarding_completed: true,
                updated_at: new Date().toISOString(),
              }
            : p
        ),
      }));
    }

    showToast({ variant: 'success', title: 'Perfil inicial configurado' });
    if (currentUser.account_status === 'active') {
      navigate('/inicio', { replace: true });
    } else {
      navigate('/pending-validation', { replace: true });
    }
  };

  if (isAuthLoading) {
    return (
      <AuthLayout>
        <div className="text-body-md text-light-on-surface-muted">Cargando Viña Connect...</div>
      </AuthLayout>
    );
  }

  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }

  return (
    <AuthLayout>
      <div className="w-full max-w-md rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-xl flex flex-col gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
            Configuración inicial
          </h1>
          <p className="text-body-md text-light-on-surface-muted dark:text-zinc-300">
            Personaliza tus preferencias antes de comenzar.
          </p>
        </div>
        <form onSubmit={(e) => void handleSave(e)} className="flex flex-col gap-gutter-md">
          {isSupabaseAuth ? (
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Nombre completo</span>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="rounded border border-light-outline-strong px-gutter-md py-gutter-sm text-body-md bg-light-surface dark:bg-dark-surface"
              />
            </label>
          ) : (
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Teléfono de contacto (opcional)</span>
              <input
                type="tel"
                placeholder="+56 9 1234 5678"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="rounded border border-light-outline-strong px-gutter-md py-gutter-sm text-body-md bg-light-surface dark:bg-dark-surface"
              />
            </label>
          )}
          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md">Apariencia preferida</span>
            <select
              value={themePref}
              onChange={(e) => setThemePref(e.target.value as ThemePreference)}
              className="rounded border border-light-outline-strong px-gutter-md py-gutter-sm text-body-md bg-light-surface dark:bg-dark-surface"
            >
              <option value="light">Claro (predeterminado)</option>
              <option value="dark">Oscuro</option>
              <option value="system">Automático según el dispositivo</option>
            </select>
          </label>
          <label className="flex items-center gap-gutter-sm">
            <input
              type="checkbox"
              checked={emailSummary}
              onChange={(e) => setEmailSummary(e.target.checked)}
              className="rounded border-light-outline-strong text-light-primary focus:ring-light-primary"
            />
            <span className="text-body-md">Recibir resúmenes de turnos publicados por correo</span>
          </label>
          <button
            type="submit"
            className="w-full py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-lg"
          >
            Finalizar configuración
          </button>
        </form>
      </div>
    </AuthLayout>
  );
};

export const PendingValidationPage: React.FC = () => {
  const {
    currentUser,
    membershipStatus,
    isAuthLoading,
    isDemoMode,
    isSupabaseAuth,
    switchDemoPersona,
    refreshAuthSession,
  } = usePlatform();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [checking, setChecking] = useState(false);

  if (isAuthLoading) {
    return (
      <AuthLayout>
        <div className="text-body-md text-light-on-surface-muted">Cargando Viña Connect...</div>
      </AuthLayout>
    );
  }

  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }

  if (membershipStatus === 'active') {
    return <Navigate to="/inicio" replace />;
  }

  if (membershipStatus === 'rejected') {
    return <Navigate to="/rejected" replace />;
  }

  if (membershipStatus === 'suspended') {
    return <Navigate to="/suspended" replace />;
  }

  if (membershipStatus === 'no_membership') {
    return <Navigate to="/no-membership" replace />;
  }

  const handleRefreshStatus = async () => {
    setChecking(true);
    try {
      const payload = await refreshAuthSession();
      if (!payload) {
        navigate('/login', { replace: true });
        return;
      }
      if (payload.membershipStatus === 'active') {
        showToast({ variant: 'success', title: '¡Tu cuenta ya fue validada!' });
        navigate('/inicio', { replace: true });
      } else if (payload.membershipStatus === 'rejected') {
        navigate('/rejected', { replace: true });
      } else if (payload.membershipStatus === 'suspended') {
        navigate('/suspended', { replace: true });
      } else if (payload.membershipStatus === 'no_membership') {
        navigate('/no-membership', { replace: true });
      } else {
        showToast({ variant: 'info', title: 'Tu cuenta aún está pendiente de validación.' });
      }
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Error al verificar estado',
        description: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setChecking(false);
    }
  };

  return (
    <AuthLayout>
      <div className="w-full max-w-md rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-xl text-center flex flex-col gap-gutter-md">
        <div className="mx-auto w-12 h-12 rounded-full bg-light-warning-container text-light-on-warning-container dark:bg-dark-warning-container dark:text-dark-on-warning-container flex items-center justify-center">
          <Clock className="w-6 h-6" />
        </div>
        <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
          Tu cuenta está esperando validación
        </h1>
        <p className="text-body-md text-light-on-surface-muted dark:text-zinc-300">
          Hola{currentUser ? `, ${currentUser.full_name}` : ''}. Un administrador de la Iglesia Viña Los Ángeles revisará tu registro antes de habilitar el acceso al calendario general y a los ministerios.
        </p>
        <div className="rounded border border-light-outline dark:border-dark-outline bg-light-surface-subtle dark:bg-dark-surface p-gutter-md text-left">
          <p className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
            ¿Qué puedes hacer mientras tanto?
          </p>
          <p className="text-body-md text-light-on-surface-muted dark:text-zinc-300 mt-1">
            En cuanto un administrador valide tu membresía, presiona «Verificar estado nuevamente» o recarga la aplicación para ingresar.
          </p>
        </div>

        <div className="flex flex-col gap-gutter-xs pt-gutter-xs">
          {isSupabaseAuth && (
            <button
              type="button"
              disabled={checking}
              onClick={() => void handleRefreshStatus()}
              className="w-full inline-flex items-center justify-center gap-gutter-xs py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
              <span>{checking ? 'Consultando estado...' : 'Verificar estado nuevamente'}</span>
            </button>
          )}
          {!isSupabaseAuth && isDemoMode && (
            <button
              type="button"
              onClick={() => {
                switchDemoPersona('10000000-0000-4000-8000-000000000001');
                navigate('/admin/validaciones');
              }}
              className="w-full py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md"
            >
              Probar como Administrador para validar esta cuenta
            </button>
          )}
          <StatusSignOutButton />
        </div>
      </div>
    </AuthLayout>
  );
};

export const RejectedAccountPage: React.FC = () => {
  const { currentUser, membershipStatus, isAuthLoading, isSupabaseAuth, refreshAuthSession } =
    usePlatform();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [checking, setChecking] = useState(false);

  if (isAuthLoading) {
    return (
      <AuthLayout>
        <div className="text-body-md text-light-on-surface-muted dark:text-zinc-300">
          Cargando Viña Connect...
        </div>
      </AuthLayout>
    );
  }

  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }

  if (membershipStatus === 'active') {
    return <Navigate to="/inicio" replace />;
  }

  return (
    <AuthLayout>
      <div className="w-full max-w-md rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-xl text-center flex flex-col gap-gutter-md">
        <div className="mx-auto w-12 h-12 rounded-full bg-light-error-container text-light-on-error-container dark:bg-dark-error-container dark:text-dark-on-error-container flex items-center justify-center">
          <XCircle className="w-6 h-6" />
        </div>
        <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
          Solicitud rechazada
        </h1>
        <p className="text-body-md text-light-on-surface-muted dark:text-zinc-300">
          La solicitud de acceso de{' '}
          <strong className="text-light-on-surface dark:text-dark-on-surface">
            {currentUser.full_name}
          </strong>{' '}
          fue rechazada por la administración de Iglesia Viña Los Ángeles.
        </p>
        <p className="text-body-md text-light-on-surface-muted dark:text-zinc-300">
          Si crees que corresponde a un error, ponte en contacto con tu líder o con la administración general.
        </p>
        <div className="flex flex-col gap-gutter-xs">
          {isSupabaseAuth && (
            <button
              type="button"
              disabled={checking}
              onClick={async () => {
                setChecking(true);
                try {
                  const payload = await refreshAuthSession();
                  if (!payload) {
                    navigate('/login', { replace: true });
                    return;
                  }
                  if (payload.membershipStatus === 'active') {
                    navigate('/inicio', { replace: true });
                  } else {
                    showToast({ variant: 'info', title: 'El estado de tu solicitud sigue rechazado.' });
                  }
                } catch (err) {
                  showToast({
                    variant: 'error',
                    title: 'Error al consultar estado',
                    description: err instanceof Error ? err.message : 'Intenta nuevamente.',
                  });
                } finally {
                  setChecking(false);
                }
              }}
              className="w-full inline-flex items-center justify-center gap-gutter-xs py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
              <span>{checking ? 'Consultando...' : 'Verificar estado nuevamente'}</span>
            </button>
          )}
          <StatusSignOutButton />
        </div>
      </div>
    </AuthLayout>
  );
};

export const NoMembershipPage: React.FC = () => {
  const { currentUser, membershipStatus, isAuthLoading } = usePlatform();

  if (isAuthLoading) {
    return (
      <AuthLayout>
        <div className="text-body-md text-light-on-surface-muted dark:text-zinc-300">
          Cargando Viña Connect...
        </div>
      </AuthLayout>
    );
  }

  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }

  if (membershipStatus === 'active') {
    return <Navigate to="/inicio" replace />;
  }

  return (
    <AuthLayout>
      <div className="w-full max-w-md rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-xl text-center flex flex-col gap-gutter-md">
        <div className="mx-auto w-12 h-12 rounded-full bg-light-error-container text-light-on-error-container dark:bg-dark-error-container dark:text-dark-on-error-container flex items-center justify-center">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
          Sin membresía en la organización
        </h1>
        <p className="text-body-md text-light-on-surface-muted dark:text-zinc-300">
          La cuenta{' '}
          <strong className="text-light-on-surface dark:text-dark-on-surface">
            {currentUser.email || 'actual'}
          </strong>{' '}
          no tiene una membresía registrada en Iglesia Viña Los Ángeles, por lo que no puede acceder a la plataforma interna.
        </p>
        <StatusSignOutButton label="Cerrar sesión e intentar con otra cuenta" variant="primary" />
      </div>
    </AuthLayout>
  );
};

export const SuspendedAccountPage: React.FC = () => {
  const { currentUser, membershipStatus, isAuthLoading } = usePlatform();

  if (isAuthLoading) {
    return (
      <AuthLayout>
        <div className="text-body-md text-light-on-surface-muted dark:text-zinc-300">
          Cargando Viña Connect...
        </div>
      </AuthLayout>
    );
  }

  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }

  if (membershipStatus === 'active') {
    return <Navigate to="/inicio" replace />;
  }

  return (
    <AuthLayout>
      <div className="w-full max-w-md rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-xl text-center flex flex-col gap-gutter-md">
        <div className="mx-auto w-12 h-12 rounded-full bg-light-error-container text-light-on-error-container dark:bg-dark-error-container dark:text-dark-on-error-container flex items-center justify-center">
          <Ban className="w-6 h-6" />
        </div>
        <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
          Cuenta suspendida
        </h1>
        <p className="text-body-md text-light-on-surface-muted dark:text-zinc-300">
          La cuenta de{' '}
          <strong className="text-light-on-surface dark:text-dark-on-surface">
            {currentUser.full_name}
          </strong>{' '}
          se encuentra temporalmente suspendida y no puede acceder a la plataforma ni recibir nuevas asignaciones.
        </p>
        <p className="text-body-md text-light-on-surface-muted dark:text-zinc-300">
          Si crees que se trata de un error, comunícate con la administración de la iglesia.
        </p>
        <StatusSignOutButton />
      </div>
    </AuthLayout>
  );
};

export const UnauthorizedPage: React.FC = () => {
  return (
    <AuthLayout>
      <div className="w-full max-w-md rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-xl text-center flex flex-col gap-gutter-md">
        <div className="mx-auto w-12 h-12 rounded-full bg-light-error-container text-light-on-error-container dark:bg-dark-error-container dark:text-dark-on-error-container flex items-center justify-center">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
          Acceso no autorizado
        </h1>
        <p className="text-body-md text-light-on-surface-muted dark:text-zinc-300">
          No cuentas con los permisos necesarios en este ámbito para ver o modificar esta sección.
        </p>
        <Link
          to="/inicio"
          className="w-full py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-lg"
        >
          Volver a mi inicio
        </Link>
      </div>
    </AuthLayout>
  );
};

export const SupabaseConfigErrorPage: React.FC<{ message: string }> = ({ message }) => {
  return (
    <AuthLayout>
      <div className="w-full max-w-lg rounded-xl border border-light-error bg-light-surface dark:bg-dark-surface-elevated p-gutter-xl flex flex-col gap-gutter-md">
        <div className="flex items-center gap-gutter-sm text-light-error">
          <AlertTriangle className="w-6 h-6 shrink-0" />
          <h1 className="font-headline text-headline-lg">Error de configuración de Supabase</h1>
        </div>
        <p className="text-body-md text-light-on-surface-muted">{message}</p>
        <div className="rounded bg-light-surface-subtle dark:bg-dark-surface p-gutter-md text-label-md font-label">
          Verifica tu archivo <code>.env</code> con <code>VITE_AUTH_MODE=supabase</code>,{' '}
          <code>VITE_SUPABASE_URL</code> y <code>VITE_SUPABASE_PUBLISHABLE_KEY</code>, o cambia a{' '}
          <code>VITE_AUTH_MODE=demo</code> y <code>VITE_APP_MODE=demo</code> para probar sin conexión.
        </div>
      </div>
    </AuthLayout>
  );
};
