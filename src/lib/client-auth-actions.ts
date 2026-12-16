'use client';

import { signIn, signOut } from 'next-auth/react';

const localBase = 'https://antirecurso.invalid';

function isAuthEntryPathname(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  if (normalized === '/api/auth' || normalized.startsWith('/api/auth/')) return true;
  return /^(\/(pt|en))?\/(login|register)$/.test(normalized);
}

export function localDestination(value: string | null, currentOrigin?: string) {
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
      currentOrigin ?? (typeof window !== 'undefined' ? window.location.origin : undefined);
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

export async function startAuthNei(destination: string | null, fallback: string, register = false) {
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
  await clearAppSessionBestEffort();
  window.location.href = callbackUrl;
}

export async function switchAuthNeiAccount(callbackUrl = '/') {
  await clearAppSessionBestEffort();
  await signIn('zitadel', { callbackUrl }, { prompt: 'select_account' });
}
