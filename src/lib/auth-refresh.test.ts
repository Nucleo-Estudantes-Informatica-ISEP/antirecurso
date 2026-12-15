import { afterEach, describe, expect, it, vi } from 'vitest';
import type { JWT } from 'next-auth/jwt';

import { refreshAccessToken, validateAuthNeiSession } from './auth';

describe('access-token refresh', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('coalesces concurrent refreshes for the same rotating token', async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);

      if (url.endsWith('/oauth/v2/token')) {
        return new Response(
          JSON.stringify({
            access_token: 'new-access-token',
            refresh_token: 'new-refresh-token',
            expires_in: 3600
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/oidc/v1/userinfo')) {
        return new Response(JSON.stringify({}), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }

      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const token = {
      accessToken: 'old-access-token',
      refreshToken: 'old-refresh-token'
    } as JWT;

    const [first, second] = await Promise.all([
      refreshAccessToken(token),
      refreshAccessToken(token)
    ]);

    const tokenRequests = fetchMock.mock.calls.filter(([input]) =>
      String(input).endsWith('/oauth/v2/token')
    );
    const userInfoRequests = fetchMock.mock.calls.filter(([input]) =>
      String(input).endsWith('/oidc/v1/userinfo')
    );

    expect(tokenRequests).toHaveLength(1);
    expect(userInfoRequests).toHaveLength(1);
    expect(first.accessToken).toBe('new-access-token');
    expect(second.refreshToken).toBe('new-refresh-token');
  });

  it('rejects a renewed token when its original AuthNEI session has ended', async () => {
    vi.stubEnv('AUTH_ISSUER_URL', 'https://auth.example.test');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ access_token: 'fresh-access-token', expires_in: 3600 })
      )
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);

    const token = await validateAuthNeiSession({
      authNeiSessionId: 'original-session',
      accessToken: 'expired-access-token',
      accessTokenExpiresAt: 1,
      refreshToken: 'still-valid-refresh-token'
    });

    expect(token.error).toBe('AuthNeiSessionEnded');
    expect(fetchMock).toHaveBeenLastCalledWith(
      'https://auth.example.test/v2/sessions/original-session',
      expect.objectContaining({ headers: { Authorization: 'Bearer fresh-access-token' } })
    );
  });

  it('allows a verified session again after a temporary AuthNEI outage', async () => {
    vi.stubEnv('AUTH_ISSUER_URL', 'https://auth.example.test');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ session: { id: 'existing-session' } }));
    vi.stubGlobal('fetch', fetchMock);
    const current = { accessToken: 'access-token', authNeiSessionId: 'existing-session' };

    const unavailable = await validateAuthNeiSession(current);
    expect(unavailable.error).toBe('AuthNeiSessionUnavailable');
    expect(await validateAuthNeiSession(unavailable)).toMatchObject(current);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith(
      'https://auth.example.test/v2/sessions/existing-session',
      expect.objectContaining({ headers: { Authorization: 'Bearer access-token' } })
    );
  });
});
