import { AppearanceConfig, DEFAULT_APPEARANCE_CONFIG } from './api.ts';

export type CustomColorsConfig = NonNullable<AppearanceConfig['custom_colors']>;
export type CustomGradientConfig = NonNullable<AppearanceConfig['custom_gradient']>;
export type FontFamilyKey = NonNullable<AppearanceConfig['font_family']>;

export const FONT_FAMILY_OPTIONS: Array<{
  value: FontFamilyKey;
  label: string;
  desc: string;
  css: string;
  displayCss: string;
}> = [
  {
    value: 'dm-sans',
    label: 'DM Sans (Bawaan)',
    desc: 'Bersih & rapi untuk tabel angka',
    css: '"DM Sans", ui-sans-serif, system-ui, sans-serif',
    displayCss: '"Plus Jakarta Sans", "DM Sans", ui-sans-serif, system-ui, sans-serif',
  },
  {
    value: 'jakarta',
    label: 'Plus Jakarta Sans',
    desc: 'Modern khas SaaS Indonesia',
    css: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
    displayCss: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
  },
  {
    value: 'inter',
    label: 'Inter (Tailwind)',
    desc: 'Standar dashboard keuangan',
    css: '"Inter", ui-sans-serif, system-ui, sans-serif',
    displayCss: '"Inter", ui-sans-serif, system-ui, sans-serif',
  },
  {
    value: 'poppins',
    label: 'Poppins',
    desc: 'Tegas, geometris & ramah mata',
    css: '"Poppins", ui-sans-serif, system-ui, sans-serif',
    displayCss: '"Poppins", ui-sans-serif, system-ui, sans-serif',
  },
  {
    value: 'ibm-plex',
    label: 'IBM Plex Sans',
    desc: 'Nuansa korporat & akuntansi',
    css: '"IBM Plex Sans", ui-sans-serif, system-ui, sans-serif',
    displayCss: '"IBM Plex Sans", ui-sans-serif, system-ui, sans-serif',
  },
  {
    value: 'system',
    label: 'System UI (Native)',
    desc: 'Ringan & cepat sesuai OS',
    css: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    displayCss: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  },
];

export interface TailwindThemePack {
  id: string;
  label: string;
  desc: string;
  dots: [string, string, string];
  patch: Partial<AppearanceConfig>;
}

export interface TableThemePreset {
  id: string;
  label: string;
  odd: string;
  even: string;
  divider: string;
}

export const TABLE_THEME_PRESETS: TableThemePreset[] = [
  { id: 'slate', label: 'Default (Putih / Abu)', odd: '#ffffff', even: '#f3f4f6', divider: '#e5e7eb' },
  { id: 'high', label: 'Kontras Tinggi', odd: '#ffffff', even: '#e2e8f0', divider: '#94a3b8' },
  { id: 'sky', label: 'Sky Lembut', odd: '#ffffff', even: '#e0f2fe', divider: '#bae6fd' },
  { id: 'emerald', label: 'Emerald', odd: '#ffffff', even: '#ecfdf5', divider: '#a7f3d0' },
  { id: 'indigo', label: 'Indigo Halus', odd: '#ffffff', even: '#eef2ff', divider: '#c7d2fe' },
  { id: 'stone', label: 'Stone Hangat', odd: '#ffffff', even: '#f5f5f4', divider: '#d6d3d1' },
];

