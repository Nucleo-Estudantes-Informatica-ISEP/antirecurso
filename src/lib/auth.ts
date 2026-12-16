import type { NextAuthOptions } from 'next-auth';
import type { JWT } from 'next-auth/jwt';
import ZitadelProvider from 'next-auth/providers/zitadel';
import { getAuthNeiRoles, getAuthNeiRolesFromJwt } from './auth-nei-roles';
import { apiFetch } from '@/services/apiClient';
import { getSessionCookieConfig } from './session-cookie';
import { shouldRefreshAccessToken } from './token-lifetime';
import {
  fetchAuthNeiRolesFromUserInfo,
  fetchAuthNeiUserInfo,
  isAuthNeiSessionActive
} from './zitadel-userinfo';

const authDebugEnabled = process.env.AUTH_DEBUG === 'true';
const refreshRequests = new Map<string, Promise<JWT>>();

const requiredEnv = {
  authClientId: process.env.AUTH_CLIENT_ID ?? '',
  authIssuerUrl: process.env.AUTH_ISSUER_URL ?? ''
};

const ZITADEL_AUDIENCE_SCOPE = 'urn:zitadel:iam:org:project:id:zitadel:aud';
const DEFAULT_AUTH_SCOPES = 'openid email profile offline_access';

function buildAuthScopes(rawScopes: string | undefined): string {
  const baseScopes = rawScopes?.trim() ? rawScopes : DEFAULT_AUTH_SCOPES;
  return Array.from(new Set([...baseScopes.split(/\s+/).filter(Boolean), ZITADEL_AUDIENCE_SCOPE])).join(' ');
}

const OAUTH_CHECK_COOKIE_MAX_AGE_SECONDS = 30 * 60;
const OAUTH_HTTP_TIMEOUT_MS = 10_000;

const zitadelProviderConfig: Parameters<typeof ZitadelProvider>[0] = {
  clientId: requiredEnv.authClientId,
  issuer: requiredEnv.authIssuerUrl,
  clientSecret: process.env.AUTH_CLIENT_SECRET ?? '',
  httpOptions: {
    timeout: OAUTH_HTTP_TIMEOUT_MS
  },
  authorization: {
    params: {
      scope: buildAuthScopes(process.env.AUTH_SCOPES)
    }
  }
};

async function requestRefreshedAccessToken(token: JWT): Promise<JWT> {
  try {
    if (authDebugEnabled) {
      console.info('[auth][jwt] Attempting to refresh access token...');
    }

    const response = await fetch(`${requiredEnv.authIssuerUrl}/oauth/v2/token`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        client_id: requiredEnv.authClientId,
        client_secret: process.env.AUTH_CLIENT_SECRET ?? '',
        grant_type: 'refresh_token',
        refresh_token: token.refreshToken ?? ''
      })
    });

    const refreshedTokens = (await response.json()) as Record<string, unknown>;

    if (!response.ok) {
      throw new Error(`Token endpoint returned HTTP ${response.status}`);
    }

    const refreshedAccessToken = refreshedTokens.access_token;
    const expiresIn = Number(refreshedTokens.expires_in);

    if (
      typeof refreshedAccessToken !== 'string' ||
      refreshedAccessToken.length === 0 ||
      !Number.isFinite(expiresIn) ||
      expiresIn <= 0
    ) {
      throw new Error('ZITADEL refresh response is missing a valid access token or expiry.');
    }

    // Re-read userinfo with the newly issued provider token instead of assuming
    // the refreshed JWT always carries role assertions. This keeps app-specific
    // authorization current while the single-flight refresh prevents concurrent
    // requests from racing a rotating refresh token.
    const refreshedRoles = await fetchAuthNeiRolesFromUserInfo({
      issuer: requiredEnv.authIssuerUrl,
      accessToken: refreshedAccessToken
    });

    if (authDebugEnabled) {
      console.info('[auth][jwt] Access token refreshed and AuthNEI roles revalidated.');
    }

    return {
      ...token,
      accessToken: refreshedAccessToken,
      accessTokenExpiresAt: Date.now() + expiresIn * 1000,
      refreshToken:
        typeof refreshedTokens.refresh_token === 'string'
          ? refreshedTokens.refresh_token
          : token.refreshToken,
      authNeiRoles: refreshedRoles,
      error: undefined
    };
  } catch (error) {
    if (authDebugEnabled) {
      console.error('[auth][jwt] Failed to refresh access token:', error);
    }

    return {
      ...token,
      authNeiRoles: [],
      error: 'AccessTokenExpired'
    };
  }
}

