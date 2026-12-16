// @vitest-environment happy-dom
import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { signIn } from 'next-auth/react';
import { LanguageProvider } from '@/i18n/client';
import { authOptions } from '@/lib/auth';
import { startAuthNei, switchAuthNeiAccount } from '@/lib/client-auth-actions';
import Login from './page';
import Register from '../register/page';
const current = vi.hoisted(() => ({ query: '' }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/en/login',
  useSearchParams: () => new URLSearchParams(current.query)
}));
vi.mock('next-auth/react', () => ({ signIn: vi.fn(), signOut: vi.fn() }));
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    onClick
  }: {
    href: string;
    children: React.ReactNode;
    onClick?: React.MouseEventHandler<HTMLAnchorElement>;
  }) => (
    <a href={href} onClick={onClick}>
      {children}
    </a>
  )
}));
afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  vi.clearAllMocks();
  current.query = '';
});
it('starts AuthNEI automatically and returns to the English homepage by default', async () => {
  render(
    <LanguageProvider lang="pt">
      <Login />
    </LanguageProvider>
  );
  await waitFor(() => expect(signIn).toHaveBeenCalledWith('zitadel', { callbackUrl: '/en' }));
});
it('preserves the intended localized destination through authentication', async () => {
  current.query = 'callbackUrl=%2Fen%2Fexams%2F17%2Fanswer%2Fcustom%3Ffilter%3Dnew';
  render(
    <LanguageProvider lang="en">
      <Login />
    </LanguageProvider>
  );
  await waitFor(() =>
    expect(signIn).toHaveBeenCalledWith('zitadel', {
      callbackUrl: '/en/exams/17/answer/custom?filter=new'
    })
  );
});

it('falls back to the localized homepage for a nonlocal callback', async () => {
  current.query = new URLSearchParams({ callbackUrl: 'https://example.test/' }).toString();
  render(
    <LanguageProvider lang="en">
      <Login />
    </LanguageProvider>
  );
  await waitFor(() => expect(signIn).toHaveBeenCalledWith('zitadel', { callbackUrl: '/en' }));
});

it('starts hosted registration and rejects a cross-origin return URL', async () => {
  current.query = 'callbackUrl=%2F%2Fevil.example';
  render(
    <LanguageProvider lang="en">
      <Register />
    </LanguageProvider>
  );

  await waitFor(() =>
    expect(signIn).toHaveBeenCalledWith('zitadel', { callbackUrl: '/en' }, { prompt: 'create' })
  );
});

it('shows a retry after an AuthNEI error without starting another redirect', () => {
  current.query = 'error=OAuthSignin&callbackUrl=%2Fen%2Fprofile';
  render(
    <LanguageProvider lang="en">
      <Login />
    </LanguageProvider>
  );

  expect(screen.getByRole('alert')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    '/en/login?callbackUrl=%2Fen%2Fprofile'
  );
  expect(signIn).not.toHaveBeenCalled();
});

it('automatically retries OAuthCallback once while preserving callbackUrl, then falls back to manual retry', async () => {
  current.query = 'error=OAuthCallback&callbackUrl=%2Fen%2Fprofile';
  const firstRender = render(
    <LanguageProvider lang="en">
      <Login />
    </LanguageProvider>
  );

  await waitFor(() =>
    expect(signIn).toHaveBeenCalledWith('zitadel', { callbackUrl: '/en/profile' })
  );
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();

  firstRender.unmount();
  vi.mocked(signIn).mockClear();

  render(
    <LanguageProvider lang="en">
      <Login />
    </LanguageProvider>
  );

  await waitFor(() => expect(screen.getByRole('alert')).toBeVisible());
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    '/en/login?callbackUrl=%2Fen%2Fprofile'
  );
  expect(signIn).not.toHaveBeenCalled();
});

