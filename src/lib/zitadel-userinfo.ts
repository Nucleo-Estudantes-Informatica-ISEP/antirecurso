import { getAuthNeiRoles, type AuthNeiRole } from './auth-nei-roles';

type FetchLike = typeof fetch;

type FetchAuthNeiUserInfoOptions = {
  issuer: string;
  accessToken: string;
  fetchImpl?: FetchLike;
};

export async function fetchAuthNeiUserInfo({
  issuer,
  accessToken,
  fetchImpl = fetch
}: FetchAuthNeiUserInfoOptions): Promise<Record<string, unknown>> {
  const normalizedIssuer = issuer.replace(/\/$/, '');
  const response = await fetchImpl(`${normalizedIssuer}/oidc/v1/userinfo`, {
    method: 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${accessToken}`
    }
  });

  if (!response.ok) {
    throw new Error(`ZITADEL userinfo failed with status ${response.status}.`);
  }

  return (await response.json()) as Record<string, unknown>;
}

export async function fetchAuthNeiRolesFromUserInfo(
  options: FetchAuthNeiUserInfoOptions
): Promise<AuthNeiRole[]> {
  const claims = await fetchAuthNeiUserInfo(options);
  return getAuthNeiRoles(claims);
}

const sessionCheckRequests = new Map<string, Promise<boolean>>();

async function requestAuthNeiSessionActive(
  sessionId: string,
  accessToken: string
): Promise<boolean> {
  const issuer = process.env.AUTH_ISSUER_URL?.trim().replace(/\/+$/, '');
  if (!issuer) throw new Error('AUTH_ISSUER_URL is not configured');

  const response = await fetch(`${issuer}/v2/sessions/${encodeURIComponent(sessionId)}`, {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (response.status === 401 || response.status === 404) return false;
  if (!response.ok) throw new Error(`AuthNEI session check failed with HTTP ${response.status}`);

  const { session } = await response.json();
  if (session?.id !== sessionId) return false;
  return !session.expirationDate || Date.parse(session.expirationDate) > Date.now();
}

export async function isAuthNeiSessionActive(
  sessionId: string | undefined,
  accessToken: string | undefined
): Promise<boolean> {
  if (!sessionId || !accessToken) return false;

  const key = `${sessionId}:${accessToken}`;
  const inFlight = sessionCheckRequests.get(key);
  if (inFlight) return inFlight;

  const request = requestAuthNeiSessionActive(sessionId, accessToken).finally(() => {
    sessionCheckRequests.delete(key);
  });
  sessionCheckRequests.set(key, request);
  return request;
}
