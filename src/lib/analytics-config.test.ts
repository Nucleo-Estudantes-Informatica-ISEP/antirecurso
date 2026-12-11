import { describe, expect, it } from 'vitest';
import { resolveAnalyticsConfig } from './analytics-config';

const validUrl = 'https://analytics.nei-isep.org/script.js';
const validId = '550e8400-e29b-41d4-a716-446655440000';

describe('resolveAnalyticsConfig', () => {
  it('stays disabled by default in development and test even with credentials set', () => {
    for (const nodeEnv of ['development', 'test']) {
      expect(
        resolveAnalyticsConfig({
          NODE_ENV: nodeEnv,
          ANALYTICS_UMAMI_SCRIPT_URL: validUrl,
          ANALYTICS_UMAMI_WEBSITE_ID: validId
        })
      ).toEqual({
        enabled: false,
        scriptUrl: null,
        websiteId: null,
        domains: null
      });
    }
  });

  it('enables in development/test only when ANALYTICS_ENABLED=true and config is valid', () => {
    expect(
      resolveAnalyticsConfig({
        NODE_ENV: 'development',
        ANALYTICS_ENABLED: 'true',
        ANALYTICS_UMAMI_SCRIPT_URL: 'http://127.0.0.1:43189/umami/script.js',
        ANALYTICS_UMAMI_WEBSITE_ID: validId
      })
    ).toEqual({
      enabled: true,
      scriptUrl: 'http://127.0.0.1:43189/umami/script.js',
      websiteId: validId,
      domains: null
    });
  });

  it('enables automatically in production when script URL and website ID are valid', () => {
    expect(
      resolveAnalyticsConfig({
        NODE_ENV: 'production',
        ANALYTICS_UMAMI_SCRIPT_URL: ` ${validUrl} `,
        ANALYTICS_UMAMI_WEBSITE_ID: ` ${validId} `,
        ANALYTICS_UMAMI_DOMAINS: ' antirecurso.nei-isep.org, www.antirecurso.nei-isep.org '
      })
    ).toEqual({
      enabled: true,
      scriptUrl: validUrl,
      websiteId: validId,
      domains: 'antirecurso.nei-isep.org,www.antirecurso.nei-isep.org'
    });
  });

  it('allows explicit opt-out via ANALYTICS_ENABLED=false in production', () => {
    expect(
      resolveAnalyticsConfig({
        NODE_ENV: 'production',
        ANALYTICS_ENABLED: 'false',
        ANALYTICS_UMAMI_SCRIPT_URL: validUrl,
        ANALYTICS_UMAMI_WEBSITE_ID: validId
      }).enabled
    ).toBe(false);
  });

  it('disables analytics when a supplied allowlist has no valid hostnames', () => {
    for (const domains of ['https://staging.example.test', ', ,', 'staging..example.test', 'staging.-example.test']) {
      expect(resolveAnalyticsConfig({
        NODE_ENV: 'production',
        ANALYTICS_UMAMI_SCRIPT_URL: validUrl,
        ANALYTICS_UMAMI_WEBSITE_ID: validId,
        ANALYTICS_UMAMI_DOMAINS: domains
      }).enabled).toBe(false);
    }
  });

  it('rejects insecure or malformed script URLs and website IDs', () => {
    for (const badUrl of [
      '',
      'javascript:alert(1)',
      'http://analytics.nei-isep.org/script.js',
      '/relative/script.js'
    ]) {
      expect(
        resolveAnalyticsConfig({
          NODE_ENV: 'production',
          ANALYTICS_ENABLED: 'true',
          ANALYTICS_UMAMI_SCRIPT_URL: badUrl,
          ANALYTICS_UMAMI_WEBSITE_ID: validId
        }).enabled
      ).toBe(false);
    }

    for (const badId of ['', 'short', 'bad id with spaces', '<script>']) {
      expect(
        resolveAnalyticsConfig({
          NODE_ENV: 'production',
          ANALYTICS_ENABLED: 'true',
          ANALYTICS_UMAMI_SCRIPT_URL: validUrl,
          ANALYTICS_UMAMI_WEBSITE_ID: badId
        }).enabled
      ).toBe(false);
    }
  });
});
