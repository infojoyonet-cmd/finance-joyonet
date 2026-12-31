import crypto from 'crypto';
import { resolvePermissions, type RolePermissions, type UserRole } from '../auth.ts';
import { getDb } from '../db.ts';
import { decryptSecret, encryptSecret, maskSecret } from '../security.ts';
import { getJakartaCurrentMonthYm, getJakartaTodayYmd, getTrialBalance, roundMoney } from './accounting.ts';
import {
  commitParsedTransactions,
  parseTransactionsWithAi,
  type AiTopicMode,
  type ParsedTransactionDraft,
} from './aiTransactionEntry.ts';
import {
  bindNetworkBotTopic,
  formatNetworkBotReply,
  getNetworkBotTarget,
  getTelegramAlertsEnabled,
  registerNetworkAlertSender,
  setTelegramAlertsEnabled,
} from './networkMonitor.ts';
import {
  formatVendorReminderTelegramHtml,
  getVendorReminderTopicSetting,
  listVendorBillReminders,
  registerVendorReminderSender,
  saveVendorReminderTopicSetting,
} from './vendorReminders.ts';

const TELEGRAM_API_BASE = 'https://api.telegram.org';
const MAX_TELEGRAM_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

let activeRunId = 0;
let activeAbortController: AbortController | null = null;
let pollingRunning = false;
let cachedBotUsername = '';
let lastPollError = '';
let lastPollSuccessAt = '';

const MAX_DEDUP_CACHE = 500;
const CHAT_QUEUE_TIMEOUT_MS = 55_000;
const processedUpdateIds = new Set<number>();
const processedMessageKeys = new Set<string>();
const processedEditedMessageKeys = new Set<string>();
const processedCallbackIds = new Set<string>();
const inFlightDraftTokens = new Set<string>();
const inFlightAiKeys = new Set<string>();
const chatQueueTail = new Map<string, Promise<void>>();
const topicIgnoreLogAt = new Map<string, number>();
let lastConsolePollErrAt = 0;

function rememberBounded<T>(set: Set<T>, value: T): boolean {
  if (set.has(value)) return false;
  set.add(value);
  if (set.size > MAX_DEDUP_CACHE) {
    const oldest = set.values().next().value;
    if (oldest !== undefined) set.delete(oldest);
  }
  return true;
}

function enqueueChatWork(queueKey: string, fn: () => Promise<void>) {
  const prev = chatQueueTail.get(queueKey) || Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(
      () =>
        new Promise<void>((resolve) => {
          let settled = false;
          const timer = setTimeout(() => {
            if (!settled) {
              settled = true;
              console.error(`Telegram queue timeout (${queueKey}) after ${CHAT_QUEUE_TIMEOUT_MS}ms — releasing queue`);
              resolve();
            }
          }, CHAT_QUEUE_TIMEOUT_MS);
          fn()
            .catch((err) => {
              console.error(`Telegram chat queue error (${queueKey}):`, err);
            })
            .finally(() => {
              clearTimeout(timer);
              if (!settled) {
                settled = true;
                resolve();
              }
            });
        }),
    )
    .finally(() => {
      if (chatQueueTail.get(queueKey) === next) {
        chatQueueTail.delete(queueKey);
      }
    });
  chatQueueTail.set(queueKey, next);
}

function getSettingRow(key: string): { plain: string; secret: string } {
  const db = getDb();
  const row = db
    .prepare(`SELECT value_plain, value_encrypted FROM app_settings WHERE key = ?`)
    .get(key) as { value_plain: string | null; value_encrypted: string | null } | undefined;
  return {
    plain: row?.value_plain || '',
    secret: row?.value_encrypted ? decryptSecret(row.value_encrypted) : '',
  };
}

function upsertPlainSetting(key: string, value: string, actorId: number | null = null) {
  const db = getDb();
  db.prepare(
    `INSERT INTO app_settings (key, value_plain, is_secret, updated_by, updated_at)
     VALUES (?, ?, 0, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value_plain = excluded.value_plain, updated_by = excluded.updated_by, updated_at = datetime('now')`,
  ).run(key, value, actorId);
}

export function parseAllowedChatIds(raw: string): string[] {
  return Array.from(
    new Set(
      String(raw || '')
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter((s) => /^-?\d+$/.test(s)),
    ),
  );
}

function getRawTelegramToken(): { token: string; source: 'ENV' | 'DATABASE' | 'NONE' } {
  const envToken = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (envToken) return { token: envToken, source: 'ENV' };
  const dbToken = getSettingRow('telegram_bot_token').secret.trim();
  if (dbToken) return { token: dbToken, source: 'DATABASE' };
  return { token: '', source: 'NONE' };
}

export function getTelegramConfig() {
  const enabled = getSettingRow('telegram_enabled').plain === 'true';
  const { token, source } = getRawTelegramToken();
  const allowedChatIds = parseAllowedChatIds(getSettingRow('telegram_allowed_chat_ids').plain);
  const rawActorId = Number(getSettingRow('telegram_actor_user_id').plain || 0);
  const incomeTopicId = getSettingRow('telegram_income_topic_id').plain.trim();
  const expenseTopicId = getSettingRow('telegram_expense_topic_id').plain.trim();
  const reminderTopicId = getVendorReminderTopicSetting();
  const networkTopicId = getNetworkBotTarget().topicId;
  const topicStrict = getSettingRow('telegram_topic_strict').plain !== 'false';

  return {
    enabled,
    hasToken: Boolean(token),
    tokenSource: source,
    maskedToken: token ? maskSecret(token) : '',
    allowedChatIds,
    actorUserId: rawActorId > 0 ? rawActorId : null,
    incomeTopicId,
    expenseTopicId,
    reminderTopicId,
    networkTopicId,
    topicStrict,
    pollingRunning,
    botUsername: cachedBotUsername,
    lastPollError,
    lastPollSuccessAt,
  };
}

export function saveTelegramConfig(
  params: {
    enabled?: boolean;
    botToken?: string;
    clearToken?: boolean;
    allowedChatIds?: string | string[];
    actorUserId?: number | null;
    incomeTopicId?: string;
    expenseTopicId?: string;
    topicStrict?: boolean;
  },
  actorId: number,
  actorUsername: string,
) {
  const db = getDb();

  if (typeof params.enabled === 'boolean') {
    upsertPlainSetting('telegram_enabled', params.enabled ? 'true' : 'false', actorId);
  }

  if (params.clearToken) {
    db.prepare(
      `INSERT INTO app_settings (key, value_encrypted, is_secret, updated_by, updated_at)
       VALUES ('telegram_bot_token', '', 1, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value_encrypted = '', updated_by = excluded.updated_by, updated_at = datetime('now')`,
    ).run(actorId);
    upsertPlainSetting('telegram_last_update_id', '0', actorId);
    cachedBotUsername = '';
    processedUpdateIds.clear();
    processedMessageKeys.clear();
    processedCallbackIds.clear();
  } else if (typeof params.botToken === 'string' && params.botToken.trim() !== '') {
    const encrypted = encryptSecret(params.botToken.trim());
    db.prepare(
      `INSERT INTO app_settings (key, value_encrypted, is_secret, updated_by, updated_at)
       VALUES ('telegram_bot_token', ?, 1, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value_encrypted = excluded.value_encrypted, updated_by = excluded.updated_by, updated_at = datetime('now')`,
    ).run(encrypted, actorId);
    // Reset update offset when replacing token so updates from the new bot are never skipped
    upsertPlainSetting('telegram_last_update_id', '0', actorId);
    cachedBotUsername = '';
    processedUpdateIds.clear();
    processedMessageKeys.clear();
    processedCallbackIds.clear();
  }

  if (params.allowedChatIds !== undefined) {
    const rawStr = Array.isArray(params.allowedChatIds)
      ? params.allowedChatIds.join(',')
      : String(params.allowedChatIds || '');
    const normalized = parseAllowedChatIds(rawStr);
    upsertPlainSetting('telegram_allowed_chat_ids', normalized.join(','), actorId);
  }

  if (params.incomeTopicId !== undefined) {
    const cleanTopic = String(params.incomeTopicId || '').trim();
    if (cleanTopic && !/^\d+$/.test(cleanTopic)) {
      throw new Error('Thread ID Topic Pemasukan harus berupa angka positif.');
    }
    upsertPlainSetting('telegram_income_topic_id', cleanTopic, actorId);
  }

  if (params.expenseTopicId !== undefined) {
    const cleanTopic = String(params.expenseTopicId || '').trim();
    if (cleanTopic && !/^\d+$/.test(cleanTopic)) {
      throw new Error('Thread ID Topic Pengeluaran harus berupa angka positif.');
    }
    upsertPlainSetting('telegram_expense_topic_id', cleanTopic, actorId);
  }

  if (typeof params.topicStrict === 'boolean') {
    upsertPlainSetting('telegram_topic_strict', params.topicStrict ? 'true' : 'false', actorId);
  }

  if (params.actorUserId !== undefined) {
    const uid = Number(params.actorUserId || 0);
    if (uid > 0) {
      const user = db.prepare(`SELECT id, is_active FROM users WHERE id = ?`).get(uid) as
        | { id: number; is_active: number }
        | undefined;
      if (!user || !user.is_active) {
        throw new Error('Akun pengguna default bot Telegram tidak ditemukan atau nonaktif.');
      }
      upsertPlainSetting('telegram_actor_user_id', String(uid), actorId);
    } else {
      upsertPlainSetting('telegram_actor_user_id', '', actorId);
    }
  }

  db.prepare(
    `INSERT INTO audit_logs (user_id, username, action, entity_type, entity_id, summary)
     VALUES (?, ?, 'UPDATE_TELEGRAM_CONFIG', 'app_settings', 'telegram', ?)`,
  ).run(actorId, actorUsername, `Memperbarui konfigurasi Bot Telegram (aktif=${params.enabled ?? 'tetap'})`);

  restartTelegramBotPolling();
  return getTelegramConfig();
}

export function allowTelegramChatId(chatId: string, actorId: number, actorUsername: string): string[] {
  const clean = String(chatId || '').trim();
  if (!/^-?\d+$/.test(clean)) {
    throw new Error('Format Chat ID Telegram tidak valid (harus berupa angka).');
  }
  const current = parseAllowedChatIds(getSettingRow('telegram_allowed_chat_ids').plain);
  if (!current.includes(clean)) {
    current.push(clean);
    upsertPlainSetting('telegram_allowed_chat_ids', current.join(','), actorId);
    const db = getDb();
    db.prepare(
      `INSERT INTO audit_logs (user_id, username, action, entity_type, entity_id, summary)
       VALUES (?, ?, 'ALLOW_TELEGRAM_CHAT', 'app_settings', ?, ?)`,
    ).run(actorId, actorUsername, clean, `Mengizinkan Chat ID Telegram ${clean}`);
  }
  return current;
}

