import { Router } from 'express';
import { logAudit, requireAuth, requirePermission, type AuthenticatedRequest } from '../auth.ts';
import { getDb } from '../db.ts';
import { syncOverdueInvoices } from './coreRoutes.ts';
import {
  createJournal,
  getBalanceSheet,
  getCashFlow,
  getCoaByCode,
  getGeneralLedger,
  getIncomeStatement,
  getJakartaCurrentMonthYm,
  getJakartaTodayYmd,
  getTrialBalance,
  reverseJournal,
  roundMoney,
} from '../services/accounting.ts';
import { getAiConfig, runAiFinancialAnalysis, saveAiConfig } from '../services/ai.ts';
import {
  commitParsedTransactions,
  createOtherIncome,
  parseTransactionsWithAi,
} from '../services/aiTransactionEntry.ts';
import { autoReconcileTripayTransaction, postTripaySettlementJournal } from '../services/reconciliation.ts';
import {
  allowTelegramChatId,
  getTelegramConfig,
  saveTelegramConfig,
  testTelegramBotConnection,
} from '../services/telegramBot.ts';
import {
  fetchTripayTransactionDetail,
  getTripayConfig,
  previewPruneTripayOutsidePeriod,
  pruneTripayOutsidePeriod,
  saveTripayConfig,
  syncTripayTransactions,
  testTripayConnection,
  upsertTripayRecord,
} from '../services/tripay.ts';

export const financeRouter = Router();

function parseTimestampEpochMs(raw: unknown): number {
  const s = String(raw || '').trim();
  if (!s) return 0;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/.test(s)) {
    const ms = Date.parse(`${s.replace(' ', 'T')}Z`);
    return Number.isFinite(ms) ? ms : 0;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const ms = Date.parse(`${s}T00:00:00Z`);
    return Number.isFinite(ms) ? ms : 0;
  }
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : 0;
}

function pickLatestActivity(candidates: Array<unknown>): { iso: string; epochMs: number } {
  let bestIso = '';
  let bestMs = 0;
  for (const raw of candidates) {
    const str = String(raw || '').trim();
    if (!str) continue;
    const ms = parseTimestampEpochMs(str);
    if (ms >= bestMs && ms > 0) {
      bestMs = ms;
      bestIso = str;
    } else if (!bestIso) {
      bestIso = str;
    }
  }
  return { iso: bestIso, epochMs: bestMs };
}

function getTripayTxEpochMs(t: {
  paid_time?: unknown;
  tx_time?: unknown;
  created_time?: unknown;
  created_at?: unknown;
}): number {
  return (
    parseTimestampEpochMs(t.paid_time) ||
    parseTimestampEpochMs(t.tx_time) ||
    parseTimestampEpochMs(t.created_time) ||
    parseTimestampEpochMs(t.created_at)
  );
}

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
  sidebar_theme: 'slate',
  accent_color: 'blue',
  header_theme: 'sky',
  main_bg_theme: 'slate',
  card_radius: 'rounded',
  card_shadow: 'flat',
  table_density: 'comfortable',
  table_zebra: true,
  font_scale: 'normal',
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

