import { execFile } from 'child_process';
import http from 'http';
import https from 'https';
import { getDb } from '../db.ts';
import { decryptSecret, encryptSecret } from '../security.ts';
import {
  probeHiosoEponOnus,
  probeOltDevice,
  probeVsolEponOnus,
  type LiveOltOnu,
  type LiveOltStatus,
  type LivePonPortSummary,
  type OltProbeTarget,
} from './oltProbe.ts';

export type { LiveOltStatus };

export interface OltTargetConfig extends OltProbeTarget {}

export interface NetworkMonitorConfig {
  enabled: boolean;
  pollIntervalSeconds: number;
  wgInterface: string;
  rb4011: {
    host: string;
    port: number;
    useHttps: boolean;
    allowSelfSigned: boolean;
    username: string;
    isp1Iface: string;
    isp1Label: string;
    isp1CapacityMbps: number;
    isp1CheckHost: string;
    isp2Iface: string;
    isp2Label: string;
    isp2CapacityMbps: number;
    isp2CheckHost: string;
    toCcrIface: string;
  };
  ccr2004: {
    host: string;
    port: number;
    useHttps: boolean;
    allowSelfSigned: boolean;
    username: string;
    uplinkIface: string;
    cdataIface: string;
    distriIface: string;
    isolirProfileKeyword: string;
  };
  olts: OltTargetConfig[];
  alerts: {
    telegramEnabled: boolean;
    ispLossPercentThreshold: number;
    ispLossDelaySeconds: number;
    ispReminderMinutes: number;
    offlineDelayMinutes: number;
    massOutageThreshold: number;
    flapCooldownMinutes: number;
    quietHoursEnabled: boolean;
    quietHoursStart: string;
    quietHoursEnd: string;
    notifyIspLoss: boolean;
    notifyRouterDown: boolean;
    notifyPppoeOffline: boolean;
    notifyMassOutage: boolean;
    notifyRecovery: boolean;
    dailyDigestEnabled: boolean;
    dailyDigestTime: string;
    ignoredPppoeKeywords: string;
  };
}

export interface LiveIspSnapshot {
  id: 'isp1-ion' | 'isp2-bb';
  name: string;
  iface: string;
  checkHosts: string;
  capacityMbps: number;
  rxMbps: number;
  txMbps: number;
  latencyMs: number;
  packetLossPct: number;
  status: 'normal' | 'loss' | 'down';
  rxHistory: number[];
}

export interface LiveRouterStatus {
  id: 'rb4011' | 'ccr2004';
  name: string;
  host: string;
  reachable: boolean;
  cpuPct: number;
  memoryPct: number;
  uptime: string;
  error: string;
  latencyMs: number;
}

export interface LivePppoeSession {
  username: string;
  ipAddress: string;
  macAddress: string;
  profile: string;
  uptime: string;
  status: 'online' | 'offline' | 'isolir';
  comment: string;
}

export interface LiveWgStatus {
  available: boolean;
  interfaceName: string;
  handshakeSecondsAgo: number;
  rxBytes: number;
  txBytes: number;
  rxLabel: string;
  txLabel: string;
  peerCount: number;
  status: 'terhubung' | 'gangguan' | 'tidak-tersedia';
  error: string;
}

export interface LiveNetworkSnapshot {
  updatedAt: string;
  lastError: string;
  ispUplinks: LiveIspSnapshot[];
  rbToCcrDownMbps: number;
  rbToCcrUpMbps: number;
  ccrUsedDownMbps: number;
  ccrUsedUpMbps: number;
  ccrByLink: Array<{ label: string; iface: string; downMbps: number; upMbps: number }>;
  routers: {
    rb4011: LiveRouterStatus;
    ccr2004: LiveRouterStatus;
  };
  olts: LiveOltStatus[];
  wgTunnel: LiveWgStatus;
  pppoe: {
    totalConfigured: number;
    online: number;
    offline: number;
    isolir: number;
    sessions: LivePppoeSession[];
  };
}

const DEFAULT_CONFIG: NetworkMonitorConfig = {
  enabled: false,
  pollIntervalSeconds: 10,
  wgInterface: 'wg0',
  rb4011: {
    host: process.env.RB4011_HOST || '10.10.10.2',
    port: 80,
    useHttps: false,
    allowSelfSigned: true,
    username: 'api-monitor',
    isp1Iface: 'sfp-sfpplus1',
    isp1Label: 'ISP 1 — ION',
    isp1CapacityMbps: 300,
    isp1CheckHost: '1.1.1.1',
    isp2Iface: 'ether1-INTERNET',
    isp2Label: 'ISP 2 — Broadband',
    isp2CapacityMbps: 500,
    isp2CheckHost: '8.8.8.8',
    toCcrIface: 'ether10-TO CCR',
  },
  ccr2004: {
    host: process.env.CCR2004_HOST || '20.20.0.2',
    port: 80,
    useHttps: false,
    allowSelfSigned: true,
    username: 'api-monitor',
    uplinkIface: 'ether1',
    cdataIface: 'ether9',
    distriIface: 'OLT-Distri',
    isolirProfileKeyword: 'isolir',
  },
  olts: [
    {
      id: 'olt-cdata',
      name: 'OLT C-Data GPON',
      vendor: 'C-Data',
      host: process.env.OLT_CDATA_HOST || '11.11.11.2',
      webPort: 80,
      snmpPort: 161,
      enabled: false,
    },
    {
      id: 'olt-hioso',
      name: 'OLT HiOSO EPON',
      vendor: 'HiOSO',
      host: process.env.OLT_HIOSO_HOST || '192.168.0.88',
      webPort: 80,
      snmpPort: 161,
      enabled: false,
    },
    {
      id: 'olt-vsol',
      name: 'OLT VSOL EPON',
      vendor: 'VSOL',
      host: process.env.OLT_VSOL_HOST || '192.168.0.3',
      webPort: 80,
      snmpPort: 161,
      enabled: false,
    },
  ],
  alerts: {
    telegramEnabled: true,
    ispLossPercentThreshold: 20,
    ispLossDelaySeconds: 30,
    ispReminderMinutes: 30,
    offlineDelayMinutes: 3,
    massOutageThreshold: 5,
    flapCooldownMinutes: 10,
    quietHoursEnabled: true,
    quietHoursStart: '23:00',
    quietHoursEnd: '05:30',
    notifyIspLoss: true,
    notifyRouterDown: true,
    notifyPppoeOffline: true,
    notifyMassOutage: true,
    notifyRecovery: true,
    dailyDigestEnabled: true,
    dailyDigestTime: '07:00',
    ignoredPppoeKeywords: 'nonaktif,off sementara,cuti,berhenti,stop,cabut,tutup',
  },
};

const SETTING_CONFIG = 'network_monitoring_config';
const SETTING_RB_PASS = 'network_rb4011_password';
const SETTING_CCR_PASS = 'network_ccr2004_password';
const SETTING_TG_NET_CHAT = 'telegram_network_chat_id';
const SETTING_TG_NET_TOPIC = 'telegram_network_topic_id';
const OLT_COMM_PREFIX = 'network_olt_community_';

function oltCommKey(id: string): string {
  const safe = id.replace(/[^a-zA-Z0-9_-]/g, '');
  return `${OLT_COMM_PREFIX}${safe}`;
}

type AlertSenderFn = (params: {
  title: string;
  lines: string[];
  chatIdOverride?: string;
  topicIdOverride?: string;
}) => Promise<boolean>;

let alertSender: AlertSenderFn | null = null;
let pollTimer: NodeJS.Timeout | null = null;
let startupPollTimer: NodeJS.Timeout | null = null;
let isPolling = false;
let pollStartedAtMs = 0;
let lastSnapshot: LiveNetworkSnapshot | null = null;
let lastSamplePersistMs = 0;
let lastPruneMs = 0;
let lastDigestDateKey = '';

// Sub-probe caches so fast polling (2-3s) stays light on RB4011, CCR2004, and OLTs
let lastPingPollMs = 0;
let cachedPing = {
  isp1Loss: 0,
  isp1Lat: 0,
  isp1AtMs: 0,
  isp2Loss: 0,
  isp2Lat: 0,
  isp2AtMs: 0,
};
let lastPppoePollMs = 0;
let cachedSessions: LivePppoeSession[] = [];
let lastOltPollMs = 0;
let cachedOltStatuses: LiveOltStatus[] = [];
let lastOltOnuWalkMs = 0;
const cachedOltOnuMap = new Map<string, { ponPorts: LivePonPortSummary[]; onus: LiveOltOnu[]; onuNote: string }>();
let hasEverConnectedLive = false;

// Byte-counter delta cache for RouterOS v7 fallback when /interface/monitor-traffic fails or returns 0
const ifaceByteCache = new Map<string, { rxBytes: number; txBytes: number; atMs: number }>();

export interface LiveSeriesPoint {
  time: string;
  isp1: number;
  isp2: number;
  sent: number;
  used: number;
}
const liveTrafficRing: LiveSeriesPoint[] = [];

// Runtime alert state machine (loss timing, consecutive streak, reminder, offline tracking, cooldown)
const alertState = {
  ispDownSince: new Map<string, number>(),
  ispBadStreak: new Map<string, number>(),
  ispAlertedAt: new Map<string, number>(),
  ispReminderAt: new Map<string, number>(),
  routerDownSince: new Map<string, number>(),
  routerAlerted: new Set<string>(),
  pppoeOfflineSince: new Map<string, number>(),
  pppoeAlerted: new Set<string>(),
  pppoeLastChangeAt: new Map<string, number>(),
  knownPppoeOnline: new Set<string>(),
  pppoeBaselineOffline: new Set<string>(),
  pppoeBaselineInitialized: false,
};

export function registerNetworkAlertSender(fn: AlertSenderFn) {
  alertSender = fn;
}

function getSettingRow(key: string): { plain: string; secret: string } {
  const db = getDb();
  const row = db
    .prepare(`SELECT value_plain, value_encrypted FROM app_settings WHERE key = ?`)
    .get(key) as { value_plain?: string | null; value_encrypted?: string | null } | undefined;
  return {
    plain: String(row?.value_plain || ''),
    secret: String(row?.value_encrypted || ''),
  };
}

function upsertPlainSetting(key: string, value: string, actorId: number | null = null) {
  const db = getDb();
  db.prepare(
    `INSERT INTO app_settings (key, value_plain, is_secret, updated_by, updated_at)
     VALUES (?, ?, 0, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET
       value_plain = excluded.value_plain,
       is_secret = 0,
       updated_by = excluded.updated_by,
       updated_at = datetime('now')`,
  ).run(key, value, actorId);
}

function upsertSecretSetting(key: string, plaintext: string, actorId: number | null = null) {
  const db = getDb();
  const encrypted = plaintext ? encryptSecret(plaintext) : '';
  db.prepare(
    `INSERT INTO app_settings (key, value_plain, value_encrypted, is_secret, updated_by, updated_at)
     VALUES (?, '', ?, 1, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET
       value_encrypted = excluded.value_encrypted,
       is_secret = 1,
       updated_by = excluded.updated_by,
       updated_at = datetime('now')`,
  ).run(key, encrypted, actorId);
}

export function getNetworkBotTarget(): { chatId: string; topicId: string } {
  return {
    chatId: getSettingRow(SETTING_TG_NET_CHAT).plain.trim(),
    topicId: getSettingRow(SETTING_TG_NET_TOPIC).plain.trim(),
  };
}

export function bindNetworkBotTopic(chatId: string, topicId: string, actorId: number | null = null) {
  if (chatId) upsertPlainSetting(SETTING_TG_NET_CHAT, chatId.trim(), actorId);
  if (topicId) upsertPlainSetting(SETTING_TG_NET_TOPIC, topicId.trim(), actorId);
}

export function logNetworkAudit(params: {
  actorId?: number | null;
  actorName?: string;
  action: string;
  target?: string;
  ipAddress?: string;
  note?: string;
}) {
  try {
    const db = getDb();
    db.prepare(
      `INSERT INTO network_audit_logs (actor_id, actor_name, action, target, ip_address, note)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(
      params.actorId ?? null,
      params.actorName || 'SYSTEM',
      params.action,
      params.target || '',
      params.ipAddress || '',
      params.note || '',
    );
  } catch {
    // ignore logging failure
  }
}

function recordNetworkAlert(params: {
  alertKey: string;
  severity: 'critical' | 'warning' | 'info';
  category: string;
  title: string;
  detail: string;
  targetTab: string;
  notifiedTelegram: boolean;
}) {
  try {
    const db = getDb();
    db.prepare(
      `INSERT INTO network_alerts (alert_key, severity, category, title, detail, target_tab, notified_telegram)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      params.alertKey,
      params.severity,
      params.category,
      params.title,
      params.detail,
      params.targetTab,
      params.notifiedTelegram ? 1 : 0,
    );
  } catch {
    // ignore db error
  }
}

