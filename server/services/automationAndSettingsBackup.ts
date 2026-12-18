import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import zlib from 'zlib';
import type Database from 'better-sqlite3';
import { logAudit } from '../auth.ts';
import { createDatabaseBackup, getBackupFilePath, getDb, pruneExpiredAutoBackups } from '../db.ts';
import { getJakartaTodayYmd } from './accounting.ts';
import { getAiConfig, saveAiConfig } from './ai.ts';
import {
  getAppearanceConfig,
  sanitizeAppearanceConfig,
  type AppearanceConfigServer,
} from './appearanceConfig.ts';
import {
  getTelegramConfig,
  restartTelegramBotPolling,
  saveTelegramConfig,
  sendTelegramBackupDocument,
} from './telegramBot.ts';
import { getTripayConfig, rescheduleTripayPolling, saveTripayConfig } from './tripay.ts';

const gzipAsync = promisify(zlib.gzip);

let automationTimer: ReturnType<typeof setInterval> | null = null;
let automationBootTimeout: ReturnType<typeof setTimeout> | null = null;
let schedulerTickInFlight = false;

export const SETTINGS_BACKUP_FORMAT = 'joyonet-settings-backup-v1';
const SETTINGS_SNAPSHOTS_KEY = 'settings_snapshots_v1';
const MAX_SETTINGS_SNAPSHOTS = 10;

export interface SettingsSnapshotEntry {
  id: string;
  label: string;
  snapshot_type: 'MANUAL' | 'PRE_RESTORE';
  created_at: string;
  created_by: string;
  bundle: SettingsBackupBundle;
}

export interface AutomationBackupConfig {
  enabled: boolean;
  intervalHours: number;
  retentionDays: number;
  keepMinCount: number;
  lastRunAt: string;
  nextDueAt: string | null;
}

export interface AutomationOverdueConfig {
  enabled: boolean;
  intervalMinutes: number;
  lastRunAt: string;
  lastUpdatedCount: number;
}

export interface TelegramBackupConfig {
  enabled: boolean;
  chatId: string;
  topicId: string;
  lastSentAt: string;
  lastError: string;
}

export interface SettingsBackupBundle {
  format: typeof SETTINGS_BACKUP_FORMAT;
  exported_at: string;
  exported_by: string;
  sections: {
    appearance_config: AppearanceConfigServer;
    automation: {
      auto_backup_enabled: boolean;
      auto_backup_interval_hours: number;
      auto_backup_retention_days: number;
      auto_backup_keep_min_count: number;
      auto_overdue_sync_enabled: boolean;
      auto_overdue_sync_interval_minutes: number;
      tripay_env: 'production' | 'sandbox';
      tripay_polling_enabled: boolean;
      tripay_polling_minutes: number;
      tripay_polling_scope: 'TODAY' | 'LAST_2_DAYS' | 'FROM_START_DATE';
      tripay_default_period_days: number;
      tripay_sync_start_date: string;
      tripay_sync_end_date: string;
      ai_enabled: boolean;
      ai_provider: 'GEMINI' | 'OPENAI';
      ai_model: string;
      ai_max_tokens_per_run: number;
      telegram_enabled: boolean;
      telegram_allowed_chat_ids: string;
      telegram_income_topic_id: string;
      telegram_expense_topic_id: string;
      telegram_topic_strict: boolean;
      telegram_backup_enabled?: boolean;
      telegram_backup_chat_id?: string;
      telegram_backup_topic_id?: string;
    };
    accounting_opening_cutoff_date: string;
  };
}

function getPlainSetting(db: Database.Database, key: string): string {
  const row = db.prepare(`SELECT value_plain FROM app_settings WHERE key = ?`).get(key) as
    | { value_plain: string | null }
    | undefined;
  return String(row?.value_plain ?? '').trim();
}

function upsertPlainSetting(db: Database.Database, key: string, value: string, actorId: number | null = null) {
  db.prepare(
    `INSERT INTO app_settings (key, value_plain, is_secret, updated_by, updated_at)
     VALUES (?, ?, 0, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value_plain = excluded.value_plain, updated_by = excluded.updated_by, updated_at = datetime('now')`,
  ).run(key, value, actorId);
}

function parseTimestampMs(raw: unknown): number {
  const s = String(raw || '').trim();
  if (!s) return 0;
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s) ? `${s.replace(' ', 'T')}Z` : s;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : 0;
}

let lastPassiveOverdueSyncMs = 0;

export function syncOverdueInvoices(db: Database.Database = getDb(), force = false): number {
  const now = Date.now();
  if (!force && now - lastPassiveOverdueSyncMs < 180_000) {
    return 0;
  }
  lastPassiveOverdueSyncMs = now;
  const todayWib = getJakartaTodayYmd();
  const info = db
    .prepare(
      `UPDATE invoices
       SET status = 'Terlambat', updated_at = datetime('now')
       WHERE status IN ('Belum dibayar', 'Menunggu pembayaran')
         AND remaining_amount > 0.01
         AND length(TRIM(due_date)) >= 10
         AND substr(due_date, 1, 10) < ?`,
    )
    .run(todayWib);
  return info.changes;
}