function getAppearanceConfig(db = getDb()) {
  const row = db.prepare(`SELECT value_plain FROM app_settings WHERE key = 'appearance_config'`).get() as
    | { value_plain: string }
    | undefined;
  if (!row?.value_plain) return DEFAULT_APPEARANCE_CONFIG;
  try {
    const parsed = JSON.parse(row.value_plain);
    return {
      ...DEFAULT_APPEARANCE_CONFIG,
      ...parsed,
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

// ==================== BRANDING & TAMPILAN ====================
financeRouter.get('/branding', (_req, res) => {
  res.json(getAppearanceConfig());
});

financeRouter.post('/branding', requireAuth, requirePermission('manage_appearance'), (req: AuthenticatedRequest, res) => {
  try {
    const b = req.body || {};
    const db = getDb();
    const current = getAppearanceConfig(db);

    const allowedThemes = ['slate', 'navy', 'emerald', 'light'];
    const allowedAccents = ['blue', 'emerald', 'indigo', 'teal', 'rose'];
    const allowedHeaders = ['sky', 'indigo', 'emerald', 'teal', 'amber', 'rose', 'slate', 'white'];
    const allowedMainBg = ['slate', 'white', 'warm', 'cool'];
    const allowedRadius = ['sharp', 'medium', 'rounded'];
    const allowedShadow = ['flat', 'soft'];
    const allowedDensities = ['comfortable', 'compact'];
    const allowedFontScale = ['compact', 'normal', 'large'];
    const allowedPageSizes = [10, 25, 50, 100];

    let nextLogo = current.company_logo_data_url || '';
    if (typeof b.company_logo_data_url === 'string') {
      const trimmedLogo = b.company_logo_data_url.trim();
      if (trimmedLogo === '') {
        nextLogo = '';
      } else if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmedLogo)) {
        if (trimmedLogo.length > 750000) {
          res.status(400).json({ error: 'Ukuran logo maksimal ~500 KB (PNG/JPG/WebP).' });
          return;
        }
        nextLogo = trimmedLogo;
      } else {
        res.status(400).json({ error: 'Format logo harus PNG, JPG, atau WebP.' });
        return;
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

    const next = {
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
      dashboard_title: String(b.dashboard_title ?? current.dashboard_title).trim().slice(0, 120) || DEFAULT_APPEARANCE_CONFIG.dashboard_title,
      dashboard_subtitle: String(b.dashboard_subtitle ?? current.dashboard_subtitle).trim().slice(0, 180),
      sidebar_theme: allowedThemes.includes(b.sidebar_theme) ? b.sidebar_theme : current.sidebar_theme,
      accent_color: allowedAccents.includes(b.accent_color) ? b.accent_color : current.accent_color,
      header_theme: allowedHeaders.includes(b.header_theme) ? b.header_theme : current.header_theme,
      main_bg_theme: allowedMainBg.includes(b.main_bg_theme) ? b.main_bg_theme : current.main_bg_theme,
      card_radius: allowedRadius.includes(b.card_radius) ? b.card_radius : current.card_radius,
      card_shadow: allowedShadow.includes(b.card_shadow) ? b.card_shadow : current.card_shadow,
      table_density: allowedDensities.includes(b.table_density) ? b.table_density : current.table_density,
      table_zebra: typeof b.table_zebra === 'boolean' ? b.table_zebra : current.table_zebra,
      font_scale: allowedFontScale.includes(b.font_scale) ? b.font_scale : current.font_scale,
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
      dashboard_sections: {
        ...current.dashboard_sections,
        ...(b.dashboard_sections && typeof b.dashboard_sections === 'object' ? b.dashboard_sections : {}),
      },
    };

    db.transaction(() => {
      db.prepare(`INSERT OR REPLACE INTO app_settings (key, value_plain, is_secret, updated_at) VALUES ('appearance_config', ?, 0, datetime('now'))`).run(
        JSON.stringify(next),
      );
      db.prepare(`INSERT OR REPLACE INTO app_settings (key, value_plain, is_secret, updated_at) VALUES ('company_name', ?, 0, datetime('now'))`).run(
        next.company_name,
      );
      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'UPDATE_APPEARANCE',
        entityType: 'app_settings',
        entityId: 'appearance_config',
        summary: `Memperbarui tampilan & pengaturan semua fitur (${next.app_name} · ${next.company_name})`,
      });
    })();

    res.json({ ok: true, config: next });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menyimpan pengaturan tampilan.' });
  }
});

financeRouter.post('/branding/reset', requireAuth, requirePermission('manage_appearance'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  db.prepare(`INSERT OR REPLACE INTO app_settings (key, value_plain, is_secret, updated_at) VALUES ('appearance_config', ?, 0, datetime('now'))`).run(
    JSON.stringify(DEFAULT_APPEARANCE_CONFIG),
  );
  db.prepare(`INSERT OR REPLACE INTO app_settings (key, value_plain, is_secret, updated_at) VALUES ('company_name', ?, 0, datetime('now'))`).run(
    DEFAULT_APPEARANCE_CONFIG.company_name,
  );
  logAudit(db, {
    userId: req.user!.id,
    username: req.user!.username,
    action: 'RESET_APPEARANCE',
    entityType: 'app_settings',
    entityId: 'appearance_config',
    summary: 'Mengembalikan pengaturan tampilan & dashboard ke bawaan awal',
  });
  res.json({ ok: true, config: DEFAULT_APPEARANCE_CONFIG });
});

// ==================== GLOBAL SEARCH ====================
financeRouter.get('/search', requireAuth, (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  if (q.length < 2) {
    res.json({ customers: [], invoices: [], tripay: [], journals: [], expenses: [], manualPayments: [] });
    return;
  }
  const db = getDb();
  const like = `%${q}%`;
  const customers = db
    .prepare(`SELECT id, customer_code, name, phone, status FROM customers WHERE LOWER(name) LIKE ? OR LOWER(customer_code) LIKE ? OR phone LIKE ? LIMIT 8`)
    .all(like, like, like);
  const invoices = db
    .prepare(`SELECT id, invoice_number, customer_name_snapshot, amount, remaining_amount, status FROM invoices WHERE LOWER(invoice_number) LIKE ? OR LOWER(customer_name_snapshot) LIKE ? LIMIT 8`)
    .all(like, like);
  const tripay = db
    .prepare(`SELECT id, reference, merchant_ref, customer_name, amount, status, reconciliation_status FROM tripay_transactions WHERE LOWER(reference) LIKE ? OR LOWER(merchant_ref) LIKE ? OR LOWER(customer_name) LIKE ? LIMIT 8`)
    .all(like, like, like);
  const journals = db
    .prepare(`SELECT id, journal_number, journal_date, description, total_debit FROM journals WHERE LOWER(journal_number) LIKE ? OR LOWER(description) LIKE ? OR LOWER(reference_code) LIKE ? LIMIT 8`)
    .all(like, like, like);
  const expenses = db
    .prepare(`SELECT id, expense_number, description, vendor_name, amount, transaction_date, payment_status FROM expenses WHERE LOWER(expense_number) LIKE ? OR LOWER(description) LIKE ? OR LOWER(vendor_name) LIKE ? LIMIT 6`)
    .all(like, like, like);
  const manualPayments = db
    .prepare(
      `SELECT mp.id, mp.payment_number, mp.amount, mp.payment_date, mp.verification_status, c.name as customer_name
       FROM manual_payments mp
       JOIN customers c ON c.id = mp.customer_id
       WHERE LOWER(mp.payment_number) LIKE ? OR LOWER(mp.reference_number) LIKE ? OR LOWER(c.name) LIKE ?
       LIMIT 6`,
    )
    .all(like, like, like);

  res.json({ customers, invoices, tripay, journals, expenses, manualPayments });
});

// ==================== DASHBOARD MANAJEMEN ====================
financeRouter.get('/dashboard', requireAuth, requirePermission('view_dashboard'), (req, res) => {
  const db = getDb();
  syncOverdueInvoices(db);
  const month = String(req.query.month || getJakartaCurrentMonthYm());
  const monthStart = `${month}-01`;
  const monthEnd = `${month}-31`;

  // Customer summary
  const custSummary = db
    .prepare(
      `SELECT COUNT(*) as total,
              SUM(CASE WHEN status = 'Aktif' THEN 1 ELSE 0 END) as aktif,
              SUM(CASE WHEN status = 'Isolir' THEN 1 ELSE 0 END) as isolir,
              SUM(CASE WHEN status = 'Berhenti' THEN 1 ELSE 0 END) as berhenti,
              SUM(CASE WHEN status = 'Belum aktif' THEN 1 ELSE 0 END) as belum_aktif
       FROM customers`,
    )
    .get() as any;

  // Monthly invoice summary
  const invSummary = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN status != 'Dibatalkan' THEN amount ELSE 0 END), 0) as total_billed,
              COALESCE(SUM(CASE WHEN status != 'Dibatalkan' THEN paid_amount ELSE 0 END), 0) as total_paid,
              COALESCE(SUM(CASE WHEN status != 'Dibatalkan' THEN remaining_amount ELSE 0 END), 0) as total_unpaid,
              COUNT(CASE WHEN status = 'Lunas' THEN 1 END) as paid_count,
              COUNT(CASE WHEN status != 'Dibatalkan' THEN 1 END) as active_count
       FROM invoices
       WHERE billing_period = ?`,
    )
    .get(month) as any;

  // Cash/Bank balances from GL (1101 - 1105)
  const tb = getTrialBalance(db);
  const cashBankRows = tb.rows.filter((r) => r.code.startsWith('110'));
  const totalCashAndBank = roundMoney(cashBankRows.reduce((s, r) => s + r.net_balance, 0));

  // Monthly receipts (Tripay PAID + Manual VERIFIED in target month)
  const tripayMonthIn = (
    db
      .prepare(
        `SELECT COALESCE(SUM(amount_received), 0) as val FROM tripay_transactions
         WHERE status = 'PAID' AND substr(COALESCE(NULLIF(paid_time, ''), created_time), 1, 7) = ?`,
      )
      .get(month) as { val: number }
  ).val;
  const manualMonthIn = (
    db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) as val FROM manual_payments
         WHERE verification_status = 'TERVERIFIKASI' AND substr(payment_date, 1, 7) = ?`,
      )
      .get(month) as { val: number }
  ).val;
  const totalReceiptsMonth = roundMoney(tripayMonthIn + manualMonthIn);

  const totalExpensesMonth = (
    db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) as val FROM expenses WHERE status = 'TERCATAT' AND accounting_period = ?`,
      )
      .get(month) as { val: number }
  ).val;

  const currentMonthPnl = getIncomeStatement(db, monthStart, monthEnd);

  // Charts: Daily revenue last 30 days
  const dailyRevenue = db
    .prepare(
      `SELECT d.dt as date,
              COALESCE(SUM(d.val), 0) as total
       FROM (
         SELECT substr(COALESCE(NULLIF(paid_time, ''), created_time), 1, 10) as dt, amount_received as val
         FROM tripay_transactions WHERE status = 'PAID'
         UNION ALL
         SELECT payment_date as dt, amount as val
         FROM manual_payments WHERE verification_status = 'TERVERIFIKASI'
       ) d
       WHERE d.dt >= date('now', '-30 days') AND d.dt != ''
       GROUP BY d.dt
       ORDER BY d.dt ASC`,
    )
    .all();

  // Monthly P&L series (last 6-12 months)
  const monthlySeries = db
    .prepare(
      `SELECT m.ym as month,
              COALESCE(SUM(CASE WHEN c.category = 'PENDAPATAN' THEN (jl.credit - jl.debit) ELSE 0 END), 0) as revenue,
              COALESCE(SUM(CASE WHEN c.category = 'BEBAN' THEN (jl.debit - jl.credit) ELSE 0 END), 0) as expense
       FROM (
         SELECT substr(journal_date, 1, 7) as ym, id FROM journals WHERE status IN ('POSTED', 'REVERSED')
       ) m
       JOIN journal_lines jl ON jl.journal_id = m.id
       JOIN coa_accounts c ON c.id = jl.coa_id
       GROUP BY m.ym
       ORDER BY m.ym ASC
       LIMIT 12`,
    )
    .all()
    .map((r: any) => ({
      month: r.month,
      revenue: roundMoney(r.revenue),
      expense: roundMoney(r.expense),
      profit: roundMoney(r.revenue - r.expense),
    }));

  // Payment method comparison
  const paymentMethodComparison = db
    .prepare(
      `SELECT method_name, COUNT(*) as tx_count, COALESCE(SUM(gross), 0) as gross, COALESCE(SUM(net), 0) as net
       FROM (
         SELECT COALESCE(NULLIF(payment_name, ''), payment_method) as method_name, amount as gross, amount_received as net
         FROM tripay_transactions WHERE status = 'PAID'
         UNION ALL
         SELECT pm.name as method_name, mp.amount as gross, mp.amount as net
         FROM manual_payments mp JOIN payment_methods pm ON pm.id = mp.payment_method_id
         WHERE mp.verification_status = 'TERVERIFIKASI'
       )
       GROUP BY method_name
       ORDER BY net DESC`,
    )
    .all();

  // Customer growth by month
  const customerGrowth = db
    .prepare(
      `SELECT substr(COALESCE(NULLIF(subscription_date, ''), substr(created_at, 1, 10)), 1, 7) as month,
              COUNT(*) as new_customers
       FROM customers
       GROUP BY month
       ORDER BY month ASC
       LIMIT 12`,
    )
    .all();

  // Receivables aging buckets
  const arBuckets = db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN julianday('now') - julianday(due_date) <= 0 THEN remaining_amount ELSE 0 END), 0) as current_due,
        COALESCE(SUM(CASE WHEN julianday('now') - julianday(due_date) BETWEEN 1 AND 30 THEN remaining_amount ELSE 0 END), 0) as days_1_30,
        COALESCE(SUM(CASE WHEN julianday('now') - julianday(due_date) BETWEEN 31 AND 60 THEN remaining_amount ELSE 0 END), 0) as days_31_60,
        COALESCE(SUM(CASE WHEN julianday('now') - julianday(due_date) > 60 THEN remaining_amount ELSE 0 END), 0) as days_over_60
       FROM invoices
       WHERE status NOT IN ('Lunas', 'Dibatalkan') AND remaining_amount > 0`,
    )
    .get();

  // Tables (sorted by latest activity)
  const latestPayments = db
    .prepare(
      `SELECT * FROM (
         SELECT 'Tripay' as source, reference as ref_code, customer_name, payment_name as method, amount_received as amount,
                COALESCE(NULLIF(paid_time, ''), created_time) as pay_date,
                COALESCE(NULLIF(reconciled_at, ''), NULLIF(updated_at, ''), created_at) as activity_time,
                reconciliation_status as status
         FROM tripay_transactions WHERE status = 'PAID'
         UNION ALL
         SELECT 'Manual' as source, mp.payment_number as ref_code, c.name as customer_name, pm.name as method, mp.amount as amount,
                mp.payment_date as pay_date,
                COALESCE(NULLIF(mp.updated_at, ''), NULLIF(mp.verified_at, ''), mp.created_at) as activity_time,
                mp.verification_status as status
         FROM manual_payments mp JOIN customers c ON c.id = mp.customer_id JOIN payment_methods pm ON pm.id = mp.payment_method_id
       ) ORDER BY activity_time DESC, pay_date DESC LIMIT 10`,
    )
    .all();

  const latestTripay = db
    .prepare(
      `SELECT id, reference, merchant_ref, customer_name, payment_name, amount, fee_merchant, amount_received, status, reconciliation_status, paid_time, created_time
       FROM tripay_transactions
       ORDER BY COALESCE(julianday(NULLIF(paid_time, '')), julianday(NULLIF(created_time, '')), julianday(created_at), 0) DESC, id DESC
       LIMIT 10`,
    )
    .all();

  const unpaidInvoices = db
    .prepare(
      `SELECT i.id, i.invoice_number, i.customer_name_snapshot, i.billing_period, i.amount, i.remaining_amount, i.due_date, i.status
       FROM invoices i
       WHERE i.status NOT IN ('Lunas', 'Dibatalkan') AND i.remaining_amount > 0
       ORDER BY i.due_date ASC LIMIT 10`,
    )
    .all();

  const latestExpenses = db
    .prepare(
      `SELECT e.id, e.expense_number, ec.name as category_name, e.description, e.amount, e.transaction_date, e.is_fixed_asset
       FROM expenses e JOIN expense_categories ec ON ec.id = e.category_id
       WHERE e.status = 'TERCATAT'
       ORDER BY e.transaction_date DESC, e.id DESC LIMIT 10`,
    )
    .all();

  const unmatchedTransactions = db
    .prepare(
      `SELECT id, reference, merchant_ref, customer_name, amount, fee_merchant, amount_received, status, reconciliation_status, reconciliation_notes
       FROM tripay_transactions
       WHERE reconciliation_status IN ('NEEDS_VERIFICATION', 'UNIDENTIFIED', 'UNDERPAID', 'OVERPAID', 'DUPLICATE')
       ORDER BY COALESCE(julianday(NULLIF(paid_time, '')), julianday(NULLIF(created_time, '')), julianday(created_at), 0) DESC, id DESC
       LIMIT 15`,
    )
    .all();

  // Financial discrepancy alerts
  const discrepancyAlerts: Array<{ type: string; severity: string; title: string; detail: string; ref: string }> = [];
  for (const u of unmatchedTransactions as any[]) {
    discrepancyAlerts.push({
      type: u.reconciliation_status,
      severity: u.reconciliation_status === 'DUPLICATE' || u.reconciliation_status === 'UNIDENTIFIED' ? 'TINGGI' : 'SEDANG',
      title: `Transaksi Tripay ${u.reference} (${u.reconciliation_status})`,
      detail: u.reconciliation_notes || 'Memerlukan pemeriksaan admin keuangan',
      ref: u.reference,
    });
  }
  const highFees = db
    .prepare(
      `SELECT reference, payment_method, amount, fee_merchant FROM tripay_transactions
       WHERE status = 'PAID' AND amount > 0 AND (fee_merchant * 1.0 / amount) > 0.04 LIMIT 5`,
    )
    .all() as any[];
  for (const hf of highFees) {
    const pct = ((hf.fee_merchant / hf.amount) * 100).toFixed(2);
    discrepancyAlerts.push({
      type: 'HIGH_GATEWAY_FEE',
      severity: 'SEDANG',
      title: `Biaya Gateway Tinggi ${pct}% pada ${hf.reference}`,
      detail: `Biaya merchant Rp${Number(hf.fee_merchant).toLocaleString('id-ID')} dari Rp${Number(hf.amount).toLocaleString('id-ID')}`,
      ref: hf.reference,
    });
  }

  // Overdue, Vendor Payables, Pending Manual, Unreconciled Tripay
  const overdueSummary = db
    .prepare(
      `SELECT COUNT(*) as cnt, COALESCE(SUM(remaining_amount), 0) as total
       FROM invoices
       WHERE status = 'Terlambat' AND remaining_amount > 0.01`,
    )
    .get() as { cnt: number; total: number };

  const vendorPayableSummary = db
    .prepare(
      `SELECT COUNT(*) as cnt, COALESCE(SUM(amount), 0) as total
       FROM expenses
       WHERE status = 'TERCATAT' AND COALESCE(payment_status, 'LUNAS') = 'BELUM_DIBAYAR'`,
    )
    .get() as { cnt: number; total: number };

  const pendingManualSummary = db
    .prepare(
      `SELECT COUNT(*) as cnt, COALESCE(SUM(amount), 0) as total
       FROM manual_payments
       WHERE verification_status = 'MENUNGGU_VERIFIKASI'`,
    )
    .get() as { cnt: number; total: number };

  const unreconciledTripaySummary = db
    .prepare(
      `SELECT COUNT(*) as cnt, COALESCE(SUM(amount_received), 0) as total
       FROM tripay_transactions
       WHERE status = 'PAID' AND journal_id IS NULL`,
    )
    .get() as { cnt: number; total: number };

  const clearingTripayBalance = roundMoney(
    cashBankRows.find((r) => r.code === '1105')?.net_balance || 0,
  );

  res.json({
    month,
    cards: {
      totalCustomers: custSummary.total || 0,
      activeCustomers: custSummary.aktif || 0,
      isolirCustomers: custSummary.isolir || 0,
      stoppedCustomers: custSummary.berhenti || 0,
      unactivatedCustomers: custSummary.belum_aktif || 0,
      totalBilledMonth: roundMoney(invSummary.total_billed || 0),
      paidInvoicesMonth: roundMoney(invSummary.total_paid || 0),
      unpaidInvoicesMonth: roundMoney(invSummary.total_unpaid || 0),
      paidCompletionPct:
        Number(invSummary.total_billed || 0) > 0
          ? Math.round((Number(invSummary.total_paid || 0) / Number(invSummary.total_billed || 0)) * 1000) / 10
          : 0,
      paidInvoiceCountPct:
        invSummary.active_count > 0 ? Math.round((invSummary.paid_count / invSummary.active_count) * 100) : 0,
      totalReceiptsMonth,
      totalExpensesMonth: roundMoney(totalExpensesMonth),
      profitLossMonth: currentMonthPnl.netProfit,
      totalCashAndBank,
      cashBreakdown: cashBankRows.map((c) => ({ coaId: c.coa_id, code: c.code, name: c.name, balance: c.net_balance })),
      clearingTripayBalance,
      overdueCount: overdueSummary.cnt || 0,
      overdueAmount: roundMoney(overdueSummary.total || 0),
      vendorPayableCount: vendorPayableSummary.cnt || 0,
      vendorPayableTotal: roundMoney(vendorPayableSummary.total || 0),
      pendingManualCount: pendingManualSummary.cnt || 0,
      pendingManualAmount: roundMoney(pendingManualSummary.total || 0),
      unreconciledTripayCount: unreconciledTripaySummary.cnt || 0,
      unreconciledTripayNet: roundMoney(unreconciledTripaySummary.total || 0),
      isMonthLocked: Boolean(db.prepare(`SELECT period FROM period_locks WHERE period = ?`).get(month)),
      onboarding: {
        hasCustomBranding: Boolean(
          getAppearanceConfig(db).company_logo_data_url ||
            getAppearanceConfig(db).company_address ||
            getAppearanceConfig(db).company_name !== DEFAULT_APPEARANCE_CONFIG.company_name,
        ),
        hasTripayKey: getTripayConfig().hasApiKey,
        hasOpeningCash: cashBankRows.some((c) => Number(c.opening_balance || 0) > 0 || Number(c.net_balance || 0) !== 0),
        customerCount: Number(custSummary.total || 0),
        invoiceCount: Number((db.prepare(`SELECT COUNT(*) as c FROM invoices`).get() as any)?.c || 0),
      },
    },
    charts: {
      dailyRevenue,
      monthlySeries,
      paymentMethodComparison,
      customerGrowth,
      arBuckets,
    },
    tables: {
      latestPayments,
      latestTripay,
      unpaidInvoices,
      latestExpenses,
      unmatchedTransactions,
      discrepancyAlerts,
    },
  });
});

// ==================== TRIPAY INTEGRATION ====================
financeRouter.get('/tripay/config', requireAuth, (_req, res) => {
  const cfg = getTripayConfig();
  res.json({
    hasApiKey: cfg.hasApiKey,
    maskedApiKey: cfg.maskedApiKey,
    keySource: cfg.keySource,
    env: cfg.env,
    pollingEnabled: cfg.pollingEnabled,
    pollingMinutes: cfg.pollingMinutes,
    pollingScope: cfg.pollingScope,
    periodDays: cfg.periodDays,
    syncStartDate: cfg.syncStartDate,
    syncEndDate: cfg.syncEndDate,
  });
});

financeRouter.post('/tripay/config', requireAuth, requirePermission('manage_tripay'), (req: AuthenticatedRequest, res) => {
  try {
    const { apiKey, env, pollingEnabled, pollingMinutes, pollingScope, periodDays, syncStartDate, syncEndDate } =
      req.body || {};
    saveTripayConfig(
      { apiKey, env, pollingEnabled, pollingMinutes, pollingScope, periodDays, syncStartDate, syncEndDate },
      req.user!.id,
      req.user!.username,
    );
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menyimpan konfigurasi Tripay.' });
  }
});

