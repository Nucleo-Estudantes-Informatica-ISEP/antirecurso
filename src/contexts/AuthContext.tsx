'use client';

import { createContext, useCallback, useEffect, useRef, useState } from 'react';

import User from '@/types/User';
import swal from 'sweetalert';
import {
  defaultLang,
  langFromPath,
  localizedPath,
  withoutLang,
  useTranslations as translate
} from '@/i18n/translations';

interface SessionData {
  user: User | null;
  token: string | null;
  recoveryRequired?: boolean;
}

export interface AuthContextData extends SessionData {
  clear: () => void;
  isLoading: boolean;
  revalidate: () => void;
}

interface AuthContextProviderProps {
  children: React.ReactNode;
}

const AuthContext = createContext<AuthContextData>({} as AuthContextData);
const SESSION_CHECK_INTERVAL_MS = 60_000;
const SESSION_CHECK_COOLDOWN_MS = 2_500;

export function AuthContextProvider({ children, ...props }: AuthContextProviderProps) {
  const [isLoading, setIsLoading] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [recoveryRequired, setRecoveryRequired] = useState(false);
  const pendingRequest = useRef<AbortController | null>(null);
  const lastBackgroundCheckAt = useRef<number>(0);

  const clear = useCallback(() => {
    pendingRequest.current?.abort();
    pendingRequest.current = null;
    lastBackgroundCheckAt.current = 0;
    setUser(null);
    setToken(null);
    setRecoveryRequired(false);
    setIsLoading(false);
  }, []);

  const checkSession = useCallback(
    async (background = false) => {
      if (background) {
        if (pendingRequest.current) return;
        const now = Date.now();
        if (now - lastBackgroundCheckAt.current < SESSION_CHECK_COOLDOWN_MS) return;
        lastBackgroundCheckAt.current = now;
      }
      pendingRequest.current?.abort();
      const request = new AbortController();
      pendingRequest.current = request;
      if (!background) setIsLoading(true);
      try {
        const session = await fetchSession(request.signal);
        if (request.signal.aborted) return;
        if (!session) {
          // Being unauthenticated is a valid application state. Redirecting to `/`
          // from the root layout causes an infinite full-page reload when the
          // session endpoint returns 401, including for normal logged-out visitors.
          clear();
          return;
        }

        const { token, user } = session;
        setToken(token);
        setUser(user);
        setRecoveryRequired(session.recoveryRequired === true);
      } catch {
        // A network failure leaves the last known session available for the next check.
      } finally {
        if (pendingRequest.current === request) {
          pendingRequest.current = null;
          setIsLoading(false);
        }
      }
    },
    [clear]
  );

  const revalidate = useCallback(() => checkSession(), [checkSession]);

  useEffect(() => {
    revalidate();
    return () => pendingRequest.current?.abort();
  }, [revalidate]);

  const signedIn = Boolean(token);
  useEffect(() => {
    if (!signedIn) return;
    const checkWhenVisible = () => {
      if (document.visibilityState === 'visible') void checkSession(true);
    };
    const interval = window.setInterval(checkWhenVisible, SESSION_CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', checkWhenVisible);
    window.addEventListener('focus', checkWhenVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', checkWhenVisible);
      window.removeEventListener('focus', checkWhenVisible);
    };
  }, [checkSession, signedIn]);

  return (
    <AuthContext.Provider
      value={{ user, token, isLoading, recoveryRequired, clear, revalidate }}
      {...props}
    >
      {children}
    </AuthContext.Provider>
  );
}

async function fetchSession(signal: AbortSignal): Promise<SessionData | null> {
  const res = await fetch('/api/auth/session', {
    method: 'GET',
    signal,
    headers: { 'Content-Type': 'application/json' }
  });
  if (res.status >= 500) throw new Error('Session check unavailable');

  const pathname = window.location.pathname;
  const local = withoutLang(pathname);
  const lang = langFromPath(pathname) ?? defaultLang;
  const recover = () => {
    if (signal.aborted) return;
    if (local === '/account/resolve' || local === '/conta/resolver') return;
    const callbackUrl = encodeURIComponent(pathname + window.location.search);
    window.location.href = localizedPath(`/account/resolve?callbackUrl=${callbackUrl}`, lang);
  };

  if (res.status === 200) {
    const data = (await res.json()) as SessionData & { user: User };
    if (data.user.requires_account_resolution) recover();
    return data;
  }
  if (res.status === 403) {
    const payload: unknown = await res.json().catch(() => null);
    if (
      payload &&
      typeof payload === 'object' &&
      'code' in payload &&
      payload.code === 'ACCOUNT_RECOVERY_REQUIRED'
    ) {
      recover();
      return { user: null, token: null, recoveryRequired: true };
    }
  }
  if (res.status === 401) return null;

  if (res.status === 404) {
    const t = translate(lang);
    await swal(t('auth.expired'), t('auth.signInAgain'), 'error');
  }
  return null;
}

export default AuthContext;