export function readBackupAutomationConfig(db: Database.Database = getDb()): AutomationBackupConfig {
  const enabled = getPlainSetting(db, 'auto_backup_enabled') !== 'false';
  const rawHours = Number(getPlainSetting(db, 'auto_backup_interval_hours') || 24);
  const intervalHours = Number.isFinite(rawHours) ? Math.max(1, Math.min(168, Math.round(rawHours))) : 24;
  const rawRet = getPlainSetting(db, 'auto_backup_retention_days');
  const parsedRet = rawRet === '' ? 14 : Number(rawRet);
  const retentionDays = Number.isFinite(parsedRet) ? Math.max(0, Math.min(365, Math.round(parsedRet))) : 14;
  const rawKeep = Number(getPlainSetting(db, 'auto_backup_keep_min_count') || 3);
  const keepMinCount = Number.isFinite(rawKeep) ? Math.max(1, Math.min(30, Math.round(rawKeep))) : 3;

  let lastRunAt = getPlainSetting(db, 'auto_backup_last_run_at');
  if (!lastRunAt) {
    const latestAuto = db
      .prepare(`SELECT created_at FROM backups WHERE backup_type = 'AUTO' ORDER BY id DESC LIMIT 1`)
      .get() as { created_at?: string } | undefined;
    if (latestAuto?.created_at) {
      const ms = parseTimestampMs(latestAuto.created_at);
      if (ms > 0) lastRunAt = new Date(ms).toISOString();
    }
  }

  let nextDueAt: string | null = null;
  if (enabled) {
    const lastMs = parseTimestampMs(lastRunAt);
    nextDueAt = lastMs > 0 ? new Date(lastMs + intervalHours * 3600_000).toISOString() : new Date().toISOString();
  }

  return {
    enabled,
    intervalHours,
    retentionDays,
    keepMinCount,
    lastRunAt,
    nextDueAt,
  };
}

export function readOverdueSyncConfig(db: Database.Database = getDb()): AutomationOverdueConfig {
  const enabled = getPlainSetting(db, 'auto_overdue_sync_enabled') !== 'false';
  const rawMin = Number(getPlainSetting(db, 'auto_overdue_sync_interval_minutes') || 60);
  const intervalMinutes = Number.isFinite(rawMin) ? Math.max(15, Math.min(1440, Math.round(rawMin))) : 60;
  const lastRunAt = getPlainSetting(db, 'auto_overdue_last_run_at');
  const lastUpdatedCount = Math.max(0, Number(getPlainSetting(db, 'auto_overdue_last_updated_count') || 0) || 0);
  return {
    enabled,
    intervalMinutes,
    lastRunAt,
    lastUpdatedCount,
  };
}

export function readTelegramBackupConfig(db: Database.Database = getDb()): TelegramBackupConfig {
  return {
    enabled: getPlainSetting(db, 'telegram_backup_enabled') === 'true',
    chatId: getPlainSetting(db, 'telegram_backup_chat_id'),
    topicId: getPlainSetting(db, 'telegram_backup_topic_id'),
    lastSentAt: getPlainSetting(db, 'telegram_backup_last_sent_at'),
    lastError: getPlainSetting(db, 'telegram_backup_last_error'),
  };
}

function escapeHtmlBasic(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export async function compressAndSendBackupToTelegram(params: {
  filename: string;
  sizeBytes: number;
  backupType: 'AUTO' | 'MANUAL';
  chatIdOverride?: string;
  threadIdOverride?: string;
}) {
  const db = getDb();
  const filePath = getBackupFilePath(params.filename);
  if (!filePath) {
    const errMsg = `File snapshot ${params.filename} tidak ditemukan di server.`;
    upsertPlainSetting(db, 'telegram_backup_last_error', errMsg, null);
    throw new Error(errMsg);
  }

  try {
    const rawBuf = await fs.promises.readFile(filePath);
    const gzBuffer = (await gzipAsync(rawBuf, { level: 9 })) as Buffer;
    const gzFilename = `${params.filename}.gz`;
    const rawKb = Math.max(1, Math.round(params.sizeBytes / 1024));
    const gzKb = Math.max(1, Math.round(gzBuffer.length / 1024));
    const wibTime = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date());

    const caption = [
      `<b>Backup All Database Joyonet Ledger</b>`,
      `• Tipe: <b>${params.backupType === 'AUTO' ? 'Otomatis Terjadwal' : 'Manual'}</b>`,
      `• File: <code>${escapeHtmlBasic(gzFilename)}</code>`,
      `• Ukuran: <b>${gzKb.toLocaleString('id-ID')} KB</b> (asli ${rawKb.toLocaleString('id-ID')} KB)`,
      `• Waktu: ${escapeHtmlBasic(wibTime)} WIB`,
    ].join('\n');

    const sent = await sendTelegramBackupDocument({
      filename: gzFilename,
      gzBuffer,
      caption,
      chatIdOverride: params.chatIdOverride,
      threadIdOverride: params.threadIdOverride,
    });

    const sentAt = new Date().toISOString();
    upsertPlainSetting(db, 'telegram_backup_last_sent_at', sentAt, null);
    upsertPlainSetting(db, 'telegram_backup_last_error', '', null);

    return {
      filename: gzFilename,
      rawBytes: params.sizeBytes,
      compressedBytes: sent.compressedBytes,
      chatId: sent.chatId,
      topicId: sent.threadId,
      lastSentAt: sentAt,
    };
  } catch (err: any) {
    const msg = String(err?.message || 'Gagal mengirim backup ke Telegram').slice(0, 500);
    upsertPlainSetting(db, 'telegram_backup_last_error', msg, null);
    throw err;
  }
}

