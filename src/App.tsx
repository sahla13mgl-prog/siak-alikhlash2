import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Bell,
  BookOpen,
  ChevronDown,
  FileBarChart2,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Receipt,
  Scale,
  Search,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AppDatabaseState,
  IncomeTransaction,
  Invoice,
  SchoolProfile,
  UserAccount,
  UserRole,
} from './types';
import { formatRupiah, formatTanggalIndonesia, safeReadJson } from './utils/finance';
import {
  getWorkspaceAccessToken,
  signInWithGoogleWorkspace,
  signOutFirebase,
} from './lib/firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { LoginView } from './components/LoginView';
import { DashboardView } from './components/DashboardView';
import { BukuIndukView } from './components/BukuIndukView';
import { BillingView } from './components/BillingView';
import { TransactionsView } from './components/TransactionsView';
import { ReportsAndAuditView } from './components/ReportsAndAuditView';
import { ReceiptModal } from './components/ReceiptModal';
import { CategoryLedgerView } from './components/CategoryLedgerView';
import { ArrearsBillingView } from './components/ArrearsBillingView';

type NavTab =
  | 'dashboard'
  | 'buku_induk'
  | 'billing'
  | 'arrears_billing'
  | 'daftar_ulang'
  | 'spp'
  | 'income'
  | 'expense'
  | 'adjustment'
  | 'reports'
  | 'smart_search'
  | 'audit'
  | 'settings';

const FALLBACK_SCHOOL: SchoolProfile = {
  id: 'default',
  name: "SD Islam Tahfizhul Qur'an Al Ikhlash",
  npsn: '69984125',
  nss: '102030912014',
  address: 'Jl. Pesantren Al Ikhlash No. 17',
  village: 'Sukamaju',
  district: 'Cipayung',
  city: 'Kota Depok',
  province: 'Jawa Barat',
  postalCode: '16436',
  phone: '(021) 8790-4412',
  email: 'keuangan@sditalikhlash.sch.id',
  principalName: 'Ustadz H. Ahmad Fauzi, M.Pd.I',
  treasurerName: 'Siti Aminah, S.E.',
  activeAcademicYear: '2026/2027',
  activeSemester: 'Ganjil',
  logoUrl: '/src/assets/images/school_crest_al_ikhlash_1796809396541.jpg',
  letterheadUrl: '',
  updatedAt: new Date().toISOString(),
};

const ROLE_LABELS: Record<UserRole, string> = {
  administrator: 'Administrator',
  bendahara: 'Bendahara',
  siswa: 'Siswa',
  komite: 'Komite Sekolah',
};

interface NavItem {
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    shortLabel: 'Beranda',
    icon: LayoutDashboard,
    roles: ['administrator', 'bendahara', 'siswa', 'komite'],
  },
  {
    id: 'buku_induk',
    label: 'Buku Induk',
    shortLabel: 'Induk',
    icon: BookOpen,
    roles: ['administrator', 'bendahara'],
  },
  {
    id: 'billing',
    label: 'Tagihan Siswa',
    shortLabel: 'Tagihan',
    icon: Receipt,
    roles: ['administrator', 'bendahara', 'siswa'],
  },
  {
    id: 'income',
    label: 'Pendapatan',
    shortLabel: 'Masuk',
    icon: ArrowDownCircle,
    roles: ['administrator', 'bendahara', 'siswa'],
  },
  {
    id: 'expense',
    label: 'Pengeluaran',
    shortLabel: 'Keluar',
    icon: ArrowUpCircle,
    roles: ['administrator', 'bendahara'],
  },
  {
    id: 'adjustment',
    label: 'Penyesuaian Kas',
    shortLabel: 'Kas',
    icon: Scale,
    roles: ['administrator', 'bendahara'],
  },
  {
    id: 'reports',
    label: 'Laporan Keuangan',
    shortLabel: 'Laporan',
    icon: FileBarChart2,
    roles: ['administrator', 'bendahara', 'komite'],
  },
  {
    id: 'smart_search',
    label: 'Pencarian Cerdas',
    shortLabel: 'Cerdas',
    icon: Sparkles,
    roles: ['administrator', 'bendahara'],
  },
  {
    id: 'audit',
    label: 'Audit Log',
    shortLabel: 'Audit',
    icon: History,
    roles: ['administrator'],
  },
  {
    id: 'settings',
    label: 'Pengaturan',
    shortLabel: 'Setelan',
    icon: Settings,
    roles: ['administrator', 'bendahara'],
  },
];

