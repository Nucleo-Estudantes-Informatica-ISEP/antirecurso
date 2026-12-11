'use client';

import { useMessages } from '@/i18n/client';

import { Button } from '@/components/ui/button';
import { useAnalyticsConfigured } from '@/components/utils/Analytics';
import { readConsent, subscribeConsent, writeConsent } from '@/lib/consent';
import { AnimatePresence, motion } from 'framer-motion';
import { Cookie } from 'lucide-react';
import Link from '@/i18n/navigation';
import { useEffect, useState } from 'react';

const CookieConsent: React.FC = () => {
  const t = useMessages();
  const analyticsConfigured = useAnalyticsConfigured();

  const [visible, setVisible] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    setVisible(readConsent() === 'unset');
    return subscribeConsent((state) => setVisible(state === 'unset'));
  }, []);

  const handleEssentialOnly = () => {
    writeConsent('essential');
    setVisible(false);
  };

  const handleAcceptAnalytics = () => {
    const saved = writeConsent('analytics');
    setSaveFailed(!saved);
    setVisible(!saved);
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          role="region"
          aria-label={t('copy.cookies')}
          initial={{ y: 80, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 80, opacity: 0 }}
          transition={{ duration: 0.3, ease: 'easeOut' }}
          className="fixed inset-x-0 bottom-4 z-40 px-4"
        >
          <div className="mx-auto max-w-3xl rounded-2xl border bg-card/95 backdrop-blur shadow-xl p-4 md:p-5 flex flex-col md:flex-row md:items-center gap-4">
            <div className="flex items-start gap-3 flex-1">
              <div className="flex size-9 items-center justify-center rounded-full bg-primary/10 text-primary shrink-0">
                <Cookie className="size-5" />
              </div>
              <div className="text-sm leading-6">
                <p>
                  {analyticsConfigured
                    ? t('consent.bannerAnalytics')
                    : t('copy.we_use_essential_cookies_to_ensure_antirecurso_works_correctly')}{' '}
                  <Link href="/cookie-policy" className="text-primary font-medium hover:underline">
                    {t('copy.learn_more_here')}
                  </Link>
                </p>
                {saveFailed && (
                  <p role="alert" className="text-destructive">{t('consent.saveFailed')}</p>
                )}
              </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-2 shrink-0">
              {analyticsConfigured ? (
                <>
                  <Button
                    variant="outline"
                    onClick={handleEssentialOnly}
                    className="w-full sm:w-auto"
                  >
                    {t('consent.essentialOnly')}
                  </Button>
                  <Button onClick={handleAcceptAnalytics} className="w-full sm:w-auto">
                    {t('consent.acceptAnalytics')}
                  </Button>
                </>
              ) : (
                <Button onClick={handleEssentialOnly} className="w-full md:w-auto">
                  {t('copy.confirm')}
                </Button>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default CookieConsent;