export function getDetectedTelegramChatsForBackup() {
  const db = getDb();
  const cfg = getTelegramConfig();
  const rows = db
    .prepare(
      `SELECT chat_id,
              MAX(topic_thread_id) AS topic_thread_id,
              MAX(telegram_username) AS telegram_username,
              MAX(CASE WHEN detail LIKE 'Grup: %' THEN substr(detail, 7) ELSE '' END) AS group_title,
              MAX(action_taken) AS last_action,
              MAX(created_at) AS last_seen
       FROM telegram_bot_logs
       WHERE chat_id != ''
       GROUP BY chat_id
       ORDER BY MAX(id) DESC
       LIMIT 15`,
    )
    .all() as Array<{
    chat_id: string;
    topic_thread_id: string;
    telegram_username: string;
    group_title: string;
    last_action: string;
    last_seen: string;
  }>;

  return {
    enabled: cfg.enabled,
    hasToken: cfg.hasToken,
    pollingRunning: cfg.pollingRunning,
    botUsername: cfg.botUsername,
    allowedChatIds: cfg.allowedChatIds,
    detectedChats: rows.map((r) => ({
      chatId: String(r.chat_id),
      isGroup: String(r.chat_id).startsWith('-'),
      topicThreadId: String(r.topic_thread_id || ''),
      username: String(r.telegram_username || ''),
      groupTitle: String(r.group_title || ''),
      lastSeen: String(r.last_seen || ''),
    })),
  };
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatRpSimple(n: number): string {
  return `Rp${Math.round(Number(n || 0)).toLocaleString('id-ID')}`;
}

async function callTelegramApi(
  token: string,
  method: string,
  payload?: Record<string, unknown>,
  signal?: AbortSignal,
  timeoutMs = 15000,
): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onParentAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      throw new DOMException('Aborted', 'AbortError');
    }
    signal.addEventListener('abort', onParentAbort, { once: true });
  }

  try {
    const res = await fetch(`${TELEGRAM_API_BASE}/bot${encodeURIComponent(token)}/${method}`, {
      method: payload ? 'POST' : 'GET',
      headers: payload ? { 'Content-Type': 'application/json' } : undefined,
      body: payload ? JSON.stringify(payload) : undefined,
      signal: controller.signal,
    });
    const json = (await res.json().catch(() => null)) as any;
    if (!res.ok || !json?.ok) {
      throw new Error(json?.description || `Telegram API error (${res.status})`);
    }
    return json.result;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onParentAbort);
  }
}

async function safeSendMessage(
  token: string,
  payload: Record<string, unknown>,
  timeoutMs = 15000,
): Promise<any> {
  let reqPayload: Record<string, unknown> = { ...payload };
  const rawText = String(reqPayload.text || '');
  if (rawText.length > 4000) {
    reqPayload.text = `${rawText.slice(0, 3950)}\n...(dipotong karena melebihi batas Telegram)`;
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await callTelegramApi(token, 'sendMessage', reqPayload, undefined, timeoutMs);
    } catch (err: any) {
      const msg = String(err?.message || '').toLowerCase();
      if (reqPayload.message_thread_id !== undefined && (msg.includes('thread not found') || msg.includes('thread_not_found'))) {
        const next = { ...reqPayload };
        delete next.message_thread_id;
        reqPayload = next;
        continue;
      }
      if (reqPayload.reply_to_message_id !== undefined && (msg.includes('replied message not found') || msg.includes('reply_to_message'))) {
        const next = { ...reqPayload };
        delete next.reply_to_message_id;
        reqPayload = next;
        continue;
      }
      if (reqPayload.parse_mode !== undefined && (msg.includes("can't parse entities") || msg.includes('parse entities') || msg.includes('entity'))) {
        const next = { ...reqPayload };
        delete next.parse_mode;
        next.text = String(next.text || '').replace(/<[^>]+>/g, '');
        reqPayload = next;
        continue;
      }
      throw err;
    }
  }
  return await callTelegramApi(token, 'sendMessage', reqPayload, undefined, timeoutMs);
}

export async function testTelegramBotConnection(overrideToken?: string) {
  const token = String(overrideToken || '').trim() || getRawTelegramToken().token;
  if (!token) {
    throw new Error('Bot Token Telegram belum diisi.');
  }
  const me = await callTelegramApi(token, 'getMe', undefined, undefined, 10000);
  cachedBotUsername = String(me?.username || '');
  const wh = await callTelegramApi(token, 'getWebhookInfo', undefined, undefined, 8000).catch(() => null);
  return {
    ok: true,
    botId: me?.id,
    username: me?.username || '',
    firstName: me?.first_name || '',
    webhookUrl: String(wh?.url || ''),
    pendingUpdates: Number(wh?.pending_update_count || 0),
  };
}

export async function sendTelegramNetworkAlert(params: {
  title: string;
  lines: string[];
  chatIdOverride?: string;
  topicIdOverride?: string;
}): Promise<boolean> {
  const { token } = getRawTelegramToken();
  if (!token) return false;
  const target = getNetworkBotTarget();
  const allowed = parseAllowedChatIds(getSettingRow('telegram_allowed_chat_ids').plain);
  const chatId = String(params.chatIdOverride || '').trim() || target.chatId || allowed[0] || '';
  if (!chatId) return false;
  const rawTopic = String(params.topicIdOverride ?? '').trim() || target.topicId;
  const topicNum = Number(rawTopic || 0);
  const threadProps = Number.isInteger(topicNum) && topicNum > 0 ? { message_thread_id: topicNum } : {};

  const body = [`<b>${escapeHtml(params.title)}</b>`, ...params.lines.map((l) => escapeHtml(l))].join('\n');
  await safeSendMessage(token, {
    chat_id: chatId,
    ...threadProps,
    text: body,
    parse_mode: 'HTML',
  });
  logTelegramActivity({
    chatId,
    topicThreadId: rawTopic,
    topicLabel: 'bot_monitoring',
    actionTaken: 'NETWORK_ALERT',
    status: 'OK',
    detail: params.title,
  });
  return true;
}

registerNetworkAlertSender(sendTelegramNetworkAlert);

export async function sendTelegramVendorReminder(params: {
  html: string;
  chatIdOverride?: string;
  topicIdOverride?: string;
  detail?: string;
}): Promise<{ ok: boolean; chatId: string; topicId: string }> {
  const { token } = getRawTelegramToken();
  if (!token) return { ok: false, chatId: '', topicId: '' };
  const allowed = parseAllowedChatIds(getSettingRow('telegram_allowed_chat_ids').plain);
  const netTarget = getNetworkBotTarget();
  const chatId = String(params.chatIdOverride || '').trim() || netTarget.chatId || allowed[0] || '';
  if (!chatId) return { ok: false, chatId: '', topicId: '' };

  const reminderTopicId = getVendorReminderTopicSetting();
  const expenseTopicId = getSettingRow('telegram_expense_topic_id').plain.trim();
  const incomeTopicId = getSettingRow('telegram_income_topic_id').plain.trim();
  const rawTopic =
    String(params.topicIdOverride ?? '').trim() ||
    reminderTopicId ||
    expenseTopicId ||
    incomeTopicId ||
    netTarget.topicId ||
    '';
  const topicNum = Number(rawTopic || 0);
  const threadProps = Number.isInteger(topicNum) && topicNum > 0 ? { message_thread_id: topicNum } : {};

  await safeSendMessage(token, {
    chat_id: chatId,
    ...threadProps,
    text: params.html,
    parse_mode: 'HTML',
  });
  logTelegramActivity({
    chatId,
    topicThreadId: rawTopic,
    topicLabel: reminderTopicId && rawTopic === reminderTopicId ? 'bot_pengingat' : 'vendor_reminder',
    actionTaken: 'VENDOR_REMINDER',
    status: 'OK',
    detail: params.detail || 'Pengingat tagihan vendor tetap dikirim',
  });
  return { ok: true, chatId, topicId: rawTopic };
}

registerVendorReminderSender(sendTelegramVendorReminder);

