import type { NextFunction, Request, Response } from 'express';
import type Database from 'better-sqlite3';
import { getDb } from './db.ts';
import { generateSessionToken, hashPassword, verifyPassword } from './security.ts';

export type UserRole = 'SUPERADMIN' | 'OWNER' | 'ADMIN_KEUANGAN' | 'KASIR';

export const ROLE_LEVELS: Record<UserRole, number> = {
  KASIR: 1,
  ADMIN_KEUANGAN: 2,
  OWNER: 3,
  SUPERADMIN: 4,
};

export function getRoleLevel(role: UserRole | string): number {
  return ROLE_LEVELS[role as UserRole] ?? 0;
}

export function canManageUserRole(actorRole: UserRole | string, targetRole: UserRole | string): boolean {
  return getRoleLevel(actorRole) > getRoleLevel(targetRole);
}

export interface RolePermissions {
  view_dashboard: boolean;
  view_reports: boolean;
  view_ai: boolean;
  run_ai: boolean;
  manage_ai_config: boolean;
  manage_tripay: boolean;
  manage_customers: boolean;
  manage_invoices: boolean;
  reconcile_payments: boolean;
  record_manual_cash: boolean;
  record_manual_bank: boolean;
  verify_manual_payments: boolean;
  manage_expenses: boolean;
  manage_coa: boolean;
  create_manual_journal: boolean;
  manage_payment_methods: boolean;
  manage_users: boolean;
  view_audit_logs: boolean;
  manage_backups: boolean;
  manage_appearance: boolean;
}

export const DEFAULT_ROLE_PERMISSIONS: Record<UserRole, RolePermissions> = {
  SUPERADMIN: {
    view_dashboard: true,
    view_reports: true,
    view_ai: true,
    run_ai: true,
    manage_ai_config: true,
    manage_tripay: true,
    manage_customers: true,
    manage_invoices: true,
    reconcile_payments: true,
    record_manual_cash: true,
    record_manual_bank: true,
    verify_manual_payments: true,
    manage_expenses: true,
    manage_coa: true,
    create_manual_journal: true,
    manage_payment_methods: true,
    manage_users: true,
    view_audit_logs: true,
    manage_backups: true,
    manage_appearance: true,
  },
  OWNER: {
    view_dashboard: true,
    view_reports: true,
    view_ai: true,
    run_ai: true,
    manage_ai_config: false,
    manage_tripay: false,
    manage_customers: false,
    manage_invoices: false,
    reconcile_payments: false,
    record_manual_cash: false,
    record_manual_bank: false,
    verify_manual_payments: false,
    manage_expenses: false,
    manage_coa: false,
    create_manual_journal: false,
    manage_payment_methods: false,
    manage_users: false,
    view_audit_logs: true,
    manage_backups: false,
    manage_appearance: true,
  },
  ADMIN_KEUANGAN: {
    view_dashboard: true,
    view_reports: true,
    view_ai: true,
    run_ai: true,
    manage_ai_config: false,
    manage_tripay: false,
    manage_customers: true,
    manage_invoices: true,
    reconcile_payments: true,
    record_manual_cash: true,
    record_manual_bank: true,
    verify_manual_payments: true,
    manage_expenses: true,
    manage_coa: false,
    create_manual_journal: true,
    manage_payment_methods: false,
    manage_users: false,
    view_audit_logs: true,
    manage_backups: false,
    manage_appearance: false,
  },
  KASIR: {
    view_dashboard: true,
    view_reports: false,
    view_ai: false,
    run_ai: false,
    manage_ai_config: false,
    manage_tripay: false,
    manage_customers: false,
    manage_invoices: false,
    reconcile_payments: false,
    record_manual_cash: true,
    record_manual_bank: false,
    verify_manual_payments: false,
    manage_expenses: false,
    manage_coa: false,
    create_manual_journal: false,
    manage_payment_methods: false,
    manage_users: false,
    view_audit_logs: false,
    manage_backups: false,
    manage_appearance: false,
  },
};

export interface AuthUser {
  id: number;
  username: string;
  email: string;
  full_name: string;
  role: UserRole;
  permissions: RolePermissions;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  sessionToken?: string;
}

