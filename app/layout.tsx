import type { Metadata } from 'next';
import { Newsreader } from 'next/font/google';
import './globals.css';
import { ThemeProvider } from '@/components/theme-provider';

const newsreader = Newsreader({
  subsets: ['latin'],
  variable: '--font-serif',
  display: 'swap',
  style: ['normal', 'italic'],
});

export const metadata: Metadata = {
  title: 'Deconstruct.ai',
  description: 'Read any codebase.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={newsreader.variable} suppressHydrationWarning>
      <body className="min-h-screen bg-paper font-serif text-ink antialiased">
        <script dangerouslySetInnerHTML={{ __html: `try { var t = localStorage.getItem('deconstruct-theme'); document.documentElement.dataset.theme = t === 'light' || t === 'dark' ? t : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; } catch(e) {}` }} />
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
