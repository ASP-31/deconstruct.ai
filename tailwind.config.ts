import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './app/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './hooks/**/*.{ts,tsx}',
    './lib/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        serif: ['var(--font-serif)', 'Georgia', 'serif'],
        mono: ['Consolas', 'Menlo', 'monospace'],
      },
      colors: {
        paper: 'rgb(var(--paper) / <alpha-value>)',
        raised: 'rgb(var(--raised) / <alpha-value>)',
        inset: 'rgb(var(--inset) / <alpha-value>)',
        insetStrong: 'rgb(var(--inset-strong) / <alpha-value>)',
        ink: 'rgb(var(--ink) / <alpha-value>)',
        muted: 'rgb(var(--muted) / <alpha-value>)',
        subtle: 'rgb(var(--subtle) / <alpha-value>)',
        accent: 'rgb(var(--accent) / <alpha-value>)',
        danger: 'rgb(var(--danger) / <alpha-value>)',
      },
      maxWidth: {
        canvas: '1500px',
        prose: '76ch',
      },
      fontSize: {
        caption: ['0.8125rem', { lineHeight: '1.4', letterSpacing: '0.02em' }],
        body: ['1.0625rem', { lineHeight: '1.7' }],
        subhead: ['1.375rem', { lineHeight: '1.35', letterSpacing: '-0.01em' }],
        heading: ['2rem', { lineHeight: '1.2', letterSpacing: '-0.02em' }],
        title: ['2.75rem', { lineHeight: '1.1', letterSpacing: '-0.025em' }],
        'display-sm': ['3rem', { lineHeight: '1.05', letterSpacing: '-0.025em' }],
        display: ['4.5rem', { lineHeight: '1.02', letterSpacing: '-0.03em' }],
      },
      boxShadow: {
        drawer: '-16px 0 64px rgba(28, 26, 23, 0.14)',
        menu: '0 24px 80px rgba(28, 26, 23, 0.18)',
      },
    },
  },
  plugins: [],
};

export default config;
