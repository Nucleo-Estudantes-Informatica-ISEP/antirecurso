export interface AnalyticsConfig {
  enabled: boolean;
  scriptUrl: string | null;
  websiteId: string | null;
  domains: string | null;
}

const DISABLED_CONFIG: AnalyticsConfig = {
  enabled: false,
  scriptUrl: null,
  websiteId: null,
  domains: null
};

const WEBSITE_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;
const DOMAIN_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function parseScriptUrl(raw: string | undefined, allowLoopbackHttp: boolean): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol === 'https:') return parsed.toString();
  if (
    allowLoopbackHttp &&
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
  ) {
    return parsed.toString();
  }

  return null;
}

function parseWebsiteId(raw: string | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed || !WEBSITE_ID_PATTERN.test(trimmed)) return null;
  return trimmed;
}

function parseDomains(raw: string | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;

  const valid = trimmed
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length <= 253 && entry.split('.').every((label) => DOMAIN_LABEL_PATTERN.test(label)));

  return valid.length ? valid.join(',') : null;
}

export function resolveAnalyticsConfig(
  env: Record<string, string | undefined> = process.env
): AnalyticsConfig {
  const rawEnabled = env.ANALYTICS_ENABLED?.trim().toLowerCase();
  const explicitEnabled = rawEnabled === 'true';

  if (rawEnabled === 'false') return DISABLED_CONFIG;
  if (rawEnabled && !explicitEnabled) return DISABLED_CONFIG;
  if (!explicitEnabled && env.NODE_ENV !== 'production') return DISABLED_CONFIG;

  const scriptUrl = parseScriptUrl(env.ANALYTICS_UMAMI_SCRIPT_URL, explicitEnabled);
  const websiteId = parseWebsiteId(env.ANALYTICS_UMAMI_WEBSITE_ID);
  const rawDomains = env.ANALYTICS_UMAMI_DOMAINS?.trim();
  const domains = parseDomains(rawDomains);
  if (!scriptUrl || !websiteId || (rawDomains && !domains)) return DISABLED_CONFIG;

  return {
    enabled: true,
    scriptUrl,
    websiteId,
    domains
  };
}

export function getAnalyticsConfig(): AnalyticsConfig {
  return resolveAnalyticsConfig(process.env);
}
