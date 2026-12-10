// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/i18n/client';
import { trackPageView } from '@/lib/analytics';
import { readConsent, writeConsent } from '@/lib/consent';
import { AnalyticsProvider } from './index';
import AnalyticsPreference from './AnalyticsPreference';

vi.mock('next/navigation', () => ({
  usePathname: () => '/en/preferences'
}));

const enabledConfig = {
  enabled: true,
  scriptUrl: 'https://analytics.nei-isep.org/script.js',
  websiteId: '550e8400-e29b-41d4-a716-446655440000',
  domains: null
};

const disabledConfig = {
  enabled: false,
  scriptUrl: null,
  websiteId: null,
  domains: null
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  writeConsent('essential');
  localStorage.clear();
  document.querySelectorAll('script[data-antirecurso-analytics]').forEach((el) => el.remove());
  delete window.umami;
});

describe('AnalyticsPreference', () => {
  it('lets users enable and disable analytics consent in preferences', () => {
    render(
      <LanguageProvider lang="en">
        <AnalyticsProvider config={enabledConfig}>
          <AnalyticsPreference />
        </AnalyticsProvider>
      </LanguageProvider>
    );

    const toggle = screen.getByRole('switch', { name: 'Usage analytics' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(toggle);
    expect(readConsent()).toBe('analytics');
    expect(toggle).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(toggle);
    expect(readConsent()).toBe('essential');
    expect(toggle).toHaveAttribute('aria-checked', 'false');
  });

  it('disables the switch and explains when analytics is off in the environment', () => {
    writeConsent('analytics');
    render(
      <LanguageProvider lang="en">
        <AnalyticsProvider config={disabledConfig}>
          <AnalyticsPreference />
        </AnalyticsProvider>
      </LanguageProvider>
    );

    const toggle = screen.getByRole('switch', { name: 'Usage analytics' });
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('Analytics is disabled in this environment.')).toBeInTheDocument();
  });

  it('stops tracking and reports a failed revocation when the old opt-in is still readable', () => {
    writeConsent('analytics');
    render(
      <LanguageProvider lang="en">
        <AnalyticsProvider config={enabledConfig}>
          <AnalyticsPreference />
        </AnalyticsProvider>
      </LanguageProvider>
    );

    const toggle = screen.getByRole('switch', { name: 'Usage analytics' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    const storage = window.localStorage;
    const blockedStorage = new Proxy(storage, {
      get(target, key) {
        if (key !== 'setItem') return Reflect.get(target, key);
        return () => { throw new Error('QuotaExceededError'); };
      }
    });
    vi.spyOn(window, 'localStorage', 'get').mockReturnValue(blockedStorage);
    fireEvent.click(toggle);

    expect(storage.getItem('@AntiRecurso:consent')).toBe('analytics');
    expect(readConsent()).toBe('essential');
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('alert')).toHaveTextContent("Your browser couldn't save your analytics preference.");
    expect(document.querySelector('script[data-antirecurso-analytics]')).toBeNull();
    const track = vi.fn();
    window.umami = { track };
    expect(trackPageView('/en/preferences')).toBe(false);
    expect(track).not.toHaveBeenCalled();
  });
});
