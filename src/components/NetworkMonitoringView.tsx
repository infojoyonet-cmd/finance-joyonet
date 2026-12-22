import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Info,
  MessageSquare,
  Radio,
  RefreshCw,
  RotateCw,
  Router,
  Search,
  Send,
  ShieldCheck,
  Signal,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  DEFAULT_TELEGRAM_CONFIG,
  INITIAL_DEVICES,
  INITIAL_MODEM_AUDIT,
  INITIAL_OLTS,
  INITIAL_OLT_PORTS,
  INITIAL_PPPOE_CLIENTS,
  INITIAL_TELEGRAM_MESSAGES,
  type ModemAuditItem,
  type NetworkDeviceItem,
  type OltPortItem,
  type PppoeClientPreview,
  type PppoeStatus,
  type TelegramChatMessage,
  type TelegramConfigState,
} from './networkPreviewData.ts';

type NetworkTab = 'overview' | 'remote' | 'olt' | 'telegram';
type PppoeFilter = 'all' | PppoeStatus | 'weak';

interface NetworkMonitoringViewProps {
  onNavigate?: (tab: string, ctx?: Record<string, any>) => void;
  isDarkMode?: boolean;
}

const TG_STORAGE_KEY = 'joyonet_network_tg_preview_v1';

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
                title={`${formatDbm(v)}`}
                className={`w-full rounded-t-sm transition-opacity ${
                  isLost
                    ? 'bg-rose-500/80 dark:bg-rose-500'
                    : isWeak
                    ? 'bg-amber-500/85 dark:bg-amber-400'
                    : 'bg-emerald-500/80 dark:bg-emerald-400'
                }`}
              />
            </div>
            <span className="text-[10px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
              {idx === values.length - 1 ? 'Kini' : `-${values.length - 1 - idx}j`}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export default function NetworkMonitoringView({ onNavigate }: NetworkMonitoringViewProps) {
  const [activeTab, setActiveTab] = useState<NetworkTab>('overview');
  const [refreshing, setRefreshing] = useState(false);
  const [lastRefreshed, setLastRefreshed] = useState<string>(() => formatNowTime());

  // Overview / PPPoE filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<PppoeFilter>('all');
  const [oltFilter, setOltFilter] = useState<string>('ALL');

  // Remote modem tab filter & audit log
  const [remoteSearch, setRemoteSearch] = useState('');
  const [remoteFilter, setRemoteFilter] = useState<'all' | 'online' | 'weak'>('all');
  const [modemAudit, setModemAudit] = useState<ModemAuditItem[]>(INITIAL_MODEM_AUDIT);

  // OLT tab filter
  const [selectedOltId, setSelectedOltId] = useState<string>('ALL');
  const [selectedPort, setSelectedPort] = useState<OltPortItem | null>(null);

  // Drawers & Modals
  const [detailClient, setDetailClient] = useState<PppoeClientPreview | null>(null);
  const [detailDevice, setDetailDevice] = useState<NetworkDeviceItem | null>(null);
  const [modemClient, setModemClient] = useState<PppoeClientPreview | null>(null);
  const [confirmReboot, setConfirmReboot] = useState(false);
  const [modemNotice, setModemNotice] = useState<string | null>(null);
  const [copiedIp, setCopiedIp] = useState(false);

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

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  const counts = useMemo(() => {
    const online = INITIAL_PPPOE_CLIENTS.filter((c) => c.status === 'online').length;
    const offline = INITIAL_PPPOE_CLIENTS.filter((c) => c.status === 'offline').length;
    const isolir = INITIAL_PPPOE_CLIENTS.filter((c) => c.status === 'isolir').length;
    const offlineOverDelay = INITIAL_PPPOE_CLIENTS.filter(
      (c) => c.status === 'offline' && c.offlineMinutes >= tgConfig.offlineDelayMinutes,
    ).length;
    const weak = INITIAL_PPPOE_CLIENTS.filter(
      (c) => c.rxDbm !== null && c.rxDbm <= tgConfig.weakSignalDbm,
    ).length;
    return {
      total: INITIAL_PPPOE_CLIENTS.length,
      online,
      offline,
      isolir,
      offlineOverDelay,
      weak,
      devicesReady: INITIAL_DEVICES.filter((d) => d.status === 'siap').length,
      devicesTotal: INITIAL_DEVICES.length,
    };
  }, [tgConfig.offlineDelayMinutes, tgConfig.weakSignalDbm]);

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return INITIAL_PPPOE_CLIENTS.filter((c) => {
      if (oltFilter !== 'ALL' && c.oltId !== oltFilter) return false;
      if (statusFilter === 'weak') {
        if (c.rxDbm === null || c.rxDbm > tgConfig.weakSignalDbm) return false;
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
  }, [search, statusFilter, oltFilter, tgConfig.weakSignalDbm]);

  const filteredRemoteClients = useMemo(() => {
    const q = remoteSearch.trim().toLowerCase();
    return INITIAL_PPPOE_CLIENTS.filter((c) => {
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
  }, [remoteSearch, remoteFilter, tgConfig.weakSignalDbm]);

  const filteredPorts = useMemo(() => {
    return selectedOltId === 'ALL'
      ? INITIAL_OLT_PORTS
      : INITIAL_OLT_PORTS.filter((p) => p.oltId === selectedOltId);
  }, [selectedOltId]);

  const portClients = useMemo(() => {
    if (!selectedPort) return [];
    return INITIAL_PPPOE_CLIENTS.filter(
      (c) => c.oltId === selectedPort.oltId && c.ponPort === selectedPort.portLabel,
    );
  }, [selectedPort]);

  const handleSimulatedRefresh = () => {
    setRefreshing(true);
    window.setTimeout(() => {
      setLastRefreshed(formatNowTime());
      setRefreshing(false);
      setToast('Pratinjau data diperbarui (simulasi lokal).');
    }, 420);
  };

  const appendAudit = (client: PppoeClientPreview, action: ModemAuditItem['action']) => {
    const entry: ModemAuditItem = {
      id: `aud-${Date.now()}`,
      timestamp: formatNowStamp(),
      actor: 'Admin (Pratinjau)',
      customerName: client.customerName,
      pppoeUser: client.pppoeUser,
      targetIp: client.ipAddress !== '—' ? `${client.ipAddress}:80` : 'Tidak aktif',
      action,
      via: 'Proxy WireGuard',
    };
    setModemAudit((prev) => [entry, ...prev].slice(0, 12));
  };

  const openModemPreview = (client: PppoeClientPreview) => {
    setModemClient(client);
    setConfirmReboot(false);
    setModemNotice(null);
    setCopiedIp(false);
    if (client.status !== 'offline') {
      appendAudit(client, 'Buka Modem');
    }
  };

  const handleCopyIp = (ip: string) => {
    try {
      navigator.clipboard?.writeText(ip);
    } catch {
      // ignore clipboard errors
    }
    setCopiedIp(true);
    window.setTimeout(() => setCopiedIp(false), 1800);
  };

  const handleSaveTelegram = () => {
    try {
      localStorage.setItem(TG_STORAGE_KEY, JSON.stringify(tgConfig));
    } catch {
      // ignore storage errors
    }
    setTgSavedNotice('Pengaturan pratinjau tersimpan di browser (belum dikirim ke server).');
    window.setTimeout(() => setTgSavedNotice(null), 3200);
  };

  const pushBotSimulation = (kind: 'offline' | 'mass' | 'recovery' | 'weak', target?: PppoeClientPreview) => {
    const time = formatNowTime();
    let msg: TelegramChatMessage;
    if (kind === 'offline') {
      const c = target || INITIAL_PPPOE_CLIENTS.find((x) => x.status === 'offline') || INITIAL_PPPOE_CLIENTS[0];
      msg = {
        id: `m-${Date.now()}`,
        from: 'bot',
        time,
        title: 'Pelanggan Offline',
        lines: [
          `Nama: ${c.customerName} (${c.pppoeUser})`,
          `Jalur: ${c.oltName} · ${c.ponPort} (${c.area})`,
          `Durasi: Melebihi ambang ${tgConfig.offlineDelayMinutes} menit`,
        ],
      };
    } else if (kind === 'mass') {
      msg = {
        id: `m-${Date.now()}`,
        from: 'bot',
        time,
        title: 'Gangguan Massal Terdeteksi (Ringkasan)',
        lines: [
          `Ambang aktif: ≥ ${tgConfig.massOutageThreshold} pelanggan turun / ${tgConfig.massOutageWindowMinutes} mnt`,
          'Jalur: OLT HiOSO EPON · PON 2 (Area Plalan)',
          'Terdampak: 3 contoh pelanggan offline serentak',
          'Anti-spam aktif: digabung menjadi 1 pesan saja.',
        ],
      };
    } else if (kind === 'weak') {
      const c = target || INITIAL_PPPOE_CLIENTS.find((x) => x.rxDbm !== null && x.rxDbm <= -26) || INITIAL_PPPOE_CLIENTS[1];
      msg = {
        id: `m-${Date.now()}`,
        from: 'bot',
        time,
        title: 'Redaman Optik Lemah',
        lines: [
          `Nama: ${c.customerName} (${c.pppoeUser})`,
          `Jalur: ${c.oltName} · ${c.ponPort}`,
          `Redaman Rx: ${formatDbm(c.rxDbm)} (batas ${tgConfig.weakSignalDbm} dBm)`,
        ],
      };
    } else {
      const c = target || INITIAL_PPPOE_CLIENTS[2];
      msg = {
        id: `m-${Date.now()}`,
        from: 'bot',
        time,
        title: 'Pelanggan Kembali Online',
        lines: [
          `Nama: ${c.customerName} (${c.pppoeUser})`,
          `IP baru: 192.168.9.104`,
          `Total durasi gangguan: 42 menit`,
        ],
      };
    }
    setTgMessages((prev) => [...prev, msg]);
  };

  const handleTgCommand = (raw: string) => {
    const cmd = raw.trim();
    if (!cmd) return;
    const time = formatNowTime();
    const userMsg: TelegramChatMessage = {
      id: `u-${Date.now()}`,
      from: 'user',
      time,
      lines: [cmd],
    };
    const lower = cmd.toLowerCase();
    let botLines: string[];
    let botTitle = 'Balasan Bot';

    if (lower.startsWith('/offline')) {
      const list = INITIAL_PPPOE_CLIENTS.filter((c) => c.status === 'offline');
      botTitle = `Daftar Offline (${list.length} contoh)`;
      botLines = list.map((c) => `• ${c.customerName} (${c.area}) — ${c.durationLabel}`);
    } else if (lower.startsWith('/rekap')) {
      botTitle = 'Rekap PPPoE Saat Ini (Simulasi)';
      botLines = [
        `Online: ${counts.online} dari ${counts.total} sampel`,
        `Offline: ${counts.offline} (${counts.offlineOverDelay} > ${tgConfig.offlineDelayMinutes} mnt)`,
        `Isolir: ${counts.isolir}`,
        `Redaman lemah (≤ ${tgConfig.weakSignalDbm} dBm): ${counts.weak}`,
      ];
    } else if (lower.startsWith('/cek')) {
      const term = cmd.slice(4).trim().toLowerCase();
      const found = INITIAL_PPPOE_CLIENTS.find(
        (c) =>
          !term ||
          c.customerName.toLowerCase().includes(term) ||
          c.pppoeUser.toLowerCase().includes(term),
      );
      if (found) {
        botTitle = `Status: ${found.customerName}`;
        botLines = [
          `PPPoE: ${found.pppoeUser} · ${found.packageName}`,
          `Status: ${found.status.toUpperCase()} (${found.durationLabel})`,
          `IP: ${found.ipAddress} · ${found.oltName} ${found.ponPort}`,
          `Redaman Rx: ${formatDbm(found.rxDbm)}`,
        ];
      } else {
        botTitle = 'Data tidak ditemukan';
        botLines = [`Tidak ada pelanggan contoh dengan kata "${cmd.slice(4).trim()}".`];
      }
    } else {
      botTitle = 'Perintah tersedia';
      botLines = [
        '/cek <nama> — cek status & redaman pelanggan',
        '/offline — tampilkan pelanggan sedang offline',
        '/rekap — ringkasan jaringan saat ini',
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

  const renderStatusLabel = (status: PppoeStatus) => {
    if (status === 'online') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
          <Wifi className="w-3.5 h-3.5 shrink-0" />
          Online
        </span>
      );
    }
    if (status === 'isolir') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          Isolir
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 whitespace-nowrap">
        <WifiOff className="w-3.5 h-3.5 shrink-0" />
        Offline
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header + Single Primary Action */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-semibold text-slate-900 dark:text-slate-100 tracking-tight">
            Jaringan &amp; Monitoring
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>Pratinjau UI</span>
            <span aria-hidden="true">·</span>
            <span>Data simulasi, belum terhubung ke MikroTik / OLT / Telegram</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">Update {lastRefreshed} WIB</span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSimulatedRefresh}
          disabled={refreshing}
          className="px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg hover:bg-slate-800 dark:hover:bg-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          Simulasi Segarkan
        </button>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg w-full sm:w-fit">
        {[
          { key: 'overview' as NetworkTab, label: 'Ringkasan & PPPoE', icon: Activity },
          { key: 'remote' as NetworkTab, label: 'Remote Modem', icon: Router },
          { key: 'olt' as NetworkTab, label: 'OLT & Redaman', icon: Radio },
          { key: 'telegram' as NetworkTab, label: 'Bot Telegram', icon: MessageSquare },
        ].map((tab) => {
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
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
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

      {/* ==================== TAB 1: RINGKASAN & PPPOE ==================== */}
      {activeTab === 'overview' && (
        <div className="space-y-5">
          {/* 4 KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">PPPoE Online (Sampel)</div>
              <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {counts.online}
                <span className="text-sm font-normal text-slate-400 dark:text-slate-500"> / {counts.total}</span>
              </div>
              <div className="mt-1 text-xs text-emerald-700 dark:text-emerald-400 tabular-nums">
                {Math.round((counts.online / counts.total) * 100)}% sesi aktif · target produksi 150+
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">Pelanggan Offline</div>
              <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-rose-700 dark:text-rose-400">
                {counts.offline}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {counts.offlineOverDelay} melewati ambang {tgConfig.offlineDelayMinutes} menit
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">Redaman Perlu Cek</div>
              <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-amber-700 dark:text-amber-400">
                {counts.weak}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Sinyal ≤ {tgConfig.weakSignalDbm} dBm · {counts.isolir} isolir
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">Perangkat Inti &amp; OLT</div>
              <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {counts.devicesReady}
                <span className="text-sm font-normal text-slate-400 dark:text-slate-500"> / {counts.devicesTotal}</span>
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                RB4011 · CCR2004 · 3 OLT
              </div>
            </div>
          </div>

          {/* 2-Column Overview: Core Devices + Recent Alerts */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
              <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Perangkat Inti &amp; Jalur VPN
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400">Klik baris untuk detail integrasi</span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 flex-1">
                {INITIAL_DEVICES.map((dev) => (
                  <button
                    key={dev.id}
                    type="button"
                    onClick={() => setDetailDevice(dev)}
                    className="w-full px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {dev.name}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                        {dev.role} · <span className="font-mono">{dev.address}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`text-xs font-medium whitespace-nowrap ${
                          dev.status === 'siap'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {dev.status === 'siap' ? 'Normal' : 'Perlu cek'}
                      </span>
                      <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
              <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Peringatan Terbaru
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('telegram')}
                  className="text-xs font-medium text-blue-600 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
                >
                  Atur Bot
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 flex-1">
                <div className="px-4 py-3 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-rose-700 dark:text-rose-400">Gangguan area Plalan</span>
                    <span className="font-mono tabular-nums text-slate-400">13:45</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    3 pelanggan di OLT HiOSO PON 2 turun bersamaan. Dirangkum menjadi 1 alert Telegram.
                  </p>
                </div>
                <div className="px-4 py-3 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-amber-700 dark:text-amber-400">Redaman melemah</span>
                    <span className="font-mono tabular-nums text-slate-400">13:58</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Siti Rahmawati turun ke -27,8 dBm (batas {tgConfig.weakSignalDbm} dBm). Disarankan cek konektor.
                  </p>
                </div>
                <div className="px-4 py-3 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">Tunda anti-spam aktif</span>
                    <span className="font-mono tabular-nums text-slate-400">14:04</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Eko Saputra offline 2 menit — belum dikirim ke Telegram (ambang {tgConfig.offlineDelayMinutes} menit).
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* PPPoE Client Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama, username PPPoE, IP, area, OLT..."
                  className="w-full pl-8 pr-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-400/40"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
                  {[
                    { key: 'all' as PppoeFilter, label: 'Semua' },
                    { key: 'online' as PppoeFilter, label: 'Online' },
                    { key: 'offline' as PppoeFilter, label: 'Offline' },
                    { key: 'isolir' as PppoeFilter, label: 'Isolir' },
                    { key: 'weak' as PppoeFilter, label: 'Redaman Lemah' },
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

                <select
                  value={oltFilter}
                  onChange={(e) => setOltFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">Semua OLT</option>
                  {INITIAL_OLTS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="text-slate-500 dark:text-slate-400">
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Pelanggan &amp; PPPoE</th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">OLT / PON</th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">IP Address</th>
                    <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">Redaman Rx</th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Durasi</th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Status</th>
                    <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredClients.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                        Tidak ada data yang cocok dengan filter saat ini.
                      </td>
                    </tr>
                  ) : (
                    filteredClients.map((c) => {
                      const isWeak = c.rxDbm !== null && c.rxDbm <= tgConfig.weakSignalDbm;
                      return (
                        <tr key={c.id} className="transition-colors">
                          <td className="px-4 py-2.5 min-w-[200px]">
                            <div className="font-medium text-slate-900 dark:text-slate-100">{c.customerName}</div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {c.pppoeUser} · {c.packageName}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap text-slate-700 dark:text-slate-300">
                            <div>{c.oltName.replace('OLT ', '')}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {c.ponPort} · {c.area}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                            {c.ipAddress}
                          </td>
                          <td
                            className={`px-4 py-2.5 font-mono tabular-nums text-right whitespace-nowrap font-medium ${
                              c.rxDbm === null
                                ? 'text-slate-400 dark:text-slate-500'
                                : isWeak
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {formatDbm(c.rxDbm)}
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                            {c.durationLabel}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">{renderStatusLabel(c.status)}</td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openModemPreview(c)}
                                disabled={c.status === 'offline'}
                                className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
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
          </div>
        </div>
      )}

      {/* ==================== TAB 2: REMOTE MODEM ==================== */}
      {activeTab === 'remote' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Konsep Akses Modem Privat (1 Klik lewat WireGuard)
                </h2>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Nantinya teknisi cukup klik <strong>Buka Modem</strong> dari sini — modem pelanggan diakses lewat jalur
                  privat VPS tanpa membuka port ke internet publik, dan setiap akses tercatat di riwayat audit.
                </p>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={remoteSearch}
                  onChange={(e) => setRemoteSearch(e.target.value)}
                  placeholder="Cari nama pelanggan, IP, atau tipe modem..."
                  className="w-full pl-8 pr-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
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
                  <tr className="text-slate-500 dark:text-slate-400">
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
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {c.pppoeUser} · {c.area}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap text-slate-700 dark:text-slate-300">
                        <div>{c.ontVendor}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">SSID: {c.wifiSsid}</div>
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                        {c.ipAddress}:80
                      </td>
                      <td
                        className={`px-4 py-2.5 font-mono tabular-nums text-right whitespace-nowrap font-medium ${
                          c.rxDbm !== null && c.rxDbm <= tgConfig.weakSignalDbm
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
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

          {/* Audit Log Preview */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Riwayat Akses Modem (Pratinjau Audit Log)
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {modemAudit.length} aktivitas tercatat
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="text-slate-500 dark:text-slate-400">
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Waktu</th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Petugas</th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Pelanggan</th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Target IP</th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Tindakan</th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Jalur</th>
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
                        <span className="text-slate-400 ml-1.5 font-mono text-[11px]">{row.pppoeUser}</span>
                      </td>
                      <td className="px-4 py-2 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {row.targetIp}
                      </td>
                      <td className="px-4 py-2 whitespace-nowrap text-slate-800 dark:text-slate-200">{row.action}</td>
                      <td className="px-4 py-2 whitespace-nowrap text-slate-500 dark:text-slate-400">{row.via}</td>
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
          {/* 3 Real OLT Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
            {INITIAL_OLTS.map((olt) => {
              const isSelected = selectedOltId === olt.id;
              return (
                <div
                  key={olt.id}
                  className={`bg-white dark:bg-slate-900 border rounded-xl p-4 flex flex-col justify-between gap-4 transition-colors ${
                    isSelected
                      ? 'border-slate-900 dark:border-sky-400'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{olt.name}</h3>
                        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {olt.tech} · {olt.ponCount} port PON · <span className="font-mono">{olt.subnet}</span>
                        </div>
                      </div>
                      <span
                        className={`text-xs font-medium whitespace-nowrap ${
                          olt.condition === 'warning'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {olt.condition === 'warning' ? 'Perlu cek' : 'Normal'}
                      </span>
                    </div>

                    <div className="mt-4 grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">ONU Aktif</div>
                        <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {olt.activeOnu}/{olt.totalOnu}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">Terlemah</div>
                        <div
                          className={`text-sm font-semibold font-mono tabular-nums ${
                            olt.worstRxDbm <= tgConfig.weakSignalDbm
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {olt.worstRxDbm.toFixed(1).replace('.', ',')}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">Suhu</div>
                        <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {olt.tempC}°C
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500 dark:text-slate-400 truncate">{olt.interfaceName}</span>
                    <button
                      type="button"
                      onClick={() => setSelectedOltId(isSelected ? 'ALL' : olt.id)}
                      className="px-2.5 py-1 text-[11px] font-medium border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      {isSelected ? 'Tampilkan Semua' : 'Filter Port'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* 8-Port PON Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Status Port PON ({filteredPorts.length} port)
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Klik baris port untuk melihat daftar pelanggan di jalur tersebut
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="text-slate-500 dark:text-slate-400">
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
                  {filteredPorts.map((p) => (
                    <tr
                      key={p.id}
                      onClick={() => setSelectedPort(p)}
                      className="cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {p.oltName}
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
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {formatDbm(p.worstRxDbm)}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span
                          className={`font-medium ${
                            p.condition === 'warning'
                              ? 'text-amber-700 dark:text-amber-400'
                              : p.condition === 'los'
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {p.condition === 'warning' ? 'Perlu cek' : p.condition === 'los' ? 'LOS' : 'Normal'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{p.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 4: BOT TELEGRAM ==================== */}
      {activeTab === 'telegram' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* Left: Anti-Spam Rules */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-5">
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3.5">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Aturan Alert Anti-Spam
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Atur konsep perilaku bot sebelum nantinya dihubungkan ke token Telegram asli.
                  </p>
                </div>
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
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">{m.title}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                        {m.desc}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Threshold Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Tunda alert offline
                  </label>
                  <select
                    value={tgConfig.offlineDelayMinutes}
                    onChange={(e) => setTgConfig({ ...tgConfig, offlineDelayMinutes: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value={1}>1 menit</option>
                    <option value={3}>3 menit (disarankan)</option>
                    <option value={5}>5 menit</option>
                    <option value={10}>10 menit</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Ambang gangguan massal
                  </label>
                  <select
                    value={tgConfig.massOutageThreshold}
                    onChange={(e) => setTgConfig({ ...tgConfig, massOutageThreshold: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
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
                    className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value={-25}>-25 dBm</option>
                    <option value={-26}>-26 dBm (disarankan)</option>
                    <option value={-27}>-27 dBm</option>
                    <option value={-28}>-28 dBm</option>
                  </select>
                </div>
              </div>

              {/* Event toggles */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-700 dark:text-slate-200">Jenis Notifikasi</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {[
                    { key: 'notifyOffline' as const, label: 'Pelanggan offline melewati ambang' },
                    { key: 'notifyRecovery' as const, label: 'Pelanggan kembali online + durasi' },
                    { key: 'notifyMassOutage' as const, label: 'Ringkasan gangguan massal / PON LOS' },
                    { key: 'notifyWeakSignal' as const, label: 'Redaman optik lemah' },
                    { key: 'notifyDailyDigest' as const, label: `Rekap harian (${tgConfig.dailyDigestTime} WIB)` },
                  ].map((opt) => (
                    <label
                      key={opt.key}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <input
                        type="checkbox"
                        checked={tgConfig[opt.key]}
                        onChange={(e) => setTgConfig({ ...tgConfig, [opt.key]: e.target.checked })}
                        className="w-3.5 h-3.5 rounded accent-slate-900 dark:accent-sky-500"
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {tgSavedNotice ? (
                  <span className="text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {tgSavedNotice}
                  </span>
                ) : (
                  'Target grup: belum dihubungkan ke token Telegram.'
                )}
              </div>
              <button
                type="button"
                onClick={handleSaveTelegram}
                className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg hover:bg-slate-800 dark:hover:bg-white whitespace-nowrap shrink-0"
              >
                Simpan Pratinjau
              </button>
            </div>
          </div>

          {/* Right: Interactive Telegram Chat Preview */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {tgConfig.botMode === 'separate' ? 'Bot Teknisi Joyonet' : 'Bot Finance Joyonet'}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  Pratinjau chat · {tgConfig.targetLabel}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTgMessages(INITIAL_TELEGRAM_MESSAGES)}
                className="text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 whitespace-nowrap"
              >
                Reset chat
              </button>
            </div>

            {/* Quick Simulation Triggers */}
            <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => pushBotSimulation('offline')}
                className="px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50"
              >
                + 1 Offline
              </button>
              <button
                type="button"
                onClick={() => pushBotSimulation('mass')}
                className="px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50"
              >
                + Gangguan Massal
              </button>
              <button
                type="button"
                onClick={() => pushBotSimulation('weak')}
                className="px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50"
              >
                + Redaman
              </button>
              <button
                type="button"
                onClick={() => pushBotSimulation('recovery')}
                className="px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50"
              >
                + Online Kembali
              </button>
            </div>

            {/* Chat Feed */}
            <div className="p-3.5 space-y-2.5 flex-1 min-h-[280px] max-h-[420px] overflow-y-auto bg-slate-50/60 dark:bg-slate-950/60">
              {tgMessages.map((m) => (
                <div key={m.id} className={`flex ${m.from === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[90%] rounded-xl px-3 py-2 text-xs border ${
                      m.from === 'user'
                        ? 'bg-slate-900 dark:bg-sky-600 text-white border-transparent'
                        : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {m.title && (
                      <div className="font-semibold mb-1 text-slate-900 dark:text-slate-100">{m.title}</div>
                    )}
                    <div className="space-y-0.5 leading-relaxed">
                      {m.lines.map((line, i) => (
                        <div key={i}>{line}</div>
                      ))}
                    </div>
                    <div
                      className={`mt-1 text-[10px] font-mono text-right ${
                        m.from === 'user' ? 'text-white/70' : 'text-slate-400'
                      }`}
                    >
                      {m.time}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Simulated Command Bar */}
            <div className="p-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {['/rekap', '/offline', '/cek siti'].map((cmd) => (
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
                  placeholder="Coba ketik /cek budi, /offline, /rekap..."
                  className="flex-1 px-3 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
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
        <div
          onClick={() => setDetailDevice(null)}
          className="fixed inset-0 bg-slate-900/40 z-50 flex justify-end"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-slate-900 h-full overflow-y-auto border-l border-slate-200 dark:border-slate-800 p-5 space-y-5 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{detailDevice.name}</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">{detailDevice.model}</p>
              </div>
              <button
                type="button"
                onClick={() => setDetailDevice(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Alamat IP</span>
                <span className="font-mono text-slate-900 dark:text-slate-100">{detailDevice.address}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Jalur Akses</span>
                <span className="text-slate-900 dark:text-slate-100 text-right">{detailDevice.accessPath}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Uptime (Simulasi)</span>
                <span className="font-mono text-slate-900 dark:text-slate-100">{detailDevice.uptime}</span>
              </div>
              {detailDevice.cpuPct !== undefined && (
                <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">CPU / Memori (Simulasi)</span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {detailDevice.cpuPct}% / {detailDevice.memoryPct}%
                  </span>
                </div>
              )}
              <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Rencana Metode Koneksi</span>
                <span className="text-slate-900 dark:text-slate-100 text-right">{detailDevice.plannedMethod}</span>
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 leading-relaxed flex gap-2">
              <Info className="w-4 h-4 shrink-0 text-slate-400 mt-0.5" />
              <span>{detailDevice.note}</span>
            </div>
          </div>
        </div>
      )}

      {/* ==================== DRAWER: DETAIL KONEKSI PELANGGAN ==================== */}
      {detailClient && (
        <div
          onClick={() => setDetailClient(null)}
          className="fixed inset-0 bg-slate-900/40 z-50 flex justify-end"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-slate-900 h-full overflow-y-auto border-l border-slate-200 dark:border-slate-800 p-5 space-y-5 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {detailClient.customerName}
                </h3>
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  {detailClient.pppoeUser} · {detailClient.packageName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailClient(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between">
              {renderStatusLabel(detailClient.status)}
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {detailClient.durationLabel}
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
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
              <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">IP Privat</span>
                <span className="font-mono text-slate-900 dark:text-slate-100">{detailClient.ipAddress}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">MAC Address</span>
                <span className="font-mono text-slate-900 dark:text-slate-100">{detailClient.macAddress}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Modem / ONT</span>
                <span className="text-slate-900 dark:text-slate-100">{detailClient.ontVendor}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">OLT / Port</span>
                <span className="text-slate-900 dark:text-slate-100">
                  {detailClient.oltName} · {detailClient.ponPort}
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Catatan Terakhir</span>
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
                  setToast('Pesan uji ditambahkan ke pratinjau Bot Telegram.');
                }}
                className="px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                Uji Alert Tele
              </button>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => {
                    const name = detailClient.customerName;
                    setDetailClient(null);
                    onNavigate('customers', { search: name, subTab: 'customers' });
                  }}
                  className="w-full px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Cari di Data Pelanggan
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: PRATINJAU PORT PON ==================== */}
      {selectedPort && (
        <div
          onClick={() => setSelectedPort(null)}
          className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {selectedPort.oltName} · {selectedPort.portLabel}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {selectedPort.onuOnline}/{selectedPort.onuTotal} ONU aktif · Terlemah {formatDbm(selectedPort.worstRxDbm)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPort(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-2 max-h-[60dvh] overflow-y-auto">
              {portClients.length === 0 ? (
                <div className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                  Belum ada sampel pelanggan di port ini (pratinjau UI).
                </div>
              ) : (
                portClients.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-3 py-2 border-b border-slate-100 dark:border-slate-800 last:border-b-0 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{c.customerName}</div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {c.pppoeUser} · {c.area}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {formatDbm(c.rxDbm)}
                      </span>
                      {renderStatusLabel(c.status)}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: PRATINJAU REMOTE MODEM ==================== */}
      {modemClient && (
        <div
          onClick={() => setModemClient(null)}
          className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-hidden max-h-[92dvh] flex flex-col"
          >
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  Pratinjau Remote Modem — {modemClient.customerName}
                </h3>
                <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                  http://{modemClient.ipAddress}:80 · {modemClient.ontVendor}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModemClient(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              <div className="px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  Ini adalah <strong>tampilan simulasi UI</strong>. Saat sudah terhubung ke VPS/WireGuard nanti, tombol
                  ini membuka antarmuka asli modem secara privat dan mencatat aktivitas ke Audit Log.
                </span>
              </div>

              {/* Simulated ONT Interface Preview */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-700">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Status WAN</div>
                  <div className="mt-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    {modemClient.status === 'isolir' ? 'Isolir' : 'Terhubung'}
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-700">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Redaman Rx</div>
                  <div className="mt-1 text-xs font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatDbm(modemClient.rxDbm)}
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-700">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Nama Wi-Fi</div>
                  <div className="mt-1 text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {modemClient.wifiSsid}
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-700">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Perangkat Aktif</div>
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
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopyIp(modemClient.ipAddress)}
                      className="px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                    >
                      {copiedIp ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedIp ? 'Disalin' : 'Salin IP'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        appendAudit(modemClient, 'Cek Sinyal');
                        setModemNotice(
                          `Cek sinyal simulasi: Rx ${formatDbm(modemClient.rxDbm)} · Tx ${formatDbm(modemClient.txDbm)}.`,
                        );
                      }}
                      className="px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                    >
                      <Signal className="w-3.5 h-3.5" />
                      Cek Sinyal
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReboot(true)}
                      className="px-3 py-1.5 text-xs font-medium border border-amber-300 dark:border-amber-700 rounded-lg text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 inline-flex items-center gap-1.5"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      Simulasi Reboot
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
                <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-amber-900 dark:text-amber-200 font-medium">
                    Kirim simulasi perintah reboot ke {modemClient.customerName}?
                  </span>
                  <div className="flex items-center gap-2">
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
                        appendAudit(modemClient, 'Simulasi Reboot');
                        setConfirmReboot(false);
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