export async function sendBackupNowToTelegram(
  actorId: number,
  actorUsername: string,
  overrides?: { chatId?: string; topicId?: string },
) {
  const db = getDb();
  const created = createDatabaseBackup('MANUAL', actorId);
  const result = await compressAndSendBackupToTelegram({
    filename: created.filename,
    sizeBytes: created.size_bytes,
    backupType: 'MANUAL',
    chatIdOverride: overrides?.chatId !== undefined ? String(overrides.chatId).trim() : undefined,
    threadIdOverride: overrides?.topicId !== undefined ? String(overrides.topicId).trim() : undefined,
  });

  logAudit(db, {
    userId: actorId,
    username: actorUsername,
    action: 'SEND_TELEGRAM_BACKUP',
    entityType: 'backups',
    entityId: created.filename,
    summary: `Mengirim backup terkompresi ${result.filename} (${Math.max(1, Math.round(result.compressedBytes / 1024))} KB) ke Telegram chat ${result.chatId}`,
  });

  return { ok: true, ...result };
}

export function runAutoBackupCycleIfDue(force = false): {
  ran: boolean;
  backupFilename?: string;
  prunedCount: number;
  telegramQueued?: boolean;
} {
  const db = getDb();
  const cfg = readBackupAutomationConfig(db);
  if (!force && !cfg.enabled) {
    return { ran: false, prunedCount: 0 };
  }

  const lastMs = parseTimestampMs(cfg.lastRunAt);
  const intervalMs = cfg.intervalHours * 3600_000;
  if (!force && lastMs > 0 && Date.now() - lastMs < intervalMs) {
    return { ran: false, prunedCount: 0 };
  }

  const created = createDatabaseBackup('AUTO', null);
  upsertPlainSetting(db, 'auto_backup_last_run_at', new Date().toISOString(), null);
  const pruned = pruneExpiredAutoBackups(cfg.retentionDays, cfg.keepMinCount);

  const tgBackup = readTelegramBackupConfig(db);
  if (tgBackup.enabled) {
    void compressAndSendBackupToTelegram({
      filename: created.filename,
      sizeBytes: created.size_bytes,
      backupType: 'AUTO',
    }).catch((err) => {
      console.error('Auto-backup Telegram upload failed:', err?.message || err);
    });
  }

  return {
    ran: true,
    backupFilename: created.filename,
    prunedCount: pruned.deletedCount,
    telegramQueued: tgBackup.enabled,
  };
}

export function runOverdueSyncCycleIfDue(force = false, actorId: number | null = null, actorUsername?: string): {
  ran: boolean;
  updatedCount: number;
} {
  const db = getDb();
  const cfg = readOverdueSyncConfig(db);
  if (!force && !cfg.enabled) {
    return { ran: false, updatedCount: 0 };
  }
  const lastMs = parseTimestampMs(cfg.lastRunAt);
  const intervalMs = cfg.intervalMinutes * 60_000;
  if (!force && lastMs > 0 && Date.now() - lastMs < intervalMs) {
    return { ran: false, updatedCount: 0 };
  }

  const updatedCount = syncOverdueInvoices(db, true);
  upsertPlainSetting(db, 'auto_overdue_last_run_at', new Date().toISOString(), actorId);
  upsertPlainSetting(db, 'auto_overdue_last_updated_count', String(updatedCount), actorId);

  if (force && actorId && actorUsername) {
    logAudit(db, {
      userId: actorId,
      username: actorUsername,
      action: 'RUN_OVERDUE_SYNC',
      entityType: 'invoices',
      summary: `Sinkronisasi manual tagihan terlambat: ${updatedCount} tagihan diperbarui.`,
    });
  }

  return { ran: true, updatedCount };
}

export function runAutoBackupNow(actorId: number | null, actorUsername?: string) {
  const db = getDb();
  const res = runAutoBackupCycleIfDue(true);
  if (actorId && actorUsername) {
    logAudit(db, {
      userId: actorId,
      username: actorUsername,
      action: 'RUN_AUTO_BACKUP_NOW',
      entityType: 'backups',
      summary: `Menjalankan backup otomatis & pembersihan retensi secara manual (${res.backupFilename || '-'}, dihapus ${res.prunedCount} AUTO lama)`,
    });
  }
  return res;
}

function schedulerTick() {
  if (schedulerTickInFlight) return;
  schedulerTickInFlight = true;
  try {
    runAutoBackupCycleIfDue(false);
    runOverdueSyncCycleIfDue(false);
  } catch (err) {
    console.error('Automation scheduler tick error:', err);
  } finally {
    schedulerTickInFlight = false;
  }
}

export function rescheduleAutomationSchedulers() {
  if (automationTimer) {
    clearInterval(automationTimer);
    automationTimer = null;
  }
  if (automationBootTimeout) {
    clearTimeout(automationBootTimeout);
    automationBootTimeout = null;
  }

  automationBootTimeout = setTimeout(() => {
    schedulerTick();
  }, 6000);

  // Check every 60s against persisted timestamps in SQLite
  automationTimer = setInterval(() => {
    schedulerTick();
  }, 60_000);
}

export function stopAutomationSchedulers() {
  if (automationTimer) {
    clearInterval(automationTimer);
    automationTimer = null;
  }
  if (automationBootTimeout) {
    clearTimeout(automationBootTimeout);
    automationBootTimeout = null;
  }
}

