import { logAudit } from '../auth.ts';
import { getDb } from '../db.ts';
import { decryptSecret, encryptSecret, maskSecret } from '../security.ts';
import { getCoaByCode, roundMoney } from './accounting.ts';
import { autoReconcileTripayTransaction, reconcilePendingPaidTripayTransactions } from './reconciliation.ts';

function isValidYmd(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim());
}

function getJakartaTodayYmd(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDaysYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function toJakartaYmd(isoOrRaw: string): string {
  if (!isoOrRaw) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrRaw.trim())) return isoOrRaw.trim();
  const dt = new Date(isoOrRaw);
  if (Number.isNaN(dt.getTime())) return isoOrRaw.slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dt);
}

function getSetting(key: string): string {
  const db = getDb();
  const row = db
    .prepare(`SELECT value_plain, value_encrypted, is_secret FROM app_settings WHERE key = ?`)
    .get(key) as { value_plain: string | null; value_encrypted: string | null; is_secret: number } | undefined;
  if (!row) return '';
  if (row.is_secret) {
    return row.value_encrypted ? decryptSecret(row.value_encrypted) : '';
  }
  return row.value_plain || '';
}

export type TripayPollingScope = 'TODAY' | 'LAST_2_DAYS' | 'FROM_START_DATE';

function normalizePollingScope(raw: unknown): TripayPollingScope {
  if (raw === 'TODAY' || raw === 'LAST_2_DAYS' || raw === 'FROM_START_DATE') return raw;
  return 'LAST_2_DAYS';
}

export function getTripayConfig() {
  const dbApiKey = getSetting('tripay_api_key');
  const apiKey = process.env.TRIPAY_API_KEY || dbApiKey;
  const env = getSetting('tripay_env') || 'production';
  const pollingEnabled = getSetting('tripay_polling_enabled') === 'true';
  const rawPollingMin = Number(getSetting('tripay_polling_minutes'));
  const pollingMinutes =
    Number.isFinite(rawPollingMin) && rawPollingMin >= 1
      ? Math.min(10080, Math.round(rawPollingMin))
      : 5;
  const pollingScope = normalizePollingScope(getSetting('tripay_polling_scope'));
  const periodDays = Math.max(1, Number(getSetting('tripay_default_period_days')) || 30);
  const rawSyncStart = getSetting('tripay_sync_start_date');
  const rawSyncEnd = getSetting('tripay_sync_end_date');
  const syncStartDate = isValidYmd(rawSyncStart) ? rawSyncStart.trim() : '';
  const syncEndDate = isValidYmd(rawSyncEnd) ? rawSyncEnd.trim() : '';

  return {
    apiKey,
    hasApiKey: Boolean(apiKey),
    maskedApiKey: apiKey ? maskSecret(apiKey) : '',
    keySource: process.env.TRIPAY_API_KEY ? 'ENV' : dbApiKey ? 'DATABASE' : 'NONE',
    env: env === 'sandbox' ? 'sandbox' : 'production',
    baseUrl: env === 'sandbox' ? 'https://tripay.co.id/api-sandbox' : 'https://tripay.co.id/api',
    pollingEnabled,
    pollingMinutes,
    pollingScope,
    periodDays,
    syncStartDate,
    syncEndDate,
  };
}

