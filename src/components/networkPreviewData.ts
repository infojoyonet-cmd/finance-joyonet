export type PppoeStatus = 'online' | 'offline' | 'isolir';
export type OltVendor = 'C-Data' | 'HiOSO' | 'VSOL';

export interface NetworkDeviceItem {
  id: string;
  name: string;
  role: string;
  model: string;
  address: string;
  accessPath: string;
  status: 'siap' | 'perlu-cek';
  note: string;
  cpuPct?: number;
  memoryPct?: number;
  uptime: string;
  plannedMethod: string;
}

export interface OltPortItem {
  id: string;
  oltId: string;
  oltName: string;
  portLabel: string;
  tech: 'GPON' | 'EPON';
  onuOnline: number;
  onuTotal: number;
  avgRxDbm: number | null;
  worstRxDbm: number | null;
  condition: 'normal' | 'warning' | 'los';
  note: string;
}

export interface OltUnitItem {
  id: string;
  name: string;
  vendor: OltVendor;
  tech: 'GPON' | 'EPON';
  ponCount: number;
  subnet: string;
  interfaceName: string;
  tempC: number;
  uptime: string;
  activeOnu: number;
  totalOnu: number;
  worstRxDbm: number;
  condition: 'normal' | 'warning' | 'los';
}

export interface PppoeClientPreview {
  id: string;
  customerName: string;
  pppoeUser: string;
  packageName: string;
  area: string;
  ipAddress: string;
  macAddress: string;
  ontVendor: string;
  wifiSsid: string;
  connectedDevices: number;
  oltId: string;
  oltName: string;
  ponPort: string;
  rxDbm: number | null;
  txDbm: number | null;
  status: PppoeStatus;
  durationLabel: string;
  offlineMinutes: number;
  signalHistory: number[];
  lastEvent: string;
}

export interface ModemAuditItem {
  id: string;
  timestamp: string;
  actor: string;
  customerName: string;
  pppoeUser: string;
  targetIp: string;
  action: 'Buka Modem' | 'Cek Sinyal' | 'Simulasi Reboot';
  via: string;
}

export interface TelegramConfigState {
  enabled: boolean;
  botMode: 'shared' | 'separate';
  offlineDelayMinutes: number;
  massOutageThreshold: number;
  massOutageWindowMinutes: number;
  weakSignalDbm: number;
  notifyOffline: boolean;
  notifyRecovery: boolean;
  notifyMassOutage: boolean;
  notifyWeakSignal: boolean;
  notifyDailyDigest: boolean;
  dailyDigestTime: string;
  targetLabel: string;
}

export interface TelegramChatMessage {
  id: string;
  from: 'bot' | 'user';
  time: string;
  title?: string;
  lines: string[];
}

