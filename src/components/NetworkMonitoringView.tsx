import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  Bell,
  BellOff,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Info,
  Link2,
  Lock,
  MessageSquare,
  Pause,
  Radio,
  RefreshCw,
  RotateCw,
  Router,
  Search,
  Send,
  Server,
  ShieldCheck,
  Signal,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import {
  DEFAULT_TELEGRAM_CONFIG,
  INITIAL_BANDWIDTH_SERIES,
  INITIAL_CCR_BANDWIDTH,
  INITIAL_DEVICES,
  INITIAL_ISP_UPLINKS,
  INITIAL_MODEM_AUDIT,
  INITIAL_NETWORK_ALERTS,
  INITIAL_OLTS,
  INITIAL_OLT_PORTS,
  INITIAL_PPPOE_CLIENTS,
  INITIAL_TELEGRAM_MESSAGES,
  INITIAL_UNREGISTERED_PPPOE,
  INITIAL_WG_TUNNEL,
  type BandwidthTimeframe,
  type CcrBandwidthState,
  type DisconnectCause,
  type IspUplinkItem,
  type ModemAuditItem,
  type NetworkAlertItem,
  type NetworkDeviceItem,
  type OltPortItem,
  type PppoeClientPreview,
  type PppoeStatus,
  type TelegramChatMessage,
  type TelegramConfigState,
  type UnregisteredPppoeItem,
  type WgTunnelState,
} from './networkPreviewData.ts';

type NetworkTab = 'overview' | 'pppoe' | 'remote' | 'olt' | 'sync' | 'telegram';
type PppoeFilter = 'all' | PppoeStatus | 'weak' | 'issue';
type SortKey = 'name' | 'rx' | 'offline' | 'bandwidth';
type SortDir = 'asc' | 'desc';

interface OltColorTheme {
  key: 'cdata' | 'hioso' | 'vsol' | 'other';
  label: string;
  dot: string;
  card: string;
  accentLeft: string;
  ringSelected: string;
  text: string;
  rowHover: string;
  badgeBorder: string;
}

function getOltColorTheme(ref: string | undefined | null): OltColorTheme {
  const s = (ref || '').toLowerCase();
  if (s.includes('hioso')) {
    return {
      key: 'hioso',
      label: 'HiOSO',
      dot: 'bg-violet-600 dark:bg-violet-400',
      card: 'bg-violet-50/85 dark:bg-violet-950/30 border-violet-300 dark:border-violet-800 border-l-4 border-l-violet-600 dark:border-l-violet-400',
      accentLeft: 'border-l-4 border-l-violet-600 dark:border-l-violet-400',
      ringSelected: 'ring-2 ring-violet-600/45 dark:ring-violet-400/55',
      text: 'text-violet-800 dark:text-violet-300',
      rowHover: 'hover:bg-violet-50/70 dark:hover:bg-violet-950/25',
      badgeBorder: 'border-violet-300 dark:border-violet-700 bg-violet-50/80 dark:bg-violet-950/35 text-violet-900 dark:text-violet-200',
    };
  }
  if (s.includes('vsol')) {
    return {
      key: 'vsol',
      label: 'VSOL',
      dot: 'bg-teal-600 dark:bg-teal-400',
      card: 'bg-teal-50/85 dark:bg-teal-950/30 border-teal-300 dark:border-teal-800 border-l-4 border-l-teal-600 dark:border-l-teal-400',
      accentLeft: 'border-l-4 border-l-teal-600 dark:border-l-teal-400',
      ringSelected: 'ring-2 ring-teal-600/45 dark:ring-teal-400/55',
      text: 'text-teal-800 dark:text-teal-300',
      rowHover: 'hover:bg-teal-50/70 dark:hover:bg-teal-950/25',
      badgeBorder: 'border-teal-300 dark:border-teal-700 bg-teal-50/80 dark:bg-teal-950/35 text-teal-900 dark:text-teal-200',
    };
  }
  if (s.includes('cdata') || s.includes('c-data')) {
    return {
      key: 'cdata',
      label: 'C-Data',
      dot: 'bg-sky-600 dark:bg-sky-400',
      card: 'bg-sky-50/85 dark:bg-sky-950/30 border-sky-300 dark:border-sky-800 border-l-4 border-l-sky-600 dark:border-l-sky-400',
      accentLeft: 'border-l-4 border-l-sky-600 dark:border-l-sky-400',
      ringSelected: 'ring-2 ring-sky-600/45 dark:ring-sky-400/55',
      text: 'text-sky-800 dark:text-sky-300',
      rowHover: 'hover:bg-sky-50/70 dark:hover:bg-sky-950/25',
      badgeBorder: 'border-sky-300 dark:border-sky-700 bg-sky-50/80 dark:bg-sky-950/35 text-sky-900 dark:text-sky-200',
    };
  }
  return {
    key: 'other',
    label: 'OLT',
    dot: 'bg-slate-500 dark:bg-slate-400',
    card: 'bg-slate-50/85 dark:bg-slate-900 border-slate-300 dark:border-slate-700 border-l-4 border-l-slate-500',
    accentLeft: 'border-l-4 border-l-slate-500',
    ringSelected: 'ring-2 ring-slate-900/25 dark:ring-slate-400/50',
    text: 'text-slate-800 dark:text-slate-200',
    rowHover: 'hover:bg-slate-100/70 dark:hover:bg-slate-800/40',
    badgeBorder: 'border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200',
  };
}

interface NetworkMonitoringViewProps {
  onNavigate?: (tab: string, ctx?: Record<string, any>) => void;
  isDarkMode?: boolean;
  userRole?: string;
}