function resolveAlertByKey(alertKey: string) {
  try {
    const db = getDb();
    db.prepare(
      `UPDATE network_alerts SET is_resolved = 1, resolved_at = datetime('now')
       WHERE alert_key = ? AND is_resolved = 0`,
    ).run(alertKey);
  } catch {
    // ignore
  }
}

function sanitizeHost(raw: string, fallback: string): string {
  const val = String(raw || '').trim();
  if (!val) return fallback;
  // Block loopback & cloud metadata addresses while allowing private VPN/LAN router IPs
  const lower = val.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower === '169.254.169.254' ||
    lower.startsWith('127.')
  ) {
    throw new Error('Alamat router tidak valid (loopback/metadata ditolak).');
  }
  if (!/^[a-zA-Z0-9.-]+$/.test(val)) {
    throw new Error('Alamat router hanya boleh berisi IP atau nama host valid.');
  }
  return val;
}

function sanitizeIface(raw: string, fallback: string): string {
  const val = String(raw || '').trim();
  return val ? val.slice(0, 64) : fallback;
}

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function getNetworkConfig(): NetworkMonitorConfig {
  const raw = getSettingRow(SETTING_CONFIG).plain;
  if (!raw) return DEFAULT_CONFIG;
  try {
    const parsed = JSON.parse(raw) as Partial<NetworkMonitorConfig>;
    return {
      enabled: Boolean(parsed.enabled),
      pollIntervalSeconds: clampNum(parsed.pollIntervalSeconds, 2, 120, DEFAULT_CONFIG.pollIntervalSeconds),
      wgInterface: /^[a-zA-Z0-9_-]{1,15}$/.test(String(parsed.wgInterface || ''))
        ? String(parsed.wgInterface)
        : DEFAULT_CONFIG.wgInterface,
      rb4011: {
        ...DEFAULT_CONFIG.rb4011,
        ...(parsed.rb4011 || {}),
        port: clampNum(parsed.rb4011?.port, 1, 65535, DEFAULT_CONFIG.rb4011.port),
        isp1CapacityMbps: clampNum(parsed.rb4011?.isp1CapacityMbps, 1, 10000, DEFAULT_CONFIG.rb4011.isp1CapacityMbps),
        isp2CapacityMbps: clampNum(parsed.rb4011?.isp2CapacityMbps, 1, 10000, DEFAULT_CONFIG.rb4011.isp2CapacityMbps),
      },
      ccr2004: {
        ...DEFAULT_CONFIG.ccr2004,
        ...(parsed.ccr2004 || {}),
        port: clampNum(parsed.ccr2004?.port, 1, 65535, DEFAULT_CONFIG.ccr2004.port),
      },
      olts:
        Array.isArray(parsed.olts) && parsed.olts.length > 0
          ? DEFAULT_CONFIG.olts.map((def) => {
              const found = parsed.olts!.find((o) => o && o.id === def.id);
              if (!found) return def;
              return {
                id: def.id,
                name: sanitizeIface(found.name ?? def.name, def.name),
                vendor: def.vendor,
                host: sanitizeHost(found.host ?? def.host, def.host),
                webPort: clampNum(found.webPort ?? def.webPort, 1, 65535, def.webPort),
                snmpPort: clampNum(found.snmpPort ?? def.snmpPort, 1, 65535, def.snmpPort),
                enabled: Boolean(found.enabled),
              };
            })
          : DEFAULT_CONFIG.olts,
      alerts: {
        ...DEFAULT_CONFIG.alerts,
        ...(parsed.alerts || {}),
        ispLossPercentThreshold: clampNum(parsed.alerts?.ispLossPercentThreshold, 5, 100, 20),
        ispLossDelaySeconds: clampNum(parsed.alerts?.ispLossDelaySeconds, 10, 300, 30),
        ispReminderMinutes: clampNum(parsed.alerts?.ispReminderMinutes, 5, 240, 30),
        offlineDelayMinutes: clampNum(parsed.alerts?.offlineDelayMinutes, 1, 60, 3),
        massOutageThreshold: clampNum(parsed.alerts?.massOutageThreshold, 2, 100, 5),
        flapCooldownMinutes: clampNum(parsed.alerts?.flapCooldownMinutes, 1, 120, 10),
      },
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

export function getPublicNetworkConfig() {
  const cfg = getNetworkConfig();
  const rbSecret = getSettingRow(SETTING_RB_PASS).secret;
  const ccrSecret = getSettingRow(SETTING_CCR_PASS).secret;
  const tgTarget = getNetworkBotTarget();
  const oltCommunityConfigured: Record<string, boolean> = {};
  for (const olt of cfg.olts) {
    oltCommunityConfigured[olt.id] = Boolean(getSettingRow(oltCommKey(olt.id)).secret);
  }
  return {
    config: cfg,
    hasRb4011Password: Boolean(rbSecret),
    hasCcr2004Password: Boolean(ccrSecret),
    oltCommunityConfigured,
    telegramNetworkChatId: tgTarget.chatId,
    telegramNetworkTopicId: tgTarget.topicId,
  };
}

export function saveNetworkConfig(input: {
  config?: Partial<NetworkMonitorConfig>;
  rb4011Password?: string;
  ccr2004Password?: string;
  oltCommunities?: Record<string, string>;
  telegramNetworkChatId?: string;
  telegramNetworkTopicId?: string;
  actorId: number;
  actorName: string;
  ipAddress?: string;
}) {
  const cur = getNetworkConfig();
  const nextRaw = input.config || {};
  const rb = nextRaw.rb4011 || ({} as Partial<NetworkMonitorConfig['rb4011']>);
  const ccr = nextRaw.ccr2004 || ({} as Partial<NetworkMonitorConfig['ccr2004']>);
  const al = nextRaw.alerts || ({} as Partial<NetworkMonitorConfig['alerts']>);

  const next: NetworkMonitorConfig = {
    enabled: nextRaw.enabled !== undefined ? Boolean(nextRaw.enabled) : cur.enabled,
    pollIntervalSeconds: clampNum(nextRaw.pollIntervalSeconds, 2, 120, cur.pollIntervalSeconds),
    wgInterface: /^[a-zA-Z0-9_-]{1,15}$/.test(String(nextRaw.wgInterface || cur.wgInterface))
      ? String(nextRaw.wgInterface || cur.wgInterface)
      : cur.wgInterface,
    rb4011: {
      host: sanitizeHost(rb.host ?? cur.rb4011.host, cur.rb4011.host),
      port: clampNum(rb.port ?? cur.rb4011.port, 1, 65535, cur.rb4011.port),
      useHttps: rb.useHttps !== undefined ? Boolean(rb.useHttps) : cur.rb4011.useHttps,
      allowSelfSigned: rb.allowSelfSigned !== undefined ? Boolean(rb.allowSelfSigned) : cur.rb4011.allowSelfSigned,
      username: sanitizeIface(rb.username ?? cur.rb4011.username, cur.rb4011.username),
      isp1Iface: sanitizeIface(rb.isp1Iface ?? cur.rb4011.isp1Iface, cur.rb4011.isp1Iface),
      isp1Label: sanitizeIface(rb.isp1Label ?? cur.rb4011.isp1Label, cur.rb4011.isp1Label),
      isp1CapacityMbps: clampNum(rb.isp1CapacityMbps ?? cur.rb4011.isp1CapacityMbps, 1, 10000, cur.rb4011.isp1CapacityMbps),
      isp1CheckHost: sanitizeHost(rb.isp1CheckHost ?? cur.rb4011.isp1CheckHost, cur.rb4011.isp1CheckHost),
      isp2Iface: sanitizeIface(rb.isp2Iface ?? cur.rb4011.isp2Iface, cur.rb4011.isp2Iface),
      isp2Label: sanitizeIface(rb.isp2Label ?? cur.rb4011.isp2Label, cur.rb4011.isp2Label),
      isp2CapacityMbps: clampNum(rb.isp2CapacityMbps ?? cur.rb4011.isp2CapacityMbps, 1, 10000, cur.rb4011.isp2CapacityMbps),
      isp2CheckHost: sanitizeHost(rb.isp2CheckHost ?? cur.rb4011.isp2CheckHost, cur.rb4011.isp2CheckHost),
      toCcrIface: sanitizeIface(rb.toCcrIface ?? cur.rb4011.toCcrIface, cur.rb4011.toCcrIface),
    },
    ccr2004: {
      host: sanitizeHost(ccr.host ?? cur.ccr2004.host, cur.ccr2004.host),
      port: clampNum(ccr.port ?? cur.ccr2004.port, 1, 65535, cur.ccr2004.port),
      useHttps: ccr.useHttps !== undefined ? Boolean(ccr.useHttps) : cur.ccr2004.useHttps,
      allowSelfSigned: ccr.allowSelfSigned !== undefined ? Boolean(ccr.allowSelfSigned) : cur.ccr2004.allowSelfSigned,
      username: sanitizeIface(ccr.username ?? cur.ccr2004.username, cur.ccr2004.username),
      uplinkIface: sanitizeIface(ccr.uplinkIface ?? cur.ccr2004.uplinkIface, cur.ccr2004.uplinkIface),
      cdataIface: sanitizeIface(ccr.cdataIface ?? cur.ccr2004.cdataIface, cur.ccr2004.cdataIface),
      distriIface: sanitizeIface(ccr.distriIface ?? cur.ccr2004.distriIface, cur.ccr2004.distriIface),
      isolirProfileKeyword: sanitizeIface(
        ccr.isolirProfileKeyword ?? cur.ccr2004.isolirProfileKeyword,
        cur.ccr2004.isolirProfileKeyword,
      ),
    },
    olts: cur.olts.map((def) => {
      const incoming = Array.isArray(nextRaw.olts) ? nextRaw.olts.find((o) => o && o.id === def.id) : undefined;
      if (!incoming) return def;
      return {
        id: def.id,
        name: sanitizeIface(incoming.name ?? def.name, def.name),
        vendor: def.vendor,
        host: sanitizeHost(incoming.host ?? def.host, def.host),
        webPort: clampNum(incoming.webPort ?? def.webPort, 1, 65535, def.webPort),
        snmpPort: clampNum(incoming.snmpPort ?? def.snmpPort, 1, 65535, def.snmpPort),
        enabled: incoming.enabled !== undefined ? Boolean(incoming.enabled) : def.enabled,
      };
    }),
    alerts: {
      telegramEnabled: al.telegramEnabled !== undefined ? Boolean(al.telegramEnabled) : cur.alerts.telegramEnabled,
      ispLossPercentThreshold: clampNum(
        al.ispLossPercentThreshold ?? cur.alerts.ispLossPercentThreshold,
        5,
        100,
        cur.alerts.ispLossPercentThreshold,
      ),
      ispLossDelaySeconds: clampNum(
        al.ispLossDelaySeconds ?? cur.alerts.ispLossDelaySeconds,
        5,
        600,
        cur.alerts.ispLossDelaySeconds,
      ),
      ispReminderMinutes: clampNum(
        al.ispReminderMinutes ?? cur.alerts.ispReminderMinutes,
        5,
        240,
        cur.alerts.ispReminderMinutes,
      ),
      offlineDelayMinutes: clampNum(
        al.offlineDelayMinutes ?? cur.alerts.offlineDelayMinutes,
        1,
        120,
        cur.alerts.offlineDelayMinutes,
      ),
      massOutageThreshold: clampNum(
        al.massOutageThreshold ?? cur.alerts.massOutageThreshold,
        2,
        100,
        cur.alerts.massOutageThreshold,
      ),
      flapCooldownMinutes: clampNum(
        al.flapCooldownMinutes ?? cur.alerts.flapCooldownMinutes,
        1,
        120,
        cur.alerts.flapCooldownMinutes,
      ),
      quietHoursEnabled: al.quietHoursEnabled !== undefined ? Boolean(al.quietHoursEnabled) : cur.alerts.quietHoursEnabled,
      quietHoursStart: /^\d{2}:\d{2}$/.test(String(al.quietHoursStart || ''))
        ? String(al.quietHoursStart)
        : cur.alerts.quietHoursStart,
      quietHoursEnd: /^\d{2}:\d{2}$/.test(String(al.quietHoursEnd || ''))
        ? String(al.quietHoursEnd)
        : cur.alerts.quietHoursEnd,
      notifyIspLoss: al.notifyIspLoss !== undefined ? Boolean(al.notifyIspLoss) : cur.alerts.notifyIspLoss,
      notifyRouterDown: al.notifyRouterDown !== undefined ? Boolean(al.notifyRouterDown) : cur.alerts.notifyRouterDown,
      notifyPppoeOffline:
        al.notifyPppoeOffline !== undefined ? Boolean(al.notifyPppoeOffline) : cur.alerts.notifyPppoeOffline,
      notifyMassOutage:
        al.notifyMassOutage !== undefined ? Boolean(al.notifyMassOutage) : cur.alerts.notifyMassOutage,
      notifyRecovery: al.notifyRecovery !== undefined ? Boolean(al.notifyRecovery) : cur.alerts.notifyRecovery,
      dailyDigestEnabled:
        al.dailyDigestEnabled !== undefined ? Boolean(al.dailyDigestEnabled) : cur.alerts.dailyDigestEnabled,
      dailyDigestTime: /^\d{2}:\d{2}$/.test(String(al.dailyDigestTime || ''))
        ? String(al.dailyDigestTime)
        : cur.alerts.dailyDigestTime,
      ignoredPppoeKeywords:
        typeof al.ignoredPppoeKeywords === 'string'
          ? al.ignoredPppoeKeywords.trim().slice(0, 300)
          : cur.alerts.ignoredPppoeKeywords,
    },
  };

  upsertPlainSetting(SETTING_CONFIG, JSON.stringify(next), input.actorId);
  if (typeof input.rb4011Password === 'string' && input.rb4011Password.length > 0) {
    upsertSecretSetting(SETTING_RB_PASS, input.rb4011Password, input.actorId);
  }
  if (typeof input.ccr2004Password === 'string' && input.ccr2004Password.length > 0) {
    upsertSecretSetting(SETTING_CCR_PASS, input.ccr2004Password, input.actorId);
  }
  if (input.oltCommunities && typeof input.oltCommunities === 'object') {
    const allowedIds = new Set(next.olts.map((o) => o.id));
    for (const [id, comm] of Object.entries(input.oltCommunities)) {
      if (allowedIds.has(id) && typeof comm === 'string' && comm.trim().length > 0) {
        upsertSecretSetting(oltCommKey(id), comm.trim(), input.actorId);
      }
    }
  }
  if (typeof input.telegramNetworkChatId === 'string') {
    upsertPlainSetting(SETTING_TG_NET_CHAT, input.telegramNetworkChatId.trim(), input.actorId);
  }
  if (typeof input.telegramNetworkTopicId === 'string') {
    upsertPlainSetting(SETTING_TG_NET_TOPIC, input.telegramNetworkTopicId.trim(), input.actorId);
  }

  const enabledOlts = next.olts.filter((o) => o.enabled).length;
  logNetworkAudit({
    actorId: input.actorId,
    actorName: input.actorName,
    action: 'UPDATE_CONFIG',
    target: 'network_monitoring_config',
    ipAddress: input.ipAddress,
    note: `Mode live: ${next.enabled ? 'AKTIF' : 'NONAKTIF'} · RB4011 ${next.rb4011.host} · CCR2004 ${next.ccr2004.host} · OLT aktif: ${enabledOlts}`,
  });

  // Reset sub-probe caches so new hosts/interfaces/OLT settings apply immediately
  lastPingPollMs = 0;
  cachedPing.isp1AtMs = 0;
  cachedPing.isp2AtMs = 0;
  alertState.ispBadStreak.clear();
  alertState.ispDownSince.clear();
  lastPppoePollMs = 0;
  lastOltPollMs = 0;

  startNetworkMonitorScheduler();
  return getPublicNetworkConfig();
}

export function getTelegramAlertsEnabled(): boolean {
  return getNetworkConfig().alerts.telegramEnabled;
}

export function setTelegramAlertsEnabled(enabled: boolean, actorName = 'TELEGRAM_BOT'): boolean {
  const cur = getNetworkConfig();
  const next: NetworkMonitorConfig = {
    ...cur,
    alerts: {
      ...cur.alerts,
      telegramEnabled: Boolean(enabled),
    },
  };
  upsertPlainSetting(SETTING_CONFIG, JSON.stringify(next), null);
  logNetworkAudit({
    actorId: null,
    actorName,
    action: 'TOGGLE_TELEGRAM_ALERTS',
    target: 'alerts.telegramEnabled',
    note: `Alert Telegram live: ${next.alerts.telegramEnabled ? 'ON (Aktif)' : 'OFF (Dijeda)'}`,
  });
  return next.alerts.telegramEnabled;
}

function getOltCommunity(id: string): string {
  const secret = getSettingRow(oltCommKey(id)).secret;
  return secret ? decryptSecret(secret) : '';
}

function getRouterPassword(which: 'rb4011' | 'ccr2004'): string {
  const secret = getSettingRow(which === 'rb4011' ? SETTING_RB_PASS : SETTING_CCR_PASS).secret;
  return secret ? decryptSecret(secret) : '';
}

function formatBytesShort(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2).replace('.', ',')} GiB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(2).replace('.', ',')} MiB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1).replace('.', ',')} KiB`;
  return `${bytes} B`;
}

function readWireGuardStatus(interfaceName: string): Promise<LiveWgStatus> {
  const safeIface = /^[a-zA-Z0-9_-]{1,15}$/.test(interfaceName) ? interfaceName : 'wg0';
  return new Promise((resolve) => {
    execFile('wg', ['show', safeIface, 'dump'], { timeout: 3000 }, (err, stdout) => {
      if (err || !stdout) {
        resolve({
          available: false,
          interfaceName: safeIface,
          handshakeSecondsAgo: -1,
          rxBytes: 0,
          txBytes: 0,
          rxLabel: '—',
          txLabel: '—',
          peerCount: 0,
          status: 'tidak-tersedia',
          error: err ? 'Perintah wg tidak tersedia di host ini' : 'Tidak ada output WireGuard',
        });
        return;
      }
      const lines = stdout.trim().split('\n').filter(Boolean);
      const peers = lines.slice(1);
      const nowSec = Math.floor(Date.now() / 1000);
      let latestHandshake = 0;
      let totalRx = 0;
      let totalTx = 0;
      for (const line of peers) {
        const parts = line.split('\t');
        const hs = Number(parts[4] || 0);
        const rx = Number(parts[5] || 0);
        const tx = Number(parts[6] || 0);
        if (hs > latestHandshake) latestHandshake = hs;
        if (Number.isFinite(rx)) totalRx += rx;
        if (Number.isFinite(tx)) totalTx += tx;
      }
      const age = latestHandshake > 0 ? Math.max(0, nowSec - latestHandshake) : -1;
      const connected = age >= 0 && age <= 180;
      resolve({
        available: true,
        interfaceName: safeIface,
        handshakeSecondsAgo: age,
        rxBytes: totalRx,
        txBytes: totalTx,
        rxLabel: formatBytesShort(totalRx),
        txLabel: formatBytesShort(totalTx),
        peerCount: peers.length,
        status: connected ? 'terhubung' : 'gangguan',
        error: connected ? '' : 'Handshake WireGuard > 3 menit atau belum ada koneksi',
      });
    });
  });
}

function rosRestRequest(opts: {
  host: string;
  port: number;
  useHttps: boolean;
  allowSelfSigned: boolean;
  username: string;
  password: string;
  method?: 'GET' | 'POST';
  path: string;
  body?: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<{ data: any; latencyMs: number }> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timeoutMs = opts.timeoutMs || 5000;
    const payload = opts.body ? JSON.stringify(opts.body) : undefined;
    const auth = Buffer.from(`${opts.username}:${opts.password}`).toString('base64');
    const mod = opts.useHttps ? https : http;
    let finished = false;
    let wallTimer: NodeJS.Timeout | null = null;
    const done = (fn: () => void) => {
      if (finished) return;
      finished = true;
      if (wallTimer) {
        clearTimeout(wallTimer);
        wallTimer = null;
      }
      fn();
    };
    const req = mod.request(
      {
        hostname: opts.host,
        port: opts.port,
        path: `/rest${opts.path}`,
        method: opts.method || 'GET',
        timeout: timeoutMs,
        rejectUnauthorized: opts.useHttps ? !opts.allowSelfSigned : true,
        headers: {
          Authorization: `Basic ${auth}`,
          Accept: 'application/json',
          ...(payload
            ? {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload),
              }
            : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => {
          const latencyMs = Date.now() - start;
          const text = Buffer.concat(chunks).toString('utf8');
          if ((res.statusCode || 500) >= 400) {
            done(() => reject(new Error(`RouterOS HTTP ${res.statusCode}: ${text.slice(0, 120)}`)));
            return;
          }
          try {
            const parsed = text ? JSON.parse(text) : null;
            done(() => resolve({ data: parsed, latencyMs }));
          } catch {
            done(() => reject(new Error('Respons RouterOS bukan JSON valid')));
          }
        });
        res.on('error', (err) => {
          done(() => reject(err));
        });
      },
    );
    // Hard wall-clock timeout in addition to idle socket timeout so hung connects always abort
    wallTimer = setTimeout(() => {
      req.destroy(new Error('Timeout menghubungi RouterOS'));
      done(() => reject(new Error('Timeout menghubungi RouterOS')));
    }, timeoutMs + 1500);
    req.on('timeout', () => {
      req.destroy(new Error('Timeout menghubungi RouterOS'));
    });
    req.on('error', (err: any) => {
      const msg = String(err?.message || err || '');
      if (/wrong version number/i.test(msg)) {
        done(() =>
          reject(
            new Error(
              `Port ${opts.port} memakai HTTP biasa (bukan HTTPS). Matikan centang "Pakai HTTPS (rest-ssl)" atau ubah port ke 443 (www-ssl).`,
            ),
          ),
        );
        return;
      }
      done(() => reject(err));
    });
    if (payload) req.write(payload);
    req.end();
  });
}

function bpsToMbps(val: unknown): number {
  const n = Number(val || 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Number((n / 1_000_000).toFixed(1));
}

function parseRosPingLoss(rows: any[]): { lossPct: number; latencyMs: number; valid: boolean } {
  // Never treat empty/non-array RouterOS responses as 100% ISP loss (that's usually a transient REST hiccup)
  if (!Array.isArray(rows) || rows.length === 0) {
    return { lossPct: 0, latencyMs: 0, valid: false };
  }
  const last = rows[rows.length - 1] || {};
  const lossRaw = String(last['packet-loss'] ?? '').replace('%', '').trim();
  const hasLossNum = lossRaw !== '' && Number.isFinite(Number(lossRaw));
  const lossPct = hasLossNum ? Number(lossRaw) : rows.some((r) => r?.time) ? 0 : 100;
  const rttRaw = String(last['avg-rtt'] || last['time'] || '');
  const msMatch = rttRaw.match(/(\d+(?:\.\d+)?)ms/);
  const latencyMs = msMatch ? Math.round(Number(msMatch[1])) : 0;
  return { lossPct: Math.max(0, Math.min(100, lossPct)), latencyMs, valid: true };
}

function pickSecondaryCheckHost(primary: string): string {
  const clean = String(primary || '').trim();
  if (clean === '8.8.8.8') return '1.1.1.1';
  if (clean === '1.1.1.1') return '8.8.8.8';
  return '9.9.9.9';
}

async function probeIspPingWithCrossCheck(
  rbBase: RosBaseOpts,
  primaryHost: string,
  iface: string,
  lossThreshold: number,
): Promise<{ lossPct: number; latencyMs: number; valid: boolean; usedHost: string }> {
  const runPing = async (host: string): Promise<{ lossPct: number; latencyMs: number; valid: boolean }> => {
    const res = await rosRestRequest({
      ...rbBase,
      method: 'POST',
      path: '/tool/ping',
      body: { address: host, interface: iface, count: '5' },
      timeoutMs: 8000,
    })
      .catch(() =>
        rosRestRequest({
          ...rbBase,
          method: 'POST',
          path: '/tool/ping',
          body: { address: host, count: '5' },
          timeoutMs: 8000,
        }),
      )
      .catch(() => null);
    if (!res) return { lossPct: 0, latencyMs: 0, valid: false };
    return parseRosPingLoss(res.data);
  };

  const p1 = await runPing(primaryHost);
  if (!p1.valid) {
    return { ...p1, usedHost: primaryHost };
  }
  // If primary reports packet loss above threshold, verify with a secondary public DNS host
  // so ICMP rate-limiting on 8.8.8.8 / 1.1.1.1 doesn't trigger fake ISP outage alerts!
  if (p1.lossPct >= lossThreshold) {
    const secondaryHost = pickSecondaryCheckHost(primaryHost);
    const p2 = await runPing(secondaryHost);
    if (p2.valid && p2.lossPct < p1.lossPct) {
      return { ...p2, usedHost: `${secondaryHost} (verifikasi)` };
    }
  }
  return { ...p1, usedHost: primaryHost };
}

async function fetchSystemResourceWithRetry(base: RosBaseOpts): Promise<{ data: any; latencyMs: number }> {
  try {
    return await rosRestRequest({ ...base, path: '/system/resource', timeoutMs: 6000 });
  } catch (firstErr) {
    // One fast retry to absorb momentary WireGuard jitter before marking router unreachable
    await new Promise((r) => setTimeout(r, 600));
    try {
      return await rosRestRequest({ ...base, path: '/system/resource', timeoutMs: 6000 });
    } catch {
      throw firstErr;
    }
  }
}

type RosBaseOpts = {
  host: string;
  port: number;
  useHttps: boolean;
  allowSelfSigned: boolean;
  username: string;
  password: string;
};

async function fetchRouterTrafficMap(
  base: RosBaseOpts,
  routerKey: string,
  ifaceNames: string[],
): Promise<Map<string, { rxMbps: number; txMbps: number }>> {
  const result = new Map<string, { rxMbps: number; txMbps: number }>();
  const wanted = ifaceNames.map((n) => n.trim()).filter(Boolean);
  if (wanted.length === 0) return result;

  // Attempt 1: batch monitor-traffic with boolean once: true (RouterOS v7 standard)
  let rows: any[] = [];
  try {
    const r = await rosRestRequest({
      ...base,
      method: 'POST',
      path: '/interface/monitor-traffic',
      body: { interface: wanted.join(','), once: true },
      timeoutMs: 5000,
    });
    if (Array.isArray(r.data)) rows = r.data;
  } catch {
    // Attempt 2: per-interface fallback (prevents one typo in interface name from breaking all others)
    const settled = await Promise.allSettled(
      wanted.map((name) =>
        rosRestRequest({
          ...base,
          method: 'POST',
          path: '/interface/monitor-traffic',
          body: { interface: name, once: '' },
          timeoutMs: 4000,
        }),
      ),
    );
    for (const s of settled) {
      if (s.status === 'fulfilled' && Array.isArray(s.value.data)) {
        rows.push(...s.value.data);
      }
    }
  }

  for (const row of rows) {
    const name = String(row?.name || '').trim();
    if (!name) continue;
    result.set(name, {
      rxMbps: bpsToMbps(row['rx-bits-per-second']),
      txMbps: bpsToMbps(row['tx-bits-per-second']),
    });
  }

  // Attempt 3: byte-counter delta from GET /interface if any wanted interface is missing or monitor-traffic failed
  const missingOrZero = wanted.some((name) => {
    const cur = result.get(name);
    return !cur || (cur.rxMbps === 0 && cur.txMbps === 0);
  });
  if (missingOrZero) {
    try {
      const ifRes = await rosRestRequest({ ...base, path: '/interface', timeoutMs: 5000 });
      const ifArr = Array.isArray(ifRes.data) ? ifRes.data : [];
      const nowMs = Date.now();
      for (const item of ifArr) {
        const name = String(item?.name || '').trim();
        if (!name || !wanted.includes(name)) continue;
        const rxBytes = Number(item?.['rx-byte'] || 0);
        const txBytes = Number(item?.['tx-byte'] || 0);
        const key = `${routerKey}:${name}`;
        const prev = ifaceByteCache.get(key);
        ifaceByteCache.set(key, { rxBytes, txBytes, atMs: nowMs });
        if (prev && nowMs > prev.atMs + 400) {
          const dtSec = (nowMs - prev.atMs) / 1000;
          const dRx = rxBytes >= prev.rxBytes ? rxBytes - prev.rxBytes : 0;
          const dTx = txBytes >= prev.txBytes ? txBytes - prev.txBytes : 0;
          const deltaRxMbps = Number(((dRx * 8) / dtSec / 1_000_000).toFixed(1));
          const deltaTxMbps = Number(((dTx * 8) / dtSec / 1_000_000).toFixed(1));
          const existing = result.get(name);
          if (!existing || (existing.rxMbps === 0 && existing.txMbps === 0 && (deltaRxMbps > 0 || deltaTxMbps > 0))) {
            result.set(name, { rxMbps: deltaRxMbps, txMbps: deltaTxMbps });
          }
        }
      }
    } catch {
      // ignore fallback error
    }
  }

  return result;
}

function parseMemoryPct(resData: any): number {
  const total = Number(resData?.['total-memory'] || 0);
  const free = Number(resData?.['free-memory'] || 0);
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round(((total - free) / total) * 100)));
}

function formatDurationMinutes(minutes: number): string {
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))} mnt`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m > 0 ? `${h} jam ${m} mnt` : `${h} jam`;
}