export async function sendTelegramBackupDocument(params: {
  filename: string;
  gzBuffer: Buffer;
  caption: string;
  chatIdOverride?: string;
  threadIdOverride?: string;
}) {
  const { token } = getRawTelegramToken();
  if (!token) {
    throw new Error('Bot Token Telegram belum diisi. Atur terlebih dahulu di Integrasi → Bot Telegram.');
  }

  const configuredChat = String(
    params.chatIdOverride !== undefined
      ? params.chatIdOverride
      : getSettingRow('telegram_backup_chat_id').plain,
  ).trim();
  const fallbackAllowed = parseAllowedChatIds(getSettingRow('telegram_allowed_chat_ids').plain)[0] || '';
  const targetChatId = configuredChat || fallbackAllowed;

  if (!targetChatId) {
    throw new Error(
      'Chat ID tujuan backup Telegram belum tersedia. Isi Chat ID tujuan atau tambahkan minimal 1 Chat ID di pengaturan Bot Telegram.',
    );
  }
  if (!/^-?\d+$/.test(targetChatId)) {
    throw new Error('Format Chat ID tujuan backup Telegram tidak valid (harus berupa angka).');
  }

  const threadId = String(
    params.threadIdOverride !== undefined
      ? params.threadIdOverride
      : getSettingRow('telegram_backup_topic_id').plain,
  ).trim();
  if (threadId && !/^\d+$/.test(threadId)) {
    throw new Error('Topic Thread ID backup Telegram harus berupa angka positif.');
  }

  // Telegram Bot API standard upload limit is 50 MB
  if (params.gzBuffer.length > 48 * 1024 * 1024) {
    throw new Error('Ukuran file backup terkompresi melebihi batas upload Bot Telegram (48 MB).');
  }

  const form = new FormData();
  form.append('chat_id', targetChatId);
  if (threadId) {
    form.append('message_thread_id', threadId);
  }
  form.append(
    'document',
    new Blob([new Uint8Array(params.gzBuffer)], { type: 'application/gzip' }),
    params.filename,
  );
  form.append('caption', String(params.caption || '').slice(0, 1024));
  form.append('parse_mode', 'HTML');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const res = await fetch(`${TELEGRAM_API_BASE}/bot${encodeURIComponent(token)}/sendDocument`, {
      method: 'POST',
      body: form,
      signal: controller.signal,
    });
    const json = (await res.json().catch(() => null)) as any;
    if (!res.ok || !json?.ok) {
      const msg = json?.description || `Telegram sendDocument error (${res.status})`;
      logTelegramActivity({
        chatId: targetChatId,
        topicThreadId: threadId,
        topicLabel: 'backup',
        actionTaken: 'BACKUP_ERROR',
        status: 'ERROR',
        detail: msg,
      });
      throw new Error(msg);
    }

    logTelegramActivity({
      chatId: targetChatId,
      topicThreadId: threadId,
      topicLabel: 'backup',
      actionTaken: 'BACKUP_SENT',
      status: 'OK',
      detail: `${params.filename} (${Math.max(1, Math.round(params.gzBuffer.length / 1024))} KB)`,
    });

    return {
      chatId: targetChatId,
      threadId,
      messageId: Number(json?.result?.message_id || 0),
      compressedBytes: params.gzBuffer.length,
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      const msg = 'Waktu upload backup ke Telegram habis (timeout 45 detik).';
      logTelegramActivity({
        chatId: targetChatId,
        topicThreadId: threadId,
        topicLabel: 'backup',
        actionTaken: 'BACKUP_ERROR',
        status: 'ERROR',
        detail: msg,
      });
      throw new Error(msg);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function logTelegramActivity(params: {
  chatId: string;
  topicThreadId?: string;
  topicLabel?: string;
  userId?: string;
  username?: string;
  messageText?: string;
  actionTaken: string;
  status: 'OK' | 'BLOCKED' | 'ERROR';
  detail?: string;
  journalId?: number | null;
  journalNumber?: string;
}) {
  try {
    const db = getDb();
    db.prepare(
      `INSERT INTO telegram_bot_logs (chat_id, topic_thread_id, topic_label, telegram_user_id, telegram_username, message_text, action_taken, status, detail, journal_id, journal_number)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      params.chatId,
      params.topicThreadId || '',
      params.topicLabel || '',
      params.userId || '',
      params.username || '',
      String(params.messageText || '').slice(0, 500),
      params.actionTaken,
      params.status,
      String(params.detail || '').slice(0, 1000),
      params.journalId ?? null,
      params.journalNumber || '',
    );
  } catch (err) {
    console.error('Failed to log telegram bot activity:', err);
  }
}

function resolveTelegramActor(): {
  id: number;
  username: string;
  role: UserRole;
  permissions: RolePermissions;
} {
  const db = getDb();
  const configuredId = Number(getSettingRow('telegram_actor_user_id').plain || 0);
  let user: any = null;
  if (configuredId > 0) {
    user = db
      .prepare(`SELECT id, username, role, permissions_json, is_active FROM users WHERE id = ? AND is_active = 1`)
      .get(configuredId);
  }
  if (!user) {
    user = db
      .prepare(
        `SELECT id, username, role, permissions_json, is_active
         FROM users WHERE is_active = 1 AND role = 'SUPERADMIN'
         ORDER BY id ASC LIMIT 1`,
      )
      .get();
  }
  if (!user) {
    user = db
      .prepare(`SELECT id, username, role, permissions_json, is_active FROM users WHERE is_active = 1 ORDER BY id ASC LIMIT 1`)
      .get();
  }
  if (!user) {
    throw new Error('Tidak ada pengguna aktif di sistem untuk mencatat transaksi Telegram.');
  }
  const role = user.role as UserRole;
  return {
    id: Number(user.id),
    username: String(user.username || 'telegram-bot'),
    role,
    permissions: resolvePermissions(role, String(user.permissions_json || '')),
  };
}

async function downloadTelegramPhoto(
  token: string,
  fileId: string,
): Promise<{ base64: string; mimeType: string }> {
  let lastErr: any = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fileInfo = await callTelegramApi(token, 'getFile', { file_id: fileId }, undefined, 15000);
      const filePath = String(fileInfo?.file_path || '').trim();
      const fileSize = Number(fileInfo?.file_size || 0);

      if (!filePath || filePath.includes('..') || filePath.startsWith('/') || /^https?:/i.test(filePath) || !/^[a-zA-Z0-9_\-./]+$/.test(filePath)) {
        throw new Error('Path file foto Telegram tidak valid.');
      }
      if (fileSize > MAX_TELEGRAM_IMAGE_BYTES) {
        throw new Error('Ukuran foto terlalu besar (maksimal 5 MB).');
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      try {
        const res = await fetch(`${TELEGRAM_API_BASE}/file/bot${encodeURIComponent(token)}/${filePath}`, {
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`Gagal mengunduh foto dari Telegram (${res.status})`);
        }
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > MAX_TELEGRAM_IMAGE_BYTES) {
          throw new Error('Ukuran foto melebihi batas 5 MB.');
        }

        const lower = filePath.toLowerCase();
        const contentType = String(res.headers.get('content-type') || '').toLowerCase();
        let mimeType = 'image/jpeg';
        if (lower.endsWith('.png') || contentType.includes('image/png')) mimeType = 'image/png';
        else if (lower.endsWith('.webp') || contentType.includes('image/webp')) mimeType = 'image/webp';
        else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg') || contentType.includes('image/jpeg')) mimeType = 'image/jpeg';

        return {
          base64: buf.toString('base64'),
          mimeType,
        };
      } finally {
        clearTimeout(timer);
      }
    } catch (err: any) {
      lastErr = err;
      if (attempt === 0 && !String(err?.message || '').includes('terlalu besar')) {
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
      throw err;
    }
  }
  throw lastErr || new Error('Gagal mengunduh foto dari Telegram.');
}

function buildPreviewMessage(
  items: ParsedTransactionDraft[],
  provider: string,
  model: string,
  topicLabel?: string,
): string {
  const db = getDb();
  const coaRows = db.prepare(`SELECT id, code, name FROM coa_accounts`).all() as Array<{
    id: number;
    code: string;
    name: string;
  }>;
  const catRows = db.prepare(`SELECT id, name FROM expense_categories`).all() as Array<{ id: number; name: string }>;
  const pmRows = db.prepare(`SELECT id, name FROM payment_methods`).all() as Array<{ id: number; name: string }>;

  const coaMap = new Map(coaRows.map((c) => [c.id, `${c.code} ${c.name}`]));
  const catMap = new Map(catRows.map((c) => [c.id, c.name]));
  const pmMap = new Map(pmRows.map((p) => [p.id, p.name]));

  const topicTag =
    topicLabel === 'bot_pemasukan'
      ? ' · Topic <b>bot_pemasukan</b> (Khusus Pemasukan)'
      : topicLabel === 'bot_pengeluaran'
      ? ' · Topic <b>bot_pengeluaran</b> (Khusus Pengeluaran)'
      : '';

  const lines: string[] = [
    `<b>Pratinjau Transaksi AI</b> (${escapeHtml(provider)} · ${escapeHtml(model)})${topicTag}`,
    `Ditemukan <b>${items.length}</b> transaksi. Periksa lalu klik <b>Simpan &amp; Jurnal</b>:`,
    '',
  ];

  items.forEach((it, idx) => {
    const typeLabel =
      it.entry_type === 'PENGELUARAN'
        ? '🔴 PENGELUARAN'
        : it.entry_type === 'PEMBAYARAN_PELANGGAN'
        ? '🔵 BAYAR PELANGGAN'
        : '🟢 PEMASUKAN UMUM';
    lines.push(`<b>${idx + 1}. ${typeLabel}</b> — <b>${formatRpSimple(it.amount)}</b>`);
    lines.push(`• Ket: ${escapeHtml(it.description)}`);
    lines.push(`• Tgl: ${escapeHtml(it.transaction_date)}`);
    if (it.party_name) lines.push(`• Pihak: ${escapeHtml(it.party_name)}`);
    if (it.entry_type === 'PENGELUARAN') {
      const catLabel = it.category_id ? catMap.get(it.category_id) || '-' : '-';
      const srcLabel =
        it.payment_status === 'BELUM_DIBAYAR'
          ? 'Hutang Vendor (Belum Dibayar)'
          : it.cash_coa_id
          ? coaMap.get(it.cash_coa_id) || '-'
          : '-';
      lines.push(`• Kategori: ${escapeHtml(catLabel)}`);
      lines.push(`• Sumber Dana: ${escapeHtml(srcLabel)}`);
    } else if (it.entry_type === 'PEMASUKAN_UMUM') {
      const dstLabel = it.cash_coa_id ? coaMap.get(it.cash_coa_id) || '-' : '-';
      const revLabel = it.target_coa_id ? coaMap.get(it.target_coa_id) || '-' : '-';
      lines.push(`• Masuk Ke: ${escapeHtml(dstLabel)}`);
      lines.push(`• Akun Pendapatan: ${escapeHtml(revLabel)}`);
    } else {
      const pmLabel = it.payment_method_id ? pmMap.get(it.payment_method_id) || '-' : '-';
      lines.push(`• Metode: ${escapeHtml(pmLabel)} (Status: Menunggu Verifikasi)`);
      if (it.invoice_ids.length > 0) {
        lines.push(`• Tagihan Terkait: ${it.invoice_ids.length} invoice`);
      }
    }
    if (it.confidence_note) {
      lines.push(`• Catatan AI: <i>${escapeHtml(it.confidence_note)}</i>`);
    }
    lines.push('');
  });

  return lines.join('\n').trim();
}

function buildBalancesMessage(): string {
  const db = getDb();
  const tb = getTrialBalance(db);
  const cashRows = tb.rows.filter((r) => r.code.startsWith('110'));
  const totalExclClearing = cashRows
    .filter((r) => r.code !== '1105')
    .reduce((s, r) => s + Number(r.net_balance || 0), 0);

  const lines = ['<b>Saldo Kas &amp; Bank Saat Ini</b>', ''];
  for (const r of cashRows) {
    lines.push(`• <code>${escapeHtml(r.code)}</code> ${escapeHtml(r.name)}: <b>${formatRpSimple(r.net_balance)}</b>`);
  }
  lines.push('');
  lines.push(`Total Kas/Bank (non-Clearing): <b>${formatRpSimple(totalExclClearing)}</b>`);
  return lines.join('\n');
}

function buildSummaryMessage(): string {
  const db = getDb();
  const today = getJakartaTodayYmd();
  const month = getJakartaCurrentMonthYm();

  const expToday = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) as total, COUNT(*) as cnt
       FROM expenses WHERE status = 'TERCATAT' AND transaction_date = ?`,
    )
    .get(today) as { total: number; cnt: number };

  const expMonth = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) as total, COUNT(*) as cnt
       FROM expenses WHERE status = 'TERCATAT' AND accounting_period = ?`,
    )
    .get(month) as { total: number; cnt: number };

  const incOtherToday = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) as total, COUNT(*) as cnt
       FROM other_incomes WHERE status = 'TERCATAT' AND transaction_date = ?`,
    )
    .get(today) as { total: number; cnt: number };

  const incOtherMonth = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) as total, COUNT(*) as cnt
       FROM other_incomes WHERE status = 'TERCATAT' AND accounting_period = ?`,
    )
    .get(month) as { total: number; cnt: number };

  const manualToday = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) as total
       FROM manual_payments WHERE verification_status = 'TERVERIFIKASI' AND payment_date = ?`,
    )
    .get(today) as { total: number };

  const manualMonth = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) as total
       FROM manual_payments WHERE verification_status = 'TERVERIFIKASI' AND substr(payment_date, 1, 7) = ?`,
    )
    .get(month) as { total: number };

  const tripayToday = db
    .prepare(
      `SELECT COALESCE(SUM(amount_received), 0) as total
       FROM tripay_transactions WHERE status = 'PAID' AND substr(COALESCE(NULLIF(paid_time, ''), created_time), 1, 10) = ?`,
    )
    .get(today) as { total: number };

  const tripayMonth = db
    .prepare(
      `SELECT COALESCE(SUM(amount_received), 0) as total
       FROM tripay_transactions WHERE status = 'PAID' AND substr(COALESCE(NULLIF(paid_time, ''), created_time), 1, 7) = ?`,
    )
    .get(month) as { total: number };

  const totalInToday = roundMoney(incOtherToday.total + manualToday.total + tripayToday.total);
  const totalInMonth = roundMoney(incOtherMonth.total + manualMonth.total + tripayMonth.total);

  return [
    `<b>Ringkasan Kas Keuangan</b>`,
    '',
    `<b>Hari Ini (${escapeHtml(today)})</b>`,
    `• Pemasukan: <b>${formatRpSimple(totalInToday)}</b> (Pemasukan Umum ${formatRpSimple(incOtherToday.total)})`,
    `• Pengeluaran: <b>${formatRpSimple(expToday.total)}</b> (${expToday.cnt} transaksi)`,
    '',
    `<b>Bulan Ini (${escapeHtml(month)})</b>`,
    `• Pemasukan: <b>${formatRpSimple(totalInMonth)}</b>`,
    `• Pengeluaran: <b>${formatRpSimple(expMonth.total)}</b> (${expMonth.cnt} transaksi)`,
  ].join('\n');
}

async function handleIncomingMessage(token: string, message: any, isEdited = false) {
  const chatId = String(message?.chat?.id ?? '');
  const messageId = Number(message?.message_id || 0);
  const editDate = Number(message?.edit_date || 0);
  const chatType = String(message?.chat?.type || 'private');
  const isGroup = chatType === 'group' || chatType === 'supergroup';
  const chatTitle = String(message?.chat?.title || '').trim();
  const threadIdNum = Number(message?.message_thread_id || 0);
  const threadId = threadIdNum > 0 ? String(threadIdNum) : '';
  const threadProps = threadIdNum > 0 && (message?.is_topic_message || threadIdNum > 1) ? { message_thread_id: threadIdNum } : {};
  const fromId = String(message?.from?.id ?? chatId);
  const username = String(message?.from?.username || message?.from?.first_name || '');
  const rawText = String(message?.text || message?.caption || '').trim();
  const photos = Array.isArray(message?.photo) ? message.photo : [];
  const docMime = String(message?.document?.mime_type || '').toLowerCase();
  const imageDocFileId =
    photos.length === 0 && docMime.startsWith('image/') && message?.document?.file_id
      ? String(message.document.file_id)
      : '';
  const hasImage = photos.length > 0 || Boolean(imageDocFileId);
  const detectedTopicName = String(
    message?.forum_topic_created?.name ||
      message?.forum_topic_edited?.name ||
      message?.reply_to_message?.forum_topic_created?.name ||
      '',
  ).trim();

  if (!chatId) return;
  if (isEdited) {
    // Only re-handle edits when there is usable content (photo/doc/text) and new edit timestamp
    if ((!rawText && !hasImage) || (messageId > 0 && !rememberBounded(processedEditedMessageKeys, `${chatId}:${messageId}:${editDate}`))) {
      return;
    }
    // Skip edited messages if bot already has a recent draft for the same raw text
    if (rawText) {
      const dbEditChk = getDb();
      const existingDraft = dbEditChk
        .prepare(
          `SELECT id FROM telegram_pending_drafts
           WHERE chat_id = ? AND raw_text = ? AND status IN ('PENDING', 'CONFIRMED')
             AND datetime(created_at) >= datetime('now', '-6 hours')
           LIMIT 1`,
        )
        .get(chatId, rawText);
      if (existingDraft) return;
    }
  } else if (messageId > 0 && !rememberBounded(processedMessageKeys, `${chatId}:${messageId}`)) {
    return;
  }

  // Handle Telegram group → supergroup upgrade (changes chat_id to -100...)
  const migratedToChatId = message?.migrate_to_chat_id ? String(message.migrate_to_chat_id) : '';
  if (migratedToChatId && /^-?\d+$/.test(migratedToChatId)) {
    const curAllowed = parseAllowedChatIds(getSettingRow('telegram_allowed_chat_ids').plain);
    if (curAllowed.includes(chatId) && !curAllowed.includes(migratedToChatId)) {
      curAllowed.push(migratedToChatId);
      upsertPlainSetting('telegram_allowed_chat_ids', curAllowed.join(','));
      logTelegramActivity({
        chatId: migratedToChatId,
        userId: fromId,
        username,
        actionTaken: 'GROUP_MIGRATED',
        status: 'OK',
        detail: `Grup upgrade ke supergroup: ${chatId} → ${migratedToChatId} (otomatis diizinkan)`,
      });
    }
    return;
  }

  if (
    isGroup &&
    (message?.group_chat_created ||
      message?.supergroup_chat_created ||
      (Array.isArray(message?.new_chat_members) && message.new_chat_members.length > 0))
  ) {
    logTelegramActivity({
      chatId,
      topicThreadId: threadId,
      topicLabel: detectedTopicName || 'group',
      userId: fromId,
      username,
      messageText: rawText || '[Bot ditambahkan ke grup]',
      actionTaken: 'GROUP_DETECTED',
      status: 'OK',
      detail: chatTitle ? `Grup: ${chatTitle}` : 'Grup Telegram terdeteksi',
    });
  }

  const allowed = new Set(parseAllowedChatIds(getSettingRow('telegram_allowed_chat_ids').plain));
  const isAuthorized = allowed.has(chatId) || allowed.has(fromId);

  if (!isAuthorized) {
    logTelegramActivity({
      chatId,
      topicThreadId: threadId,
      topicLabel: detectedTopicName,
      userId: fromId,
      username,
      messageText: rawText || (photos.length > 0 ? '[Foto Nota/Transfer]' : ''),
      actionTaken: 'UNAUTHORIZED',
      status: 'BLOCKED',
      detail: chatTitle
        ? `Grup: ${chatTitle}`
        : 'Chat/User ID belum masuk daftar izin (telegram_allowed_chat_ids).',
    });

    if (chatType === 'private' || rawText.startsWith('/')) {
      const reply = [
        `<b>Akses Bot Belum Diizinkan</b>`,
        `Chat ID ini: <code>${escapeHtml(chatId)}</code>`,
        fromId !== chatId ? `User ID Anda: <code>${escapeHtml(fromId)}</code>` : '',
        threadId ? `Topic Thread ID: <code>${escapeHtml(threadId)}</code>` : '',
        '',
        'Kirim Chat ID di atas ke Superadmin atau klik <b>+ Izinkan</b> pada panel Pengaturan Bot Telegram di web Joyonet Ledger.',
      ]
        .filter(Boolean)
        .join('\n');
      await callTelegramApi(token, 'sendMessage', {
        chat_id: chatId,
        ...threadProps,
        text: reply,
        parse_mode: 'HTML',
      }).catch(() => {});
    }
    return;
  }

  // Auto-bind forum topic IDs when topic name matches bot_pemasukan / bot_pengeluaran
  if (isGroup && threadId && detectedTopicName) {
    const normTopic = detectedTopicName.toLowerCase().replace(/\s+/g, '_');
    const curIncome = getSettingRow('telegram_income_topic_id').plain.trim();
    const curExpense = getSettingRow('telegram_expense_topic_id').plain.trim();
    if ((normTopic === 'bot_pemasukan' || normTopic === 'pemasukan') && curIncome !== threadId) {
      upsertPlainSetting('telegram_income_topic_id', threadId);
      logTelegramActivity({
        chatId,
        topicThreadId: threadId,
        topicLabel: 'bot_pemasukan',
        userId: fromId,
        username,
        messageText: detectedTopicName,
        actionTaken: 'AUTO_BIND_TOPIC',
        status: 'OK',
        detail: `Otomatis menetapkan Thread ID ${threadId} sebagai bot_pemasukan`,
      });
      if (message?.forum_topic_created) {
        await callTelegramApi(token, 'sendMessage', {
          chat_id: chatId,
          ...threadProps,
          text: `✅ Topic <b>${escapeHtml(detectedTopicName)}</b> (ID: <code>${escapeHtml(threadId)}</code>) otomatis terhubung sebagai kanal <b>bot_pemasukan</b> (khusus input Pemasukan).`,
          parse_mode: 'HTML',
        }).catch(() => {});
        return;
      }
    } else if ((normTopic === 'bot_pengeluaran' || normTopic === 'pengeluaran') && curExpense !== threadId) {
      upsertPlainSetting('telegram_expense_topic_id', threadId);
      logTelegramActivity({
        chatId,
        topicThreadId: threadId,
        topicLabel: 'bot_pengeluaran',
        userId: fromId,
        username,
        messageText: detectedTopicName,
        actionTaken: 'AUTO_BIND_TOPIC',
        status: 'OK',
        detail: `Otomatis menetapkan Thread ID ${threadId} sebagai bot_pengeluaran`,
      });
      if (message?.forum_topic_created) {
        await callTelegramApi(token, 'sendMessage', {
          chat_id: chatId,
          ...threadProps,
          text: `✅ Topic <b>${escapeHtml(detectedTopicName)}</b> (ID: <code>${escapeHtml(threadId)}</code>) otomatis terhubung sebagai kanal <b>bot_pengeluaran</b> (khusus input Pengeluaran).`,
          parse_mode: 'HTML',
        }).catch(() => {});
        return;
      }
    } else if (
      ['bot_jaringan', 'jaringan', 'monitoring', 'noc', 'bot_monitoring'].includes(normTopic) &&
      getNetworkBotTarget().topicId !== threadId
    ) {
      bindNetworkBotTopic(chatId, threadId);
      logTelegramActivity({
        chatId,
        topicThreadId: threadId,
        topicLabel: 'bot_monitoring',
        userId: fromId,
        username,
        messageText: detectedTopicName,
        actionTaken: 'AUTO_BIND_TOPIC',
        status: 'OK',
        detail: `Otomatis menetapkan Thread ID ${threadId} sebagai bot_monitoring`,
      });
      if (message?.forum_topic_created) {
        await safeSendMessage(token, {
          chat_id: chatId,
          ...threadProps,
          text: `✅ Topic <b>${escapeHtml(detectedTopicName)}</b> (ID: <code>${escapeHtml(threadId)}</code>) otomatis terhubung sebagai kanal <b>bot_monitoring</b> (alert ISP/router/PPPoE &amp; perintah /isp, /olt, /offline, /rekap).`,
          parse_mode: 'HTML',
        }).catch(() => {});
        return;
      }
    } else if (
      ['bot_pengingat', 'pengingat', 'vendor_reminder', 'tagihan_vendor'].includes(normTopic) &&
      getVendorReminderTopicSetting() !== threadId
    ) {
      saveVendorReminderTopicSetting(threadId);
      logTelegramActivity({
        chatId,
        topicThreadId: threadId,
        topicLabel: 'bot_pengingat',
        userId: fromId,
        username,
        messageText: detectedTopicName,
        actionTaken: 'AUTO_BIND_TOPIC',
        status: 'OK',
        detail: `Otomatis menetapkan Thread ID ${threadId} sebagai bot_pengingat`,
      });
      if (message?.forum_topic_created) {
        await safeSendMessage(token, {
          chat_id: chatId,
          ...threadProps,
          text: `✅ Topic <b>${escapeHtml(detectedTopicName)}</b> (ID: <code>${escapeHtml(threadId)}</code>) otomatis terhubung sebagai kanal <b>bot_pengingat</b> (pengingat tagihan vendor tetap: PLN, kost, bandwidth, dll).`,
          parse_mode: 'HTML',
        }).catch(() => {});
        return;
      }
    }
  }

  const lowerCmd = rawText.split(/\s+/)[0]?.split('@')[0]?.toLowerCase() || '';

  try {

  if (lowerCmd === '/set_pemasukan') {
    if (!threadId) {
      await callTelegramApi(token, 'sendMessage', {
        chat_id: chatId,
        ...threadProps,
        text: '⚠️ Jalankan perintah <code>/set_pemasukan</code> di dalam topic <b>bot_pemasukan</b> pada grup Telegram Anda.',
        parse_mode: 'HTML',
      });
      return;
    }
    upsertPlainSetting('telegram_income_topic_id', threadId);
    logTelegramActivity({
      chatId,
      topicThreadId: threadId,
      topicLabel: 'bot_pemasukan',
      userId: fromId,
      username,
      messageText: rawText,
      actionTaken: 'BIND_INCOME_TOPIC',
      status: 'OK',
      detail: `Thread ID ${threadId} ditetapkan sebagai bot_pemasukan`,
    });
    await callTelegramApi(token, 'sendMessage', {
      chat_id: chatId,
      ...threadProps,
      text: `✅ Topic ini (Thread ID: <code>${escapeHtml(threadId)}</code>) berhasil ditetapkan sebagai <b>bot_pemasukan</b>.\nSemua teks &amp; foto nota di topic ini akan otomatis dicatat sebagai <b>Pemasukan</b>.`,
      parse_mode: 'HTML',
    });
    return;
  }

  if (lowerCmd === '/set_pengeluaran') {
    if (!threadId) {
      await callTelegramApi(token, 'sendMessage', {
        chat_id: chatId,
        ...threadProps,
        text: '⚠️ Jalankan perintah <code>/set_pengeluaran</code> di dalam topic <b>bot_pengeluaran</b> pada grup Telegram Anda.',
        parse_mode: 'HTML',
      });
      return;
    }
    upsertPlainSetting('telegram_expense_topic_id', threadId);
    logTelegramActivity({
      chatId,
      topicThreadId: threadId,
      topicLabel: 'bot_pengeluaran',
      userId: fromId,
      username,
      messageText: rawText,
      actionTaken: 'BIND_EXPENSE_TOPIC',
      status: 'OK',
      detail: `Thread ID ${threadId} ditetapkan sebagai bot_pengeluaran`,
    });
    await callTelegramApi(token, 'sendMessage', {
      chat_id: chatId,
      ...threadProps,
      text: `✅ Topic ini (Thread ID: <code>${escapeHtml(threadId)}</code>) berhasil ditetapkan sebagai <b>bot_pengeluaran</b>.\nSemua teks &amp; foto nota di topic ini akan otomatis dicatat sebagai <b>Pengeluaran</b>.`,
      parse_mode: 'HTML',
    });
    return;
  }

  if (lowerCmd === '/set_monitoring' || lowerCmd === '/set_jaringan') {
    if (!threadId) {
      await callTelegramApi(token, 'sendMessage', {
        chat_id: chatId,
        ...threadProps,
        text: '⚠️ Jalankan perintah <code>/set_monitoring</code> di dalam topic khusus monitoring (mis. <b>bot_monitoring</b>) pada grup Telegram Anda.',
        parse_mode: 'HTML',
      });
      return;
    }
    bindNetworkBotTopic(chatId, threadId);
    logTelegramActivity({
      chatId,
      topicThreadId: threadId,
      topicLabel: 'bot_monitoring',
      userId: fromId,
      username,
      messageText: rawText,
      actionTaken: 'BIND_NETWORK_TOPIC',
      status: 'OK',
      detail: `Chat ${chatId} Thread ID ${threadId} ditetapkan sebagai bot_monitoring`,
    });
    await callTelegramApi(token, 'sendMessage', {
      chat_id: chatId,
      ...threadProps,
      text: `✅ Topic ini (Thread ID: <code>${escapeHtml(threadId)}</code>) berhasil ditetapkan sebagai <b>bot_monitoring</b>.\nSemua peringatan ISP loss, router down, PPPoE offline &amp; perintah <code>/isp</code>, <code>/olt</code>, <code>/offline</code>, <code>/isolir</code>, <code>/cek</code>, <code>/rekap</code> diarahkan ke topic ini.`,
      parse_mode: 'HTML',
    });
    return;
  }

  const incomeTopicId = getSettingRow('telegram_income_topic_id').plain.trim();
  const expenseTopicId = getSettingRow('telegram_expense_topic_id').plain.trim();
  const reminderTopicId = getVendorReminderTopicSetting();
  const networkTopicId = getNetworkBotTarget().topicId;
  const topicStrict = getSettingRow('telegram_topic_strict').plain !== 'false';
  const currentTopicRole =
    threadId && networkTopicId && threadId === networkTopicId
      ? 'bot_monitoring'
      : threadId && reminderTopicId && threadId === reminderTopicId
      ? 'bot_pengingat'
      : threadId && incomeTopicId && threadId === incomeTopicId
      ? 'bot_pemasukan'
      : threadId && expenseTopicId && threadId === expenseTopicId
      ? 'bot_pengeluaran'
      : '';

  if (lowerCmd === '/start' || lowerCmd === '/help') {
    const helpText = [
      `<b>Asisten Pembukuan &amp; Monitoring Joyonet Ledger</b>`,
      '',
      'Kirim pesan teks atau <b>foto nota/bukti transfer</b> di topic keuangan, atau pantau sistem di topic <b>bot_monitoring</b>.',
      '',
      '<b>Mode Topic Grup Terpisah:</b>',
      `• Topic <b>bot_pemasukan</b>${incomeTopicId ? ` (ID <code>${escapeHtml(incomeTopicId)}</code>)` : ' (belum diset — ketik /set_pemasukan)'}: input Pemasukan`,
      `• Topic <b>bot_pengeluaran</b>${expenseTopicId ? ` (ID <code>${escapeHtml(expenseTopicId)}</code>)` : ' (belum diset — ketik /set_pengeluaran)'}: input Pengeluaran`,
      `• Topic <b>bot_monitoring</b>${networkTopicId ? ` (ID <code>${escapeHtml(networkTopicId)}</code>)` : ' (belum diset — ketik /set_monitoring)'}: alert &amp; cek monitoring`,
      `• Topic <b>bot_pengingat</b>${reminderTopicId ? ` (ID <code>${escapeHtml(reminderTopicId)}</code>)` : ' (belum diset — ketik /set_pengingat)'}: pengingat tagihan vendor`,
      '',
      '<b>Perintah Monitoring:</b>',
      '/set_monitoring — Tetapkan topic aktif sebagai bot_monitoring (alias: /set_jaringan)',
      '/isp — Status 2 ISP, packet loss &amp; CCR2004',
      '/olt — Status 3 OLT &amp; ringkasan port PON',
      '/redaman [pon1|nama] — Cek redaman ONU lemah/kritis',
      '/offline — Daftar PPPoE offline',
      '/isolir — Daftar akun profil isolir',
      '/cek &lt;nama&gt; — Cek status PPPoE &amp; redaman OLT',
      '/rekap — Ringkasan monitoring saat ini',
      '/alert on|off — Nyalakan / matikan notif otomatis (alias: /mute, /unmute)',
      '',
      '<b>Perintah Keuangan:</b>',
      '/vendor — Cek jadwal &amp; status tagihan vendor tetap (PLN, kost, bandwidth)',
      '/set_pengingat — Tetapkan topic aktif sebagai pengingat tagihan vendor',
      '/set_pemasukan · /set_pengeluaran · /saldo · /ringkasan · /myid',
    ].join('\n');
    await safeSendMessage(token, { chat_id: chatId, ...threadProps, text: helpText, parse_mode: 'HTML' });
    logTelegramActivity({
      chatId,
      topicThreadId: threadId,
      topicLabel: currentTopicRole,
      userId: fromId,
      username,
      messageText: rawText,
      actionTaken: 'COMMAND_HELP',
      status: 'OK',
    });
    return;
  }

  if (lowerCmd === '/myid') {
    await safeSendMessage(token, {
      chat_id: chatId,
      ...threadProps,
      text: [
        `Chat ID: <code>${escapeHtml(chatId)}</code>`,
        `User ID: <code>${escapeHtml(fromId)}</code>`,
        chatTitle ? `Nama Grup: <b>${escapeHtml(chatTitle)}</b>` : '',
        threadId ? `Topic Thread ID: <code>${escapeHtml(threadId)}</code>` : 'Topic Thread ID: <i>(bukan topic forum)</i>',
        currentTopicRole ? `Fungsi Topic: <b>${escapeHtml(currentTopicRole)}</b>` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      parse_mode: 'HTML',
    });
    logTelegramActivity({
      chatId,
      topicThreadId: threadId,
      topicLabel: currentTopicRole || (isGroup ? 'group' : 'private'),
      userId: fromId,
      username,
      messageText: rawText,
      actionTaken: 'COMMAND_MYID',
      status: 'OK',
      detail: chatTitle ? `Grup: ${chatTitle}` : '',
    });
    return;
  }

  if (lowerCmd === '/saldo') {
    await safeSendMessage(token, {
      chat_id: chatId,
      ...threadProps,
      text: buildBalancesMessage(),
      parse_mode: 'HTML',
    });
    logTelegramActivity({
      chatId,
      topicThreadId: threadId,
      topicLabel: currentTopicRole,
      userId: fromId,
      username,
      messageText: rawText,
      actionTaken: 'COMMAND_SALDO',
      status: 'OK',
    });
    return;
  }

  if (lowerCmd === '/ringkasan') {
    await safeSendMessage(token, {
      chat_id: chatId,
      ...threadProps,
      text: buildSummaryMessage(),
      parse_mode: 'HTML',
    });
    logTelegramActivity({
      chatId,
      topicThreadId: threadId,
      topicLabel: currentTopicRole,
      userId: fromId,
      username,
      messageText: rawText,
      actionTaken: 'COMMAND_RINGKASAN',
      status: 'OK',
    });
    return;
  }

  if (lowerCmd === '/set_pengingat') {
    if (!threadId) {
      await safeSendMessage(token, {
        chat_id: chatId,
        ...threadProps,
        text: '⚠️ Jalankan perintah <code>/set_pengingat</code> di dalam topic khusus pengingat tagihan vendor pada grup Telegram Anda.',
        parse_mode: 'HTML',
      });
      return;
    }
    saveVendorReminderTopicSetting(threadId);
    logTelegramActivity({
      chatId,
      topicThreadId: threadId,
      topicLabel: 'bot_pengingat',
      userId: fromId,
      username,
      messageText: rawText,
      actionTaken: 'BIND_REMINDER_TOPIC',
      status: 'OK',
      detail: `Thread ID ${threadId} ditetapkan sebagai topic pengingat vendor tetap`,
    });
    await safeSendMessage(token, {
      chat_id: chatId,
      ...threadProps,
      text: `✅ Topic ini (Thread ID: <code>${escapeHtml(threadId)}</code>) berhasil ditetapkan sebagai tujuan <b>Pengingat Pembayaran Vendor Tetap</b> (PLN, kost, bandwidth, dll).`,
      parse_mode: 'HTML',
    });
    return;
  }

  if (lowerCmd === '/vendor' || lowerCmd === '/tagihan_vendor' || lowerCmd === '/jadwal_bayar') {
    const items = listVendorBillReminders();
    await safeSendMessage(token, {
      chat_id: chatId,
      ...threadProps,
      text: formatVendorReminderTelegramHtml(items, 'Jadwal Tagihan Vendor Tetap'),
      parse_mode: 'HTML',
    });
    logTelegramActivity({
      chatId,
      topicThreadId: threadId,
      topicLabel: currentTopicRole,
      userId: fromId,
      username,
      messageText: rawText,
      actionTaken: 'COMMAND_VENDOR',
      status: 'OK',
    });
    return;
  }

  // Toggle live Telegram monitoring alerts ON/OFF (/alert on, /alert off, /mute, /unmute)
  if (lowerCmd === '/alert' || lowerCmd === '/mute' || lowerCmd === '/unmute') {
    const arg = rawText.replace(/^\/\S+\s*/, '').trim().toLowerCase();
    const replyToId = Number(message?.message_id || 0);
    let replyText = '';
    let actionTaken = 'COMMAND_ALERT_STATUS';

    if (lowerCmd === '/mute' || (lowerCmd === '/alert' && ['off', 'mati', 'stop', 'pause', 'mute', '0'].includes(arg))) {
      setTelegramAlertsEnabled(false, username ? `TG:${username}` : 'TELEGRAM_BOT');
      actionTaken = 'COMMAND_ALERT_OFF';
      replyText = [
        '🔕 <b>Alert monitoring Telegram DIMATIKAN (Dijeda).</b>',
        'Notifikasi otomatis ISP, router &amp; PPPoE tidak akan dikirim agar tidak spam.',
        'Perintah cek manual (<code>/isp</code>, <code>/olt</code>, <code>/rekap</code>) tetap aktif.',
        'Ketik <code>/alert on</code> (atau <code>/unmute</code>) untuk mengaktifkan lagi.',
      ].join('\n');
    } else if (
      lowerCmd === '/unmute' ||
      (lowerCmd === '/alert' && ['on', 'nyala', 'aktif', 'start', 'resume', 'unmute', '1'].includes(arg))
    ) {
      setTelegramAlertsEnabled(true, username ? `TG:${username}` : 'TELEGRAM_BOT');
      actionTaken = 'COMMAND_ALERT_ON';
      replyText = [
        '🔔 <b>Alert monitoring Telegram DIAKTIFKAN kembali.</b>',
        'Notifikasi otomatis akan dikirim sesuai aturan &amp; jam hening di web Monitoring.',
        'Ketik <code>/alert off</code> (atau <code>/mute</code>) kapan saja untuk menjeda lagi.',
      ].join('\n');
    } else {
      const enabled = getTelegramAlertsEnabled();
      replyText = [
        enabled
          ? '🔔 Status alert otomatis saat ini: <b>ON (Aktif)</b>'
          : '🔕 Status alert otomatis saat ini: <b>OFF (Dijeda)</b>',
        'Gunakan <code>/alert off</code> (<code>/mute</code>) untuk mematikan atau <code>/alert on</code> (<code>/unmute</code>) untuk menyalakan.',
      ].join('\n');
    }

    await safeSendMessage(token, {
      chat_id: chatId,
      ...threadProps,
      ...(replyToId > 0 ? { reply_to_message_id: replyToId } : {}),
      text: replyText,
      parse_mode: 'HTML',
    });
    logTelegramActivity({
      chatId,
      topicThreadId: threadId,
      topicLabel: currentTopicRole || 'bot_monitoring',
      userId: fromId,
      username,
      messageText: rawText,
      actionTaken,
      status: 'OK',
    });
    return;
  }

  // Network monitoring commands (work in bot_monitoring topic or private chat)
  if (['/isp', '/olt', '/redaman', '/offline', '/rekap', '/isolir', '/cek'].includes(lowerCmd)) {
    const arg = rawText.replace(/^\/\S+\s*/, '');
    const reply = formatNetworkBotReply(lowerCmd, arg);
    if (reply) {
      const replyToId = Number(message?.message_id || 0);
      await safeSendMessage(token, {
        chat_id: chatId,
        ...threadProps,
        ...(replyToId > 0 ? { reply_to_message_id: replyToId } : {}),
        text: [`<b>${escapeHtml(reply.title)}</b>`, ...reply.lines.map((l) => escapeHtml(l))].join('\n'),
        parse_mode: 'HTML',
      });
      logTelegramActivity({
        chatId,
        topicThreadId: threadId,
        topicLabel: currentTopicRole || 'bot_monitoring',
        userId: fromId,
        username,
        messageText: rawText,
        actionTaken: `COMMAND_${lowerCmd.slice(1).toUpperCase()}`,
        status: 'OK',
      });
      return;
    }
  }

  if (!rawText && !hasImage) return;

  // Never send chatter inside bot_monitoring or bot_pengingat topic to the AI accounting parser
  if (currentTopicRole === 'bot_monitoring' || currentTopicRole === 'bot_pengingat') {
    return;
  }

  // Determine topic mode (bot_pemasukan vs bot_pengeluaran)
  let topicMode: AiTopicMode = 'AUTO';
  let topicLabel = currentTopicRole || (threadId ? detectedTopicName || `topic:${threadId}` : isGroup ? 'group' : 'private');

  if (currentTopicRole === 'bot_pemasukan') {
    topicMode = 'INCOME_ONLY';
    topicLabel = 'bot_pemasukan';
  } else if (currentTopicRole === 'bot_pengeluaran') {
    topicMode = 'EXPENSE_ONLY';
    topicLabel = 'bot_pengeluaran';
  } else if (isGroup && topicStrict && (incomeTopicId || expenseTopicId || networkTopicId || reminderTopicId)) {
    // Throttle diagnostic log (once per 60s per chat:thread) so admin knows if topic ID drifted
    const key = `${chatId}:${threadId || 'general'}`;
    const lastAt = topicIgnoreLogAt.get(key) || 0;
    if (Date.now() - lastAt > 60_000) {
      topicIgnoreLogAt.set(key, Date.now());
      logTelegramActivity({
        chatId,
        topicThreadId: threadId,
        topicLabel: detectedTopicName || (threadId ? `topic:${threadId}` : 'general'),
        userId: fromId,
        username,
        messageText: rawText || '[Foto]',
        actionTaken: 'TOPIC_IGNORED',
        status: 'BLOCKED',
        detail: `Diabaikan karena Mode Topic Ketat aktif & Thread ID "${threadId || 'general'}" belum terhubung ke bot_pemasukan/bot_pengeluaran. Jalankan /set_pemasukan atau /set_pengeluaran di topic tersebut.`,
      });
    }
    return;
  }

  const aiDedupeKey =
    !hasImage && rawText
      ? `${chatId}:${threadId}:${fromId}:${rawText.toLowerCase().replace(/\s+/g, ' ')}`
      : hasImage
      ? `${chatId}:${threadId}:${messageId}:img`
      : '';

  if (aiDedupeKey) {
    if (inFlightAiKeys.has(aiDedupeKey)) {
      if (!isEdited) {
        await safeSendMessage(token, {
          chat_id: chatId,
          ...threadProps,
          text: '⏳ Pesan transaksi yang sama masih sedang dianalisis AI, mohon tunggu sebentar...',
          reply_to_message_id: message.message_id,
        }).catch(() => {});
      }
      return;
    }

    if (!hasImage && rawText) {
      const dbCheck = getDb();
      const recentPending = dbCheck
        .prepare(
          `SELECT id FROM telegram_pending_drafts
           WHERE chat_id = ? AND telegram_user_id = ? AND raw_text = ? AND status = 'PENDING'
             AND datetime(created_at) >= datetime('now', '-45 seconds')
           ORDER BY id DESC LIMIT 1`,
        )
        .get(chatId, fromId, rawText) as { id: number } | undefined;
      if (recentPending) {
        await safeSendMessage(token, {
          chat_id: chatId,
          ...threadProps,
          text: 'ℹ️ Pratinjau untuk pesan transaksi ini sudah dikirim di atas. Silakan tekan <b>✅ Simpan &amp; Jurnal</b> atau <b>❌ Batal</b> pada pesan pratinjau tersebut.',
          parse_mode: 'HTML',
          reply_to_message_id: message.message_id,
        }).catch(() => {});
        return;
      }
    }
  }

  if (aiDedupeKey) {
    inFlightAiKeys.add(aiDedupeKey);
  }

  await callTelegramApi(token, 'sendChatAction', { chat_id: chatId, ...threadProps, action: 'typing' }).catch(() => {});

  // Send immediate acknowledgement so slow AI never causes impatient double-sends
  let statusMsgId = 0;
  try {
    const waitMsg = await safeSendMessage(
      token,
      {
        chat_id: chatId,
        ...threadProps,
        text: '⏳ <i>Sedang menganalisis transaksi dengan AI, mohon tunggu...</i>',
        parse_mode: 'HTML',
        reply_to_message_id: message.message_id,
      },
      8000,
    ).catch(() => null);
    statusMsgId = Number(waitMsg?.message_id || 0);
  } catch {
    statusMsgId = 0;
  }

  try {
    let imageBase64: string | undefined;
    let imageMimeType: string | undefined;

    if (photos.length > 0) {
      // Pick medium-high resolution (second largest when available) for 3-4x faster upload & OCR while staying sharp
      const chosenPhoto = photos.length >= 3 ? photos[photos.length - 2] : photos[photos.length - 1];
      const downloaded = await downloadTelegramPhoto(token, String(chosenPhoto.file_id));
      imageBase64 = downloaded.base64;
      imageMimeType = downloaded.mimeType;
    } else if (imageDocFileId) {
      const downloaded = await downloadTelegramPhoto(token, imageDocFileId);
      imageBase64 = downloaded.base64;
      imageMimeType = downloaded.mimeType;
    }

    const parsed = await parseTransactionsWithAi({
      text: rawText,
      imageBase64,
      imageMimeType,
      topicMode,
    });

    const draftToken = crypto.randomBytes(12).toString('hex');
    const db = getDb();
    db.prepare(
      `INSERT INTO telegram_pending_drafts (token, chat_id, topic_thread_id, topic_label, telegram_user_id, telegram_username, raw_text, parsed_json, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')`,
    ).run(draftToken, chatId, threadId, topicLabel, fromId, username, rawText || '[Foto]', JSON.stringify(parsed.items));

    const previewText = buildPreviewMessage(parsed.items, parsed.provider, parsed.model, topicLabel);
    const previewMarkup = {
      inline_keyboard: [
        [
          { text: '✅ Simpan & Jurnal', callback_data: `confirm:${draftToken}` },
          { text: '❌ Batal', callback_data: `cancel:${draftToken}` },
        ],
      ],
    };

    let sentPreview = false;
    if (statusMsgId > 0) {
      const edited = await callTelegramApi(token, 'editMessageText', {
        chat_id: chatId,
        message_id: statusMsgId,
        text: previewText,
        parse_mode: 'HTML',
        reply_markup: previewMarkup,
      }).catch(() => null);
      if (edited) sentPreview = true;
    }

    if (!sentPreview) {
      await safeSendMessage(token, {
        chat_id: chatId,
        ...threadProps,
        text: previewText,
        parse_mode: 'HTML',
        reply_to_message_id: message.message_id,
        reply_markup: previewMarkup,
      });
    }

    logTelegramActivity({
      chatId,
      topicThreadId: threadId,
      topicLabel,
      userId: fromId,
      username,
      messageText: rawText || '[Foto Nota]',
      actionTaken: isEdited ? 'AI_PREVIEW_EDITED' : 'AI_PREVIEW',
      status: 'OK',
      detail: `${parsed.items.length} item diparsing (${parsed.provider}/${parsed.model}, mode=${topicMode})`,
    });
  } catch (err: any) {
    const errMsg = err?.message || 'Gagal menganalisis pesan transaksi.';
    const errHtml = `⚠️ <b>Gagal Memproses:</b> ${escapeHtml(errMsg)}`;
    let updatedErr = false;
    if (statusMsgId > 0) {
      const edited = await callTelegramApi(token, 'editMessageText', {
        chat_id: chatId,
        message_id: statusMsgId,
        text: errHtml,
        parse_mode: 'HTML',
      }).catch(() => null);
      if (edited) updatedErr = true;
    }
    if (!updatedErr) {
      await safeSendMessage(token, {
        chat_id: chatId,
        ...threadProps,
        text: errHtml,
        parse_mode: 'HTML',
        reply_to_message_id: message.message_id,
      }).catch(() => {});
    }
    logTelegramActivity({
      chatId,
      topicThreadId: threadId,
      topicLabel,
      userId: fromId,
      username,
      messageText: rawText || '[Foto]',
      actionTaken: 'AI_PREVIEW_ERROR',
      status: 'ERROR',
      detail: errMsg,
    });
  } finally {
    if (aiDedupeKey) {
      inFlightAiKeys.delete(aiDedupeKey);
    }
  }
  } catch (cmdErr: any) {
    const errMsg = cmdErr?.message || 'Terjadi kesalahan saat memproses pesan bot.';
    console.error('Telegram command/message error:', errMsg);
    logTelegramActivity({
      chatId,
      topicThreadId: threadId,
      topicLabel: detectedTopicName || (threadId ? `topic:${threadId}` : ''),
      userId: fromId,
      username,
      messageText: rawText || '[Pesan]',
      actionTaken: 'COMMAND_ERROR',
      status: 'ERROR',
      detail: errMsg,
    });
    await safeSendMessage(token, {
      chat_id: chatId,
      ...threadProps,
      text: `⚠️ <b>Bot gagal membalas:</b> ${escapeHtml(errMsg.slice(0, 300))}`,
      parse_mode: 'HTML',
    }).catch(() => {});
  }
}

