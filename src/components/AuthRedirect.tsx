'use client';

import { useLanguage, useMessages } from '@/i18n/client';
import { localizedPath } from '@/i18n/translations';
import {
  clearOAuthCallbackRetry,
  localDestination,
  OAUTH_CALLBACK_RETRY_KEY,
  startAuthNei
} from '@/lib/client-auth-actions';
import { useSearchParams } from 'next/navigation';
import AuthLink from './AuthLink';
import { Button } from './ui/button';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

const emptySubscribe = () => () => {};
const getClientOrigin = () => window.location.origin;
const getServerOrigin = () => null;

function consumeOAuthCallbackRetry(resolvedDestination: string): boolean {
  try {
    const raw = window.sessionStorage.getItem(OAUTH_CALLBACK_RETRY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { destination?: string; used?: boolean } | null;
      if (parsed?.destination === resolvedDestination && parsed.used === true) {
        return false;
      }
    }
    window.sessionStorage.setItem(
      OAUTH_CALLBACK_RETRY_KEY,
      JSON.stringify({ destination: resolvedDestination, used: true })
    );
    return true;
  } catch {
    return false;
  }
}

export default function AuthRedirect({
  register = false,
  helpUrl
}: {
  register?: boolean;
  helpUrl?: string;
}) {
  const lang = useLanguage();
  const t = useMessages();
  const searchParams = useSearchParams();
  const clientOrigin = useSyncExternalStore(emptySubscribe, getClientOrigin, getServerOrigin);
  const destination = searchParams.get('callbackUrl');
  const safeDestination = localDestination(destination, clientOrigin);
  const fallbackDestination = localizedPath('/', lang);
  const resolvedDestination = safeDestination ?? fallbackDestination;
  const errorCode = searchParams.get('error');
  const authError = errorCode !== null;
  const started = useRef(false);
  const [failed, setFailed] = useState(false);
  const [retryingCallback, setRetryingCallback] = useState(
    () => !register && errorCode === 'OAuthCallback'
  );

  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setRetryingCallback(false);
        if (!authError) {
          setFailed(true);
        }
      }
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, [authError]);

  useEffect(() => {
    if (clientOrigin === null || started.current) return;
    if (authError) {
      if (register || errorCode !== 'OAuthCallback') {
        setRetryingCallback(false);
        return;
      }
      if (!consumeOAuthCallbackRetry(resolvedDestination)) {
        setRetryingCallback(false);
        return;
      }
      started.current = true;
      void startAuthNei(resolvedDestination, fallbackDestination, false, {
        preserveCallbackRetry: true
      }).catch(() => {
        setRetryingCallback(false);
        setFailed(true);
      });
      return;
    }
    clearOAuthCallbackRetry();
    started.current = true;
    void startAuthNei(resolvedDestination, fallbackDestination, register).catch(() =>
      setFailed(true)
    );
  }, [authError, clientOrigin, errorCode, fallbackDestination, register, resolvedDestination]);

  if (!failed && (!authError || retryingCallback)) return null;

  const baseRetryPath = `/${register ? 'register' : 'login'}`;
  const retry = safeDestination
    ? `${baseRetryPath}?${new URLSearchParams({ callbackUrl: safeDestination })}`
    : baseRetryPath;

  return (
    <div className="space-y-4 p-6">
      <p role="alert">{t('copy.could_not_open_the_authentication_portal_please_try_again')}</p>
      <Button asChild>
        <AuthLink href={retry} preserveCallbackRetry={!register && errorCode === 'OAuthCallback'}>
          {t(register ? 'auth.register' : 'auth.login')}
        </AuthLink>
      </Button>
      {helpUrl && (
        <div>
          <a href={helpUrl} target="_blank" rel="noopener noreferrer" className="underline">
            {t('auth.signInHelp')}
          </a>
          <p className="text-sm text-muted-foreground">{t('auth.signInHelpReturn')}</p>
        </div>
      )}
    </div>
  );
}