export function getAutomationOverview() {
  const db = getDb();
  const autoBackup = readBackupAutomationConfig(db);
  const overdueSync = readOverdueSyncConfig(db);
  const tripay = getTripayConfig();
  const telegram = getTelegramConfig();
  const ai = getAiConfig();
  const appearance = getAppearanceConfig(db);

  const backupCounts = db
    .prepare(
      `SELECT
         SUM(CASE WHEN backup_type = 'AUTO' THEN 1 ELSE 0 END) AS auto_count,
         SUM(CASE WHEN backup_type = 'MANUAL' THEN 1 ELSE 0 END) AS manual_count,
         COALESCE(SUM(size_bytes), 0) AS total_bytes
       FROM backups`,
    )
    .get() as { auto_count: number | null; manual_count: number | null; total_bytes: number | null } | undefined;

  const countOf = (tableName: string): number => {
    try {
      const row = db.prepare(`SELECT COUNT(*) AS cnt FROM ${tableName}`).get() as { cnt: number } | undefined;
      return Number(row?.cnt || 0);
    } catch {
      return 0;
    }
  };

  let dbFileSizeBytes = 0;
  try {
    const dbPath = path.resolve(process.cwd(), 'data', 'perwira_finance.db');
    if (fs.existsSync(dbPath)) {
      dbFileSizeBytes = fs.statSync(dbPath).size;
    }
  } catch {
    dbFileSizeBytes = 0;
  }

  return {
    autoBackup: {
      ...autoBackup,
      autoCount: Number(backupCounts?.auto_count || 0),
      manualCount: Number(backupCounts?.manual_count || 0),
      totalSizeBytes: Number(backupCounts?.total_bytes || 0),
    },
    databaseSummary: {
      dbFileSizeBytes,
      tables: {
        customers: countOf('customers'),
        customerGroups: countOf('customer_groups'),
        invoices: countOf('invoices'),
        tripayTransactions: countOf('tripay_transactions'),
        manualPayments: countOf('manual_payments'),
        expenses: countOf('expenses'),
        journals: countOf('journals'),
        coaAccounts: countOf('coa_accounts'),
        users: countOf('users'),
        auditLogs: countOf('audit_logs'),
        appSettings: countOf('app_settings'),
      },
    },
    overdueSync,
    tripayPolling: {
      enabled: tripay.pollingEnabled,
      intervalMinutes: tripay.pollingMinutes,
      scope: tripay.pollingScope,
      env: tripay.env,
      hasApiKey: tripay.hasApiKey,
    },
    telegramBot: {
      enabled: telegram.enabled,
      pollingRunning: telegram.pollingRunning,
      botUsername: telegram.botUsername,
      hasToken: telegram.hasToken,
      lastPollSuccessAt: telegram.lastPollSuccessAt,
      lastPollError: telegram.lastPollError,
    },
    telegramBackup: readTelegramBackupConfig(db),
    aiAssistant: {
      enabled: ai.enabled,
      provider: ai.provider,
      model: ai.model,
      maxTokens: ai.maxTokens,
      geminiConfigured: ai.geminiConfigured,
      hasOpenaiKey: ai.hasOpenaiKey,
    },
    sessionTimeoutMinutes: Number(appearance.feature_prefs?.auto_logout_minutes ?? 30),
  };
}