export function saveTripayConfig(
  params: {
    apiKey?: string;
    env?: 'production' | 'sandbox';
    pollingEnabled?: boolean;
    pollingMinutes?: number;
    pollingScope?: TripayPollingScope;
    periodDays?: number;
    syncStartDate?: string;
    syncEndDate?: string;
  },
  actorId: number,
  actorUsername: string,
) {
  const db = getDb();
  const upsertPlain = db.prepare(
    `INSERT INTO app_settings (key, value_plain, is_secret, updated_by, updated_at)
     VALUES (?, ?, 0, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value_plain = excluded.value_plain, updated_by = excluded.updated_by, updated_at = datetime('now')`,
  );

  const cleanStart = params.syncStartDate !== undefined ? String(params.syncStartDate || '').trim() : undefined;
  const cleanEnd = params.syncEndDate !== undefined ? String(params.syncEndDate || '').trim() : undefined;
  if (cleanStart && !isValidYmd(cleanStart)) {
    throw new Error('Format Tanggal Mulai Baca Tripay tidak valid (gunakan YYYY-MM-DD).');
  }
  if (cleanEnd && !isValidYmd(cleanEnd)) {
    throw new Error('Format Batas Sampai Tanggal Tripay tidak valid (gunakan YYYY-MM-DD).');
  }
  if (cleanStart && cleanEnd && cleanStart > cleanEnd) {
    throw new Error('Tanggal Mulai Baca Tripay tidak boleh melebihi Batas Sampai Tanggal.');
  }

  if (params.apiKey !== undefined && params.apiKey.trim() !== '') {
    const encrypted = encryptSecret(params.apiKey.trim());
    db.prepare(
      `INSERT INTO app_settings (key, value_encrypted, is_secret, updated_by, updated_at)
       VALUES ('tripay_api_key', ?, 1, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value_encrypted = excluded.value_encrypted, updated_by = excluded.updated_by, updated_at = datetime('now')`,
    ).run(encrypted, actorId);
  }
  if (params.env) {
    upsertPlain.run('tripay_env', params.env, actorId);
  }
  if (typeof params.pollingEnabled === 'boolean') {
    upsertPlain.run('tripay_polling_enabled', String(params.pollingEnabled), actorId);
  }
  if (params.pollingMinutes !== undefined) {
    const rawMin = Number(params.pollingMinutes);
    if (!Number.isFinite(rawMin) || rawMin < 1) {
      throw new Error('Interval polling minimal 1 menit.');
    }
    if (rawMin > 10080) {
      throw new Error('Interval polling maksimal 168 jam (10.080 menit).');
    }
    const clamped = Math.round(rawMin);
    upsertPlain.run('tripay_polling_minutes', String(clamped), actorId);
  }
  if (params.pollingScope !== undefined) {
    upsertPlain.run('tripay_polling_scope', normalizePollingScope(params.pollingScope), actorId);
  }
  if (params.periodDays !== undefined) {
    upsertPlain.run('tripay_default_period_days', String(Math.max(1, Math.round(params.periodDays))), actorId);
  }
  if (cleanStart !== undefined) {
    upsertPlain.run('tripay_sync_start_date', cleanStart, actorId);
  }
  if (cleanEnd !== undefined) {
    upsertPlain.run('tripay_sync_end_date', cleanEnd, actorId);
  }

  logAudit(db, {
    userId: actorId,
    username: actorUsername,
    action: 'UPDATE_TRIPAY_CONFIG',
    entityType: 'app_settings',
    entityId: 'tripay',
    summary: `Pembaruan konfigurasi API Tripay (env=${params.env || 'tetap'}, polling=${params.pollingEnabled ?? 'tetap'}, interval=${params.pollingMinutes !== undefined ? `${Math.round(Number(params.pollingMinutes))}m` : 'tetap'}, scope=${params.pollingScope || 'tetap'}, cutoff=${cleanStart ?? 'tetap'})`,
  });

  rescheduleTripayPolling();
}

async function parseTripayJson<T = any>(response: Response): Promise<T> {
  const raw = await response.text();
  try {
    return JSON.parse(raw) as T;
  } catch {
    const snippet = raw.replace(/\s+/g, ' ').trim().slice(0, 140);
    throw new Error(
      `Respons API Tripay bukan JSON valid (HTTP ${response.status})${snippet ? `: ${snippet}` : ''}`,
    );
  }
}

