import fs from 'fs';
import { Router } from 'express';
import {
  authenticateUser,
  bootstrapSuperadmin,
  canManageUserRole,
  clearSessionCookie,
  DEFAULT_ROLE_PERMISSIONS,
  getRoleLevel,
  hasSuperadmin,
  logAudit,
  requireAuth,
  requirePermission,
  resolvePermissions,
  setSessionCookie,
  type AuthenticatedRequest,
  type RolePermissions,
  type UserRole,
} from '../auth.ts';
import {
  createDatabaseBackup,
  getBackupFilePath,
  getDb,
  pruneExpiredAutoBackups,
  restoreDatabaseFromBuffer,
} from '../db.ts';
import { hashPassword, verifyPassword } from '../security.ts';
import {
  createJournal,
  executeYearEndClosing,
  getCoaByCode,
  getJakartaCurrentMonthYm,
  getJakartaTodayYmd,
  previewYearEndClosing,
  reverseJournal,
  roundMoney,
} from '../services/accounting.ts';
import {
  buildSettingsBackupBundle,
  createSettingsSnapshot,
  deleteSettingsSnapshot,
  getAutomationOverview,
  listSettingsSnapshots,
  restoreSettingsBackupBundle,
  restoreSettingsSnapshotById,
  runAutoBackupNow,
  runOverdueSyncCycleIfDue,
  sendBackupNowToTelegram,
  syncOverdueInvoices,
  updateAutomationSettings,
} from '../services/automationAndSettingsBackup.ts';
import { runMandatoryAccountingQaSuite } from '../services/qaRunner.ts';
import { reconcilePendingPaidTripayTransactions } from '../services/reconciliation.ts';
import { getDetectedTelegramChatsForBackup, getTelegramConfig } from '../services/telegramBot.ts';
import {
  checkAndSendDueVendorReminders,
  getVendorReminderTopicSetting,
  listVendorBillReminders,
  saveVendorReminderTopicSetting,
} from '../services/vendorReminders.ts';

export { syncOverdueInvoices };
export const coreRouter = Router();

const LOGIN_ATTEMPT_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_FAILURES = 8;
const loginFailures = new Map<string, { count: number; firstAt: number; blockedUntil: number }>();

function parsePeriodList(raw?: string | null): string[] {
  const s = String(raw || '').trim();
  if (!s || s.toUpperCase() === 'ALL') return [];
  return Array.from(
    new Set(
      s
        .split(',')
        .map((p) => p.trim())
        .filter((p) => /^\d{4}-(0[1-9]|1[0-2])$/.test(p)),
    ),
  );
}

// ==================== AUTH & USERS ====================
coreRouter.get('/auth/status', (_req, res) => {
  res.json({ initialized: hasSuperadmin() });
});

coreRouter.post('/auth/bootstrap', (req, res) => {
  try {
    const { username, email, full_name, password } = req.body || {};
    if (!username || !email || !full_name || !password || String(password).length < 8) {
      res.status(400).json({ error: 'Nama pengguna, email, nama lengkap, dan kata sandi (min. 8 karakter) wajib diisi.' });
      return;
    }
    bootstrapSuperadmin({
      username: String(username),
      email: String(email),
      full_name: String(full_name),
      password: String(password),
      ipAddress: req.ip,
    });
    const loginResult = authenticateUser(String(username), String(password), req.ip || '', req.headers['user-agent'] || '');
    if (loginResult) {
      setSessionCookie(req, res, loginResult.token);
    }
    res.status(201).json(loginResult);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menginisialisasi Superadmin.' });
  }
});

coreRouter.post('/auth/login', (req, res) => {
  const { identifier, password } = req.body || {};
  if (!identifier || !password) {
    res.status(400).json({ error: 'Username/email dan kata sandi wajib diisi.' });
    return;
  }

  const key = `${req.ip || 'unknown'}|${String(identifier).trim().toLowerCase()}`;
  const now = Date.now();
  const entry = loginFailures.get(key);
  if (entry && entry.blockedUntil > now) {
    const waitMin = Math.max(1, Math.ceil((entry.blockedUntil - now) / 60000));
    res.status(429).json({
      error: `Terlalu banyak percobaan login gagal. Coba lagi dalam ${waitMin} menit.`,
    });
    return;
  }

  const result = authenticateUser(String(identifier), String(password), req.ip || '', req.headers['user-agent'] || '');
  if (!result) {
    const freshWindow = !entry || now - entry.firstAt > LOGIN_ATTEMPT_WINDOW_MS;
    const nextCount = freshWindow ? 1 : entry.count + 1;
    const blockedUntil = nextCount >= LOGIN_MAX_FAILURES ? now + LOGIN_ATTEMPT_WINDOW_MS : 0;
    loginFailures.set(key, {
      count: nextCount,
      firstAt: freshWindow ? now : entry.firstAt,
      blockedUntil,
    });
    if (blockedUntil > now) {
      res.status(429).json({
        error: 'Terlalu banyak percobaan login gagal. Akun dikunci sementara selama 10 menit.',
      });
      return;
    }
    res.status(401).json({ error: 'Kredensial tidak valid atau akun dinonaktifkan.' });
    return;
  }
  loginFailures.delete(key);
  setSessionCookie(req, res, result.token);
  res.json(result);
});

coreRouter.post('/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const isIdle = req.body?.reason === 'idle';
  if (req.sessionToken) {
    db.prepare(`DELETE FROM sessions WHERE token = ?`).run(req.sessionToken);
  }
  clearSessionCookie(req, res);
  if (req.user) {
    logAudit(db, {
      userId: req.user.id,
      username: req.user.username,
      action: isIdle ? 'AUTO_LOGOUT' : 'LOGOUT',
      entityType: 'sessions',
      entityId: req.user.id,
      summary: isIdle
        ? `Pengguna ${req.user.username} keluar otomatis karena tidak aktif`
        : `Pengguna ${req.user.username} keluar dari sistem`,
      ipAddress: req.ip,
    });
  }
  res.json({ ok: true });
});

coreRouter.post('/auth/ping', requireAuth, (req: AuthenticatedRequest, res) => {
  if (req.sessionToken) {
    getDb()
      .prepare(`UPDATE sessions SET last_activity_at = ? WHERE token = ?`)
      .run(new Date().toISOString(), req.sessionToken);
  }
  res.json({ ok: true });
});

coreRouter.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ user: req.user });
});

coreRouter.post('/auth/change-password', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword || String(newPassword).length < 8) {
      res.status(400).json({ error: 'Kata sandi saat ini dan kata sandi baru (min. 8 karakter) wajib diisi.' });
      return;
    }
    const db = getDb();
    const row = db.prepare(`SELECT id, username, password_hash FROM users WHERE id = ?`).get(req.user!.id) as
      | { id: number; username: string; password_hash: string }
      | undefined;
    if (!row || !verifyPassword(String(currentPassword), row.password_hash)) {
      res.status(400).json({ error: 'Kata sandi saat ini tidak sesuai.' });
      return;
    }
    db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
      hashPassword(String(newPassword)),
      row.id,
    );
    logAudit(db, {
      userId: row.id,
      username: row.username,
      action: 'CHANGE_OWN_PASSWORD',
      entityType: 'users',
      entityId: row.id,
      summary: `Pengguna ${row.username} mengganti kata sandinya sendiri`,
      ipAddress: req.ip,
    });
    res.json({ ok: true, message: 'Kata sandi berhasil diperbarui.' });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal mengganti kata sandi.' });
  }
});

const handleUpdateOwnProfile = (req: AuthenticatedRequest, res: any) => {
  try {
    const { full_name, email, currentPassword, newPassword } = req.body || {};
    const cleanName = String(full_name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();

    if (cleanName.length < 2) {
      res.status(400).json({ error: 'Nama lengkap minimal 2 karakter.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'Format email tidak valid.' });
      return;
    }

    const db = getDb();
    const existing = db
      .prepare(`SELECT id, username, email, full_name, role, permissions_json, password_hash FROM users WHERE id = ?`)
      .get(req.user!.id) as
      | {
          id: number;
          username: string;
          email: string;
          full_name: string;
          role: UserRole;
          permissions_json: string;
          password_hash: string;
        }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
      return;
    }

    const duplicateEmail = db
      .prepare(`SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id != ?`)
      .get(cleanEmail, existing.id) as { id: number } | undefined;
    if (duplicateEmail) {
      res.status(400).json({ error: 'Email tersebut sudah digunakan oleh pengguna lain.' });
      return;
    }

    const wantsPasswordChange = Boolean(newPassword && String(newPassword).length > 0);
    if (wantsPasswordChange) {
      if (!currentPassword || !verifyPassword(String(currentPassword), existing.password_hash)) {
        res.status(400).json({ error: 'Kata sandi saat ini tidak sesuai.' });
        return;
      }
      if (String(newPassword).length < 8) {
        res.status(400).json({ error: 'Kata sandi baru minimal 8 karakter.' });
        return;
      }
    }

    if (wantsPasswordChange) {
      db.prepare(
        `UPDATE users SET full_name = ?, email = ?, password_hash = ?, updated_at = datetime('now') WHERE id = ?`,
      ).run(cleanName, cleanEmail, hashPassword(String(newPassword)), existing.id);
    } else {
      db.prepare(`UPDATE users SET full_name = ?, email = ?, updated_at = datetime('now') WHERE id = ?`).run(
        cleanName,
        cleanEmail,
        existing.id,
      );
    }

    logAudit(db, {
      userId: existing.id,
      username: existing.username,
      action: 'UPDATE_OWN_PROFILE',
      entityType: 'users',
      entityId: existing.id,
      summary: `Pengguna ${existing.username} memperbarui profil (${cleanName}, ${cleanEmail})${wantsPasswordChange ? ' dan kata sandi' : ''}`,
      beforeData: { full_name: existing.full_name, email: existing.email },
      afterData: { full_name: cleanName, email: cleanEmail, password_changed: wantsPasswordChange },
      ipAddress: req.ip,
    });

    res.json({
      ok: true,
      message: wantsPasswordChange
        ? 'Profil dan kata sandi berhasil diperbarui.'
        : 'Profil (nama dan email) berhasil diperbarui.',
      user: {
        id: existing.id,
        username: existing.username,
        email: cleanEmail,
        full_name: cleanName,
        role: existing.role,
        permissions: resolvePermissions(existing.role, existing.permissions_json),
      },
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal memperbarui profil.' });
  }
};

coreRouter.post('/auth/profile', requireAuth, handleUpdateOwnProfile);
coreRouter.patch('/auth/profile', requireAuth, handleUpdateOwnProfile);

function sanitizePermissionsOverride(raw: unknown): Partial<RolePermissions> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const allowedKeys = Object.keys(DEFAULT_ROLE_PERMISSIONS.SUPERADMIN) as Array<keyof RolePermissions>;
  const cleaned: Partial<RolePermissions> = {};
  for (const key of allowedKeys) {
    if (typeof (raw as Record<string, unknown>)[key] === 'boolean') {
      cleaned[key] = Boolean((raw as Record<string, unknown>)[key]);
    }
  }
  return cleaned;
}

coreRouter.get('/users', requireAuth, requirePermission('manage_users'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, username, email, full_name, role, permissions_json, is_active, last_login_at, created_at
       FROM users ORDER BY id ASC`,
    )
    .all() as any[];
  const actorRole = req.user!.role;
  const actorId = req.user!.id;
  res.json(
    rows.map((u) => ({
      ...u,
      role_level: getRoleLevel(u.role),
      can_manage: u.id !== actorId && canManageUserRole(actorRole, u.role),
      permissions: resolvePermissions(u.role, u.permissions_json),
    })),
  );
});

coreRouter.get('/users/role-defaults', requireAuth, requirePermission('manage_users'), (_req, res) => {
  res.json(DEFAULT_ROLE_PERMISSIONS);
});

coreRouter.post('/users', requireAuth, requirePermission('manage_users'), (req: AuthenticatedRequest, res) => {
  try {
    const { username, email, full_name, password, role, permissions } = req.body || {};
    const validRoles: UserRole[] = ['SUPERADMIN', 'OWNER', 'ADMIN_KEUANGAN', 'KASIR'];
    if (!username || !email || !full_name || !password || !validRoles.includes(role)) {
      res.status(400).json({ error: 'Data pengguna tidak lengkap atau role tidak valid.' });
      return;
    }
    if (!canManageUserRole(req.user!.role, role)) {
      res.status(403).json({ error: 'Anda hanya dapat menambahkan pengguna dengan role di bawah level Anda.' });
      return;
    }
    if (String(password).length < 8) {
      res.status(400).json({ error: 'Kata sandi minimal 8 karakter.' });
      return;
    }
    const cleanUsername = String(username).trim();
    const cleanEmail = String(email).trim().toLowerCase();
    const cleanFullName = String(full_name).trim();
    if (!cleanUsername || !cleanEmail || !cleanFullName) {
      res.status(400).json({ error: 'Nama lengkap, username, dan email wajib diisi.' });
      return;
    }
    const db = getDb();
    const dupUser = db
      .prepare(`SELECT id FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?) LIMIT 1`)
      .get(cleanUsername, cleanEmail);
    if (dupUser) {
      res.status(400).json({ error: 'Username atau email sudah terdaftar.' });
      return;
    }
    const sanitizedPerms = sanitizePermissionsOverride(permissions) || {};
    const info = db
      .prepare(
        `INSERT INTO users (username, email, full_name, password_hash, role, permissions_json, is_active)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
      )
      .run(
        cleanUsername,
        cleanEmail,
        cleanFullName,
        hashPassword(String(password)),
        role,
        JSON.stringify(sanitizedPerms),
      );

    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'CREATE_USER',
      entityType: 'users',
      entityId: Number(info.lastInsertRowid),
      summary: `Menambahkan pengguna ${cleanUsername} (${role})`,
      ipAddress: req.ip,
    });
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal membuat pengguna.' });
  }
});

coreRouter.patch('/users/:id', requireAuth, requirePermission('manage_users'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM users WHERE id = ?`).get(id) as any;
    if (!existing) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }
    const { full_name, email, role, is_active, permissions, password } = req.body || {};
    const validRoles: UserRole[] = ['SUPERADMIN', 'OWNER', 'ADMIN_KEUANGAN', 'KASIR'];
    if (role !== undefined && !validRoles.includes(role)) {
      res.status(400).json({ error: 'Role tidak valid.' });
      return;
    }
    if (id === req.user!.id) {
      res.status(403).json({
        error: 'Akun sendiri tidak dapat diedit, dinonaktifkan, atau diubah hak aksesnya dari menu ini. Gunakan Profil Saya.',
      });
      return;
    }
    if (!canManageUserRole(req.user!.role, existing.role)) {
      if (existing.role === 'SUPERADMIN' && req.user!.role !== 'SUPERADMIN') {
        res.status(403).json({
          error: 'Pengguna di bawah Superadmin tidak dapat mengedit, menonaktifkan, atau mengubah hak akses Superadmin.',
        });
        return;
      }
      if (getRoleLevel(existing.role) === getRoleLevel(req.user!.role)) {
        res.status(403).json({
          error: 'Pengguna dengan level yang sama (1 level) tidak dapat diedit, dinonaktifkan, atau diubah hak aksesnya.',
        });
        return;
      }
      res.status(403).json({
        error: 'Hanya pengguna dengan level di bawah Anda yang dapat diedit, dinonaktifkan, atau diubah hak aksesnya.',
      });
      return;
    }
    if (role !== undefined && !canManageUserRole(req.user!.role, role)) {
      res.status(403).json({ error: 'Anda hanya dapat menetapkan role di bawah level Anda.' });
      return;
    }
    if (password !== undefined && String(password).length > 0 && String(password).length < 8) {
      res.status(400).json({ error: 'Kata sandi baru minimal 8 karakter.' });
      return;
    }
    if (email !== undefined) {
      const cleanEmail = String(email).trim().toLowerCase();
      if (!cleanEmail) {
        res.status(400).json({ error: 'Email tidak boleh kosong.' });
        return;
      }
      const dupEmail = db
        .prepare(`SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id != ? LIMIT 1`)
        .get(cleanEmail, id);
      if (dupEmail) {
        res.status(400).json({ error: 'Email sudah digunakan oleh pengguna lain.' });
        return;
      }
    }
    if (existing.role === 'SUPERADMIN' && ((role && role !== 'SUPERADMIN') || is_active === false)) {
      const activeSupers = (
        db.prepare(`SELECT COUNT(*) as c FROM users WHERE role = 'SUPERADMIN' AND is_active = 1`).get() as { c: number }
      ).c;
      if (activeSupers <= 1) {
        res.status(400).json({ error: 'Minimal harus ada 1 akun Superadmin aktif.' });
        return;
      }
    }

    const sanitizedPerms = permissions !== undefined ? sanitizePermissionsOverride(permissions) : null;

    db.prepare(
      `UPDATE users SET
        full_name = COALESCE(?, full_name),
        email = COALESCE(?, email),
        role = COALESCE(?, role),
        is_active = COALESCE(?, is_active),
        permissions_json = COALESCE(?, permissions_json),
        password_hash = COALESCE(?, password_hash),
        updated_at = datetime('now')
       WHERE id = ?`,
    ).run(
      full_name ? String(full_name).trim() : null,
      email ? String(email).trim().toLowerCase() : null,
      role ?? null,
      typeof is_active === 'boolean' ? (is_active ? 1 : 0) : null,
      sanitizedPerms ? JSON.stringify(sanitizedPerms) : null,
      password && String(password).length >= 8 ? hashPassword(String(password)) : null,
      id,
    );

    if (is_active === false) {
      db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(id);
    }

    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'UPDATE_USER',
      entityType: 'users',
      entityId: id,
      summary: `Memperbarui profil / role / hak akses pengguna ${existing.username}${password ? ' (termasuk reset sandi)' : ''}`,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal memperbarui pengguna.' });
  }
});

// ==================== CUSTOMER GROUPS ====================
coreRouter.get('/customer-groups', requireAuth, (req, res) => {
  const db = getDb();
  const period = String(req.query.period || 'ALL').trim();
  const usePeriod = Boolean(period && period !== 'ALL');
  const invJoin = usePeriod
    ? `LEFT JOIN invoices i ON i.customer_id = c.id AND i.billing_period = ?`
    : `LEFT JOIN invoices i ON i.customer_id = c.id`;
  const rows = db
    .prepare(
      `SELECT g.*,
              COUNT(DISTINCT c.id) as customer_count,
              COUNT(DISTINCT CASE WHEN i.status != 'Dibatalkan' THEN i.id END) as invoice_count,
              COALESCE(SUM(CASE WHEN i.status != 'Dibatalkan' THEN i.amount ELSE 0 END), 0) as total_billed,
              COALESCE(SUM(CASE WHEN i.status != 'Dibatalkan' THEN i.paid_amount ELSE 0 END), 0) as total_revenue,
              COALESCE(SUM(CASE WHEN i.status != 'Dibatalkan' THEN i.remaining_amount ELSE 0 END), 0) as total_receivable
       FROM customer_groups g
       LEFT JOIN customers c ON c.group_id = g.id
       ${invJoin}
       GROUP BY g.id
       ORDER BY g.name ASC`,
    )
    .all(...(usePeriod ? [period] : [])) as any[];

  const custStatusRows = db
    .prepare(
      `SELECT c.group_id, c.id as customer_id,
              COUNT(CASE WHEN i.status = 'Lunas' THEN 1 END) as paid_inv,
              COUNT(CASE WHEN i.status != 'Dibatalkan' AND i.status != 'Lunas' THEN 1 END) as unpaid_inv
       FROM customers c
       LEFT JOIN invoices i ON i.customer_id = c.id ${usePeriod ? 'AND i.billing_period = ?' : ''}
       WHERE c.group_id IS NOT NULL
       GROUP BY c.group_id, c.id`,
    )
    .all(...(usePeriod ? [period] : [])) as Array<{
    group_id: number;
    customer_id: number;
    paid_inv: number;
    unpaid_inv: number;
  }>;

  const paidByGroup = new Map<number, number>();
  for (const row of custStatusRows) {
    if (Number(row.paid_inv || 0) > 0 && Number(row.unpaid_inv || 0) === 0) {
      paidByGroup.set(row.group_id, (paidByGroup.get(row.group_id) || 0) + 1);
    }
  }

  const payoutRows = db
    .prepare(
      `SELECT p.group_id,
              COALESCE(SUM(p.paid_customer_count), 0) as paid_fee_customer_count,
              COALESCE(SUM(p.total_fee_amount), 0) as paid_fee_amount
       FROM customer_group_fee_payouts p
       JOIN expenses e ON e.id = p.expense_id
       WHERE e.status = 'TERCATAT' ${usePeriod ? 'AND p.billing_period = ?' : ''}
       GROUP BY p.group_id`,
    )
    .all(...(usePeriod ? [period] : [])) as Array<{
    group_id: number;
    paid_fee_customer_count: number;
    paid_fee_amount: number;
  }>;

  const payoutByGroup = new Map<number, { count: number; amount: number }>();
  for (const p of payoutRows) {
    payoutByGroup.set(p.group_id, {
      count: Number(p.paid_fee_customer_count || 0),
      amount: roundMoney(Number(p.paid_fee_amount || 0)),
    });
  }

  const enriched = rows.map((g) => {
    const custCount = Number(g.customer_count || 0);
    const paidCustCount = paidByGroup.get(g.id) || 0;
    const unpaidCustCount = Math.max(0, custCount - paidCustCount);
    const feePerCust = Math.max(0, Number(g.fee_per_paid_customer ?? 5000));
    const estimatedFeeTotal = roundMoney(paidCustCount * feePerCust);
    const payout = payoutByGroup.get(g.id) || { count: 0, amount: 0 };
    const remainingFeeCustCount = Math.max(0, paidCustCount - payout.count);
    const remainingFeeAmount = usePeriod
      ? roundMoney(remainingFeeCustCount * feePerCust)
      : Math.max(0, roundMoney(estimatedFeeTotal - payout.amount));
    const feeStatus =
      paidCustCount === 0 || feePerCust <= 0
        ? 'TIDAK_ADA'
        : remainingFeeCustCount === 0
        ? 'SUDAH_DIBAYAR'
        : payout.count > 0
        ? 'SEBAGIAN'
        : 'BELUM_DIBAYAR';

    return {
      ...g,
      fee_per_paid_customer: feePerCust,
      paid_customer_count: paidCustCount,
      unpaid_customer_count: unpaidCustCount,
      estimated_fee_total: estimatedFeeTotal,
      net_revenue_after_fee: roundMoney(Number(g.total_revenue || 0) - estimatedFeeTotal),
      paid_fee_customer_count: payout.count,
      paid_fee_amount: payout.amount,
      remaining_fee_customer_count: remainingFeeCustCount,
      remaining_fee_amount: remainingFeeAmount,
      fee_status: feeStatus,
    };
  });

  res.json(enriched);
});

coreRouter.get('/customer-groups/:id/detail', requireAuth, (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const period = String(req.query.period || 'ALL').trim();
  const usePeriod = Boolean(period && period !== 'ALL');
  const group = db.prepare(`SELECT * FROM customer_groups WHERE id = ?`).get(id) as any;
  if (!group) {
    res.status(404).json({ error: 'Kelompok pelanggan tidak ditemukan.' });
    return;
  }

  const feePerCust = Math.max(0, Number(group.fee_per_paid_customer ?? 5000));

  const rawCustomers = db
    .prepare(
      `SELECT c.id, c.customer_code, c.name, c.phone, c.internet_package, c.package_price, c.status, c.notes,
              COUNT(CASE WHEN i.status != 'Dibatalkan' THEN i.id END) as invoice_count,
              COUNT(CASE WHEN i.status = 'Lunas' THEN i.id END) as paid_invoice_count,
              COUNT(CASE WHEN i.status != 'Dibatalkan' AND i.status != 'Lunas' THEN i.id END) as unpaid_invoice_count,
              COALESCE(SUM(CASE WHEN i.status != 'Dibatalkan' THEN i.amount ELSE 0 END), 0) as total_billed,
              COALESCE(SUM(CASE WHEN i.status != 'Dibatalkan' THEN i.paid_amount ELSE 0 END), 0) as total_paid,
              COALESCE(SUM(CASE WHEN i.status != 'Dibatalkan' THEN i.remaining_amount ELSE 0 END), 0) as total_unpaid,
              GROUP_CONCAT(NULLIF(TRIM(i.notes), ''), ' | ') as invoice_notes
       FROM customers c
       LEFT JOIN invoices i ON i.customer_id = c.id ${usePeriod ? 'AND i.billing_period = ?' : ''}
       WHERE c.group_id = ?
       GROUP BY c.id
       ORDER BY c.name ASC`,
    )
    .all(...(usePeriod ? [period, id] : [id])) as any[];

  const customers = rawCustomers.map((c) => {
    const isPaid = Number(c.paid_invoice_count || 0) > 0 && Number(c.unpaid_invoice_count || 0) === 0;
    const feeDeduction = isPaid ? feePerCust : 0;
    const mergedNotes = [c.notes, c.invoice_notes]
      .map((val) => String(val || '').trim())
      .filter(Boolean)
      .join(' · ');
    return {
      ...c,
      is_paid: isPaid,
      payment_status_label: isPaid ? 'Sudah Bayar' : 'Belum Bayar',
      fee_deduction: feeDeduction,
      net_paid: roundMoney(Number(c.total_paid || 0) - feeDeduction),
      default_note: mergedNotes,
    };
  });

  const paidCustomerSet = new Set(customers.filter((c) => c.is_paid).map((c) => c.id));

  const rawInvoices = db
    .prepare(
      `SELECT i.*, c.customer_code, c.phone as customer_phone, c.notes as customer_notes
       FROM invoices i
       JOIN customers c ON c.id = i.customer_id
       WHERE c.group_id = ? AND i.status != 'Dibatalkan' ${usePeriod ? 'AND i.billing_period = ?' : ''}
       ORDER BY i.billing_period DESC, i.due_date DESC, i.id DESC`,
    )
    .all(...(usePeriod ? [id, period] : [id])) as any[];

  const invoices = rawInvoices.map((inv) => {
    const isPaid = inv.status === 'Lunas';
    const feeDeduction = isPaid ? feePerCust : 0;
    return {
      ...inv,
      fee_deduction: feeDeduction,
      net_paid: roundMoney(Number(inv.paid_amount || 0) - feeDeduction),
    };
  });

  const feePayouts = db
    .prepare(
      `SELECT p.*,
              e.expense_number, e.status as expense_status,
              j.journal_number,
              c.code as source_coa_code, c.name as source_coa_name,
              u.full_name as created_by_name
       FROM customer_group_fee_payouts p
       JOIN expenses e ON e.id = p.expense_id
       JOIN journals j ON j.id = p.journal_id
       JOIN coa_accounts c ON c.id = p.source_coa_id
       LEFT JOIN users u ON u.id = p.created_by
       WHERE p.group_id = ? ${usePeriod ? 'AND p.billing_period = ?' : ''}
       ORDER BY p.payment_date DESC, p.id DESC`,
    )
    .all(...(usePeriod ? [id, period] : [id])) as any[];

  const activePayouts = feePayouts.filter((p) => p.expense_status === 'TERCATAT');
  const paidFeeCustomerCount = activePayouts.reduce((s, p) => s + Number(p.paid_customer_count || 0), 0);
  const paidFeeAmount = roundMoney(activePayouts.reduce((s, p) => s + Number(p.total_fee_amount || 0), 0));
  const paidAdminFeeAmount = roundMoney(activePayouts.reduce((s, p) => s + Number(p.admin_fee || 0), 0));

  const totalBilled = roundMoney(invoices.reduce((s, r) => s + Number(r.amount || 0), 0));
  const totalPaid = roundMoney(invoices.reduce((s, r) => s + Number(r.paid_amount || 0), 0));
  const totalUnpaid = roundMoney(invoices.reduce((s, r) => s + Number(r.remaining_amount || 0), 0));
  const paidCustomerCount = paidCustomerSet.size;
  const unpaidCustomerCount = Math.max(0, customers.length - paidCustomerCount);
  const totalFee = roundMoney(paidCustomerCount * feePerCust);
  const remainingFeeCustomerCount = Math.max(0, paidCustomerCount - paidFeeCustomerCount);
  const remainingFeeAmount = usePeriod
    ? roundMoney(remainingFeeCustomerCount * feePerCust)
    : Math.max(0, roundMoney(totalFee - paidFeeAmount));
  const feeStatus =
    paidCustomerCount === 0 || feePerCust <= 0
      ? 'TIDAK_ADA'
      : remainingFeeCustomerCount === 0
      ? 'SUDAH_DIBAYAR'
      : paidFeeCustomerCount > 0
      ? 'SEBAGIAN'
      : 'BELUM_DIBAYAR';

  const summary = {
    period: usePeriod ? period : 'ALL',
    customer_count: customers.length,
    paid_customer_count: paidCustomerCount,
    unpaid_customer_count: unpaidCustomerCount,
    invoice_count: invoices.length,
    total_billed: totalBilled,
    total_paid: totalPaid,
    total_unpaid: totalUnpaid,
    paid_invoice_count: invoices.filter((r) => r.status === 'Lunas').length,
    unpaid_invoice_count: invoices.filter((r) => r.status !== 'Lunas').length,
    fee_per_paid_customer: feePerCust,
    total_fee: totalFee,
    net_revenue_after_fee: roundMoney(totalPaid - totalFee - paidAdminFeeAmount),
    paid_fee_customer_count: paidFeeCustomerCount,
    paid_fee_amount: paidFeeAmount,
    paid_admin_fee_amount: paidAdminFeeAmount,
    remaining_fee_customer_count: remainingFeeCustomerCount,
    remaining_fee_amount: remainingFeeAmount,
    fee_status: feeStatus,
  };

  res.json({
    group: { ...group, fee_per_paid_customer: feePerCust },
    summary,
    customers,
    invoices,
    feePayouts,
  });
});

coreRouter.post('/customer-groups', requireAuth, requirePermission('manage_customers'), (req: AuthenticatedRequest, res) => {
  try {
    const { name, category_type, description, fee_per_paid_customer } = req.body || {};
    if (!name) {
      res.status(400).json({ error: 'Nama kelompok wajib diisi.' });
      return;
    }
    const feeVal =
      fee_per_paid_customer !== undefined && fee_per_paid_customer !== ''
        ? Math.max(0, roundMoney(Number(fee_per_paid_customer)))
        : 5000;
    const db = getDb();
    const info = db
      .prepare(`INSERT INTO customer_groups (name, category_type, description, fee_per_paid_customer) VALUES (?, ?, ?, ?)`)
      .run(String(name).trim(), String(category_type || 'Wilayah'), String(description || ''), feeVal);
    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'CREATE_CUSTOMER_GROUP',
      entityType: 'customer_groups',
      entityId: Number(info.lastInsertRowid),
      summary: `Membuat kelompok pelanggan "${name}" (Fee Rp${feeVal.toLocaleString('id-ID')}/pelanggan)`,
    });
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal membuat kelompok.' });
  }
});

coreRouter.patch('/customer-groups/:id', requireAuth, requirePermission('manage_customers'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const { name, category_type, description, fee_per_paid_customer, is_active } = req.body || {};
  const feeVal =
    fee_per_paid_customer !== undefined && fee_per_paid_customer !== ''
      ? Math.max(0, roundMoney(Number(fee_per_paid_customer)))
      : null;
  db.prepare(
    `UPDATE customer_groups SET
      name = COALESCE(?, name),
      category_type = COALESCE(?, category_type),
      description = COALESCE(?, description),
      fee_per_paid_customer = COALESCE(?, fee_per_paid_customer),
      is_active = COALESCE(?, is_active)
     WHERE id = ?`,
  ).run(
    name ?? null,
    category_type ?? null,
    description ?? null,
    feeVal,
    typeof is_active === 'boolean' ? (is_active ? 1 : 0) : null,
    id,
  );
  logAudit(db, {
    userId: req.user!.id,
    username: req.user!.username,
    action: 'UPDATE_CUSTOMER_GROUP',
    entityType: 'customer_groups',
    entityId: id,
    summary: `Memperbarui kelompok pelanggan #${id}`,
  });
  res.json({ ok: true });
});

