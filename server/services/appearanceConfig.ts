import type Database from 'better-sqlite3';
import { getDb } from '../db.ts';

export const DEFAULT_APPEARANCE_CONFIG = {
  app_name: 'Joyonet Ledger',
  company_name: 'Perwira Media ISP',
  app_tagline: 'Sistem Keuangan & Akuntansi ISP',
  company_address: '',
  company_phone: '',
  company_logo_data_url: '',
  receipt_footer: 'Terima kasih atas pembayaran tepat waktu.',
  default_due_days: 10,
  dashboard_title: 'Ringkasan Keuangan & Operasional ISP',
  dashboard_subtitle: 'Data terhubung langsung ke jurnal double-entry & transaksi terverifikasi',
  sidebar_theme: 'slate' as 'slate' | 'navy' | 'emerald' | 'light' | 'custom',
  accent_color: 'blue' as 'blue' | 'emerald' | 'indigo' | 'teal' | 'rose' | 'custom',
  header_theme: 'sky' as 'sky' | 'indigo' | 'emerald' | 'teal' | 'amber' | 'rose' | 'slate' | 'white' | 'custom',
  main_bg_theme: 'slate' as 'slate' | 'white' | 'warm' | 'cool' | 'custom',
  color_mode: 'light' as 'light' | 'dark',
  card_surface_style: 'standard' as 'standard' | 'soft' | 'gradient' | 'custom',
  custom_colors: {
    sidebar_bg: '#0f172a',
    header_bg: '#f0f9ff',
    accent_color: '#2563eb',
    main_bg: '#f2f4f7',
    card_bg: '#ffffff',
  },
  custom_gradient: {
    enabled: false,
    angle: 135,
    use_via: true,
    from_color: '#eff6ff',
    via_color: '#f8fafc',
    to_color: '#ecfdf5',
    targets: {
      main_bg: true,
      header: false,
      sidebar: false,
      cards: false,
    },
  },
  card_radius: 'rounded',
  card_shadow: 'soft',
  card_border_style: 'solid' as 'solid' | 'dashed' | 'none',
  card_border_width: 'thin' as 'thin' | 'medium' | 'thick',
  card_border_color: 'auto',
  table_density: 'comfortable',
  table_zebra: true,
  table_row_odd_bg: '#ffffff',
  table_row_even_bg: '#f3f4f6',
  table_divider_color: '#e5e7eb',
  font_scale: 'normal',
  font_family: 'dm-sans' as 'dm-sans' | 'jakarta' | 'inter' | 'poppins' | 'ibm-plex' | 'system',
  font_size_px: 15,
  sidebar_default_collapsed: false,
  chart_columns: 2,
  nav_visibility: {
    customers: true,
    invoices: true,
    transactions: true,
    tripay: true,
    reconciliation: true,
    'manual-payments': true,
    expenses: true,
    accounting: true,
    reports: true,
    ai: true,
    users: true,
    audit: true,
    backups: true,
    qa: true,
  },
  nav_labels: {} as Record<string, string>,
  feature_prefs: {
    default_page_size: 25,
    hide_onboarding_guide: false,
    journal_default_view: 'compact',
    reports_hide_zero_default: true,
    auto_logout_minutes: 30,
  },
  dashboard_sections: {
    kpi_cards: true,
    cash_breakdown: true,
    chart_daily_revenue: true,
    chart_monthly_pnl: true,
    chart_payment_methods: true,
    chart_ar_aging: true,
    chart_customer_growth: true,
    table_alerts: true,
    table_latest_payments: true,
    table_unpaid_invoices: true,
    table_latest_expenses: true,
    table_latest_tripay: true,
  },
};

export type AppearanceConfigServer = typeof DEFAULT_APPEARANCE_CONFIG;