interface LiveServerConfig {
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
  olts: Array<{
    id: string;
    name: string;
    vendor: string;
    host: string;
    webPort: number;
    snmpPort: number;
    enabled: boolean;
  }>;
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

interface LiveRouterStatus {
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

interface LiveNetworkSnapshot {
  updatedAt: string;
  lastError: string;
  ispUplinks: IspUplinkItem[];
  rbToCcrDownMbps: number;
  rbToCcrUpMbps: number;
  ccrUsedDownMbps: number;
  ccrUsedUpMbps: number;
  ccrByLink: Array<{ label: string; iface: string; downMbps: number; upMbps: number }>;
  routers: {
    rb4011: LiveRouterStatus;
    ccr2004: LiveRouterStatus;
  };
  olts: Array<{
    id: string;
    name: string;
    vendor: string;
    host: string;
    webPort: number;
    snmpPort: number;
    enabled: boolean;
    reachable: boolean;
    webPortOpen: boolean;
    snmpOk: boolean;
    latencyMs: number;
    sysName: string;
    sysDescr: string;
    uptime: string;
    error: string;
    ponPorts?: Array<{
      id: string;
      oltId: string;
      oltName: string;
      tech: string;
      ponPort: number;
      portLabel: string;
      onuOnline: number;
      onuTotal: number;
      avgRxDbm: number | null;
      worstRxDbm: number | null;
      condition: 'normal' | 'warning' | 'los';
      note: string;
    }>;
    onus?: Array<{
      ponPort: number;
      portLabel: string;
      onuId: number;
      name: string;
      macAddress: string;
      status: 'online' | 'offline';
      rxDbm: number | null;
    }>;
    onuNote?: string;
  }>;
  wgTunnel: {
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
  };
  pppoe: {
    totalConfigured: number;
    online: number;
    offline: number;
    isolir: number;
    sessions: Array<{
      username: string;
      ipAddress: string;
      macAddress: string;
      profile: string;
      uptime: string;
      status: 'online' | 'offline' | 'isolir';
      comment: string;
    }>;
  };
}

interface LiveAlertRow {
  id: number;
  alert_key: string;
  severity: 'critical' | 'warning' | 'info';
  category: string;
  title: string;
  detail: string;
  target_tab: string;
  is_resolved: number;
  notified_telegram: number;
  created_at: string;
  resolved_at: string | null;
}

interface LiveHistoryRow {
  recorded_at: string;
  isp1_rx_mbps: number;
  isp2_rx_mbps: number;
  rb_to_ccr_down_mbps: number;
  ccr_used_down_mbps: number;
  pppoe_online: number;
  pppoe_offline: number;
}

interface LiveAuditLogRow {
  id: number;
  actor_name: string;
  action: string;
  target: string;
  ip_address: string | null;
  note: string | null;
  created_at: string;
}

interface NetworkStatusResponse {
  mode: 'live' | 'preview';
  config: LiveServerConfig;
  hasRb4011Password: boolean;
  hasCcr2004Password: boolean;
  oltCommunityConfigured: Record<string, boolean>;
  telegramNetworkChatId: string;
  telegramNetworkTopicId: string;
  snapshot: LiveNetworkSnapshot | null;
  liveSeries?: Array<{
    time: string;
    isp1: number;
    isp2: number;
    sent: number;
    used: number;
  }>;
  alerts: LiveAlertRow[];
  history: LiveHistoryRow[];
  auditLogs: LiveAuditLogRow[];
}

interface ConnectionTestResult {
  ok: boolean;
  rb4011: LiveRouterStatus;
  ccr2004: LiveRouterStatus;
  olts: LiveNetworkSnapshot['olts'];
  wgTunnel: LiveNetworkSnapshot['wgTunnel'];
  updatedAt: string;
}

function formatWibClock(iso: string): string {
  try {
    const d = new Date(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`);
    if (Number.isNaN(d.getTime())) return formatNowTime();
    return new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Jakarta',
    }).format(d);
  } catch {
    return formatNowTime();
  }
}

function parseQuietHoursRange(raw: string): { start: string; end: string } {
  const m = String(raw || '').match(/(\d{2}:\d{2})\s*[–\-]\s*(\d{2}:\d{2})/);
  if (m) return { start: m[1], end: m[2] };
  return { start: '23:00', end: '05:30' };
}

const TG_STORAGE_KEY = 'joyonet_network_tg_preview_v1';
const AUTOPOLL_STORAGE_KEY = 'joyonet_net_autopoll_sec';
type AutoPollOption = 0 | 1 | 2 | 3 | 5;

function readSavedAutoPoll(): AutoPollOption {
  try {
    const raw = localStorage.getItem(AUTOPOLL_STORAGE_KEY);
    if (raw === null) return 3;
    const n = Number(raw);
    if (n === 0 || n === 1 || n === 2 || n === 3 || n === 5) return n;
  } catch {
    // ignore storage errors
  }
  return 3;
}

function formatNowTime(): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Jakarta',
    }).format(new Date());
  } catch {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}

function formatNowStamp(): string {
  try {
    return (
      new Intl.DateTimeFormat('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Jakarta',
      }).format(new Date()) +
      ' · ' +
      formatNowTime()
    );
  } catch {
    return `Hari ini · ${formatNowTime()}`;
  }
}

function formatDbm(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  return `${val.toFixed(1).replace('.', ',')} dBm`;
}

function formatMbps(val: number): string {
  if (!Number.isFinite(val)) return '0,0 Mbps';
  return `${val.toFixed(1).replace('.', ',')} Mbps`;
}

function formatCauseLabel(cause?: DisconnectCause): string {
  if (cause === 'los') return 'LOS kabel / splitter';
  if (cause === 'power-off') return 'Mati lampu (dying gasp)';
  if (cause === 'timeout') return 'PPPoE timeout';
  return '';
}

function formatHandshake(sec: number): string {
  if (sec < 60) return `${sec} dtk lalu`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m} mnt ${s} dtk lalu`;
}

function copyText(value: string): boolean {
  try {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // ignore clipboard errors
  }
  return false;
}

type ChartSeriesDef = {
  id: string;
  label: string;
  values: number[];
  stroke: string;
  fill: string;
  dot: string;
  dashed?: boolean;
};

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i === 0 ? i : i - 1];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2 < points.length ? i + 2 : i + 1];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function TrafficAreaChart({
  series,
  labels,
  maxValue,
  height = 84,
  showGrid = false,
  ariaLabel,
}: {
  series: ChartSeriesDef[];
  labels: string[];
  maxValue?: number;
  height?: number;
  showGrid?: boolean;
  ariaLabel: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const uid = React.useId().replace(/[^a-zA-Z0-9]/g, '');

  const visibleSeries = series.filter((s) => s.values.length > 0);
  const len = Math.max(...visibleSeries.map((s) => s.values.length), labels.length, 1);
  const rawMax = Math.max(
    maxValue ?? 0,
    ...visibleSeries.flatMap((s) => s.values),
    10,
  );
  // Nice rounded ceiling for cleaner Y-axis labels
  const niceStep = rawMax <= 100 ? 25 : rawMax <= 300 ? 50 : rawMax <= 600 ? 100 : 200;
  const safeMax = showGrid ? Math.ceil(rawMax / niceStep) * niceStep : Math.max(rawMax * 1.1, 1);

  const vw = 600;
  const vh = height;
  const padLeft = 2;
  const padRight = showGrid ? 46 : 2;
  const padTop = 8;
  const padBottom = 6;
  const plotW = Math.max(1, vw - padLeft - padRight);
  const plotH = Math.max(1, vh - padTop - padBottom);

  const xAt = (i: number) => (len <= 1 ? padLeft + plotW / 2 : padLeft + (i / (len - 1)) * plotW);
  const yAt = (v: number) => {
    const clamped = Math.max(0, Math.min(safeMax, v));
    return padTop + plotH - (clamped / safeMax) * plotH;
  };

  const handlePointer = (clientX: number, rect: DOMRect) => {
    if (len <= 1 || rect.width <= 0) return;
    const rel = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const plotRatio = Math.max(0, Math.min(1, (rel * vw - padLeft) / plotW));
    const idx = Math.round(plotRatio * (len - 1));
    setHoverIdx(Math.max(0, Math.min(len - 1, idx)));
  };

  const yTicks = showGrid ? [0, safeMax * 0.5, safeMax] : [];
  const xTickIndices =
    len <= 1
      ? [0]
      : len <= 3
      ? [0, len - 1]
      : [0, Math.floor((len - 1) / 3), Math.floor(((len - 1) * 2) / 3), len - 1];

  const hoverLeftPct = hoverIdx !== null ? (xAt(hoverIdx) / vw) * 100 : 0;
  const activeLabel = hoverIdx !== null ? labels[hoverIdx] || `#${hoverIdx + 1}` : '';

  return (
    <div className="space-y-1.5 select-none" aria-label={ariaLabel}>
      <div
        className="relative w-full"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => handlePointer(e.clientX, e.currentTarget.getBoundingClientRect())}
        onTouchStart={(e) => {
          if (e.touches[0]) handlePointer(e.touches[0].clientX, e.currentTarget.getBoundingClientRect());
        }}
        onTouchMove={(e) => {
          if (e.touches[0]) handlePointer(e.touches[0].clientX, e.currentTarget.getBoundingClientRect());
        }}
        onTouchEnd={() => setHoverIdx(null)}
      >
        <svg viewBox={`0 0 ${vw} ${vh}`} className="w-full block overflow-visible" style={{ height }}>
          <defs>
            {visibleSeries.map((s) => (
              <linearGradient key={s.id} id={`grad-${uid}-${s.id}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.fill} stopOpacity={showGrid ? 0.22 : 0.26} />
                <stop offset="100%" stopColor={s.fill} stopOpacity={0.01} />
              </linearGradient>
            ))}
          </defs>

          {/* Gridlines */}
          {showGrid &&
            yTicks.map((tv) => {
              const y = yAt(tv);
              return (
                <g key={tv}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={padLeft + plotW}
                    y2={y}
                    stroke="currentColor"
                    strokeDasharray={tv === 0 ? undefined : '3 4'}
                    strokeWidth={1}
                    className="text-slate-200 dark:text-slate-800"
                  />
                  <text
                    x={padLeft + plotW + 6}
                    y={y + 3.5}
                    fontSize={10}
                    className="fill-slate-600 dark:fill-slate-300 font-mono"
                  >
                    {Math.round(tv)}M
                  </text>
                </g>
              );
            })}

          {/* Baseline for compact sparkline */}
          {!showGrid && (
            <line
              x1={padLeft}
              y1={padTop + plotH}
              x2={padLeft + plotW}
              y2={padTop + plotH}
              stroke="currentColor"
              strokeWidth={1}
              className="text-slate-200 dark:text-slate-800"
            />
          )}

          {/* Area fills + smooth curves */}
          {visibleSeries.map((s) => {
            const pts = s.values.map((v, i) => ({ x: xAt(i), y: yAt(v) }));
            const linePath = buildSmoothPath(pts);
            const areaPath =
              pts.length >= 2
                ? `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
                : '';
            return (
              <g key={s.id}>
                {areaPath && !s.dashed && <path d={areaPath} fill={`url(#grad-${uid}-${s.id})`} />}
                {pts.length >= 2 ? (
                  <path
                    d={linePath}
                    fill="none"
                    stroke={s.stroke}
                    strokeWidth={showGrid ? 2.2 : 1.9}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray={s.dashed ? '5 4' : undefined}
                  />
                ) : (
                  <circle cx={pts[0].x} cy={pts[0].y} r={3.5} fill={s.stroke} />
                )}
              </g>
            );
          })}

          {/* Hover Crosshair & Active Dots */}
          {hoverIdx !== null && (
            <g>
              <line
                x1={xAt(hoverIdx)}
                y1={padTop}
                x2={xAt(hoverIdx)}
                y2={padTop + plotH}
                stroke="currentColor"
                strokeWidth={1}
                strokeDasharray="3 3"
                className="text-slate-600 dark:text-slate-300"
              />
              {visibleSeries.map((s) => {
                const val = s.values[hoverIdx];
                if (val === undefined) return null;
                return (
                  <circle
                    key={s.id}
                    cx={xAt(hoverIdx)}
                    cy={yAt(val)}
                    r={showGrid ? 4 : 3}
                    fill={s.stroke}
                    stroke="#ffffff"
                    strokeWidth={1.5}
                    className="dark:stroke-slate-900"
                  />
                );
              })}
            </g>
          )}
        </svg>

        {/* Floating Tooltip */}
        {hoverIdx !== null && (
          <div
            style={{
              left: hoverLeftPct > 62 ? undefined : `${Math.min(72, hoverLeftPct + 2)}%`,
              right: hoverLeftPct > 62 ? `${Math.max(2, 100 - hoverLeftPct + 2)}%` : undefined,
            }}
            className="pointer-events-none absolute top-1 z-20 min-w-[138px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white/95 dark:bg-slate-900/95 backdrop-blur px-2.5 py-1.5 shadow-sm text-[11px]"
          >
            <div className="font-mono text-[10px] text-slate-600 dark:text-slate-300 mb-1">{activeLabel}</div>
            <div className="space-y-0.5">
              {visibleSeries.map((s) => {
                const v = s.values[hoverIdx];
                if (v === undefined) return null;
                return (
                  <div key={s.id} className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 truncate">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: s.dot }} />
                      {s.label}
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {formatMbps(v)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* X-axis Labels */}
      <div
        className={`flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-600 dark:text-slate-300 ${
          showGrid ? 'pr-10' : ''
        }`}
      >
        {(showGrid ? xTickIndices : [0, Math.floor((len - 1) / 2), len - 1]).map((ti, idx) => (
          <span key={`${ti}-${idx}`}>{labels[ti] || (idx === 2 || idx === xTickIndices.length - 1 ? 'Kini' : '')}</span>
        ))}
      </div>
    </div>
  );
}

function BandwidthBars({
  values,
  secondaryValues,
  labels,
  maxValue,
  tone = 'emerald',
  ariaLabel,
}: {
  values: number[];
  secondaryValues?: number[];
  labels: string[];
  maxValue: number;
  tone?: 'emerald' | 'sky' | 'rose' | 'slate';
  ariaLabel: string;
}) {
  const palette =
    tone === 'rose'
      ? { stroke: '#e11d48', fill: '#f43f5e', dot: '#e11d48' }
      : tone === 'sky'
      ? { stroke: '#0284c7', fill: '#38bdf8', dot: '#0284c7' }
      : tone === 'slate'
      ? { stroke: '#475569', fill: '#64748b', dot: '#475569' }
      : { stroke: '#059669', fill: '#10b981', dot: '#059669' };

  const series: ChartSeriesDef[] = [
    {
      id: 'primary',
      label: secondaryValues ? 'Kirim' : 'Trafik',
      values,
      stroke: palette.stroke,
      fill: palette.fill,
      dot: palette.dot,
    },
  ];
  if (secondaryValues) {
    series.push({
      id: 'secondary',
      label: 'Terpakai',
      values: secondaryValues,
      stroke: '#0284c7',
      fill: '#38bdf8',
      dot: '#0284c7',
    });
  }

  return <TrafficAreaChart series={series} labels={labels} maxValue={maxValue} height={74} ariaLabel={ariaLabel} />;
}

function SignalSparkline({ values, threshold }: { values: number[]; threshold: number }) {
  const min = -31;
  const max = -16;
  const range = max - min;
  return (
    <div className="flex items-end gap-1.5 h-16 pt-2" aria-label="Tren redaman optik">
      {values.map((v, idx) => {
        const clamped = Math.max(min, Math.min(max, v));
        const pct = Math.max(12, Math.round(((clamped - min) / range) * 100));
        const isWeak = v <= threshold;
        const isLost = v <= -29.5;
        return (
          <div key={idx} className="flex-1 flex flex-col items-center gap-1 min-w-0">
            <div className="w-full h-11 flex items-end">
              <div
                style={{ height: `${pct}%` }}
                title={formatDbm(v)}
                className={`w-full rounded-t-sm ${
                  isLost
                    ? 'bg-rose-500/80 dark:bg-rose-500'
                    : isWeak
                    ? 'bg-amber-500/85 dark:bg-amber-400'
                    : 'bg-emerald-500/80 dark:bg-emerald-400'
                }`}
              />
            </div>
            <span className="text-[10px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
              {idx === values.length - 1 ? 'Kini' : `-${values.length - 1 - idx}j`}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export default function NetworkMonitoringView({ onNavigate, userRole }: NetworkMonitoringViewProps) {
  const canEditServer = userRole === 'SUPERADMIN' || userRole === 'OWNER';
  const [activeTab, setActiveTab] = useState<NetworkTab>('overview');
  const [refreshing, setRefreshing] = useState(false);
  const [autoPollSec, setAutoPollSec] = useState<AutoPollOption>(() => readSavedAutoPoll());
  const [lastRefreshed, setLastRefreshed] = useState<string>(() => formatNowTime());
  const [timeframe, setTimeframe] = useState<BandwidthTimeframe>('1h');
  const [chartVisible, setChartVisible] = useState<{ isp1: boolean; isp2: boolean; sent: boolean; used: boolean }>({
    isp1: true,
    isp2: true,
    sent: true,
    used: true,
  });

  // Live backend status & server config form
  const [serverStatus, setServerStatus] = useState<NetworkStatusResponse | null>(null);
  const [liveCfgForm, setLiveCfgForm] = useState<LiveServerConfig | null>(null);
  const [rb4011Password, setRb4011Password] = useState('');
  const [ccr2004Password, setCcr2004Password] = useState('');
  const [oltCommunities, setOltCommunities] = useState<Record<string, string>>({});
  const [tgNetChatId, setTgNetChatId] = useState('');
  const [tgNetTopicId, setTgNetTopicId] = useState('');
  const [savingCfg, setSavingCfg] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [testingTg, setTestingTg] = useState(false);
  const [togglingTgAlerts, setTogglingTgAlerts] = useState(false);
  const [cfgNotice, setCfgNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [testConnResult, setTestConnResult] = useState<ConnectionTestResult | null>(null);

  // Stateful preview data
  const [clients, setClients] = useState<PppoeClientPreview[]>(INITIAL_PPPOE_CLIENTS);
  const [unregistered, setUnregistered] = useState<UnregisteredPppoeItem[]>(INITIAL_UNREGISTERED_PPPOE);
  const [ispUplinks, setIspUplinks] = useState<IspUplinkItem[]>(INITIAL_ISP_UPLINKS);
  const [ccrBw, setCcrBw] = useState<CcrBandwidthState>(INITIAL_CCR_BANDWIDTH);
  const [wgTunnel, setWgTunnel] = useState<WgTunnelState>(INITIAL_WG_TUNNEL);
  const [alerts, setAlerts] = useState<NetworkAlertItem[]>(INITIAL_NETWORK_ALERTS);
  const [devicePing, setDevicePing] = useState<Record<string, string>>({
    rb4011: '18 ms',
    ccr2004: '19 ms',
    'olt-cdata': '21 ms',
    'olt-hioso': '24 ms',
    'olt-vsol': '22 ms',
  });

  // Overview / PPPoE filters, sort, pagination
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<PppoeFilter>('all');
  const [oltFilter, setOltFilter] = useState<string>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<6 | 12>(6);

  // Remote modem tab filter & audit log
  const [remoteSearch, setRemoteSearch] = useState('');
  const [remoteFilter, setRemoteFilter] = useState<'all' | 'online' | 'weak'>('all');
  const [modemAudit, setModemAudit] = useState<ModemAuditItem[]>(INITIAL_MODEM_AUDIT);

  // OLT tab filter
  const [selectedOltId, setSelectedOltId] = useState<string>('ALL');
  const [selectedPort, setSelectedPort] = useState<OltPortItem | null>(null);
  const [portModalFilter, setPortModalFilter] = useState<'ALL' | 'online' | 'weak' | 'offline'>('ALL');
  const [portModalSearch, setPortModalSearch] = useState('');

  // Drawers & Modals
  const [detailClient, setDetailClient] = useState<PppoeClientPreview | null>(null);
  const [detailDevice, setDetailDevice] = useState<NetworkDeviceItem | null>(null);
  const [modemClient, setModemClient] = useState<PppoeClientPreview | null>(null);
  const [confirmReboot, setConfirmReboot] = useState(false);
  const [rebootReason, setRebootReason] = useState('');
  const [modemNotice, setModemNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Telegram settings (localStorage only — zero server calls)
  const [tgConfig, setTgConfig] = useState<TelegramConfigState>(() => {
    try {
      const saved = localStorage.getItem(TG_STORAGE_KEY);
      if (saved) {
        return { ...DEFAULT_TELEGRAM_CONFIG, ...JSON.parse(saved) };
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_TELEGRAM_CONFIG;
  });
  const [tgSavedNotice, setTgSavedNotice] = useState<string | null>(null);
  const [tgMessages, setTgMessages] = useState<TelegramChatMessage[]>(INITIAL_TELEGRAM_MESSAGES);
  const [tgInput, setTgInput] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const pollRef = useRef<() => void>(() => {});
  const pollInFlightRef = useRef(false);

  // Persist user's chosen polling interval so refreshes/tab switches never reset it to Manual
  useEffect(() => {
    try {
      localStorage.setItem(AUTOPOLL_STORAGE_KEY, String(autoPollSec));
    } catch {
      // ignore storage errors
    }
  }, [autoPollSec]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Reset pagination on filter changes
  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, oltFilter, pageSize]);

  const computeCcrFromUplinks = (nextUplinks: IspUplinkItem[], prevCcr: CcrBandwidthState): CcrBandwidthState => {
    const totalDown = Number(nextUplinks.reduce((acc, u) => acc + u.rxMbps, 0).toFixed(1));
    const totalUp = Number(nextUplinks.reduce((acc, u) => acc + u.txMbps, 0).toFixed(1));
    const usedDown = Number((totalDown * (totalDown > 0 ? 0.981 : 0)).toFixed(1));
    const usedUp = Number((totalUp * (totalUp > 0 ? 0.975 : 0)).toFixed(1));

    const cdataDown = Number((usedDown * 0.359).toFixed(1));
    const cdataUp = Number((usedUp * 0.368).toFixed(1));
    const vsolDown = Number((usedDown * 0.41).toFixed(1));
    const vsolUp = Number((usedUp * 0.406).toFixed(1));
    const hiosoDown = Number(Math.max(0, usedDown - cdataDown - vsolDown).toFixed(1));
    const hiosoUp = Number(Math.max(0, usedUp - cdataUp - vsolUp).toFixed(1));

    return {
      ...prevCcr,
      rbToCcrDownMbps: totalDown,
      rbToCcrUpMbps: totalUp,
      ccrUsedDownMbps: usedDown,
      ccrUsedUpMbps: usedUp,
      ccrByLink: [
        { oltId: 'olt-cdata', label: 'OLT C-Data GPON', iface: 'ether9 · v100/V200', downMbps: cdataDown, upMbps: cdataUp },
        { oltId: 'olt-vsol', label: 'OLT VSOL EPON', iface: 'OLT-Distri · VLAN 200', downMbps: vsolDown, upMbps: vsolUp },
        { oltId: 'olt-hioso', label: 'OLT HiOSO EPON', iface: 'OLT-Distri · VLAN 100', downMbps: hiosoDown, upMbps: hiosoUp },
      ],
      downHistory: [...prevCcr.downHistory.slice(1), Math.round(totalDown)],
      usedHistory: [...prevCcr.usedHistory.slice(1), Math.round(usedDown)],
    };
  };

  const applyUplinkFailover = (baseDownIds: Set<IspUplinkItem['id']>): IspUplinkItem[] => {
    const ionBase = INITIAL_ISP_UPLINKS[0];
    const bbBase = INITIAL_ISP_UPLINKS[1];
    const ionDown = baseDownIds.has('isp1-ion');
    const bbDown = baseDownIds.has('isp2-bb');
    const totalBaseRx = ionBase.rxMbps + bbBase.rxMbps;
    const totalBaseTx = ionBase.txMbps + bbBase.txMbps;

    return INITIAL_ISP_UPLINKS.map((base, idx) => {
      const isDown = baseDownIds.has(base.id);
      if (isDown) {
        return {
          ...base,
          rxMbps: 0,
          txMbps: 0,
          latencyMs: 0,
          packetLossPct: 100,
          status: 'down',
          rxHistory: [...(ispUplinks[idx]?.rxHistory || base.rxHistory).slice(1), 0],
        };
      }
      if (ionDown || bbDown) {
        const failoverRx = Number(Math.min(base.capacityMbps * 0.94, totalBaseRx * 0.94).toFixed(1));
        const failoverTx = Number(Math.min(base.capacityMbps * 0.35, totalBaseTx * 0.95).toFixed(1));
        return {
          ...base,
          rxMbps: failoverRx,
          txMbps: failoverTx,
          latencyMs: base.latencyMs + 9,
          packetLossPct: 0,
          status: 'normal',
          rxHistory: [...(ispUplinks[idx]?.rxHistory || base.rxHistory).slice(1), Math.round(failoverRx)],
        };
      }
      return {
        ...base,
        rxHistory: [...(ispUplinks[idx]?.rxHistory || base.rxHistory).slice(1), Math.round(base.rxMbps)],
      };
    });
  };

  const runLiveTick = (showToast: boolean) => {
    const downIds = ispUplinks.filter((u) => u.status !== 'normal').map((u) => u.id);
    const nextUplinks = ispUplinks.map((u) => {
      if (u.status !== 'normal') return u;
      const delta = (Math.random() - 0.5) * 18;
      const baseMax = downIds.length > 0 ? u.capacityMbps * 0.94 : u.capacityMbps * 0.72;
      const nextRx = Number(Math.max(40, Math.min(baseMax, u.rxMbps + delta)).toFixed(1));
      const nextTx = Number(Math.max(10, Math.min(nextRx * 0.35, u.txMbps + delta * 0.2)).toFixed(1));
      const nextLat = Math.max(8, Math.round(u.latencyMs + (Math.random() - 0.5) * 4));
      return {
        ...u,
        rxMbps: nextRx,
        txMbps: nextTx,
        latencyMs: nextLat,
        rxHistory: [...u.rxHistory.slice(1), Math.round(nextRx)],
      };
    });
    setIspUplinks(nextUplinks);
    setCcrBw((prev) => computeCcrFromUplinks(nextUplinks, prev));
    setWgTunnel((prev) => ({
      ...prev,
      handshakeSecondsAgo: prev.handshakeSecondsAgo >= 115 ? 4 : prev.handshakeSecondsAgo + (autoPollSec || 3),
      pingMs: Math.max(12, Math.min(28, prev.pingMs + Math.round((Math.random() - 0.5) * 4))),
    }));
    setLastRefreshed(formatNowTime());
    if (showToast) {
      setToast('Pratinjau trafik & status tunnel diperbarui (simulasi lokal).');
    }
  };

  const isLiveMode = Boolean(serverStatus?.mode === 'live' && serverStatus.snapshot);

  const loadNetworkStatus = async (hydrateForm = false) => {
    if (!hydrateForm && pollInFlightRef.current) return;
    if (!hydrateForm) pollInFlightRef.current = true;
    try {
      const data = await apiFetch<NetworkStatusResponse>('/api/network/status');
      setServerStatus(data);
      if (hydrateForm) {
        setLiveCfgForm(data.config);
        setTgNetChatId(data.telegramNetworkChatId || '');
        setTgNetTopicId(data.telegramNetworkTopicId || '');
        if (data.config?.alerts) {
          const al = data.config.alerts;
          setTgConfig((prev) => ({
            ...prev,
            offlineDelayMinutes: al.offlineDelayMinutes,
            ispLossDelaySeconds: al.ispLossDelaySeconds,
            ispLossPercentThreshold: al.ispLossPercentThreshold,
            ispReminderMinutes: al.ispReminderMinutes,
            massOutageThreshold: al.massOutageThreshold,
            flapCooldownMinutes: al.flapCooldownMinutes,
            quietHoursEnabled: al.quietHoursEnabled,
            quietHoursRange: `${al.quietHoursStart}–${al.quietHoursEnd}`,
            notifyIspLoss: al.notifyIspLoss,
            notifyOffline: al.notifyPppoeOffline,
            notifyMassOutage: al.notifyMassOutage !== undefined ? al.notifyMassOutage : true,
            notifyRecovery: al.notifyRecovery,
            notifyDailyDigest: al.dailyDigestEnabled,
            dailyDigestTime: al.dailyDigestTime || prev.dailyDigestTime,
          }));
        }
      }
      if (data.mode === 'live' && data.snapshot?.updatedAt) {
        setLastRefreshed(formatWibClock(data.snapshot.updatedAt));
      }
    } catch {
      // Tetap gunakan pratinjau lokal jika endpoint belum tersedia / sesi terbatas
    } finally {
      if (!hydrateForm) pollInFlightRef.current = false;
    }
  };

  useEffect(() => {
    void loadNetworkStatus(true);
  }, []);

  // Derive active data sources: live backend snapshot when reachable, otherwise preview state
  const liveSnap = isLiveMode ? serverStatus!.snapshot! : null;

  const displayIspUplinks: IspUplinkItem[] = useMemo(() => {
    if (liveSnap && liveSnap.ispUplinks.length > 0) {
      return liveSnap.ispUplinks.map((u) => ({
        ...u,
        rxHistory: u.rxHistory && u.rxHistory.length > 0 ? u.rxHistory : [Math.round(u.rxMbps)],
      }));
    }
    return ispUplinks;
  }, [liveSnap, ispUplinks]);

  const displayCcrBw: CcrBandwidthState = useMemo(() => {
    if (liveSnap) {
      const capSum = liveSnap.ispUplinks.reduce((acc, u) => acc + u.capacityMbps, 0) || 800;
      const historyLabels =
        serverStatus?.history && serverStatus.history.length >= 2
          ? serverStatus.history.map((h) => formatWibClock(h.recorded_at))
          : [formatWibClock(liveSnap.updatedAt)];
      return {
        rbToCcrIface: serverStatus?.config.rb4011.toCcrIface || 'ether10-TO CCR',
        portCapacityMbps: 1000,
        ispSumCapacityMbps: capSum,
        rbToCcrDownMbps: liveSnap.rbToCcrDownMbps,
        rbToCcrUpMbps: liveSnap.rbToCcrUpMbps,
        ccrUsedDownMbps: liveSnap.ccrUsedDownMbps,
        ccrUsedUpMbps: liveSnap.ccrUsedUpMbps,
        ccrByLink: liveSnap.ccrByLink.map((l, idx) => ({
          oltId: idx === 0 ? 'olt-cdata' : idx === 1 ? 'olt-vsol' : 'olt-hioso',
          label: l.label,
          iface: l.iface,
          downMbps: l.downMbps,
          upMbps: l.upMbps,
        })),
        timeLabels: historyLabels,
        downHistory:
          serverStatus?.history && serverStatus.history.length >= 2
            ? serverStatus.history.map((h) => Math.round(h.rb_to_ccr_down_mbps))
            : [Math.round(liveSnap.rbToCcrDownMbps)],
        usedHistory:
          serverStatus?.history && serverStatus.history.length >= 2
            ? serverStatus.history.map((h) => Math.round(h.ccr_used_down_mbps))
            : [Math.round(liveSnap.ccrUsedDownMbps)],
      };
    }
    return ccrBw;
  }, [liveSnap, serverStatus, ccrBw]);

  const displayClients: PppoeClientPreview[] = useMemo(() => {
    if (liveSnap) {
      return liveSnap.pppoe.sessions.map((s, idx) => ({
        id: `live-${idx}-${s.username}`,
        customerName: s.comment || s.username,
        pppoeUser: s.username,
        packageName: s.profile || '—',
        area: 'CCR2004',
        oltId: 'olt-cdata',
        oltName: 'CCR2004 Live',
        ponPort: 'PPPoE',
        ipAddress: s.ipAddress || '—',
        macAddress: s.macAddress || '—',
        ontVendor: '—',
        status: s.status,
        rxDbm: null,
        downMbps: 0,
        upMbps: 0,
        durationLabel: s.uptime || '—',
        offlineMinutes: s.status === 'offline' ? 1 : 0,
        billingStatus: 'lunas',
        lastEvent: s.comment || 'Data real-time dari CCR2004',
        wifiSsid: '—',
        connectedDevices: 0,
        txDbm: null,
        signalHistory: [],
      }));
    }
    return clients;
  }, [liveSnap, clients]);

  const activeAlertsList: NetworkAlertItem[] = useMemo(() => {
    if (isLiveMode && serverStatus) {
      return serverStatus.alerts
        .filter((a) => !a.is_resolved)
        .map((a) => ({
          id: String(a.id),
          severity: a.severity,
          title: a.title,
          detail: a.detail,
          time: formatWibClock(a.created_at),
          targetTab: (['overview', 'pppoe', 'remote', 'olt', 'sync', 'telegram'].includes(a.target_tab)
            ? a.target_tab
            : 'overview') as NetworkTab,
          resolved: false,
        }));
    }
    return alerts;
  }, [isLiveMode, serverStatus, alerts]);

  pollRef.current = () => {
    if (isLiveMode) {
      void loadNetworkStatus(false);
    } else {
      runLiveTick(false);
    }
  };

  useEffect(() => {
    if (autoPollSec === 0) return;
    const id = window.setInterval(() => {
      if (!document.hidden) pollRef.current();
    }, autoPollSec * 1000);
    const onVisible = () => {
      if (!document.hidden) pollRef.current();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [autoPollSec]);

  const handleSimulatedRefresh = async () => {
    setRefreshing(true);
    if (isLiveMode) {
      try {
        const data = await apiFetch<NetworkStatusResponse>('/api/network/poll-now', { method: 'POST' });
        setServerStatus(data);
        if (data.snapshot?.updatedAt) {
          setLastRefreshed(formatWibClock(data.snapshot.updatedAt));
        }
        setToast('Data live RB4011 / CCR2004 diperbarui.');
      } catch (err: any) {
        setToast(err?.message || 'Gagal menyegarkan data live.');
      } finally {
        setRefreshing(false);
      }
      return;
    }
    window.setTimeout(() => {
      runLiveTick(true);
      setRefreshing(false);
    }, 340);
  };

  const handleResolveAlert = async (alertId: string) => {
    if (isLiveMode) {
      try {
        await apiFetch(`/api/network/alerts/${encodeURIComponent(alertId)}/resolve`, { method: 'POST' });
        setServerStatus((prev) =>
          prev
            ? {
                ...prev,
                alerts: prev.alerts.map((a) => (String(a.id) === alertId ? { ...a, is_resolved: 1 } : a)),
              }
            : prev,
        );
        setToast('Peringatan ditandai selesai.');
      } catch (err: any) {
        setToast(err?.message || 'Gagal menandai peringatan selesai.');
      }
      return;
    }
    setAlerts((prev) => prev.map((x) => (x.id === alertId ? { ...x, resolved: true } : x)));
  };

  const handleSaveServerConfig = async () => {
    if (!liveCfgForm) return;
    setSavingCfg(true);
    setCfgNotice(null);
    try {
      const payload: Record<string, any> = {
        config: liveCfgForm,
        telegramNetworkChatId: tgNetChatId.trim(),
        telegramNetworkTopicId: tgNetTopicId.trim(),
      };
      if (rb4011Password.trim()) payload.rb4011Password = rb4011Password;
      if (ccr2004Password.trim()) payload.ccr2004Password = ccr2004Password;
      const commEntries = Object.entries(oltCommunities).filter(([, v]) => v.trim().length > 0);
      if (commEntries.length > 0) {
        payload.oltCommunities = Object.fromEntries(commEntries.map(([k, v]) => [k, v.trim()]));
      }
      await apiFetch('/api/network/config', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setRb4011Password('');
      setCcr2004Password('');
      setOltCommunities({});
      setTestConnResult(null);
      await loadNetworkStatus(true);
      setCfgNotice({
        kind: 'ok',
        text: 'Konfigurasi router, 3 OLT & topic bot_monitoring berhasil disimpan terenkripsi. Klik Tes Koneksi untuk memverifikasi status terbaru.',
      });
    } catch (err: any) {
      setCfgNotice({ kind: 'err', text: err?.message || 'Gagal menyimpan konfigurasi server.' });
    } finally {
      setSavingCfg(false);
    }
  };

  const handleToggleLiveTelegramAlerts = async (nextEnabled: boolean) => {
    if (!liveCfgForm || !canEditServer || togglingTgAlerts) return;
    setTogglingTgAlerts(true);
    const nextCfg: LiveServerConfig = {
      ...liveCfgForm,
      alerts: {
        ...liveCfgForm.alerts,
        telegramEnabled: nextEnabled,
      },
    };
    try {
      await apiFetch('/api/network/config', {
        method: 'PUT',
        body: JSON.stringify({ config: nextCfg }),
      });
      setLiveCfgForm(nextCfg);
      setServerStatus((prev) =>
        prev
          ? {
              ...prev,
              config: {
                ...prev.config,
                alerts: {
                  ...prev.config.alerts,
                  telegramEnabled: nextEnabled,
                },
              },
            }
          : prev,
      );
      setToast(
        nextEnabled
          ? 'Alert Telegram live diaktifkan kembali.'
          : 'Alert Telegram live dijeda — tidak akan mengirim spam otomatis.',
      );
      void loadNetworkStatus(false);
    } catch (err: any) {
      setToast(err?.message || 'Gagal mengubah status alert Telegram.');
    } finally {
      setTogglingTgAlerts(false);
    }
  };

  const handleTestServerConnection = async () => {
    setTestingConn(true);
    setCfgNotice(null);
    setTestConnResult(null);
    try {
      const res = await apiFetch<ConnectionTestResult>('/api/network/test-connection', { method: 'POST' });
      setTestConnResult(res);
      await loadNetworkStatus(false);
      const rbOk = res.rb4011.reachable;
      const ccrOk = res.ccr2004.reachable;
      setCfgNotice({
        kind: rbOk && ccrOk ? 'ok' : rbOk || ccrOk ? 'ok' : 'err',
        text:
          rbOk && ccrOk
            ? 'RB4011 dan CCR2004 keduanya terhubung & membaca data live.'
            : rbOk
              ? 'RB4011 terhubung, tetapi CCR2004 masih gagal — cek detail di kotak CCR2004.'
              : ccrOk
                ? 'CCR2004 terhubung, tetapi RB4011 masih gagal — cek detail di kotak RB4011.'
                : res.wgTunnel.status === 'terhubung'
                  ? 'WireGuard terhubung, tetapi API RB4011 & CCR2004 gagal — cek detail error di bawah.'
                  : 'Belum bisa menjangkau RB4011 / CCR2004. Pastikan berjalan di VPS yang sama dengan wg0.',
      });
    } catch (err: any) {
      setCfgNotice({ kind: 'err', text: err?.message || 'Gagal menguji koneksi server.' });
    } finally {
      setTestingConn(false);
    }
  };

  const handleTestTelegramNetwork = async () => {
    setTestingTg(true);
    setCfgNotice(null);
    try {
      await apiFetch('/api/network/telegram-test', {
        method: 'POST',
        body: JSON.stringify({
          chatId: tgNetChatId.trim() || undefined,
          topicId: tgNetTopicId.trim() || undefined,
        }),
      });
      setCfgNotice({ kind: 'ok', text: 'Pesan tes berhasil dikirim ke topic Telegram bot_monitoring!' });
    } catch (err: any) {
      setCfgNotice({ kind: 'err', text: err?.message || 'Gagal mengirim tes ke Telegram.' });
    } finally {
      setTestingTg(false);
    }
  };

  const toggleIspLoss = (ispId: IspUplinkItem['id']) => {
    const currentDownIds = new Set(ispUplinks.filter((u) => u.status !== 'normal').map((u) => u.id));
    const wasDown = currentDownIds.has(ispId);
    if (wasDown) {
      currentDownIds.delete(ispId);
    } else {
      currentDownIds.add(ispId);
    }

    const nextUplinks = applyUplinkFailover(currentDownIds);
    const nextCcr = computeCcrFromUplinks(nextUplinks, ccrBw);
    setIspUplinks(nextUplinks);
    setCcrBw(nextCcr);

    const affected = nextUplinks.find((u) => u.id === ispId)!;
    const backup = nextUplinks.find((u) => u.id !== ispId && u.status === 'normal');
    const time = formatNowTime();

    if (tgConfig.enabled && tgConfig.notifyIspLoss) {
      const botMsg: TelegramChatMessage = wasDown
        ? {
            id: `isp-${Date.now()}`,
            from: 'bot',
            time,
            title: `ISP Pulih — ${affected.name}`,
            lines: [
              `Interface: ${affected.iface}`,
              `Packet loss: 0% · Latensi: ${affected.latencyMs} ms`,
              currentDownIds.size === 0 ? 'Load balance 2 ISP kembali normal.' : 'Catatan: jalur lain masih gangguan.',
              `Kirim ke CCR: ${formatMbps(nextCcr.rbToCcrDownMbps)} · Terpakai: ${formatMbps(nextCcr.ccrUsedDownMbps)}`,
            ],
          }
        : {
            id: `isp-${Date.now()}`,
            from: 'bot',
            time,
            title: `Alert Packet Loss ISP — ${affected.name}`,
            lines: [
              `Interface: ${affected.iface}`,
              `Packet loss: 100% (ambang ${tgConfig.ispLossPercentThreshold}%, tunda ${tgConfig.ispLossDelaySeconds} dtk)`,
              `Pengingat ulang: tiap ${tgConfig.ispReminderMinutes} menit bila masih down`,
              backup
                ? `Failover aktif → dialihkan ke ${backup.name} (${formatMbps(backup.rxMbps)})`
                : 'KRITIS: kedua ISP sedang down · trafik ke CCR terhenti!',
            ],
          };
      setTgMessages((prev) => [...prev, botMsg]);
    }

    setToast(
      wasDown
        ? `${affected.name} dipulihkan (simulasi).`
        : !tgConfig.enabled
        ? `Simulasi loss ${affected.name} aktif (bot Telegram sedang dijeda).`
        : backup
        ? `Simulasi loss ${affected.name} aktif · trafik dialihkan ke ${backup.name}.`
        : 'Simulasi kedua ISP down · trafik CCR berhenti.',
    );
  };

  // Sync discrepancies derived live from state
  const syncStats = useMemo(() => {
    const paidButIsolir = displayClients.filter((c) => c.billingStatus === 'lunas' && c.status === 'isolir');
    const overdueButActive = displayClients.filter((c) => c.billingStatus === 'belum-lunas' && c.status === 'online');
    return {
      paidButIsolir,
      overdueButActive,
      unmapped: isLiveMode ? [] : unregistered,
      totalIssues: isLiveMode ? 0 : paidButIsolir.length + overdueButActive.length + unregistered.length,
    };
  }, [displayClients, unregistered, isLiveMode]);

  const counts = useMemo(() => {
    const online = liveSnap ? liveSnap.pppoe.online : displayClients.filter((c) => c.status === 'online').length;
    const offline = liveSnap ? liveSnap.pppoe.offline : displayClients.filter((c) => c.status === 'offline').length;
    const losCount = displayClients.filter((c) => c.status === 'offline' && c.disconnectCause === 'los').length;
    const powerOffCount = displayClients.filter((c) => c.status === 'offline' && c.disconnectCause === 'power-off').length;
    const isolir = liveSnap ? liveSnap.pppoe.isolir : displayClients.filter((c) => c.status === 'isolir').length;
    const offlineOverDelay = displayClients.filter(
      (c) => c.status === 'offline' && c.offlineMinutes >= tgConfig.offlineDelayMinutes,
    ).length;
    const weak = displayClients.filter((c) => c.rxDbm !== null && c.rxDbm <= tgConfig.weakSignalDbm).length;
    const total = liveSnap ? liveSnap.pppoe.totalConfigured : displayClients.length;
    return {
      total: Math.max(total, 0),
      online,
      offline,
      losCount,
      powerOffCount,
      isolir,
      offlineOverDelay,
      weak,
      devicesReady: liveSnap
        ? Number(liveSnap.routers.rb4011.reachable) + Number(liveSnap.routers.ccr2004.reachable)
        : INITIAL_DEVICES.filter((d) => d.status === 'siap').length,
      devicesTotal: liveSnap ? 2 : INITIAL_DEVICES.length,
    };
  }, [liveSnap, displayClients, tgConfig.offlineDelayMinutes, tgConfig.weakSignalDbm]);

  const activeSeries = useMemo(() => {
    const base = INITIAL_BANDWIDTH_SERIES[timeframe];
    if (isLiveMode && liveSnap) {
      const liveBuf = serverStatus?.liveSeries || [];
      const hist = serverStatus?.history || [];
      if ((timeframe === '15m' && liveBuf.length >= 2) || (timeframe === '1h' && liveBuf.length >= 2 && hist.length < 10)) {
        const sentArr = liveBuf.map((p) => Number(p.sent.toFixed(1)));
        const usedArr = liveBuf.map((p) => Number(p.used.toFixed(1)));
        const peakVal = Math.max(...sentArr, 0) > 0 ? Math.max(...sentArr) : Math.max(...usedArr, 0);
        const peakLabel = Math.max(...sentArr, 0) > 0 ? 'Puncak' : 'Puncak CCR';
        return {
          labels: liveBuf.map((p) => p.time),
          isp1: liveBuf.map((p) => Number(p.isp1.toFixed(1))),
          isp2: liveBuf.map((p) => Number(p.isp2.toFixed(1))),
          sent: sentArr,
          used: usedArr,
          peakNote: `Live (${liveBuf.length} sampel) · ${peakLabel} ${peakVal.toFixed(1).replace('.', ',')} Mbps`,
        };
      }
      if (hist.length >= 2) {
        const sentArr = hist.map((h) => Number(Number(h.rb_to_ccr_down_mbps || 0).toFixed(1)));
        const usedArr = hist.map((h) => Number(Number(h.ccr_used_down_mbps || 0).toFixed(1)));
        const peakVal = Math.max(...sentArr, 0) > 0 ? Math.max(...sentArr) : Math.max(...usedArr, 0);
        const peakLabel = Math.max(...sentArr, 0) > 0 ? 'Puncak tercatat' : 'Puncak CCR tercatat';
        return {
          labels: hist.map((h) => formatWibClock(h.recorded_at)),
          isp1: hist.map((h) => Number(Number(h.isp1_rx_mbps || 0).toFixed(1))),
          isp2: hist.map((h) => Number(Number(h.isp2_rx_mbps || 0).toFixed(1))),
          sent: sentArr,
          used: usedArr,
          peakNote: `${peakLabel}: ${peakVal.toFixed(1).replace('.', ',')} Mbps`,
        };
      }
      const fallbackVal = displayCcrBw.rbToCcrDownMbps > 0 ? displayCcrBw.rbToCcrDownMbps : displayCcrBw.ccrUsedDownMbps;
      return {
        labels: displayCcrBw.timeLabels,
        isp1: displayIspUplinks[0]?.rxHistory || [0],
        isp2: displayIspUplinks[1]?.rxHistory || [0],
        sent: displayCcrBw.downHistory,
        used: displayCcrBw.usedHistory,
        peakNote: `Sampel live: ${fallbackVal.toFixed(1).replace('.', ',')} Mbps`,
      };
    }
    if (timeframe === '1h') {
      return {
        labels: displayCcrBw.timeLabels,
        isp1: displayIspUplinks[0].rxHistory,
        isp2: displayIspUplinks[1].rxHistory,
        sent: displayCcrBw.downHistory,
        used: displayCcrBw.usedHistory,
        peakNote: `Puncak 1 jam: ${Math.max(...displayCcrBw.downHistory).toFixed(1).replace('.', ',')} Mbps`,
      };
    }
    return base;
  }, [timeframe, isLiveMode, liveSnap, serverStatus, displayCcrBw, displayIspUplinks]);

  const topBandwidthClients = useMemo(() => {
    return [...displayClients]
      .filter((c) => c.status !== 'offline')
      .sort((a, b) => b.downMbps - a.downMbps);
  }, [displayClients]);

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = displayClients.filter((c) => {
      if (!isLiveMode && oltFilter !== 'ALL' && c.oltId !== oltFilter) return false;
      if (statusFilter === 'weak') {
        if (c.rxDbm === null || c.rxDbm > tgConfig.weakSignalDbm) return false;
      } else if (statusFilter === 'issue') {
        const isWeak = c.rxDbm !== null && c.rxDbm <= tgConfig.weakSignalDbm;
        if (c.status === 'online' && !isWeak && c.billingStatus === 'lunas') return false;
      } else if (statusFilter !== 'all' && c.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        c.customerName.toLowerCase().includes(q) ||
        c.pppoeUser.toLowerCase().includes(q) ||
        c.ipAddress.toLowerCase().includes(q) ||
        c.area.toLowerCase().includes(q) ||
        c.oltName.toLowerCase().includes(q)
      );
    });

    const sorted = [...list].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'name') {
        cmp = a.customerName.localeCompare(b.customerName, 'id');
      } else if (sortKey === 'rx') {
        const av = a.rxDbm ?? -99;
        const bv = b.rxDbm ?? -99;
        cmp = av - bv;
      } else if (sortKey === 'offline') {
        cmp = a.offlineMinutes - b.offlineMinutes;
      } else if (sortKey === 'bandwidth') {
        cmp = a.downMbps - b.downMbps;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [displayClients, isLiveMode, search, statusFilter, oltFilter, tgConfig.weakSignalDbm, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredClients.length / pageSize));
  const paginatedClients = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredClients.slice(start, start + pageSize);
  }, [filteredClients, page, pageSize]);

  const filteredRemoteClients = useMemo(() => {
    const q = remoteSearch.trim().toLowerCase();
    return displayClients.filter((c) => {
      if (c.status === 'offline') return false;
      if (remoteFilter === 'online' && c.status !== 'online') return false;
      if (remoteFilter === 'weak' && (c.rxDbm === null || c.rxDbm > tgConfig.weakSignalDbm)) return false;
      if (!q) return true;
      return (
        c.customerName.toLowerCase().includes(q) ||
        c.pppoeUser.toLowerCase().includes(q) ||
        c.ipAddress.toLowerCase().includes(q) ||
        c.ontVendor.toLowerCase().includes(q)
      );
    });
  }, [displayClients, remoteSearch, remoteFilter, tgConfig.weakSignalDbm]);

  const filteredPorts = useMemo(() => {
    if (isLiveMode && liveSnap) {
      const livePorts = (liveSnap.olts || []).flatMap((o) =>
        (o.ponPorts || []).map((p) => ({
          id: p.id,
          oltId: p.oltId,
          oltName: p.oltName,
          portLabel: p.portLabel,
          tech: (p.tech === 'GPON' ? 'GPON' : 'EPON') as 'GPON' | 'EPON',
          onuOnline: p.onuOnline,
          onuTotal: p.onuTotal,
          avgRxDbm: p.avgRxDbm,
          worstRxDbm: p.worstRxDbm,
          condition: p.condition,
          note: p.note,
        })),
      );
      return selectedOltId === 'ALL' ? livePorts : livePorts.filter((p) => p.oltId === selectedOltId);
    }
    return selectedOltId === 'ALL' ? INITIAL_OLT_PORTS : INITIAL_OLT_PORTS.filter((p) => p.oltId === selectedOltId);
  }, [isLiveMode, liveSnap, selectedOltId]);

  const portClients = useMemo(() => {
    if (!selectedPort) return [];
    if (isLiveMode && liveSnap) {
      const olt = (liveSnap.olts || []).find((o) => o.id === selectedPort.oltId);
      const liveOnus = (olt?.onus || []).filter((u) => u.portLabel === selectedPort.portLabel);
      return liveOnus.map((u) => ({
        id: `${selectedPort.oltId}-${u.ponPort}-${u.onuId}`,
        customerName: u.name,
        pppoeUser: u.macAddress || `ONU ${u.ponPort}/${u.onuId}`,
        area: u.portLabel,
        rxDbm: u.rxDbm,
        status: (u.status === 'online' ? 'online' : 'offline') as PppoeStatus,
        disconnectCause: (u.status === 'online' ? 'none' : 'los') as DisconnectCause,
      }));
    }
    return displayClients.filter((c) => c.oltId === selectedPort.oltId && c.ponPort === selectedPort.portLabel);
  }, [isLiveMode, liveSnap, displayClients, selectedPort]);

  const visibleAlerts = useMemo(() => activeAlertsList.filter((a) => !a.resolved), [activeAlertsList]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'name' || key === 'rx' ? 'asc' : 'desc');
    }
  };

  const appendAudit = (
    client: Pick<PppoeClientPreview, 'customerName' | 'pppoeUser' | 'ipAddress'>,
    action: ModemAuditItem['action'],
    note?: string,
  ) => {
    const entry: ModemAuditItem = {
      id: `aud-${Date.now()}`,
      timestamp: formatNowStamp(),
      actor: 'Admin (Pratinjau)',
      customerName: client.customerName,
      pppoeUser: client.pppoeUser,
      targetIp: client.ipAddress !== '—' ? `${client.ipAddress}:80` : 'Tidak aktif',
      action,
      via: 'Proxy WireGuard',
      note,
    };
    setModemAudit((prev) => [entry, ...prev].slice(0, 14));
  };

  const openModemPreview = (client: PppoeClientPreview) => {
    setModemClient(client);
    setConfirmReboot(false);
    setRebootReason('');
    setModemNotice(null);
    setCopiedKey(null);
    if (client.status !== 'offline') {
      appendAudit(client, 'Buka Modem');
    }
  };

  const openOltWebPreview = (oltName: string, subnet: string) => {
    appendAudit(
      { customerName: oltName, pppoeUser: 'Manajemen OLT', ipAddress: subnet.replace('.0/24', '.1') },
      'Buka Web OLT',
    );
    setToast(`Pratinjau akses Web ${oltName} dicatat di Audit Log (belum terhubung).`);
  };

  const handleCopy = (key: string, value: string, label: string) => {
    copyText(value);
    setCopiedKey(key);
    setToast(`${label} disalin.`);
    window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
  };

  const handleReleaseIsolir = (clientId: string) => {
    setClients((prev) =>
      prev.map((c) =>
        c.id === clientId
          ? {
              ...c,
              status: 'online',
              packageName: 'JOYO1',
              downMbps: 18.4,
              upMbps: 3.9,
              durationLabel: 'Baru aktif',
              dueDateLabel: undefined,
              lastEvent: 'Isolir dilepas (simulasi sinkronisasi Finance)',
            }
          : c,
      ),
    );
    setToast('Simulasi: profil ISOLIR dilepas dan status kembali Online.');
  };

  const handleSimulateIsolir = (clientId: string) => {
    setClients((prev) =>
      prev.map((c) =>
        c.id === clientId
          ? {
              ...c,
              status: 'isolir',
              packageName: 'ISOLIR',
              downMbps: 0.2,
              upMbps: 0.1,
              durationLabel: 'Baru diisolir',
              lastEvent: 'Diisolir otomatis (simulasi tagihan jatuh tempo)',
            }
          : c,
      ),
    );
    setToast('Simulasi: pelanggan dipindahkan ke profil ISOLIR.');
  };

  const handlePingDevice = (devId: string, devName: string) => {
    const ms = Math.floor(14 + Math.random() * 14);
    setDevicePing((prev) => ({ ...prev, [devId]: `${ms} ms` }));
    setToast(`Tes ping simulasi ke ${devName}: reply ${ms} ms (via wg-vps).`);
  };

  const handleSaveTelegram = async () => {
    try {
      localStorage.setItem(TG_STORAGE_KEY, JSON.stringify(tgConfig));
    } catch {
      // ignore storage errors
    }
    if (canEditServer && liveCfgForm) {
      const { start, end } = parseQuietHoursRange(tgConfig.quietHoursRange);
      const nextCfg: LiveServerConfig = {
        ...liveCfgForm,
        alerts: {
          ...liveCfgForm.alerts,
          offlineDelayMinutes: Math.max(1, Math.min(120, Number(tgConfig.offlineDelayMinutes) || 3)),
          ispLossDelaySeconds: Math.max(5, Math.min(600, Number(tgConfig.ispLossDelaySeconds) || 30)),
          ispLossPercentThreshold: Math.max(5, Math.min(100, Number(tgConfig.ispLossPercentThreshold) || 20)),
          ispReminderMinutes: Math.max(5, Math.min(240, Number(tgConfig.ispReminderMinutes) || 30)),
          massOutageThreshold: Math.max(2, Math.min(100, Number(tgConfig.massOutageThreshold) || 5)),
          flapCooldownMinutes: Math.max(1, Math.min(120, Number(tgConfig.flapCooldownMinutes) || 10)),
          quietHoursEnabled: Boolean(tgConfig.quietHoursEnabled),
          quietHoursStart: start,
          quietHoursEnd: end,
          notifyIspLoss: Boolean(tgConfig.notifyIspLoss),
          notifyPppoeOffline: Boolean(tgConfig.notifyOffline),
          notifyMassOutage: Boolean(tgConfig.notifyMassOutage),
          notifyRecovery: Boolean(tgConfig.notifyRecovery),
          dailyDigestEnabled: Boolean(tgConfig.notifyDailyDigest),
          dailyDigestTime: tgConfig.dailyDigestTime || '07:00',
        },
      };
      setSavingCfg(true);
      try {
        await apiFetch('/api/network/config', {
          method: 'PUT',
          body: JSON.stringify({ config: nextCfg }),
        });
        setLiveCfgForm(nextCfg);
        setServerStatus((prev) => (prev ? { ...prev, config: nextCfg } : prev));
        setTgSavedNotice('Aturan alert tersimpan ke server & langsung aktif di Bot Telegram.');
        void loadNetworkStatus(false);
      } catch (err: any) {
        setTgSavedNotice(err?.message || 'Gagal menyimpan aturan alert ke server.');
      } finally {
        setSavingCfg(false);
      }
      window.setTimeout(() => setTgSavedNotice(null), 4000);
      return;
    }
    setTgSavedNotice('Pengaturan pratinjau tersimpan di browser (perlu Superadmin/Owner untuk simpan ke server).');
    window.setTimeout(() => setTgSavedNotice(null), 3200);
  };

  const pushBotSimulation = (
    kind: 'offline' | 'mass' | 'recovery' | 'weak' | 'isp-loss' | 'isp-recovery',
    target?: PppoeClientPreview,
  ) => {
    if (!tgConfig.enabled) {
      setToast('Notifikasi Bot Telegram sedang dijeda. Centang Aktif (Simulasi) terlebih dahulu.');
      return;
    }
    const time = formatNowTime();
    let msg: TelegramChatMessage;
    if (kind === 'isp-loss') {
      const targetIsp = ispUplinks.find((u) => u.status === 'normal') || ispUplinks[0];
      if (targetIsp.status === 'normal') {
        toggleIspLoss(targetIsp.id);
        return;
      }
      msg = {
        id: `m-${Date.now()}`,
        from: 'bot',
        time,
        title: `🔴 Alert Packet Loss ISP — ${targetIsp.name}`,
        lines: [
          `Interface: ${targetIsp.iface}`,
          `🔴 Packet loss: 100% (ambang ${tgConfig.ispLossPercentThreshold}%, tunda ${tgConfig.ispLossDelaySeconds} dtk)`,
          `Host cek: ${targetIsp.checkHosts} (timeout)`,
          `Kirim ke CCR: ${formatMbps(ccrBw.rbToCcrDownMbps)} · Terpakai: ${formatMbps(ccrBw.ccrUsedDownMbps)}`,
        ],
      };
    } else if (kind === 'isp-recovery') {
      const downIsp = ispUplinks.find((u) => u.status !== 'normal');
      if (downIsp) {
        toggleIspLoss(downIsp.id);
        return;
      }
      msg = {
        id: `m-${Date.now()}`,
        from: 'bot',
        time,
        title: '🟢 Status 2 ISP Normal',
        lines: [
          ...ispUplinks.map((u) => `🟢 ${u.name}: ${formatMbps(u.rxMbps)} ↓ · loss ${u.packetLossPct}% · ${u.latencyMs} ms`),
          `Kirim ke CCR: ${formatMbps(ccrBw.rbToCcrDownMbps)} · Terpakai: ${formatMbps(ccrBw.ccrUsedDownMbps)}`,
        ],
      };
    } else if (kind === 'offline') {
      const c = target || clients.find((x) => x.status === 'offline') || clients[0];
      msg = {
        id: `m-${Date.now()}`,
        from: 'bot',
        time,
        title: '🔴 Pelanggan Offline',
        lines: [
          `Nama: ${c.customerName} (${c.pppoeUser})`,
          `Jalur: ${c.oltName} · ${c.ponPort} (${c.area})`,
          `Indikasi: ${formatCauseLabel(c.disconnectCause) || 'PPPoE terputus'}`,
          `Durasi: Melebihi ambang ${tgConfig.offlineDelayMinutes} menit`,
        ],
      };
    } else if (kind === 'mass') {
      msg = {
        id: `m-${Date.now()}`,
        from: 'bot',
        time,
        title: '🔴 Gangguan Massal Terdeteksi (Ringkasan)',
        lines: [
          `Ambang aktif: ≥ ${tgConfig.massOutageThreshold} pelanggan turun / ${tgConfig.massOutageWindowMinutes} mnt`,
          'Jalur: OLT HiOSO EPON · PON 2 (Area Plalan)',
          'Indikasi: LOS kabel / splitter utama',
          'Anti-spam aktif: digabung menjadi 1 pesan saja.',
        ],
      };
    } else if (kind === 'weak') {
      const c = target || clients.find((x) => x.rxDbm !== null && x.rxDbm <= -26) || clients[1];
      msg = {
        id: `m-${Date.now()}`,
        from: 'bot',
        time,
        title: '🟡 Redaman Optik Lemah',
        lines: [
          `Nama: ${c.customerName} (${c.pppoeUser})`,
          `Jalur: ${c.oltName} · ${c.ponPort}`,
          `🟡 Redaman Rx: ${formatDbm(c.rxDbm)} (batas ${tgConfig.weakSignalDbm} dBm)`,
          tgConfig.quietHoursEnabled ? `Jam hening aktif: ${tgConfig.quietHoursRange} WIB` : 'Dikirim 24 jam penuh',
        ],
      };
    } else {
      const c = target || clients[2];
      msg = {
        id: `m-${Date.now()}`,
        from: 'bot',
        time,
        title: '🟢 Pelanggan Kembali Online',
        lines: [
          `Nama: ${c.customerName} (${c.pppoeUser})`,
          'IP baru: 192.168.9.104',
          'Total durasi gangguan: 42 menit',
        ],
      };
    }
    setTgMessages((prev) => [...prev, msg]);
  };

  const handleTgCommand = (raw: string) => {
    const cmd = raw.trim();
    if (!cmd) return;
    const time = formatNowTime();
    const userMsg: TelegramChatMessage = { id: `u-${Date.now()}`, from: 'user', time, lines: [cmd] };
    const lower = cmd.toLowerCase();
    let botLines: string[];
    let botTitle = 'Balasan Bot';

    if (lower.startsWith('/isp')) {
      const downList = ispUplinks.filter((u) => u.status !== 'normal');
      botTitle =
        downList.length === 0
          ? '🟢 Status 2 ISP & CCR2004 (Normal)'
          : downList.length === 1
          ? `🟡 Status 2 ISP (Failover — ${downList[0].name} Loss)`
          : '🔴 Status 2 ISP (KRITIS — Keduanya Down)';
      botLines = [
        ...ispUplinks.map((u) =>
          u.status === 'normal'
            ? `${u.packetLossPct > 0 ? '🟡' : '🟢'} ${u.name}: ${formatMbps(u.rxMbps)} ↓ / ${formatMbps(u.txMbps)} ↑ · ${u.latencyMs} ms · loss ${u.packetLossPct}%`
            : `🔴 ${u.name}: DOWN · loss 100% (${u.checkHosts} timeout)`,
        ),
        `Kirim RB4011 → CCR2004: ${formatMbps(ccrBw.rbToCcrDownMbps)} ↓ / ${formatMbps(ccrBw.rbToCcrUpMbps)} ↑`,
        `Terpakai di CCR2004: ${formatMbps(ccrBw.ccrUsedDownMbps)} ↓ / ${formatMbps(ccrBw.ccrUsedUpMbps)} ↑`,
      ];
    } else if (lower.startsWith('/olt')) {
      botTitle = 'Ringkasan 3 OLT & Trafik';
      botLines = INITIAL_OLTS.map((o) => {
        const bw = ccrBw.ccrByLink.find((l) => l.oltId === o.id);
        const dot =
          o.activeOnu === 0
            ? '🔴'
            : o.worstRxDbm <= tgConfig.weakSignalDbm || o.condition === 'warning'
            ? '🟡'
            : '🟢';
        return `${dot} ${o.name}: ${o.activeOnu}/${o.totalOnu} ONU · ${o.worstRxDbm.toFixed(1).replace('.', ',')} dBm · ${bw ? formatMbps(bw.downMbps) : '—'}`;
      });
    } else if (lower.startsWith('/top')) {
      botTitle = 'Top 5 Pemakai Bandwidth';
      botLines = topBandwidthClients
        .slice(0, 5)
        .map((c, idx) => `${idx + 1}. 🟢 ${c.customerName} — ${formatMbps(c.downMbps)} ↓ / ${formatMbps(c.upMbps)} ↑`);
    } else if (lower.startsWith('/isolir')) {
      const isoList = clients.filter((c) => c.status === 'isolir');
      botTitle = isoList.length === 0 ? '🟢 Daftar Isolir (0)' : `🟡 Daftar Isolir (${isoList.length} contoh)`;
      botLines =
        isoList.length === 0
          ? ['🟢 Tidak ada pelanggan berstatus isolir saat ini.']
          : isoList.map(
              (c) => `🟡 ${c.customerName} (${c.billingStatus === 'lunas' ? 'SUDAH LUNAS — cek!' : 'Belum lunas'})`,
            );
    } else if (lower.startsWith('/offline')) {
      const list = clients.filter((c) => c.status === 'offline');
      botTitle = list.length === 0 ? '🟢 Daftar Offline (0)' : `🔴 Daftar Offline (${list.length} contoh)`;
      botLines = list.map(
        (c) => `🔴 ${c.customerName} (${c.area}) — ${c.durationLabel} · ${formatCauseLabel(c.disconnectCause) || 'Putus'}`,
      );
    } else if (lower.startsWith('/rekap')) {
      botTitle = '📊 Rekap Monitoring Saat Ini (Simulasi)';
      botLines = [
        `${ispUplinks[0].status === 'normal' ? '🟢' : '🔴'} ISP 1 ION: ${ispUplinks[0].status === 'normal' ? formatMbps(ispUplinks[0].rxMbps) : 'DOWN'} (loss ${ispUplinks[0].packetLossPct}%)`,
        `${ispUplinks[1].status === 'normal' ? '🟢' : '🔴'} ISP 2 BB: ${ispUplinks[1].status === 'normal' ? formatMbps(ispUplinks[1].rxMbps) : 'DOWN'} (loss ${ispUplinks[1].packetLossPct}%)`,
        `CCR kirim/pakai: ${formatMbps(ccrBw.rbToCcrDownMbps)} / ${formatMbps(ccrBw.ccrUsedDownMbps)}`,
        `🟢 Online: ${counts.online}/${counts.total} · 🔴 Offline: ${counts.offline} (${counts.losCount} LOS, ${counts.powerOffCount} mati lampu)`,
        `🟡 Selisih Finance ↔ PPPoE: ${syncStats.totalIssues} temuan`,
      ];
    } else if (lower.startsWith('/cek')) {
      const term = cmd.slice(4).trim().toLowerCase();
      const found = clients.find(
        (c) => !term || c.customerName.toLowerCase().includes(term) || c.pppoeUser.toLowerCase().includes(term),
      );
      if (found) {
        const stDot = found.status === 'online' ? '🟢' : found.status === 'isolir' ? '🟡' : '🔴';
        const rxDot = found.rxDbm !== null && found.rxDbm <= tgConfig.weakSignalDbm ? '🟡' : '🟢';
        botTitle = `${stDot} Status: ${found.customerName}`;
        botLines = [
          `PPPoE: ${found.pppoeUser} · ${found.packageName}`,
          `${stDot} Status: ${found.status.toUpperCase()} (${found.durationLabel})`,
          `Tagihan Finance: ${found.billingStatus === 'lunas' ? 'Lunas' : 'Belum lunas'}`,
          `IP: ${found.ipAddress} · ${found.oltName} ${found.ponPort}`,
          `${rxDot} Redaman Rx: ${formatDbm(found.rxDbm)} · Trafik: ${formatMbps(found.downMbps)}`,
        ];
      } else {
        botTitle = 'Data tidak ditemukan';
        botLines = [`Tidak ada pelanggan contoh dengan kata "${cmd.slice(4).trim()}".`];
      }
    } else {
      botTitle = 'Perintah tersedia';
      botLines = [
        '/isp — status 2 ISP, packet loss & CCR2004',
        '/olt — status 3 OLT & distribusi trafik',
        '/top — 5 pelanggan pemakai bandwidth tertinggi',
        '/isolir — daftar akun isolir & status bayar',
        '/offline — daftar offline + penyebab (LOS / mati lampu)',
        '/cek <nama> — cek detail pelanggan',
        '/rekap — ringkasan monitoring saat ini',
      ];
    }

    const botMsg: TelegramChatMessage = {
      id: `b-${Date.now() + 1}`,
      from: 'bot',
      time,
      title: botTitle,
      lines: botLines,
    };
    setTgMessages((prev) => [...prev, userMsg, botMsg]);
    setTgInput('');
  };

  const renderStatusLabel = (status: PppoeStatus, cause?: DisconnectCause) => {
    if (status === 'online') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 whitespace-nowrap">
          <Wifi className="w-3.5 h-3.5 shrink-0" />
          Online
        </span>
      );
    }
    if (status === 'isolir') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800 dark:text-amber-300 whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          Isolir
        </span>
      );
    }
    return (
      <div className="space-y-0.5">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-800 dark:text-rose-300 whitespace-nowrap">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          Offline
        </span>
        {cause && (
          <div className="text-[10px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
            {formatCauseLabel(cause)}
          </div>
        )}
      </div>
    );
  };

  const tabs: Array<{ key: NetworkTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { key: 'overview', label: 'Monitoring', icon: Activity },
    { key: 'pppoe', label: 'PPPoE', icon: Wifi },
    { key: 'remote', label: 'Remote Modem', icon: Router },
    { key: 'olt', label: 'OLT & Redaman', icon: Radio },
    { key: 'sync', label: 'Sinkron & Tunnel', icon: Link2 },
    { key: 'telegram', label: 'Bot Telegram', icon: MessageSquare },
  ];

  return (
    <div className="space-y-5">
      {/* Header + Live Polling Control */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-semibold text-slate-900 dark:text-slate-100 tracking-tight">
              Monitoring
            </h1>
            {isLiveMode ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 whitespace-nowrap">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                LIVE
              </span>
            ) : (
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">
                Pratinjau UI
              </span>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 dark:text-slate-300">
            {isLiveMode ? (
              <span>RB4011 &amp; CCR2004 via WireGuard</span>
            ) : (
              <>
                <span>Data simulasi (router belum terhubung)</span>
                {canEditServer && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('sync')}
                    className="text-blue-600 dark:text-sky-400 hover:underline font-medium whitespace-nowrap"
                  >
                    Atur Koneksi Server
                  </button>
                )}
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums whitespace-nowrap">Update {lastRefreshed} WIB</span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto shrink-0">
          <select
            aria-label="Interval polling otomatis"
            value={autoPollSec}
            onChange={(e) => {
              const v = Number(e.target.value) as AutoPollOption;
              setAutoPollSec(v);
              setToast(
                v === 0
                  ? 'Auto-refresh dijeda (manual).'
                  : `Auto-refresh ${isLiveMode ? 'live' : 'simulasi'} aktif tiap ${v} detik (tersimpan).`,
              );
            }}
            className="w-full sm:w-auto px-2.5 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-100/90 dark:bg-slate-900 text-slate-800 dark:text-slate-100 whitespace-nowrap"
          >
            <option value={0}>Polling: Manual</option>
            <option value={1}>Auto: 1 dtk</option>
            <option value={2}>Auto: 2 dtk</option>
            <option value={3}>Auto: 3 dtk</option>
            <option value={5}>Auto: 5 dtk</option>
          </select>

          <button
            type="button"
            onClick={() => void handleSimulatedRefresh()}
            disabled={refreshing}
            className="w-full sm:w-auto px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg hover:bg-slate-800 dark:hover:bg-white inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Segarkan
          </button>
        </div>
      </div>

      {/* Sub-navigation Tabs (always single-line scrollable on mobile) */}
      <div className="flex flex-nowrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg w-full sm:w-fit overflow-x-auto">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
              {tab.key === 'sync' && syncStats.totalIssues > 0 && (
                <span className="text-[10px] font-mono tabular-nums text-amber-800 dark:text-amber-300">
                  ({syncStats.totalIssues})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Inline Toast Feedback */}
      {toast && (
        <div className="px-3.5 py-2 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* ==================== TAB 1: MONITORING ==================== */}
      {activeTab === 'overview' && (
        <div className="space-y-5">
          {/* Row 1: Bandwidth 2 ISP & CCR2004 with Timeframe Switcher */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Bandwidth 2 ISP &amp; Transit CCR2004
                </h2>
                <span className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                  {activeSeries.peakNote}
                </span>
              </div>

              <div className="flex items-center gap-0.5 p-0.5 bg-slate-200/80 dark:bg-slate-800 rounded-lg">
                {(
                  [
                    { key: '15m', label: '15 mnt' },
                    { key: '1h', label: '1 jam' },
                    { key: '24h', label: '24 jam' },
                  ] as const
                ).map((tf) => (
                  <button
                    key={tf.key}
                    type="button"
                    onClick={() => setTimeframe(tf.key)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                      timeframe === tf.key
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tf.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5 items-stretch">
              {displayIspUplinks.map((isp, idx) => {
                const isDown = isp.status !== 'normal';
                const utilPct = Math.min(100, Math.round((isp.rxMbps / Math.max(isp.capacityMbps, 1)) * 100));
                const otherHealthy = displayIspUplinks.some((u) => u.id !== isp.id && u.status === 'normal');
                const carryingFailover = !isDown && displayIspUplinks.some((u) => u.status !== 'normal');
                const chartValues = isDown
                  ? isp.rxHistory
                  : idx === 0
                  ? activeSeries.isp1
                  : activeSeries.isp2;

                return (
                  <div
                    key={isp.id}
                    className={`border rounded-xl overflow-hidden flex flex-col justify-between transition-colors ${
                      isDown
                        ? 'bg-rose-50/75 dark:bg-rose-950/25 border-rose-300 dark:border-rose-800'
                        : idx === 0
                        ? 'bg-emerald-50/45 dark:bg-emerald-950/20 border-emerald-200/90 dark:border-emerald-800/70'
                        : 'bg-sky-50/45 dark:bg-sky-950/20 border-sky-200/90 dark:border-sky-800/70'
                    }`}
                  >
                    <div
                      className={`px-4 py-2.5 border-b flex items-start justify-between gap-2 ${
                        isDown
                          ? 'bg-rose-100/70 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/70'
                          : idx === 0
                          ? 'bg-emerald-100/60 dark:bg-emerald-950/45 border-emerald-200/80 dark:border-emerald-800/60'
                          : 'bg-sky-100/60 dark:bg-sky-950/45 border-sky-200/80 dark:border-sky-800/60'
                      }`}
                    >
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {isp.name}
                        </h3>
                        <div className="mt-0.5 text-[11px] font-mono text-slate-600 dark:text-slate-300 truncate">
                          {isp.iface}
                        </div>
                      </div>
                      <span
                        className={`text-xs font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-1 ${
                          isDown
                            ? 'text-rose-800 dark:text-rose-300'
                            : carryingFailover
                            ? 'text-amber-800 dark:text-amber-300'
                            : 'text-emerald-800 dark:text-emerald-300'
                        }`}
                      >
                        {isDown ? (
                          <>
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            Loss / Down
                          </>
                        ) : carryingFailover ? (
                          'Failover Aktif'
                        ) : (
                          'Normal'
                        )}
                      </span>
                    </div>

                    <div className="p-3.5 sm:p-4 space-y-3 flex-1">

                      <div className="flex items-baseline justify-between gap-2">
                        <div
                          className={`text-2xl font-semibold font-mono tabular-nums ${
                            isDown ? 'text-rose-800 dark:text-rose-300' : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {isp.rxMbps.toFixed(1).replace('.', ',')}
                          <span className="text-xs font-normal text-slate-600 dark:text-slate-300"> Mbps</span>
                        </div>
                        <div className="flex items-center gap-2.5 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          <span className="inline-flex items-center gap-0.5">
                            <ArrowDown className="w-3 h-3 text-emerald-800 dark:text-emerald-300" />
                            {isp.rxMbps.toFixed(1).replace('.', ',')}
                          </span>
                          <span className="inline-flex items-center gap-0.5">
                            <ArrowUp className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                            {isp.txMbps.toFixed(1).replace('.', ',')}
                          </span>
                        </div>
                      </div>

                      <BandwidthBars
                        values={chartValues}
                        labels={activeSeries.labels}
                        maxValue={isp.capacityMbps}
                        tone={isDown ? 'rose' : idx === 0 ? 'emerald' : 'sky'}
                        ariaLabel={`Grafik trafik ${isp.name}`}
                      />

                      <div className="space-y-1">
                        <div className="h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                          <div
                            style={{ width: `${isDown ? 0 : utilPct}%` }}
                            className={`h-full rounded-full transition-opacity ${
                              isDown ? 'bg-rose-500' : utilPct >= 85 ? 'bg-amber-500' : 'bg-emerald-500 dark:bg-emerald-400'
                            }`}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-700 dark:text-slate-300 font-mono tabular-nums">
                          <span>
                            {utilPct}% dari {isp.capacityMbps}M · {isDown ? 'Timeout' : `${isp.latencyMs} ms`}
                          </span>
                          <span className={isDown ? 'text-rose-800 dark:text-rose-300 font-medium' : ''}>
                            Loss {isp.packetLossPct}%
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="px-3.5 sm:px-4 py-2.5 border-t border-slate-200/70 dark:border-slate-800/80 bg-slate-100/50 dark:bg-slate-900/40 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-600 dark:text-slate-300 truncate font-mono">
                        Cek: {isp.checkHosts}
                      </span>
                      {isLiveMode ? (
                        <span className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300 whitespace-nowrap shrink-0">
                          Sensor Live
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => toggleIspLoss(isp.id)}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-md border whitespace-nowrap shrink-0 transition-colors ${
                            isDown
                              ? 'border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                              : 'border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                          }`}
                          title={
                            isDown
                              ? 'Pulihkan simulasi koneksi ISP ini'
                              : otherHealthy
                              ? 'Simulasikan ISP ini loss dan alihkan trafik ke ISP lain'
                              : 'Simulasikan kedua ISP down'
                          }
                        >
                          {isDown ? 'Pulihkan' : 'Simulasi Loss'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Card 3: Dikirim ke CCR2004 vs Terpakai di CCR2004 + Dual-Series Trend Chart */}
              {(() => {
                const overheadDown = Math.max(0, Number((displayCcrBw.rbToCcrDownMbps - displayCcrBw.ccrUsedDownMbps).toFixed(1)));
                const overheadPct =
                  displayCcrBw.rbToCcrDownMbps > 0
                    ? ((overheadDown / displayCcrBw.rbToCcrDownMbps) * 100).toFixed(1).replace('.', ',')
                    : '0,0';
                const sentPct = Math.min(100, Math.round((displayCcrBw.rbToCcrDownMbps / displayCcrBw.portCapacityMbps) * 100));
                return (
                  <div className="bg-slate-100/80 dark:bg-slate-800/55 border border-slate-300/80 dark:border-slate-700 rounded-xl overflow-hidden flex flex-col justify-between">
                    <div className="px-4 py-2.5 border-b border-slate-300/70 dark:border-slate-700/80 bg-slate-200/70 dark:bg-slate-800/90 flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          RB4011 → CCR2004
                        </h3>
                        <div className="mt-0.5 text-[11px] font-mono text-slate-600 dark:text-slate-300 truncate">
                          {displayCcrBw.rbToCcrIface}
                        </div>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0">
                        {sentPct}% port 1G
                      </span>
                    </div>

                    <div className="p-3.5 sm:p-4 space-y-3 flex-1">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-300">Dikirim ke CCR</div>
                          <div className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                            {displayCcrBw.rbToCcrDownMbps.toFixed(1).replace('.', ',')}
                            <span className="text-[11px] font-normal text-slate-600 dark:text-slate-300"> Mbps</span>
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            Up {displayCcrBw.rbToCcrUpMbps.toFixed(1).replace('.', ',')} · dr 1.000M
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-300">Terpakai di CCR</div>
                          <div className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-sky-800 dark:text-sky-300">
                            {displayCcrBw.ccrUsedDownMbps.toFixed(1).replace('.', ',')}
                            <span className="text-[11px] font-normal text-slate-600 dark:text-slate-300"> Mbps</span>
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            Selisih {overheadDown.toFixed(1).replace('.', ',')}M ({overheadPct}%)
                          </div>
                        </div>
                      </div>

                      <BandwidthBars
                        values={activeSeries.sent}
                        secondaryValues={activeSeries.used}
                        labels={activeSeries.labels}
                        maxValue={displayCcrBw.ispSumCapacityMbps}
                        tone="slate"
                        ariaLabel="Perbandingan bandwidth dikirim vs terpakai di CCR2004"
                      />
                    </div>

                    <div className="px-3.5 sm:px-4 py-2.5 border-t border-slate-200/80 dark:border-slate-700/80 bg-slate-200/40 dark:bg-slate-900/40 space-y-1">
                      {displayCcrBw.ccrByLink.map((lnk) => {
                        const theme = getOltColorTheme(lnk.label);
                        return (
                          <div key={lnk.label} className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                              <span className={`w-2 h-2 rounded-full shrink-0 ${theme.dot}`} />
                              <span className={`font-medium truncate ${theme.text}`}>{lnk.label}</span>
                            </span>
                            <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
                              {lnk.downMbps.toFixed(1).replace('.', ',')} ↓ · {lnk.upMbps.toFixed(1).replace('.', ',')} ↑
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Wide Combined Real-Time Traffic Graph (NOC-style, interactive hover/touch tooltip) */}
            {(() => {
              const isp1Name = displayIspUplinks[0]?.name || 'ISP 1';
              const isp2Name = displayIspUplinks[1]?.name || 'ISP 2';
              const combinedSeries: ChartSeriesDef[] = [];
              if (chartVisible.isp1) {
                combinedSeries.push({
                  id: 'isp1',
                  label: isp1Name,
                  values: activeSeries.isp1,
                  stroke: '#059669',
                  fill: '#10b981',
                  dot: '#059669',
                });
              }
              if (chartVisible.isp2) {
                combinedSeries.push({
                  id: 'isp2',
                  label: isp2Name,
                  values: activeSeries.isp2,
                  stroke: '#0284c7',
                  fill: '#38bdf8',
                  dot: '#0284c7',
                });
              }
              if (chartVisible.sent) {
                combinedSeries.push({
                  id: 'sent',
                  label: 'Kirim → CCR',
                  values: activeSeries.sent,
                  stroke: '#64748b',
                  fill: '#94a3b8',
                  dot: '#64748b',
                  dashed: true,
                });
              }
              if (chartVisible.used) {
                combinedSeries.push({
                  id: 'used',
                  label: 'Terpakai CCR',
                  values: activeSeries.used,
                  stroke: '#d97706',
                  fill: '#f59e0b',
                  dot: '#d97706',
                });
              }

              const hasSent = activeSeries.sent.some((v) => v > 0);
              const summaryArr = hasSent ? activeSeries.sent : activeSeries.used;
              const summaryLabel = hasSent ? 'Kirim CCR' : 'Terpakai CCR';
              const avgMain =
                summaryArr.length > 0 ? summaryArr.reduce((a, b) => a + b, 0) / summaryArr.length : 0;
              const peakMain = summaryArr.length > 0 ? Math.max(...summaryArr) : 0;

              return (
                <div className="bg-slate-100/70 dark:bg-slate-900 border border-slate-300/80 dark:border-slate-700/80 rounded-xl overflow-hidden">
                  <div className="px-4 py-3 bg-slate-200/60 dark:bg-slate-800/80 border-b border-slate-300/70 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Grafik Tren Gabungan (Mbps)
                      </h3>
                      <p className="text-[11px] text-slate-700 dark:text-slate-300 font-mono tabular-nums">
                        {summaryLabel}: rata-rata {avgMain.toFixed(1).replace('.', ',')} Mbps · puncak {peakMain.toFixed(1).replace('.', ',')} Mbps · Arahkan kursor / sentuh grafik untuk detail
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      {(
                        [
                          { key: 'isp1', label: isp1Name.replace('ISP 1 — ', 'ISP 1 '), color: '#059669' },
                          { key: 'isp2', label: isp2Name.replace('ISP 2 — ', 'ISP 2 '), color: '#0284c7' },
                          { key: 'sent', label: 'Kirim CCR', color: '#64748b' },
                          { key: 'used', label: 'Terpakai CCR', color: '#d97706' },
                        ] as const
                      ).map((item) => {
                        const on = chartVisible[item.key];
                        return (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() =>
                              setChartVisible((prev) => ({
                                ...prev,
                                [item.key]: !prev[item.key],
                              }))
                            }
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border whitespace-nowrap transition-colors ${
                              on
                                ? 'border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-medium'
                                : 'border-slate-300/60 dark:border-slate-700 text-slate-600 dark:text-slate-300 opacity-60'
                            }`}
                          >
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: item.color }}
                            />
                            {item.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="p-3.5 sm:p-4 bg-slate-50/70 dark:bg-slate-950/35">
                    {combinedSeries.length === 0 ? (
                      <div className="py-12 text-center text-xs text-slate-600 dark:text-slate-300">
                        Pilih minimal satu jalur pada legenda di atas untuk menampilkan grafik.
                      </div>
                    ) : (
                      <TrafficAreaChart
                        series={combinedSeries}
                        labels={activeSeries.labels}
                        height={200}
                        showGrid
                        ariaLabel="Grafik tren gabungan 2 ISP dan transit CCR2004"
                      />
                    )}
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Row 2: Single Hairline KPI Strip (cuts visual clutter, clean 2x2 on mobile) */}
          <div className="bg-slate-100/75 dark:bg-slate-900 border border-slate-300/80 dark:border-slate-700/80 rounded-xl grid grid-cols-2 lg:grid-cols-4 overflow-hidden">
            <button
              type="button"
              onClick={() => {
                setStatusFilter('online');
                setActiveTab('pppoe');
              }}
              className="p-3 sm:p-4 text-left hover:bg-slate-200/60 dark:hover:bg-slate-800/60 transition-colors border-r border-b lg:border-b-0 border-slate-300/60 dark:border-slate-800"
            >
              <div className="text-[11px] sm:text-xs text-slate-700 dark:text-slate-300 flex items-center justify-between gap-1">
                <span className="truncate">{isLiveMode ? 'PPPoE Online' : 'PPPoE Online (Sampel)'}</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300 shrink-0" />
              </div>
              <div className="mt-1 text-lg sm:text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {counts.online}
                <span className="text-xs font-normal text-slate-600 dark:text-slate-300"> / {counts.total}</span>
              </div>
              <div className="mt-0.5 text-[11px] text-emerald-800 dark:text-emerald-300 tabular-nums">
                {counts.total > 0 ? Math.round((counts.online / counts.total) * 100) : 0}% aktif · {counts.isolir} isolir
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setStatusFilter('offline');
                setActiveTab('pppoe');
              }}
              className="p-3 sm:p-4 text-left hover:bg-rose-50/70 dark:hover:bg-rose-950/30 transition-colors border-b lg:border-b-0 lg:border-r border-slate-300/60 dark:border-slate-800"
            >
              <div className="text-[11px] sm:text-xs text-slate-700 dark:text-slate-300 flex items-center justify-between gap-1">
                <span className="truncate">Pelanggan Offline</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300 shrink-0" />
              </div>
              <div className="mt-1 text-lg sm:text-xl font-semibold font-mono tabular-nums text-rose-800 dark:text-rose-300">
                {counts.offline}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-700 dark:text-slate-300 tabular-nums">
                {isLiveMode ? `Ambang alert ${serverStatus?.config.alerts.offlineDelayMinutes ?? 3} mnt` : `${counts.losCount} LOS · ${counts.powerOffCount} mati lampu`}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('olt')}
              className="p-3 sm:p-4 text-left hover:bg-slate-200/60 dark:hover:bg-slate-800/60 transition-colors border-r border-slate-300/60 dark:border-slate-800"
            >
              <div className="text-[11px] sm:text-xs text-slate-700 dark:text-slate-300 flex items-center justify-between gap-1">
                <span className="truncate">{isLiveMode ? 'Router Inti Online' : 'Redaman Perlu Cek'}</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300 shrink-0" />
              </div>
              <div className={`mt-1 text-lg sm:text-xl font-semibold font-mono tabular-nums ${isLiveMode ? 'text-emerald-800 dark:text-emerald-300' : 'text-amber-800 dark:text-amber-300'}`}>
                {isLiveMode ? `${counts.devicesReady}/${counts.devicesTotal}` : counts.weak}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-700 dark:text-slate-300 tabular-nums">
                {isLiveMode ? 'RB4011 & CCR2004' : `≤ ${tgConfig.weakSignalDbm} dBm · ${counts.devicesReady}/${counts.devicesTotal} alat`}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('sync')}
              className="p-3 sm:p-4 text-left hover:bg-slate-200/60 dark:hover:bg-slate-800/60 transition-colors"
            >
              <div className="text-[11px] sm:text-xs text-slate-700 dark:text-slate-300 flex items-center justify-between gap-1">
                <span className="truncate">{isLiveMode ? 'Status WireGuard' : 'Selisih Finance'}</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300 shrink-0" />
              </div>
              <div className="mt-1 text-lg sm:text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {isLiveMode
                  ? liveSnap?.wgTunnel.status === 'terhubung'
                    ? 'Aktif'
                    : liveSnap?.wgTunnel.status === 'tidak-tersedia'
                    ? 'N/A'
                    : 'Cek'
                  : syncStats.totalIssues}
              </div>
              <div className="mt-0.5 text-[11px] text-amber-800 dark:text-amber-300 tabular-nums truncate">
                {isLiveMode
                  ? liveSnap?.wgTunnel.available
                    ? formatHandshake(Math.max(0, liveSnap.wgTunnel.handshakeSecondsAgo))
                    : 'Buka Sinkron & Tunnel'
                  : `${syncStats.paidButIsolir.length} isolir · ${syncStats.overdueButActive.length} aktif`}
              </div>
            </button>
          </div>

          {/* Row 3: Core Devices + Dynamic Peringatan Terbaru */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <div className="lg:col-span-6 bg-slate-50/95 dark:bg-slate-900 border border-slate-300/80 dark:border-slate-700/80 rounded-xl overflow-hidden flex flex-col">
              <div className="px-4 py-3 bg-slate-200/60 dark:bg-slate-800/80 border-b border-slate-300/70 dark:border-slate-700/80 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Perangkat Inti &amp; Tunnel VPN
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('sync')}
                  className="text-xs font-medium text-blue-600 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
                >
                  Cek wg-vps
                </button>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-700 flex-1">
                {INITIAL_DEVICES.map((dev) => {
                  const liveRouter =
                    liveSnap && dev.id === 'rb4011'
                      ? liveSnap.routers.rb4011
                      : liveSnap && dev.id === 'ccr2004'
                      ? liveSnap.routers.ccr2004
                      : null;
                  const liveOlt = liveSnap?.olts?.find((o) => o.id === dev.id && o.enabled) || null;
                  const hasLive = Boolean(liveRouter || liveOlt);
                  const statusText = liveRouter
                    ? liveRouter.reachable
                      ? `Normal · CPU ${liveRouter.cpuPct}%`
                      : 'Tidak terjangkau'
                    : liveOlt
                    ? liveOlt.reachable
                      ? liveOlt.snmpOk
                        ? `SNMP OK · ${liveOlt.uptime}`
                        : `Web:${liveOlt.webPort} OK`
                      : 'Tidak terjangkau'
                    : dev.status === 'siap'
                    ? 'Normal'
                    : 'Perlu cek';
                  const isOk = liveRouter
                    ? liveRouter.reachable
                    : liveOlt
                    ? liveOlt.reachable
                    : dev.status === 'siap';
                  const metricText = liveRouter
                    ? `${liveRouter.latencyMs} ms`
                    : liveOlt
                    ? liveOlt.reachable
                      ? `${liveOlt.latencyMs} ms`
                      : '—'
                    : devicePing[dev.id];
                  const addrText = liveRouter ? liveRouter.host : liveOlt ? liveOlt.host : dev.address;

                  return (
                    <button
                      key={dev.id}
                      type="button"
                      onClick={() => setDetailDevice(dev)}
                      className="w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {dev.name}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 truncate">
                          {dev.role} · <span className="font-mono">{addrText}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {metricText}
                        </span>
                        <span
                          className={`text-xs font-medium whitespace-nowrap ${
                            isOk
                              ? 'text-emerald-800 dark:text-emerald-300'
                              : hasLive
                              ? 'text-rose-800 dark:text-rose-300'
                              : 'text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          {statusText}
                        </span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-6 bg-slate-50/95 dark:bg-slate-900 border border-slate-300/80 dark:border-slate-700/80 rounded-xl overflow-hidden flex flex-col">
              <div
                className={`px-4 py-3 border-b flex items-center justify-between gap-2 ${
                  visibleAlerts.length + (isLiveMode ? 0 : ispUplinks.filter((u) => u.status !== 'normal').length) > 0
                    ? 'bg-amber-100/65 dark:bg-amber-950/40 border-amber-200/90 dark:border-amber-800/60'
                    : 'bg-emerald-100/50 dark:bg-emerald-950/35 border-emerald-200/80 dark:border-emerald-800/50'
                }`}
              >
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Peringatan Terbaru ({visibleAlerts.length + (isLiveMode ? 0 : ispUplinks.filter((u) => u.status !== 'normal').length)})
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('telegram')}
                  className="text-xs font-medium text-blue-600 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
                >
                  Atur Bot
                </button>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-700 flex-1">
                {!isLiveMode &&
                  ispUplinks
                    .filter((u) => u.status !== 'normal')
                    .map((downIsp) => (
                      <div key={downIsp.id} className="px-4 py-3 flex items-start justify-between gap-3">
                        <div className="space-y-0.5 min-w-0">
                          <div className="text-xs font-semibold text-rose-800 dark:text-rose-300">
                            {downIsp.name} Packet Loss 100%
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            {ispUplinks.some((u) => u.id !== downIsp.id && u.status === 'normal')
                              ? 'Failover aktif ke ISP cadangan.'
                              : 'Kedua ISP sedang down — trafik CCR terhenti.'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleIspLoss(downIsp.id)}
                          className="px-2 py-1 text-[11px] font-medium border border-emerald-300 dark:border-emerald-700 rounded text-emerald-700 dark:text-emerald-300 whitespace-nowrap shrink-0"
                        >
                          Pulihkan
                        </button>
                      </div>
                    ))}

                {visibleAlerts.length === 0 && (isLiveMode || ispUplinks.every((u) => u.status === 'normal')) ? (
                  <div className="px-4 py-8 text-center text-xs text-slate-600 dark:text-slate-300 space-y-2">
                    <div>
                      {isLiveMode
                        ? 'Tidak ada peringatan aktif — jaringan terpantau normal.'
                        : 'Semua peringatan aktif sudah ditandai selesai.'}
                    </div>
                    {!isLiveMode && (
                      <button
                        type="button"
                        onClick={() => setAlerts(INITIAL_NETWORK_ALERTS)}
                        className="text-blue-600 dark:text-sky-400 hover:underline font-medium"
                      >
                        Tampilkan ulang contoh peringatan
                      </button>
                    )}
                  </div>
                ) : (
                  visibleAlerts.map((alt) => (
                    <div key={alt.id} className="px-4 py-2.5 flex items-start justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2 text-xs">
                          <span
                            className={`font-semibold truncate ${
                              alt.severity === 'critical'
                                ? 'text-rose-800 dark:text-rose-300'
                                : alt.severity === 'warning'
                                ? 'text-amber-800 dark:text-amber-300'
                                : 'text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            {alt.title}
                          </span>
                          <span className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 shrink-0">{alt.time}</span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{alt.detail}</p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (alt.oltId) setSelectedOltId(alt.oltId);
                            if (alt.clientId) {
                              const found = displayClients.find((c) => c.id === alt.clientId);
                              if (found) setDetailClient(found);
                            } else {
                              setActiveTab(alt.targetTab);
                            }
                          }}
                          className="px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded whitespace-nowrap"
                        >
                          Cek
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleResolveAlert(alt.id)}
                          className="px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400 rounded whitespace-nowrap"
                        >
                          Selesai
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Row 4: Selisih Finance <-> PPPoE + Top Pemakai Bandwidth (moved into Monitoring) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <div className="lg:col-span-6 bg-slate-50/95 dark:bg-slate-900 border border-slate-300/80 dark:border-slate-700/80 rounded-xl overflow-hidden flex flex-col">
              <div
                className={`px-4 py-3 border-b flex items-center justify-between gap-2 ${
                  syncStats.totalIssues > 0
                    ? 'bg-amber-100/65 dark:bg-amber-950/40 border-amber-200/90 dark:border-amber-800/60'
                    : 'bg-slate-200/60 dark:bg-slate-800/80 border-slate-300/70 dark:border-slate-700/80'
                }`}
              >
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Selisih Finance ↔ PPPoE ({syncStats.totalIssues})
                </h2>
                <span className="text-[11px] text-slate-600 dark:text-slate-300">
                  {isLiveMode ? 'Rekonsiliasi live' : 'Simulasi rekonsiliasi'}
                </span>
              </div>

              <div className="divide-y divide-slate-200/80 dark:divide-slate-800 flex-1 text-xs">
                {syncStats.totalIssues === 0 && (
                  <div className="px-4 py-10 text-center text-slate-600 dark:text-slate-300">
                    Semua status tagihan Finance dan sesi PPPoE sudah selaras.
                  </div>
                )}

                {syncStats.paidButIsolir.map((c) => (
                  <div key={c.id} className="p-4 flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-semibold text-emerald-800 dark:text-emerald-300">
                        Lunas tapi masih Isolir
                      </div>
                      <div className="text-slate-900 dark:text-slate-100 font-medium">
                        {c.customerName} <span className="font-mono text-slate-600 dark:text-slate-300">({c.pppoeUser})</span>
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300">{c.dueDateLabel}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleReleaseIsolir(c.id)}
                      className="px-3 py-1.5 text-[11px] font-medium bg-emerald-600 text-white rounded-md hover:bg-emerald-700 whitespace-nowrap shrink-0"
                    >
                      Lepas Isolir (Simulasi)
                    </button>
                  </div>
                ))}

                {syncStats.overdueButActive.map((c) => (
                  <div key={c.id} className="p-4 flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-semibold text-amber-800 dark:text-amber-300">
                        Belum lunas tapi masih Aktif
                      </div>
                      <div className="text-slate-900 dark:text-slate-100 font-medium">
                        {c.customerName} <span className="font-mono text-slate-600 dark:text-slate-300">({c.pppoeUser})</span>
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300">
                        {c.dueDateLabel} · sedang memakai {formatMbps(c.downMbps)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleSimulateIsolir(c.id)}
                        className="px-3 py-1.5 text-[11px] font-medium border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 rounded-md hover:bg-amber-50 dark:hover:bg-amber-950/40 whitespace-nowrap"
                      >
                        Isolir (Simulasi)
                      </button>
                    </div>
                  </div>
                ))}

                {syncStats.unmapped.map((u) => (
                  <div key={u.id} className="p-4 flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-semibold text-slate-700 dark:text-slate-200">
                        Akun PPPoE belum terdaftar di Finance
                      </div>
                      <div className="font-mono text-slate-900 dark:text-slate-100">
                        {u.pppoeUser} · {u.ipAddress}
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300">
                        {u.oltName} {u.ponPort} · {formatMbps(u.downMbps)} · {u.durationLabel}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setUnregistered((prev) => prev.filter((x) => x.id !== u.id));
                        setToast(`Simulasi: akun ${u.pppoeUser} ditandai sudah dipetakan.`);
                      }}
                      className="px-3 py-1.5 text-[11px] font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      Tandai Terpetakan
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-6 bg-slate-50/95 dark:bg-slate-900 border border-slate-300/80 dark:border-slate-700/80 rounded-xl overflow-hidden flex flex-col">
              <div className="px-4 py-3 bg-sky-100/55 dark:bg-sky-950/35 border-b border-sky-200/80 dark:border-sky-800/60 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {isLiveMode ? 'Top Pemakai Bandwidth' : 'Top Pemakai Bandwidth (Simulasi)'}
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('pppoe')}
                  className="text-xs font-medium text-sky-800 dark:text-sky-300 hover:underline whitespace-nowrap shrink-0"
                >
                  Lihat Semua PPPoE
                </button>
              </div>
              <div className="overflow-x-auto flex-1">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="text-slate-700 dark:text-slate-300">
                      <th className="px-4 py-2 font-semibold whitespace-nowrap">Pelanggan</th>
                      <th className="px-4 py-2 font-semibold text-right whitespace-nowrap">Down / Up</th>
                      <th className="px-4 py-2 font-semibold whitespace-nowrap">Porsi</th>
                      <th className="px-4 py-2 font-semibold text-right whitespace-nowrap">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topBandwidthClients.slice(0, 6).map((c) => {
                      const pct = Math.min(100, Math.round((c.downMbps / 65) * 100));
                      return (
                        <tr key={c.id}>
                          <td className="px-4 py-2.5">
                            <div className="font-medium text-slate-900 dark:text-slate-100">{c.customerName}</div>
                            <div className="text-[10px] font-mono text-slate-600 dark:text-slate-300">
                              {c.packageName} · {c.area}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-right whitespace-nowrap">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {c.downMbps.toFixed(1).replace('.', ',')} Mbps
                            </div>
                            <div className="text-[10px] text-slate-600 dark:text-slate-300">
                              Up {c.upMbps.toFixed(1).replace('.', ',')} Mbps
                            </div>
                          </td>
                          <td className="px-4 py-2.5 min-w-[90px]">
                            <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                              <div
                                style={{ width: `${pct}%` }}
                                className="h-full rounded-full bg-sky-500 dark:bg-sky-400"
                              />
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openModemPreview(c)}
                              className="text-[11px] font-medium text-blue-600 dark:text-sky-400 hover:underline"
                            >
                              Cek Modem
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: PPPOE ==================== */}
      {activeTab === 'pppoe' && (
        <div className="space-y-4">
          <div className="border border-slate-300/90 dark:border-slate-700/80 rounded-xl grid grid-cols-2 lg:grid-cols-4 overflow-hidden text-xs">
            <button
              type="button"
              onClick={() => setStatusFilter('online')}
              className={`p-3 sm:p-4 text-left border-r border-b lg:border-b-0 border-emerald-200/90 dark:border-emerald-800/60 transition-colors ${
                statusFilter === 'online'
                  ? 'bg-emerald-100/95 dark:bg-emerald-900/50 ring-2 ring-inset ring-emerald-600/40'
                  : 'bg-emerald-50/85 dark:bg-emerald-950/30 hover:bg-emerald-100/75 dark:hover:bg-emerald-900/40'
              }`}
            >
              <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-900/80 dark:text-emerald-200/90">
                Online
              </div>
              <div className="mt-0.5 text-xl font-bold font-mono tabular-nums text-emerald-800 dark:text-emerald-300">
                {counts.online}
              </div>
              <div className="text-[11px] text-emerald-900/75 dark:text-emerald-200/80 tabular-nums">dari {counts.total} akun</div>
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('offline')}
              className={`p-3 sm:p-4 text-left border-b lg:border-b-0 lg:border-r border-rose-200/90 dark:border-rose-800/60 transition-colors ${
                statusFilter === 'offline'
                  ? 'bg-rose-100/95 dark:bg-rose-900/50 ring-2 ring-inset ring-rose-600/40'
                  : 'bg-rose-50/85 dark:bg-rose-950/30 hover:bg-rose-100/75 dark:hover:bg-rose-900/40'
              }`}
            >
              <div className="text-[11px] font-semibold uppercase tracking-wide text-rose-900/80 dark:text-rose-200/90">
                Offline
              </div>
              <div className="mt-0.5 text-xl font-bold font-mono tabular-nums text-rose-800 dark:text-rose-300">
                {counts.offline}
              </div>
              <div className="text-[11px] text-rose-900/75 dark:text-rose-200/80 tabular-nums">
                {isLiveMode ? 'Menunggu sesi aktif' : `${counts.losCount} LOS · ${counts.powerOffCount} mati lampu`}
              </div>
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('isolir')}
              className={`p-3 sm:p-4 text-left border-r border-amber-200/90 dark:border-amber-800/60 transition-colors ${
                statusFilter === 'isolir'
                  ? 'bg-amber-100/95 dark:bg-amber-900/50 ring-2 ring-inset ring-amber-600/40'
                  : 'bg-amber-50/85 dark:bg-amber-950/30 hover:bg-amber-100/75 dark:hover:bg-amber-900/40'
              }`}
            >
              <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-900/80 dark:text-amber-200/90">
                Profil Isolir
              </div>
              <div className="mt-0.5 text-xl font-bold font-mono tabular-nums text-amber-800 dark:text-amber-300">
                {counts.isolir}
              </div>
              <div className="text-[11px] text-amber-900/75 dark:text-amber-200/80">Terbaca dari CCR2004</div>
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('weak')}
              className={`p-3 sm:p-4 text-left transition-colors ${
                statusFilter === 'weak'
                  ? 'bg-orange-100/95 dark:bg-orange-900/50 ring-2 ring-inset ring-orange-600/40'
                  : 'bg-orange-50/85 dark:bg-orange-950/30 hover:bg-orange-100/75 dark:hover:bg-orange-900/40'
              }`}
            >
              <div className="text-[11px] font-semibold uppercase tracking-wide text-orange-900/80 dark:text-orange-200/90">
                Redaman Lemah
              </div>
              <div className="mt-0.5 text-xl font-bold font-mono tabular-nums text-orange-800 dark:text-orange-300">
                {counts.weak}
              </div>
              <div className="text-[11px] text-orange-900/75 dark:text-orange-200/80">≤ {tgConfig.weakSignalDbm} dBm</div>
            </button>
          </div>

          {/* Sortable & Paginated PPPoE Client Table */}
          <div className="bg-slate-50/95 dark:bg-slate-900 border border-slate-300/80 dark:border-slate-700/80 rounded-xl overflow-hidden">
            <div className="p-4 bg-slate-200/55 dark:bg-slate-800/75 border-b border-slate-300/70 dark:border-slate-700/80 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama, username PPPoE, IP, area, OLT..."
                  className="w-full pl-8 pr-3 py-2 text-xs border border-slate-300 dark:border-slate-600 rounded-lg bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-400/40"
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="flex flex-nowrap items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto">
                  {[
                    { key: 'all' as PppoeFilter, label: 'Semua' },
                    { key: 'issue' as PppoeFilter, label: 'Bermasalah' },
                    { key: 'online' as PppoeFilter, label: 'Online' },
                    { key: 'offline' as PppoeFilter, label: 'Offline' },
                    { key: 'isolir' as PppoeFilter, label: 'Isolir' },
                    { key: 'weak' as PppoeFilter, label: 'Redaman' },
                  ].map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setStatusFilter(f.key)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                        statusFilter === f.key
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {!isLiveMode && (
                  <select
                    value={oltFilter}
                    onChange={(e) => setOltFilter(e.target.value)}
                    className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                  >
                    <option value="ALL">Semua OLT</option>
                    {INITIAL_OLTS.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {/* Mobile Card List View (zero horizontal scroll on iPhone/small screens) */}
            <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-700">
              {paginatedClients.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-slate-600 dark:text-slate-300">
                  Tidak ada data yang cocok dengan filter saat ini.
                </div>
              ) : (
                paginatedClients.map((c) => {
                  const isWeak = c.rxDbm !== null && c.rxDbm <= tgConfig.weakSignalDbm;
                  return (
                    <div key={c.id} className="p-3.5 space-y-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {c.customerName}
                          </div>
                          <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300 truncate">
                            {c.pppoeUser} · {c.packageName}
                          </div>
                        </div>
                        <div className="shrink-0">{renderStatusLabel(c.status, c.disconnectCause)}</div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 py-2 border-y border-slate-300 dark:border-slate-600/80 text-[11px]">
                        <div>
                          <div className="text-slate-600 dark:text-slate-300">OLT / IP</div>
                          <div className="font-mono text-slate-700 dark:text-slate-200 truncate">
                            {isLiveMode ? c.ipAddress : `${c.oltName.replace('OLT ', '')} ${c.ponPort}`}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-600 dark:text-slate-300">{isLiveMode ? 'Durasi' : 'Trafik ↓/↑'}</div>
                          <div className="font-mono tabular-nums text-slate-700 dark:text-slate-200 truncate">
                            {isLiveMode
                              ? c.durationLabel
                              : c.status === 'offline'
                              ? '—'
                              : `${c.downMbps.toFixed(1).replace('.', ',')} / ${c.upMbps.toFixed(1).replace('.', ',')}`}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-slate-600 dark:text-slate-300">Redaman</div>
                          <div
                            className={`font-mono tabular-nums font-medium ${
                              c.rxDbm === null
                                ? 'text-slate-600 dark:text-slate-300'
                                : isWeak
                                ? 'text-amber-800 dark:text-amber-300'
                                : 'text-emerald-800 dark:text-emerald-300'
                            }`}
                          >
                            {formatDbm(c.rxDbm)}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => openModemPreview(c)}
                          disabled={c.status === 'offline'}
                          className="py-1.5 px-2.5 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 disabled:opacity-40 whitespace-nowrap"
                        >
                          Buka Modem
                        </button>
                        <button
                          type="button"
                          onClick={() => setDetailClient(c)}
                          className="py-1.5 px-2.5 text-[11px] font-medium rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 whitespace-nowrap"
                        >
                          Detail
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Desktop Table View */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="text-slate-600 dark:text-slate-300">
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('name')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                      >
                        Pelanggan &amp; PPPoE
                        <ArrowUpDown className="w-3 h-3 opacity-70" />
                      </button>
                    </th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">OLT / PON</th>
                    <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('bandwidth')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                      >
                        Trafik
                        <ArrowUpDown className="w-3 h-3 opacity-70" />
                      </button>
                    </th>
                    <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('rx')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                      >
                        Redaman Rx
                        <ArrowUpDown className="w-3 h-3 opacity-70" />
                      </button>
                    </th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('offline')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                      >
                        Durasi
                        <ArrowUpDown className="w-3 h-3 opacity-70" />
                      </button>
                    </th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Status &amp; Penyebab</th>
                    <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedClients.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-600 dark:text-slate-300">
                        Tidak ada data yang cocok dengan filter saat ini.
                      </td>
                    </tr>
                  ) : (
                    paginatedClients.map((c) => {
                      const isWeak = c.rxDbm !== null && c.rxDbm <= tgConfig.weakSignalDbm;
                      const isSyncIssue =
                        (c.billingStatus === 'lunas' && c.status === 'isolir') ||
                        (c.billingStatus === 'belum-lunas' && c.status === 'online');
                      return (
                        <tr key={c.id} className="transition-colors">
                          <td className="px-4 py-2.5 min-w-[200px]">
                            <div className="font-medium text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                              <span>{c.customerName}</span>
                              {isSyncIssue && (
                                <span
                                  className="text-[10px] font-medium text-amber-800 dark:text-amber-300"
                                  title="Ada selisih status antara Finance dan PPPoE"
                                >
                                  · Cek Finance
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
                              {c.pppoeUser} · {c.packageName}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap text-slate-700 dark:text-slate-300">
                            <div>{c.oltName.replace('OLT ', '')}</div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-300">
                              {c.ponPort} · {c.area}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-right whitespace-nowrap text-slate-700 dark:text-slate-300">
                            {c.status === 'offline' ? (
                              <span className="text-slate-600 dark:text-slate-300">—</span>
                            ) : (
                              <>
                                <div>{c.downMbps.toFixed(1).replace('.', ',')} ↓</div>
                                <div className="text-[10px] text-slate-600 dark:text-slate-300">{c.upMbps.toFixed(1).replace('.', ',')} ↑</div>
                              </>
                            )}
                          </td>
                          <td
                            className={`px-4 py-2.5 font-mono tabular-nums text-right whitespace-nowrap font-medium ${
                              c.rxDbm === null
                                ? 'text-slate-600 dark:text-slate-300'
                                : isWeak
                                ? 'text-amber-800 dark:text-amber-300'
                                : 'text-emerald-800 dark:text-emerald-300'
                            }`}
                          >
                            {formatDbm(c.rxDbm)}
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                            {c.durationLabel}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            {renderStatusLabel(c.status, c.disconnectCause)}
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openModemPreview(c)}
                                disabled={c.status === 'offline'}
                                title={c.status === 'offline' ? 'Modem offline — tidak bisa diremote' : 'Buka pratinjau modem'}
                                className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                              >
                                Buka Modem
                              </button>
                              <button
                                type="button"
                                onClick={() => setDetailClient(c)}
                                className="px-2.5 py-1 text-[11px] font-medium rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                              >
                                Detail
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="px-4 py-2.5 border-t border-slate-300 dark:border-slate-600 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
              <div className="tabular-nums">
                Menampilkan {filteredClients.length === 0 ? 0 : (page - 1) * pageSize + 1}–
                {Math.min(page * pageSize, filteredClients.length)} dari {filteredClients.length}{' '}
                {isLiveMode ? 'sesi PPPoE' : 'sampel pelanggan'}
              </div>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Baris per halaman"
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value) as 6 | 12)}
                  className="px-2 py-1 text-xs border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                >
                  <option value={6}>6 / hal</option>
                  <option value={12}>12 / hal</option>
                </select>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="p-1 rounded border border-slate-300 dark:border-slate-600 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800"
                    aria-label="Halaman sebelumnya"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2 font-mono tabular-nums text-slate-700 dark:text-slate-200">
                    {page}/{totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="p-1 rounded border border-slate-300 dark:border-slate-600 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800"
                    aria-label="Halaman berikutnya"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: REMOTE MODEM ==================== */}
      {activeTab === 'remote' && (
        <div className="space-y-5">
          <div className="bg-emerald-50/55 dark:bg-emerald-950/20 border border-emerald-200/90 dark:border-emerald-800/70 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-emerald-800 dark:text-emerald-300 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Akses Modem &amp; Web OLT Privat (via WireGuard)
                </h2>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Teknisi cukup klik <strong>Buka Modem</strong> atau <strong>Web OLT</strong> tanpa membuka port ke
                  internet publik. Setiap aksi tercatat otomatis di riwayat audit.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {INITIAL_OLTS.map((olt) => {
                const theme = getOltColorTheme(`${olt.id} ${olt.vendor}`);
                return (
                  <button
                    key={olt.id}
                    type="button"
                    onClick={() => openOltWebPreview(olt.name, olt.subnet)}
                    className={`px-2.5 py-1.5 text-[11px] font-medium border rounded-md hover:opacity-90 inline-flex items-center gap-1.5 whitespace-nowrap ${theme.badgeBorder}`}
                  >
                    <span className={`w-2 h-2 rounded-full shrink-0 ${theme.dot}`} />
                    <ExternalLink className="w-3 h-3" />
                    Web {olt.vendor}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-slate-50/95 dark:bg-slate-900 border border-slate-300/80 dark:border-slate-700/80 rounded-xl overflow-hidden">
            <div className="p-4 bg-slate-200/55 dark:bg-slate-800/75 border-b border-slate-300/70 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={remoteSearch}
                  onChange={(e) => setRemoteSearch(e.target.value)}
                  placeholder="Cari nama pelanggan, IP, atau tipe modem..."
                  className="w-full pl-8 pr-3 py-2 text-xs border border-slate-300 dark:border-slate-600 rounded-lg bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
                {[
                  { key: 'all' as const, label: 'Semua Aktif' },
                  { key: 'online' as const, label: 'Normal' },
                  { key: 'weak' as const, label: 'Redaman Lemah' },
                ].map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setRemoteFilter(f.key)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                      remoteFilter === f.key
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="text-slate-600 dark:text-slate-300">
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Pelanggan</th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Perangkat ONT</th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">IP Privat PPPoE</th>
                    <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">Sinyal Rx</th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Perangkat Wi-Fi</th>
                    <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">Akses</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRemoteClients.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-2.5 min-w-[190px]">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{c.customerName}</div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300">
                          {c.pppoeUser} · {c.area}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap text-slate-700 dark:text-slate-300">
                        <div>{c.ontVendor}</div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300">SSID: {c.wifiSsid}</div>
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                        {c.ipAddress}:80
                      </td>
                      <td
                        className={`px-4 py-2.5 font-mono tabular-nums text-right whitespace-nowrap font-medium ${
                          c.rxDbm !== null && c.rxDbm <= tgConfig.weakSignalDbm
                            ? 'text-amber-800 dark:text-amber-300'
                            : 'text-emerald-800 dark:text-emerald-300'
                        }`}
                      >
                        {formatDbm(c.rxDbm)}
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                        {c.connectedDevices} perangkat
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openModemPreview(c)}
                          className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md hover:bg-slate-800 dark:hover:bg-white inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Buka Modem
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-slate-50/95 dark:bg-slate-900 border border-slate-300/80 dark:border-slate-700/80 rounded-xl overflow-hidden">
            <div className="px-4 py-3 bg-slate-200/60 dark:bg-slate-800/80 border-b border-slate-300/70 dark:border-slate-700/80 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Riwayat Akses Modem &amp; OLT (Audit Log)
              </h3>
              <span className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                {modemAudit.length} aktivitas tercatat
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="text-slate-600 dark:text-slate-300">
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Waktu</th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Petugas</th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Target</th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">IP</th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Tindakan</th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Catatan</th>
                  </tr>
                </thead>
                <tbody>
                  {modemAudit.map((row) => (
                    <tr key={row.id}>
                      <td className="px-4 py-2 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {row.timestamp}
                      </td>
                      <td className="px-4 py-2 whitespace-nowrap text-slate-700 dark:text-slate-200">{row.actor}</td>
                      <td className="px-4 py-2 whitespace-nowrap">
                        <span className="font-medium text-slate-900 dark:text-slate-100">{row.customerName}</span>
                        <span className="text-slate-600 dark:text-slate-300 ml-1.5 font-mono text-[11px]">{row.pppoeUser}</span>
                      </td>
                      <td className="px-4 py-2 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {row.targetIp}
                      </td>
                      <td className="px-4 py-2 whitespace-nowrap text-slate-800 dark:text-slate-200">{row.action}</td>
                      <td className="px-4 py-2 text-slate-600 dark:text-slate-300">{row.note || row.via}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: OLT & REDAMAN ==================== */}
      {activeTab === 'olt' && (
        <div className="space-y-5">
          {canEditServer && !serverStatus?.config.olts?.some((o) => o.enabled) && (
            <div className="px-4 py-3 rounded-xl border border-amber-200/90 dark:border-amber-800/70 bg-amber-50/60 dark:bg-amber-950/25 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="text-slate-600 dark:text-slate-300">
                Monitoring live 3 OLT (TCP Web + SNMPv2c uptime/status) siap diaktifkan. Isi IP privat &amp; community SNMP read-only OLT Anda.
              </span>
              <button
                type="button"
                onClick={() => setActiveTab('sync')}
                className="px-3 py-1.5 font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 whitespace-nowrap"
              >
                Atur OLT &amp; SNMP
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
            {INITIAL_OLTS.map((olt) => {
              const isSelected = selectedOltId === olt.id;
              const liveOlt = liveSnap?.olts?.find((o) => o.id === olt.id && o.enabled) || null;
              const bw = displayCcrBw.ccrByLink.find((l) => l.oltId === olt.id);
              const isDown = Boolean(liveOlt && !liveOlt.reachable);
              const isWarn = !liveOlt && olt.condition === 'warning';
              const theme = getOltColorTheme(`${olt.id} ${olt.vendor} ${olt.name}`);
              const cardTone = isDown
                ? `bg-rose-50/90 dark:bg-rose-950/35 border-rose-300 dark:border-rose-700 ${theme.accentLeft}`
                : isWarn
                ? `bg-amber-50/90 dark:bg-amber-950/35 border-amber-300 dark:border-amber-700 ${theme.accentLeft}`
                : theme.card;
              return (
                <div
                  key={olt.id}
                  className={`border rounded-xl p-4 flex flex-col justify-between gap-4 transition-colors ${cardTone} ${
                    isSelected ? theme.ringSelected : ''
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${theme.dot}`} />
                          <h3 className={`text-sm font-semibold truncate ${theme.text}`}>{olt.name}</h3>
                        </div>
                        <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-300 truncate">
                          {olt.tech} ·{' '}
                          <span className="font-mono">{liveOlt ? `${liveOlt.host}:${liveOlt.webPort}` : olt.subnet}</span>
                        </div>
                      </div>
                      <span
                        className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                          liveOlt
                            ? liveOlt.reachable
                              ? 'text-emerald-800 dark:text-emerald-300'
                              : 'text-rose-800 dark:text-rose-300'
                            : olt.condition === 'warning'
                            ? 'text-amber-800 dark:text-amber-300'
                            : 'text-emerald-800 dark:text-emerald-300'
                        }`}
                      >
                        {liveOlt ? (liveOlt.reachable ? 'Online (Live)' : 'Down (Live)') : olt.condition === 'warning' ? 'Perlu cek' : 'Normal'}
                      </span>
                    </div>

                    {liveOlt ? (
                      <div className="mt-4 space-y-2.5 pt-3 border-t border-slate-300 dark:border-slate-600 text-xs">
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <div className="text-[10px] text-slate-600 dark:text-slate-300">Latensi</div>
                            <div className="font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                              {liveOlt.reachable ? `${liveOlt.latencyMs} ms` : '—'}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-600 dark:text-slate-300">Web Port</div>
                            <div className={`font-semibold ${liveOlt.webPortOpen ? 'text-emerald-800 dark:text-emerald-300' : 'text-rose-800 dark:text-rose-300'}`}>
                              {liveOlt.webPortOpen ? 'Terbuka' : 'Tutup'}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-600 dark:text-slate-300">SNMP</div>
                            <div className={`font-semibold ${liveOlt.snmpOk ? 'text-emerald-800 dark:text-emerald-300' : 'text-slate-600 dark:text-slate-300'}`}>
                              {liveOlt.snmpOk ? 'OK' : '—'}
                            </div>
                          </div>
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5">
                          <div className="truncate">
                            Uptime: <span className="font-mono text-slate-700 dark:text-slate-200">{liveOlt.uptime}</span>
                            {liveOlt.sysName ? ` · ${liveOlt.sysName}` : ''}
                          </div>
                          {(liveOlt.sysDescr || liveOlt.error) && (
                            <div className="truncate text-[10px] font-mono">
                              {liveOlt.sysDescr || liveOlt.error}
                            </div>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="mt-4 grid grid-cols-4 gap-2 pt-3 border-t border-slate-300 dark:border-slate-600">
                        <div>
                          <div className="text-[10px] text-slate-600 dark:text-slate-300">ONU</div>
                          <div className="text-xs font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                            {olt.activeOnu}/{olt.totalOnu}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-600 dark:text-slate-300">Terlemah</div>
                          <div
                            className={`text-xs font-semibold font-mono tabular-nums ${
                              olt.worstRxDbm <= tgConfig.weakSignalDbm
                                ? 'text-amber-800 dark:text-amber-300'
                                : 'text-emerald-800 dark:text-emerald-300'
                            }`}
                          >
                            {olt.worstRxDbm.toFixed(1).replace('.', ',')}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-600 dark:text-slate-300">Trafik</div>
                          <div className="text-xs font-semibold font-mono tabular-nums text-sky-800 dark:text-sky-300">
                            {bw ? `${bw.downMbps.toFixed(0)}M` : '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-600 dark:text-slate-300">Suhu</div>
                          <div className="text-xs font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                            {olt.tempC}°C
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => openOltWebPreview(olt.name, olt.subnet)}
                      className="text-blue-600 dark:text-sky-400 hover:underline whitespace-nowrap text-[11px] font-medium"
                    >
                      Buka Web OLT
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedOltId(isSelected ? 'ALL' : olt.id)}
                      className="px-2.5 py-1 text-[11px] font-medium border border-slate-300 dark:border-slate-600 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      {isSelected ? 'Semua OLT' : 'Filter Port'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="bg-slate-50/95 dark:bg-slate-900 border border-slate-300/80 dark:border-slate-700/80 rounded-xl overflow-hidden">
            <div className="px-4 py-3 bg-slate-200/60 dark:bg-slate-800/80 border-b border-slate-300/70 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Status Port PON ({filteredPorts.length} port)
              </h2>
              <span className="text-xs text-slate-600 dark:text-slate-300">
                Klik baris port untuk melihat pelanggan di jalur tersebut
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="text-slate-600 dark:text-slate-300">
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">OLT</th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Port PON</th>
                    <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">ONU Online</th>
                    <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">Rata-rata Rx</th>
                    <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">Terlemah Rx</th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Kondisi</th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Keterangan</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPorts.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-600 dark:text-slate-300">
                        {isLiveMode && liveSnap ? (
                          <div className="space-y-1">
                            <div className="font-semibold text-slate-800 dark:text-slate-100">
                              Belum ada data tabel ONU / redaman dBm terbaca dari SNMP OLT.
                            </div>
                            <div>
                              {(liveSnap.olts || []).find((o) => o.enabled && o.onuNote)?.onuNote ||
                                'Data contoh dinonaktifkan saat mode Live. Pastikan community SNMP read-only aktif & OID firmware OLT sesuai.'}
                            </div>
                          </div>
                        ) : (
                          'Tidak ada port PON untuk filter ini.'
                        )}
                      </td>
                    </tr>
                  ) : (
                    filteredPorts.map((p) => {
                      const theme = getOltColorTheme(`${p.oltId} ${p.oltName}`);
                      return (
                        <tr
                          key={p.id}
                          onClick={() => {
                            setPortModalFilter('ALL');
                            setPortModalSearch('');
                            setSelectedPort(p);
                          }}
                          className={`cursor-pointer transition-colors ${theme.rowHover}`}
                        >
                          <td className={`px-4 py-2.5 font-semibold whitespace-nowrap ${theme.accentLeft} ${theme.text}`}>
                            <span className="inline-flex items-center gap-2">
                              <span className={`w-2 h-2 rounded-full shrink-0 ${theme.dot}`} />
                              {p.oltName}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 font-mono whitespace-nowrap text-slate-700 dark:text-slate-300">
                            {p.portLabel} · {p.tech}
                          </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-right whitespace-nowrap text-slate-800 dark:text-slate-200">
                        {p.onuOnline} / {p.onuTotal}
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-right whitespace-nowrap text-slate-700 dark:text-slate-300">
                        {formatDbm(p.avgRxDbm)}
                      </td>
                      <td
                        className={`px-4 py-2.5 font-mono tabular-nums text-right whitespace-nowrap font-medium ${
                          p.worstRxDbm !== null && p.worstRxDbm <= tgConfig.weakSignalDbm
                            ? 'text-amber-800 dark:text-amber-300'
                            : 'text-emerald-800 dark:text-emerald-300'
                        }`}
                      >
                        {formatDbm(p.worstRxDbm)}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span
                          className={`font-medium ${
                            p.condition === 'warning'
                              ? 'text-amber-800 dark:text-amber-300'
                              : p.condition === 'los'
                              ? 'text-rose-800 dark:text-rose-300'
                              : 'text-emerald-800 dark:text-emerald-300'
                          }`}
                        >
                          {p.condition === 'warning' ? 'Perlu cek' : p.condition === 'los' ? 'LOS' : 'Normal'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{p.note}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 4: SINKRON & TUNNEL ==================== */}
      {activeTab === 'sync' && (
        <div className="space-y-5">
          {/* WireGuard Tunnel Summary */}
          <div className="bg-slate-50/95 dark:bg-slate-900 border border-slate-300/80 dark:border-slate-700/80 rounded-xl overflow-hidden">
            <div className="px-4 py-3 bg-slate-200/60 dark:bg-slate-800/80 border-b border-slate-300/70 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Kesehatan Tunnel WireGuard ({liveSnap ? liveSnap.wgTunnel.interfaceName : wgTunnel.interfaceName})
                </h2>
                <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
                  VPS {wgTunnel.vpsEndpoint} ({wgTunnel.vpsTunnelIp}) ↔ RB4011 ({serverStatus?.config.rb4011.host || wgTunnel.rbTunnelIp})
                </div>
              </div>
              <span
                className={`text-xs font-medium ${
                  liveSnap
                    ? liveSnap.wgTunnel.status === 'terhubung'
                      ? 'text-emerald-800 dark:text-emerald-300'
                      : liveSnap.wgTunnel.status === 'tidak-tersedia'
                      ? 'text-slate-600 dark:text-slate-300'
                      : 'text-rose-800 dark:text-rose-300'
                    : 'text-emerald-800 dark:text-emerald-300'
                }`}
              >
                {liveSnap
                  ? liveSnap.wgTunnel.status === 'terhubung'
                    ? 'Terhubung (Live)'
                    : liveSnap.wgTunnel.status === 'tidak-tersedia'
                    ? 'wg tidak tersedia di host ini'
                    : 'Gangguan Tunnel'
                  : 'Terhubung (Pratinjau)'}
              </span>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 text-xs">
              <div className="p-3 sm:p-4 bg-emerald-50/80 dark:bg-emerald-950/25 border-r border-b lg:border-b-0 border-emerald-200/90 dark:border-emerald-800/60">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-900/80 dark:text-emerald-200/90">
                  Handshake Terakhir
                </div>
                <div className="mt-1 text-sm sm:text-base font-bold font-mono tabular-nums text-emerald-900 dark:text-emerald-200">
                  {liveSnap
                    ? liveSnap.wgTunnel.available && liveSnap.wgTunnel.handshakeSecondsAgo >= 0
                      ? formatHandshake(liveSnap.wgTunnel.handshakeSecondsAgo)
                      : '—'
                    : formatHandshake(wgTunnel.handshakeSecondsAgo)}
                </div>
              </div>
              <div className="p-3 sm:p-4 bg-sky-50/80 dark:bg-sky-950/25 border-b lg:border-b-0 lg:border-r border-sky-200/90 dark:border-sky-800/60">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-sky-900/80 dark:text-sky-200/90">
                  {liveSnap ? 'Peer Aktif' : 'Latensi Tunnel'}
                </div>
                <div className="mt-1 text-sm sm:text-base font-bold font-mono tabular-nums text-sky-900 dark:text-sky-200">
                  {liveSnap ? liveSnap.wgTunnel.peerCount : `${wgTunnel.pingMs} ms`}
                </div>
              </div>
              <div className="p-3 sm:p-4 bg-indigo-50/80 dark:bg-indigo-950/25 border-r border-indigo-200/90 dark:border-indigo-800/60">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-indigo-900/80 dark:text-indigo-200/90">
                  Transfer Masuk (RX)
                </div>
                <div className="mt-1 text-sm sm:text-base font-bold font-mono tabular-nums text-indigo-900 dark:text-indigo-200">
                  {liveSnap ? liveSnap.wgTunnel.rxLabel : wgTunnel.rxLabel}
                </div>
              </div>
              <div className="p-3 sm:p-4 bg-teal-50/80 dark:bg-teal-950/25">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-teal-900/80 dark:text-teal-200/90">
                  Transfer Keluar (TX)
                </div>
                <div className="mt-1 text-sm sm:text-base font-bold font-mono tabular-nums text-teal-900 dark:text-teal-200">
                  {liveSnap ? liveSnap.wgTunnel.txLabel : wgTunnel.txLabel}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto border-t border-slate-300 dark:border-slate-600">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-200/75 dark:bg-slate-800/90 border-b border-slate-300 dark:border-slate-700">
                  <tr className="text-slate-700 dark:text-slate-200">
                    <th className="px-4 py-2 font-semibold whitespace-nowrap">Perangkat</th>
                    <th className="px-4 py-2 font-semibold whitespace-nowrap">Alamat</th>
                    <th className="px-4 py-2 font-semibold whitespace-nowrap">Jalur</th>
                    <th className="px-4 py-2 font-semibold text-right whitespace-nowrap">Ping (Simulasi)</th>
                    <th className="px-4 py-2 font-semibold text-right whitespace-nowrap">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {INITIAL_DEVICES.map((d) => (
                    <tr key={d.id}>
                      <td className="px-4 py-2 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {d.name}
                      </td>
                      <td className="px-4 py-2 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {d.address}
                      </td>
                      <td className="px-4 py-2 text-slate-600 dark:text-slate-300 whitespace-nowrap">{d.accessPath}</td>
                      <td className="px-4 py-2 font-mono tabular-nums text-right text-emerald-800 dark:text-emerald-300 whitespace-nowrap">
                        {devicePing[d.id]}
                      </td>
                      <td className="px-4 py-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handlePingDevice(d.id, d.name)}
                          className="px-2.5 py-1 text-[11px] font-medium border border-slate-300 dark:border-slate-600 rounded hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                        >
                          Tes Ping
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Live Server Connection & Telegram Topic Configuration */}
          {liveCfgForm && (
            <div className="bg-slate-50/95 dark:bg-slate-900 border border-slate-300/80 dark:border-slate-700/80 rounded-xl overflow-hidden">
              <div className="px-4 py-3 bg-slate-200/60 dark:bg-slate-800/80 border-b border-slate-300/70 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Server className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" />
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Koneksi Server &amp; Topic Telegram (bot_monitoring)
                    </h2>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      Gunakan user RouterOS v7 REST API khusus read-only (mis. <span className="font-mono">api-monitor</span>). Password disimpan terenkripsi di server.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-4 shrink-0">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      disabled={!canEditServer}
                      checked={liveCfgForm.enabled}
                      onChange={(e) => setLiveCfgForm({ ...liveCfgForm, enabled: e.target.checked })}
                      className="w-4 h-4 rounded accent-emerald-600 disabled:opacity-50"
                    />
                    Aktifkan Monitoring Live
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      disabled={!canEditServer}
                      checked={liveCfgForm.alerts.telegramEnabled}
                      onChange={(e) =>
                        setLiveCfgForm({
                          ...liveCfgForm,
                          alerts: { ...liveCfgForm.alerts, telegramEnabled: e.target.checked },
                        })
                      }
                      className="w-4 h-4 rounded accent-emerald-600 disabled:opacity-50"
                    />
                    Kirim Alert Telegram
                  </label>
                </div>
              </div>

              <div className="p-4 space-y-5 text-xs">
                {!canEditServer && (
                  <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-300 flex items-center gap-2">
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>Hanya Superadmin / Owner yang dapat mengubah kredensial &amp; menguji koneksi router.</span>
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* RB4011 */}
                  <div className="rounded-xl border border-emerald-300/90 dark:border-emerald-800/80 bg-emerald-50/45 dark:bg-emerald-950/20 overflow-hidden">
                    <div className="px-3.5 py-2.5 bg-emerald-100/80 dark:bg-emerald-900/40 border-b border-emerald-300/80 dark:border-emerald-800/80 flex items-center gap-2">
                      <span className="w-5 h-5 rounded-md bg-emerald-600 text-white text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                        1
                      </span>
                      <span className="text-xs font-semibold text-emerald-950 dark:text-emerald-100">
                        RB4011 (2 ISP &amp; Failover)
                      </span>
                    </div>
                    <div className="p-3.5 space-y-3">
                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="col-span-2">
                        <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Host / IP VPN</label>
                        <input
                          type="text"
                          disabled={!canEditServer}
                          value={liveCfgForm.rb4011.host}
                          onChange={(e) =>
                            setLiveCfgForm({ ...liveCfgForm, rb4011: { ...liveCfgForm.rb4011, host: e.target.value } })
                          }
                          className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Port</label>
                        <input
                          type="number"
                          disabled={!canEditServer}
                          value={liveCfgForm.rb4011.port}
                          onChange={(e) =>
                            setLiveCfgForm({
                              ...liveCfgForm,
                              rb4011: { ...liveCfgForm.rb4011, port: Number(e.target.value) || 80 },
                            })
                          }
                          className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Username API</label>
                        <input
                          type="text"
                          disabled={!canEditServer}
                          value={liveCfgForm.rb4011.username}
                          onChange={(e) =>
                            setLiveCfgForm({ ...liveCfgForm, rb4011: { ...liveCfgForm.rb4011, username: e.target.value } })
                          }
                          className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Password API</label>
                        <input
                          type="password"
                          disabled={!canEditServer}
                          value={rb4011Password}
                          onChange={(e) => setRb4011Password(e.target.value)}
                          placeholder={
                            serverStatus?.hasRb4011Password ? 'Tersimpan terenkripsi' : 'Masukkan password baru'
                          }
                          className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Interface ISP 1</label>
                        <input
                          type="text"
                          disabled={!canEditServer}
                          value={liveCfgForm.rb4011.isp1Iface}
                          onChange={(e) =>
                            setLiveCfgForm({ ...liveCfgForm, rb4011: { ...liveCfgForm.rb4011, isp1Iface: e.target.value } })
                          }
                          className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Host Cek ISP 1</label>
                        <input
                          type="text"
                          disabled={!canEditServer}
                          value={liveCfgForm.rb4011.isp1CheckHost}
                          onChange={(e) =>
                            setLiveCfgForm({
                              ...liveCfgForm,
                              rb4011: { ...liveCfgForm.rb4011, isp1CheckHost: e.target.value },
                            })
                          }
                          className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Interface ISP 2</label>
                        <input
                          type="text"
                          disabled={!canEditServer}
                          value={liveCfgForm.rb4011.isp2Iface}
                          onChange={(e) =>
                            setLiveCfgForm({ ...liveCfgForm, rb4011: { ...liveCfgForm.rb4011, isp2Iface: e.target.value } })
                          }
                          className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Host Cek ISP 2</label>
                        <input
                          type="text"
                          disabled={!canEditServer}
                          value={liveCfgForm.rb4011.isp2CheckHost}
                          onChange={(e) =>
                            setLiveCfgForm({
                              ...liveCfgForm,
                              rb4011: { ...liveCfgForm.rb4011, isp2CheckHost: e.target.value },
                            })
                          }
                          className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 items-end">
                      <div>
                        <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Port → CCR2004</label>
                        <input
                          type="text"
                          disabled={!canEditServer}
                          value={liveCfgForm.rb4011.toCcrIface}
                          onChange={(e) =>
                            setLiveCfgForm({ ...liveCfgForm, rb4011: { ...liveCfgForm.rb4011, toCcrIface: e.target.value } })
                          }
                          className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                        />
                      </div>
                      <label className="inline-flex items-center gap-2 py-1.5 text-slate-700 dark:text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!canEditServer}
                          checked={liveCfgForm.rb4011.useHttps}
                          onChange={(e) => {
                            const useHttps = e.target.checked;
                            const nextPort = useHttps && liveCfgForm.rb4011.port === 80
                              ? 443
                              : !useHttps && liveCfgForm.rb4011.port === 443
                                ? 80
                                : liveCfgForm.rb4011.port;
                            setLiveCfgForm({
                              ...liveCfgForm,
                              rb4011: { ...liveCfgForm.rb4011, useHttps, port: nextPort },
                            });
                          }}
                          className="w-3.5 h-3.5 rounded accent-slate-900 dark:accent-sky-500"
                        />
                        Pakai HTTPS (rest-ssl)
                      </label>
                    </div>
                    </div>
                  </div>

                  {/* CCR2004 */}
                  <div className="rounded-xl border border-sky-300/90 dark:border-sky-800/80 bg-sky-50/45 dark:bg-sky-950/20 overflow-hidden">
                    <div className="px-3.5 py-2.5 bg-sky-100/80 dark:bg-sky-900/40 border-b border-sky-300/80 dark:border-sky-800/80 flex items-center gap-2">
                      <span className="w-5 h-5 rounded-md bg-sky-600 text-white text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                        2
                      </span>
                      <span className="text-xs font-semibold text-sky-950 dark:text-sky-100">
                        CCR2004 (Distribusi &amp; PPPoE)
                      </span>
                    </div>
                    <div className="p-3.5 space-y-3">
                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="col-span-2">
                        <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Host / IP</label>
                        <input
                          type="text"
                          disabled={!canEditServer}
                          value={liveCfgForm.ccr2004.host}
                          onChange={(e) =>
                            setLiveCfgForm({ ...liveCfgForm, ccr2004: { ...liveCfgForm.ccr2004, host: e.target.value } })
                          }
                          className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Port</label>
                        <input
                          type="number"
                          disabled={!canEditServer}
                          value={liveCfgForm.ccr2004.port}
                          onChange={(e) =>
                            setLiveCfgForm({
                              ...liveCfgForm,
                              ccr2004: { ...liveCfgForm.ccr2004, port: Number(e.target.value) || 80 },
                            })
                          }
                          className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Username API</label>
                        <input
                          type="text"
                          disabled={!canEditServer}
                          value={liveCfgForm.ccr2004.username}
                          onChange={(e) =>
                            setLiveCfgForm({ ...liveCfgForm, ccr2004: { ...liveCfgForm.ccr2004, username: e.target.value } })
                          }
                          className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Password API</label>
                        <input
                          type="password"
                          disabled={!canEditServer}
                          value={ccr2004Password}
                          onChange={(e) => setCcr2004Password(e.target.value)}
                          placeholder={
                            serverStatus?.hasCcr2004Password ? 'Tersimpan terenkripsi' : 'Masukkan password baru'
                          }
                          className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Interface Uplink</label>
                        <input
                          type="text"
                          disabled={!canEditServer}
                          value={liveCfgForm.ccr2004.uplinkIface}
                          onChange={(e) =>
                            setLiveCfgForm({ ...liveCfgForm, ccr2004: { ...liveCfgForm.ccr2004, uplinkIface: e.target.value } })
                          }
                          className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Interface C-Data</label>
                        <input
                          type="text"
                          disabled={!canEditServer}
                          value={liveCfgForm.ccr2004.cdataIface}
                          onChange={(e) =>
                            setLiveCfgForm({ ...liveCfgForm, ccr2004: { ...liveCfgForm.ccr2004, cdataIface: e.target.value } })
                          }
                          className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Interface Distri OLT</label>
                        <input
                          type="text"
                          disabled={!canEditServer}
                          value={liveCfgForm.ccr2004.distriIface}
                          onChange={(e) =>
                            setLiveCfgForm({ ...liveCfgForm, ccr2004: { ...liveCfgForm.ccr2004, distriIface: e.target.value } })
                          }
                          className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Kata Kunci Isolir</label>
                        <input
                          type="text"
                          disabled={!canEditServer}
                          value={liveCfgForm.ccr2004.isolirProfileKeyword}
                          onChange={(e) =>
                            setLiveCfgForm({
                              ...liveCfgForm,
                              ccr2004: { ...liveCfgForm.ccr2004, isolirProfileKeyword: e.target.value },
                            })
                          }
                          className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                        />
                      </div>
                    </div>
                    <label className="inline-flex items-center gap-2 py-1.5 text-slate-700 dark:text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!canEditServer}
                        checked={liveCfgForm.ccr2004.useHttps}
                        onChange={(e) => {
                          const useHttps = e.target.checked;
                          const nextPort = useHttps && liveCfgForm.ccr2004.port === 80
                            ? 443
                            : !useHttps && liveCfgForm.ccr2004.port === 443
                              ? 80
                              : liveCfgForm.ccr2004.port;
                          setLiveCfgForm({
                            ...liveCfgForm,
                            ccr2004: { ...liveCfgForm.ccr2004, useHttps, port: nextPort },
                          });
                        }}
                        className="w-3.5 h-3.5 rounded accent-slate-900 dark:accent-sky-500"
                      />
                      Pakai HTTPS (rest-ssl)
                    </label>
                    </div>
                  </div>
                </div>

                {/* Telegram Topic (bot_monitoring) + Interval */}
                <div className="rounded-xl border border-indigo-300/90 dark:border-indigo-800/80 bg-indigo-50/45 dark:bg-indigo-950/20 overflow-hidden">
                  <div className="px-3.5 py-2.5 bg-indigo-100/80 dark:bg-indigo-900/40 border-b border-indigo-300/80 dark:border-indigo-800/80 flex items-center gap-2">
                    <span className="w-5 h-5 rounded-md bg-indigo-600 text-white text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                      3
                    </span>
                    <span className="text-xs font-semibold text-indigo-950 dark:text-indigo-100">
                      Target Topic Telegram (bot_monitoring), Polling &amp; Jam Hening
                    </span>
                  </div>
                  <div className="p-3.5 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Chat ID Grup</label>
                      <input
                        type="text"
                        disabled={!canEditServer}
                        value={tgNetChatId}
                        onChange={(e) => setTgNetChatId(e.target.value)}
                        placeholder="-100xxxxxxxxxx"
                        className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Topic / Thread ID</label>
                      <input
                        type="text"
                        disabled={!canEditServer}
                        value={tgNetTopicId}
                        onChange={(e) => setTgNetTopicId(e.target.value)}
                        placeholder="Otomatis via /set_monitoring"
                        className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Interval Poll (dtk)</label>
                      <select
                        disabled={!canEditServer}
                        value={liveCfgForm.pollIntervalSeconds}
                        onChange={(e) =>
                          setLiveCfgForm({ ...liveCfgForm, pollIntervalSeconds: Number(e.target.value) || 10 })
                        }
                        className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                      >
                        <option value={2}>2 detik</option>
                        <option value={3}>3 detik</option>
                        <option value={5}>5 detik</option>
                        <option value={10}>10 detik</option>
                        <option value={15}>15 detik</option>
                        <option value={30}>30 detik</option>
                        <option value={60}>60 detik</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Interface WireGuard</label>
                      <input
                        type="text"
                        disabled={!canEditServer}
                        value={liveCfgForm.wgInterface}
                        onChange={(e) => setLiveCfgForm({ ...liveCfgForm, wgInterface: e.target.value })}
                        className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Tunda Offline (menit)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={120}
                        disabled={!canEditServer}
                        value={liveCfgForm.alerts.offlineDelayMinutes}
                        onChange={(e) => {
                          const v = Math.max(1, Math.min(120, Number(e.target.value) || 1));
                          setLiveCfgForm({
                            ...liveCfgForm,
                            alerts: { ...liveCfgForm.alerts, offlineDelayMinutes: v },
                          });
                          setTgConfig((prev) => ({ ...prev, offlineDelayMinutes: v }));
                        }}
                        className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Tunda ISP (detik)
                      </label>
                      <input
                        type="number"
                        min={5}
                        max={600}
                        disabled={!canEditServer}
                        value={liveCfgForm.alerts.ispLossDelaySeconds}
                        onChange={(e) => {
                          const v = Math.max(5, Math.min(600, Number(e.target.value) || 5));
                          setLiveCfgForm({
                            ...liveCfgForm,
                            alerts: { ...liveCfgForm.alerts, ispLossDelaySeconds: v },
                          });
                          setTgConfig((prev) => ({ ...prev, ispLossDelaySeconds: v }));
                        }}
                        className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                      />
                    </div>
                  </div>
                  <div className="p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        disabled={!canEditServer}
                        checked={liveCfgForm.alerts.quietHoursEnabled}
                        onChange={(e) => {
                          const enabled = e.target.checked;
                          setLiveCfgForm({
                            ...liveCfgForm,
                            alerts: { ...liveCfgForm.alerts, quietHoursEnabled: enabled },
                          });
                          setTgConfig((prev) => ({ ...prev, quietHoursEnabled: enabled }));
                        }}
                        className="w-3.5 h-3.5 rounded accent-slate-900 dark:accent-sky-500 disabled:opacity-50"
                      />
                      <span>Jam Hening Alert (WIB)</span>
                    </label>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                      <label className="inline-flex items-center gap-1.5">
                        <span className="text-[11px] font-medium">Mulai</span>
                        <input
                          type="time"
                          disabled={!canEditServer || !liveCfgForm.alerts.quietHoursEnabled}
                          value={liveCfgForm.alerts.quietHoursStart}
                          onChange={(e) => {
                            const start = e.target.value || '23:00';
                            const end = liveCfgForm.alerts.quietHoursEnd;
                            setLiveCfgForm({
                              ...liveCfgForm,
                              alerts: { ...liveCfgForm.alerts, quietHoursStart: start },
                            });
                            setTgConfig((prev) => ({ ...prev, quietHoursRange: `${start}–${end}` }));
                          }}
                          className="px-2 py-1 font-mono text-xs border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-50"
                        />
                      </label>
                      <span className="text-slate-600 dark:text-slate-300">—</span>
                      <label className="inline-flex items-center gap-1.5">
                        <span className="text-[11px] font-medium">Selesai</span>
                        <input
                          type="time"
                          disabled={!canEditServer || !liveCfgForm.alerts.quietHoursEnabled}
                          value={liveCfgForm.alerts.quietHoursEnd}
                          onChange={(e) => {
                            const start = liveCfgForm.alerts.quietHoursStart;
                            const end = e.target.value || '05:30';
                            setLiveCfgForm({
                              ...liveCfgForm,
                              alerts: { ...liveCfgForm.alerts, quietHoursEnd: end },
                            });
                            setTgConfig((prev) => ({ ...prev, quietHoursRange: `${start}–${end}` }));
                          }}
                          className="px-2 py-1 font-mono text-xs border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-50"
                        />
                      </label>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">
                    Gabung ke bot keuangan yang ada: buat topic baru bernama <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">bot_monitoring</span> di grup Telegram Anda, lalu ketik <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">/set_monitoring</span> di dalam topic tersebut agar Chat ID &amp; Thread ID terisi otomatis. (Perintah lama <span className="font-mono">/set_jaringan</span> tetap didukung.)
                  </p>
                  </div>
                </div>

                {/* Section 4: 3 OLT Monitoring (TCP Web Port + SNMPv2c Read-Only) */}
                <div className="rounded-xl border border-amber-300/90 dark:border-amber-800/80 bg-amber-50/45 dark:bg-amber-950/20 overflow-hidden">
                  <div className="px-3.5 py-2.5 bg-amber-100/80 dark:bg-amber-900/40 border-b border-amber-300/80 dark:border-amber-800/80 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-md bg-amber-600 text-white text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                        4
                      </span>
                      <span className="text-xs font-semibold text-amber-950 dark:text-amber-100">
                        Monitoring 3 OLT (C-Data, HiOSO, VSOL)
                      </span>
                    </div>
                    <span className="text-[11px] text-amber-900 dark:text-amber-200">
                      Status hidup/mati, latensi, port Web &amp; SNMPv2c read-only
                    </span>
                  </div>
                  <div className="p-3.5 space-y-2.5">
                    {(liveCfgForm.olts || []).map((olt, idx) => {
                      const theme = getOltColorTheme(`${olt.id} ${olt.vendor} ${olt.name}`);
                      return (
                        <div
                          key={olt.id}
                          className={`p-3 rounded-lg border border-slate-300 dark:border-slate-700 ${theme.accentLeft} grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end`}
                        >
                          <div className="sm:col-span-3 flex items-center gap-2 pb-1">
                            <input
                              type="checkbox"
                              disabled={!canEditServer}
                              checked={olt.enabled}
                              onChange={(e) => {
                                const nextOlts = [...liveCfgForm.olts];
                                nextOlts[idx] = { ...olt, enabled: e.target.checked };
                                setLiveCfgForm({ ...liveCfgForm, olts: nextOlts });
                              }}
                              className="w-4 h-4 rounded accent-emerald-600 disabled:opacity-50"
                            />
                            <div className="min-w-0">
                              <div className={`text-xs font-semibold truncate inline-flex items-center gap-1.5 ${theme.text}`}>
                                <span className={`w-2 h-2 rounded-full shrink-0 ${theme.dot}`} />
                                <span className="truncate">{olt.name}</span>
                              </div>
                              <div className="text-[10px] text-slate-600 dark:text-slate-300">{olt.vendor}</div>
                            </div>
                          </div>
                        <div className="sm:col-span-3">
                          <label className="block text-[10px] text-slate-600 dark:text-slate-300 mb-1">IP / Host OLT</label>
                          <input
                            type="text"
                            disabled={!canEditServer}
                            value={olt.host}
                            onChange={(e) => {
                              const nextOlts = [...liveCfgForm.olts];
                              nextOlts[idx] = { ...olt, host: e.target.value };
                              setLiveCfgForm({ ...liveCfgForm, olts: nextOlts });
                            }}
                            className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                          />
                        </div>
                        <div className="grid grid-cols-2 sm:col-span-2 gap-2">
                          <div>
                            <label className="block text-[10px] text-slate-600 dark:text-slate-300 mb-1">Web</label>
                            <input
                              type="number"
                              disabled={!canEditServer}
                              value={olt.webPort}
                              onChange={(e) => {
                                const nextOlts = [...liveCfgForm.olts];
                                nextOlts[idx] = { ...olt, webPort: Number(e.target.value) || 80 };
                                setLiveCfgForm({ ...liveCfgForm, olts: nextOlts });
                              }}
                              className="w-full px-2 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-600 dark:text-slate-300 mb-1">SNMP</label>
                            <input
                              type="number"
                              disabled={!canEditServer}
                              value={olt.snmpPort}
                              onChange={(e) => {
                                const nextOlts = [...liveCfgForm.olts];
                                nextOlts[idx] = { ...olt, snmpPort: Number(e.target.value) || 161 };
                                setLiveCfgForm({ ...liveCfgForm, olts: nextOlts });
                              }}
                              className="w-full px-2 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                            />
                          </div>
                        </div>
                        <div className="sm:col-span-4">
                          <label className="block text-[10px] text-slate-600 dark:text-slate-300 mb-1">
                            Community SNMP (Read-Only)
                          </label>
                          <input
                            type="password"
                            disabled={!canEditServer}
                            value={oltCommunities[olt.id] || ''}
                            onChange={(e) => setOltCommunities((prev) => ({ ...prev, [olt.id]: e.target.value }))}
                            placeholder={
                              serverStatus?.oltCommunityConfigured?.[olt.id]
                                ? 'Tersimpan terenkripsi'
                                : 'Mis. public (opsional)'
                            }
                            className="w-full px-2.5 py-1.5 font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                          />
                        </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {cfgNotice && (
                  <div
                    className={`px-3 py-2 rounded-lg border text-xs ${
                      cfgNotice.kind === 'ok'
                        ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                        : 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300'
                    }`}
                  >
                    {cfgNotice.text}
                  </div>
                )}

                {testConnResult && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-[11px]">
                    <div className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">RB4011</div>
                      <div className={testConnResult.rb4011.reachable ? 'text-emerald-800 dark:text-emerald-300' : 'text-rose-800 dark:text-rose-300'}>
                        {testConnResult.rb4011.reachable
                          ? `OK · CPU ${testConnResult.rb4011.cpuPct}% · ${testConnResult.rb4011.latencyMs} ms`
                          : testConnResult.rb4011.error || 'Tidak terjangkau'}
                      </div>
                    </div>
                    <div className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">CCR2004</div>
                      <div className={testConnResult.ccr2004.reachable ? 'text-emerald-800 dark:text-emerald-300' : 'text-rose-800 dark:text-rose-300'}>
                        {testConnResult.ccr2004.reachable
                          ? `OK · CPU ${testConnResult.ccr2004.cpuPct}% · ${testConnResult.ccr2004.latencyMs} ms`
                          : testConnResult.ccr2004.error || 'Tidak terjangkau'}
                      </div>
                    </div>
                    <div className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">WireGuard ({testConnResult.wgTunnel.interfaceName})</div>
                      <div className={testConnResult.wgTunnel.status === 'terhubung' ? 'text-emerald-800 dark:text-emerald-300' : 'text-slate-600 dark:text-slate-300'}>
                        {testConnResult.wgTunnel.status === 'terhubung'
                          ? `Terhubung · ${testConnResult.wgTunnel.peerCount} peer`
                          : testConnResult.wgTunnel.error || 'Tidak tersedia'}
                      </div>
                    </div>
                    {(testConnResult.olts || [])
                      .filter((o) => o.enabled)
                      .map((olt) => (
                        <div key={olt.id} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">{olt.name}</div>
                          <div className={olt.reachable ? 'text-emerald-800 dark:text-emerald-300' : 'text-rose-800 dark:text-rose-300'}>
                            {olt.reachable
                              ? `OK · ${olt.latencyMs} ms · Web:${olt.webPortOpen ? 'OK' : '—'} · SNMP:${olt.snmpOk ? 'OK' : '—'}`
                              : olt.error || 'Tidak terjangkau'}
                          </div>
                        </div>
                      ))}
                  </div>
                )}

                {canEditServer && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={savingCfg}
                      onClick={() => void handleSaveServerConfig()}
                      className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg hover:bg-slate-800 dark:hover:bg-white disabled:opacity-60 whitespace-nowrap"
                    >
                      {savingCfg ? 'Menyimpan...' : 'Simpan Konfigurasi'}
                    </button>
                    <button
                      type="button"
                      disabled={testingConn}
                      onClick={() => void handleTestServerConnection()}
                      className="px-3.5 py-2 text-xs font-medium border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
                    >
                      {testingConn ? 'Menguji...' : 'Tes Koneksi'}
                    </button>
                    <button
                      type="button"
                      disabled={testingTg}
                      onClick={() => void handleTestTelegramNetwork()}
                      className="px-3.5 py-2 text-xs font-medium border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {testingTg ? 'Mengirim...' : 'Kirim Tes ke Telegram'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Live Server Audit Logs (previously fetched from backend but hidden) */}
          {serverStatus?.auditLogs && serverStatus.auditLogs.length > 0 && (
            <div className="bg-slate-50/95 dark:bg-slate-900 border border-slate-300/80 dark:border-slate-700/80 rounded-xl overflow-hidden">
              <div className="px-4 py-3 bg-slate-200/60 dark:bg-slate-800/80 border-b border-slate-300/70 dark:border-slate-700/80 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Riwayat Aktivitas &amp; Perubahan Konfigurasi Server
                </h2>
                <span className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                  {serverStatus.auditLogs.length} catatan terakhir
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="text-slate-700 dark:text-slate-300">
                      <th className="px-4 py-2 font-semibold whitespace-nowrap">Waktu</th>
                      <th className="px-4 py-2 font-semibold whitespace-nowrap">Petugas</th>
                      <th className="px-4 py-2 font-semibold whitespace-nowrap">Aksi</th>
                      <th className="px-4 py-2 font-semibold whitespace-nowrap">Target</th>
                      <th className="px-4 py-2 font-semibold whitespace-nowrap">Catatan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {serverStatus.auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="px-4 py-2 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {formatWibClock(log.created_at)} WIB
                        </td>
                        <td className="px-4 py-2 whitespace-nowrap font-medium text-slate-900 dark:text-slate-100">
                          {log.actor_name}
                        </td>
                        <td className="px-4 py-2 font-mono whitespace-nowrap text-slate-700 dark:text-slate-300">
                          {log.action}
                        </td>
                        <td className="px-4 py-2 font-mono whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {log.target}
                        </td>
                        <td className="px-4 py-2 text-slate-600 dark:text-slate-300">{log.note || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 5: BOT TELEGRAM ==================== */}
      {activeTab === 'telegram' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* Left: Symmetric 3x2 Anti-Spam Rules */}
          <div className="lg:col-span-7 bg-slate-50/95 dark:bg-slate-900 border border-slate-300/80 dark:border-slate-700/80 rounded-xl p-5 flex flex-col justify-between gap-5">
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-300 dark:border-slate-600 pb-3.5">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Aturan Alert Anti-Spam
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                    Atur konsep perilaku bot sebelum dihubungkan ke token Telegram asli.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  {liveCfgForm && (
                    <button
                      type="button"
                      disabled={!canEditServer || togglingTgAlerts}
                      onClick={() => void handleToggleLiveTelegramAlerts(!liveCfgForm.alerts.telegramEnabled)}
                      title={
                        canEditServer
                          ? 'Nyalakan atau jeda notifikasi otomatis Telegram di server produksi'
                          : 'Hanya Superadmin / Owner yang dapat mengubah status alert Telegram live'
                      }
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                        liveCfgForm.alerts.telegramEnabled
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-400 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
                          : 'bg-amber-50 dark:bg-amber-950/50 border-amber-400 dark:border-amber-700 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                      }`}
                    >
                      {liveCfgForm.alerts.telegramEnabled ? (
                        <Bell className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <BellOff className="w-3.5 h-3.5 shrink-0" />
                      )}
                      {togglingTgAlerts
                        ? 'Menyimpan...'
                        : liveCfgForm.alerts.telegramEnabled
                          ? 'Alert Tele: ON'
                          : 'Alert Tele: OFF (Dijeda)'}
                    </button>
                  )}
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={tgConfig.enabled}
                      onChange={(e) => setTgConfig({ ...tgConfig, enabled: e.target.checked })}
                      className="w-4 h-4 rounded accent-slate-900 dark:accent-sky-500"
                    />
                    Aktif (Simulasi)
                  </label>
                </div>
              </div>

              {/* Bot mode */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-700 dark:text-slate-200">Mode Bot Telegram</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {[
                    {
                      key: 'separate' as const,
                      title: 'Bot Khusus Teknisi',
                      desc: 'Terpisah dari notifikasi keuangan agar grup kerja tetap rapi.',
                    },
                    {
                      key: 'shared' as const,
                      title: 'Gabung Bot Finance Joyonet',
                      desc: 'Memakai bot yang sudah ada sekarang tanpa buat bot baru.',
                    },
                  ].map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => setTgConfig({ ...tgConfig, botMode: m.key })}
                      className={`p-3 rounded-lg border text-left transition-colors ${
                        tgConfig.botMode === m.key
                          ? 'border-slate-900 dark:border-sky-400 bg-slate-50 dark:bg-slate-800/70'
                          : 'border-slate-300 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">{m.title}</div>
                      <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                        {m.desc}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Symmetric 3 x 2 Threshold Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Tunda alert offline (manual)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={1}
                      max={120}
                      value={tgConfig.offlineDelayMinutes}
                      onChange={(e) => {
                        const v = Math.max(1, Math.min(120, Number(e.target.value) || 1));
                        setTgConfig({ ...tgConfig, offlineDelayMinutes: v });
                        if (liveCfgForm) {
                          setLiveCfgForm({
                            ...liveCfgForm,
                            alerts: { ...liveCfgForm.alerts, offlineDelayMinutes: v },
                          });
                        }
                      }}
                      className="w-full min-w-0 px-3 py-2 text-xs font-mono tabular-nums border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 shrink-0">mnt</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {[1, 3, 5, 10, 30].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          setTgConfig({ ...tgConfig, offlineDelayMinutes: m });
                          if (liveCfgForm) {
                            setLiveCfgForm({
                              ...liveCfgForm,
                              alerts: { ...liveCfgForm.alerts, offlineDelayMinutes: m },
                            });
                          }
                        }}
                        className={`px-1.5 py-0.5 text-[10px] font-mono rounded border transition-colors ${
                          tgConfig.offlineDelayMinutes === m
                            ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                            : 'border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                        }`}
                      >
                        {m}m
                      </button>
                    ))}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                    Khusus pelanggan PPPoE putus (1–120 menit).
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Ambang gangguan massal
                  </label>
                  <select
                    value={tgConfig.massOutageThreshold}
                    onChange={(e) => setTgConfig({ ...tgConfig, massOutageThreshold: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value={3}>≥ 3 pelanggan / mnt</option>
                    <option value={5}>≥ 5 pelanggan / mnt</option>
                    <option value={10}>≥ 10 pelanggan / mnt</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Batas redaman lemah
                  </label>
                  <select
                    value={tgConfig.weakSignalDbm}
                    onChange={(e) => setTgConfig({ ...tgConfig, weakSignalDbm: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value={-25}>-25 dBm</option>
                    <option value={-26}>-26 dBm (disarankan)</option>
                    <option value={-27}>-27 dBm</option>
                    <option value={-28}>-28 dBm</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Ambang packet loss ISP
                  </label>
                  <select
                    value={tgConfig.ispLossPercentThreshold}
                    onChange={(e) => setTgConfig({ ...tgConfig, ispLossPercentThreshold: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value={20}>≥ 20% loss (disarankan)</option>
                    <option value={50}>≥ 50% loss</option>
                    <option value={100}>100% (link down)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Tunda alert ISP (manual)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={5}
                      max={600}
                      value={tgConfig.ispLossDelaySeconds}
                      onChange={(e) => {
                        const v = Math.max(5, Math.min(600, Number(e.target.value) || 5));
                        setTgConfig({ ...tgConfig, ispLossDelaySeconds: v });
                        if (liveCfgForm) {
                          setLiveCfgForm({
                            ...liveCfgForm,
                            alerts: { ...liveCfgForm.alerts, ispLossDelaySeconds: v },
                          });
                        }
                      }}
                      className="w-full min-w-0 px-3 py-2 text-xs font-mono tabular-nums border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 shrink-0">dtk</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {[15, 30, 60, 120].map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => {
                          setTgConfig({ ...tgConfig, ispLossDelaySeconds: s });
                          if (liveCfgForm) {
                            setLiveCfgForm({
                              ...liveCfgForm,
                              alerts: { ...liveCfgForm.alerts, ispLossDelaySeconds: s },
                            });
                          }
                        }}
                        className={`px-1.5 py-0.5 text-[10px] font-mono rounded border transition-colors ${
                          tgConfig.ispLossDelaySeconds === s
                            ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                            : 'border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                        }`}
                      >
                        {s}d
                      </button>
                    ))}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                    Khusus link utama ISP 1/2 loss (5–600 detik).
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Jam rekap harian
                  </label>
                  <select
                    value={tgConfig.dailyDigestTime}
                    onChange={(e) => setTgConfig({ ...tgConfig, dailyDigestTime: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="06:00">06:00 WIB</option>
                    <option value="07:00">07:00 WIB (disarankan)</option>
                    <option value="08:00">08:00 WIB</option>
                    <option value="21:00">21:00 WIB</option>
                  </select>
                </div>
              </div>

              {/* Advanced anti-spam row */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Pengingat ISP masih down
                  </label>
                  <select
                    value={tgConfig.ispReminderMinutes}
                    onChange={(e) => setTgConfig({ ...tgConfig, ispReminderMinutes: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value={15}>Tiap 15 menit</option>
                    <option value={30}>Tiap 30 menit</option>
                    <option value={60}>Tiap 60 menit</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Cooldown flapping
                  </label>
                  <select
                    value={tgConfig.flapCooldownMinutes}
                    onChange={(e) => setTgConfig({ ...tgConfig, flapCooldownMinutes: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value={5}>5 menit</option>
                    <option value={10}>10 menit</option>
                    <option value={15}>15 menit</option>
                  </select>
                </div>
                <div className="p-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-slate-100/70 dark:bg-slate-800/40 space-y-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-100 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tgConfig.quietHoursEnabled}
                      onChange={(e) => {
                        const enabled = e.target.checked;
                        setTgConfig({ ...tgConfig, quietHoursEnabled: enabled });
                        if (liveCfgForm) {
                          setLiveCfgForm({
                            ...liveCfgForm,
                            alerts: { ...liveCfgForm.alerts, quietHoursEnabled: enabled },
                          });
                        }
                      }}
                      className="w-3.5 h-3.5 rounded accent-slate-900 dark:accent-sky-500"
                    />
                    <span>Hening Alert (WIB)</span>
                  </label>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-700 dark:text-slate-300">
                    <input
                      type="time"
                      aria-label="Jam mulai hening"
                      disabled={!tgConfig.quietHoursEnabled}
                      value={parseQuietHoursRange(tgConfig.quietHoursRange).start}
                      onChange={(e) => {
                        const start = e.target.value || '23:00';
                        const end = parseQuietHoursRange(tgConfig.quietHoursRange).end;
                        setTgConfig({ ...tgConfig, quietHoursRange: `${start}–${end}` });
                        if (liveCfgForm) {
                          setLiveCfgForm({
                            ...liveCfgForm,
                            alerts: { ...liveCfgForm.alerts, quietHoursStart: start },
                          });
                        }
                      }}
                      className="w-full min-w-0 px-2 py-1 font-mono text-xs border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-50"
                    />
                    <span className="shrink-0 font-medium">–</span>
                    <input
                      type="time"
                      aria-label="Jam selesai hening"
                      disabled={!tgConfig.quietHoursEnabled}
                      value={parseQuietHoursRange(tgConfig.quietHoursRange).end}
                      onChange={(e) => {
                        const start = parseQuietHoursRange(tgConfig.quietHoursRange).start;
                        const end = e.target.value || '05:30';
                        setTgConfig({ ...tgConfig, quietHoursRange: `${start}–${end}` });
                        if (liveCfgForm) {
                          setLiveCfgForm({
                            ...liveCfgForm,
                            alerts: { ...liveCfgForm.alerts, quietHoursEnd: end },
                          });
                        }
                      }}
                      className="w-full min-w-0 px-2 py-1 font-mono text-xs border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-50"
                    />
                  </div>
                </div>
              </div>

              {/* Event toggles */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-700 dark:text-slate-200">Jenis Notifikasi Live (Tersimpan ke Server)</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {[
                    { key: 'notifyIspLoss' as const, label: 'Salah satu ISP loss / failover & pulih' },
                    { key: 'notifyOffline' as const, label: 'Pelanggan offline melewati ambang' },
                    { key: 'notifyRecovery' as const, label: 'Pelanggan / ISP kembali online + durasi' },
                    { key: 'notifyMassOutage' as const, label: 'Ringkasan gangguan massal PPPoE' },
                    { key: 'notifyWeakSignal' as const, label: 'Redaman optik lemah (pratinjau / SNMP)' },
                    { key: 'notifyDailyDigest' as const, label: `Rekap harian (${tgConfig.dailyDigestTime} WIB)` },
                  ].map((opt) => (
                    <label
                      key={opt.key}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <input
                        type="checkbox"
                        checked={tgConfig[opt.key]}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setTgConfig({ ...tgConfig, [opt.key]: checked });
                          if (liveCfgForm && opt.key !== 'notifyWeakSignal') {
                            const mapKey =
                              opt.key === 'notifyOffline'
                                ? 'notifyPppoeOffline'
                                : opt.key === 'notifyDailyDigest'
                                  ? 'dailyDigestEnabled'
                                  : opt.key;
                            setLiveCfgForm({
                              ...liveCfgForm,
                              alerts: { ...liveCfgForm.alerts, [mapKey]: checked },
                            });
                          }
                        }}
                        className="w-3.5 h-3.5 rounded accent-slate-900 dark:accent-sky-500"
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                  {liveCfgForm && (
                    <label className="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 sm:col-span-2">
                      <input
                        type="checkbox"
                        disabled={!canEditServer}
                        checked={liveCfgForm.alerts.notifyRouterDown}
                        onChange={(e) =>
                          setLiveCfgForm({
                            ...liveCfgForm,
                            alerts: { ...liveCfgForm.alerts, notifyRouterDown: e.target.checked },
                          })
                        }
                        className="w-3.5 h-3.5 rounded accent-slate-900 dark:accent-sky-500 disabled:opacity-50"
                      />
                      <span>Router / OLT tidak terjangkau (RB4011, CCR2004, OLT aktif)</span>
                    </label>
                  )}
                </div>
                {liveCfgForm && (
                  <div className="pt-2">
                    <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Kata kunci abaikan PPPoE off sementara / nonaktif (pisah koma)
                    </label>
                    <input
                      type="text"
                      disabled={!canEditServer}
                      value={liveCfgForm.alerts.ignoredPppoeKeywords ?? ''}
                      onChange={(e) =>
                        setLiveCfgForm({
                          ...liveCfgForm,
                          alerts: { ...liveCfgForm.alerts, ignoredPppoeKeywords: e.target.value },
                        })
                      }
                      placeholder="nonaktif,off sementara,cuti,berhenti,stop,cabut,tutup"
                      className="w-full px-3 py-2 text-xs font-mono border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                    />
                    <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                      Akun yang komentar atau profilnya mengandung kata di atas (serta yang sudah offline saat server mulai) tidak akan memicu spam alert offline / gangguan massal.
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-300 dark:border-slate-600 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-600 dark:text-slate-300">
                {tgSavedNotice ? (
                  <span className="text-emerald-800 dark:text-emerald-300 inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {tgSavedNotice}
                  </span>
                ) : tgNetChatId ? (
                  <span className="text-emerald-800 dark:text-emerald-300 font-mono text-[11px]">
                    Topic bot_monitoring terhubung · Thread {tgNetTopicId || 'umum'} · Ketik /alert off atau /alert on di Telegram
                  </span>
                ) : (
                  'Ketik /set_monitoring di topic bot_monitoring grup Telegram Anda. Gunakan /alert off atau /alert on untuk jeda notif.'
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canEditServer && (
                  <button
                    type="button"
                    disabled={testingTg}
                    onClick={() => void handleTestTelegramNetwork()}
                    className="px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {testingTg ? 'Mengirim...' : 'Tes Kirim'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={savingCfg}
                  onClick={() => void handleSaveTelegram()}
                  className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg hover:bg-slate-800 dark:hover:bg-white whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  {savingCfg ? 'Menyimpan...' : canEditServer ? 'Simpan Aturan Alert' : 'Simpan Pratinjau'}
                </button>
              </div>
            </div>
          </div>

          {/* Right: Interactive Telegram Chat Preview */}
          <div className="lg:col-span-5 bg-slate-50/95 dark:bg-slate-900 border border-slate-300/80 dark:border-slate-700/80 rounded-xl overflow-hidden flex flex-col">
            <div className="px-4 py-3 bg-slate-200/60 dark:bg-slate-800/80 border-b border-slate-300/70 dark:border-slate-700/80 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {tgConfig.botMode === 'separate' ? 'Bot Teknisi Joyonet' : 'Bot Finance Joyonet'}
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                  Pratinjau chat · {tgConfig.targetLabel}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTgMessages(INITIAL_TELEGRAM_MESSAGES)}
                className="text-[11px] text-slate-600 dark:text-slate-300 hover:text-slate-800 dark:hover:text-slate-200 whitespace-nowrap"
              >
                Reset chat
              </button>
            </div>

            {/* Clear Paused Banner when disabled */}
            {!tgConfig.enabled && (
              <div className="px-3.5 py-2 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-300 flex items-center gap-2">
                <Pause className="w-3.5 h-3.5 shrink-0" />
                <span>Notifikasi sedang dijeda — aktifkan centang simulasi untuk menerima alert.</span>
              </div>
            )}

            {/* Grouped Simulation Triggers */}
            <div className="px-3 py-2.5 border-b border-slate-300 dark:border-slate-600 bg-slate-50/70 dark:bg-slate-950/40 space-y-1.5 text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-slate-600 dark:text-slate-300 w-16 shrink-0">ISP:</span>
                <button
                  type="button"
                  onClick={() => pushBotSimulation('isp-loss')}
                  className="px-2 py-0.5 font-medium rounded border border-rose-200 dark:border-rose-800 bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                >
                  + Loss
                </button>
                <button
                  type="button"
                  onClick={() => pushBotSimulation('isp-recovery')}
                  className="px-2 py-0.5 font-medium rounded border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                >
                  + Pulih
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-slate-600 dark:text-slate-300 w-16 shrink-0">Pelanggan:</span>
                <button
                  type="button"
                  onClick={() => pushBotSimulation('offline')}
                  className="px-2 py-0.5 font-medium rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50"
                >
                  + Offline
                </button>
                <button
                  type="button"
                  onClick={() => pushBotSimulation('mass')}
                  className="px-2 py-0.5 font-medium rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50"
                >
                  + Massal
                </button>
                <button
                  type="button"
                  onClick={() => pushBotSimulation('weak')}
                  className="px-2 py-0.5 font-medium rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50"
                >
                  + Redaman
                </button>
                <button
                  type="button"
                  onClick={() => pushBotSimulation('recovery')}
                  className="px-2 py-0.5 font-medium rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50"
                >
                  + Online
                </button>
              </div>
            </div>

            {/* Chat Feed */}
            <div className="p-3.5 space-y-2.5 flex-1 min-h-[280px] max-h-[420px] overflow-y-auto bg-slate-50/60 dark:bg-slate-950/60">
              {tgMessages.map((m) => (
                <div key={m.id} className={`flex ${m.from === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[90%] rounded-xl px-3 py-2 text-xs border ${
                      m.from === 'user'
                        ? 'bg-slate-900 dark:bg-sky-600 text-white border-transparent'
                        : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-600'
                    }`}
                  >
                    {m.title && (
                      <div
                        className={`font-semibold mb-1 ${
                          m.title.includes('🔴')
                            ? 'text-rose-800 dark:text-rose-300'
                            : m.title.includes('🟡')
                            ? 'text-amber-800 dark:text-amber-300'
                            : m.title.includes('🟢')
                            ? 'text-emerald-800 dark:text-emerald-300'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {m.title}
                      </div>
                    )}
                    <div className="space-y-0.5 leading-relaxed">
                      {m.lines.map((line, i) => {
                        const lineColor =
                          m.from === 'user'
                            ? ''
                            : line.includes('🔴')
                            ? 'text-rose-800 dark:text-rose-300 font-medium'
                            : line.includes('🟡')
                            ? 'text-amber-800 dark:text-amber-300 font-medium'
                            : line.includes('🟢')
                            ? 'text-emerald-800 dark:text-emerald-300 font-medium'
                            : '';
                        return (
                          <div key={i} className={lineColor}>
                            {line}
                          </div>
                        );
                      })}
                    </div>
                    <div
                      className={`mt-1 text-[10px] font-mono text-right ${
                        m.from === 'user' ? 'text-white/70' : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {m.time}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Command Bar */}
            <div className="p-3 border-t border-slate-300 dark:border-slate-600 space-y-2">
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {['/isp', '/olt', '/top', '/isolir', '/offline', '/rekap'].map((cmd) => (
                  <button
                    key={cmd}
                    type="button"
                    onClick={() => handleTgCommand(cmd)}
                    className="px-2 py-0.5 font-mono rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                  >
                    {cmd}
                  </button>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleTgCommand(tgInput);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={tgInput}
                  onChange={(e) => setTgInput(e.target.value)}
                  placeholder="Ketik /isp, /olt, /top, /cek budi..."
                  className="flex-1 px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg inline-flex items-center gap-1 shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  Kirim
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* ==================== DRAWER: DETAIL PERANGKAT ==================== */}
      {detailDevice && (
        <div onClick={() => setDetailDevice(null)} className="fixed inset-0 bg-slate-900/40 z-50 flex justify-end">
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-slate-900 h-full overflow-y-auto border-l border-slate-300 dark:border-slate-700 p-5 space-y-5 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2 border-b border-slate-300 dark:border-slate-600 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{detailDevice.name}</h3>
                <p className="text-xs text-slate-600 dark:text-slate-300">{detailDevice.model}</p>
              </div>
              <button
                type="button"
                onClick={() => setDetailDevice(null)}
                className="p-1 text-slate-600 dark:text-slate-300 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex justify-between py-2 border-b border-slate-300 dark:border-slate-600">
                <span className="text-slate-600 dark:text-slate-300">Alamat IP</span>
                <span className="font-mono text-slate-900 dark:text-slate-100">{detailDevice.address}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-300 dark:border-slate-600">
                <span className="text-slate-600 dark:text-slate-300">Jalur Akses</span>
                <span className="text-slate-900 dark:text-slate-100 text-right">{detailDevice.accessPath}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-300 dark:border-slate-600">
                <span className="text-slate-600 dark:text-slate-300">Ping Terakhir (Simulasi)</span>
                <span className="font-mono text-emerald-800 dark:text-emerald-300">{devicePing[detailDevice.id]}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-300 dark:border-slate-600">
                <span className="text-slate-600 dark:text-slate-300">Uptime (Simulasi)</span>
                <span className="font-mono text-slate-900 dark:text-slate-100">{detailDevice.uptime}</span>
              </div>
              {detailDevice.cpuPct !== undefined && (
                <div className="flex justify-between py-2 border-b border-slate-300 dark:border-slate-600">
                  <span className="text-slate-600 dark:text-slate-300">CPU / Memori (Simulasi)</span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {detailDevice.cpuPct}% / {detailDevice.memoryPct}%
                  </span>
                </div>
              )}
              <div className="flex justify-between py-2 border-b border-slate-300 dark:border-slate-600">
                <span className="text-slate-600 dark:text-slate-300">Rencana Metode Koneksi</span>
                <span className="text-slate-900 dark:text-slate-100 text-right">{detailDevice.plannedMethod}</span>
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-600 text-xs text-slate-600 dark:text-slate-300 leading-relaxed flex gap-2">
              <Info className="w-4 h-4 shrink-0 text-slate-600 dark:text-slate-300 mt-0.5" />
              <span>{detailDevice.note}</span>
            </div>
          </div>
        </div>
      )}

      {/* ==================== DRAWER: DETAIL KONEKSI PELANGGAN ==================== */}
      {detailClient && (
        <div onClick={() => setDetailClient(null)} className="fixed inset-0 bg-slate-900/40 z-50 flex justify-end">
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-slate-900 h-full overflow-y-auto border-l border-slate-300 dark:border-slate-700 p-5 space-y-5 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2 border-b border-slate-300 dark:border-slate-600 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {detailClient.customerName}
                </h3>
                <p className="text-xs font-mono text-slate-600 dark:text-slate-300">
                  {detailClient.pppoeUser} · {detailClient.packageName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailClient(null)}
                className="p-1 text-slate-600 dark:text-slate-300 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between">
              {renderStatusLabel(detailClient.status, detailClient.disconnectCause)}
              <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                {detailClient.durationLabel}
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-300 dark:border-slate-600">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
                  <Signal className="w-3.5 h-3.5" />
                  Tren Redaman Optik (6 jam terakhir)
                </span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                  {formatDbm(detailClient.rxDbm)}
                </span>
              </div>
              <SignalSparkline values={detailClient.signalHistory} threshold={tgConfig.weakSignalDbm} />
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between py-1.5 border-b border-slate-300 dark:border-slate-600">
                <span className="text-slate-600 dark:text-slate-300">Status Finance</span>
                <span
                  className={`font-medium ${
                    detailClient.billingStatus === 'lunas'
                      ? 'text-emerald-800 dark:text-emerald-300'
                      : 'text-amber-800 dark:text-amber-300'
                  }`}
                >
                  {detailClient.billingStatus === 'lunas' ? 'Lunas' : 'Belum lunas'}
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-300 dark:border-slate-600">
                <span className="text-slate-600 dark:text-slate-300">Trafik Saat Ini</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {formatMbps(detailClient.downMbps)} ↓ / {formatMbps(detailClient.upMbps)} ↑
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-300 dark:border-slate-600">
                <span className="text-slate-600 dark:text-slate-300">IP Privat</span>
                <span className="font-mono text-slate-900 dark:text-slate-100">{detailClient.ipAddress}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-300 dark:border-slate-600">
                <span className="text-slate-600 dark:text-slate-300">Modem / ONT</span>
                <span className="text-slate-900 dark:text-slate-100">{detailClient.ontVendor}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-300 dark:border-slate-600">
                <span className="text-slate-600 dark:text-slate-300">OLT / Port</span>
                <span className="text-slate-900 dark:text-slate-100">
                  {detailClient.oltName} · {detailClient.ponPort}
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-300 dark:border-slate-600">
                <span className="text-slate-600 dark:text-slate-300">Catatan Terakhir</span>
                <span className="text-slate-900 dark:text-slate-100 text-right max-w-[220px]">
                  {detailClient.lastEvent}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                disabled={detailClient.status === 'offline'}
                onClick={() => {
                  const target = detailClient;
                  setDetailClient(null);
                  openModemPreview(target);
                }}
                className="flex-1 px-3 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg disabled:opacity-40 whitespace-nowrap"
              >
                Buka Modem
              </button>
              <button
                type="button"
                onClick={() =>
                  handleCopy(
                    'wa-detail',
                    `[${detailClient.customerName}]\nPPPoE: ${detailClient.pppoeUser} (${detailClient.packageName})\nArea: ${detailClient.area}\nOLT: ${detailClient.oltName} ${detailClient.ponPort}\nStatus: ${detailClient.status.toUpperCase()} (${detailClient.durationLabel})\nRedaman Rx: ${formatDbm(detailClient.rxDbm)}`,
                    'Info gangguan WA',
                  )
                }
                className="px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-600 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {copiedKey === 'wa-detail' ? 'Tersalin' : 'Salin Info WA'}
              </button>
              <button
                type="button"
                onClick={() => {
                  pushBotSimulation(
                    detailClient.status === 'offline'
                      ? 'offline'
                      : detailClient.rxDbm !== null && detailClient.rxDbm <= tgConfig.weakSignalDbm
                      ? 'weak'
                      : 'recovery',
                    detailClient,
                  );
                  setActiveTab('telegram');
                  setDetailClient(null);
                }}
                className="w-full px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-600 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Uji Alert Telegram
              </button>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => {
                    const name = detailClient.customerName;
                    setDetailClient(null);
                    onNavigate('customers', { search: name, subTab: 'customers' });
                  }}
                  className="w-full px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-600 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Cari di Data Pelanggan
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: PRATINJAU PORT PON ==================== */}
      {selectedPort && (() => {
        const weakCut = tgConfig.weakSignalDbm;
        const enriched = portClients.map((c) => {
          const isOffline = c.status === 'offline';
          const isWeak = !isOffline && c.rxDbm !== null && c.rxDbm <= weakCut;
          const bucket: 'online' | 'weak' | 'offline' = isOffline ? 'offline' : isWeak ? 'weak' : 'online';
          return { ...c, isOffline, isWeak, bucket };
        });
        const cntOnline = enriched.filter((c) => c.bucket === 'online').length;
        const cntWeak = enriched.filter((c) => c.bucket === 'weak').length;
        const cntOffline = enriched.filter((c) => c.bucket === 'offline').length;
        const qPort = portModalSearch.trim().toLowerCase();
        const visibleClients = enriched
          .filter((c) => (portModalFilter === 'ALL' ? true : c.bucket === portModalFilter))
          .filter((c) =>
            !qPort
              ? true
              : c.customerName.toLowerCase().includes(qPort) || c.pppoeUser.toLowerCase().includes(qPort),
          )
          .sort((a, b) => {
            const rank = { offline: 0, weak: 1, online: 2 };
            if (rank[a.bucket] !== rank[b.bucket]) return rank[a.bucket] - rank[b.bucket];
            const ar = a.rxDbm ?? 999;
            const br = b.rxDbm ?? 999;
            return ar - br;
          });

        return (
          <div
            onClick={() => setSelectedPort(null)}
            className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl shadow-xl overflow-hidden flex flex-col max-h-[85dvh]"
            >
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700 flex items-start justify-between gap-2">
                <div>
                  <h3 className={`text-sm font-semibold inline-flex items-center gap-2 ${getOltColorTheme(`${selectedPort.oltId} ${selectedPort.oltName}`).text}`}>
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${getOltColorTheme(`${selectedPort.oltId} ${selectedPort.oltName}`).dot}`} />
                    {selectedPort.oltName} · {selectedPort.portLabel}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {selectedPort.onuOnline}/{selectedPort.onuTotal} ONU aktif · Terlemah {formatDbm(selectedPort.worstRxDbm)} · Batas lemah ≤ {weakCut} dBm
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPort(null)}
                  className="p-1 text-slate-600 dark:text-slate-300 hover:text-slate-800 dark:hover:text-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
                  <button
                    type="button"
                    onClick={() => setPortModalFilter('ALL')}
                    className={`px-2 py-1 rounded border transition-colors ${
                      portModalFilter === 'ALL'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-600'
                    }`}
                  >
                    Semua ({enriched.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPortModalFilter('online')}
                    className={`px-2 py-1 rounded border transition-colors ${
                      portModalFilter === 'online'
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    }`}
                  >
                    Online ({cntOnline})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPortModalFilter('weak')}
                    className={`px-2 py-1 rounded border transition-colors ${
                      portModalFilter === 'weak'
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    Lemah ({cntWeak})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPortModalFilter('offline')}
                    className={`px-2 py-1 rounded border transition-colors ${
                      portModalFilter === 'offline'
                        ? 'bg-rose-700 text-white border-rose-700'
                        : 'bg-rose-50 text-rose-800 border-rose-200'
                    }`}
                  >
                    Offline ({cntOffline})
                  </button>
                </div>
                <input
                  type="text"
                  value={portModalSearch}
                  onChange={(e) => setPortModalSearch(e.target.value)}
                  placeholder="Cari nama / MAC..."
                  className="px-2.5 py-1 text-xs border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 w-40"
                />
              </div>

              <div className="p-3 space-y-1.5 overflow-y-auto flex-1">
                {visibleClients.length === 0 ? (
                  <div className="text-xs text-slate-600 dark:text-slate-300 py-8 text-center">
                    {portClients.length === 0
                      ? 'Belum ada data ONU terbaca di port ini.'
                      : 'Tidak ada ONU sesuai filter/pencarian.'}
                  </div>
                ) : (
                  visibleClients.map((c) => {
                    const rowTone =
                      c.bucket === 'offline'
                        ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/60'
                        : c.bucket === 'weak'
                        ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/60'
                        : 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-200/70 dark:border-emerald-900/40';
                    const dbmColor =
                      c.rxDbm === null
                        ? 'text-slate-400 dark:text-slate-500'
                        : c.rxDbm <= -30
                        ? 'text-rose-700 dark:text-rose-300 font-semibold'
                        : c.rxDbm <= weakCut
                        ? 'text-amber-700 dark:text-amber-300 font-semibold'
                        : 'text-emerald-700 dark:text-emerald-300 font-medium';
                    return (
                      <div
                        key={c.id}
                        className={`flex items-center justify-between gap-3 px-3 py-2 rounded-lg border text-xs ${rowTone}`}
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                            {c.customerName}
                          </div>
                          <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300 truncate">
                            {c.pppoeUser} · {c.area}
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className={`font-mono tabular-nums ${dbmColor}`}>
                            {formatDbm(c.rxDbm)}
                          </span>
                          {c.bucket === 'weak' ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 dark:text-amber-300 whitespace-nowrap">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              Lemah
                            </span>
                          ) : (
                            renderStatusLabel(c.status, c.disconnectCause)
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* ==================== MODAL: PRATINJAU REMOTE MODEM ==================== */}
      {modemClient && (
        <div
          onClick={() => setModemClient(null)}
          className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl shadow-xl overflow-hidden max-h-[92dvh] flex flex-col"
          >
            <div className="px-5 py-3.5 border-b border-slate-300 dark:border-slate-600 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  Pratinjau Remote Modem — {modemClient.customerName}
                </h3>
                <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-300 font-mono truncate">
                  http://{modemClient.ipAddress}:80 · {modemClient.ontVendor}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModemClient(null)}
                className="p-1 text-slate-600 dark:text-slate-300 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              <div className="px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-600 text-xs text-slate-600 dark:text-slate-300 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-800 dark:text-emerald-300 shrink-0 mt-0.5" />
                <span>
                  Ini adalah <strong>tampilan simulasi UI</strong>. Nantinya tombol ini membuka antarmuka modem privat
                  lewat WireGuard dan mencatat semua tindakan ke Audit Log.
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-lg border border-slate-300 dark:border-slate-600">
                  <div className="text-[11px] text-slate-600 dark:text-slate-300">Status WAN</div>
                  <div className="mt-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                    {modemClient.status === 'isolir' ? 'Isolir' : 'Terhubung'}
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-slate-300 dark:border-slate-600">
                  <div className="text-[11px] text-slate-600 dark:text-slate-300">Redaman Rx</div>
                  <div className="mt-1 text-xs font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatDbm(modemClient.rxDbm)}
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-slate-300 dark:border-slate-600">
                  <div className="text-[11px] text-slate-600 dark:text-slate-300">Nama Wi-Fi</div>
                  <div className="mt-1 text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {modemClient.wifiSsid}
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-slate-300 dark:border-slate-600">
                  <div className="text-[11px] text-slate-600 dark:text-slate-300">Perangkat Aktif</div>
                  <div className="mt-1 text-xs font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {modemClient.connectedDevices} unit
                  </div>
                </div>
              </div>

              {modemNotice && (
                <div className="px-3.5 py-2 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{modemNotice}</span>
                </div>
              )}

              {!confirmReboot ? (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-300 dark:border-slate-600">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopy('modem-ip', modemClient.ipAddress, 'IP Modem')}
                      className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-600 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                    >
                      {copiedKey === 'modem-ip' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedKey === 'modem-ip' ? 'Disalin' : 'Salin IP'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        appendAudit(modemClient, 'Cek Sinyal');
                        setModemNotice(
                          `Cek sinyal simulasi: Rx ${formatDbm(modemClient.rxDbm)} · Tx ${formatDbm(modemClient.txDbm)}.`,
                        );
                      }}
                      className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-600 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                    >
                      <Signal className="w-3.5 h-3.5" />
                      Cek Sinyal
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        appendAudit(modemClient, 'Reset Sesi PPPoE');
                        setModemNotice('Simulasi reset sesi PPPoE tercatat (modem tidak reboot).');
                      }}
                      className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-600 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Reset PPPoE
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReboot(true)}
                      className="px-2.5 py-1.5 text-xs font-medium border border-amber-300 dark:border-amber-700 rounded-lg text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 inline-flex items-center gap-1.5"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      Reboot
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setModemClient(null)}
                    className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg"
                  >
                    Tutup
                  </button>
                </div>
              ) : (
                <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 space-y-2.5 text-xs">
                  <div className="text-amber-900 dark:text-amber-200 font-medium">
                    Kirim simulasi perintah reboot ke {modemClient.customerName}?
                  </div>
                  <input
                    type="text"
                    value={rebootReason}
                    onChange={(e) => setRebootReason(e.target.value)}
                    placeholder="Alasan singkat (opsional, mis: Wi-Fi macet / lemot)"
                    className="w-full px-3 py-1.5 text-xs border border-amber-300 dark:border-amber-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmReboot(false)}
                      className="px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        appendAudit(modemClient, 'Simulasi Reboot', rebootReason.trim() || undefined);
                        setConfirmReboot(false);
                        setRebootReason('');
                        setModemNotice('Simulasi reboot tercatat di Riwayat Akses Modem (tidak mengganggu modem asli).');
                      }}
                      className="px-3 py-1 text-xs font-medium rounded bg-amber-600 text-white hover:bg-amber-700"
                    >
                      Ya, Simulasikan
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
