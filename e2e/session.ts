import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { encode } from 'next-auth/jwt';

export const sessionCookieName = '__Secure-next-auth.session-token';

export async function signIn(page: Page, role: 'student' | 'admin') {
  const secret = process.env.E2E_SESSION_SECRET;
  if (!secret) throw new Error('Playwright did not initialize the session secret');
  const sessionId = randomUUID();
  const value = await encode({
    secret,
    maxAge: 600,
    token: {
      sub: role,
      name: role === 'student' ? 'Practice Student' : 'Practice Admin',
      accessToken: role + ':' + sessionId,
      authNeiSessionId: sessionId,
      accessTokenExpiresAt: Date.now() + 600_000,
      authNeiRoles: role === 'admin' ? ['admin'] : []
    }
  });
  await page.context().addCookies([
    {
      name: sessionCookieName,
      value,
      // Chromium requires a secure URL to seed this cookie and sends it on loopback HTTP.
      url: 'https://localhost:43188',
      secure: true,
      httpOnly: true
    }
  ]);
  return sessionId;
}