export async function testTripayConnection(override?: { apiKey?: string; env?: 'production' | 'sandbox' }) {
  const cfg = getTripayConfig();
  const apiKey = override?.apiKey?.trim() || cfg.apiKey;
  const env = override?.env === 'sandbox' || override?.env === 'production' ? override.env : cfg.env;
  const baseUrl = env === 'sandbox' ? 'https://tripay.co.id/api-sandbox' : 'https://tripay.co.id/api';

  if (!apiKey) {
    return {
      connected: false,
      status: 'BELUM_TERHUBUNG',
      message: 'API Key Tripay belum dikonfigurasi. Masukkan API Key lalu klik Simpan atau Uji Koneksi, atau gunakan import CSV/Excel manual.',
      channels: [],
    };
  }

  try {
    const response = await fetch(`${baseUrl}/merchant/payment-channel`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
    });
    const json = await parseTripayJson<{ success?: boolean; message?: string; data?: any[] }>(response);
    if (!response.ok || !json.success) {
      return {
        connected: false,
        status: 'GAGAL_KONEKSI',
        message: `${json.message || `HTTP ${response.status} dari API Tripay`}. Pastikan API Key sesuai mode ${env.toUpperCase()} dan Whitelist IP di dashboard Tripay mengizinkan server ini.`,
        channels: [],
      };
    }

    return {
      connected: true,
      status: 'TERHUBUNG',
      message: `Koneksi API Tripay (${env}) aktif. Ditemukan ${(json.data || []).length} channel aktif.`,
      channels: (json.data || []).map((ch: any) => ({
        code: ch.code,
        name: ch.name,
        group: ch.group,
        fee_merchant: ch.fee_merchant,
        fee_customer: ch.fee_customer,
        total_fee: ch.total_fee,
        active: ch.active,
      })),
    };
  } catch (err: any) {
    return {
      connected: false,
      status: 'ERROR_JARINGAN',
      message: err?.message || 'Gagal menghubungi server Tripay.',
      channels: [],
    };
  }
}

export async function fetchTripayTransactionDetail(reference: string) {
  const cfg = getTripayConfig();
  if (!cfg.apiKey) throw new Error('API Key Tripay belum dikonfigurasi.');

  const url = new URL(`${cfg.baseUrl}/merchant/transaction/detail`);
  url.searchParams.set('reference', reference);

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      Accept: 'application/json',
    },
  });
  const json = await parseTripayJson<{ success?: boolean; message?: string; data?: any }>(response);
  if (!response.ok || !json.success) {
    throw new Error(json.message || `Gagal mengambil detail transaksi Tripay (${response.status})`);
  }
  return json.data;
}

function normalizeTripayTimestamp(ts: unknown): string {
  if (!ts) return '';
  if (typeof ts === 'number') {
    const ms = ts > 1e12 ? ts : ts * 1000;
    return new Date(ms).toISOString();
  }
  return String(ts);
}

