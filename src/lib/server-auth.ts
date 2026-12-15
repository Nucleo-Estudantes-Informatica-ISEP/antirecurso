import { cache } from 'react';
import { cookies } from 'next/headers';
import { getServerSession } from 'next-auth';
import type { JWT } from 'next-auth/jwt';
import { authOptions, validateAuthNeiSession } from '@/lib/auth';
import {
  buildSessionCookieUpdates,
  getSessionCookieConfig,
  readSessionToken
} from '@/lib/session-cookie';

export const CLIENT_SESSION_TOKEN = 'server-session';
const authDebugEnabled = process.env.AUTH_DEBUG === 'true';
const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

export async function getAppAuthSession() {
  return getServerSession(authOptions);
}

const resolveApiAccessToken = cache(async (): Promise<string | null> => {
  const jwtSession = await getJwtSessionFromCookies();
  if (!jwtSession) return null;

  const previous = jwtSession.token;
  const token = await validateAuthNeiSession(previous);
  if (token.error === 'AuthNeiSessionEnded' || token.error === 'AccessTokenExpired') {
    await writeSessionCookieIfPossible(jwtSession, '');
    return null;
  }
  if (token.accessToken !== previous.accessToken && process.env.AUTH_SECRET) {
    const { encode } = await import('next-auth/jwt');
    const persistedToken =
      token.error === 'AuthNeiSessionUnavailable' ? { ...token, error: undefined } : token;
    const encodedToken = await encode({
      token: persistedToken,
      secret: process.env.AUTH_SECRET,
      maxAge: SESSION_MAX_AGE_SECONDS
    });
    await writeSessionCookieIfPossible(jwtSession, encodedToken);
  }
  if (token.error === 'AuthNeiSessionUnavailable') throw new AuthNeiSessionUnavailableError();
  return token.error ? null : (token.accessToken ?? null);
});

export async function getApiAccessToken() {
  return resolveApiAccessToken();
}

export class AuthNeiSessionUnavailableError extends Error {}

async function writeSessionCookieIfPossible(session: JwtSession, value: string) {
  try {
    await writeSessionCookie(session, value);
  } catch (error) {
    if (authDebugEnabled) {
      console.warn('[auth][token] Could not update session cookies in this request:', error);
    }
  }
}

type JwtSession = {
  token: JWT;
  cookieName: string;
  secureCookie: boolean;
  existingCookieNames: string[];
};

async function getJwtSessionFromCookies(): Promise<JwtSession | null> {
  const allCookies = (await cookies()).getAll();
  const token = await readSessionToken(allCookies);
  if (!token) return null;

  return {
    ...getSessionCookieConfig(),
    token,
    existingCookieNames: allCookies.map(({ name }) => name)
  };
}

async function writeSessionCookie(session: JwtSession, encodedToken: string) {
  const cookieStore = await cookies();
  const updates = buildSessionCookieUpdates(
    session.existingCookieNames,
    session.cookieName,
    encodedToken,
    SESSION_MAX_AGE_SECONDS
  );

  for (const update of updates) {
    cookieStore.set(update.name, update.value, {
      path: '/',
      httpOnly: true,
      secure: session.secureCookie,
      sameSite: 'lax',
      maxAge: update.maxAge
    });
  }
}