financeRouter.post('/tripay/test', requireAuth, requirePermission('manage_tripay'), async (req, res) => {
  const apiKey = typeof req.body?.apiKey === 'string' && req.body.apiKey.trim() ? req.body.apiKey.trim() : undefined;
  const env = req.body?.env === 'sandbox' || req.body?.env === 'production' ? req.body.env : undefined;
  const result = await testTripayConnection(apiKey || env ? { apiKey, env } : undefined);
  res.json(result);
});

financeRouter.post('/tripay/sync', requireAuth, requirePermission('manage_tripay'), async (req: AuthenticatedRequest, res) => {
  try {
    const mode = (req.body?.mode || 'INCREMENTAL') as 'INITIAL' | 'INCREMENTAL' | 'MANUAL_RETRY';
    const periodDays = req.body?.periodDays ? Number(req.body.periodDays) : undefined;
    const startDate = typeof req.body?.startDate === 'string' ? req.body.startDate : undefined;
    const endDate = typeof req.body?.endDate === 'string' ? req.body.endDate : undefined;
    const result = await syncTripayTransactions({
      mode,
      periodDays,
      startDate,
      endDate,
      triggeredBy: req.user!.username,
      actorId: req.user!.id,
    });
    const db = getDb();
    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'SYNC_TRIPAY',
      entityType: 'tripay_sync_logs',
      entityId: result.logId,
      summary: `Sinkronisasi Tripay (${mode}, ${result.periodStart} s/d ${result.periodEnd}): ${result.totalFetched} dibaca, ${result.newInserted} baru, ${result.skippedDuplicates} duplikat dilewati`,
    });
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Sinkronisasi Tripay gagal.' });
  }
});

financeRouter.get('/tripay/prune-preview', requireAuth, requirePermission('manage_tripay'), (req, res) => {
  try {
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : '';
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : '';
    res.json(previewPruneTripayOutsidePeriod({ startDate, endDate }));
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menghitung pratinjau pembersihan data Tripay.' });
  }
});

financeRouter.post('/tripay/prune', requireAuth, requirePermission('manage_tripay'), (req: AuthenticatedRequest, res) => {
  try {
    const startDate = typeof req.body?.startDate === 'string' ? req.body.startDate : '';
    const endDate = typeof req.body?.endDate === 'string' ? req.body.endDate : '';
    const saveRule = Boolean(req.body?.saveRule);
    const result = pruneTripayOutsidePeriod({
      startDate,
      endDate,
      saveRule,
      actorId: req.user!.id,
      actorUsername: req.user!.username,
    });
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal membersihkan data Tripay di luar periode.' });
  }
});

financeRouter.post('/tripay/import', requireAuth, requirePermission('reconcile_payments'), (req: AuthenticatedRequest, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (rows.length === 0) {
    res.status(400).json({ error: 'Data transaksi Tripay kosong.' });
    return;
  }
  const db = getDb();
  const logId = Number(
    db
      .prepare(`INSERT INTO tripay_sync_logs (sync_type, status, triggered_by, started_at) VALUES ('MANUAL_CSV_IMPORT', 'RUNNING', ?, datetime('now'))`)
      .run(req.user!.username).lastInsertRowid,
  );

  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  const importDates: string[] = [];

  db.transaction(() => {
    for (const r of rows) {
      const rawCreated = String(r.created_time || r['Waktu Transaksi'] || '').trim() || getJakartaTodayYmd();
      const rawPaid = String(r.paid_time || r['Waktu Pembayaran'] || '').trim();
      const dateCandidate = (rawPaid || rawCreated).slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateCandidate)) {
        importDates.push(dateCandidate);
      }

      const outcome = upsertTripayRecord(
        {
          reference: r.reference || r['Reference'] || r.ref,
          merchant_ref: r.merchant_ref || r['Merchant Ref'] || r['Merchant Reference'] || '',
          customer_name: r.customer_name || r['Nama Pelanggan'] || '',
          customer_phone: r.customer_phone || r['Nomor Telepon'] || r['No HP'] || '',
          payment_method: r.payment_method || r['Metode'] || r['Kode Metode'] || 'QRIS',
          payment_name: r.payment_name || r['Metode Pembayaran'] || r.payment_method || 'QRIS',
          amount: Number(r.amount || r['Nominal'] || r['Total Dibayar'] || 0),
          fee_merchant: Number(r.fee_merchant || r['Biaya Merchant'] || 0),
          fee_customer: Number(r.fee_customer || r['Biaya Pelanggan'] || 0),
          amount_received:
            r.amount_received !== undefined || r['Dana Bersih'] !== undefined
              ? Number(r.amount_received ?? r['Dana Bersih'])
              : undefined,
          status: r.status || r['Status'] || 'UNPAID',
          created_time: rawCreated,
          paid_time: rawPaid,
        },
        logId,
        req.user!.id,
        req.user!.username,
      );
      if (outcome === 'INSERTED') inserted++;
      else if (outcome === 'UPDATED') updated++;
      else skipped++;
    }

    importDates.sort();
    const minImportDate = importDates[0] || getJakartaTodayYmd();
    const maxImportDate = importDates[importDates.length - 1] || minImportDate;

    db.prepare(
      `UPDATE tripay_sync_logs
       SET status = 'SUCCESS', period_start = ?, period_end = ?, total_fetched = ?, new_inserted = ?, updated_count = ?, skipped_duplicates = ?, finished_at = datetime('now')
       WHERE id = ?`,
    ).run(minImportDate, maxImportDate, rows.length, inserted, updated, skipped, logId);

    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'IMPORT_TRIPAY_CSV',
      entityType: 'tripay_sync_logs',
      entityId: logId,
      summary: `Import manual transaksi Tripay (${minImportDate} s/d ${maxImportDate}): ${inserted} baru, ${updated} diperbarui, ${skipped} duplikat dilewati`,
    });
  })();

  res.json({ logId, inserted, updated, skipped });
});

financeRouter.get('/tripay/transactions', requireAuth, (req, res) => {
  const db = getDb();
  const { search, status, reconStatus, method, startDate, endDate } = req.query as Record<string, string>;
  const clauses: string[] = [];
  const params: string[] = [];
  if (search) {
    clauses.push(`(LOWER(t.reference) LIKE ? OR LOWER(t.merchant_ref) LIKE ? OR LOWER(t.customer_name) LIKE ?)`);
    const q = `%${search.toLowerCase()}%`;
    params.push(q, q, q);
  }
  if (status && status !== 'ALL') {
    clauses.push(`t.status = ?`);
    params.push(status);
  }
  if (reconStatus && reconStatus !== 'ALL') {
    clauses.push(`t.reconciliation_status = ?`);
    params.push(reconStatus);
  }
  if (method && method !== 'ALL') {
    clauses.push(`t.payment_method = ?`);
    params.push(method);
  }
  if (startDate && endDate) {
    clauses.push(`substr(COALESCE(NULLIF(t.paid_time, ''), t.created_time), 1, 10) BETWEEN ? AND ?`);
    params.push(startDate, endDate);
  } else if (startDate) {
    clauses.push(`substr(COALESCE(NULLIF(t.paid_time, ''), t.created_time), 1, 10) >= ?`);
    params.push(startDate);
  } else if (endDate) {
    clauses.push(`substr(COALESCE(NULLIF(t.paid_time, ''), t.created_time), 1, 10) <= ?`);
    params.push(endDate);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT t.*, i.invoice_number as matched_invoice_number, i.amount as invoice_nominal,
              c.customer_code as matched_customer_code, c.name as matched_customer_name
       FROM tripay_transactions t
       LEFT JOIN invoices i ON i.id = t.matched_invoice_id
       LEFT JOIN customers c ON c.id = t.matched_customer_id
       ${where}
       ORDER BY COALESCE(julianday(NULLIF(t.paid_time, '')), julianday(NULLIF(t.created_time, '')), julianday(t.created_at), 0) DESC, t.id DESC
       LIMIT 2000`,
    )
    .all(...params) as any[];
  rows.sort((a, b) => getTripayTxEpochMs(b) - getTripayTxEpochMs(a) || Number(b.id) - Number(a.id));
  res.json(rows);
});

financeRouter.get('/tripay/transactions/:reference/detail', requireAuth, async (req, res) => {
  const db = getDb();
  const ref = String(req.params.reference);
  const local = db.prepare(`SELECT * FROM tripay_transactions WHERE reference = ?`).get(ref) as any;
  const cfg = getTripayConfig();
  if (cfg.hasApiKey) {
    try {
      const live = await fetchTripayTransactionDetail(ref);
      res.json({ source: 'LIVE_API', local, detail: live });
      return;
    } catch {
      // Fallback to stored raw_json if live call fails
    }
  }
  res.json({
    source: 'STORED_RAW',
    local,
    detail: local ? JSON.parse(local.raw_json || '{}') : null,
  });
});

financeRouter.get('/tripay/sync-logs', requireAuth, (_req, res) => {
  const db = getDb();
  const rows = db.prepare(`SELECT * FROM tripay_sync_logs ORDER BY id DESC LIMIT 50`).all();
  res.json(rows);
});

financeRouter.get('/tripay/settlements', requireAuth, (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT j.id, j.journal_number, j.journal_date, j.reference_code, j.description, j.total_debit as gross_amount,
              j.created_at, u.full_name as created_by_name
       FROM journals j
       LEFT JOIN users u ON u.id = j.created_by
       WHERE j.reference_type = 'TRIPAY_SETTLEMENT' AND j.status != 'REVERSED'
       ORDER BY j.journal_date DESC, j.id DESC LIMIT 50`,
    )
    .all() as any[];

  const lineStmt = db.prepare(
    `SELECT jl.debit, jl.credit, c.code, c.name, c.category
     FROM journal_lines jl JOIN coa_accounts c ON c.id = jl.coa_id
     WHERE jl.journal_id = ?`,
  );

  res.json(
    rows.map((r) => {
      const lines = lineStmt.all(r.id) as any[];
      const bankLine = lines.find((l) => l.debit > 0 && l.category === 'ASET');
      const feeLine = lines.find((l) => l.debit > 0 && l.category === 'BEBAN');
      return {
        ...r,
        bank_name: bankLine ? `${bankLine.code} — ${bankLine.name}` : '-',
        net_to_bank: bankLine ? bankLine.debit : r.gross_amount,
        fee_account_name: feeLine ? `${feeLine.code} — ${feeLine.name}` : '-',
        withdrawal_fee: feeLine ? feeLine.debit : 0,
      };
    }),
  );
});

financeRouter.post('/tripay/settlement', requireAuth, requirePermission('reconcile_payments'), (req: AuthenticatedRequest, res) => {
  try {
    const { bank_coa_id, amount, withdrawal_fee, fee_coa_id, settlement_date, reference_code, notes } = req.body || {};
    const settleAmount = roundMoney(Number(amount));
    const feeAmount = roundMoney(Math.max(0, Number(withdrawal_fee || 0)));
    const netToBank = roundMoney(settleAmount - feeAmount);

    if (!bank_coa_id || settleAmount <= 0) {
      res.status(400).json({ error: 'Rekening bank tujuan dan nominal pencairan > 0 wajib diisi.' });
      return;
    }
    if (netToBank <= 0) {
      res.status(400).json({ error: 'Biaya penarikan tidak boleh melebihi atau sama dengan nominal pencairan.' });
      return;
    }
    if (feeAmount > 0 && !fee_coa_id) {
      res.status(400).json({ error: 'Pilih akun beban tempat biaya penarikan dibebankan.' });
      return;
    }

    const db = getDb();
    const journalId = db.transaction(() => {
      const clearingId = getCoaByCode(db, '1105').id;
      const lines: Array<{ coaId: number; debit: number; credit: number; description: string }> = [
        {
          coaId: Number(bank_coa_id),
          debit: netToBank,
          credit: 0,
          description: `Dana settlement bersih masuk bank`,
        },
      ];
      if (feeAmount > 0) {
        lines.push({
          coaId: Number(fee_coa_id),
          debit: feeAmount,
          credit: 0,
          description: `Biaya penarikan / transfer settlement Tripay`,
        });
      }
      lines.push({
        coaId: clearingId,
        debit: 0,
        credit: settleAmount,
        description: `Pengurangan saldo clearing Tripay`,
      });

      const jId = createJournal(db, {
        journalDate: String(settlement_date || getJakartaTodayYmd()),
        referenceType: 'TRIPAY_SETTLEMENT',
        referenceCode: String(reference_code || `STL-${Date.now().toString().slice(-6)}`),
        description: `Settlement Tripay ke bank (${notes || 'Transfer pencairan'})${
          feeAmount > 0 ? ` · Biaya penarikan Rp${feeAmount.toLocaleString('id-ID')}` : ''
        }`,
        createdBy: req.user!.id,
        approvedBy: req.user!.id,
        prefix: 'STL',
        lines,
      });
      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'TRIPAY_SETTLEMENT',
        entityType: 'journals',
        entityId: jId,
        summary: `Settlement Tripay bruto Rp${settleAmount.toLocaleString('id-ID')}, biaya penarikan Rp${feeAmount.toLocaleString('id-ID')}, masuk bank Rp${netToBank.toLocaleString('id-ID')} (Jurnal #${jId})`,
      });
      return jId;
    })();
    res.status(201).json({ journal_id: journalId, net_to_bank: netToBank, withdrawal_fee: feeAmount });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal mencatat settlement.' });
  }
});

