'use client';

import { signIn, signOut } from 'next-auth/react';

const localBase = 'https://antirecurso.invalid';
export const OAUTH_CALLBACK_RETRY_KEY = '@AntiRecurso:oauthCallbackRetry';
const OAUTH_CALLBACK_PROMPT_KEY = '@AntiRecurso:oauthCallbackPrompt';

export function clearOAuthCallbackRetry({ preservePrompt = false } = {}) {
  try {
    window.sessionStorage.removeItem(OAUTH_CALLBACK_RETRY_KEY);
    if (!preservePrompt) {
      window.sessionStorage.removeItem(OAUTH_CALLBACK_PROMPT_KEY);
    }
  } catch {
    // Ignore storage errors in restricted browsing contexts.
  }
}

function readOAuthCallbackPrompt(destination: string): 'select_account' | undefined {
  try {
    const raw = window.sessionStorage.getItem(OAUTH_CALLBACK_PROMPT_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as { destination?: string; prompt?: string } | null;
    return parsed?.destination === destination && parsed?.prompt === 'select_account'
      ? 'select_account'
      : undefined;
  } catch {
    return undefined;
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
  {
    preserveCallbackRetry = false,
    preservePrompt = false
  }: { preserveCallbackRetry?: boolean; preservePrompt?: boolean } = {}
) {
  const callbackUrl = localDestination(destination) ?? fallback;
  const shouldKeepPrompt = !register && (preserveCallbackRetry || preservePrompt);
  const preservedPrompt = shouldKeepPrompt ? readOAuthCallbackPrompt(callbackUrl) : undefined;
  if (!preserveCallbackRetry) {
    clearOAuthCallbackRetry({ preservePrompt: Boolean(preservedPrompt) });
  }
  const options = { callbackUrl };
  if (register) await signIn('zitadel', options, { prompt: 'create' });
  else if (preservedPrompt) await signIn('zitadel', options, { prompt: preservedPrompt });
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
  const normalizedCallbackUrl = localDestination(callbackUrl) ?? '/';
  clearOAuthCallbackRetry();
  try {
    window.sessionStorage.setItem(
      OAUTH_CALLBACK_PROMPT_KEY,
      JSON.stringify({ destination: normalizedCallbackUrl, prompt: 'select_account' })
    );
  } catch {
    // Ignore storage errors in restricted browsing contexts.
  }
  await clearAppSessionBestEffort();
  await signIn('zitadel', { callbackUrl: normalizedCallbackUrl }, { prompt: 'select_account' });
}