export const TAILWIND_THEME_PACKS: TailwindThemePack[] = [
  {
    id: 'tw-slate',
    label: 'Tailwind Slate',
    desc: 'Bersih, netral & tajam',
    dots: ['#0f172a', '#f8fafc', '#2563eb'],
    patch: {
      color_mode: 'light',
      sidebar_theme: 'slate',
      header_theme: 'white',
      accent_color: 'blue',
      main_bg_theme: 'slate',
      card_surface_style: 'standard',
      card_border_style: 'solid',
      card_border_width: 'thin',
      card_border_color: '#e2e8f0',
      table_row_odd_bg: '#ffffff',
      table_row_even_bg: '#f3f4f6',
      table_divider_color: '#e5e7eb',
      custom_gradient: { ...DEFAULT_APPEARANCE_CONFIG.custom_gradient!, enabled: false },
    },
  },
  {
    id: 'tw-sky',
    label: 'Sky & Indigo',
    desc: 'Segar bergradasi lembut',
    dots: ['#0f172a', '#e0f2fe', '#4f46e5'],
    patch: {
      color_mode: 'light',
      sidebar_theme: 'navy',
      header_theme: 'sky',
      accent_color: 'indigo',
      main_bg_theme: 'cool',
      card_surface_style: 'soft',
      card_border_style: 'solid',
      card_border_width: 'thin',
      card_border_color: '#bae6fd',
      table_row_odd_bg: '#ffffff',
      table_row_even_bg: '#f0f9ff',
      table_divider_color: '#bae6fd',
      custom_gradient: {
        enabled: true,
        angle: 135,
        use_via: true,
        from_color: '#f0f9ff',
        via_color: '#f8fafc',
        to_color: '#eef2ff',
        targets: { main_bg: true, header: false, sidebar: false, cards: false },
      },
    },
  },
  {
    id: 'tw-emerald',
    label: 'Emerald Ledger',
    desc: 'Nuansa finansial hijau',
    dots: ['#064e3b', '#ecfdf5', '#059669'],
    patch: {
      color_mode: 'light',
      sidebar_theme: 'emerald',
      header_theme: 'emerald',
      accent_color: 'emerald',
      main_bg_theme: 'custom',
      card_surface_style: 'standard',
      card_border_style: 'solid',
      card_border_width: 'thin',
      card_border_color: '#a7f3d0',
      table_row_odd_bg: '#ffffff',
      table_row_even_bg: '#ecfdf5',
      table_divider_color: '#a7f3d0',
      custom_colors: {
        ...DEFAULT_APPEARANCE_CONFIG.custom_colors!,
        main_bg: '#f0fdf4',
      },
      custom_gradient: { ...DEFAULT_APPEARANCE_CONFIG.custom_gradient!, enabled: false },
    },
  },
  {
    id: 'tw-zinc',
    label: 'Zinc Minimal',
    desc: 'Terang minimalis & fokus',
    dots: ['#ffffff', '#f4f4f5', '#0f172a'],
    patch: {
      color_mode: 'light',
      sidebar_theme: 'light',
      header_theme: 'white',
      accent_color: 'custom',
      main_bg_theme: 'custom',
      card_surface_style: 'standard',
      card_border_style: 'solid',
      card_border_width: 'thin',
      card_border_color: '#e4e4e7',
      table_row_odd_bg: '#ffffff',
      table_row_even_bg: '#f4f4f5',
      table_divider_color: '#d4d4d8',
      custom_colors: {
        ...DEFAULT_APPEARANCE_CONFIG.custom_colors!,
        accent_color: '#18181b',
        main_bg: '#f4f4f5',
      },
      custom_gradient: { ...DEFAULT_APPEARANCE_CONFIG.custom_gradient!, enabled: false },
    },
  },
  {
    id: 'tw-warm',
    label: 'Stone Anti-Silau',
    desc: 'Krem hangat nyaman mata',
    dots: ['#1e293b', '#fef3c7', '#0d9488'],
    patch: {
      color_mode: 'light',
      sidebar_theme: 'slate',
      header_theme: 'amber',
      accent_color: 'teal',
      main_bg_theme: 'warm',
      card_surface_style: 'soft',
      card_border_style: 'solid',
      card_border_width: 'thin',
      card_border_color: '#e7e5e4',
      table_row_odd_bg: '#ffffff',
      table_row_even_bg: '#f5f5f4',
      table_divider_color: '#d6d3d1',
      custom_gradient: { ...DEFAULT_APPEARANCE_CONFIG.custom_gradient!, enabled: false },
    },
  },
  {
    id: 'tw-dark',
    label: 'Slate Dark',
    desc: 'Mode gelap malam hari',
    dots: ['#090e1a', '#1e293b', '#3b82f6'],
    patch: {
      color_mode: 'dark',
      sidebar_theme: 'slate',
      accent_color: 'blue',
      card_border_style: 'solid',
      card_border_width: 'thin',
      card_border_color: 'auto',
    },
  },
];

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

export function resolveFontSizePx(cfg?: Partial<AppearanceConfig> | null): number {
  const raw = Number(cfg?.font_size_px);
  if (Number.isFinite(raw) && raw >= 12 && raw <= 20) {
    return Math.round(raw);
  }
  if (cfg?.font_scale === 'compact') return 14;
  if (cfg?.font_scale === 'large') return 17;
  return 15;
}

export function mergeAppearanceConfig(
  incoming?: Partial<AppearanceConfig> | null,
): AppearanceConfig {
  const cfg = incoming || {};
  return {
    ...DEFAULT_APPEARANCE_CONFIG,
    ...cfg,
    font_size_px: resolveFontSizePx(cfg),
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