// ==================== RECONCILIATION ====================
financeRouter.get('/reconciliation/queue', requireAuth, (_req, res) => {
  const db = getDb();
  const counts = db
    .prepare(`SELECT reconciliation_status, COUNT(*) as count FROM tripay_transactions GROUP BY reconciliation_status`)
    .all() as Array<{ reconciliation_status: string; count: number }>;

  const transactions = db
    .prepare(
      `SELECT t.*, i.invoice_number as matched_invoice_number, i.amount as invoice_amount, i.remaining_amount as invoice_remaining,
              c.customer_code as matched_customer_code, c.name as matched_customer_name
       FROM tripay_transactions t
       LEFT JOIN invoices i ON i.id = t.matched_invoice_id
       LEFT JOIN customers c ON c.id = t.matched_customer_id
       ORDER BY COALESCE(julianday(NULLIF(t.paid_time, '')), julianday(NULLIF(t.created_time, '')), julianday(t.created_at), 0) DESC, t.id DESC
       LIMIT 2000`,
    )
    .all() as any[];
  transactions.sort((a, b) => getTripayTxEpochMs(b) - getTripayTxEpochMs(a) || Number(b.id) - Number(a.id));

  const history = db
    .prepare(
      `SELECT rh.*, t.reference as tripay_reference, mp.payment_number as manual_payment_number,
              i.invoice_number, c.name as customer_name, u.full_name as actor_name
       FROM reconciliation_history rh
       LEFT JOIN tripay_transactions t ON t.id = rh.tripay_tx_id
       LEFT JOIN manual_payments mp ON mp.id = rh.manual_payment_id
       LEFT JOIN invoices i ON i.id = rh.invoice_id
       LEFT JOIN customers c ON c.id = rh.customer_id
       LEFT JOIN users u ON u.id = rh.actor_id
       ORDER BY rh.id DESC LIMIT 100`,
    )
    .all();

  res.json({ counts, transactions, history });
});

financeRouter.post(
  '/reconciliation/:id/confirm',
  requireAuth,
  requirePermission('reconcile_payments'),
  (req: AuthenticatedRequest, res) => {
    try {
      const db = getDb();
      const txId = Number(req.params.id);
      const { invoice_id, invoice_ids, customer_id, notes } = req.body || {};

      const outcome = db.transaction(() => {
        const tx = db.prepare(`SELECT * FROM tripay_transactions WHERE id = ?`).get(txId) as any;
        if (!tx) throw new Error('Transaksi Tripay tidak ditemukan.');
        if (tx.journal_id) throw new Error('Transaksi ini sudah dibukukan ke jurnal akuntansi.');
        if (tx.status !== 'PAID') {
          throw new Error(`Transaksi berstatus ${tx.status} belum lunas di Tripay sehingga tidak dapat dilunaskan.`);
        }

        const rawIds: number[] =
          Array.isArray(invoice_ids) && invoice_ids.length > 0
            ? invoice_ids.map((v: unknown) => Number(v)).filter((n: number) => Number.isInteger(n) && n > 0)
            : invoice_id
            ? [Number(invoice_id)]
            : [];
        const uniqueIds = Array.from(new Set(rawIds));

        const loadedInvoices = uniqueIds.map((id) => {
          const inv = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(id) as any;
          if (!inv) throw new Error(`Invoice #${id} tidak ditemukan.`);
          if (inv.status === 'Dibatalkan') throw new Error(`Invoice ${inv.invoice_number} berstatus Dibatalkan.`);
          return inv;
        });

        const primaryInv = loadedInvoices[0] || null;
        const resolvedCustomerId = customer_id ? Number(customer_id) : primaryInv?.customer_id || null;

        return postTripaySettlementJournal(db, {
          tx,
          invoice: primaryInv,
          invoices: loadedInvoices,
          customerId: resolvedCustomerId,
          matchMode: 'MANUAL_MATCHED',
          actorId: req.user!.id,
          actorUsername: req.user!.username,
          notes: String(notes || 'Konfirmasi rekonsiliasi manual oleh admin'),
        });
      })();

      res.json(outcome);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Gagal mengonfirmasi rekonsiliasi.' });
    }
  },
);

financeRouter.post(
  '/reconciliation/:id/mark-status',
  requireAuth,
  requirePermission('reconcile_payments'),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const txId = Number(req.params.id);
    const { status, notes } = req.body || {};
    const allowed = ['NEEDS_VERIFICATION', 'UNIDENTIFIED', 'DUPLICATE'];
    if (!allowed.includes(status)) {
      res.status(400).json({ error: 'Status rekonsiliasi tidak valid.' });
      return;
    }
    const tx = db.prepare(`SELECT * FROM tripay_transactions WHERE id = ?`).get(txId) as any;
    if (!tx) {
      res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
      return;
    }
    db.transaction(() => {
      db.prepare(
        `UPDATE tripay_transactions SET reconciliation_status = ?, reconciliation_notes = ?, reconciled_by = ?, reconciled_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`,
      ).run(status, String(notes || ''), req.user!.id, txId);
      db.prepare(
        `INSERT INTO reconciliation_history (tripay_tx_id, action, previous_status, new_status, notes, actor_id)
         VALUES (?, 'MANUAL_STATUS_FLAG', ?, ?, ?, ?)`,
      ).run(txId, tx.reconciliation_status, status, String(notes || ''), req.user!.id);
      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'FLAG_RECONCILIATION',
        entityType: 'tripay_transactions',
        entityId: txId,
        summary: `Menandai transaksi Tripay ${tx.reference} sebagai ${status}`,
      });
    })();
    res.json({ ok: true });
  },
);

financeRouter.post(
  '/reconciliation/re-run',
  requireAuth,
  requirePermission('reconcile_payments'),
  (req: AuthenticatedRequest, res) => {
    try {
      const db = getDb();
      const candidates = db
        .prepare(
          `SELECT id FROM tripay_transactions
           WHERE status = 'PAID' AND journal_id IS NULL
           ORDER BY id ASC`,
        )
        .all() as Array<{ id: number }>;

      let matchedCount = 0;
      let stillPendingCount = 0;

      db.transaction(() => {
        for (const row of candidates) {
          const outcome = autoReconcileTripayTransaction(db, row.id, req.user!.id, req.user!.username);
          if (outcome.journalId) {
            matchedCount++;
          } else {
            stillPendingCount++;
          }
        }
        if (candidates.length > 0) {
          logAudit(db, {
            userId: req.user!.id,
            username: req.user!.username,
            action: 'RE_RUN_AUTO_RECONCILE',
            entityType: 'tripay_transactions',
            summary: `Pencocokan ulang otomatis ${candidates.length} transaksi Tripay PAID: ${matchedCount} cocok & terjurnal, ${stillPendingCount} masih butuh konfirmasi manual`,
          });
        }
      })();

      res.json({
        processedCount: candidates.length,
        matchedCount,
        stillPendingCount,
      });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Gagal menjalankan pencocokan ulang otomatis.' });
    }
  },
);

// ==================== FINANCIAL REPORTS ====================
financeRouter.get('/reports/income-statement', requireAuth, requirePermission('view_reports'), (req, res) => {
  const db = getDb();
  const { startDate, endDate } = req.query as Record<string, string>;
  res.json(getIncomeStatement(db, startDate || undefined, endDate || undefined));
});

financeRouter.get('/reports/balance-sheet', requireAuth, requirePermission('view_reports'), (req, res) => {
  const db = getDb();
  const { asOfDate } = req.query as Record<string, string>;
  res.json(getBalanceSheet(db, asOfDate || undefined));
});

financeRouter.get('/reports/cash-flow', requireAuth, requirePermission('view_reports'), (req, res) => {
  const db = getDb();
  const { startDate, endDate } = req.query as Record<string, string>;
  res.json(getCashFlow(db, startDate || undefined, endDate || undefined));
});

financeRouter.get('/reports/trial-balance', requireAuth, requirePermission('view_reports'), (req, res) => {
  const db = getDb();
  const { startDate, endDate } = req.query as Record<string, string>;
  res.json(getTrialBalance(db, startDate || undefined, endDate || undefined));
});

financeRouter.get('/reports/general-ledger', requireAuth, requirePermission('view_reports'), (req, res) => {
  try {
    const db = getDb();
    const coaId = Number(req.query.coaId);
    const { startDate, endDate, excludeReversed } = req.query as Record<string, string>;
    if (!coaId) {
      res.status(400).json({ error: 'Pilih akun COA untuk melihat buku besar.' });
      return;
    }
    const shouldExcludeReversed = excludeReversed === '1' || excludeReversed === 'true';
    res.json(getGeneralLedger(db, coaId, startDate || undefined, endDate || undefined, shouldExcludeReversed));
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal memuat buku besar.' });
  }
});

financeRouter.get('/reports/receivables', requireAuth, requirePermission('view_reports'), (req, res) => {
  const db = getDb();
  const groupId = String(req.query.groupId || 'ALL');
  const groupClause = groupId && groupId !== 'ALL' ? `AND c.group_id = ?` : '';
  const params = groupId && groupId !== 'ALL' ? [Number(groupId)] : [];

  const rows = db
    .prepare(
      `SELECT i.*, c.customer_code, c.phone, COALESCE(g.name, 'Tanpa Kelompok') as group_name,
              CAST(julianday('now') - julianday(i.due_date) AS INTEGER) as overdue_days
       FROM invoices i
       JOIN customers c ON c.id = i.customer_id
       LEFT JOIN customer_groups g ON g.id = c.group_id
       WHERE i.status NOT IN ('Lunas', 'Dibatalkan') AND i.remaining_amount > 0 ${groupClause}
       ORDER BY overdue_days DESC, i.remaining_amount DESC`,
    )
    .all(...params) as any[];

  const byGroupMap = new Map<string, { group_name: string; count: number; total_remaining: number }>();
  for (const r of rows) {
    const gName = r.group_name || 'Tanpa Kelompok';
    const cur = byGroupMap.get(gName) || { group_name: gName, count: 0, total_remaining: 0 };
    cur.count += 1;
    cur.total_remaining = roundMoney(cur.total_remaining + Number(r.remaining_amount || 0));
    byGroupMap.set(gName, cur);
  }

  const summary = {
    totalReceivable: roundMoney(rows.reduce((s, r) => s + r.remaining_amount, 0)),
    unpaidCount: rows.filter((r) => r.paid_amount === 0).length,
    partialCount: rows.filter((r) => r.paid_amount > 0).length,
    aging: {
      notDue: roundMoney(rows.filter((r) => r.overdue_days <= 0).reduce((s, r) => s + r.remaining_amount, 0)),
      days1to30: roundMoney(rows.filter((r) => r.overdue_days >= 1 && r.overdue_days <= 30).reduce((s, r) => s + r.remaining_amount, 0)),
      days31to60: roundMoney(rows.filter((r) => r.overdue_days >= 31 && r.overdue_days <= 60).reduce((s, r) => s + r.remaining_amount, 0)),
      over60: roundMoney(rows.filter((r) => r.overdue_days > 60).reduce((s, r) => s + r.remaining_amount, 0)),
    },
  };
  res.json({
    summary,
    byGroup: Array.from(byGroupMap.values()).sort((a, b) => b.total_remaining - a.total_remaining),
    rows,
  });
});

financeRouter.get('/reports/cash-bank', requireAuth, requirePermission('view_reports'), (req, res) => {
  const db = getDb();
  const { startDate, endDate } = req.query as Record<string, string>;
  const cashAccounts = db
    .prepare(
      `SELECT id, code, name, sub_category, opening_balance, is_active
       FROM coa_accounts
       WHERE code LIKE '110%'
       ORDER BY code ASC`,
    )
    .all() as Array<{
    id: number;
    code: string;
    name: string;
    sub_category: string;
    opening_balance: number;
    is_active: number;
  }>;

  const priorStmt = db.prepare(
    `SELECT COALESCE(SUM(jl.debit - jl.credit), 0) as delta
     FROM journal_lines jl
     JOIN journals j ON j.id = jl.journal_id
     WHERE jl.coa_id = ? AND j.status IN ('POSTED', 'REVERSED') AND j.journal_date < ?`,
  );

  const periodFilters = [`jl.coa_id = ?`, `j.status IN ('POSTED', 'REVERSED')`];
  if (startDate) periodFilters.push(`j.journal_date >= ?`);
  if (endDate) periodFilters.push(`j.journal_date <= ?`);
  const periodStmt = db.prepare(
    `SELECT COALESCE(SUM(jl.debit), 0) as cash_in, COALESCE(SUM(jl.credit), 0) as cash_out
     FROM journal_lines jl
     JOIN journals j ON j.id = jl.journal_id
     WHERE ${periodFilters.join(' AND ')}`,
  );

  const accounts = cashAccounts.map((acc) => {
    const priorDelta = startDate ? Number((priorStmt.get(acc.id, startDate) as { delta: number }).delta || 0) : 0;
    const opening = roundMoney(Number(acc.opening_balance || 0) + priorDelta);
    const pParams: Array<string | number> = [acc.id];
    if (startDate) pParams.push(startDate);
    if (endDate) pParams.push(endDate);
    const mov = periodStmt.get(...pParams) as { cash_in: number; cash_out: number };
    const cashIn = roundMoney(mov.cash_in || 0);
    const cashOut = roundMoney(mov.cash_out || 0);
    const netChange = roundMoney(cashIn - cashOut);
    const ending = roundMoney(opening + netChange);
    return {
      coa_id: acc.id,
      code: acc.code,
      name: acc.name,
      is_active: Boolean(acc.is_active),
      opening_balance: opening,
      cash_in: cashIn,
      cash_out: cashOut,
      net_change: netChange,
      ending_balance: ending,
    };
  });

  res.json({
    accounts,
    summary: {
      total_opening: roundMoney(accounts.reduce((s, a) => s + a.opening_balance, 0)),
      total_in: roundMoney(accounts.reduce((s, a) => s + a.cash_in, 0)),
      total_out: roundMoney(accounts.reduce((s, a) => s + a.cash_out, 0)),
      total_net_change: roundMoney(accounts.reduce((s, a) => s + a.net_change, 0)),
      total_ending: roundMoney(accounts.reduce((s, a) => s + a.ending_balance, 0)),
    },
  });
});

