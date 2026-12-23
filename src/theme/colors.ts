export const colors = {
  // Mandatory Black & Gold Design Tokens
  AMOLED_BACKGROUND: '#080808',
  SURFACE_PRIMARY: '#151515',
  SURFACE_SECONDARY: '#202020',
  SURFACE_ELEVATED: '#282828',

  PRIMARY_GOLD: '#D8B56A',
  SECONDARY_GOLD: '#A9853F',
  MUTED_GOLD: '#6F572F',

  TEXT_PRIMARY: '#F5F5F5',
  TEXT_SECONDARY: '#A1A1AA',
  TEXT_MUTED: '#71717A',

  SUCCESS: '#86EFAC',
  ERROR: '#F87171',
  BORDER: '#30291D',

  // Semantic aliases mapped to Black & Gold tokens
  background: '#080808',
  surface: '#151515',
  elevatedSurface: '#282828',
  primaryAccent: '#D8B56A',
  primaryAccentMuted: 'rgba(216, 181, 106, 0.16)',
  primaryAccentGlow: 'rgba(216, 181, 106, 0.30)',
  primaryText: '#F5F5F5',
  secondaryText: '#A1A1AA',
  mutedText: '#71717A',
  success: '#86EFAC',
  successMuted: 'rgba(134, 239, 172, 0.14)',
  error: '#F87171',
  errorMuted: 'rgba(248, 113, 113, 0.14)',
  border: '#30291D',
  borderStrong: 'rgba(216, 181, 106, 0.28)',
  overlay: 'rgba(8, 8, 8, 0.86)',
} as const;

export type ColorToken = keyof typeof colors;

export type AccentThemeId = 'gold' | 'emerald' | 'crimson' | 'ocean' | 'dynamic';

export interface AccentPalette {
  id: AccentThemeId;
  label: string;
  primaryAccent: string;
  secondaryAccent: string;
  primaryAccentMuted: string;
  primaryAccentGlow: string;
  borderStrong: string;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map(c => c + c)
          .join('')
      : clean;
  if (full.length !== 6) {
    return { r: 216, g: 181, b: 106 };
  }
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
    return { r: 216, g: 181, b: 106 };
  }
  return { r, g, b };
}

export function buildAccentPalette(
  id: AccentThemeId,
  label: string,
  hex: string,
): AccentPalette {
  const { r, g, b } = hexToRgb(hex);
  const darker = (factor: number) => {
    const dr = Math.max(0, Math.round(r * factor));
    const dg = Math.max(0, Math.round(g * factor));
    const db = Math.max(0, Math.round(b * factor));
    return `#${[dr, dg, db].map(v => v.toString(16).padStart(2, '0')).join('')}`;
  };
  return {
    id,
    label,
    primaryAccent: hex,
    secondaryAccent: darker(0.78),
    primaryAccentMuted: `rgba(${r}, ${g}, ${b}, 0.16)`,
    primaryAccentGlow: `rgba(${r}, ${g}, ${b}, 0.30)`,
    borderStrong: `rgba(${r}, ${g}, ${b}, 0.28)`,
  };
}

export const ACCENT_THEME_PRESETS: Record<
  Exclude<AccentThemeId, 'dynamic'>,
  AccentPalette
> = {
  gold: buildAccentPalette('gold', 'Gold', '#D8B56A'),
  emerald: buildAccentPalette('emerald', 'Emerald', '#34D399'),
  crimson: buildAccentPalette('crimson', 'Crimson', '#FB7185'),
  ocean: buildAccentPalette('ocean', 'Ocean Blue', '#38BDF8'),
};

export const ACCENT_THEME_OPTIONS: Array<{
  id: AccentThemeId;
  label: string;
  swatch: string;
}> = [
  { id: 'gold', label: 'Gold', swatch: '#D8B56A' },
  { id: 'emerald', label: 'Emerald', swatch: '#34D399' },
  { id: 'crimson', label: 'Crimson', swatch: '#FB7185' },
  { id: 'ocean', label: 'Ocean Blue', swatch: '#38BDF8' },
  { id: 'dynamic', label: 'Album Art', swatch: '#C084FC' },
];
