import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JWT } from 'next-auth/jwt';

const { cookieGetAll, cookieSet, validateAuthNeiSession, readSessionToken, encodeJwt } = vi.hoisted(
  () => ({
    cookieGetAll: vi.fn(),
    cookieSet: vi.fn(),
    validateAuthNeiSession: vi.fn(),
    readSessionToken: vi.fn(),
    encodeJwt: vi.fn()
  })
);

vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: cookieGetAll,
    set: cookieSet
  })
}));
vi.mock('next-auth/jwt', () => ({ encode: encodeJwt }));
vi.mock('@/lib/auth', () => ({
  authOptions: {},
  validateAuthNeiSession
}));
vi.mock('@/lib/session-cookie', () => ({
  readSessionToken,
  getSessionCookieConfig: () => ({
    cookieName: '__Secure-next-auth.session-token',
    secureCookie: true
  }),
  buildSessionCookieUpdates: (
    _existing: string[],
    cookieName: string,
    value: string,
    maxAge: number
  ) => [{ name: cookieName, value, maxAge: value ? maxAge : 0 }]
}));

import { AuthNeiSessionUnavailableError, getApiAccessToken } from './server-auth';

describe('server-auth getApiAccessToken', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('AUTH_SECRET', 'test-secret');
    cookieGetAll.mockReturnValue([{ name: '__Secure-next-auth.session-token', value: 'raw' }]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(['AuthNeiSessionEnded', 'AccessTokenExpired'] as const)(
    'clears the session cookie and returns null on %s',
    async (error) => {
      const previous = { accessToken: 'old-token', authNeiSessionId: 'sid-1' } as JWT;
      readSessionToken.mockResolvedValue(previous);
      validateAuthNeiSession.mockResolvedValue({ ...previous, error });

      expect(await getApiAccessToken()).toBeNull();
      expect(cookieSet).toHaveBeenCalledWith(
        '__Secure-next-auth.session-token',
        '',
        expect.objectContaining({ maxAge: 0, httpOnly: true, secure: true })
      );
    }
  );

  it('persists a rotated token without transient AuthNeiSessionUnavailable error and throws', async () => {
    const previous = { accessToken: 'old-token', refreshToken: 'r1', authNeiSessionId: 'sid-1' } as JWT;
    readSessionToken.mockResolvedValue(previous);
    validateAuthNeiSession.mockResolvedValue({
      ...previous,
      accessToken: 'new-token',
      refreshToken: 'r2',
      error: 'AuthNeiSessionUnavailable'
    });
    encodeJwt.mockResolvedValue('encoded-new-token');

    await expect(getApiAccessToken()).rejects.toBeInstanceOf(AuthNeiSessionUnavailableError);
    expect(encodeJwt).toHaveBeenCalledWith(
      expect.objectContaining({
        token: expect.objectContaining({
          accessToken: 'new-token',
          refreshToken: 'r2',
          error: undefined
        })
      })
    );
    expect(cookieSet).toHaveBeenCalledWith(
      '__Secure-next-auth.session-token',
      'encoded-new-token',
      expect.objectContaining({ httpOnly: true, secure: true })
    );
  });
});
