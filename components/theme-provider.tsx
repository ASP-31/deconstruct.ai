'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

type Theme = 'light' | 'dark';
const ThemeContext = createContext<Theme>('light');
export const useTheme = () => useContext(ThemeContext);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>('light');
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = (value: Theme) => {
      document.documentElement.dataset.theme = value;
      setTheme(value);
    };
    let saved: string | null = null;
    try { saved = localStorage.getItem('deconstruct-theme'); } catch {}
    apply(saved === 'light' || saved === 'dark' ? saved : media.matches ? 'dark' : 'light');
    const change = () => {
      try { saved = localStorage.getItem('deconstruct-theme'); } catch {}
      if (saved !== 'light' && saved !== 'dark') apply(media.matches ? 'dark' : 'light');
    };
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  const toggle = () => {
    const next = theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    setTheme(next);
    try { localStorage.setItem('deconstruct-theme', next); } catch {}
  };
  return (
    <ThemeContext.Provider value={theme}>
      {children}
      <button type="button" onClick={toggle} aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
        className="fixed bottom-4 left-4 z-40 flex h-11 w-11 items-center justify-center rounded-full border border-insetStrong bg-raised text-ink shadow-md hover:text-accent">
        {theme === 'light' ? <Moon size={19} /> : <Sun size={19} />}
      </button>
    </ThemeContext.Provider>
  );
}
