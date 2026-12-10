// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnalyticsProvider } from '@/components/utils/Analytics';
import { LanguageProvider } from '@/i18n/client';
import { readConsent } from '@/lib/consent';
import CookieConsent from './index';

vi.mock('next/navigation', () => ({
  usePathname: () => '/en/exams'
}));

vi.mock('framer-motion', () => ({
  AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
  motion: {
    div: ({
      children,
      role,
      'aria-label': ariaLabel,
      className
    }: React.HTMLAttributes<HTMLDivElement>) => (
      <div role={role} aria-label={ariaLabel} className={className}>
        {children}
      </div>
    )
  }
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
  localStorage.clear();
  document.querySelectorAll('script[data-antirecurso-analytics]').forEach((el) => el.remove());
  delete window.umami;
});

describe('CookieConsent', () => {
  it('offers essential-only and accept-analytics choices when analytics is configured', () => {
    render(
      <LanguageProvider lang="en">
        <AnalyticsProvider config={enabledConfig}>
          <CookieConsent />
        </AnalyticsProvider>
      </LanguageProvider>
    );

    expect(screen.getByRole('button', { name: 'Essential only' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Accept analytics' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Essential only' }));
    expect(readConsent()).toBe('essential');
    expect(document.querySelector('script[data-antirecurso-analytics]')).toBeNull();
  });

  it('stores analytics consent and loads tracker when accepted', () => {
    render(
      <LanguageProvider lang="en">
        <AnalyticsProvider config={enabledConfig}>
          <CookieConsent />
        </AnalyticsProvider>
      </LanguageProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Accept analytics' }));
    expect(readConsent()).toBe('analytics');
    expect(document.querySelector('script[data-antirecurso-analytics="umami"]')).not.toBeNull();
  });

  it('shows only essential confirmation when analytics is disabled in the environment', () => {
    render(
      <LanguageProvider lang="en">
        <AnalyticsProvider config={disabledConfig}>
          <CookieConsent />
        </AnalyticsProvider>
      </LanguageProvider>
    );

    expect(screen.queryByRole('button', { name: 'Accept analytics' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(readConsent()).toBe('essential');
  });

  it('keeps analytics off and reports when opt-in cannot be saved', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    render(
      <LanguageProvider lang="en">
        <AnalyticsProvider config={enabledConfig}>
          <CookieConsent />
        </AnalyticsProvider>
      </LanguageProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Accept analytics' }));
    expect(screen.getByRole('alert')).toHaveTextContent("Your browser couldn't save your analytics preference.");
    expect(screen.getByRole('button', { name: 'Essential only' })).toBeVisible();
    expect(document.querySelector('script[data-antirecurso-analytics]')).toBeNull();
  });
});