export async function refreshAccessToken(token: JWT): Promise<JWT> {
  if (!token.refreshToken) {
    return {
      ...token,
      authNeiRoles: [],
      error: 'AccessTokenExpired'
    };
  }

  const existingRequest = refreshRequests.get(token.refreshToken);
  if (existingRequest) return existingRequest;

  const refreshRequest = requestRefreshedAccessToken(token);
  refreshRequests.set(token.refreshToken, refreshRequest);

  try {
    return await refreshRequest;
  } finally {
    if (refreshRequests.get(token.refreshToken) === refreshRequest) {
      refreshRequests.delete(token.refreshToken);
    }
  }
}

async function revokeSession(token: JWT) {
  const refreshed = token.refreshToken ? await refreshRequests.get(token.refreshToken) : undefined;
  const accessTokens = new Set([token.accessToken, refreshed?.accessToken].filter(Boolean));
  const refreshToken = refreshed?.refreshToken ?? token.refreshToken;
  const providerTokens = new Set([refreshToken, ...accessTokens].filter(Boolean));

  const responses = await Promise.allSettled([
    ...Array.from(accessTokens, (accessToken) =>
      apiFetch('user/session/revoke', {
        accessToken,
        method: 'POST',
        cache: 'no-store',
        signal: AbortSignal.timeout(5000)
      })
    ),
    ...Array.from(providerTokens, (providerToken) =>
      fetch(`${requiredEnv.authIssuerUrl.replace(/\/+$/, '')}/oauth/v2/revoke`, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
        body: new URLSearchParams({
          client_id: requiredEnv.authClientId,
          client_secret: process.env.AUTH_CLIENT_SECRET ?? '',
          token: providerToken!
        })
      })
    )
  ]);

  if (responses.some((result) => result.status === 'rejected' || !result.value.ok)) {
    console.warn('[auth] Session token revocation was incomplete.');
  }
}

const useSecureCookies = getSessionCookieConfig().secureCookie;
const oauthCookiePrefix = useSecureCookies ? '__Secure-' : '';

