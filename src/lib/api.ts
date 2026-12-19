let xlsxPromise: Promise<typeof import('xlsx')> | null = null;
async function getXlsx() {
  if (!xlsxPromise) {
    xlsxPromise = import('xlsx');
  }
  return xlsxPromise;
}

let memoryAuthToken = '';

export function setSessionToken(token: string) {
  memoryAuthToken = token;
}

export function getSessionToken(): string {
  return memoryAuthToken;
}

export async function apiFetch<T = any>(url: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'PerwiraLedger',
    ...(options.headers as Record<string, string>),
  };
  if (memoryAuthToken) {
    headers['Authorization'] = `Bearer ${memoryAuthToken}`;
  }
  if (options.body && !(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(url, {
    credentials: 'include',
    ...options,
    headers,
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { message: text };
  }

  if (!res.ok) {
    if (
      res.status === 401 &&
      typeof window !== 'undefined' &&
      !url.includes('/api/auth/login') &&
      !url.includes('/api/auth/bootstrap') &&
      !url.includes('/api/auth/me')
    ) {
      window.dispatchEvent(
        new CustomEvent('perwira:session-expired', {
          detail: { message: data?.error || data?.message || '', code: data?.code || '' },
        }),
      );
    }
    throw new Error(data?.error || data?.message || `HTTP ${res.status}`);
  }
  return data as T;
}

export interface AppearanceConfig {
  app_name: string;
  company_name: string;
  app_tagline: string;
  company_address: string;
  company_phone: string;
  company_logo_data_url: string;
  receipt_footer: string;
  default_due_days: number;
  dashboard_title: string;
  dashboard_subtitle: string;
  sidebar_theme: 'slate' | 'navy' | 'emerald' | 'light' | 'custom';
  accent_color: 'blue' | 'emerald' | 'indigo' | 'teal' | 'rose' | 'custom';
  header_theme: 'sky' | 'indigo' | 'emerald' | 'teal' | 'amber' | 'rose' | 'slate' | 'white' | 'custom';
  main_bg_theme: 'slate' | 'white' | 'warm' | 'cool' | 'custom';
  color_mode?: 'light' | 'dark';
  card_surface_style?: 'standard' | 'soft' | 'gradient' | 'custom';
  custom_colors?: {
    sidebar_bg: string;
    header_bg: string;
    accent_color: string;
    main_bg: string;
    card_bg: string;
  };
  custom_gradient?: {
    enabled: boolean;
    angle: number;
    use_via: boolean;
    from_color: string;
    via_color: string;
    to_color: string;
    targets: {
      main_bg: boolean;
      header: boolean;
      sidebar: boolean;
      cards: boolean;
    };
  };
  card_radius: 'sharp' | 'medium' | 'rounded';
  card_shadow: 'flat' | 'soft';
  card_border_style?: 'solid' | 'dashed' | 'none';
  card_border_width?: 'thin' | 'medium' | 'thick';
  card_border_color?: string;
  table_density: 'comfortable' | 'compact';
  table_zebra: boolean;
  table_row_odd_bg?: string;
  table_row_even_bg?: string;
  table_divider_color?: string;
  font_scale: 'compact' | 'normal' | 'large';
  font_family?: 'dm-sans' | 'jakarta' | 'inter' | 'poppins' | 'ibm-plex' | 'system';
  font_size_px?: number;
  sidebar_default_collapsed: boolean;
  chart_columns: 1 | 2;
  nav_visibility: Record<string, boolean>;
  nav_labels: Record<string, string>;
  feature_prefs: {
    default_page_size: 10 | 25 | 50 | 100;
    hide_onboarding_guide: boolean;
    journal_default_view: 'compact' | 'expanded';
    reports_hide_zero_default: boolean;
    auto_logout_minutes: number;
  };
  dashboard_sections: {
    kpi_cards: boolean;
    cash_breakdown: boolean;
    chart_daily_revenue: boolean;
    chart_monthly_pnl: boolean;
    chart_payment_methods: boolean;
    chart_ar_aging: boolean;
    chart_customer_growth: boolean;
    table_alerts: boolean;
    table_latest_payments: boolean;
    table_unpaid_invoices: boolean;
    table_latest_expenses: boolean;
    table_latest_tripay: boolean;
  };
}

export const DEFAULT_APPEARANCE_CONFIG: AppearanceConfig = {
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
  sidebar_theme: 'slate',
  accent_color: 'blue',
  header_theme: 'sky',
  main_bg_theme: 'slate',
  color_mode: 'light',
  card_surface_style: 'standard',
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
  card_border_style: 'solid',
  card_border_width: 'thin',
  card_border_color: 'auto',
  table_density: 'comfortable',
  table_zebra: true,
  table_row_odd_bg: '#ffffff',
  table_row_even_bg: '#f3f4f6',
  table_divider_color: '#e5e7eb',
  font_scale: 'normal',
  font_family: 'dm-sans',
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
  nav_labels: {},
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

export function getJakartaTodayYmd(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function getJakartaCurrentMonthYm(): string {
  return getJakartaTodayYmd().slice(0, 7);
}

export function getJakartaNextMonthYm(baseYm = getJakartaCurrentMonthYm()): string {
  const m = baseYm.match(/^(\d{4})-(\d{2})$/);
  if (!m) return baseYm;
  let year = Number(m[1]);
  let month = Number(m[2]) + 1;
  if (month > 12) {
    month = 1;
    year += 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function getJakartaCurrentAndNextMonthYms() {
  const currentYm = getJakartaCurrentMonthYm();
  const nextYm = getJakartaNextMonthYm(currentYm);
  return {
    currentYm,
    nextYm,
    combinedParam: `${currentYm},${nextYm}`,
  };
}

export function getJakartaMonthStartYmd(): string {
  return `${getJakartaCurrentMonthYm()}-01`;
}

export function formatRp(value: number | string | null | undefined): string {
  const num = Number(value || 0);
  const abs = Math.abs(num);
  const formatted = new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(abs));
  return num < 0 ? `-Rp${formatted}` : `Rp${formatted}`;
}

export function formatDateID(value: string | null | undefined): string {
  if (!value) return '-';
  const clean = String(value).trim();
  const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    return `${m[3]}/${m[2]}/${m[1]}`;
  }
  const d = new Date(clean);
  if (Number.isNaN(d.getTime())) return clean;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function formatDateTimeID(value: string | null | undefined): string {
  if (!value) return '-';
  const d = new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z');
  if (Number.isNaN(d.getTime())) return value;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

export const INDONESIAN_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export function formatBillingPeriodID(period: string | null | undefined): string {
  if (!period) return '-';
  const m = String(period).trim().match(/^(\d{4})-(\d{2})$/);
  if (!m) return String(period);
  const year = m[1];
  const monthIdx = Number(m[2]) - 1;
  if (monthIdx < 0 || monthIdx > 11) return String(period);
  return `${INDONESIAN_MONTHS[monthIdx]} ${year}`;
}

export function formatBillingPeriodShortID(period: string | null | undefined): string {
  if (!period) return '-';
  const m = String(period).trim().match(/^(\d{4})-(\d{2})$/);
  if (!m) return String(period);
  const year = m[1];
  const monthIdx = Number(m[2]) - 1;
  if (monthIdx < 0 || monthIdx > 11) return String(period);
  return `${INDONESIAN_MONTHS[monthIdx].slice(0, 3)} ${year}`;
}

export function getBillingMonthOptions(
  startYear = 2026,
  endYear = 2028,
): Array<{ value: string; label: string }> {
  const options: Array<{ value: string; label: string }> = [];
  for (let y = startYear; y <= endYear; y++) {
    for (let m = 1; m <= 12; m++) {
      const value = `${y}-${String(m).padStart(2, '0')}`;
      options.push({ value, label: `${INDONESIAN_MONTHS[m - 1]} ${y}` });
    }
  }
  return options;
}

export async function exportToExcel(rows: Record<string, any>[], filename: string, sheetName = 'Data') {
  const XLSX = await getXlsx();
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export async function exportToCsv(rows: Record<string, any>[], filename: string) {
  const XLSX = await getXlsx();
  const ws = XLSX.utils.json_to_sheet(rows);
  const csv = XLSX.utils.sheet_to_csv(ws);
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function buildAoaWorksheet(aoaRows: any[][], colWidths?: number[]) {
  const XLSX = await getXlsx();
  const ws = XLSX.utils.aoa_to_sheet(aoaRows);
  if (colWidths && colWidths.length > 0) {
    ws['!cols'] = colWidths.map((wch) => ({ wch }));
  } else if (aoaRows.length > 0) {
    const maxCols = aoaRows.reduce((m, r) => Math.max(m, r.length), 0);
    ws['!cols'] = Array.from({ length: maxCols }, (_, colIdx) => {
      const maxLen = aoaRows.reduce((m, r) => {
        const val = r[colIdx] === null || r[colIdx] === undefined ? '' : String(r[colIdx]);
        return Math.max(m, val.length);
      }, 8);
      return { wch: Math.min(48, Math.max(10, maxLen + 3)) };
    });
  }
  return ws;
}

export async function exportAoaToExcel(
  aoaRows: any[][],
  filename: string,
  sheetName = 'Rekap',
  colWidths?: number[],
) {
  const XLSX = await getXlsx();
  const ws = await buildAoaWorksheet(aoaRows, colWidths);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export async function exportAoaToCsv(aoaRows: any[][], filename: string) {
  const XLSX = await getXlsx();
  const ws = XLSX.utils.aoa_to_sheet(aoaRows);
  const csv = XLSX.utils.sheet_to_csv(ws);
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function parseSpreadsheetFile(file: File): Promise<Record<string, any>[]> {
  const XLSX = await getXlsx();
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) return [];
  const ws = wb.Sheets[firstSheet];
  return XLSX.utils.sheet_to_json(ws, { defval: '' }) as Record<string, any>[];
}

export function exportReportPdfPrint() {
  window.print();
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file'));
    reader.readAsDataURL(file);
  });
}