const SESSION_TOKEN_KEY = 'siak_auth_token_v1';
const ACTIVE_TAB_KEY = 'siak_active_tab_v1';
const VALID_TABS: ReadonlySet<NavTab> = new Set([
  'dashboard',
  'buku_induk',
  'billing',
  'arrears_billing',
  'daftar_ulang',
  'spp',
  'income',
  'expense',
  'adjustment',
  'reports',
  'smart_search',
  'audit',
  'settings',
]);

function readStoredToken(): string | null {
  try {
    if (typeof window === 'undefined') return null;
    const saved = window.localStorage.getItem(SESSION_TOKEN_KEY);
    return saved && saved.trim() ? saved.trim() : null;
  } catch {
    return null;
  }
}

function persistStoredToken(nextToken: string | null): void {
  try {
    if (typeof window === 'undefined') return;
    if (nextToken) {
      window.localStorage.setItem(SESSION_TOKEN_KEY, nextToken);
    } else {
      window.localStorage.removeItem(SESSION_TOKEN_KEY);
    }
  } catch {
    // Ignore storage restriction errors
  }
}

function readStoredActiveTab(): NavTab {
  try {
    if (typeof window === 'undefined') return 'dashboard';
    const saved = window.sessionStorage.getItem(ACTIVE_TAB_KEY) as NavTab | null;
    if (saved && VALID_TABS.has(saved)) {
      return saved;
    }
  } catch {
    // Ignore
  }
  return 'dashboard';
}

function persistStoredActiveTab(tab: NavTab | null): void {
  try {
    if (typeof window === 'undefined') return;
    if (tab) {
      window.sessionStorage.setItem(ACTIVE_TAB_KEY, tab);
    } else {
      window.sessionStorage.removeItem(ACTIVE_TAB_KEY);
    }
  } catch {
    // Ignore
  }
}

