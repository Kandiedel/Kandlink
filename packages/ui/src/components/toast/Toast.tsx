import { createContext, use, useCallback, useEffect, useMemo, useState } from 'react';

import styles from './Toast.module.css';

import type { ReactNode } from 'react';

export interface ToastOptions {
  /**
   * `error` when the action failed, for example when the clipboard refused to copy. It only
   * changes the icon: the message itself has to say what happened.
   */
  readonly tone?: 'success' | 'error';
}

export interface ToastApi {
  /** Shows a short confirmation such as "Copied". A new toast replaces the current one. */
  readonly show: (message: ReactNode, options?: ToastOptions) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

/** Access to the toast region of the nearest `ToastProvider`. */
export function useToast(): ToastApi {
  const api = use(ToastContext);
  if (api === null) {
    throw new Error('useToast must be used inside a ToastProvider');
  }
  return api;
}

export interface ToastProviderProps {
  readonly children: ReactNode;
  /** How long a toast stays visible, in ms. */
  readonly duration?: number;
  /**
   * A message rendered by the server, for example after a form post without JavaScript. It
   * is shown on load and then disappears like any other toast.
   */
  readonly initialMessage?: ReactNode;
}

interface ToastState {
  readonly id: number;
  readonly message: ReactNode;
  readonly tone: 'success' | 'error';
}

/**
 * Provides `useToast()` and renders one polite live region (`role="status"`) that is always in
 * the page, so screen readers announce each new message.
 */
export function ToastProvider({ children, duration = 5000, initialMessage }: ToastProviderProps) {
  const [toast, setToast] = useState<ToastState | null>(
    initialMessage === undefined ? null : { id: 0, message: initialMessage, tone: 'success' },
  );

  const show = useCallback((message: ReactNode, options?: ToastOptions) => {
    setToast((current) => ({
      id: (current?.id ?? 0) + 1,
      message,
      tone: options?.tone ?? 'success',
    }));
  }, []);

  useEffect(() => {
    if (toast === null) {
      return;
    }
    const timer = window.setTimeout(() => {
      setToast(null);
    }, duration);
    return () => {
      window.clearTimeout(timer);
    };
  }, [toast, duration]);

  const api = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext value={api}>
      {children}
      <div role="status" className={styles.region}>
        {toast === null ? null : (
          // A new key replaces the node, so the same text is announced again.
          <div key={toast.id} className={styles.toast} data-tone={toast.tone}>
            <svg
              className={styles.icon}
              viewBox="0 0 16 16"
              width="16"
              height="16"
              aria-hidden="true"
              focusable="false"
            >
              <path d={toast.tone === 'error' ? 'M8 3.5v5.5M8 12.5v.01' : 'M3 8.5l3.2 3L13 4.5'} />
            </svg>
            <span>{toast.message}</span>
          </div>
        )}
      </div>
    </ToastContext>
  );
}
