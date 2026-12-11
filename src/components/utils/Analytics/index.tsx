'use client';

import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import type { AnalyticsConfig } from '@/lib/analytics-config';
import {
  clearPendingAnalyticsEvents,
  flushPendingAnalyticsEvents,
  setAnalyticsRuntimeEnabled,
  trackPageView
} from '@/lib/analytics';
import {
  hasAnalyticsConsent,
  readConsent,
  subscribeConsent,
  type ConsentState
} from '@/lib/consent';

const ANALYTICS_SCRIPT_SELECTOR = 'script[data-antirecurso-analytics="umami"]';

const AnalyticsConfiguredContext = createContext(false);

export function useAnalyticsConfigured(): boolean {
  return useContext(AnalyticsConfiguredContext);
}

interface AnalyticsProviderProps {
  config: AnalyticsConfig;
  children: React.ReactNode;
}

export function AnalyticsProvider({ config, children }: AnalyticsProviderProps) {
  const pathname = usePathname();
  const [browserOrigin, setBrowserOrigin] = useState<string | null>(null);
  const [consent, setConsent] = useState<ConsentState>('unset');
  const [scriptLoaded, setScriptLoaded] = useState(false);
  const lastTrackedPathRef = useRef<string | null>(null);

  // Anonymous CORS omits cookies for cross-origin scripts only.
  const analyticsConfigured = config.enabled && Boolean(
    browserOrigin && config.scriptUrl && config.websiteId &&
    new URL(config.scriptUrl).origin !== browserOrigin
  );

  useEffect(() => {
    setBrowserOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    setAnalyticsRuntimeEnabled(analyticsConfigured);
    return () => {
      setAnalyticsRuntimeEnabled(false);
    };
  }, [analyticsConfigured]);

  useEffect(() => {
    setConsent(readConsent());
    return subscribeConsent((state) => {
      if (!hasAnalyticsConsent(state)) clearPendingAnalyticsEvents();
      setConsent(state);
    });
  }, []);

  const active = analyticsConfigured && hasAnalyticsConsent(consent);

  useEffect(() => {
    if (!active || !config.scriptUrl || !config.websiteId) {
      setScriptLoaded(false);
      lastTrackedPathRef.current = null;
      document.querySelectorAll(ANALYTICS_SCRIPT_SELECTOR).forEach((el) => el.remove());
      delete window.umami;
      return;
    }

    let cancelled = false;
    const existing = document.querySelector<HTMLScriptElement>(ANALYTICS_SCRIPT_SELECTOR);
    if (existing) {
      if (typeof window.umami?.track === 'function') {
        flushPendingAnalyticsEvents();
        setScriptLoaded(true);
      }
      return;
    }

    const script = document.createElement('script');
    script.src = config.scriptUrl;
    script.async = true;
    script.defer = true;
    script.crossOrigin = 'anonymous';
    script.referrerPolicy = 'no-referrer';
    script.dataset.antirecursoAnalytics = 'umami';
    script.dataset.websiteId = config.websiteId;
    script.dataset.autoTrack = 'false';
    script.dataset.excludeSearch = 'true';
    script.dataset.doNotTrack = 'true';
    script.dataset.fetchCredentials = 'omit';
    if (config.domains) {
      script.dataset.domains = config.domains;
    }

    script.addEventListener('load', () => {
      if (cancelled) return;
      flushPendingAnalyticsEvents();
      setScriptLoaded(true);
    });
    script.addEventListener('error', () => {
      if (cancelled) return;
      clearPendingAnalyticsEvents();
      setScriptLoaded(false);
    });

    document.head.appendChild(script);

    return () => {
      cancelled = true;
      script.remove();
      setScriptLoaded(false);
      lastTrackedPathRef.current = null;
      delete window.umami;
    };
  }, [active, config.scriptUrl, config.websiteId, config.domains]);

  useEffect(() => {
    if (!active || !scriptLoaded || !pathname || pathname === lastTrackedPathRef.current) return;
    lastTrackedPathRef.current = trackPageView(pathname) ? pathname : null;
  }, [active, scriptLoaded, pathname]);

  return (
    <AnalyticsConfiguredContext.Provider value={analyticsConfigured}>
      {children}
    </AnalyticsConfiguredContext.Provider>
  );
}
