import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  Banknote,
  Bell,
  BookOpen,
  Bot,
  Building2,
  Clock,
  DatabaseBackup,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  GitCompare,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  Receipt,
  Router,
  Search,
  SlidersHorizontal,
  Sun,
  Users,
  X,
} from 'lucide-react';
import AccountingAndReportsView from './components/AccountingAndReportsView.tsx';
import AiAndAdminView from './components/AiAndAdminView.tsx';
import AppearanceSettingsView from './components/AppearanceSettingsView.tsx';
import AuthScreen, { type UserSessionInfo } from './components/AuthScreen.tsx';
import CustomersAndInvoicesView from './components/CustomersAndInvoicesView.tsx';
import DashboardView from './components/DashboardView.tsx';
import InvoicesUploadView from './components/InvoicesUploadView.tsx';
import ManualPaymentsAndExpensesView from './components/ManualPaymentsAndExpensesView.tsx';
import NetworkMonitoringView from './components/NetworkMonitoringView.tsx';
import TransactionsHubView from './components/TransactionsHubView.tsx';
import TripayAndReconciliationView from './components/TripayAndReconciliationView.tsx';
import { AppearanceConfig, DEFAULT_APPEARANCE_CONFIG, apiFetch, formatRp, setSessionToken } from './lib/api.ts';
import {
  FONT_FAMILY_OPTIONS,
  buildCustomGradientCss,
  getContrastTextHex,
  isLightGradient,
  isLightHex,
  mergeAppearanceConfig,
  normalizeHex,
  resolveFontSizePx,
} from './lib/theme.ts';

type NavKey =
  | 'dashboard'
  | 'customers'
  | 'invoices'
  | 'transactions'
  | 'tripay'
  | 'reconciliation'
  | 'methods'
  | 'manual-payments'
  | 'expenses'
  | 'accounting'
  | 'reports'
  | 'ai'
  | 'users'
  | 'audit'
  | 'backups'
  | 'appearance'
  | 'network'
  | 'qa';

const SIDEBAR_THEME_CLASSES: Record<
  AppearanceConfig['sidebar_theme'],
  { aside: string; border: string; logoBox: string; title: string; subtitle: string; groupLabel: string; idle: string }
> = {
  slate: {
    aside: 'bg-slate-900 text-slate-200 border-slate-800',
    border: 'border-slate-800',
    logoBox: 'bg-white text-slate-900',
    title: 'text-white',
    subtitle: 'text-slate-400',
    groupLabel: 'text-slate-400',
    idle: 'text-slate-300 hover:bg-slate-800 hover:text-white',
  },
  navy: {
    aside: 'bg-indigo-950 text-indigo-100 border-indigo-900',
    border: 'border-indigo-900',
    logoBox: 'bg-white text-indigo-950',
    title: 'text-white',
    subtitle: 'text-indigo-300',
    groupLabel: 'text-indigo-300',
    idle: 'text-indigo-200 hover:bg-indigo-900/70 hover:text-white',
  },
  emerald: {
    aside: 'bg-emerald-950 text-emerald-100 border-emerald-900',
    border: 'border-emerald-900',
    logoBox: 'bg-white text-emerald-950',
    title: 'text-white',
    subtitle: 'text-emerald-300',
    groupLabel: 'text-emerald-300',
    idle: 'text-emerald-200 hover:bg-emerald-900/70 hover:text-white',
  },
  light: {
    aside: 'bg-white text-slate-800 border-slate-200',
    border: 'border-slate-200',
    logoBox: 'bg-slate-900 text-white',
    title: 'text-slate-900',
    subtitle: 'text-slate-500',
    groupLabel: 'text-slate-400',
    idle: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
  },
  custom: {
    aside: 'bg-slate-900 text-slate-200 border-slate-800',
    border: 'border-slate-800',
    logoBox: 'bg-white text-slate-900',
    title: 'text-white',
    subtitle: 'text-slate-400',
    groupLabel: 'text-slate-400',
    idle: 'text-slate-300 hover:bg-slate-800 hover:text-white',
  },
};

const ACCENT_ACTIVE_CLASSES: Record<AppearanceConfig['accent_color'], string> = {
  blue: 'bg-blue-600 text-white shadow-sm',
  emerald: 'bg-emerald-600 text-white shadow-sm',
  indigo: 'bg-indigo-600 text-white shadow-sm',
  teal: 'bg-teal-600 text-white shadow-sm',
  rose: 'bg-rose-600 text-white shadow-sm',
  custom: 'shadow-sm',
};

const HEADER_THEME_CLASSES: Record<
  AppearanceConfig['header_theme'],
  { bar: string; title: string; icon: string; searchInput: string; actionBtn: string; badge: string }
> = {
  sky: {
    bar: 'bg-sky-50/95 border-sky-200/80 text-slate-900',
    title: 'text-sky-950',
    icon: 'text-sky-700 hover:bg-sky-100',
    searchInput:
      'bg-white/90 text-slate-800 placeholder:text-slate-400 border-sky-200 focus:bg-white focus:ring-2 focus:ring-sky-500/40',
    actionBtn: 'text-sky-900 border-sky-200 bg-white/80 hover:bg-white',
    badge: 'bg-rose-500 text-white ring-2 ring-sky-50',
  },
  indigo: {
    bar: 'bg-indigo-50/95 border-indigo-200/80 text-indigo-950',
    title: 'text-indigo-950',
    icon: 'text-indigo-700 hover:bg-indigo-100',
    searchInput:
      'bg-white/90 text-slate-800 placeholder:text-slate-400 border-indigo-200 focus:bg-white focus:ring-2 focus:ring-indigo-500/40',
    actionBtn: 'text-indigo-900 border-indigo-200 bg-white/80 hover:bg-white',
    badge: 'bg-rose-500 text-white ring-2 ring-indigo-50',
  },
  emerald: {
    bar: 'bg-emerald-50/95 border-emerald-200/80 text-emerald-950',
    title: 'text-emerald-950',
    icon: 'text-emerald-700 hover:bg-emerald-100',
    searchInput:
      'bg-white/90 text-slate-800 placeholder:text-slate-400 border-emerald-200 focus:bg-white focus:ring-2 focus:ring-emerald-500/40',
    actionBtn: 'text-emerald-900 border-emerald-200 bg-white/80 hover:bg-white',
    badge: 'bg-rose-500 text-white ring-2 ring-emerald-50',
  },
  teal: {
    bar: 'bg-teal-50/95 border-teal-200/80 text-teal-950',
    title: 'text-teal-950',
    icon: 'text-teal-700 hover:bg-teal-100',
    searchInput:
      'bg-white/90 text-slate-800 placeholder:text-slate-400 border-teal-200 focus:bg-white focus:ring-2 focus:ring-teal-500/40',
    actionBtn: 'text-teal-900 border-teal-200 bg-white/80 hover:bg-white',
    badge: 'bg-rose-500 text-white ring-2 ring-teal-50',
  },
  amber: {
    bar: 'bg-amber-50/95 border-amber-200/80 text-amber-950',
    title: 'text-amber-950',
    icon: 'text-amber-800 hover:bg-amber-100',
    searchInput:
      'bg-white/90 text-slate-800 placeholder:text-slate-400 border-amber-200 focus:bg-white focus:ring-2 focus:ring-amber-500/40',
    actionBtn: 'text-amber-900 border-amber-200 bg-white/80 hover:bg-white',
    badge: 'bg-rose-500 text-white ring-2 ring-amber-50',
  },
  rose: {
    bar: 'bg-rose-50/95 border-rose-200/80 text-rose-950',
    title: 'text-rose-950',
    icon: 'text-rose-700 hover:bg-rose-100',
    searchInput:
      'bg-white/90 text-slate-800 placeholder:text-slate-400 border-rose-200 focus:bg-white focus:ring-2 focus:ring-rose-500/40',
    actionBtn: 'text-rose-900 border-rose-200 bg-white/80 hover:bg-white',
    badge: 'bg-rose-600 text-white ring-2 ring-rose-50',
  },
  slate: {
    bar: 'bg-slate-100 border-slate-200 text-slate-900',
    title: 'text-slate-900',
    icon: 'text-slate-700 hover:bg-slate-200/70',
    searchInput:
      'bg-white text-slate-800 placeholder:text-slate-400 border-slate-200 focus:bg-white focus:ring-2 focus:ring-slate-400/40',
    actionBtn: 'text-slate-700 border-slate-200 bg-white hover:bg-slate-50',
    badge: 'bg-rose-600 text-white ring-2 ring-slate-100',
  },
  white: {
    bar: 'bg-white border-slate-200 text-slate-900',
    title: 'text-slate-900',
    icon: 'text-slate-600 hover:bg-slate-100',
    searchInput:
      'bg-slate-50 text-slate-800 placeholder:text-slate-400 border-slate-200 focus:bg-white focus:ring-2 focus:ring-slate-900/20',
    actionBtn: 'text-slate-700 border-slate-200 bg-white hover:bg-slate-50',
    badge: 'bg-rose-600 text-white ring-2 ring-white',
  },
  custom: {
    bar: 'bg-slate-100 border-slate-200 text-slate-900',
    title: 'text-slate-900',
    icon: 'text-slate-700 hover:bg-black/5',
    searchInput:
      'bg-white/90 text-slate-800 placeholder:text-slate-400 border-slate-200 focus:bg-white focus:ring-2 focus:ring-slate-400/40',
    actionBtn: 'text-slate-700 border-slate-200 bg-white/85 hover:bg-white',
    badge: 'bg-rose-600 text-white ring-2 ring-white',
  },
};