function isQuietHoursNow(cfg: NetworkMonitorConfig): boolean {
  if (!cfg.alerts.quietHoursEnabled) return false;
  try {
    const nowStr = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Jakarta',
    }).format(new Date());
    const [sh, sm] = cfg.alerts.quietHoursStart.split(':').map(Number);
    const [eh, em] = cfg.alerts.quietHoursEnd.split(':').map(Number);
    const [nh, nm] = nowStr.split(':').map(Number);
    const cur = nh * 60 + nm;
    const start = sh * 60 + sm;
    const end = eh * 60 + em;
    if (start <= end) return cur >= start && cur <= end;
    return cur >= start || cur <= end;
  } catch {
    return false;
  }
}

async function emitAlert(params: {
  alertKey: string;
  severity: 'critical' | 'warning' | 'info';
  category: string;
  title: string;
  lines: string[];
  targetTab: string;
  bypassQuietHours?: boolean;
}) {
  const cfg = getNetworkConfig();
  const canSendTg =
    cfg.alerts.telegramEnabled && alertSender && (params.bypassQuietHours || !isQuietHoursNow(cfg));
  let sent = false;
  if (canSendTg && alertSender) {
    sent = await alertSender({ title: params.title, lines: params.lines }).catch(() => false);
  }
  recordNetworkAlert({
    alertKey: params.alertKey,
    severity: params.severity,
    category: params.category,
    title: params.title,
    detail: params.lines.join(' · '),
    targetTab: params.targetTab,
    notifiedTelegram: sent,
  });
}