async function handleCallbackQuery(token: string, cb: any) {
  const cbId = String(cb?.id || '');
  const data = String(cb?.data || '');
  const chatId = String(cb?.message?.chat?.id ?? '');
  const msgId = Number(cb?.message?.message_id || 0);
  const fromId = String(cb?.from?.id ?? chatId);
  const username = String(cb?.from?.username || cb?.from?.first_name || '');

  if (cbId && !rememberBounded(processedCallbackIds, cbId)) {
    return;
  }

  const allowed = new Set(parseAllowedChatIds(getSettingRow('telegram_allowed_chat_ids').plain));
  if (!allowed.has(chatId) && !allowed.has(fromId)) {
    await callTelegramApi(token, 'answerCallbackQuery', {
      callback_query_id: cbId,
      text: 'Akses ditolak. Chat ID Anda tidak diizinkan.',
      show_alert: true,
    }).catch(() => {});
    return;
  }

  const [action, draftToken] = data.split(':');
  if (!draftToken || !['confirm', 'cancel'].includes(action)) {
    await callTelegramApi(token, 'answerCallbackQuery', { callback_query_id: cbId }).catch(() => {});
    return;
  }

  if (inFlightDraftTokens.has(draftToken)) {
    await callTelegramApi(token, 'answerCallbackQuery', {
      callback_query_id: cbId,
      text: '⏳ Transaksi ini sedang diproses, mohon tunggu sebentar...',
    }).catch(() => {});
    return;
  }
  inFlightDraftTokens.add(draftToken);
  try {

  const db = getDb();
  const draft = db
    .prepare(`SELECT * FROM telegram_pending_drafts WHERE token = ?`)
    .get(draftToken) as
    | {
        id: number;
        token: string;
        chat_id: string;
        topic_thread_id: string;
        topic_label: string;
        telegram_user_id: string;
        telegram_username: string;
        raw_text: string;
        parsed_json: string;
        status: string;
        created_at: string;
      }
    | undefined;

  if (!draft || draft.chat_id !== chatId) {
    await callTelegramApi(token, 'answerCallbackQuery', {
      callback_query_id: cbId,
      text: 'Draft transaksi tidak ditemukan.',
      show_alert: true,
    }).catch(() => {});
    return;
  }

  if (draft.status !== 'PENDING') {
    await callTelegramApi(token, 'answerCallbackQuery', {
      callback_query_id: cbId,
      text: `Draft sudah berstatus ${draft.status}.`,
    }).catch(() => {});
    return;
  }

  // Expire drafts older than 24h
  const createdMs = Date.parse(`${draft.created_at.replace(' ', 'T')}Z`);
  if (Number.isFinite(createdMs) && Date.now() - createdMs > 24 * 60 * 60 * 1000) {
    db.prepare(
      `UPDATE telegram_pending_drafts SET status = 'EXPIRED', resolved_at = datetime('now') WHERE id = ? AND status = 'PENDING'`,
    ).run(draft.id);
    await callTelegramApi(token, 'answerCallbackQuery', {
      callback_query_id: cbId,
      text: 'Draft sudah kedaluwarsa (>24 jam). Silakan kirim ulang.',
      show_alert: true,
    }).catch(() => {});
    return;
  }

  if (action === 'cancel') {
    const info = db
      .prepare(
        `UPDATE telegram_pending_drafts SET status = 'CANCELLED', resolved_at = datetime('now') WHERE id = ? AND status = 'PENDING'`,
      )
      .run(draft.id);
    if (info.changes > 0 && msgId > 0) {
      await callTelegramApi(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: '❌ <b>Dibatalkan.</b> Tidak ada transaksi yang dicatat ke pembukuan.',
        parse_mode: 'HTML',
      }).catch(() => {});
    }
    await callTelegramApi(token, 'answerCallbackQuery', { callback_query_id: cbId, text: 'Dibatalkan.' }).catch(() => {});
    logTelegramActivity({
      chatId,
      topicThreadId: draft.topic_thread_id || '',
      topicLabel: draft.topic_label || '',
      userId: fromId,
      username,
      messageText: draft.raw_text,
      actionTaken: 'CANCEL_DRAFT',
      status: 'OK',
    });
    return;
  }

  // Confirm & Commit atomically
  let callbackAnswered = false;
  try {
    const items = JSON.parse(draft.parsed_json) as ParsedTransactionDraft[];
    const actor = resolveTelegramActor();

    // Lock draft before committing to prevent double-click race
    const lock = db
      .prepare(
        `UPDATE telegram_pending_drafts SET status = 'CONFIRMED', resolved_at = datetime('now') WHERE id = ? AND status = 'PENDING'`,
      )
      .run(draft.id);
    if (lock.changes === 0) {
      await callTelegramApi(token, 'answerCallbackQuery', {
        callback_query_id: cbId,
        text: 'Draft sedang diproses atau sudah disimpan.',
      }).catch(() => {});
      return;
    }

    // Immediately acknowledge callback & strip inline buttons so user cannot tap twice
    await callTelegramApi(token, 'answerCallbackQuery', {
      callback_query_id: cbId,
      text: '⏳ Menyimpan transaksi ke pembukuan...',
    }).catch(() => {});
    callbackAnswered = true;

    if (msgId > 0) {
      await callTelegramApi(token, 'editMessageReplyMarkup', {
        chat_id: chatId,
        message_id: msgId,
        reply_markup: { inline_keyboard: [] },
      }).catch(() => {});
    }

    let committed;
    try {
      committed = commitParsedTransactions({
        items,
        actorId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        actorPermissions: actor.permissions,
        sourceChannel: 'TELEGRAM',
        telegramMeta: `${username ? `@${username} ` : ''}chat:${chatId}${draft.topic_label ? ` (${draft.topic_label})` : ''}`,
        inputSummary: draft.raw_text,
        telegramChatId: chatId,
        telegramUsername: username,
        topicLabel: draft.topic_label || '',
      });
    } catch (commitErr) {
      db.prepare(`UPDATE telegram_pending_drafts SET status = 'PENDING', resolved_at = NULL WHERE id = ?`).run(draft.id);
      if (msgId > 0) {
        await callTelegramApi(token, 'editMessageReplyMarkup', {
          chat_id: chatId,
          message_id: msgId,
          reply_markup: {
            inline_keyboard: [
              [
                { text: '✅ Simpan & Jurnal', callback_data: `confirm:${draftToken}` },
                { text: '❌ Batal', callback_data: `cancel:${draftToken}` },
              ],
            ],
          },
        }).catch(() => {});
      }
      throw commitErr;
    }

    const summaryLines = committed.map((c) => {
      const jPart = c.journal_number
        ? ` · Jurnal ${c.journal_number}`
        : c.journal_id
        ? ` · Jurnal #${c.journal_id}`
        : c.status === 'MENUNGGU_ACC'
        ? ' · Menunggu Review Akun/Jurnal & ACC di Website'
        : ' · Menunggu Verifikasi';
      return `• <code>${escapeHtml(c.ref_number)}</code> — <b>${formatRpSimple(c.amount)}</b> (${escapeHtml(c.description)}${escapeHtml(jPart)})`;
    });

    if (msgId > 0) {
      const topicHeading = draft.topic_label ? ` (${escapeHtml(draft.topic_label)})` : '';
      await callTelegramApi(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: [`✅ <b>Berhasil Dicatat ke Pembukuan${topicHeading}</b>`, '', ...summaryLines].join('\n'),
        parse_mode: 'HTML',
      }).catch(() => {});
    }

    const firstWithJournal = committed.find((c) => c.journal_id || c.journal_number);
    logTelegramActivity({
      chatId,
      topicThreadId: draft.topic_thread_id || '',
      topicLabel: draft.topic_label || '',
      userId: fromId,
      username,
      messageText: draft.raw_text,
      actionTaken: 'COMMIT_TX',
      status: 'OK',
      detail: committed
        .map((c) => `${c.ref_number}${c.journal_number ? ` → ${c.journal_number}` : ''} (${formatRpSimple(c.amount)})`)
        .join('; '),
      journalId: firstWithJournal?.journal_id ?? null,
      journalNumber: firstWithJournal?.journal_number || '',
    });
  } catch (err: any) {
    const errMsg = err?.message || 'Gagal menyimpan transaksi.';
    if (!callbackAnswered) {
      await callTelegramApi(token, 'answerCallbackQuery', {
        callback_query_id: cbId,
        text: errMsg.slice(0, 180),
        show_alert: true,
      }).catch(() => {});
    } else {
      await callTelegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: `⚠️ <b>Gagal Menyimpan Transaksi:</b> ${escapeHtml(errMsg)}`,
        parse_mode: 'HTML',
        ...(msgId > 0 ? { reply_to_message_id: msgId } : {}),
      }).catch(() => {});
    }
    logTelegramActivity({
      chatId,
      userId: fromId,
      username,
      messageText: draft.raw_text,
      actionTaken: 'COMMIT_ERROR',
      status: 'ERROR',
      detail: errMsg,
    });
  }
  } finally {
    inFlightDraftTokens.delete(draftToken);
  }
}