export function upsertTripayRecord(
  item: any,
  syncBatchId: number | null,
  actorId: number | null = null,
  actorUsername = 'SYSTEM',
): 'INSERTED' | 'UPDATED' | 'SKIPPED' {
  const db = getDb();
  const reference = String(item.reference || '').trim();
  if (!reference) return 'SKIPPED';

  const existing = db
    .prepare(`SELECT id, status, amount, paid_time, reconciliation_status, journal_id FROM tripay_transactions WHERE reference = ?`)
    .get(reference) as
    | { id: number; status: string; amount: number; paid_time: string; reconciliation_status: string; journal_id: number | null }
    | undefined;

  const amount = Number(item.amount || 0);
  const feeMerchant = Number(item.fee_merchant || 0);
  const feeCustomer = Number(item.fee_customer || 0);
  const totalFee = Number(item.total_fee || feeMerchant + feeCustomer);
  const amountReceived =
    item.amount_received !== undefined && item.amount_received !== null
      ? Number(item.amount_received)
      : Math.max(0, amount - feeMerchant);

  const status = String(item.status || 'UNPAID').toUpperCase();
  const createdTime = normalizeTripayTimestamp(item.created_at || item.created_time);
  const paidTime = normalizeTripayTimestamp(item.paid_at || item.paid_time);
  const expiredTime = normalizeTripayTimestamp(item.expired_at || item.expired_time);

  if (existing) {
    // Deduplicate: skip unchanged rows (including unchanged UNPAID/EXPIRED/FAILED) so polling stays fast
    const sameStatus = existing.status === status;
    const sameAmount = Math.abs(Number(existing.amount || 0) - amount) < 0.01;
    if (sameStatus && sameAmount) {
      if (existing.journal_id) return 'SKIPPED';
      if (status !== 'PAID') return 'SKIPPED';
    }
    db.prepare(
      `UPDATE tripay_transactions
       SET merchant_ref = ?, customer_name = ?, customer_phone = ?, customer_email = ?,
           payment_method = ?, payment_name = ?, amount = ?, fee_merchant = ?, fee_customer = ?,
           total_fee = ?, amount_received = ?, status = ?, paid_time = ?, expired_time = ?,
           raw_json = ?, updated_at = datetime('now')
       WHERE id = ?`,
    ).run(
      String(item.merchant_ref || ''),
      String(item.customer_name || ''),
      String(item.customer_phone || ''),
      String(item.customer_email || ''),
      String(item.payment_method || item.method || ''),
      String(item.payment_name || item.payment_method || ''),
      amount,
      feeMerchant,
      feeCustomer,
      totalFee,
      amountReceived,
      status,
      paidTime,
      expiredTime,
      JSON.stringify(item),
      existing.id,
    );
    if (!existing.journal_id) {
      autoReconcileTripayTransaction(db, existing.id, actorId, actorUsername);
    }
    return 'UPDATED';
  }

  const info = db
    .prepare(
      `INSERT INTO tripay_transactions (
        reference, merchant_ref, customer_name, customer_phone, customer_email,
        payment_method, payment_name, amount, fee_merchant, fee_customer, total_fee,
        amount_received, status, created_time, paid_time, expired_time, raw_json, sync_batch_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      reference,
      String(item.merchant_ref || ''),
      String(item.customer_name || ''),
      String(item.customer_phone || ''),
      String(item.customer_email || ''),
      String(item.payment_method || item.method || ''),
      String(item.payment_name || item.payment_method || ''),
      amount,
      feeMerchant,
      feeCustomer,
      totalFee,
      amountReceived,
      status,
      createdTime,
      paidTime,
      expiredTime,
      JSON.stringify(item),
      syncBatchId,
    );

  autoReconcileTripayTransaction(db, Number(info.lastInsertRowid), actorId, actorUsername);
  return 'INSERTED';
}

let isTripaySyncActive = false;

export async function syncTripayTransactions(options: {
  mode: 'INITIAL' | 'INCREMENTAL' | 'AUTO' | 'MANUAL_RETRY';
  periodDays?: number;
  startDate?: string;
  endDate?: string;
  triggeredBy?: string;
  actorId?: number | null;
}) {
  if (isTripaySyncActive) {
    if (options.mode === 'AUTO') {
      return {
        skippedBusy: true,
        logId: 0,
        periodStart: '',
        periodEnd: '',
        totalFetched: 0,
        newInserted: 0,
        updatedCount: 0,
        skippedDuplicates: 0,
        skippedOutOfRange: 0,
      };
    }
    throw new Error('Sinkronisasi Tripay sedang berjalan. Mohon tunggu beberapa detik hingga proses sebelumnya selesai.');
  }

  isTripaySyncActive = true;
  try {
    const db = getDb();
    const cfg = getTripayConfig();

    const logInfo = db
      .prepare(
        `INSERT INTO tripay_sync_logs (sync_type, status, triggered_by, started_at)
         VALUES (?, 'RUNNING', ?, datetime('now'))`,
      )
      .run(options.mode, options.triggeredBy || 'SYSTEM');
    const logId = Number(logInfo.lastInsertRowid);

    if (!cfg.apiKey) {
      db.prepare(
        `UPDATE tripay_sync_logs SET status = 'ERROR', error_message = ?, finished_at = datetime('now') WHERE id = ?`,
      ).run('API Key Tripay belum dikonfigurasi.', logId);
      throw new Error('API Key Tripay belum dikonfigurasi.');
    }

  let totalFetched = 0;
  let newInserted = 0;
  let updatedCount = 0;
  let skippedDuplicates = 0;
  let skippedOutOfRange = 0;

  const todayYmd = getJakartaTodayYmd();
  const days = options.periodDays || cfg.periodDays;
  const fallbackStart = addDaysYmd(todayYmd, -Math.max(0, days - 1));

  const reqStart = options.startDate && isValidYmd(options.startDate) ? options.startDate.trim() : '';
  const reqEnd = options.endDate && isValidYmd(options.endDate) ? options.endDate.trim() : '';

  let periodStart: string;
  let periodEnd: string;

  if (options.mode === 'AUTO') {
    periodEnd = todayYmd;
    const scopeStart =
      cfg.pollingScope === 'TODAY'
        ? todayYmd
        : cfg.pollingScope === 'FROM_START_DATE'
        ? cfg.syncStartDate || fallbackStart
        : addDaysYmd(todayYmd, -1);
    periodStart = cfg.syncStartDate && scopeStart < cfg.syncStartDate ? cfg.syncStartDate : scopeStart;

    if (periodStart > periodEnd) {
      db.prepare(
        `UPDATE tripay_sync_logs
         SET status = 'SUCCESS', period_start = ?, period_end = ?, total_fetched = 0,
             new_inserted = 0, updated_count = 0, skipped_duplicates = 0, finished_at = datetime('now')
         WHERE id = ?`,
      ).run(periodStart, periodEnd, logId);
      return {
        logId,
        periodStart,
        periodEnd,
        totalFetched: 0,
        newInserted: 0,
        updatedCount: 0,
        skippedDuplicates: 0,
        skippedOutOfRange: 0,
      };
    }
  } else {
    periodStart = reqStart || cfg.syncStartDate || fallbackStart;
    periodEnd = reqEnd || todayYmd;
  }

  if (periodStart > periodEnd) {
    db.prepare(
      `UPDATE tripay_sync_logs SET status = 'ERROR', period_start = ?, period_end = ?, error_message = ?, finished_at = datetime('now') WHERE id = ?`,
    ).run(periodStart, periodEnd, 'Tanggal mulai melebihi tanggal akhir.', logId);
    throw new Error('Tanggal mulai baca Tripay tidak boleh melebihi tanggal akhir.');
  }

  const hardStopCreatedDate = addDaysYmd(periodStart, -3);

  try {
    let page = 1;
    const perPage = 50;
    let keepPaging = true;
    let consecutiveKnownPages = 0;

    while (keepPaging && page <= 400) {
      const url = new URL(`${cfg.baseUrl}/merchant/transactions`);
      url.searchParams.set('page', String(page));
      url.searchParams.set('per_page', String(perPage));
      url.searchParams.set('sort', 'desc');
      url.searchParams.set('start_date', `${periodStart} 00:00:00`);
      url.searchParams.set('end_date', `${periodEnd} 23:59:59`);

      const response = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${cfg.apiKey}`,
          Accept: 'application/json',
        },
      });
      const json = await parseTripayJson<{
        success?: boolean;
        message?: string;
        data?: any[];
        pagination?: { total_pages?: number; current_page?: number; last_page?: number };
      }>(response);

      if (!response.ok || !json.success) {
        throw new Error(json.message || `Tripay API merespons HTTP ${response.status}`);
      }

      const items = json.data || [];
      if (items.length === 0) break;

      let pageAllSkipped = true;
      for (const item of items) {
        const createdIso = normalizeTripayTimestamp(item.created_at || item.created_time);
        const paidIso = normalizeTripayTimestamp(item.paid_at || item.paid_time);
        const createdYmd = toJakartaYmd(createdIso);
        const effectiveYmd = toJakartaYmd(paidIso || createdIso);

        // Enforce strict period bounds in ALL sync modes (INITIAL, INCREMENTAL, AUTO, MANUAL_RETRY)
        if (createdYmd && createdYmd < hardStopCreatedDate && (!effectiveYmd || effectiveYmd < periodStart)) {
          keepPaging = false;
          break;
        }
        if (effectiveYmd && (effectiveYmd < periodStart || effectiveYmd > periodEnd)) {
          skippedOutOfRange++;
          if (createdYmd && createdYmd < periodStart && !paidIso) {
            keepPaging = false;
            break;
          }
          continue;
        }

        totalFetched++;
        const outcome = db.transaction(() =>
          upsertTripayRecord(item, logId, options.actorId ?? null, options.triggeredBy || 'SYSTEM'),
        )();
        if (outcome === 'INSERTED') {
          newInserted++;
          pageAllSkipped = false;
        } else if (outcome === 'UPDATED') {
          updatedCount++;
          pageAllSkipped = false;
        } else {
          skippedDuplicates++;
        }
      }

      if (options.mode === 'INCREMENTAL' || options.mode === 'AUTO') {
        if (pageAllSkipped) consecutiveKnownPages++;
        else consecutiveKnownPages = 0;
        if (consecutiveKnownPages >= 2) {
          keepPaging = false;
        }
      }

      const totalPages = json.pagination?.last_page || json.pagination?.total_pages || 1;
      if (page >= totalPages || items.length < perPage) {
        keepPaging = false;
      }
      page++;
    }

    const reconSweep = db.transaction(() =>
      reconcilePendingPaidTripayTransactions(db, options.actorId ?? null, options.triggeredBy || 'SYSTEM'),
    )();

    db.prepare(
      `UPDATE tripay_sync_logs
       SET status = 'SUCCESS', period_start = ?, period_end = ?, total_fetched = ?,
           new_inserted = ?, updated_count = ?, skipped_duplicates = ?, finished_at = datetime('now')
       WHERE id = ?`,
    ).run(periodStart, periodEnd, totalFetched, newInserted, updatedCount, skippedDuplicates, logId);

    return {
      logId,
      periodStart,
      periodEnd,
      totalFetched,
      newInserted,
      updatedCount,
      skippedDuplicates,
      skippedOutOfRange,
      autoReconciledCount: reconSweep.matchedCount,
    };
  } catch (err: any) {
    db.prepare(
      `UPDATE tripay_sync_logs
       SET status = 'ERROR', period_start = ?, period_end = ?, total_fetched = ?,
           new_inserted = ?, updated_count = ?, skipped_duplicates = ?,
           error_message = ?, finished_at = datetime('now')
       WHERE id = ?`,
    ).run(
      periodStart,
      periodEnd,
      totalFetched,
      newInserted,
      updatedCount,
      skippedDuplicates,
      err?.message || 'Sinkronisasi gagal',
      logId,
    );
    throw err;
  }
  } finally {
    isTripaySyncActive = false;
  }
}