coreRouter.post('/customer-groups/:id/pay-fee', requireAuth, requirePermission('manage_expenses'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const groupId = Number(req.params.id);
    const body = req.body || {};
    const billingPeriod = String(body.billing_period || '').trim();
    if (!/^\d{4}-\d{2}$/.test(billingPeriod)) {
      res.status(400).json({ error: 'Pilih bulan tagihan yang spesifik (format YYYY-MM) sebelum membayar fee kelompok.' });
      return;
    }

    const sourceCoaId = Number(body.source_coa_id || 0);
    if (!sourceCoaId) {
      res.status(400).json({ error: 'Pilih akun Kas / Bank pembayar terlebih dahulu.' });
      return;
    }

    const paymentDate = String(body.payment_date || getJakartaTodayYmd()).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) {
      res.status(400).json({ error: 'Format tanggal pembayaran tidak valid (YYYY-MM-DD).' });
      return;
    }

    const recipientName = String(body.recipient_name || '').trim();
    const notes = String(body.notes || '').trim();

    const result = db.transaction(() => {
      const group = db.prepare(`SELECT * FROM customer_groups WHERE id = ?`).get(groupId) as any;
      if (!group) {
        throw new Error('Kelompok pelanggan tidak ditemukan.');
      }

      const sourceCoa = db
        .prepare(`SELECT id, code, name, is_active FROM coa_accounts WHERE id = ? AND is_active = 1`)
        .get(sourceCoaId) as { id: number; code: string; name: string; is_active: number } | undefined;
      if (!sourceCoa || !String(sourceCoa.code || '').startsWith('110') || sourceCoa.code === '1105') {
        throw new Error('Rekening pembayar harus berupa akun Kas / Bank aktif (bukan Clearing Tripay).');
      }

      const custRows = db
        .prepare(
          `SELECT c.id as customer_id,
                  COUNT(CASE WHEN i.status = 'Lunas' THEN 1 END) as paid_inv,
                  COUNT(CASE WHEN i.status != 'Dibatalkan' AND i.status != 'Lunas' THEN 1 END) as unpaid_inv
           FROM customers c
           LEFT JOIN invoices i ON i.customer_id = c.id AND i.billing_period = ?
           WHERE c.group_id = ?
           GROUP BY c.id`,
        )
        .all(billingPeriod, groupId) as Array<{ customer_id: number; paid_inv: number; unpaid_inv: number }>;

      const paidCustomerCount = custRows.filter((r) => Number(r.paid_inv || 0) > 0 && Number(r.unpaid_inv || 0) === 0).length;
      const alreadyPaidRow = db
        .prepare(
          `SELECT COALESCE(SUM(p.paid_customer_count), 0) as cnt
           FROM customer_group_fee_payouts p
           JOIN expenses e ON e.id = p.expense_id
           WHERE p.group_id = ? AND p.billing_period = ? AND e.status = 'TERCATAT'`,
        )
        .get(groupId, billingPeriod) as { cnt: number };

      const alreadyPaidCount = Number(alreadyPaidRow?.cnt || 0);
      const remainingCustomers = Math.max(0, paidCustomerCount - alreadyPaidCount);
      if (remainingCustomers <= 0) {
        throw new Error(
          paidCustomerCount === 0
            ? `Belum ada pelanggan berstatus Sudah Bayar pada periode ${billingPeriod}.`
            : `Fee kelompok periode ${billingPeriod} untuk ${paidCustomerCount} pelanggan lunas sudah dicatat/dibayarkan seluruhnya.`,
        );
      }

      const targetCount =
        body.paid_customer_count !== undefined && body.paid_customer_count !== ''
          ? Math.floor(Number(body.paid_customer_count))
          : remainingCustomers;
      if (!Number.isFinite(targetCount) || targetCount < 1 || targetCount > remainingCustomers) {
        throw new Error(`Jumlah pelanggan yang dibayarkan fee-nya harus antara 1 s/d ${remainingCustomers}.`);
      }

      const feePerCust =
        body.fee_per_customer !== undefined && body.fee_per_customer !== ''
          ? roundMoney(Number(body.fee_per_customer))
          : Math.max(0, Number(group.fee_per_paid_customer ?? 5000));
      if (!Number.isFinite(feePerCust) || feePerCust <= 0) {
        throw new Error('Nominal fee per pelanggan harus lebih dari Rp0.');
      }

      const totalFeeAmount = roundMoney(targetCount * feePerCust);
      if (totalFeeAmount <= 0) {
        throw new Error('Total pembayaran fee harus lebih dari Rp0.');
      }

      const adminFee =
        body.admin_fee !== undefined && body.admin_fee !== ''
          ? roundMoney(Number(body.admin_fee))
          : 0;
      if (!Number.isFinite(adminFee) || adminFee < 0) {
        throw new Error('Nominal admin transfer tidak boleh bernilai negatif.');
      }

      const totalDisbursed = roundMoney(totalFeeAmount + adminFee);

      const feeCoa = getCoaByCode(db, '5110');
      const adminCoa = adminFee > 0 ? getCoaByCode(db, '5109') : null;
      const feeCategory = db
        .prepare(`SELECT id FROM expense_categories WHERE name = 'Fee Izin Kelompok Pelanggan' LIMIT 1`)
        .get() as { id: number } | undefined;
      if (!feeCategory) {
        throw new Error('Kategori pengeluaran "Fee Izin Kelompok Pelanggan" tidak ditemukan.');
      }

      const accPeriod = paymentDate.slice(0, 7);
      let expNumber = `FEE-${billingPeriod.replace('-', '')}-${Date.now().toString().slice(-5)}`;
      const dupExp = db.prepare(`SELECT id FROM expenses WHERE expense_number = ?`).get(expNumber);
      if (dupExp) {
        expNumber = `${expNumber}-${Math.floor(10 + Math.random() * 89)}`;
      }

      const vendorName = recipientName || `Ketua ${group.name}`;
      const adminLabel = adminFee > 0 ? ` + Admin Transfer Rp${adminFee.toLocaleString('id-ID')}` : '';
      const descText = `Fee Izin ${group.name} (${billingPeriod}) · ${targetCount} pel. x Rp${feePerCust.toLocaleString('id-ID')}${adminLabel}${notes ? ` — ${notes}` : ''}`;

      const journalLines = [
        {
          coaId: feeCoa.id,
          debit: totalFeeAmount,
          credit: 0,
          description: `Beban Fee Izin ${group.name} (${billingPeriod})`,
        },
        ...(adminFee > 0 && adminCoa
          ? [
              {
                coaId: adminCoa.id,
                debit: adminFee,
                credit: 0,
                description: `Admin transfer pembayaran fee ${group.name} (${billingPeriod})`,
              },
            ]
          : []),
        {
          coaId: sourceCoa.id,
          debit: 0,
          credit: totalDisbursed,
          description: `Pembayaran fee ${group.name}${adminFee > 0 ? ' + admin transfer' : ''} via ${sourceCoa.name}`,
        },
      ];

      const journalId = createJournal(db, {
        journalDate: paymentDate,
        referenceType: 'EXPENSE',
        referenceCode: expNumber,
        description: descText,
        createdBy: req.user!.id,
        approvedBy: req.user!.id,
        prefix: 'FEE',
        lines: journalLines,
      });

      const expInfo = db
        .prepare(
          `INSERT INTO expenses (
            expense_number, category_id, description, amount, transaction_date, accounting_period,
            source_coa_id, target_coa_id, is_fixed_asset, payment_status, due_date, vendor_name, paid_at,
            proof_filename, proof_data_url, journal_id, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'LUNAS', '', ?, ?, '', '', ?, ?)`,
        )
        .run(
          expNumber,
          feeCategory.id,
          descText,
          totalDisbursed,
          paymentDate,
          accPeriod,
          sourceCoa.id,
          feeCoa.id,
          vendorName,
          paymentDate,
          journalId,
          req.user!.id,
        );
      const expenseId = Number(expInfo.lastInsertRowid);

      db.prepare(`UPDATE journals SET reference_id = ? WHERE id = ?`).run(expenseId, journalId);

      const payoutInfo = db
        .prepare(
          `INSERT INTO customer_group_fee_payouts (
            group_id, billing_period, paid_customer_count, fee_per_customer, total_fee_amount, admin_fee,
            payment_date, source_coa_id, expense_id, journal_id, recipient_name, notes, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          groupId,
          billingPeriod,
          targetCount,
          feePerCust,
          totalFeeAmount,
          adminFee,
          paymentDate,
          sourceCoa.id,
          expenseId,
          journalId,
          vendorName,
          notes,
          req.user!.id,
        );

      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'PAY_GROUP_FEE',
        entityType: 'customer_group_fee_payouts',
        entityId: Number(payoutInfo.lastInsertRowid),
        summary: `Membayar fee "${group.name}" (${billingPeriod}): ${targetCount} pel. x Rp${feePerCust.toLocaleString('id-ID')} = Rp${totalFeeAmount.toLocaleString('id-ID')}${adminLabel} (${expNumber})`,
        ipAddress: req.ip,
      });

      return {
        id: Number(payoutInfo.lastInsertRowid),
        expense_id: expenseId,
        expense_number: expNumber,
        journal_id: journalId,
        paid_customer_count: targetCount,
        fee_per_customer: feePerCust,
        total_fee_amount: totalFeeAmount,
        admin_fee: adminFee,
        total_disbursed: totalDisbursed,
      };
    })();

    res.status(201).json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal mencatat pembayaran fee kelompok.' });
  }
});

coreRouter.delete('/customer-groups/:id', requireAuth, requirePermission('manage_customers'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  db.transaction(() => {
    db.prepare(`UPDATE customers SET group_id = NULL WHERE group_id = ?`).run(id);
    db.prepare(`DELETE FROM customer_groups WHERE id = ?`).run(id);
    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'DELETE_CUSTOMER_GROUP',
      entityType: 'customer_groups',
      entityId: id,
      summary: `Menghapus kelompok pelanggan #${id}`,
    });
  })();
  res.json({ ok: true });
});

// ==================== CUSTOMERS ====================
coreRouter.get('/customers', requireAuth, (req, res) => {
  const db = getDb();
  const { search, status, pkg, region, groupId, balanceFilter } = req.query as Record<string, string>;
  const clauses: string[] = [];
  const params: Array<string | number> = [];

  if (search) {
    clauses.push(`(LOWER(c.name) LIKE ? OR LOWER(c.customer_code) LIKE ? OR c.phone LIKE ? OR LOWER(c.region) LIKE ?)`);
    const q = `%${search.toLowerCase()}%`;
    params.push(q, q, q, q);
  }
  if (status && status !== 'ALL') {
    clauses.push(`c.status = ?`);
    params.push(status);
  }
  if (pkg && pkg !== 'ALL') {
    clauses.push(`c.internet_package = ?`);
    params.push(pkg);
  }
  if (region && region !== 'ALL') {
    clauses.push(`c.region = ?`);
    params.push(region);
  }
  if (groupId && groupId !== 'ALL') {
    if (groupId === 'NONE') clauses.push(`c.group_id IS NULL`);
    else {
      clauses.push(`c.group_id = ?`);
      params.push(Number(groupId));
    }
  }
  if (balanceFilter === 'UNPAID') {
    clauses.push(
      `COALESCE((SELECT SUM(remaining_amount) FROM invoices i WHERE i.customer_id = c.id AND i.status != 'Dibatalkan'), 0) > 0.01`,
    );
  } else if (balanceFilter === 'CREDIT') {
    clauses.push(
      `COALESCE((SELECT SUM(remaining_credit) FROM customer_balances cb WHERE cb.customer_id = c.id), 0) > 0.01`,
    );
  } else if (balanceFilter === 'OVERDUE') {
    clauses.push(
      `EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id = c.id AND i.status = 'Terlambat' AND i.remaining_amount > 0.01)`,
    );
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT c.*, g.name as group_name,
              COALESCE((SELECT SUM(remaining_credit) FROM customer_balances cb WHERE cb.customer_id = c.id), 0) as credit_balance,
              COALESCE((SELECT SUM(remaining_amount) FROM invoices i WHERE i.customer_id = c.id AND i.status != 'Dibatalkan'), 0) as total_unpaid
       FROM customers c
       LEFT JOIN customer_groups g ON g.id = c.group_id
       ${where}
       ORDER BY c.name ASC`,
    )
    .all(...params);
  res.json(rows);
});

coreRouter.get('/customers/:id/detail', requireAuth, (req, res) => {
  const db = getDb();
  syncOverdueInvoices(db);
  const id = Number(req.params.id);
  const customer = db
    .prepare(
      `SELECT c.*, g.name as group_name,
              COALESCE((SELECT SUM(remaining_credit) FROM customer_balances cb WHERE cb.customer_id = c.id), 0) as credit_balance,
              COALESCE((SELECT SUM(remaining_amount) FROM invoices i WHERE i.customer_id = c.id AND i.status != 'Dibatalkan'), 0) as total_unpaid
       FROM customers c
       LEFT JOIN customer_groups g ON g.id = c.group_id
       WHERE c.id = ?`,
    )
    .get(id) as any;

  if (!customer) {
    res.status(404).json({ error: 'Pelanggan tidak ditemukan.' });
    return;
  }

  const invoices = db
    .prepare(
      `SELECT * FROM invoices WHERE customer_id = ? ORDER BY billing_period DESC, issue_date DESC, id DESC`,
    )
    .all(id) as any[];

  const manualPayments = db
    .prepare(
      `SELECT mp.id, mp.payment_number as ref_code, 'MANUAL' as source, mp.payment_date as pay_date,
              mp.amount, mp.verification_status as status, pm.name as method_name,
              mp.reference_number, mp.notes, mp.invoice_id, mp.invoice_ids_json,
              COALESCE(i.invoice_number, '') as invoice_number
       FROM manual_payments mp
       JOIN payment_methods pm ON pm.id = mp.payment_method_id
       LEFT JOIN invoices i ON i.id = mp.invoice_id
       WHERE mp.customer_id = ?
       ORDER BY mp.payment_date DESC, mp.id DESC`,
    )
    .all(id) as any[];

  const tripayPayments = db
    .prepare(
      `SELECT t.id, t.reference as ref_code, 'TRIPAY' as source,
              COALESCE(NULLIF(t.paid_time, ''), t.created_time) as pay_date,
              t.amount_received as amount, t.amount as gross_amount, t.fee_merchant,
              t.status, t.reconciliation_status, COALESCE(NULLIF(t.payment_name, ''), t.payment_method) as method_name,
              t.merchant_ref as reference_number, COALESCE(i.invoice_number, '') as invoice_number
       FROM tripay_transactions t
       LEFT JOIN invoices i ON i.id = t.matched_invoice_id
       WHERE t.matched_customer_id = ? OR i.customer_id = ?
       ORDER BY COALESCE(NULLIF(t.paid_time, ''), t.created_time) DESC, t.id DESC`,
    )
    .all(id, id) as any[];

  const credits = db
    .prepare(`SELECT * FROM customer_balances WHERE customer_id = ? ORDER BY id DESC`)
    .all(id) as any[];

  const creditHistory = db
    .prepare(
      `SELECT rh.*, i.invoice_number
       FROM reconciliation_history rh
       LEFT JOIN invoices i ON i.id = rh.invoice_id
       WHERE rh.customer_id = ? AND rh.action = 'APPLY_CUSTOMER_CREDIT'
       ORDER BY rh.id DESC`,
    )
    .all(id) as any[];

  const activeInvoices = invoices.filter((inv) => inv.status !== 'Dibatalkan');
  const summary = {
    total_invoices: activeInvoices.length,
    paid_invoices: activeInvoices.filter((inv) => inv.status === 'Lunas').length,
    unpaid_invoices: activeInvoices.filter((inv) => Number(inv.remaining_amount || 0) > 0.01).length,
    overdue_invoices: activeInvoices.filter((inv) => inv.status === 'Terlambat').length,
    total_billed: roundMoney(activeInvoices.reduce((s, inv) => s + Number(inv.amount || 0), 0)),
    total_paid: roundMoney(activeInvoices.reduce((s, inv) => s + Number(inv.paid_amount || 0), 0)),
    total_unpaid: roundMoney(activeInvoices.reduce((s, inv) => s + Number(inv.remaining_amount || 0), 0)),
    credit_balance: roundMoney(Number(customer.credit_balance || 0)),
  };

  res.json({
    customer,
    summary,
    invoices,
    payments: [...tripayPayments, ...manualPayments].sort((a, b) =>
      String(b.pay_date || '').localeCompare(String(a.pay_date || '')),
    ),
    credits,
    creditHistory,
  });
});

coreRouter.post('/customers', requireAuth, requirePermission('manage_customers'), (req: AuthenticatedRequest, res) => {
  try {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    if (!name) {
      res.status(400).json({ error: 'Nama pelanggan wajib diisi.' });
      return;
    }
    const rawCode = String(b.customer_code || '').trim();
    const customerCode =
      rawCode || `AUTO-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    const db = getDb();
    let autoReconciledTripayCount = 0;
    const customerId = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO customers (customer_code, name, phone, address, region, internet_package, package_price, subscription_date, status, notes, group_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          customerCode,
          name,
          String(b.phone || ''),
          String(b.address || ''),
          String(b.region || ''),
          String(b.internet_package || ''),
          Number(b.package_price || 0),
          String(b.subscription_date || getJakartaTodayYmd()),
          b.status || 'Aktif',
          String(b.notes || ''),
          b.group_id ? Number(b.group_id) : null,
        );
      const id = Number(info.lastInsertRowid);
      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'CREATE_CUSTOMER',
        entityType: 'customers',
        entityId: id,
        summary: `Menambahkan pelanggan ${name}${rawCode ? ` (${rawCode})` : ''}`,
        afterData: b,
      });
      autoReconciledTripayCount = reconcilePendingPaidTripayTransactions(db, req.user!.id, req.user!.username).matchedCount;
      return id;
    })();
    res.status(201).json({ id: customerId, customer_code: customerCode, autoReconciledTripayCount });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menambah pelanggan.' });
  }
});

coreRouter.patch('/customers/:id', requireAuth, requirePermission('manage_customers'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const before = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(id) as any;
  if (!before) {
    res.status(404).json({ error: 'Pelanggan tidak ditemukan.' });
    return;
  }
  const b = req.body || {};
  const nextCode =
    b.customer_code !== undefined
      ? String(b.customer_code || '').trim() ||
        (String(before.customer_code || '').startsWith('AUTO-')
          ? before.customer_code
          : `AUTO-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`)
      : before.customer_code;

  const autoReconciledTripayCount = db.transaction(() => {
    db.prepare(
      `UPDATE customers SET
        customer_code = ?,
        name = COALESCE(?, name),
        phone = COALESCE(?, phone),
        address = COALESCE(?, address),
        region = COALESCE(?, region),
        internet_package = COALESCE(?, internet_package),
        package_price = COALESCE(?, package_price),
        subscription_date = COALESCE(?, subscription_date),
        status = COALESCE(?, status),
        notes = COALESCE(?, notes),
        group_id = ?,
        is_active = COALESCE(?, is_active),
        updated_at = datetime('now')
       WHERE id = ?`,
    ).run(
      nextCode,
      b.name ?? null,
      b.phone ?? null,
      b.address ?? null,
      b.region ?? null,
      b.internet_package ?? null,
      b.package_price !== undefined ? Number(b.package_price) : null,
      b.subscription_date ?? null,
      b.status ?? null,
      b.notes ?? null,
      b.group_id === undefined ? before.group_id : b.group_id ? Number(b.group_id) : null,
      typeof b.is_active === 'boolean' ? (b.is_active ? 1 : 0) : null,
      id,
    );

    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'UPDATE_CUSTOMER',
      entityType: 'customers',
      entityId: id,
      summary: `Memperbarui data pelanggan ${before.customer_code} - ${before.name}`,
      beforeData: before,
      afterData: b,
    });
    return reconcilePendingPaidTripayTransactions(db, req.user!.id, req.user!.username).matchedCount;
  })();
  res.json({ ok: true, autoReconciledTripayCount });
});

coreRouter.post('/customers/:id/deactivate', requireAuth, requirePermission('manage_customers'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const before = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(id) as any;
  if (!before) {
    res.status(404).json({ error: 'Pelanggan tidak ditemukan.' });
    return;
  }
  // Never delete customer history! Only deactivate / set Berhenti
  db.prepare(`UPDATE customers SET is_active = 0, status = 'Berhenti', updated_at = datetime('now') WHERE id = ?`).run(id);
  logAudit(db, {
    userId: req.user!.id,
    username: req.user!.username,
    action: 'DEACTIVATE_CUSTOMER',
    entityType: 'customers',
    entityId: id,
    summary: `Menonaktifkan pelanggan ${before.customer_code} - ${before.name} (histori transaksi tetap dipertahankan)`,
    beforeData: before,
  });
  res.json({ ok: true });
});

function getCustomerDeleteBlockReasons(db: ReturnType<typeof getDb>, customerId: number): string[] {
  const reasons: string[] = [];
  const invCount = (
    db.prepare(`SELECT COUNT(*) as c FROM invoices WHERE customer_id = ?`).get(customerId) as { c: number }
  ).c;
  if (invCount > 0) reasons.push(`${invCount} invoice`);

  const mpCount = (
    db.prepare(`SELECT COUNT(*) as c FROM manual_payments WHERE customer_id = ?`).get(customerId) as { c: number }
  ).c;
  if (mpCount > 0) reasons.push(`${mpCount} pembayaran manual`);

  const balCount = (
    db.prepare(`SELECT COUNT(*) as c FROM customer_balances WHERE customer_id = ?`).get(customerId) as { c: number }
  ).c;
  if (balCount > 0) reasons.push(`${balCount} histori saldo deposit`);

  const tripayCount = (
    db.prepare(`SELECT COUNT(*) as c FROM tripay_transactions WHERE matched_customer_id = ?`).get(customerId) as {
      c: number;
    }
  ).c;
  if (tripayCount > 0) reasons.push(`${tripayCount} transaksi Tripay tertaut`);

  const reconCount = (
    db.prepare(`SELECT COUNT(*) as c FROM reconciliation_history WHERE customer_id = ?`).get(customerId) as {
      c: number;
    }
  ).c;
  if (reconCount > 0) reasons.push(`${reconCount} log rekonsiliasi`);

  return reasons;
}

coreRouter.delete('/customers/:id', requireAuth, requirePermission('manage_customers'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID pelanggan tidak valid.' });
    return;
  }

  const before = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(id) as any;
  if (!before) {
    res.status(404).json({ error: 'Pelanggan tidak ditemukan.' });
    return;
  }

  const reasons = getCustomerDeleteBlockReasons(db, id);
  if (reasons.length > 0) {
    res.status(400).json({
      error: `Pelanggan "${before.name}" tidak dapat dihapus permanen karena sudah memiliki ${reasons.join(', ')}. Gunakan status Berhenti/Nonaktifkan agar histori akuntansi tetap utuh.`,
    });
    return;
  }

  db.transaction(() => {
    db.prepare(`DELETE FROM customers WHERE id = ?`).run(id);
    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'DELETE_CUSTOMER',
      entityType: 'customers',
      entityId: id,
      summary: `Menghapus permanen pelanggan ${before.customer_code} - ${before.name}`,
      beforeData: before,
    });
  })();

  res.json({ ok: true, id, name: before.name });
});

coreRouter.post('/customers/bulk-delete', requireAuth, requirePermission('manage_customers'), (req: AuthenticatedRequest, res) => {
  const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
  const ids = Array.from(
    new Set<number>(rawIds.map((v: unknown) => Number(v)).filter((n: number) => Number.isInteger(n) && n > 0)),
  );
  if (ids.length === 0) {
    res.status(400).json({ error: 'Pilih minimal satu pelanggan untuk dihapus.' });
    return;
  }

  const db = getDb();
  const deleted: Array<{ id: number; name: string }> = [];
  const skipped: Array<{ id: number; name: string; reason: string }> = [];

  db.transaction(() => {
    for (const id of ids) {
      const cust = db.prepare(`SELECT id, customer_code, name FROM customers WHERE id = ?`).get(id) as
        | { id: number; customer_code: string; name: string }
        | undefined;
      if (!cust) continue;

      const reasons = getCustomerDeleteBlockReasons(db, id);
      if (reasons.length > 0) {
        skipped.push({
          id,
          name: cust.name,
          reason: `Memiliki ${reasons.join(', ')}`,
        });
        continue;
      }

      db.prepare(`DELETE FROM customers WHERE id = ?`).run(id);
      deleted.push({ id, name: cust.name });
    }

    if (deleted.length > 0) {
      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'BULK_DELETE_CUSTOMERS',
        entityType: 'customers',
        summary: `Menghapus permanen ${deleted.length} pelanggan terpilih (${deleted.map((d) => d.name).slice(0, 10).join(', ')}${deleted.length > 10 ? ', ...' : ''})${skipped.length > 0 ? `; ${skipped.length} dilewati karena ada histori transaksi` : ''}`,
        afterData: { deletedIds: deleted.map((d) => d.id), skippedCount: skipped.length },
      });
    }
  })();

  res.json({
    deletedCount: deleted.length,
    skippedCount: skipped.length,
    skipped,
  });
});

coreRouter.post('/customers/:id/apply-credit', requireAuth, requirePermission('manage_invoices'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const customerId = Number(req.params.id);
    const { invoice_id, amount } = req.body || {};
    if (!invoice_id) {
      res.status(400).json({ error: 'Pilih tagihan tujuan yang akan dilunasi dengan saldo deposit.' });
      return;
    }

    const result = db.transaction(() => {
      const cust = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(customerId) as any;
      if (!cust) throw new Error('Pelanggan tidak ditemukan.');

      const inv = db.prepare(`SELECT * FROM invoices WHERE id = ? AND customer_id = ?`).get(Number(invoice_id), customerId) as any;
      if (!inv) throw new Error('Invoice tagihan tidak ditemukan untuk pelanggan ini.');
      if (inv.status === 'Dibatalkan' || inv.status === 'Lunas' || inv.remaining_amount <= 0.01) {
        throw new Error('Invoice sudah lunas atau dibatalkan.');
      }

      const creditRows = db
        .prepare(`SELECT * FROM customer_balances WHERE customer_id = ? AND remaining_credit > 0.01 ORDER BY id ASC`)
        .all(customerId) as any[];
      const totalCredit = roundMoney(creditRows.reduce((s, r) => s + Number(r.remaining_credit || 0), 0));
      if (totalCredit <= 0.01) {
        throw new Error('Pelanggan tidak memiliki saldo deposit tersisa.');
      }

      const requested = amount ? roundMoney(Number(amount)) : totalCredit;
      const toApply = roundMoney(Math.min(requested, totalCredit, inv.remaining_amount));
      if (toApply <= 0.01) {
        throw new Error('Nominal saldo yang dialokasikan harus lebih dari 0.');
      }

      let leftToDeduct = toApply;
      for (const row of creditRows) {
        if (leftToDeduct <= 0.01) break;
        const take = roundMoney(Math.min(leftToDeduct, Number(row.remaining_credit)));
        const nextRemCredit = roundMoney(Number(row.remaining_credit) - take);
        db.prepare(`UPDATE customer_balances SET remaining_credit = ? WHERE id = ?`).run(nextRemCredit, row.id);
        leftToDeduct = roundMoney(leftToDeduct - take);
      }

      const newPaid = roundMoney(Number(inv.paid_amount) + toApply);
      const newRem = roundMoney(Math.max(0, Number(inv.amount) - newPaid));
      const newStatus = newRem <= 0.01 ? 'Lunas' : 'Dibayar sebagian';
      db.prepare(`UPDATE invoices SET paid_amount = ?, remaining_amount = ?, status = ?, updated_at = datetime('now') WHERE id = ?`).run(
        newPaid,
        newRem,
        newStatus,
        inv.id,
      );

      const saldoCoaId = getCoaByCode(db, '2105').id;
      const piutangCoaId = getCoaByCode(db, '1110').id;
      const deferredRevCoaId = getCoaByCode(db, '2104').id;
      const revCoaId = getCoaByCode(db, '4101').id;
      const journalId = createJournal(db, {
        journalDate: getJakartaTodayYmd(),
        referenceType: 'CUSTOMER_CREDIT_APPLY',
        referenceId: inv.id,
        referenceCode: inv.invoice_number,
        description: `Penggunaan saldo deposit pelanggan ${cust.name} untuk ${inv.invoice_number}`,
        createdBy: req.user!.id,
        approvedBy: req.user!.id,
        prefix: 'SLD',
        lines: [
          { coaId: saldoCoaId, debit: toApply, credit: 0, description: `Pemakaian saldo deposit ${cust.customer_code}` },
          { coaId: piutangCoaId, debit: 0, credit: toApply, description: `Pelunasan piutang ${inv.invoice_number}` },
          { coaId: deferredRevCoaId, debit: toApply, credit: 0, description: `Pengakuan pendapatan ditangguhkan ${inv.invoice_number}` },
          { coaId: revCoaId, debit: 0, credit: toApply, description: `Pendapatan internet diterima ${inv.invoice_number}` },
        ],
      });

      db.prepare(
        `INSERT INTO reconciliation_history (invoice_id, customer_id, action, previous_status, new_status, notes, actor_id)
         VALUES (?, ?, 'APPLY_CUSTOMER_CREDIT', ?, ?, ?, ?)`,
      ).run(inv.id, customerId, inv.status, newStatus, `Alokasi saldo deposit Rp${toApply.toLocaleString('id-ID')} -> Jurnal #${journalId}`, req.user!.id);

      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'APPLY_CUSTOMER_CREDIT',
        entityType: 'invoices',
        entityId: inv.id,
        summary: `Alokasi saldo pelanggan ${cust.name} sebesar Rp${toApply.toLocaleString('id-ID')} ke ${inv.invoice_number} (Jurnal #${journalId})`,
      });

      return { applied: toApply, journalId, invoice_status: newStatus };
    })();

    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal mengalokasikan saldo pelanggan.' });
  }
});

