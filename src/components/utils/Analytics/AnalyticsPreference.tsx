'use client';

import { useEffect, useId, useState } from 'react';
import * as Switch from '@radix-ui/react-switch';
import { useAnalyticsConfigured } from '@/components/utils/Analytics';
import { useMessages } from '@/i18n/client';
import Link from '@/i18n/navigation';
import { hasAnalyticsConsent, readConsent, subscribeConsent, writeConsent } from '@/lib/consent';

export default function AnalyticsPreference() {
  const id = useId();
  const t = useMessages();
  const analyticsConfigured = useAnalyticsConfigured();
  const [checked, setChecked] = useState(false);
  const [saveError, setSaveError] = useState<'enable' | 'disable' | null>(null);

  useEffect(() => {
    setChecked(hasAnalyticsConsent(readConsent()));
    return subscribeConsent((state) => setChecked(hasAnalyticsConsent(state)));
  }, []);

  function handleChange(nextChecked: boolean) {
    const saved = writeConsent(nextChecked ? 'analytics' : 'essential');
    setSaveError(saved ? null : nextChecked ? 'enable' : 'disable');
  }

  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div className="space-y-1">
        <label htmlFor={id} className="font-medium leading-none">
          {t('preferences.analytics')}
        </label>
        <p className="text-sm text-muted-foreground">
          {analyticsConfigured ? (
            <>
              {t('preferences.analyticsDescription')}{' '}
              <Link href="/cookie-policy" className="text-primary font-medium hover:underline">
                {t('copy.cookie_policy')}
              </Link>
            </>
          ) : (
            t('preferences.analyticsDisabledEnvironment')
          )}
        </p>
        {saveError && (
          <p role="alert" className="text-sm text-destructive">
            {t(saveError === 'disable' ? 'consent.revokeFailed' : 'consent.saveFailed')}
          </p>
        )}
      </div>
      <Switch.Root
        id={id}
        checked={analyticsConfigured && checked}
        disabled={!analyticsConfigured}
        onCheckedChange={handleChange}
        className="peer mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent bg-input transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary"
      >
        <Switch.Thumb className="pointer-events-none block size-5 rounded-full bg-background shadow-md ring-0 transition-transform data-[state=checked]:translate-x-5 data-[state=unchecked]:translate-x-0" />
      </Switch.Root>
    </div>
  );
}
