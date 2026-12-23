import { useMemo } from 'react';
import { useUiStore } from '../store/useUiStore';
import {
  ACCENT_THEME_PRESETS,
  AccentPalette,
  buildAccentPalette,
} from './colors';

export function useAccentTheme(): AccentPalette {
  const accentTheme = useUiStore(s => s.accentTheme);
  const dynamicAccentHex = useUiStore(s => s.dynamicAccentHex);

  return useMemo(() => {
    if (accentTheme === 'dynamic') {
      return buildAccentPalette(
        'dynamic',
        'Album Art',
        dynamicAccentHex || ACCENT_THEME_PRESETS.gold.primaryAccent,
      );
    }
    return ACCENT_THEME_PRESETS[accentTheme] ?? ACCENT_THEME_PRESETS.gold;
  }, [accentTheme, dynamicAccentHex]);
}