coreRouter.post('/customers/bulk-status', requireAuth, requirePermission('manage_customers'), (req: AuthenticatedRequest, res) => {
  const ids = Array.isArray(req.body?.ids)
    ? req.body.ids.map((v: unknown) => Number(v)).filter((n: number) => Number.isInteger(n) && n > 0)
    : [];
  const status = String(req.body?.status || '').trim();
  const validStatuses = ['Aktif', 'Belum aktif', 'Isolir', 'Berhenti'];
  if (ids.length === 0 || !validStatuses.includes(status)) {
    res.status(400).json({ error: 'Pilih minimal satu pelanggan dan status yang valid.' });
    return;
  }

  const db = getDb();
  const placeholders = ids.map(() => '?').join(',');
  const result = db.transaction(() => {
    const info = db
      .prepare(`UPDATE customers SET status = ?, updated_at = datetime('now') WHERE id IN (${placeholders})`)
      .run(status, ...ids);
    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'BULK_UPDATE_CUSTOMER_STATUS',
      entityType: 'customers',
      summary: `Mengubah status massal ${info.changes} pelanggan menjadi "${status}" (IDs: ${ids.join(', ')})`,
      afterData: { ids, status },
    });
    return info.changes;
  })();

  res.json({ updated: result, status });
});

coreRouter.post('/customers/bulk-group', requireAuth, requirePermission('manage_customers'), (req: AuthenticatedRequest, res) => {
  const ids = Array.isArray(req.body?.ids)
    ? req.body.ids.map((v: unknown) => Number(v)).filter((n: number) => Number.isInteger(n) && n > 0)
    : [];
  const rawGroupId = req.body?.group_id;
  const groupId = rawGroupId === null || rawGroupId === '' || rawGroupId === 'NONE' ? null : Number(rawGroupId);

  if (ids.length === 0) {
    res.status(400).json({ error: 'Pilih minimal satu pelanggan terlebih dahulu.' });
    return;
  }

  const db = getDb();
  let groupLabel = 'Tanpa Kelompok';
  if (groupId !== null) {
    const g = db.prepare(`SELECT id, name FROM customer_groups WHERE id = ?`).get(groupId) as { id: number; name: string } | undefined;
    if (!g) {
      res.status(404).json({ error: 'Kelompok tujuan tidak ditemukan.' });
      return;
    }
    groupLabel = g.name;
  }

  const placeholders = ids.map(() => '?').join(',');
  const updated = db.transaction(() => {
    const info = db
      .prepare(`UPDATE customers SET group_id = ?, updated_at = datetime('now') WHERE id IN (${placeholders})`)
      .run(groupId, ...ids);
    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'BULK_UPDATE_CUSTOMER_GROUP',
      entityType: 'customers',
      summary: `Memindahkan ${info.changes} pelanggan ke kelompok "${groupLabel}" (IDs: ${ids.join(', ')})`,
      afterData: { ids, group_id: groupId },
    });
    return info.changes;
  })();

  res.json({ updated, group_id: groupId, group_name: groupLabel });
});

coreRouter.post('/customers/import', requireAuth, requirePermission('manage_customers'), (req: AuthenticatedRequest, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (rows.length === 0) {
    res.status(400).json({ error: 'Data import kosong.' });
    return;
  }
  const db = getDb();
  let inserted = 0;
  let updated = 0;
  const errors: string[] = [];

  db.transaction(() => {
    for (let idx = 0; idx < rows.length; idx++) {
      const r = rows[idx];
      const rawCode = String(
        r.customer_code || r['ID Pelanggan'] || r['ID Pelanggan (Opsional)'] || r.id_pelanggan || '',
      ).trim();
      const name = String(r.name || r['Nama Pelanggan'] || r.nama || '').trim();
      if (!name) {
        errors.push(`Baris ${idx + 1}: Nama pelanggan wajib diisi`);
        continue;
      }

      const phone = String(r.phone || r['Nomor HP'] || r.no_hp || '').trim();
      const groupName = String(r.group_name || r['Kelompok'] || r['Kelompok (Opsional)'] || r.kelompok || '').trim();
      let groupId: number | null = null;
      if (groupName) {
        const g = db.prepare(`SELECT id FROM customer_groups WHERE LOWER(name) = LOWER(?)`).get(groupName) as
          | { id: number }
          | undefined;
        if (g) groupId = g.id;
        else {
          const gInfo = db
            .prepare(`INSERT INTO customer_groups (name, category_type) VALUES (?, 'Wilayah')`)
            .run(groupName);
          groupId = Number(gInfo.lastInsertRowid);
        }
      }

      const validStatuses = ['Aktif', 'Belum aktif', 'Isolir', 'Berhenti'];
      const rawStatus = String(r.status || r['Status'] || 'Aktif').trim();
      const status = validStatuses.includes(rawStatus) ? rawStatus : 'Aktif';

      let existing: { id: number } | undefined;
      if (rawCode) {
        existing = db.prepare(`SELECT id FROM customers WHERE customer_code = ?`).get(rawCode) as
          | { id: number }
          | undefined;
      }
      if (!existing && phone) {
        existing = db
          .prepare(`SELECT id FROM customers WHERE LOWER(TRIM(name)) = LOWER(?) AND TRIM(phone) = ? LIMIT 1`)
          .get(name, phone) as { id: number } | undefined;
      }
      if (!existing && !rawCode) {
        const nameMatches = db
          .prepare(`SELECT id FROM customers WHERE LOWER(TRIM(name)) = LOWER(?)`)
          .all(name) as Array<{ id: number }>;
        if (nameMatches.length === 1) {
          existing = nameMatches[0];
        }
      }

      if (existing) {
        db.prepare(
          `UPDATE customers SET name = ?, phone = ?, address = ?, region = ?, internet_package = ?, package_price = ?, subscription_date = ?, status = ?, notes = ?, group_id = COALESCE(?, group_id), updated_at = datetime('now') WHERE id = ?`,
        ).run(
          name,
          phone,
          String(r.address || r['Alamat'] || ''),
          String(r.region || r['Wilayah'] || ''),
          String(r.internet_package || r['Paket Internet'] || ''),
          Number(r.package_price || r['Harga Paket'] || 0),
          String(r.subscription_date || r['Tanggal Berlangganan'] || getJakartaTodayYmd()),
          status,
          String(r.notes || r['Keterangan'] || r['Keterangan (Opsional)'] || ''),
          groupId,
          existing.id,
        );
        updated++;
      } else {
        const assignedCode =
          rawCode || `AUTO-${Date.now().toString(36).toUpperCase()}-${idx}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
        db.prepare(
          `INSERT INTO customers (customer_code, name, phone, address, region, internet_package, package_price, subscription_date, status, notes, group_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          assignedCode,
          name,
          phone,
          String(r.address || r['Alamat'] || ''),
          String(r.region || r['Wilayah'] || ''),
          String(r.internet_package || r['Paket Internet'] || ''),
          Number(r.package_price || r['Harga Paket'] || 0),
          String(r.subscription_date || r['Tanggal Berlangganan'] || getJakartaTodayYmd()),
          status,
          String(r.notes || r['Keterangan'] || r['Keterangan (Opsional)'] || ''),
          groupId,
        );
        inserted++;
      }
    }
    const sweep = reconcilePendingPaidTripayTransactions(db, req.user!.id, req.user!.username);
    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'IMPORT_CUSTOMERS',
      entityType: 'customers',
      summary: `Import data pelanggan: ${inserted} baru, ${updated} diperbarui, ${errors.length} gagal${sweep.matchedCount > 0 ? ` · ${sweep.matchedCount} Tripay otomatis cocok` : ''}`,
    });
  })();

  res.json({ inserted, updated, errors });
});

// ==================== INVOICES ====================
coreRouter.get('/invoices', requireAuth, (req, res) => {
  const db = getDb();
  syncOverdueInvoices(db);
  const { search, status, period, customerId, groupId, startDate, endDate, sourceFilter } = req.query as Record<string, string>;
  const clauses: string[] = [];
  const params: Array<string | number> = [];

  if (customerId) {
    clauses.push(`i.customer_id = ?`);
    params.push(Number(customerId));
  }
  if (groupId && groupId !== 'ALL') {
    clauses.push(`c.group_id = ?`);
    params.push(Number(groupId));
  }
  if (search) {
    clauses.push(
      `(LOWER(i.invoice_number) LIKE ? OR LOWER(i.customer_name_snapshot) LIKE ? OR LOWER(c.customer_code) LIKE ? OR LOWER(COALESCE(c.phone, '')) LIKE ?)`,
    );
    const q = `%${search.toLowerCase()}%`;
    params.push(q, q, q, q);
  }
  if (status && status !== 'ALL') {
    if (status === 'NEEDS_VERIFICATION') {
      clauses.push(`COALESCE(i.needs_customer_verification, 0) = 1`);
    } else {
      clauses.push(`i.status = ?`);
      params.push(status);
    }
  }
  if (period && period !== 'ALL') {
    const periods = period
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    if (periods.length === 1) {
      clauses.push(`i.billing_period = ?`);
      params.push(periods[0]);
    } else if (periods.length > 1) {
      clauses.push(`i.billing_period IN (${periods.map(() => '?').join(',')})`);
      params.push(...periods);
    }
  }
  if (startDate && endDate) {
    clauses.push(`substr(i.issue_date, 1, 10) BETWEEN ? AND ?`);
    params.push(startDate, endDate);
  } else if (startDate) {
    clauses.push(`substr(i.issue_date, 1, 10) >= ?`);
    params.push(startDate);
  } else if (endDate) {
    clauses.push(`substr(i.issue_date, 1, 10) <= ?`);
    params.push(endDate);
  }
  if (sourceFilter === 'UNPAID') {
    clauses.push(`i.status != 'Dibatalkan' AND i.status != 'Lunas' AND i.remaining_amount > 0.01`);
  } else if (sourceFilter === 'TRIPAY') {
    clauses.push(`EXISTS (SELECT 1 FROM tripay_transactions tt WHERE tt.matched_invoice_id = i.id AND tt.status = 'PAID')`);
  } else if (sourceFilter === 'NEEDS_VERIFICATION') {
    clauses.push(`COALESCE(i.needs_customer_verification, 0) = 1`);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT i.*, c.customer_code, c.phone as customer_phone, c.status as customer_status, c.group_id as customer_group_id, g.name as group_name
       FROM invoices i
       JOIN customers c ON c.id = i.customer_id
       LEFT JOIN customer_groups g ON g.id = c.group_id
       ${where}
       ORDER BY i.issue_date DESC, i.id DESC
       LIMIT 5000`,
    )
    .all(...params) as any[];

  const channelMap = new Map<
    number,
    Array<{ source: 'TRIPAY' | 'MANUAL'; code: string; name: string; gross: number; net: number }>
  >();

  const tripayPaid = db
    .prepare(
      `SELECT matched_invoice_id, UPPER(payment_method) as code,
              COALESCE(NULLIF(payment_name, ''), payment_method) as name,
              amount as gross, amount_received as net
       FROM tripay_transactions
       WHERE matched_invoice_id IS NOT NULL AND status = 'PAID'`,
    )
    .all() as Array<{ matched_invoice_id: number; code: string; name: string; gross: number; net: number }>;

  for (const t of tripayPaid) {
    const arr = channelMap.get(t.matched_invoice_id) || [];
    arr.push({
      source: 'TRIPAY',
      code: t.code,
      name: t.name,
      gross: roundMoney(t.gross),
      net: roundMoney(t.net),
    });
    channelMap.set(t.matched_invoice_id, arr);
  }

  const manualVerified = db
    .prepare(
      `SELECT mp.invoice_id, mp.invoice_ids_json, mp.amount,
              UPPER(pm.code) as code, pm.name as name
       FROM manual_payments mp
       JOIN payment_methods pm ON pm.id = mp.payment_method_id
       WHERE mp.verification_status = 'TERVERIFIKASI'`,
    )
    .all() as Array<{
    invoice_id: number | null;
    invoice_ids_json: string;
    amount: number;
    code: string;
    name: string;
  }>;

  for (const m of manualVerified) {
    const ids: number[] = [];
    if (m.invoice_ids_json) {
      try {
        const parsed = JSON.parse(m.invoice_ids_json);
        if (Array.isArray(parsed)) {
          for (const id of parsed) {
            if (Number(id) > 0) ids.push(Number(id));
          }
        }
      } catch {
        // ignore
      }
    }
    if (ids.length === 0 && m.invoice_id) ids.push(Number(m.invoice_id));
    for (const invId of Array.from(new Set(ids))) {
      const arr = channelMap.get(invId) || [];
      arr.push({
        source: 'MANUAL',
        code: m.code,
        name: m.name,
        gross: roundMoney(m.amount),
        net: roundMoney(m.amount),
      });
      channelMap.set(invId, arr);
    }
  }

  res.json(
    rows.map((r) => ({
      ...r,
      payment_channels: channelMap.get(r.id) || [],
    })),
  );
});

coreRouter.get('/invoices/pending-verification-count', requireAuth, (_req, res) => {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT COUNT(*) as count FROM invoices WHERE COALESCE(needs_customer_verification, 0) = 1 AND status != 'Dibatalkan'`,
    )
    .get() as { count: number };
  res.json({ count: Number(row?.count || 0) });
});

coreRouter.post('/invoices/sync-overdue', requireAuth, requirePermission('manage_invoices'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const updated = syncOverdueInvoices(db, true);
  if (updated > 0) {
    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'SYNC_OVERDUE_INVOICES',
      entityType: 'invoices',
      summary: `Menandai otomatis ${updated} tagihan melewati jatuh tempo menjadi status Terlambat`,
    });
  }
  res.json({ updated });
});

coreRouter.post('/invoices', requireAuth, requirePermission('manage_invoices'), (req: AuthenticatedRequest, res) => {
  try {
    const b = req.body || {};
    if (!b.invoice_number || !b.customer_id || !b.amount) {
      res.status(400).json({ error: 'Nomor invoice, pelanggan, dan nominal tagihan wajib diisi.' });
      return;
    }
    const db = getDb();
    const customer = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(Number(b.customer_id)) as any;
    if (!customer) {
      res.status(404).json({ error: 'Pelanggan tidak ditemukan.' });
      return;
    }
    const amount = roundMoney(Number(b.amount));
    const issueDate = String(b.issue_date || getJakartaTodayYmd());
    const dueDate = String(b.due_date || issueDate);
    const period = String(b.billing_period || issueDate.slice(0, 7));

    let autoReconciledTripayCount = 0;
    const invoiceId = db.transaction(() => {
      const piutangId = getCoaByCode(db, '1110').id;
      const deferredRevId = getCoaByCode(db, '2104').id;
      const info = db
        .prepare(
          `INSERT INTO invoices (invoice_number, customer_id, customer_name_snapshot, billing_period, amount, issue_date, due_date, status, paid_amount, remaining_amount, source, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'Belum dibayar', 0, ?, ?, ?)`,
        )
        .run(
          String(b.invoice_number).trim(),
          customer.id,
          customer.name,
          period,
          amount,
          issueDate,
          dueDate,
          amount,
          b.source || 'BayarInternet',
          String(b.notes || ''),
        );
      const id = Number(info.lastInsertRowid);
      const journalId = createJournal(db, {
        journalDate: issueDate,
        referenceType: 'INVOICE_ISSUE',
        referenceId: id,
        referenceCode: String(b.invoice_number).trim(),
        description: `Pengakuan piutang tagihan ${b.invoice_number} (${customer.name}, pendapatan ditangguhkan)`,
        createdBy: req.user!.id,
        approvedBy: req.user!.id,
        prefix: 'INV',
        lines: [
          { coaId: piutangId, debit: amount, credit: 0, description: `Piutang ${b.invoice_number}` },
          {
            coaId: deferredRevId,
            debit: 0,
            credit: amount,
            description: `Pendapatan ditangguhkan sampai dana diterima (${period})`,
          },
        ],
      });
      db.prepare(`UPDATE invoices SET journal_id = ? WHERE id = ?`).run(journalId, id);
      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'CREATE_INVOICE',
        entityType: 'invoices',
        entityId: id,
        summary: `Mencatat tagihan ${b.invoice_number} sebesar Rp${amount.toLocaleString('id-ID')}`,
      });
      autoReconciledTripayCount = reconcilePendingPaidTripayTransactions(db, req.user!.id, req.user!.username).matchedCount;
      return id;
    })();

    res.status(201).json({ id: invoiceId, autoReconciledTripayCount });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal mencatat invoice.' });
  }
});

coreRouter.post('/invoices/import/validate', requireAuth, requirePermission('manage_invoices'), (req, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  const db = getDb();
  const seenInvNumbers = new Set<string>();

  const validated = rows.map((r: any, idx: number) => {
    const invoiceNumber = String(r.invoice_number || r['Nomor Invoice'] || r.no_invoice || '').trim();
    const customerCode = String(
      r.customer_code || r['ID Pelanggan'] || r['ID Pelanggan (Opsional)'] || r.id_pelanggan || '',
    ).trim();
    const customerName = String(r.customer_name || r['Nama Pelanggan'] || r.nama_pelanggan || '').trim();
    const customerPhone = String(r.phone || r['Nomor HP'] || r.no_hp || '').trim();
    const billingPeriod = String(r.billing_period || r['Periode Tagihan'] || r.periode || getJakartaCurrentMonthYm()).trim();
    const amount = roundMoney(Number(r.amount || r['Nominal Tagihan'] || r.nominal || 0));
    const issueDate = String(r.issue_date || r['Tanggal Penerbitan'] || getJakartaTodayYmd()).trim();
    const dueDate = String(r.due_date || r['Jatuh Tempo'] || issueDate).trim();
    const rawStatus = String(r.status || r['Status Pembayaran'] || 'Belum dibayar').trim();

    const errors: string[] = [];
    if (!invoiceNumber) errors.push('Nomor invoice kosong');
    if (amount <= 0) errors.push('Nominal tagihan harus > 0');
    if (!customerName && !customerPhone && !customerCode) {
      errors.push('Nama Pelanggan, Nomor HP, atau ID Pelanggan wajib diisi minimal satu');
    }

    if (invoiceNumber) {
      if (seenInvNumbers.has(invoiceNumber)) {
        errors.push('Nomor invoice duplikat di dalam file upload');
      } else {
        seenInvNumbers.add(invoiceNumber);
      }
      const existingInv = db.prepare(`SELECT id FROM invoices WHERE invoice_number = ?`).get(invoiceNumber);
      if (existingInv) errors.push('Nomor invoice sudah ada di database');
    }

    let customer: any = null;
    let duplicateNameFound = false;
    if (customerCode) {
      customer = db.prepare(`SELECT id, customer_code, name, phone FROM customers WHERE customer_code = ?`).get(customerCode);
    }
    if (!customer && customerPhone) {
      customer = db
        .prepare(`SELECT id, customer_code, name, phone FROM customers WHERE TRIM(phone) = ? LIMIT 1`)
        .get(customerPhone);
    }
    if (!customer && customerName) {
      const matches = db
        .prepare(`SELECT id, customer_code, name, phone FROM customers WHERE LOWER(TRIM(name)) = LOWER(?)`)
        .all(customerName) as any[];
      if (matches.length === 1) customer = matches[0];
      else if (matches.length > 1) duplicateNameFound = true;
    }

    const needsCustomerVerification = !customer && (Boolean(customerName) || Boolean(customerPhone) || Boolean(customerCode));
    const customerMatchNote = customer
      ? ''
      : duplicateNameFound
      ? `Nama pelanggan "${customerName}" ganda di database; tagihan tetap bisa diupload & ditandai Perlu Verifikasi.`
      : 'Pelanggan belum ada di daftar pelanggan — tagihan tetap bisa diupload & akan ditandai Perlu Verifikasi.';

    return {
      rowIndex: idx + 1,
      invoice_number: invoiceNumber,
      customer_code: customer?.customer_code || customerCode,
      customer_id: customer?.id || null,
      customer_name: customer?.name || customerName,
      customer_phone: customer?.phone || customerPhone,
      pending_customer_name: customerName,
      pending_customer_phone: customerPhone,
      pending_customer_code: customerCode,
      needs_customer_verification: needsCustomerVerification,
      customer_match_note: customerMatchNote,
      billing_period: billingPeriod,
      amount,
      issue_date: issueDate,
      due_date: dueDate,
      status: rawStatus,
      valid: errors.length === 0,
      errors,
    };
  });

  res.json({
    total: validated.length,
    validCount: validated.filter((v: any) => v.valid).length,
    invalidCount: validated.filter((v: any) => !v.valid).length,
    needsVerificationCount: validated.filter((v: any) => v.valid && v.needs_customer_verification).length,
    rows: validated,
  });
});

coreRouter.post('/invoices/import/commit', requireAuth, requirePermission('manage_invoices'), (req: AuthenticatedRequest, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  const db = getDb();
  let inserted = 0;
  let needsVerificationCount = 0;
  let autoReconciledTripayCount = 0;

  db.transaction(() => {
    const piutangId = getCoaByCode(db, '1110').id;
    const deferredRevId = getCoaByCode(db, '2104').id;
    const findPlaceholderStmt = db.prepare(
      `SELECT id, name FROM customers
       WHERE customer_code LIKE 'AUTO-UNVER-%'
         AND LOWER(TRIM(name)) = LOWER(?)
         AND TRIM(COALESCE(phone, '')) = ?
       LIMIT 1`,
    );
    const checkCustCodeStmt = db.prepare(`SELECT id FROM customers WHERE customer_code = ?`);
    const insertPlaceholderCustStmt = db.prepare(
      `INSERT INTO customers (customer_code, name, phone, status, notes, is_active)
       VALUES (?, ?, ?, 'Belum aktif', 'Auto-dibuat saat upload tagihan — perlu verifikasi daftar pelanggan', 1)`,
    );

    let seq = 1;
    for (const r of rows) {
      if (!r.valid || !r.invoice_number || Number(r.amount) <= 0) continue;
      const exists = db.prepare(`SELECT id FROM invoices WHERE invoice_number = ?`).get(r.invoice_number);
      if (exists) continue;

      const rawPendingName = String(r.pending_customer_name ?? r.customer_name ?? '').trim();
      const rawPendingPhone = String(r.pending_customer_phone ?? r.customer_phone ?? '').trim();
      const rawPendingCode = String(r.pending_customer_code ?? r.customer_code ?? '').trim();

      let targetCustomerId: number | null = r.customer_id ? Number(r.customer_id) : null;
      let targetCustomerName = String(r.customer_name || rawPendingName || '').trim();
      let isNeedsVerification = Boolean(r.needs_customer_verification);

      if (targetCustomerId) {
        const cRow = db.prepare(`SELECT id, name FROM customers WHERE id = ?`).get(targetCustomerId) as
          | { id: number; name: string }
          | undefined;
        if (!cRow) targetCustomerId = null;
        else targetCustomerName = cRow.name;
      }

      if (!targetCustomerId) {
        isNeedsVerification = true;
        const placeholderKeyName = rawPendingName || rawPendingPhone || rawPendingCode || String(r.invoice_number).trim();
        const existingPlaceholder = findPlaceholderStmt.get(placeholderKeyName, rawPendingPhone) as
          | { id: number; name: string }
          | undefined;
        if (existingPlaceholder) {
          targetCustomerId = existingPlaceholder.id;
          targetCustomerName = existingPlaceholder.name;
        } else {
          let codeCandidate = `AUTO-UNVER-${Date.now().toString().slice(-6)}-${String(seq).padStart(3, '0')}`;
          while (checkCustCodeStmt.get(codeCandidate)) {
            seq++;
            codeCandidate = `AUTO-UNVER-${Date.now().toString().slice(-6)}-${String(seq).padStart(3, '0')}`;
          }
          seq++;
          const cInfo = insertPlaceholderCustStmt.run(codeCandidate, placeholderKeyName, rawPendingPhone);
          targetCustomerId = Number(cInfo.lastInsertRowid);
          targetCustomerName = placeholderKeyName;
        }
      }

      const amount = roundMoney(Number(r.amount));
      const isAlreadyPaid = r.status === 'Lunas';
      const paidAmount = isAlreadyPaid ? amount : 0;
      const remainingAmount = isAlreadyPaid ? 0 : amount;
      const validStatuses = ['Belum dibayar', 'Menunggu pembayaran', 'Dibayar sebagian', 'Lunas', 'Terlambat', 'Dibatalkan'];
      const status = validStatuses.includes(r.status) ? r.status : 'Belum dibayar';

      const info = db
        .prepare(
          `INSERT INTO invoices (
             invoice_number, customer_id, customer_name_snapshot, billing_period, amount,
             issue_date, due_date, status, paid_amount, remaining_amount, source,
             needs_customer_verification, pending_customer_name, pending_customer_phone, pending_customer_code
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'BayarInternet', ?, ?, ?, ?)`,
        )
        .run(
          r.invoice_number,
          targetCustomerId,
          targetCustomerName,
          r.billing_period,
          amount,
          r.issue_date,
          r.due_date,
          status,
          paidAmount,
          remainingAmount,
          isNeedsVerification ? 1 : 0,
          isNeedsVerification ? rawPendingName : '',
          isNeedsVerification ? rawPendingPhone : '',
          isNeedsVerification ? rawPendingCode : '',
        );
      const invId = Number(info.lastInsertRowid);

      // Record receivable + deferred revenue (4101 revenue only recognized when funds are actually received)
      if (status !== 'Dibatalkan' && status !== 'Lunas') {
        const jId = createJournal(db, {
          journalDate: r.issue_date,
          referenceType: 'INVOICE_IMPORT',
          referenceId: invId,
          referenceCode: r.invoice_number,
          description: `Import tagihan BayarInternet ${r.invoice_number} (${targetCustomerName})`,
          createdBy: req.user!.id,
          approvedBy: req.user!.id,
          prefix: 'INV',
          lines: [
            { coaId: piutangId, debit: amount, credit: 0 },
            { coaId: deferredRevId, debit: 0, credit: amount, description: `Pendapatan ditangguhkan (${r.billing_period})` },
          ],
        });
        db.prepare(`UPDATE invoices SET journal_id = ? WHERE id = ?`).run(jId, invId);
      }
      if (isNeedsVerification) needsVerificationCount++;
      inserted++;
    }

    const sweep = reconcilePendingPaidTripayTransactions(db, req.user!.id, req.user!.username);
    autoReconciledTripayCount = sweep.matchedCount;

    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'IMPORT_INVOICES',
      entityType: 'invoices',
      summary: `Import tagihan BayarInternet: ${inserted} invoice disimpan${needsVerificationCount > 0 ? ` (${needsVerificationCount} perlu verifikasi pelanggan)` : ''}${autoReconciledTripayCount > 0 ? ` · ${autoReconciledTripayCount} transaksi Tripay otomatis tercocokkan` : ''}`,
    });
  })();

  res.json({ inserted, needsVerificationCount, autoReconciledTripayCount });
});