export const INITIAL_DEVICES: NetworkDeviceItem[] = [
  {
    id: 'rb4011',
    name: 'RB4011 Edge',
    role: 'Load balance 2 ISP & WireGuard',
    model: 'RB4011iGS+',
    address: '10.10.10.2',
    accessPath: 'Tunnel WireGuard (wg-vps)',
    status: 'siap',
    cpuPct: 14,
    memoryPct: 28,
    uptime: '18 hari 04 jam',
    plannedMethod: 'RouterOS REST API (read-only)',
    note: 'Gerbang VPN utama yang menghubungkan VPS ke CCR2004 dan 3 OLT.',
  },
  {
    id: 'ccr2004',
    name: 'CCR2004 Distribusi',
    role: 'Server PPPoE & isolir pelanggan',
    model: 'CCR2004-16G-2S+',
    address: '20.20.0.2',
    accessPath: 'Transit RB4011 → 20.20.0.2',
    status: 'siap',
    cpuPct: 19,
    memoryPct: 22,
    uptime: '27 hari 11 jam',
    plannedMethod: 'RouterOS REST API (read-only)',
    note: 'Sumber data sesi PPPoE aktif, IP pelanggan, dan status isolir.',
  },
  {
    id: 'olt-cdata',
    name: 'OLT C-Data GPON',
    role: 'Distribusi fiber (2 port PON)',
    model: 'C-Data GPON 2 PON',
    address: '11.11.11.x',
    accessPath: 'VLAN 10 remote CData',
    status: 'siap',
    uptime: '42 hari 09 jam',
    plannedMethod: 'SNMP v2c read-only',
    note: 'Menjangkau area RW 06 & jalur utama VLAN 100/200.',
  },
  {
    id: 'olt-hioso',
    name: 'OLT HiOSO EPON',
    role: 'Distribusi fiber (2 port PON)',
    model: 'HiOSO EPON 2 PON',
    address: '192.168.0.x',
    accessPath: 'Bridge REMOTE OLT (ether13–14)',
    status: 'perlu-cek',
    uptime: '11 hari 06 jam',
    plannedMethod: 'SNMP / Web status read-only',
    note: 'Redaman di PON 2 mendekati ambang -26 dBm (contoh simulasi).',
  },
  {
    id: 'olt-vsol',
    name: 'OLT VSOL EPON',
    role: 'Distribusi fiber (4 port PON)',
    model: 'VSOL EPON 4 PON',
    address: '192.168.0.x',
    accessPath: 'Bridge REMOTE OLT (ether13–14)',
    status: 'siap',
    uptime: '35 hari 19 jam',
    plannedMethod: 'SNMP v2c read-only',
    note: 'Menangani jalur padat dengan 4 port EPON aktif.',
  },
];

export const INITIAL_OLTS: OltUnitItem[] = [
  {
    id: 'olt-cdata',
    name: 'OLT C-Data GPON',
    vendor: 'C-Data',
    tech: 'GPON',
    ponCount: 2,
    subnet: '11.11.11.0/24',
    interfaceName: 'ether9 · VLAN 10 (remote CData)',
    tempC: 41,
    uptime: '42 hari 09 jam',
    activeOnu: 58,
    totalOnu: 60,
    worstRxDbm: -24.1,
    condition: 'normal',
  },
  {
    id: 'olt-hioso',
    name: 'OLT HiOSO EPON',
    vendor: 'HiOSO',
    tech: 'EPON',
    ponCount: 2,
    subnet: '192.168.0.0/24',
    interfaceName: 'ether13–14 (REMOTE OLT)',
    tempC: 46,
    uptime: '11 hari 06 jam',
    activeOnu: 29,
    totalOnu: 34,
    worstRxDbm: -28.4,
    condition: 'warning',
  },
  {
    id: 'olt-vsol',
    name: 'OLT VSOL EPON',
    vendor: 'VSOL',
    tech: 'EPON',
    ponCount: 4,
    subnet: '192.168.0.0/24',
    interfaceName: 'ether13–14 (REMOTE OLT)',
    tempC: 43,
    uptime: '35 hari 19 jam',
    activeOnu: 55,
    totalOnu: 56,
    worstRxDbm: -25.8,
    condition: 'normal',
  },
];

