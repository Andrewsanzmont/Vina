import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowLeft, CheckCircle2, Mail, RefreshCw } from 'lucide-react';
import { AuthLayout } from './AuthLayout';
import { VinaBrandMark } from '../../components/ui/VinaBrandMark';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { EMAIL_RESEND_COOLDOWN_SECONDS } from '../../services/supabase/supabaseAuthService';

const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const ForgotPasswordPage: React.FC = () => {
  const { isSupabaseAuth, sendSupabasePasswordReset } = usePlatform();
  const { showToast } = useToast();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  const submitRecoveryRequest = async () => {
    if (inFlightRef.current || cooldownSeconds > 0) return;

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !EMAIL_FORMAT_REGEX.test(cleanEmail)) {
      setErrorMsg('Ingresa un correo electrónico válido.');
      return;
    }

    setErrorMsg(null);

    if (isSupabaseAuth) {
      inFlightRef.current = true;
      setLoading(true);
      try {
        await sendSupabasePasswordReset(cleanEmail);
        setSent(true);
        setCooldownSeconds(EMAIL_RESEND_COOLDOWN_SECONDS);
        showToast({
          variant: 'success',
          title: 'Solicitud de recuperación procesada',
          description: 'Revisa tu bandeja de entrada y tu carpeta de spam.',
        });
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'No se pudo procesar el envío de recuperación.';
        setErrorMsg(msg);
        showToast({ variant: 'error', title: 'Error', description: msg });
      } finally {
        setLoading(false);
        inFlightRef.current = false;
      }
      return;
    }

    setSent(true);
    setCooldownSeconds(EMAIL_RESEND_COOLDOWN_SECONDS);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitRecoveryRequest();
  };

  return (
    <AuthLayout>
      <div className="w-full max-w-md rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg sm:p-gutter-xl flex flex-col gap-gutter-lg">
        <div className="flex flex-col gap-gutter-xs text-center">
          <VinaBrandMark size="lg" className="mx-auto mb-gutter-xs" />
          <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
            Recuperar contraseña
          </h1>
          <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
            Ingresa el correo electrónico de tu cuenta para recibir instrucciones de restablecimiento.
          </p>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded border border-light-error bg-light-error-container/30 text-light-on-error-container p-gutter-sm flex items-start gap-gutter-xs text-label-md"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-light-error" />
            <span>{errorMsg}</span>
          </div>
        )}

        {sent ? (
          <div className="rounded-lg border border-light-success bg-light-success-container/30 p-gutter-md flex flex-col gap-gutter-sm">
            <div className="flex items-center gap-gutter-xs text-light-on-success-container font-title text-title-md">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-light-success" />
              <span>
                {isSupabaseAuth
                  ? 'Solicitud recibida'
                  : 'Solicitud registrada (modo demostración)'}
              </span>
            </div>
            <p className="text-body-md text-light-on-surface dark:text-dark-on-surface">
              {isSupabaseAuth ? (
                <>
                  Si existe una cuenta habilitada asociada a{' '}
                  <strong>{email.trim().toLowerCase()}</strong>, recibirás instrucciones para definir una nueva contraseña.
                </>
              ) : (
                <>
                  Cuando Supabase Auth esté activo, enviaremos un enlace de recuperación a{' '}
                  <strong>{email.trim().toLowerCase()}</strong> si corresponde a una cuenta registrada.
                </>
              )}
            </p>
            <p className="text-label-md text-light-on-surface-muted dark:text-zinc-300">
              • Revisa también tu carpeta de <strong>spam o correo no deseado</strong>.
              <br />
              • Abre el enlace en el mismo navegador donde realizaste esta solicitud antes de que expire.
            </p>

            {isSupabaseAuth && (
              <button
                type="button"
                disabled={loading || cooldownSeconds > 0}
                onClick={() => void submitRecoveryRequest()}
                className="mt-1 w-full inline-flex items-center justify-center gap-gutter-xs py-gutter-sm rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-subtle dark:hover:bg-dark-surface disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                <span>
                  {loading
                    ? 'Reenviando...'
                    : cooldownSeconds > 0
                    ? `Reenviar enlace en ${cooldownSeconds}s`
                    : 'Reenviar enlace de recuperación'}
                </span>
              </button>
            )}

            {!isSupabaseAuth && (
              <Link
                to="/restablecer-contrasena"
                className="text-center py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md"
              >
                Simular enlace de restablecimiento
              </Link>
            )}
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-gutter-md" noValidate>
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Correo electrónico</span>
              <div className="relative flex items-center">
                <Mail className="w-4 h-4 absolute left-3 text-light-on-surface-muted pointer-events-none" />
                <input
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nombre@vinalosangeles.cl"
                  className="w-full rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface pl-10 pr-gutter-md py-gutter-sm text-body-md focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                />
              </div>
            </label>
            <button
              type="submit"
              disabled={loading || cooldownSeconds > 0}
              className="w-full py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:opacity-90 disabled:opacity-50"
            >
              {loading
                ? 'Enviando...'
                : cooldownSeconds > 0
                ? `Espera ${cooldownSeconds}s para reenviar`
                : 'Enviar enlace de recuperación'}
            </button>
          </form>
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