export const authOptions: NextAuthOptions = {
  secret: process.env.AUTH_SECRET,
  useSecureCookies,
  cookies: {
    pkceCodeVerifier: {
      name: `${oauthCookiePrefix}next-auth.pkce.code_verifier`,
      options: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: useSecureCookies,
        maxAge: OAUTH_CHECK_COOKIE_MAX_AGE_SECONDS
      }
    },
    state: {
      name: `${oauthCookiePrefix}next-auth.state`,
      options: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: useSecureCookies,
        maxAge: OAUTH_CHECK_COOKIE_MAX_AGE_SECONDS
      }
    }
  },
  events: {
    async signOut(message) {
      if ('token' in message && message.token) await revokeSession(message.token);
    }
  },
  session: {
    strategy: 'jwt'
  },
  pages: {
    signIn: '/login'
  },
  providers: [ZitadelProvider(zitadelProviderConfig)],
  callbacks: {
    async signIn({ profile, account }) {
      const accessToken = account?.access_token;
      const callbackSubject =
        (typeof profile?.sub === 'string' ? profile.sub : undefined) ?? account?.providerAccountId;

      if (typeof accessToken !== 'string' || accessToken.length === 0 || !callbackSubject) {
        return false;
      }

      try {
        // The ZITADEL NextAuth provider builds `profile` from the ID token. AuthNEI
        // intentionally does not copy UserInfo claims into the ID token, so email
        // verification must be checked against the OIDC UserInfo endpoint instead.
        const userInfo = await fetchAuthNeiUserInfo({
          issuer: requiredEnv.authIssuerUrl,
          accessToken
        });
        const userInfoSubject = typeof userInfo.sub === 'string' ? userInfo.sub : undefined;

        return userInfo.email_verified === true && userInfoSubject === callbackSubject;
      } catch (error) {
        if (authDebugEnabled) {
          console.error('[auth][signIn] Failed to verify ZITADEL userinfo:', error);
        }
        return false;
      }
    },
    async jwt({ token, account, profile }) {
      if (account) {
        token.authNeiSessionId =
          typeof profile?.sid === 'string' && profile.sid.trim() ? profile.sid.trim() : undefined;
        token.accessToken = account.access_token;
        token.accessTokenExpiresAt = account.expires_at ? account.expires_at * 1000 : undefined;
        token.refreshToken = account.refresh_token;
        const profileRoles = getAuthNeiRoles(profile as Record<string, unknown> | undefined);
        const accessTokenRoles = getAuthNeiRolesFromJwt(account.access_token);
        token.authNeiRoles = profileRoles.length ? profileRoles : accessTokenRoles;

        if (authDebugEnabled) {
          console.info('[auth][jwt]', {
            phase: 'account-received',
            provider: account.provider,
            hasAccessToken: typeof account.access_token === 'string',
            hasIdToken: typeof account.id_token === 'string',
            hasRefreshToken: typeof account.refresh_token === 'string',
            expiresAt: account.expires_at ?? null
          });
        }
      }

      token.userEmail =
        (typeof profile?.email === 'string' ? profile.email : undefined) ?? token.userEmail;
      token.userName =
        (typeof profile?.name === 'string' ? profile.name : undefined) ?? token.userName;

      if (!account) return validateAuthNeiSession(token);

      const isExpired = shouldRefreshAccessToken(token.accessTokenExpiresAt);

      if (isExpired) {
        if (token.refreshToken) {
          return await refreshAccessToken(token);
        }
        token.authNeiRoles = [];
        token.error = 'AccessTokenExpired';
      } else {
        delete token.error;
      }

      if (authDebugEnabled) {
        console.info('[auth][jwt]', {
          phase: 'token-returned',
          hasAccessToken: typeof token.accessToken === 'string',
          hasRefreshToken: typeof token.refreshToken === 'string',
          hasUserEmail: typeof token.userEmail === 'string',
          hasUserName: typeof token.userName === 'string',
          error: token.error ?? null,
          accessTokenExpiresAt:
            typeof token.accessTokenExpiresAt === 'number' ? token.accessTokenExpiresAt : null
        });
      }

      return token;
    },
    async session({ session, token }) {
      if (token.error) delete session.user;
      if (session.user) {
        session.user.id = typeof token.sub === 'string' ? token.sub : undefined;
        session.user.email =
          typeof token.userEmail === 'string' ? token.userEmail : session.user.email;
        session.user.name = typeof token.userName === 'string' ? token.userName : session.user.name;
        session.user.roles = token.error ? [] : (token.authNeiRoles ?? []);
      }

      session.error = token.error;

      return session;
    }
  }
};

export async function validateAuthNeiSession(token: JWT): Promise<JWT> {
  if (token.error === 'AuthNeiSessionEnded') return token;
  if (!token.authNeiSessionId) return { ...token, error: 'AuthNeiSessionEnded' };

  const current =
    token.error === 'AccessTokenExpired' || shouldRefreshAccessToken(token.accessTokenExpiresAt)
      ? await refreshAccessToken(token)
      : token;
  if (current.error === 'AccessTokenExpired') return current;

  // A refresh grant can outlive the separate AuthNEI browser session.
  try {
    if (!(await isAuthNeiSessionActive(current.authNeiSessionId, current.accessToken))) {
      return { ...current, error: 'AuthNeiSessionEnded' };
    }
    return current.error ? { ...current, error: undefined } : current;
  } catch {
    return { ...current, error: 'AuthNeiSessionUnavailable' };
  }
}