function getRecentRxHistory(column: 'isp1_rx_mbps' | 'isp2_rx_mbps'): number[] {
  try {
    const db = getDb();
    const rows = db
      .prepare(`SELECT ${column} as v FROM network_traffic_samples ORDER BY id DESC LIMIT 8`)
      .all() as Array<{ v: number }>;
    return rows.reverse().map((r) => Math.round(Number(r.v || 0)));
  } catch {
    return [];
  }
}

async function evaluateAlerts(cfg: NetworkMonitorConfig, snap: LiveNetworkSnapshot) {
  const nowMs = Date.now();

  // 1) Router reachability alerts
  if (cfg.alerts.notifyRouterDown) {
    for (const router of [snap.routers.rb4011, snap.routers.ccr2004]) {
      const key = `router:${router.id}`;
      if (!router.reachable) {
        // Jangan spam alert "Router Tidak Terjangkau" jika password API memang belum diisi
        if ((router.error || '').toLowerCase().includes('belum diisi')) {
          alertState.routerDownSince.delete(key);
          continue;
        }
        if (!alertState.routerDownSince.has(key)) alertState.routerDownSince.set(key, nowMs);
        const downSec = (nowMs - (alertState.routerDownSince.get(key) || nowMs)) / 1000;
        if (!alertState.routerAlerted.has(key) && downSec >= 20) {
          alertState.routerAlerted.add(key);
          await emitAlert({
            alertKey: key,
            severity: 'critical',
            category: 'router',
            title: `Router Tidak Terjangkau — ${router.name}`,
            lines: [`IP: ${router.host}`, `Detail: ${router.error || 'Timeout'}`, 'Cek listrik, jalur VPN WireGuard, atau interface transit.'],
            targetTab: 'sync',
            bypassQuietHours: true,
          });
        }
      } else if (alertState.routerAlerted.has(key)) {
        const downMin = (nowMs - (alertState.routerDownSince.get(key) || nowMs)) / 60000;
        alertState.routerAlerted.delete(key);
        alertState.routerDownSince.delete(key);
        resolveAlertByKey(key);
        if (cfg.alerts.notifyRecovery) {
          await emitAlert({
            alertKey: `${key}:rec`,
            severity: 'info',
            category: 'router',
            title: `🟢 Router Pulih — ${router.name}`,
            lines: [`IP: ${router.host}`, `Durasi gangguan: ${formatDurationMinutes(downMin)}`, `CPU ${router.cpuPct}% · Memori ${router.memoryPct}%`],
            targetTab: 'overview',
            bypassQuietHours: true,
          });
        }
      } else {
        alertState.routerDownSince.delete(key);
      }
    }
  }

  // 1b) OLT reachability alerts
  if (cfg.alerts.notifyRouterDown && Array.isArray(snap.olts)) {
    for (const olt of snap.olts) {
      if (!olt.enabled) continue;
      const key = `olt:${olt.id}`;
      if (!olt.reachable) {
        if (!alertState.routerDownSince.has(key)) alertState.routerDownSince.set(key, nowMs);
        const downSec = (nowMs - (alertState.routerDownSince.get(key) || nowMs)) / 1000;
        if (!alertState.routerAlerted.has(key) && downSec >= 25) {
          alertState.routerAlerted.add(key);
          await emitAlert({
            alertKey: key,
            severity: 'critical',
            category: 'olt',
            title: `🔴 OLT Tidak Terjangkau — ${olt.name}`,
            lines: [
              `IP: ${olt.host} (Web:${olt.webPort} / SNMP:${olt.snmpPort})`,
              `Detail: ${olt.error || 'Timeout'}`,
              'Cek listrik OLT, kabel uplink ke CCR2004, atau route WireGuard.',
            ],
            targetTab: 'olt',
            bypassQuietHours: true,
          });
        }
      } else if (alertState.routerAlerted.has(key)) {
        const downMin = (nowMs - (alertState.routerDownSince.get(key) || nowMs)) / 60000;
        alertState.routerAlerted.delete(key);
        alertState.routerDownSince.delete(key);
        resolveAlertByKey(key);
        if (cfg.alerts.notifyRecovery) {
          await emitAlert({
            alertKey: `${key}:rec`,
            severity: 'info',
            category: 'olt',
            title: `🟢 OLT Pulih — ${olt.name}`,
            lines: [
              `IP: ${olt.host} · Latensi: ${olt.latencyMs} ms`,
              `Durasi gangguan: ${formatDurationMinutes(downMin)}`,
              olt.snmpOk ? `SNMP OK · Uptime: ${olt.uptime}` : `Web Port ${olt.webPort} aktif`,
            ],
            targetTab: 'olt',
            bypassQuietHours: true,
          });
        }
      } else {
        alertState.routerDownSince.delete(key);
      }
    }
  }

  // 2) ISP packet loss / failover & reminder alerts (require sustained consecutive bad checks to eliminate false positives)
  if (cfg.alerts.notifyIspLoss && snap.routers.rb4011.reachable) {
    const minAlertDelaySec = Math.max(45, Number(cfg.alerts.ispLossDelaySeconds || 30));
    const minBadStreak = 2;
    for (const isp of snap.ispUplinks) {
      const key = `isp:${isp.id}`;
      const isBad = isp.packetLossPct >= cfg.alerts.ispLossPercentThreshold || isp.status !== 'normal';
      const isHardDown = isp.packetLossPct >= 100 || isp.rxMbps < 2;
      const otherHealthy = snap.ispUplinks.find((u) => u.id !== isp.id && u.status === 'normal');

      if (isBad) {
        if (!alertState.ispDownSince.has(key)) alertState.ispDownSince.set(key, nowMs);
        const nextStreak = (alertState.ispBadStreak.get(key) || 0) + 1;
        alertState.ispBadStreak.set(key, nextStreak);
        const downSec = (nowMs - (alertState.ispDownSince.get(key) || nowMs)) / 1000;
        const lastAlert = alertState.ispAlertedAt.get(key) || 0;
        const lastRem = alertState.ispReminderAt.get(key) || 0;

        if (!lastAlert && downSec >= minAlertDelaySec && nextStreak >= minBadStreak) {
          alertState.ispAlertedAt.set(key, nowMs);
          alertState.ispReminderAt.set(key, nowMs);
          await emitAlert({
            alertKey: key,
            severity: isHardDown ? 'critical' : 'warning',
            category: 'isp',
            title: isHardDown ? `🔴 ISP Terputus — ${isp.name}` : `🟡 Packet Loss ISP — ${isp.name}`,
            lines: [
              `Interface: ${isp.iface} · Loss: ${isp.packetLossPct}% (ambang ${cfg.alerts.ispLossPercentThreshold}%)`,
              `Host cek: ${isp.checkHosts} · Latensi: ${isp.latencyMs} ms`,
              isHardDown
                ? otherHealthy
                  ? `🟡 Failover: trafik aktif di ${otherHealthy.name} (${otherHealthy.rxMbps.toFixed(1).replace('.', ',')} Mbps)`
                  : '🔴 KRITIS: kedua ISP sedang bermasalah!'
                : `ℹ️ Trafik ISP ini masih berjalan (${isp.rxMbps.toFixed(1).replace('.', ',')} Mbps) — terdeteksi loss beruntun.`,
            ],
            targetTab: 'overview',
            bypassQuietHours: isHardDown,
          });
        } else if (lastAlert && nowMs - lastRem >= cfg.alerts.ispReminderMinutes * 60_000) {
          alertState.ispReminderAt.set(key, nowMs);
          const downMin = (nowMs - (alertState.ispDownSince.get(key) || nowMs)) / 60000;
          await emitAlert({
            alertKey: `${key}:rem`,
            severity: isHardDown ? 'critical' : 'warning',
            category: 'isp',
            title: `🔴 Pengingat ISP Masih Gangguan — ${isp.name}`,
            lines: [
              `Sudah berlangsung: ${formatDurationMinutes(downMin)}`,
              `Packet loss saat ini: ${isp.packetLossPct}% · Trafik: ${isp.rxMbps.toFixed(1).replace('.', ',')} Mbps`,
            ],
            targetTab: 'overview',
            bypassQuietHours: isHardDown,
          });
        }
      } else if (alertState.ispAlertedAt.has(key)) {
        const downMin = (nowMs - (alertState.ispDownSince.get(key) || nowMs)) / 60000;
        alertState.ispAlertedAt.delete(key);
        alertState.ispReminderAt.delete(key);
        alertState.ispDownSince.delete(key);
        alertState.ispBadStreak.delete(key);
        resolveAlertByKey(key);
        if (cfg.alerts.notifyRecovery) {
          await emitAlert({
            alertKey: `${key}:rec`,
            severity: 'info',
            category: 'isp',
            title: `🟢 ISP Pulih — ${isp.name}`,
            lines: [
              `Interface: ${isp.iface} · Loss: ${isp.packetLossPct}% · ${isp.latencyMs} ms`,
              `Durasi gangguan: ${formatDurationMinutes(downMin)}`,
              `Kirim ke CCR: ${snap.rbToCcrDownMbps.toFixed(1).replace('.', ',')} Mbps · Terpakai: ${snap.ccrUsedDownMbps.toFixed(1).replace('.', ',')} Mbps`,
            ],
            targetTab: 'overview',
            bypassQuietHours: true,
          });
        }
      } else {
        alertState.ispDownSince.delete(key);
        alertState.ispBadStreak.delete(key);
      }
    }
  }

  // 3) PPPoE offline & mass outage summary (ignore pre-existing offline baseline & muted/inactive keywords)
  if (
    snap.routers.ccr2004.reachable &&
    snap.pppoe.sessions.length > 0 &&
    (cfg.alerts.notifyPppoeOffline || cfg.alerts.notifyMassOutage || cfg.alerts.notifyRecovery)
  ) {
    const ignoredTerms = String(cfg.alerts.ignoredPppoeKeywords || '')
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    const isMutedPppoe = (s: LivePppoeSession) => {
      if (ignoredTerms.length === 0) return false;
      const hay = `${s.comment || ''} ${s.profile || ''}`.toLowerCase();
      return ignoredTerms.some((term) => hay.includes(term));
    };

    // Baseline pass on first boot so already-offline/inactive accounts never trigger fake "Gangguan Massal"
    if (!alertState.pppoeBaselineInitialized) {
      alertState.pppoeBaselineInitialized = true;
      for (const s of snap.pppoe.sessions) {
        if (s.status === 'offline') {
          alertState.pppoeBaselineOffline.add(s.username);
        } else {
          alertState.knownPppoeOnline.add(s.username);
        }
      }
    } else {
      const newlyOffline: LivePppoeSession[] = [];
      for (const s of snap.pppoe.sessions) {
        if (isMutedPppoe(s)) {
          alertState.pppoeOfflineSince.delete(s.username);
          alertState.pppoeAlerted.delete(s.username);
          continue;
        }
        if (s.status === 'offline') {
          // Skip accounts that were already offline at startup until they come online at least once
          if (alertState.pppoeBaselineOffline.has(s.username)) {
            continue;
          }
          if (!alertState.pppoeOfflineSince.has(s.username)) {
            alertState.pppoeOfflineSince.set(s.username, nowMs);
          }
          const downMin = (nowMs - (alertState.pppoeOfflineSince.get(s.username) || nowMs)) / 60000;
          const lastChg = alertState.pppoeLastChangeAt.get(s.username) || 0;
          const cooled = nowMs - lastChg >= cfg.alerts.flapCooldownMinutes * 60_000 || lastChg === 0;
          if (!alertState.pppoeAlerted.has(s.username) && downMin >= cfg.alerts.offlineDelayMinutes && cooled) {
            newlyOffline.push(s);
            alertState.pppoeAlerted.add(s.username);
            alertState.pppoeLastChangeAt.set(s.username, nowMs);
          }
        } else {
          alertState.pppoeBaselineOffline.delete(s.username);
          if (alertState.pppoeAlerted.has(s.username)) {
            const downMin = (nowMs - (alertState.pppoeOfflineSince.get(s.username) || nowMs)) / 60000;
            alertState.pppoeAlerted.delete(s.username);
            alertState.pppoeLastChangeAt.set(s.username, nowMs);
            if (cfg.alerts.notifyRecovery) {
              await emitAlert({
                alertKey: `pppoe:${s.username}:rec`,
                severity: 'info',
                category: 'pppoe',
                title: `🟢 Pelanggan Kembali Online`,
                lines: [`PPPoE: ${s.username}`, `IP baru: ${s.ipAddress || '—'}`, `Durasi offline: ${formatDurationMinutes(downMin)}`],
                targetTab: 'overview',
              });
            }
          }
          alertState.pppoeOfflineSince.delete(s.username);
          alertState.knownPppoeOnline.add(s.username);
        }
      }

      if (newlyOffline.length >= cfg.alerts.massOutageThreshold) {
        if (cfg.alerts.notifyMassOutage) {
          const sampleNames = newlyOffline.slice(0, 6).map((x) => x.username).join(', ');
          await emitAlert({
            alertKey: `mass:${Date.now()}`,
            severity: 'critical',
            category: 'mass-outage',
            title: `🔴 Gangguan Massal PPPoE (${newlyOffline.length} pelanggan)`,
            lines: [
              `Melewati ambang ${cfg.alerts.offlineDelayMinutes} menit (akun off sementara / nonaktif dikecualikan)`,
              `Akun: ${sampleNames}${newlyOffline.length > 6 ? '...' : ''}`,
            ],
            targetTab: 'overview',
            bypassQuietHours: true,
          });
        }
      } else if (cfg.alerts.notifyPppoeOffline && newlyOffline.length > 0) {
        for (const s of newlyOffline.slice(0, 3)) {
          await emitAlert({
            alertKey: `pppoe:${s.username}`,
            severity: 'warning',
            category: 'pppoe',
            title: `🔴 Pelanggan Offline`,
            lines: [`PPPoE: ${s.username}${s.comment ? ` (${s.comment})` : ''}`, `Durasi: > ${cfg.alerts.offlineDelayMinutes} menit`],
            targetTab: 'overview',
          });
        }
      }
    }
  }

  // 4) Daily digest once per day at configured WIB time
  if (cfg.alerts.dailyDigestEnabled && alertSender && cfg.alerts.telegramEnabled) {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Asia/Jakarta',
      }).formatToParts(new Date());
      const getPart = (t: string) => parts.find((p) => p.type === t)?.value || '';
      const dateKey = `${getPart('year')}-${getPart('month')}-${getPart('day')}`;
      const hm = `${getPart('hour')}:${getPart('minute')}`;
      if (hm === cfg.alerts.dailyDigestTime && lastDigestDateKey !== dateKey) {
        lastDigestDateKey = dateKey;
        await alertSender({
          title: '📊 Rekap Monitoring Harian',
          lines: [
            ...snap.ispUplinks.map((u) => {
              const dot = u.status !== 'normal' || u.packetLossPct >= 50 ? '🔴' : u.packetLossPct > 0 ? '🟡' : '🟢';
              return `${dot} ${u.name}: ${u.rxMbps.toFixed(1).replace('.', ',')} Mbps (loss ${u.packetLossPct}%)`;
            }),
            `RB4011 → CCR: ${snap.rbToCcrDownMbps.toFixed(1).replace('.', ',')} Mbps · Terpakai: ${snap.ccrUsedDownMbps.toFixed(1).replace('.', ',')} Mbps`,
            `🟢 Online: ${snap.pppoe.online}/${snap.pppoe.totalConfigured} · 🔴 Offline: ${snap.pppoe.offline} · 🟡 Isolir: ${snap.pppoe.isolir}`,
          ],
        });
      }
    } catch {
      // ignore digest clock failure
    }
  }
}

