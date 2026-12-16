'use client';

import { signIn, signOut } from 'next-auth/react';

const localBase = 'https://antirecurso.invalid';
export const OAUTH_CALLBACK_RETRY_KEY = '@AntiRecurso:oauthCallbackRetry';

export function clearOAuthCallbackRetry() {
  try {
    window.sessionStorage.removeItem(OAUTH_CALLBACK_RETRY_KEY);
  } catch {
    // Ignore storage errors in restricted browsing contexts.
  }
}

function isAuthEntryPathname(pathname: string): boolean {
  const normalized = pathname.replace(/\/+/g, '/').replace(/\/+$/, '').toLowerCase() || '/';
  if (normalized === '/api/auth' || normalized.startsWith('/api/auth/')) return true;
  return /^(\/(pt|en))?\/(login|register)$/.test(normalized);
}

export function localDestination(value: string | null, currentOrigin?: string | null) {
  if (!value) return;
  try {
    if (value.startsWith('/')) {
      if (value.startsWith('//') || value.startsWith('/\\')) return;
      const url = new URL(value, localBase);
      if (
        url.origin === localBase &&
        !url.pathname.startsWith('//') &&
        !isAuthEntryPathname(url.pathname)
      )
        return url.pathname + url.search + url.hash;
      return;
    }
    const origin =
      currentOrigin === null
        ? undefined
        : (currentOrigin ?? (typeof window !== 'undefined' ? window.location.origin : undefined));
    if (origin && /^https?:\/\//i.test(value)) {
      const url = new URL(value);
      if (
        url.origin === origin &&
        !url.pathname.startsWith('//') &&
        !isAuthEntryPathname(url.pathname)
      )
        return url.pathname + url.search + url.hash;
    }
  } catch {
    // Fall back to the localized home for malformed input.
  }
}

export async function startAuthNei(
  destination: string | null,
  fallback: string,
  register = false,
  { preserveCallbackRetry = false }: { preserveCallbackRetry?: boolean } = {}
) {
  if (!preserveCallbackRetry) {
    clearOAuthCallbackRetry();
  }
  const options = { callbackUrl: localDestination(destination) ?? fallback };
  if (register) await signIn('zitadel', options, { prompt: 'create' });
  else await signIn('zitadel', options);
}

async function clearAppSessionBestEffort() {
  try {
    await signOut({ redirect: false });
  } catch {
    // Hard navigation/sign-in below remains the recovery path for transient sign-out failures.
  }
}

export async function signOutFromApp(callbackUrl = '/') {
  clearOAuthCallbackRetry();
  await clearAppSessionBestEffort();
  window.location.href = callbackUrl;
}

export async function switchAuthNeiAccount(callbackUrl = '/') {
  clearOAuthCallbackRetry();
  await clearAppSessionBestEffort();
  await signIn('zitadel', { callbackUrl }, { prompt: 'select_account' });
}