financeRouter.get('/reports/fixed-assets', requireAuth, requirePermission('view_reports'), (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT fa.*, c.code as asset_coa_code, c.name as asset_coa_name
       FROM fixed_assets fa
       JOIN coa_accounts c ON c.id = fa.asset_coa_id
       ORDER BY fa.status ASC, fa.acquisition_date DESC, fa.id DESC`,
    )
    .all() as any[];

  const mapped = rows.map((r) => ({
    ...r,
    net_book_value: roundMoney(Math.max(0, Number(r.acquisition_cost || 0) - Number(r.accumulated_depreciation || 0))),
  }));
  const activeRows = mapped.filter((r) => r.status === 'AKTIF');

  res.json({
    summary: {
      total_assets: mapped.length,
      active_count: activeRows.length,
      total_acquisition_cost: roundMoney(activeRows.reduce((s, r) => s + Number(r.acquisition_cost || 0), 0)),
      total_monthly_depreciation: roundMoney(activeRows.reduce((s, r) => s + Number(r.monthly_depreciation || 0), 0)),
      total_accumulated_depreciation: roundMoney(
        activeRows.reduce((s, r) => s + Number(r.accumulated_depreciation || 0), 0),
      ),
      total_net_book_value: roundMoney(activeRows.reduce((s, r) => s + Number(r.net_book_value || 0), 0)),
    },
    rows: mapped,
  });
});

financeRouter.get('/reports/payment-methods', requireAuth, requirePermission('view_reports'), (req, res) => {
  const db = getDb();
  const { startDate, endDate } = req.query as Record<string, string>;
  const dateFilterTripay =
    startDate && endDate ? `AND substr(COALESCE(NULLIF(paid_time,''), created_time), 1, 10) BETWEEN ? AND ?` : '';
  const dateFilterManual = startDate && endDate ? `AND mp.payment_date BETWEEN ? AND ?` : '';
  const params = startDate && endDate ? [startDate, endDate] : [];

  const tripaySummary = db
    .prepare(
      `SELECT payment_method as code, COALESCE(NULLIF(payment_name, ''), payment_method) as name,
              'TRIPAY' as channel_type,
              COUNT(*) as tx_count,
              COALESCE(SUM(amount), 0) as total_paid_customer,
              COALESCE(SUM(fee_customer), 0) as total_fee_customer,
              COALESCE(SUM(amount - fee_customer), 0) as total_bill_isp,
              COALESCE(SUM(fee_merchant), 0) as total_fee_merchant,
              COALESCE(SUM(amount_received), 0) as total_net_received,
              COALESCE(AVG(fee_merchant), 0) as avg_fee_merchant
       FROM tripay_transactions
       WHERE status = 'PAID' ${dateFilterTripay}
       GROUP BY payment_method`,
    )
    .all(...params);

  const manualSummary = db
    .prepare(
      `SELECT pm.code, pm.name, 'MANUAL' as channel_type,
              COUNT(*) as tx_count,
              COALESCE(SUM(mp.amount), 0) as total_paid_customer,
              0 as total_fee_customer,
              COALESCE(SUM(mp.amount), 0) as total_bill_isp,
              0 as total_fee_merchant,
              COALESCE(SUM(mp.amount), 0) as total_net_received,
              0 as avg_fee_merchant
       FROM manual_payments mp
       JOIN payment_methods pm ON pm.id = mp.payment_method_id
       WHERE mp.verification_status = 'TERVERIFIKASI' ${dateFilterManual}
       GROUP BY pm.id`,
    )
    .all(...params);

  const monthlyFees = db
    .prepare(
      `SELECT substr(COALESCE(NULLIF(paid_time,''), created_time), 1, 7) as month,
              COALESCE(SUM(fee_merchant), 0) as fee_merchant,
              COALESCE(SUM(fee_customer), 0) as fee_customer,
              COALESCE(SUM(amount_received), 0) as net_received
       FROM tripay_transactions
       WHERE status = 'PAID'
       GROUP BY month
       ORDER BY month ASC`,
    )
    .all();

  res.json({
    methods: [...(tripaySummary as any[]), ...(manualSummary as any[])],
    monthlyFees,
  });
});

financeRouter.get('/reports/receipts', requireAuth, requirePermission('view_reports'), (req, res) => {
  const db = getDb();
  const { startDate, endDate } = req.query as Record<string, string>;
  const filterTripay =
    startDate && endDate ? `AND substr(COALESCE(NULLIF(t.paid_time,''), t.created_time), 1, 10) BETWEEN ? AND ?` : '';
  const filterManual = startDate && endDate ? `AND mp.payment_date BETWEEN ? AND ?` : '';
  const params = startDate && endDate ? [startDate, endDate] : [];

  const rows = db
    .prepare(
      `SELECT * FROM (
         SELECT 'Tripay' as channel, t.reference as ref_code, COALESCE(c.name, t.customer_name) as customer_name,
                COALESCE(g.name, 'Tanpa Kelompok') as group_name,
                COALESCE(NULLIF(t.payment_name,''), t.payment_method) as payment_method,
                (t.amount - t.fee_customer) as bill_amount, t.fee_customer, t.fee_merchant, t.amount_received as net_amount,
                substr(COALESCE(NULLIF(t.paid_time,''), t.created_time), 1, 10) as receipt_date
         FROM tripay_transactions t
         LEFT JOIN customers c ON c.id = t.matched_customer_id
         LEFT JOIN customer_groups g ON g.id = c.group_id
         WHERE t.status = 'PAID' ${filterTripay}
         UNION ALL
         SELECT 'Manual' as channel, mp.payment_number as ref_code, c.name as customer_name,
                COALESCE(g.name, 'Tanpa Kelompok') as group_name,
                pm.name as payment_method,
                mp.amount as bill_amount, 0 as fee_customer, 0 as fee_merchant, mp.amount as net_amount,
                mp.payment_date as receipt_date
         FROM manual_payments mp
         JOIN customers c ON c.id = mp.customer_id
         LEFT JOIN customer_groups g ON g.id = c.group_id
         JOIN payment_methods pm ON pm.id = mp.payment_method_id
         WHERE mp.verification_status = 'TERVERIFIKASI' ${filterManual}
       )
       ORDER BY receipt_date DESC`,
    )
    .all(...params, ...params);

  const byGroup = new Map<string, { group_name: string; count: number; net_amount: number }>();
  const byDaily = new Map<string, number>();
  const byMonthly = new Map<string, number>();

  for (const r of rows as any[]) {
    const g = byGroup.get(r.group_name) || { group_name: r.group_name, count: 0, net_amount: 0 };
    g.count += 1;
    g.net_amount = roundMoney(g.net_amount + r.net_amount);
    byGroup.set(r.group_name, g);

    const d = r.receipt_date || '';
    if (d) {
      byDaily.set(d, roundMoney((byDaily.get(d) || 0) + r.net_amount));
      const ym = d.slice(0, 7);
      byMonthly.set(ym, roundMoney((byMonthly.get(ym) || 0) + r.net_amount));
    }
  }

  res.json({
    rows,
    byGroup: Array.from(byGroup.values()),
    byDaily: Array.from(byDaily.entries()).map(([date, total]) => ({ date, total })),
    byMonthly: Array.from(byMonthly.entries()).map(([month, total]) => ({ month, total })),
  });
});

financeRouter.get('/reports/expenses', requireAuth, requirePermission('view_reports'), (req, res) => {
  const db = getDb();
  const { startDate, endDate } = req.query as Record<string, string>;
  const filter = startDate && endDate ? `AND e.transaction_date BETWEEN ? AND ?` : '';
  const params = startDate && endDate ? [startDate, endDate] : [];

  const byCategory = db
    .prepare(
      `SELECT ec.name as category_name, ec.is_fixed_asset, COUNT(*) as tx_count, COALESCE(SUM(e.amount), 0) as total_amount
       FROM expenses e JOIN expense_categories ec ON ec.id = e.category_id
       WHERE e.status = 'TERCATAT' ${filter}
       GROUP BY ec.id ORDER BY total_amount DESC`,
    )
    .all(...params) as any[];

  const byAccount = db
    .prepare(
      `SELECT c.code, c.name as account_name, COUNT(*) as tx_count, COALESCE(SUM(e.amount), 0) as total_amount
       FROM expenses e JOIN coa_accounts c ON c.id = e.source_coa_id
       WHERE e.status = 'TERCATAT' ${filter}
       GROUP BY c.id ORDER BY total_amount DESC`,
    )
    .all(...params) as any[];

  const monthlyComparison = db
    .prepare(
      `SELECT accounting_period as month, COUNT(*) as tx_count, COALESCE(SUM(amount), 0) as total_amount
       FROM expenses WHERE status = 'TERCATAT'
       GROUP BY accounting_period ORDER BY accounting_period DESC LIMIT 12`,
    )
    .all() as any[];

  const rows = db
    .prepare(
      `SELECT e.id, e.expense_number, e.transaction_date, e.accounting_period, e.description, e.amount,
              e.is_fixed_asset, COALESCE(e.payment_status, 'LUNAS') as payment_status,
              COALESCE(e.vendor_name, '') as vendor_name, e.due_date,
              ec.name as category_name, c.code as source_coa_code, c.name as source_coa_name
       FROM expenses e
       JOIN expense_categories ec ON ec.id = e.category_id
       JOIN coa_accounts c ON c.id = e.source_coa_id
       WHERE e.status = 'TERCATAT' ${filter}
       ORDER BY e.transaction_date DESC, e.id DESC`,
    )
    .all(...params) as any[];

  res.json({
    summary: {
      total_amount: roundMoney(rows.reduce((s, r) => s + Number(r.amount || 0), 0)),
      tx_count: rows.length,
      operational_total: roundMoney(rows.filter((r) => !r.is_fixed_asset).reduce((s, r) => s + Number(r.amount || 0), 0)),
      asset_total: roundMoney(rows.filter((r) => r.is_fixed_asset).reduce((s, r) => s + Number(r.amount || 0), 0)),
      unpaid_total: roundMoney(rows.filter((r) => r.payment_status === 'BELUM_DIBAYAR').reduce((s, r) => s + Number(r.amount || 0), 0)),
    },
    byCategory,
    byAccount,
    monthlyComparison,
    rows,
  });
});

financeRouter.get('/reports/tripay-billing', requireAuth, (req, res) => {
  const db = getDb();
  const { startDate, endDate, method, status, period } = req.query as Record<string, string>;
  const clauses: string[] = [];
  const params: string[] = [];

  if (period && period !== 'ALL') {
    clauses.push(`COALESCE(NULLIF(i.billing_period, ''), substr(COALESCE(NULLIF(t.paid_time, ''), t.created_time), 1, 7)) = ?`);
    params.push(period);
  }
  if (startDate && endDate) {
    clauses.push(`substr(COALESCE(NULLIF(t.paid_time, ''), t.created_time), 1, 10) BETWEEN ? AND ?`);
    params.push(startDate, endDate);
  } else if (startDate) {
    clauses.push(`substr(COALESCE(NULLIF(t.paid_time, ''), t.created_time), 1, 10) >= ?`);
    params.push(startDate);
  } else if (endDate) {
    clauses.push(`substr(COALESCE(NULLIF(t.paid_time, ''), t.created_time), 1, 10) <= ?`);
    params.push(endDate);
  }
  if (method && method !== 'ALL') {
    clauses.push(`UPPER(t.payment_method) = UPPER(?)`);
    params.push(method);
  }
  if (status && status !== 'ALL') {
    clauses.push(`UPPER(t.status) = UPPER(?)`);
    params.push(status);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT t.id, t.reference, t.merchant_ref, t.customer_name, t.customer_phone,
              t.payment_method, COALESCE(NULLIF(t.payment_name, ''), t.payment_method) as payment_name,
              t.amount as dana_masuk, MAX(0, t.amount - COALESCE(t.fee_customer, 0)) as tagihan_pokok,
              t.fee_customer, t.fee_merchant, t.amount_received as diterima_rekening_tripay,
              t.status, t.reconciliation_status, t.reconciliation_notes,
              t.matched_invoice_id, t.matched_customer_id, t.journal_id,
               COALESCE(NULLIF(t.paid_time, ''), t.created_time) as tx_time,
               COALESCE(NULLIF(t.reconciled_at, ''), NULLIF(t.updated_at, ''), t.created_at) as activity_time,
               i.invoice_number as matched_invoice_number, i.billing_period
        FROM tripay_transactions t
        LEFT JOIN invoices i ON i.id = t.matched_invoice_id
        ${where}
        ORDER BY COALESCE(julianday(NULLIF(t.paid_time, '')), julianday(NULLIF(t.created_time, '')), julianday(t.created_at), 0) DESC, t.id DESC`,
    )
    .all(...params) as any[];
  rows.sort((a, b) => parseTimestampEpochMs(b.tx_time) - parseTimestampEpochMs(a.tx_time) || Number(b.id) - Number(a.id));

  const paidRows = rows.filter((r) => r.status === 'PAID');
  const unreconciledPaidRows = paidRows.filter((r) => !r.journal_id);
  const clearingRow = getTrialBalance(db).rows.find((r) => r.code === '1105');

  const availableMethods = db
    .prepare(
      `SELECT DISTINCT payment_method as code, COALESCE(NULLIF(payment_name, ''), payment_method) as name
       FROM tripay_transactions WHERE payment_method != '' ORDER BY name ASC`,
    )
    .all();

  res.json({
    summary: {
      total_transaksi: rows.length,
      transaksi_paid: paidRows.length,
      total_tagihan_pokok: roundMoney(paidRows.reduce((s, r) => s + Number(r.tagihan_pokok ?? r.dana_masuk ?? 0), 0)),
      total_dana_masuk: roundMoney(paidRows.reduce((s, r) => s + Number(r.dana_masuk || 0), 0)),
      total_biaya_pelanggan: roundMoney(paidRows.reduce((s, r) => s + Number(r.fee_customer || 0), 0)),
      total_biaya_merchant: roundMoney(paidRows.reduce((s, r) => s + Number(r.fee_merchant || 0), 0)),
      total_diterima_tripay: roundMoney(paidRows.reduce((s, r) => s + Number(r.diterima_rekening_tripay || 0), 0)),
      unreconciled_paid_count: unreconciledPaidRows.length,
      unreconciled_paid_net: roundMoney(unreconciledPaidRows.reduce((s, r) => s + Number(r.diterima_rekening_tripay || 0), 0)),
      saldo_clearing_tripay: clearingRow?.net_balance || 0,
    },
    availableMethods,
    rows,
  });
});

