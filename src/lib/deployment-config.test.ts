import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const compose = readFileSync(new URL('../../compose.yml', import.meta.url), 'utf8');
const dockerfile = readFileSync(new URL('../../Dockerfile', import.meta.url), 'utf8');
const apiService = readFileSync(new URL('../services/api.ts', import.meta.url), 'utf8');

describe('Coolify deployment configuration', () => {
  it('uses the web service URL without a port suffix', () => {
    expect(compose).not.toContain('COOLIFY_URL');
    expect(compose).toContain('SERVICE_URL_WEB');
    expect(compose).not.toContain('SERVICE_URL_WEB_3000');
  });

  it('keeps Adonis and the protected Next BFF on separate paths', () => {
    expect(compose).toContain('/api/backend');
    expect(compose).toContain('/api/protected');
    expect(compose).toContain('NEXT_PUBLIC_BASE_URL');
    expect(dockerfile).toContain('ARG NEXT_PUBLIC_BASE_URL');
    expect(compose).not.toContain('NEXT_PUBLIC_PROTECTED_API_BASE_URL');
    expect(dockerfile).not.toContain('NEXT_PUBLIC_PROTECTED_API_BASE_URL');
    expect(apiService).toContain("PROTECTED_API_BASE_URL = '/api/protected'");
    expect(apiService).not.toContain('process.env.NEXT_PUBLIC_PROTECTED_API_BASE_URL');
  });

  it('requires an explicit or Coolify-generated session secret', () => {
    expect(compose).toContain('AUTH_SECRET: ${AUTH_SECRET:-${SERVICE_REALBASE64_64_AUTH:?');
    expect(compose).not.toContain('development-only-antirecurso-auth-secret-change-me');
  });

  it('derives AuthNEI scopes and the shared admin claim from project IDs', () => {
    expect(compose).toContain('AUTH_PROJECT_ID');
    expect(compose).toContain('AUTH_GLOBAL_PROJECT_ID');
    expect(compose).toContain('urn:zitadel:iam:org:projects:roles');
    expect(compose).toContain('urn:zitadel:iam:org:project:${AUTH_GLOBAL_PROJECT_ID}:roles');
  });

  it('passes Umami analytics settings at runtime rather than baking them at build time', () => {
    expect(compose).toContain('ANALYTICS_ENABLED');
    expect(compose).toContain('ANALYTICS_UMAMI_SCRIPT_URL');
    expect(compose).toContain('ANALYTICS_UMAMI_WEBSITE_ID');
    expect(compose).toContain('ANALYTICS_UMAMI_DOMAINS');
    expect(compose).not.toContain('NEXT_PUBLIC_ANALYTICS');
    expect(dockerfile).not.toContain('NEXT_PUBLIC_ANALYTICS');
  });
});