export function resolvePermissions(role: UserRole, permissionsJson: string | null): RolePermissions {
  const base = { ...DEFAULT_ROLE_PERMISSIONS[role] };
  if (!permissionsJson) return base;
  try {
    const parsed = JSON.parse(permissionsJson);
    if (parsed && typeof parsed === 'object') {
      for (const key of Object.keys(base) as Array<keyof RolePermissions>) {
        if (typeof parsed[key] === 'boolean') {
          base[key] = parsed[key];
        }
      }
    }
  } catch {
    // ignore malformed override
  }
  return base;
}

export function logAudit(
  db: Database.Database,
  params: {
    userId?: number | null;
    username?: string;
    action: string;
    entityType: string;
    entityId?: string | number;
    summary: string;
    beforeData?: unknown;
    afterData?: unknown;
    ipAddress?: string;
  },
) {
  db.prepare(
    `INSERT INTO audit_logs (user_id, username, action, entity_type, entity_id, summary, before_json, after_json, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    params.userId ?? null,
    params.username ?? 'SYSTEM',
    params.action,
    params.entityType,
    params.entityId !== undefined ? String(params.entityId) : '',
    params.summary,
    params.beforeData !== undefined ? JSON.stringify(params.beforeData) : '',
    params.afterData !== undefined ? JSON.stringify(params.afterData) : '',
    params.ipAddress ?? '',
  );
}

export function hasSuperadmin(): boolean {
  const db = getDb();
  const row = db
    .prepare(`SELECT COUNT(*) as c FROM users WHERE role = 'SUPERADMIN' AND is_active = 1`)
    .get() as { c: number };
  return row.c > 0;
}

export function bootstrapSuperadmin(input: {
  username: string;
  email: string;
  full_name: string;
  password: string;
  ipAddress?: string;
}) {
  const db = getDb();
  return db.transaction(() => {
    const existing = db
      .prepare(`SELECT COUNT(*) as c FROM users WHERE role = 'SUPERADMIN'`)
      .get() as { c: number };
    if (existing.c > 0) {
      throw new Error('Akun Superadmin sudah terdaftar. Silakan login.');
    }
    const passwordHash = hashPassword(input.password);
    const info = db
      .prepare(
        `INSERT INTO users (username, email, full_name, password_hash, role, permissions_json, is_active)
         VALUES (?, ?, ?, ?, 'SUPERADMIN', '{}', 1)`,
      )
      .run(input.username.trim(), input.email.trim().toLowerCase(), input.full_name.trim(), passwordHash);
    const userId = Number(info.lastInsertRowid);
    logAudit(db, {
      userId,
      username: input.username.trim(),
      action: 'BOOTSTRAP_SUPERADMIN',
      entityType: 'users',
      entityId: userId,
      summary: `Inisialisasi akun Superadmin pertama (${input.username.trim()})`,
      ipAddress: input.ipAddress,
    });
    return userId;
  })();
}

export function authenticateUser(identifier: string, password: string, ipAddress = '', userAgent = '') {
  const db = getDb();
  const user = db
    .prepare(
      `SELECT id, username, email, full_name, password_hash, role, permissions_json, is_active
       FROM users WHERE (LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?)) LIMIT 1`,
    )
    .get(identifier.trim(), identifier.trim()) as
    | {
        id: number;
        username: string;
        email: string;
        full_name: string;
        password_hash: string;
        role: UserRole;
        permissions_json: string;
        is_active: number;
      }
    | undefined;

  if (!user || !user.is_active) {
    return null;
  }
  if (!verifyPassword(password, user.password_hash)) {
    return null;
  }

  const token = generateSessionToken();
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  db.prepare(`DELETE FROM sessions WHERE expires_at < ?`).run(nowIso);
  db.prepare(
    `INSERT INTO sessions (token, user_id, expires_at, last_activity_at, ip_address, user_agent) VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(token, user.id, expiresAt, nowIso, ipAddress, userAgent);
  db.prepare(`UPDATE users SET last_login_at = datetime('now') WHERE id = ?`).run(user.id);

  logAudit(db, {
    userId: user.id,
    username: user.username,
    action: 'LOGIN',
    entityType: 'sessions',
    entityId: user.id,
    summary: `Pengguna ${user.username} (${user.role}) masuk ke sistem`,
    ipAddress,
  });

  return {
    token,
    expiresAt,
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      full_name: user.full_name,
      role: user.role,
      permissions: resolvePermissions(user.role, user.permissions_json),
    },
  };
}

