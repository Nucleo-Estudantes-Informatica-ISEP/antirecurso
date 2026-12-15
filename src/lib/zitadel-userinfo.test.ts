import { afterEach, describe, expect, it, vi } from 'vitest';

import { getAuthNeiRoles } from './auth-nei-roles';
import { fetchAuthNeiRolesFromUserInfo, isAuthNeiSessionActive } from './zitadel-userinfo';

describe('AntiRecurso AuthNEI role handling', () => {
  it('reads only the AntiRecurso project role claim', () => {
    const roles = getAuthNeiRoles({
      'urn:zitadel:iam:org:project:roles': {
        admin: { org: 'nei' }
      },
      'urn:zitadel:iam:org:project:orbit-project:roles': {
        admin: { org: 'nei' },
        nei_member: { org: 'nei' }
      }
    });

    expect(roles).toEqual(['admin']);
  });

  it('does not aggregate roles from another ZITADEL project', () => {
    const roles = getAuthNeiRoles({
      'urn:zitadel:iam:org:project:roles': {},
      'urn:zitadel:iam:org:project:orbit-project:roles': {
        admin: { org: 'nei' }
      }
    });

    expect(roles).toEqual([]);
  });

  it('revalidates refreshed roles through ZITADEL userinfo', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          'urn:zitadel:iam:org:project:roles': {
            admin: { org: 'nei' }
          }
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        }
      )
    );

    const roles = await fetchAuthNeiRolesFromUserInfo({
      issuer: 'https://auth.example.com/',
      accessToken: 'fresh-token',
      fetchImpl: fetchImpl as typeof fetch
    });

    expect(roles).toEqual(['admin']);
    expect(fetchImpl).toHaveBeenCalledWith('https://auth.example.com/oidc/v1/userinfo', {
      method: 'GET',
      redirect: 'error',
      signal: expect.any(AbortSignal),
      headers: {
        Accept: 'application/json',
        Authorization: 'Bearer fresh-token'
      }
    });
  });

  it('fails closed when userinfo cannot revalidate refreshed authorization', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 401 }));

    await expect(
      fetchAuthNeiRolesFromUserInfo({
        issuer: 'https://auth.example.com',
        accessToken: 'expired-or-invalid-token',
        fetchImpl: fetchImpl as typeof fetch
      })
    ).rejects.toThrow('ZITADEL userinfo failed with status 401.');
  });
});

describe('AuthNEI session activity checks', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('returns false when sessionId or accessToken is missing', async () => {
    expect(await isAuthNeiSessionActive(undefined, 'token')).toBe(false);
    expect(await isAuthNeiSessionActive('sid', undefined)).toBe(false);
  });

  it('throws when AUTH_ISSUER_URL is not configured', async () => {
    vi.stubEnv('AUTH_ISSUER_URL', '');
    await expect(isAuthNeiSessionActive('sid-1', 'token-1')).rejects.toThrow(
      'AUTH_ISSUER_URL is not configured'
    );
  });

  it('encodes sessionId, checks matching id and expirationDate, and coalesces concurrent requests', async () => {
    vi.stubEnv('AUTH_ISSUER_URL', 'https://auth.example.com///');
    const fetchMock = vi.fn(async () =>
      Response.json({
        session: {
          id: 'sid/with spaces',
          expirationDate: new Date(Date.now() + 60_000).toISOString()
        }
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const [a, b] = await Promise.all([
      isAuthNeiSessionActive('sid/with spaces', 'access-1'),
      isAuthNeiSessionActive('sid/with spaces', 'access-1')
    ]);

    expect(a).toBe(true);
    expect(b).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://auth.example.com/v2/sessions/sid%2Fwith%20spaces',
      expect.objectContaining({
        cache: 'no-store',
        redirect: 'error',
        headers: { Authorization: 'Bearer access-1' }
      })
    );
  });

  it('returns false on 401, 404, mismatched session id, or past expirationDate', async () => {
    vi.stubEnv('AUTH_ISSUER_URL', 'https://auth.example.com');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ session: { id: 'other-session' } }))
      .mockResolvedValueOnce(
        Response.json({
          session: { id: 'sid-1', expirationDate: new Date(Date.now() - 1000).toISOString() }
        })
      );
    vi.stubGlobal('fetch', fetchMock);

    expect(await isAuthNeiSessionActive('sid-1', 't1')).toBe(false);
    expect(await isAuthNeiSessionActive('sid-1', 't2')).toBe(false);
    expect(await isAuthNeiSessionActive('sid-1', 't3')).toBe(false);
    expect(await isAuthNeiSessionActive('sid-1', 't4')).toBe(false);
  });

  it('throws on 5xx responses so callers fail closed without clearing cookies', async () => {
    vi.stubEnv('AUTH_ISSUER_URL', 'https://auth.example.com');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 503 })));

    await expect(isAuthNeiSessionActive('sid-1', 't5')).rejects.toThrow(
      'AuthNEI session check failed with HTTP 503'
    );
  });
});