export function updateAutomationSettings(
  input: {
    autoBackupEnabled?: boolean;
    autoBackupIntervalHours?: number;
    autoBackupRetentionDays?: number;
    autoBackupKeepMinCount?: number;
    autoOverdueSyncEnabled?: boolean;
    autoOverdueSyncIntervalMinutes?: number;
    tripayPollingEnabled?: boolean;
    tripayPollingMinutes?: number;
    telegramEnabled?: boolean;
    telegramBackupEnabled?: boolean;
    telegramBackupChatId?: string;
    telegramBackupTopicId?: string;
    aiEnabled?: boolean;
    sessionTimeoutMinutes?: number;
    pruneNow?: boolean;
  },
  actorId: number,
  actorUsername: string,
) {
  const db = getDb();

  if (input.autoBackupIntervalHours !== undefined) {
    const h = Number(input.autoBackupIntervalHours);
    if (!Number.isFinite(h) || h < 1 || h > 168) {
      throw new Error('Interval auto backup harus antara 1 hingga 168 jam.');
    }
  }
  if (input.autoBackupRetentionDays !== undefined) {
    const r = Number(input.autoBackupRetentionDays);
    if (!Number.isFinite(r) || r < 0 || r > 365) {
      throw new Error('Retensi auto backup harus antara 0 (jangan hapus) hingga 365 hari.');
    }
  }
  if (input.autoBackupKeepMinCount !== undefined) {
    const k = Number(input.autoBackupKeepMinCount);
    if (!Number.isFinite(k) || k < 1 || k > 30) {
      throw new Error('Minimal snapshot AUTO yang dijaga harus antara 1 hingga 30 file.');
    }
  }
  if (input.autoOverdueSyncIntervalMinutes !== undefined) {
    const m = Number(input.autoOverdueSyncIntervalMinutes);
    if (!Number.isFinite(m) || m < 15 || m > 1440) {
      throw new Error('Interval sinkronisasi tagihan terlambat harus antara 15 hingga 1440 menit.');
    }
  }
  if (input.tripayPollingMinutes !== undefined) {
    const tm = Number(input.tripayPollingMinutes);
    if (!Number.isFinite(tm) || tm < 1 || tm > 10080) {
      throw new Error('Interval auto polling Tripay harus antara 1 hingga 10080 menit.');
    }
  }
  if (input.sessionTimeoutMinutes !== undefined) {
    const st = Number(input.sessionTimeoutMinutes);
    if (!Number.isFinite(st) || st < 0 || st > 1440) {
      throw new Error('Timeout sesi otomatis harus antara 0 (nonaktif) hingga 1440 menit.');
    }
  }
  if (input.telegramBackupChatId !== undefined) {
    const cleanChat = String(input.telegramBackupChatId || '').trim();
    if (cleanChat && !/^-?\d+$/.test(cleanChat)) {
      throw new Error('Chat ID tujuan backup Telegram harus berupa angka (misal: 123456789 atau -1001234567890).');
    }
  }
  if (input.telegramBackupTopicId !== undefined) {
    const cleanTopic = String(input.telegramBackupTopicId || '').trim();
    if (cleanTopic && !/^\d+$/.test(cleanTopic)) {
      throw new Error('Topic Thread ID backup Telegram harus berupa angka positif.');
    }
  }

  db.transaction(() => {
    if (typeof input.autoBackupEnabled === 'boolean') {
      upsertPlainSetting(db, 'auto_backup_enabled', String(input.autoBackupEnabled), actorId);
    }
    if (input.autoBackupIntervalHours !== undefined) {
      upsertPlainSetting(db, 'auto_backup_interval_hours', String(Math.round(Number(input.autoBackupIntervalHours))), actorId);
    }
    if (input.autoBackupRetentionDays !== undefined) {
      upsertPlainSetting(db, 'auto_backup_retention_days', String(Math.round(Number(input.autoBackupRetentionDays))), actorId);
    }
    if (input.autoBackupKeepMinCount !== undefined) {
      upsertPlainSetting(db, 'auto_backup_keep_min_count', String(Math.round(Number(input.autoBackupKeepMinCount))), actorId);
    }
    if (typeof input.autoOverdueSyncEnabled === 'boolean') {
      upsertPlainSetting(db, 'auto_overdue_sync_enabled', String(input.autoOverdueSyncEnabled), actorId);
    }
    if (input.autoOverdueSyncIntervalMinutes !== undefined) {
      upsertPlainSetting(
        db,
        'auto_overdue_sync_interval_minutes',
        String(Math.round(Number(input.autoOverdueSyncIntervalMinutes))),
        actorId,
      );
    }
    if (typeof input.telegramBackupEnabled === 'boolean') {
      upsertPlainSetting(db, 'telegram_backup_enabled', input.telegramBackupEnabled ? 'true' : 'false', actorId);
    }
    if (input.telegramBackupChatId !== undefined) {
      upsertPlainSetting(db, 'telegram_backup_chat_id', String(input.telegramBackupChatId || '').trim(), actorId);
    }
    if (input.telegramBackupTopicId !== undefined) {
      upsertPlainSetting(db, 'telegram_backup_topic_id', String(input.telegramBackupTopicId || '').trim(), actorId);
    }
    if (input.sessionTimeoutMinutes !== undefined) {
      const currentAppearance = getAppearanceConfig(db);
      const nextAppearance = sanitizeAppearanceConfig(
        {
          feature_prefs: {
            ...currentAppearance.feature_prefs,
            auto_logout_minutes: Math.round(Number(input.sessionTimeoutMinutes)),
          },
        },
        currentAppearance,
      );
      upsertPlainSetting(db, 'appearance_config', JSON.stringify(nextAppearance), actorId);
    }
  })();

  if (typeof input.tripayPollingEnabled === 'boolean' || input.tripayPollingMinutes !== undefined) {
    saveTripayConfig(
      {
        pollingEnabled: input.tripayPollingEnabled,
        pollingMinutes: input.tripayPollingMinutes !== undefined ? Math.round(Number(input.tripayPollingMinutes)) : undefined,
      },
      actorId,
      actorUsername,
    );
  }

  if (typeof input.telegramEnabled === 'boolean') {
    saveTelegramConfig({ enabled: input.telegramEnabled }, actorId, actorUsername);
  }

  if (typeof input.aiEnabled === 'boolean') {
    saveAiConfig({ enabled: input.aiEnabled }, actorId, actorUsername);
  }

  let prunedResult: { deletedCount: number; deletedFiles: string[] } | null = null;
  if (input.pruneNow) {
    const pruned = pruneExpiredAutoBackups();
    prunedResult = { deletedCount: pruned.deletedCount, deletedFiles: pruned.deletedFiles };
  }

  logAudit(db, {
    userId: actorId,
    username: actorUsername,
    action: 'UPDATE_AUTOMATION_SETTINGS',
    entityType: 'app_settings',
    entityId: 'automation',
    summary: 'Memperbarui konfigurasi otomatisasi backup, tagihan terlambat, Tripay, Telegram, AI & sesi.',
  });

  rescheduleAutomationSchedulers();

  return {
    overview: getAutomationOverview(),
    pruned: prunedResult,
  };
}