const SESSION_COOKIE_NAME = 'perwira_session';

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

export function setSessionCookie(req: Request, res: Response, token: string) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'Max-Age=86400',
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function getAutoLogoutMinutes(db = getDb()): number {
  try {
    const row = db.prepare(`SELECT value_plain FROM app_settings WHERE key = 'appearance_config'`).get() as
      | { value_plain: string }
      | undefined;
    if (!row?.value_plain) return 30;
    const parsed = JSON.parse(row.value_plain);
    const raw = parsed?.feature_prefs?.auto_logout_minutes;
    if (raw === undefined || raw === null || raw === '') return 30;
    const num = Number(raw);
    if (!Number.isFinite(num)) return 30;
    if (num <= 0) return 0;
    return Math.min(1440, Math.max(1, Math.round(num)));
  } catch {
    return 30;
  }
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME] || '';
  const token = bearerToken || cookieToken;

  if (!token) {
    res.status(401).json({ error: 'Sesi tidak ditemukan. Silakan login terlebih dahulu.' });
    return;
  }

  // CSRF guard when authenticating solely via cookie on mutating routes
  if (!bearerToken && cookieToken && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
    const customHdr = req.headers['x-requested-with'];
    const origin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || '';
    let originMatches = false;
    if (origin && host) {
      try {
        originMatches = new URL(origin).host === host;
      } catch {
        originMatches = false;
      }
    }
    if (customHdr !== 'PerwiraLedger' && !originMatches) {
      res.status(403).json({ error: 'Permintaan lintas origin ditolak.' });
      return;
    }
  }

  const db = getDb();
  const row = db
    .prepare(
      `SELECT s.token, s.expires_at, s.last_activity_at, u.id, u.username, u.email, u.full_name, u.role, u.permissions_json, u.is_active
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ? LIMIT 1`,
    )
    .get(token) as
    | {
        token: string;
        expires_at: string;
        last_activity_at: string | null;
        id: number;
        username: string;
        email: string;
        full_name: string;
        role: UserRole;
        permissions_json: string;
        is_active: number;
      }
    | undefined;

  const nowMs = Date.now();
  if (!row || !row.is_active || new Date(row.expires_at).getTime() < nowMs) {
    if (row) {
      db.prepare(`DELETE FROM sessions WHERE token = ?`).run(token);
      clearSessionCookie(req, res);
    }
    res.status(401).json({ error: 'Sesi telah berakhir atau tidak valid. Silakan login ulang.' });
    return;
  }

  const idleMinutes = getAutoLogoutMinutes(db);
  const lastActivityMs = row.last_activity_at ? new Date(row.last_activity_at).getTime() : 0;
  if (idleMinutes > 0 && lastActivityMs > 0 && nowMs - lastActivityMs > idleMinutes * 60 * 1000) {
    db.prepare(`DELETE FROM sessions WHERE token = ?`).run(token);
    clearSessionCookie(req, res);
    logAudit(db, {
      userId: row.id,
      username: row.username,
      action: 'AUTO_LOGOUT',
      entityType: 'sessions',
      entityId: row.id,
      summary: `Sesi ${row.username} berakhir otomatis (tidak aktif > ${idleMinutes} menit)`,
      ipAddress: req.ip,
    });
    res.status(401).json({
      error: `Sesi berakhir otomatis karena tidak ada aktivitas selama ${idleMinutes} menit. Silakan login kembali.`,
      code: 'SESSION_IDLE_TIMEOUT',
    });
    return;
  }

  if (!lastActivityMs || nowMs - lastActivityMs >= 30_000) {
    db.prepare(`UPDATE sessions SET last_activity_at = ? WHERE token = ?`).run(new Date(nowMs).toISOString(), token);
  }

  req.user = {
    id: row.id,
    username: row.username,
    email: row.email,
    full_name: row.full_name,
    role: row.role,
    permissions: resolvePermissions(row.role, row.permissions_json),
  };
  req.sessionToken = token;
  next();
}

export function requirePermission(permission: keyof RolePermissions) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: 'Autentikasi diperlukan.' });
      return;
    }
    if (req.user.role === 'SUPERADMIN' || req.user.permissions[permission]) {
      next();
      return;
    }
    res.status(403).json({ error: `Akses ditolak. Memerlukan izin: ${permission}` });
  };
}