function MainApp() {
  const [publicSchool, setPublicSchool] = useState<SchoolProfile>(FALLBACK_SCHOOL);
  const [demoMode, setDemoMode] = useState(true);

  const [token, setToken] = useState<string | null>(() => readStoredToken());
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [workspaceAccessToken, setWorkspaceAccessToken] = useState<string | null>(null);
  const [appState, setAppState] = useState<AppDatabaseState | null>(null);
  const [restoringSession, setRestoringSession] = useState<boolean>(() => Boolean(readStoredToken()));

  const [activeTab, setActiveTab] = useState<NavTab>(() => readStoredActiveTab());
  const [billingMenuOpen, setBillingMenuOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement | null>(null);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');

  const [preselectedInvoice, setPreselectedInvoice] = useState<Invoice | null>(null);
  const [autoOpenTxModal, setAutoOpenTxModal] = useState<'income' | 'expense' | null>(null);
  const [preselectedTxCategory, setPreselectedTxCategory] = useState<
    'Daftar Ulang' | 'SPP' | 'all' | null
  >(null);
  const [preselectedTxStudentId, setPreselectedTxStudentId] = useState<string | null>(null);
  const [preselectedPayMode, setPreselectedPayMode] = useState<
    'default' | 'all_arrears' | 'spp_full_year' | null
  >(null);
  const [receiptTx, setReceiptTx] = useState<IncomeTransaction | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const clearTxPrefill = useCallback(() => {
    setPreselectedInvoice(null);
    setAutoOpenTxModal(null);
    setPreselectedTxCategory(null);
    setPreselectedTxStudentId(null);
    setPreselectedPayMode(null);
  }, []);

  const notify = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!notifOpen && !globalSearchOpen && !mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setGlobalSearchOpen(false);
        setMobileMenuOpen(false);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (notifOpen && notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [notifOpen, globalSearchOpen, mobileMenuOpen]);

  const fetchPublicBranding = useCallback(() => {
    fetch('/api/public/school')
      .then((r) => safeReadJson<{ schoolProfile?: SchoolProfile; demoMode?: boolean }>(r))
      .then((data) => {
        if (data.schoolProfile) setPublicSchool(data.schoolProfile);
        if (typeof data.demoMode === 'boolean') setDemoMode(data.demoMode);
      })
      .catch(() => {});
  }, []);

  // Load public branding for login screen
  useEffect(() => {
    fetchPublicBranding();
  }, [fetchPublicBranding]);

  const fetchAppState = useCallback(async (authToken: string) => {
    const res = await fetch('/api/state', {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (res.status === 401 || res.status === 403) {
      persistStoredToken(null);
      persistStoredActiveTab(null);
      setToken(null);
      setCurrentUser(null);
      setAppState(null);
      return;
    }
    const data = await safeReadJson<AppDatabaseState>(res);
    if (!res.ok) {
      throw new Error('Gagal memuat data aplikasi.');
    }
    setAppState(data);
    if (data.currentUser) {
      setCurrentUser(data.currentUser);
    }
    if (data.schoolProfile) {
      setPublicSchool(data.schoolProfile);
    }
    if (typeof data.settings?.demoMode === 'boolean') {
      setDemoMode(data.settings.demoMode);
    }
  }, []);

  // Automatically restore active session across F5 / browser reload
  useEffect(() => {
    if (!token || (currentUser && appState)) {
      setRestoringSession(false);
      return;
    }
    let cancelled = false;
    setRestoringSession(true);
    fetchAppState(token)
      .catch(() => {
        if (!cancelled) {
          persistStoredToken(null);
          persistStoredActiveTab(null);
          setToken(null);
          setCurrentUser(null);
          setAppState(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setRestoringSession(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token, currentUser, appState, fetchAppState]);

  useEffect(() => {
    if (token && currentUser) {
      persistStoredActiveTab(activeTab);
    }
  }, [activeTab, token, currentUser]);

  const handleCredentialLogin = async (role: UserRole, username: string, password: string) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role, username, password }),
    });
    const data = await safeReadJson<{ token?: string; user?: UserAccount; error?: string }>(res);
    if (!res.ok || !data.token || !data.user) {
      throw new Error(data.error || 'Login gagal.');
    }
    persistStoredToken(data.token);
    persistStoredActiveTab('dashboard');
    setToken(data.token);
    setCurrentUser(data.user);
    setActiveTab('dashboard');
    setRestoringSession(false);
    await fetchAppState(data.token);
  };

  const handleGoogleLogin = async () => {
    const { user, idToken, accessToken } = await signInWithGoogleWorkspace();
    if (accessToken) {
      setWorkspaceAccessToken(accessToken);
    }
    const res = await fetch('/api/auth/google-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: user.email,
        displayName: user.displayName,
        idToken,
      }),
    });
    const data = await safeReadJson<{ token?: string; user?: UserAccount; error?: string }>(res);
    if (!res.ok || !data.token || !data.user) {
      throw new Error(data.error || 'Login Google gagal diverifikasi oleh server.');
    }
    persistStoredToken(data.token);
    persistStoredActiveTab('dashboard');
    setToken(data.token);
    setCurrentUser(data.user);
    setActiveTab('dashboard');
    setRestoringSession(false);
    await fetchAppState(data.token);
  };

  const handleConnectGoogleWorkspace = useCallback(async (): Promise<string | null> => {
    try {
      const existing = getWorkspaceAccessToken();
      if (existing) {
        setWorkspaceAccessToken(existing);
        return existing;
      }
      const { accessToken } = await signInWithGoogleWorkspace();
      if (accessToken) {
        setWorkspaceAccessToken(accessToken);
        return accessToken;
      }
      notify('error', 'Izin akses Google Workspace tidak diterima.');
      return null;
    } catch (err: unknown) {
      notify(
        'error',
        err instanceof Error ? err.message : 'Gagal menghubungkan akun Google Workspace.'
      );
      return null;
    }
  }, [notify]);

  const handleLogout = async () => {
    if (token) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    await signOutFirebase().catch(() => {});
    persistStoredToken(null);
    persistStoredActiveTab(null);
    setToken(null);
    setCurrentUser(null);
    setWorkspaceAccessToken(null);
    setAppState(null);
    setActiveTab('dashboard');
    setRestoringSession(false);
    clearTxPrefill();
    setReceiptTx(null);
    setNotifOpen(false);
    setMobileMenuOpen(false);
    fetchPublicBranding();
  };

  const refreshState = useCallback(async () => {
    if (!token) return;
    await fetchAppState(token);
  }, [token, fetchAppState]);

  const visibleNavItems = useMemo(() => {
    if (!currentUser) return [];
    return NAV_ITEMS.filter((item) => item.roles.includes(currentUser.role));
  }, [currentUser]);

  useEffect(() => {
    if (currentUser && activeTab === 'audit' && currentUser.role !== 'administrator') {
      setActiveTab('dashboard');
    }
  }, [currentUser, activeTab]);

  const mobilePrimaryTabs = useMemo(() => visibleNavItems.slice(0, 4), [visibleNavItems]);

  const unreadNotifCount = useMemo(
    () => (appState?.notifications || []).filter((n) => !n.isRead).length,
    [appState]
  );

  const handleMarkNotificationsRead = async () => {
    if (!token) return;
    await fetch('/api/notifications/mark-read', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({}),
    }).catch(() => {});
    await refreshState();
  };

  const globalResults = useMemo(() => {
    if (!appState || !globalQuery.trim()) return [];
    const q = globalQuery.trim().toLowerCase();
    const list: Array<{
      id: string;
      kind: string;
      title: string;
      subtitle: string;
      tab: NavTab;
    }> = [];

    for (const s of appState.students) {
      if (
        s.fullName.toLowerCase().includes(q) ||
        s.nisn.toLowerCase().includes(q) ||
        s.nis.toLowerCase().includes(q)
      ) {
        list.push({
          id: s.id,
          kind: 'Siswa',
          title: s.fullName,
          subtitle: `NISN ${s.nisn} · Kelas ${s.className}`,
          tab: 'buku_induk',
        });
      }
    }
    for (const inv of appState.invoices) {
      if (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.studentName.toLowerCase().includes(q) ||
        inv.category.toLowerCase().includes(q)
      ) {
        list.push({
          id: inv.id,
          kind: 'Tagihan',
          title: `${inv.invoiceNumber} · ${inv.studentName}`,
          subtitle: `${inv.category} (${inv.period}) · Sisa ${formatRupiah(inv.remainingAmount)}`,
          tab: 'billing',
        });
      }
    }
    for (const inc of appState.incomeTransactions) {
      if (
        inc.txNumber.toLowerCase().includes(q) ||
        inc.receiptNumber.toLowerCase().includes(q) ||
        (inc.studentName || '').toLowerCase().includes(q)
      ) {
        list.push({
          id: inc.id,
          kind: 'Pemasukan',
          title: `${inc.txNumber} · ${inc.receiptNumber}`,
          subtitle: `${inc.studentName || 'Umum'} · ${formatRupiah(inc.paidAmount)}`,
          tab: 'income',
        });
      }
    }
    for (const exp of appState.expenseTransactions) {
      if (
        exp.txNumber.toLowerCase().includes(q) ||
        exp.recipientName.toLowerCase().includes(q) ||
        exp.description.toLowerCase().includes(q)
      ) {
        list.push({
          id: exp.id,
          kind: 'Pengeluaran',
          title: `${exp.txNumber} · ${exp.recipientName}`,
          subtitle: `${exp.description} · ${formatRupiah(exp.amount)}`,
          tab: 'expense',
        });
      }
    }
    return list.slice(0, 10);
  }, [appState, globalQuery]);

  if (restoringSession && token && (!currentUser || !appState)) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="rounded-2xl border border-slate-200 bg-white px-8 py-6 shadow-sm text-center space-y-2">
          <div className="w-8 h-8 mx-auto rounded-full border-2 border-emerald-600 border-t-transparent animate-spin" />
          <p className="text-sm font-bold text-slate-900">{publicSchool.name}</p>
          <p className="text-xs text-slate-500">Memulihkan sesi masuk Anda...</p>
        </div>
      </div>
    );
  }

  if (!token || !currentUser || !appState) {
    return (
      <>
        <LoginView
          schoolProfile={publicSchool}
          demoMode={demoMode}
          onLogin={handleCredentialLogin}
          onGoogleLogin={handleGoogleLogin}
        />
        <OfflineIndicator />
      </>
    );
  }

  const activeNavLabel =
    activeTab === 'arrears_billing'
      ? 'Penagihan Seluruh Tunggakan Siswa'
      : activeTab === 'daftar_ulang'
      ? 'Daftar Ulang Siswa'
      : activeTab === 'spp'
      ? 'SPP Bulanan Siswa'
      : activeTab === 'billing'
      ? 'Semua Tagihan Siswa'
      : visibleNavItems.find((n) => n.id === activeTab)?.label || 'Dashboard';

  const canUseGlobalSearch =
    currentUser.role === 'administrator' || currentUser.role === 'bendahara';

  const billingSubmenuItems: Array<{ id: NavTab; label: string }> = [
    { id: 'billing', label: 'Semua Tagihan' },
    ...(canUseGlobalSearch
      ? [{ id: 'arrears_billing' as NavTab, label: 'Penagihan Tunggakan' }]
      : []),
    { id: 'daftar_ulang', label: 'Daftar Ulang' },
    { id: 'spp', label: 'SPP' },
  ];

  const renderBillingSubmenu = (onAfterSelect?: () => void) => (
    <div className="mt-1 ml-5 pl-3 border-l border-emerald-800/80 space-y-1">
      {billingSubmenuItems.map((sub) => {
        const subActive = activeTab === sub.id;
        return (
          <button
            key={sub.id}
            type="button"
            onClick={() => {
              clearTxPrefill();
              setActiveTab(sub.id);
              onAfterSelect?.();
            }}
            className={`w-full flex items-center px-3 py-2 rounded-lg text-xs font-medium transition-colors text-left ${
              subActive
                ? 'bg-emerald-700 text-white font-semibold'
                : 'text-emerald-200/90 hover:bg-emerald-900/70 hover:text-white'
            }`}
          >
            <span className="truncate">{sub.label}</span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      {/* Desktop Left Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-emerald-950 text-white border-r border-emerald-900">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-emerald-900 shrink-0">
          <div className="w-9 h-9 rounded-lg bg-white p-1 shrink-0 flex items-center justify-center">
            <img
              src={
                appState.schoolProfile.logoUrl ||
                '/src/assets/images/school_crest_al_ikhlash_1796809396541.jpg'
              }
              alt="Logo Al Ikhlash"
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain rounded"
            />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold tracking-wider text-amber-300 truncate">
              SIAK AL IKHLASH
            </p>
            <p className="text-[11px] text-emerald-200 truncate">
              {appState.schoolProfile.activeAcademicYear} · {appState.schoolProfile.activeSemester}
            </p>
          </div>
        </div>

        <nav aria-label="Navigasi utama" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            if (item.id === 'billing') {
              const groupActive =
                activeTab === 'billing' ||
                activeTab === 'arrears_billing' ||
                activeTab === 'daftar_ulang' ||
                activeTab === 'spp';
              return (
                <div key={item.id}>
                  <button
                    type="button"
                    aria-expanded={billingMenuOpen}
                    onClick={() => setBillingMenuOpen((prev) => !prev)}
                    className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors text-left ${
                      groupActive
                        ? 'bg-emerald-900 text-white font-semibold'
                        : 'text-emerald-100/85 hover:bg-emerald-900/70 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 transition-transform ${
                        billingMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {billingMenuOpen && renderBillingSubmenu()}
                </div>
              );
            }

            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  clearTxPrefill();
                  setActiveTab(item.id);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors text-left ${
                  isActive
                    ? 'bg-emerald-700 text-white font-semibold'
                    : 'text-emerald-100/85 hover:bg-emerald-900/70 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-emerald-900 text-xs space-y-3">
          <div>
            <p className="font-semibold text-white truncate">{currentUser.displayName}</p>
            <p className="text-emerald-300">{ROLE_LABELS[currentUser.role]}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-emerald-800 bg-emerald-900/60 px-3 py-2 text-xs font-semibold text-emerald-100 hover:bg-emerald-800 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Keluar Sistem
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="app-shell-layout flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="no-print sticky top-0 z-30 h-14 lg:h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Buka menu navigasi"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                {activeNavLabel}
              </h1>
              <p className="hidden sm:block text-[11px] text-slate-500 truncate">
                {appState.schoolProfile.name}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {canUseGlobalSearch && (
              <button
                type="button"
                onClick={() => setGlobalSearchOpen(true)}
                aria-label="Pencarian cepat"
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                <Search className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Cari Siswa / Transaksi...</span>
              </button>
            )}

            <div className="hidden sm:block">
              <PWAInstallButton compact />
            </div>

            {/* Notifications */}
            <div ref={notifRef} className="relative">
              <button
                type="button"
                aria-label="Notifikasi"
                aria-expanded={notifOpen}
                onClick={() => setNotifOpen((p) => !p)}
                className="relative p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadNotifCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl border border-slate-200 bg-white shadow-xl z-50 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">Notifikasi Keuangan</span>
                    <div className="flex items-center gap-2 shrink-0">
                      {unreadNotifCount > 0 && (
                        <button
                          type="button"
                          onClick={handleMarkNotificationsRead}
                          className="text-[11px] font-semibold text-emerald-700 hover:underline"
                        >
                          Tandai Sudah Dibaca
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label="Tutup panel notifikasi"
                        onClick={() => setNotifOpen(false)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                      >
                        <X className="w-3 h-3" />
                        <span>Tutup</span>
                      </button>
                    </div>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {appState.notifications.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-500">
                        Belum ada notifikasi baru.
                      </p>
                    ) : (
                      appState.notifications.slice(0, 8).map((n) => (
                        <div
                          key={n.id}
                          className={`px-4 py-3 text-xs ${n.isRead ? 'bg-white' : 'bg-emerald-50/50'}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-semibold text-slate-900">{n.title}</p>
                            <span className="text-[10px] text-slate-400 shrink-0">
                              {formatTanggalIndonesia(n.createdAt)}
                            </span>
                          </div>
                          <p className="mt-1 text-slate-600 leading-relaxed">{n.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
              aria-label="Keluar"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Main View Area (pad bottom on mobile for bottom nav bar) */}
        <main className="flex-1 p-4 sm:p-6 pb-20 lg:pb-8 max-w-7xl w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardView
              state={appState}
              currentUser={currentUser}
              token={token}
              onRefresh={refreshState}
              onNavigate={(tab) => {
                clearTxPrefill();
                setActiveTab(tab as NavTab);
              }}
              onQuickAction={(action) => {
                clearTxPrefill();
                if (action === 'pay') {
                  setAutoOpenTxModal('income');
                  setActiveTab('income');
                } else {
                  setAutoOpenTxModal('expense');
                  setActiveTab('expense');
                }
              }}
              onOpenReceipt={(tx) => setReceiptTx(tx)}
              onNotify={notify}
            />
          )}

          {activeTab === 'buku_induk' && (
            <BukuIndukView
              state={appState}
              currentUser={currentUser}
              token={token}
              workspaceAccessToken={workspaceAccessToken}
              onRefresh={refreshState}
              onConnectGoogle={handleConnectGoogleWorkspace}
              onNotify={notify}
            />
          )}

          {activeTab === 'billing' && (
            <BillingView
              state={appState}
              currentUser={currentUser}
              token={token}
              onRefresh={refreshState}
              onStartPaymentFromInvoice={(inv) => {
                clearTxPrefill();
                setPreselectedInvoice(inv);
                setActiveTab('income');
              }}
              onNotify={notify}
            />
          )}

          {activeTab === 'arrears_billing' && canUseGlobalSearch && (
            <ArrearsBillingView
              state={appState}
              currentUser={currentUser}
              token={token}
              onRefresh={refreshState}
              onPayAllArrears={(studentId) => {
                clearTxPrefill();
                setPreselectedTxStudentId(studentId);
                setPreselectedTxCategory('all');
                setPreselectedPayMode('all_arrears');
                setAutoOpenTxModal('income');
                setActiveTab('income');
              }}
              onNotify={notify}
            />
          )}

          {(activeTab === 'daftar_ulang' || activeTab === 'spp') && (
            <CategoryLedgerView
              key={activeTab}
              category={activeTab === 'daftar_ulang' ? 'Daftar Ulang' : 'SPP'}
              state={appState}
              currentUser={currentUser}
              token={token}
              onRefresh={refreshState}
              onStartPayment={(studentId, invoice, payMode) => {
                clearTxPrefill();
                setPreselectedTxStudentId(studentId);
                setPreselectedTxCategory(activeTab === 'daftar_ulang' ? 'Daftar Ulang' : 'SPP');
                setPreselectedInvoice(invoice || null);
                setPreselectedPayMode(payMode || null);
                setAutoOpenTxModal('income');
                setActiveTab('income');
              }}
              onOpenReceipt={(tx) => setReceiptTx(tx)}
              onNotify={notify}
            />
          )}

          {(activeTab === 'income' || activeTab === 'expense' || activeTab === 'adjustment') && (
            <TransactionsView
              key={`${activeTab}-${preselectedInvoice?.id || 'none'}-${autoOpenTxModal || 'none'}-${
                preselectedTxCategory || 'none'
              }-${preselectedTxStudentId || 'none'}-${preselectedPayMode || 'none'}`}
              mode={activeTab}
              state={appState}
              currentUser={currentUser}
              token={token}
              preselectedInvoice={preselectedInvoice}
              autoOpenModal={autoOpenTxModal}
              preselectedCategory={preselectedTxCategory}
              preselectedStudentId={preselectedTxStudentId}
              preselectedPayMode={preselectedPayMode}
              onClearPreselectedInvoice={clearTxPrefill}
              onRefresh={refreshState}
              onOpenReceipt={(tx) => setReceiptTx(tx)}
              onNotify={notify}
            />
          )}

          {(activeTab === 'reports' ||
            activeTab === 'smart_search' ||
            (activeTab === 'audit' && currentUser.role === 'administrator') ||
            activeTab === 'settings') && (
            <ReportsAndAuditView
              key={activeTab}
              section={activeTab}
              state={appState}
              currentUser={currentUser}
              token={token}
              workspaceAccessToken={workspaceAccessToken}
              onConnectGoogle={handleConnectGoogleWorkspace}
              onRefresh={refreshState}
              onOpenReceipt={(tx) => setReceiptTx(tx)}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Mobile Compact Bottom Navigation Bar (<= 56px height) */}
      <nav
        aria-label="Navigasi cepat seluler"
        className={`no-print lg:hidden fixed bottom-0 inset-x-0 z-30 h-14 bg-white border-t border-slate-200 grid ${
          mobilePrimaryTabs.length === 2
            ? 'grid-cols-2'
            : mobilePrimaryTabs.length === 3
            ? 'grid-cols-3'
            : 'grid-cols-4'
        }`}
      >
              {mobilePrimaryTabs.map((item) => {
          const Icon = item.icon;
          const active =
            item.id === 'billing'
              ? activeTab === 'billing' ||
                activeTab === 'arrears_billing' ||
                activeTab === 'daftar_ulang' ||
                activeTab === 'spp'
              : activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                clearTxPrefill();
                setActiveTab(item.id);
              }}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                active ? 'text-emerald-700 font-semibold' : 'text-slate-500'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="truncate max-w-[72px]">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="no-print lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] bg-emerald-950 text-white h-full flex flex-col z-10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-emerald-900">
              <span className="text-xs font-bold tracking-wider text-amber-300">
                SIAK AL IKHLASH
              </span>
              <button
                type="button"
                aria-label="Tutup menu"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-emerald-200 hover:bg-emerald-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 p-3 space-y-1 overflow-y-auto">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                if (item.id === 'billing') {
                  const groupActive =
                    activeTab === 'billing' ||
                    activeTab === 'arrears_billing' ||
                    activeTab === 'daftar_ulang' ||
                    activeTab === 'spp';
                  return (
                    <div key={item.id}>
                      <button
                        type="button"
                        aria-expanded={billingMenuOpen}
                        onClick={() => setBillingMenuOpen((prev) => !prev)}
                        className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg text-sm font-medium text-left ${
                          groupActive ? 'bg-emerald-900 text-white' : 'text-emerald-100 hover:bg-emerald-900'
                        }`}
                      >
                        <span className="flex items-center gap-3">
                          <Icon className="w-4 h-4 shrink-0" />
                          <span>{item.label}</span>
                        </span>
                        <ChevronDown
                          className={`w-4 h-4 shrink-0 transition-transform ${
                            billingMenuOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                      {billingMenuOpen && renderBillingSubmenu(() => setMobileMenuOpen(false))}
                    </div>
                  );
                }

                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      clearTxPrefill();
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium text-left ${
                      active ? 'bg-emerald-700 text-white' : 'text-emerald-100 hover:bg-emerald-900'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="p-4 border-t border-emerald-900 text-xs space-y-2">
              <p className="font-semibold text-white">{currentUser.displayName}</p>
              <p className="text-emerald-300">{ROLE_LABELS[currentUser.role]}</p>
              <PWAInstallButton />
            </div>
          </div>
        </div>
      )}

      {/* Global Search Modal */}
      {globalSearchOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-start justify-center bg-slate-900/50 p-4 pt-16"
          onClick={(e) => {
            if (e.target === e.currentTarget) setGlobalSearchOpen(false);
          }}
        >
          <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center gap-3">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                autoFocus
                type="text"
                value={globalQuery}
                onChange={(e) => setGlobalQuery(e.target.value)}
                placeholder="Cari nama siswa, NISN, nomor tagihan, atau nomor kuitansi..."
                className="flex-1 text-sm text-slate-900 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setGlobalSearchOpen(false);
                  setActiveTab('smart_search');
                }}
                className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Pencarian Cerdas
              </button>
              <button
                type="button"
                aria-label="Tutup pencarian"
                onClick={() => setGlobalSearchOpen(false)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
              {!globalQuery.trim() ? (
                <p className="py-8 text-center text-xs text-slate-400">
                  Ketik kata kunci untuk mencari data secara instan.
                </p>
              ) : globalResults.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  Tidak ada hasil cocok. Coba Pencarian Cerdas untuk pencarian bahasa alami.
                </p>
              ) : (
                globalResults.map((res) => (
                  <button
                    key={`${res.kind}-${res.id}`}
                    type="button"
                    onClick={() => {
                      setGlobalSearchOpen(false);
                      setGlobalQuery('');
                      setActiveTab(res.tab);
                    }}
                    className="w-full px-4 py-3 text-left hover:bg-slate-50 flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-xs font-semibold text-emerald-700">{res.kind}</p>
                      <p className="text-sm font-bold text-slate-900">{res.title}</p>
                      <p className="text-xs text-slate-500">{res.subtitle}</p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Digital Kuitansi Modal */}
      <ReceiptModal
        transaction={receiptTx}
        allIncomeTransactions={appState.incomeTransactions}
        schoolProfile={appState.schoolProfile}
        settings={appState.settings}
        students={appState.students}
        userRole={currentUser.role}
        token={token}
        onClose={() => setReceiptTx(null)}
        onRefresh={refreshState}
        onNotify={notify}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`no-print fixed bottom-18 lg:bottom-6 right-4 sm:right-6 z-50 max-w-sm rounded-xl px-4 py-3 text-xs font-semibold shadow-lg border flex items-start justify-between gap-3 ${
            toast.type === 'success'
              ? 'bg-emerald-900 text-white border-emerald-700'
              : 'bg-red-700 text-white border-red-600'
          }`}
        >
          <span className="leading-relaxed">{toast.message}</span>
          <button
            type="button"
            aria-label="Tutup pesan"
            onClick={() => setToast(null)}
            className="p-0.5 rounded hover:bg-white/15 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
