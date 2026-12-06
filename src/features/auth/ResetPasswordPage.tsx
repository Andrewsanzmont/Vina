import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldAlert,
} from 'lucide-react';
import { AuthLayout } from './AuthLayout';
import { VinaBrandMark } from '../../components/ui/VinaBrandMark';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import {
  PASSWORD_MIN_LENGTH,
  extractAuthCallbackError,
  hasAuthCallbackParams,
  validatePasswordWithConfirmation,
} from '../../services/supabase/supabaseAuthService';

export const ResetPasswordPage: React.FC = () => {
  const {
    isSupabaseAuth,
    isAuthLoading,
    isPasswordRecovery,
    hasSupabaseAuthSession,
    updateSupabasePassword,
    logout,
  } = usePlatform();
  const location = useLocation();
  const { showToast } = useToast();

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [done, setDone] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [urlCallbackError, setUrlCallbackError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  // Procesar errores del callback y limpiar parámetros sensibles de la URL solo cuando Supabase Auth haya terminado de inicializar
  useEffect(() => {
    if (!isSupabaseAuth || isAuthLoading) return;

    const extracted = extractAuthCallbackError(location.search, location.hash);
    if (extracted) {
      setUrlCallbackError(extracted);
    }

    if (hasAuthCallbackParams(location.search, location.hash)) {
      try {
        window.history.replaceState(null, '', location.pathname);
      } catch {
        // ignore
      }
    }
  }, [isAuthLoading, isSupabaseAuth, location.hash, location.pathname, location.search]);

  // La validez en Supabase depende EXCLUSIVAMENTE del estado verificado en memoria/sesión, nunca de parámetros manipulables en URL
  const hasValidRecoverySession = isSupabaseAuth
    ? hasSupabaseAuthSession && isPasswordRecovery
    : true;

  const isCheckingSession = isSupabaseAuth && isAuthLoading;
  const meetsMinLength = password.length >= PASSWORD_MIN_LENGTH;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current) return;

    setErrorMsg(null);
    const validationError = validatePasswordWithConfirmation(password, confirm);
    if (validationError) {
      setErrorMsg(validationError);
      showToast({ variant: 'error', title: validationError });
      return;
    }

    if (!hasValidRecoverySession) {
      const msg =
        'La sesión de recuperación no es válida o expiró. Solicita un nuevo enlace de recuperación.';
      setErrorMsg(msg);
      return;
    }

    if (isSupabaseAuth) {
      inFlightRef.current = true;
      setSubmitting(true);
      try {
        await updateSupabasePassword(password);
        // Cerrar sesión temporal de recuperación para exigir inicio limpio con la nueva contraseña
        try {
          await logout();
        } catch {
          // Si la sesión ya expiró o fue cerrada por el servidor, el cambio ya quedó aplicado
        }
        setPassword('');
        setConfirm('');
        setDone(true);
        showToast({
          variant: 'success',
          title: 'Contraseña actualizada correctamente',
          description: 'Ya puedes iniciar sesión con tu nueva contraseña.',
        });
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'No se pudo actualizar la contraseña.';
        setErrorMsg(msg);
        showToast({ variant: 'error', title: 'Error', description: msg });
      } finally {
        setSubmitting(false);
        inFlightRef.current = false;
      }
      return;
    }

    setPassword('');
    setConfirm('');
    setDone(true);
    showToast({ variant: 'success', title: 'Contraseña actualizada (vista demostración)' });
  };

  return (
    <AuthLayout>
      <div className="w-full max-w-md rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg sm:p-gutter-xl flex flex-col gap-gutter-lg">
        <div className="text-center flex flex-col gap-gutter-xs">
          <VinaBrandMark size="lg" className="mx-auto mb-gutter-xs" />
          <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
            Restablecer contraseña
          </h1>
          <p className="text-body-md text-light-on-surface-muted dark:text-zinc-300">
            Define una nueva contraseña segura para acceder a Viña Connect.
          </p>
        </div>

        {isCheckingSession ? (
          <div
            role="status"
            className="rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle dark:bg-dark-surface p-gutter-md flex items-center gap-gutter-sm text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted"
          >
            <Loader2 className="w-5 h-5 shrink-0 animate-spin text-light-primary" />
            <span>Validando enlace de recuperación de forma segura...</span>
          </div>
        ) : done ? (
          <div className="flex flex-col gap-gutter-md text-center">
            <div className="mx-auto w-12 h-12 rounded-full bg-light-success-container text-light-on-success-container dark:bg-dark-success-container dark:text-dark-on-success-container flex items-center justify-center">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <p className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
                Tu contraseña ha sido actualizada
              </p>
              <p className="text-body-md text-light-on-surface-muted dark:text-zinc-300">
                Cerramos la sesión temporal de recuperación por seguridad. Inicia sesión usando tu nueva contraseña.
              </p>
            </div>
            <Link
              to="/login"
              className="py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:opacity-90"
            >
              Ir a iniciar sesión
            </Link>
          </div>
        ) : urlCallbackError || !hasValidRecoverySession ? (
          <div className="flex flex-col gap-gutter-md">
            <div
              role="alert"
              className="rounded-lg border border-light-error bg-light-error-container/30 text-light-on-error-container p-gutter-md flex items-start gap-gutter-sm text-body-md"
            >
              <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5 text-light-error" />
              <div className="flex flex-col gap-1">
                <span className="font-title text-title-md">
                  Enlace inválido, expirado o no autorizado
                </span>
                <p className="text-label-md">
                  {urlCallbackError ??
                    'Para definir una nueva contraseña debes abrir un enlace de recuperación vigente enviado a tu correo en este mismo navegador.'}
                </p>
              </div>
            </div>

            {isSupabaseAuth && hasSupabaseAuthSession && !isPasswordRecovery && (
              <div className="rounded border border-light-outline dark:border-dark-outline bg-light-surface-subtle dark:bg-dark-surface p-gutter-sm text-label-md text-light-on-surface-muted dark:text-zinc-300">
                Ya tienes una sesión normal activa. Si deseas cambiar tu contraseña actual, hazlo desde{' '}
                <Link
                  to="/perfil#seguridad"
                  className="font-label underline decoration-light-primary underline-offset-4 text-light-on-surface dark:text-dark-on-surface"
                >
                  Mi perfil · Seguridad
                </Link>
                .
              </div>
            )}

            <div className="flex flex-col gap-gutter-xs">
              <Link
                to="/forgot-password"
                className="w-full text-center py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:opacity-90"
              >
                Solicitar nuevo enlace de recuperación
              </Link>
              <Link
                to="/login"
                className="w-full text-center py-gutter-sm rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-subtle dark:hover:bg-dark-surface"
              >
                Volver a iniciar sesión
              </Link>
            </div>
          </div>
        ) : (
          <>
            {errorMsg && (
              <div
                role="alert"
                className="rounded border border-light-error bg-light-error-container/30 text-light-on-error-container p-gutter-sm flex items-start gap-gutter-xs text-label-md"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-light-error" />
                <span>{errorMsg}</span>
              </div>
            )}

            <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-gutter-md" noValidate>
              <div className="flex flex-col gap-gutter-xs">
                <label htmlFor="reset-new-password" className="font-label text-label-md">
                  Nueva contraseña
                </label>
                <div className="relative flex items-center">
                  <Lock className="w-4 h-4 absolute left-3 text-light-on-surface-muted pointer-events-none" />
                  <input
                    id="reset-new-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    placeholder={`Mínimo ${PASSWORD_MIN_LENGTH} caracteres`}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded border border-light-outline-strong dark:border-dark-outline-strong pl-10 pr-10 py-gutter-sm text-body-md bg-light-surface dark:bg-dark-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label="Mostrar u ocultar nueva contraseña"
                    className="absolute right-3 text-light-on-surface-muted hover:text-light-on-surface"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <div className="flex items-center gap-1.5 text-label-sm text-light-on-surface-muted dark:text-zinc-300">
                  <Check
                    className={`w-3.5 h-3.5 shrink-0 ${
                      meetsMinLength
                        ? 'text-light-success dark:text-dark-success'
                        : 'text-light-on-surface-muted opacity-40'
                    }`}
                  />
                  <span>
                    Mínimo {PASSWORD_MIN_LENGTH} caracteres (admite contraseñas largas y pegado desde gestores).
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-gutter-xs">
                <label htmlFor="reset-confirm-password" className="font-label text-label-md">
                  Confirmar nueva contraseña
                </label>
                <div className="relative flex items-center">
                  <Lock className="w-4 h-4 absolute left-3 text-light-on-surface-muted pointer-events-none" />
                  <input
                    id="reset-confirm-password"
                    type={showConfirm ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    placeholder="Repite tu nueva contraseña"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    className="w-full rounded border border-light-outline-strong dark:border-dark-outline-strong pl-10 pr-10 py-gutter-sm text-body-md bg-light-surface dark:bg-dark-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((prev) => !prev)}
                    aria-label="Mostrar u ocultar confirmación de contraseña"
                    className="absolute right-3 text-light-on-surface-muted hover:text-light-on-surface"
                  >
                    {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:opacity-90 disabled:opacity-50"
              >
                {submitting ? 'Guardando contraseña...' : 'Guardar nueva contraseña'}
              </button>
            </form>
          </>
        )}

        <div className="text-center">
          <Link
            to="/login"
            className="inline-flex items-center gap-gutter-xs font-label text-label-md text-light-on-surface-muted hover:text-light-on-surface"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Volver a iniciar sesión</span>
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