export const INITIAL_OLT_PORTS: OltPortItem[] = [
  { id: 'cd-1', oltId: 'olt-cdata', oltName: 'OLT C-Data GPON', portLabel: 'PON 1', tech: 'GPON', onuOnline: 30, onuTotal: 31, avgRxDbm: -19.8, worstRxDbm: -23.4, condition: 'normal', note: 'Stabil' },
  { id: 'cd-2', oltId: 'olt-cdata', oltName: 'OLT C-Data GPON', portLabel: 'PON 2', tech: 'GPON', onuOnline: 28, onuTotal: 29, avgRxDbm: -20.5, worstRxDbm: -24.1, condition: 'normal', note: 'Stabil' },
  { id: 'hi-1', oltId: 'olt-hioso', oltName: 'OLT HiOSO EPON', portLabel: 'PON 1', tech: 'EPON', onuOnline: 16, onuTotal: 17, avgRxDbm: -21.2, worstRxDbm: -24.9, condition: 'normal', note: 'Stabil' },
  { id: 'hi-2', oltId: 'olt-hioso', oltName: 'OLT HiOSO EPON', portLabel: 'PON 2', tech: 'EPON', onuOnline: 13, onuTotal: 17, avgRxDbm: -25.9, worstRxDbm: -28.4, condition: 'warning', note: '4 ONU offline · cek konektor splitter' },
  { id: 'vs-1', oltId: 'olt-vsol', oltName: 'OLT VSOL EPON', portLabel: 'PON 1', tech: 'EPON', onuOnline: 15, onuTotal: 15, avgRxDbm: -18.9, worstRxDbm: -21.7, condition: 'normal', note: 'Stabil' },
  { id: 'vs-2', oltId: 'olt-vsol', oltName: 'OLT VSOL EPON', portLabel: 'PON 2', tech: 'EPON', onuOnline: 14, onuTotal: 14, avgRxDbm: -20.1, worstRxDbm: -22.9, condition: 'normal', note: 'Stabil' },
  { id: 'vs-3', oltId: 'olt-vsol', oltName: 'OLT VSOL EPON', portLabel: 'PON 3', tech: 'EPON', onuOnline: 14, onuTotal: 15, avgRxDbm: -22.4, worstRxDbm: -25.8, condition: 'normal', note: '1 pelanggan mati lampu' },
  { id: 'vs-4', oltId: 'olt-vsol', oltName: 'OLT VSOL EPON', portLabel: 'PON 4', tech: 'EPON', onuOnline: 12, onuTotal: 12, avgRxDbm: -19.5, worstRxDbm: -23.1, condition: 'normal', note: 'Stabil' },
];