financeRouter.get('/reports/billing-summary', requireAuth, (req, res) => {
  const db = getDb();
  const period = String(req.query.period || 'ALL').trim();
  const usePeriod = Boolean(period && period !== 'ALL');

  const invRows = db
    .prepare(
      `SELECT id, billing_period, amount, paid_amount, remaining_amount, status
       FROM invoices
       WHERE status != 'Dibatalkan'`,
    )
    .all() as Array<{
    id: number;
    billing_period: string;
    amount: number;
    paid_amount: number;
    remaining_amount: number;
    status: string;
  }>;

  const invPeriodById = new Map<number, string>();
  for (const inv of invRows) {
    invPeriodById.set(inv.id, inv.billing_period);
  }

  const scopedInvoices = usePeriod ? invRows.filter((i) => i.billing_period === period) : invRows;
  const totalBilled = roundMoney(scopedInvoices.reduce((s, i) => s + Number(i.amount || 0), 0));
  const totalPaid = roundMoney(scopedInvoices.reduce((s, i) => s + Number(i.paid_amount || 0), 0));
  const totalRemaining = roundMoney(scopedInvoices.reduce((s, i) => s + Number(i.remaining_amount || 0), 0));
  const paidCount = scopedInvoices.filter((i) => i.status === 'Lunas').length;

  const tripayRows = db
    .prepare(
      `SELECT t.payment_method, COALESCE(NULLIF(t.payment_name, ''), t.payment_method) as payment_name,
              t.amount, t.fee_merchant, t.fee_customer, t.amount_received, t.status, t.journal_id,
              COALESCE(NULLIF(i.billing_period, ''), substr(COALESCE(NULLIF(t.paid_time, ''), t.created_time), 1, 7)) as eff_period
       FROM tripay_transactions t
       LEFT JOIN invoices i ON i.id = t.matched_invoice_id`,
    )
    .all() as Array<{
    payment_method: string;
    payment_name: string;
    amount: number;
    fee_merchant: number;
    fee_customer: number;
    amount_received: number;
    status: string;
    journal_id: number | null;
    eff_period: string;
  }>;

  const scopedTripay = usePeriod ? tripayRows.filter((t) => t.eff_period === period) : tripayRows;
  const tripayPaid = scopedTripay.filter((t) => t.status === 'PAID');
  const tripayUnpaid = scopedTripay.filter((t) => t.status === 'UNPAID');
  const tripayUnreconciledPaid = tripayPaid.filter((t) => !t.journal_id);

  const tripayGross = roundMoney(tripayPaid.reduce((s, t) => s + Number(t.amount || 0), 0));
  const tripayFeeMerchant = roundMoney(tripayPaid.reduce((s, t) => s + Number(t.fee_merchant || 0), 0));
  const tripayFeeCustomer = roundMoney(tripayPaid.reduce((s, t) => s + Number(t.fee_customer || 0), 0));
  const tripayBillTotal = roundMoney(
    tripayPaid.reduce((s, t) => s + Math.max(0, Number(t.amount || 0) - Number(t.fee_customer || 0)), 0),
  );
  const tripayNet = roundMoney(
    tripayPaid.reduce((s, t) => {
      const bill = Math.max(0, Number(t.amount || 0) - Number(t.fee_customer || 0));
      return s + (Number(t.amount_received || 0) > 0 ? Number(t.amount_received) : Math.max(0, bill - Number(t.fee_merchant || 0)));
    }, 0),
  );
  const tripayPendingAmount = roundMoney(tripayUnpaid.reduce((s, t) => s + Number(t.amount || 0), 0));
  const tripayUnreconciledPaidGross = roundMoney(
    tripayUnreconciledPaid.reduce((s, t) => s + Number(t.amount || 0), 0),
  );
  const tripayUnreconciledPaidNet = roundMoney(
    tripayUnreconciledPaid.reduce((s, t) => s + Number(t.amount_received || t.amount - (t.fee_merchant || 0)), 0),
  );

  const tripayByMethodMap = new Map<
    string,
    { code: string; name: string; count: number; billTotal: number; gross: number; feeMerchant: number; feeCustomer: number; net: number }
  >();
  for (const t of tripayPaid) {
    const code = String(t.payment_method || 'LAINNYA').toUpperCase();
    const cur = tripayByMethodMap.get(code) || {
      code,
      name: t.payment_name || code,
      count: 0,
      billTotal: 0,
      gross: 0,
      feeMerchant: 0,
      feeCustomer: 0,
      net: 0,
    };
    const tGross = Number(t.amount || 0);
    const tFeeM = Number(t.fee_merchant || 0);
    const tFeeC = Number(t.fee_customer || 0);
    const tBill = Math.max(0, tGross - tFeeC);
    const tNet = Number(t.amount_received || 0) > 0 ? Number(t.amount_received) : Math.max(0, tBill - tFeeM);
    cur.count += 1;
    cur.billTotal = roundMoney(cur.billTotal + tBill);
    cur.gross = roundMoney(cur.gross + tGross);
    cur.feeMerchant = roundMoney(cur.feeMerchant + tFeeM);
    cur.feeCustomer = roundMoney(cur.feeCustomer + tFeeC);
    cur.net = roundMoney(cur.net + tNet);
    tripayByMethodMap.set(code, cur);
  }

  const manualRows = db
    .prepare(
      `SELECT mp.amount, mp.payment_date, mp.verification_status, mp.invoice_id, mp.invoice_ids_json,
              UPPER(pm.code) as method_code, pm.name as method_name
       FROM manual_payments mp
       JOIN payment_methods pm ON pm.id = mp.payment_method_id`,
    )
    .all() as Array<{
    amount: number;
    payment_date: string;
    verification_status: string;
    invoice_id: number | null;
    invoice_ids_json: string;
    method_code: string;
    method_name: string;
  }>;

  const scopedManual = usePeriod
    ? manualRows.filter((mp) => {
        const linkedPeriods: string[] = [];
        if (mp.invoice_ids_json) {
          try {
            const parsed = JSON.parse(mp.invoice_ids_json);
            if (Array.isArray(parsed)) {
              for (const id of parsed) {
                const p = invPeriodById.get(Number(id));
                if (p) linkedPeriods.push(p);
              }
            }
          } catch {
            // ignore
          }
        }
        if (linkedPeriods.length === 0 && mp.invoice_id) {
          const p = invPeriodById.get(Number(mp.invoice_id));
          if (p) linkedPeriods.push(p);
        }
        if (linkedPeriods.length > 0) return linkedPeriods.includes(period);
        return String(mp.payment_date || '').slice(0, 7) === period;
      })
    : manualRows;

  const manualVerified = scopedManual.filter((m) => m.verification_status === 'TERVERIFIKASI');
  const manualPending = scopedManual.filter((m) => m.verification_status === 'MENUNGGU_VERIFIKASI');
  const manualVerifiedTotal = roundMoney(manualVerified.reduce((s, m) => s + Number(m.amount || 0), 0));
  const manualPendingTotal = roundMoney(manualPending.reduce((s, m) => s + Number(m.amount || 0), 0));

  const activeManualMethods = db
    .prepare(
      `SELECT UPPER(code) as code, name FROM payment_methods WHERE channel_type = 'MANUAL' AND is_active = 1 ORDER BY id ASC`,
    )
    .all() as Array<{ code: string; name: string }>;

  const methodTotalsMap = new Map<
    string,
    { code: string; name: string; count: number; total: number; pendingCount: number; pendingTotal: number }
  >();
  for (const pm of activeManualMethods) {
    methodTotalsMap.set(pm.code, {
      code: pm.code,
      name: pm.name,
      count: 0,
      total: 0,
      pendingCount: 0,
      pendingTotal: 0,
    });
  }
  for (const m of manualVerified) {
    const cur = methodTotalsMap.get(m.method_code) || {
      code: m.method_code,
      name: m.method_name,
      count: 0,
      total: 0,
      pendingCount: 0,
      pendingTotal: 0,
    };
    cur.count += 1;
    cur.total = roundMoney(cur.total + Number(m.amount || 0));
    methodTotalsMap.set(m.method_code, cur);
  }
  for (const m of manualPending) {
    const cur = methodTotalsMap.get(m.method_code) || {
      code: m.method_code,
      name: m.method_name,
      count: 0,
      total: 0,
      pendingCount: 0,
      pendingTotal: 0,
    };
    cur.pendingCount += 1;
    cur.pendingTotal = roundMoney(cur.pendingTotal + Number(m.amount || 0));
    methodTotalsMap.set(m.method_code, cur);
  }

  res.json({
    period: usePeriod ? period : 'ALL',
    invoices: {
      count: scopedInvoices.length,
      paidCount,
      unpaidCount: Math.max(0, scopedInvoices.length - paidCount),
      totalBilled,
      totalPaid,
      totalRemaining,
      collectionPct: totalBilled > 0 ? Math.round((totalPaid / totalBilled) * 1000) / 10 : 0,
    },
    tripay: {
      paidCount: tripayPaid.length,
      billTotal: tripayBillTotal,
      gross: tripayGross,
      feeMerchant: tripayFeeMerchant,
      feeCustomer: tripayFeeCustomer,
      net: tripayNet,
      pendingCount: tripayUnpaid.length,
      pendingAmount: tripayPendingAmount,
      unreconciledPaidCount: tripayUnreconciledPaid.length,
      unreconciledPaidGross: tripayUnreconciledPaidGross,
      unreconciledPaidNet: tripayUnreconciledPaidNet,
      byMethod: Array.from(tripayByMethodMap.values()).sort((a, b) => b.billTotal - a.billTotal),
    },
    manual: {
      verifiedCount: manualVerified.length,
      verifiedTotal: manualVerifiedTotal,
      pendingCount: manualPending.length,
      pendingTotal: manualPendingTotal,
      byMethod: Array.from(methodTotalsMap.values()),
    },
    combined: {
      totalReceiptsBill: roundMoney(tripayBillTotal + manualVerifiedTotal),
      totalReceiptsGross: roundMoney(tripayGross + manualVerifiedTotal),
      totalReceiptsNet: roundMoney(tripayNet + manualVerifiedTotal),
    },
  });
});

