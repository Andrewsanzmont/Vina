import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { AuthLayout } from './AuthLayout';
import { GoogleSignInButton } from './GoogleSignInButton';
import { VinaBrandMark } from '../../components/ui/VinaBrandMark';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';

const registerSchema = z
  .object({
    fullName: z.string().min(3, 'Ingresa tu nombre y apellido completo.'),
    email: z.string().email('Ingresa un correo electrónico válido.'),
    password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres.'),
    confirmPassword: z.string().min(1, 'Confirma tu contraseña.'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Las contraseñas no coinciden.',
    path: ['confirmPassword'],
  });

type RegisterFormValues = z.infer<typeof registerSchema>;

export const RegisterPage: React.FC = () => {
  const {
    isDemoMode,
    isSupabaseAuth,
    isAuthLoading,
    currentUser,
    membershipStatus,
    registerDemoAccount,
    registerWithSupabase,
  } = usePlatform();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [signupCompletedEmail, setSignupCompletedEmail] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!isSupabaseAuth || isAuthLoading || !currentUser || !membershipStatus) return;
    if (membershipStatus === 'active') {
      navigate('/inicio', { replace: true });
    } else if (membershipStatus === 'pending') {
      navigate('/pending-validation', { replace: true });
    } else if (membershipStatus === 'suspended') {
      navigate('/suspended', { replace: true });
    } else if (membershipStatus === 'rejected') {
      navigate('/rejected', { replace: true });
    } else {
      navigate('/no-membership', { replace: true });
    }
  }, [currentUser, isAuthLoading, isSupabaseAuth, membershipStatus, navigate]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
  });

  const onSubmit = async (values: RegisterFormValues) => {
    setFormError(null);

    if (isSupabaseAuth) {
      try {
        await registerWithSupabase({
          fullName: values.fullName,
          email: values.email,
          password: values.password,
        });
        setSignupCompletedEmail(values.email.trim().toLowerCase());
        showToast({
          variant: 'success',
          title: 'Registro enviado correctamente',
          description:
            'Revisa tu correo para verificar tu cuenta y espera la validación del administrador.',
        });
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'No se pudo completar el registro.';
        setFormError(msg);
        showToast({
          variant: 'error',
          title: 'Error al registrar cuenta',
          description: msg,
        });
      }
      return;
    }

    if (!isDemoMode) {
      showToast({
        variant: 'info',
        title: 'Registro vía Supabase Auth',
        description: 'Conecta Supabase para crear cuentas reales.',
      });
      return;
    }

    try {
      await registerDemoAccount({ fullName: values.fullName, email: values.email });
      showToast({
        variant: 'success',
        title: 'Cuenta creada en estado pendiente',
        description: 'Un administrador debe validar tu cuenta para habilitar el acceso interno.',
      });
      navigate('/verify-email');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Intenta nuevamente.';
      setFormError(msg);
      showToast({
        variant: 'error',
        title: 'Error al registrar cuenta',
        description: msg,
      });
    }
  };

  return (
    <AuthLayout>
      <div className="w-full max-w-md rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg sm:p-gutter-xl flex flex-col gap-gutter-lg">
        <div className="flex flex-col gap-gutter-xs text-center">
          <VinaBrandMark size="lg" className="mx-auto mb-gutter-xs" />
          <h1 className="font-headline text-headline-lg">Crea tu cuenta en Viña Connect</h1>
          <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
            Iglesia Viña Los Ángeles · Verifica tu correo y espera validación del administrador
          </p>
        </div>

        {signupCompletedEmail ? (
          <div className="rounded-lg border border-light-success bg-light-success-container/30 p-gutter-md flex flex-col gap-gutter-sm">
            <div className="flex items-center gap-gutter-xs font-title text-title-md text-light-on-success-container">
              <CheckCircle2 className="w-5 h-5 shrink-0 text-light-success" />
              <span>¡Registro recibido!</span>
            </div>
            <p className="text-body-md text-light-on-surface dark:text-dark-on-surface">
              Enviamos un enlace de verificación a <strong>{signupCompletedEmail}</strong>.
            </p>
            <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
              1. Abre tu correo electrónico y confirma tu dirección.
              <br />
              2. Luego, un administrador general de la Iglesia Viña Los Ángeles validará tu membresía antes de habilitar tu acceso.
            </p>
            <Link
              to="/login"
              className="mt-gutter-xs text-center py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:opacity-90"
            >
              Volver a iniciar sesión
            </Link>
          </div>
        ) : (
          <>
            <GoogleSignInButton
              disabled={isSubmitting}
              onError={(msg) => setFormError(msg)}
            />

            <div className="flex items-center gap-gutter-md">
              <div className="flex-1 h-px bg-light-outline dark:bg-dark-outline" />
              <span className="font-label text-label-md text-light-on-surface-muted">
                o con tu correo
              </span>
              <div className="flex-1 h-px bg-light-outline dark:bg-dark-outline" />
            </div>

            {formError && (
              <div
                role="alert"
                className="rounded border border-light-error bg-light-error-container/30 text-light-on-error-container p-gutter-sm flex items-start gap-gutter-xs text-label-md"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-light-error" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-gutter-md" noValidate>
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">Nombre completo</span>
                <input
                  type="text"
                  autoComplete="name"
                  placeholder="Ej. Constanza Garrido"
                  {...register('fullName')}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-md py-gutter-sm text-body-md"
                />
                {errors.fullName && (
                  <span className="text-label-sm text-light-error">{errors.fullName.message}</span>
                )}
              </label>

              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">Correo electrónico</span>
                <input
                  type="email"
                  autoComplete="email"
                  placeholder="nombre@correo.cl"
                  {...register('email')}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-md py-gutter-sm text-body-md"
                />
                {errors.email && (
                  <span className="text-label-sm text-light-error">{errors.email.message}</span>
                )}
              </label>

              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">Contraseña</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  placeholder="Mínimo 8 caracteres"
                  {...register('password')}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-md py-gutter-sm text-body-md"
                />
                {errors.password && (
                  <span className="text-label-sm text-light-error">{errors.password.message}</span>
                )}
              </label>

              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">Confirmar contraseña</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  placeholder="Repite tu contraseña"
                  {...register('confirmPassword')}
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-md py-gutter-sm text-body-md"
                />
                {errors.confirmPassword && (
                  <span className="text-label-sm text-light-error">
                    {errors.confirmPassword.message}
                  </span>
                )}
              </label>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:opacity-90 mt-gutter-xs disabled:opacity-50"
              >
                {isSubmitting ? 'Creando cuenta...' : 'Crear cuenta'}
              </button>
            </form>
          </>
        )}

        <div className="text-center">
          <span className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
            ¿Ya tienes cuenta?{' '}
          </span>
          <Link
            to="/login"
            className="font-label text-label-lg underline decoration-light-primary underline-offset-4 hover:text-light-primary"
          >
            Inicia sesión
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
    </AuthLayout>
  );
};
