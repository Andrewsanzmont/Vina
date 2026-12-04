import React, { useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';

interface GoogleSignInButtonProps {
  disabled?: boolean;
  onError?: (message: string) => void;
}

export const GoogleSignInButton: React.FC<GoogleSignInButtonProps> = ({
  disabled = false,
  onError,
}) => {
  const { isSupabaseAuth, isAuthLoading, env, loginWithGoogle } = usePlatform();
  const { showToast } = useToast();
  const [isRedirecting, setIsRedirecting] = useState(false);
  const inFlightRef = useRef(false);

  const isEnabled = isSupabaseAuth && env.isSupabaseConfigured;
  const isDisabled = !isEnabled || disabled || isRedirecting || isAuthLoading;

  const handleClick = async () => {
    if (inFlightRef.current || isDisabled) return;
    inFlightRef.current = true;
    setIsRedirecting(true);
    try {
      await loginWithGoogle();
    } catch (err) {
      inFlightRef.current = false;
      setIsRedirecting(false);
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo iniciar el acceso con Google. Intenta nuevamente.';
      onError?.(msg);
      showToast({
        variant: 'error',
        title: 'Error con Google',
        description: msg,
      });
    }
  };

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        disabled={isDisabled}
        aria-busy={isRedirecting}
        onClick={() => void handleClick()}
        title={
          isEnabled
            ? 'Continuar con tu cuenta de Google'
            : 'Disponible cuando Supabase Auth está configurado'
        }
        className="w-full min-h-[44px] inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-gutter-sm rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-subtle dark:hover:bg-dark-surface-elevated transition-colors font-label text-label-lg disabled:opacity-60 disabled:cursor-not-allowed"
      >
        {isRedirecting ? (
          <Loader2 className="w-4 h-4 shrink-0 animate-spin text-light-primary" />
        ) : (
          <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.37 24 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.37 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
            />
          </svg>
        )}
        <span>{isRedirecting ? 'Conectando con Google...' : 'Continuar con Google'}</span>
      </button>
      {!isEnabled && (
        <p className="text-center text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
          Disponible al conectar Supabase Auth en entorno real.
        </p>
      )}
    </div>
  );
};