function sanitizeHexColor(raw: unknown, fallback: string): string {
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

export function getAppearanceConfig(db: Database.Database = getDb()): AppearanceConfigServer {
  const row = db.prepare(`SELECT value_plain FROM app_settings WHERE key = 'appearance_config'`).get() as
    | { value_plain: string }
    | undefined;
  if (!row?.value_plain) return DEFAULT_APPEARANCE_CONFIG;
  try {
    const parsed = JSON.parse(row.value_plain);
    return {
      ...DEFAULT_APPEARANCE_CONFIG,
      ...parsed,
      custom_colors: {
        ...DEFAULT_APPEARANCE_CONFIG.custom_colors,
        ...(parsed?.custom_colors || {}),
      },
      custom_gradient: {
        ...DEFAULT_APPEARANCE_CONFIG.custom_gradient,
        ...(parsed?.custom_gradient || {}),
        targets: {
          ...DEFAULT_APPEARANCE_CONFIG.custom_gradient.targets,
          ...(parsed?.custom_gradient?.targets || {}),
        },
      },
      nav_visibility: {
        ...DEFAULT_APPEARANCE_CONFIG.nav_visibility,
        ...(parsed?.nav_visibility || {}),
      },
      nav_labels: {
        ...DEFAULT_APPEARANCE_CONFIG.nav_labels,
        ...(parsed?.nav_labels || {}),
      },
      feature_prefs: {
        ...DEFAULT_APPEARANCE_CONFIG.feature_prefs,
        ...(parsed?.feature_prefs || {}),
      },
      dashboard_sections: {
        ...DEFAULT_APPEARANCE_CONFIG.dashboard_sections,
        ...(parsed?.dashboard_sections || {}),
      },
    };
  } catch {
    return DEFAULT_APPEARANCE_CONFIG;
  }
}

export function sanitizeAppearanceConfig(rawInput: unknown, current: AppearanceConfigServer): AppearanceConfigServer {
  const b = rawInput && typeof rawInput === 'object' ? (rawInput as Record<string, any>) : {};

  const allowedThemes = ['slate', 'navy', 'emerald', 'light', 'custom'];
  const allowedAccents = ['blue', 'emerald', 'indigo', 'teal', 'rose', 'custom'];
  const allowedHeaders = ['sky', 'indigo', 'emerald', 'teal', 'amber', 'rose', 'slate', 'white', 'custom'];
  const allowedMainBg = ['slate', 'white', 'warm', 'cool', 'custom'];
  const allowedColorMode = ['light', 'dark'];
  const allowedCardSurfaceStyle = ['standard', 'soft', 'gradient', 'custom'];
  const allowedRadius = ['sharp', 'medium', 'rounded'];
  const allowedShadow = ['flat', 'soft'];
  const allowedBorderStyle = ['solid', 'dashed', 'none'];
  const allowedBorderWidth = ['thin', 'medium', 'thick'];
  const allowedDensities = ['comfortable', 'compact'];
  const allowedFontScale = ['compact', 'normal', 'large'];
  const allowedFontFamily = ['dm-sans', 'jakarta', 'inter', 'poppins', 'ibm-plex', 'system'];
  const allowedPageSizes = [10, 25, 50, 100];

  let nextLogo = current.company_logo_data_url || '';
  if (typeof b.company_logo_data_url === 'string') {
    const trimmedLogo = b.company_logo_data_url.trim();
    if (trimmedLogo === '') {
      nextLogo = '';
    } else if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmedLogo)) {
      if (trimmedLogo.length > 750000) {
        throw new Error('Ukuran logo maksimal ~500 KB (PNG/JPG/WebP).');
      }
      nextLogo = trimmedLogo;
    } else {
      throw new Error('Format logo harus PNG, JPG, atau WebP.');
    }
  }

  const sanitizedLabels: Record<string, string> = {};
  if (b.nav_labels && typeof b.nav_labels === 'object') {
    for (const [k, v] of Object.entries(b.nav_labels)) {
      if (typeof v === 'string' && v.trim()) {
        sanitizedLabels[String(k).slice(0, 40)] = v.trim().slice(0, 60);
      }
    }
  }

  const rawVis = b.nav_visibility && typeof b.nav_visibility === 'object' ? b.nav_visibility : {};
  const nextVis = { ...current.nav_visibility };
  for (const k of Object.keys(DEFAULT_APPEARANCE_CONFIG.nav_visibility) as Array<
    keyof typeof DEFAULT_APPEARANCE_CONFIG.nav_visibility
  >) {
    if (typeof rawVis[k] === 'boolean') nextVis[k] = rawVis[k];
  }

  const rawPrefs = b.feature_prefs && typeof b.feature_prefs === 'object' ? b.feature_prefs : {};
  const reqPageSize = Number(rawPrefs.default_page_size);
  const rawIdle = rawPrefs.auto_logout_minutes;
  const parsedIdle =
    rawIdle === undefined || rawIdle === null || rawIdle === ''
      ? current.feature_prefs.auto_logout_minutes
      : Number(rawIdle);
  const autoLogoutMinutes = Number.isFinite(parsedIdle)
    ? parsedIdle <= 0
      ? 0
      : Math.min(1440, Math.max(1, Math.round(parsedIdle)))
    : current.feature_prefs.auto_logout_minutes;

  const rawSections = b.dashboard_sections && typeof b.dashboard_sections === 'object' ? b.dashboard_sections : {};
  const nextSections = { ...current.dashboard_sections };
  for (const k of Object.keys(DEFAULT_APPEARANCE_CONFIG.dashboard_sections) as Array<
    keyof typeof DEFAULT_APPEARANCE_CONFIG.dashboard_sections
  >) {
    if (typeof rawSections[k] === 'boolean') nextSections[k] = rawSections[k];
  }

  const curCustom = current.custom_colors || DEFAULT_APPEARANCE_CONFIG.custom_colors;
  const rawCustom = b.custom_colors && typeof b.custom_colors === 'object' ? b.custom_colors : {};
  const nextCustomColors = {
    sidebar_bg: sanitizeHexColor(rawCustom.sidebar_bg, curCustom.sidebar_bg),
    header_bg: sanitizeHexColor(rawCustom.header_bg, curCustom.header_bg),
    accent_color: sanitizeHexColor(rawCustom.accent_color, curCustom.accent_color),
    main_bg: sanitizeHexColor(rawCustom.main_bg, curCustom.main_bg),
    card_bg: sanitizeHexColor(rawCustom.card_bg, curCustom.card_bg),
  };

  const curGrad = current.custom_gradient || DEFAULT_APPEARANCE_CONFIG.custom_gradient;
  const curGradTargets = curGrad.targets || DEFAULT_APPEARANCE_CONFIG.custom_gradient.targets;
  const rawGrad = b.custom_gradient && typeof b.custom_gradient === 'object' ? b.custom_gradient : {};
  const rawGradTargets = rawGrad.targets && typeof rawGrad.targets === 'object' ? rawGrad.targets : {};
  const parsedAngle = Number(rawGrad.angle);
  const nextAngle = Number.isFinite(parsedAngle)
    ? Math.min(360, Math.max(0, Math.round(parsedAngle)))
    : curGrad.angle;

  const nextCustomGradient = {
    enabled: typeof rawGrad.enabled === 'boolean' ? rawGrad.enabled : curGrad.enabled,
    angle: nextAngle,
    use_via: typeof rawGrad.use_via === 'boolean' ? rawGrad.use_via : curGrad.use_via,
    from_color: sanitizeHexColor(rawGrad.from_color, curGrad.from_color),
    via_color: sanitizeHexColor(rawGrad.via_color, curGrad.via_color),
    to_color: sanitizeHexColor(rawGrad.to_color, curGrad.to_color),
    targets: {
      main_bg: typeof rawGradTargets.main_bg === 'boolean' ? rawGradTargets.main_bg : curGradTargets.main_bg,
      header: typeof rawGradTargets.header === 'boolean' ? rawGradTargets.header : curGradTargets.header,
      sidebar: typeof rawGradTargets.sidebar === 'boolean' ? rawGradTargets.sidebar : curGradTargets.sidebar,
      cards: typeof rawGradTargets.cards === 'boolean' ? rawGradTargets.cards : curGradTargets.cards,
    },
  };

  return {
    app_name: String(b.app_name ?? current.app_name).trim().slice(0, 80) || DEFAULT_APPEARANCE_CONFIG.app_name,
    company_name: String(b.company_name ?? current.company_name).trim().slice(0, 100) || DEFAULT_APPEARANCE_CONFIG.company_name,
    app_tagline: String(b.app_tagline ?? current.app_tagline).trim().slice(0, 140),
    company_address: String(b.company_address ?? current.company_address).trim().slice(0, 200),
    company_phone: String(b.company_phone ?? current.company_phone).trim().slice(0, 60),
    company_logo_data_url: nextLogo,
    receipt_footer: String(b.receipt_footer ?? current.receipt_footer).trim().slice(0, 200),
    default_due_days: Math.min(
      60,
      Math.max(1, Math.round(Number(b.default_due_days ?? current.default_due_days ?? 10)) || 10),
    ),
    dashboard_title:
      String(b.dashboard_title ?? current.dashboard_title).trim().slice(0, 120) ||
      DEFAULT_APPEARANCE_CONFIG.dashboard_title,
    dashboard_subtitle: String(b.dashboard_subtitle ?? current.dashboard_subtitle).trim().slice(0, 180),
    sidebar_theme: allowedThemes.includes(b.sidebar_theme) ? b.sidebar_theme : current.sidebar_theme,
    accent_color: allowedAccents.includes(b.accent_color) ? b.accent_color : current.accent_color,
    header_theme: allowedHeaders.includes(b.header_theme) ? b.header_theme : current.header_theme,
    main_bg_theme: allowedMainBg.includes(b.main_bg_theme) ? b.main_bg_theme : current.main_bg_theme,
    color_mode: allowedColorMode.includes(b.color_mode) ? b.color_mode : current.color_mode,
    card_surface_style: allowedCardSurfaceStyle.includes(b.card_surface_style)
      ? b.card_surface_style
      : current.card_surface_style,
    custom_colors: nextCustomColors,
    custom_gradient: nextCustomGradient,
    card_radius: allowedRadius.includes(b.card_radius) ? b.card_radius : current.card_radius,
    card_shadow: allowedShadow.includes(b.card_shadow) ? b.card_shadow : current.card_shadow,
    card_border_style: allowedBorderStyle.includes(b.card_border_style)
      ? b.card_border_style
      : current.card_border_style,
    card_border_width: allowedBorderWidth.includes(b.card_border_width)
      ? b.card_border_width
      : current.card_border_width,
    card_border_color:
      b.card_border_color === 'auto'
        ? 'auto'
        : typeof b.card_border_color === 'string'
        ? sanitizeHexColor(b.card_border_color, current.card_border_color || 'auto')
        : current.card_border_color || 'auto',
    table_density: allowedDensities.includes(b.table_density) ? b.table_density : current.table_density,
    table_zebra: typeof b.table_zebra === 'boolean' ? b.table_zebra : current.table_zebra,
    table_row_odd_bg: sanitizeHexColor(b.table_row_odd_bg, current.table_row_odd_bg || '#ffffff'),
    table_row_even_bg: sanitizeHexColor(b.table_row_even_bg, current.table_row_even_bg || '#f3f4f6'),
    table_divider_color: sanitizeHexColor(b.table_divider_color, current.table_divider_color || '#e5e7eb'),
    font_scale: allowedFontScale.includes(b.font_scale) ? b.font_scale : current.font_scale,
    font_family: allowedFontFamily.includes(b.font_family) ? b.font_family : current.font_family,
    font_size_px: Number.isFinite(Number(b.font_size_px))
      ? Math.min(20, Math.max(12, Math.round(Number(b.font_size_px))))
      : current.font_size_px,
    sidebar_default_collapsed:
      typeof b.sidebar_default_collapsed === 'boolean'
        ? b.sidebar_default_collapsed
        : current.sidebar_default_collapsed,
    chart_columns: Number(b.chart_columns) === 1 ? 1 : Number(b.chart_columns) === 2 ? 2 : current.chart_columns,
    nav_visibility: nextVis,
    nav_labels: b.nav_labels && typeof b.nav_labels === 'object' ? sanitizedLabels : current.nav_labels,
    feature_prefs: {
      default_page_size: allowedPageSizes.includes(reqPageSize)
        ? reqPageSize
        : current.feature_prefs.default_page_size,
      hide_onboarding_guide:
        typeof rawPrefs.hide_onboarding_guide === 'boolean'
          ? rawPrefs.hide_onboarding_guide
          : current.feature_prefs.hide_onboarding_guide,
      journal_default_view:
        rawPrefs.journal_default_view === 'expanded' || rawPrefs.journal_default_view === 'compact'
          ? rawPrefs.journal_default_view
          : current.feature_prefs.journal_default_view,
      reports_hide_zero_default:
        typeof rawPrefs.reports_hide_zero_default === 'boolean'
          ? rawPrefs.reports_hide_zero_default
          : current.feature_prefs.reports_hide_zero_default,
      auto_logout_minutes: autoLogoutMinutes,
    },
    dashboard_sections: nextSections,
  };
}
