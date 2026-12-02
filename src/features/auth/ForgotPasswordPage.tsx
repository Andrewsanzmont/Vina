import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { AuthLayout } from './AuthLayout';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';

export const ForgotPasswordPage: React.FC = () => {
  const { isSupabaseAuth, sendSupabasePasswordReset } = usePlatform();
  const { showToast } = useToast();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setErrorMsg(null);

    if (isSupabaseAuth) {
      setLoading(true);
      try {
        await sendSupabasePasswordReset(email);
        setSent(true);
        showToast({
          variant: 'success',
          title: 'Correo de recuperación enviado',
          description: 'Revisa tu bandeja de entrada para restablecer tu contraseña.',
        });
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'No se pudo enviar el enlace de recuperación.';
        setErrorMsg(msg);
        showToast({ variant: 'error', title: 'Error', description: msg });
      } finally {
        setLoading(false);
      }
      return;
    }

    setSent(true);
  };

  return (
    <AuthLayout>
      <div className="w-full max-w-md rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg sm:p-gutter-xl flex flex-col gap-gutter-lg">
        <div className="flex flex-col gap-gutter-xs text-center">
          <h1 className="font-headline text-headline-lg">Recuperar contraseña</h1>
          <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
            Ingresa tu correo registrado para recibir instrucciones de restablecimiento.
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
          <div className="rounded-lg border border-light-success bg-light-success-container/40 p-gutter-md flex flex-col gap-gutter-sm">
            <div className="flex items-center gap-gutter-xs text-light-on-success-container font-title text-title-md">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {isSupabaseAuth
                  ? 'Enlace de recuperación enviado'
                  : 'Solicitud registrada (modo demostración)'}
              </span>
            </div>
            <p className="text-body-md text-light-on-surface-muted">
              {isSupabaseAuth ? (
                <>
                  Si existe una cuenta asociada a <strong>{email}</strong>, recibirás un correo con el enlace para definir una nueva contraseña.
                </>
              ) : (
                <>
                  Cuando Supabase Auth esté activo en modo de recuperación, enviaremos un enlace a{' '}
                  <strong>{email}</strong>.
                </>
              )}
            </p>
            {!isSupabaseAuth && (
              <Link
                to="/reset-password"
                className="text-center py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md"
              >
                Simular enlace de restablecimiento
              </Link>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-gutter-md">
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Correo electrónico</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nombre@vinalosangeles.cl"
                className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-md py-gutter-sm text-body-md"
              />
            </label>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-lg disabled:opacity-50"
            >
              {loading ? 'Enviando...' : 'Enviar enlace de recuperación'}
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
      </div>
    </AuthLayout>
  );
};
