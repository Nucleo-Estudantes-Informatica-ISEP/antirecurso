import { NextRequest, NextResponse } from 'next/server';
import { SERVER_API_BASE_URL } from '@/services/api';
import { AuthNeiSessionUnavailableError, getApiAccessToken } from '@/lib/server-auth';
import { isSameOriginRequest } from '@/lib/request-origin';
import { forwardBackendRequest } from '@/lib/backend-proxy';

export const dynamic = 'force-dynamic';

async function proxyRequest(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params;
  if (['GET', 'HEAD'].includes(request.method)) {
    if (path[0] === 'exams' && path[1] === 'generate') {
      return NextResponse.json(
        { message: 'Exam generation requires POST' },
        {
          status: 405,
          headers: { allow: 'POST' }
        }
      );
    }
  } else if (!isSameOriginRequest(request)) {
    return NextResponse.json({ message: 'Request origin is not allowed' }, { status: 403 });
  }
  let accessToken: string | null;
  try {
    accessToken = await getApiAccessToken();
  } catch (error) {
    if (!(error instanceof AuthNeiSessionUnavailableError)) throw error;
    return NextResponse.json(
      { message: 'Session check unavailable' },
      { status: 503, headers: { 'cache-control': 'private, no-store' } }
    );
  }

  if (!accessToken) {
    return NextResponse.json(
      { message: 'Authentication required' },
      { status: 401, headers: { 'cache-control': 'private, no-store' } }
    );
  }

  return forwardBackendRequest({
    request,
    path,
    accessToken,
    backendBaseUrl: SERVER_API_BASE_URL
  });
}

export const GET = proxyRequest;
export const POST = proxyRequest;
export const PATCH = proxyRequest;
export const PUT = proxyRequest;
export const DELETE = proxyRequest;