export const INITIAL_PPPOE_CLIENTS: PppoeClientPreview[] = [
  {
    id: 'p1',
    customerName: 'Budi Santoso',
    pppoeUser: 'budi.contoh@joyo',
    packageName: 'JOYO1',
    area: 'Buntar',
    ipAddress: '192.168.8.14',
    macAddress: 'AA:BB:CC:10:08:14',
    ontVendor: 'ZTE F609 v3',
    wifiSsid: 'Budi_Home',
    connectedDevices: 5,
    oltId: 'olt-cdata',
    oltName: 'OLT C-Data GPON',
    ponPort: 'PON 1',
    rxDbm: -19.4,
    txDbm: 2.1,
    status: 'online',
    durationLabel: '6h 14j',
    offlineMinutes: 0,
    signalHistory: [-19.6, -19.5, -19.3, -19.4, -19.5, -19.4],
    lastEvent: 'Koneksi stabil sejak 16 Des 2026',
  },
  {
    id: 'p2',
    customerName: 'Siti Rahmawati',
    pppoeUser: 'siti.contoh@joyo',
    packageName: 'MAX1',
    area: 'RW 06',
    ipAddress: '192.168.8.42',
    macAddress: 'AA:BB:CC:10:08:42',
    ontVendor: 'FiberHome HG6145D',
    wifiSsid: 'RahmaWiFi',
    connectedDevices: 8,
    oltId: 'olt-hioso',
    oltName: 'OLT HiOSO EPON',
    ponPort: 'PON 2',
    rxDbm: -27.8,
    txDbm: 1.4,
    status: 'online',
    durationLabel: '1h 09j',
    offlineMinutes: 0,
    signalHistory: [-24.9, -25.4, -26.2, -27.1, -27.5, -27.8],
    lastEvent: 'Redaman menurun perlahan sejak kemarin',
  },
  {
    id: 'p3',
    customerName: 'Hendra Wijaya',
    pppoeUser: 'hendra.contoh@joyo',
    packageName: 'JOYO2',
    area: 'Plalan',
    ipAddress: '—',
    macAddress: 'AA:BB:CC:10:09:11',
    ontVendor: 'Huawei HG8245H',
    wifiSsid: 'Hendra_Net',
    connectedDevices: 0,
    oltId: 'olt-hioso',
    oltName: 'OLT HiOSO EPON',
    ponPort: 'PON 2',
    rxDbm: null,
    txDbm: null,
    status: 'offline',
    durationLabel: 'Down 42 mnt',
    offlineMinutes: 42,
    signalHistory: [-23.8, -24.1, -25.2, -28.4, -30.0, -30.0],
    lastEvent: 'LOS terdeteksi · alert Telegram simulasi terkirim',
  },
  {
    id: 'p4',
    customerName: 'Rina Kusuma',
    pppoeUser: 'rina.contoh@joyo',
    packageName: 'MAX2',
    area: 'Lebanon',
    ipAddress: '192.168.9.75',
    macAddress: 'AA:BB:CC:10:09:75',
    ontVendor: 'ZTE F670L',
    wifiSsid: 'Rina_5G',
    connectedDevices: 11,
    oltId: 'olt-vsol',
    oltName: 'OLT VSOL EPON',
    ponPort: 'PON 1',
    rxDbm: -18.7,
    txDbm: 2.3,
    status: 'online',
    durationLabel: '14h 02j',
    offlineMinutes: 0,
    signalHistory: [-18.9, -18.8, -18.7, -18.8, -18.6, -18.7],
    lastEvent: 'Koneksi sangat baik',
  },
  {
    id: 'p5',
    customerName: 'Agus Pratama',
    pppoeUser: 'agus.contoh@joyo',
    packageName: 'JOYO1',
    area: 'Plalan',
    ipAddress: '—',
    macAddress: 'AA:BB:CC:10:10:03',
    ontVendor: 'ZTE F609 v2',
    wifiSsid: 'AgusNet',
    connectedDevices: 0,
    oltId: 'olt-hioso',
    oltName: 'OLT HiOSO EPON',
    ponPort: 'PON 2',
    rxDbm: null,
    txDbm: null,
    status: 'offline',
    durationLabel: 'Down 39 mnt',
    offlineMinutes: 39,
    signalHistory: [-24.5, -24.7, -25.1, -27.9, -30.0, -30.0],
    lastEvent: 'Turun berdekatan dengan ODP Plalan',
  },
  {
    id: 'p6',
    customerName: 'Dewi Lestari',
    pppoeUser: 'dewi.contoh@joyo',
    packageName: 'ISOLIR',
    area: 'Ledeng',
    ipAddress: '192.168.205.18',
    macAddress: 'AA:BB:CC:10:10:18',
    ontVendor: 'FiberHome AN5506',
    wifiSsid: 'Dewi_WiFi',
    connectedDevices: 2,
    oltId: 'olt-cdata',
    oltName: 'OLT C-Data GPON',
    ponPort: 'PON 2',
    rxDbm: -21.0,
    txDbm: 1.9,
    status: 'isolir',
    durationLabel: 'Isolir 3 hari',
    offlineMinutes: 0,
    signalHistory: [-21.1, -21.0, -21.2, -20.9, -21.0, -21.0],
    lastEvent: 'Dialihkan ke halaman isolir tagihan',
  },
  {
    id: 'p7',
    customerName: 'Yusuf Hidayat',
    pppoeUser: 'yusuf.contoh@joyo',
    packageName: 'MAX3',
    area: 'Kadokan',
    ipAddress: '192.168.10.22',
    macAddress: 'AA:BB:CC:10:10:22',
    ontVendor: 'ZTE F670L',
    wifiSsid: 'Yusuf_Home',
    connectedDevices: 7,
    oltId: 'olt-vsol',
    oltName: 'OLT VSOL EPON',
    ponPort: 'PON 2',
    rxDbm: -20.2,
    txDbm: 2.0,
    status: 'online',
    durationLabel: '9h 18j',
    offlineMinutes: 0,
    signalHistory: [-20.1, -20.3, -20.2, -20.1, -20.2, -20.2],
    lastEvent: 'Koneksi stabil',
  },
  {
    id: 'p8',
    customerName: 'Tari Nugroho',
    pppoeUser: 'tari.contoh@joyo',
    packageName: 'JOYO1',
    area: 'Plalan',
    ipAddress: '—',
    macAddress: 'AA:BB:CC:10:11:09',
    ontVendor: 'VSOL V2802',
    wifiSsid: 'Tari_Net',
    connectedDevices: 0,
    oltId: 'olt-hioso',
    oltName: 'OLT HiOSO EPON',
    ponPort: 'PON 2',
    rxDbm: null,
    txDbm: null,
    status: 'offline',
    durationLabel: 'Down 38 mnt',
    offlineMinutes: 38,
    signalHistory: [-24.0, -24.3, -24.9, -28.0, -30.0, -30.0],
    lastEvent: 'Turun bersamaan di jalur HiOSO PON 2',
  },
  {
    id: 'p9',
    customerName: 'Fajar Kurniawan',
    pppoeUser: 'fajar.contoh@joyo',
    packageName: 'MAX1',
    area: 'Buntar',
    ipAddress: '192.168.11.44',
    macAddress: 'AA:BB:CC:10:11:44',
    ontVendor: 'Huawei HG8145V5',
    wifiSsid: 'Fajar_Fiber',
    connectedDevices: 6,
    oltId: 'olt-vsol',
    oltName: 'OLT VSOL EPON',
    ponPort: 'PON 3',
    rxDbm: -25.8,
    txDbm: 1.7,
    status: 'online',
    durationLabel: '2h 21j',
    offlineMinutes: 0,
    signalHistory: [-25.1, -25.3, -25.5, -25.6, -25.7, -25.8],
    lastEvent: 'Mendekati batas redaman -26 dBm',
  },
  {
    id: 'p10',
    customerName: 'Lina Marlina',
    pppoeUser: 'lina.contoh@joyo',
    packageName: 'JOYO2',
    area: 'RW 06',
    ipAddress: '192.168.8.88',
    macAddress: 'AA:BB:CC:10:08:88',
    ontVendor: 'ZTE F609 v3',
    wifiSsid: 'LinaKost',
    connectedDevices: 9,
    oltId: 'olt-cdata',
    oltName: 'OLT C-Data GPON',
    ponPort: 'PON 1',
    rxDbm: -21.6,
    txDbm: 2.0,
    status: 'online',
    durationLabel: '11h 05j',
    offlineMinutes: 0,
    signalHistory: [-21.8, -21.7, -21.5, -21.6, -21.6, -21.6],
    lastEvent: 'Koneksi stabil',
  },
  {
    id: 'p11',
    customerName: 'Eko Saputra',
    pppoeUser: 'eko.contoh@joyo',
    packageName: 'JOYO1',
    area: 'Kadokan',
    ipAddress: '—',
    macAddress: 'AA:BB:CC:10:09:53',
    ontVendor: 'ZTE F609 v2',
    wifiSsid: 'Eko_WiFi',
    connectedDevices: 0,
    oltId: 'olt-vsol',
    oltName: 'OLT VSOL EPON',
    ponPort: 'PON 3',
    rxDbm: null,
    txDbm: null,
    status: 'offline',
    durationLabel: 'Down 2 mnt',
    offlineMinutes: 2,
    signalHistory: [-21.2, -21.3, -21.2, -21.3, -21.2, -21.2],
    lastEvent: 'Baru turun — belum melewati ambang 3 menit',
  },
  {
    id: 'p12',
    customerName: 'Nadia Putri',
    pppoeUser: 'nadia.contoh@joyo',
    packageName: 'MAX1',
    area: 'Plalan',
    ipAddress: '192.168.10.67',
    macAddress: 'AA:BB:CC:10:10:67',
    ontVendor: 'FiberHome HG6145D',
    wifiSsid: 'Nadia_Home',
    connectedDevices: 4,
    oltId: 'olt-hioso',
    oltName: 'OLT HiOSO EPON',
    ponPort: 'PON 1',
    rxDbm: -22.9,
    txDbm: 1.8,
    status: 'online',
    durationLabel: '4h 16j',
    offlineMinutes: 0,
    signalHistory: [-22.6, -22.8, -22.9, -22.7, -22.9, -22.9],
    lastEvent: 'Koneksi stabil',
  },
];

