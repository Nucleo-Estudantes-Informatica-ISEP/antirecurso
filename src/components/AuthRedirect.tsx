'use client';

import { useLanguage, useMessages } from '@/i18n/client';
import { localizedPath } from '@/i18n/translations';
import { startAuthNei } from '@/lib/client-auth-actions';
import { useSearchParams } from 'next/navigation';
import AuthLink from './AuthLink';
import { Button } from './ui/button';
import { useEffect, useRef, useState } from 'react';

const OAUTH_CALLBACK_RETRY_KEY = '@AntiRecurso:oauthCallbackRetry';
const OAUTH_CALLBACK_RETRY_TTL_MS = 2 * 60 * 1000;

function consumeOAuthCallbackRetry(destination: string | null): boolean {
  try {
    const key = destination ?? '';
    const raw = window.sessionStorage.getItem(OAUTH_CALLBACK_RETRY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { destination?: string; at?: number };
      if (
        parsed.destination === key &&
        typeof parsed.at === 'number' &&
        Date.now() - parsed.at < OAUTH_CALLBACK_RETRY_TTL_MS
      ) {
        return false;
      }
    }
    window.sessionStorage.setItem(
      OAUTH_CALLBACK_RETRY_KEY,
      JSON.stringify({ destination: key, at: Date.now() })
    );
    return true;
  } catch {
    return false;
  }
}

function clearOAuthCallbackRetry() {
  try {
    window.sessionStorage.removeItem(OAUTH_CALLBACK_RETRY_KEY);
  } catch {
    // Ignore storage errors in restricted browsing contexts.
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
  const destination = searchParams.get('callbackUrl');
  const errorCode = searchParams.get('error');
  const authError = errorCode !== null;
  const started = useRef(false);
  const [failed, setFailed] = useState(false);
  const [retryingCallback, setRetryingCallback] = useState(
    () => !register && errorCode === 'OAuthCallback'
  );

  useEffect(() => {
    if (started.current) return;
    if (authError) {
      if (register || errorCode !== 'OAuthCallback') {
        setRetryingCallback(false);
        return;
      }
      if (!consumeOAuthCallbackRetry(destination)) {
        setRetryingCallback(false);
        return;
      }
      started.current = true;
      void startAuthNei(destination, localizedPath('/', lang), false).catch(() => {
        setRetryingCallback(false);
        setFailed(true);
      });
      return;
    }
    clearOAuthCallbackRetry();
    started.current = true;
    void startAuthNei(destination, localizedPath('/', lang), register).catch(() => setFailed(true));
  }, [authError, destination, errorCode, lang, register]);

  if (!failed && (!authError || retryingCallback)) return null;

  const retry = `/${register ? 'register' : 'login'}?${new URLSearchParams(destination ? { callbackUrl: destination } : {})}`;

  return (
    <div className="space-y-4 p-6">
      <p role="alert">{t('copy.could_not_open_the_authentication_portal_please_try_again')}</p>
      <Button asChild>
        <AuthLink href={retry}>{t(register ? 'auth.register' : 'auth.login')}</AuthLink>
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
