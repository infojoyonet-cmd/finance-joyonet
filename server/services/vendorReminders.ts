import { getDb } from '../db.ts';

export type VendorBillDueStatus = 'LUNAS' | 'TERLAMBAT' | 'HARI_INI' | 'SEGERA' | 'AMAN' | 'NONAKTIF';

export interface VendorBillReminderRow {
  id: number;
  name: string;
  category: string;
  vendor_name: string;
  estimated_amount: number;
  due_day: number;
  remind_days_before: number;
  reminder_hour_wib: number;
  notes: string;
  is_active: number;
  last_paid_period: string;
  last_paid_at: string;
  last_reminded_date: string;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

export interface VendorBillReminderView extends VendorBillReminderRow {
  current_period: string;
  is_paid_this_month: boolean;
  effective_due_date: string;
  days_until_due: number;
  due_status: VendorBillDueStatus;
}

type VendorReminderSender = (params: {
  html: string;
  chatIdOverride?: string;
  topicIdOverride?: string;
  detail?: string;
}) => Promise<{ ok: boolean; chatId: string; topicId: string }>;

let registeredSender: VendorReminderSender | null = null;
let schedulerTimer: NodeJS.Timeout | null = null;
let startupTimer: NodeJS.Timeout | null = null;
let tickRunning = false;

export function registerVendorReminderSender(fn: VendorReminderSender) {
  registeredSender = fn;
}

export function getJakartaNowParts() {
  const now = new Date(Date.now() + 7 * 3600_000);
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1; // 1..12
  const day = now.getUTCDate();
  const hour = now.getUTCHours();
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  const ymd = `${ym}-${String(day).padStart(2, '0')}`;
  return { year, month, day, hour, ym, ymd };
}

export function getLastDayOfMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

export function computeEffectiveDueDate(year: number, month1Based: number, dueDay: number): {
  day: number;
  ymd: string;
} {
  const maxDay = getLastDayOfMonth(year, month1Based);
  const clamped = Math.max(1, Math.min(maxDay, Math.round(dueDay)));
  const ymd = `${year}-${String(month1Based).padStart(2, '0')}-${String(clamped).padStart(2, '0')}`;
  return { day: clamped, ymd };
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

export function decorateReminderRow(row: VendorBillReminderRow, now = getJakartaNowParts()): VendorBillReminderView {
  const eff = computeEffectiveDueDate(now.year, now.month, row.due_day);
  const daysUntil = eff.day - now.day;
  const isPaid = row.last_paid_period === now.ym;

  let status: VendorBillDueStatus = 'AMAN';
  if (!row.is_active) {
    status = 'NONAKTIF';
  } else if (isPaid) {
    status = 'LUNAS';
  } else if (daysUntil < 0) {
    status = 'TERLAMBAT';
  } else if (daysUntil === 0) {
    status = 'HARI_INI';
  } else if (daysUntil <= Number(row.remind_days_before ?? 3)) {
    status = 'SEGERA';
  } else {
    status = 'AMAN';
  }

  return {
    ...row,
    is_active: Number(row.is_active ? 1 : 0),
    estimated_amount: Number(row.estimated_amount || 0),
    due_day: Number(row.due_day || 1),
    remind_days_before: Number(row.remind_days_before ?? 3),
    reminder_hour_wib: Number(row.reminder_hour_wib ?? 8),
    current_period: now.ym,
    is_paid_this_month: isPaid,
    effective_due_date: eff.ymd,
    days_until_due: daysUntil,
    due_status: status,
  };
}

export function listVendorBillReminders(): VendorBillReminderView[] {
  const db = getDb();
  const rows = db
    .prepare(`SELECT * FROM vendor_bill_reminders ORDER BY is_active DESC, due_day ASC, id ASC`)
    .all() as VendorBillReminderRow[];
  const now = getJakartaNowParts();
  return rows.map((r) => decorateReminderRow(r, now));
}

function statusEmoji(status: VendorBillDueStatus): string {
  if (status === 'LUNAS') return '✅';
  if (status === 'TERLAMBAT') return '🚨';
  if (status === 'HARI_INI') return '⏰';
  if (status === 'SEGERA') return '🔔';
  if (status === 'NONAKTIF') return '⏸️';
  return '📅';
}

function statusLabelText(item: VendorBillReminderView): string {
  if (item.due_status === 'LUNAS') return `LUNAS (${item.current_period})`;
  if (item.due_status === 'TERLAMBAT') return `TERLAMBAT ${Math.abs(item.days_until_due)} hari`;
  if (item.due_status === 'HARI_INI') return 'JATUH TEMPO HARI INI';
  if (item.due_status === 'SEGERA') return `H-${item.days_until_due} (${item.effective_due_date})`;
  if (item.due_status === 'NONAKTIF') return 'Nonaktif';
  return `Tgl ${item.due_day} (H-${item.days_until_due})`;
}

export function formatVendorReminderTelegramHtml(
  items: VendorBillReminderView[],
  heading = 'Pengingat Pembayaran Vendor Tetap',
): string {
  const now = getJakartaNowParts();
  if (items.length === 0) {
    return [
      `<b>📅 ${escapeHtml(heading)}</b>`,
      `Periode: <b>${escapeHtml(now.ym)}</b>`,
      '',
      'Belum ada jadwal tagihan vendor tetap yang terdaftar.',
      'Tambahkan di web: <b>Kas, Biaya &amp; Aset → Pengingat Vendor</b>.',
    ].join('\n');
  }

  const totalUnpaid = items
    .filter((i) => i.is_active && !i.is_paid_this_month)
    .reduce((sum, i) => sum + Number(i.estimated_amount || 0), 0);

  const lines: string[] = [
    `<b>🔔 ${escapeHtml(heading)}</b>`,
    `Tanggal: <b>${escapeHtml(now.ymd)}</b> · Periode <b>${escapeHtml(now.ym)}</b>`,
    '',
  ];

  for (const item of items) {
    const emoji = statusEmoji(item.due_status);
    const metaParts = [item.category, item.vendor_name].filter(Boolean).join(' · ');
    const amtPart = item.estimated_amount > 0 ? formatRpSimple(item.estimated_amount) : 'Nominal fleksibel';
    lines.push(`${emoji} <b>${escapeHtml(item.name)}</b>`);
    lines.push(`   ${escapeHtml(statusLabelText(item))} · <b>${escapeHtml(amtPart)}</b>`);
    if (metaParts) lines.push(`   <i>${escapeHtml(metaParts)}</i>`);
    if (item.notes) lines.push(`   Catatan: ${escapeHtml(item.notes)}`);
    lines.push('');
  }

  if (totalUnpaid > 0) {
    lines.push(`Total estimasi belum dibayar: <b>${escapeHtml(formatRpSimple(totalUnpaid))}</b>`);
  }
  lines.push('Tandai lunas di web: <b>Kas, Biaya &amp; Aset → Pengingat Vendor</b>');

  return lines.join('\n');
}

export function getVendorReminderTopicSetting(): string {
  const db = getDb();
  const row = db
    .prepare(`SELECT value_plain FROM app_settings WHERE key = 'telegram_reminder_topic_id'`)
    .get() as { value_plain: string | null } | undefined;
  return String(row?.value_plain || '').trim();
}

export function saveVendorReminderTopicSetting(topicId: string, actorId: number | null = null) {
  const clean = String(topicId || '').trim();
  if (clean && !/^\d+$/.test(clean)) {
    throw new Error('Thread ID Topic Pengingat harus berupa angka positif.');
  }
  const db = getDb();
  db.prepare(
    `INSERT INTO app_settings (key, value_plain, is_secret, updated_by, updated_at)
     VALUES ('telegram_reminder_topic_id', ?, 0, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value_plain = excluded.value_plain, updated_by = excluded.updated_by, updated_at = datetime('now')`,
  ).run(clean, actorId);
}

export async function checkAndSendDueVendorReminders(options?: {
  trigger?: 'AUTO' | 'MANUAL';
  includeAllUnpaid?: boolean;
}): Promise<{
  sent: boolean;
  count: number;
  chatId?: string;
  topicId?: string;
  reason?: string;
}> {
  const trigger = options?.trigger || 'AUTO';
  const includeAllUnpaid = Boolean(options?.includeAllUnpaid);

  if (!registeredSender) {
    return { sent: false, count: 0, reason: 'Pengirim Telegram belum siap.' };
  }

  const now = getJakartaNowParts();
  const all = listVendorBillReminders();

  const dueCandidates = all.filter((r) => {
    if (!r.is_active) return false;
    if (r.is_paid_this_month) return false;
    const isDue = r.days_until_due <= r.remind_days_before;
    if (trigger === 'AUTO') {
      if (!isDue) return false;
      if (now.hour < r.reminder_hour_wib) return false;
      if (r.last_reminded_date === now.ymd) return false;
      return true;
    }
    return includeAllUnpaid ? true : isDue;
  });

  if (dueCandidates.length === 0) {
    return {
      sent: false,
      count: 0,
      reason:
        trigger === 'AUTO'
          ? 'Tidak ada tagihan jatuh tempo yang perlu diingatkan saat ini.'
          : 'Tidak ada tagihan vendor belum dibayar yang masuk jendela pengingat.',
    };
  }

  const hasOverdue = dueCandidates.some((i) => i.due_status === 'TERLAMBAT');
  const hasToday = dueCandidates.some((i) => i.due_status === 'HARI_INI');
  const heading =
    trigger === 'MANUAL' && includeAllUnpaid
      ? 'Rekap Tagihan Vendor Tetap'
      : hasOverdue
        ? 'PERINGATAN: Tagihan Vendor Terlambat'
        : hasToday
          ? 'Tagihan Vendor Jatuh Tempo Hari Ini'
          : 'Pengingat Tagihan Vendor Tetap';

  const html = formatVendorReminderTelegramHtml(dueCandidates, heading);
  const res = await registeredSender({
    html,
    detail: `${heading} (${dueCandidates.length} tagihan)`,
  });

  if (!res.ok) {
    return { sent: false, count: 0, reason: 'Telegram belum aktif atau Chat ID tujuan belum diatur.' };
  }

  const db = getDb();
  const upd = db.prepare(
    `UPDATE vendor_bill_reminders SET last_reminded_date = ?, updated_at = datetime('now') WHERE id = ?`,
  );
  db.transaction(() => {
    for (const item of dueCandidates) {
      upd.run(now.ymd, item.id);
    }
  })();

  return {
    sent: true,
    count: dueCandidates.length,
    chatId: res.chatId,
    topicId: res.topicId,
  };
}

export function startVendorReminderScheduler() {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
  if (startupTimer) {
    clearTimeout(startupTimer);
    startupTimer = null;
  }

  const runTick = async () => {
    if (tickRunning) return;
    tickRunning = true;
    try {
      await checkAndSendDueVendorReminders({ trigger: 'AUTO' });
    } catch (err) {
      console.error('Vendor reminder scheduler error:', err);
    } finally {
      tickRunning = false;
    }
  };

  startupTimer = setTimeout(() => {
    void runTick();
  }, 45_000);

  schedulerTimer = setInterval(() => {
    void runTick();
  }, 10 * 60_000);
}