export async function pollNetworkNow(forceSaveSample = false): Promise<LiveNetworkSnapshot> {
  const nowPollMs = Date.now();
  const cfg = getNetworkConfig();
  const wgTunnel = await readWireGuardStatus(cfg.wgInterface);

  const rbPass = getRouterPassword('rb4011');
  const ccrPass = getRouterPassword('ccr2004');

  const rbStatus: LiveRouterStatus = {
    id: 'rb4011',
    name: 'RB4011 Edge',
    host: cfg.rb4011.host,
    reachable: false,
    cpuPct: 0,
    memoryPct: 0,
    uptime: '—',
    error: '',
    latencyMs: 0,
  };
  const ccrStatus: LiveRouterStatus = {
    id: 'ccr2004',
    name: 'CCR2004 Distribusi',
    host: cfg.ccr2004.host,
    reachable: false,
    cpuPct: 0,
    memoryPct: 0,
    uptime: '—',
    error: '',
    latencyMs: 0,
  };

  let isp1Rx = 0;
  let isp1Tx = 0;
  let isp1Loss = 0;
  let isp1Lat = 0;
  let isp2Rx = 0;
  let isp2Tx = 0;
  let isp2Loss = 0;
  let isp2Lat = 0;
  let rbToCcrDown = 0;
  let rbToCcrUp = 0;
  let ccrUsedDown = 0;
  let ccrUsedUp = 0;
  let cdataDown = 0;
  let cdataUp = 0;
  let distriDown = 0;
  let distriUp = 0;
  const sessions: LivePppoeSession[] = [];

  // Poll RB4011
  if (!rbPass) {
    rbStatus.error = 'Password API RB4011 belum diisi';
  } else {
    try {
      const rbBase = {
        host: cfg.rb4011.host,
        port: cfg.rb4011.port,
        useHttps: cfg.rb4011.useHttps,
        allowSelfSigned: cfg.rb4011.allowSelfSigned,
        username: cfg.rb4011.username,
        password: rbPass,
      };
      const shouldPing = forceSaveSample || nowPollMs - lastPingPollMs >= 20_000 || lastPingPollMs === 0;
      const [resInfo, trafficMap, ping1Res, ping2Res] = await Promise.all([
        fetchSystemResourceWithRetry(rbBase),
        fetchRouterTrafficMap(rbBase, 'rb4011', [
          cfg.rb4011.isp1Iface,
          cfg.rb4011.isp2Iface,
          cfg.rb4011.toCcrIface,
        ]),
        shouldPing
          ? probeIspPingWithCrossCheck(
              rbBase,
              cfg.rb4011.isp1CheckHost,
              cfg.rb4011.isp1Iface,
              cfg.alerts.ispLossPercentThreshold,
            )
          : Promise.resolve(null),
        shouldPing
          ? probeIspPingWithCrossCheck(
              rbBase,
              cfg.rb4011.isp2CheckHost,
              cfg.rb4011.isp2Iface,
              cfg.alerts.ispLossPercentThreshold,
            )
          : Promise.resolve(null),
      ]);

      rbStatus.reachable = true;
      rbStatus.latencyMs = resInfo.latencyMs;
      rbStatus.cpuPct = Number(resInfo.data?.['cpu-load'] || 0);
      rbStatus.memoryPct = parseMemoryPct(resInfo.data);
      rbStatus.uptime = String(resInfo.data?.uptime || '—');

      const tIsp1 = trafficMap.get(cfg.rb4011.isp1Iface.trim()) || { rxMbps: 0, txMbps: 0 };
      const tIsp2 = trafficMap.get(cfg.rb4011.isp2Iface.trim()) || { rxMbps: 0, txMbps: 0 };
      const tCcr = trafficMap.get(cfg.rb4011.toCcrIface.trim()) || { rxMbps: 0, txMbps: 0 };

      isp1Rx = tIsp1.rxMbps;
      isp1Tx = tIsp1.txMbps;
      isp2Rx = tIsp2.rxMbps;
      isp2Tx = tIsp2.txMbps;
      // On RB4011 ether10-TO CCR: TX to CCR = customer download; RX from CCR = customer upload
      rbToCcrDown = tCcr.txMbps;
      rbToCcrUp = tCcr.rxMbps;

      if (shouldPing) {
        if (ping1Res && ping1Res.valid) {
          cachedPing.isp1Loss = ping1Res.lossPct;
          cachedPing.isp1Lat = ping1Res.latencyMs;
          cachedPing.isp1AtMs = nowPollMs;
        }
        if (ping2Res && ping2Res.valid) {
          cachedPing.isp2Loss = ping2Res.lossPct;
          cachedPing.isp2Lat = ping2Res.latencyMs;
          cachedPing.isp2AtMs = nowPollMs;
        }
        lastPingPollMs = nowPollMs;
      }
      // Expire stale ping cache after 90s so an old spike never lingers forever if REST ping failed
      if (cachedPing.isp1AtMs > 0 && nowPollMs - cachedPing.isp1AtMs <= 90_000) {
        isp1Loss = cachedPing.isp1Loss;
        isp1Lat = cachedPing.isp1Lat;
      }
      if (cachedPing.isp2AtMs > 0 && nowPollMs - cachedPing.isp2AtMs <= 90_000) {
        isp2Loss = cachedPing.isp2Loss;
        isp2Lat = cachedPing.isp2Lat;
      }
    } catch (err: any) {
      rbStatus.error = err?.message || 'Gagal terhubung ke RB4011';
    }
  }

  // Poll CCR2004
  if (!ccrPass) {
    ccrStatus.error = 'Password API CCR2004 belum diisi';
  } else {
    try {
      const ccrBase = {
        host: cfg.ccr2004.host,
        port: cfg.ccr2004.port,
        useHttps: cfg.ccr2004.useHttps,
        allowSelfSigned: cfg.ccr2004.allowSelfSigned,
        username: cfg.ccr2004.username,
        password: ccrPass,
      };
      const shouldPollPppoe = forceSaveSample || nowPollMs - lastPppoePollMs >= 5_000 || lastPppoePollMs === 0;
      const [resInfo, trafficMap, activeRes, secretRes] = await Promise.all([
        fetchSystemResourceWithRetry(ccrBase),
        fetchRouterTrafficMap(ccrBase, 'ccr2004', [
          cfg.ccr2004.uplinkIface,
          cfg.ccr2004.cdataIface,
          cfg.ccr2004.distriIface,
        ]),
        shouldPollPppoe
          ? rosRestRequest({ ...ccrBase, path: '/ppp/active' }).catch(() => ({ data: [] }))
          : Promise.resolve(null),
        shouldPollPppoe
          ? rosRestRequest({ ...ccrBase, path: '/ppp/secret' }).catch(() => ({ data: [] }))
          : Promise.resolve(null),
      ]);

      ccrStatus.reachable = true;
      ccrStatus.latencyMs = resInfo.latencyMs;
      ccrStatus.cpuPct = Number(resInfo.data?.['cpu-load'] || 0);
      ccrStatus.memoryPct = parseMemoryPct(resInfo.data);
      ccrStatus.uptime = String(resInfo.data?.uptime || '—');

      const tCdata = trafficMap.get(cfg.ccr2004.cdataIface.trim()) || { rxMbps: 0, txMbps: 0 };
      const tDistri = trafficMap.get(cfg.ccr2004.distriIface.trim()) || { rxMbps: 0, txMbps: 0 };
      const tUp = trafficMap.get(cfg.ccr2004.uplinkIface.trim()) || { rxMbps: 0, txMbps: 0 };

      cdataDown = tCdata.txMbps;
      cdataUp = tCdata.rxMbps;
      distriDown = tDistri.txMbps;
      distriUp = tDistri.rxMbps;
      // Used on CCR2004 = combined OLT downstream traffic (fallback to uplink RX if OLTs unreadable)
      ccrUsedDown = Number((cdataDown + distriDown > 0 ? cdataDown + distriDown : tUp.rxMbps).toFixed(1));
      ccrUsedUp = Number((cdataUp + distriUp > 0 ? cdataUp + distriUp : tUp.txMbps).toFixed(1));

      if (shouldPollPppoe && activeRes && secretRes) {
        const activeArr = Array.isArray(activeRes.data) ? activeRes.data : [];
        const secretArr = Array.isArray(secretRes.data) ? secretRes.data : [];
        const activeMap = new Map<string, any>();
        for (const a of activeArr) {
          if (a?.name) activeMap.set(String(a.name), a);
        }
        const isoKey = cfg.ccr2004.isolirProfileKeyword.toLowerCase();
        const nextSessions: LivePppoeSession[] = [];
        for (const sec of secretArr) {
          const username = String(sec?.name || '');
          if (!username || String(sec?.disabled || 'false') === 'true') continue;
          const act = activeMap.get(username);
          const profile = String(sec?.profile || '');
          const isIsolir = isoKey && profile.toLowerCase().includes(isoKey);
          nextSessions.push({
            username,
            ipAddress: act ? String(act.address || '—') : '—',
            macAddress: act ? String(act['caller-id'] || '') : '',
            profile,
            uptime: act ? String(act.uptime || 'Aktif') : 'Offline',
            status: isIsolir ? 'isolir' : act ? 'online' : 'offline',
            comment: String(sec?.comment || ''),
          });
        }
        cachedSessions = nextSessions;
        lastPppoePollMs = nowPollMs;
      }
      sessions.push(...cachedSessions);
    } catch (err: any) {
      ccrStatus.error = err?.message || 'Gagal terhubung ke CCR2004';
      if (cachedSessions.length > 0) sessions.push(...cachedSessions);
    }
  }

  const onlineCount = sessions.filter((s) => s.status === 'online').length;
  const offlineCount = sessions.filter((s) => s.status === 'offline').length;
  const isolirCount = sessions.filter((s) => s.status === 'isolir').length;

  const isp1Status: LiveIspSnapshot['status'] =
    isp1Loss >= 100 ? 'down' : isp1Loss >= cfg.alerts.ispLossPercentThreshold ? 'loss' : 'normal';
  const isp2Status: LiveIspSnapshot['status'] =
    isp2Loss >= 100 ? 'down' : isp2Loss >= cfg.alerts.ispLossPercentThreshold ? 'loss' : 'normal';

  const isp1Hist = getRecentRxHistory('isp1_rx_mbps');
  const isp2Hist = getRecentRxHistory('isp2_rx_mbps');
  isp1Hist.push(Math.round(isp1Rx));
  isp2Hist.push(Math.round(isp2Rx));

  // Probe all configured OLTs at most every 15s (or immediately when forced)
  const shouldPollOlts = forceSaveSample || nowPollMs - lastOltPollMs >= 15_000 || cachedOltStatuses.length === 0;
  let oltStatuses = cachedOltStatuses;
  if (shouldPollOlts) {
    const shouldWalkOnus = forceSaveSample || nowPollMs - lastOltOnuWalkMs >= 60_000 || lastOltOnuWalkMs === 0;
    let anyOnuWalkSucceeded = false;
    let anyOnuWalkEnabled = false;
    oltStatuses = await Promise.all(
      (cfg.olts || []).map(async (olt) => {
        const comm = getOltCommunity(olt.id);
        const base = await probeOltDevice(olt, comm);
        const vendorLow = olt.vendor.toLowerCase();
        const isOnuWalkSupported = vendorLow === 'vsol' || vendorLow === 'hioso';
        if (base.enabled && base.snmpOk && isOnuWalkSupported && shouldWalkOnus) {
          anyOnuWalkEnabled = true;
          const prev = cachedOltOnuMap.get(olt.id);
          const walk =
            vendorLow === 'hioso'
              ? await probeHiosoEponOnus(olt, comm).catch(() => null)
              : await probeVsolEponOnus(olt, comm).catch(() => null);
          if (walk && walk.onus.length > 0) {
            // If walk was significantly smaller than previous cache (< 50%), keep previous cache to avoid flickering
            if (prev && prev.onus.length > 0 && walk.onus.length < prev.onus.length * 0.5) {
              // Keep last good snapshot, don't clobber
            } else {
              // Merge previous rxDbm/name only when current walk missed them on online ONUs (partial SNMP drop)
              if (prev && prev.onus.length > 0 && walk.stats.rxCount < prev.onus.length * 0.35) {
                const prevByKey = new Map(prev.onus.map((o) => [`${o.ponPort}.${o.onuId}`, o]));
                const mergedOnus = walk.onus.map((o) => {
                  const p = prevByKey.get(`${o.ponPort}.${o.onuId}`);
                  if (!p) return o;
                  return {
                    ...o,
                    name: o.name.startsWith('ONU ') && p.name && !p.name.startsWith('ONU ') ? p.name : o.name,
                    macAddress: o.macAddress || p.macAddress,
                    rxDbm: o.status === 'online' && o.rxDbm === null && p.rxDbm !== null ? p.rxDbm : o.rxDbm,
                  };
                });
                cachedOltOnuMap.set(olt.id, {
                  ponPorts: walk.ponPorts,
                  onus: mergedOnus,
                  onuNote: walk.onuNote,
                });
              } else {
                cachedOltOnuMap.set(olt.id, {
                  ponPorts: walk.ponPorts,
                  onus: walk.onus,
                  onuNote: walk.onuNote,
                });
              }
              anyOnuWalkSucceeded = true;
            }
          } else if (walk && (!prev || prev.onus.length === 0)) {
            cachedOltOnuMap.set(olt.id, {
              ponPorts: walk.ponPorts,
              onus: walk.onus,
              onuNote: walk.onuNote,
            });
          }
        }
        const extra = cachedOltOnuMap.get(olt.id);
        return {
          ...base,
          ponPorts: extra?.ponPorts || [],
          onus: extra?.onus || [],
          onuNote: extra?.onuNote || '',
        };
      }),
    );
    if (shouldWalkOnus && (!anyOnuWalkEnabled || anyOnuWalkSucceeded)) {
      lastOltOnuWalkMs = nowPollMs;
    }
    cachedOltStatuses = oltStatuses;
    lastOltPollMs = nowPollMs;
  }

  const snapshot: LiveNetworkSnapshot = {
    updatedAt: new Date().toISOString(),
    lastError: [rbStatus.error, ccrStatus.error].filter(Boolean).join(' | '),
    ispUplinks: [
      {
        id: 'isp1-ion',
        name: cfg.rb4011.isp1Label,
        iface: cfg.rb4011.isp1Iface,
        checkHosts: cfg.rb4011.isp1CheckHost,
        capacityMbps: cfg.rb4011.isp1CapacityMbps,
        rxMbps: isp1Rx,
        txMbps: isp1Tx,
        latencyMs: isp1Lat,
        packetLossPct: isp1Loss,
        status: isp1Status,
        rxHistory: isp1Hist.slice(-8),
      },
      {
        id: 'isp2-bb',
        name: cfg.rb4011.isp2Label,
        iface: cfg.rb4011.isp2Iface,
        checkHosts: cfg.rb4011.isp2CheckHost,
        capacityMbps: cfg.rb4011.isp2CapacityMbps,
        rxMbps: isp2Rx,
        txMbps: isp2Tx,
        latencyMs: isp2Lat,
        packetLossPct: isp2Loss,
        status: isp2Status,
        rxHistory: isp2Hist.slice(-8),
      },
    ],
    rbToCcrDownMbps: rbToCcrDown,
    rbToCcrUpMbps: rbToCcrUp,
    ccrUsedDownMbps: ccrUsedDown,
    ccrUsedUpMbps: ccrUsedUp,
    ccrByLink: [
      { label: 'OLT C-Data GPON', iface: cfg.ccr2004.cdataIface, downMbps: cdataDown, upMbps: cdataUp },
      { label: 'OLT-Distri (HiOSO & VSOL)', iface: cfg.ccr2004.distriIface, downMbps: distriDown, upMbps: distriUp },
    ],
    routers: {
      rb4011: rbStatus,
      ccr2004: ccrStatus,
    },
    olts: oltStatuses,
    wgTunnel,
    pppoe: {
      totalConfigured: sessions.length,
      online: onlineCount,
      offline: offlineCount,
      isolir: isolirCount,
      sessions,
    },
  };

  lastSnapshot = snapshot;

  // Append to in-memory live traffic ring buffer (max 60 points for smooth real-time charts)
  if (rbStatus.reachable || ccrStatus.reachable) {
    let timeLabel = '';
    try {
      timeLabel = new Intl.DateTimeFormat('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
        timeZone: 'Asia/Jakarta',
      }).format(new Date());
    } catch {
      const d = new Date();
      timeLabel = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
    }
    liveTrafficRing.push({
      time: timeLabel,
      isp1: isp1Rx,
      isp2: isp2Rx,
      sent: rbToCcrDown,
      used: ccrUsedDown,
    });
    if (liveTrafficRing.length > 60) {
      liveTrafficRing.splice(0, liveTrafficRing.length - 60);
    }
  }

  // Save sample to SQLite every ~15s (or when forced) so live charts move smoothly
  const nowMs = Date.now();
  if ((rbStatus.reachable || ccrStatus.reachable) && (forceSaveSample || nowMs - lastSamplePersistMs >= 15_000)) {
    lastSamplePersistMs = nowMs;
    try {
      const db = getDb();
      db.prepare(
        `INSERT INTO network_traffic_samples (
          isp1_rx_mbps, isp1_tx_mbps, isp1_loss_pct, isp1_latency_ms, isp1_status,
          isp2_rx_mbps, isp2_tx_mbps, isp2_loss_pct, isp2_latency_ms, isp2_status,
          rb_to_ccr_down_mbps, rb_to_ccr_up_mbps, ccr_used_down_mbps, ccr_used_up_mbps,
          pppoe_online, pppoe_offline, pppoe_isolir, wg_handshake_sec
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        isp1Rx,
        isp1Tx,
        isp1Loss,
        isp1Lat,
        isp1Status,
        isp2Rx,
        isp2Tx,
        isp2Loss,
        isp2Lat,
        isp2Status,
        rbToCcrDown,
        rbToCcrUp,
        ccrUsedDown,
        ccrUsedUp,
        onlineCount,
        offlineCount,
        isolirCount,
        wgTunnel.handshakeSecondsAgo,
      );
      if (nowMs - lastPruneMs >= 60 * 60_000) {
        lastPruneMs = nowMs;
        db.prepare(`DELETE FROM network_traffic_samples WHERE recorded_at < datetime('now', '-7 days')`).run();
      }
    } catch {
      // ignore persistence error
    }
  }

  if (cfg.enabled) {
    await evaluateAlerts(cfg, snapshot);
  }

  return snapshot;
}

export async function testNetworkConnections() {
  const snap = await pollNetworkNow(false);
  const anyOltOk = snap.olts.some((o) => o.enabled && o.reachable);
  return {
    ok:
      snap.routers.rb4011.reachable ||
      snap.routers.ccr2004.reachable ||
      anyOltOk ||
      snap.wgTunnel.status === 'terhubung',
    rb4011: snap.routers.rb4011,
    ccr2004: snap.routers.ccr2004,
    olts: snap.olts,
    wgTunnel: snap.wgTunnel,
    updatedAt: snap.updatedAt,
  };
}

export function getNetworkStatusPayload() {
  const pub = getPublicNetworkConfig();
  const db = getDb();
  const alerts = db
    .prepare(
      `SELECT id, alert_key, severity, category, title, detail, target_tab, is_resolved, notified_telegram, created_at, resolved_at
       FROM network_alerts ORDER BY is_resolved ASC, id DESC LIMIT 30`,
    )
    .all();
  const history = db
    .prepare(
      `SELECT recorded_at, isp1_rx_mbps, isp2_rx_mbps, rb_to_ccr_down_mbps, ccr_used_down_mbps, pppoe_online, pppoe_offline
       FROM network_traffic_samples ORDER BY id DESC LIMIT 240`,
    )
    .all()
    .reverse();
  const auditLogs = db
    .prepare(
      `SELECT id, actor_name, action, target, ip_address, note, created_at
       FROM network_audit_logs ORDER BY id DESC LIMIT 20`,
    )
    .all();

  const anyOltReachable = Boolean(lastSnapshot?.olts?.some((o) => o.enabled && o.reachable));
  if (
    pub.config.enabled &&
    lastSnapshot &&
    (lastSnapshot.routers.rb4011.reachable || lastSnapshot.routers.ccr2004.reachable || anyOltReachable)
  ) {
    hasEverConnectedLive = true;
  }
  const isLive = pub.config.enabled && Boolean(lastSnapshot && (hasEverConnectedLive || anyOltReachable));

  return {
    mode: isLive ? 'live' : 'preview',
    ...pub,
    snapshot: lastSnapshot,
    liveSeries: liveTrafficRing.slice(-60),
    alerts,
    history,
    auditLogs,
  };
}

export function resolveNetworkAlert(id: number, actorId: number, actorName: string) {
  const db = getDb();
  db.prepare(`UPDATE network_alerts SET is_resolved = 1, resolved_at = datetime('now') WHERE id = ?`).run(id);
  logNetworkAudit({ actorId, actorName, action: 'RESOLVE_ALERT', target: `alert:${id}` });
}

export function formatNetworkBotReply(command: string, arg = ''): { title: string; lines: string[] } | null {
  const snap = lastSnapshot;
  const cfg = getNetworkConfig();
  if (!cfg.enabled || !snap) {
    if (['/isp', '/olt', '/redaman', '/offline', '/rekap', '/isolir', '/cek'].includes(command)) {
      return {
        title: 'Monitoring Belum Aktif',
        lines: [
          'Koneksi live RB4011/CCR2004/OLT belum diaktifkan.',
          'Buka menu Monitoring → Sinkron & Tunnel → Koneksi Server untuk mengisi IP/user/password API read-only & SNMP lalu aktifkan monitoring.',
        ],
      };
    }
    return null;
  }

  const fmtDbm = (v: number | null | undefined) =>
    v === null || v === undefined ? '—' : `${v.toFixed(1).replace('.', ',')} dBm`;

  if (command === '/olt') {
    const enabledOlts = (snap.olts || []).filter((o) => o.enabled);
    if (enabledOlts.length === 0) {
      return {
        title: 'Status 3 OLT',
        lines: ['Belum ada OLT yang diaktifkan. Atur IP & community SNMP read-only di menu Monitoring → Sinkron & Tunnel → Koneksi Server.'],
      };
    }
    const onlineCount = enabledOlts.filter((o) => o.reachable).length;
    const hdrDot = onlineCount === enabledOlts.length ? '🟢' : onlineCount === 0 ? '🔴' : '🟡';
    const lines: string[] = [];
    for (const o of enabledOlts) {
      if (!o.reachable) {
        lines.push(`🔴 ${o.name} (${o.host}): DOWN (${o.error || 'Timeout'})`);
        continue;
      }
      lines.push(
        `${o.snmpOk ? '🟢' : '🟡'} ${o.name} (${o.host}): NYALA · ${o.latencyMs} ms · Web:${o.webPortOpen ? 'OK' : '—'} · SNMP:${o.snmpOk ? `OK (up ${o.uptime})` : '—'}`,
      );
      if (o.ponPorts && o.ponPorts.length > 0) {
        for (const p of o.ponPorts) {
          const off = Math.max(0, p.onuTotal - p.onuOnline);
          const pDot = p.condition === 'los' ? '🔴' : p.condition === 'warning' ? '🟡' : '🟢';
          lines.push(
            `   ${pDot} ${p.portLabel}: ${p.onuOnline}/${p.onuTotal} online${off > 0 ? ` (${off} off)` : ''} · avg ${fmtDbm(p.avgRxDbm)} · terlemah ${fmtDbm(p.worstRxDbm)}`,
          );
        }
      }
    }
    lines.push('Tip: ketik /redaman untuk daftar sinyal lemah/kritis.');
    return {
      title: `${hdrDot} Status OLT (${onlineCount}/${enabledOlts.length} Online)`,
      lines,
    };
  }

  if (command === '/redaman') {
    const enabledOlts = (snap.olts || []).filter((o) => o.enabled);
    const oltsWithOnus = enabledOlts.filter((o) => (o.onus || []).length > 0);
    const multiOlt = oltsWithOnus.length > 1;
    const shortOlt = (name: string) => name.replace(/^OLT\s+/i, '').replace(/\s+(EPON|GPON)$/i, '');
    const allOnus: Array<{ oltId: string; oltName: string; ponPort: number; portLabel: string; name: string; macAddress: string; status: 'online' | 'offline'; rxDbm: number | null }> = [];
    for (const o of enabledOlts) {
      for (const u of o.onus || []) {
        allOnus.push({
          oltId: o.id,
          oltName: o.name,
          ponPort: u.ponPort,
          portLabel: u.portLabel,
          name: u.name,
          macAddress: u.macAddress,
          status: u.status,
          rxDbm: u.rxDbm,
        });
      }
    }
    if (allOnus.length === 0) {
      return {
        title: '📡 Redaman OLT',
        lines: [
          'Belum ada data redaman ONU terbaca dari SNMP OLT.',
          'Pastikan OLT aktif, community SNMP read-only terisi, dan tunggu polling pertama selesai.',
        ],
      };
    }

    const fmtLoc = (u: { oltName: string; portLabel: string }) =>
      multiOlt ? `${shortOlt(u.oltName)} ${u.portLabel}` : u.portLabel;

    const rawArg = arg.trim();
    const lowArg = rawArg.toLowerCase();
    const ponMatch = lowArg.match(/^(?:pon\s*)?(\d+)$/);

    if (ponMatch) {
      const targetPon = Number(ponMatch[1]);
      const ponList = allOnus.filter((u) => u.ponPort === targetPon);
      if (ponList.length === 0) {
        return { title: `📡 Redaman PON ${targetPon}`, lines: [`Tidak ada data ONU pada PON ${targetPon}.`] };
      }
      const onCnt = ponList.filter((u) => u.status === 'online').length;
      const weakList = ponList
        .filter((u) => u.status === 'online' && u.rxDbm !== null && u.rxDbm <= -25)
        .sort((a, b) => (a.rxDbm ?? 0) - (b.rxDbm ?? 0));
      const offList = ponList.filter((u) => u.status === 'offline');
      const lines = [
        `Total: ${onCnt}/${ponList.length} online · ${weakList.length} lemah (≤ -25) · ${offList.length} offline`,
      ];
      if (weakList.length > 0) {
        lines.push('— Sinyal Lemah/Kritis —');
        for (const u of weakList.slice(0, 15)) {
          const dot = (u.rxDbm ?? 0) <= -30 ? '🔴' : '🟡';
          lines.push(`${dot} ${u.name}: ${fmtDbm(u.rxDbm)} (${fmtLoc(u)})`);
        }
      }
      if (offList.length > 0) {
        lines.push(`— Offline (${offList.length}) —`);
        for (const u of offList.slice(0, 10)) {
          lines.push(`🔴 ${u.name} (${fmtLoc(u)}${u.macAddress ? ` · ${u.macAddress}` : ''})`);
        }
      }
      if (weakList.length === 0 && offList.length === 0) {
        lines.push('🟢 Semua ONU pada port ini online dengan sinyal normal.');
      }
      return { title: `📡 Redaman PON ${targetPon}`, lines };
    }

    if (rawArg) {
      const matches = allOnus.filter(
        (u) =>
          u.name.toLowerCase().includes(lowArg) ||
          u.macAddress.toLowerCase().includes(lowArg) ||
          u.oltName.toLowerCase().includes(lowArg),
      );
      if (matches.length === 0) {
        return {
          title: '📡 Redaman OLT',
          lines: [`ONU "${rawArg}" tidak ditemukan. Coba: /redaman, /redaman pon1, atau /redaman <nama/mac>.`],
        };
      }
      return {
        title: `📡 Redaman "${rawArg}" (${matches.length})`,
        lines: matches.slice(0, 20).map((u) => {
          const dot = u.status === 'offline' ? '🔴' : u.rxDbm !== null && u.rxDbm <= -30 ? '🔴' : u.rxDbm !== null && u.rxDbm <= -25 ? '🟡' : '🟢';
          const lbl = u.status === 'offline' ? 'OFFLINE' : fmtDbm(u.rxDbm);
          return `${dot} ${u.name} (${fmtLoc(u)}): ${lbl}${u.macAddress ? ` · ${u.macAddress}` : ''}`;
        }),
      };
    }

    const onlineCnt = allOnus.filter((u) => u.status === 'online').length;
    const offlineCnt = allOnus.length - onlineCnt;
    const weakOnus = allOnus
      .filter((u) => u.status === 'online' && u.rxDbm !== null && u.rxDbm <= -25)
      .sort((a, b) => (a.rxDbm ?? 0) - (b.rxDbm ?? 0));
    const lines: string[] = [
      `Ringkasan: ${onlineCnt}/${allOnus.length} online · ${weakOnus.length} lemah (≤ -25 dBm) · ${offlineCnt} offline`,
    ];
    for (const o of enabledOlts) {
      for (const p of o.ponPorts || []) {
        const pWeak = allOnus.filter((u) => u.oltId === o.id && u.portLabel === p.portLabel && u.status === 'online' && u.rxDbm !== null && u.rxDbm <= -25).length;
        const pDot = p.condition === 'los' ? '🔴' : p.condition === 'warning' ? '🟡' : '🟢';
        const pLabel = multiOlt ? `${shortOlt(o.name)} ${p.portLabel}` : p.portLabel;
        lines.push(`${pDot} ${pLabel}: ${p.onuOnline}/${p.onuTotal} · lemah ${pWeak} · terlemah ${fmtDbm(p.worstRxDbm)}`);
      }
    }
    if (weakOnus.length > 0) {
      lines.push('— 12 Sinyal Terlemah —');
      for (const u of weakOnus.slice(0, 12)) {
        const dot = (u.rxDbm ?? 0) <= -30 ? '🔴' : '🟡';
        lines.push(`${dot} ${u.name} (${fmtLoc(u)}): ${fmtDbm(u.rxDbm)}`);
      }
    } else {
      lines.push('🟢 Tidak ada ONU online dengan redaman ≤ -25 dBm.');
    }
    lines.push('Filter: /redaman pon1 · /redaman <nama/mac>');
    return { title: '📡 Monitoring Redaman OLT', lines };
  }

  if (command === '/isp') {
    const rbOk = snap.routers.rb4011.reachable;
    const ccrOk = snap.routers.ccr2004.reachable;
    if (!rbOk) {
      return {
        title: '🔴 RB4011 Belum Terhubung',
        lines: [
          `Alasan: ${snap.routers.rb4011.error || 'Timeout / API belum siap'}`,
          `${ccrOk ? '🟢' : '🔴'} CCR2004: ${
            ccrOk
              ? `OK · CPU ${snap.routers.ccr2004.cpuPct}% · Terpakai ${snap.ccrUsedDownMbps.toFixed(1).replace('.', ',')} Mbps · PPPoE ${snap.pppoe.online}/${snap.pppoe.totalConfigured}`
              : snap.routers.ccr2004.error || 'Belum terhubung'
          }`,
          `${snap.wgTunnel.status === 'terhubung' ? '🟢' : '🔴'} WireGuard: ${snap.wgTunnel.status} (${snap.wgTunnel.handshakeSecondsAgo >= 0 ? `${snap.wgTunnel.handshakeSecondsAgo} dtk lalu` : '—'})`,
          'Cek user API read-only (policy: read,api,rest-api), password, & nama interface di Monitoring → Sinkron & Tunnel → Koneksi Server.',
        ],
      };
    }
    const downList = snap.ispUplinks.filter((u) => u.status !== 'normal');
    const warnList = snap.ispUplinks.filter((u) => u.status === 'normal' && u.packetLossPct > 0);
    const hdr =
      downList.length > 0
        ? `🔴 Status 2 ISP (Gangguan: ${downList.map((d) => d.name).join(', ')})`
        : warnList.length > 0
        ? `🟡 Status 2 ISP (Loss Ringan)`
        : '🟢 Status 2 ISP & CCR2004 (Normal)';
    return {
      title: hdr,
      lines: [
        ...snap.ispUplinks.map((u) => {
          const dot = u.status !== 'normal' || u.packetLossPct >= 50 ? '🔴' : u.packetLossPct > 0 ? '🟡' : '🟢';
          return `${dot} ${u.name}: ${u.rxMbps.toFixed(1).replace('.', ',')} ↓ / ${u.txMbps.toFixed(1).replace('.', ',')} ↑ Mbps · loss ${u.packetLossPct}% · ${u.latencyMs} ms`;
        }),
        `Kirim RB4011 → CCR2004: ${snap.rbToCcrDownMbps.toFixed(1).replace('.', ',')} Mbps`,
        ccrOk
          ? `Terpakai CCR2004: ${snap.ccrUsedDownMbps.toFixed(1).replace('.', ',')} Mbps`
          : `🔴 CCR2004: ${snap.routers.ccr2004.error || 'Belum terhubung'}`,
        `${snap.wgTunnel.status === 'terhubung' ? '🟢' : '🔴'} WireGuard: ${snap.wgTunnel.status} (${snap.wgTunnel.handshakeSecondsAgo >= 0 ? `${snap.wgTunnel.handshakeSecondsAgo} dtk lalu` : '—'})`,
      ],
    };
  }

  if (command === '/offline') {
    if (!snap.routers.ccr2004.reachable) {
      return {
        title: '🔴 CCR2004 Belum Terhubung',
        lines: [
          `Alasan: ${snap.routers.ccr2004.error || 'Timeout / API belum siap'}`,
          'Isi user/password API read-only CCR2004 (20.20.0.2) di Monitoring → Sinkron & Tunnel → Koneksi Server.',
        ],
      };
    }
    const off = snap.pppoe.sessions.filter((s) => s.status === 'offline');
    return {
      title: off.length === 0 ? '🟢 PPPoE Offline (0)' : `🔴 PPPoE Offline (${off.length} pelanggan)`,
      lines:
        off.length === 0
          ? ['🟢 Semua sesi PPPoE aktif!']
          : off.slice(0, 20).map((s) => `🔴 ${s.username}${s.comment ? ` (${s.comment})` : ''}`),
    };
  }

  if (command === '/isolir') {
    if (!snap.routers.ccr2004.reachable) {
      return {
        title: '🔴 CCR2004 Belum Terhubung',
        lines: [`Alasan: ${snap.routers.ccr2004.error || 'Timeout / API belum siap'}`],
      };
    }
    const iso = snap.pppoe.sessions.filter((s) => s.status === 'isolir');
    return {
      title: iso.length === 0 ? '🟢 Akun Profil Isolir (0)' : `🟡 Akun Profil Isolir (${iso.length})`,
      lines: iso.length === 0 ? ['🟢 Tidak ada akun isolir saat ini.'] : iso.slice(0, 20).map((s) => `🟡 ${s.username} (${s.profile})`),
    };
  }

  if (command === '/cek') {
    const term = arg.trim().toLowerCase();
    if (!term) {
      return { title: 'Format perintah', lines: ['Ketik: /cek <nama atau username PPPoE>'] };
    }
    const found = snap.pppoe.sessions.find(
      (s) => s.username.toLowerCase().includes(term) || s.comment.toLowerCase().includes(term),
    );
    const onuMatches = (snap.olts || [])
      .filter((o) => o.enabled)
      .flatMap((o) => (o.onus || []).map((u) => ({ oltName: o.name, ...u })))
      .filter(
        (u) =>
          u.name.toLowerCase().includes(term) ||
          u.macAddress.toLowerCase().includes(term) ||
          (found?.macAddress && u.macAddress && u.macAddress.toUpperCase() === found.macAddress.toUpperCase()),
      );

    if (!found && onuMatches.length === 0) {
      return { title: 'Tidak ditemukan', lines: [`"${arg.trim()}" tidak ditemukan di PPPoE CCR2004 maupun ONU OLT.`] };
    }

    const lines: string[] = [];
    if (found) {
      const dot = found.status === 'online' ? '🟢' : found.status === 'isolir' ? '🟡' : '🔴';
      lines.push(`${dot} PPPoE: ${found.username} — ${found.status.toUpperCase()} (${found.uptime})`);
      lines.push(`IP: ${found.ipAddress} · Profil: ${found.profile}`);
      if (found.comment) lines.push(`Keterangan: ${found.comment}`);
    }
    if (onuMatches.length > 0) {
      for (const u of onuMatches.slice(0, 3)) {
        const oDot =
          u.status === 'offline' ? '🔴' : u.rxDbm !== null && u.rxDbm <= -30 ? '🔴' : u.rxDbm !== null && u.rxDbm <= -25 ? '🟡' : '🟢';
        lines.push(
          `${oDot} ${u.oltName} ${u.portLabel}: ${u.name} · ${u.status === 'offline' ? 'OFFLINE' : fmtDbm(u.rxDbm)}${u.macAddress ? ` (${u.macAddress})` : ''}`,
        );
      }
    }
    const hdrDot = found
      ? found.status === 'online'
        ? '🟢'
        : found.status === 'isolir'
        ? '🟡'
        : '🔴'
      : onuMatches[0]?.status === 'online'
      ? '🟢'
      : '🔴';
    return {
      title: `${hdrDot} Cek Pelanggan: ${found ? found.username : onuMatches[0].name}`,
      lines,
    };
  }

  if (command === '/rekap') {
    const rbOk = snap.routers.rb4011.reachable;
    const ccrOk = snap.routers.ccr2004.reachable;
    return {
      title: !rbOk && !ccrOk ? '🔴 Rekap Monitoring (Router Belum Terhubung)' : '📊 Rekap Monitoring Real-Time',
      lines: [
        ...(rbOk
          ? snap.ispUplinks.map((u) => {
              const dot = u.status !== 'normal' || u.packetLossPct >= 50 ? '🔴' : u.packetLossPct > 0 ? '🟡' : '🟢';
              return `${dot} ${u.name}: ${u.rxMbps.toFixed(1).replace('.', ',')} Mbps (loss ${u.packetLossPct}%)`;
            })
          : [`🔴 RB4011: ${snap.routers.rb4011.error || 'Tidak terhubung'}`]),
        rbOk ? `Kirim → CCR: ${snap.rbToCcrDownMbps.toFixed(1).replace('.', ',')} Mbps · Terpakai: ${snap.ccrUsedDownMbps.toFixed(1).replace('.', ',')} Mbps` : '',
        ccrOk
          ? `🟢 Online: ${snap.pppoe.online}/${snap.pppoe.totalConfigured} · 🔴 Offline: ${snap.pppoe.offline} · 🟡 Isolir: ${snap.pppoe.isolir}`
          : `🔴 CCR2004: ${snap.routers.ccr2004.error || 'Tidak terhubung'}`,
        `${rbOk ? '🟢' : '🔴'} RB4011: ${rbOk ? `OK (CPU ${snap.routers.rb4011.cpuPct}%)` : 'DOWN'} · ${ccrOk ? '🟢' : '🔴'} CCR2004: ${ccrOk ? `OK (CPU ${snap.routers.ccr2004.cpuPct}%)` : 'DOWN'}`,
      ].filter(Boolean),
    };
  }

  return null;
}

export function stopNetworkMonitorScheduler() {
  if (startupPollTimer) {
    clearTimeout(startupPollTimer);
    startupPollTimer = null;
  }
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  isPolling = false;
  pollStartedAtMs = 0;
}

export function startNetworkMonitorScheduler() {
  stopNetworkMonitorScheduler();
  const cfg = getNetworkConfig();
  if (!cfg.enabled) return;

  const run = () => {
    const now = Date.now();
    if (isPolling) {
      // Safety watchdog: never let a single hung socket freeze network monitoring permanently
      if (pollStartedAtMs > 0 && now - pollStartedAtMs > 90_000) {
        console.error('Network monitor poll stuck > 90s — releasing lock for next cycle');
        isPolling = false;
        pollStartedAtMs = 0;
      } else {
        return;
      }
    }
    isPolling = true;
    pollStartedAtMs = now;
    pollNetworkNow(false)
      .catch((err) => {
        console.error('Network monitor poll error:', err?.message || err);
      })
      .finally(() => {
        isPolling = false;
        pollStartedAtMs = 0;
      });
  };

  // Run first check after short delay, then on configured interval (minimum 5s for stability)
  startupPollTimer = setTimeout(run, 1500);
  pollTimer = setInterval(run, Math.max(5, cfg.pollIntervalSeconds) * 1000);
}
