import './globals.css';
import { ThemeProvider, ThemeToggle } from './providers';
import { ServiceWorker } from './components/ServiceWorker';
import { BRAND, BRAND_FULL_TITLE } from '@/lib/brand';

// Name, tagline and description live in lib/brand.ts so a rename is one
// file. The manifest link is added automatically by app/manifest.ts.
export const metadata = {
  title: BRAND_FULL_TITLE,
  description: BRAND.description,
  applicationName: BRAND.name,
  icons: { icon: '/icon.svg', apple: '/apple-touch-icon.png' },
  appleWebApp: { title: BRAND.name, statusBarStyle: 'black-translucent' },
};

export const viewport = {
  themeColor: '#2947DE',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>
        <ThemeProvider>
          {children}
          <ThemeToggle />
        </ThemeProvider>
        <ServiceWorker />
      </body>
    </html>
  );
}
