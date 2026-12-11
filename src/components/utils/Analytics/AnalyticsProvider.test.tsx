// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { trackEvent } from '@/lib/analytics';
import { writeConsent } from '@/lib/consent';
import { AnalyticsProvider } from './index';

const navigation = vi.hoisted(() => ({ pathname: '/en/exams' }));

vi.mock('next/navigation', () => ({
  usePathname: () => navigation.pathname
}));

const enabledConfig = {
  enabled: true,
  scriptUrl: 'https://analytics.nei-isep.org/script.js',
  websiteId: '550e8400-e29b-41d4-a716-446655440000',
  domains: 'antirecurso.nei-isep.org'
};

const disabledConfig = {
  enabled: false,
  scriptUrl: null,
  websiteId: null,
  domains: null
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.querySelectorAll('script[data-antirecurso-analytics]').forEach((el) => el.remove());
  delete window.umami;
  navigation.pathname = '/en/exams';
  vi.restoreAllMocks();
});

describe('AnalyticsProvider', () => {
  it('refuses to download a same-origin tracker even with saved consent', () => {
    writeConsent('analytics');
    render(
      <AnalyticsProvider config={{ ...enabledConfig, scriptUrl: `${window.location.origin}/script.js` }}>
        <div />
      </AnalyticsProvider>
    );

    expect(document.querySelector('script[data-antirecurso-analytics]')).toBeNull();
    expect(trackEvent('note_opened', { subject_id: 17 })).toBe(false);
  });

  it('does not inject the Umami script when disabled or without consent', () => {
    writeConsent('analytics');
    const first = render(
      <AnalyticsProvider config={disabledConfig}>
        <div />
      </AnalyticsProvider>
    );
    expect(document.querySelector('script[data-antirecurso-analytics]')).toBeNull();
    first.unmount();

    localStorage.clear();
    render(
      <AnalyticsProvider config={enabledConfig}>
        <div />
      </AnalyticsProvider>
    );
    expect(document.querySelector('script[data-antirecurso-analytics]')).toBeNull();
  });

  it('loads the Umami script on consent, tracks sanitized SPA routes once, and unloads on revocation', () => {
    const track = vi.fn();
    const view = render(
      <AnalyticsProvider config={enabledConfig}>
        <div />
      </AnalyticsProvider>
    );

    expect(document.querySelector('script[data-antirecurso-analytics]')).toBeNull();

    act(() => {
      writeConsent('analytics');
    });

    const script = document.querySelector<HTMLScriptElement>(
      'script[data-antirecurso-analytics="umami"]'
    );
    expect(script).not.toBeNull();
    expect(script?.src).toBe(enabledConfig.scriptUrl);
    expect(script?.defer).toBe(true);
    expect(script?.async).toBe(true);
    expect(script?.crossOrigin).toBe('anonymous');
    expect(script?.referrerPolicy).toBe('no-referrer');
    expect(script?.dataset.websiteId).toBe(enabledConfig.websiteId);
    expect(script?.dataset.autoTrack).toBe('false');
    expect(script?.dataset.excludeSearch).toBe('true');
    expect(script?.dataset.doNotTrack).toBe('true');
    expect(script?.dataset.fetchCredentials).toBe('omit');
    expect(script?.dataset.domains).toBe(enabledConfig.domains);

    act(() => {
      window.umami = { track };
      script?.dispatchEvent(new Event('load'));
    });

    expect(track).toHaveBeenCalledTimes(1);

    // Rerendering on the same path (e.g. router.refresh()) must not double-track.
    view.rerender(
      <AnalyticsProvider config={enabledConfig}>
        <div />
      </AnalyticsProvider>
    );
    expect(track).toHaveBeenCalledTimes(1);

    // Navigating to a new public route tracks it once.
    navigation.pathname = '/en/exams/42/review';
    view.rerender(
      <AnalyticsProvider config={enabledConfig}>
        <div />
      </AnalyticsProvider>
    );
    expect(track).toHaveBeenCalledTimes(2);
    const updater = track.mock.calls[1][0] as (props: Record<string, unknown>) => Record<string, unknown>;
    expect(updater({})).toEqual({ url: '/en/exams/[id]/review' });

    // Navigating to an admin route sends no pageview.
    navigation.pathname = '/en/login';
    view.rerender(
      <AnalyticsProvider config={enabledConfig}>
        <div />
      </AnalyticsProvider>
    );
    expect(track).toHaveBeenCalledTimes(2);

    navigation.pathname = '/en/exams/42/review';
    view.rerender(
      <AnalyticsProvider config={enabledConfig}>
        <div />
      </AnalyticsProvider>
    );
    expect(track).toHaveBeenCalledTimes(3);

    // Revoking consent removes the script and clears window.umami immediately.
    act(() => {
      writeConsent('essential');
    });
    expect(document.querySelector('script[data-antirecurso-analytics]')).toBeNull();
    expect(window.umami).toBeUndefined();
  });

  it('discards pending product events when consent is revoked before the script loads', () => {
    writeConsent('analytics');
    render(
      <AnalyticsProvider config={enabledConfig}>
        <div />
      </AnalyticsProvider>
    );

    expect(trackEvent('note_opened', { subject_id: 17 })).toBe(true);

    act(() => {
      writeConsent('essential');
    });
    act(() => {
      writeConsent('analytics');
    });

    const track = vi.fn();
    const script = document.querySelector('script[data-antirecurso-analytics]');
    expect(script).not.toBeNull();
    act(() => {
      window.umami = { track };
      script?.dispatchEvent(new Event('load'));
    });

    expect(track).toHaveBeenCalledTimes(1);
    expect(track.mock.calls[0][0]({})).toMatchObject({ url: '/en/exams' });
    expect(track.mock.calls[0][0]({})).not.toHaveProperty('name');
  });
});