financeRouter.get('/reports/transaction-logs', requireAuth, (req, res) => {
  const db = getDb();
  const {
    period = 'ALL',
    source = 'ALL',
    statusScope = 'VALID',
    channel = 'ALL',
    startDate = '',
    endDate = '',
    search = '',
  } = req.query as Record<string, string>;

  const usePeriod = Boolean(period && period !== 'ALL');
  const validOnly = statusScope !== 'ALL';

  const invPeriodRows = db.prepare(`SELECT id, invoice_number, billing_period FROM invoices`).all() as Array<{
    id: number;
    invoice_number: string;
    billing_period: string;
  }>;
  const invMap = new Map<number, { invoice_number: string; billing_period: string }>();
  for (const inv of invPeriodRows) {
    invMap.set(inv.id, { invoice_number: inv.invoice_number, billing_period: inv.billing_period });
  }

  const tripayRows = db
    .prepare(
      `SELECT t.id, t.reference, t.merchant_ref, t.customer_name, t.customer_phone,
              UPPER(COALESCE(NULLIF(t.payment_method, ''), 'LAINNYA')) as channel_code,
              COALESCE(NULLIF(t.payment_name, ''), NULLIF(t.payment_method, ''), 'Tripay') as channel_name,
              t.amount, t.fee_merchant, t.fee_customer, t.amount_received,
              t.status, t.reconciliation_status, t.journal_id,
              t.matched_invoice_id, t.matched_customer_id,
              t.paid_time, t.created_time, t.reconciled_at, t.updated_at, t.created_at,
              COALESCE(NULLIF(t.paid_time, ''), t.created_time) as tx_time,
              i.invoice_number as matched_invoice_number, i.billing_period
       FROM tripay_transactions t
       LEFT JOIN invoices i ON i.id = t.matched_invoice_id
       ORDER BY COALESCE(NULLIF(t.reconciled_at, ''), NULLIF(t.updated_at, ''), t.created_at) DESC, t.id DESC`,
    )
    .all() as any[];

  const manualRows = db
    .prepare(
      `SELECT mp.id, mp.payment_number, mp.customer_id, mp.invoice_id, mp.invoice_ids_json,
              mp.payment_date, mp.amount, mp.reference_number, mp.notes, mp.proof_data_url,
              mp.verification_status, mp.verified_at, mp.updated_at, mp.created_at, mp.journal_id,
              c.name as customer_name, c.customer_code, c.phone as customer_phone,
              UPPER(pm.code) as channel_code, pm.name as channel_name,
              i.invoice_number, i.billing_period,
              u_rec.full_name as received_by_name, u_ver.full_name as verified_by_name
       FROM manual_payments mp
       JOIN customers c ON c.id = mp.customer_id
       JOIN payment_methods pm ON pm.id = mp.payment_method_id
       LEFT JOIN invoices i ON i.id = mp.invoice_id
       LEFT JOIN users u_rec ON u_rec.id = mp.received_by_user_id
       LEFT JOIN users u_ver ON u_ver.id = mp.verified_by
       ORDER BY COALESCE(NULLIF(mp.updated_at, ''), NULLIF(mp.verified_at, ''), mp.created_at) DESC, mp.id DESC`,
    )
    .all() as any[];

  type UnifiedLogRow = {
    uid: string;
    raw_id: number;
    source: 'TRIPAY' | 'MANUAL';
    reference: string;
    secondary_ref: string;
    tx_time: string;
    tx_date: string;
    activity_time: string;
    sort_epoch: number;
    eff_period: string;
    customer_name: string;
    customer_code: string;
    customer_phone: string;
    invoice_numbers: string;
    channel_code: string;
    channel_name: string;
    gross_amount: number;
    fee_amount: number;
    net_amount: number;
    status: string;
    is_valid_receipt: boolean;
    reconciliation_status: string;
    journal_id: number | null;
    matched_customer_id: number | null;
    matched_invoice_id: number | null;
    actor_name: string;
    proof_data_url: string;
    notes: string;
  };

  const unified: UnifiedLogRow[] = [];

  for (const t of tripayRows) {
    const rawTime = String(t.tx_time || '');
    const txDate = rawTime.slice(0, 10);
    const activity = pickLatestActivity([
      t.reconciled_at,
      t.updated_at,
      t.created_at,
      t.paid_time,
      t.created_time,
    ]);
    const effPeriod = String(t.billing_period || txDate.slice(0, 7) || '');
    const rawAmount = roundMoney(Number(t.amount || 0));
    const feeCustomer = roundMoney(Number(t.fee_customer || 0));
    const billAmount = roundMoney(Math.max(0, rawAmount - feeCustomer));
    const fee = roundMoney(Number(t.fee_merchant || 0));
    const net = roundMoney(
      Number(t.amount_received || 0) > 0 ? Number(t.amount_received) : Math.max(0, billAmount - fee),
    );
    const isPaid = t.status === 'PAID';

    unified.push({
      uid: `TRIPAY-${t.id}`,
      raw_id: Number(t.id),
      source: 'TRIPAY',
      reference: String(t.reference || ''),
      secondary_ref: String(t.merchant_ref || ''),
      tx_time: rawTime,
      tx_date: txDate,
      activity_time: activity.iso || rawTime,
      sort_epoch: activity.epochMs,
      eff_period: effPeriod,
      customer_name: String(t.customer_name || '-'),
      customer_code: '',
      customer_phone: String(t.customer_phone || ''),
      invoice_numbers: String(t.matched_invoice_number || '-'),
      channel_code: String(t.channel_code || 'TRIPAY'),
      channel_name: String(t.channel_name || t.channel_code || 'Tripay'),
      gross_amount: billAmount,
      fee_amount: fee,
      net_amount: net,
      status: String(t.status || ''),
      is_valid_receipt: isPaid,
      reconciliation_status: String(t.reconciliation_status || ''),
      journal_id: t.journal_id ? Number(t.journal_id) : null,
      matched_customer_id: t.matched_customer_id ? Number(t.matched_customer_id) : null,
      matched_invoice_id: t.matched_invoice_id ? Number(t.matched_invoice_id) : null,
      actor_name: 'Tripay Gateway',
      proof_data_url: '',
      notes: '',
    });
  }

  for (const m of manualRows) {
    const payDate = String(m.payment_date || '').slice(0, 10);
    const createdStr = String(m.created_at || '');
    const verifiedStr = String(m.verified_at || '');
    const activity = pickLatestActivity([m.updated_at, m.verified_at, m.created_at, payDate]);
    const displayTime = verifiedStr.startsWith(payDate)
      ? verifiedStr
      : createdStr.startsWith(payDate)
        ? createdStr
        : payDate;

    const linkedPeriods: string[] = [];
    const linkedInvNumbers: string[] = [];
    if (m.invoice_ids_json) {
      try {
        const parsed = JSON.parse(m.invoice_ids_json);
        if (Array.isArray(parsed)) {
          for (const id of parsed) {
            const info = invMap.get(Number(id));
            if (info) {
              linkedPeriods.push(info.billing_period);
              linkedInvNumbers.push(info.invoice_number);
            }
          }
        }
      } catch {
        // ignore
      }
    }
    if (linkedInvNumbers.length === 0 && m.invoice_id) {
      const info = invMap.get(Number(m.invoice_id));
      if (info) {
        linkedPeriods.push(info.billing_period);
        linkedInvNumbers.push(info.invoice_number);
      } else if (m.invoice_number) {
        linkedInvNumbers.push(String(m.invoice_number));
      }
    }
    const amt = roundMoney(Number(m.amount || 0));
    const isVerified = m.verification_status === 'TERVERIFIKASI';

    unified.push({
      uid: `MANUAL-${m.id}`,
      raw_id: Number(m.id),
      source: 'MANUAL',
      reference: String(m.payment_number || ''),
      secondary_ref: String(m.reference_number || ''),
      tx_time: displayTime,
      tx_date: payDate,
      activity_time: activity.iso || displayTime,
      sort_epoch: activity.epochMs,
      eff_period: linkedPeriods[0] || String(m.billing_period || payDate.slice(0, 7)),
      customer_name: String(m.customer_name || '-'),
      customer_code: String(m.customer_code || ''),
      customer_phone: String(m.customer_phone || ''),
      invoice_numbers: linkedInvNumbers.length > 0 ? linkedInvNumbers.join(', ') : String(m.invoice_number || '-'),
      channel_code: String(m.channel_code || 'MANUAL'),
      channel_name: String(m.channel_name || m.channel_code || 'Manual'),
      gross_amount: amt,
      fee_amount: 0,
      net_amount: amt,
      status: String(m.verification_status || ''),
      is_valid_receipt: isVerified,
      reconciliation_status: isVerified ? 'TERVERIFIKASI' : String(m.verification_status || ''),
      journal_id: m.journal_id ? Number(m.journal_id) : null,
      matched_customer_id: m.customer_id ? Number(m.customer_id) : null,
      matched_invoice_id: m.invoice_id ? Number(m.invoice_id) : null,
      actor_name: String(m.verified_by_name || m.received_by_name || '-'),
      proof_data_url: String(m.proof_data_url || ''),
      notes: String(m.notes || ''),
    });
  }

  // Filter period (match billing-summary logic for multi-invoice manual payments)
  const periodFiltered = usePeriod
    ? unified.filter((row) => {
        if (row.source === 'MANUAL') {
          const mp = manualRows.find((x) => Number(x.id) === row.raw_id);
          if (mp?.invoice_ids_json) {
            try {
              const parsed = JSON.parse(mp.invoice_ids_json);
              if (Array.isArray(parsed) && parsed.length > 0) {
                const periods = parsed.map((id) => invMap.get(Number(id))?.billing_period).filter(Boolean);
                if (periods.length > 0) return periods.includes(period);
              }
            } catch {
              // ignore
            }
          }
          if (mp?.invoice_id) {
            const p = invMap.get(Number(mp.invoice_id))?.billing_period;
            if (p) return p === period;
          }
        }
        return row.eff_period === period;
      })
    : unified;

  // Collect available channels across period-scoped rows
  const channelMap = new Map<string, string>();
  for (const r of periodFiltered) {
    if (!channelMap.has(r.channel_code)) {
      channelMap.set(r.channel_code, r.channel_name);
    }
  }

  const q = search.trim().toLowerCase();
  const filtered = periodFiltered.filter((r) => {
    if (validOnly && !r.is_valid_receipt) return false;
    if (source !== 'ALL' && r.source !== source.toUpperCase()) return false;
    if (channel !== 'ALL' && r.channel_code.toUpperCase() !== channel.toUpperCase()) return false;
    if (startDate && r.tx_date < startDate) return false;
    if (endDate && r.tx_date > endDate) return false;
    if (q) {
      const hay = [
        r.reference,
        r.secondary_ref,
        r.customer_name,
        r.customer_phone,
        r.invoice_numbers,
        r.channel_name,
        r.channel_code,
        r.actor_name,
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // Sort primarily by latest activity timestamp, not transaction date
  filtered.sort((a, b) => {
    if (b.sort_epoch !== a.sort_epoch) return b.sort_epoch - a.sort_epoch;
    if (b.activity_time !== a.activity_time) return b.activity_time.localeCompare(a.activity_time);
    return b.raw_id - a.raw_id;
  });

  const validRows = filtered.filter((r) => r.is_valid_receipt);

  res.json({
    summary: {
      totalCount: filtered.length,
      validCount: validRows.length,
      tripayCount: validRows.filter((r) => r.source === 'TRIPAY').length,
      manualCount: validRows.filter((r) => r.source === 'MANUAL').length,
      totalGross: roundMoney(validRows.reduce((s, r) => s + r.gross_amount, 0)),
      totalFee: roundMoney(validRows.reduce((s, r) => s + r.fee_amount, 0)),
      totalNet: roundMoney(validRows.reduce((s, r) => s + r.net_amount, 0)),
    },
    channels: Array.from(channelMap.entries())
      .map(([code, name]) => ({ code, name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    rows: filtered.slice(0, 2000),
  });
});

// ==================== AI ANALYTICS ====================
financeRouter.get('/ai/config', requireAuth, requirePermission('view_ai'), (_req, res) => {
  res.json(getAiConfig());
});

financeRouter.post('/ai/config', requireAuth, requirePermission('manage_ai_config'), (req: AuthenticatedRequest, res) => {
  try {
    const { enabled, provider, model, maxTokens, openaiApiKey } = req.body || {};
    saveAiConfig({ enabled, provider, model, maxTokens, openaiApiKey }, req.user!.id, req.user!.username);
    res.json({ ok: true, config: getAiConfig() });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menyimpan konfigurasi AI.' });
  }
});

financeRouter.get('/ai/analyses', requireAuth, requirePermission('view_ai'), (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT a.*, u.full_name as created_by_name
       FROM ai_analyses a LEFT JOIN users u ON u.id = a.created_by
       ORDER BY a.id DESC LIMIT 30`,
    )
    .all();
  res.json(rows);
});

financeRouter.post('/ai/analyze', requireAuth, requirePermission('run_ai'), async (req: AuthenticatedRequest, res) => {
  try {
    const { analysisType, periodMonth, customQuestion } = req.body || {};
    const result = await runAiFinancialAnalysis({
      analysisType: String(analysisType || 'Analisis Keuangan Menyeluruh'),
      periodMonth: periodMonth ? String(periodMonth) : undefined,
      customQuestion: customQuestion ? String(customQuestion) : undefined,
      actorId: req.user!.id,
      actorUsername: req.user!.username,
    });
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menjalankan analisis AI.' });
  }
});

financeRouter.delete('/ai/analyses/:id', requireAuth, requirePermission('run_ai'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT id, analysis_type FROM ai_analyses WHERE id = ?`).get(id) as
      | { id: number; analysis_type: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Riwayat analisis AI tidak ditemukan.' });
      return;
    }
    db.prepare(`DELETE FROM ai_analyses WHERE id = ?`).run(id);
    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'DELETE_AI_ANALYSIS',
      entityType: 'ai_analyses',
      entityId: id,
      summary: `Menghapus riwayat analisis AI #${id} (${existing.analysis_type})`,
    });
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menghapus riwayat analisis AI.' });
  }
});

// ==================== AI INPUT PEMASUKAN & PENGELUARAN ====================
function canUseAiTransactionEntry(user: AuthenticatedRequest['user']): boolean {
  if (!user) return false;
  if (user.role === 'SUPERADMIN') return true;
  const p = user.permissions || {};
  return Boolean(p.manage_expenses || p.record_manual_cash || p.record_manual_bank);
}

financeRouter.get('/ai/entry-options', requireAuth, (req: AuthenticatedRequest, res) => {
  if (!canUseAiTransactionEntry(req.user)) {
    res.status(403).json({ error: 'Anda tidak memiliki izin menggunakan input transaksi AI.' });
    return;
  }
  const db = getDb();
  const cashCoas = db
    .prepare(
      `SELECT id, code, name FROM coa_accounts
       WHERE is_active = 1 AND code LIKE '110%' AND code != '1105'
       ORDER BY code ASC`,
    )
    .all();
  const revenueCoas = db
    .prepare(
      `SELECT id, code, name, category FROM coa_accounts
       WHERE is_active = 1 AND (category = 'PENDAPATAN' OR code IN ('3101', '3102'))
       ORDER BY code ASC`,
    )
    .all();
  const expenseCategories = db
    .prepare(
      `SELECT ec.id, ec.name, ec.default_coa_id, ec.is_fixed_asset, c.code as coa_code, c.name as coa_name
       FROM expense_categories ec
       JOIN coa_accounts c ON c.id = ec.default_coa_id
       WHERE ec.is_active = 1
       ORDER BY ec.name ASC`,
    )
    .all();
  const manualMethods = db
    .prepare(
      `SELECT id, code, name FROM payment_methods
       WHERE channel_type = 'MANUAL' AND is_active = 1
       ORDER BY id ASC`,
    )
    .all();
  const customers = db
    .prepare(
      `SELECT id, customer_code, name, phone
       FROM customers
       ORDER BY name ASC`,
    )
    .all();

  res.json({
    cashCoas,
    revenueCoas,
    expenseCategories,
    manualMethods,
    customers,
  });
});

financeRouter.post('/ai/parse-transaction', requireAuth, async (req: AuthenticatedRequest, res) => {
  if (!canUseAiTransactionEntry(req.user)) {
    res.status(403).json({ error: 'Anda tidak memiliki izin menggunakan input transaksi AI.' });
    return;
  }
  try {
    const { text, image_data_url } = req.body || {};
    let imageBase64: string | undefined;
    let imageMimeType: string | undefined;

    if (typeof image_data_url === 'string' && image_data_url.trim() !== '') {
      const m = image_data_url.trim().match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);
      if (!m) {
        res.status(400).json({ error: 'Format gambar tidak didukung. Gunakan JPG, PNG, atau WEBP.' });
        return;
      }
      const byteLen = Buffer.byteLength(m[2], 'base64');
      if (byteLen > 5 * 1024 * 1024) {
        res.status(400).json({ error: 'Ukuran foto maksimal 5 MB.' });
        return;
      }
      imageMimeType = m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase();
      imageBase64 = m[2];
    }

    const parsed = await parseTransactionsWithAi({
      text: String(text || ''),
      imageBase64,
      imageMimeType,
    });
    res.json(parsed);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menganalisis transaksi dengan AI.' });
  }
});

financeRouter.post('/ai/commit-transactions', requireAuth, (req: AuthenticatedRequest, res) => {
  if (!canUseAiTransactionEntry(req.user)) {
    res.status(403).json({ error: 'Anda tidak memiliki izin menyimpan transaksi.' });
    return;
  }
  try {
    const { items, input_summary } = req.body || {};
    const committed = commitParsedTransactions({
      items,
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      actorPermissions: req.user!.permissions || {},
      sourceChannel: 'WEB_AI',
      inputSummary: typeof input_summary === 'string' ? input_summary : undefined,
    });
    res.status(201).json({ ok: true, committed });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menyimpan transaksi ke pembukuan.' });
  }
});

financeRouter.get('/ai/entry-logs', requireAuth, (req: AuthenticatedRequest, res) => {
  const canView =
    req.user?.role === 'SUPERADMIN' ||
    Boolean(req.user?.permissions?.view_ai) ||
    canUseAiTransactionEntry(req.user);
  if (!canView) {
    res.status(403).json({ error: 'Anda tidak memiliki izin melihat log input transaksi AI.' });
    return;
  }
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT l.*,
              COALESCE(NULLIF(l.journal_number, ''), j.journal_number, '') as journal_number,
              COALESCE(l.journal_id, mp.journal_id) as resolved_journal_id,
              COALESCE(mp.verification_status, '') as manual_verification_status
       FROM ai_entry_logs l
       LEFT JOIN manual_payments mp ON l.entry_type = 'PEMBAYARAN_PELANGGAN' AND mp.payment_number = l.ref_number
       LEFT JOIN journals j ON j.id = COALESCE(l.journal_id, mp.journal_id)
       ORDER BY l.id DESC
       LIMIT 200`,
    )
    .all();
  res.json(rows);
});

// ==================== PEMASUKAN UMUM (OTHER INCOMES) ====================
financeRouter.get('/other-incomes', requireAuth, (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT oi.*,
              dc.code as dest_coa_code, dc.name as dest_coa_name,
              rc.code as rev_coa_code, rc.name as rev_coa_name,
              j.journal_number,
              u.full_name as created_by_name
       FROM other_incomes oi
       JOIN coa_accounts dc ON dc.id = oi.destination_coa_id
       JOIN coa_accounts rc ON rc.id = oi.revenue_coa_id
       LEFT JOIN journals j ON j.id = oi.journal_id
       LEFT JOIN users u ON u.id = oi.created_by
       ORDER BY oi.transaction_date DESC, oi.id DESC`,
    )
    .all();
  res.json(rows);
});

financeRouter.post('/other-incomes', requireAuth, requirePermission('manage_expenses'), (req: AuthenticatedRequest, res) => {
  try {
    const { description, payer_name, amount, transaction_date, destination_coa_id, revenue_coa_id, notes } = req.body || {};
    const created = createOtherIncome({
      description: String(description || ''),
      payer_name: String(payer_name || ''),
      amount: Number(amount),
      transaction_date: transaction_date ? String(transaction_date) : undefined,
      destination_coa_id: Number(destination_coa_id),
      revenue_coa_id: Number(revenue_coa_id),
      notes: String(notes || ''),
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      sourceChannel: 'MANUAL',
    });
    res.status(201).json({ ok: true, ...created });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal mencatat pemasukan.' });
  }
});

financeRouter.patch('/other-incomes/:id', requireAuth, requirePermission('manage_expenses'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const id = Number(req.params.id);
    const b = req.body || {};
    const amount = roundMoney(Number(b.amount));
    const desc = String(b.description || '').trim();
    const payerName = String(b.payer_name ?? '').trim();
    const notes = String(b.notes ?? '').trim();
    const txDate = String(b.transaction_date || getJakartaTodayYmd()).trim();
    if (!desc || amount <= 0 || !b.destination_coa_id || !b.revenue_coa_id || !/^\d{4}-\d{2}-\d{2}$/.test(txDate)) {
      res.status(400).json({ error: 'Deskripsi, nominal > 0, tanggal valid, rekening kas/bank, dan akun pendapatan wajib diisi.' });
      return;
    }

    const destCoa = db.prepare(`SELECT id, code, is_active FROM coa_accounts WHERE id = ?`).get(Number(b.destination_coa_id)) as any;
    if (!destCoa || !destCoa.is_active || !String(destCoa.code || '').startsWith('110') || destCoa.code === '1105') {
      res.status(400).json({ error: 'Rekening Kas/Bank penerima tidak valid.' });
      return;
    }

    const revCoa = db.prepare(`SELECT id, code, category, is_active FROM coa_accounts WHERE id = ?`).get(Number(b.revenue_coa_id)) as any;
    if (!revCoa || !revCoa.is_active || (revCoa.category !== 'PENDAPATAN' && !['3101', '3102'].includes(revCoa.code))) {
      res.status(400).json({ error: 'Akun Pendapatan/Modal tidak valid.' });
      return;
    }

    const accPeriod = txDate.slice(0, 7);

    const result = db.transaction(() => {
      const row = db.prepare(`SELECT * FROM other_incomes WHERE id = ?`).get(id) as any;
      if (!row) throw new Error('Data pemasukan tidak ditemukan.');
      if (row.status === 'DIBATALKAN') throw new Error('Pemasukan yang sudah dibatalkan tidak dapat diedit.');

      const beforeData = {
        description: row.description,
        payer_name: row.payer_name,
        amount: row.amount,
        transaction_date: row.transaction_date,
        destination_coa_id: row.destination_coa_id,
        revenue_coa_id: row.revenue_coa_id,
        notes: row.notes,
      };

      const oldJrnMeta = row.journal_id
        ? (db.prepare(`SELECT journal_date, source_channel, source_meta, status FROM journals WHERE id = ?`).get(row.journal_id) as any)
        : null;
      const aiRow = db
        .prepare(`SELECT source_channel, telegram_username, topic_label FROM ai_entry_logs WHERE ref_number = ? ORDER BY id DESC LIMIT 1`)
        .get(row.income_number) as any;
      const sourceChannel = oldJrnMeta?.source_channel || aiRow?.source_channel || row.source_channel || '';
      const sourceMeta =
        oldJrnMeta?.source_meta ||
        (sourceChannel === 'TELEGRAM'
          ? `${aiRow?.telegram_username ? `@${aiRow.telegram_username} ` : ''}${aiRow?.topic_label ? `(${aiRow.topic_label})` : 'Bot Telegram'}`.trim()
          : sourceChannel === 'WEB_AI'
          ? 'Input AI Web'
          : '');

      if (row.journal_id && oldJrnMeta?.status !== 'REVERSED') {
        reverseJournal(
          db,
          row.journal_id,
          `Koreksi / Edit pemasukan ${row.income_number}`,
          req.user!.id,
          req.user!.username,
          oldJrnMeta?.journal_date,
        );
      }

      const newJournalId = createJournal(db, {
        journalDate: txDate,
        referenceType: 'OTHER_INCOME',
        referenceId: row.id,
        referenceCode: row.income_number,
        description: `Pemasukan: ${desc}${payerName ? ` · ${payerName}` : ''}`,
        sourceChannel: sourceChannel === 'MANUAL' ? '' : sourceChannel,
        sourceMeta,
        createdBy: req.user!.id,
        approvedBy: req.user!.id,
        prefix: 'INC',
        lines: [
          { coaId: destCoa.id, debit: amount, credit: 0, description: `Terima dana ${row.income_number}` },
          { coaId: revCoa.id, debit: 0, credit: amount, description: desc },
        ],
      });

      db.prepare(
        `UPDATE other_incomes SET
          description = ?,
          payer_name = ?,
          amount = ?,
          transaction_date = ?,
          accounting_period = ?,
          destination_coa_id = ?,
          revenue_coa_id = ?,
          notes = ?,
          journal_id = ?
         WHERE id = ?`,
      ).run(desc, payerName, amount, txDate, accPeriod, destCoa.id, revCoa.id, notes, newJournalId, id);

      const jRow = db.prepare(`SELECT journal_number FROM journals WHERE id = ?`).get(newJournalId) as
        | { journal_number?: string }
        | undefined;
      db.prepare(
        `UPDATE ai_entry_logs SET journal_id = ?, journal_number = ?, amount = ?, description = ? WHERE ref_number = ?`,
      ).run(newJournalId, String(jRow?.journal_number || ''), amount, desc, row.income_number);

      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'EDIT_OTHER_INCOME',
        entityType: 'other_incomes',
        entityId: id,
        summary: `Mengedit pemasukan ${row.income_number} menjadi Rp${amount.toLocaleString('id-ID')} (Jurnal #${newJournalId})`,
        beforeData,
        afterData: {
          description: desc,
          payer_name: payerName,
          amount,
          transaction_date: txDate,
          destination_coa_id: destCoa.id,
          revenue_coa_id: revCoa.id,
          notes,
          newJournalId,
        },
      });

      return { id, income_number: row.income_number, journal_id: newJournalId };
    })();

    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal memperbarui pemasukan.' });
  }
});