coreRouter.post('/invoices/:id/verify-customer', requireAuth, requirePermission('manage_invoices'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID tagihan tidak valid.' });
      return;
    }
    const b = req.body || {};
    const mode = b.mode === 'link' ? 'link' : 'confirm_new';

    const outcome = db.transaction(() => {
      const inv = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(id) as any;
      if (!inv) throw new Error('Tagihan tidak ditemukan.');

      const oldCust = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(inv.customer_id) as any;

      if (mode === 'link') {
        const targetCustomerId = Number(b.customer_id);
        if (!Number.isInteger(targetCustomerId) || targetCustomerId <= 0) {
          throw new Error('Pilih pelanggan terdaftar yang ingin ditautkan.');
        }
        const targetCust = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(targetCustomerId) as any;
        if (!targetCust) throw new Error('Pelanggan tujuan tidak ditemukan.');

        db.prepare(
          `UPDATE invoices
           SET customer_id = ?, customer_name_snapshot = ?, needs_customer_verification = 0, updated_at = datetime('now')
           WHERE id = ?`,
        ).run(targetCust.id, targetCust.name, id);

        if (
          oldCust &&
          String(oldCust.customer_code || '').startsWith('AUTO-UNVER-') &&
          Number(oldCust.id) !== Number(targetCust.id)
        ) {
          const remainingInv = (db.prepare(`SELECT COUNT(*) as c FROM invoices WHERE customer_id = ?`).get(oldCust.id) as any).c;
          const remainingMp = (db.prepare(`SELECT COUNT(*) as c FROM manual_payments WHERE customer_id = ?`).get(oldCust.id) as any).c;
          const remainingTp = (db.prepare(`SELECT COUNT(*) as c FROM tripay_transactions WHERE matched_customer_id = ?`).get(oldCust.id) as any).c;
          const remainingBal = (db.prepare(`SELECT COUNT(*) as c FROM customer_balances WHERE customer_id = ?`).get(oldCust.id) as any).c;
          if (remainingInv + remainingMp + remainingTp + remainingBal === 0) {
            db.prepare(`DELETE FROM customers WHERE id = ?`).run(oldCust.id);
          }
        }

        logAudit(db, {
          userId: req.user!.id,
          username: req.user!.username,
          action: 'VERIFY_INVOICE_CUSTOMER',
          entityType: 'invoices',
          entityId: id,
          summary: `Verifikasi pelanggan tagihan ${inv.invoice_number}: ditautkan ke ${targetCust.name} (${targetCust.customer_code})`,
        });

        const autoReconciledTripayCount = reconcilePendingPaidTripayTransactions(db, req.user!.id, req.user!.username).matchedCount;
        return { customer_id: targetCust.id, customer_name: targetCust.name, mode: 'link', autoReconciledTripayCount };
      }

      // mode === 'confirm_new'
      const cleanName = String(b.name || inv.pending_customer_name || inv.customer_name_snapshot || '').trim();
      if (!cleanName) throw new Error('Nama pelanggan wajib diisi.');
      const cleanPhone = String(b.phone ?? inv.pending_customer_phone ?? oldCust?.phone ?? '').trim();
      const groupId = b.group_id ? Number(b.group_id) : oldCust?.group_id ?? null;
      const internetPackage = String(b.internet_package ?? oldCust?.internet_package ?? '').trim();
      const packagePrice = Math.max(0, roundMoney(Number(b.package_price ?? inv.amount ?? oldCust?.package_price ?? 0)));

      let nextCode = String(b.customer_code || '').trim();
      if (nextCode) {
        const dupCode = db.prepare(`SELECT id FROM customers WHERE customer_code = ? AND id != ?`).get(nextCode, inv.customer_id);
        if (dupCode) throw new Error(`Kode pelanggan "${nextCode}" sudah digunakan pelanggan lain.`);
      } else if (oldCust && !String(oldCust.customer_code || '').startsWith('AUTO-UNVER-')) {
        nextCode = oldCust.customer_code;
      } else {
        const pendingCode = String(inv.pending_customer_code || '').trim();
        const pendingDup = pendingCode
          ? db.prepare(`SELECT id FROM customers WHERE customer_code = ? AND id != ?`).get(pendingCode, inv.customer_id)
          : true;
        if (pendingCode && !pendingDup) {
          nextCode = pendingCode;
        } else {
          nextCode = `CUST-${inv.customer_id}-${Date.now().toString().slice(-4)}`;
        }
      }

      db.prepare(
        `UPDATE customers
         SET customer_code = ?, name = ?, phone = ?, group_id = ?, internet_package = ?, package_price = ?,
             status = 'Aktif',
             notes = CASE WHEN notes LIKE 'Auto-dibuat%' THEN '' ELSE notes END,
             updated_at = datetime('now')
         WHERE id = ?`,
      ).run(nextCode, cleanName, cleanPhone, groupId, internetPackage, packagePrice, inv.customer_id);

      db.prepare(
        `UPDATE invoices
         SET customer_name_snapshot = ?, needs_customer_verification = 0, updated_at = datetime('now')
         WHERE id = ? OR (customer_id = ? AND COALESCE(needs_customer_verification, 0) = 1)`,
      ).run(cleanName, id, inv.customer_id);

      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'VERIFY_INVOICE_CUSTOMER',
        entityType: 'invoices',
        entityId: id,
        summary: `Verifikasi pelanggan tagihan ${inv.invoice_number}: mengaktifkan pelanggan baru "${cleanName}" (${nextCode})`,
      });

      const autoReconciledTripayCount = reconcilePendingPaidTripayTransactions(db, req.user!.id, req.user!.username).matchedCount;
      return { customer_id: inv.customer_id, customer_name: cleanName, customer_code: nextCode, mode: 'confirm_new', autoReconciledTripayCount };
    })();

    res.json({ ok: true, ...outcome });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal memverifikasi pelanggan tagihan.' });
  }
});

coreRouter.post('/invoices/generate-monthly', requireAuth, requirePermission('manage_invoices'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const billingPeriod = String(req.body?.billing_period || getJakartaCurrentMonthYm()).trim();
    if (!/^\d{4}-\d{2}$/.test(billingPeriod)) {
      res.status(400).json({ error: 'Format bulan tagihan tidak valid (gunakan YYYY-MM).' });
      return;
    }
    const issueDate = String(req.body?.issue_date || `${billingPeriod}-01`).trim();
    const dueDate = String(req.body?.due_date || `${billingPeriod}-10`).trim();
    const groupId = req.body?.group_id ? Number(req.body.group_id) : null;
    const dryRun = Boolean(req.body?.dryRun);

    const activeCustomers = db
      .prepare(
        `SELECT id, customer_code, name, package_price, internet_package, group_id
         FROM customers
         WHERE status = 'Aktif' AND package_price > 0 ${groupId ? 'AND group_id = ?' : ''}
         ORDER BY name ASC`,
      )
      .all(...(groupId ? [groupId] : [])) as Array<{
      id: number;
      customer_code: string;
      name: string;
      package_price: number;
      internet_package: string;
      group_id: number | null;
    }>;

    const existingCustRows = db
      .prepare(`SELECT DISTINCT customer_id FROM invoices WHERE billing_period = ? AND status != 'Dibatalkan'`)
      .all(billingPeriod) as Array<{ customer_id: number }>;
    const existingSet = new Set(existingCustRows.map((r) => r.customer_id));

    const toCreate = activeCustomers.filter((c) => !existingSet.has(c.id));
    const skippedCount = activeCustomers.length - toCreate.length;
    const totalAmount = roundMoney(toCreate.reduce((s, c) => s + Number(c.package_price || 0), 0));

    if (dryRun) {
      res.json({
        dryRun: true,
        billingPeriod,
        eligibleCount: toCreate.length,
        skippedCount,
        totalAmount,
      });
      return;
    }

    if (toCreate.length === 0) {
      res.json({
        createdCount: 0,
        skippedCount,
        totalAmount: 0,
        billingPeriod,
      });
      return;
    }

    const periodPrefix = `INV-${billingPeriod.replace('-', '')}-`;
    const createdCount = db.transaction(() => {
      const piutangId = getCoaByCode(db, '1110').id;
      const deferredRevId = getCoaByCode(db, '2104').id;
      let seq =
        (
          db
            .prepare(`SELECT COUNT(*) as cnt FROM invoices WHERE invoice_number LIKE ?`)
            .get(`${periodPrefix}%`) as { cnt: number }
        ).cnt + 1;

      const insertInvStmt = db.prepare(
        `INSERT INTO invoices (invoice_number, customer_id, customer_name_snapshot, billing_period, amount, issue_date, due_date, status, paid_amount, remaining_amount, source, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'Belum dibayar', 0, ?, 'BayarInternet', ?)`,
      );
      const checkNumStmt = db.prepare(`SELECT id FROM invoices WHERE invoice_number = ?`);
      const updateJournalStmt = db.prepare(`UPDATE invoices SET journal_id = ? WHERE id = ?`);

      let count = 0;
      for (const cust of toCreate) {
        let invNum = `${periodPrefix}${String(seq).padStart(4, '0')}`;
        while (checkNumStmt.get(invNum)) {
          seq++;
          invNum = `${periodPrefix}${String(seq).padStart(4, '0')}`;
        }
        seq++;

        const amount = roundMoney(cust.package_price);
        const info = insertInvStmt.run(
          invNum,
          cust.id,
          cust.name,
          billingPeriod,
          amount,
          issueDate,
          dueDate,
          amount,
          cust.internet_package ? `Tagihan bulanan paket ${cust.internet_package}` : 'Tagihan bulanan otomatis',
        );
        const invId = Number(info.lastInsertRowid);
        const jId = createJournal(db, {
          journalDate: issueDate,
          referenceType: 'INVOICE_ISSUE',
          referenceId: invId,
          referenceCode: invNum,
          description: `Tagihan bulanan ${invNum} (${cust.name}, pendapatan ditangguhkan)`,
          createdBy: req.user!.id,
          approvedBy: req.user!.id,
          prefix: 'INV',
          lines: [
            { coaId: piutangId, debit: amount, credit: 0, description: `Piutang ${invNum}` },
            {
              coaId: deferredRevId,
              debit: 0,
              credit: amount,
              description: `Pendapatan ditangguhkan (${billingPeriod})`,
            },
          ],
        });
        updateJournalStmt.run(jId, invId);
        count++;
      }

      const autoReconciledTripayCount = reconcilePendingPaidTripayTransactions(db, req.user!.id, req.user!.username).matchedCount;

      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'GENERATE_MONTHLY_INVOICES',
        entityType: 'invoices',
        entityId: billingPeriod,
        summary: `Generate otomatis ${count} tagihan periode ${billingPeriod} total Rp${totalAmount.toLocaleString('id-ID')}${autoReconciledTripayCount > 0 ? ` · ${autoReconciledTripayCount} Tripay otomatis cocok` : ''}`,
      });

      return { count, autoReconciledTripayCount };
    })();

    res.status(201).json({
      createdCount: createdCount.count,
      skippedCount,
      totalAmount,
      billingPeriod,
      autoReconciledTripayCount: createdCount.autoReconciledTripayCount,
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal membuat tagihan bulanan otomatis.' });
  }
});

coreRouter.post('/invoices/bulk-cancel', requireAuth, requirePermission('manage_invoices'), (req: AuthenticatedRequest, res) => {
  try {
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const ids = Array.from(new Set(rawIds.map((v: unknown) => Number(v)).filter((n: number) => Number.isInteger(n) && n > 0)));
    if (ids.length === 0) {
      res.status(400).json({ error: 'Pilih minimal satu tagihan untuk dibatalkan.' });
      return;
    }

    const db = getDb();
    const outcome = db.transaction(() => {
      let cancelledCount = 0;
      let skippedCount = 0;
      for (const id of ids) {
        const inv = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(id) as any;
        if (!inv || inv.status === 'Dibatalkan' || Number(inv.paid_amount || 0) > 0.01) {
          skippedCount++;
          continue;
        }
        if (inv.journal_id) {
          reverseJournal(db, inv.journal_id, `Pembatalan massal invoice ${inv.invoice_number}`, req.user!.id, req.user!.username);
        }
        db.prepare(`UPDATE invoices SET status = 'Dibatalkan', remaining_amount = 0, updated_at = datetime('now') WHERE id = ?`).run(id);
        cancelledCount++;
      }
      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'BULK_CANCEL_INVOICES',
        entityType: 'invoices',
        summary: `Pembatalan massal ${cancelledCount} tagihan (${skippedCount} dilewati karena sudah terbayar/batal)`,
      });
      return { cancelledCount, skippedCount };
    })();

    res.json(outcome);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal membatalkan tagihan terpilih.' });
  }
});

coreRouter.post('/invoices/:id/cancel', requireAuth, requirePermission('manage_invoices'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const id = Number(req.params.id);
    const inv = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(id) as any;
    if (!inv) {
      res.status(404).json({ error: 'Invoice tidak ditemukan.' });
      return;
    }
    if (inv.paid_amount > 0) {
      res.status(400).json({ error: 'Invoice yang sudah memiliki pembayaran tidak dapat dibatalkan langsung.' });
      return;
    }
    db.transaction(() => {
      if (inv.journal_id) {
        reverseJournal(db, inv.journal_id, `Pembatalan invoice ${inv.invoice_number}`, req.user!.id, req.user!.username);
      }
      db.prepare(`UPDATE invoices SET status = 'Dibatalkan', remaining_amount = 0, updated_at = datetime('now') WHERE id = ?`).run(id);
      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'CANCEL_INVOICE',
        entityType: 'invoices',
        entityId: id,
        summary: `Membatalkan invoice ${inv.invoice_number}`,
      });
    })();
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal membatalkan invoice.' });
  }
});

function getInvoiceDeleteBlockReasons(db: ReturnType<typeof getDb>, inv: any): string[] {
  const reasons: string[] = [];
  if (Number(inv.paid_amount || 0) > 0.01) {
    reasons.push('sudah memiliki pembayaran');
  }

  const tripayCount = (
    db.prepare(`SELECT COUNT(*) as c FROM tripay_transactions WHERE matched_invoice_id = ?`).get(inv.id) as {
      c: number;
    }
  ).c;
  if (tripayCount > 0) {
    reasons.push(`${tripayCount} transaksi Tripay tertaut`);
  }

  const directManualCount = (
    db.prepare(`SELECT COUNT(*) as c FROM manual_payments WHERE invoice_id = ?`).get(inv.id) as { c: number }
  ).c;
  let jsonManualCount = 0;
  const candidateMulti = db
    .prepare(`SELECT id, invoice_ids_json FROM manual_payments WHERE invoice_ids_json LIKE ?`)
    .all(`%${inv.id}%`) as Array<{ id: number; invoice_ids_json: string }>;
  for (const mp of candidateMulti) {
    try {
      const parsed = JSON.parse(mp.invoice_ids_json);
      if (Array.isArray(parsed) && parsed.map(Number).includes(Number(inv.id))) {
        jsonManualCount++;
      }
    } catch {
      // ignore
    }
  }
  const totalManual = directManualCount + jsonManualCount;
  if (totalManual > 0) {
    reasons.push(`${totalManual} pembayaran manual tertaut`);
  }

  const reconCount = (
    db.prepare(`SELECT COUNT(*) as c FROM reconciliation_history WHERE invoice_id = ?`).get(inv.id) as { c: number }
  ).c;
  if (reconCount > 0) {
    reasons.push(`${reconCount} log rekonsiliasi`);
  }

  if (inv.journal_id) {
    const j = db.prepare(`SELECT status, journal_date FROM journals WHERE id = ?`).get(inv.journal_id) as
      | { status: string; journal_date: string }
      | undefined;
    if (j && j.status === 'POSTED') {
      const period = String(j.journal_date || '').slice(0, 7);
      const locked = db.prepare(`SELECT period FROM period_locks WHERE period = ?`).get(period);
      if (locked) {
        reasons.push(`periode jurnal ${period} sudah dikunci (Tutup Buku)`);
      }
    }
  }

  return reasons;
}

function deleteInvoiceSafely(
  db: ReturnType<typeof getDb>,
  inv: any,
  actorId: number,
  actorUsername: string,
) {
  if (inv.journal_id) {
    const j = db.prepare(`SELECT status FROM journals WHERE id = ?`).get(inv.journal_id) as
      | { status: string }
      | undefined;
    if (j && j.status === 'POSTED') {
      reverseJournal(db, inv.journal_id, `Penghapusan tagihan ${inv.invoice_number}`, actorId, actorUsername);
    }
  }
  db.prepare(`DELETE FROM invoices WHERE id = ?`).run(inv.id);
}

coreRouter.delete('/invoices/:id', requireAuth, requirePermission('manage_invoices'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID tagihan tidak valid.' });
      return;
    }

    const inv = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(id) as any;
    if (!inv) {
      res.status(404).json({ error: 'Tagihan tidak ditemukan.' });
      return;
    }

    const reasons = getInvoiceDeleteBlockReasons(db, inv);
    if (reasons.length > 0) {
      res.status(400).json({
        error: `Tagihan "${inv.invoice_number}" tidak dapat dihapus karena ${reasons.join(', ')}.`,
      });
      return;
    }

    db.transaction(() => {
      deleteInvoiceSafely(db, inv, req.user!.id, req.user!.username);
      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'DELETE_INVOICE',
        entityType: 'invoices',
        entityId: id,
        summary: `Menghapus permanen tagihan ${inv.invoice_number} (${inv.customer_name_snapshot}, nominal ${inv.amount})`,
        beforeData: inv,
      });
    })();

    res.json({ ok: true, id, invoice_number: inv.invoice_number });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menghapus tagihan.' });
  }
});

coreRouter.post('/invoices/bulk-delete', requireAuth, requirePermission('manage_invoices'), (req: AuthenticatedRequest, res) => {
  try {
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const ids = Array.from(
      new Set<number>(rawIds.map((v: unknown) => Number(v)).filter((n: number) => Number.isInteger(n) && n > 0)),
    );
    if (ids.length === 0) {
      res.status(400).json({ error: 'Pilih minimal satu tagihan untuk dihapus.' });
      return;
    }

    const db = getDb();
    const deleted: Array<{ id: number; invoice_number: string }> = [];
    const skipped: Array<{ id: number; invoice_number: string; reason: string }> = [];

    db.transaction(() => {
      for (const id of ids) {
        const inv = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(id) as any;
        if (!inv) continue;

        const reasons = getInvoiceDeleteBlockReasons(db, inv);
        if (reasons.length > 0) {
          skipped.push({
            id,
            invoice_number: inv.invoice_number,
            reason: reasons.join(', '),
          });
          continue;
        }

        deleteInvoiceSafely(db, inv, req.user!.id, req.user!.username);
        deleted.push({ id, invoice_number: inv.invoice_number });
      }

      if (deleted.length > 0) {
        logAudit(db, {
          userId: req.user!.id,
          username: req.user!.username,
          action: 'BULK_DELETE_INVOICES',
          entityType: 'invoices',
          summary: `Menghapus permanen ${deleted.length} tagihan (${deleted.map((d) => d.invoice_number).slice(0, 10).join(', ')}${deleted.length > 10 ? ', ...' : ''})${skipped.length > 0 ? `; ${skipped.length} dilewati` : ''}`,
          afterData: { deletedIds: deleted.map((d) => d.id), skippedCount: skipped.length },
        });
      }
    })();

    res.json({
      deletedCount: deleted.length,
      skippedCount: skipped.length,
      skipped,
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menghapus tagihan terpilih.' });
  }
});

coreRouter.patch('/invoices/:id', requireAuth, requirePermission('manage_invoices'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const id = Number(req.params.id);
    const inv = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(id) as any;
    if (!inv) {
      res.status(404).json({ error: 'Invoice tidak ditemukan.' });
      return;
    }
    if (inv.status === 'Dibatalkan') {
      res.status(400).json({ error: 'Tagihan yang sudah dibatalkan tidak dapat diubah.' });
      return;
    }
    if (Number(inv.paid_amount || 0) > 0.01) {
      res.status(400).json({ error: 'Tagihan yang sudah memiliki pembayaran tidak dapat diubah.' });
      return;
    }

    const b = req.body || {};
    const nextNumber = String(b.invoice_number ?? inv.invoice_number).trim();
    const nextPeriod = String(b.billing_period ?? inv.billing_period).trim();
    const nextAmount = roundMoney(Number(b.amount ?? inv.amount));
    const nextIssueDate = String(b.issue_date ?? inv.issue_date).trim();
    const nextDueDate = String(b.due_date ?? inv.due_date).trim();
    const nextNotes = String(b.notes ?? inv.notes ?? '');

    if (!nextNumber || nextAmount <= 0 || !/^\d{4}-\d{2}$/.test(nextPeriod)) {
      res.status(400).json({ error: 'Nomor invoice, periode (YYYY-MM), dan nominal > 0 wajib diisi.' });
      return;
    }

    const duplicateNum = db
      .prepare(`SELECT id FROM invoices WHERE invoice_number = ? AND id != ?`)
      .get(nextNumber, id);
    if (duplicateNum) {
      res.status(400).json({ error: `Nomor invoice "${nextNumber}" sudah digunakan tagihan lain.` });
      return;
    }

    const today = getJakartaTodayYmd();
    const nextStatus = nextDueDate < today ? 'Terlambat' : 'Belum dibayar';

    const result = db.transaction(() => {
      let nextJournalId = inv.journal_id;
      const needsRejournal =
        nextAmount !== roundMoney(Number(inv.amount)) ||
        nextIssueDate !== inv.issue_date ||
        nextNumber !== inv.invoice_number ||
        nextPeriod !== inv.billing_period;

      if (needsRejournal) {
        if (inv.journal_id) {
          const oldInvJrn = db.prepare(`SELECT journal_date, status FROM journals WHERE id = ?`).get(inv.journal_id) as
            | { journal_date?: string; status?: string }
            | undefined;
          if (oldInvJrn && oldInvJrn.status !== 'REVERSED') {
            reverseJournal(
              db,
              inv.journal_id,
              `Koreksi tagihan ${inv.invoice_number} -> ${nextNumber}`,
              req.user!.id,
              req.user!.username,
              oldInvJrn.journal_date || inv.issue_date,
            );
          }
        }
        const piutangId = getCoaByCode(db, '1110').id;
        const deferredRevId = getCoaByCode(db, '2104').id;
        nextJournalId = createJournal(db, {
          journalDate: nextIssueDate,
          referenceType: 'INVOICE_ISSUE',
          referenceId: id,
          referenceCode: nextNumber,
          description: `Pembaruan tagihan ${nextNumber} (${inv.customer_name_snapshot}, pendapatan ditangguhkan)`,
          createdBy: req.user!.id,
          approvedBy: req.user!.id,
          prefix: 'INV',
          lines: [
            { coaId: piutangId, debit: nextAmount, credit: 0, description: `Piutang ${nextNumber}` },
            {
              coaId: deferredRevId,
              debit: 0,
              credit: nextAmount,
              description: `Pendapatan ditangguhkan (${nextPeriod})`,
            },
          ],
        });
      }

      db.prepare(
        `UPDATE invoices
         SET invoice_number = ?, billing_period = ?, amount = ?, remaining_amount = ?,
             issue_date = ?, due_date = ?, status = ?, notes = ?, journal_id = ?,
             updated_at = datetime('now')
         WHERE id = ?`,
      ).run(
        nextNumber,
        nextPeriod,
        nextAmount,
        nextAmount,
        nextIssueDate,
        nextDueDate,
        nextStatus,
        nextNotes,
        nextJournalId,
        id,
      );

      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'UPDATE_INVOICE',
        entityType: 'invoices',
        entityId: id,
        summary: `Memperbarui tagihan ${inv.invoice_number} (${nextNumber}, Rp${nextAmount.toLocaleString('id-ID')})`,
        beforeData: inv,
        afterData: {
          invoice_number: nextNumber,
          billing_period: nextPeriod,
          amount: nextAmount,
          issue_date: nextIssueDate,
          due_date: nextDueDate,
        },
      });

      return { id, journal_id: nextJournalId, status: nextStatus };
    })();

    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal memperbarui invoice.' });
  }
});

// ==================== CHART OF ACCOUNTS (COA) ====================
coreRouter.get('/coa', requireAuth, (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT c.*,
              (SELECT COUNT(*) FROM journal_lines jl WHERE jl.coa_id = c.id) as usage_count,
              COALESCE((SELECT SUM(jl.debit) FROM journal_lines jl JOIN journals j ON j.id = jl.journal_id WHERE jl.coa_id = c.id AND j.status IN ('POSTED','REVERSED')), 0) as total_debit,
              COALESCE((SELECT SUM(jl.credit) FROM journal_lines jl JOIN journals j ON j.id = jl.journal_id WHERE jl.coa_id = c.id AND j.status IN ('POSTED','REVERSED')), 0) as total_credit
       FROM coa_accounts c
       ORDER BY c.code ASC`,
    )
    .all() as any[];

  res.json(
    rows.map((c) => ({
      ...c,
      ending_balance:
        c.normal_balance === 'DEBIT'
          ? roundMoney(Number(c.opening_balance || 0) + Number(c.total_debit || 0) - Number(c.total_credit || 0))
          : roundMoney(Number(c.opening_balance || 0) + Number(c.total_credit || 0) - Number(c.total_debit || 0)),
    })),
  );
});

coreRouter.get('/coa/opening-balances', requireAuth, (_req, res) => {
  const db = getDb();
  const cutoffRow = db
    .prepare(`SELECT value_plain FROM app_settings WHERE key = 'accounting_opening_cutoff_date'`)
    .get() as { value_plain: string | null } | undefined;
  const accounts = db
    .prepare(
      `SELECT id, code, name, category, sub_category, normal_balance, opening_balance, is_active
       FROM coa_accounts
       WHERE category IN ('ASET', 'KEWAJIBAN', 'EKUITAS')
       ORDER BY code ASC`,
    )
    .all();
  res.json({
    cutoff_date: cutoffRow?.value_plain || '',
    accounts,
  });
});

coreRouter.put('/coa/opening-balances', requireAuth, requirePermission('manage_coa'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const cutoffDate = typeof req.body?.cutoff_date === 'string' ? req.body.cutoff_date.trim() : undefined;

    if (cutoffDate && !/^\d{4}-\d{2}-\d{2}$/.test(cutoffDate)) {
      res.status(400).json({ error: 'Format Tanggal Cut-Off Saldo Awal tidak valid (gunakan YYYY-MM-DD).' });
      return;
    }

    const allCoa = db
      .prepare(`SELECT id, code, name, category, normal_balance, opening_balance FROM coa_accounts ORDER BY code ASC`)
      .all() as Array<{
      id: number;
      code: string;
      name: string;
      category: string;
      normal_balance: 'DEBIT' | 'KREDIT';
      opening_balance: number;
    }>;

    const coaMap = new Map(allCoa.map((c) => [c.id, c]));
    const overrideMap = new Map<number, number>();

    for (const raw of items) {
      const coaId = Number(raw?.coa_id);
      const val = Number(raw?.opening_balance ?? 0);
      const acc = coaMap.get(coaId);
      if (!acc) {
        res.status(400).json({ error: `Akun COA dengan ID ${coaId} tidak ditemukan.` });
        return;
      }
      if (!Number.isFinite(val)) {
        res.status(400).json({ error: `Nominal saldo awal untuk ${acc.code} - ${acc.name} tidak valid.` });
        return;
      }
      if (val < 0 && acc.code !== '3103') {
        res.status(400).json({
          error: `Saldo awal akun ${acc.code} - ${acc.name} tidak boleh negatif (kecuali Saldo Laba 3103 untuk rugi ditahan).`,
        });
        return;
      }
      overrideMap.set(coaId, roundMoney(val));
    }

    let totalDebit = 0;
    let totalCredit = 0;
    for (const acc of allCoa) {
      const bal = overrideMap.has(acc.id) ? overrideMap.get(acc.id)! : roundMoney(Number(acc.opening_balance || 0));
      if (acc.normal_balance === 'DEBIT') {
        totalDebit = roundMoney(totalDebit + bal);
      } else {
        totalCredit = roundMoney(totalCredit + bal);
      }
    }

    const diff = roundMoney(totalDebit - totalCredit);
    if (Math.abs(diff) >= 0.05) {
      res.status(400).json({
        error: `Saldo Awal belum seimbang (Total Debit Rp${totalDebit.toLocaleString('id-ID')} vs Total Kredit Rp${totalCredit.toLocaleString('id-ID')}, selisih Rp${Math.abs(diff).toLocaleString('id-ID')}). Gunakan tombol Seimbangkan Otomatis sebelum menyimpan.`,
      });
      return;
    }

    let updatedCount = 0;
    db.transaction(() => {
      const stmt = db.prepare(`UPDATE coa_accounts SET opening_balance = ? WHERE id = ?`);
      for (const [coaId, val] of overrideMap.entries()) {
        const prev = roundMoney(Number(coaMap.get(coaId)?.opening_balance || 0));
        if (Math.abs(prev - val) >= 0.01) {
          stmt.run(val, coaId);
          updatedCount++;
        }
      }
      if (cutoffDate !== undefined) {
        db.prepare(
          `INSERT INTO app_settings (key, value_plain, is_secret, updated_by, updated_at)
           VALUES ('accounting_opening_cutoff_date', ?, 0, ?, datetime('now'))
           ON CONFLICT(key) DO UPDATE SET value_plain = excluded.value_plain, updated_by = excluded.updated_by, updated_at = datetime('now')`,
        ).run(cutoffDate, req.user!.id);
      }
      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'UPDATE_OPENING_BALANCES',
        entityType: 'coa_accounts',
        entityId: 'opening_balances',
        summary: `Memperbarui Setup Saldo Awal (${updatedCount} akun berubah, Total Debit/Kredit Rp${totalDebit.toLocaleString('id-ID')}${cutoffDate ? `, cut-off ${cutoffDate}` : ''})`,
      });
    })();

    res.json({ ok: true, updatedCount, totalDebit, totalCredit, cutoff_date: cutoffDate ?? '' });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menyimpan Setup Saldo Awal.' });
  }
});

coreRouter.post('/coa', requireAuth, requirePermission('manage_coa'), (req: AuthenticatedRequest, res) => {
  try {
    const { code, name, category, sub_category, parent_id, normal_balance, opening_balance } = req.body || {};
    if (!code || !name || !category || !normal_balance) {
      res.status(400).json({ error: 'Kode, nama, kategori, dan saldo normal wajib diisi.' });
      return;
    }
    const db = getDb();
    const info = db
      .prepare(
        `INSERT INTO coa_accounts (code, name, category, sub_category, parent_id, normal_balance, opening_balance, is_active, is_system)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0)`,
      )
      .run(
        String(code).trim(),
        String(name).trim(),
        category,
        String(sub_category || category),
        parent_id ? Number(parent_id) : null,
        normal_balance,
        roundMoney(Number(opening_balance || 0)),
      );
    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'CREATE_COA',
      entityType: 'coa_accounts',
      entityId: Number(info.lastInsertRowid),
      summary: `Menambah akun COA ${code} - ${name}`,
    });
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menambah akun COA.' });
  }
});

coreRouter.patch('/coa/:id', requireAuth, requirePermission('manage_coa'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM coa_accounts WHERE id = ?`).get(id) as any;
    if (!existing) {
      res.status(404).json({ error: 'Akun COA tidak ditemukan.' });
      return;
    }
    const { code, name, category, sub_category, is_active, opening_balance } = req.body || {};
    db.prepare(
      `UPDATE coa_accounts SET
        code = COALESCE(?, code),
        name = COALESCE(?, name),
        category = COALESCE(?, category),
        sub_category = COALESCE(?, sub_category),
        is_active = COALESCE(?, is_active),
        opening_balance = COALESCE(?, opening_balance)
       WHERE id = ?`,
    ).run(
      code ?? null,
      name ?? null,
      category ?? null,
      sub_category ?? null,
      typeof is_active === 'boolean' ? (is_active ? 1 : 0) : null,
      opening_balance !== undefined ? roundMoney(Number(opening_balance)) : null,
      id,
    );
    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'UPDATE_COA',
      entityType: 'coa_accounts',
      entityId: id,
      summary: `Memperbarui akun COA ${existing.code} - ${existing.name}`,
    });
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal memperbarui akun.' });
  }
});