export function previewPruneTripayOutsidePeriod(params: { startDate?: string; endDate?: string }) {
  const db = getDb();
  const startDate = params.startDate && isValidYmd(params.startDate) ? params.startDate.trim() : '';
  const endDate = params.endDate && isValidYmd(params.endDate) ? params.endDate.trim() : '';
  if (!startDate && !endDate) {
    throw new Error('Pilih minimal Tanggal Mulai atau Batas Sampai Tanggal terlebih dahulu.');
  }

  const rows = db
    .prepare(
      `SELECT id, reference, amount, amount_received, status, journal_id,
              COALESCE(NULLIF(paid_time, ''), created_time) as raw_tx_time
       FROM tripay_transactions`,
    )
    .all() as Array<{
    id: number;
    reference: string;
    amount: number;
    amount_received: number;
    status: string;
    journal_id: number | null;
    raw_tx_time: string;
  }>;

  const targets = rows.filter((r) => {
    const ymd = toJakartaYmd(r.raw_tx_time);
    if (!ymd) return false;
    if (startDate && ymd < startDate) return true;
    if (endDate && ymd > endDate) return true;
    return false;
  });

  const paidTargets = targets.filter((t) => t.status === 'PAID');
  const blockedIds = new Set<number>();
  for (const t of targets) {
    const consumed = db
      .prepare(
        `SELECT COUNT(*) as cnt FROM customer_balances
         WHERE source_type IN ('TRIPAY_OVERPAY', 'TRIPAY_UNALLOCATED') AND source_id = ? AND remaining_credit < amount`,
      )
      .get(t.id) as { cnt: number };
    if (consumed.cnt > 0) blockedIds.add(t.id);
  }

  return {
    totalCount: targets.length,
    cleanableCount: targets.length - blockedIds.size,
    blockedCount: blockedIds.size,
    paidCount: paidTargets.length,
    totalGross: roundMoney(paidTargets.reduce((s, r) => s + Number(r.amount || 0), 0)),
    totalNet: roundMoney(paidTargets.reduce((s, r) => s + Number(r.amount_received || 0), 0)),
  };
}