export const INITIAL_MODEM_AUDIT: ModemAuditItem[] = [
  {
    id: 'a1',
    timestamp: '22 Des 2026 · 14:05',
    actor: 'Admin (Pratinjau)',
    customerName: 'Siti Rahmawati',
    pppoeUser: 'siti.contoh@joyo',
    targetIp: '192.168.8.42:80',
    action: 'Cek Sinyal',
    via: 'Proxy WireGuard',
  },
  {
    id: 'a2',
    timestamp: '22 Des 2026 · 13:22',
    actor: 'Teknisi (Pratinjau)',
    customerName: 'Rina Kusuma',
    pppoeUser: 'rina.contoh@joyo',
    targetIp: '192.168.9.75:80',
    action: 'Buka Modem',
    via: 'Proxy WireGuard',
  },
  {
    id: 'a3',
    timestamp: '21 Des 2026 · 19:40',
    actor: 'Admin (Pratinjau)',
    customerName: 'Fajar Kurniawan',
    pppoeUser: 'fajar.contoh@joyo',
    targetIp: '192.168.11.44:80',
    action: 'Simulasi Reboot',
    via: 'Proxy WireGuard',
  },
];

export const DEFAULT_TELEGRAM_CONFIG: TelegramConfigState = {
  enabled: true,
  botMode: 'separate',
  offlineDelayMinutes: 3,
  massOutageThreshold: 5,
  massOutageWindowMinutes: 1,
  weakSignalDbm: -26,
  notifyOffline: true,
  notifyRecovery: true,
  notifyMassOutage: true,
  notifyWeakSignal: true,
  notifyDailyDigest: true,
  dailyDigestTime: '07:00',
  targetLabel: 'Grup Teknisi Joyonet',
};

