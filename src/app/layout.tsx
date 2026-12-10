import { LanguageProvider } from '@/i18n/client';
import { getLanguage } from '@/i18n/server';
import Topbar from '@/components/navbar/Topbar';
import { AnalyticsProvider } from '@/components/utils/Analytics';
import CookieConsent from '@/components/utils/CookieConsent';
import ThemeProvider from '@/components/utils/Theme/ThemeProvider';
import { AuthContextProvider } from '@/contexts/AuthContext';
import { getAnalyticsConfig } from '@/lib/analytics-config';
import '@/styles/globals.css';
import { Suspense } from 'react';
import { Inter } from 'next/font/google';
import type { Metadata } from 'next';
import { getSiteUrl } from '@/lib/seo';

const inter = Inter({ subsets: ['latin'], variable: '--font-sans' });

export const metadata: Metadata = {
  metadataBase: new URL(getSiteUrl()),
  applicationName: 'AntiRecurso',
  title: { default: 'AntiRecurso', template: '%s | AntiRecurso' },
  description: 'AntiRecurso | NEI-ISEP'
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await getLanguage();
  const analyticsConfig = getAnalyticsConfig();
  return (
    <html lang={lang} suppressHydrationWarning>
      <body
        className={`min-h-screen bg-background text-foreground antialiased transition-colors font-sans ${inter.variable}`}
      >
        <LanguageProvider lang={lang}>
          <AuthContextProvider>
            <ThemeProvider>
              <AnalyticsProvider config={analyticsConfig}>
                <Suspense>
                  <div className="relative flex min-h-screen flex-col">
                    <Topbar />
                    <main className="flex-1 flex">
                      <div className="flex items-stretch w-full min-h-[calc(100vh-4.5rem)]">
                        {children}
                      </div>
                    </main>
                  </div>
                </Suspense>
                <CookieConsent />
              </AnalyticsProvider>
            </ThemeProvider>
          </AuthContextProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