it('preserves same-origin absolute callbackUrl from NextAuth and caps retries across missing/cross-origin URLs', async () => {
  const sameOriginUrl = `${window.location.origin}/en/exams/17?mode=custom`;
  current.query = new URLSearchParams({
    error: 'OAuthCallback',
    callbackUrl: sameOriginUrl
  }).toString();

  const first = render(
    <StrictMode>
      <LanguageProvider lang="en">
        <Login />
      </LanguageProvider>
    </StrictMode>
  );

  await waitFor(() =>
    expect(signIn).toHaveBeenCalledWith('zitadel', { callbackUrl: '/en/exams/17?mode=custom' })
  );
  expect(signIn).toHaveBeenCalledTimes(1);
  first.unmount();

  vi.mocked(signIn).mockClear();
  render(
    <LanguageProvider lang="en">
      <Login />
    </LanguageProvider>
  );
  await waitFor(() => expect(screen.getByRole('alert')).toBeVisible());
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    '/en/login?callbackUrl=%2Fen%2Fexams%2F17%3Fmode%3Dcustom'
  );
  expect(signIn).not.toHaveBeenCalled();

  cleanup();
  window.sessionStorage.clear();
  vi.mocked(signIn).mockClear();

  // Missing callbackUrl followed by normalized fallback URL must still only auto-retry once.
  current.query = 'error=OAuthCallback';
  const missingFirst = render(
    <LanguageProvider lang="en">
      <Login />
    </LanguageProvider>
  );
  await waitFor(() => expect(signIn).toHaveBeenCalledWith('zitadel', { callbackUrl: '/en' }));
  missingFirst.unmount();

  vi.mocked(signIn).mockClear();
  current.query = new URLSearchParams({
    error: 'OAuthCallback',
    callbackUrl: `${window.location.origin}/en`
  }).toString();
  render(
    <LanguageProvider lang="en">
      <Login />
    </LanguageProvider>
  );
  await waitFor(() => expect(screen.getByRole('alert')).toBeVisible());
  expect(signIn).not.toHaveBeenCalled();
});

it('does not auto-retry Register on OAuthCallback, handles signIn rejection and blocked storage, and omits unsafe callbackUrl from retry link', async () => {
  current.query = 'error=OAuthCallback&callbackUrl=https%3A%2F%2Fevil.example%2Fphish';
  render(
    <LanguageProvider lang="en">
      <Register />
    </LanguageProvider>
  );
  expect(screen.getByRole('alert')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Create account' })).toHaveAttribute(
    'href',
    '/en/register'
  );
  expect(signIn).not.toHaveBeenCalled();

  cleanup();
  vi.mocked(signIn).mockRejectedValueOnce(new Error('network error'));
  current.query = 'error=OAuthCallback&callbackUrl=%2Fen%2Fprofile';
  render(
    <LanguageProvider lang="en">
      <Login />
    </LanguageProvider>
  );
  await waitFor(() => expect(screen.getByRole('alert')).toBeVisible());

  cleanup();
  window.sessionStorage.clear();
  vi.mocked(signIn).mockClear();
  const storageSpy = vi
    .spyOn(window.sessionStorage, 'getItem')
    .mockImplementation(() => {
      throw new Error('storage disabled');
    });
  try {
    render(
      <LanguageProvider lang="en">
        <Login />
      </LanguageProvider>
    );
    await waitFor(() => expect(screen.getByRole('alert')).toBeVisible());
    expect(signIn).not.toHaveBeenCalled();
  } finally {
    storageSpy.mockRestore();
  }
});

it('configures extended OAuth callback timeout and 30-minute state/PKCE cookies', () => {
  const provider = authOptions.providers[0] as {
    options?: { httpOptions?: { timeout?: number } };
  };
  expect(provider.options?.httpOptions?.timeout).toBe(10_000);
  expect(authOptions.cookies?.pkceCodeVerifier?.options).toMatchObject({
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 1800
  });
  expect(authOptions.cookies?.state?.options).toMatchObject({
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 1800
  });
});

it('does not repeat OAuthCallback auto-retry after time elapses, rejects auth entry callbackUrls, and reveals fallback on persisted pageshow', async () => {
  vi.useFakeTimers();
  try {
    current.query = 'error=OAuthCallback&callbackUrl=%2Fen%2Fprofile';
    const first = render(
      <LanguageProvider lang="en">
        <Login />
      </LanguageProvider>
    );
    expect(signIn).toHaveBeenCalledWith('zitadel', { callbackUrl: '/en/profile' });

    // Browser Back restoring from bfcache must reveal the manual fallback.
    const persistedEvent = new Event('pageshow') as PageTransitionEvent;
    Object.defineProperty(persistedEvent, 'persisted', { value: true });
    act(() => {
      window.dispatchEvent(persistedEvent);
    });
    expect(screen.getByRole('alert')).toBeVisible();
    first.unmount();

    // Even after 5 minutes, the same flow's second OAuthCallback must not auto-retry again.
    vi.advanceTimersByTime(5 * 60 * 1000);
    vi.mocked(signIn).mockClear();
    render(
      <LanguageProvider lang="en">
        <Login />
      </LanguageProvider>
    );
    expect(screen.getByRole('alert')).toBeVisible();
    expect(signIn).not.toHaveBeenCalled();

    // Same-origin auth entry endpoints (including repeated slashes and locales) must be rejected.
    for (const authEntry of [
      `${window.location.origin}/api/auth/signin`,
      '/login',
      '/pt/register',
      '/en/login/',
      '/en//login'
    ]) {
      cleanup();
      window.sessionStorage.clear();
      vi.mocked(signIn).mockClear();
      current.query = new URLSearchParams({ callbackUrl: authEntry }).toString();
      render(
        <LanguageProvider lang="en">
          <Login />
        </LanguageProvider>
      );
      expect(signIn).toHaveBeenCalledWith('zitadel', { callbackUrl: '/en' });
    }
  } finally {
    vi.useRealTimers();
  }
});

