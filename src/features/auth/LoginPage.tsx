import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { AuthLayout } from './AuthLayout';
import { GoogleSignInButton } from './GoogleSignInButton';
import { VinaBrandMark } from '../../components/ui/VinaBrandMark';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { DEMO_PERSONAS } from '../../services/mock/seedData';
import {
  extractAuthCallbackError,
  hasAuthCallbackParams,
  isPasswordRecoveryCallbackParams,
} from '../../services/supabase/supabaseAuthService';
import type { MembershipCheckStatus } from '../../types/domain';

const loginSchema = z.object({
  email: z.string().email('Ingresa un correo electrónico válido.'),
  password: z.string().min(1, 'Ingresa tu contraseña.'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export const LoginPage: React.FC = () => {
  const {
    isDemoMode,
    isSupabaseAuth,
    isAuthLoading,
    isPasswordRecovery,
    authError,
    currentUser,
    membershipStatus,
    db,
    loginWithDemoEmail,
    loginWithSupabase,
    switchDemoPersona,
  } = usePlatform();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isHandlingOAuthReturn, setIsHandlingOAuthReturn] = useState<boolean>(() =>
    hasAuthCallbackParams(window.location.search, window.location.hash)
  );

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: isSupabaseAuth ? '' : 'matias.fuentes@vinalosangeles.cl',
      password: isSupabaseAuth ? '' : 'demo-password',
    },
  });

  const navigateForStatus = useCallback(
    (status: MembershipCheckStatus, options?: { replace?: boolean }) => {
      if (status === 'no_membership') {
        navigate('/no-membership', options);
      } else if (status === 'pending') {
        navigate('/pending-validation', options);
      } else if (status === 'rejected') {
        navigate('/rejected', options);
      } else if (status === 'suspended') {
        navigate('/suspended', options);
      } else {
        navigate(location.state?.calendar === true ? '/mis-turnos' : '/inicio', options);
      }
    },
    [navigate, location.state]
  );

  // Procesar retorno de OAuth / confirmación / recuperación y redirigir tras verificar estado real
  useEffect(() => {
    if (!isSupabaseAuth) {
      setIsHandlingOAuthReturn(false);
      return;
    }
    if (isAuthLoading) return;

    if (isPasswordRecovery || isPasswordRecoveryCallbackParams(location.search, location.hash)) {
      navigate(`/restablecer-contrasena${location.search}${location.hash}`, { replace: true });
      return;
    }

    const urlAuthError = extractAuthCallbackError(location.search, location.hash);
    if (urlAuthError) {
      setFormError(urlAuthError);
    }

    if (hasAuthCallbackParams(location.search, location.hash)) {
      try {
        window.history.replaceState(null, '', '/login');
      } catch {
        // ignore
      }
    }
    setIsHandlingOAuthReturn(false);

    if (currentUser && membershipStatus) {
      navigateForStatus(membershipStatus, { replace: true });
    }
  }, [
    currentUser,
    isAuthLoading,
    isPasswordRecovery,
    isSupabaseAuth,
    location.hash,
    location.search,
    membershipStatus,
    navigate,
    navigateForStatus,
  ]);

  const onSubmit = async (values: LoginFormValues) => {
    setFormError(null);

    if (isSupabaseAuth) {
      try {
        const payload = await loginWithSupabase({
          email: values.email,
          password: values.password,
        });

        if (payload.membershipStatus === 'no_membership') {
          const msg =
            'Tu cuenta autenticó correctamente, pero no tiene membresía registrada en Iglesia Viña Los Ángeles.';
          setFormError(msg);
          showToast({
            variant: 'error',
            title: 'Sin membresía en la organización',
            description: msg,
          });
          navigate('/no-membership');
          return;
        }

        if (payload.membershipStatus === 'active') {
          showToast({
            variant: 'success',
            title: `Bienvenido, ${payload.profile.full_name}`,
          });
        }
        navigateForStatus(payload.membershipStatus);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'No se pudo iniciar sesión en Supabase.';
        setFormError(msg);
        showToast({
          variant: 'error',
          title: 'Error de inicio de sesión',
          description: msg,
        });
      }
      return;
    }

    if (!isDemoMode) {
      showToast({
        variant: 'error',
        title: 'Autenticación Supabase requerida',
        description: 'Conecta Supabase Auth para iniciar sesión con credenciales reales.',
      });
      return;
    }

    const res = loginWithDemoEmail(values.email);
    if (!res.ok) {
      setFormError(res.error ?? 'No se pudo iniciar sesión');
      showToast({
        variant: 'error',
        title: 'No se pudo iniciar sesión',
        description: res.error,
      });
      return;
    }
    const prof = db?.profiles.find(
      (p) => p.email.toLowerCase() === values.email.trim().toLowerCase()
    );
    showToast({
      variant: 'success',
      title: `Bienvenido, ${prof?.full_name ?? 'Servidor'}`,
    });
    navigateForStatus(prof?.account_status ?? 'active');
  };

  const handleSelectPersona = (profileId: string) => {
    if (isSupabaseAuth) return;
    switchDemoPersona(profileId);
    const prof = db?.profiles.find((p) => p.id === profileId);
    if (prof) {
      navigateForStatus(prof.account_status);
    }
  };

  return (
    <AuthLayout>
      <div className="w-full max-w-md flex flex-col gap-gutter-lg">
        <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg sm:p-gutter-xl flex flex-col gap-gutter-lg">
          <div className="flex flex-col gap-gutter-xs text-center">
            <VinaBrandMark size="lg" className="mx-auto mb-gutter-xs" />
            <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
              Inicia sesión en Viña Connect
            </h1>
            <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Iglesia Viña Los Ángeles · Coordinación de ministerios y turnos
            </p>
          </div>

          <GoogleSignInButton
            disabled={isSubmitting || isHandlingOAuthReturn}
            onError={(msg) => setFormError(msg)}
          />

          <div className="flex items-center gap-gutter-md">
            <div className="flex-1 h-px bg-light-outline dark:bg-dark-outline" />
            <span className="font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              o con tu correo
            </span>
            <div className="flex-1 h-px bg-light-outline dark:bg-dark-outline" />
          </div>

          {isSupabaseAuth && (isAuthLoading || isHandlingOAuthReturn) && (
            <div
              role="status"
              className="rounded border border-light-outline dark:border-dark-outline bg-light-surface-subtle dark:bg-dark-surface p-gutter-sm flex items-center gap-gutter-xs text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted"
            >
              <Loader2 className="w-4 h-4 shrink-0 animate-spin text-light-primary" />
              <span>Verificando autenticación y estado de membresía...</span>
            </div>
          )}

          {(formError || authError) && (
            <div
              role="alert"
              className="rounded border border-light-error bg-light-error-container/30 text-light-on-error-container p-gutter-sm flex flex-col gap-1.5 text-label-md"
            >
              <div className="flex items-start gap-gutter-xs">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-light-error" />
                <span>{formError ?? authError}</span>
              </div>
              {isSupabaseAuth &&
                /(verificar tu correo|expir[oó]|verificaci[oó]n)/i.test(
                  formError ?? authError ?? ''
                ) && (
                  <Link
                    to="/verify-email"
                    className="self-start pl-5 font-label underline decoration-light-primary underline-offset-4 hover:text-light-primary"
                  >
                    Reenviar correo de confirmación
                  </Link>
                )}
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-gutter-md" noValidate>
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Correo electrónico</span>
              <div className="relative flex items-center">
                <Mail className="w-4 h-4 absolute left-3 text-light-on-surface-muted pointer-events-none" />
                <input
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  placeholder="nombre@vinalosangeles.cl"
                  {...register('email')}
                  className="w-full rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface pl-10 pr-gutter-md py-gutter-sm text-body-md focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                />
              </div>
              {errors.email && (
                <span className="text-label-sm text-light-error">{errors.email.message}</span>
              )}
            </label>

            <div className="flex flex-col gap-gutter-xs">
              <div className="flex items-center justify-between">
                <label htmlFor="password-input" className="font-label text-label-md">
                  Contraseña
                </label>
                <Link
                  to="/forgot-password"
                  className="font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted hover:text-light-primary"
                >
                  ¿Olvidaste tu contraseña?
                </Link>
              </div>
              <div className="relative flex items-center">
                <Lock className="w-4 h-4 absolute left-3 text-light-on-surface-muted pointer-events-none" />
                <input
                  id="password-input"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  {...register('password')}
                  className="w-full rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface pl-10 pr-10 py-gutter-sm text-body-md focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label="Mostrar u ocultar contraseña"
                  className="absolute right-3 text-light-on-surface-muted hover:text-light-on-surface"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {errors.password && (
                <span className="text-label-sm text-light-error">{errors.password.message}</span>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting || isAuthLoading}
              className="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:opacity-90 transition-opacity mt-gutter-xs disabled:opacity-50"
            >
              <span>{isSubmitting ? 'Verificando acceso...' : 'Iniciar sesión'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="rounded border border-light-outline dark:border-dark-outline bg-light-surface-subtle dark:bg-dark-surface p-gutter-md flex items-start gap-gutter-sm">
            <ShieldCheck className="w-4 h-4 text-light-primary shrink-0 mt-0.5" />
            <p className="font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              ¿Eres nuevo en la iglesia? Al registrarte, confirma tu correo y un administrador validará tu cuenta antes de habilitar el acceso interno.
            </p>
          </div>

          <div className="text-center">
            <span className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              ¿Aún no tienes cuenta?{' '}
            </span>
            <Link
              to="/register"
              className="font-label text-label-lg underline decoration-light-primary underline-offset-4 hover:text-light-primary"
            >
              Crear cuenta
            </Link>
          </div>

          <div className="pt-gutter-sm border-t border-light-outline dark:border-dark-outline flex flex-wrap items-center justify-center gap-x-gutter-md gap-y-1 text-label-md font-label text-light-on-surface-muted dark:text-dark-on-surface-muted">
            <Link
              to="/"
              className="underline decoration-light-outline-strong dark:decoration-dark-outline-strong underline-offset-4 hover:text-light-on-surface dark:hover:text-dark-on-surface"
            >
              Inicio público
            </Link>
            <Link
              to="/privacidad"
              className="underline decoration-light-outline-strong dark:decoration-dark-outline-strong underline-offset-4 hover:text-light-on-surface dark:hover:text-dark-on-surface"
            >
              Política de Privacidad
            </Link>
            <Link
              to="/terminos"
              className="underline decoration-light-outline-strong dark:decoration-dark-outline-strong underline-offset-4 hover:text-light-on-surface dark:hover:text-dark-on-surface"
            >
              Condiciones del Servicio
            </Link>
          </div>
        </div>

        {/* Selector de perfiles de demostración: existe únicamente cuando VITE_AUTH_MODE=demo */}
        {!isSupabaseAuth && isDemoMode && db && (
          <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-sm">
            <div className="flex items-center gap-gutter-xs">
              <UserCheck className="w-4 h-4 text-light-primary" />
              <h2 className="font-title text-title-md">Acceso rápido · Perfiles de demostración</h2>
            </div>
            <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Selecciona un perfil para probar permisos y flujos sin contraseñas reales:
            </p>
            <div className="grid grid-cols-1 gap-gutter-xs">
              {DEMO_PERSONAS.map((persona) => {
                const prof = db.profiles.find((p) => p.id === persona.profileId);
                if (!prof) return null;
                return (
                  <button
                    key={persona.profileId}
                    type="button"
                    onClick={() => handleSelectPersona(persona.profileId)}
                    className="text-left p-gutter-sm rounded-lg border border-light-outline dark:border-dark-outline hover:border-light-primary transition-colors flex items-center justify-between gap-gutter-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-title text-title-md truncate">{prof.full_name}</p>
                      <p className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted truncate">
                        {persona.description}
                      </p>
                    </div>
                    <span className="px-gutter-sm py-0.5 rounded-full bg-light-primary-container text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container font-label text-label-sm shrink-0">
                      {persona.badge}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </AuthLayout>
  );
};