export const INITIAL_TELEGRAM_MESSAGES: TelegramChatMessage[] = [
  {
    id: 'm1',
    from: 'bot',
    time: '07:00',
    title: 'Rekap Jaringan Harian',
    lines: [
      'PPPoE Online: 142 / 150 (94,7%)',
      'Offline > 3 mnt: 3 pelanggan',
      'Isolir: 2 pelanggan',
      'Perlu cek: HiOSO PON 2 (-28,4 dBm)',
    ],
  },
  {
    id: 'm2',
    from: 'bot',
    time: '13:45',
    title: 'Gangguan Massal Terdeteksi (Ringkasan)',
    lines: [
      'Jalur: OLT HiOSO EPON · PON 2 (Area Plalan)',
      'Terdampak: 3 pelanggan turun dalam 1 menit',
      'Daftar: Hendra Wijaya, Agus Pratama, Tari Nugroho',
      'Indikasi: Cek konektor splitter / kabel utama.',
    ],
  },
  {
    id: 'm3',
    from: 'bot',
    time: '13:58',
    title: 'Peringatan Redaman Lemah',
    lines: [
      'Pelanggan: Siti Rahmawati (siti.contoh@joyo)',
      'OLT: HiOSO EPON · PON 2',
      'Redaman Rx: -27,8 dBm (batas -26 dBm)',
    ],
  },
];
