import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  AlertCircle,
  ArrowRight,
  Church,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { AuthLayout } from './AuthLayout';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { DEMO_PERSONAS } from '../../services/mock/seedData';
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
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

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

  const navigateForStatus = (status: MembershipCheckStatus) => {
    if (status === 'no_membership') {
      navigate('/no-membership');
    } else if (status === 'pending') {
      navigate('/pending-validation');
    } else if (status === 'rejected') {
      navigate('/rejected');
    } else if (status === 'suspended') {
      navigate('/suspended');
    } else {
      navigate('/inicio');
    }
  };

  // Si ya existe sesión activa restaurada en modo Supabase, redirigir una sola vez según su estado real
  useEffect(() => {
    if (!isSupabaseAuth || isAuthLoading || !currentUser || !membershipStatus) return;
    if (membershipStatus === 'active') {
      navigate('/inicio', { replace: true });
    }
  }, [currentUser, isAuthLoading, isSupabaseAuth, membershipStatus, navigate]);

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
            <div className="mx-auto w-12 h-12 rounded-lg border border-dashed border-light-outline-strong dark:border-dark-outline-strong bg-light-surface-subtle dark:bg-dark-surface-subtle flex items-center justify-center mb-gutter-xs">
              <Church className="w-6 h-6 text-light-primary" />
            </div>
            <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
              Inicia sesión en Viña Connect
            </h1>
            <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Conectados para servir · Coordinación de ministerios y turnos
            </p>
          </div>

          <div className="flex flex-col gap-1">
            <button
              type="button"
              disabled
              title="Disponible cuando Google OAuth esté habilitado en Supabase"
              className="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-gutter-sm rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface-subtle dark:bg-dark-surface text-light-on-surface-muted dark:text-dark-on-surface-muted font-label text-label-lg opacity-60 cursor-not-allowed"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.37 24 12 24Z" />
                <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.37 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
              </svg>
              <span>Continuar con Google (próximamente)</span>
            </button>
            <p className="text-center text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
              Google OAuth se habilitará en una etapa posterior.
            </p>
          </div>

          <div className="flex items-center gap-gutter-md">
            <div className="flex-1 h-px bg-light-outline dark:bg-dark-outline" />
            <span className="font-label text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              o con tu correo
            </span>
            <div className="flex-1 h-px bg-light-outline dark:bg-dark-outline" />
          </div>

          {(formError || authError) && (
            <div
              role="alert"
              className="rounded border border-light-error bg-light-error-container/30 text-light-on-error-container p-gutter-sm flex items-start gap-gutter-xs text-label-md"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-light-error" />
              <span>{formError ?? authError}</span>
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
