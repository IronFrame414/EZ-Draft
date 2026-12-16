// EZD-347 (vault/plans/EZD-347.md Build step 5; D-088)
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import '../styles/tokens.css';
import '../styles/globals.css';
import { instrumentSans, dmMono } from '../styles/fonts';
import { APP_NAME, THEME_COLOR } from '../lib/pwa/app-meta';
import { IconSprite } from '../components/icon/IconSprite';
import { AppRouterBridge } from '../components/nav/AppRouterBridge';
import { ServiceWorkerRegistration } from '../components/pwa/ServiceWorkerRegistration';

export const metadata: Metadata = {
  title: 'EZ Draft',
  appleWebApp: { capable: true, title: APP_NAME, statusBarStyle: 'default' },
};

// EZD-2122 (audit A1; Q-0907): viewportFit 'cover' makes iOS report the safe-area insets (without it every
// env(safe-area-inset-*) is 0). The page then also runs under the notch, so the phone header and the editor frame
// add the top and side insets in the same change.
export const viewport: Viewport = { themeColor: THEME_COLOR, viewportFit: 'cover' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${instrumentSans.variable} ${dmMono.variable}`}>
      <body>
        <IconSprite />
        <AppRouterBridge />
        {children}
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}