export function pruneTripayOutsidePeriod(params: {
  startDate?: string;
  endDate?: string;
  saveRule?: boolean;
  actorId: number;
  actorUsername: string;
}) {
  const db = getDb();
  const startDate = params.startDate && isValidYmd(params.startDate) ? params.startDate.trim() : '';
  const endDate = params.endDate && isValidYmd(params.endDate) ? params.endDate.trim() : '';
  if (!startDate && !endDate) {
    throw new Error('Pilih minimal Tanggal Mulai atau Batas Sampai Tanggal terlebih dahulu.');
  }
  if (startDate && endDate && startDate > endDate) {
    throw new Error('Tanggal Mulai tidak boleh melebihi Batas Sampai Tanggal.');
  }

  const todayYmd = getJakartaTodayYmd();

  const summary = db.transaction(() => {
    const piutangCoaId = getCoaByCode(db, '1110').id;
    const rows = db
      .prepare(
        `SELECT id, reference, amount, amount_received, status, journal_id, matched_invoice_id,
                COALESCE(NULLIF(paid_time, ''), created_time) as raw_tx_time
         FROM tripay_transactions`,
      )
      .all() as Array<{
      id: number;
      reference: string;
      amount: number;
      amount_received: number;
      status: string;
      journal_id: number | null;
      matched_invoice_id: number | null;
      raw_tx_time: string;
    }>;

    const targets = rows.filter((r) => {
      const ymd = toJakartaYmd(r.raw_tx_time);
      if (!ymd) return false;
      if (startDate && ymd < startDate) return true;
      if (endDate && ymd > endDate) return true;
      return false;
    });

    let deletedCount = 0;
    let blockedCount = 0;
    let deletedGross = 0;
    let deletedNet = 0;
    const revertedInvoiceIds = new Set<number>();

    for (const tx of targets) {
      const consumed = db
        .prepare(
          `SELECT COUNT(*) as cnt FROM customer_balances
           WHERE source_type IN ('TRIPAY_OVERPAY', 'TRIPAY_UNALLOCATED') AND source_id = ? AND remaining_credit < amount`,
        )
        .get(tx.id) as { cnt: number };
      if (consumed.cnt > 0) {
        blockedCount++;
        continue;
      }

      if (tx.journal_id) {
        const arLines = db
          .prepare(`SELECT credit, description FROM journal_lines WHERE journal_id = ? AND coa_id = ? AND credit > 0`)
          .all(tx.journal_id, piutangCoaId) as Array<{ credit: number; description: string }>;

        for (const line of arLines) {
          const match = /^Pelunasan piutang invoice\s+(.+)$/i.exec(String(line.description || '').trim());
          let inv: any = null;
          if (match?.[1]) {
            inv = db.prepare(`SELECT * FROM invoices WHERE invoice_number = ?`).get(match[1].trim());
          } else if (tx.matched_invoice_id && arLines.length === 1) {
            inv = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(tx.matched_invoice_id);
          }
          if (inv && inv.status !== 'Dibatalkan') {
            const newPaid = roundMoney(Math.max(0, Number(inv.paid_amount || 0) - Number(line.credit || 0)));
            const newRem = roundMoney(Math.max(0, Number(inv.amount || 0) - newPaid));
            const newStatus =
              newRem <= 0.01
                ? 'Lunas'
                : newPaid > 0.01
                ? 'Dibayar sebagian'
                : inv.due_date < todayYmd
                ? 'Terlambat'
                : 'Belum dibayar';
            db.prepare(
              `UPDATE invoices SET paid_amount = ?, remaining_amount = ?, status = ?, updated_at = datetime('now') WHERE id = ?`,
            ).run(newPaid, newRem, newStatus, inv.id);
            revertedInvoiceIds.add(inv.id);
          }
        }
      }

      db.prepare(`DELETE FROM reconciliation_history WHERE tripay_tx_id = ?`).run(tx.id);
      db.prepare(
        `DELETE FROM customer_balances WHERE source_type IN ('TRIPAY_OVERPAY', 'TRIPAY_UNALLOCATED') AND source_id = ?`,
      ).run(tx.id);
      db.prepare(`DELETE FROM tripay_transactions WHERE id = ?`).run(tx.id);

      if (tx.journal_id) {
        db.prepare(`UPDATE journals SET reversed_by_journal_id = NULL WHERE reversed_by_journal_id = ?`).run(
          tx.journal_id,
        );
        db.prepare(`DELETE FROM journal_lines WHERE journal_id = ?`).run(tx.journal_id);
        db.prepare(`DELETE FROM journals WHERE id = ? AND reference_type = 'TRIPAY_PAYMENT'`).run(tx.journal_id);
      }

      deletedCount++;
      if (tx.status === 'PAID') {
        deletedGross = roundMoney(deletedGross + Number(tx.amount || 0));
        deletedNet = roundMoney(deletedNet + Number(tx.amount_received || 0));
      }
    }

    if (params.saveRule) {
      const upsertPlain = db.prepare(
        `INSERT INTO app_settings (key, value_plain, is_secret, updated_by, updated_at)
         VALUES (?, ?, 0, ?, datetime('now'))
         ON CONFLICT(key) DO UPDATE SET value_plain = excluded.value_plain, updated_by = excluded.updated_by, updated_at = datetime('now')`,
      );
      if (startDate) upsertPlain.run('tripay_sync_start_date', startDate, params.actorId);
      if (params.endDate !== undefined) upsertPlain.run('tripay_sync_end_date', endDate, params.actorId);
    }

    logAudit(db, {
      userId: params.actorId,
      username: params.actorUsername,
      action: 'PRUNE_TRIPAY_OUTSIDE_PERIOD',
      entityType: 'tripay_transactions',
      entityId: `${startDate || '*'}..${endDate || '*'}`,
      summary: `Membersihkan ${deletedCount} transaksi Tripay di luar periode (${startDate || '-'} s/d ${endDate || '-'}), mengembalikan status ${revertedInvoiceIds.size} invoice`,
    });

    return {
      deletedCount,
      blockedCount,
      deletedGross,
      deletedNet,
      revertedInvoicesCount: revertedInvoiceIds.size,
    };
  })();

  return summary;
}