coreRouter.delete('/coa/:id', requireAuth, requirePermission('manage_coa'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const used = (db.prepare(`SELECT COUNT(*) as c FROM journal_lines WHERE coa_id = ?`).get(id) as { c: number }).c;
  if (used > 0) {
    res.status(400).json({
      error: 'Akun sudah digunakan dalam jurnal akuntansi dan tidak boleh dihapus. Gunakan penonaktifan akun.',
    });
    return;
  }
  const existing = db.prepare(`SELECT is_system, code, name FROM coa_accounts WHERE id = ?`).get(id) as any;
  if (existing?.is_system) {
    res.status(400).json({ error: 'Akun sistem bawaan tidak dapat dihapus. Gunakan penonaktifan.' });
    return;
  }
  db.prepare(`DELETE FROM coa_accounts WHERE id = ?`).run(id);
  logAudit(db, {
    userId: req.user!.id,
    username: req.user!.username,
    action: 'DELETE_COA',
    entityType: 'coa_accounts',
    entityId: id,
    summary: `Menghapus akun COA ${existing?.code || id}`,
  });
  res.json({ ok: true });
});

// ==================== PAYMENT METHODS ====================
coreRouter.get('/payment-methods', requireAuth, (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT pm.*, c1.code as default_coa_code, c1.name as default_coa_name,
              c2.code as clearing_coa_code, c2.name as clearing_coa_name,
              c3.code as fee_coa_code, c3.name as fee_coa_name
       FROM payment_methods pm
       JOIN coa_accounts c1 ON c1.id = pm.default_coa_id
       LEFT JOIN coa_accounts c2 ON c2.id = pm.clearing_coa_id
       LEFT JOIN coa_accounts c3 ON c3.id = pm.fee_coa_id
       ORDER BY pm.channel_type ASC, pm.name ASC`,
    )
    .all();
  res.json(rows);
});

coreRouter.post('/payment-methods', requireAuth, requirePermission('manage_payment_methods'), (req: AuthenticatedRequest, res) => {
  try {
    const { code, name, channel_type, default_coa_id, clearing_coa_id, fee_coa_id, description } = req.body || {};
    if (!code || !name || !default_coa_id) {
      res.status(400).json({ error: 'Kode, nama, dan akun COA default wajib diisi.' });
      return;
    }
    const db = getDb();
    const info = db
      .prepare(
        `INSERT INTO payment_methods (code, name, channel_type, default_coa_id, clearing_coa_id, fee_coa_id, description)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        String(code).trim().toUpperCase(),
        String(name).trim(),
        channel_type || 'MANUAL',
        Number(default_coa_id),
        clearing_coa_id ? Number(clearing_coa_id) : null,
        fee_coa_id ? Number(fee_coa_id) : null,
        String(description || ''),
      );
    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'CREATE_PAYMENT_METHOD',
      entityType: 'payment_methods',
      entityId: Number(info.lastInsertRowid),
      summary: `Menambah metode pembayaran ${name} (${code})`,
    });
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menambah metode pembayaran.' });
  }
});

coreRouter.patch('/payment-methods/:id', requireAuth, requirePermission('manage_payment_methods'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const { name, default_coa_id, clearing_coa_id, fee_coa_id, is_active, description } = req.body || {};
  db.prepare(
    `UPDATE payment_methods SET
      name = COALESCE(?, name),
      default_coa_id = COALESCE(?, default_coa_id),
      clearing_coa_id = COALESCE(?, clearing_coa_id),
      fee_coa_id = COALESCE(?, fee_coa_id),
      is_active = COALESCE(?, is_active),
      description = COALESCE(?, description)
     WHERE id = ?`,
  ).run(
    name ?? null,
    default_coa_id ? Number(default_coa_id) : null,
    clearing_coa_id ? Number(clearing_coa_id) : null,
    fee_coa_id ? Number(fee_coa_id) : null,
    typeof is_active === 'boolean' ? (is_active ? 1 : 0) : null,
    description ?? null,
    id,
  );
  logAudit(db, {
    userId: req.user!.id,
    username: req.user!.username,
    action: 'UPDATE_PAYMENT_METHOD',
    entityType: 'payment_methods',
    entityId: id,
    summary: `Memperbarui konfigurasi metode pembayaran #${id}`,
  });
  res.json({ ok: true });
});

// ==================== MANUAL PAYMENTS ====================
coreRouter.get('/manual-payments', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const isKasirOnly = req.user!.role === 'KASIR';
  const { methodCode, status, search, period, startDate, endDate } = req.query as Record<string, string>;
  const clauses: string[] = [];
  const params: Array<string | number> = [];

  if (isKasirOnly) {
    clauses.push(`mp.received_by_user_id = ?`);
    params.push(req.user!.id);
  }
  if (methodCode && methodCode !== 'ALL') {
    clauses.push(`UPPER(pm.code) = UPPER(?)`);
    params.push(methodCode);
  }
  if (status && status !== 'ALL') {
    clauses.push(`mp.verification_status = ?`);
    params.push(status);
  }
  if (startDate && endDate) {
    clauses.push(`mp.payment_date BETWEEN ? AND ?`);
    params.push(startDate, endDate);
  } else if (startDate) {
    clauses.push(`mp.payment_date >= ?`);
    params.push(startDate);
  } else if (endDate) {
    clauses.push(`mp.payment_date <= ?`);
    params.push(endDate);
  }
  if (search) {
    clauses.push(`(LOWER(mp.payment_number) LIKE ? OR LOWER(c.name) LIKE ? OR LOWER(COALESCE(i.invoice_number, '')) LIKE ? OR LOWER(mp.reference_number) LIKE ?)`);
    const q = `%${search.toLowerCase()}%`;
    params.push(q, q, q, q);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

  const rows = db
    .prepare(
      `SELECT mp.*, c.customer_code, c.name as customer_name, c.phone as customer_phone,
              i.invoice_number, i.billing_period as invoice_billing_period, i.amount as invoice_amount, i.remaining_amount as invoice_remaining,
              pm.name as payment_method_name, pm.code as payment_method_code,
              u1.full_name as received_by_name, u2.full_name as verified_by_name
       FROM manual_payments mp
       JOIN customers c ON c.id = mp.customer_id
       LEFT JOIN invoices i ON i.id = mp.invoice_id
       JOIN payment_methods pm ON pm.id = mp.payment_method_id
       LEFT JOIN users u1 ON u1.id = mp.received_by_user_id
       LEFT JOIN users u2 ON u2.id = mp.verified_by
       ${where}
       ORDER BY COALESCE(NULLIF(mp.updated_at, ''), NULLIF(mp.verified_at, ''), mp.created_at) DESC, mp.id DESC
       LIMIT 2000`,
    )
    .all(...params) as any[];

  const telegramBillRefs = new Set<string>(
    (
      db
        .prepare(
          `SELECT DISTINCT ref_number FROM ai_entry_logs
           WHERE source_channel = 'TELEGRAM' AND entry_type = 'PEMBAYARAN_PELANGGAN' AND COALESCE(ref_number, '') != ''`,
        )
        .all() as Array<{ ref_number: string }>
    ).map((r) => String(r.ref_number)),
  );
  const invMetaStmt = db.prepare(`SELECT invoice_number, billing_period FROM invoices WHERE id = ?`);
  const mapped = rows.map((r) => {
    let invoiceNumbers: string[] = r.invoice_number ? [r.invoice_number] : [];
    const invoicePeriods: string[] = r.invoice_billing_period ? [r.invoice_billing_period] : [];
    if (r.invoice_ids_json) {
      try {
        const parsed = JSON.parse(r.invoice_ids_json) as number[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          invoiceNumbers = [];
          invoicePeriods.length = 0;
          for (const invId of parsed) {
            const meta = invMetaStmt.get(invId) as { invoice_number?: string; billing_period?: string } | undefined;
            if (meta?.invoice_number) invoiceNumbers.push(meta.invoice_number);
            if (meta?.billing_period) invoicePeriods.push(meta.billing_period);
          }
        }
      } catch {
        // ignore malformed JSON
      }
    }
    const isTelegramBot =
      String(r.notes || '').includes('[Bot Telegram') || telegramBillRefs.has(String(r.payment_number || ''));
    return {
      ...r,
      is_telegram_bot: isTelegramBot,
      source_channel: isTelegramBot ? 'TELEGRAM' : 'MANUAL',
      invoice_numbers: invoiceNumbers,
      invoice_periods: invoicePeriods,
      invoice_summary: invoiceNumbers.length > 0 ? invoiceNumbers.join(', ') : '',
    };
  });

  const periodList = parsePeriodList(period);
  if (periodList.length > 0) {
    const periodSet = new Set(periodList);
    res.json(
      mapped.filter((r) =>
        r.invoice_periods.length > 0
          ? r.invoice_periods.some((p: string) => periodSet.has(p))
          : periodSet.has(String(r.payment_date || '').slice(0, 7)),
      ),
    );
    return;
  }

  res.json(mapped);
});

coreRouter.post('/manual-payments', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const b = req.body || {};
    const db = getDb();
    const pm = db.prepare(`SELECT * FROM payment_methods WHERE id = ?`).get(Number(b.payment_method_id)) as any;
    if (!pm) {
      res.status(400).json({ error: 'Metode pembayaran tidak valid.' });
      return;
    }

    // Permission check: Kasir can only record CASH unless granted record_manual_bank
    const isCash = pm.code === 'CASH';
    if (!isCash && req.user!.role !== 'SUPERADMIN' && !req.user!.permissions.record_manual_bank) {
      res.status(403).json({ error: 'Role Anda hanya diizinkan mencatat pembayaran tunai.' });
      return;
    }
    if (isCash && req.user!.role !== 'SUPERADMIN' && !req.user!.permissions.record_manual_cash) {
      res.status(403).json({ error: 'Tidak memiliki izin mencatat pembayaran tunai.' });
      return;
    }

    const amount = roundMoney(Number(b.amount));
    if (!b.customer_id || amount <= 0) {
      res.status(400).json({ error: 'Pelanggan dan nominal pembayaran > 0 wajib diisi.' });
      return;
    }

    const customerId = Number(b.customer_id);
    const rawIds: number[] = Array.isArray(b.invoice_ids) && b.invoice_ids.length > 0
      ? b.invoice_ids.map((v: unknown) => Number(v)).filter((n: number) => Number.isInteger(n) && n > 0)
      : b.invoice_id
      ? [Number(b.invoice_id)]
      : [];
    const invoiceIds = Array.from(new Set(rawIds));

    const pendingRows = db
      .prepare(
        `SELECT id, payment_number, invoice_id, invoice_ids_json
         FROM manual_payments
         WHERE customer_id = ? AND verification_status = 'MENUNGGU_VERIFIKASI'`,
      )
      .all(customerId) as Array<{ id: number; payment_number: string; invoice_id: number | null; invoice_ids_json: string }>;

    const pendingInvoiceMap = new Map<number, string>();
    for (const pr of pendingRows) {
      if (pr.invoice_id) pendingInvoiceMap.set(Number(pr.invoice_id), pr.payment_number);
      if (pr.invoice_ids_json) {
        try {
          const parsed = JSON.parse(pr.invoice_ids_json);
          if (Array.isArray(parsed)) {
            for (const x of parsed) {
              if (Number(x) > 0) pendingInvoiceMap.set(Number(x), pr.payment_number);
            }
          }
        } catch {
          // ignore malformed JSON
        }
      }
    }

    for (const invId of invoiceIds) {
      const inv = db
        .prepare(`SELECT id, invoice_number, customer_id, billing_period, status, remaining_amount FROM invoices WHERE id = ?`)
        .get(invId) as any;
      if (!inv || inv.customer_id !== customerId || inv.status === 'Dibatalkan') {
        res.status(400).json({ error: `Invoice #${invId} tidak valid atau bukan milik pelanggan terpilih.` });
        return;
      }
      if (inv.status === 'Lunas' || roundMoney(inv.remaining_amount) <= 0) {
        res.status(400).json({ error: `Invoice ${inv.invoice_number} (${inv.billing_period}) sudah berstatus Lunas.` });
        return;
      }
      const pendingPayNo = pendingInvoiceMap.get(invId);
      if (pendingPayNo) {
        res.status(400).json({
          error: `Tagihan ${inv.invoice_number} (${inv.billing_period}) sudah diajukan pada pembayaran manual ${pendingPayNo} (Menunggu Verifikasi). Tidak dapat diinput ganda.`,
        });
        return;
      }
    }

    // Prevent double-click rapid identical submissions within 10 seconds
    const payDateStr = String(b.payment_date || getJakartaTodayYmd());
    const recentDup = db
      .prepare(
        `SELECT payment_number FROM manual_payments
         WHERE customer_id = ? AND payment_method_id = ? AND ABS(amount - ?) <= 0.01 AND payment_date = ?
           AND verification_status = 'MENUNGGU_VERIFIKASI' AND created_at >= datetime('now', '-10 seconds')
         LIMIT 1`,
      )
      .get(customerId, pm.id, amount, payDateStr) as { payment_number: string } | undefined;
    if (recentDup) {
      res.status(400).json({
        error: `Pembayaran serupa baru saja dicatat (${recentDup.payment_number}). Mohon tunggu verifikasi sebelum mencatat ulang.`,
      });
      return;
    }

    // Prevent duplicate reference number for the same customer (allow shared ref across distinct customers for combined transfers)
    const refNo = String(b.reference_number || '').trim();
    if (refNo) {
      const dup = db
        .prepare(
          `SELECT id FROM manual_payments
           WHERE reference_number = ? AND customer_id = ? AND verification_status != 'DITOLAK'`,
        )
        .get(refNo, customerId);
      if (dup) {
        res.status(400).json({ error: `Nomor referensi transfer "${refNo}" untuk pelanggan ini sudah tercatat sebelumnya.` });
        return;
      }
    }

    const payNumber = `MAN-${getJakartaCurrentMonthYm().replace('-', '')}-${Date.now().toString().slice(-5)}`;
    const info = db
      .prepare(
        `INSERT INTO manual_payments (
          payment_number, customer_id, invoice_id, invoice_ids_json, payment_date, amount, payment_method_id,
          reference_number, destination_account, proof_filename, proof_data_url, notes,
          received_by_user_id, verification_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'MENUNGGU_VERIFIKASI')`,
      )
      .run(
        payNumber,
        customerId,
        invoiceIds[0] ?? null,
        invoiceIds.length > 0 ? JSON.stringify(invoiceIds) : '',
        String(b.payment_date || getJakartaTodayYmd()),
        amount,
        pm.id,
        refNo,
        String(b.destination_account || ''),
        String(b.proof_filename || ''),
        String(b.proof_data_url || ''),
        String(b.notes || ''),
        req.user!.id,
      );

    const mpId = Number(info.lastInsertRowid);
    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'CREATE_MANUAL_PAYMENT',
      entityType: 'manual_payments',
      entityId: mpId,
      summary: `Mencatat pembayaran manual ${payNumber} sebesar Rp${amount.toLocaleString('id-ID')} (${invoiceIds.length > 1 ? `${invoiceIds.length} invoice` : invoiceIds[0] ? `invoice #${invoiceIds[0]}` : 'tanpa invoice'})`,
    });
    res.status(201).json({ id: mpId, payment_number: payNumber });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal mencatat pembayaran manual.' });
  }
});

function verifyManualPaymentInTx(
  db: ReturnType<typeof getDb>,
  mp: any,
  actorId: number,
  actorUsername: string,
  notes?: string,
  actionType: 'VERIFY_MANUAL_PAYMENT' | 'EDIT_MANUAL_PAYMENT' = 'VERIFY_MANUAL_PAYMENT',
) {
  const pm = db.prepare(`SELECT * FROM payment_methods WHERE id = ?`).get(mp.payment_method_id) as any;
  if (!pm) throw new Error('Metode pembayaran tidak valid.');
  const piutangCoaId = getCoaByCode(db, '1110').id;
  const saldoPelCoaId = getCoaByCode(db, '2105').id;
  const deferredRevCoaId = getCoaByCode(db, '2104').id;
  const revCoaId = getCoaByCode(db, '4101').id;

  const lines: Array<{ coaId: number; debit: number; credit: number; description: string }> = [
    {
      coaId: pm.default_coa_id,
      debit: mp.amount,
      credit: 0,
      description: `Penerimaan ${pm.name} (${mp.payment_number})`,
    },
  ];

  let targetInvoiceIds: number[] = [];
  if (mp.invoice_ids_json) {
    try {
      const parsed = JSON.parse(mp.invoice_ids_json);
      if (Array.isArray(parsed)) targetInvoiceIds = Array.from(new Set(parsed.map(Number).filter(Boolean)));
    } catch {
      // ignore
    }
  }
  if (targetInvoiceIds.length === 0 && mp.invoice_id) {
    targetInvoiceIds = [Number(mp.invoice_id)];
  }

  if (targetInvoiceIds.length > 0) {
    let remainingToAllocate = roundMoney(mp.amount);
    let totalSettledToInvoices = 0;
    const invSummaryNums: string[] = [];

    for (const invId of targetInvoiceIds) {
      const inv = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(invId) as any;
      if (!inv) throw new Error(`Invoice #${invId} tidak ditemukan.`);
      invSummaryNums.push(inv.invoice_number);
      const settled = roundMoney(Math.min(remainingToAllocate, inv.remaining_amount));
      if (settled > 0) {
        lines.push({
          coaId: piutangCoaId,
          debit: 0,
          credit: settled,
          description: `Pelunasan piutang ${inv.invoice_number}`,
        });
        const newPaid = roundMoney(inv.paid_amount + settled);
        const newRem = roundMoney(Math.max(0, inv.amount - newPaid));
        const newStatus = newRem <= 0.01 ? 'Lunas' : 'Dibayar sebagian';
        db.prepare(
          `UPDATE invoices SET paid_amount = ?, remaining_amount = ?, status = ?, updated_at = datetime('now') WHERE id = ?`,
        ).run(newPaid, newRem, newStatus, inv.id);
        remainingToAllocate = roundMoney(remainingToAllocate - settled);
        totalSettledToInvoices = roundMoney(totalSettledToInvoices + settled);
      }
    }

    if (totalSettledToInvoices > 0) {
      lines.push({
        coaId: deferredRevCoaId,
        debit: totalSettledToInvoices,
        credit: 0,
        description: `Pengakuan pendapatan ditangguhkan (${mp.payment_number})`,
      });
      lines.push({
        coaId: revCoaId,
        debit: 0,
        credit: totalSettledToInvoices,
        description: `Pendapatan internet diterima (${mp.payment_number})`,
      });
    }

    if (remainingToAllocate > 0.01) {
      lines.push({
        coaId: saldoPelCoaId,
        debit: 0,
        credit: remainingToAllocate,
        description: `Kelebihan pembayaran ${invSummaryNums.join(', ')} (Saldo Pelanggan)`,
      });
      db.prepare(
        `INSERT INTO customer_balances (customer_id, source_type, source_id, amount, remaining_credit, notes)
         VALUES (?, 'MANUAL_OVERPAY', ?, ?, ?, ?)`,
      ).run(mp.customer_id, mp.id, remainingToAllocate, remainingToAllocate, `Kelebihan bayar ${mp.payment_number}`);
    }
  } else {
    lines.push({
      coaId: revCoaId,
      debit: 0,
      credit: mp.amount,
      description: `Penerimaan manual tanpa invoice (${mp.payment_number})`,
    });
  }

  const aiLogRow = db
    .prepare(
      `SELECT source_channel, telegram_username, topic_label
       FROM ai_entry_logs WHERE ref_number = ? ORDER BY id DESC LIMIT 1`,
    )
    .get(mp.payment_number) as
    | { source_channel?: string; telegram_username?: string; topic_label?: string }
    | undefined;
  const oldJournalMeta = mp.journal_id
    ? (db.prepare(`SELECT source_channel, source_meta FROM journals WHERE id = ?`).get(mp.journal_id) as
        | { source_channel?: string; source_meta?: string }
        | undefined)
    : undefined;
  const mpSourceChannel = aiLogRow?.source_channel || oldJournalMeta?.source_channel || '';
  const mpSourceMeta =
    mpSourceChannel === 'TELEGRAM'
      ? `${aiLogRow?.telegram_username ? `@${aiLogRow.telegram_username} ` : ''}${aiLogRow?.topic_label ? `(${aiLogRow.topic_label})` : 'Bot Telegram'}`.trim()
      : mpSourceChannel === 'WEB_AI'
      ? 'Input AI Web'
      : oldJournalMeta?.source_meta || '';

  const journalId = createJournal(db, {
    journalDate: mp.payment_date,
    referenceType: 'MANUAL_PAYMENT',
    referenceId: mp.id,
    referenceCode: mp.payment_number,
    description: `${actionType === 'EDIT_MANUAL_PAYMENT' ? 'Koreksi pembayaran manual' : 'Verifikasi pembayaran manual'} ${mp.payment_number} via ${pm.name}`,
    sourceChannel: mpSourceChannel,
    sourceMeta: mpSourceMeta,
    createdBy: mp.received_by_user_id,
    approvedBy: actorId,
    prefix: 'MAN',
    lines,
  });

  const jRow = db.prepare(`SELECT journal_number FROM journals WHERE id = ?`).get(journalId) as
    | { journal_number?: string }
    | undefined;
  const jNumber = String(jRow?.journal_number || '');

  const cust = db.prepare(`SELECT name FROM customers WHERE id = ?`).get(mp.customer_id) as { name?: string } | undefined;
  db.prepare(
    `UPDATE ai_entry_logs SET journal_id = ?, journal_number = ?, amount = ?, description = ?, status = 'TERVERIFIKASI' WHERE ref_number = ?`,
  ).run(
    journalId,
    jNumber,
    mp.amount,
    `Pembayaran ${cust?.name || 'Pelanggan'} via ${pm.name}`,
    mp.payment_number,
  );

  db.prepare(
    `UPDATE manual_payments SET verification_status = 'TERVERIFIKASI', verified_by = ?, verified_at = datetime('now'), journal_id = ?, updated_at = datetime('now') WHERE id = ?`,
  ).run(actorId, journalId, mp.id);

  db.prepare(
    `INSERT INTO reconciliation_history (manual_payment_id, invoice_id, customer_id, action, previous_status, new_status, notes, actor_id)
     VALUES (?, ?, ?, ?, ?, 'TERVERIFIKASI', ?, ?)`,
  ).run(
    mp.id,
    mp.invoice_id,
    mp.customer_id,
    actionType,
    mp.verification_status || 'MENUNGGU_VERIFIKASI',
    notes || `Diverifikasi ke jurnal #${journalId}`,
    actorId,
  );

  if (actionType === 'VERIFY_MANUAL_PAYMENT') {
    logAudit(db, {
      userId: actorId,
      username: actorUsername,
      action: 'VERIFY_MANUAL_PAYMENT',
      entityType: 'manual_payments',
      entityId: mp.id,
      summary: `Memverifikasi pembayaran manual ${mp.payment_number} -> Jurnal #${journalId}`,
    });
  }

  return { status: 'TERVERIFIKASI', journalId };
}

coreRouter.patch('/manual-payments/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const id = Number(req.params.id);
    const b = req.body || {};

    const result = db.transaction(() => {
      const mp = db.prepare(`SELECT * FROM manual_payments WHERE id = ?`).get(id) as any;
      if (!mp) throw new Error('Pembayaran manual tidak ditemukan.');
      if (mp.verification_status === 'DITOLAK') {
        throw new Error('Pembayaran yang sudah ditolak tidak dapat diedit; silakan catat pembayaran baru.');
      }

      const oldPm = db.prepare(`SELECT * FROM payment_methods WHERE id = ?`).get(mp.payment_method_id) as any;
      const newMethodId = Number(b.payment_method_id || mp.payment_method_id);
      const pm = db.prepare(`SELECT * FROM payment_methods WHERE id = ?`).get(newMethodId) as any;
      if (!pm) throw new Error('Metode pembayaran tidak valid.');

      const isSuper = req.user!.role === 'SUPERADMIN';
      const canVerify = isSuper || Boolean(req.user!.permissions.verify_manual_payments);
      if (mp.verification_status === 'TERVERIFIKASI' && !canVerify) {
        throw new Error('Hanya Admin/Owner dengan izin verifikasi yang dapat mengedit pembayaran terverifikasi.');
      }

      const checkMethodPerm = (methodRow: any) => {
        if (!methodRow || canVerify || isSuper) return;
        const isCash = methodRow.code === 'CASH';
        if (!isCash && !req.user!.permissions.record_manual_bank) {
          throw new Error('Role Anda hanya diizinkan mengelola pembayaran tunai.');
        }
        if (isCash && !req.user!.permissions.record_manual_cash) {
          throw new Error('Tidak memiliki izin mengelola pembayaran tunai.');
        }
      };
      checkMethodPerm(oldPm);
      checkMethodPerm(pm);

      const amount = roundMoney(Number(b.amount));
      const customerId = Number(b.customer_id);
      const payDateStr = String(b.payment_date || mp.payment_date || getJakartaTodayYmd()).trim();
      if (!customerId || amount <= 0 || !payDateStr) {
        throw new Error('Pelanggan, tanggal pembayaran, dan nominal > 0 wajib diisi.');
      }
      const customerRow = db.prepare(`SELECT id, name FROM customers WHERE id = ?`).get(customerId) as any;
      if (!customerRow) throw new Error('Pelanggan tidak ditemukan.');

      const refNo = String(b.reference_number ?? mp.reference_number ?? '').trim();
      if (refNo) {
        const dup = db
          .prepare(
            `SELECT id FROM manual_payments
             WHERE reference_number = ? AND customer_id = ? AND verification_status != 'DITOLAK' AND id != ?`,
          )
          .get(refNo, customerId, id);
        if (dup) {
          throw new Error(`Nomor referensi transfer "${refNo}" untuk pelanggan ${customerRow.name} sudah tercatat pada transaksi lain.`);
        }
      }

      const rawIds: number[] = Array.isArray(b.invoice_ids)
        ? b.invoice_ids.map((v: unknown) => Number(v)).filter((n: number) => Number.isInteger(n) && n > 0)
        : b.invoice_id
        ? [Number(b.invoice_id)]
        : [];
      const invoiceIds = Array.from(new Set(rawIds));

      const beforeData = {
        customer_id: mp.customer_id,
        invoice_id: mp.invoice_id,
        invoice_ids_json: mp.invoice_ids_json,
        payment_date: mp.payment_date,
        amount: mp.amount,
        payment_method_id: mp.payment_method_id,
        reference_number: mp.reference_number,
        notes: mp.notes,
        verification_status: mp.verification_status,
      };

      const wasVerified = mp.verification_status === 'TERVERIFIKASI';
      if (wasVerified) {
        const overpayRows = db
          .prepare(
            `SELECT id, amount, remaining_credit FROM customer_balances
             WHERE source_type = 'MANUAL_OVERPAY' AND source_id = ?`,
          )
          .all(mp.id) as Array<{ id: number; amount: number; remaining_credit: number }>;
        for (const cb of overpayRows) {
          if (roundMoney(cb.remaining_credit) + 0.01 < roundMoney(cb.amount)) {
            throw new Error('Saldo deposit kelebihan bayar dari transaksi ini sudah dipakai untuk tagihan lain sehingga tidak dapat diedit.');
          }
        }
        db.prepare(`DELETE FROM customer_balances WHERE source_type = 'MANUAL_OVERPAY' AND source_id = ?`).run(mp.id);

        if (mp.journal_id) {
          const oldLines = db
            .prepare(`SELECT description, credit FROM journal_lines WHERE journal_id = ? AND credit > 0`)
            .all(mp.journal_id) as Array<{ description: string; credit: number }>;
          const todayWib = getJakartaTodayYmd();
          for (const line of oldLines) {
            if (!String(line.description || '').startsWith('Pelunasan piutang ')) continue;
            const invNum = String(line.description).replace('Pelunasan piutang ', '').trim();
            const inv = db.prepare(`SELECT * FROM invoices WHERE invoice_number = ?`).get(invNum) as any;
            if (inv) {
              const newPaid = roundMoney(Math.max(0, Number(inv.paid_amount || 0) - Number(line.credit || 0)));
              const newRem = roundMoney(Math.max(0, Number(inv.amount || 0) - newPaid));
              const newStatus =
                newRem <= 0.01
                  ? 'Lunas'
                  : newPaid > 0.01
                  ? 'Dibayar sebagian'
                  : String(inv.due_date || '').slice(0, 10) < todayWib
                  ? 'Terlambat'
                  : 'Belum dibayar';
              db.prepare(
                `UPDATE invoices SET paid_amount = ?, remaining_amount = ?, status = ?, updated_at = datetime('now') WHERE id = ?`,
              ).run(newPaid, newRem, newStatus, inv.id);
            }
          }
          const oldJrn = db.prepare(`SELECT journal_date, status FROM journals WHERE id = ?`).get(mp.journal_id) as any;
          if (oldJrn && oldJrn.status !== 'REVERSED') {
            reverseJournal(
              db,
              mp.journal_id,
              `Koreksi / Edit pembayaran manual ${mp.payment_number}`,
              req.user!.id,
              req.user!.username,
              oldJrn.journal_date,
            );
          }
        }
      }

      const pendingRows = db
        .prepare(
          `SELECT id, payment_number, invoice_id, invoice_ids_json
           FROM manual_payments
           WHERE customer_id = ? AND verification_status = 'MENUNGGU_VERIFIKASI' AND id != ?`,
        )
        .all(customerId, id) as Array<{ id: number; payment_number: string; invoice_id: number | null; invoice_ids_json: string }>;

      const pendingInvoiceMap = new Map<number, string>();
      for (const pr of pendingRows) {
        if (pr.invoice_id) pendingInvoiceMap.set(Number(pr.invoice_id), pr.payment_number);
        if (pr.invoice_ids_json) {
          try {
            const parsed = JSON.parse(pr.invoice_ids_json);
            if (Array.isArray(parsed)) {
              for (const x of parsed) {
                if (Number(x) > 0) pendingInvoiceMap.set(Number(x), pr.payment_number);
              }
            }
          } catch {
            // ignore
          }
        }
      }

      for (const invId of invoiceIds) {
        const inv = db
          .prepare(`SELECT id, invoice_number, customer_id, billing_period, status, remaining_amount FROM invoices WHERE id = ?`)
          .get(invId) as any;
        if (!inv || inv.customer_id !== customerId || inv.status === 'Dibatalkan') {
          throw new Error(`Invoice #${invId} tidak valid atau bukan milik pelanggan terpilih.`);
        }
        if (inv.status === 'Lunas' || roundMoney(inv.remaining_amount) <= 0) {
          throw new Error(`Invoice ${inv.invoice_number} (${inv.billing_period}) sudah berstatus Lunas.`);
        }
        const pendingPayNo = pendingInvoiceMap.get(invId);
        if (pendingPayNo) {
          throw new Error(
            `Tagihan ${inv.invoice_number} (${inv.billing_period}) sudah diajukan pada pembayaran manual ${pendingPayNo} (Menunggu Verifikasi).`,
          );
        }
      }

      const nextProofFilename =
        typeof b.proof_filename === 'string' && b.proof_filename.trim() ? b.proof_filename.trim() : mp.proof_filename;
      const nextProofDataUrl =
        typeof b.proof_data_url === 'string' && b.proof_data_url.trim() ? b.proof_data_url : mp.proof_data_url;

      db.prepare(
        `UPDATE manual_payments SET
          customer_id = ?,
          invoice_id = ?,
          invoice_ids_json = ?,
          payment_date = ?,
          amount = ?,
          payment_method_id = ?,
          reference_number = ?,
          destination_account = ?,
          proof_filename = ?,
          proof_data_url = ?,
          notes = ?,
          updated_at = datetime('now')
         WHERE id = ?`,
      ).run(
        customerId,
        invoiceIds[0] ?? null,
        invoiceIds.length > 0 ? JSON.stringify(invoiceIds) : '',
        payDateStr,
        amount,
        pm.id,
        refNo,
        String(b.destination_account ?? mp.destination_account ?? ''),
        nextProofFilename,
        nextProofDataUrl,
        String(b.notes ?? mp.notes ?? ''),
        id,
      );

      let newJournalId: number | null = null;
      if (wasVerified) {
        const updatedMp = db.prepare(`SELECT * FROM manual_payments WHERE id = ?`).get(id) as any;
        const verRes = verifyManualPaymentInTx(
          db,
          updatedMp,
          req.user!.id,
          req.user!.username,
          `Koreksi data pembayaran manual ${mp.payment_number}`,
          'EDIT_MANUAL_PAYMENT',
        );
        newJournalId = verRes.journalId;
      } else {
        db.prepare(`UPDATE ai_entry_logs SET amount = ?, description = ? WHERE ref_number = ?`).run(
          amount,
          `Pembayaran ${customerRow.name} via ${pm.name}`,
          mp.payment_number,
        );
      }

      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'EDIT_MANUAL_PAYMENT',
        entityType: 'manual_payments',
        entityId: id,
        summary: `Mengedit pembayaran manual ${mp.payment_number} menjadi Rp${amount.toLocaleString('id-ID')}${newJournalId ? ` (Jurnal #${newJournalId})` : ''}`,
        beforeData,
        afterData: {
          customer_id: customerId,
          invoice_ids: invoiceIds,
          payment_date: payDateStr,
          amount,
          payment_method_id: pm.id,
          reference_number: refNo,
          newJournalId,
        },
      });

      return { id, payment_number: mp.payment_number, verification_status: mp.verification_status, journalId: newJournalId };
    })();

    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal memperbarui pembayaran manual.' });
  }
});

