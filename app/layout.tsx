import type { ReactNode } from 'react';
import Script from 'next/script';
import { splashImages } from '../lib/splash-sizes.mjs';
import './globals.css';
export const metadata = {
  title: 'Anime Tracker',
  description: 'Your watchlist and episode progress',
  appleWebApp: { capable: true, title: 'Anime Tracker', statusBarStyle: 'black' as const },
};
export const viewport = { themeColor: '#0c0d13' };
const themeScript = `(() => {
  let theme;
  try { theme = localStorage.getItem('watchlist-theme'); } catch {}
  if (theme !== 'light' && theme !== 'dark') {
    theme = 'dark';
  }
  document.documentElement.dataset.theme = theme;
})();`;

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en" suppressHydrationWarning><head>
    {splashImages().map(({ href, media }) => <link key={href} rel="apple-touch-startup-image" href={href} media={media} />)}
  </head><body>
    {children}
    <Script id="watchlist-theme" strategy="beforeInteractive">{themeScript}</Script>
  </body></html>;
}