export function buildSettingsBackupBundle(actorUsername = 'system'): SettingsBackupBundle {
  const db = getDb();
  const appearance = getAppearanceConfig(db);
  const backupCfg = readBackupAutomationConfig(db);
  const overdueCfg = readOverdueSyncConfig(db);
  const tripay = getTripayConfig();
  const telegram = getTelegramConfig();
  const telegramBackup = readTelegramBackupConfig(db);
  const ai = getAiConfig();
  const cutoffDate = getPlainSetting(db, 'accounting_opening_cutoff_date');

  // Strictly export non-secret configuration only (no API keys, bot tokens, passwords, or session secrets).
  return {
    format: SETTINGS_BACKUP_FORMAT,
    exported_at: new Date().toISOString(),
    exported_by: actorUsername,
    sections: {
      appearance_config: appearance,
      automation: {
        auto_backup_enabled: backupCfg.enabled,
        auto_backup_interval_hours: backupCfg.intervalHours,
        auto_backup_retention_days: backupCfg.retentionDays,
        auto_backup_keep_min_count: backupCfg.keepMinCount,
        auto_overdue_sync_enabled: overdueCfg.enabled,
        auto_overdue_sync_interval_minutes: overdueCfg.intervalMinutes,
        tripay_env: tripay.env === 'sandbox' ? 'sandbox' : 'production',
        tripay_polling_enabled: tripay.pollingEnabled,
        tripay_polling_minutes: tripay.pollingMinutes,
        tripay_polling_scope: tripay.pollingScope,
        tripay_default_period_days: tripay.periodDays,
        tripay_sync_start_date: tripay.syncStartDate,
        tripay_sync_end_date: tripay.syncEndDate,
        ai_enabled: ai.enabled,
        ai_provider: ai.provider,
        ai_model: ai.model,
        ai_max_tokens_per_run: ai.maxTokens,
        telegram_enabled: telegram.enabled,
        telegram_allowed_chat_ids: telegram.allowedChatIds.join(','),
        telegram_income_topic_id: telegram.incomeTopicId,
        telegram_expense_topic_id: telegram.expenseTopicId,
        telegram_topic_strict: telegram.topicStrict,
        telegram_backup_enabled: telegramBackup.enabled,
        telegram_backup_chat_id: telegramBackup.chatId,
        telegram_backup_topic_id: telegramBackup.topicId,
      },
      accounting_opening_cutoff_date: cutoffDate,
    },
  };
}

