import { useEffect, useState } from 'react';
import { getCurrentCloudUserKey } from './appCloudStore.ts';

export interface MashThemeState {
  theme: string;
  isLight: boolean;
}

function readThemeState(): MashThemeState {
  if (typeof document === 'undefined') return { theme: 'dark', isLight: false };
  const cls = document.body.className;
  const match = cls.match(/theme-([a-z0-9_-]+)/i);
  const theme = match ? match[1] : 'dark';
  return { theme, isLight: theme === 'light' };
}

export function useMashTheme(): MashThemeState {
  const [state, setState] = useState<MashThemeState>(() => readThemeState());

  useEffect(() => {
    const obs = new MutationObserver(() => {
      setState(readThemeState());
    });
    obs.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  return state;
}

export function useMashUserKey(): string {
  const [userKey, setUserKey] = useState<string>(() => getCurrentCloudUserKey());

  useEffect(() => {
    const handler = () => setUserKey(getCurrentCloudUserKey());
    window.addEventListener('mashos_user_changed', handler);
    return () => window.removeEventListener('mashos_user_changed', handler);
  }, []);

  return userKey;
}