financeRouter.post('/other-incomes/:id/cancel', requireAuth, requirePermission('manage_expenses'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const id = Number(req.params.id);
    const reason = String(req.body?.reason || '').trim() || 'Dibatalkan oleh admin';
    const row = db.prepare(`SELECT * FROM other_incomes WHERE id = ?`).get(id) as any;
    if (!row) {
      res.status(404).json({ error: 'Data pemasukan tidak ditemukan.' });
      return;
    }
    if (row.status === 'DIBATALKAN') {
      res.status(400).json({ error: 'Pemasukan ini sudah dibatalkan.' });
      return;
    }

    db.transaction(() => {
      let revJournalId: number | null = null;
      if (row.journal_id) {
        revJournalId = reverseJournal(db, row.journal_id, reason, req.user!.id, req.user!.username);
      }
      db.prepare(`UPDATE other_incomes SET status = 'DIBATALKAN', reversal_journal_id = ? WHERE id = ?`).run(
        revJournalId,
        id,
      );
      db.prepare(`UPDATE ai_entry_logs SET status = 'DIBATALKAN' WHERE ref_number = ?`).run(row.income_number);
      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'CANCEL_OTHER_INCOME',
        entityType: 'other_incomes',
        entityId: id,
        summary: `Membatalkan pemasukan ${row.income_number} (${reason})`,
      });
    })();

    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal membatalkan pemasukan.' });
  }
});

// ==================== TELEGRAM BOT CONFIG & LOGS ====================
financeRouter.get('/telegram/config', requireAuth, requirePermission('manage_ai_config'), (_req, res) => {
  const db = getDb();
  const actorUsers = db
    .prepare(`SELECT id, username, full_name, role FROM users WHERE is_active = 1 ORDER BY id ASC`)
    .all();
  res.json({
    config: getTelegramConfig(),
    actorUsers,
  });
});

financeRouter.post('/telegram/config', requireAuth, requirePermission('manage_ai_config'), (req: AuthenticatedRequest, res) => {
  try {
    const {
      enabled,
      botToken,
      clearToken,
      allowedChatIds,
      actorUserId,
      incomeTopicId,
      expenseTopicId,
      topicStrict,
    } = req.body || {};
    const config = saveTelegramConfig(
      {
        enabled,
        botToken,
        clearToken,
        allowedChatIds,
        actorUserId,
        incomeTopicId,
        expenseTopicId,
        topicStrict,
      },
      req.user!.id,
      req.user!.username,
    );
    res.json({ ok: true, config });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menyimpan konfigurasi Bot Telegram.' });
  }
});

financeRouter.post('/telegram/test', requireAuth, requirePermission('manage_ai_config'), async (req, res) => {
  try {
    const { botToken } = req.body || {};
    const bot = await testTelegramBotConnection(botToken);
    res.json({ ok: true, bot });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal terhubung ke Bot Telegram.' });
  }
});

financeRouter.get('/telegram/logs', requireAuth, requirePermission('manage_ai_config'), (_req, res) => {
  const db = getDb();
  const cfg = getTelegramConfig();
  const allowedSet = new Set(cfg.allowedChatIds);

  const logs = db
    .prepare(
      `SELECT l.*,
              COALESCE(NULLIF(l.journal_number, ''), j.journal_number, '') as journal_number
       FROM telegram_bot_logs l
       LEFT JOIN journals j ON j.id = l.journal_id
       ORDER BY l.id DESC
       LIMIT 150`,
    )
    .all();

  const pendingChats = db
    .prepare(
      `SELECT chat_id, telegram_user_id, telegram_username, MAX(created_at) as last_seen, COUNT(*) as attempts
       FROM telegram_bot_logs
       WHERE action_taken = 'UNAUTHORIZED'
       GROUP BY chat_id
       ORDER BY last_seen DESC
       LIMIT 20`,
    )
    .all()
    .filter((r: any) => !allowedSet.has(String(r.chat_id)));

  res.json({ logs, pendingChats });
});

financeRouter.post('/telegram/allow-chat', requireAuth, requirePermission('manage_ai_config'), (req: AuthenticatedRequest, res) => {
  try {
    const { chatId } = req.body || {};
    const allowedChatIds = allowTelegramChatId(String(chatId || ''), req.user!.id, req.user!.username);
    res.json({ ok: true, allowedChatIds });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menambahkan Chat ID Telegram.' });
  }
});