function readSnapshotsRaw(db: Database.Database = getDb()): SettingsSnapshotEntry[] {
  const raw = getPlainSetting(db, SETTINGS_SNAPSHOTS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeSnapshotsRaw(db: Database.Database, list: SettingsSnapshotEntry[], actorId: number | null) {
  upsertPlainSetting(db, SETTINGS_SNAPSHOTS_KEY, JSON.stringify(list.slice(0, MAX_SETTINGS_SNAPSHOTS)), actorId);
}

export function listSettingsSnapshots() {
  const db = getDb();
  return readSnapshotsRaw(db).map((s) => ({
    id: s.id,
    label: s.label,
    snapshot_type: s.snapshot_type,
    created_at: s.created_at,
    created_by: s.created_by,
    app_name: s.bundle?.sections?.appearance_config?.app_name || '',
    company_name: s.bundle?.sections?.appearance_config?.company_name || '',
  }));
}

export function createSettingsSnapshot(
  label: string,
  snapshotType: 'MANUAL' | 'PRE_RESTORE',
  actorId: number | null,
  actorUsername: string,
) {
  const db = getDb();
  const cleanLabel = String(label || '').trim().slice(0, 80) || 'Checkpoint Pengaturan';
  const entry: SettingsSnapshotEntry = {
    id: crypto.randomUUID(),
    label: cleanLabel,
    snapshot_type: snapshotType,
    created_at: new Date().toISOString(),
    created_by: actorUsername,
    bundle: buildSettingsBackupBundle(actorUsername),
  };

  const existing = readSnapshotsRaw(db);
  const next = [entry, ...existing].slice(0, MAX_SETTINGS_SNAPSHOTS);
  writeSnapshotsRaw(db, next, actorId);

  if (snapshotType === 'MANUAL' && actorId) {
    logAudit(db, {
      userId: actorId,
      username: actorUsername,
      action: 'CREATE_SETTINGS_SNAPSHOT',
      entityType: 'app_settings',
      entityId: entry.id,
      summary: `Membuat checkpoint pengaturan "${cleanLabel}"`,
    });
  }

  return entry;
}

export function deleteSettingsSnapshot(snapshotId: string, actorId: number, actorUsername: string) {
  const db = getDb();
  const existing = readSnapshotsRaw(db);
  const target = existing.find((s) => s.id === snapshotId);
  if (!target) {
    throw new Error('Checkpoint pengaturan tidak ditemukan.');
  }
  const filtered = existing.filter((s) => s.id !== snapshotId);
  writeSnapshotsRaw(db, filtered, actorId);
  logAudit(db, {
    userId: actorId,
    username: actorUsername,
    action: 'DELETE_SETTINGS_SNAPSHOT',
    entityType: 'app_settings',
    entityId: snapshotId,
    summary: `Menghapus checkpoint pengaturan "${target.label}"`,
  });
}

function validateAndExtractSections(rawPayload: unknown) {
  if (!rawPayload || typeof rawPayload !== 'object') {
    throw new Error('Format file backup pengaturan tidak valid.');
  }
  const payload = rawPayload as Record<string, any>;
  if (payload.format !== SETTINGS_BACKUP_FORMAT) {
    throw new Error('File bukan format backup pengaturan Joyonet Ledger yang valid (joyonet-settings-backup-v1).');
  }
  const sections = payload.sections;
  if (!sections || typeof sections !== 'object') {
    throw new Error('Struktur sections pada file backup pengaturan kosong atau rusak.');
  }
  return sections as Record<string, any>;
}

export function restoreSettingsBackupBundle(
  rawPayload: unknown,
  options: {
    restoreAppearance?: boolean;
    restoreAutomation?: boolean;
    restoreCutoff?: boolean;
    sourceLabel?: string;
  },
  actorId: number,
  actorUsername: string,
) {
  const db = getDb();
  const sections = validateAndExtractSections(rawPayload);

  const restoreAppearance = options.restoreAppearance !== false && Boolean(sections.appearance_config);
  const restoreAutomation = options.restoreAutomation !== false && Boolean(sections.automation);
  const restoreCutoff =
    options.restoreCutoff !== false && typeof sections.accounting_opening_cutoff_date === 'string';

  if (!restoreAppearance && !restoreAutomation && !restoreCutoff) {
    throw new Error('Tidak ada bagian pengaturan valid yang dipilih untuk dipulihkan.');
  }

  // Validate appearance before mutating anything
  let nextAppearance: AppearanceConfigServer | null = null;
  if (restoreAppearance) {
    nextAppearance = sanitizeAppearanceConfig(sections.appearance_config, getAppearanceConfig(db));
  }

  // Validate automation values strictly (allowlisted non-secret keys only)
  const autoSrc =
    restoreAutomation && sections.automation && typeof sections.automation === 'object'
      ? (sections.automation as Record<string, any>)
      : null;

  let cutoffToSave: string | null = null;
  if (restoreCutoff) {
    const rawCutoff = String(sections.accounting_opening_cutoff_date || '').trim();
    if (rawCutoff && !/^\d{4}-\d{2}-\d{2}$/.test(rawCutoff)) {
      throw new Error('Format tanggal cutoff akuntansi pada file backup tidak valid.');
    }
    cutoffToSave = rawCutoff;
  }

  // Save pre-restore rollback checkpoint automatically
  const preRestoreSnap = createSettingsSnapshot(
    `Sebelum Restore (${String(options.sourceLabel || 'File JSON').slice(0, 40)})`,
    'PRE_RESTORE',
    actorId,
    actorUsername,
  );

  const restoredSections: string[] = [];

  db.transaction(() => {
    if (nextAppearance) {
      upsertPlainSetting(db, 'appearance_config', JSON.stringify(nextAppearance), actorId);
      upsertPlainSetting(db, 'company_name', nextAppearance.company_name, actorId);
      restoredSections.push('Identitas, Tampilan & Preferensi Fitur');
    }

    if (autoSrc) {
      if (typeof autoSrc.auto_backup_enabled === 'boolean') {
        upsertPlainSetting(db, 'auto_backup_enabled', String(autoSrc.auto_backup_enabled), actorId);
      }
      if (autoSrc.auto_backup_interval_hours !== undefined) {
        const h = Math.max(1, Math.min(168, Math.round(Number(autoSrc.auto_backup_interval_hours) || 24)));
        upsertPlainSetting(db, 'auto_backup_interval_hours', String(h), actorId);
      }
      if (autoSrc.auto_backup_retention_days !== undefined) {
        const r = Number(autoSrc.auto_backup_retention_days);
        const clamped = Number.isFinite(r) ? Math.max(0, Math.min(365, Math.round(r))) : 14;
        upsertPlainSetting(db, 'auto_backup_retention_days', String(clamped), actorId);
      }
      if (autoSrc.auto_backup_keep_min_count !== undefined) {
        const k = Math.max(1, Math.min(30, Math.round(Number(autoSrc.auto_backup_keep_min_count) || 3)));
        upsertPlainSetting(db, 'auto_backup_keep_min_count', String(k), actorId);
      }
      if (typeof autoSrc.auto_overdue_sync_enabled === 'boolean') {
        upsertPlainSetting(db, 'auto_overdue_sync_enabled', String(autoSrc.auto_overdue_sync_enabled), actorId);
      }
      if (autoSrc.auto_overdue_sync_interval_minutes !== undefined) {
        const m = Math.max(15, Math.min(1440, Math.round(Number(autoSrc.auto_overdue_sync_interval_minutes) || 60)));
        upsertPlainSetting(db, 'auto_overdue_sync_interval_minutes', String(m), actorId);
      }

      if (autoSrc.tripay_env === 'production' || autoSrc.tripay_env === 'sandbox') {
        upsertPlainSetting(db, 'tripay_env', autoSrc.tripay_env, actorId);
      }
      if (typeof autoSrc.tripay_polling_enabled === 'boolean') {
        upsertPlainSetting(db, 'tripay_polling_enabled', String(autoSrc.tripay_polling_enabled), actorId);
      }
      if (autoSrc.tripay_polling_minutes !== undefined) {
        const tm = Math.max(1, Math.min(10080, Math.round(Number(autoSrc.tripay_polling_minutes) || 10)));
        upsertPlainSetting(db, 'tripay_polling_minutes', String(tm), actorId);
      }
      if (
        autoSrc.tripay_polling_scope === 'TODAY' ||
        autoSrc.tripay_polling_scope === 'LAST_2_DAYS' ||
        autoSrc.tripay_polling_scope === 'FROM_START_DATE'
      ) {
        upsertPlainSetting(db, 'tripay_polling_scope', autoSrc.tripay_polling_scope, actorId);
      }
      if (autoSrc.tripay_default_period_days !== undefined) {
        const pd = Math.max(1, Math.min(365, Math.round(Number(autoSrc.tripay_default_period_days) || 30)));
        upsertPlainSetting(db, 'tripay_default_period_days', String(pd), actorId);
      }
      if (typeof autoSrc.tripay_sync_start_date === 'string' && (!autoSrc.tripay_sync_start_date || /^\d{4}-\d{2}-\d{2}$/.test(autoSrc.tripay_sync_start_date))) {
        upsertPlainSetting(db, 'tripay_sync_start_date', autoSrc.tripay_sync_start_date, actorId);
      }
      if (typeof autoSrc.tripay_sync_end_date === 'string' && (!autoSrc.tripay_sync_end_date || /^\d{4}-\d{2}-\d{2}$/.test(autoSrc.tripay_sync_end_date))) {
        upsertPlainSetting(db, 'tripay_sync_end_date', autoSrc.tripay_sync_end_date, actorId);
      }

      if (typeof autoSrc.ai_enabled === 'boolean') {
        upsertPlainSetting(db, 'ai_enabled', String(autoSrc.ai_enabled), actorId);
      }
      if (autoSrc.ai_provider === 'GEMINI' || autoSrc.ai_provider === 'OPENAI') {
        upsertPlainSetting(db, 'ai_provider', autoSrc.ai_provider, actorId);
      }
      if (typeof autoSrc.ai_model === 'string' && autoSrc.ai_model.trim()) {
        upsertPlainSetting(db, 'ai_model', autoSrc.ai_model.trim().slice(0, 80), actorId);
      }
      if (autoSrc.ai_max_tokens_per_run !== undefined) {
        const mt = Math.max(500, Math.min(8000, Math.round(Number(autoSrc.ai_max_tokens_per_run) || 2000)));
        upsertPlainSetting(db, 'ai_max_tokens_per_run', String(mt), actorId);
      }

      if (typeof autoSrc.telegram_enabled === 'boolean') {
        upsertPlainSetting(db, 'telegram_enabled', String(autoSrc.telegram_enabled), actorId);
      }
      if (typeof autoSrc.telegram_allowed_chat_ids === 'string') {
        const cleanIds = autoSrc.telegram_allowed_chat_ids
          .split(/[\s,;]+/)
          .map((s) => s.trim())
          .filter((s) => /^-?\d+$/.test(s))
          .join(',');
        upsertPlainSetting(db, 'telegram_allowed_chat_ids', cleanIds, actorId);
      }
      if (typeof autoSrc.telegram_income_topic_id === 'string' && (!autoSrc.telegram_income_topic_id || /^\d+$/.test(autoSrc.telegram_income_topic_id.trim()))) {
        upsertPlainSetting(db, 'telegram_income_topic_id', autoSrc.telegram_income_topic_id.trim(), actorId);
      }
      if (typeof autoSrc.telegram_expense_topic_id === 'string' && (!autoSrc.telegram_expense_topic_id || /^\d+$/.test(autoSrc.telegram_expense_topic_id.trim()))) {
        upsertPlainSetting(db, 'telegram_expense_topic_id', autoSrc.telegram_expense_topic_id.trim(), actorId);
      }
      if (typeof autoSrc.telegram_topic_strict === 'boolean') {
        upsertPlainSetting(db, 'telegram_topic_strict', String(autoSrc.telegram_topic_strict), actorId);
      }
      if (typeof autoSrc.telegram_backup_enabled === 'boolean') {
        upsertPlainSetting(db, 'telegram_backup_enabled', autoSrc.telegram_backup_enabled ? 'true' : 'false', actorId);
      }
      if (
        typeof autoSrc.telegram_backup_chat_id === 'string' &&
        (!autoSrc.telegram_backup_chat_id.trim() || /^-?\d+$/.test(autoSrc.telegram_backup_chat_id.trim()))
      ) {
        upsertPlainSetting(db, 'telegram_backup_chat_id', autoSrc.telegram_backup_chat_id.trim(), actorId);
      }
      if (
        typeof autoSrc.telegram_backup_topic_id === 'string' &&
        (!autoSrc.telegram_backup_topic_id.trim() || /^\d+$/.test(autoSrc.telegram_backup_topic_id.trim()))
      ) {
        upsertPlainSetting(db, 'telegram_backup_topic_id', autoSrc.telegram_backup_topic_id.trim(), actorId);
      }
      restoredSections.push('Otomatisasi & Konfigurasi Non-Rahasia (Tripay, AI, Telegram)');
    }

    if (cutoffToSave !== null) {
      upsertPlainSetting(db, 'accounting_opening_cutoff_date', cutoffToSave, actorId);
      restoredSections.push('Tanggal Cutoff Saldo Awal Akuntansi');
    }

    logAudit(db, {
      userId: actorId,
      username: actorUsername,
      action: 'RESTORE_SETTINGS_BACKUP',
      entityType: 'app_settings',
      entityId: preRestoreSnap.id,
      summary: `Memulihkan pengaturan (${restoredSections.join(', ')}) — checkpoint aman: ${preRestoreSnap.label}`,
    });
  })();

  rescheduleAutomationSchedulers();
  rescheduleTripayPolling();
  restartTelegramBotPolling();

  return {
    ok: true,
    restoredSections,
    preRestoreSnapshotId: preRestoreSnap.id,
    appearanceConfig: getAppearanceConfig(db),
    overview: getAutomationOverview(),
  };
}

export function restoreSettingsSnapshotById(snapshotId: string, actorId: number, actorUsername: string) {
  const db = getDb();
  const existing = readSnapshotsRaw(db);
  const target = existing.find((s) => s.id === snapshotId);
  if (!target) {
    throw new Error('Checkpoint pengaturan tidak ditemukan.');
  }
  return restoreSettingsBackupBundle(
    target.bundle,
    {
      restoreAppearance: true,
      restoreAutomation: true,
      restoreCutoff: true,
      sourceLabel: target.label,
    },
    actorId,
    actorUsername,
  );
}