let pollingTimer: NodeJS.Timeout | null = null;
let pollingBootTimeout: NodeJS.Timeout | null = null;
let pollingTickInFlight = false;

function parseSqliteUtcMs(raw: string | null | undefined): number {
  if (!raw) return 0;
  const s = String(raw).trim();
  const iso = s.includes('T') ? (s.endsWith('Z') ? s : `${s}Z`) : `${s.replace(' ', 'T')}Z`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

async function runAutoSyncIfDue() {
  if (pollingTickInFlight) return;
  pollingTickInFlight = true;
  try {
    const cfg = getTripayConfig();
    if (!cfg.pollingEnabled || !cfg.apiKey) return;

    const db = getDb();
    const lastAuto = db
      .prepare(
        `SELECT id, started_at
         FROM tripay_sync_logs
         WHERE sync_type = 'AUTO'
         ORDER BY id DESC
         LIMIT 1`,
      )
      .get() as { id: number; started_at: string } | undefined;

    const intervalMs = cfg.pollingMinutes * 60 * 1000;
    const lastRunMs = lastAuto ? parseSqliteUtcMs(lastAuto.started_at) : 0;
    const elapsedMs = Date.now() - lastRunMs;

    if (!lastAuto || !lastRunMs || elapsedMs >= intervalMs) {
      await syncTripayTransactions({ mode: 'AUTO', triggeredBy: 'AUTO_SCHEDULER' });
    }
  } catch {
    // Errors are recorded in tripay_sync_logs
  } finally {
    pollingTickInFlight = false;
  }
}

export function rescheduleTripayPolling() {
  if (pollingTimer) {
    clearInterval(pollingTimer);
    pollingTimer = null;
  }
  if (pollingBootTimeout) {
    clearTimeout(pollingBootTimeout);
    pollingBootTimeout = null;
  }

  try {
    if (!isTripaySyncActive) {
      getDb()
        .prepare(
          `UPDATE tripay_sync_logs
           SET status = 'ERROR',
               error_message = COALESCE(NULLIF(error_message, ''), 'Proses terhenti karena restart server.'),
               finished_at = COALESCE(finished_at, datetime('now'))
           WHERE status = 'RUNNING'`,
        )
        .run();
    }
  } catch {
    // non-fatal housekeeping
  }

  const cfg = getTripayConfig();
  if (!cfg.pollingEnabled || !cfg.apiKey) return;

  // Catch up shortly after boot/config save if the scheduled time elapsed during restart
  pollingBootTimeout = setTimeout(() => {
    void runAutoSyncIfDue();
  }, 5000);

  // Check every 15s against the persisted last AUTO run in SQLite so restarts never reset the countdown
  pollingTimer = setInterval(() => {
    void runAutoSyncIfDue();
  }, 15_000);
}
