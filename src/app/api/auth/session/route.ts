import { NextResponse } from 'next/server';
import {
  AuthNeiSessionUnavailableError,
  CLIENT_SESSION_TOKEN,
  getApiAccessToken
} from '@/lib/server-auth';
import { apiFetch } from '@/services/apiClient';

const cacheHeaders = { 'cache-control': 'private, no-store' };

const authDebugEnabled = process.env.AUTH_DEBUG === 'true';

export async function GET() {
  let accessToken: string | null;
  try {
    accessToken = await getApiAccessToken();
  } catch (error) {
    if (!(error instanceof AuthNeiSessionUnavailableError)) throw error;
    return new NextResponse(null, { status: 503, headers: cacheHeaders });
  }

  if (authDebugEnabled) {
    console.info('[auth][session-route]', {
      hasAccessToken: Boolean(accessToken)
    });
  }

  if (!accessToken) {
    if (authDebugEnabled) {
      console.warn('[auth][session-route]', {
        reason: 'missing-access-token'
      });
    }

    return new NextResponse(null, { status: 401, headers: cacheHeaders });
  }

  const res = await apiFetch('user', {
    authenticated: true,
    accessToken,
    cache: 'no-store'
  });

  if (!res.ok) {
    if (authDebugEnabled) {
      console.warn('[auth][session-route]', {
        reason: 'backend-user-fetch-failed',
        backendStatus: res.status
      });
    }

    const headers = new Headers(cacheHeaders);
    const contentType = res.headers.get('content-type');
    const requestId = res.headers.get('x-request-id');
    if (contentType) headers.set('content-type', contentType);
    if (requestId) headers.set('x-request-id', requestId);

    return new NextResponse(res.body, { status: res.status, headers });
  }

  return NextResponse.json(
    { token: CLIENT_SESSION_TOKEN, user: await res.json() },
    { status: 200, headers: cacheHeaders }
  );
}