interface NavContext {
  search?: string;
  subTab?: string;
  coaSubMode?: 'accounts' | 'opening' | 'methods';
  statusFilter?: string;
  sourceFilter?: string;
  balanceFilter?: string;
  reportType?: string;
  coaId?: string;
  period?: string;
  openModal?: boolean;
  nonce: number;
}

export default function App() {
  const [bootLoading, setBootLoading] = useState(true);
  const [initialized, setInitialized] = useState(false);
  const [user, setUser] = useState<UserSessionInfo | null>(null);
  const [activeNav, setActiveNav] = useState<NavKey>('dashboard');
  const [navContext, setNavContext] = useState<NavContext>({ nonce: 0 });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('perwira_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [appearance, setAppearance] = useState<AppearanceConfig>(DEFAULT_APPEARANCE_CONFIG);
  const [localColorModeOverride, setLocalColorModeOverride] = useState<'light' | 'dark' | null>(() => {
    try {
      const saved = localStorage.getItem('perwira_color_mode');
      return saved === 'dark' || saved === 'light' ? saved : null;
    } catch {
      return null;
    }
  });

  // Global search
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any>(null);

  // Self-service profile & password modal (available for all roles)
  const [showSelfPwModal, setShowSelfPwModal] = useState(false);
  const [selfProfileForm, setSelfProfileForm] = useState({
    full_name: '',
    email: '',
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [selfPwMsg, setSelfPwMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [savingSelfPw, setSavingSelfPw] = useState(false);

  // Real transaction alerts notification popover
  const [showNotif, setShowNotif] = useState(false);
  const [alerts, setAlerts] = useState<{ unmatched: number; pendingManual: number; items: any[] }>({
    unmatched: 0,
    pendingManual: 0,
    items: [],
  });

  // Idle auto-logout state
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [idleWarningSeconds, setIdleWarningSeconds] = useState<number | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const lastPingRef = useRef<number>(Date.now());
  const lastAlertsFetchRef = useRef<number>(0);
  const idleWarningOpenRef = useRef<boolean>(false);
  const idleLogoutInProgressRef = useRef<boolean>(false);

  useEffect(() => {
    Promise.allSettled([
      apiFetch<{ initialized: boolean }>('/api/auth/status'),
      apiFetch<AppearanceConfig>('/api/branding'),
      apiFetch<{ user: UserSessionInfo }>('/api/auth/me'),
    ])
      .then(([statusRes, brandRes, meRes]) => {
        if (statusRes.status === 'fulfilled') {
          setInitialized(Boolean(statusRes.value?.initialized));
        }
        if (brandRes.status === 'fulfilled' && brandRes.value) {
          setAppearance(mergeAppearanceConfig(brandRes.value));
          try {
            if (localStorage.getItem('perwira_sidebar_collapsed') === null && brandRes.value.sidebar_default_collapsed) {
              setSidebarCollapsed(true);
            }
          } catch {
            // ignore
          }
        }
        if (meRes.status === 'fulfilled' && meRes.value?.user) {
          setUser(meRes.value.user);
        }
      })
      .finally(() => setBootLoading(false));
  }, []);

  useEffect(() => {
    const appTitle = appearance.app_name || 'Joyonet Ledger';
    const companyTitle = appearance.company_name || 'Perwira Media ISP';
    document.title = `${appTitle} — ${companyTitle}`;
  }, [appearance.app_name, appearance.company_name]);

  const effectiveColorMode: 'light' | 'dark' =
    localColorModeOverride ?? (appearance.color_mode === 'dark' ? 'dark' : 'light');
  const isDarkMode = effectiveColorMode === 'dark';

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', isDarkMode);
  }, [isDarkMode]);

  useEffect(() => {
    const root = document.documentElement;
    const fontPx = resolveFontSizePx(appearance);
    root.style.fontSize = `${fontPx}px`;
    const fontOpt =
      FONT_FAMILY_OPTIONS.find((f) => f.value === (appearance.font_family || 'dm-sans')) ||
      FONT_FAMILY_OPTIONS[0];
    root.style.setProperty('--app-font-sans', fontOpt.css);
    root.style.setProperty('--app-font-display', fontOpt.displayCss);
    root.classList.remove('font-scale-compact', 'font-scale-large');
    return () => {
      root.style.fontSize = '';
      root.style.removeProperty('--app-font-sans');
      root.style.removeProperty('--app-font-display');
      root.classList.remove('font-scale-compact', 'font-scale-large');
    };
  }, [appearance.font_scale, appearance.font_size_px, appearance.font_family]);

  const toggleColorMode = () => {
    const nextMode: 'light' | 'dark' = isDarkMode ? 'light' : 'dark';
    setLocalColorModeOverride(nextMode);
    try {
      localStorage.setItem('perwira_color_mode', nextMode);
    } catch {
      // ignore storage errors
    }
    if (user && (user.role === 'SUPERADMIN' || user.permissions?.manage_appearance)) {
      const nextCfg: AppearanceConfig = { ...appearance, color_mode: nextMode };
      setAppearance(nextCfg);
      apiFetch('/api/branding', {
        method: 'POST',
        body: JSON.stringify(nextCfg),
      }).catch(() => {});
    }
  };

  const navigateTo = (tab: NavKey | string, ctx?: Omit<NavContext, 'nonce'>) => {
    if (tab === 'methods') {
      setActiveNav('accounting');
      setNavContext({ ...(ctx || {}), subTab: 'coa', coaSubMode: 'methods', nonce: Date.now() });
      return;
    }
    setActiveNav(tab as NavKey);
    setNavContext({ ...(ctx || {}), nonce: Date.now() });
  };

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('perwira_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  };

  const loadNotifications = async (force = true) => {
    if (!user) return;
    const now = Date.now();
    if (!force && now - lastAlertsFetchRef.current < 60_000) return;
    lastAlertsFetchRef.current = now;
    try {
      const [reconRes, mpRes] = await Promise.all([
        apiFetch('/api/reconciliation/queue'),
        apiFetch('/api/manual-payments'),
      ]);
      const unmatchedItems = (reconRes.transactions || []).filter(
        (t: any) =>
          t.status === 'PAID' &&
          (!t.journal_id || ['UNDERPAID', 'OVERPAID', 'DUPLICATE'].includes(t.reconciliation_status)),
      );
      const pendingManual = (mpRes || []).filter((m: any) => m.verification_status === 'MENUNGGU_VERIFIKASI');
      setAlerts({
        unmatched: unmatchedItems.length,
        pendingManual: pendingManual.length,
        items: [
          ...unmatchedItems.slice(0, 5).map((u: any) => ({
            title: `Tripay ${u.reference} (${u.reconciliation_status})`,
            detail: `${u.customer_name || '-'} · ${formatRp(u.amount)}`,
            nav: 'reconciliation' as NavKey,
            ctx: { search: u.reference },
          })),
          ...pendingManual.slice(0, 5).map((m: any) => ({
            title: `Manual ${m.payment_number} menunggu verifikasi`,
            detail: `${m.customer_name} · ${formatRp(m.amount)}`,
            nav: 'manual-payments' as NavKey,
            ctx: { search: m.payment_number },
          })),
        ],
      });
    } catch {
      // ignore if role lacks access
    }
  };

  useEffect(() => {
    if (user) {
      if (user.role === 'KASIR') {
        setActiveNav('manual-payments');
      } else {
        setActiveNav((curr) => (curr ? curr : 'dashboard'));
      }
      loadNotifications(true);
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    loadNotifications(false);
  }, [activeNav]);

  useEffect(() => {
    const onRefreshAlerts = () => loadNotifications();
    const onSessionExpired = (ev: Event) => {
      const detail = (ev as CustomEvent<{ message?: string; code?: string }>).detail;
      setSessionToken('');
      setUser(null);
      setIdleWarningSeconds(null);
      idleWarningOpenRef.current = false;
      setSessionNotice(
        detail?.message || 'Sesi Anda telah berakhir. Silakan masuk kembali untuk melanjutkan.',
      );
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowNotif(false);
        setSearchResults(null);
        setMobileMenuOpen(false);
        setMobileSearchOpen(false);
        setShowSelfPwModal(false);
      }
    };
    const onAppearanceUpdated = async (ev: Event) => {
      const detail = (ev as CustomEvent<AppearanceConfig | undefined>).detail;
      const cfg =
        detail && typeof detail === 'object'
          ? detail
          : await apiFetch<AppearanceConfig>('/api/branding').catch(() => null);
      if (!cfg) return;
      setLocalColorModeOverride(null);
      try {
        localStorage.removeItem('perwira_color_mode');
      } catch {
        // ignore
      }
      setAppearance(mergeAppearanceConfig(cfg));
    };
    window.addEventListener('perwira:refresh-alerts', onRefreshAlerts);
    window.addEventListener('perwira:session-expired', onSessionExpired);
    window.addEventListener('perwira:appearance-updated', onAppearanceUpdated);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('perwira:refresh-alerts', onRefreshAlerts);
      window.removeEventListener('perwira:session-expired', onSessionExpired);
      window.removeEventListener('perwira:appearance-updated', onAppearanceUpdated);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [user]);

  const idleTimeoutMinutes = Number(appearance.feature_prefs?.auto_logout_minutes ?? 30);

  const performIdleLogout = async (minutes: number) => {
    if (idleLogoutInProgressRef.current) return;
    idleLogoutInProgressRef.current = true;
    try {
      await apiFetch('/api/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ reason: 'idle' }),
      });
    } catch {
      // ignore if already expired on server
    } finally {
      setSessionToken('');
      setUser(null);
      setIdleWarningSeconds(null);
      idleWarningOpenRef.current = false;
      setSessionNotice(`Sesi berakhir otomatis karena tidak ada aktivitas selama ${minutes} menit.`);
      idleLogoutInProgressRef.current = false;
    }
  };

  const handleStaySignedIn = () => {
    lastActivityRef.current = Date.now();
    lastPingRef.current = Date.now();
    idleWarningOpenRef.current = false;
    setIdleWarningSeconds(null);
    apiFetch('/api/auth/ping', { method: 'POST' }).catch(() => {});
  };

  useEffect(() => {
    if (!user || !Number.isFinite(idleTimeoutMinutes) || idleTimeoutMinutes <= 0) {
      idleWarningOpenRef.current = false;
      setIdleWarningSeconds(null);
      return;
    }

    lastActivityRef.current = Date.now();
    lastPingRef.current = Date.now();
    idleWarningOpenRef.current = false;
    setIdleWarningSeconds(null);

    const idleMs = idleTimeoutMinutes * 60 * 1000;
    const warnThresholdMs = Math.min(60_000, Math.max(15_000, Math.floor(idleMs / 3)));

    const markActivity = () => {
      if (idleWarningOpenRef.current) return;
      const now = Date.now();
      if (now - lastActivityRef.current >= 1000) {
        lastActivityRef.current = now;
      }
    };

    const evaluateIdle = () => {
      const now = Date.now();
      const elapsed = now - lastActivityRef.current;
      const remaining = idleMs - elapsed;
      if (remaining <= 0) {
        performIdleLogout(idleTimeoutMinutes);
        return;
      }
      if (remaining <= warnThresholdMs) {
        idleWarningOpenRef.current = true;
        setIdleWarningSeconds(Math.max(1, Math.ceil(remaining / 1000)));
      } else {
        if (idleWarningOpenRef.current) {
          idleWarningOpenRef.current = false;
          setIdleWarningSeconds(null);
        }
        if (elapsed < 45_000 && now - lastPingRef.current >= 60_000) {
          lastPingRef.current = now;
          apiFetch('/api/auth/ping', { method: 'POST' }).catch(() => {});
        }
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        evaluateIdle();
      }
    };

    const events: Array<keyof WindowEventMap> = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'click'];
    for (const evt of events) {
      window.addEventListener(evt, markActivity, { passive: true });
    }
    document.addEventListener('visibilitychange', onVisibility);
    const timer = window.setInterval(evaluateIdle, 1000);

    return () => {
      for (const evt of events) {
        window.removeEventListener(evt, markActivity);
      }
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
    };
  }, [user?.id, idleTimeoutMinutes]);

  useEffect(() => {
    if (!user || searchQuery.trim().length < 2) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch(`/api/search?q=${encodeURIComponent(searchQuery.trim())}`);
        setSearchResults(res);
      } catch {
        setSearchResults(null);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery, user]);

  const openSelfProfileModal = () => {
    if (!user) return;
    setSelfPwMsg(null);
    setSelfProfileForm({
      full_name: user.full_name || '',
      email: user.email || '',
      currentPassword: '',
      newPassword: '',
      confirmPassword: '',
    });
    setShowSelfPwModal(true);
  };

  const handleSelfProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSelfPwMsg(null);
    const cleanName = selfProfileForm.full_name.trim();
    const cleanEmail = selfProfileForm.email.trim();
    if (cleanName.length < 2) {
      setSelfPwMsg({ type: 'err', text: 'Nama lengkap minimal 2 karakter.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setSelfPwMsg({ type: 'err', text: 'Format email tidak valid.' });
      return;
    }

    const wantsPasswordChange =
      Boolean(selfProfileForm.newPassword) ||
      Boolean(selfProfileForm.confirmPassword) ||
      Boolean(selfProfileForm.currentPassword);

    if (wantsPasswordChange) {
      if (!selfProfileForm.currentPassword) {
        setSelfPwMsg({ type: 'err', text: 'Masukkan kata sandi saat ini untuk mengganti kata sandi.' });
        return;
      }
      if (selfProfileForm.newPassword.length < 8) {
        setSelfPwMsg({ type: 'err', text: 'Kata sandi baru minimal 8 karakter.' });
        return;
      }
      if (selfProfileForm.newPassword !== selfProfileForm.confirmPassword) {
        setSelfPwMsg({ type: 'err', text: 'Konfirmasi kata sandi baru tidak cocok.' });
        return;
      }
    }

    setSavingSelfPw(true);
    try {
      const res = await apiFetch<{ message?: string; user?: UserSessionInfo }>('/api/auth/profile', {
        method: 'POST',
        body: JSON.stringify({
          full_name: cleanName,
          email: cleanEmail,
          currentPassword: wantsPasswordChange ? selfProfileForm.currentPassword : '',
          newPassword: wantsPasswordChange ? selfProfileForm.newPassword : '',
        }),
      });
      if (res.user) {
        setUser(res.user);
      }
      setSelfPwMsg({ type: 'ok', text: res.message || 'Profil berhasil diperbarui.' });
      setSelfProfileForm((prev) => ({
        ...prev,
        full_name: res.user?.full_name || cleanName,
        email: res.user?.email || cleanEmail,
        currentPassword: '',
        newPassword: '',
        confirmPassword: '',
      }));
    } catch (err: any) {
      setSelfPwMsg({ type: 'err', text: err.message || 'Gagal memperbarui profil.' });
    } finally {
      setSavingSelfPw(false);
    }
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST', body: JSON.stringify({ reason: 'manual' }) });
    } catch {
      // ignore
    }
    setSessionToken('');
    setUser(null);
    setIdleWarningSeconds(null);
    idleWarningOpenRef.current = false;
    setSessionNotice(null);
  };

  if (bootLoading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
        Memuat {appearance.app_name || 'Joyonet Ledger'}...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        initialized={initialized}
        branding={appearance}
        sessionNotice={sessionNotice}
        onAuthenticated={(u) => {
          setInitialized(true);
          setSessionNotice(null);
          setUser(u);
          setActiveNav(u.role === 'KASIR' ? 'manual-payments' : 'dashboard');
        }}
      />
    );
  }

  const perms = user.permissions || {};
  const isSuper = user.role === 'SUPERADMIN';
  const themeStyle = SIDEBAR_THEME_CLASSES[appearance.sidebar_theme] || SIDEBAR_THEME_CLASSES.slate;
  const activeItemClass = ACCENT_ACTIVE_CLASSES[appearance.accent_color] || ACCENT_ACTIVE_CLASSES.blue;
  const headerStyle = HEADER_THEME_CLASSES[appearance.header_theme] || HEADER_THEME_CLASSES.sky;

  const navVis = appearance.nav_visibility || {};
  const navLbl = appearance.nav_labels || {};
  const isNavVisible = (key: NavKey, permOk: boolean) => {
    if (!permOk) return false;
    if (key === 'dashboard' || key === 'users' || key === 'appearance') return true;
    return navVis[key] !== false;
  };
  const labelFor = (key: NavKey, fallback: string) => (navLbl[key] && navLbl[key].trim() ? navLbl[key].trim() : fallback);

  const isKasir = user.role === 'KASIR';
  const canViewTransactions = !isKasir;
  const canManageUsers = isSuper || Boolean(perms.manage_users);
  const canViewAudit = isSuper || Boolean(perms.view_audit_logs);
  const adminLandingKey: NavKey = canManageUsers ? 'users' : canViewAudit ? 'audit' : 'qa';
  const showAdminNav = canManageUsers || canViewAudit || isSuper;

  const isNavActive = (itemKey: NavKey) => {
    if (activeNav === itemKey) return true;
    if (!isKasir && itemKey === 'transactions') {
      return activeNav === 'manual-payments' || activeNav === 'reconciliation' || activeNav === 'tripay';
    }
    if (itemKey === 'users' || itemKey === 'audit' || itemKey === 'qa') {
      return activeNav === 'users' || activeNav === 'audit' || activeNav === 'qa';
    }
    return false;
  };

  const navGroups: Array<{
    label: string;
    items: Array<{ key: NavKey; label: string; icon: any; visible: boolean }>;
  }> = [
    {
      label: 'Utama',
      items: [
        { key: 'dashboard', label: labelFor('dashboard', 'Dashboard'), icon: LayoutDashboard, visible: isNavVisible('dashboard', isSuper || Boolean(perms.view_dashboard)) },
        { key: 'customers', label: labelFor('customers', 'Pelanggan'), icon: Users, visible: isNavVisible('customers', !isKasir) },
        { key: 'invoices', label: labelFor('invoices', 'Tagihan'), icon: FileText, visible: isNavVisible('invoices', !isKasir) },
        ...(isKasir
          ? [{ key: 'manual-payments' as NavKey, label: labelFor('manual-payments', 'Pembayaran Manual'), icon: Banknote, visible: true }]
          : [
              { key: 'transactions' as NavKey, label: labelFor('transactions', 'Transaksi'), icon: ArrowLeftRight, visible: isNavVisible('transactions', canViewTransactions) },
              { key: 'network' as NavKey, label: labelFor('network', 'Jaringan'), icon: Router, visible: isNavVisible('network', !isKasir) },
            ]),
      ],
    },
    {
      label: 'Keuangan',
      items: [
        { key: 'expenses', label: labelFor('expenses', 'Kas, Biaya & Aset'), icon: Receipt, visible: isNavVisible('expenses', isSuper || Boolean(perms.manage_expenses)) },
        { key: 'accounting', label: labelFor('accounting', 'Akuntansi'), icon: BookOpen, visible: isNavVisible('accounting', !isKasir) },
        { key: 'reports', label: labelFor('reports', 'Laporan'), icon: FileSpreadsheet, visible: isNavVisible('reports', isSuper || Boolean(perms.view_reports)) },
      ],
    },
    {
      label: 'Sistem',
      items: [
        { key: 'ai', label: labelFor('ai', 'Analisis AI'), icon: Bot, visible: isNavVisible('ai', isSuper || Boolean(perms.view_ai)) },
        { key: adminLandingKey, label: labelFor('users', 'Pengguna & Audit'), icon: Users, visible: showAdminNav },
        {
          key: 'backups',
          label: labelFor('backups', 'Backup & Otomatisasi'),
          icon: DatabaseBackup,
          visible: isNavVisible('backups', isSuper || Boolean(perms.manage_backups)),
        },
        {
          key: 'appearance',
          label: 'Tampilan & Menu',
          icon: SlidersHorizontal,
          visible: isSuper || Boolean(perms.manage_appearance),
        },
      ],
    },
  ];

  const totalAlerts = alerts.unmatched + alerts.pendingManual;

  const navLabelMap: Record<NavKey, string> = {
    dashboard: labelFor('dashboard', 'Dashboard'),
    customers: labelFor('customers', 'Pelanggan'),
    invoices: labelFor('invoices', 'Tagihan'),
    transactions: labelFor('transactions', 'Transaksi'),
    tripay: labelFor('tripay', 'Integrasi Tripay'),
    reconciliation: labelFor('reconciliation', 'Rekonsiliasi Tripay'),
    methods: 'Metode Pembayaran',
    'manual-payments': labelFor('manual-payments', isKasir ? 'Pembayaran Manual' : 'Verifikasi Manual'),
    expenses: labelFor('expenses', 'Kas, Biaya & Aset'),
    accounting: labelFor('accounting', 'Akuntansi'),
    reports: labelFor('reports', 'Laporan'),
    ai: labelFor('ai', 'Analisis AI'),
    users: labelFor('users', 'Pengguna & Hak Akses'),
    audit: labelFor('audit', 'Audit Log'),
    backups: labelFor('backups', 'Backup & Otomatisasi'),
    appearance: 'Tampilan & Menu',
    network: labelFor('network', 'Jaringan & Monitoring'),
    qa: labelFor('qa', 'Pengujian Sistem'),
  };

  const showTransactionTabs =
    !isKasir &&
    (activeNav === 'transactions' ||
      activeNav === 'manual-payments' ||
      activeNav === 'reconciliation' ||
      activeNav === 'tripay');

  const showAdminTabs =
    (activeNav === 'users' || activeNav === 'audit' || activeNav === 'qa') &&
    [canManageUsers, canViewAudit, isSuper].filter(Boolean).length > 1;

  const mainBgClass =
    appearance.main_bg_theme === 'white'
      ? 'bg-white'
      : appearance.main_bg_theme === 'warm'
      ? 'bg-[#f6f4ef]'
      : appearance.main_bg_theme === 'cool'
      ? 'bg-[#eef3f8]'
      : 'bg-[#f2f4f7]';
  const radiusClass =
    appearance.card_radius === 'sharp'
      ? 'card-radius-sharp'
      : appearance.card_radius === 'medium'
      ? 'card-radius-medium'
      : '';
  const shadowClass = appearance.card_shadow === 'soft' ? 'card-shadow-soft' : '';

  const customColors = appearance.custom_colors || DEFAULT_APPEARANCE_CONFIG.custom_colors!;
  const customGradient = appearance.custom_gradient || DEFAULT_APPEARANCE_CONFIG.custom_gradient!;
  const customGradientCss = customGradient.enabled ? buildCustomGradientCss(customGradient) : '';

  const useCustomCardsGrad = !isDarkMode && customGradient.enabled && Boolean(customGradient.targets?.cards);
  const useCustomCardsSolid = !isDarkMode && !useCustomCardsGrad && appearance.card_surface_style === 'custom';
  const cardSurfaceClass = useCustomCardsGrad
    ? 'card-style-custom-gradient'
    : useCustomCardsSolid
    ? 'card-style-custom'
    : appearance.card_surface_style === 'gradient'
    ? 'card-style-gradient'
    : appearance.card_surface_style === 'standard'
    ? 'card-style-standard'
    : 'card-style-soft';

  const useCustomMainBgGrad = !isDarkMode && customGradient.enabled && Boolean(customGradient.targets?.main_bg);
  const useCustomMainBgSolid = !isDarkMode && !useCustomMainBgGrad && appearance.main_bg_theme === 'custom';

  const useCustomSidebarGrad = !isDarkMode && customGradient.enabled && Boolean(customGradient.targets?.sidebar);
  const useCustomSidebarSolid = !isDarkMode && !useCustomSidebarGrad && appearance.sidebar_theme === 'custom';
  const customSidebarActive = useCustomSidebarGrad || useCustomSidebarSolid;
  const sidebarBgHex = normalizeHex(customColors.sidebar_bg, '#0f172a');
  const sidebarIsLight = useCustomSidebarGrad ? isLightGradient(customGradient) : isLightHex(sidebarBgHex);
  const customSidebarStyle: Record<string, string> | undefined = customSidebarActive
    ? {
        ...(useCustomSidebarGrad ? { backgroundImage: customGradientCss } : { backgroundColor: sidebarBgHex }),
        color: sidebarIsLight ? '#0f172a' : '#f8fafc',
        borderColor: sidebarIsLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.12)',
        '--sidebar-fg': sidebarIsLight ? '#0f172a' : '#ffffff',
        '--sidebar-muted': sidebarIsLight ? '#475569' : '#cbd5e1',
        '--sidebar-hover-bg': sidebarIsLight ? 'rgba(15, 23, 42, 0.06)' : 'rgba(255, 255, 255, 0.10)',
      }
    : undefined;

  const useCustomHeaderGrad = !isDarkMode && customGradient.enabled && Boolean(customGradient.targets?.header);
  const useCustomHeaderSolid = !isDarkMode && !useCustomHeaderGrad && appearance.header_theme === 'custom';
  const customHeaderActive = useCustomHeaderGrad || useCustomHeaderSolid;
  const headerBgHex = normalizeHex(customColors.header_bg, '#f0f9ff');
  const headerIsLight = useCustomHeaderGrad ? isLightGradient(customGradient) : isLightHex(headerBgHex);
  const customHeaderStyle: Record<string, string> | undefined = customHeaderActive
    ? {
        ...(useCustomHeaderGrad ? { backgroundImage: customGradientCss } : { backgroundColor: headerBgHex }),
        color: headerIsLight ? '#0f172a' : '#f8fafc',
        borderColor: headerIsLight ? 'rgba(15, 23, 42, 0.12)' : 'rgba(255, 255, 255, 0.16)',
      }
    : undefined;

  const accentHex = normalizeHex(customColors.accent_color, '#2563eb');
  const useCustomAccent = appearance.accent_color === 'custom';
  const customActiveNavStyle = useCustomAccent
    ? { backgroundColor: accentHex, color: getContrastTextHex(accentHex) }
    : undefined;

  const borderStyle = appearance.card_border_style || 'solid';
  const borderWidthCss =
    borderStyle === 'none'
      ? '0px'
      : appearance.card_border_width === 'thick'
      ? '2px'
      : appearance.card_border_width === 'medium'
      ? '1.5px'
      : '1px';
  const rawBorderColor = appearance.card_border_color || 'auto';
  const hasCustomBorderColor = !isDarkMode && borderStyle !== 'none' && rawBorderColor !== 'auto';
  const resolvedBorderColor = hasCustomBorderColor ? normalizeHex(rawBorderColor, '#e2e8f0') : '#e2e8f0';
  const borderClass = `${borderStyle === 'none' ? 'card-border-none' : ''} ${
    hasCustomBorderColor ? 'has-custom-card-border' : ''
  }`.trim();

  const shellStyle: Record<string, string> = {
    '--app-card-bg': normalizeHex(customColors.card_bg, '#ffffff'),
    '--app-card-gradient': customGradientCss || 'linear-gradient(155deg, #ffffff 0%, #f8fafc 100%)',
    '--app-card-border-style': borderStyle,
    '--app-card-border-width': borderWidthCss,
    '--app-card-border-color': resolvedBorderColor,
    '--app-table-row-odd': normalizeHex(appearance.table_row_odd_bg, '#ffffff'),
    '--app-table-row-even': normalizeHex(appearance.table_row_even_bg, '#f3f4f6'),
    '--app-table-divider': normalizeHex(appearance.table_divider_color, '#e5e7eb'),
    '--app-accent': accentHex,
    '--app-accent-fg': getContrastTextHex(accentHex),
    ...(useCustomMainBgGrad
      ? { backgroundImage: customGradientCss }
      : useCustomMainBgSolid
      ? { backgroundColor: normalizeHex(customColors.main_bg, '#f2f4f7') }
      : {}),
  };

  return (
    <div
      style={shellStyle}
      className={`min-h-screen flex app-shell-bg ${mainBgClass} ${radiusClass} ${shadowClass} ${cardSurfaceClass} ${borderClass} ${
        appearance.table_zebra === false ? 'no-zebra' : ''
      }`}
    >
      {/* Sidebar Desktop */}
      <aside
        style={customSidebarStyle}
        className={`hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 border-r transition-all duration-200 z-20 ${
          customSidebarActive ? '' : themeStyle.aside
        } ${sidebarCollapsed ? 'lg:w-0 lg:overflow-hidden lg:border-r-0 lg:pointer-events-none' : 'lg:w-64'}`}
      >
        <div
          style={customSidebarActive ? { borderColor: customSidebarStyle?.borderColor } : undefined}
          className={`h-16 px-4 flex items-center justify-between gap-2 border-b ${
            customSidebarActive ? '' : themeStyle.border
          } shrink-0`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {appearance.company_logo_data_url ? (
              <img
                src={appearance.company_logo_data_url}
                alt={appearance.company_name}
                className="w-8 h-8 rounded-lg object-contain bg-white p-0.5 shrink-0 border border-slate-200/40"
              />
            ) : (
              <div
                style={
                  customSidebarActive
                    ? {
                        backgroundColor: sidebarIsLight ? '#0f172a' : '#ffffff',
                        color: sidebarIsLight ? '#ffffff' : '#0f172a',
                      }
                    : undefined
                }
                className={`w-8 h-8 rounded-lg ${customSidebarActive ? '' : themeStyle.logoBox} flex items-center justify-center shrink-0`}
              >
                <Building2 className="w-4 h-4" />
              </div>
            )}
            <div className="min-w-0">
              <div
                style={customSidebarActive ? { color: sidebarIsLight ? '#0f172a' : '#ffffff' } : undefined}
                className={`text-sm font-semibold ${customSidebarActive ? '' : themeStyle.title} truncate`}
              >
                {appearance.app_name}
              </div>
              <div
                style={customSidebarActive ? { color: sidebarIsLight ? '#475569' : '#cbd5e1' } : undefined}
                className={`text-[11px] ${customSidebarActive ? '' : themeStyle.subtitle} truncate`}
              >
                {appearance.company_name}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={toggleSidebarCollapsed}
            title="Sembunyikan Sidebar"
            className={`p-1.5 rounded-lg ${customSidebarActive ? 'custom-sidebar-idle' : themeStyle.idle} shrink-0`}
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {navGroups.map((group) => {
            const visibleItems = group.items.filter((i) => i.visible);
            if (visibleItems.length === 0) return null;
            return (
              <div key={group.label}>
                <div
                  style={customSidebarActive ? { color: sidebarIsLight ? '#64748b' : '#cbd5e1' } : undefined}
                  className={`px-3 mb-1.5 text-[11px] font-medium ${customSidebarActive ? '' : themeStyle.groupLabel}`}
                >
                  {group.label}
                </div>
                <div className="space-y-0.5">
                  {visibleItems.map((item) => {
                    const Icon = item.icon;
                    const active = isNavActive(item.key);
                    const badgeCount =
                      !isKasir && item.key === 'transactions'
                        ? totalAlerts
                        : isKasir && item.key === 'manual-payments'
                        ? alerts.pendingManual
                        : 0;
                    return (
                      <button
                        key={item.key}
                        onClick={() => navigateTo(item.key)}
                        style={active ? customActiveNavStyle : undefined}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors text-left ${
                          active
                            ? activeItemClass
                            : customSidebarActive
                            ? 'custom-sidebar-idle'
                            : themeStyle.idle
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate flex-1">{item.label}</span>
                        {badgeCount > 0 && (
                          <span
                            className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded-full shrink-0 ${
                              active ? 'bg-white/25 text-white' : 'bg-amber-500 text-white'
                            }`}
                          >
                            {badgeCount > 99 ? '99+' : badgeCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <div
          style={customSidebarActive ? { borderColor: customSidebarStyle?.borderColor } : undefined}
          className={`p-3.5 border-t ${customSidebarActive ? '' : themeStyle.border} text-xs flex items-center justify-between gap-2`}
        >
          <div className="min-w-0">
            <div
              style={customSidebarActive ? { color: sidebarIsLight ? '#0f172a' : '#ffffff' } : undefined}
              className={`font-medium ${customSidebarActive ? '' : themeStyle.title} truncate`}
            >
              {user.full_name}
            </div>
            <div
              style={customSidebarActive ? { color: sidebarIsLight ? '#475569' : '#cbd5e1' } : undefined}
              className={`${customSidebarActive ? '' : themeStyle.subtitle} mt-0.5 truncate`}
            >
              {user.role.replace('_', ' ')} · @{user.username}
            </div>
          </div>
          <button
            type="button"
            onClick={openSelfProfileModal}
            title="Edit Profil & Kata Sandi"
            className={`p-1.5 rounded-lg shrink-0 ${customSidebarActive ? 'custom-sidebar-idle' : themeStyle.idle}`}
          >
            <KeyRound className="w-3.5 h-3.5" />
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/50" onClick={() => setMobileMenuOpen(false)} />
          <aside
            style={customSidebarStyle}
            className={`relative w-64 flex flex-col h-full z-10 border-r ${customSidebarActive ? '' : themeStyle.aside}`}
          >
            <div
              style={customSidebarActive ? { borderColor: customSidebarStyle?.borderColor } : undefined}
              className={`h-14 px-4 flex items-center justify-between border-b ${customSidebarActive ? '' : themeStyle.border}`}
            >
              <span
                style={customSidebarActive ? { color: sidebarIsLight ? '#0f172a' : '#ffffff' } : undefined}
                className={`text-sm font-semibold ${customSidebarActive ? '' : themeStyle.title}`}
              >
                {appearance.app_name}
              </span>
              <button
                onClick={() => setMobileMenuOpen(false)}
                style={customSidebarActive ? { color: sidebarIsLight ? '#475569' : '#cbd5e1' } : undefined}
                className={customSidebarActive ? '' : themeStyle.subtitle}
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-4">
              {navGroups.map((group) => {
                const visibleItems = group.items.filter((i) => i.visible);
                if (visibleItems.length === 0) return null;
                return (
                  <div key={group.label}>
                    <div
                      style={customSidebarActive ? { color: sidebarIsLight ? '#64748b' : '#cbd5e1' } : undefined}
                      className={`px-3 mb-1 text-[11px] ${customSidebarActive ? '' : themeStyle.groupLabel}`}
                    >
                      {group.label}
                    </div>
                    {visibleItems.map((item) => {
                      const Icon = item.icon;
                      const active = isNavActive(item.key);
                      const badgeCount =
                        !isKasir && item.key === 'transactions'
                          ? totalAlerts
                          : isKasir && item.key === 'manual-payments'
                          ? alerts.pendingManual
                          : 0;
                      return (
                        <button
                          key={item.key}
                          onClick={() => {
                            navigateTo(item.key);
                            setMobileMenuOpen(false);
                          }}
                          style={active ? customActiveNavStyle : undefined}
                          className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-left ${
                            active
                              ? activeItemClass
                              : customSidebarActive
                              ? 'custom-sidebar-idle'
                              : themeStyle.idle
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          <span className="truncate flex-1">{item.label}</span>
                          {badgeCount > 0 && (
                            <span
                              className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded-full shrink-0 ${
                                active ? 'bg-white/25 text-white' : 'bg-amber-500 text-white'
                              }`}
                            >
                              {badgeCount > 99 ? '99+' : badgeCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </nav>
            <div
              style={customSidebarActive ? { borderColor: customSidebarStyle?.borderColor } : undefined}
              className={`p-3.5 border-t ${customSidebarActive ? '' : themeStyle.border} text-xs flex items-center justify-between gap-2`}
            >
              <div className="min-w-0">
                <div
                  style={customSidebarActive ? { color: sidebarIsLight ? '#0f172a' : '#ffffff' } : undefined}
                  className={`font-medium ${customSidebarActive ? '' : themeStyle.title} truncate`}
                >
                  {user.full_name}
                </div>
                <div
                  style={customSidebarActive ? { color: sidebarIsLight ? '#475569' : '#cbd5e1' } : undefined}
                  className={`${customSidebarActive ? '' : themeStyle.subtitle} truncate`}
                >
                  {user.role.replace('_', ' ')}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  openSelfProfileModal();
                }}
                className={`px-2 py-1 rounded-md text-[11px] inline-flex items-center gap-1 ${
                  customSidebarActive ? 'custom-sidebar-idle' : themeStyle.idle
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                Profil
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className={`flex-1 flex flex-col min-w-0 transition-all duration-200 ${sidebarCollapsed ? 'lg:pl-0' : 'lg:pl-64'}`}>
        {/* Top Bar */}
        <header
          style={customHeaderStyle}
          className={`h-16 border-b px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30 ${
            customHeaderActive ? '' : headerStyle.bar
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              style={customHeaderActive ? { color: headerIsLight ? '#0f172a' : '#ffffff' } : undefined}
              className={`lg:hidden p-1.5 rounded-lg ${customHeaderActive ? 'hover:bg-black/10' : headerStyle.icon}`}
              aria-label="Buka Menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            {sidebarCollapsed && (
              <button
                type="button"
                onClick={toggleSidebarCollapsed}
                title="Tampilkan Sidebar"
                style={customHeaderActive ? { color: headerIsLight ? '#0f172a' : '#ffffff' } : undefined}
                className={`hidden lg:inline-flex p-1.5 rounded-lg ${customHeaderActive ? 'hover:bg-black/10' : headerStyle.icon}`}
              >
                <Menu className="w-5 h-5" />
              </button>
            )}
            <div
              style={customHeaderActive ? { color: headerIsLight ? '#0f172a' : '#ffffff' } : undefined}
              className={`text-sm sm:text-[15px] font-semibold truncate ${customHeaderActive ? '' : headerStyle.title}`}
            >
              {navLabelMap[activeNav]}
            </div>
          </div>

          {/* Global Search Desktop */}
          <div className="relative hidden md:block w-48 md:w-56 lg:w-80 xl:w-96 group">
            <Search
              style={customHeaderActive && !headerIsLight ? { color: 'rgba(255,255,255,0.75)' } : undefined}
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 transition-colors"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari pelanggan, invoice, ref Tripay, jurnal, biaya..."
              className={`w-full pl-8 pr-3 py-1.5 text-xs border rounded-lg focus:outline-none transition-colors ${
                customHeaderActive
                  ? headerIsLight
                    ? 'bg-white/90 text-slate-900 placeholder:text-slate-400 border-slate-300/70 focus:bg-white'
                    : 'bg-white/15 text-white placeholder:text-white/70 border-white/25 focus:bg-white/25'
                  : headerStyle.searchInput
              }`}
            />
            {searchResults && (
              <div className="absolute left-0 right-0 mt-1.5 bg-white text-slate-900 border border-slate-200 rounded-xl shadow-lg p-3 z-50 max-h-80 overflow-y-auto space-y-1.5 text-xs">
                <div className="flex justify-between items-center text-slate-400 pb-1 border-b border-slate-100">
                  <span>Hasil Pencarian Global</span>
                  <button onClick={() => setSearchQuery('')} className="text-slate-600 hover:underline">
                    Tutup
                  </button>
                </div>
                {searchResults.customers?.map((c: any) => (
                  <button
                    key={`c-${c.id}`}
                    onClick={() => {
                      navigateTo('customers', { search: c.name, subTab: 'customers' });
                      setSearchQuery('');
                    }}
                    className="w-full text-left py-1 hover:bg-slate-50 rounded px-1.5 block"
                  >
                    Pelanggan: <strong>{c.name}</strong>
                    {c.phone ? ` · ${c.phone}` : ''}
                    {c.customer_code && !String(c.customer_code).startsWith('AUTO-') ? ` (${c.customer_code})` : ''}
                  </button>
                ))}
                {searchResults.invoices?.map((i: any) => (
                  <button
                    key={`i-${i.id}`}
                    onClick={() => {
                      navigateTo('invoices', { search: i.invoice_number });
                      setSearchQuery('');
                    }}
                    className="w-full text-left py-1 hover:bg-slate-50 rounded px-1.5 block"
                  >
                    Invoice: <strong className="font-mono">{i.invoice_number}</strong> · {i.customer_name_snapshot}
                  </button>
                ))}
                {searchResults.tripay?.map((t: any) => (
                  <button
                    key={`t-${t.id}`}
                    onClick={() => {
                      navigateTo('transactions', { subTab: 'tripay', search: t.reference });
                      setSearchQuery('');
                    }}
                    className="w-full text-left py-1 hover:bg-slate-50 rounded px-1.5 block"
                  >
                    Tripay: <strong className="font-mono">{t.reference}</strong> · {t.customer_name}
                  </button>
                ))}
                {searchResults.manualPayments?.map((m: any) => (
                  <button
                    key={`mp-${m.id}`}
                    onClick={() => {
                      navigateTo('manual-payments', { search: m.payment_number });
                      setSearchQuery('');
                    }}
                    className="w-full text-left py-1 hover:bg-slate-50 rounded px-1.5 block"
                  >
                    Bayar Manual: <strong className="font-mono">{m.payment_number}</strong> · {m.customer_name} (
                    {formatRp(m.amount)})
                  </button>
                ))}
                {searchResults.expenses?.map((e: any) => (
                  <button
                    key={`exp-${e.id}`}
                    onClick={() => {
                      navigateTo('expenses', { search: e.expense_number || e.vendor_name || e.description });
                      setSearchQuery('');
                    }}
                    className="w-full text-left py-1 hover:bg-slate-50 rounded px-1.5 block"
                  >
                    Biaya: <strong className="font-mono">{e.expense_number}</strong> · {e.description}
                    {e.vendor_name ? ` (${e.vendor_name})` : ''}
                  </button>
                ))}
                {searchResults.journals?.map((j: any) => (
                  <button
                    key={`j-${j.id}`}
                    onClick={() => {
                      navigateTo('accounting', { subTab: 'journals', search: j.journal_number });
                      setSearchQuery('');
                    }}
                    className="w-full text-left py-1 hover:bg-slate-50 rounded px-1.5 block"
                  >
                    Jurnal: <strong className="font-mono">{j.journal_number}</strong> · {j.description}
                  </button>
                ))}
                {!searchResults.customers?.length &&
                  !searchResults.invoices?.length &&
                  !searchResults.tripay?.length &&
                  !searchResults.manualPayments?.length &&
                  !searchResults.expenses?.length &&
                  !searchResults.journals?.length && (
                    <div className="text-slate-400 py-2 text-center">Tidak ada hasil cocok.</div>
                  )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Mobile search trigger */}
            <button
              type="button"
              onClick={() => setMobileSearchOpen((v) => !v)}
              style={customHeaderActive ? { color: headerIsLight ? '#0f172a' : '#ffffff' } : undefined}
              className={`md:hidden p-2 rounded-lg ${customHeaderActive ? 'hover:bg-black/10' : headerStyle.icon}`}
              title="Pencarian Global"
            >
              <Search className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={toggleColorMode}
              style={customHeaderActive ? { color: headerIsLight ? '#0f172a' : '#ffffff' } : undefined}
              className={`p-2 rounded-lg ${customHeaderActive ? 'hover:bg-black/10' : headerStyle.icon}`}
              title={isDarkMode ? 'Beralih ke Mode Terang' : 'Beralih ke Mode Gelap'}
              aria-label={isDarkMode ? 'Mode Terang' : 'Mode Gelap'}
            >
              {isDarkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>

            <div className="relative">
              <button
                onClick={() => {
                  loadNotifications();
                  setShowNotif(!showNotif);
                }}
                style={customHeaderActive ? { color: headerIsLight ? '#0f172a' : '#ffffff' } : undefined}
                className={`p-2 rounded-lg relative ${customHeaderActive ? 'hover:bg-black/10' : headerStyle.icon}`}
                title="Notifikasi Transaksi & Rekonsiliasi"
              >
                <Bell className="w-4 h-4" />
                {totalAlerts > 0 && (
                  <span
                    className={`absolute -top-0.5 -right-0.5 text-[10px] font-mono font-semibold px-1 rounded ${
                      customHeaderActive ? 'bg-rose-600 text-white ring-2 ring-white/80' : headerStyle.badge
                    }`}
                  >
                    {totalAlerts > 99 ? '99+' : totalAlerts}
                  </span>
                )}
              </button>
              {showNotif && (
                <div className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-16 sm:top-auto sm:mt-2 w-auto sm:w-80 max-h-[75dvh] overflow-y-auto bg-white text-slate-900 border border-slate-200 rounded-xl shadow-lg p-3 z-50 space-y-2">
                  <div className="text-xs font-semibold text-slate-900 pb-1.5 border-b border-slate-100 flex items-center justify-between gap-2">
                    <span>
                      Notifikasi ({alerts.unmatched} Tripay · {alerts.pendingManual} Manual)
                    </span>
                    <button onClick={() => setShowNotif(false)} className="text-slate-500 font-normal">
                      Tutup
                    </button>
                  </div>
                  {alerts.items.length === 0 ? (
                    <div className="text-xs text-slate-400 py-3 text-center">Semua transaksi sudah tertangani.</div>
                  ) : (
                    alerts.items.map((a, idx) => (
                      <button
                        key={idx}
                        onClick={() => {
                          navigateTo(a.nav, a.ctx);
                          setShowNotif(false);
                        }}
                        className="w-full text-left p-2 hover:bg-slate-50 rounded-lg text-xs block"
                      >
                        <div className="font-medium text-slate-900">{a.title}</div>
                        <div className="text-slate-500">{a.detail}</div>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={openSelfProfileModal}
              title="Edit Profil & Kata Sandi"
              style={customHeaderActive ? { color: headerIsLight ? '#0f172a' : '#ffffff' } : undefined}
              className={`hidden sm:inline-flex lg:hidden p-2 rounded-lg ${
                customHeaderActive ? 'hover:bg-black/10' : headerStyle.icon
              }`}
            >
              <KeyRound className="w-4 h-4" />
            </button>

            <button
              onClick={handleLogout}
              className={`px-3 py-1.5 text-xs font-medium border rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                customHeaderActive
                  ? headerIsLight
                    ? 'bg-white/85 text-slate-800 border-slate-300/70 hover:bg-white'
                    : 'bg-white/15 text-white border-white/25 hover:bg-white/25'
                  : headerStyle.actionBtn
              }`}
            >
              <LogOut className="w-3.5 h-3.5" />
              Keluar
            </button>
          </div>
        </header>

        {/* Mobile Global Search Bar */}
        {mobileSearchOpen && (
          <div className="md:hidden bg-white border-b border-slate-200 px-4 py-2.5 z-20 relative">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari pelanggan, invoice, Tripay, jurnal, biaya..."
                className="w-full pl-8 pr-8 py-2 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white"
              />
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setMobileSearchOpen(false);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {searchResults && (
              <div className="mt-2 bg-white border border-slate-200 rounded-xl shadow-lg p-3 max-h-72 overflow-y-auto space-y-1.5 text-xs">
                {searchResults.customers?.map((c: any) => (
                  <button
                    key={`mc-${c.id}`}
                    onClick={() => {
                      navigateTo('customers', { search: c.name, subTab: 'customers' });
                      setSearchQuery('');
                      setMobileSearchOpen(false);
                    }}
                    className="w-full text-left py-1.5 hover:bg-slate-50 rounded px-2 block"
                  >
                    Pelanggan: <strong>{c.name}</strong> {c.phone ? `· ${c.phone}` : ''}
                  </button>
                ))}
                {searchResults.invoices?.map((i: any) => (
                  <button
                    key={`mi-${i.id}`}
                    onClick={() => {
                      navigateTo('invoices', { search: i.invoice_number });
                      setSearchQuery('');
                      setMobileSearchOpen(false);
                    }}
                    className="w-full text-left py-1.5 hover:bg-slate-50 rounded px-2 block"
                  >
                    Invoice: <strong className="font-mono">{i.invoice_number}</strong> · {i.customer_name_snapshot}
                  </button>
                ))}
                {searchResults.tripay?.map((t: any) => (
                  <button
                    key={`mt-${t.id}`}
                    onClick={() => {
                      navigateTo('transactions', { subTab: 'tripay', search: t.reference });
                      setSearchQuery('');
                      setMobileSearchOpen(false);
                    }}
                    className="w-full text-left py-1.5 hover:bg-slate-50 rounded px-2 block"
                  >
                    Tripay: <strong className="font-mono">{t.reference}</strong> · {t.customer_name}
                  </button>
                ))}
                {searchResults.manualPayments?.map((m: any) => (
                  <button
                    key={`mmp-${m.id}`}
                    onClick={() => {
                      navigateTo('manual-payments', { search: m.payment_number });
                      setSearchQuery('');
                      setMobileSearchOpen(false);
                    }}
                    className="w-full text-left py-1.5 hover:bg-slate-50 rounded px-2 block"
                  >
                    Bayar Manual: <strong className="font-mono">{m.payment_number}</strong> · {m.customer_name}
                  </button>
                ))}
                {searchResults.expenses?.map((e: any) => (
                  <button
                    key={`mexp-${e.id}`}
                    onClick={() => {
                      navigateTo('expenses', { search: e.expense_number || e.description });
                      setSearchQuery('');
                      setMobileSearchOpen(false);
                    }}
                    className="w-full text-left py-1.5 hover:bg-slate-50 rounded px-2 block"
                  >
                    Biaya: <strong className="font-mono">{e.expense_number}</strong> · {e.description}
                  </button>
                ))}
                {searchResults.journals?.map((j: any) => (
                  <button
                    key={`mj-${j.id}`}
                    onClick={() => {
                      navigateTo('accounting', { subTab: 'journals', search: j.journal_number });
                      setSearchQuery('');
                      setMobileSearchOpen(false);
                    }}
                    className="w-full text-left py-1.5 hover:bg-slate-50 rounded px-2 block"
                  >
                    Jurnal: <strong className="font-mono">{j.journal_number}</strong> · {j.description}
                  </button>
                ))}
                {!searchResults.customers?.length &&
                  !searchResults.invoices?.length &&
                  !searchResults.tripay?.length &&
                  !searchResults.manualPayments?.length &&
                  !searchResults.expenses?.length &&
                  !searchResults.journals?.length && (
                    <div className="text-slate-400 py-2 text-center">Tidak ada hasil cocok.</div>
                  )}
              </div>
            )}
          </div>
        )}

        {/* Page Viewport */}
        <main
          className={`flex-1 p-4 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] max-w-[1440px] w-full mx-auto ${
            appearance.table_density === 'compact' ? 'table-compact' : ''
          } ${appearance.table_zebra === false ? 'no-zebra' : ''}`}
        >
          {showTransactionTabs && (
            <div className="mb-5 flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg w-full sm:w-fit no-print">
              {[
                { key: 'transactions' as NavKey, label: 'Uang Masuk', icon: ArrowLeftRight, count: 0 },
                { key: 'manual-payments' as NavKey, label: 'Verifikasi Manual', icon: Banknote, count: alerts.pendingManual },
                { key: 'reconciliation' as NavKey, label: 'Rekonsiliasi', icon: GitCompare, count: alerts.unmatched },
                { key: 'tripay' as NavKey, label: 'Integrasi Tripay', icon: Activity, count: 0 },
              ].map((t) => {
                const Icon = t.icon;
                const active = activeNav === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => navigateTo(t.key)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                    {t.count > 0 && (
                      <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500 text-white">
                        {t.count > 99 ? '99+' : t.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {showAdminTabs && (
            <div className="mb-5 flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg w-full sm:w-fit no-print">
              {[
                ...(canManageUsers ? [{ key: 'users' as NavKey, label: 'Pengguna', icon: Users }] : []),
                ...(canViewAudit ? [{ key: 'audit' as NavKey, label: 'Audit Log', icon: History }] : []),
                ...(isSuper ? [{ key: 'qa' as NavKey, label: 'Pengujian Sistem', icon: FlaskConical }] : []),
              ].map((t) => {
                const Icon = t.icon;
                const active = activeNav === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => navigateTo(t.key)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {activeNav === 'dashboard' && (
            <DashboardView
              onNavigate={(tab, ctx) => navigateTo(tab, ctx)}
              appearance={appearance}
              isDarkMode={isDarkMode}
            />
          )}

          {activeNav === 'customers' && (
            <CustomersAndInvoicesView
              initialSubTab={navContext.subTab === 'groups' ? 'groups' : 'customers'}
              initialSearch={navContext.search}
              initialStatusFilter={navContext.statusFilter}
              initialBalanceFilter={navContext.balanceFilter}
              navNonce={navContext.nonce}
              canManageCustomers={isSuper || Boolean(perms.manage_customers)}
              canManageInvoices={isSuper || Boolean(perms.manage_invoices)}
              canManageExpenses={isSuper || Boolean(perms.manage_expenses)}
              appearance={appearance}
              onNavigate={(tab, ctx) => navigateTo(tab, ctx)}
            />
          )}

          {activeNav === 'invoices' && (
            <InvoicesUploadView
              canManageInvoices={isSuper || Boolean(perms.manage_invoices)}
              initialSearch={navContext.search}
              initialStatusFilter={navContext.statusFilter}
              navNonce={navContext.nonce}
              defaultDueDays={appearance.default_due_days}
              appearance={appearance}
              onNavigate={(tab, ctx) => navigateTo(tab, ctx)}
            />
          )}

          {activeNav === 'transactions' && (
            <TransactionsHubView
              initialSubTab={
                navContext.subTab === 'all' ||
                navContext.subTab === 'tripay' ||
                navContext.subTab === 'manual' ||
                navContext.subTab === 'log'
                  ? navContext.subTab
                  : 'log'
              }
              initialSearch={navContext.search}
              initialSourceFilter={navContext.sourceFilter as any}
              openManualModalOnMount={Boolean(navContext.openModal)}
              navNonce={navContext.nonce}
              userRole={user.role}
              userPermissions={perms}
              appearance={appearance}
              onNavigate={(tab, ctx) => navigateTo(tab, ctx)}
            />
          )}

          {(activeNav === 'tripay' || activeNav === 'reconciliation') && (
            <TripayAndReconciliationView
              initialSubTab={activeNav === 'reconciliation' ? 'reconciliation' : 'tripay'}
              initialSearch={navContext.search}
              navNonce={navContext.nonce}
              canManageTripay={isSuper || Boolean(perms.manage_tripay)}
              canReconcile={isSuper || Boolean(perms.reconcile_payments)}
              appearance={appearance}
            />
          )}

          {(activeNav === 'manual-payments' || activeNav === 'expenses') && (
            <ManualPaymentsAndExpensesView
              initialSubTab={
                activeNav === 'expenses'
                  ? ((navContext.subTab as 'manual' | 'expenses' | 'incomes' | 'assets' | 'transfers') || 'expenses')
                  : 'manual'
              }
              initialSearch={navContext.search}
              navNonce={navContext.nonce}
              userPermissions={perms}
              userRole={user.role}
              appearance={appearance}
            />
          )}

          {(activeNav === 'accounting' || activeNav === 'reports') && (
            <AccountingAndReportsView
              initialSubTab={
                navContext.subTab === 'journals'
                  ? 'journals'
                  : navContext.subTab === 'reports' || activeNav === 'reports'
                  ? 'reports'
                  : 'coa'
              }
              initialCoaSubMode={navContext.coaSubMode}
              initialSearch={navContext.search}
              initialReportType={navContext.reportType as any}
              initialCoaId={navContext.coaId}
              initialPeriod={navContext.period}
              navNonce={navContext.nonce}
              userPermissions={perms}
              userRole={user.role}
              appearance={appearance}
            />
          )}

          {(activeNav === 'ai' || activeNav === 'users' || activeNav === 'audit' || activeNav === 'backups' || activeNav === 'qa') && (
            <AiAndAdminView
              initialSubTab={activeNav}
              initialAuditSubTab={navContext.subTab as any}
              navNonce={navContext.nonce}
              userPermissions={perms}
              userRole={user.role}
              currentUserId={user.id}
              appearance={appearance}
              onNavigate={(tab, ctx) => navigateTo(tab, ctx)}
            />
          )}

          {activeNav === 'network' && (
            <NetworkMonitoringView
              onNavigate={(tab, ctx) => navigateTo(tab, ctx)}
              isDarkMode={isDarkMode}
              userRole={user.role}
            />
          )}

          {activeNav === 'appearance' && (
            <AppearanceSettingsView
              appearance={appearance}
              onUpdated={(updated) => {
                setLocalColorModeOverride(null);
                try {
                  localStorage.removeItem('perwira_color_mode');
                } catch {
                  // ignore
                }
                setAppearance(updated);
              }}
              canManageBackups={Boolean(user.role === 'SUPERADMIN' || perms.manage_backups)}
              onOpenBackupCenter={() => navigateTo('backups')}
            />
          )}
        </main>

      </div>

      {/* MODAL UBAH KATA SANDI SAYA (TERSEDIA UNTUK SEMUA PERAN) */}
      {showSelfPwModal && (
        <div
          onClick={() => setShowSelfPwModal(false)}
          className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-slate-700" />
                  Profil & Ganti Kata Sandi
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {user.full_name} (@{user.username}) · {user.role.replace('_', ' ')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSelfPwModal(false)}
                className="p-1 text-slate-400 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selfPwMsg && (
              <div
                className={`px-3 py-2 rounded-lg border text-xs ${
                  selfPwMsg.type === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {selfPwMsg.text}
              </div>
            )}

            <form onSubmit={handleSelfProfileSave} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nama Lengkap</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={selfProfileForm.full_name}
                  onChange={(e) => setSelfProfileForm({ ...selfProfileForm, full_name: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={selfProfileForm.email}
                  onChange={(e) => setSelfProfileForm({ ...selfProfileForm, email: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-3">
                <div className="text-[11px] font-medium text-slate-500">
                  Ubah Kata Sandi (opsional — kosongkan jika hanya mengubah nama/email)
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kata Sandi Saat Ini</label>
                  <input
                    type="password"
                    value={selfProfileForm.currentPassword}
                    onChange={(e) => setSelfProfileForm({ ...selfProfileForm, currentPassword: e.target.value })}
                    placeholder="Wajib diisi jika mengganti kata sandi"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kata Sandi Baru (min. 8 karakter)
                  </label>
                  <input
                    type="password"
                    minLength={8}
                    value={selfProfileForm.newPassword}
                    onChange={(e) => setSelfProfileForm({ ...selfProfileForm, newPassword: e.target.value })}
                    placeholder="Kosongkan jika tidak diganti"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Konfirmasi Kata Sandi Baru</label>
                  <input
                    type="password"
                    minLength={8}
                    value={selfProfileForm.confirmPassword}
                    onChange={(e) => setSelfProfileForm({ ...selfProfileForm, confirmPassword: e.target.value })}
                    placeholder="Ulangi kata sandi baru"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowSelfPwModal(false)}
                  className="px-4 py-2 text-xs border border-slate-200 rounded-lg"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={savingSelfPw}
                  className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg disabled:opacity-50"
                >
                  {savingSelfPw ? 'Menyimpan...' : 'Simpan Profil'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL PERINGATAN AUTO-LOGOUT ==================== */}
      {idleWarningSeconds !== null && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-sm max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Sesi Akan Berakhir Otomatis</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Tidak ada aktivitas terdeteksi. Demi keamanan data keuangan, akun Anda akan keluar otomatis dalam{' '}
                  <strong className="font-mono text-slate-900">{idleWarningSeconds} detik</strong>.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={handleLogout}
                className="px-3.5 py-2 text-xs border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50"
              >
                Keluar Sekarang
              </button>
              <button
                type="button"
                onClick={handleStaySignedIn}
                className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800"
              >
                Tetap Masuk
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
