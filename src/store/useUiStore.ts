import { NativeModules } from 'react-native';
import { create } from 'zustand';
import { getDatabase } from '../database/client';
import { runMigrations } from '../database/migrations';
import { getSettingInDb, setSettingInDb } from '../database/songRepository';
import { AccentThemeId } from '../theme/colors';

const ACCENT_THEME_KEY = 'accent_theme';

interface UiState {
  hasCompletedOnboarding: boolean;
  accentTheme: AccentThemeId;
  dynamicAccentHex: string | null;
  completeOnboarding: () => void;
  loadUiPreferences: () => Promise<void>;
  setAccentTheme: (theme: AccentThemeId) => Promise<void>;
  updateDynamicAccentForArtwork: (artworkUri?: string | null) => Promise<void>;
}

const VALID_THEMES = new Set<AccentThemeId>([
  'gold',
  'emerald',
  'crimson',
  'ocean',
  'dynamic',
]);

export const useUiStore = create<UiState>((set, get) => ({
  hasCompletedOnboarding: false,
  accentTheme: 'gold',
  dynamicAccentHex: null,
  completeOnboarding: () => set({ hasCompletedOnboarding: true }),
  loadUiPreferences: async () => {
    try {
      const db = getDatabase();
      await runMigrations(db);
      const saved = await getSettingInDb(db, ACCENT_THEME_KEY);
      if (saved && VALID_THEMES.has(saved as AccentThemeId)) {
        set({ accentTheme: saved as AccentThemeId });
      }
    } catch {
      // keep default theme on DB read failure
    }
  },
  setAccentTheme: async (theme: AccentThemeId) => {
    set({ accentTheme: theme });
    try {
      const db = getDatabase();
      await runMigrations(db);
      await setSettingInDb(db, ACCENT_THEME_KEY, theme);
    } catch {
      // ignore persistence failure
    }
  },
  updateDynamicAccentForArtwork: async (artworkUri?: string | null) => {
    if (get().accentTheme !== 'dynamic') {
      return;
    }
    if (!artworkUri) {
      set({ dynamicAccentHex: null });
      return;
    }
    try {
      const mod = NativeModules.MediaScanner as
        | { extractArtworkColor?: (uri: string) => Promise<string | null> }
        | undefined;
      if (!mod?.extractArtworkColor) {
        set({ dynamicAccentHex: null });
        return;
      }
      const hex = await mod.extractArtworkColor(artworkUri);
      set({ dynamicAccentHex: hex || null });
    } catch {
      set({ dynamicAccentHex: null });
    }
  },
}));
