import { AppearanceConfig, DEFAULT_APPEARANCE_CONFIG } from './api.ts';

export type CustomColorsConfig = NonNullable<AppearanceConfig['custom_colors']>;
export type CustomGradientConfig = NonNullable<AppearanceConfig['custom_gradient']>;

export function normalizeHex(raw: string | undefined | null, fallback = '#0f172a'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  const shortMatch = trimmed.match(/^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/);
  if (shortMatch) {
    return `#${shortMatch[1]}${shortMatch[1]}${shortMatch[2]}${shortMatch[2]}${shortMatch[3]}${shortMatch[3]}`.toLowerCase();
  }
  return fallback;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = normalizeHex(hex, '#0f172a').slice(1);
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

export function getRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function isLightHex(hex: string): boolean {
  return getRelativeLuminance(hex) > 0.36;
}

export function getContrastTextHex(hex: string): '#0f172a' | '#ffffff' {
  return isLightHex(hex) ? '#0f172a' : '#ffffff';
}

export function buildCustomGradientCss(grad: CustomGradientConfig | undefined): string {
  const g = grad || DEFAULT_APPEARANCE_CONFIG.custom_gradient!;
  const angle = Number.isFinite(Number(g.angle)) ? Math.min(360, Math.max(0, Math.round(Number(g.angle)))) : 135;
  const from = normalizeHex(g.from_color, '#eff6ff');
  const via = normalizeHex(g.via_color, '#f8fafc');
  const to = normalizeHex(g.to_color, '#ecfdf5');
  if (g.use_via) {
    return `linear-gradient(${angle}deg, ${from} 0%, ${via} 50%, ${to} 100%)`;
  }
  return `linear-gradient(${angle}deg, ${from} 0%, ${to} 100%)`;
}

export function isLightGradient(grad: CustomGradientConfig | undefined): boolean {
  const g = grad || DEFAULT_APPEARANCE_CONFIG.custom_gradient!;
  const stops = g.use_via
    ? [normalizeHex(g.from_color, '#eff6ff'), normalizeHex(g.via_color, '#f8fafc'), normalizeHex(g.to_color, '#ecfdf5')]
    : [normalizeHex(g.from_color, '#eff6ff'), normalizeHex(g.to_color, '#ecfdf5')];
  const avgLum = stops.reduce((sum, hex) => sum + getRelativeLuminance(hex), 0) / stops.length;
  return avgLum > 0.36;
}

export function mergeAppearanceConfig(
  incoming?: Partial<AppearanceConfig> | null,
): AppearanceConfig {
  const cfg = incoming || {};
  return {
    ...DEFAULT_APPEARANCE_CONFIG,
    ...cfg,
    custom_colors: {
      ...DEFAULT_APPEARANCE_CONFIG.custom_colors!,
      ...(cfg.custom_colors || {}),
    },
    custom_gradient: {
      ...DEFAULT_APPEARANCE_CONFIG.custom_gradient!,
      ...(cfg.custom_gradient || {}),
      targets: {
        ...DEFAULT_APPEARANCE_CONFIG.custom_gradient!.targets,
        ...(cfg.custom_gradient?.targets || {}),
      },
    },
    nav_visibility: {
      ...DEFAULT_APPEARANCE_CONFIG.nav_visibility,
      ...(cfg.nav_visibility || {}),
    },
    nav_labels: {
      ...DEFAULT_APPEARANCE_CONFIG.nav_labels,
      ...(cfg.nav_labels || {}),
    },
    feature_prefs: {
      ...DEFAULT_APPEARANCE_CONFIG.feature_prefs,
      ...(cfg.feature_prefs || {}),
    },
    dashboard_sections: {
      ...DEFAULT_APPEARANCE_CONFIG.dashboard_sections,
      ...(cfg.dashboard_sections || {}),
    },
  };
}
