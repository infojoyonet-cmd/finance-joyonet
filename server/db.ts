import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const DB_PATH = path.join(DATA_DIR, 'perwira_finance.db');

export function ensureDataDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

export function initializeSchema(database: Database.Database) {
  database.pragma('foreign_keys = ON');

  database.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('SUPERADMIN', 'OWNER', 'ADMIN_KEUANGAN', 'KASIR')),
      permissions_json TEXT NOT NULL DEFAULT '{}',
      is_active INTEGER NOT NULL DEFAULT 1,
      last_login_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      last_activity_at TEXT,
      ip_address TEXT,
      user_agent TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value_plain TEXT,
      value_encrypted TEXT,
      is_secret INTEGER NOT NULL DEFAULT 0,
      updated_by INTEGER REFERENCES users(id),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS customer_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      category_type TEXT NOT NULL DEFAULT 'Wilayah',
      description TEXT DEFAULT '',
      fee_per_paid_customer REAL NOT NULL DEFAULT 5000,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS customer_group_fee_payouts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL REFERENCES customer_groups(id) ON DELETE CASCADE,
      billing_period TEXT NOT NULL,
      paid_customer_count INTEGER NOT NULL CHECK (paid_customer_count > 0),
      fee_per_customer REAL NOT NULL CHECK (fee_per_customer >= 0),
      total_fee_amount REAL NOT NULL CHECK (total_fee_amount > 0),
      admin_fee REAL NOT NULL DEFAULT 0 CHECK (admin_fee >= 0),
      payment_date TEXT NOT NULL,
      source_coa_id INTEGER NOT NULL REFERENCES coa_accounts(id),
      expense_id INTEGER NOT NULL REFERENCES expenses(id),
      journal_id INTEGER NOT NULL REFERENCES journals(id),
      recipient_name TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      address TEXT DEFAULT '',
      region TEXT DEFAULT '',
      internet_package TEXT DEFAULT '',
      package_price REAL NOT NULL DEFAULT 0,
      subscription_date TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Belum aktif', 'Isolir', 'Berhenti')),
      notes TEXT DEFAULT '',
      group_id INTEGER REFERENCES customer_groups(id) ON DELETE SET NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS coa_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('ASET', 'KEWAJIBAN', 'EKUITAS', 'PENDAPATAN', 'BEBAN')),
      sub_category TEXT NOT NULL DEFAULT '',
      parent_id INTEGER REFERENCES coa_accounts(id) ON DELETE SET NULL,
      normal_balance TEXT NOT NULL CHECK (normal_balance IN ('DEBIT', 'KREDIT')),
      opening_balance REAL NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      is_system INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number TEXT NOT NULL UNIQUE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
      customer_name_snapshot TEXT NOT NULL,
      billing_period TEXT NOT NULL,
      amount REAL NOT NULL CHECK (amount >= 0),
      issue_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Belum dibayar' CHECK (status IN ('Belum dibayar', 'Menunggu pembayaran', 'Dibayar sebagian', 'Lunas', 'Terlambat', 'Dibatalkan')),
      paid_amount REAL NOT NULL DEFAULT 0,
      remaining_amount REAL NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'BayarInternet',
      notes TEXT DEFAULT '',
      journal_id INTEGER,
      needs_customer_verification INTEGER NOT NULL DEFAULT 0,
      pending_customer_name TEXT NOT NULL DEFAULT '',
      pending_customer_phone TEXT NOT NULL DEFAULT '',
      pending_customer_code TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payment_methods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      channel_type TEXT NOT NULL CHECK (channel_type IN ('TRIPAY', 'MANUAL')),
      default_coa_id INTEGER NOT NULL REFERENCES coa_accounts(id),
      clearing_coa_id INTEGER REFERENCES coa_accounts(id),
      fee_coa_id INTEGER REFERENCES coa_accounts(id),
      is_active INTEGER NOT NULL DEFAULT 1,
      description TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS journals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      journal_number TEXT NOT NULL UNIQUE,
      journal_date TEXT NOT NULL,
      reference_type TEXT NOT NULL,
      reference_id INTEGER,
      reference_code TEXT DEFAULT '',
      description TEXT NOT NULL,
      source_channel TEXT NOT NULL DEFAULT '',
      source_meta TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'DRAFT', 'REVERSED')),
      reversed_by_journal_id INTEGER REFERENCES journals(id),
      total_debit REAL NOT NULL,
      total_credit REAL NOT NULL,
      created_by INTEGER REFERENCES users(id),
      approved_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS journal_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      journal_id INTEGER NOT NULL REFERENCES journals(id) ON DELETE RESTRICT,
      coa_id INTEGER NOT NULL REFERENCES coa_accounts(id) ON DELETE RESTRICT,
      debit REAL NOT NULL DEFAULT 0,
      credit REAL NOT NULL DEFAULT 0,
      description TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS tripay_sync_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sync_type TEXT NOT NULL,
      status TEXT NOT NULL,
      period_start TEXT,
      period_end TEXT,
      total_fetched INTEGER NOT NULL DEFAULT 0,
      new_inserted INTEGER NOT NULL DEFAULT 0,
      updated_count INTEGER NOT NULL DEFAULT 0,
      skipped_duplicates INTEGER NOT NULL DEFAULT 0,
      error_message TEXT DEFAULT '',
      triggered_by TEXT DEFAULT 'SYSTEM',
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      finished_at TEXT
    );

    CREATE TABLE IF NOT EXISTS tripay_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reference TEXT NOT NULL UNIQUE,
      merchant_ref TEXT DEFAULT '',
      customer_name TEXT DEFAULT '',
      customer_phone TEXT DEFAULT '',
      customer_email TEXT DEFAULT '',
      payment_method TEXT DEFAULT '',
      payment_name TEXT DEFAULT '',
      amount REAL NOT NULL DEFAULT 0,
      fee_merchant REAL NOT NULL DEFAULT 0,
      fee_customer REAL NOT NULL DEFAULT 0,
      total_fee REAL NOT NULL DEFAULT 0,
      amount_received REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'UNPAID',
      created_time TEXT DEFAULT '',
      paid_time TEXT DEFAULT '',
      expired_time TEXT DEFAULT '',
      raw_json TEXT NOT NULL DEFAULT '{}',
      sync_batch_id INTEGER REFERENCES tripay_sync_logs(id),
      reconciliation_status TEXT NOT NULL DEFAULT 'UNPROCESSED' CHECK (reconciliation_status IN (
        'UNPROCESSED', 'AUTO_MATCHED', 'MANUAL_MATCHED', 'NEEDS_VERIFICATION',
        'UNIDENTIFIED', 'UNDERPAID', 'OVERPAID', 'DUPLICATE', 'PENDING_PAYMENT'
      )),
      matched_invoice_id INTEGER REFERENCES invoices(id),
      matched_customer_id INTEGER REFERENCES customers(id),
      journal_id INTEGER REFERENCES journals(id),
      reconciliation_notes TEXT DEFAULT '',
      reconciled_by INTEGER REFERENCES users(id),
      reconciled_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS manual_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_number TEXT NOT NULL UNIQUE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
      invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
      payment_date TEXT NOT NULL,
      amount REAL NOT NULL CHECK (amount > 0),
      payment_method_id INTEGER NOT NULL REFERENCES payment_methods(id),
      reference_number TEXT DEFAULT '',
      destination_account TEXT DEFAULT '',
      proof_filename TEXT DEFAULT '',
      proof_data_url TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      invoice_ids_json TEXT DEFAULT '',
      received_by_user_id INTEGER REFERENCES users(id),
      verification_status TEXT NOT NULL DEFAULT 'MENUNGGU_VERIFIKASI' CHECK (verification_status IN ('MENUNGGU_VERIFIKASI', 'TERVERIFIKASI', 'DITOLAK')),
      verified_by INTEGER REFERENCES users(id),
      verified_at TEXT,
      journal_id INTEGER REFERENCES journals(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS reconciliation_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tripay_tx_id INTEGER REFERENCES tripay_transactions(id),
      manual_payment_id INTEGER REFERENCES manual_payments(id),
      invoice_id INTEGER REFERENCES invoices(id),
      customer_id INTEGER REFERENCES customers(id),
      action TEXT NOT NULL,
      previous_status TEXT DEFAULT '',
      new_status TEXT NOT NULL,
      notes TEXT DEFAULT '',
      actor_id INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS customer_balances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
      source_type TEXT NOT NULL,
      source_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      remaining_credit REAL NOT NULL,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS expense_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      is_fixed_asset INTEGER NOT NULL DEFAULT 0,
      default_coa_id INTEGER NOT NULL REFERENCES coa_accounts(id),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      expense_number TEXT NOT NULL UNIQUE,
      category_id INTEGER NOT NULL REFERENCES expense_categories(id),
      description TEXT NOT NULL,
      amount REAL NOT NULL CHECK (amount > 0),
      transaction_date TEXT NOT NULL,
      accounting_period TEXT NOT NULL,
      source_coa_id INTEGER NOT NULL REFERENCES coa_accounts(id),
      target_coa_id INTEGER NOT NULL REFERENCES coa_accounts(id),
      is_fixed_asset INTEGER NOT NULL DEFAULT 0,
      proof_filename TEXT DEFAULT '',
      proof_data_url TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'TERCATAT' CHECK (status IN ('TERCATAT', 'DIBATALKAN')),
      journal_id INTEGER REFERENCES journals(id),
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS fixed_assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      expense_id INTEGER REFERENCES expenses(id),
      acquisition_date TEXT NOT NULL,
      acquisition_cost REAL NOT NULL,
      useful_life_months INTEGER NOT NULL DEFAULT 36,
      salvage_value REAL NOT NULL DEFAULT 0,
      monthly_depreciation REAL NOT NULL DEFAULT 0,
      accumulated_depreciation REAL NOT NULL DEFAULT 0,
      asset_coa_id INTEGER NOT NULL REFERENCES coa_accounts(id),
      accum_depr_coa_id INTEGER NOT NULL REFERENCES coa_accounts(id),
      expense_depr_coa_id INTEGER NOT NULL REFERENCES coa_accounts(id),
      status TEXT NOT NULL DEFAULT 'AKTIF' CHECK (status IN ('AKTIF', 'DIHAPUSBUKUKAN')),
      last_depreciation_period TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_analyses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      analysis_type TEXT NOT NULL,
      prompt_summary TEXT NOT NULL,
      result_markdown TEXT NOT NULL,
      result_json TEXT DEFAULT '{}',
      source_metrics_json TEXT NOT NULL DEFAULT '{}',
      tokens_used INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id),
      username TEXT NOT NULL DEFAULT 'SYSTEM',
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT DEFAULT '',
      summary TEXT NOT NULL,
      before_json TEXT DEFAULT '',
      after_json TEXT DEFAULT '',
      ip_address TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS backups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      backup_type TEXT NOT NULL DEFAULT 'MANUAL',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS period_locks (
      period TEXT PRIMARY KEY,
      locked_by INTEGER REFERENCES users(id),
      locked_by_name TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      locked_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS other_incomes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      income_number TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL,
      payer_name TEXT DEFAULT '',
      amount REAL NOT NULL CHECK (amount > 0),
      transaction_date TEXT NOT NULL,
      accounting_period TEXT NOT NULL,
      destination_coa_id INTEGER NOT NULL REFERENCES coa_accounts(id),
      revenue_coa_id INTEGER NOT NULL REFERENCES coa_accounts(id),
      source_channel TEXT NOT NULL DEFAULT 'MANUAL',
      notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'TERCATAT' CHECK (status IN ('TERCATAT', 'DIBATALKAN')),
      journal_id INTEGER REFERENCES journals(id),
      reversal_journal_id INTEGER REFERENCES journals(id),
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS telegram_pending_drafts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT NOT NULL UNIQUE,
      chat_id TEXT NOT NULL,
      topic_thread_id TEXT DEFAULT '',
      topic_label TEXT DEFAULT '',
      telegram_user_id TEXT NOT NULL,
      telegram_username TEXT DEFAULT '',
      raw_text TEXT NOT NULL DEFAULT '',
      parsed_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'CONFIRMED', 'CANCELLED', 'EXPIRED')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS pending_expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ref_number TEXT NOT NULL UNIQUE,
      category_id INTEGER NOT NULL REFERENCES expense_categories(id),
      description TEXT NOT NULL,
      vendor_name TEXT DEFAULT '',
      amount REAL NOT NULL CHECK (amount > 0),
      transaction_date TEXT NOT NULL,
      accounting_period TEXT NOT NULL,
      source_coa_id INTEGER NOT NULL REFERENCES coa_accounts(id),
      target_coa_id INTEGER NOT NULL REFERENCES coa_accounts(id),
      is_fixed_asset INTEGER NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'LUNAS' CHECK (payment_status IN ('LUNAS', 'BELUM_DIBAYAR')),
      due_date TEXT DEFAULT '',
      proof_filename TEXT DEFAULT '',
      proof_data_url TEXT DEFAULT '',
      source_channel TEXT NOT NULL DEFAULT 'TELEGRAM',
      source_meta TEXT DEFAULT '',
      input_summary TEXT DEFAULT '',
      telegram_chat_id TEXT DEFAULT '',
      telegram_username TEXT DEFAULT '',
      topic_label TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'MENUNGGU_ACC' CHECK (status IN ('MENUNGGU_ACC', 'DISETUJUI', 'DITOLAK')),
      review_notes TEXT DEFAULT '',
      approved_expense_id INTEGER REFERENCES expenses(id),
      journal_id INTEGER REFERENCES journals(id),
      created_by INTEGER REFERENCES users(id),
      reviewed_by INTEGER REFERENCES users(id),
      reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS vendor_bill_reminders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Operasional',
      vendor_name TEXT DEFAULT '',
      estimated_amount REAL NOT NULL DEFAULT 0,
      due_day INTEGER NOT NULL CHECK (due_day BETWEEN 1 AND 31),
      remind_days_before INTEGER NOT NULL DEFAULT 3 CHECK (remind_days_before BETWEEN 0 AND 15),
      reminder_hour_wib INTEGER NOT NULL DEFAULT 8 CHECK (reminder_hour_wib BETWEEN 0 AND 23),
      notes TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      last_paid_period TEXT DEFAULT '',
      last_paid_at TEXT DEFAULT '',
      last_reminded_date TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS telegram_bot_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat_id TEXT NOT NULL,
      topic_thread_id TEXT DEFAULT '',
      topic_label TEXT DEFAULT '',
      telegram_user_id TEXT DEFAULT '',
      telegram_username TEXT DEFAULT '',
      message_text TEXT DEFAULT '',
      action_taken TEXT NOT NULL DEFAULT 'INFO',
      status TEXT NOT NULL DEFAULT 'OK',
      detail TEXT DEFAULT '',
      journal_id INTEGER REFERENCES journals(id),
      journal_number TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_entry_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_channel TEXT NOT NULL DEFAULT 'WEB_AI',
      input_summary TEXT DEFAULT '',
      entry_type TEXT NOT NULL,
      ref_number TEXT DEFAULT '',
      journal_id INTEGER REFERENCES journals(id),
      journal_number TEXT DEFAULT '',
      amount REAL NOT NULL DEFAULT 0,
      description TEXT DEFAULT '',
      status TEXT DEFAULT '',
      telegram_chat_id TEXT DEFAULT '',
      telegram_username TEXT DEFAULT '',
      topic_label TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_by_name TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS network_traffic_samples (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
      isp1_rx_mbps REAL NOT NULL DEFAULT 0,
      isp1_tx_mbps REAL NOT NULL DEFAULT 0,
      isp1_loss_pct REAL NOT NULL DEFAULT 0,
      isp1_latency_ms REAL NOT NULL DEFAULT 0,
      isp1_status TEXT NOT NULL DEFAULT 'normal',
      isp2_rx_mbps REAL NOT NULL DEFAULT 0,
      isp2_tx_mbps REAL NOT NULL DEFAULT 0,
      isp2_loss_pct REAL NOT NULL DEFAULT 0,
      isp2_latency_ms REAL NOT NULL DEFAULT 0,
      isp2_status TEXT NOT NULL DEFAULT 'normal',
      rb_to_ccr_down_mbps REAL NOT NULL DEFAULT 0,
      rb_to_ccr_up_mbps REAL NOT NULL DEFAULT 0,
      ccr_used_down_mbps REAL NOT NULL DEFAULT 0,
      ccr_used_up_mbps REAL NOT NULL DEFAULT 0,
      pppoe_online INTEGER NOT NULL DEFAULT 0,
      pppoe_offline INTEGER NOT NULL DEFAULT 0,
      pppoe_isolir INTEGER NOT NULL DEFAULT 0,
      wg_handshake_sec INTEGER NOT NULL DEFAULT -1
    );

    CREATE TABLE IF NOT EXISTS network_alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      alert_key TEXT NOT NULL DEFAULT '',
      severity TEXT NOT NULL CHECK (severity IN ('critical', 'warning', 'info')),
      category TEXT NOT NULL DEFAULT 'system',
      title TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      target_tab TEXT NOT NULL DEFAULT 'overview',
      is_resolved INTEGER NOT NULL DEFAULT 0,
      notified_telegram INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS network_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER REFERENCES users(id),
      actor_name TEXT NOT NULL DEFAULT 'SYSTEM',
      action TEXT NOT NULL,
      target TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_invoices_customer ON invoices(customer_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status);
    CREATE INDEX IF NOT EXISTS idx_tripay_status ON tripay_transactions(status, reconciliation_status);
    CREATE INDEX IF NOT EXISTS idx_tripay_merchant_ref ON tripay_transactions(merchant_ref);
    CREATE INDEX IF NOT EXISTS idx_journal_lines_journal ON journal_lines(journal_id);
    CREATE INDEX IF NOT EXISTS idx_journal_lines_coa ON journal_lines(coa_id);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_group_fee_payouts ON customer_group_fee_payouts(group_id, billing_period);
    CREATE INDEX IF NOT EXISTS idx_other_incomes_period ON other_incomes(accounting_period, transaction_date DESC);
    CREATE INDEX IF NOT EXISTS idx_telegram_logs_created ON telegram_bot_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_network_samples_time ON network_traffic_samples(recorded_at DESC);
    CREATE INDEX IF NOT EXISTS idx_network_alerts_created ON network_alerts(is_resolved, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_network_audit_created ON network_audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ai_entry_logs_created ON ai_entry_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_customer_balances_customer ON customer_balances(customer_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_billing_period ON invoices(billing_period);
    CREATE INDEX IF NOT EXISTS idx_tripay_matched_invoice ON tripay_transactions(matched_invoice_id);
    CREATE INDEX IF NOT EXISTS idx_manual_payments_status ON manual_payments(verification_status);
  `);

  // Safe incremental column migration for existing DBs
  const mpCols = database.prepare(`PRAGMA table_info(manual_payments)`).all() as Array<{ name: string }>;
  if (!mpCols.some((c) => c.name === 'invoice_ids_json')) {
    database.exec(`ALTER TABLE manual_payments ADD COLUMN invoice_ids_json TEXT DEFAULT ''`);
  }

  const expCols = database.prepare(`PRAGMA table_info(expenses)`).all() as Array<{ name: string }>;
  if (!expCols.some((c) => c.name === 'payment_status')) {
    database.exec(`ALTER TABLE expenses ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'LUNAS'`);
  }
  if (!expCols.some((c) => c.name === 'due_date')) {
    database.exec(`ALTER TABLE expenses ADD COLUMN due_date TEXT DEFAULT ''`);
  }
  if (!expCols.some((c) => c.name === 'vendor_name')) {
    database.exec(`ALTER TABLE expenses ADD COLUMN vendor_name TEXT DEFAULT ''`);
  }
  if (!expCols.some((c) => c.name === 'paid_at')) {
    database.exec(`ALTER TABLE expenses ADD COLUMN paid_at TEXT DEFAULT ''`);
  }
  if (!expCols.some((c) => c.name === 'settlement_journal_id')) {
    database.exec(`ALTER TABLE expenses ADD COLUMN settlement_journal_id INTEGER REFERENCES journals(id)`);
  }

  const sessCols = database.prepare(`PRAGMA table_info(sessions)`).all() as Array<{ name: string }>;
  if (!sessCols.some((c) => c.name === 'last_activity_at')) {
    database.exec(`ALTER TABLE sessions ADD COLUMN last_activity_at TEXT`);
  }

  const grpCols = database.prepare(`PRAGMA table_info(customer_groups)`).all() as Array<{ name: string }>;
  if (!grpCols.some((c) => c.name === 'fee_per_paid_customer')) {
    database.exec(`ALTER TABLE customer_groups ADD COLUMN fee_per_paid_customer REAL NOT NULL DEFAULT 5000`);
  }

  const payoutCols = database.prepare(`PRAGMA table_info(customer_group_fee_payouts)`).all() as Array<{ name: string }>;
  if (!payoutCols.some((c) => c.name === 'admin_fee')) {
    database.exec(`ALTER TABLE customer_group_fee_payouts ADD COLUMN admin_fee REAL NOT NULL DEFAULT 0`);
  }

  const tgDraftCols = database.prepare(`PRAGMA table_info(telegram_pending_drafts)`).all() as Array<{ name: string }>;
  if (!tgDraftCols.some((c) => c.name === 'topic_thread_id')) {
    database.exec(`ALTER TABLE telegram_pending_drafts ADD COLUMN topic_thread_id TEXT DEFAULT ''`);
  }
  if (!tgDraftCols.some((c) => c.name === 'topic_label')) {
    database.exec(`ALTER TABLE telegram_pending_drafts ADD COLUMN topic_label TEXT DEFAULT ''`);
  }

  const tgLogCols = database.prepare(`PRAGMA table_info(telegram_bot_logs)`).all() as Array<{ name: string }>;
  if (!tgLogCols.some((c) => c.name === 'topic_thread_id')) {
    database.exec(`ALTER TABLE telegram_bot_logs ADD COLUMN topic_thread_id TEXT DEFAULT ''`);
  }
  if (!tgLogCols.some((c) => c.name === 'topic_label')) {
    database.exec(`ALTER TABLE telegram_bot_logs ADD COLUMN topic_label TEXT DEFAULT ''`);
  }
  if (!tgLogCols.some((c) => c.name === 'journal_id')) {
    database.exec(`ALTER TABLE telegram_bot_logs ADD COLUMN journal_id INTEGER REFERENCES journals(id)`);
  }
  if (!tgLogCols.some((c) => c.name === 'journal_number')) {
    database.exec(`ALTER TABLE telegram_bot_logs ADD COLUMN journal_number TEXT DEFAULT ''`);
  }

  const jrnCols = database.prepare(`PRAGMA table_info(journals)`).all() as Array<{ name: string }>;
  if (!jrnCols.some((c) => c.name === 'source_channel')) {
    database.exec(`ALTER TABLE journals ADD COLUMN source_channel TEXT NOT NULL DEFAULT ''`);
  }
  if (!jrnCols.some((c) => c.name === 'source_meta')) {
    database.exec(`ALTER TABLE journals ADD COLUMN source_meta TEXT NOT NULL DEFAULT ''`);
  }

  const invCols = database.prepare(`PRAGMA table_info(invoices)`).all() as Array<{ name: string }>;
  if (!invCols.some((c) => c.name === 'needs_customer_verification')) {
    database.exec(`ALTER TABLE invoices ADD COLUMN needs_customer_verification INTEGER NOT NULL DEFAULT 0`);
  }
  if (!invCols.some((c) => c.name === 'pending_customer_name')) {
    database.exec(`ALTER TABLE invoices ADD COLUMN pending_customer_name TEXT NOT NULL DEFAULT ''`);
  }
  if (!invCols.some((c) => c.name === 'pending_customer_phone')) {
    database.exec(`ALTER TABLE invoices ADD COLUMN pending_customer_phone TEXT NOT NULL DEFAULT ''`);
  }
  if (!invCols.some((c) => c.name === 'pending_customer_code')) {
    database.exec(`ALTER TABLE invoices ADD COLUMN pending_customer_code TEXT NOT NULL DEFAULT ''`);
  }

  // Backfill journal source_channel for previously recorded AI / Telegram entries
  database.exec(`
    UPDATE journals
    SET source_channel = 'WEB_AI',
        source_meta = CASE WHEN COALESCE(source_meta, '') = '' THEN 'Input AI Web' ELSE source_meta END
    WHERE COALESCE(source_channel, '') = ''
      AND (
        description LIKE '%(WEB_AI)%'
        OR EXISTS (
          SELECT 1 FROM other_incomes oi
          WHERE oi.journal_id = journals.id AND oi.source_channel = 'WEB_AI'
        )
        OR EXISTS (
          SELECT 1 FROM expenses ex
          JOIN audit_logs al ON al.entity_type = 'expenses' AND CAST(al.entity_id AS INTEGER) = ex.id
          WHERE ex.journal_id = journals.id AND al.summary LIKE '[WEB_AI]%'
        )
      );

    UPDATE journals
    SET source_channel = 'TELEGRAM',
        source_meta = CASE WHEN COALESCE(source_meta, '') = '' THEN 'Bot Telegram' ELSE source_meta END
    WHERE COALESCE(source_channel, '') = ''
      AND (
        description LIKE '%(TELEGRAM)%'
        OR EXISTS (
          SELECT 1 FROM other_incomes oi
          WHERE oi.journal_id = journals.id AND oi.source_channel = 'TELEGRAM'
        )
        OR EXISTS (
          SELECT 1 FROM expenses ex
          JOIN audit_logs al ON al.entity_type = 'expenses' AND CAST(al.entity_id AS INTEGER) = ex.id
          WHERE ex.journal_id = journals.id AND al.summary LIKE '[TELEGRAM%'
        )
      );
  `);

  seedInitialReferenceData(database);
  migrateDeferredInvoiceRevenue(database);
  migrateBrandNameToJoyonetLedger(database);
}

export function seedInitialReferenceData(database: Database.Database) {
  const coaCount = (database.prepare('SELECT COUNT(*) as c FROM coa_accounts').get() as { c: number }).c;
  if (coaCount === 0) {
    const insertCoa = database.prepare(`
      INSERT INTO coa_accounts (code, name, category, sub_category, normal_balance, opening_balance, is_active, is_system)
      VALUES (?, ?, ?, ?, ?, 0, 1, 1)
    `);

    const defaultCoa: Array<[string, string, string, string, 'DEBIT' | 'KREDIT']> = [
      // 1. ASET
      ['1101', 'Kas Tunai', 'ASET', 'Aset Lancar', 'DEBIT'],
      ['1102', 'Bank BCA', 'ASET', 'Aset Lancar', 'DEBIT'],
      ['1103', 'Bank Mandiri', 'ASET', 'Aset Lancar', 'DEBIT'],
      ['1104', 'Bank BRI', 'ASET', 'Aset Lancar', 'DEBIT'],
      ['1105', 'Clearing Tripay', 'ASET', 'Aset Lancar', 'DEBIT'],
      ['1110', 'Piutang Pelanggan', 'ASET', 'Aset Lancar', 'DEBIT'],
      ['1120', 'Persediaan', 'ASET', 'Aset Lancar', 'DEBIT'],
      ['1201', 'Peralatan Jaringan', 'ASET', 'Aset Tetap', 'DEBIT'],
      ['1202', 'Aset Tetap', 'ASET', 'Aset Tetap', 'DEBIT'],
      ['1290', 'Akumulasi Penyusutan', 'ASET', 'Aset Tetap (Kontra)', 'KREDIT'],
      // 2. KEWAJIBAN
      ['2101', 'Utang Usaha', 'KEWAJIBAN', 'Kewajiban Lancar', 'KREDIT'],
      ['2102', 'Utang Operasional', 'KEWAJIBAN', 'Kewajiban Lancar', 'KREDIT'],
      ['2103', 'Pajak Terutang', 'KEWAJIBAN', 'Kewajiban Lancar', 'KREDIT'],
      ['2104', 'Pendapatan Diterima di Muka', 'KEWAJIBAN', 'Kewajiban Lancar', 'KREDIT'],
      ['2105', 'Kewajiban Saldo Pelanggan', 'KEWAJIBAN', 'Kewajiban Lancar', 'KREDIT'],
      // 3. EKUITAS
      ['3101', 'Modal Pemilik', 'EKUITAS', 'Ekuitas', 'KREDIT'],
      ['3102', 'Tambahan Modal', 'EKUITAS', 'Ekuitas', 'KREDIT'],
      ['3103', 'Saldo Laba', 'EKUITAS', 'Ekuitas', 'KREDIT'],
      ['3104', 'Prive', 'EKUITAS', 'Ekuitas (Kontra)', 'DEBIT'],
      // 4. PENDAPATAN
      ['4101', 'Pendapatan Internet', 'PENDAPATAN', 'Pendapatan Usaha', 'KREDIT'],
      ['4102', 'Pendapatan Instalasi', 'PENDAPATAN', 'Pendapatan Usaha', 'KREDIT'],
      ['4103', 'Pendapatan Perangkat', 'PENDAPATAN', 'Pendapatan Usaha', 'KREDIT'],
      ['4109', 'Pendapatan Lainnya', 'PENDAPATAN', 'Pendapatan Lain-lain', 'KREDIT'],
      // 5. BEBAN
      ['5101', 'Beban Bandwidth', 'BEBAN', 'Beban Pokok Layanan', 'DEBIT'],
      ['5102', 'Beban Gaji', 'BEBAN', 'Beban Operasional', 'DEBIT'],
      ['5103', 'Beban Listrik', 'BEBAN', 'Beban Operasional', 'DEBIT'],
      ['5104', 'Beban Operasional', 'BEBAN', 'Beban Operasional', 'DEBIT'],
      ['5105', 'Beban Maintenance', 'BEBAN', 'Beban Operasional', 'DEBIT'],
      ['5106', 'Beban Payment Gateway', 'BEBAN', 'Beban Keuangan', 'DEBIT'],
      ['5107', 'Pemulihan Biaya Gateway Pelanggan', 'BEBAN', 'Beban Keuangan (Kontra)', 'DEBIT'],
      ['5108', 'Beban Penyusutan', 'BEBAN', 'Beban Non-Kas', 'DEBIT'],
      ['5109', 'Beban Lainnya', 'BEBAN', 'Beban Lain-lain', 'DEBIT'],
      ['5110', 'Beban Fee Izin Kelompok', 'BEBAN', 'Beban Operasional', 'DEBIT'],
    ];

    const tx = database.transaction(() => {
      for (const row of defaultCoa) {
        insertCoa.run(...row);
      }
    });
    tx();
  }

  const coa5110Row = database.prepare(`SELECT id FROM coa_accounts WHERE code = '5110'`).get() as
    | { id: number }
    | undefined;
  if (!coa5110Row) {
    database
      .prepare(
        `INSERT INTO coa_accounts (code, name, category, sub_category, normal_balance, opening_balance, is_active, is_system)
         VALUES ('5110', 'Beban Fee Izin Kelompok', 'BEBAN', 'Beban Operasional', 'DEBIT', 0, 1, 1)`,
      )
      .run();
  }

  const getCoaId = (code: string) =>
    (database.prepare('SELECT id FROM coa_accounts WHERE code = ?').get(code) as { id: number }).id;

  const pmCount = (database.prepare('SELECT COUNT(*) as c FROM payment_methods').get() as { c: number }).c;
  if (pmCount === 0) {
    const insertPm = database.prepare(`
      INSERT INTO payment_methods (code, name, channel_type, default_coa_id, clearing_coa_id, fee_coa_id, is_active, description)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?)
    `);
    const kasId = getCoaId('1101');
    const bcaId = getCoaId('1102');
    const mandiriId = getCoaId('1103');
    const briId = getCoaId('1104');
    const clearingId = getCoaId('1105');
    const feeId = getCoaId('5106');

    const methods: Array<[string, string, 'TRIPAY' | 'MANUAL', number, number | null, number | null, string]> = [
      ['CASH', 'Cash / Tunai', 'MANUAL', kasId, null, null, 'Pembayaran tunai langsung di kantor/petugas'],
      ['TRANSFER_BCA', 'Transfer BCA', 'MANUAL', bcaId, null, null, 'Transfer manual ke rekening Bank BCA'],
      ['TRANSFER_MANDIRI', 'Transfer Mandiri', 'MANUAL', mandiriId, null, null, 'Transfer manual ke rekening Bank Mandiri'],
      ['TRANSFER_BRI', 'Transfer BRI', 'MANUAL', briId, null, null, 'Transfer manual ke rekening Bank BRI'],
      ['BRIVA', 'VA BRI (Tripay)', 'TRIPAY', clearingId, clearingId, feeId, 'Virtual Account BRI via Tripay'],
      ['MANDIRIVA', 'VA Mandiri (Tripay)', 'TRIPAY', clearingId, clearingId, feeId, 'Virtual Account Mandiri via Tripay'],
      ['BCAVA', 'VA BCA (Tripay)', 'TRIPAY', clearingId, clearingId, feeId, 'Virtual Account BCA via Tripay'],
      ['BNIVA', 'VA BNI (Tripay)', 'TRIPAY', clearingId, clearingId, feeId, 'Virtual Account BNI via Tripay'],
      ['QRIS', 'QRIS (Tripay)', 'TRIPAY', clearingId, clearingId, feeId, 'Pembayaran QRIS via Tripay'],
      ['INDOMARET', 'Indomaret (Tripay)', 'TRIPAY', clearingId, clearingId, feeId, 'Gerai Indomaret via Tripay'],
      ['ALFAMART', 'Alfamart (Tripay)', 'TRIPAY', clearingId, clearingId, feeId, 'Gerai Alfamart via Tripay'],
      ['EWALLET', 'E-Wallet (Tripay)', 'TRIPAY', clearingId, clearingId, feeId, 'OVO / DANA / ShopeePay / LinkAja via Tripay'],
    ];

    const tx = database.transaction(() => {
      for (const m of methods) insertPm.run(...m);
    });
    tx();
  }

  const expCatCount = (database.prepare('SELECT COUNT(*) as c FROM expense_categories').get() as { c: number }).c;
  if (expCatCount === 0) {
    const insertCat = database.prepare(`
      INSERT INTO expense_categories (name, is_fixed_asset, default_coa_id, is_active)
      VALUES (?, ?, ?, 1)
    `);
    const cats: Array<[string, number, string]> = [
      ['Biaya Bandwidth ISP', 0, '5101'],
      ['Biaya Internet Upstream', 0, '5101'],
      ['Gaji Karyawan', 0, '5102'],
      ['Listrik', 0, '5103'],
      ['Sewa Tempat', 0, '5104'],
      ['Pembelian Perangkat Jaringan', 1, '1201'],
      ['Pembelian Kabel dan Material', 0, '1120'],
      ['Maintenance Jaringan', 0, '5105'],
      ['Transportasi', 0, '5104'],
      ['Biaya Administrasi Bank', 0, '5109'],
      ['Biaya Payment Gateway', 0, '5106'],
      ['Pajak', 0, '5109'],
      ['Biaya VPS dan Domain', 0, '5104'],
      ['Biaya Operasional Lainnya', 0, '5109'],
      ['Fee Izin Kelompok Pelanggan', 0, '5110'],
    ];
    const tx = database.transaction(() => {
      for (const [name, isAsset, code] of cats) {
        insertCat.run(name, isAsset, getCoaId(code));
      }
    });
    tx();
  }

  const feeGroupCatRow = database
    .prepare(`SELECT id FROM expense_categories WHERE name = 'Fee Izin Kelompok Pelanggan'`)
    .get() as { id: number } | undefined;
  if (!feeGroupCatRow) {
    database
      .prepare(
        `INSERT INTO expense_categories (name, is_fixed_asset, default_coa_id, is_active)
         VALUES ('Fee Izin Kelompok Pelanggan', 0, ?, 1)`,
      )
      .run(getCoaId('5110'));
  }

  const defaultSettings: Array<[string, string, number]> = [
    ['tripay_env', 'production', 0],
    ['tripay_polling_enabled', 'false', 0],
    ['tripay_polling_minutes', '10', 0],
    ['tripay_default_period_days', '30', 0],
    ['ai_enabled', 'true', 0],
    ['ai_provider', 'GEMINI', 0],
    ['ai_model', 'gemini-4-hydrogen', 0],
    ['ai_max_tokens_per_run', '2000', 0],
    ['telegram_enabled', 'false', 0],
    ['telegram_allowed_chat_ids', '', 0],
    ['telegram_income_topic_id', '', 0],
    ['telegram_expense_topic_id', '', 0],
    ['telegram_topic_strict', 'true', 0],
    ['auto_backup_enabled', 'true', 0],
    ['auto_backup_interval_hours', '24', 0],
    ['auto_backup_retention_days', '14', 0],
    ['auto_backup_keep_min_count', '3', 0],
    ['auto_backup_last_run_at', '', 0],
    ['auto_overdue_sync_enabled', 'true', 0],
    ['auto_overdue_sync_interval_minutes', '60', 0],
    ['auto_overdue_last_run_at', '', 0],
    ['auto_overdue_last_updated_count', '0', 0],
    ['company_name', 'Perwira Media ISP', 0],
    [
      'appearance_config',
      JSON.stringify({
        app_name: 'Joyonet Ledger',
        company_name: 'Perwira Media ISP',
        app_tagline: 'Sistem Keuangan & Akuntansi ISP',
        company_address: '',
        company_phone: '',
        receipt_footer: 'Terima kasih atas pembayaran tepat waktu.',
        dashboard_title: 'Ringkasan Keuangan & Operasional ISP',
        dashboard_subtitle: 'Data terhubung langsung ke jurnal double-entry & transaksi terverifikasi',
        sidebar_theme: 'slate',
        accent_color: 'blue',
        header_theme: 'sky',
        table_density: 'comfortable',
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
      }),
      0,
    ],
  ];
  const insertSetting = database.prepare(`
    INSERT OR IGNORE INTO app_settings (key, value_plain, is_secret) VALUES (?, ?, ?)
  `);
  for (const s of defaultSettings) {
    insertSetting.run(...s);
  }
}

function migrateBrandNameToJoyonetLedger(database: Database.Database) {
  const doneRow = database
    .prepare(`SELECT value_plain FROM app_settings WHERE key = 'migration_brand_joyonet_ledger_v1'`)
    .get() as { value_plain: string } | undefined;
  if (doneRow?.value_plain === 'done') return;

  try {
    const row = database
      .prepare(`SELECT value_plain FROM app_settings WHERE key = 'appearance_config'`)
      .get() as { value_plain: string } | undefined;
    if (row?.value_plain) {
      const parsed = JSON.parse(row.value_plain);
      if (parsed && typeof parsed === 'object' && (!parsed.app_name || parsed.app_name === 'Perwira Ledger')) {
        parsed.app_name = 'Joyonet Ledger';
        database
          .prepare(`UPDATE app_settings SET value_plain = ?, updated_at = datetime('now') WHERE key = 'appearance_config'`)
          .run(JSON.stringify(parsed));
      }
    }
    database
      .prepare(
        `INSERT INTO app_settings (key, value_plain, is_secret) VALUES ('migration_brand_joyonet_ledger_v1', 'done', 0)
         ON CONFLICT(key) DO UPDATE SET value_plain = 'done', updated_at = datetime('now')`,
      )
      .run();
  } catch {
    // ignore JSON parse issues
  }
}

function migrateDeferredInvoiceRevenue(database: Database.Database) {
  const doneRow = database
    .prepare(`SELECT value_plain FROM app_settings WHERE key = 'migration_deferred_invoice_rev_v1'`)
    .get() as { value_plain: string } | undefined;
  if (doneRow?.value_plain === 'done') return;

  database.transaction(() => {
    const existing2104 = database.prepare(`SELECT id FROM coa_accounts WHERE code = '2104'`).get() as
      | { id: number }
      | undefined;
    if (!existing2104) {
      database
        .prepare(
          `INSERT INTO coa_accounts (code, name, category, sub_category, normal_balance, opening_balance, is_active, is_system)
           VALUES ('2104', 'Pendapatan Diterima di Muka', 'KEWAJIBAN', 'Kewajiban Lancar', 'KREDIT', 0, 1, 1)`,
        )
        .run();
    }

    const coa4101 = database.prepare(`SELECT id FROM coa_accounts WHERE code = '4101'`).get() as
      | { id: number }
      | undefined;
    const coa2104 = database.prepare(`SELECT id FROM coa_accounts WHERE code = '2104'`).get() as
      | { id: number }
      | undefined;

    if (coa4101 && coa2104) {
      const legacyJournals = database
        .prepare(
          `SELECT DISTINCT j.id, j.reference_id, j.status, j.reversed_by_journal_id, j.journal_date
           FROM journals j
           JOIN journal_lines jl ON jl.journal_id = j.id
           WHERE j.reference_type IN ('INVOICE_ISSUE', 'INVOICE_IMPORT')
             AND jl.coa_id = ? AND jl.credit > 0`,
        )
        .all(coa4101.id) as Array<{
        id: number;
        reference_id: number | null;
        status: string;
        reversed_by_journal_id: number | null;
        journal_date: string;
      }>;

      const updateLineCoa = database.prepare(
        `UPDATE journal_lines SET coa_id = ? WHERE journal_id = ? AND coa_id = ?`,
      );

      for (const j of legacyJournals) {
        updateLineCoa.run(coa2104.id, j.id, coa4101.id);
        if (j.reversed_by_journal_id) {
          updateLineCoa.run(coa2104.id, j.reversed_by_journal_id, coa4101.id);
        }

        if (j.status !== 'REVERSED' && j.reference_id) {
          const inv = database
            .prepare(`SELECT id, invoice_number, paid_amount, issue_date FROM invoices WHERE id = ?`)
            .get(j.reference_id) as
            | { id: number; invoice_number: string; paid_amount: number; issue_date: string }
            | undefined;

          if (inv && inv.paid_amount > 0.01) {
            // Determine payment date from Tripay or Manual journal if available
            const tripayRow = database
              .prepare(
                `SELECT substr(COALESCE(NULLIF(paid_time, ''), created_time), 1, 10) as dt
                 FROM tripay_transactions WHERE matched_invoice_id = ? AND status = 'PAID' ORDER BY id DESC LIMIT 1`,
              )
              .get(inv.id) as { dt: string } | undefined;
            const manualRow = database
              .prepare(
                `SELECT payment_date as dt FROM manual_payments
                 WHERE verification_status = 'TERVERIFIKASI' AND (invoice_id = ? OR invoice_ids_json LIKE ?)
                 ORDER BY id DESC LIMIT 1`,
              )
              .get(inv.id, `%${inv.id}%`) as { dt: string } | undefined;
            const recDate =
              tripayRow?.dt ||
              manualRow?.dt ||
              inv.issue_date ||
              new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
            const ym = recDate.slice(0, 7).replace('-', '');
            const jNum = `REC-${ym}-${inv.id}-${Date.now().toString().slice(-4)}`;
            const amt = Math.round(inv.paid_amount * 100) / 100;

            const jInfo = database
              .prepare(
                `INSERT INTO journals (journal_number, journal_date, reference_type, reference_id, reference_code, description, status, total_debit, total_credit)
                 VALUES (?, ?, 'REVENUE_RECOGNITION', ?, ?, ?, 'POSTED', ?, ?)`,
              )
              .run(
                jNum,
                recDate,
                inv.id,
                inv.invoice_number,
                `Penyesuaian pengakuan pendapatan lunas ${inv.invoice_number}`,
                amt,
                amt,
              );
            const recJId = Number(jInfo.lastInsertRowid);
            const insLine = database.prepare(
              `INSERT INTO journal_lines (journal_id, coa_id, debit, credit, description) VALUES (?, ?, ?, ?, ?)`,
            );
            insLine.run(
              recJId,
              coa2104.id,
              amt,
              0,
              `Reklasifikasi pendapatan ditangguhkan ${inv.invoice_number}`,
            );
            insLine.run(recJId, coa4101.id, 0, amt, `Pendapatan internet diterima ${inv.invoice_number}`);
          }
        }
      }
    }

    database
      .prepare(
        `INSERT OR REPLACE INTO app_settings (key, value_plain, is_secret, updated_at) VALUES ('migration_deferred_invoice_rev_v1', 'done', 0, datetime('now'))`,
      )
      .run();
  })();
}

let dbInstance: Database.Database | null = null;

export function getDb(): Database.Database {
  if (!dbInstance) {
    ensureDataDirs();
    dbInstance = new Database(DB_PATH);
    dbInstance.pragma('journal_mode = WAL');
    dbInstance.pragma('synchronous = NORMAL');
    dbInstance.pragma('busy_timeout = 5000');
    initializeSchema(dbInstance);
  }
  return dbInstance;
}

export function createDatabaseBackup(backupType: 'AUTO' | 'MANUAL', userId: number | null = null) {
  ensureDataDirs();
  const database = getDb();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `perwira-backup-${stamp}.db`;
  const targetPath = path.join(BACKUP_DIR, filename);

  // Safe atomic SQLite backup using VACUUM INTO
  const escaped = targetPath.replace(/'/g, "''");
  database.exec(`VACUUM INTO '${escaped}'`);

  const stats = fs.statSync(targetPath);
  const info = database
    .prepare(`INSERT INTO backups (filename, size_bytes, backup_type, created_by) VALUES (?, ?, ?, ?)`)
    .run(filename, stats.size, backupType, userId);

  return {
    id: Number(info.lastInsertRowid),
    filename,
    size_bytes: stats.size,
    backup_type: backupType,
    path: targetPath,
  };
}

export function getBackupFilePath(filename: string): string | null {
  ensureDataDirs();
  const safeName = path.basename(filename);
  const resolved = path.resolve(BACKUP_DIR, safeName);
  if (!resolved.startsWith(BACKUP_DIR + path.sep)) return null;
  if (!fs.existsSync(resolved)) return null;
  return resolved;
}

export function pruneExpiredAutoBackups(
  explicitRetentionDays?: number,
  explicitKeepMinCount?: number,
): { deletedCount: number; deletedFiles: string[]; retentionDays: number; keepMinCount: number } {
  ensureDataDirs();
  const database = getDb();

  let retentionDays = explicitRetentionDays;
  if (retentionDays === undefined) {
    const row = database
      .prepare(`SELECT value_plain FROM app_settings WHERE key = 'auto_backup_retention_days'`)
      .get() as { value_plain: string } | undefined;
    const parsed = Number(row?.value_plain ?? 14);
    retentionDays = Number.isFinite(parsed) ? Math.max(0, Math.min(365, Math.round(parsed))) : 14;
  } else {
    retentionDays = Math.max(0, Math.min(365, Math.round(retentionDays)));
  }

  let keepMinCount = explicitKeepMinCount;
  if (keepMinCount === undefined) {
    const row = database
      .prepare(`SELECT value_plain FROM app_settings WHERE key = 'auto_backup_keep_min_count'`)
      .get() as { value_plain: string } | undefined;
    const parsed = Number(row?.value_plain ?? 3);
    keepMinCount = Number.isFinite(parsed) ? Math.max(1, Math.min(30, Math.round(parsed))) : 3;
  } else {
    keepMinCount = Math.max(1, Math.min(30, Math.round(keepMinCount)));
  }

  if (retentionDays <= 0) {
    return { deletedCount: 0, deletedFiles: [], retentionDays, keepMinCount };
  }

  const autoRows = database
    .prepare(
      `SELECT id, filename, created_at
       FROM backups
       WHERE backup_type = 'AUTO'
       ORDER BY id DESC`,
    )
    .all() as Array<{ id: number; filename: string; created_at: string }>;

  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const deletedFiles: string[] = [];

  for (let i = 0; i < autoRows.length; i += 1) {
    // Never delete the newest keepMinCount AUTO snapshots
    if (i < keepMinCount) continue;
    const row = autoRows[i];
    const rawTime = String(row.created_at || '').trim();
    const isoTime = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(rawTime)
      ? `${rawTime.replace(' ', 'T')}Z`
      : rawTime;
    const createdMs = Date.parse(isoTime);
    if (!Number.isFinite(createdMs) || createdMs >= cutoffMs) continue;

    const safePath = getBackupFilePath(row.filename);
    if (safePath && fs.existsSync(safePath)) {
      try {
        fs.unlinkSync(safePath);
      } catch {
        // ignore disk unlink error if file already missing
      }
    }
    database.prepare(`DELETE FROM backups WHERE id = ?`).run(row.id);
    deletedFiles.push(row.filename);
  }

  return {
    deletedCount: deletedFiles.length,
    deletedFiles,
    retentionDays,
    keepMinCount,
  };
}

export function restoreDatabaseFromBuffer(buffer: Buffer, userId: number | null = null) {
  ensureDataDirs();
  let dbBuffer = buffer;
  if (dbBuffer && dbBuffer.length >= 2 && dbBuffer[0] === 0x1f && dbBuffer[1] === 0x8b) {
    try {
      dbBuffer = zlib.gunzipSync(dbBuffer, { maxOutputLength: 50 * 1024 * 1024 });
    } catch {
      throw new Error('File backup .gz rusak atau melebihi batas ukuran 50 MB.');
    }
  }
  if (!dbBuffer || dbBuffer.length < 100 || dbBuffer.subarray(0, 16).toString('utf8') !== 'SQLite format 3\0') {
    throw new Error('File bukan database SQLite (.db / .db.gz) yang valid.');
  }

  const tempPath = path.join(DATA_DIR, `restore-verify-${Date.now()}.db`);
  fs.writeFileSync(tempPath, dbBuffer);

  try {
    const checkDb = new Database(tempPath, { readonly: true });
    try {
      const integrity = checkDb.pragma('integrity_check', { simple: true });
      if (integrity !== 'ok') {
        throw new Error('Integritas file backup database tidak lolos pemeriksaan.');
      }
      const tables = (
        checkDb
          .prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`)
          .all() as Array<{ name: string }>
      ).map((r) => r.name);
      for (const reqTable of ['users', 'coa_accounts', 'invoices', 'journals']) {
        if (!tables.includes(reqTable)) {
          throw new Error(`File database tidak memiliki tabel wajib (${reqTable}).`);
        }
      }
    } finally {
      checkDb.close();
    }

    // Safety pre-restore backup
    const safetyBackup = createDatabaseBackup('AUTO', userId);

    if (dbInstance) {
      dbInstance.close();
      dbInstance = null;
    }

    for (const suffix of ['-wal', '-shm']) {
      const auxPath = DB_PATH + suffix;
      if (fs.existsSync(auxPath)) fs.unlinkSync(auxPath);
    }

    fs.copyFileSync(tempPath, DB_PATH);
    fs.unlinkSync(tempPath);

    // Re-open and run any missing schema migrations
    const reopened = getDb();
    return { db: reopened, safetyBackup: safetyBackup.filename };
  } catch (err) {
    if (fs.existsSync(tempPath)) {
      try {
        fs.unlinkSync(tempPath);
      } catch {
        // ignore cleanup error
      }
    }
    throw err;
  }
}