coreRouter.post(
  '/manual-payments/:id/verify',
  requireAuth,
  requirePermission('verify_manual_payments'),
  (req: AuthenticatedRequest, res) => {
    try {
      const db = getDb();
      const id = Number(req.params.id);
      const { approve, notes } = req.body || {};

      const result = db.transaction(() => {
        const mp = db.prepare(`SELECT * FROM manual_payments WHERE id = ?`).get(id) as any;
        if (!mp) throw new Error('Pembayaran manual tidak ditemukan.');
        if (mp.verification_status !== 'MENUNGGU_VERIFIKASI') {
          throw new Error(`Pembayaran ini sudah berstatus ${mp.verification_status}.`);
        }

        if (!approve) {
          db.prepare(
            `UPDATE manual_payments SET verification_status = 'DITOLAK', verified_by = ?, verified_at = datetime('now'), notes = COALESCE(?, notes), updated_at = datetime('now') WHERE id = ?`,
          ).run(req.user!.id, notes ? `${mp.notes} | Ditolak: ${notes}` : null, id);
          db.prepare(`UPDATE ai_entry_logs SET status = 'DITOLAK' WHERE ref_number = ?`).run(mp.payment_number);
          logAudit(db, {
            userId: req.user!.id,
            username: req.user!.username,
            action: 'REJECT_MANUAL_PAYMENT',
            entityType: 'manual_payments',
            entityId: id,
            summary: `Menolak pembayaran manual ${mp.payment_number}`,
          });
          return { status: 'DITOLAK' };
        }

        return verifyManualPaymentInTx(db, mp, req.user!.id, req.user!.username, notes, 'VERIFY_MANUAL_PAYMENT');
      })();

      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Gagal memverifikasi pembayaran manual.' });
    }
  },
);

// ==================== EXPENSE CATEGORIES, EXPENSES & FIXED ASSETS ====================
coreRouter.get('/expense-categories', requireAuth, (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT ec.*, c.code as coa_code, c.name as coa_name
       FROM expense_categories ec
       JOIN coa_accounts c ON c.id = ec.default_coa_id
       ORDER BY ec.name ASC`,
    )
    .all();
  res.json(rows);
});

coreRouter.post('/expense-categories', requireAuth, requirePermission('manage_expenses'), (req: AuthenticatedRequest, res) => {
  try {
    const { name, is_fixed_asset, default_coa_id } = req.body || {};
    if (!name || !default_coa_id) {
      res.status(400).json({ error: 'Nama kategori dan akun COA default wajib diisi.' });
      return;
    }
    const db = getDb();
    const info = db
      .prepare(`INSERT INTO expense_categories (name, is_fixed_asset, default_coa_id) VALUES (?, ?, ?)`)
      .run(String(name).trim(), is_fixed_asset ? 1 : 0, Number(default_coa_id));
    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'CREATE_EXPENSE_CATEGORY',
      entityType: 'expense_categories',
      entityId: Number(info.lastInsertRowid),
      summary: `Menambah kategori pengeluaran "${name}"`,
    });
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menambah kategori.' });
  }
});

coreRouter.patch('/expense-categories/:id', requireAuth, requirePermission('manage_expenses'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const { name, is_fixed_asset, default_coa_id, is_active } = req.body || {};
  db.prepare(
    `UPDATE expense_categories SET
      name = COALESCE(?, name),
      is_fixed_asset = COALESCE(?, is_fixed_asset),
      default_coa_id = COALESCE(?, default_coa_id),
      is_active = COALESCE(?, is_active)
     WHERE id = ?`,
  ).run(
    name ?? null,
    typeof is_fixed_asset === 'boolean' ? (is_fixed_asset ? 1 : 0) : null,
    default_coa_id ? Number(default_coa_id) : null,
    typeof is_active === 'boolean' ? (is_active ? 1 : 0) : null,
    id,
  );
  res.json({ ok: true });
});

coreRouter.get('/expenses', requireAuth, (req, res) => {
  const db = getDb();
  const { period, categoryId, paymentStatus, status, search } = req.query as Record<string, string>;
  const clauses: string[] = [];
  const params: Array<string | number> = [];
  const periodList = parsePeriodList(period);
  if (periodList.length === 1) {
    clauses.push(`e.accounting_period = ?`);
    params.push(periodList[0]);
  } else if (periodList.length > 1) {
    clauses.push(`e.accounting_period IN (${periodList.map(() => '?').join(',')})`);
    params.push(...periodList);
  }
  if (categoryId && categoryId !== 'ALL') {
    clauses.push(`e.category_id = ?`);
    params.push(Number(categoryId));
  }
  if (paymentStatus && paymentStatus !== 'ALL') {
    clauses.push(`COALESCE(e.payment_status, 'LUNAS') = ?`);
    params.push(paymentStatus);
  }
  if (status && status !== 'ALL') {
    clauses.push(`e.status = ?`);
    params.push(status);
  }
  if (search) {
    const q = `%${search.trim().toLowerCase()}%`;
    clauses.push(
      `(LOWER(e.expense_number) LIKE ? OR LOWER(e.description) LIKE ? OR LOWER(COALESCE(e.vendor_name, '')) LIKE ? OR LOWER(ec.name) LIKE ?)`,
    );
    params.push(q, q, q, q);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT e.*, ec.name as category_name,
              c1.code as source_coa_code, c1.name as source_coa_name,
              c2.code as target_coa_code, c2.name as target_coa_name,
              u.full_name as created_by_name
       FROM expenses e
       JOIN expense_categories ec ON ec.id = e.category_id
       JOIN coa_accounts c1 ON c1.id = e.source_coa_id
       JOIN coa_accounts c2 ON c2.id = e.target_coa_id
       LEFT JOIN users u ON u.id = e.created_by
       ${where}
       ORDER BY e.transaction_date DESC, e.id DESC`,
    )
    .all(...params);
  res.json(rows);
});

coreRouter.get('/pending-expenses', requireAuth, (req, res) => {
  const db = getDb();
  const status = String(req.query.status || 'MENUNGGU_ACC');
  const where = status === 'ALL' ? '' : `WHERE pe.status = ?`;
  const params = status === 'ALL' ? [] : [status];
  const rows = db
    .prepare(
      `SELECT pe.*, ec.name as category_name,
              c1.code as source_coa_code, c1.name as source_coa_name,
              c2.code as target_coa_code, c2.name as target_coa_name,
              u.full_name as created_by_name,
              ru.full_name as reviewed_by_name
       FROM pending_expenses pe
       JOIN expense_categories ec ON ec.id = pe.category_id
       JOIN coa_accounts c1 ON c1.id = pe.source_coa_id
       JOIN coa_accounts c2 ON c2.id = pe.target_coa_id
       LEFT JOIN users u ON u.id = pe.created_by
       LEFT JOIN users ru ON ru.id = pe.reviewed_by
       ${where}
       ORDER BY pe.id DESC`,
    )
    .all(...params);
  res.json(rows);
});

coreRouter.post(
  '/pending-expenses/:id/approve',
  requireAuth,
  requirePermission('manage_expenses'),
  (req: AuthenticatedRequest, res) => {
    try {
      const db = getDb();
      const id = Number(req.params.id);
      const b = req.body || {};

      const result = db.transaction(() => {
        const pe = db.prepare(`SELECT * FROM pending_expenses WHERE id = ?`).get(id) as any;
        if (!pe) throw new Error('Antrean pengeluaran tidak ditemukan.');
        if (pe.status !== 'MENUNGGU_ACC') {
          throw new Error(`Pengeluaran ini sudah berstatus ${pe.status}.`);
        }

        const catId = Number(b.category_id || pe.category_id);
        const cat = db.prepare(`SELECT * FROM expense_categories WHERE id = ?`).get(catId) as any;
        if (!cat) throw new Error('Kategori pengeluaran tidak valid.');

        const desc = String(b.description ?? pe.description ?? '').trim();
        const vendorName = String(b.vendor_name ?? pe.vendor_name ?? '').trim();
        const amount = roundMoney(Number(b.amount ?? pe.amount));
        if (!desc || amount <= 0) {
          throw new Error('Deskripsi dan nominal > 0 wajib diisi.');
        }

        const txDate = String(b.transaction_date || pe.transaction_date || getJakartaTodayYmd()).slice(0, 10);
        const accPeriod = txDate.slice(0, 7);
        const paymentStatus = b.payment_status === 'BELUM_DIBAYAR' ? 'BELUM_DIBAYAR' : b.payment_status === 'LUNAS' ? 'LUNAS' : pe.payment_status;
        const isUnpaidBill = paymentStatus === 'BELUM_DIBAYAR';
        const dueDate = isUnpaidBill ? String(b.due_date ?? pe.due_date ?? '').slice(0, 10) : '';
        const isFixedAsset = Boolean(cat.is_fixed_asset);

        const targetCoaId = Number(b.target_coa_id || pe.target_coa_id || cat.default_coa_id);
        const targetCoa = db.prepare(`SELECT id, code, category, is_active FROM coa_accounts WHERE id = ?`).get(targetCoaId) as any;
        if (!targetCoa || !targetCoa.is_active) {
          throw new Error('Akun Debit (Beban/Aset) tidak valid atau tidak aktif.');
        }

        const sourceCoaId = Number(
          isUnpaidBill
            ? b.source_coa_id || getCoaByCode(db, '2101').id
            : b.source_coa_id || pe.source_coa_id,
        );
        const sourceCoa = db.prepare(`SELECT id, code, category, is_active FROM coa_accounts WHERE id = ?`).get(sourceCoaId) as any;
        if (!sourceCoa || !sourceCoa.is_active) {
          throw new Error('Akun Kredit (Kas/Bank/Hutang) tidak valid atau tidak aktif.');
        }

        const reviewNotes = String(b.review_notes || '').trim();
        const expNumber = `EXP-${accPeriod.replace('-', '')}-${Date.now().toString().slice(-5)}${id % 10}`;
        const sourceDesc = pe.topic_label ? `Bot Telegram · ${pe.topic_label}` : 'Bot Telegram';

        const journalId = createJournal(db, {
          journalDate: txDate,
          referenceType: isFixedAsset ? 'ASSET_PURCHASE' : isUnpaidBill ? 'VENDOR_BILL' : 'EXPENSE',
          referenceCode: expNumber,
          description: `${isFixedAsset ? 'Pembelian Aset Tetap' : isUnpaidBill ? 'Tagihan Vendor (Hutang)' : 'Pengeluaran'} (${sourceDesc}): ${desc}${vendorName ? ` · ${vendorName}` : ''}`,
          sourceChannel: pe.source_channel || 'TELEGRAM',
          sourceMeta: pe.source_meta || '',
          createdBy: pe.created_by || req.user!.id,
          approvedBy: req.user!.id,
          prefix: isUnpaidBill ? 'AP' : 'EXP',
          lines: [
            { coaId: targetCoa.id, debit: amount, credit: 0, description: desc },
            {
              coaId: sourceCoa.id,
              debit: 0,
              credit: amount,
              description: isUnpaidBill ? `Hutang tagihan ${expNumber}` : `Pembayaran ${expNumber}`,
            },
          ],
        });

        const jRow = db.prepare(`SELECT journal_number FROM journals WHERE id = ?`).get(journalId) as any;
        const journalNumber = String(jRow?.journal_number || '');

        const info = db
          .prepare(
            `INSERT INTO expenses (
              expense_number, category_id, description, amount, transaction_date, accounting_period,
              source_coa_id, target_coa_id, is_fixed_asset, payment_status, due_date, vendor_name, paid_at,
              proof_filename, proof_data_url, journal_id, created_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            expNumber,
            cat.id,
            desc,
            amount,
            txDate,
            accPeriod,
            sourceCoa.id,
            targetCoa.id,
            isFixedAsset ? 1 : 0,
            paymentStatus,
            dueDate,
            vendorName,
            isUnpaidBill ? '' : txDate,
            String(pe.proof_filename || ''),
            String(pe.proof_data_url || ''),
            journalId,
            pe.created_by || req.user!.id,
          );
        const expId = Number(info.lastInsertRowid);

        if (isFixedAsset) {
          const accumCoaId = getCoaByCode(db, '1290').id;
          const deprExpCoaId = getCoaByCode(db, '5108').id;
          const monthlyDepr = roundMoney(amount / 36);
          const assetCode = `AST-${accPeriod.replace('-', '')}-${expId}`;
          db.prepare(
            `INSERT INTO fixed_assets (
              asset_code, name, expense_id, acquisition_date, acquisition_cost, useful_life_months,
              salvage_value, monthly_depreciation, asset_coa_id, accum_depr_coa_id, expense_depr_coa_id
            ) VALUES (?, ?, ?, ?, ?, 36, 0, ?, ?, ?, ?)`,
          ).run(assetCode, desc, expId, txDate, amount, monthlyDepr, targetCoa.id, accumCoaId, deprExpCoaId);
        }

        db.prepare(
          `UPDATE pending_expenses
           SET status = 'DISETUJUI', review_notes = ?, approved_expense_id = ?, journal_id = ?,
               reviewed_by = ?, reviewed_at = datetime('now'),
               category_id = ?, description = ?, vendor_name = ?, amount = ?,
               transaction_date = ?, accounting_period = ?, source_coa_id = ?, target_coa_id = ?,
               payment_status = ?, due_date = ?
           WHERE id = ?`,
        ).run(
          reviewNotes,
          expId,
          journalId,
          req.user!.id,
          cat.id,
          desc,
          vendorName,
          amount,
          txDate,
          accPeriod,
          sourceCoa.id,
          targetCoa.id,
          paymentStatus,
          dueDate,
          id,
        );

        db.prepare(
          `UPDATE ai_entry_logs SET status = ?, ref_number = ?, journal_id = ?, journal_number = ?, amount = ?, description = ? WHERE ref_number = ?`,
        ).run(
          paymentStatus,
          expNumber,
          journalId,
          journalNumber,
          amount,
          `${desc}${vendorName ? ` · ${vendorName}` : ''}`,
          pe.ref_number,
        );

        logAudit(db, {
          userId: req.user!.id,
          username: req.user!.username,
          action: 'APPROVE_PENDING_EXPENSE',
          entityType: 'expenses',
          entityId: expId,
          summary: `Menyetujui & menjurnal pengeluaran Telegram ${pe.ref_number} → ${expNumber} (${journalNumber}) Rp${amount.toLocaleString('id-ID')}`,
        });

        return { ok: true, expenseId: expId, expense_number: expNumber, journalId, journal_number: journalNumber };
      })();

      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Gagal menyetujui pengeluaran.' });
    }
  },
);

coreRouter.post(
  '/pending-expenses/:id/reject',
  requireAuth,
  requirePermission('manage_expenses'),
  (req: AuthenticatedRequest, res) => {
    try {
      const db = getDb();
      const id = Number(req.params.id);
      const reason = String(req.body?.reason || '').trim();

      const pe = db.prepare(`SELECT * FROM pending_expenses WHERE id = ?`).get(id) as any;
      if (!pe) {
        res.status(404).json({ error: 'Antrean pengeluaran tidak ditemukan.' });
        return;
      }
      if (pe.status !== 'MENUNGGU_ACC') {
        res.status(400).json({ error: `Pengeluaran ini sudah berstatus ${pe.status}.` });
        return;
      }

      db.transaction(() => {
        db.prepare(
          `UPDATE pending_expenses SET status = 'DITOLAK', review_notes = ?, reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?`,
        ).run(reason || 'Ditolak oleh admin saat review jurnal', req.user!.id, id);
        db.prepare(`UPDATE ai_entry_logs SET status = 'DITOLAK' WHERE ref_number = ?`).run(pe.ref_number);
        logAudit(db, {
          userId: req.user!.id,
          username: req.user!.username,
          action: 'REJECT_PENDING_EXPENSE',
          entityType: 'pending_expenses',
          entityId: id,
          summary: `Menolak antrean pengeluaran ${pe.ref_number}${reason ? ` (${reason})` : ''}`,
        });
      })();

      res.json({ ok: true, status: 'DITOLAK' });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Gagal menolak pengeluaran.' });
    }
  },
);

// ==================== PENGINGAT TAGIHAN VENDOR TETAP (TELEGRAM) ====================
coreRouter.get('/vendor-reminders', requireAuth, (_req, res) => {
  try {
    const tg = getTelegramConfig();
    res.json({
      reminders: listVendorBillReminders(),
      currentPeriod: getJakartaCurrentMonthYm(),
      telegram: {
        enabled: tg.enabled,
        hasToken: tg.hasToken,
        allowedChatIds: tg.allowedChatIds,
        reminderTopicId: getVendorReminderTopicSetting(),
        expenseTopicId: tg.expenseTopicId,
        incomeTopicId: tg.incomeTopicId,
      },
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal memuat jadwal pengingat vendor.' });
  }
});

coreRouter.patch('/vendor-reminders/settings', requireAuth, requirePermission('manage_expenses'), (req: AuthenticatedRequest, res) => {
  try {
    const topicId = String(req.body?.reminder_topic_id ?? '').trim();
    saveVendorReminderTopicSetting(topicId, req.user!.id);
    logAudit(getDb(), {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'UPDATE_VENDOR_REMINDER_TOPIC',
      entityType: 'app_settings',
      entityId: 'telegram_reminder_topic_id',
      summary: topicId
        ? `Mengatur Topic ID pengingat vendor Telegram ke ${topicId}`
        : 'Mengosongkan Topic ID pengingat vendor Telegram (fallback ke topic default)',
    });
    res.json({ ok: true, reminderTopicId: topicId });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menyimpan pengaturan topic pengingat.' });
  }
});

coreRouter.post('/vendor-reminders', requireAuth, requirePermission('manage_expenses'), (req: AuthenticatedRequest, res) => {
  try {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    const category = String(b.category || 'Lainnya').trim() || 'Lainnya';
    const vendorName = String(b.vendor_name || '').trim();
    const estimatedAmount = Math.max(0, roundMoney(Number(b.estimated_amount || 0)));
    const dueDay = Math.round(Number(b.due_day));
    const remindDaysBefore = Math.round(Number(b.remind_days_before ?? 3));
    const reminderHourWib = Math.round(Number(b.reminder_hour_wib ?? 8));
    const notes = String(b.notes || '').trim();
    const isActive = b.is_active === false || b.is_active === 0 ? 0 : 1;

    if (!name) {
      res.status(400).json({ error: 'Nama tagihan vendor wajib diisi.' });
      return;
    }
    if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
      res.status(400).json({ error: 'Tanggal jatuh tempo harus antara 1 sampai 31.' });
      return;
    }
    if (!Number.isInteger(remindDaysBefore) || remindDaysBefore < 0 || remindDaysBefore > 15) {
      res.status(400).json({ error: 'Jarak pengingat (H-) harus antara 0 sampai 15 hari.' });
      return;
    }
    if (!Number.isInteger(reminderHourWib) || reminderHourWib < 0 || reminderHourWib > 23) {
      res.status(400).json({ error: 'Jam pengingat WIB harus antara 0 sampai 23.' });
      return;
    }

    const db = getDb();
    const info = db
      .prepare(
        `INSERT INTO vendor_bill_reminders (
          name, category, vendor_name, estimated_amount, due_day,
          remind_days_before, reminder_hour_wib, notes, is_active, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(name, category, vendorName, estimatedAmount, dueDay, remindDaysBefore, reminderHourWib, notes, isActive, req.user!.id);

    const id = Number(info.lastInsertRowid);
    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'CREATE_VENDOR_REMINDER',
      entityType: 'vendor_bill_reminders',
      entityId: id,
      summary: `Menambah jadwal pengingat vendor "${name}" (tgl ${dueDay}, H-${remindDaysBefore}, est Rp${estimatedAmount.toLocaleString('id-ID')})`,
    });
    res.status(201).json({ id, ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menambah pengingat vendor.' });
  }
});

coreRouter.patch('/vendor-reminders/:id', requireAuth, requirePermission('manage_expenses'), (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    const db = getDb();
    const existing = db.prepare(`SELECT * FROM vendor_bill_reminders WHERE id = ?`).get(id) as any;
    if (!existing) {
      res.status(404).json({ error: 'Jadwal pengingat vendor tidak ditemukan.' });
      return;
    }

    const b = req.body || {};
    const name = b.name !== undefined ? String(b.name).trim() : existing.name;
    const category = b.category !== undefined ? String(b.category).trim() || 'Lainnya' : existing.category;
    const vendorName = b.vendor_name !== undefined ? String(b.vendor_name).trim() : existing.vendor_name;
    const estimatedAmount =
      b.estimated_amount !== undefined ? Math.max(0, roundMoney(Number(b.estimated_amount || 0))) : existing.estimated_amount;
    const dueDay = b.due_day !== undefined ? Math.round(Number(b.due_day)) : existing.due_day;
    const remindDaysBefore =
      b.remind_days_before !== undefined ? Math.round(Number(b.remind_days_before)) : existing.remind_days_before;
    const reminderHourWib =
      b.reminder_hour_wib !== undefined ? Math.round(Number(b.reminder_hour_wib)) : existing.reminder_hour_wib;
    const notes = b.notes !== undefined ? String(b.notes).trim() : existing.notes;
    const isActive =
      b.is_active !== undefined ? (b.is_active === false || b.is_active === 0 ? 0 : 1) : existing.is_active;

    if (!name) {
      res.status(400).json({ error: 'Nama tagihan vendor wajib diisi.' });
      return;
    }
    if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
      res.status(400).json({ error: 'Tanggal jatuh tempo harus antara 1 sampai 31.' });
      return;
    }
    if (!Number.isInteger(remindDaysBefore) || remindDaysBefore < 0 || remindDaysBefore > 15) {
      res.status(400).json({ error: 'Jarak pengingat (H-) harus antara 0 sampai 15 hari.' });
      return;
    }
    if (!Number.isInteger(reminderHourWib) || reminderHourWib < 0 || reminderHourWib > 23) {
      res.status(400).json({ error: 'Jam pengingat WIB harus antara 0 sampai 23.' });
      return;
    }

    db.prepare(
      `UPDATE vendor_bill_reminders
       SET name = ?, category = ?, vendor_name = ?, estimated_amount = ?, due_day = ?,
           remind_days_before = ?, reminder_hour_wib = ?, notes = ?, is_active = ?, updated_at = datetime('now')
       WHERE id = ?`,
    ).run(name, category, vendorName, estimatedAmount, dueDay, remindDaysBefore, reminderHourWib, notes, isActive, id);

    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'UPDATE_VENDOR_REMINDER',
      entityType: 'vendor_bill_reminders',
      entityId: id,
      summary: `Memperbarui jadwal pengingat vendor "${name}" (tgl ${dueDay}, H-${remindDaysBefore})`,
    });
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal memperbarui pengingat vendor.' });
  }
});

coreRouter.delete('/vendor-reminders/:id', requireAuth, requirePermission('manage_expenses'), (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    const db = getDb();
    const existing = db.prepare(`SELECT id, name FROM vendor_bill_reminders WHERE id = ?`).get(id) as any;
    if (!existing) {
      res.status(404).json({ error: 'Jadwal pengingat vendor tidak ditemukan.' });
      return;
    }
    db.prepare(`DELETE FROM vendor_bill_reminders WHERE id = ?`).run(id);
    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'DELETE_VENDOR_REMINDER',
      entityType: 'vendor_bill_reminders',
      entityId: id,
      summary: `Menghapus jadwal pengingat vendor "${existing.name}"`,
    });
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menghapus pengingat vendor.' });
  }
});

coreRouter.post(
  '/vendor-reminders/:id/mark-paid',
  requireAuth,
  requirePermission('manage_expenses'),
  (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      const paid = req.body?.paid !== false;
      const period = getJakartaCurrentMonthYm();
      const db = getDb();
      const existing = db.prepare(`SELECT id, name FROM vendor_bill_reminders WHERE id = ?`).get(id) as any;
      if (!existing) {
        res.status(404).json({ error: 'Jadwal pengingat vendor tidak ditemukan.' });
        return;
      }

      if (paid) {
        db.prepare(
          `UPDATE vendor_bill_reminders
           SET last_paid_period = ?, last_paid_at = datetime('now'), updated_at = datetime('now')
           WHERE id = ?`,
        ).run(period, id);
      } else {
        db.prepare(
          `UPDATE vendor_bill_reminders
           SET last_paid_period = '', last_paid_at = '', updated_at = datetime('now')
           WHERE id = ?`,
        ).run(id);
      }

      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: paid ? 'MARK_VENDOR_REMINDER_PAID' : 'UNMARK_VENDOR_REMINDER_PAID',
        entityType: 'vendor_bill_reminders',
        entityId: id,
        summary: paid
          ? `Menandai tagihan vendor "${existing.name}" LUNAS untuk periode ${period}`
          : `Membatalkan tanda lunas tagihan vendor "${existing.name}" (${period})`,
      });
      res.json({ ok: true, paid, period });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Gagal mengubah status lunas tagihan vendor.' });
    }
  },
);

