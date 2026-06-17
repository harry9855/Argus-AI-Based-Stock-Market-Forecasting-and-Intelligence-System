import type { Metadata, Viewport } from 'next';
import { TopBarWrapper } from '@/components/layout/TopBarWrapper';
import '../styles/globals.css';

export const metadata: Metadata = {
  title: { default: 'ARGUS — AI Financial Intelligence', template: '%s | ARGUS' },
  description: 'AI-powered stock market prediction and wealth management platform',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#080c14',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning>
      <body className="bg-bg-primary text-text-primary antialiased">
        <TopBarWrapper>
          {children}
        </TopBarWrapper>
      </body>
    </html>
  );
}