async function runTelegramPollingLoop(runId: number, token: string, signal: AbortSignal) {
  let offset = Math.max(0, Number(getSettingRow('telegram_last_update_id').plain || 0));
  let retryDelayMs = 2000;

  try {
    // Ensure no conflicting webhook blocks getUpdates
    await callTelegramApi(token, 'deleteWebhook', { drop_pending_updates: false }, signal, 10000).catch((err) => {
      console.error('Telegram deleteWebhook warning:', err?.message || err);
    });
    const me = await callTelegramApi(token, 'getMe', undefined, signal, 10000);
    if (me?.username) cachedBotUsername = String(me.username);
  } catch (err: any) {
    const msg = String(err?.message || 'Gagal menghubungi Telegram API');
    lastPollError = msg.toLowerCase().includes('unauthorized') || msg.includes('401')
      ? 'Token Bot Telegram tidak valid / dicabut (401 Unauthorized). Perbarui token dari @BotFather.'
      : msg;
    console.error('Telegram startup probe error:', lastPollError);
  }

  pollingRunning = true;

  while (runId === activeRunId && !signal.aborted) {
    try {
      const updates = (await callTelegramApi(
        token,
        'getUpdates',
        {
          offset,
          timeout: 20,
          allowed_updates: ['message', 'edited_message', 'callback_query'],
        },
        signal,
        28000,
      )) as any[];

      lastPollError = '';
      lastPollSuccessAt = new Date().toISOString();
      retryDelayMs = 2000;

      if (Array.isArray(updates) && updates.length > 0) {
        let highestOffset = offset;
        for (const u of updates) {
          if (typeof u.update_id === 'number' && u.update_id >= highestOffset) {
            highestOffset = u.update_id + 1;
          }
        }
        if (highestOffset > offset) {
          offset = highestOffset;
          upsertPlainSetting('telegram_last_update_id', String(offset));
        }

        const fastCommands = new Set([
          '/isp',
          '/olt',
          '/redaman',
          '/offline',
          '/isolir',
          '/cek',
          '/rekap',
          '/alert',
          '/mute',
          '/unmute',
          '/saldo',
          '/ringkasan',
          '/vendor',
          '/tagihan_vendor',
          '/jadwal_bayar',
          '/myid',
          '/start',
          '/help',
          '/set_monitoring',
          '/set_jaringan',
          '/set_pemasukan',
          '/set_pengeluaran',
          '/set_pengingat',
        ]);

        for (const u of updates) {
          if (runId !== activeRunId || signal.aborted) break;
          if (typeof u.update_id === 'number' && !rememberBounded(processedUpdateIds, u.update_id)) {
            continue;
          }
          if (u.callback_query) {
            // Execute confirm/cancel immediately so slow AI messages never delay or block button taps
            void handleCallbackQuery(token, u.callback_query).catch((err) => {
              console.error('Telegram callback error:', err);
            });
          } else if (u.message || u.edited_message) {
            const isEdited = Boolean(!u.message && u.edited_message);
            const msgObj = u.message || u.edited_message;
            const rawMsgText = String(msgObj?.text || '').trim();
            const firstCmd = rawMsgText.split(/\s+/)[0]?.split('@')[0]?.toLowerCase() || '';
            if (!isEdited && fastCommands.has(firstCmd)) {
              // Run monitoring & status commands immediately without waiting behind AI receipt parsing
              void handleIncomingMessage(token, msgObj, false).catch((err) => {
                console.error('Telegram fast command error:', err);
              });
            } else {
              // Queue per chatId:threadId so Pengeluaran AI never blocks Pemasukan AI!
              const msgChatId = String(msgObj?.chat?.id ?? 'default');
              const msgThreadId = String(Number(msgObj?.message_thread_id || 0) || 'root');
              enqueueChatWork(`${msgChatId}:${msgThreadId}`, () => handleIncomingMessage(token, msgObj, isEdited));
            }
          }
        }
      }
    } catch (err: any) {
      if (signal.aborted || err?.name === 'AbortError' || runId !== activeRunId) {
        break;
      }
      const errMsg = String(err?.message || 'Koneksi Telegram terganggu');
      const lowErr = errMsg.toLowerCase();
      lastPollError =
        lowErr.includes('409') || lowErr.includes('terminated by other')
          ? 'Konflik polling Telegram (409): token bot dipakai lebih dari 1 server/proses. Pastikan hanya 1 proses aktif.'
          : lowErr.includes('unauthorized') || lowErr.includes('401')
          ? 'Token Bot Telegram tidak valid / dicabut (401 Unauthorized). Perbarui token dari @BotFather.'
          : errMsg;
      if (Date.now() - lastConsolePollErrAt > 60_000) {
        lastConsolePollErrAt = Date.now();
        console.error('Telegram polling error:', lastPollError);
      }
      await new Promise((r) => setTimeout(r, retryDelayMs));
      retryDelayMs = Math.min(30000, retryDelayMs * 2);
    }
  }

  if (runId === activeRunId) {
    pollingRunning = false;
  }
}

export function stopTelegramBotPolling() {
  activeRunId += 1;
  pollingRunning = false;
  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
}

export function restartTelegramBotPolling() {
  stopTelegramBotPolling();
  const cfg = getTelegramConfig();
  const { token } = getRawTelegramToken();
  if (!cfg.enabled || !token) {
    return;
  }
  const runId = activeRunId;
  const controller = new AbortController();
  activeAbortController = controller;
  pollingRunning = true;
  lastPollError = '';
  void runTelegramPollingLoop(runId, token, controller.signal);
}