coreRouter.post(
  '/vendor-reminders/send-now',
  requireAuth,
  requirePermission('manage_expenses'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const includeAllUnpaid = Boolean(req.body?.includeAllUnpaid);
      const result = await checkAndSendDueVendorReminders({
        trigger: 'MANUAL',
        includeAllUnpaid,
      });
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Gagal mengirim pengingat vendor ke Telegram.' });
    }
  },
);

coreRouter.post('/expenses', requireAuth, requirePermission('manage_expenses'), (req: AuthenticatedRequest, res) => {
  try {
    const b = req.body || {};
    const amount = roundMoney(Number(b.amount));
    const paymentStatus = b.payment_status === 'BELUM_DIBAYAR' ? 'BELUM_DIBAYAR' : 'LUNAS';
    const isUnpaidBill = paymentStatus === 'BELUM_DIBAYAR';

    if (!b.category_id || !b.description || amount <= 0 || (!isUnpaidBill && !b.source_coa_id)) {
      res.status(400).json({ error: 'Kategori, deskripsi, nominal > 0, dan rekening sumber dana wajib diisi.' });
      return;
    }
    const db = getDb();
    const cat = db.prepare(`SELECT * FROM expense_categories WHERE id = ?`).get(Number(b.category_id)) as any;
    if (!cat) {
      res.status(400).json({ error: 'Kategori pengeluaran tidak ditemukan.' });
      return;
    }

    const txDate = String(b.transaction_date || getJakartaTodayYmd());
    const accPeriod = String(b.accounting_period || txDate.slice(0, 7));
    const isFixedAsset = Boolean(b.is_fixed_asset ?? cat.is_fixed_asset);
    const vendorName = String(b.vendor_name || '').trim();
    const dueDate = String(b.due_date || '').trim();

    let targetCoaId = Number(b.target_coa_id || cat.default_coa_id);
    if (isFixedAsset) {
      const targetCoa = db.prepare(`SELECT id, code, category FROM coa_accounts WHERE id = ?`).get(targetCoaId) as any;
      if (!targetCoa || (targetCoa.category !== 'ASET' && !String(targetCoa.code || '').startsWith('12'))) {
        targetCoaId = getCoaByCode(db, '1201').id;
      }
    }

    const sourceCoaId = isUnpaidBill
      ? Number(b.payable_coa_id || b.source_coa_id || getCoaByCode(db, '2101').id)
      : Number(b.source_coa_id);
    const expNumber = `EXP-${accPeriod.replace('-', '')}-${Date.now().toString().slice(-5)}`;

    const expId = db.transaction(() => {
      const journalId = createJournal(db, {
        journalDate: txDate,
        referenceType: isFixedAsset ? 'ASSET_PURCHASE' : isUnpaidBill ? 'VENDOR_BILL' : 'EXPENSE',
        referenceCode: expNumber,
        description: `${isFixedAsset ? 'Pembelian Aset Tetap' : isUnpaidBill ? 'Tagihan Vendor (Hutang)' : 'Pengeluaran'}: ${b.description}${vendorName ? ` · ${vendorName}` : ''}`,
        createdBy: req.user!.id,
        approvedBy: req.user!.id,
        prefix: isUnpaidBill ? 'AP' : 'EXP',
        lines: [
          { coaId: targetCoaId, debit: amount, credit: 0, description: b.description },
          {
            coaId: sourceCoaId,
            debit: 0,
            credit: amount,
            description: isUnpaidBill ? `Hutang tagihan ${expNumber}` : `Pembayaran ${expNumber}`,
          },
        ],
      });

      const info = db
        .prepare(
          `INSERT INTO expenses (
            expense_number, category_id, description, amount, transaction_date, accounting_period,
            source_coa_id, target_coa_id, is_fixed_asset, payment_status, due_date, vendor_name, paid_at,
            proof_filename, proof_data_url, journal_id, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          expNumber,
          cat.id,
          String(b.description).trim(),
          amount,
          txDate,
          accPeriod,
          sourceCoaId,
          targetCoaId,
          isFixedAsset ? 1 : 0,
          paymentStatus,
          dueDate,
          vendorName,
          isUnpaidBill ? '' : txDate,
          String(b.proof_filename || ''),
          String(b.proof_data_url || ''),
          journalId,
          req.user!.id,
        );
      const id = Number(info.lastInsertRowid);

      if (isFixedAsset) {
        const usefulLife = Math.max(1, Number(b.useful_life_months || 36));
        const salvage = Math.max(0, Number(b.salvage_value || 0));
        const monthlyDepr = roundMoney(Math.max(0, amount - salvage) / usefulLife);
        const accumCoaId = getCoaByCode(db, '1290').id;
        const deprExpCoaId = getCoaByCode(db, '5108').id;
        const assetCode = `AST-${accPeriod.replace('-', '')}-${id}`;
        db.prepare(
          `INSERT INTO fixed_assets (
            asset_code, name, expense_id, acquisition_date, acquisition_cost, useful_life_months,
            salvage_value, monthly_depreciation, asset_coa_id, accum_depr_coa_id, expense_depr_coa_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          assetCode,
          String(b.asset_name || b.description).trim(),
          id,
          txDate,
          amount,
          usefulLife,
          salvage,
          monthlyDepr,
          targetCoaId,
          accumCoaId,
          deprExpCoaId,
        );
      }

      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'CREATE_EXPENSE',
        entityType: 'expenses',
        entityId: id,
        summary: `Mencatat ${isFixedAsset ? 'pembelian aset tetap' : isUnpaidBill ? 'tagihan vendor (hutang)' : 'pengeluaran'} ${expNumber} Rp${amount.toLocaleString('id-ID')}`,
      });
      return id;
    })();

    res.status(201).json({ id: expId, expense_number: expNumber, payment_status: paymentStatus });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal mencatat pengeluaran.' });
  }
});

coreRouter.patch('/expenses/:id', requireAuth, requirePermission('manage_expenses'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const id = Number(req.params.id);
    const b = req.body || {};
    const amount = roundMoney(Number(b.amount));
    const requestedPayStatus = b.payment_status === 'BELUM_DIBAYAR' ? 'BELUM_DIBAYAR' : 'LUNAS';

    if (!b.category_id || !b.description || amount <= 0) {
      res.status(400).json({ error: 'Kategori, deskripsi, dan nominal > 0 wajib diisi.' });
      return;
    }

    const cat = db.prepare(`SELECT * FROM expense_categories WHERE id = ?`).get(Number(b.category_id)) as any;
    if (!cat) {
      res.status(400).json({ error: 'Kategori pengeluaran tidak ditemukan.' });
      return;
    }

    const txDate = String(b.transaction_date || getJakartaTodayYmd()).trim();
    const accPeriod = String(b.accounting_period || txDate.slice(0, 7)).trim();
    const vendorName = String(b.vendor_name ?? '').trim();
    const dueDate = String(b.due_date ?? '').trim();
    const desc = String(b.description).trim();

    const result = db.transaction(() => {
      const exp = db.prepare(`SELECT * FROM expenses WHERE id = ?`).get(id) as any;
      if (!exp) throw new Error('Pengeluaran tidak ditemukan.');
      if (exp.status === 'DIBATALKAN') throw new Error('Pengeluaran yang sudah dibatalkan tidak dapat diedit.');

      const hasSettlement = Boolean(exp.settlement_journal_id);
      if (hasSettlement && requestedPayStatus === 'BELUM_DIBAYAR') {
        throw new Error('Tagihan ini sudah dilunasi; tidak dapat diubah kembali menjadi Belum Dibayar saat edit.');
      }

      const paymentStatus = hasSettlement ? 'LUNAS' : requestedPayStatus;
      const isUnpaidBill = paymentStatus === 'BELUM_DIBAYAR';
      const isFixedAsset = Boolean(b.is_fixed_asset ?? cat.is_fixed_asset);

      let targetCoaId = Number(b.target_coa_id || cat.default_coa_id);
      if (isFixedAsset) {
        const targetCoa = db.prepare(`SELECT id, code, category FROM coa_accounts WHERE id = ?`).get(targetCoaId) as any;
        if (!targetCoa || (targetCoa.category !== 'ASET' && !String(targetCoa.code || '').startsWith('12'))) {
          targetCoaId = getCoaByCode(db, '1201').id;
        }
      }

      const sourceCoaId = hasSettlement
        ? Number(b.payable_coa_id || exp.source_coa_id)
        : isUnpaidBill
        ? Number(b.payable_coa_id || b.source_coa_id || getCoaByCode(db, '2101').id)
        : Number(b.source_coa_id || exp.source_coa_id);
      if (!sourceCoaId) throw new Error('Rekening sumber dana / akun utang wajib dipilih.');

      const existingAsset = db.prepare(`SELECT * FROM fixed_assets WHERE expense_id = ?`).get(id) as any;
      if (existingAsset && Number(existingAsset.accumulated_depreciation || 0) > 0) {
        if (Math.abs(Number(existingAsset.acquisition_cost) - amount) > 0.01 || !isFixedAsset) {
          throw new Error('Aset tetap ini sudah memiliki penyusutan sehingga nominal & status asetnya tidak dapat diubah.');
        }
      }

      const beforeData = {
        category_id: exp.category_id,
        description: exp.description,
        vendor_name: exp.vendor_name,
        amount: exp.amount,
        transaction_date: exp.transaction_date,
        accounting_period: exp.accounting_period,
        source_coa_id: exp.source_coa_id,
        target_coa_id: exp.target_coa_id,
        payment_status: exp.payment_status,
        is_fixed_asset: exp.is_fixed_asset,
      };

      const oldJrnMeta = exp.journal_id
        ? (db.prepare(`SELECT journal_date, source_channel, source_meta, status FROM journals WHERE id = ?`).get(exp.journal_id) as any)
        : null;
      const aiRow = db
        .prepare(`SELECT source_channel, telegram_username, topic_label FROM ai_entry_logs WHERE ref_number = ? ORDER BY id DESC LIMIT 1`)
        .get(exp.expense_number) as any;
      const sourceChannel = oldJrnMeta?.source_channel || aiRow?.source_channel || '';
      const sourceMeta =
        oldJrnMeta?.source_meta ||
        (sourceChannel === 'TELEGRAM'
          ? `${aiRow?.telegram_username ? `@${aiRow.telegram_username} ` : ''}${aiRow?.topic_label ? `(${aiRow.topic_label})` : 'Bot Telegram'}`.trim()
          : sourceChannel === 'WEB_AI'
          ? 'Input AI Web'
          : '');

      // If this was a paid vendor bill, reverse old settlement journal and extract payCoaId before reversing primary journal
      let newSettlementJournalId = exp.settlement_journal_id || null;
      if (hasSettlement) {
        const stlLines = db
          .prepare(`SELECT coa_id, debit, credit FROM journal_lines WHERE journal_id = ?`)
          .all(exp.settlement_journal_id) as Array<{ coa_id: number; debit: number; credit: number }>;
        const payCoaLine = stlLines.find((l) => Number(l.credit) > 0);
        const stlJrn = db.prepare(`SELECT journal_date, status FROM journals WHERE id = ?`).get(exp.settlement_journal_id) as any;
        if (stlJrn && stlJrn.status !== 'REVERSED') {
          reverseJournal(
            db,
            exp.settlement_journal_id,
            `Koreksi pelunasan ${exp.expense_number}`,
            req.user!.id,
            req.user!.username,
            stlJrn.journal_date,
          );
        }
        if (payCoaLine) {
          newSettlementJournalId = createJournal(db, {
            journalDate: exp.paid_at || txDate,
            referenceType: 'AP_PAYMENT',
            referenceId: exp.id,
            referenceCode: exp.expense_number,
            description: `Koreksi pelunasan hutang ${exp.expense_number}${vendorName ? ` (${vendorName})` : ''}: ${desc}`,
            sourceChannel,
            sourceMeta,
            createdBy: req.user!.id,
            approvedBy: req.user!.id,
            prefix: 'PAY',
            lines: [
              { coaId: sourceCoaId, debit: amount, credit: 0, description: `Pelunasan hutang ${exp.expense_number}` },
              { coaId: payCoaLine.coa_id, debit: 0, credit: amount, description: `Pembayaran ${exp.expense_number}` },
            ],
          });
        }
      }

      if (exp.journal_id && oldJrnMeta?.status !== 'REVERSED') {
        reverseJournal(
          db,
          exp.journal_id,
          `Koreksi / Edit pengeluaran ${exp.expense_number}`,
          req.user!.id,
          req.user!.username,
          oldJrnMeta?.journal_date,
        );
      }

      const newJournalId = createJournal(db, {
        journalDate: txDate,
        referenceType: isFixedAsset ? 'ASSET_PURCHASE' : isUnpaidBill || hasSettlement ? 'VENDOR_BILL' : 'EXPENSE',
        referenceId: exp.id,
        referenceCode: exp.expense_number,
        description: `${isFixedAsset ? 'Pembelian Aset Tetap' : isUnpaidBill || hasSettlement ? 'Tagihan Vendor (Hutang)' : 'Pengeluaran'}: ${desc}${vendorName ? ` · ${vendorName}` : ''}`,
        sourceChannel,
        sourceMeta,
        createdBy: req.user!.id,
        approvedBy: req.user!.id,
        prefix: isUnpaidBill || hasSettlement ? 'AP' : 'EXP',
        lines: [
          { coaId: targetCoaId, debit: amount, credit: 0, description: desc },
          {
            coaId: sourceCoaId,
            debit: 0,
            credit: amount,
            description: isUnpaidBill || hasSettlement ? `Hutang tagihan ${exp.expense_number}` : `Pembayaran ${exp.expense_number}`,
          },
        ],
      });

      const nextProofFilename =
        typeof b.proof_filename === 'string' && b.proof_filename.trim() ? b.proof_filename.trim() : exp.proof_filename;
      const nextProofDataUrl =
        typeof b.proof_data_url === 'string' && b.proof_data_url.trim() ? b.proof_data_url : exp.proof_data_url;
      const nextPaidAt = isUnpaidBill ? '' : exp.paid_at || txDate;

      db.prepare(
        `UPDATE expenses SET
          category_id = ?,
          description = ?,
          amount = ?,
          transaction_date = ?,
          accounting_period = ?,
          source_coa_id = ?,
          target_coa_id = ?,
          is_fixed_asset = ?,
          payment_status = ?,
          due_date = ?,
          vendor_name = ?,
          paid_at = ?,
          proof_filename = ?,
          proof_data_url = ?,
          journal_id = ?,
          settlement_journal_id = ?
         WHERE id = ?`,
      ).run(
        cat.id,
        desc,
        amount,
        txDate,
        accPeriod,
        sourceCoaId,
        targetCoaId,
        isFixedAsset ? 1 : 0,
        paymentStatus,
        dueDate,
        vendorName,
        nextPaidAt,
        nextProofFilename,
        nextProofDataUrl,
        newJournalId,
        newSettlementJournalId,
        id,
      );

      if (isFixedAsset) {
        const usefulLife = Math.max(1, Number(b.useful_life_months || existingAsset?.useful_life_months || 36));
        const salvage = Math.max(0, Number(b.salvage_value ?? existingAsset?.salvage_value ?? 0));
        const monthlyDepr = roundMoney(Math.max(0, amount - salvage) / usefulLife);
        if (existingAsset) {
          db.prepare(
            `UPDATE fixed_assets SET
              name = ?, acquisition_date = ?, acquisition_cost = ?, useful_life_months = ?,
              salvage_value = ?, monthly_depreciation = ?, asset_coa_id = ?, status = 'AKTIF'
             WHERE id = ?`,
          ).run(
            String(b.asset_name || desc).trim(),
            txDate,
            amount,
            usefulLife,
            salvage,
            monthlyDepr,
            targetCoaId,
            existingAsset.id,
          );
        } else {
          const accumCoaId = getCoaByCode(db, '1290').id;
          const deprExpCoaId = getCoaByCode(db, '5108').id;
          const assetCode = `AST-${accPeriod.replace('-', '')}-${id}`;
          db.prepare(
            `INSERT INTO fixed_assets (
              asset_code, name, expense_id, acquisition_date, acquisition_cost, useful_life_months,
              salvage_value, monthly_depreciation, asset_coa_id, accum_depr_coa_id, expense_depr_coa_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            assetCode,
            String(b.asset_name || desc).trim(),
            id,
            txDate,
            amount,
            usefulLife,
            salvage,
            monthlyDepr,
            targetCoaId,
            accumCoaId,
            deprExpCoaId,
          );
        }
      } else if (existingAsset && Number(existingAsset.accumulated_depreciation || 0) <= 0) {
        db.prepare(`UPDATE fixed_assets SET status = 'DIHAPUSBUKUKAN' WHERE id = ?`).run(existingAsset.id);
      }

      const jRow = db.prepare(`SELECT journal_number FROM journals WHERE id = ?`).get(newJournalId) as
        | { journal_number?: string }
        | undefined;
      db.prepare(
        `UPDATE ai_entry_logs SET journal_id = ?, journal_number = ?, amount = ?, description = ? WHERE ref_number = ?`,
      ).run(newJournalId, String(jRow?.journal_number || ''), amount, desc, exp.expense_number);

      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'EDIT_EXPENSE',
        entityType: 'expenses',
        entityId: id,
        summary: `Mengedit pengeluaran ${exp.expense_number} menjadi Rp${amount.toLocaleString('id-ID')} (Jurnal #${newJournalId})`,
        beforeData,
        afterData: {
          category_id: cat.id,
          description: desc,
          vendor_name: vendorName,
          amount,
          transaction_date: txDate,
          accounting_period: accPeriod,
          source_coa_id: sourceCoaId,
          target_coa_id: targetCoaId,
          payment_status: paymentStatus,
          newJournalId,
        },
      });

      return { id, expense_number: exp.expense_number, journal_id: newJournalId, payment_status: paymentStatus };
    })();

    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal memperbarui pengeluaran.' });
  }
});

coreRouter.post('/expenses/:id/pay', requireAuth, requirePermission('manage_expenses'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const id = Number(req.params.id);
    const { pay_coa_id, paid_date, reference_code, notes } = req.body || {};
    if (!pay_coa_id) {
      res.status(400).json({ error: 'Pilih rekening Kas/Bank pembayar terlebih dahulu.' });
      return;
    }

    const result = db.transaction(() => {
      const exp = db.prepare(`SELECT * FROM expenses WHERE id = ?`).get(id) as any;
      if (!exp) throw new Error('Tagihan/pengeluaran tidak ditemukan.');
      if (exp.status === 'DIBATALKAN') throw new Error('Tagihan ini sudah dibatalkan.');
      if ((exp.payment_status || 'LUNAS') === 'LUNAS') throw new Error('Tagihan ini sudah berstatus Lunas.');

      const payCoa = db.prepare(`SELECT * FROM coa_accounts WHERE id = ? AND is_active = 1`).get(Number(pay_coa_id)) as any;
      if (!payCoa || !String(payCoa.code || '').startsWith('110')) {
        throw new Error('Rekening pembayar harus berupa akun Kas/Bank aktif (110x).');
      }

      const txDate = String(paid_date || getJakartaTodayYmd());
      const settlementJournalId = createJournal(db, {
        journalDate: txDate,
        referenceType: 'AP_PAYMENT',
        referenceId: exp.id,
        referenceCode: String(reference_code || exp.expense_number),
        description: `Pelunasan hutang ${exp.expense_number}${exp.vendor_name ? ` (${exp.vendor_name})` : ''}: ${exp.description}${notes ? ` — ${notes}` : ''}`,
        createdBy: req.user!.id,
        approvedBy: req.user!.id,
        prefix: 'PAY',
        lines: [
          { coaId: exp.source_coa_id, debit: exp.amount, credit: 0, description: `Pelunasan hutang ${exp.expense_number}` },
          { coaId: payCoa.id, debit: 0, credit: exp.amount, description: `Pembayaran via ${payCoa.name}` },
        ],
      });

      db.prepare(
        `UPDATE expenses SET payment_status = 'LUNAS', paid_at = ?, settlement_journal_id = ? WHERE id = ?`,
      ).run(txDate, settlementJournalId, id);

      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'PAY_VENDOR_BILL',
        entityType: 'expenses',
        entityId: id,
        summary: `Melunasi tagihan ${exp.expense_number} Rp${Number(exp.amount).toLocaleString('id-ID')} via ${payCoa.name} (Jurnal #${settlementJournalId})`,
      });
      return { settlement_journal_id: settlementJournalId };
    })();

    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal melunasi tagihan vendor.' });
  }
});

coreRouter.post('/expenses/:id/cancel', requireAuth, requirePermission('manage_expenses'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const id = Number(req.params.id);
    const reason = String(req.body?.reason || 'Pembatalan pengeluaran oleh admin');

    const revId = db.transaction(() => {
      const exp = db.prepare(`SELECT * FROM expenses WHERE id = ?`).get(id) as any;
      if (!exp) throw new Error('Pengeluaran tidak ditemukan.');
      if (exp.status === 'DIBATALKAN') throw new Error('Pengeluaran ini sudah dibatalkan.');

      if (exp.is_fixed_asset) {
        const asset = db.prepare(`SELECT * FROM fixed_assets WHERE expense_id = ?`).get(id) as any;
        if (asset) {
          if (Number(asset.accumulated_depreciation || 0) > 0) {
            throw new Error('Aset tetap ini sudah mengalami penyusutan; gunakan fitur Hapus Buku / Pelepasan Aset di tab Aset Tetap.');
          }
          db.prepare(`UPDATE fixed_assets SET status = 'DIHAPUSBUKUKAN' WHERE id = ?`).run(asset.id);
        }
      }

      if (exp.settlement_journal_id) {
        const stlJrn = db.prepare(`SELECT status FROM journals WHERE id = ?`).get(exp.settlement_journal_id) as any;
        if (stlJrn && stlJrn.status !== 'REVERSED') {
          reverseJournal(db, exp.settlement_journal_id, `Batal pelunasan ${exp.expense_number}: ${reason}`, req.user!.id, req.user!.username);
        }
      }

      let reversalJournalId: number | null = null;
      if (exp.journal_id) {
        reversalJournalId = reverseJournal(db, exp.journal_id, `${reason} (${exp.expense_number})`, req.user!.id, req.user!.username);
      }

      db.prepare(`UPDATE expenses SET status = 'DIBATALKAN' WHERE id = ?`).run(id);
      db.prepare(`UPDATE ai_entry_logs SET status = 'DIBATALKAN' WHERE ref_number = ?`).run(exp.expense_number);

      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'CANCEL_EXPENSE',
        entityType: 'expenses',
        entityId: id,
        summary: `Membatalkan pengeluaran ${exp.expense_number} (${reason})`,
      });
      return reversalJournalId;
    })();

    res.json({ ok: true, reversal_journal_id: revId });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal membatalkan pengeluaran.' });
  }
});

// ==================== TRANSFER ANTAR KAS / BANK ====================
coreRouter.get('/cash-transfers', requireAuth, (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT j.id, j.journal_number, j.journal_date, j.reference_code, j.description, j.total_debit as amount,
              j.status, j.created_at, u.full_name as created_by_name
       FROM journals j
       LEFT JOIN users u ON u.id = j.created_by
       WHERE j.reference_type = 'CASH_TRANSFER'
       ORDER BY j.journal_date DESC, j.id DESC
       LIMIT 200`,
    )
    .all() as any[];

  const lineStmt = db.prepare(
    `SELECT jl.debit, jl.credit, c.id as coa_id, c.code, c.name
     FROM journal_lines jl JOIN coa_accounts c ON c.id = jl.coa_id
     WHERE jl.journal_id = ?`,
  );

  res.json(
    rows.map((r) => {
      const lines = lineStmt.all(r.id) as any[];
      const toLine = lines.find((l) => l.debit > 0);
      const fromLine = lines.find((l) => l.credit > 0);
      return {
        ...r,
        from_account: fromLine ? `${fromLine.code} — ${fromLine.name}` : '-',
        to_account: toLine ? `${toLine.code} — ${toLine.name}` : '-',
      };
    }),
  );
});

coreRouter.post('/cash-transfers', requireAuth, requirePermission('manage_expenses'), (req: AuthenticatedRequest, res) => {
  try {
    const { from_coa_id, to_coa_id, amount, transfer_date, reference_code, notes, description } = req.body || {};
    const transferNotes = String(notes || description || '').trim();
    const transferAmount = roundMoney(Number(amount));
    if (!from_coa_id || !to_coa_id || transferAmount <= 0) {
      res.status(400).json({ error: 'Rekening asal, rekening tujuan, dan nominal transfer > 0 wajib diisi.' });
      return;
    }
    if (Number(from_coa_id) === Number(to_coa_id)) {
      res.status(400).json({ error: 'Rekening asal dan tujuan tidak boleh sama.' });
      return;
    }

    const db = getDb();
    const fromCoa = db.prepare(`SELECT * FROM coa_accounts WHERE id = ? AND is_active = 1`).get(Number(from_coa_id)) as any;
    const toCoa = db.prepare(`SELECT * FROM coa_accounts WHERE id = ? AND is_active = 1`).get(Number(to_coa_id)) as any;
    if (!fromCoa || !toCoa || !fromCoa.code.startsWith('110') || !toCoa.code.startsWith('110')) {
      res.status(400).json({ error: 'Transfer hanya dapat dilakukan antar akun Kas/Bank aktif (110x).' });
      return;
    }

    const txDate = String(transfer_date || getJakartaTodayYmd());
    const refNo = String(reference_code || `TRF-${Date.now().toString().slice(-6)}`);

    const result = db.transaction(() => {
      const journalId = createJournal(db, {
        journalDate: txDate,
        referenceType: 'CASH_TRANSFER',
        referenceCode: refNo,
        description: `Transfer kas/bank dari ${fromCoa.code} (${fromCoa.name}) ke ${toCoa.code} (${toCoa.name})${transferNotes ? ` — ${transferNotes}` : ''}`,
        createdBy: req.user!.id,
        approvedBy: req.user!.id,
        prefix: 'TRF',
        lines: [
          { coaId: toCoa.id, debit: transferAmount, credit: 0, description: `Terima dana ke ${toCoa.name}` },
          { coaId: fromCoa.id, debit: 0, credit: transferAmount, description: `Keluar dana dari ${fromCoa.name}` },
        ],
      });
      const j = db.prepare(`SELECT journal_number FROM journals WHERE id = ?`).get(journalId) as any;

      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'CASH_TRANSFER',
        entityType: 'journals',
        entityId: journalId,
        summary: `Transfer dana Rp${transferAmount.toLocaleString('id-ID')} dari ${fromCoa.name} ke ${toCoa.name} (${j.journal_number})`,
      });
      return { journal_id: journalId, journal_number: j.journal_number, amount: transferAmount };
    })();

    res.status(201).json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal mencatat transfer antar kas/bank.' });
  }
});

coreRouter.get('/fixed-assets', requireAuth, (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT fa.*, c.code as asset_coa_code, c.name as asset_coa_name
       FROM fixed_assets fa
       JOIN coa_accounts c ON c.id = fa.asset_coa_id
       ORDER BY fa.acquisition_date DESC, fa.id DESC`,
    )
    .all();
  res.json(rows);
});