it('re-arms OAuthCallback auto-retry when a fresh sign-in starts via startAuthNei (e.g. AuthLink)', async () => {
  current.query = 'error=OAuthCallback&callbackUrl=%2Fen%2Fprofile';
  const first = render(
    <LanguageProvider lang="en">
      <Login />
    </LanguageProvider>
  );
  expect(signIn).toHaveBeenCalledTimes(1);
  first.unmount();

  // Starting a fresh sign-in (such as clicking AuthLink) clears the prior retry marker.
  vi.mocked(signIn).mockClear();
  await startAuthNei('/en/profile', '/en');
  expect(signIn).toHaveBeenCalledWith('zitadel', { callbackUrl: '/en/profile' });

  // A subsequent OAuthCallback in the new flow gets its single automatic retry.
  vi.mocked(signIn).mockClear();
  render(
    <LanguageProvider lang="en">
      <Login />
    </LanguageProvider>
  );
  expect(signIn).toHaveBeenCalledWith('zitadel', { callbackUrl: '/en/profile' });
});

it('hydrates an error retry link with a same-origin absolute callbackUrl without mismatch and updates href post-hydration', () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  current.query = new URLSearchParams({
    error: 'OAuthSignin',
    callbackUrl: `${window.location.origin}/en/profile`
  }).toString();

  const html = renderToString(
    <LanguageProvider lang="en">
      <Login />
    </LanguageProvider>
  );
  expect(html).toContain('href="/en/login"');

  const container = document.createElement('div');
  container.innerHTML = html;
  document.body.appendChild(container);

  let root: ReturnType<typeof hydrateRoot> | undefined;
  try {
    act(() => {
      root = hydrateRoot(
        container,
        <LanguageProvider lang="en">
          <Login />
        </LanguageProvider>
      );
    });

    expect(consoleError).not.toHaveBeenCalled();
    const link = container.querySelector('a[href^="/en/login"]');
    expect(link?.getAttribute('href')).toBe('/en/login?callbackUrl=%2Fen%2Fprofile');
  } finally {
    act(() => {
      root?.unmount();
    });
    container.remove();
    consoleError.mockRestore();
  }
});

it('preserves prompt=select_account across auto-retry and manual fallback, and clears it on fresh sign-in', async () => {
  await switchAuthNeiAccount('/en/profile');
  expect(signIn).toHaveBeenCalledWith(
    'zitadel',
    { callbackUrl: '/en/profile' },
    { prompt: 'select_account' }
  );

  // First OAuthCallback auto-retries with prompt=select_account.
  vi.mocked(signIn).mockClear();
  current.query = 'error=OAuthCallback&callbackUrl=%2Fen%2Fprofile';
  const first = render(
    <LanguageProvider lang="en">
      <Login />
    </LanguageProvider>
  );
  expect(signIn).toHaveBeenCalledWith(
    'zitadel',
    { callbackUrl: '/en/profile' },
    { prompt: 'select_account' }
  );
  first.unmount();

  // Second OAuthCallback reveals manual fallback; clicking it preserves prompt=select_account.
  vi.mocked(signIn).mockClear();
  render(
    <LanguageProvider lang="en">
      <Login />
    </LanguageProvider>
  );
  expect(screen.getByRole('alert')).toBeVisible();
  expect(signIn).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.click(screen.getByRole('link', { name: 'Sign in' }));
  });
  expect(signIn).toHaveBeenCalledWith(
    'zitadel',
    { callbackUrl: '/en/profile' },
    { prompt: 'select_account' }
  );

  // Back can recreate the failed page without restoring it from bfcache.
  cleanup();
  vi.mocked(signIn).mockClear();
  render(
    <LanguageProvider lang="en">
      <Login />
    </LanguageProvider>
  );
  expect(screen.getByRole('alert')).toBeVisible();
  expect(signIn).not.toHaveBeenCalled();

  // A fresh non-retry sign-in clears the stored prompt so future retries do not send select_account.
  vi.mocked(signIn).mockClear();
  await startAuthNei('/en/profile', '/en');
  expect(signIn).toHaveBeenCalledWith('zitadel', { callbackUrl: '/en/profile' });
});