coreRouter.post('/fixed-assets/opening', requireAuth, requirePermission('manage_expenses'), (req: AuthenticatedRequest, res) => {
  try {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    const cost = roundMoney(Number(b.acquisition_cost || 0));
    const accum = roundMoney(Math.max(0, Number(b.accumulated_depreciation || 0)));
    const salvage = roundMoney(Math.max(0, Number(b.salvage_value || 0)));
    const usefulLife = Math.max(1, Number(b.useful_life_months || 36));
    const acqDate = String(b.acquisition_date || getJakartaTodayYmd());

    if (!name || cost <= 0) {
      res.status(400).json({ error: 'Nama aset dan harga perolehan > 0 wajib diisi.' });
      return;
    }
    if (accum > cost) {
      res.status(400).json({ error: 'Akumulasi penyusutan awal tidak boleh melebihi harga perolehan.' });
      return;
    }

    const db = getDb();
    const assetCoaId = Number(b.asset_coa_id || getCoaByCode(db, '1201').id);
    const accumCoaId = getCoaByCode(db, '1290').id;
    const deprExpCoaId = getCoaByCode(db, '5108').id;
    const equityCoaId = Number(b.equity_coa_id || getCoaByCode(db, '3101').id);
    const netBook = roundMoney(cost - accum);
    const monthlyDepr = roundMoney(Math.max(0, cost - salvage) / usefulLife);
    const code = `AST-OB-${Date.now().toString().slice(-5)}`;

    const assetId = db.transaction(() => {
      const lines: Array<{ coaId: number; debit: number; credit: number; description: string }> = [
        { coaId: assetCoaId, debit: cost, credit: 0, description: `Saldo awal aset ${name}` },
      ];
      if (accum > 0) {
        lines.push({ coaId: accumCoaId, debit: 0, credit: accum, description: `Akumulasi penyusutan awal ${name}` });
      }
      if (netBook > 0) {
        lines.push({ coaId: equityCoaId, debit: 0, credit: netBook, description: `Modal/saldo awal aset ${name}` });
      }

      createJournal(db, {
        journalDate: acqDate,
        referenceType: 'ASSET_OPENING',
        referenceCode: code,
        description: `Pendaftaran aset tetap awal: ${name}`,
        createdBy: req.user!.id,
        approvedBy: req.user!.id,
        prefix: 'OB',
        lines,
      });

      const info = db
        .prepare(
          `INSERT INTO fixed_assets (
            asset_code, name, expense_id, acquisition_date, acquisition_cost, useful_life_months,
            salvage_value, monthly_depreciation, accumulated_depreciation, asset_coa_id, accum_depr_coa_id, expense_depr_coa_id
          ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(code, name, acqDate, cost, usefulLife, salvage, monthlyDepr, accum, assetCoaId, accumCoaId, deprExpCoaId);

      const id = Number(info.lastInsertRowid);
      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'CREATE_OPENING_ASSET',
        entityType: 'fixed_assets',
        entityId: id,
        summary: `Mendaftarkan aset tetap awal ${code} (${name}) senilai Rp${cost.toLocaleString('id-ID')} (nilai buku Rp${netBook.toLocaleString('id-ID')})`,
      });
      return id;
    })();

    res.status(201).json({ id: assetId, asset_code: code });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal mendaftarkan aset tetap awal.' });
  }
});

coreRouter.patch('/fixed-assets/:id', requireAuth, requirePermission('manage_expenses'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const id = Number(req.params.id);
    const asset = db.prepare(`SELECT * FROM fixed_assets WHERE id = ?`).get(id) as any;
    if (!asset) {
      res.status(404).json({ error: 'Aset tetap tidak ditemukan.' });
      return;
    }
    const name = String(req.body?.name ?? asset.name).trim() || asset.name;
    const usefulLife = Math.max(1, Number(req.body?.useful_life_months ?? asset.useful_life_months));
    const salvage = roundMoney(Math.max(0, Number(req.body?.salvage_value ?? asset.salvage_value)));
    const monthlyDepr = roundMoney(Math.max(0, Number(asset.acquisition_cost) - salvage) / usefulLife);

    db.prepare(
      `UPDATE fixed_assets SET name = ?, useful_life_months = ?, salvage_value = ?, monthly_depreciation = ? WHERE id = ?`,
    ).run(name, usefulLife, salvage, monthlyDepr, id);

    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'UPDATE_FIXED_ASSET',
      entityType: 'fixed_assets',
      entityId: id,
      summary: `Memperbarui aset ${asset.asset_code} (${name}, umur ${usefulLife} bln, residu Rp${salvage.toLocaleString('id-ID')})`,
    });
    res.json({ ok: true, monthly_depreciation: monthlyDepr });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal memperbarui aset tetap.' });
  }
});

coreRouter.post('/fixed-assets/:id/dispose', requireAuth, requirePermission('manage_expenses'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const id = Number(req.params.id);
    const saleAmount = roundMoney(Math.max(0, Number(req.body?.sale_amount || 0)));
    const cashCoaId = req.body?.cash_coa_id ? Number(req.body.cash_coa_id) : null;
    const disposalDate = String(req.body?.disposal_date || getJakartaTodayYmd());
    const reason = String(req.body?.reason || 'Pelepasan / penghapusbukuan aset').trim();

    if (saleAmount > 0 && !cashCoaId) {
      res.status(400).json({ error: 'Pilih rekening Kas/Bank penerima jika aset dijual.' });
      return;
    }

    const journalId = db.transaction(() => {
      const asset = db.prepare(`SELECT * FROM fixed_assets WHERE id = ?`).get(id) as any;
      if (!asset) throw new Error('Aset tetap tidak ditemukan.');
      if (asset.status === 'DIHAPUSBUKUKAN') throw new Error('Aset tetap ini sudah dihapusbukukan.');

      const cost = roundMoney(Number(asset.acquisition_cost || 0));
      const accum = roundMoney(Number(asset.accumulated_depreciation || 0));
      const netBook = roundMoney(cost - accum);
      const gainOrLoss = roundMoney(saleAmount - netBook);

      const lines: Array<{ coaId: number; debit: number; credit: number; description: string }> = [
        { coaId: asset.asset_coa_id, debit: 0, credit: cost, description: `Pelepasan aset ${asset.asset_code}` },
      ];
      if (accum > 0) {
        lines.push({
          coaId: asset.accum_depr_coa_id,
          debit: accum,
          credit: 0,
          description: `Hapus akumulasi penyusutan ${asset.asset_code}`,
        });
      }
      if (saleAmount > 0 && cashCoaId) {
        lines.push({
          coaId: cashCoaId,
          debit: saleAmount,
          credit: 0,
          description: `Hasil penjualan aset ${asset.asset_code}`,
        });
      }
      if (gainOrLoss > 0.01) {
        lines.push({
          coaId: getCoaByCode(db, '4109').id,
          debit: 0,
          credit: gainOrLoss,
          description: `Laba pelepasan aset ${asset.asset_code}`,
        });
      } else if (gainOrLoss < -0.01) {
        lines.push({
          coaId: getCoaByCode(db, '5109').id,
          debit: Math.abs(gainOrLoss),
          credit: 0,
          description: `Rugi penghapusbukuan/pelepasan aset ${asset.asset_code}`,
        });
      }

      const jId = createJournal(db, {
        journalDate: disposalDate,
        referenceType: 'ASSET_DISPOSAL',
        referenceId: asset.id,
        referenceCode: asset.asset_code,
        description: `${saleAmount > 0 ? 'Penjualan' : 'Penghapusbukuan'} aset ${asset.asset_code} (${asset.name}): ${reason}`,
        createdBy: req.user!.id,
        approvedBy: req.user!.id,
        prefix: 'DSP',
        lines,
      });

      db.prepare(`UPDATE fixed_assets SET status = 'DIHAPUSBUKUKAN' WHERE id = ?`).run(id);
      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'DISPOSE_FIXED_ASSET',
        entityType: 'fixed_assets',
        entityId: id,
        summary: `Menghapusbukukan aset ${asset.asset_code} (${asset.name}), jual Rp${saleAmount.toLocaleString('id-ID')}, nilai buku Rp${netBook.toLocaleString('id-ID')}`,
      });
      return jId;
    })();

    res.json({ ok: true, journal_id: journalId });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal melepas / menghapusbukukan aset.' });
  }
});

coreRouter.post('/fixed-assets/depreciate', requireAuth, requirePermission('manage_expenses'), (req: AuthenticatedRequest, res) => {
  try {
    const period = String(req.body?.period || getJakartaCurrentMonthYm());
    const db = getDb();
    let count = 0;

    db.transaction(() => {
      const assets = db
        .prepare(`SELECT * FROM fixed_assets WHERE status = 'AKTIF' AND last_depreciation_period != ?`)
        .all(period) as any[];
      for (const a of assets) {
        const remainingBook = roundMoney(a.acquisition_cost - a.salvage_value - a.accumulated_depreciation);
        if (remainingBook <= 0 || a.monthly_depreciation <= 0) continue;
        const deprAmount = roundMoney(Math.min(a.monthly_depreciation, remainingBook));

        createJournal(db, {
          journalDate: `${period}-28`,
          referenceType: 'DEPRECIATION',
          referenceId: a.id,
          referenceCode: a.asset_code,
          description: `Penyusutan bulanan aset ${a.asset_code} (${a.name}) periode ${period}`,
          createdBy: req.user!.id,
          approvedBy: req.user!.id,
          prefix: 'DEP',
          lines: [
            { coaId: a.expense_depr_coa_id, debit: deprAmount, credit: 0 },
            { coaId: a.accum_depr_coa_id, debit: 0, credit: deprAmount },
          ],
        });

        db.prepare(
          `UPDATE fixed_assets SET accumulated_depreciation = accumulated_depreciation + ?, last_depreciation_period = ? WHERE id = ?`,
        ).run(deprAmount, period, a.id);
        count++;
      }

      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'RUN_DEPRECIATION',
        entityType: 'fixed_assets',
        summary: `Menjalankan penyusutan aset tetap periode ${period} (${count} aset diproses)`,
      });
    })();

    res.json({ processed: count, period });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal memproses penyusutan.' });
  }
});

// ==================== JOURNALS (DOUBLE-ENTRY) ====================
coreRouter.get('/journals', requireAuth, (req, res) => {
  const db = getDb();
  const { startDate, endDate, status, referenceType, sourceChannel, search } = req.query as Record<string, string>;
  const clauses: string[] = [];
  const params: string[] = [];
  if (startDate) {
    clauses.push(`j.journal_date >= ?`);
    params.push(startDate);
  }
  if (endDate) {
    clauses.push(`j.journal_date <= ?`);
    params.push(endDate);
  }
  if (status && status !== 'ALL') {
    clauses.push(`j.status = ?`);
    params.push(status);
  }
  if (sourceChannel && sourceChannel !== 'ALL') {
    if (sourceChannel === 'SYSTEM') {
      clauses.push(`COALESCE(j.source_channel, '') = ''`);
    } else if (sourceChannel === 'AI_ALL') {
      clauses.push(`j.source_channel IN ('WEB_AI', 'TELEGRAM')`);
    } else {
      clauses.push(`j.source_channel = ?`);
      params.push(sourceChannel);
    }
  }
  if (referenceType && referenceType !== 'ALL') {
    if (referenceType === 'INVOICE') {
      clauses.push(`j.reference_type IN ('INVOICE_ISSUE', 'INVOICE_IMPORT')`);
    } else if (referenceType === 'EXPENSE_ALL') {
      clauses.push(`j.reference_type IN ('EXPENSE', 'VENDOR_BILL', 'AP_PAYMENT', 'ASSET_PURCHASE')`);
    } else if (referenceType === 'ASSET') {
      clauses.push(`j.reference_type IN ('ASSET_PURCHASE', 'ASSET_OPENING', 'ASSET_DISPOSAL', 'DEPRECIATION')`);
    } else {
      clauses.push(`j.reference_type = ?`);
      params.push(referenceType);
    }
  }
  if (search) {
    const q = `%${search.trim().toLowerCase()}%`;
    clauses.push(
      `(LOWER(j.journal_number) LIKE ? OR LOWER(j.description) LIKE ? OR LOWER(COALESCE(j.reference_code, '')) LIKE ? OR LOWER(COALESCE(j.source_channel, '')) LIKE ? OR LOWER(COALESCE(j.source_meta, '')) LIKE ?)`,
    );
    params.push(q, q, q, q, q);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const journals = db
    .prepare(
      `SELECT j.*, u.full_name as created_by_name
       FROM journals j
       LEFT JOIN users u ON u.id = j.created_by
       ${where}
       ORDER BY j.journal_date DESC, j.id DESC
       LIMIT 2000`,
    )
    .all(...params) as any[];

  const lineStmt = db.prepare(
    `SELECT jl.*, c.code as coa_code, c.name as coa_name
     FROM journal_lines jl
     JOIN coa_accounts c ON c.id = jl.coa_id
     WHERE jl.journal_id = ?
     ORDER BY jl.debit DESC, jl.id ASC`,
  );

  res.json(
    journals.map((j) => ({
      ...j,
      lines: lineStmt.all(j.id),
    })),
  );
});

coreRouter.post('/journals', requireAuth, requirePermission('create_manual_journal'), (req: AuthenticatedRequest, res) => {
  try {
    const { journal_date, description, reference_code, lines } = req.body || {};
    if (!description || !Array.isArray(lines) || lines.length < 2) {
      res.status(400).json({ error: 'Deskripsi dan minimal 2 baris debit/kredit wajib diisi.' });
      return;
    }
    const db = getDb();
    const journalId = db.transaction(() => {
      const id = createJournal(db, {
        journalDate: String(journal_date || getJakartaTodayYmd()),
        referenceType: 'MANUAL_JOURNAL',
        referenceCode: String(reference_code || ''),
        description: String(description).trim(),
        status: 'POSTED',
        createdBy: req.user!.id,
        approvedBy: req.user!.id,
        prefix: 'ADJ',
        lines: lines.map((l: any) => ({
          coaId: Number(l.coa_id),
          debit: Number(l.debit || 0),
          credit: Number(l.credit || 0),
          description: String(l.description || ''),
        })),
      });
      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'CREATE_MANUAL_JOURNAL',
        entityType: 'journals',
        entityId: id,
        summary: `Membuat jurnal manual #${id}: ${description}`,
      });
      return id;
    })();
    res.status(201).json({ id: journalId });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menyimpan jurnal manual.' });
  }
});

coreRouter.patch('/journals/:id', requireAuth, requirePermission('create_manual_journal'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const id = Number(req.params.id);
    const { journal_date, description, reference_code, lines } = req.body || {};
    if (!description || !Array.isArray(lines) || lines.length < 2) {
      res.status(400).json({ error: 'Deskripsi dan minimal 2 baris debit/kredit wajib diisi.' });
      return;
    }

    const result = db.transaction(() => {
      const existing = db.prepare(`SELECT * FROM journals WHERE id = ?`).get(id) as any;
      if (!existing) throw new Error('Jurnal tidak ditemukan.');
      if (existing.status !== 'POSTED') throw new Error(`Jurnal berstatus ${existing.status} tidak dapat diedit.`);
      if (existing.reference_type !== 'MANUAL_JOURNAL') {
        throw new Error(
          'Hanya jurnal manual (MANUAL_JOURNAL) yang dapat diedit di sini. Transaksi Pengeluaran, Pemasukan, atau Pembayaran Manual dapat diedit dari menunya masing-masing.',
        );
      }

      reverseJournal(
        db,
        id,
        `Koreksi / Edit jurnal manual ${existing.journal_number}`,
        req.user!.id,
        req.user!.username,
        existing.journal_date,
      );

      const newJournalId = createJournal(db, {
        journalDate: String(journal_date || existing.journal_date || getJakartaTodayYmd()),
        referenceType: 'MANUAL_JOURNAL',
        referenceCode: String(reference_code ?? existing.reference_code ?? ''),
        description: String(description).trim(),
        sourceChannel: existing.source_channel || '',
        sourceMeta: existing.source_meta || '',
        status: 'POSTED',
        createdBy: req.user!.id,
        approvedBy: req.user!.id,
        prefix: 'ADJ',
        lines: lines.map((l: any) => ({
          coaId: Number(l.coa_id),
          debit: Number(l.debit || 0),
          credit: Number(l.credit || 0),
          description: String(l.description || ''),
        })),
      });

      logAudit(db, {
        userId: req.user!.id,
        username: req.user!.username,
        action: 'EDIT_MANUAL_JOURNAL',
        entityType: 'journals',
        entityId: newJournalId,
        summary: `Mengedit jurnal manual ${existing.journal_number} -> Jurnal #${newJournalId}: ${String(description).trim()}`,
      });
      const newJrnRow = db.prepare(`SELECT journal_number FROM journals WHERE id = ?`).get(newJournalId) as
        | { journal_number?: string }
        | undefined;
      return { id: newJournalId, journal_number: newJrnRow?.journal_number || '' };
    })();

    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal memperbarui jurnal manual.' });
  }
});

coreRouter.post('/journals/:id/reverse', requireAuth, requirePermission('create_manual_journal'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const id = Number(req.params.id);
    const reason = String(req.body?.reason || 'Koreksi jurnal sesuai prosedur akuntansi');
    const revId = db.transaction(() => reverseJournal(db, id, reason, req.user!.id, req.user!.username))();
    res.json({ reversal_journal_id: revId });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal membalik jurnal.' });
  }
});

// ==================== PERIOD LOCKS (TUTUP BUKU BULANAN) ====================
coreRouter.get('/accounting/period-locks', requireAuth, (_req, res) => {
  const db = getDb();
  const rows = db.prepare(`SELECT * FROM period_locks ORDER BY period DESC`).all();
  res.json(rows);
});

coreRouter.get('/accounting/period-checklist', requireAuth, (req, res) => {
  const db = getDb();
  const period = String(req.query.period || getJakartaCurrentMonthYm()).trim();
  const pendingManual = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM manual_payments
         WHERE verification_status = 'MENUNGGU_VERIFIKASI' AND substr(payment_date, 1, 7) = ?`,
      )
      .get(period) as { c: number }
  ).c;
  const unreconciledTripay = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM tripay_transactions
         WHERE status = 'PAID' AND journal_id IS NULL
           AND substr(COALESCE(NULLIF(paid_time, ''), created_time), 1, 7) = ?`,
      )
      .get(period) as { c: number }
  ).c;
  const unpaidBills = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM expenses
         WHERE status = 'TERCATAT' AND COALESCE(payment_status, 'LUNAS') = 'BELUM_DIBAYAR'
           AND accounting_period = ?`,
      )
      .get(period) as { c: number }
  ).c;
  const undepreciatedAssets = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM fixed_assets
         WHERE status = 'AKTIF' AND substr(acquisition_date, 1, 7) <= ?
           AND (acquisition_cost - salvage_value - accumulated_depreciation) > 0.01
           AND last_depreciation_period != ?`,
      )
      .get(period, period) as { c: number }
  ).c;
  const isLocked = Boolean(db.prepare(`SELECT period FROM period_locks WHERE period = ?`).get(period));

  res.json({
    period,
    isLocked,
    pendingManual,
    unreconciledTripay,
    unpaidBills,
    undepreciatedAssets,
    readyToClose: pendingManual === 0 && unreconciledTripay === 0 && undepreciatedAssets === 0,
  });
});

coreRouter.post('/accounting/period-locks', requireAuth, requirePermission('create_manual_journal'), (req: AuthenticatedRequest, res) => {
  try {
    const period = String(req.body?.period || '').trim();
    const notes = String(req.body?.notes || '').trim();
    if (!/^\d{4}-\d{2}$/.test(period)) {
      res.status(400).json({ error: 'Format periode tutup buku wajib YYYY-MM.' });
      return;
    }
    const db = getDb();
    db.prepare(
      `INSERT OR REPLACE INTO period_locks (period, locked_by, locked_by_name, notes, locked_at)
       VALUES (?, ?, ?, ?, datetime('now'))`,
    ).run(period, req.user!.id, req.user!.full_name, notes);

    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'LOCK_ACCOUNTING_PERIOD',
      entityType: 'period_locks',
      entityId: period,
      summary: `Mengunci periode akuntansi (tutup buku) ${period}${notes ? ` (${notes})` : ''}`,
    });
    res.status(201).json({ ok: true, period });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal mengunci periode.' });
  }
});

coreRouter.delete('/accounting/period-locks/:period', requireAuth, requirePermission('create_manual_journal'), (req: AuthenticatedRequest, res) => {
  const period = String(req.params.period || '').trim();
  const db = getDb();
  const info = db.prepare(`DELETE FROM period_locks WHERE period = ?`).run(period);
  if (info.changes > 0) {
    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'UNLOCK_ACCOUNTING_PERIOD',
      entityType: 'period_locks',
      entityId: period,
      summary: `Membuka kembali kunci periode akuntansi ${period}`,
    });
  }
  res.json({ ok: true });
});

// ==================== YEAR-END CLOSING (TUTUP TAHUN BUKU) ====================
coreRouter.get('/accounting/year-close/preview', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const year = String(req.query.year || getJakartaTodayYmd().slice(0, 4)).trim();
    res.json(previewYearEndClosing(db, year));
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menghitung pratinjau tutup tahun.' });
  }
});

coreRouter.post('/accounting/year-close', requireAuth, requirePermission('create_manual_journal'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const year = String(req.body?.year || '').trim();
    const result = db.transaction(() =>
      executeYearEndClosing(db, year, req.user!.id, req.user!.username),
    )();
    res.status(201).json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menjalankan tutup tahun buku.' });
  }
});

// ==================== AUDIT LOGS, BACKUPS & QA ====================
coreRouter.get('/audit-logs', requireAuth, requirePermission('view_audit_logs'), (req, res) => {
  const db = getDb();
  const { search, username, action, entityType, startDate, endDate } = req.query as Record<string, string>;
  const clauses: string[] = [];
  const params: string[] = [];

  if (search && search.trim()) {
    const q = `%${search.trim().toLowerCase()}%`;
    clauses.push(`(LOWER(summary) LIKE ? OR LOWER(action) LIKE ? OR LOWER(username) LIKE ? OR LOWER(entity_type) LIKE ?)`);
    params.push(q, q, q, q);
  }
  if (username && username !== 'ALL') {
    clauses.push(`username = ?`);
    params.push(username);
  }
  if (action && action !== 'ALL') {
    clauses.push(`action = ?`);
    params.push(action);
  }
  if (entityType && entityType !== 'ALL') {
    clauses.push(`entity_type = ?`);
    params.push(entityType);
  }
  if (startDate) {
    clauses.push(`substr(created_at, 1, 10) >= ?`);
    params.push(startDate);
  }
  if (endDate) {
    clauses.push(`substr(created_at, 1, 10) <= ?`);
    params.push(endDate);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(`SELECT * FROM audit_logs ${where} ORDER BY id DESC LIMIT 3000`)
    .all(...params);
  res.json(rows);
});

coreRouter.get('/backups', requireAuth, requirePermission('manage_backups'), (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT b.*, u.full_name as created_by_name
       FROM backups b LEFT JOIN users u ON u.id = b.created_by
       ORDER BY b.id DESC LIMIT 100`,
    )
    .all();
  res.json(rows);
});

coreRouter.post('/backups', requireAuth, requirePermission('manage_backups'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const backup = createDatabaseBackup('MANUAL', req.user!.id);
    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'CREATE_BACKUP',
      entityType: 'backups',
      entityId: backup.id,
      summary: `Membuat cadangan database manual (${backup.filename})`,
    });
    res.status(201).json(backup);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Gagal membuat backup database.' });
  }
});

coreRouter.post('/backups/restore', requireAuth, requirePermission('manage_backups'), (req: AuthenticatedRequest, res) => {
  try {
    const { filename, fileBase64, uploadName } = req.body || {};
    let buffer: Buffer;
    let sourceLabel = '';

    if (filename) {
      const filePath = getBackupFilePath(String(filename));
      if (!filePath) {
        res.status(404).json({ error: 'File backup tidak ditemukan.' });
        return;
      }
      buffer = fs.readFileSync(filePath);
      sourceLabel = String(filename);
    } else if (fileBase64) {
      const clean = String(fileBase64).replace(/^data:[^;]+;base64,/, '');
      buffer = Buffer.from(clean, 'base64');
      if (buffer.length > 20 * 1024 * 1024) {
        res.status(400).json({ error: 'Ukuran file backup maksimal 20 MB.' });
        return;
      }
      sourceLabel = String(uploadName || 'upload-backup.db');
    } else {
      res.status(400).json({ error: 'Pilih snapshot backup atau unggah file .db untuk dipulihkan.' });
      return;
    }

    const { db: reopened, safetyBackup } = restoreDatabaseFromBuffer(buffer, req.user!.id);
    logAudit(reopened, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'RESTORE_BACKUP',
      entityType: 'backups',
      summary: `Memulihkan database dari backup "${sourceLabel}" (cadangan pengaman: ${safetyBackup})`,
    });
    res.json({
      ok: true,
      safetyBackup,
      message: `Database berhasil dipulihkan dari "${sourceLabel}". Backup pengaman otomatis tersimpan sebagai ${safetyBackup}.`,
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal memulihkan database dari backup.' });
  }
});

coreRouter.get('/backups/download/:filename', requireAuth, requirePermission('manage_backups'), (req, res) => {
  const filePath = getBackupFilePath(String(req.params.filename));
  if (!filePath) {
    res.status(404).json({ error: 'File backup tidak ditemukan.' });
    return;
  }
  res.download(filePath);
});

coreRouter.delete('/backups/:filename', requireAuth, requirePermission('manage_backups'), (req: AuthenticatedRequest, res) => {
  try {
    const filename = String(req.params.filename);
    const filePath = getBackupFilePath(filename);
    const db = getDb();
    const existing = db.prepare(`SELECT id FROM backups WHERE filename = ?`).get(filename) as { id: number } | undefined;
    if (!existing && !filePath) {
      res.status(404).json({ error: 'Snapshot backup tidak ditemukan.' });
      return;
    }
    if (filePath && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    if (existing) {
      db.prepare(`DELETE FROM backups WHERE id = ?`).run(existing.id);
    }
    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'DELETE_BACKUP',
      entityType: 'backups',
      entityId: existing?.id || filename,
      summary: `Menghapus snapshot backup (${filename})`,
    });
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menghapus snapshot backup.' });
  }
});

// ==================== AUTOMATION & SETTINGS BACKUP / RESTORE ====================
coreRouter.post('/backups/prune', requireAuth, requirePermission('manage_backups'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const resPrune = pruneExpiredAutoBackups();
    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'PRUNE_AUTO_BACKUPS',
      entityType: 'backups',
      summary: `Pembersihan backup AUTO (> ${resPrune.retentionDays} hari, jaga min ${resPrune.keepMinCount}): ${resPrune.deletedCount} snapshot dihapus`,
    });
    res.json({ ok: true, ...resPrune });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal membersihkan backup otomatis lama.' });
  }
});

coreRouter.post('/backups/run-auto-now', requireAuth, requirePermission('manage_backups'), (req: AuthenticatedRequest, res) => {
  try {
    const result = runAutoBackupNow(req.user!.id, req.user!.username);
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Gagal menjalankan backup otomatis.' });
  }
});

coreRouter.get('/automation/settings', requireAuth, requirePermission('manage_backups'), (_req, res) => {
  try {
    res.json(getAutomationOverview());
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Gagal membaca konfigurasi otomatisasi.' });
  }
});

coreRouter.put('/automation/settings', requireAuth, requirePermission('manage_backups'), (req: AuthenticatedRequest, res) => {
  try {
    const result = updateAutomationSettings(req.body || {}, req.user!.id, req.user!.username);
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal memperbarui pengaturan otomatisasi.' });
  }
});

coreRouter.post('/automation/run-overdue-sync', requireAuth, requirePermission('manage_backups'), (req: AuthenticatedRequest, res) => {
  try {
    const result = runOverdueSyncCycleIfDue(true, req.user!.id, req.user!.username);
    res.json({ ok: true, updatedCount: result.updatedCount });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menjalankan sinkronisasi tagihan terlambat.' });
  }
});

coreRouter.get('/automation/telegram-backup-chats', requireAuth, requirePermission('manage_backups'), (_req, res) => {
  try {
    res.json(getDetectedTelegramChatsForBackup());
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Gagal membaca daftar chat Telegram terdeteksi.' });
  }
});

coreRouter.post('/automation/send-telegram-backup', requireAuth, requirePermission('manage_backups'), async (req: AuthenticatedRequest, res) => {
  try {
    const result = await sendBackupNowToTelegram(req.user!.id, req.user!.username, {
      chatId: req.body?.chatId,
      topicId: req.body?.topicId,
    });
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal mengirim backup database ke Telegram.' });
  }
});

coreRouter.get('/settings/backup-export', requireAuth, requirePermission('manage_backups'), (req: AuthenticatedRequest, res) => {
  try {
    const db = getDb();
    const bundle = buildSettingsBackupBundle(req.user!.username);
    logAudit(db, {
      userId: req.user!.id,
      username: req.user!.username,
      action: 'EXPORT_SETTINGS_BACKUP',
      entityType: 'app_settings',
      summary: 'Mengunduh backup konfigurasi tampilan & otomatisasi (.json tanpa kunci rahasia)',
    });
    res.json(bundle);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Gagal mengekspor cadangan pengaturan.' });
  }
});

coreRouter.post('/settings/backup-restore', requireAuth, requirePermission('manage_backups'), (req: AuthenticatedRequest, res) => {
  try {
    const { bundle, restoreAppearance, restoreAutomation, restoreCutoff, sourceLabel } = req.body || {};
    const result = restoreSettingsBackupBundle(
      bundle,
      { restoreAppearance, restoreAutomation, restoreCutoff, sourceLabel },
      req.user!.id,
      req.user!.username,
    );
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal memulihkan cadangan pengaturan.' });
  }
});

coreRouter.get('/settings/snapshots', requireAuth, requirePermission('manage_backups'), (_req, res) => {
  try {
    res.json(listSettingsSnapshots());
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Gagal membaca daftar checkpoint pengaturan.' });
  }
});

coreRouter.post('/settings/snapshots', requireAuth, requirePermission('manage_backups'), (req: AuthenticatedRequest, res) => {
  try {
    const label = String(req.body?.label || '').trim() || `Checkpoint ${getJakartaTodayYmd()}`;
    const created = createSettingsSnapshot(label, 'MANUAL', req.user!.id, req.user!.username);
    res.status(201).json({
      id: created.id,
      label: created.label,
      snapshot_type: created.snapshot_type,
      created_at: created.created_at,
      created_by: created.created_by,
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal membuat checkpoint pengaturan.' });
  }
});

coreRouter.post('/settings/snapshots/:id/restore', requireAuth, requirePermission('manage_backups'), (req: AuthenticatedRequest, res) => {
  try {
    const result = restoreSettingsSnapshotById(String(req.params.id), req.user!.id, req.user!.username);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal memulihkan checkpoint pengaturan.' });
  }
});

coreRouter.delete('/settings/snapshots/:id', requireAuth, requirePermission('manage_backups'), (req: AuthenticatedRequest, res) => {
  try {
    deleteSettingsSnapshot(String(req.params.id), req.user!.id, req.user!.username);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Gagal menghapus checkpoint pengaturan.' });
  }
});

coreRouter.get('/qa/latest', requireAuth, (req: AuthenticatedRequest, res) => {
  if (req.user!.role !== 'SUPERADMIN') {
    res.status(403).json({ error: 'Akses ditolak. Fitur pengujian sistem khusus Superadmin.' });
    return;
  }
  const db = getDb();
  const row = db.prepare(`SELECT value_plain FROM app_settings WHERE key = 'qa_last_run'`).get() as
    | { value_plain: string }
    | undefined;
  if (!row?.value_plain) {
    res.json(null);
    return;
  }
  try {
    res.json(JSON.parse(row.value_plain));
  } catch {
    res.json(null);
  }
});

coreRouter.post('/qa/run', requireAuth, (req: AuthenticatedRequest, res) => {
  if (req.user!.role !== 'SUPERADMIN') {
    res.status(403).json({ error: 'Akses ditolak. Fitur pengujian sistem khusus Superadmin.' });
    return;
  }
  const suite = runMandatoryAccountingQaSuite();
  const payload = {
    ...suite,
    ranAt: new Date().toISOString(),
    ranBy: req.user!.username,
  };
  const db = getDb();
  db.prepare(
    `INSERT OR REPLACE INTO app_settings (key, value_plain, is_secret, updated_by, updated_at)
     VALUES ('qa_last_run', ?, 0, ?, datetime('now'))`,
  ).run(JSON.stringify(payload), req.user!.id);
  logAudit(db, {
    userId: req.user!.id,
    username: req.user!.username,
    action: 'RUN_QA_SUITE',
    entityType: 'system',
    summary: `Menjalankan pengujian sistem terisolasi (${suite.passedCount}/${suite.total} lulus)`,
  });
  res.json(payload);
});
